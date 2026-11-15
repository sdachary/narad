"""Read-only poller for the host health JSON written by scripts/host_health.sh.

The daemon has no shell and no docker access to the host: it may only read this
one JSON file. A missing, unreadable, malformed or stale file is a normal
condition and is reported, never raised.
"""
import json
import time


def read_health(path: str) -> dict | None:
    """The parsed snapshot, or None when the file is missing, unreadable, not JSON,
    or not a JSON object. Never raises."""
    try:
        with open(path, "r", encoding="utf-8") as handle:
            data = json.load(handle)
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None

def poll_health(path: str, max_age_s: float = 300.0) -> dict:
    """Freshness report for the host health snapshot. Never raises."""
    data = read_health(path)
    if data is None:
        return {"ok": False, "stale": False, "data": None, "age_s": None, "reason": "no snapshot"}
    
    ts = data.get("ts")
    if not isinstance(ts, (int, float)):
        return {"ok": False, "stale": True, "data": data, "age_s": None, "reason": "stale"}
    
    age_s = time.time() - ts
    stale = age_s > max_age_s
    ok = not stale
    reason = "ok" if ok else "stale"
    
    return {"ok": ok, "stale": stale, "data": data, "age_s": age_s, "reason": reason}
