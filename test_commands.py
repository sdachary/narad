"""One dispatch path (P0.1): the Telegram surface and the HTTP/MCP surface must
produce identical state changes AND identical events for the same action."""
import asyncio
import sqlite3
from unittest import mock

import httpx

import daemon.commands as commands
import daemon.db as db

SCHEMA = """
CREATE TABLE runs(id INTEGER PRIMARY KEY, notion_id TEXT, title TEXT, status_in TEXT,
  started REAL, finished REAL, outcome TEXT, notes TEXT, repo TEXT);
CREATE TABLE approvals(id INTEGER PRIMARY KEY AUTOINCREMENT, notion_id TEXT, action TEXT,
  detail TEXT, state TEXT DEFAULT 'pending', created REAL);
CREATE TABLE events(ts REAL, kind TEXT, text TEXT);
CREATE TABLE flags(k TEXT PRIMARY KEY, v TEXT);
"""
ACTIONS = ("status", "pause", "resume", "freeze", "unfreeze", "help", "pick")


def fresh():
    c = sqlite3.connect(":memory:")
    c.row_factory = sqlite3.Row
    c.executescript(SCHEMA)
    db.migrate(c)  # additive columns (push_sha, merged_sha, vetoed, pushed_at, ...)
    return c


def rows(conn, sql):
    return [tuple(r) for r in conn.execute(sql)]


async def _both(action, reply=""):
    """Same action on two identical worlds: (telegram-style client, http-style None)."""
    c1, p1, c2, p2 = fresh(), {"paused": False}, fresh(), {"paused": False}
    async with httpx.AsyncClient() as tg_client:
        a = await commands.execute(c1, p1, action, reply=reply, client=tg_client)
    b = await commands.execute(c2, p2, action, reply=reply)
    return (c1, p1, a), (c2, p2, b)


with mock.patch("daemon.telegram.send", new=mock.AsyncMock()):
    for action in ACTIONS:
        (c1, p1, a), (c2, p2, b) = asyncio.run(_both(action, reply=""))
        assert a["ok"] == b["ok"] and a["reply"] == b["reply"], (action, a, b)
        assert p1 == p2, f"{action}: pause state diverged {p1} {p2}"
        assert rows(c1, "SELECT k,v FROM flags") == rows(c2, "SELECT k,v FROM flags"), action
        assert rows(c1, "SELECT kind,text FROM events") == rows(c2, "SELECT kind,text FROM events"), action
        assert rows(c1, "SELECT kind,text FROM events"), f"{action}: no event recorded"

    # freeze is a real state change, not just a reply
    (c1, _, a), _ = asyncio.run(_both("freeze"))
    assert rows(c1, "SELECT v FROM flags WHERE k='frozen'") == [("1",)], a
    (c1, _, a), _ = asyncio.run(_both("unfreeze"))
    assert rows(c1, "SELECT v FROM flags WHERE k='frozen'") == [("",)], a

    # approve/reject move the same approval and leave the same event
    async def approve_both(state):
        out = []
        for client in (None, "tg"):
            conn, pause = fresh(), {"paused": False}
            conn.execute("INSERT INTO approvals(id,notion_id,action,detail,state,created) "
                         "VALUES(1,'n1','complete_task','report','pending',1.0)")
            conn.execute("INSERT INTO runs(notion_id,title,outcome) VALUES('n1','a card','ok')")
            if client is None:
                r = await commands.execute(conn, pause, "approve", "1")
            else:
                async with httpx.AsyncClient() as c:
                    r = await commands.execute(conn, pause, "approve", "1", client=c)
            out.append((conn, r))
        return out

    with mock.patch("daemon.notion.set_status", new=mock.AsyncMock()):
        (c1, r1), (c2, r2) = asyncio.run(approve_both("approved"))
    assert r1["ok"] and r2["ok"] and r1["reply"] == r2["reply"], (r1, r2)
    assert rows(c1, "SELECT state FROM approvals") == rows(c2, "SELECT state FROM approvals") == [("approved",)]
    assert rows(c1, "SELECT kind,text FROM events") == rows(c2, "SELECT kind,text FROM events")
    # unknown approval id is a clean no-op on both surfaces, never a crash
    for client in (None, "tg"):
        conn = fresh()
        if client is None:
            out = asyncio.run(commands.execute(conn, {"paused": False}, "approve", "99"))
        else:
            async def _c():
                async with httpx.AsyncClient() as c:
                    return await commands.execute(conn, {"paused": False}, "approve", "99", client=c)
            out = asyncio.run(_c())
        assert out["ok"] is False and "no pending approval 99" in out["reply"], out
        assert rows(conn, "SELECT state FROM approvals") == []

    # stage-M actions are live now: veto/merge/revert need a run id, digest does not
    for action in ("veto", "merge", "revert"):
        out = asyncio.run(commands.execute(fresh(), {"paused": False}, action))
        assert out["ok"] is False and "no run" in out["reply"], (action, out)
    out = asyncio.run(commands.execute(fresh(), {"paused": False}, "digest"))
    assert out["ok"] is True and "narad daily digest" in out["reply"], out
    assert asyncio.run(commands.execute(fresh(), {"paused": False}, "nonsense"))["ok"] is False

print("test_commands: all assertions OK")
