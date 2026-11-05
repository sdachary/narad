"""Hub-written context digest (Mem3).

The hub publishes /data/context.json (memory digest + recent lessons). Narad
reads it as READ-ONLY prompt context and only while it is fresh: a missing,
unreadable, malformed or stale (>6h) file is silently ignored, so narad works
normally when the hub is down.
"""
import json
import os
import time
from pathlib import Path

CONTEXT_FILE = Path(os.getenv("NARAD_CONTEXT_FILE", "/data/context.json"))
MAX_AGE_SECONDS = 6 * 3600


def read_context(now: float | None = None) -> dict:
    """The hub's digest, or {} when it is missing, stale (>6h) or unreadable."""
    try:
        raw = CONTEXT_FILE.read_text()
    except OSError:
        return {}
    try:
        data = json.loads(raw)
    except ValueError:
        return {}
    if not isinstance(data, dict):
        return {}
    try:
        age = (time.time() if now is None else now) - float(data.get("generated_at"))
    except (TypeError, ValueError):
        return {}
    if age < 0 or age > MAX_AGE_SECONDS:
        return {}  # stale (or a clock that moved backwards) - ignore it
    return data


def digest_text(data: dict, limit: int = 1500) -> str:
    """Compact one-block rendering of the digest for a prompt."""
    if not data:
        return ""
    parts = []
    lessons = data.get("lessons") or []
    if lessons:
        parts.append("lessons:\n" + "\n".join(f"- {str(x)[:200]}" for x in lessons[-10:]))
    memories = data.get("memories") or []
    if memories:
        parts.append("memories:\n" + "\n".join(f"- {str(x)[:200]}" for x in memories[-10:]))
    if not parts:
        return ""
    return ("HUB CONTEXT (read-only, read-only prompt context):\n"
            + "\n".join(parts))[:limit]
