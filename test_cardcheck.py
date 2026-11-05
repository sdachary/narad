"""Shared scoping validator (S1/S2): cold-pickable cards execute, vague ones never do."""
import sqlite3

from daemon import cardcheck
from daemon.orchestrator import pick_next

GOOD_DESC = """Repo: narad
Constraints: stdlib only, no new deps
Verify: python3 test_cardcheck.py
Done: all assertions pass and the doc says so"""

GOOD = {"id": "c1", "title": "Add the cardcheck validator to narad", "desc": GOOD_DESC,
        "status": "Active"}

ok, problems = cardcheck.validate_card(GOOD)
assert ok and problems == [], (ok, problems)

# every missing piece is named, one line each
bad = cardcheck.validate_card({"id": "c2", "title": "fix", "desc": "", "status": "Active"})
assert bad[0] is False and len(bad[1]) == 5, bad
assert any("goal" in p for p in bad[1]) and any("repos" in p for p in bad[1])
assert any("verify" in p for p in bad[1]) and any("done" in p for p in bad[1])
assert any("constraints" in p for p in bad[1])

# unknown repo does not count as a target (title must not name a registry key either)
norepo = cardcheck.validate_card({"id": "c3", "title": "Tidy the build logs",
                                  "desc": GOOD_DESC.replace("Repo: narad", "Repo: no-such-repo")})
assert norepo[0] is False and any("repos" in p for p in norepo[1]), norepo

# pick_next skips a malformed card and records it exactly once
SCHEMA = ("CREATE TABLE runs(id INTEGER PRIMARY KEY, notion_id TEXT, started REAL, finished REAL, outcome TEXT);"
          "CREATE TABLE events(ts REAL, kind TEXT, text TEXT);")
conn = sqlite3.connect(":memory:")
conn.row_factory = sqlite3.Row
conn.executescript(SCHEMA)
notes = []
VAGUE = {**GOOD, "title": "Tidy the build logs", "desc": ""}  # no repo named anywhere
assert pick_next([VAGUE], conn, ["Active"], notify=notes.append) is None
assert len(notes) == 1 and "repos" in notes[0], notes
assert pick_next([VAGUE], conn, ["Active"], notify=notes.append) is None
assert len(notes) == 1, "second pass must not re-notify"
assert [r["kind"] for r in conn.execute("SELECT kind FROM events")] == ["card_blocked"]

# a good card still runs
assert pick_next([GOOD], conn, ["Active"]) is GOOD

# escape hatch
import os
os.environ["NARAD_CARDCHECK"] = "off"
try:
    assert cardcheck.enforced() is False
    assert pick_next([VAGUE], conn, ["Active"]) is not None
finally:
    os.environ.pop("NARAD_CARDCHECK", None)

print("test_cardcheck: all assertions OK")
