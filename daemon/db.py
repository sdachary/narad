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
-- One row per workflow_id, so republishing updates the page it already made
-- instead of creating a second one (KAN-272).
CREATE TABLE IF NOT EXISTS notion_pages(
  workflow_id TEXT PRIMARY KEY, page_id TEXT NOT NULL, url TEXT,
  template TEXT, blocks INTEGER, published REAL NOT NULL, updated REAL NOT NULL);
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
CREATE TABLE IF NOT EXISTS executor_claims(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  executor_id TEXT NOT NULL,
  run_id INTEGER NOT NULL,
  claimed_at REAL NOT NULL,
  reported_at REAL,
  outcome TEXT,
  report TEXT,
  FOREIGN KEY(run_id) REFERENCES runs(id)
);
CREATE INDEX IF NOT EXISTS idx_executor_claims_executor ON executor_claims(executor_id);
CREATE INDEX IF NOT EXISTS idx_executor_claims_run ON executor_claims(run_id);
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
    # Agent-loop columns used by daemon/orchestrator.py. The state.py-managed
    # live DB has a different runs schema; additive-only so both coexist.
    for col, typ in (("notion_id", "TEXT"), ("title", "TEXT"), ("status_in", "TEXT"),
                     ("started", "REAL"), ("finished", "REAL"), ("notes", "TEXT")):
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


def notion_page_for(conn: sqlite3.Connection, workflow_id: str):
    """The page this workflow already published, or None."""
    return conn.execute(
        "SELECT page_id, url FROM notion_pages WHERE workflow_id = ?", (workflow_id,)
    ).fetchone()


def record_notion_page(conn: sqlite3.Connection, workflow_id: str, page_id: str,
                       url: str, template: str, blocks: int) -> None:
    """Remember the page for a workflow, replacing any earlier row."""
    now = time.time()
    conn.execute(
        """INSERT INTO notion_pages (workflow_id, page_id, url, template, blocks, published, updated)
           VALUES (?,?,?,?,?,?,?)
           ON CONFLICT(workflow_id) DO UPDATE SET
             page_id = excluded.page_id, url = excluded.url, template = excluded.template,
             blocks = excluded.blocks, updated = excluded.updated""",
        (workflow_id, page_id, url, template, blocks, now, now),
    )
    conn.commit()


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


def has_pending_approval(conn, notion_id) -> bool:
    return conn.execute(
        "SELECT 1 FROM approvals WHERE notion_id=? AND state='pending' LIMIT 1",
        (notion_id,)).fetchone() is not None


def latest_approval(conn, notion_id, action=None, state=None):
    q = "SELECT * FROM approvals WHERE notion_id=?"
    args = [notion_id]
    if action:
        q += " AND action=?"
        args.append(action)
    if state:
        q += " AND state=?"
        args.append(state)
    return conn.execute(q + " ORDER BY id DESC LIMIT 1", args).fetchone()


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




def claim_task(conn, executor_id: str, run_id: int) -> dict:
    """Claim a task for an executor. Returns the claim record or error."""
    # Check if run exists and is claimable
    run = conn.execute("SELECT * FROM runs WHERE id=?", (run_id,)).fetchone()
    if not run:
        return {"ok": False, "error": f"run {run_id} not found"}
    
    # Check if already claimed
    existing = conn.execute(
        "SELECT * FROM executor_claims WHERE run_id=? AND reported_at IS NULL",
        (run_id,)
    ).fetchone()
    if existing:
        return {"ok": False, "error": f"run {run_id} already claimed by {existing['executor_id']}"}
    
    # Create claim
    now = time.time()
    conn.execute(
        "INSERT INTO executor_claims (executor_id, run_id, claimed_at) VALUES (?,?,?)",
        (executor_id, run_id, now)
    )
    conn.commit()
    
    claim_id = conn.execute("SELECT last_insert_rowid()").fetchone()[0]
    return {"ok": True, "claim_id": claim_id, "executor_id": executor_id, "run_id": run_id, "claimed_at": now}


def report_task(conn, executor_id: str, run_id: int, outcome: str, report: str = "") -> dict:
    """Report the result of a claimed task."""
    claim = conn.execute(
        "SELECT * FROM executor_claims WHERE executor_id=? AND run_id=? AND reported_at IS NULL",
        (executor_id, run_id)
    ).fetchone()
    if not claim:
        return {"ok": False, "error": f"no active claim for executor {executor_id} on run {run_id}"}
    
    now = time.time()
    conn.execute(
        "UPDATE executor_claims SET reported_at=?, outcome=?, report=? WHERE id=?",
        (now, outcome, report[:5000], claim["id"])
    )
    
    # Also update the run
    conn.execute(
        "UPDATE runs SET finished=?, outcome=?, notes=? WHERE id=?",
        (now, outcome, report[:1000], run_id)
    )
    conn.commit()
    
    return {"ok": True, "claim_id": claim["id"], "reported_at": now}


def get_executor_claims(conn, executor_id: str) -> list:
    """Get all claims for an executor."""
    return conn.execute(
        "SELECT * FROM executor_claims WHERE executor_id=? ORDER BY claimed_at DESC",
        (executor_id,)
    ).fetchall()


def get_pending_claims(conn) -> list:
    """Get all pending (unreported) claims."""
    return conn.execute(
        "SELECT ec.*, r.title, r.repo FROM executor_claims ec "
        "JOIN runs r ON r.id = ec.run_id "
        "WHERE ec.reported_at IS NULL ORDER BY ec.claimed_at"
    ).fetchall()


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
