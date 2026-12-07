"""THE one dispatch path for owner actions.

Telegram, the dashboard POST routes and the MCP facade all call
``execute``. Put every owner action here, never in a surface: approvals and
gates cannot diverge while there is only one writer.
"""
import logging

import httpx

import daemon.config as cfg
import daemon.db as db
import daemon.gitops as gitops
import daemon.merger as merger
import daemon.jira_tasks as tasks
import daemon.telegram as tg

log = logging.getLogger("narad.commands")

# registry of every owner action
ACTIONS = ("approve", "reject", "status", "pause", "resume", "pick", "help", "claim", "report",
           "freeze", "unfreeze", "veto", "merge", "revert", "digest")

HELP_TEXT = ("narad commands: /status /pause /resume /approve <id> /reject <id> /claim <executor> <run> /report <executor> <run> <outcome> "
             "/freeze /unfreeze /veto <run> /merge <run> /revert <run> /digest "
             "- or just talk: 'what's pending', 'approve the karma one'")


def status_text(conn, pause: dict) -> str:
    ours = conn.execute("SELECT COUNT(*) c FROM runs WHERE outcome='ok'").fetchone()["c"]
    frozen = " FROZEN" if db.get_flag(conn, "frozen") else ""
    return f"narad alive. paused={pause['paused']}. completed={ours}.{frozen}"


def _note(conn, action: str, detail: str) -> None:
    """Every action leaves the same event on every surface - that is the contract."""
    db.log_event(conn, f"cmd_{action}", (detail or "")[:300])


async def execute(conn, pause: dict, action: str, arg=None, *, reply: str = "",
                  chat: int | None = None, client: httpx.AsyncClient | None = None) -> dict:
    """Run one owner action. Returns {"ok", "action", "reply"}.

    `client` is optional: the Telegram loop passes its long-lived client, the
    HTTP/MCP path passes none and one is made (and closed) per call.
    """
    if action not in ACTIONS:
        return {"ok": False, "action": action, "reply": f"unknown action {action!r}"}

    own = client is None
    if own:
        client = httpx.AsyncClient()
    try:
        out = await _run(conn, pause, action, arg, reply, chat, client)
    finally:
        if own:
            await client.aclose()
    _note(conn, action, out.pop("detail", "") or out["reply"])
    return out


async def _run(conn, pause, action, arg, reply, chat, client) -> dict:
    if action in ("approve", "reject"):
        done = await resolve(client, conn, str(arg or ""), chat, action + "d")
        return {"ok": done, "action": action, "reply": done and f"approval {arg} {action}d" or f"no pending approval {arg}"}
    if action == "status":
        return {"ok": True, "action": action, "reply": status_text(conn, pause)}
    if action == "pause":
        pause["paused"] = True
        return {"ok": True, "action": action, "reply": reply or "paused - no new task pickup"}
    if action == "resume":
        pause["paused"] = False
        return {"ok": True, "action": action, "reply": reply or "resumed"}
    if action == "freeze":
        db.set_flag(conn, "frozen", "1")
        return {"ok": True, "action": action, "reply": reply or "FROZEN - no pushes or merges"}
    if action == "unfreeze":
        db.set_flag(conn, "frozen", "")
        return {"ok": True, "action": action, "reply": reply or "unfrozen - work resumes"}
    if action == "pick":
        db.log_event(conn, "intent_pick", (reply or "")[:200])
        # the gate reminder is unconditional: "pick" is a nudge, never an approval
        return {"ok": True, "action": action,
                "reply": f"{reply or 'noted'} - approval still required (/approve <id>)"}
    if action == "claim":
        # claim <executor_id> <run_id>
        parts = (arg or "").split()
        if len(parts) != 2:
            return {"ok": False, "action": action, "reply": "usage: /claim <executor_id> <run_id>"}
        executor_id, run_id_str = parts
        try:
            run_id = int(run_id_str)
        except ValueError:
            return {"ok": False, "action": action, "reply": f"invalid run_id: {run_id_str}"}
        import daemon.db as agent_db
        result = agent_db.claim_task(conn, executor_id, run_id)
        return {"ok": result.get("ok", False), "action": action,
                "reply": result.get("error") or f"claimed run {run_id} for executor {executor_id}"}
    if action == "report":
        # report <executor_id> <run_id> <outcome> [report_text]
        parts = (arg or "").split(maxsplit=3)
        if len(parts) < 3:
            return {"ok": False, "action": action, "reply": "usage: /report <executor_id> <run_id> <outcome> [report]"}
        executor_id, run_id_str, outcome = parts[0], parts[1], parts[2]
        report_text = parts[3] if len(parts) > 3 else ""
        try:
            run_id = int(run_id_str)
        except ValueError:
            return {"ok": False, "action": action, "reply": f"invalid run_id: {run_id_str}"}
        import daemon.db as agent_db
        result = agent_db.report_task(conn, executor_id, run_id, outcome, report_text)
        return {"ok": result.get("ok", False), "action": action,
                "reply": result.get("error") or f"reported {outcome} for run {run_id} by executor {executor_id}"}
    if action == "help":
        return {"ok": True, "action": action, "reply": reply or HELP_TEXT}
    if action == "veto":
        run = _run_row(conn, arg)
        if run is None:
            return {"ok": False, "action": action, "reply": f"no run {arg}"}
        db.set_veto(conn, run["id"], 1)
        return {"ok": True, "action": action,
                "reply": f"vetoed run {run['id']} - it will not merge"}
    if action == "merge":
        run = _run_row(conn, arg)
        if run is None:
            return {"ok": False, "action": action, "reply": f"no run {arg}"}
        out = await merger.merge_run(conn, run, client, force=True)
        return {"ok": bool(out.get("ok")), "action": action,
                "reply": (f"merged run {run['id']} -> {out.get('sha')}" if out.get("ok")
                          else f"merge failed: {out.get('reason')}")}
    if action == "revert":
        run = _run_row(conn, arg)
        if run is None:
            return {"ok": False, "action": action, "reply": f"no run {arg}"}
        if not run["merged_sha"]:
            return {"ok": False, "action": action, "reply": f"run {run['id']} has nothing merged"}
        try:
            branch, sha = gitops.revert_branch(run["repo"], run["merged_sha"])
        except Exception as e:  # noqa: BLE001 - report, never crash the dispatch path
            return {"ok": False, "action": action, "reply": f"revert failed: {str(e)[:200]}"}
        db.record_revert(conn, run["id"], sha)
        return {"ok": True, "action": action,
                "reply": f"revert branch {branch} pushed ({sha[:8]}) - NOT merged, review it yourself"}
    if action == "digest":
        return {"ok": True, "action": action, "reply": merger.digest_body(conn)}
    return {"ok": False, "action": action, "reply": f"unhandled action {action!r}"}


def _run_row(conn, arg):
    try:
        return db.run_by_id(conn, int(arg))
    except (TypeError, ValueError):
        return None


async def resolve(client, conn, approval_id: str, chat: int | None, state: str) -> bool:
    """Approve/reject one pending approval. True when an approval was actually moved.

    Stage M: the change always lands on a branch (``narad/<card-id>``); only the
    merge step touches the default branch, and this path is the owner's explicit
    approval (protected-path runs skip the merge queue and wait for this).
    """
    pending = db.pending_approvals(conn)
    row = next((r for r in pending if str(r["id"]) == str(approval_id)), None)
    if row is None:
        await tg.send(client, f"no pending approval {approval_id}", chat_id=chat)
        return False
    db.resolve_approval(conn, row["id"], state)
    if state != "approved":
        await tg.send(client, f"approval {approval_id} {state}", chat_id=chat)
        return True
    run = db.run_by_id(conn, _run_id_for(conn, row["notion_id"]))
    title = run["title"] if run else ""
    repo = db.last_run_repo(conn, row["notion_id"])
    pushed = "no repo on record"
    if repo and run:
        try:
            info = gitops.stage_and_diff(repo)
            branch = f"narad/{row['notion_id']}"
            sha = gitops.push_branch(repo, branch)
            db.record_push(conn, run["id"], branch, sha, protected=int(info["protected"]),
                           diff_stats=info["stats"])
            merged = gitops.merge_branch(repo, branch)
            db.record_merge(conn, run["id"], merged)
            pushed = f"branch {branch} -> {merged[:8]}"
        except Exception as e:  # noqa: BLE001 - a failed push must not lose the approval
            await tg.send(client, f"push failed for {repo}: {e}", chat_id=chat)
            pushed = "NOT pushed"
    log.info("approval %s: push for %s -> %s", row["id"], repo, pushed)
    await tasks.set_status(client, row["notion_id"], cfg.CFG["status_done"])
    await tg.send(client, f"approved: {title} - card Done, work {pushed}", chat_id=chat)
    return True


def _run_id_for(conn, notion_id) -> int:
    r = conn.execute("SELECT id FROM runs WHERE notion_id=? ORDER BY id DESC LIMIT 1",
                     (notion_id,)).fetchone()
    return r["id"] if r else 0


def _git_push(repo: str) -> str:
    """Legacy helper: a branch push, never a direct push to the default branch."""
    return gitops.push_branch(repo, "narad/manual")
