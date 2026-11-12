"""G5 dry-run qualifier: agree-rate math, >=9/10 gate, revert auto-suspend,
jsonl state file with 10 entries after a full cycle, mark-by-sha resolution."""
import json
import sqlite3
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import daemon.config as cfg
import daemon.dryrun as dryrun

SCHEMA = """
CREATE TABLE merges(
  id INTEGER PRIMARY KEY AUTOINCREMENT, repo TEXT NOT NULL, card TEXT NOT NULL,
  sha TEXT NOT NULL, tier TEXT NOT NULL, files INTEGER NOT NULL, lines INTEGER NOT NULL,
  done_check TEXT NOT NULL, decision TEXT NOT NULL, executor TEXT NOT NULL, ts REAL NOT NULL);
"""


def make_conn():
    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    conn.executescript(SCHEMA)
    return conn


def add_revert(conn, repo, ts, sha="r0000000"):
    conn.execute("INSERT INTO merges(repo, card, sha, tier, files, lines, done_check, "
                 "decision, executor, ts) VALUES(?,?,?,'A',0,0,'','reverted','x',?)",
                 (repo, "c", sha, ts))
    conn.commit()


def test_nine_of_ten_gate():
    """<10 marks: never live. 9/10 agree -> live. 8/10 -> dry-run. 10th mark flips it."""
    with tempfile.TemporaryDirectory() as d:
        cfg.MEMORY_DIR = Path(d)
        assert dryrun.status(make_conn(), "sampada")[0] == "dry-run"
        for i in range(8):
            dryrun.record("sampada", f"a{i:07x}00000000", True)
        dryrun.record("sampada", "b11111100000000", False)
        assert dryrun.qualified("sampada") is False          # 8/9 < 10 marks
        dryrun.record("sampada", "c22222200000000", True)  # 9/10
        assert dryrun.qualified("sampada") is True           # 9/10 >= 90%
        state, why = dryrun.status(make_conn(), "sampada")
        assert state == "live" and "9/10" in why
        # a disagree among 10 -> 8/10 = 80% -> dry-run again
        dryrun.record("sampada", "d44444400000000", False)  # new sha, 11 marks, 9/11 = 82%
        assert dryrun.qualified("sampada") is False


def test_revert_autosuspend():
    """>=2 reverts within 7 days suspend; 1 or old reverts don't."""
    with tempfile.TemporaryDirectory() as d:
        cfg.MEMORY_DIR = Path(d)
        for i in range(10):
            dryrun.record("karma", f"e{i:07x}00000000", True)
        now = time.time()
        conn = make_conn()
        assert dryrun.status(conn, "karma")[0] == "live"
        add_revert(conn, "karma", now - 86400, "r111111111111111")
        assert dryrun.status(conn, "karma")[0] == "live"       # 1 revert: tolerated
        add_revert(conn, "karma", now - 3600, "r222222222222222")
        assert dryrun.status(conn, "karma")[0] == "suspended"  # 2 in a week: suspend
        # old reverts (outside the 7-day window) don't count
        conn2 = make_conn()
        add_revert(conn2, "karma", now - 8 * 86400, "r333333333333333")
        add_revert(conn2, "karma", now - 9 * 86400, "r444444444444444")
        assert dryrun.status(conn2, "karma")[0] == "live"


def test_full_cycle_file_state():
    """After a full 10-mark cycle memory/dryrun_<repo>.jsonl has 10 entries;
    re-marking the same sha is refused; /agree resolves repo from the merges row."""
    with tempfile.TemporaryDirectory() as d:
        cfg.MEMORY_DIR = Path(d)
        conn = make_conn()
        shas = [f"f{i:07x}00000000" for i in range(10)]
        for i, s in enumerate(shas):
            conn.execute("INSERT INTO merges(repo, card, sha, tier, files, lines, done_check, "
                         "decision, executor, ts) VALUES('sampada','c',?,'A',0,0,'',"
                         "'dry-run-would-merge','checkwatch',?)", (s, 0))
            conn.commit()
            assert dryrun.record_for_sha(conn, s, i != 9) is not None  # 9 agree, 1 disagree
            assert dryrun.record_for_sha(conn, s, True) == ("sampada", False)  # dedupe
        f = Path(d) / "dryrun_sampada.jsonl"
        entries = [json.loads(l) for l in f.read_text().splitlines() if l.strip()]
        assert len(entries) == 10, len(entries)
        assert {e["sha"] for e in entries} == {s[:8] for s in shas}
        assert sum(1 for e in entries if e["agree"]) == 9
        # one mark per sha
        assert dryrun.record_for_sha(conn, shas[0], True) == ("sampada", False)
        # unknown sha -> None
        assert dryrun.record_for_sha(conn, "ffffffffffffffff", True) is None


if __name__ == "__main__":
    for fn in [test_nine_of_ten_gate, test_revert_autosuspend, test_full_cycle_file_state]:
        fn()
        print(f"{fn.__name__}: pass")
    assert Path(__file__).parents[1].joinpath("daemon", "dryrun.py").is_file()
    print("G5 dry-run qualifier: all pass")
