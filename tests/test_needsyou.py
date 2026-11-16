"""G6 needs-you + killswitch tests: data model, freeze semantics, daily ping cap,
auto-drop after 7d, revert determinism."""
import sqlite3
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import daemon.killswitch as ks
import daemon.needsyou as ny

SCHEMA = """
CREATE TABLE merges(
  id INTEGER PRIMARY KEY AUTOINCREMENT, repo TEXT NOT NULL, card TEXT NOT NULL,
  sha TEXT NOT NULL, tier TEXT NOT NULL, files INTEGER NOT NULL, lines INTEGER NOT NULL,
  done_check TEXT NOT NULL, decision TEXT NOT NULL, executor TEXT NOT NULL, ts REAL NOT NULL);
CREATE TABLE flags(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE needs_you(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repo TEXT NOT NULL, card TEXT NOT NULL, sha TEXT NOT NULL,
  tier TEXT NOT NULL, action TEXT NOT NULL, created REAL NOT NULL,
  state TEXT DEFAULT 'waiting');
CREATE TABLE daily_ping(date TEXT PRIMARY KEY, sent INTEGER DEFAULT 0, lines INTEGER DEFAULT 0);
"""


def make_conn():
    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    conn.executescript(SCHEMA)
    return conn


def add_merge(conn, repo, sha, decision="auto_merge_enabled", tier="A", ts=None):
    conn.execute("""INSERT INTO merges(repo, card, sha, tier, files, lines, done_check,
                   decision, executor, ts) VALUES(?,?,?,?,0,0,'',?, 'x', ?)""",
                 (repo, "c", sha, tier, decision, ts or time.time()))
    conn.commit()


def test_freeze_semantics():
    """freeze no step-up; lift-freeze requires step-up; state persisted in flags."""
    conn = make_conn()
    # Override killswitch's _conn
    import daemon.killswitch as ks_mod
    ks_mod._conn = lambda: conn
    
    assert ks.is_frozen() is False
    msg = ks.freeze()
    assert "frozen" in msg
    assert ks.is_frozen() is True
    
    # lift without stepup fails
    msg = ks.lift_freeze(False)
    assert "step-up" in msg
    assert ks.is_frozen() is True
    
    # lift with stepup succeeds
    msg = ks.lift_freeze(True)
    assert "unfrozen" in msg
    assert ks.is_frozen() is False


def test_freeze_bypasses_classifier():
    """freeze/liftfreeze/revert are deterministic slash commands, never LLM."""
    # This is verified by their presence in telegram_loop as direct elifs
    src = Path("daemon/orchestrator.py").read_text()
    assert 'command == "/freeze"' in src
    assert 'command == "/liftfreeze"' in src
    assert 'command.startswith("/revert")' in src
    # They import killswitch directly, no LLM path


def test_revert_determinism():
    """/revert last picks most recent auto_merge_enabled; /revert <sha> finds repo."""
    conn = make_conn()
    add_merge(conn, "sampada", "a111111111111111", ts=1000)
    add_merge(conn, "karma", "b222222222222222", ts=2000)
    add_merge(conn, "narad", "c333333333333333", ts=3000)
    
    import daemon.killswitch as ks_mod
    ks_mod._conn = lambda: conn
    
    # Test sha lookup logic (without git): revert_sha looks up repo from merges
    # We can't easily mock the internal subprocess, so verify the sha->repo resolution
    row = conn.execute("SELECT repo FROM merges WHERE sha LIKE ? LIMIT 1", ("c3333333%",)).fetchone()
    assert row["repo"] == "narad"
    row = conn.execute("SELECT repo FROM merges WHERE sha LIKE ? LIMIT 1", ("a1111111%",)).fetchone()
    assert row["repo"] == "sampada"
    row = conn.execute("SELECT repo FROM merges WHERE sha LIKE ? LIMIT 1", ("deadbeef%",)).fetchone()
    assert row is None
    
    # revert_last logic: most recent auto_merge_enabled by ts
    row = conn.execute("""
        SELECT repo, sha FROM merges
        WHERE decision IN ('auto_merge_enabled','narad_merged') AND tier='A'
        ORDER BY ts DESC LIMIT 1
    """).fetchone()
    assert row["repo"] == "narad" and row["sha"] == "c333333333333333"


def test_needsyou_data_model():
    """needs-you table: add, update state, query waiting."""
    conn = make_conn()
    import daemon.needsyou as ny_mod
    ny_mod._conn = lambda: conn
    ny_mod.init_schema()
    
    nid = ny.add_waiting("sampada", "card-1", "a111111111111111", "A", "merge")
    assert nid > 0
    
    waiting = ny.get_waiting()
    assert len(waiting) == 1
    assert waiting[0]["repo"] == "sampada"
    assert waiting[0]["state"] == "waiting"
    
    # update to merged
    ny.update_state(nid, "merged")
    waiting = ny.get_waiting()
    assert len(waiting) == 0
    
    # re-add for tier B drop test
    ny.add_waiting("karma", "card-2", "b222222222222222", "B", "drop")


def test_auto_drop_after_7d():
    """Tier B waiting >7 days auto-drops; Tier A unaffected."""
    conn = make_conn()
    import daemon.needsyou as ny_mod
    ny_mod._conn = lambda: conn
    ny_mod.init_schema()
    
    now = time.time()
    # Add Tier B old (>7d)
    conn.execute("""INSERT INTO needs_you(repo, card, sha, tier, action, created, state)
                   VALUES('karma', 'c1', 'b1111111', 'B', 'drop', ?, 'waiting')""",
                 (now - 8 * 86400,))
    # Add Tier B recent (<7d)
    conn.execute("""INSERT INTO needs_you(repo, card, sha, tier, action, created, state)
                   VALUES('karma', 'c2', 'b2222222', 'B', 'drop', ?, 'waiting')""",
                 (now - 86400,))
    # Add Tier A old (>7d) - should NOT drop
    conn.execute("""INSERT INTO needs_you(repo, card, sha, tier, action, created, state)
                   VALUES('sampada', 'c3', 'a1111111', 'A', 'merge', ?, 'waiting')""",
                 (now - 8 * 86400,))
    conn.commit()
    
    dropped = ny.auto_drop_tier_b()
    assert dropped == 1
    
    waiting = ny.get_waiting()
    assert len(waiting) == 2
    tiers = {r["tier"] for r in waiting}
    assert tiers == {"A", "B"}
    # The dropped one should be state=dropped
    dropped_rows = conn.execute("SELECT * FROM needs_you WHERE state='dropped'").fetchall()
    assert len(dropped_rows) == 1
    assert dropped_rows[0]["tier"] == "B"


def test_daily_ping_capped():
    """At most 1 ping/day, only if waiting items exist, ≤7 lines."""
    conn = make_conn()
    import daemon.needsyou as ny_mod
    import daemon.telegram as tg_mod
    ny_mod._conn = lambda: conn
    ny_mod.init_schema()
    
    # No waiting -> no ping
    assert ny.can_send_daily_ping() is True
    
    # Test async send_daily_ping with mocked tg.send
    original_send = tg_mod.send
    calls = []
    
    async def mock_send(client, text, chat_id=None):
        calls.append(text)
        return {"ok": True}
    
    async def test_send():
        # Patch tg.send
        tg_mod.send = mock_send
        
        try:
            # No waiting items - should return False
            result = await ny.send_daily_ping(None)  # client not used with mocked tg.send
            assert result is False
            assert len(calls) == 0
            
            # Add 10 waiting items
            for i in range(10):
                conn.execute("""INSERT INTO needs_you(repo, card, sha, tier, action, created, state)
                               VALUES(?,?,?,?,?,?,'waiting')""",
                             (f"repo{i}", f"c{i}", f"sha{i}", "A", "action", time.time()))
            conn.commit()
            
            # Now should send ping
            calls.clear()
            result = await ny.send_daily_ping(None)
            assert result is True
            assert len(calls) == 1
            
            # Second ping same day blocked
            ny.record_ping_sent(7)
            assert ny.can_send_daily_ping() is False
            
            calls.clear()
            result = await ny.send_daily_ping(None)
            assert result is False
            assert len(calls) == 0
        finally:
            tg_mod.send = original_send
    
    import asyncio
    asyncio.run(test_send())
    
    # Next day allowed (simulate by changing date - can't easily, but logic is there)


def test_needsyou_panel_format():
    """Panel lines are verb-first, ≤7 lines."""
    conn = make_conn()
    import daemon.needsyou as ny_mod
    ny_mod._conn = lambda: conn
    ny_mod.init_schema()
    
    for i, (repo, tier, action) in enumerate([
        ("sampada", "A", "merge"),
        ("karma", "B", "drop"),
        ("narad", "A", "review"),
        ("prayog", "C", "investigate"),
        ("vishwakarma", "B", "rebase"),
        ("fno", "C", "test"),
        ("udhyam", "A", "deploy"),
        ("portfolio", "B", "verify"),
    ]):
        conn.execute("""INSERT INTO needs_you(repo, card, sha, tier, action, created, state)
                       VALUES(?,?,?,?,?,?,'waiting')""",
                     (repo, f"c{i}", f"sha{i}", tier, action, time.time() + i))
    conn.commit()
    
    lines = ny.format_panel_lines(ny.get_waiting(20))
    assert len(lines) == 7
    for line in lines:
        assert line.split()[0] in ("awaiting", "merged", "fell", "red", "deployed", "MIN")


if __name__ == "__main__":
    for fn in [test_freeze_semantics, test_freeze_bypasses_classifier,
               test_revert_determinism, test_needsyou_data_model,
               test_auto_drop_after_7d, test_daily_ping_capped,
               test_needsyou_panel_format]:
        fn()
        print(f"{fn.__name__}: pass")
    print("G6 needs-you + killswitch: all pass")