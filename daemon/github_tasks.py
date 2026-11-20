"""GitHub Projects adapter for narad - calls mcp-hub's GitHub tools over HTTP.

Keeps the original public API (fetch_open_tasks, create_task, set_status,
status_matches, canonical_status) but delegates GitHub access to mcp-hub,
so narad holds no GitHub credential of its own (narad #31).

Endpoint: `NARAD_HUB_URL` (default http://172.19.0.1:3000/mcp/ — host gateway
on narad-network). mcp-hub binds 0.0.0.0:3000; UFW allows only the narad subnet.
"""

import json
import os
import urllib.request

from daemon.config import GITHUB_DEFAULT_REPO  # noqa: F401

HUB_URL = os.environ.get("NARAD_HUB_URL", "http://172.19.0.1:3000/mcp/")

CANONICAL_STATUS = {
    "backlog": "Backlog",
    "todo": "To Do",
    "todos": "To Do",
    "inprogress": "In Progress",
    "active": "In Progress",
    "done": "Done",
    "won'tdo": "Won't Do",
}


def _squash(text: str) -> str:
    return "".join(text.split()).lower()


def canonical_status(raw: str) -> str:
    name = raw.strip()
    return CANONICAL_STATUS.get(_squash(name), name)


def _call_hub(tool: str, arguments: dict, timeout: float = 10.0) -> dict:
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                       "params": {"name": tool, "arguments": arguments}}).encode()
    req = urllib.request.Request(HUB_URL, data=body, headers={
        "Content-Type": "application/json", "Accept": "application/json, text/event-stream"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            text = resp.read().decode()
    except Exception as e:
        raise RuntimeError(f"mcp-hub unreachable ({HUB_URL}): {e}") from e
    line = next((ln[5:].strip() for ln in text.splitlines() if ln.startswith("data: ")), None)
    if not line:
        raise RuntimeError(f"mcp-hub bad response: {text[:200]}")
    envelope = json.loads(line)
    if "error" in envelope:
        raise RuntimeError(f"mcp-hub error: {envelope['error']}")
    result = envelope["result"]
    if result.get("isError"):
        raise RuntimeError(f"mcp-hub tool {tool} failed: {result.get('content')}")
    payload = result["content"][0]["text"]
    try:
        return json.loads(payload)
    except (ValueError, TypeError):
        return {"text": payload}


async def fetch_open_tasks(client=None) -> list[dict]:
    data = _call_hub("github_list_tasks", {"limit": 100})
    if not data.get("ok"):
        raise RuntimeError(f"github_list_tasks failed: {str(data)[:200]}")
    repos = {"sampada", "vishwakarma", "vayalabs", "acharylab-infrastructure",
             "prayog", "chitragupta", "baldie", "sadhan", "bepara", "bepara-api",
             "darpan", "fno", "karma", "mcp-hub", "narad", "nisha"}
    tasks = []
    for item in data.get("results", []):
        labels = item.get("labels") or []
        repo = next((l for l in labels if l in repos), labels[0] if labels else "")
        tasks.append({
            "id": item["id"],
            "number": item.get("number"),
            "title": item.get("title", ""),
            "status": canonical_status(item.get("status", "Backlog")),
            "desc": item.get("body") or "",
            "repo": repo,
            "labels": ",".join(labels),
        })
    return tasks


async def create_task(client=None, title=None, desc="", status="Backlog", **kwargs) -> dict:
    title = title or kwargs.get("title", "")
    result = _call_hub("github_create_task", {
        "title": title[:200], "description": desc[:2000], "status": "Backlog",
        "repo": GITHUB_DEFAULT_REPO, "labels": [GITHUB_DEFAULT_REPO, "backlog"]})
    issue = result.get("issue") or {}
    return {"id": issue.get("node_id", ""), "number": issue.get("number"), "title": title}


async def set_status(client=None, item_id=None, status="Backlog", **kwargs) -> None:
    item_id = item_id or kwargs.get("item_id", "")
    _call_hub("github_update_task_status", {"item_id": item_id, "status": canonical_status(status)})


def status_matches(want: list[str], have: str) -> bool:
    h = _squash(canonical_status(have))
    return any(_squash(canonical_status(w)) in h for w in want)
