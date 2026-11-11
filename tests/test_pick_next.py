"""pick_next retry rule: a blocked:no-repo card re-picks once its desc gains a repo."""
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from unittest.mock import patch

import daemon.cardcheck as cardcheck
import daemon.executor as executor
from daemon.orchestrator import pick_next

RUNS = """CREATE TABLE runs(
  id INTEGER PRIMARY KEY, notion_id TEXT, title TEXT, status_in TEXT,
  started REAL, finished REAL, outcome TEXT, notes TEXT, repo TEXT)"""


def make_conn(outcome):
    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    conn.execute(RUNS)
    conn.execute(
        "INSERT INTO runs(notion_id, started, finished, outcome) VALUES(?,?,?,?)",
        ("c1", 0.0, 1.0, outcome))
    return conn


def make_page(desc):
    return {"id": "c1", "title": "task", "status": "To Do", "desc": desc}


def main() -> int:
    card = make_page("do something. Repo: git@github.com:sdachary/karma.git")
    with patch.object(cardcheck, "enforced", return_value=False), \
         patch.object(executor, "resolve_repos", side_effect=lambda t, d: (["karma"] if "sdachary/karma" in d else [])):
        # blocked:no-repo but desc now has a repo -> re-picks
        assert pick_next([card], make_conn("blocked:no-repo"), ["To Do"]) is card
        # blocked:no-repo, desc still has no repo -> stays skipped
        assert pick_next([make_page("no repo yet")], make_conn("blocked:no-repo"), ["To Do"]) is None
        # other blocked:* outcomes stay skipped even with a repo
        assert pick_next([card], make_conn("blocked:capacity"), ["To Do"]) is None
        # ok stays skipped
        assert pick_next([card], make_conn("ok"), ["To Do"]) is None
        # no history -> picks
        c = sqlite3.connect(":memory:")
        c.row_factory = sqlite3.Row
        c.execute(RUNS)
        assert pick_next([card], c, ["To Do"]) is card
    print("pick_next retry rule: all checks pass")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
