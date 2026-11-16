import json
import logging
import sqlite3
import time
from pathlib import Path

import daemon.config as cfg

# Module-level connection cache for connection pooling
_conn = None


SCHEMA = """
CREATE TABLE IF NOT EXISTS runs(
  id INTEGER PRIMARY KEY, notion_id TEXT, title TEXT, status_in TEXT,
  started REAL, finished REAL, outcome TEXT, notes TEXT, repo TEXT);
CREATE TABLE IF NOT EXISTS approvals(
  id INTEGER PRIMARY KEY AUTOINCREMENT, notion_id TEXT, action TEXT,
  detail TEXT, state TEXT DEFAULT 'pending', created REAL);
CREATE TABLE IF NOT EXISTS events(
  ts REAL, kind TEXT, text TEXT);
CREATE TABLE IF NOT EXISTS flags(
  k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS merges(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repo TEXT NOT NULL,
  card TEXT NOT NULL,
  sha TEXT NOT NULL,
  tier TEXT NOT NULL,
  files INTEGER NOT NULL,
  lines INTEGER NOT NULL,
  done_check TEXT NOT NULL,
  decision TEXT NOT NULL,
  executor TEXT NOT NULL,
  ts REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS watch_retries(
  ref TEXT PRIMARY KEY, count INTEGER DEFAULT 0, updated REAL);
-- R6: Self-Improvement Loop tables
CREATE TABLE IF NOT EXISTS improvement_proposals(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  notion_id TEXT,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  diff TEXT,
  status TEXT DEFAULT 'draft', -- draft, proposed, reviewing, approved, rejected, merged
  kind TEXT, -- bugfix, feature, refactor, docs, perf, security, chore
  priority INTEGER DEFAULT 3, -- 1=critical, 2=high, 3=medium, 4=low
  created REAL NOT NULL,
  updated REAL,
  reviewed_by TEXT,
  review_notes TEXT,
  merged_at REAL,
  merged_sha TEXT
);
CREATE TABLE IF NOT EXISTS proposal_reviews(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  proposal_id INTEGER NOT NULL,
  reviewer TEXT NOT NULL,
  decision TEXT NOT NULL, -- approve, reject, request_changes
  notes TEXT,
  created REAL NOT NULL,
  FOREIGN KEY(proposal_id) REFERENCES improvement_proposals(id)
);
"""

# additive-only migrations for DBs created before the column existed
RUN_COLUMNS = (("repo", "TEXT"), ("push_sha", "TEXT"), ("branch", "TEXT"),
               ("verify_status", "TEXT"), ("merged_sha", "TEXT"), ("merged_at", "REAL"),
               ("vetoed", "INTEGER DEFAULT 0"), ("reverted_sha", "TEXT"),
               ("touched_protected", "INTEGER DEFAULT 0"), ("diff_stats", "TEXT"),
               ("pushed_at", "REAL"))


def open_db() -> sqlite3.Connection:
    global _conn
    if _conn is None:
        _conn = sqlite3.connect(cfg.DB_PATH, check_same_thread=False)
        _conn.execute("PRAGMA journal_mode=WAL")
        # Log WAL mode activation
        current_mode = _conn.execute("PRAGMA journal_mode").fetchone()[0]
        log = logging.getLogger("narad.db")
        log.info(f"WAL mode activated: {current_mode}")
    _conn.row_factory = sqlite3.Row
    migrate(_conn)
    return _conn


def migrate(conn: sqlite3.Connection) -> None:
    """Schema + additive columns; safe to run on every boot and on an old DB."""
    conn.executescript(SCHEMA)
    for col, typ in RUN_COLUMNS:
        try:
            conn.execute(f"ALTER TABLE runs ADD COLUMN {col} {typ}")
        except sqlite3.OperationalError:
            pass
    conn.commit()


def get_flag(conn: sqlite3.Connection, key: str) -> str:
    r = conn.execute("SELECT v FROM flags WHERE k=?", (key,)).fetchone()
    return r["v"] if r else ""


def set_flag(conn: sqlite3.Connection, key: str, value: str) -> None:
    conn.execute("INSERT INTO flags(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v",
                 (key, value))
    conn.commit()


def stats(conn: sqlite3.Connection) -> dict:
    """The failure-asymmetry measure (spec T2): green runs that were later vetoed/reverted."""
    def one(sql):
        return conn.execute(sql).fetchone()["c"]
    return {
        "runs": one("SELECT COUNT(*) c FROM runs"),
        "verify_green": one("SELECT COUNT(*) c FROM runs WHERE verify_status='green'"),
        "pushed": one("SELECT COUNT(*) c FROM runs WHERE push_sha IS NOT NULL AND push_sha<>''"),
        "merged": one("SELECT COUNT(*) c FROM runs WHERE merged_sha IS NOT NULL AND merged_sha<>''"),
        "vetoed": one("SELECT COUNT(*) c FROM runs WHERE vetoed=1"),
        "reverted": one("SELECT COUNT(*) c FROM runs WHERE reverted_sha IS NOT NULL AND reverted_sha<>''"),
        "green_but_bad": one("SELECT COUNT(*) c FROM runs WHERE verify_status='green' AND "
                             "(vetoed=1 OR (reverted_sha IS NOT NULL AND reverted_sha<>''))"),
        "touched_protected": one("SELECT COUNT(*) c FROM runs WHERE touched_protected=1"),
    }


def log_event(conn: sqlite3.Connection, kind: str, text: str) -> None:
    conn.execute("INSERT INTO events VALUES (?,?,?)", (time.time(), kind, text[:500]))
    conn.commit()


def start_run(conn, notion_id, title, status_in, repo=None) -> int:
    conn.execute("INSERT INTO runs (notion_id,title,status_in,started,repo) VALUES (?,?,?,?,?)",
                 (notion_id, title, status_in, time.time(), repo))
    conn.commit()
    return conn.execute("SELECT last_insert_rowid()").fetchone()[0]


def last_run_repo(conn, notion_id):
    r = conn.execute("SELECT repo FROM runs WHERE notion_id=? AND repo IS NOT NULL "
                     "ORDER BY id DESC LIMIT 1", (notion_id,)).fetchone()
    return r["repo"] if r else None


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


def record_push(conn, run_id, branch: str, sha: str, protected: int = 0,
                diff_stats: str = "", verify_status: str = "") -> None:
    """A run is on a branch and waiting for the merge window (stage M)."""
    conn.execute("UPDATE runs SET branch=?, push_sha=?, pushed_at=?, touched_protected=?, "
                 "diff_stats=COALESCE(NULLIF(?,''), diff_stats), "
                 "verify_status=COALESCE(NULLIF(?,''), verify_status) WHERE id=?",
                 (branch, sha, time.time(), int(bool(protected)), diff_stats[:2000],
                  verify_status, run_id))
    conn.commit()


def record_merge(conn, run_id, sha: str) -> None:
    conn.execute("UPDATE runs SET merged_sha=?, merged_at=? WHERE id=?",
                 (sha, time.time(), run_id))
    conn.commit()


def record_merge_audit(conn, repo: str, card: str, sha: str, tier: str,
                       files: int, lines: int, done_check: str, decision: str,
                       executor: str) -> None:
    """Record a merge decision in the audit table (G1 §4.5, §10.9)."""
    conn.execute(
        "INSERT INTO merges (repo, card, sha, tier, files, lines, done_check, decision, executor, ts) "
        "VALUES (?,?,?,?,?,?,?,?,?,?)",
        (repo, card, sha, tier, files, lines, done_check, decision, executor, time.time()))
    conn.commit()


def set_veto(conn, run_id, vetoed: int = 1) -> None:
    conn.execute("UPDATE runs SET vetoed=? WHERE id=?", (int(vetoed), run_id))
    conn.commit()


def record_revert(conn, run_id, sha: str) -> None:
    conn.execute("UPDATE runs SET reverted_sha=? WHERE id=?", (sha, run_id))
    conn.commit()


def run_by_id(conn, run_id):
    return conn.execute("SELECT * FROM runs WHERE id=?", (int(run_id),)).fetchone()


def _lessons_path() -> Path:
    return Path(cfg.MEMORY_DIR).expanduser() / "lessons.jsonl"


def _next_seq(path: Path) -> int:
    # ponytail: whole-file scan; lessons.jsonl is one line per run (tens of lines)
    last = 0
    try:
        for line in path.read_text().splitlines():
            try:
                last = max(last, int(json.loads(line).get("seq") or 0))
            except ValueError:
                continue  # a half-written or hand-edited line must not stop the log
    except FileNotFoundError:
        pass
    return last + 1


def append_lesson(summary: str, meta: dict | None = None) -> None:
    p = Path(cfg.MEMORY_DIR).expanduser()
    p.mkdir(parents=True, exist_ok=True)
    path = _lessons_path()
    rec = {"seq": _next_seq(path), "ts": time.time(), "lesson": summary, **(meta or {})}
    with path.open("a") as f:
        f.write(json.dumps(rec) + "\n")


def read_lessons(after: int = 0) -> list[dict]:
    """Read-only feed for the hub (Mem1). `after` is the last seq the caller stored."""
    out = []
    try:
        lines = _lessons_path().read_text().splitlines()
    except FileNotFoundError:
        return []
    for line in lines:
        try:
            rec = json.loads(line)
        except ValueError:
            continue
        if int(rec.get("seq") or 0) > after:
            out.append(rec)
    return out


# R6: Improvement Proposal functions

def create_proposal(conn, title: str, description: str, diff: str = "",
                    kind: str = "feature", priority: int = 3,
                    notion_id: str | None = None) -> int:
    """Create a new improvement proposal."""
    conn.execute("""
        INSERT INTO improvement_proposals (notion_id, title, description, diff, kind, priority, created, updated)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    """, (notion_id, title, description, diff, kind, priority, time.time(), time.time()))
    conn.commit()
    return conn.execute("SELECT last_insert_rowid()").fetchone()[0]


def get_proposal(conn, proposal_id: int) -> sqlite3.Row | None:
    """Get a proposal by ID."""
    return conn.execute("SELECT * FROM improvement_proposals WHERE id=?", (proposal_id,)).fetchone()


def list_proposals(conn, status: str | None = None, kind: str | None = None,
                   limit: int = 50, offset: int = 0) -> list[sqlite3.Row]:
    """List proposals with optional filters."""
    sql = "SELECT * FROM improvement_proposals"
    params = []
    where = []
    if status:
        where.append("status=?")
        params.append(status)
    if kind:
        where.append("kind=?")
        params.append(kind)
    if where:
        sql += " WHERE " + " AND ".join(where)
    sql += " ORDER BY priority ASC, created DESC LIMIT ? OFFSET ?"
    params.extend([limit, offset])
    return conn.execute(sql, params).fetchall()


def update_proposal_status(conn, proposal_id: int, status: str,
                           reviewed_by: str | None = None,
                           review_notes: str | None = None) -> bool:
    """Update proposal status."""
    conn.execute("""
        UPDATE improvement_proposals 
        SET status=?, updated=?, reviewed_by=?, review_notes=?
        WHERE id=?
    """, (status, time.time(), reviewed_by, review_notes, proposal_id))
    conn.commit()
    return conn.total_changes > 0


def add_proposal_review(conn, proposal_id: int, reviewer: str, decision: str,
                        notes: str = "") -> int:
    """Add a review for a proposal."""
    conn.execute("""
        INSERT INTO proposal_reviews (proposal_id, reviewer, decision, notes, created)
        VALUES (?, ?, ?, ?, ?)
    """, (proposal_id, reviewer, decision, notes, time.time()))
    conn.commit()
    return conn.execute("SELECT last_insert_rowid()").fetchone()[0]


def get_proposal_reviews(conn, proposal_id: int) -> list[sqlite3.Row]:
    """Get all reviews for a proposal."""
    return conn.execute("""
        SELECT * FROM proposal_reviews WHERE proposal_id=? ORDER BY created
    """, (proposal_id,)).fetchall()


def mark_proposal_merged(conn, proposal_id: int, sha: str) -> bool:
    """Mark a proposal as merged with the commit SHA."""
    conn.execute("""
        UPDATE improvement_proposals 
        SET status='merged', updated=?, merged_at=?, merged_sha=?
        WHERE id=?
    """, (time.time(), time.time(), sha, proposal_id))
    conn.commit()
    return conn.total_changes > 0


def delete_proposal(conn, proposal_id: int) -> bool:
    """Delete a proposal (and its reviews)."""
    conn.execute("DELETE FROM proposal_reviews WHERE proposal_id=?", (proposal_id,))
    conn.execute("DELETE FROM improvement_proposals WHERE id=?", (proposal_id,))
    conn.commit()
    return conn.total_changes > 0
