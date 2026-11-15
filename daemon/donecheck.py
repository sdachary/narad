"""Done-criteria (D1, G3): parse a card's ``Done:`` block into executable
assertions and evaluate them in the repo before a Tier A auto-merge fires.

Card syntax (one item per ``;``-separated fragment):
    test:<id>                     -> pytest -k <id> in the repo
    http(s)://<url> [= <status>]  -> GET must return <status> (default 200)
    file:<path> exists            -> file present in the repo
    file:<path> contains <str>    -> string present in that file
Anything else is ``unknown`` and evaluates red (never self-approves).
"""
import re
import subprocess
import urllib.request
from pathlib import Path

_KEY_LINE = re.compile(
    r"(?m)^\s*(goal|repos?|repo|verify|verification|tests?|constraints?|guardrails?|limits?|"
    r"done|done[- ]criteria|acceptance)\s*:", re.IGNORECASE)
_DONE_LINE = re.compile(r"(?m)^\s*(done|done[- ]criteria|acceptance)\s*:\s*", re.IGNORECASE)


def has_done(desc: str) -> bool:
    return bool(_DONE_LINE.search(desc or ""))


def parse(desc: str) -> list[dict]:
    """Extract the Done: block and classify each ';'-separated item."""
    desc = desc or ""
    m = _DONE_LINE.search(desc)
    if not m:
        return []
    rest = desc[m.end():]
    first, _, after = rest.partition("\n")
    lines = [first]
    for line in after.splitlines():
        if not line.strip() or _KEY_LINE.match(line):
            break
        lines.append(line)
    out = []
    for raw in " ".join(lines).split(";"):
        raw = raw.strip()
        if not raw:
            continue
        out.append(_classify(raw))
    return out


def _classify(raw: str) -> dict:
    m = re.match(r"test:\s*(\S+)", raw, re.IGNORECASE)
    if m:
        return {"kind": "test", "id": m.group(1)}
    m = re.match(r"(https?://\S+?)(?:\s*=\s*(\d{3}))?$", raw, re.IGNORECASE)
    if m:
        return {"kind": "http", "url": m.group(1), "status": int(m.group(2) or 200)}
    m = re.match(r"file:(\S+)\s+(exists|contains)(?:\s+(.*))?", raw, re.IGNORECASE)
    if m:
        return {"kind": "file", "path": m.group(1), "op": m.group(2).lower(),
                "needle": (m.group(3) or "").strip().strip("'\"")}
    return {"kind": "unknown", "raw": raw}


def _run_pytest(test_id: str, repo_path: str) -> tuple[bool, str]:
    try:
        r = subprocess.run(["pytest", "-q", "-k", test_id], cwd=repo_path,
                           capture_output=True, text=True, timeout=600)
    except (OSError, subprocess.TimeoutExpired) as e:
        return False, str(e)[:100]
    tail = (r.stdout.strip().splitlines() or [""])[-1]
    return r.returncode == 0, tail[:120]


def evaluate(criteria: list[dict], repo_path: str,
             run_test=None) -> list[tuple[bool, str]]:
    """Evaluate each criterion in <repo_path>; returns [(ok, note)]."""
    out = []
    for c in criteria:
        if c["kind"] == "test":
            ok, note = (run_test or _run_pytest)(c["id"], repo_path)
        elif c["kind"] == "http":
            try:
                with urllib.request.urlopen(c["url"], timeout=10) as r:
                    ok, note = r.status == c["status"], f"HTTP {r.status}"
            except Exception as e:  # noqa: BLE001 - a dead URL is a red criterion
                ok, note = False, str(e)[:100]
        elif c["kind"] == "file":
            p = Path(repo_path) / c["path"]
            try:
                if c["op"] == "exists":
                    ok, note = p.is_file(), ("exists" if p.is_file() else "missing")
                else:
                    ok = p.is_file() and c["needle"] in p.read_text(errors="replace")
                    note = "contains" if ok else ("missing" if not p.is_file() else "no match")
            except OSError as e:
                ok, note = False, str(e)[:100]
        else:
            ok, note = False, f"unverifiable: {c['raw'][:60]}"
        out.append((bool(ok), note))
    return out
