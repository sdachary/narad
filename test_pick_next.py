"""pick_next terminal-run semantics: planned must NOT block an approved (Active) card."""
import sqlite3
from daemon.orchestrator import pick_next
from daemon import notion

conn = sqlite3.connect(":memory:")
conn.row_factory = sqlite3.Row
conn.execute("CREATE TABLE runs(id INTEGER PRIMARY KEY, notion_id TEXT, started REAL, finished REAL, outcome TEXT)")

G = "g1card"
conn.execute("INSERT INTO runs(id,notion_id,started,finished,outcome) VALUES (NULL,?,?,?,?)", (G, 100.0, 200.0, "planned"))

todo = {"id": G, "title": "G1", "status": "To Do"}
active = {"id": G, "title": "G1", "status": "Active"}
prio = ["In Progress", "Active", "To Do"]

# planned + still To Do -> skip (plan already reported)
assert pick_next([todo], conn, prio) is None
# planned + flipped Active (owner approval) -> re-pick for execution
assert pick_next([active], conn, prio) is active
# old run within 30-min backoff -> never re-pick (retry storm guard)
conn.execute("INSERT INTO runs(id,notion_id,started,finished,outcome) VALUES (NULL,?,?,?,?)", (G, 1e12, None, "error: x"))
assert pick_next([active], conn, prio) is None

print("test_pick_next: 3 assertions OK")
