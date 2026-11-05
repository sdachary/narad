"""T1/T2: the runs-table telemetry columns and the failure-asymmetry stats."""
import os
import sqlite3
import tempfile

import daemon.db as db

path = os.path.join(tempfile.mkdtemp(), "narad-test.db")
conn = sqlite3.connect(path)
conn.row_factory = sqlite3.Row
conn.executescript("CREATE TABLE runs(id INTEGER PRIMARY KEY, notion_id TEXT, title TEXT, "
                   "started REAL, finished REAL, outcome TEXT);")

db.migrate(conn)
db.migrate(conn)  # idempotent on an existing DB, no exception
cols = {r["name"] for r in conn.execute("PRAGMA table_info(runs)")}
for col in ("push_sha", "branch", "verify_status", "merged_sha", "merged_at", "vetoed",
            "reverted_sha", "touched_protected", "diff_stats"):
    assert col in cols, f"missing runs.{col}"

conn.executescript("""
INSERT INTO runs(notion_id,title,outcome,verify_status,push_sha,branch,merged_sha) VALUES('a','g','ok','green','aaa','narad/a','aaa');
INSERT INTO runs(notion_id,title,outcome,verify_status,push_sha,branch) VALUES('b','v','ok','green','bbb','narad/b');
INSERT INTO runs(notion_id,title,outcome,verify_status,reverted_sha) VALUES('c','r','ok','green','ccc');
INSERT INTO runs(notion_id,title,outcome,verify_status) VALUES('d','f','error','red');
""")
conn.execute("UPDATE runs SET vetoed=1 WHERE notion_id='b'")
conn.execute("UPDATE runs SET touched_protected=1 WHERE notion_id='c'")
conn.commit()

s = db.stats(conn)
assert s["runs"] == 4, s
assert s["verify_green"] == 3, s
assert s["pushed"] == 2, s
assert s["merged"] == 1, s
assert s["vetoed"] == 1, s
assert s["reverted"] == 1, s
assert s["green_but_bad"] == 2, s  # the measure that must gate stage M
assert s["touched_protected"] == 1, s

# flags persist (freeze survives a restart, spec M3)
db.set_flag(conn, "frozen", "1")
assert db.get_flag(conn, "frozen") == "1"
reopened = sqlite3.connect(path)
reopened.row_factory = sqlite3.Row
assert db.get_flag(reopened, "frozen") == "1", "flag lost across a new connection"
assert db.get_flag(reopened, "never-set") == ""

print("test_stats: all assertions OK")
