"""Stage M merger: merge_tick gates (automerge flag, freeze, window) and
maybe_digest sends once per day. Also guards the main_loop wiring that let
merge_tick ship as dead code (2026-11-22)."""
import asyncio
import os
import sys
import tempfile
import time
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

# The merger appends to the lessons log, whose path is read from the environment
# when daemon.config is imported. Without this the test writes into the real
# /data/memory - it mutated production state, and failed with a PermissionError
# wherever that directory is not writable. Point it at a throwaway dir first.
_TMP = tempfile.mkdtemp(prefix="narad-test-")
os.environ["NARAD_MEMORY_DIR"] = _TMP

import daemon.db as db
import daemon.merger as merger


def make_conn():
    conn = db.sqlite3.connect(":memory:")
    conn.row_factory = db.sqlite3.Row
    db.migrate(conn)
    return conn


def seed_run(conn, **kw):
    cols = {"notion_id": "n1", "title": "t", "started": time.time() - 100,
            "finished": time.time() - 50, "outcome": "ok", "repo": "r",
            "push_sha": "abc123", "branch": "narad/x",
            "pushed_at": time.time() - 100, "touched_protected": 0}
    cols.update(kw)
    names = ",".join(cols)
    marks = ",".join("?" * len(cols))
    conn.execute(f"INSERT INTO runs ({names}) VALUES ({marks})", tuple(cols.values()))
    conn.commit()
    return conn.execute("SELECT * FROM runs").fetchone()


async def _green(repo):
    return "green"


def main() -> int:
    # 1. automerge off by default -> no merges even when ready
    os.environ.pop("NARAD_AUTOMERGE", None)
    conn = make_conn()
    seed_run(conn, pushed_at=time.time() - 25 * 3600)
    merged = []
    out = asyncio.run(merger.merge_tick(conn, None, verify=_green,
                            merge=lambda r, b: merged.append(b) or "sha"))
    assert out == [] and merged == [], (out, merged)

    # 2. automerge on + window passed -> merges
    os.environ["NARAD_AUTOMERGE"] = "1"
    out = asyncio.run(merger.merge_tick(conn, None, verify=_green,
                            merge=lambda r, b: merged.append(b) or "sha"))
    assert len(out) == 1 and out[0]["ok"] and merged == ["narad/x"], (out, merged)

    # 3. frozen -> no merges even with flag on
    conn2 = make_conn()
    seed_run(conn2, pushed_at=time.time() - 25 * 3600)
    db.set_flag(conn2, "global_freeze", "1")
    out = asyncio.run(merger.merge_tick(conn2, None, verify=_green,
                            merge=lambda r, b: (_ for _ in ()).throw(AssertionError("merged while frozen"))))
    assert out == [], out

    # 4. inside the window -> not merged yet
    conn3 = make_conn()
    seed_run(conn3, pushed_at=time.time() - 3600)
    out = asyncio.run(merger.merge_tick(conn3, None, verify=_green,
                            merge=lambda r, b: (_ for _ in ()).throw(AssertionError("merged inside window"))))
    assert out == [], out
    os.environ.pop("NARAD_AUTOMERGE")

    # 5. maybe_digest: once per local day at digest_hour, then not again
    conn4 = make_conn()
    sent = []
    async def _send(c, m):
        sent.append(m)
    with mock.patch.object(merger.tg, "send", _send):
        now = time.time()
        from datetime import datetime
        ist_hour = datetime.fromtimestamp(now, merger.IST).hour
        with mock.patch.dict(merger.cfg.CFG, {"digest_hour": ist_hour}):
            r1 = asyncio.run(merger.maybe_digest(conn4, None, now=now))
            r2 = asyncio.run(merger.maybe_digest(conn4, None, now=now))
    assert r1 is True and r2 is False and len(sent) == 1, (r1, r2, sent)
    assert "narad daily digest" in sent[0], sent[0]

    # 6. the wiring that was missing: main_loop source calls both
    src = (Path(__file__).resolve().parents[1] / "daemon" / "orchestrator.py").read_text()
    assert "merger.merge_tick" in src and "merger.maybe_digest" in src,         "main_loop no longer wires the merger loop / digest"

    print("merger checks: all pass")
    return 0


def test_merger():
    main()


if __name__ == "__main__":
    raise SystemExit(main())
