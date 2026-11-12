"""G4 check-watcher: state parsing, sha pin, retry cap, fail-closed, dry-run rows."""
import json
import sqlite3
import sys
import tempfile
import urllib.error
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import daemon.checkwatch as checkwatch
import daemon.config as cfg

cfg.CFG = json.loads((Path(__file__).resolve().parents[1] / "config" / "narad.json").read_text())
_TMP = tempfile.TemporaryDirectory()
cfg.MEMORY_DIR = Path(_TMP.name)  # empty dry-run state: every repo starts in dry-run

SCHEMA = """
CREATE TABLE merges(
  id INTEGER PRIMARY KEY AUTOINCREMENT, repo TEXT NOT NULL, card TEXT NOT NULL,
  sha TEXT NOT NULL, tier TEXT NOT NULL, files INTEGER NOT NULL, lines INTEGER NOT NULL,
  done_check TEXT NOT NULL, decision TEXT NOT NULL, executor TEXT NOT NULL, ts REAL NOT NULL);
CREATE TABLE watch_retries(ref TEXT PRIMARY KEY, count INTEGER DEFAULT 0, updated REAL);
CREATE TABLE events(ts REAL, kind TEXT, text TEXT);
"""

SHA = "abc123def4567890" * 2
PR = {"number": 7, "state": "open", "merged": False,
      "head": {"ref": "narad/card-1", "sha": SHA}}


def make_conn():
    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    conn.executescript(SCHEMA)
    conn.execute("INSERT INTO merges(repo, card, sha, tier, files, lines, done_check, decision, executor, ts)"
                 " VALUES('karma', 'c1', ?, 'A', 2, 30, 'green done +/+', 'pushed_pr', 'daemon', 0)", (SHA,))
    return conn


def decisions(conn):
    return [r["decision"] for r in conn.execute("SELECT decision FROM merges ORDER BY id")]


def test_check_state_parse():
    with patch.object(checkwatch, "_api") as api:
        api.return_value = {"total_count": 2, "check_runs": [
            {"name": "ci", "status": "completed", "conclusion": "success"},
            {"name": "leaks", "status": "completed", "conclusion": "skipped"}]}
        assert checkwatch.checks_state("karma", SHA)[0] == "green"
        api.return_value = {"check_runs": [{"name": "ci", "status": "in_progress", "conclusion": None}]}
        assert checkwatch.checks_state("karma", SHA)[0] == "pending"
        api.return_value = {"check_runs": [{"name": "ci", "status": "completed", "conclusion": "failure"}]}
        assert checkwatch.checks_state("karma", SHA) == ("red", ["ci"])
        api.return_value = {"check_runs": []}
        assert checkwatch.checks_state("karma", SHA) == ("none", [])


def test_sha_pin_recorded():
    """Green + conditions ok -> merges row with the PR head sha pinned (dry-run)."""
    conn = make_conn()
    with patch.object(checkwatch, "_api") as api, \
         patch.object(checkwatch, "open_prs", return_value=[PR]):
        api.return_value = {"check_runs": [{"name": "ci", "status": "completed", "conclusion": "success"}]}
        lines = []
        checkwatch.watch_pr(conn, "karma", PR, lines.append)
        assert "dry-run-would-merge" in decisions(conn)
        row = conn.execute("SELECT sha, decision FROM merges WHERE decision='dry-run-would-merge'").fetchone()
        assert row["sha"] == SHA  # the checked head, not something else
        assert any("DRY-RUN" in l and "/agree" in l for l in lines)
        # second tick for the same sha+decision: deduped, no second row
        checkwatch.watch_pr(conn, "karma", PR, lines.append)
        assert len(decisions(conn)) == 2  # pushed_pr + one dry-run row


def test_live_after_qualification():
    """9/10 owner agree -> repo live -> auto-merge PUT fires with the sha pin; 2 reverts suspends."""
    import daemon.dryrun as dryrun
    agrees = [f"a{i:07x}00000000" for i in range(9)]
    for i, s in enumerate(agrees):
        dryrun.record("karma", s, True)
    dryrun.record("karma", "disagree00000001", False)
    assert dryrun.status(make_conn(), "karma")[0] == "live"

    conn = make_conn()
    with patch.object(checkwatch, "_api") as api:
        api.return_value = {"check_runs": [{"name": "ci", "status": "completed", "conclusion": "success"}]}
        lines = []
        checkwatch.watch_pr(conn, "karma", PR, lines.append)
        assert "auto_merge_enabled" in decisions(conn)
        put = [c for c in api.call_args_list if c.kwargs.get("method") == "PUT" or
               (len(c.args) > 2 and c.args[2] == "PUT")]
        assert put, api.call_args_list
        assert any("auto-merge enabled" in l and "O9" in l for l in lines)

    # >= 2 reverts in 7 days -> suspended back to dry-run announce
    for i in range(2):
        conn.execute("INSERT INTO merges(repo, card, sha, tier, files, lines, done_check, "
                     "decision, executor, ts) VALUES('karma','c',?, 'A',0,0,'','reverted','x',?)",
                     (f"rev{i:016x}", __import__("time").time()))
    conn.execute("INSERT INTO merges(repo, card, sha, tier, files, lines, done_check, "
                 "decision, executor, ts) VALUES('karma','c2',?,'A',2,30,"
                 "'green done +/+','pushed_pr','daemon',0)", ("bbbb" * 8,))
    conn.commit()
    state, why = dryrun.status(conn, "karma")
    assert state == "suspended", (state, why)
    pr2 = {**PR, "head": {"ref": "narad/card-2", "sha": "bbbb" * 8}}
    lines = []
    with patch.object(checkwatch, "_api") as api:
        api.return_value = {"check_runs": [{"name": "ci", "status": "completed", "conclusion": "success"}]}
        checkwatch.watch_pr(conn, "karma", pr2, lines.append)
    row = conn.execute("SELECT decision FROM merges WHERE sha=? AND "
                       "decision='dry-run-would-merge'", ("bbbb" * 8,)).fetchone()
    assert row is not None
    assert any("SUSPENDED" in l for l in lines)


def test_retry_cap_fail_closed():
    conn = make_conn()
    with patch.object(checkwatch, "_api") as api:
        api.return_value = {"check_runs": [{"name": "ci", "status": "in_progress", "conclusion": None}]}
        for _ in range(checkwatch.MAX_RETRIES):
            checkwatch.watch_pr(conn, "karma", PR, print)
        n = conn.execute("SELECT count FROM watch_retries WHERE ref='narad/card-1'").fetchone()["count"]
        assert n == checkwatch.MAX_RETRIES
        assert "checks_timed_out" not in decisions(conn)
        # one more pending cycle -> cap exceeded -> fail closed, recorded once
        checkwatch.watch_pr(conn, "karma", PR, print)
        assert "checks_timed_out" in decisions(conn)
        again = checkwatch.watch_pr(conn, "karma", PR, print)
        assert decisions(conn).count("checks_timed_out") == 1
        assert again is None


def test_fail_closed_paths():
    conn = make_conn()
    lines = []
    # no checks at all -> nothing written
    with patch.object(checkwatch, "checks_state", return_value=("none", [])):
        checkwatch.watch_pr(conn, "karma", PR, lines.append)
        assert decisions(conn) == ["pushed_pr"]
    # red -> recorded once, no enable
    with patch.object(checkwatch, "checks_state", return_value=("red", ["ci"])):
        checkwatch.watch_pr(conn, "karma", PR, lines.append)
        checkwatch.watch_pr(conn, "karma", PR, lines.append)
        assert decisions(conn).count("checks_red") == 1
    # green but conditions fail (over caps in the pushed_pr row)
    conn.execute("UPDATE merges SET lines=999 WHERE decision='pushed_pr'")
    conn.execute("DELETE FROM merges WHERE decision='checks_red'")
    with patch.object(checkwatch, "checks_state", return_value=("green", [])):
        checkwatch.watch_pr(conn, "karma", PR, lines.append)
        assert any(d.startswith("auto_merge_blocked:") for d in decisions(conn))
    # merged PR detection records narad_merged with the sha
    merged = {**PR, "state": "closed", "merged": True}
    with patch.object(checkwatch, "checks_state", return_value=("none", [])):
        checkwatch.watch_pr(conn, "karma", merged, lines.append)
        assert "narad_merged" in decisions(conn)


def test_tick_paces_and_skips_non_a():
    conn = make_conn()
    checkwatch._last_tick = 0.0
    with patch.object(checkwatch, "open_prs", return_value=[]) as prs, \
         patch.dict("os.environ", {"GITHUB_TOKEN_KARMA": "t", "GITHUB_TOKEN_SAMPADA": "t"}):
        seen = checkwatch.tick(conn, print)
        assert seen == 0
        assert prs.call_count == 2          # karma + sampada (tier A only)
        # paced: an immediate second tick is a no-op
        assert checkwatch.tick(conn, print) == 0 and prs.call_count == 2


def test_tick_no_token_fail_closed():
    conn = make_conn()
    checkwatch._last_tick = 0.0
    checkwatch._tokenless.clear()
    with patch.object(checkwatch, "open_prs", return_value=[]) as prs, \
         patch.dict("os.environ", {}, clear=False):
        for k in list(__import__("os").environ):
            if k.startswith("GITHUB_TOKEN_"):
                __import__("os").environ.pop(k)
        seen = checkwatch.tick(conn, print)
        assert seen == 0 and prs.call_count == 0  # blind, not merged


if __name__ == "__main__":
    for fn in [test_check_state_parse, test_sha_pin_recorded, test_live_after_qualification,
               test_retry_cap_fail_closed, test_fail_closed_paths,
               test_tick_paces_and_skips_non_a, test_tick_no_token_fail_closed]:
        fn()
        print(f"{fn.__name__}: pass")
    assert Path(__file__).parents[1].joinpath("daemon", "checkwatch.py").is_file()
    print("G4 check-watcher: all pass")
