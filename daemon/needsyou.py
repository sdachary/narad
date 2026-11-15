"""Needs-you panel (U-8, X-2, X-3): live panel feed, daily ping (max 1/day, only if
waiting, ≤7 lines), Tier B auto-drop after 7 days untapped. State in DB.
G7: deploy results tracking (version + URL)."""
import asyncio
import sqlite3
import time

import daemon.telegram as tg
from daemon import db
from daemon.api import get_event_stream, StreamEvent, EventType

SCHEMA = """
CREATE TABLE IF NOT EXISTS needs_you(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repo TEXT NOT NULL, card TEXT NOT NULL, sha TEXT NOT NULL,
  tier TEXT NOT NULL, action TEXT NOT NULL, created REAL NOT NULL,
  state TEXT DEFAULT 'waiting',  -- waiting|merged|dropped|reverted|deployed
  deploy_version TEXT, deploy_url TEXT
);
CREATE TABLE IF NOT EXISTS daily_ping(
  date TEXT PRIMARY KEY, sent INTEGER DEFAULT 0, lines INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_needs_you_repo_state ON needs_you(repo, state);
CREATE INDEX IF NOT EXISTS idx_needs_you_created ON needs_you(created);
"""


def _conn() -> sqlite3.Connection:
    return db.open_db()


def init_schema() -> None:
    c = _conn()
    c.executescript(SCHEMA)
    c.commit()


def add_waiting(repo: str, card: str, sha: str, tier: str, action: str) -> int:
    """Add a card to the needs-you panel. Returns row id."""
    c = _conn()
    cur = c.execute("""INSERT INTO needs_you(repo, card, sha, tier, action, created, state)
                       VALUES(?,?,?,?,?,?,?)""",
                     (repo, card, sha, tier, action, time.time(), "waiting"))
    c.commit()
    row_id = cur.lastrowid
    
    # Emit NEEDS_YOU_UPDATE event for Collider
    event_stream = get_event_stream()
    if event_stream:
        event = StreamEvent(
            type=EventType.NEEDS_YOU,
            payload={
                "items": [{
                    "id": row_id,
                    "repo": repo,
                    "card": card,
                    "sha": sha[:8],
                    "tier": tier,
                    "action": action,
                    "created": time.time(),
                    "state": "waiting"
                }]
            },
            sequence=event_stream._next_seq()
        )
        asyncio.create_task(event_stream.publish(event))
    return row_id


def update_state(nid: int, state: str) -> bool:
    c = _conn()
    cur = c.execute("UPDATE needs_you SET state=? WHERE id=?", (state, nid))
    c.commit()
    if cur.rowcount > 0:
        # Emit NEEDS_YOU_UPDATE event for Collider
        event_stream = get_event_stream()
        if event_stream:
            event = StreamEvent(
                type=EventType.NEEDS_YOU,
                payload={
                    "items": [{
                        "id": nid,
                        "state": state,
                    }]
                },
                sequence=event_stream._next_seq()
            )
            asyncio.create_task(event_stream.publish(event))
    return cur.rowcount > 0


def get_waiting(limit: int = 20) -> list[sqlite3.Row]:
    c = _conn()
    c.row_factory = sqlite3.Row
    return c.execute("""
        SELECT id, repo, card, sha, tier, action, created, state
        FROM needs_you WHERE state='waiting'
        ORDER BY created ASC LIMIT ?
    """, (limit,)).fetchall()


def get_recent_dropped(limit: int = 10) -> list[sqlite3.Row]:
    c = _conn()
    c.row_factory = sqlite3.Row
    return c.execute("""
        SELECT id, repo, card, sha, tier, action, created, state
        FROM needs_you WHERE state='dropped'
        ORDER BY created DESC LIMIT ?
    """, (limit,)).fetchall()


def auto_drop_tier_b() -> int:
    """Drop Tier B branches that have been waiting >7 days. Returns count dropped."""
    cutoff = time.time() - 7 * 86400
    c = _conn()
    c.row_factory = sqlite3.Row
    rows = c.execute("""
        SELECT id, repo, card, sha FROM needs_you
        WHERE state='waiting' AND tier='B' AND created < ?
    """, (cutoff,)).fetchall()
    for r in rows:
        c.execute("UPDATE needs_you SET state='dropped' WHERE id=?", (r["id"],))
        # Could also delete the branch via gitops, but X-2 says "auto-drop" = remove from panel
    c.commit()
    return len(rows)


def _today() -> str:
    return time.strftime("%Y-%m-%d")


def can_send_daily_ping() -> bool:
    """Check if we can send today's ping (not sent yet)."""
    c = _conn()
    row = c.execute("SELECT sent FROM daily_ping WHERE date=?", (_today(),)).fetchone()
    return row is None or row[0] == 0


def record_ping_sent(lines: int) -> None:
    c = _conn()
    c.execute("INSERT OR REPLACE INTO daily_ping(date, sent, lines) VALUES(?,1,?)",
              (_today(), lines))
    c.commit()


def format_panel_lines(rows: list[sqlite3.Row]) -> list[str]:
    """Format needs-you rows for panel/ping. Verb-first, ≤7 lines."""
    lines = []
    for r in rows[:7]:
        if r["state"] == "deployed":
            verb = "deployed"
            extra = f" — v{r['deploy_version']} → {r['deploy_url']}" if r["deploy_version"] and r["deploy_url"] else ""
        else:
            verb = {"merged": "merged (auto)", "dropped": "fell back", "waiting": "awaiting tap"}.get(r["state"], r["state"])
            extra = ""
        sha8 = r["sha"][:8]
        action = r["action"][:30] if r["action"] else "no action"
        lines.append(f"{verb}  {r['repo']}@{sha8} — {action}{extra}")
    return lines


async def send_daily_ping(client) -> bool:
    """Send daily ping if there's waiting items and we haven't sent today."""
    if not can_send_daily_ping():
        return False
    waiting = get_waiting()
    if not waiting:
        return False
    lines = format_panel_lines(waiting)
    if not lines:
        return False
    text = "\n".join(lines)
    try:
        # Send to first allowed user (or all?)
        await tg.send(client, text)
        record_ping_sent(len(lines))
        return True
    except Exception:
        return False


def add_deploy_result(repo: str, card: str, sha: str, version: str, url: str) -> int:
    """Record a successful deploy result for the needs-you panel.
    Updates the waiting card to 'deployed' state with version + URL."""
    c = _conn()
    # Find the waiting card for this repo+sha
    row = c.execute("""
        SELECT id FROM needs_you
        WHERE repo=? AND card=? AND sha=? AND state='waiting'
        ORDER BY created DESC LIMIT 1
    """, (repo, card, sha)).fetchone()
    if row:
        c.execute("""
            UPDATE needs_you SET state='deployed', deploy_version=?, deploy_url=?
            WHERE id=?
        """, (version, url, row["id"]))
    else:
        # Create new entry if not found
        cur = c.execute("""
            INSERT INTO needs_you(repo, card, sha, tier, action, created, state, deploy_version, deploy_url)
            VALUES(?,?,?,'A','deploy',?,'deployed',?,?)
        """, (repo, card, sha, time.time(), version, url))
        row = {"id": cur.lastrowid}
    c.commit()
    
    # Emit NEEDS_YOU_UPDATE event for Collider (deployed state)
    event_stream = get_event_stream()
    if event_stream:
        row_id = row["id"]
        event = StreamEvent(
            type=EventType.NEEDS_YOU,
            payload={
                "items": [{
                    "id": row_id,
                    "repo": repo,
                    "card": card,
                    "sha": sha[:8],
                    "tier": tier if 'tier' in locals() else 'A',
                    "action": "deploy",
                    "created": time.time(),
                    "state": "deployed",
                    "deploy_version": version,
                    "deploy_url": url,
                }]
            },
            sequence=event_stream._next_seq()
        )
        asyncio.create_task(event_stream.publish(event))
    return row["id"]