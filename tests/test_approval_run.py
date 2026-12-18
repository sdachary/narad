"""P0 approval gate: plan -> approve -> explicit /run; never a direct merge."""
import asyncio
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import daemon.config as cfg
import daemon.db as db
from daemon import commands

SCHEMA = """
CREATE TABLE runs(id INTEGER PRIMARY KEY, notion_id TEXT, title TEXT, status_in TEXT,
  started REAL, finished REAL, outcome TEXT, notes TEXT, repo TEXT);
CREATE TABLE approvals(id INTEGER PRIMARY KEY AUTOINCREMENT, notion_id TEXT, action TEXT,
  detail TEXT, state TEXT DEFAULT 'pending', created REAL);
CREATE TABLE events(ts REAL, kind TEXT, text TEXT);
CREATE TABLE flags(k TEXT PRIMARY KEY, v TEXT);
"""


def _conn():
    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    conn.executescript(SCHEMA)
    return conn


def _approve(conn, key="KAN-1", state="approved"):
    db.add_approval(conn, key, "execute", "plan")
    aid = db.latest_approval(conn, key)["id"]
    if state:
        db.resolve_approval(conn, aid, state)
    return aid


class _Resp:
    def raise_for_status(self):
        pass


class FakeClient:
    def __init__(self):
        self.sent = []

    async def post(self, url, json=None, **kwargs):
        self.sent.append(json or {})
        return _Resp()


def test_run_requires_an_approved_approval():
    out = asyncio.run(commands.execute(_conn(), {"paused": False}, "run", "KAN-1"))
    assert out["ok"] is False
    assert "no approved" in out["reply"]


def test_run_fails_closed_when_frozen_or_paused():
    conn = _conn()
    _approve(conn)
    db.set_flag(conn, "global_freeze", "1")
    out = asyncio.run(commands.execute(conn, {"paused": False}, "run", "kan-1"))
    assert out["ok"] is False and "FROZEN" in out["reply"]

    conn2 = _conn()
    _approve(conn2)
    out = asyncio.run(commands.execute(conn2, {"paused": True}, "run", "KAN-1"))
    assert out["ok"] is False and "paused" in out["reply"]


def test_resolve_only_queues_intent_and_never_executes():
    conn = _conn()
    aid = _approve(conn, state=None)
    client = FakeClient()
    saved = (cfg.TG_ALLOWED, cfg.TG_TOKEN)
    cfg.TG_ALLOWED, cfg.TG_TOKEN = [1], "test"
    try:
        out = asyncio.run(commands.execute(conn, {"paused": False}, "approve",
                                           str(aid), client=client))
    finally:
        cfg.TG_ALLOWED, cfg.TG_TOKEN = saved
    assert out["ok"] is True
    assert db.latest_approval(conn, "KAN-1", state="approved")["id"] == aid
    assert conn.execute("SELECT COUNT(*) FROM runs").fetchone()[0] == 0
    assert any("queued for next" in m["text"] for m in client.sent)


def test_frozen_approval_is_recorded_but_not_queued():
    conn = _conn()
    aid = _approve(conn, state=None)
    db.set_flag(conn, "global_freeze", "1")
    client = FakeClient()
    saved = (cfg.TG_ALLOWED, cfg.TG_TOKEN)
    cfg.TG_ALLOWED, cfg.TG_TOKEN = [1], "test"
    try:
        out = asyncio.run(commands.execute(conn, {"paused": False}, "approve",
                                           str(aid), client=client))
    finally:
        cfg.TG_ALLOWED, cfg.TG_TOKEN = saved
    assert out["ok"] is True
    assert db.latest_approval(conn, "KAN-1", state="approved")["id"] == aid
    assert conn.execute("SELECT COUNT(*) FROM runs").fetchone()[0] == 0
    assert any("frozen" in m["text"] for m in client.sent)


def test_approved_todo_card_executes_instead_of_replanning(monkeypatch, tmp_path):
    """The legacy To Do re-plan branch must not swallow an approved execution."""
    import daemon.jira_autonomous as ja
    import daemon.killswitch as ks
    import daemon.orchestrator as orch

    conn = _conn()
    _approve(conn)
    seen = {}

    async def fake_execute(task, *, approved, runner, jira):
        seen.update(approved=approved, key=task.key)
        return {"state": "pushed", "branch": "narad/kan-1", "output": "ok", "key": task.key}

    async def noop(*args, **kwargs):
        return None

    monkeypatch.setattr(ja, "execute_task", fake_execute)
    monkeypatch.setattr(orch, "_emit_run_event", noop)
    monkeypatch.setattr(orch, "_safe_telegram_send", noop)
    monkeypatch.setattr(ks, "is_frozen", lambda: False)
    monkeypatch.setattr(orch.executor, "resolve_repos", lambda title, desc: ["narad"])
    monkeypatch.setattr(cfg, "MEMORY_DIR", str(tmp_path))

    page = {"id": "KAN-1", "title": "t", "desc": "", "status": "To Do"}
    asyncio.run(orch.act(None, conn, page))

    assert seen == {"approved": True, "key": "KAN-1"}
    assert db.latest_approval(conn, "KAN-1", state="consumed") is not None
    assert conn.execute("SELECT outcome FROM runs ORDER BY id DESC LIMIT 1").fetchone()[0] == "ok"
