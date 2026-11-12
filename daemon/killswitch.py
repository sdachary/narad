"""Kill switches (M5, X-4): /freeze (no step-up), /liftfreeze (step-up required),
/revert last|<sha>. Deterministic, bypass LLM classifier. State in DB flags."""
import sqlite3
import time
from pathlib import Path

import daemon.config as cfg
import daemon.db as db
import daemon.telegram as tg
import daemon.gitops as gitops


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
    return "🧊 narad frozen - all merging suspended. /liftfreeze requires step-up."


def lift_freeze(stepup: bool) -> str:
    if not stepup:
        return "⛔ lift-freeze requires step-up flag (owner action). Use /liftfreeze --stepup"
    c = _conn()
    c.execute("DELETE FROM flags WHERE k=?", (FREEZE_KEY,))
    c.execute("DELETE FROM flags WHERE k=?", (FREEZE_LIFT_STEPUP_KEY,))
    c.commit()
    return "☀️ narad unfrozen - merging resumed."


def revert_sha(conn: sqlite3.Connection, repo: str, sha: str) -> str:
    """git revert <sha> && push. Returns status message."""
    # Find the work area for this repo
    work = Path(cfg.WORK_DIR) / repo
    if not work.exists():
        return f"repo {repo} not found in work dir"
    import subprocess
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