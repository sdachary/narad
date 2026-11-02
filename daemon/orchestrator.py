"""Orchestrator: pick next task by status priority, execute per workflows/, report on Telegram."""
import asyncio

import httpx

import daemon.config as cfg
import daemon.db as db
import daemon.executor as executor
import daemon.notion as notion
import daemon.selfimprove as selfimprove
import daemon.telegram as tg

WORKFLOWS = {  # status -> (workflow file, prompt assembled there)
    "In Progress": "resume.md",
    "Active": "execute.md",
    "To Do": "plan.md",
}


def pick_next(pages: list[dict], conn, cfg_priority: list[str]) -> dict | None:
    """First card matching priority that isn't completed / blocked / in error-backoff.
    ok+blocked:* = terminal (never redo); planned is terminal ONLY while the card is
    still To Do (a To Do->Active flip by the approver must re-pick for execution);
    error:* retries after a 30-min backoff - never a 60s retry storm."""
    import time
    for want in cfg_priority:
        for page in pages:
            if notion.status_matches([want], page["status"]):
                last = conn.execute(
                    "SELECT started, finished, outcome FROM runs WHERE notion_id=? "
                    "ORDER BY id DESC LIMIT 1", (page["id"],)).fetchone()
                terminal = last and (
                    last["finished"] is None  # run currently in flight
                    or last["outcome"].startswith(("ok", "blocked"))
                    or last["outcome"].startswith("planned")
                    and notion.status_matches(["to do"], page["status"])
                    or time.time() - last["started"] <= 1800)
                if terminal:
                    continue
                return page
    return None


def _build_prompt(status: str, page: dict) -> str:
    filename = WORKFLOWS.get(status, "execute.md")
    try:
        flow = (cfg.ROOT / "workflows" / filename).read_text()
    except OSError:
        flow = f"Task: {{title}}\n{status} flow file missing - execute directly."
    return (flow.replace("{title}", page["title"]).replace("{id}", page["id"])
            .replace("{desc}", page.get("desc", "")))


async def act(client: httpx.AsyncClient, conn, page: dict) -> None:
    status = page["status"]
    run_id = db.start_run(conn, page["id"], page["title"], status, repo=None)
    await tg.send(client, f"pick up [{status}]: {page['title']} (run {run_id})")
    try:
        if notion.status_matches(["to do"], status):
            # To Do: plan + clarify only; report plan, DON'T self-start
            plan = await executor.run(_build_prompt(status, page), model=cfg.CFG["model_scout"])
            await tg.send(client, f"plan for To Do: {page['title']}\n\n{plan[:3000]}")
            db.finish_run(conn, run_id, "planned", plan[:800])
            return
        work_areas = executor.resolve_repos(page["title"], page.get("desc", ""))
        if not work_areas:
            await tg.send(client, f"cannot start {page['title']}: no repo link in the card "
                                  "description and no work-area named in title "
                                  "(add a `Repo:` line or name a config/narad.json work-area)")
            db.finish_run(conn, run_id, "blocked:no-repo", page.get("desc", "")[:300])
            return
        paths = await asyncio.get_event_loop().run_in_executor(
            None, lambda: [executor.ensure_repo(executor.repo_url(w)) for w in work_areas])
        conn.execute("UPDATE runs SET repo=? WHERE id=?", (",".join(paths), run_id))
        conn.commit()
        out = await executor.hybrid_run(_build_prompt(status, page), cwd=paths[0])
        verify = await executor.hybrid_run(
            "Verify the last change in this repo: run lint/typecheck/tests defined for it, "
            "summarize pass/fail tersely.", model=cfg.CFG["model_scout"], cwd=paths[0])
        report = selfimprove.make_review_report(run_id, page["title"], verify, paths[0])
        approval_id = db.add_approval(conn, page["id"], "complete_task", report)
        await tg.send(client, f"{report}\n\napproval id: {approval_id}")
        db.finish_run(conn, run_id, "ok", out[-800:])
        db.append_lesson(f"completed {page['title']}", {"run_id": run_id})
    except Exception as e:  # noqa: BLE001 - one bad task must not take the loop down
        db.finish_run(conn, run_id, f"error: {e}", notes="")
        await tg.send(client, f"run {run_id} FAILED: {page['title']}\n{str(e)[:1500]}")
        db.log_event(conn, "error", str(e))
