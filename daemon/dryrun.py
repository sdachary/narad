"""Dry-run qualifier (G5, M4/§4.7/§4.8): the first qualified merges of each
Tier A repo are announce-only ("would have merged"); the owner marks each
agree/disagree via Telegram (/agree /disagree <sha8>); a repo goes live at
>= 90% agreement (>= 9 of 10 marks); >= 2 owner reverts in 7 days suspends it
back to dry-run. State: MEMORY_DIR/dryrun_<repo>.jsonl, one line per mark.
"""
import json
import time
from pathlib import Path

import daemon.config as cfg
from daemon.api import get_event_stream, StreamEvent, EventType

N = 10                 # marks needed before a repo can qualify
LIVE_RATE = 0.9        # >= 9/10 agree
REVERT_SUSPEND = 2     # reverts in window that suspend Tier A
REVERT_WINDOW = 7 * 86400


def _path(repo: str) -> Path:
    return Path(cfg.MEMORY_DIR) / f"dryrun_{repo}.jsonl"


def marks(repo: str) -> list[dict]:
    p = _path(repo)
    try:
        return [json.loads(l) for l in p.read_text().splitlines() if l.strip()]
    except (OSError, ValueError):
        return []


def record(repo: str, sha: str, agree: bool) -> bool:
    """Append one owner mark. False if that sha is already marked."""
    Path(cfg.MEMORY_DIR).mkdir(parents=True, exist_ok=True)
    rows = marks(repo)
    if any(r.get("sha") == sha[:8] for r in rows):
        return False
    rows.append({"sha": sha[:8], "agree": bool(agree), "ts": time.time()})
    _path(repo).write_text("\n".join(json.dumps(r) for r in rows) + "\n")
    
    # Emit DRYRUN_MARK event for Collider
    event_stream = get_event_stream()
    if event_stream:
        agree_n, n = agree_count(repo)
        event = StreamEvent(
            type=EventType.DRYRUN_MARK,
            payload={
                "repo": repo,
                "sha": sha[:8],
                "agree": agree,
                "agree_count": agree_n,
                "total_count": n,
                "qualified": qualified(repo),
            },
            sequence=event_stream._next_seq()
        )
        # Fire and forget
        import asyncio
        asyncio.create_task(event_stream.publish(event))
    return True


def record_for_sha(conn, sha: str, agree: bool) -> tuple[str, bool] | None:
    """Mark by sha8, resolving the repo from the dry-run merges row."""
    row = conn.execute(
        "SELECT repo FROM merges WHERE sha LIKE ? AND decision='dry-run-would-merge' LIMIT 1",
        (sha[:8] + "%",)).fetchone()
    if row is None:
        return None
    repo = row["repo"]
    success = record(repo, sha, agree)
    return (repo, success) if success else (repo, False)


def agree_count(repo: str) -> tuple[int, int]:
    rows = marks(repo)
    return sum(1 for r in rows if r.get("agree")), len(rows)


def qualified(repo: str) -> bool:
    agree, n = agree_count(repo)
    return n >= N and agree / n >= LIVE_RATE


def reverts_recent(conn, repo: str, days: int = REVERT_WINDOW) -> int:
    return conn.execute(
        "SELECT COUNT(*) FROM merges WHERE repo=? AND decision='reverted' AND ts>=?",
        (repo, time.time() - days)).fetchone()[0]


def status(conn, repo: str) -> tuple[str, str]:
    """('live'|'dry-run'|'suspended', why)."""
    if reverts_recent(conn, repo) >= REVERT_SUSPEND:
        return "suspended", f"{REVERT_SUSPEND}+ owner reverts this week"
    if qualified(repo):
        agree, n = agree_count(repo)
        return "live", f"owner agreement {agree}/{n}"
    agree, n = agree_count(repo)
    return "dry-run", f"qualification {n}/{N}"
