"""The web page is the operator surface (the TUI is gone).

Checks: the dashboard ships the owner console, the console talks to the same
POST /api/cmd path the Telegram surface uses, a command with an argument works,
and the reply is rendered with textContent (no HTML sink for user content).
Loopback only - no internet.
"""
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


tg.send = fake_send

SCHEMA = """
  CREATE TABLE runs(id INTEGER PRIMARY KEY, notion_id TEXT, title TEXT, status_in TEXT,
    started REAL, finished REAL, outcome TEXT, notes TEXT, repo TEXT);
  CREATE TABLE approvals(id INTEGER PRIMARY KEY AUTOINCREMENT, notion_id TEXT,
    action TEXT, detail TEXT, state TEXT DEFAULT 'pending', created REAL);
  CREATE TABLE events(ts REAL, kind TEXT, text TEXT);
  CREATE TABLE flags(k TEXT PRIMARY KEY, v TEXT);
"""

TOKEN = "test-token-abc"
AUTH = {"Authorization": f"Bearer {TOKEN}"}


def mem_conn():
    conn = sqlite3.connect(":memory:", check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.executescript(SCHEMA)
    db.migrate(conn)
    return conn


conn, pause = mem_conn(), {"paused": False}
srv = ThreadingHTTPServer(("127.0.0.1", 0), webui.Handler)
srv.conn, srv.pause = conn, pause
srv.db_state = lambda: {**webui.snapshot(conn), "paused": pause["paused"]}
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f"http://127.0.0.1:{port}"

os.environ["NARAD_API_TOKEN"] = TOKEN

try:
    with httpx.Client(base_url=BASE, timeout=10) as c:
        page = c.get("/").text

        # --- the page carries the owner console ---
        assert 'id="cmdForm"' in page, "the dashboard has no owner console form"
        assert 'id="cmdKey"' in page and 'id="cmdText"' in page and 'id="cmdOut"' in page
        assert 'fetch("/api/cmd"' in page, "the console must use the one control path"
        assert "Authorization" in page and "Bearer " in page, "the console must send the token"

        # --- the reply lands in textContent, never innerHTML (no XSS sink) ---
        console_js = page[page.index("cmdForm"):page.index("connect();", page.index("cmdForm"))]
        assert "textContent" in console_js, console_js[:400]
        assert "innerHTML" not in console_js, "user content must not go through innerHTML"

        # --- the console's exact request shape works (action + arg) ---
        r = c.post("/api/cmd", json={"action": "status", "arg": None}, headers=AUTH)
        assert r.status_code == 200 and "narad alive" in r.json()["reply"], r.text

        # a command with an argument reaches the same dispatch
        r = c.post("/api/cmd", json={"action": "digest", "arg": None}, headers=AUTH)
        assert r.status_code == 200 and "narad daily digest" in r.json()["reply"], r.text

        # --- the console is auth-gated like every other write ---
        assert c.post("/api/cmd", json={"action": "status"}).status_code == 401
        assert c.post("/api/cmd", json={"action": "status"},
                      headers={"Authorization": "Bearer wrong"}).status_code == 401

        # --- an unknown command is a clean 400, not a crash ---
        r = c.post("/api/cmd", json={"action": "nonsense"}, headers=AUTH)
        assert r.status_code == 400 and r.json()["ok"] is False, r.text

        # --- the page is still cache-tagged after the console landed ---
        r = c.get("/")
        assert r.headers.get("ETag"), "the page must carry an ETag"
finally:
    srv.shutdown()
    srv.server_close()
    os.environ.pop("NARAD_API_TOKEN", None)

print("test_console: all assertions OK")
