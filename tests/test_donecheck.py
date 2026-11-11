"""G3 checks: Done: block parsing + assertion evaluation."""
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import daemon.donecheck as donecheck

DESC = """Goal: fix the flaky invoice rounding
Repos: karma
Verify: ruff check && pytest tests/ -v
Done: test:test_invoice_round; http://localhost:8080/api/invoices = 200; file:receipt.md contains total=0; file:LICENSE exists; free ice cream on Fridays"""


def main() -> int:
    assert donecheck.has_done(DESC)
    assert not donecheck.has_done("Goal: something\nVerify: pytest")

    c = donecheck.parse(DESC)
    assert [x["kind"] for x in c] == ["test", "http", "file", "file", "unknown"], c
    assert c[0] == {"kind": "test", "id": "test_invoice_round"}
    assert c[1] == {"kind": "http", "url": "http://localhost:8080/api/invoices", "status": 200}
    assert c[2] == {"kind": "file", "path": "receipt.md", "op": "contains", "needle": "total=0"}
    assert c[3] == {"kind": "file", "path": "LICENSE", "op": "exists", "needle": ""}
    assert c[4]["kind"] == "unknown"

    # done-block ends at the next key line / blank line
    assert donecheck.parse("Done: file:a.txt exists\nVerify: pytest\n") == [
        {"kind": "file", "path": "a.txt", "op": "exists", "needle": ""}]
    assert donecheck.parse("Done: file:a.txt exists\n\nrandom prose") == [
        {"kind": "file", "path": "a.txt", "op": "exists", "needle": ""}]

    # evaluate: file criteria in a real temp dir, test via injected runner
    fake = {"kind": "test", "id": "test_x"}
    with tempfile.TemporaryDirectory() as d:
        (Path(d) / "receipt.md").write_text("total=0 ok\n")
        (Path(d) / "LICENSE").write_text("MIT\n")
        res = donecheck.evaluate(donecheck.parse(DESC)[2:4], d)
        assert res == [(True, "contains"), (True, "exists")], res
        assert donecheck.evaluate([fake], d, run_test=lambda i, r: (True, "1 passed")) == [(True, "1 passed")]
        # unknown never passes; missing file fails
        r = donecheck.evaluate([c[4], {"kind": "file", "path": "nope", "op": "exists", "needle": ""}], d)
        assert r[0][0] is False and "unverifiable" in r[0][1]
        assert r[1] == (False, "missing")

    # real pytest round-trip in a temp repo
    with tempfile.TemporaryDirectory() as d:
        (Path(d) / "test_ok.py").write_text("def test_ok(): assert 1 == 1\n")
        r = subprocess.run(["pytest", "-q", "test_ok.py"], cwd=d, capture_output=True)
        if r.returncode == 0:  # pytest available -> the runner must agree
            ok, note = donecheck._run_pytest("test_ok", d)
            assert ok, note

    print("G3 done-criteria checks: all pass")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
