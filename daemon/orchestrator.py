import asyncio
import os
import re
import subprocess
import time
from pathlib import Path

import daemon.config as cfg
import daemon.telegram as tg
from daemon import (
    cardcheck,
    checkwatch,
    db,
    donecheck,
    executor,
    gitops,
    merger,
    notion,
    selfimprove,
    webui,
)
# Collider event stream
from daemon.api import get_event_stream, StreamEvent, EventType

WORKFLOWS = {
    "In Progress": "resume.md",
    "Active": "execute.md",
    "To Do": "plan.md",
    "Hygiene": "hygiene.md",
}

def pick_next(pages, conn, cfg_priority, notify=None):
    """Cold-pickable cards only: a card that fails the shared validator (D6) is
    never executed, just recorded (and notified at most once per card)."""
    import time
    for want in cfg_priority:
        for page in pages:
            if notion.status_matches([want], page["status"]):
                if cardcheck.enforced():
                    ok, problems = cardcheck.validate_card(page)
                    if not ok:
                        if not cardcheck.already_notified(conn, page["id"]):
                            cardcheck.note_blocked(conn, page, problems)
                            if notify:
                                notify(f"skipping '{page.get('title', '')[:60]}' - not "
                                       "cold-pickable:\n- " + "\n- ".join(problems))
                        continue
                last = conn.execute(
                    "SELECT started, finished, outcome FROM runs WHERE notion_id=? ORDER BY id DESC LIMIT 1",
                    (page["id"],)).fetchone()
                if last and last["finished"] is None:
                    continue
                if last and last["outcome"].startswith("ok"):
                    continue
                if last and last["outcome"].startswith("blocked"):
                    # a blocked:no-repo card whose desc now resolves a repo is retried;
                    # every other blocked:* outcome still waits for the owner
                    if not (last["outcome"] == "blocked:no-repo"
                            and executor.resolve_repos(page["title"], page.get("desc", ""))):
                        continue
                if last and last["outcome"].startswith("planned") and notion.status_matches(["to do"], page["status"]):
                    continue
                if last and time.time() - last["started"] <= 1800:
                    continue
                return page
    return None

async def act(client, conn, page):
    status = page["status"]
    run_id = db.start_run(conn, page["id"], page["title"], status, repo=None)
    
    # Emit RUN_SPAWNED event for Collider
    event_stream = get_event_stream()
    if event_stream:
        event = StreamEvent(
            type=EventType.RUN_SPAWNED,
            run_id=run_id,
            payload={
                "card": page["title"],
                "notion_id": page["id"],
                "status": status,
                "repo": None,
            },
            sequence=event_stream._next_seq()
        )
        await event_stream.publish(event)
    
    await tg.send(client, f"pick up [{status}]: {page["title"]} (run {run_id})")
    try:
        if status == "Hygiene":
            await hygiene_run(client, conn, page)
            return
        if notion.status_matches(["to do"], status):
            plan = await executor.run(_build_prompt(status, page), model=cfg.CFG["model_scout"])
            await tg.send(client, f"plan for To Do: {page["title"]}\n\n{plan[:3000]}")
            db.finish_run(conn, run_id, "planned", plan[:800])
            
            # Emit RUN_COMPLETED event for Collider (planned)
            event_stream = get_event_stream()
            if event_stream:
                event = StreamEvent(
                    type=EventType.RUN_COMPLETED,
                    run_id=run_id,
                    payload={
                        "outcome": "planned",
                        "details": plan[:800],
                    },
                    sequence=event_stream._next_seq()
                )
                await event_stream.publish(event)
            return
        work_areas = executor.resolve_repos(page["title"], page.get("desc", ""))
        if not work_areas:
            await tg.send(client, f"cannot start {page["title"]}: no repo link")
            db.finish_run(conn, run_id, "blocked:no-repo", page.get("desc", "")[:300])
            
            # Emit RUN_COMPLETED event for Collider (blocked:no-repo)
            event_stream = get_event_stream()
            if event_stream:
                event = StreamEvent(
                    type=EventType.RUN_COMPLETED,
                    run_id=run_id,
                    payload={
                        "outcome": "blocked:no-repo",
                        "details": page.get("desc", "")[:300],
                    },
                    sequence=event_stream._next_seq()
                )
                await event_stream.publish(event)
            return
        paths = await asyncio.get_event_loop().run_in_executor(
            None, lambda: [executor.ensure_repo(executor.repo_url(w)) for w in work_areas])
        conn.execute("UPDATE runs SET repo=? WHERE id=?", (",".join(paths), run_id))
        conn.commit()
        out = await executor.hybrid_run(_build_prompt(status, page), cwd=paths[0])
        verify = await executor.hybrid_run(
            "Verify the last change in this repo: run lint/typecheck/tests defined for it, "
            "summarize pass/fail tersely.", model=cfg.CFG["model_scout"], cwd=paths[0])
        verdict = merger.verdict(verify)
        info = gitops.stage_and_diff(paths[0])
        db.finish_run(conn, run_id, "ok", out[-800:])
        conn.execute("UPDATE runs SET verify_status=?, touched_protected=?, diff_stats=? WHERE id=?",
                     (verdict, int(info["protected"]), info["stats"][:2000], run_id))
        conn.commit()
        
        # Emit RUN_COMPLETED event for Collider (success)
        event_stream = get_event_stream()
        if event_stream:
            event = StreamEvent(
                type=EventType.RUN_COMPLETED,
                run_id=run_id,
                payload={
                    "outcome": "ok",
                    "details": out[-800:],
                    "verdict": verdict,
                },
                sequence=event_stream._next_seq()
            )
            await event_stream.publish(event)
        if verdict != "green":
            # a red verify is never pushed and never queued - it waits for the owner
            await tg.send(client, f"verify {verdict} for [{page['title']}] - not pushed, not queued")
            db.append_lesson(f"verify {verdict} {page['title']}", {"run_id": run_id})
            return
        if info["protected"]:
            # protected path: skip the merge queue, wait for the owner's /approve
            report = selfimprove.make_review_report(run_id, page["title"], verify, paths[0])
            approval_id = db.add_approval(conn, page["id"], "complete_task", report)
            await tg.send(client, f"protected-path change for [{page['title']}] needs approval: "
                                  f"/approve {approval_id}")
            db.append_lesson(f"protected change awaiting approval {page['title']}",
                             {"run_id": run_id})
            return
        # stage M1: push to a branch, open PR. Enabling auto-merge is the
        # check-watcher's job (G4): SHA-pinned, retry-capped, dry-run aware.
        tier = gitops.tier_for(paths[0])
        files_n, lines_n = info["numstat"]
        criteria = donecheck.parse(page.get("desc", ""))
        done_results = donecheck.evaluate(criteria, paths[0]) if criteria else []
        done_ok = bool(criteria) and all(ok for ok, _ in done_results)
        branch = f"narad/{page['id']}"
        try:
            sha = gitops.push_branch(paths[0], branch)
            pr = gitops.create_pr(paths[0], branch, f"narad: {page['title']} ({page['id']})")
        except Exception as e:  # noqa: BLE001 - a failed push/PR must not kill the run
            await tg.send(client, f"push/PR failed for {page['title']}: {e}")
            db.log_event(conn, "push_failed", str(e)[:300])
            
            # Emit RUN_COMPLETED event for Collider (push/PR failed)
            event_stream = get_event_stream()
            if event_stream:
                event = StreamEvent(
                    type=EventType.RUN_COMPLETED,
                    run_id=run_id,
                    payload={
                        "outcome": "push_failed",
                        "details": str(e)[:300],
                    },
                    sequence=event_stream._next_seq()
                )
                await event_stream.publish(event)
            return
        db.record_push(conn, run_id, branch, sha, protected=info["protected"], diff_stats=info["stats"],
                       verify_status=verdict)
        done_str = ("no-done-criteria" if not criteria else
                    "done " + "/".join(("+" if ok else "-") for ok, _ in done_results))
        # Audit trail for the push (G1 §10.9 merges table)
        db.record_merge_audit(conn, repo=work_areas[0], card=page["id"], sha=sha,
                              tier=tier, files=files_n, lines=lines_n,
                              done_check=f"{verdict} {done_str}", decision="pushed_pr", executor="daemon")
        if tier == "A" and gitops.caps_ok(info) and done_ok:
            await tg.send(client, f"pushed {branch} ({sha[:8]}) PR #{pr['number']} for [{page['title']}] - "
                                  f"tier {tier}, {done_str}; check-watcher will auto-merge when CI green")
        else:
            if tier != "A":
                why = f"tier {tier}"
            elif not criteria:
                why = "no Done: criteria (scheduled as tier B)"
            elif not done_ok:
                fails = [c["raw"][:60] for c, (ok, _) in zip(criteria, done_results) if not ok]
                why = "done-criteria red: " + " | ".join(fails)
            else:
                why = "over blast-radius caps"
            await tg.send(client, f"pushed {branch} ({sha[:8]}) PR #{pr['number']} for [{page['title']}] - "
                                  f"{why}, owner merges")
        db.append_lesson(f"pushed {page['title']} to {branch}", {"run_id": run_id})
    except Exception as e:
        db.finish_run(conn, run_id, f"error: {e}", notes="")
        
        # Emit RUN_COMPLETED event for Collider (error)
        event_stream = get_event_stream()
        if event_stream:
            event = StreamEvent(
                type=EventType.RUN_COMPLETED,
                run_id=run_id,
                payload={
                    "outcome": "error",
                    "details": str(e)[:1500],
                },
                sequence=event_stream._next_seq()
            )
            await event_stream.publish(event)
        
        await tg.send(client, f"run {run_id} FAILED: {page["title"]}\n{str(e)[:1500]}")
        db.log_event(conn, "error", str(e))

async def hygiene_run(client, conn, page):
    work_dir = Path(os.environ.get("NARAD_WORK_DIR", str(Path.home() / "Work")))
    if not work_dir.exists():
        await tg.send(client, "Hygiene: work dir not found")
        db.finish_run(conn, 0, "error", "work dir missing")
        
        # Emit RUN_COMPLETED event for Collider (hygiene: work dir missing)
        event_stream = get_event_stream()
        if event_stream:
            event = StreamEvent(
                type=EventType.RUN_COMPLETED,
                run_id=0,
                payload={
                    "outcome": "error",
                    "details": "work dir missing",
                },
                sequence=event_stream._next_seq()
            )
            await event_stream.publish(event)
        return
    now = time.time()
    sixty_days = 60 * 86400
    stale = []
    active_projects = ("narad", "sampada", "karma", "fno", "prayog", "vishwakarma", "portfolio")
    for root, dirs, files in os.walk(work_dir):
        rel = str(Path(root).relative_to(work_dir))
        if rel == "." or rel.startswith(".git"):
            continue
        mtimes = []
        for f in files:
            try:
                mtimes.append(os.path.getmtime(os.path.join(root, f)))
            except OSError:
                pass
        if not mtimes:
            try:
                mtimes.append(os.path.getmtime(root))
            except OSError:
                pass
        if mtimes and max(mtimes) < now - sixty_days:
            if not any(p in rel for p in active_projects):
                age_days = round((now - min(mtimes if mtimes else [os.path.getmtime(root)])) / 86400)
                stale.append((rel, age_days))
    cache = []
    for root, dirs, files in os.walk(work_dir):
        rel = str(Path(root).relative_to(work_dir))
        parts = rel.split(os.sep)
        if "__pycache__" in parts:
            is_active = any(p in rel for p in active_projects)
            if not is_active:
                cache.append((rel, 0))
    large = []
    for root, dirs, files in os.walk(work_dir):
        rel = str(Path(root).relative_to(work_dir))
        if rel == "." or rel.startswith(".git"):
            continue
        is_active = any(p in rel for p in active_projects)
        if is_active:
            continue
        for f in files:
            try:
                size = os.path.getsize(os.path.join(root, f))
                if size > 5 * 1024 * 1024:
                    age_days = round((now - os.path.getmtime(os.path.join(root, f))) / 86400)
                    large.append((rel, age_days, f))
            except OSError:
                pass
    table_rows = []
    for name, age in stale:
        table_rows.append((name, age, "stale", "remove [ ]"))
    for name, age in cache:
        table_rows.append((name, age, "cache", "remove [ ]"))
    for name, age, fname in large:
        table_rows.append((f"{name}/{fname}", age, "large", "remove [ ]"))
    lines = ["# Narad Hygiene Audit", ""]
    lines.append("+-------------------+------------+----------+--------------+-----------+")
    lines.append("| Directory         | Age (days) | Type     | Action       | Select    |")
    lines.append("+-------------------+------------+----------+--------------+-----------+")
    for row in table_rows:
        dirname, age, typ, action = row
        lines.append(f"| {dirname:<18} | {age:<10} | {typ:<8} | {action} |         |")
    lines.append("+-------------------+------------+----------+--------------+-----------+")
    lines.append("")
    lines.append(f"Found {len(table_rows)} candidates. Reply with numbers to select, 'all' to select everything, '0' to cancel.")
    lines.append("Selection -> `narad hygiene clean`")
    summary_text = "\n".join(lines)
    await tg.send(client, f"```{summary_text}```")
    db.finish_run(conn, 0, "ok", f"hygiene audit complete: {len(table_rows)} candidates reviewed")
    
    # Emit RUN_COMPLETED event for Collider (hygiene success)
    event_stream = get_event_stream()
    if event_stream:
        event = StreamEvent(
            type=EventType.RUN_COMPLETED,
            run_id=0,
            payload={
                "outcome": "ok",
                "details": f"hygiene audit complete: {len(table_rows)} candidates reviewed",
            },
            sequence=event_stream._next_seq()
        )
        await event_stream.publish(event)

def _build_prompt(status, page):
    filename = WORKFLOWS.get(status, "execute.md")
    try:
        flow = (cfg.ROOT / "workflows" / filename).read_text()
    except OSError:
        flow = f"Task: {page['title']}\n{status} flow missing"
    prompt = (flow.replace("{title}", page["title"]).replace("{id}", page["id"]).replace("{desc}", page.get("desc", "")))
    # Mem3: the hub's digest is read-only prompt context; missing/stale = no context
    try:
        from daemon import context
        extra = context.digest_text(context.read_context())
    except Exception:  # noqa: BLE001 - context is a nicety, never a blocker
        extra = ""
    return prompt + ("\n\n" + extra if extra else "")

def _git_push(repo):
    msg = "narad: apply approved run"
    id_args = ["-c", "user.name=narad", "-c", "user.email=sdachary@gmail.com"]
    shas = []
    for path in [p for p in repo.split(",") if p]:
        name = os.path.basename(path).upper()
        tok = os.environ.get(f"GITHUB_TOKEN_{name}")
        push_cmd = ["git", "-C", path, "push", "-q"]
        if tok:
            r = subprocess.run(["git", "-C", path, "remote", "get-url", "origin"],
                               capture_output=True, text=True, timeout=30)
            url = r.stdout.strip()
            m = re.match(r"git@github.com:(.+)/(.+)\.git$", url)
            if m:
                push_cmd.append(f"https://oauth2:{tok}@github.com/{m[1]}/{m[2]}.git")
        for cmd in (["git", "-C", path, *id_args, "add", "-A"],
                    ["git", "-C", path, *id_args, "commit", "-q", "-m", msg],
                    push_cmd):
            r = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
            if r.returncode != 0:
                if "nothing to commit" in r.stdout + r.stderr:
                    continue
                raise RuntimeError(f"{path}: {r.stderr.strip()[-300:]}")
        r = subprocess.run(["git", "-C", path, "rev-parse", "--short", "HEAD"],
                           capture_output=True, text=True, timeout=30)
        sha = r.stdout.strip() or "unknown-sha"
        shas.append(f"{os.path.basename(path)}@{sha}")
    return ",".join(shas) or "unknown-sha"

async def main_loop(client, conn, pause):
    # R6: Self-improvement loop state
    last_improvement_cycle = 0
    improvement_interval = 3600  # 1 hour default
    
    while True:
        if pause["paused"]:
            await asyncio.sleep(5)
            continue
        try:
            pages = await notion.fetch_open_tasks(client)
            page = pick_next(pages, conn, cfg.CFG["status_priority"])
            if page:
                await act(client, conn, page)
            # G4: SHA-pinned check-watcher owns auto-merge enabling (paced internally)
            checkwatch.tick(conn, lambda msg: asyncio.create_task(tg.send(client, msg)))
            # G6: needs-you auto-drop + daily ping
            import daemon.needsyou as ny
            ny.auto_drop_tier_b()
            await ny.send_daily_ping(client)
            
            # R6: Self-improvement loop (runs hourly by default)
            now = time.time()
            if now - last_improvement_cycle >= improvement_interval:
                try:
                    from daemon.improvement_loop import run_improvement_cycle
                    result = await run_improvement_cycle(conn, client)
                    last_improvement_cycle = now
                    if result.get("generated", 0) > 0:
                        await tg.send(client, 
                            f"🔄 Self-improvement cycle complete: "
                            f"{result['generated']} generated, {result['proposed']} proposed, "
                            f"{result['executed']} executed, {result['merged']} merged")
                except Exception as e:
                    import logging as log
                    log.exception("improvement loop error")
                    db.log_event(conn, "improvement_loop_error", str(e))
        except Exception as e:
            import logging as log
            log.exception("main loop error")
            db.log_event(conn, "loop_error", str(e))
        await asyncio.sleep(cfg.POLL_SECONDS)


async def telegram_loop(client, conn, pause):
    """Commands: /status /pause /resume /approve <id> /reject <id>."""
    offset = 0
    while True:
        updates, offset = await tg.poll_updates(client, offset)
        for u in updates:
            command = u["text"].strip().lower()
            if command == "/status":
                ours = conn.execute("SELECT COUNT(*) c FROM runs WHERE outcome='ok'").fetchone()["c"]
                await tg.send(client, f"narad alive. paused={pause['paused']}. completed={ours}",
                              chat_id=u["chat"])
            elif command == "/pause":
                pause["paused"] = True
                await tg.send(client, "paused - no new task pickup", chat_id=u["chat"])
            elif command == "/resume":
                pause["paused"] = False
                await tg.send(client, "resumed", chat_id=u["chat"])
            elif command.startswith("/approve "):
                await resolve(client, conn, command.split()[1], u["chat"], "approved")
            elif command.startswith("/reject "):
                await resolve(client, conn, command.split()[1], u["chat"], "rejected")
            elif command.startswith(("/agree ", "/disagree ")):
                # G5 dry-run qualification mark
                from daemon import dryrun
                sha, agree = command.split()[1], command.startswith("/agree")
                res = dryrun.record_for_sha(conn, sha, agree)
                if res is None:
                    await tg.send(client, f"no dry-run merge recorded for {sha}", chat_id=u["chat"])
                elif res[1] is False:
                    await tg.send(client, f"{sha} already marked", chat_id=u["chat"])
                else:
                    repo = res[0]
                    agree_n, n = dryrun.agree_count(repo)
                    await tg.send(client, f"{sha[:8]} {'agree' if agree else 'disagree'} "
                                          f"recorded ({repo}: {agree_n}/{n} agree, "
                                          f"live at >=9/10)", chat_id=u["chat"])
            elif command == "/freeze":
                import daemon.killswitch as ks
                await ks.handle_freeze(client, conn, u["chat"])
            elif command == "/liftfreeze":
                import daemon.killswitch as ks
                await ks.handle_liftfreeze(client, conn, u["chat"], command.split()[1:])
            elif command.startswith("/revert"):
                import daemon.killswitch as ks
                await ks.handle_revert(client, conn, u["chat"], command.split()[1:])
            elif command == "/needsyou":
                import daemon.needsyou as ny
                rows = ny.get_waiting()
                if rows:
                    lines = ny.format_panel_lines(rows)
                    await tg.send(client, "\n".join(lines), chat_id=u["chat"])
                else:
                    await tg.send(client, "needs-you panel empty", chat_id=u["chat"])
            
            # R6: Self-Improvement Loop commands
            elif command == "/improve":
                from daemon.improvement_loop import handle_improvement_generate
                await handle_improvement_generate(client, conn, u["chat"])
            elif command == "/improvements":
                from daemon.improvement_loop import handle_improvement_list
                await handle_improvement_list(client, conn, u["chat"])
            elif command.startswith("/improve-approve "):
                from daemon.improvement_loop import handle_improvement_approve
                _, pid = command.split(" ", 1)
                await handle_improvement_approve(client, conn, pid, u["chat"])
            elif command.startswith("/improve-reject "):
                from daemon.improvement_loop import handle_improvement_reject
                _, pid = command.split(" ", 1)
                await handle_improvement_reject(client, conn, pid, u["chat"])


async def resolve(client, conn, approval_id: str, chat: int, state: str) -> None:
    pending = db.pending_approvals(conn)
    row = next((r for r in pending if str(r["id"]) == approval_id), None)
    if row is None:
        await tg.send(client, f"no pending approval {approval_id}", chat_id=chat)
        return
    db.resolve_approval(conn, row["id"], state)
    if state == "approved":
        async with httpx.AsyncClient() as http:
            await notion.set_status(http, row["notion_id"], cfg.CFG["status_done"])
    await tg.send(client, f"approval {approval_id} {state}", chat_id=chat)


async def agent_run(client, conn, pause):
    """The v2 agent loop, as tasks for an already-running process (daemon.main).

    # ponytail: work areas clone into cfg.WORK_DIR inside the container (not a
    # mounted volume) - clone-once per container lifetime; move to a volume if
    # re-cloning after restarts ever hurts.
    """
    try:
        # G6: init needs-you schema
        import daemon.needsyou as ny
        ny.init_schema()
        
        conn.execute("UPDATE runs SET finished=?, outcome='error: interrupted (daemon restart)' "
                     "WHERE finished IS NULL", (time.time(),))
        conn.commit()
        await tg.send(client, "narad agent loop up")
        await asyncio.gather(main_loop(client, conn, pause), telegram_loop(client, conn, pause))
    except Exception:
        import logging as log
        log.exception("agent loop died")
        try:
            await tg.send(client, "narad agent loop DIED - check container logs")
        except Exception:  # noqa: BLE001
            pass
        raise

async def run():
    missing = cfg.check_env()
    if missing:
        raise SystemExit(f"missing env: {missing}")
    conn = db.open_db()
    pause = {"paused": False}
    async with httpx.AsyncClient() as client:
        webui.start_webui(conn, pause)
        await agent_run(client, conn, pause)