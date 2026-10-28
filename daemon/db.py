import json
import sqlite3
import time
from pathlib import Path

import daemon.config as cfg

SCHEMA = """
CREATE TABLE IF NOT EXISTS runs(
  id INTEGER PRIMARY KEY, notion_id TEXT, title TEXT, status_in TEXT,
  started REAL, finished REAL, outcome TEXT, notes TEXT);
CREATE TABLE IF NOT EXISTS approvals(
  id INTEGER PRIMARY KEY AUTOINCREMENT, notion_id TEXT, action TEXT,
  detail TEXT, state TEXT DEFAULT 'pending', created REAL);
CREATE TABLE IF NOT EXISTS events(
  ts REAL, kind TEXT, text TEXT);
"""


def open_db() -> sqlite3.Connection:
    conn = sqlite3.connect(cfg.DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.executescript(SCHEMA)
    return conn


def log_event(conn: sqlite3.Connection, kind: str, text: str) -> None:
    conn.execute("INSERT INTO events VALUES (?,?,?)", (time.time(), kind, text[:500]))
    conn.commit()


def start_run(conn, notion_id, title, status_in) -> int:
    conn.execute("INSERT INTO runs (notion_id,title,status_in,started) VALUES (?,?,?,?)",
                 (notion_id, title, status_in, time.time()))
    conn.commit()
    return conn.execute("SELECT last_insert_rowid()").fetchone()[0]


def finish_run(conn, run_id, outcome, notes=""):
    conn.execute("UPDATE runs SET finished=?, outcome=?, notes=? WHERE id=?",
                 (time.time(), outcome, notes[:1000], run_id))
    conn.commit()


def add_approval(conn, notion_id, action, detail) -> int:
    conn.execute("INSERT INTO approvals (notion_id,action,detail,created) VALUES (?,?,?,?)",
                 (notion_id, action, detail[:2000], time.time()))
    conn.commit()
    return conn.execute("SELECT last_insert_rowid()").fetchone()[0]


def pending_approvals(conn) -> list[sqlite3.Row]:
    # ponytail: first-pending-only for v1; parallel approvals when they actually conflict
    return conn.execute(
        "SELECT * FROM approvals WHERE state='pending' ORDER BY id LIMIT 1").fetchall()


def resolve_approval(conn, approval_id, state) -> None:
    conn.execute("UPDATE approvals SET state=? WHERE id=?", (state, approval_id))
    conn.commit()


def append_lesson(summary: str, meta: dict | None = None) -> None:
    p = Path(cfg.MEMORY_DIR).expanduser()
    p.mkdir(parents=True, exist_ok=True)
    rec = {"ts": time.time(), "lesson": summary, **(meta or {})}
    with (p / "lessons.jsonl").open("a") as f:
        f.write(json.dumps(rec) + "\n")
