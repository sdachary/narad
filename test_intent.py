"""Self-check for free-text intent dispatch (card 40958aef). Run: python3 test_intent.py
No network: canned JSON through dispatch() with fake senders/model."""
import asyncio
import json
import sqlite3

import daemon.commands as commands
import daemon.intent as intent
import daemon.telegram as tg


def mem_conn():
    conn = sqlite3.connect(":memory:", check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.executescript("""
      CREATE TABLE runs(id INTEGER PRIMARY KEY, notion_id TEXT, title TEXT, started REAL,
        finished REAL, outcome TEXT, notes TEXT, repo TEXT);
      CREATE TABLE approvals(id INTEGER PRIMARY KEY AUTOINCREMENT, notion_id TEXT,
        action TEXT, detail TEXT, state TEXT, created REAL);
      CREATE TABLE events(ts REAL, kind TEXT, text TEXT);
      CREATE TABLE flags(k TEXT PRIMARY KEY, v TEXT);
    """)
    return conn


SENT: list[tuple[str, int]] = []


async def fake_send(client, text, chat_id=None):
    SENT.append((text, chat_id))


tg.send = fake_send  # no network: dispatcher talks through this stub


RESOLVED: list[tuple[str, int, str]] = []


async def fake_resolve(client, conn, approval_id, chat, state):
    RESOLVED.append((approval_id, chat, state))


commands.resolve = fake_resolve  # the one dispatch path resolves through this


def run(coro):
    return asyncio.get_event_loop_policy().new_event_loop().run_until_complete(coro)


# context + parse
conn = mem_conn()
conn.execute("INSERT INTO approvals(notion_id,action,detail,state,created) "
             "VALUES ('ACC-1','work','add karma analytics\nmore detail','pending',1)")
conn.commit()
ctx = intent.build_context(conn)
assert "id=1" in ctx and "add karma analytics" in ctx, ctx
assert intent.build_context(mem_conn()).count("none") >= 2  # no approvals, no in-flight

out = json.dumps({"action": "approve", "id": "1", "reply": "approving"})
assert intent.parse(out) == {"action": "approve", "id": "1", "reply": "approving"}
assert intent.parse("Sure! ```json\n{\"action\":\"resume\",\"id\":null,\"reply\":\"resumed\"}\n```")[
    "action"] == "resume"
# invalid: bad JSON, missing key, unknown action
assert intent.parse("no json at all") is None
assert intent.parse("{\"action\":\"approve\",\"id\":\"1\"}") is None
assert intent.parse("{\"action\":\"deploy\",\"id\":null,\"reply\":\"x\"}") is None

# dispatch: approve/reject route through resolve with the id + state
SENT.clear()
run(intent.dispatch(intent.parse(out), None, conn, 42, {"paused": False}))
assert RESOLVED == [("1", 42, "approved"), ], RESOLVED
assert SENT == [], SENT  # resolve owns the sender side

# dispatch: pause/resume mutate the pause dict like the slash handlers
SENT.clear()
pause = {"paused": False}
run(intent.dispatch(intent.parse(
    '{"action":"pause","id":null,"reply":"paused"}'), None, conn, 42, pause))
assert pause["paused"] is True and SENT[-1] == ("paused", 42), (pause, SENT)
run(intent.dispatch(intent.parse(
    '{"action":"resume","id":null,"reply":"resumed"}'), None, conn, 42, pause))
assert pause["paused"] is False and SENT[-1] == ("resumed", 42), (pause, SENT)

# dispatch: status uses the same text the /status command prints
SENT.clear()
run(intent.dispatch(intent.parse(
    '{"action":"status","id":null,"reply":"x"}'), None, conn, 42, pause))
assert SENT[-1][0].startswith("narad alive. paused=False. completed="), SENT

# dispatch: pick only logs a nudge, never touches approvals
SENT.clear()
run(intent.dispatch(intent.parse(
    '{"action":"pick","id":null,"reply":"get moving"}'), None, conn, 42, pause))
assert RESOLVED == [("1", 42, "approved")], RESOLVED
assert "approval still required" in SENT[-1][0], SENT
nudge = conn.execute("SELECT text FROM events WHERE kind='intent_pick'").fetchone()
assert nudge and nudge["text"] == "get moving", nudge

# dispatch: none/help fall back to status/help text
SENT.clear()
run(intent.dispatch(intent.parse(
    '{"action":"none","id":null,"reply":""}'), None, conn, 42, pause))
assert SENT[-1][0].startswith("narad alive."), SENT

# cost gate: intent path refuses non-allowlist models like every other call
try:
    intent.cfg.cost_gate("paid/model-x")
    raise SystemExit("cost_gate failed open")
except PermissionError:
    pass

print("test_intent: all assertions passed")
