import asyncio
import logging
import os
import re
import subprocess
import time
from pathlib import Path
from typing import Optional, Dict, Any

import daemon.config as cfg
import daemon.telegram as tg
from daemon import (
    reports,
    cardcheck,
    checkwatch,
    db,
    donecheck,
    executor,
    feedback,
    gitops,
    merger,
    jira_tasks as tasks,
    selfimprove,
    webui,
    killswitch,
)
# Collider event stream
from daemon.api import get_event_stream, StreamEvent, EventType

# Configure logging
logger = logging.getLogger("narad.orchestrator")

WORKFLOWS = {
    "In Progress": "resume.md",
    "Active": "execute.md",
    "To Do": "plan.md",
    "Hygiene": "hygiene.md",
}

# Retry configuration
MAX_RETRIES = 3
RETRY_BASE_DELAY = 5  # seconds
RETRY_MAX_DELAY = 60  # seconds


def pick_next(pages, conn, cfg_priority, notify=None):
    """Cold-pickable cards only: a card that fails the shared validator (D6) is
    never executed, just recorded (and notified at most once per card)."""
    import time
    for want in cfg_priority:
        for page in pages:
            if tasks.status_matches([want], page["status"]):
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
                if last and last["outcome"].startswith("planned") and tasks.status_matches(["to do"], page["status"]):
                    # allow repick only when an owner explicitly approved execution
                    approved = db.latest_approval(conn, page["id"], action="execute", state="approved")
                    if not approved:
                        continue
                if last and time.time() - last["started"] <= 1800:
                    continue
                return page
    return None


async def _emit_run_event(event_type: EventType, run_id: int, payload: Dict[str, Any]) -> None:
    """Emit a Collider event for run state changes."""
    event_stream = get_event_stream()
    if event_stream:
        try:
            event = StreamEvent(
                type=event_type,
                run_id=run_id,
                payload=payload,
                sequence=event_stream._next_seq()
            )
            await event_stream.publish(event)
        except Exception as e:
            logger.warning(f"Failed to emit {event_type} event for run {run_id}: {e}")


async def _safe_telegram_send(client, message: str, chat_id: Optional[int] = None) -> bool:
    """Safely send a Telegram message with error handling."""
    try:
        await tg.send(client, message, chat_id=chat_id)
        return True
    except Exception as e:
        logger.error(f"Failed to send Telegram message: {e}")
        return False


async def _retry_async(func, *args, max_retries: int = MAX_RETRIES, **kwargs):
    """Retry an async function with exponential backoff."""
    last_exception = None
    for attempt in range(max_retries):
        try:
            return await func(*args, **kwargs)
        except Exception as e:
            last_exception = e
            if attempt < max_retries - 1:
                delay = min(RETRY_BASE_DELAY * (2 ** attempt), RETRY_MAX_DELAY)
                logger.warning(f"Attempt {attempt + 1}/{max_retries} failed for {func.__name__}: {e}. Retrying in {delay}s...")
                await asyncio.sleep(delay)
            else:
                logger.error(f"All {max_retries} attempts failed for {func.__name__}: {e}")
    raise last_exception


async def act(client, conn, page):
    if killswitch.is_frozen():
        return
    status = page["status"]
    run_id = db.start_run(conn, page["id"], page["title"], status, repo=None)
    approved = db.latest_approval(conn, page["id"], action="execute", state="approved")
    
    # Emit RUN_SPAWNED event for Collider
    await _emit_run_event(EventType.RUN_SPAWNED, run_id, {
        "card": page["title"],
        "notion_id": page["id"],
        "status": status,
        "repo": None,
    })
    
    await _safe_telegram_send(client, f"pick up [{status}]: {page['title']} (run {run_id})")
    
    try:
        if status == "Hygiene":
            await hygiene_run(client, conn, page)
            return
        if tasks.status_matches(["to do"], status) and not approved:
            plan = await _retry_async(
                executor.run, 
                _build_prompt(status, page), 
                model=cfg.CFG["model_scout"]
            )
            await _safe_telegram_send(client, f"plan for To Do: {page['title']}\n\n{plan[:3000]}")
            db.finish_run(conn, run_id, "planned", plan[:800])
            
            # Emit RUN_COMPLETED event for Collider (planned)
            await _emit_run_event(EventType.RUN_COMPLETED, run_id, {
                "outcome": "planned",
                "details": plan[:800],
            })
            return
        
        work_areas = executor.resolve_repos(page["title"], page.get("desc", ""))
        if not work_areas:
            await _safe_telegram_send(client, f"cannot start {page['title']}: no repo link")
            db.finish_run(conn, run_id, "blocked:no-repo", page.get("desc", "")[:300])
            
            # Emit RUN_COMPLETED event for Collider (blocked:no-repo)
            await _emit_run_event(EventType.RUN_COMPLETED, run_id, {
                "outcome": "blocked:no-repo",
                "details": page.get("desc", "")[:300],
            })
            return
        
        # Use jira_autonomous.execute_task for verified, approval-gated execution
        from daemon.jira_autonomous import execute_task, JiraTask
        from daemon import jira_tasks as jira_tasks_module

        task = JiraTask(
            key=page["id"],
            summary=page["title"],
            description=page.get("desc", ""),
            component=work_areas[0],
            status=page["status"],
        )
        # Plan first (approval gate). Approved execution is a separate explicit action.
        result = await execute_task(
            task,
            approved=bool(approved),
            runner=executor.hybrid_run,
            jira=jira_tasks_module,
        )

        state = result.get("state", "unknown")
        if state == "awaiting_approval":
            if not db.has_pending_approval(conn, task.key):
                approval_id = db.add_approval(
                    conn, task.key, "execute",
                    f"{task.summary}\n\n{result.get('brief', '')[:1800]}")
                await _safe_telegram_send(
                    client,
                    f"Plan ready for {task.key} ({work_areas[0]}). /approve {approval_id} to execute (verified, no direct merge).\n\n{result.get('brief', '')[:2500]}")
            db.finish_run(conn, run_id, "planned", result.get("brief", "")[:800])
            await _emit_run_event(EventType.RUN_COMPLETED, run_id, {"outcome": "planned", "details": result.get("brief", "")[:800]})
            return

        if state == "verify_red":
            if approved:
                db.resolve_approval(conn, approved["id"], "failed")
            await _safe_telegram_send(client, f"verify failed for {task.key}: {result.get('verify')}")
            db.finish_run(conn, run_id, "blocked:verify_red", result.get("output", "")[:800])
            await _emit_run_event(EventType.RUN_COMPLETED, run_id, {"outcome": "blocked:verify_red", "details": result.get("output", "")[:800]})
            return

        if state == "pushed":
            # consume the one-shot approval so the same task cannot re-execute without a new plan/approval
            if approved:
                db.resolve_approval(conn, approved["id"], "consumed")
            await _safe_telegram_send(client, f"{task.key} pushed to {result.get('branch')} - In Review")
            db.finish_run(conn, run_id, "ok", result.get("output", "")[:800])
            await _emit_run_event(EventType.RUN_COMPLETED, run_id, {"outcome": "ok", "details": result.get("output", "")[:800]})
            db.append_lesson(f"pushed {page['title']} to {result.get('branch')}", {"run_id": run_id})
            return

        if approved and state in ("no-change", "protected", "blocked"):
            db.resolve_approval(conn, approved["id"], "failed")
        outcome = state if str(state).startswith("blocked") else f"blocked:{state}"
        await _safe_telegram_send(client, f"{task.key} state: {state}")
        db.finish_run(conn, run_id, outcome, str(result)[:800])
        await _emit_run_event(EventType.RUN_COMPLETED, run_id, {"outcome": outcome, "details": str(result)[:800]})
        return
    except Exception as e:
        logger.exception(f"Error in act() for run {run_id}: {e}")
        db.finish_run(conn, run_id, f"error: {e}", notes="")
        
        # Emit RUN_COMPLETED event for Collider (error)
        await _emit_run_event(EventType.RUN_COMPLETED, run_id, {
            "outcome": "error",
            "details": str(e)[:1500],
        })
        
        await _safe_telegram_send(client, f"run {run_id} FAILED: {page['title']}\n{str(e)[:1500]}")
        db.log_event(conn, "error", str(e))


async def hygiene_run(client, conn, page):
    work_dir = cfg.WORK_DIR
    if not work_dir.exists():
        await _safe_telegram_send(client, "Hygiene: work dir not found")
        db.finish_run(conn, 0, "error", "work dir missing")
        
        # Emit RUN_COMPLETED event for Collider (hygiene: work dir missing)
        await _emit_run_event(EventType.RUN_COMPLETED, 0, {
            "outcome": "error",
            "details": "work dir missing",
        })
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
    await _safe_telegram_send(client, f"```{summary_text}```")
    db.finish_run(conn, 0, "ok", f"hygiene audit complete: {len(table_rows)} candidates reviewed")
    
    # Emit RUN_COMPLETED event for Collider (hygiene success)
    await _emit_run_event(EventType.RUN_COMPLETED, 0, {
        "outcome": "ok",
        "details": f"hygiene audit complete: {len(table_rows)} candidates reviewed",
    })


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



async def _sync_jira_epics(client, conn):
    """Sync Jira epics with subtask status for narad component.
    
    - Auto-transition epic to In Progress when subtasks are open
    - Auto-transition epic to Done when all subtasks are Done
    - Self-assign first pickable subtask
    - Add comments for traceability
    """
    try:
        # Get Narad's account ID for self-assignment
        import os
        account_id = os.environ.get("NARAD_JIRA_ACCOUNT_ID")
        if not account_id:
            open_tasks = await tasks.fetch_open_tasks()
            if open_tasks and open_tasks[0].get("assignee"):
                account_id = open_tasks[0]["assignee"]
        
        project = tasks.JIRA_PROJECT
        base = {
            "jql": f"project = {project} AND component = narad AND issuetype = Epic AND status != Done ORDER BY updated DESC",
            "fields": "summary,status,components,labels",
            "maxResults": 50,
        }
        
        epics = []
        token = None
        while True:
            params = dict(base)
            if token:
                params["nextPageToken"] = token
            data = tasks._request("GET", "/search/jql", params=params)
            for item in data.get("issues", []):
                f = item.get("fields") or {}
                epics.append({
                    "key": item.get("key", ""),
                    "summary": f.get("summary") or "",
                    "status": (f.get("status") or {}).get("name", ""),
                })
            token = data.get("nextPageToken")
            if not token:
                break
        
        for epic in epics:
            epic_key = epic["key"]
            subtasks = await tasks.get_subtasks(epic_key)
            
            if not subtasks:
                continue
            
            open_subtasks = [s for s in subtasks if s["status"] != "Done"]
            
            # 1. Auto-transition epic to In Progress when subtasks are open
            if open_subtasks and epic["status"] != "In Progress":
                await tasks.transition_to(epic_key, "In Progress")
                await tasks.add_comment(epic_key, f"Auto-transitioned to In Progress: {len(open_subtasks)} open subtasks")
            
            # 2. Auto-transition epic to Done when ALL subtasks are Done
            if tasks.is_parent_done(subtasks) and epic["status"] != "Done":
                await tasks.transition_to(epic_key, "Done")
                await tasks.add_comment(epic_key, f"All {len(subtasks)} subtasks completed")
                continue
            
            # 3. Self-assign first pickable subtask (Feature/Task in To Do or In Progress)
            if account_id:
                for subtask in subtasks:
                    if subtask["status"] in ("To Do", "In Progress"):
                        if subtask["type"] in ("feature", "task", "story"):
                            # Check if already assigned
                            if subtask.get("assignee") != account_id:
                                await tasks.assign_issue(subtask["id"], account_id)
                                await tasks.add_comment(subtask["id"], "Auto-assigned to Narad agent")
                            break
                            
    except Exception as e:
        import logging
        logger = logging.getLogger("narad.orchestrator")
        logger.error(f"Jira epic sync error: {e}")

async def main_loop(client, conn, pause):
    """Main agent loop with improved error handling and retry logic."""
    consecutive_errors = 0
    max_consecutive_errors = 10
    
    while True:
        if pause["paused"]:
            await asyncio.sleep(5)
            continue
        if killswitch.is_frozen():
            await asyncio.sleep(30)
            continue
        
        try:
            pages = await _retry_async(tasks.fetch_open_tasks, client)
            page = pick_next(pages, conn, cfg.CFG["status_priority"])
            
            if page:
                await act(client, conn, page)
            
            # G4: SHA-pinned check-watcher owns auto-merge enabling (paced internally)
            checkwatch.tick(conn, lambda msg: asyncio.create_task(_safe_telegram_send(client, msg)))

            # Stage M: auto-merge window loop + daily digest (both self-gated:
            # merge_tick no-ops unless NARAD_AUTOMERGE=1 and not frozen;
            # maybe_digest sends once per local day at digest_hour).
            await merger.merge_tick(conn, client)
            await merger.maybe_digest(conn, client)
            # KAN-278: once-per-month, self-gated; no new timer to deploy.
            await feedback.maybe_monthly_report(conn)
            # KAN-340: weekly/monthly estate/security reports (self-gated via db.flags)
            await reports.maybe_weekly_report(conn)
            await reports.maybe_monthly_report(conn)
            # KAN-340: Jira epic integration - sync parent/subtask status
            await _sync_jira_epics(client, conn)
            
            # G6: needs-you auto-drop + daily ping
            import daemon.needsyou as ny
            
            # G6: needs-you auto-drop + daily ping
            import daemon.needsyou as ny
            ny.auto_drop_tier_b()
            await _retry_async(ny.send_daily_ping, client)
            
            # Reset consecutive error counter on success
            consecutive_errors = 0
            
        except asyncio.CancelledError:
            logger.info("Main loop cancelled")
            raise
        except Exception as e:
            consecutive_errors += 1
            logger.exception(f"Main loop error (consecutive: {consecutive_errors}): {e}")
            db.log_event(conn, "loop_error", str(e))
            
            if consecutive_errors >= max_consecutive_errors:
                logger.critical(f"Too many consecutive errors ({consecutive_errors}), pausing agent loop")
                await _safe_telegram_send(client, f"narad agent loop paused due to {consecutive_errors} consecutive errors")
                pause["paused"] = True
                consecutive_errors = 0
        
        await asyncio.sleep(cfg.POLL_SECONDS)


async def telegram_loop(client, conn, pause):
    """Owner commands route through commands.execute() - one writer for all surfaces."""
    from daemon import commands
    # step-up / killswitch commands stay on their own gated handlers below
    ROUTED = {"status", "pause", "resume", "approve", "reject", "run", "help", "pick",
              "veto", "merge", "digest", "claim", "report"}
    offset = 0
    while True:
        try:
            updates, offset = await _retry_async(tg.poll_updates, client, offset)
            for u in updates:
                command = u["text"].strip().lower()
                chat_id = u["chat"]
                parts = command.split(maxsplit=1)
                if not parts:
                    continue
                action = parts[0].lstrip("/")
                if action in ROUTED:
                    arg = parts[1] if len(parts) > 1 else ""
                    out = await commands.execute(conn, pause, action, arg,
                                                 chat=chat_id, client=client)
                    await _safe_telegram_send(client, out["reply"], chat_id=chat_id)
                    continue

                if command.startswith(("/agree ", "/disagree ")):
                    # G5 dry-run qualification mark
                    from daemon import dryrun
                    sha, agree = command.split()[1], command.startswith("/agree")
                    res = dryrun.record_for_sha(conn, sha, agree)
                    if res is None:
                        await _safe_telegram_send(client, f"no dry-run merge recorded for {sha}", chat_id=chat_id)
                    elif res[1] is False:
                        await _safe_telegram_send(client, f"{sha} already marked", chat_id=chat_id)
                    else:
                        repo = res[0]
                        agree_n, n = dryrun.agree_count(repo)
                        await _safe_telegram_send(client, f"{sha[:8]} {'agree' if agree else 'disagree'} "
                                                          f"recorded ({repo}: {agree_n}/{n} agree, "
                                                          f"live at >=9/10)", chat_id=chat_id)
                elif command == "/freeze":
                    import daemon.killswitch as ks
                    await ks.handle_freeze(client, conn, chat_id)
                elif command == "/liftfreeze":
                    import daemon.killswitch as ks
                    await ks.handle_liftfreeze(client, conn, chat_id, command.split()[1:])
                elif command.startswith("/revert"):
                    import daemon.killswitch as ks
                    await ks.handle_revert(client, conn, chat_id, command.split()[1:])
                elif command == "/needsyou":
                    import daemon.needsyou as ny
                    rows = ny.get_waiting()
                    if rows:
                        lines = ny.format_panel_lines(rows)
                        await _safe_telegram_send(client, "\n".join(lines), chat_id=chat_id)
                    else:
                        await _safe_telegram_send(client, "needs-you panel empty", chat_id=chat_id)
                        
        except asyncio.CancelledError:
            logger.info("Telegram loop cancelled")
            raise
        except Exception as e:
            logger.exception(f"Telegram loop error: {e}")
            db.log_event(conn, "telegram_loop_error", str(e))
        
        await asyncio.sleep(5)  # Poll Telegram more frequently


async def resolve(client, conn, approval_id: str, chat: int, state: str) -> None:
    # legacy shim: delegate to the single command path
    from daemon import commands as _commands
    await _commands.resolve(client, conn, approval_id, chat, state)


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
        await _safe_telegram_send(client, "narad agent loop up")
        await asyncio.gather(main_loop(client, conn, pause), telegram_loop(client, conn, pause))
    except asyncio.CancelledError:
        logger.info("Agent run cancelled")
        raise
    except Exception:
        logger.exception("agent loop died")
        try:
            await _safe_telegram_send(client, "narad agent loop DIED - check container logs")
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