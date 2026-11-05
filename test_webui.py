"""P0.2/P0.3 accept: the control API over a real socket.

Covers: 503 when no token is configured, 401 on a wrong token, 413 on an
oversized body, 200 + a real state change on the success path, an
unauthenticated /api/healthz, /api/stats, and GET /api/state still working.
Loopback only - no internet.
"""
import asyncio
import json
import os
import sqlite3
import threading

import httpx
from http.server import ThreadingHTTPServer

import daemon.db as db
import daemon.telegram as tg
import daemon.webui as webui


async def fake_send(client, text, chat_id=None):
    return None


tg.send = fake_send  # pause/status reply path must not reach Telegram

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

TOKEN = "test-token-abc"
AUTH = {"Authorization": f"Bearer {TOKEN}"}

try:
    with httpx.Client(base_url=BASE, timeout=10) as c:
        # --- fail-closed: no token configured -> every POST is 503 ---
        os.environ.pop("NARAD_API_TOKEN", None)
        r = c.post("/api/cmd", json={"action": "pause"}, headers=AUTH)
        assert r.status_code == 503, r.status_code
        assert r.json()["error"].startswith("control API disabled"), r.text
        assert pause["paused"] is False, "a 503 must not mutate state"

        os.environ["NARAD_API_TOKEN"] = TOKEN

        # --- auth ---
        assert c.post("/api/cmd", json={"action": "pause"}).status_code == 401
        assert c.post("/api/cmd", json={"action": "pause"},
                      headers={"Authorization": "Bearer wrong"}).status_code == 401
        assert c.post("/api/cmd", json={"action": "pause"},
                      headers={"Authorization": TOKEN}).status_code == 401, "bare token refused"
        assert pause["paused"] is False, "a 401 must not mutate state"

        # --- body size cap (64 KB) ---
        big = {"action": "status", "reply": "x" * (70 * 1024)}
        r = c.post("/api/cmd", json=big, headers=AUTH)
        assert r.status_code == 413, (r.status_code, r.text[:200])

        # --- success path: a real state change, plus an event ---
        r = c.post("/api/cmd", json={"action": "pause"}, headers=AUTH)
        assert r.status_code == 200, r.text
        assert r.json()["ok"] is True and "paused" in r.json()["reply"], r.text
        assert pause["paused"] is True, "POST /api/cmd pause did not pause"
        assert [tuple(e) for e in conn.execute("SELECT kind FROM events")] == [("cmd_pause",)]

        r = c.post("/api/cmd", json={"action": "resume"}, headers=AUTH)
        assert r.status_code == 200 and pause["paused"] is False, r.text

        # freeze is a persisted flag, visible to the status reply
        r = c.post("/api/cmd", json={"action": "freeze"}, headers=AUTH)
        assert r.status_code == 200 and db.get_flag(conn, "frozen") == "1", r.text
        r = c.post("/api/cmd", json={"action": "status"}, headers=AUTH)
        assert "FROZEN" in r.json()["reply"], r.text
        c.post("/api/cmd", json={"action": "unfreeze"}, headers=AUTH)

        # --- unknown action / unknown route ---
        r = c.post("/api/cmd", json={"action": "nonsense"}, headers=AUTH)
        assert r.status_code == 400 and r.json()["ok"] is False, r.text
        r = c.post("/api/nope", json={}, headers=AUTH)
        assert r.status_code == 404, r.status_code
        r = c.post("/api/cmd", content=b"{not json", headers=AUTH)
        assert r.status_code == 400, r.status_code

        # --- GET surface unchanged: healthz needs no token and does no I/O ---
        r = c.get("/api/healthz")
        assert r.status_code == 200 and r.json() == {"ok": True}, r.text
        assert c.get("/health").text == "healthy"

        conn.execute("INSERT INTO runs(notion_id,title,outcome,verify_status,push_sha) "
                     "VALUES('n1','a card','ok','green','abc')")
        conn.commit()
        r = c.get("/api/stats")
        assert r.status_code == 200 and r.json()["runs"] == 1, r.text
        assert r.json()["verify_green"] == 1, r.text

        r = c.get("/api/state")
        assert r.status_code == 200 and "runs" in r.json() and "events" in r.json(), r.text[:200]
        r = c.get("/")
        assert r.status_code == 200 and "<!doctype html" in r.text.lower(), r.status_code
finally:
    srv.shutdown()
    srv.server_close()
    os.environ.pop("NARAD_API_TOKEN", None)

print("test_webui: all assertions OK")
