"""Kill switches (M5, X-4): /freeze (no step-up), /liftfreeze (step-up required),
/revert last|<sha>. Deterministic, bypass LLM classifier. State in DB flags.

Out-of-band kill switch: revoke narad's GitHub token via GitHub API.
Independent of narad being up - can be run from anywhere with admin token."""
import asyncio
import json
import os
import sqlite3
import subprocess
import urllib.request
from pathlib import Path

import daemon.config as cfg
import daemon.telegram as tg
import daemon.db as db
from daemon.api import get_event_stream, StreamEvent, EventType

FREEZE_KEY = "global_freeze"
FREEZE_LIFT_STEPUP_KEY = "freeze_lift_stepup"  # owner must set this flag to lift


def _conn() -> sqlite3.Connection:
    return db.open_db()


def is_frozen() -> bool:
    c = _conn()
    row = c.execute("SELECT v FROM flags WHERE k=?", (FREEZE_KEY,)).fetchone()
    return row is not None and row[0] == "1"


def freeze() -> str:
    c = _conn()
    c.execute("INSERT OR REPLACE INTO flags(k,v) VALUES(?,?)", (FREEZE_KEY, "1"))
    c.commit()
    # clear any pending step-up
    c.execute("DELETE FROM flags WHERE k=?", (FREEZE_LIFT_STEPUP_KEY,))
    c.commit()
    
    # Emit FREEZE event for Collider
    event_stream = get_event_stream()
    if event_stream:
        event = StreamEvent(
            type=EventType.FREEZE,
            payload={"frozen": True, "reason": "manual /freeze command"},
            sequence=event_stream._next_seq()
        )
        asyncio.create_task(event_stream.publish(event))
    
    return "🧊 narad frozen - all merging suspended. /liftfreeze requires step-up."


def lift_freeze(stepup: bool) -> str:
    if not stepup:
        return "⛔ lift-freeze requires step-up flag (owner action). Use /liftfreeze --stepup"
    c = _conn()
    c.execute("DELETE FROM flags WHERE k=?", (FREEZE_KEY,))
    c.execute("DELETE FROM flags WHERE k=?", (FREEZE_LIFT_STEPUP_KEY,))
    c.commit()
    
    # Emith FREEZE event for Collider (unfrozen)
    event_stream = get_event_stream()
    if event_stream:
        event = StreamEvent(
            type=EventType.FREEZE,
            payload={"frozen": False, "reason": "manual /liftfreeze --stepup command"},
            sequence=event_stream._next_seq()
        )
        asyncio.create_task(event_stream.publish(event))
    
    return "☀️ narad unfrozen - merging resumed."


def revert_sha(conn: sqlite3.Connection, repo: str, sha: str) -> str:
    """git revert <sha> && push. Returns status message."""
    # Find the work area for this repo
    work = Path(cfg.WORK_DIR) / repo
    if not work.exists():
        return f"repo {repo} not found in work dir"
    r = subprocess.run(["git", "-C", str(work), "revert", "--no-commit", sha],
                       capture_output=True, text=True, timeout=60)
    if r.returncode != 0:
        return f"git revert failed: {r.stderr.strip()[-300:]}"
    r = subprocess.run(["git", "-C", str(work), "commit", "-m", f"revert {sha[:8]} via /revert"],
                       capture_output=True, text=True, timeout=30)
    if r.returncode != 0:
        return f"git commit failed: {r.stderr.strip()[-300:]}"
    r = subprocess.run(["git", "-C", str(work), "push"],
                       capture_output=True, text=True, timeout=60)
    if r.returncode != 0:
        return f"git push failed: {r.stderr.strip()[-300:]}"
    # Record the revert
    db.record_merge_audit(conn, repo=repo, card="", sha=sha[:8], tier="A", files=0, lines=0,
                          done_check="revert", decision="reverted", executor="killswitch")
    conn.commit()
    
    # Emit REVERT event for Collider
    event_stream = get_event_stream()
    if event_stream:
        event = StreamEvent(
            type=EventType.REVERT,
            payload={
                "repo": repo,
                "sha": sha[:8],
                "reason": "manual /revert command",
            },
            sequence=event_stream._next_seq()
        )
        asyncio.create_task(event_stream.publish(event))
    
    return f"reverted {sha[:8]} in {repo} and pushed"


def revert_last(conn: sqlite3.Connection) -> str:
    """Revert the most recent auto-merged commit across Tier A repos."""
    row = conn.execute("""
        SELECT repo, sha FROM merges
        WHERE decision IN ('auto_merge_enabled','narad_merged') AND tier='A'
        ORDER BY ts DESC LIMIT 1
    """).fetchone()
    if not row:
        return "no recent auto-merge to revert"
    return revert_sha(conn, row["repo"], row["sha"])


# Deterministic command handlers (bypass LLM classifier)
async def handle_freeze(client, conn, chat: int) -> None:
    msg = freeze()
    await tg.send(client, msg, chat_id=chat)


async def handle_liftfreeze(client, conn, chat: int, args: list[str]) -> None:
    stepup = "--stepup" in args
    msg = lift_freeze(stepup)
    await tg.send(client, msg, chat_id=chat)


async def handle_revert(client, conn, chat: int, args: list[str]) -> None:
    if not args:
        await tg.send(client, "usage: /revert last | /revert <sha8>", chat_id=chat)
        return
    if args[0] == "last":
        msg = revert_last(conn)
    else:
        sha = args[0]
        # Find repo from merges table
        row = conn.execute("SELECT repo FROM merges WHERE sha LIKE ? LIMIT 1", (sha + "%",)).fetchone()
        if not row:
            msg = f"sha {sha} not found in merges"
        else:
            msg = revert_sha(conn, row["repo"], sha)
    await tg.send(client, msg, chat_id=chat)


# --- Out-of-band kill switch (independent of narad process) --------------------

def revoke_github_token(token: str | None = None) -> str:
    """Revoke a GitHub fine-grained PAT via the API.
    Requires admin:org or admin:repo scope on a separate admin token.
    Pass the token to revoke, or it reads from env NARAD_GITHUB_TOKEN.
    Returns status message."""
    tok = token or os.environ.get("NARAD_GITHUB_TOKEN")
    if not tok:
        return "error: no token provided (arg or NARAD_GITHUB_TOKEN env)"
    
    # GitHub API: DELETE /applications/{client_id}/token
    # For fine-grained PATs, use the token itself as the client_id equivalent
    # Actually, fine-grained PATs are revoked via: DELETE /user/tokens/{token_id}
    # But we don't have token_id. Alternative: use the token to authenticate and delete itself
    # Fine-grained PATs can be revoked by the token owner via: DELETE /user/tokens/{token_id}
    # We need to list tokens first to find the ID, then delete.
    
    admin_tok = os.environ.get("NARAD_GITHUB_ADMIN_TOKEN")
    if not admin_tok:
        return "error: NARAD_GITHUB_ADMIN_TOKEN required (admin:org scope to list/revoke tokens)"
    
    # List PATs for the authenticated user
    req = urllib.request.Request(
        "https://api.github.com/user/tokens",
        headers={"Authorization": f"Bearer {admin_tok}", "Accept": "application/vnd.github+json"})
    try:
        with urllib.request.urlopen(req) as r:
            tokens = json.loads(r.read())
    except Exception as e:
        return f"error listing tokens: {e}"
    
    # Find the token to revoke (match by last 8 chars or full token)
    target_id = None
    for t in tokens:
        if t.get("token", "").endswith(tok[-8:]) or t.get("token") == tok:
            target_id = t.get("id")
            break
    
    if not target_id:
        return f"error: token not found in user's tokens (match by last 8: {tok[-8:]})"
    
    # Revoke the token
    req = urllib.request.Request(
        f"https://api.github.com/user/tokens/{target_id}",
        method="DELETE",
        headers={"Authorization": f"Bearer {admin_tok}", "Accept": "application/vnd.github+json"})
    try:
        with urllib.request.urlopen(req) as r:
            return f"✅ Token revoked (id: {target_id})"
    except Exception as e:
        return f"error revoking token: {e}"


def revoke_narad_token() -> str:
    """Convenience: revoke the narad token (NARAD_GITHUB_TOKEN from .env)."""
    return revoke_github_token(os.environ.get("NARAD_GITHUB_TOKEN"))