"""GitHub Projects adapter for narad - calls mcp-hub's GitHub tools over HTTP.

Keeps the original public API (fetch_open_tasks, create_task, set_status,
status_matches, canonical_status) but delegates GitHub access to mcp-hub,
so narad holds no GitHub credential of its own (narad #31).

Endpoint: `NARAD_HUB_URL` (default http://172.19.0.1:3000/mcp/ — host gateway
on narad-network). mcp-hub binds 0.0.0.0:3000; UFW allows only the narad subnet.

Enhanced for AcharyLab Project Tracker (Project #4) support.
"""

import json
import os
import urllib.request
import logging

from daemon.config import GITHUB_DEFAULT_REPO  # noqa: F401

logger = logging.getLogger("narad.github_tasks")

HUB_URL = os.environ.get("NARAD_HUB_URL", "http://172.19.0.1:3000/mcp/")

# AcharyLab Project Tracker is Project #4
ACHARYLAB_PROJECT_NUMBER = 4

# Repository names for AcharyLab organization
ACHARYLAB_REPOS = {
    "sampada", "vishwakarma", "vayalabs", "acharylab-infrastructure",
    "prayog", "chitragupta", "baldie", "sadhan", "bepara", "bepara-api",
    "darpan", "fno", "karma", "mcp-hub", "narad", "nisha"
}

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


async def fetch_open_tasks(client=None, project_number: int = None) -> list[dict]:
    """Fetch open tasks from GitHub Projects.
    
    Args:
        client: Unused, kept for API compatibility
        project_number: Project number to filter by (default: ACHARYLAB_PROJECT_NUMBER = 4)
    
    Returns:
        List of task dictionaries
    """
    project = project_number or ACHARYLAB_PROJECT_NUMBER
    data = _call_hub("github_list_tasks", {"limit": 100, "project_number": project})
    if not data.get("ok"):
        raise RuntimeError(f"github_list_tasks failed: {str(data)[:200]}")
    
    tasks = []
    for item in data.get("results", []):
        labels = item.get("labels") or []
        # For AcharyLab project, try to find repo from labels
        repo = next((l for l in labels if l in ACHARYLAB_REPOS), labels[0] if labels else "")
        # Also check for project-specific fields
        project_data = item.get("project", {})
        
        tasks.append({
            "id": item["id"],
            "number": item.get("number"),
            "title": item.get("title", ""),
            "status": canonical_status(item.get("status", "Backlog")),
            "desc": item.get("body") or "",
            "repo": repo,
            "labels": ",".join(labels),
            "project_number": project_data.get("number", project),
            "project_title": project_data.get("title", "AcharyLab Project Tracker"),
        })
    return tasks


async def fetch_project_tasks(project_number: int = None) -> list[dict]:
    """Fetch tasks specifically for AcharyLab Project Tracker (Project #4)."""
    return await fetch_open_tasks(project_number=project_number or ACHARYLAB_PROJECT_NUMBER)


async def create_task(client=None, title=None, desc="", status="Backlog", project_number: int = None, **kwargs) -> dict:
    """Create a new task in AcharyLab Project Tracker.
    
    Args:
        title: Task title
        desc: Task description
        status: Initial status (default: Backlog)
        project_number: Project number (default: 4 for AcharyLab Project Tracker)
        **kwargs: Additional fields like labels, assignees, etc.
    
    Returns:
        Created task info
    """
    project = project_number or ACHARYLAB_PROJECT_NUMBER
    title = title or kwargs.get("title", "")
    
    # Default labels for AcharyLab project
    default_labels = kwargs.get("labels", [GITHUB_DEFAULT_REPO, "backlog"])
    if isinstance(default_labels, str):
        default_labels = [default_labels]
    
    result = _call_hub("github_create_task", {
        "title": title[:200], 
        "description": desc[:2000], 
        "status": "Backlog",
        "repo": GITHUB_DEFAULT_REPO, 
        "labels": default_labels,
        "project_number": project
    })
    issue = result.get("issue") or {}
    return {"id": issue.get("node_id", ""), "number": issue.get("number"), "title": title}


async def set_status(client=None, item_id=None, status="Backlog", project_number: int = None, **kwargs) -> None:
    """Update task status in GitHub Project."""
    project = project_number or ACHARYLAB_PROJECT_NUMBER
    item_id = item_id or kwargs.get("item_id", "")
    _call_hub("github_update_task_status", {"item_id": item_id, "status": canonical_status(status), "project_number": project})


def status_matches(want: list[str], have: str) -> bool:
    h = _squash(canonical_status(have))
    return any(_squash(canonical_status(w)) in h for w in want)


# AcharyLab Project Tracker specific status mappings
ACHARYLAB_STATUS_MAPPING = {
    "backlog": "Backlog",
    "todo": "To Do",
    "in_progress": "In Progress",
    "active": "In Progress", 
    "in review": "In Review",
    "review": "In Review",
    "testing": "Testing",
    "done": "Done",
    "completed": "Done",
    "closed": "Done",
    "wont_do": "Won't Do",
    "won't do": "Won't Do",
    "blocked": "Blocked",
    "on hold": "On Hold",
}

def acharylab_canonical_status(raw: str) -> str:
    """Convert AcharyLab-specific status to canonical status."""
    name = raw.strip().lower()
    return ACHARYLAB_STATUS_MAPPING.get(name, canonical_status(raw))


async def create_acharylab_task(
    title: str,
    description: str = "",
    status: str = "Backlog",
    labels: list[str] = None,
    assignees: list[str] = None,
    priority: str = "medium",
    project_number: int = ACHARYLAB_PROJECT_NUMBER
) -> dict:
    """Create a task specifically for AcharyLab Project Tracker with enhanced fields.
    
    Args:
        title: Task title
        description: Task description
        status: Initial status (uses AcharyLab status mapping)
        labels: List of labels
        assignees: List of GitHub usernames to assign
        priority: Priority level (low, medium, high, critical)
        project_number: Project number (default: 4)
    
    Returns:
        Created task info
    """
    # Build labels with priority
    task_labels = labels or []
    if priority:
        task_labels.append(f"priority:{priority}")
    if not any(l.startswith("acharylab-") for l in task_labels):
        task_labels.append("acharylab-project-tracker")
    
    # Use AcharyLab canonical status
    canonical = acharylab_canonical_status(status)
    
    return await create_task(
        title=title,
        desc=description,
        status=canonical,
        labels=task_labels,
        project_number=project_number
    )


async def get_project_info(project_number: int = ACHARYLAB_PROJECT_NUMBER) -> dict:
    """Get information about the AcharyLab Project Tracker."""
    data = _call_hub("github_get_project", {"project_number": project_number})
    if not data.get("ok"):
        raise RuntimeError(f"github_get_project failed: {str(data)[:200]}")
    return data.get("project", {})