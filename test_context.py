"""Mem3: the hub's context digest is read only while it is fresh.

A missing file (hub down) must not disturb narad.
"""
import json
import os
import tempfile
import time

import daemon.context as context

TMP = tempfile.mkdtemp(prefix="narad-ctx-")
PATH = os.path.join(TMP, "context.json")
os.environ["NARAD_CONTEXT_FILE"] = PATH
context.CONTEXT_FILE = __import__("pathlib").Path(PATH)


def write(obj):
    with open(PATH, "w") as f:
        json.dump(obj, f)


# --- missing file (hub down) ---
assert context.read_context() == {}, "a missing context file must read as empty"
assert context.digest_text(context.read_context()) == ""

# --- fresh digest ---
write({"generated_at": time.time(), "lessons": ["run 7 ok: shipped"],
       "memories": ["owner prefers small diffs"]})
data = context.read_context()
assert data["lessons"] == ["run 7 ok: shipped"], data
text = context.digest_text(data)
assert "HUB CONTEXT" in text and "shipped" in text, text

# --- stale digest (older than 6h) is ignored ---
write({"generated_at": time.time() - 7 * 3600, "lessons": ["old"]})
assert context.read_context() == {}, "a stale context must be ignored"

# --- exactly at the edge: 6h old is still fresh ---
write({"generated_at": time.time() - (6 * 3600 - 30), "lessons": ["edge"]})
assert context.read_context(), "6h old must still count as fresh"

# --- malformed / missing generated_at ---
write({"lessons": ["no timestamp"]})
assert context.read_context() == {}
with open(PATH, "w") as f:
    f.write("not json")
assert context.read_context() == {}, "malformed json must be ignored"

print("test_context: all assertions OK")
