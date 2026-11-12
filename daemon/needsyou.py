"""Needs-you panel (U-8, X-2, X-3): live panel feed, daily ping (max 1/day, only if
waiting, ≤7 lines), Tier B auto-drop after 7 days untapped. State in DB."""
import sqlite3
import time
from pathlib import Path

import daemon.config as cfg
import daemon.db as db
import daemon.telegram as tg
import daemon.gitops as gitops

SCHEMA = """
CREATE TABLE IF NOT EXISTS needs_you(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repo TEXT NOT NULL, card TEXT NOT NULL, sha TEXT NOT NULL,
  tier TEXT NOT NULL, action TEXT NOT NULL, created REAL NOT NULL,
  state TEXT DEFAULT 'waiting'  -- waiting|merged|dropped|reverted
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
    return cur.lastrowid


def update_state(nid: int, state: str) -> bool:
    c = _conn()
    cur = c.execute("UPDATE needs_you SET state=? WHERE id=?", (state, nid))
    c.commit()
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
        verb = {"merged": "merged (auto)", "dropped": "fell back", "waiting": "awaiting tap"}.get(r["state"], r["state"])
        sha8 = r["sha"][:8]
        action = r["action"][:30] if r["action"] else "no action"
        lines.append(f"{verb}  {r['repo']}@{sha8} — {action}")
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