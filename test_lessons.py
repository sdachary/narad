"""Mem1 + facade-read checks: lesson seq, /api/lessons, /api/cards, read-only ask.

No network: Notion and the intent model are replaced in-process.
"""
import json
import os
import sqlite3
import tempfile
import threading

import httpx
from http.server import ThreadingHTTPServer

MEM = tempfile.mkdtemp(prefix="narad-lessons-")
os.environ["NARAD_MEMORY_DIR"] = MEM
os.environ["NARAD_API_TOKEN"] = "test-token-abc"

import daemon.db as db  # noqa: E402
import daemon.intent as intent  # noqa: E402
import daemon.notion as notion  # noqa: E402
import daemon.webui as webui  # noqa: E402

SCHEMA_EXTRA = "CREATE TABLE flags(k TEXT PRIMARY KEY, v TEXT);"


def mem_conn():
    conn = sqlite3.connect(":memory:", check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.executescript("""
      CREATE TABLE runs(id INTEGER PRIMARY KEY, notion_id TEXT, title TEXT, status_in TEXT,
        started REAL, finished REAL, outcome TEXT, notes TEXT, repo TEXT);
      CREATE TABLE approvals(id INTEGER PRIMARY KEY AUTOINCREMENT, notion_id TEXT,
        action TEXT, detail TEXT, state TEXT, created REAL);
      CREATE TABLE events(ts REAL, kind TEXT, text TEXT);
    """ + SCHEMA_EXTRA)
    db.migrate(conn)
    return conn


conn, pause = mem_conn(), {"paused": False}
srv = ThreadingHTTPServer(("127.0.0.1", 0), webui.Handler)
srv.conn, srv.pause = conn, pause
srv.db_state = lambda: {**webui.snapshot(conn), "paused": pause["paused"]}
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f"http://127.0.0.1:{port}"
AUTH = {"Authorization": "Bearer test-token-abc"}


# --- Notion and the intent model are faked; no network leaves the box ---
async def fake_open_tasks(client):
    return [{"id": "p1", "title": "one", "status": "To Do", "desc": "d"},
            {"id": "p2", "title": "two", "status": "Proposed", "desc": "d"}]


notion.fetch_open_tasks = fake_open_tasks


async def fake_intent(client, conn_, chat, text, pause_=None):
    return {"action": "approve", "id": "42"} if "approve" in text else {"action": "status"}


intent.intent = fake_intent

try:
    # --- Mem1: seq is monotonic and the feed is incremental ---
    db.append_lesson("first", {"run_id": 1})
    db.append_lesson("second", {"run_id": 2})
    db.append_lesson("third", {"run_id": 3})
    rows = db.read_lessons(after=0)
    assert [r["seq"] for r in rows] == [1, 2, 3], rows
    assert rows[0]["lesson"] == "first" and rows[0]["run_id"] == 1, rows[0]
    assert [r["seq"] for r in db.read_lessons(after=1)] == [2, 3]
    assert db.read_lessons(after=3) == [], "nothing after the high-water mark"

    with httpx.Client(base_url=BASE, timeout=10) as c:
        r = c.get("/api/lessons?after=1")
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["count"] == 2 and body["high_water"] == 3, body
        assert [x["seq"] for x in body["lessons"]] == [2, 3], body
        assert c.get("/api/lessons?after=99").json()["count"] == 0
        assert c.get("/api/lessons?after=nonsense").json()["count"] == 3, "bad query -> default"

        # --- cards: read through narad, filtered by status ---
        r = c.get("/api/cards")
        assert r.status_code == 200 and r.json()["total"] == 2, r.text
        r = c.get("/api/cards?status=proposed")
        assert r.json()["total"] == 1 and r.json()["cards"][0]["id"] == "p2", r.text

        # --- ask is read-only for the facade ---
        r = c.post("/api/ask", json={"text": "approve card 42", "read_only": True}, headers=AUTH)
        assert r.status_code == 400, r.text  # refused -> not ok
        out = r.json()
        assert out["ok"] is False and "read-only" in out["reply"], out
        assert conn.execute("SELECT COUNT(*) c FROM approvals").fetchone()["c"] == 0, out

        r = c.post("/api/ask", json={"text": "what is pending", "read_only": True}, headers=AUTH)
        assert r.status_code == 200 and r.json()["ok"] is True, r.text
finally:
    srv.shutdown()
    srv.server_close()
    os.environ.pop("NARAD_MEMORY_DIR", None)
    os.environ.pop("NARAD_API_TOKEN", None)

print("test_lessons: all assertions OK")
