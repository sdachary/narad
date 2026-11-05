"""THE one dispatch path for owner actions.

Telegram, the dashboard POST routes, the TUI and the MCP facade all call
``execute``. Put every owner action here, never in a surface: approvals and
gates cannot diverge while there is only one writer.
"""
import logging
import os
import re
import subprocess

import httpx

import daemon.config as cfg
import daemon.db as db
import daemon.notion as notion
import daemon.telegram as tg

log = logging.getLogger("narad.commands")

# registry of every owner action; stage-M actions are registered but not live yet
ACTIONS = ("approve", "reject", "status", "pause", "resume", "pick", "help",
           "freeze", "unfreeze", "veto", "merge", "revert", "digest")
_LIVE = {"approve", "reject", "status", "pause", "resume", "pick", "help",
         "freeze", "unfreeze"}
_STAGE_M = {"veto", "merge", "revert", "digest"}

HELP_TEXT = ("narad commands: /status /pause /resume /approve <id> /reject <id> "
             "/freeze /unfreeze - or just talk: 'what's pending', 'approve the karma one'")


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
    if action in _STAGE_M:
        return {"ok": False, "action": action,
                "reply": f"/{action} arrives with stage M (needs the 24h merge window)"}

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
    if action == "help":
        return {"ok": True, "action": action, "reply": reply or HELP_TEXT}
    return {"ok": False, "action": action, "reply": f"unhandled action {action!r}"}


async def resolve(client, conn, approval_id: str, chat: int | None, state: str) -> bool:
    """Approve/reject one pending approval. True when an approval was actually moved."""
    pending = db.pending_approvals(conn)
    row = next((r for r in pending if str(r["id"]) == str(approval_id)), None)
    if row is None:
        await tg.send(client, f"no pending approval {approval_id}", chat_id=chat)
        return False
    db.resolve_approval(conn, row["id"], state)
    if state != "approved":
        await tg.send(client, f"approval {approval_id} {state}", chat_id=chat)
        return True
    title = (conn.execute("SELECT title FROM runs WHERE notion_id=? ORDER BY id DESC LIMIT 1",
                          (row["notion_id"],)).fetchone() or {"title": None})["title"]
    repo = db.last_run_repo(conn, row["notion_id"])
    pushed = "no repo on record"
    if repo:
        try:
            sha = _git_push(repo)
            pushed = f"pushed ({sha})"
        except Exception as e:  # noqa: BLE001 - a failed push must not lose the approval
            await tg.send(client, f"push failed for {repo}: {e}", chat_id=chat)
            pushed = "NOT pushed"
    log.info("approval %s: push for %s -> %s", row["id"], repo, pushed)
    await notion.set_status(client, row["notion_id"], cfg.CFG["status_done"])
    await tg.send(client, f"approved: {title} - card Done, work {pushed}", chat_id=chat)
    return True


def _git_push(repo: str) -> str:
    """repo is runs.repo: comma-joined work paths (one task may touch several)."""
    msg = "narad: apply approved run"
    id_args = ["-c", "user.name=narad", "-c", "user.email=sdachary@gmail.com"]
    shas = []
    for path in [p for p in repo.split(",") if p]:
        # container has no SSH key -> push SSH remotes over HTTPS with the
        # per-repo PAT (GITHUB_TOKEN_<REPO>); token stays inline, never on disk
        name = os.path.basename(path).upper()
        tok = os.environ.get(f"GITHUB_TOKEN_{name}")
        push_cmd = ["git", "-C", path, "push", "-q"]
        if tok:
            r = subprocess.run(["git", "-C", path, "remote", "get-url", "origin"],
                               capture_output=True, text=True, timeout=30)
            m = re.match(r"git@github\.com:(.+)/(.+)\.git$", r.stdout.strip())
            if m:
                push_cmd.append(f"https://oauth2:{tok}@github.com/{m[1]}/{m[2]}.git")
        for cmd in (["git", "-C", path, *id_args, "add", "-A"],
                    ["git", "-C", path, *id_args, "commit", "-q", "-m", msg],
                    push_cmd):
            r = subprocess.run(cmd, cwd=path, capture_output=True, text=True, timeout=120)
            if r.returncode != 0:
                # ponytail: commit may fail with 'nothing to commit' - that's success
                if "nothing to commit" in r.stdout + r.stderr:
                    continue
                raise RuntimeError(f"{path}: {r.stderr.strip()[-300:]}")
        r = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=path,
                           capture_output=True, text=True, timeout=30)
        shas.append(f"{os.path.basename(path)}@{r.stdout.strip() or 'unknown-sha'}")
    return ",".join(shas) or "unknown-sha"
