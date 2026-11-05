"""Stage M accept: the 24h window, the protected-path hold, freeze, veto, digest.

No network: Notion and Telegram are faked, git and the model are injected.
"""
import asyncio
import os
import sqlite3
import tempfile
import time

MEM = tempfile.mkdtemp(prefix="narad-m-")
os.environ["NARAD_MEMORY_DIR"] = MEM

import daemon.commands as commands  # noqa: E402
import daemon.config as cfg  # noqa: E402
import daemon.db as db  # noqa: E402
import daemon.gitops as gitops  # noqa: E402
import daemon.merger as merger  # noqa: E402
import daemon.notion as notion  # noqa: E402
import daemon.telegram as tg  # noqa: E402

sent = []


async def fake_send(client, text, chat_id=None):
    sent.append(str(text))


async def fake_set_status(client, page_id, status):
    sent.append(f"notion:{page_id}:{status}")


tg.send = fake_send
notion.set_status = fake_set_status

SCHEMA = """
  CREATE TABLE IF NOT EXISTS runs(id INTEGER PRIMARY KEY, notion_id TEXT, title TEXT, status_in TEXT,
    started REAL, finished REAL, outcome TEXT, notes TEXT, repo TEXT);
  CREATE TABLE IF NOT EXISTS approvals(id INTEGER PRIMARY KEY AUTOINCREMENT, notion_id TEXT,
    action TEXT, detail TEXT, state TEXT, created REAL);
  CREATE TABLE IF NOT EXISTS events(ts REAL, kind TEXT, text TEXT);
"""


def mem_conn():
    conn = sqlite3.connect(":memory:", check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.executescript(SCHEMA)
    db.migrate(conn)
    return conn


def file_conn(path):
    conn = sqlite3.connect(path, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.executescript(SCHEMA)
    db.migrate(conn)
    return conn


merged = []


async def fake_verify(repo):
    return "green"


def fake_merge(repo, branch):
    merged.append((repo, branch))
    return "deadbee"


merger.verify_branch = fake_verify
gitops.merge_branch = fake_merge


def queued(conn, protected=0, card="card1"):
    rid = db.start_run(conn, card, f"card {card}", "Active", repo="/work/repo")
    db.record_push(conn, rid, f"narad/{card}", "abc123", protected=protected, verify_status="green")
    return db.run_by_id(conn, rid)


# --- the 24h window (fake clock) ---
conn = mem_conn()
row = queued(conn)
pushed = float(row["pushed_at"])
ok, why = merger.merge_ready(row, pushed + 23 * 3600)
assert ok is False and "window" in why, (ok, why)
ok, why = merger.merge_ready(row, pushed + 25 * 3600)
assert ok is True, (ok, why)

# --- automerge is OFF by default ---
os.environ.pop("NARAD_AUTOMERGE", None)
merged.clear()
out = asyncio.run(merger.merge_tick(conn, None, now=pushed + 48 * 3600,
                                    verify=fake_verify, merge=fake_merge))
assert out == [] and merged == [], "auto-merge must be off unless NARAD_AUTOMERGE=1"

# --- with the flag on, a run past its window merges ---
os.environ["NARAD_AUTOMERGE"] = "1"
merged.clear()
out = asyncio.run(merger.merge_tick(conn, None, now=pushed + 48 * 3600,
                                    verify=fake_verify, merge=fake_merge))
assert merged == [("/work/repo", "narad/card1")], merged
assert db.run_by_id(conn, row["id"])["merged_sha"] == "deadbee"
assert any("notion:card1:Done" in s for s in sent), sent

# --- a protected-path diff is NEVER merged by the merger ---
conn2 = mem_conn()
prow = queued(conn2, protected=1, card="card2")
merged.clear()
out = asyncio.run(merger.merge_tick(conn2, None, now=pushed + 48 * 3600,
                                    verify=fake_verify, merge=fake_merge))
assert merged == [], "a protected-path diff must never be merged by the merger"
ok, why = merger.merge_ready(prow, pushed + 48 * 3600)
assert ok is False and "protected" in why, (ok, why)

# --- freeze blocks merging and survives a restart ---
tmp = tempfile.mkdtemp(prefix="narad-db-")
path = os.path.join(tmp, "narad.db")
c = file_conn(path)
frow = queued(c, card="card3")
db.set_flag(c, "frozen", "1")
c.close()
c2 = file_conn(path)
assert db.get_flag(c2, "frozen") == "1", "freeze must survive a restart"
merged.clear()
out = asyncio.run(merger.merge_tick(c2, None, now=pushed + 48 * 3600,
                                    verify=fake_verify, merge=fake_merge))
assert merged == [], "frozen must block merges"
out = asyncio.run(commands.execute(c2, {"paused": False}, "merge", str(frow["id"])))
assert out["ok"] is False and "frozen" in out["reply"].lower(), out

# --- the owner's /merge works without the auto-merge flag ---
db.set_flag(c2, "frozen", "")
os.environ.pop("NARAD_AUTOMERGE", None)
merged.clear()
out = asyncio.run(commands.execute(c2, {"paused": False}, "merge", str(frow["id"])))
assert out["ok"] is True, out
assert merged == [("/work/repo", "narad/card3")], merged

# --- veto cancels the pending merge ---
conn3 = mem_conn()
vrow = queued(conn3, card="card4")
out = asyncio.run(commands.execute(conn3, {"paused": False}, "veto", str(vrow["id"])))
assert out["ok"] is True, out
assert db.run_by_id(conn3, vrow["id"])["vetoed"] == 1
assert [r["id"] for r in merger.pending(conn3)] == [], "a vetoed run is not pending"

# --- cost_gate still refuses a model that is not allowlisted ---
try:
    cfg.cost_gate("opencode/some-paid-model")
    raise AssertionError("cost_gate must refuse a non-allowlisted model")
except PermissionError:
    pass
cfg.cost_gate("opencode/mimo-v2.6-flash-free")  # allowlisted -> no raise

# --- the digest has the sections the spec asks for ---
body = merger.digest_body(conn3)
for section in ("narad daily digest", "ran (24h)", "waiting on the window",
                "merged (24h)", "failed (24h)", "stats"):
    assert section in body, (section, body)

print("test_merger: all assertions OK")
