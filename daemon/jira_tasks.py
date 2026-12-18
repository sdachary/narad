"""Jira Cloud adapter for narad - replaces the retired GitHub Project #4 adapter.

Keeps the original task-plane API (fetch_open_tasks, fetch_project_tasks,
create_task, set_status, status_matches, canonical_status) so callers do not
change. Uses Jira Cloud v3 REST directly with Basic auth from
ATLASSIAN_EMAIL + ATLASSIAN_API_TOKEN; stdlib only, no third-party deps.

Jira KAN statuses map onto narad's canonical ones:
  Idea -> Backlog, To Do -> To Do, In Progress -> In Progress,
  In Review -> In Review, Done -> Done.
"""

import base64
import json
import os
import urllib.error
import urllib.parse
import urllib.request

JIRA_BASE = os.environ.get("JIRA_BASE_URL", "https://vayalabs.atlassian.net/rest/api/3")
JIRA_PROJECT = os.environ.get("JIRA_PROJECT_KEY", "KAN")
JIRA_PROJECT_TITLE = os.environ.get("JIRA_PROJECT_TITLE", "VayaLabs (KAN)")
EMAIL = os.environ.get("ATLASSIAN_EMAIL", "")
TOKEN = os.environ.get("ATLASSIAN_API_TOKEN", "")

# Components are the repo tag on each KAN issue; labels are the fallback.
REPOS = {
    "acharylab-infrastructure", "acharylab-knowledge", "bepara", "chitragupta",
    "darpan", "fno", "karma", "mcp-hub", "narad", "portfolio", "prayog",
    "sampada", "sadhan", "udhyam", "vayalabs", "vishwakarma",
}

# Archived/deprecated repos - tasks tagged to these should be archived
ARCHIVED_REPOS = {
    "karma", "udhyam", "bepara", "nidhiflow", "indra", "sri",
}

CANONICAL_STATUS = {
    "backlog": "Backlog",
    "idea": "Backlog",
    "todo": "To Do",
    "todos": "To Do",
    "inprogress": "In Progress",
    "active": "In Progress",
    "inreview": "In Review",
    "review": "In Review",
    "done": "Done",
    "won'tdo": "Won't Do",
    "wont do": "Won't Do",
}

# narad canonical status -> Jira status name (used by set_status)
JIRA_STATUS = {
    "Backlog": "Idea",
    "To Do": "To Do",
    "In Progress": "In Progress",
    "In Review": "In Review",
    "Done": "Done",
}


def _squash(text: str) -> str:
    return "".join(text.split()).lower()


def canonical_status(raw: str) -> str:
    name = raw.strip()
    return CANONICAL_STATUS.get(_squash(name), name)


def status_matches(want: list[str], have: str) -> bool:
    h = _squash(canonical_status(have))
    return any(_squash(canonical_status(w)) in h for w in want)


def _headers() -> dict:
    if not EMAIL or not TOKEN:
        raise RuntimeError("Jira credentials missing: set ATLASSIAN_EMAIL and ATLASSIAN_API_TOKEN")
    raw = base64.b64encode(f"{EMAIL}:{TOKEN}".encode()).decode()
    return {"Authorization": f"Basic {raw}", "Content-Type": "application/json",
            "Accept": "application/json"}


def _request(method: str, path: str, payload=None, params=None) -> dict:
    url = JIRA_BASE + path
    if params:
        url += "?" + urllib.parse.urlencode(params)
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(url, data=data, headers=_headers(), method=method)
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            body = resp.read().decode()
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")[:300]
        raise RuntimeError(f"Jira {method} {path}: HTTP {e.code} {detail}") from e
    except Exception as e:
        raise RuntimeError(f"Jira {method} {path} failed: {e}") from e
    return json.loads(body) if body else {}


def _adf_text(value) -> str:
    """Flatten an Atlassian Document Format body to plain text."""
    if isinstance(value, str):
        return value
    if not isinstance(value, dict):
        return ""
    parts = []
    if value.get("type") == "text":
        parts.append(value.get("text", ""))
    for child in value.get("content") or []:
        parts.append(_adf_text(child))
    if value.get("type") in ("paragraph", "heading", "bulletList", "orderedList",
                             "listItem", "blockquote", "codeBlock"):
        parts.append("\n")
    return "".join(parts)


def _adf_doc(text: str) -> dict:
    """One paragraph per line: a multi-line body keeps its line breaks.

    A single paragraph with embedded newlines renders as one blob, which hid
    the evidence a job comment has to carry (counts, brier, state).
    """
    lines = [ln for ln in (text or "").splitlines() if ln.strip()]
    return {"type": "doc", "version": 1, "content": [
        {"type": "paragraph", "content": [{"type": "text", "text": ln}]}
        for ln in lines
    ]}


def _issue_repo(fields: dict) -> str:
    comps = [c.get("name", "") for c in (fields.get("components") or [])]
    for c in comps:
        if c in REPOS:
            return c
    labels = [str(x) for x in (fields.get("labels") or [])]
    for l in labels:
        if l in REPOS:
            return l
    return comps[0] if comps else (labels[0] if labels else "")


async def fetch_open_tasks(client=None, project_key: str = None) -> list[dict]:
    """Fetch open issues from Jira KAN, paginated, in narad's card shape.

    Only **pickable** work units are returned: Features and Tasks. Epics are
    containers (they close when their children are Done) and Subtasks are phases
    executed *within* a Feature's session - neither is a cold-pickable unit for
    the autonomous loop.
    """
    project = project_key or JIRA_PROJECT
    base = {
        "jql": f"project = {project} AND status != Done ORDER BY updated DESC",
        "fields": "summary,status,description,labels,components,updated,issuetype",
        "maxResults": 100,
    }
    tasks = []
    token = None
    while True:
        params = dict(base)
        if token:
            params["nextPageToken"] = token
        data = _request("GET", "/search/jql", params=params)
        for item in data.get("issues", []):
            f = item.get("fields") or {}
            itype = ((f.get("issuetype") or {}).get("name", "") or "").lower()
            if itype in ("epic", "subtask", "sub-task"):
                continue  # containers / phases, not pickable units
            labels = [str(x) for x in (f.get("labels") or [])]
            status = (f.get("status") or {}).get("name", "")
            key = item.get("key", "")
            tasks.append({
                "id": key,
                "number": int(key.rsplit("-", 1)[-1]) if key.rsplit("-", 1)[-1].isdigit() else None,
                "title": f.get("summary") or "",
                "status": canonical_status(status),
                "desc": _adf_text(f.get("description")),
                "repo": _issue_repo(f),
                "labels": ",".join(labels),
                "project_key": project,
                "project_title": JIRA_PROJECT_TITLE,
            })
        token = data.get("nextPageToken")
        if not token:
            break
    return tasks


async def fetch_project_tasks(project_number: int = None, project_key: str = None) -> list[dict]:
    """Legacy-compatible alias. Jira has no numeric project number."""
    return await fetch_open_tasks(project_key=project_key or JIRA_PROJECT)


async def create_task(client=None, title: str = None, desc: str = "",
                      status: str = "Backlog", project_key: str = None, **kwargs) -> dict:
    """Create a Task in Jira KAN; transition from Idea if a later status is asked for."""
    project = project_key or JIRA_PROJECT
    title = title or kwargs.get("title", "")
    labels = kwargs.get("labels") or []
    if isinstance(labels, str):
        labels = [labels]
    fields = {
        "project": {"key": project},
        "summary": title[:200],
        "issuetype": {"name": "Task"},
        "description": _adf_doc((desc or "")[:2000]),
    }
    if labels:
        fields["labels"] = labels
    repo = kwargs.get("repo", "")
    if repo in REPOS:
        fields["components"] = [{"name": repo}]
    created = _request("POST", "/issue", payload={"fields": fields})
    key = created.get("key", "")
    target = canonical_status(status)
    if target != "Backlog":
        await set_status(item_id=key, status=target)
    return {"id": key,
            "number": int(key.rsplit("-", 1)[-1]) if key.rsplit("-", 1)[-1].isdigit() else None,
            "title": title}


async def create_subtask(parent: str, summary: str, description: str = "",
                          components: list = None, labels: list = None) -> dict:
    """Create a Sub-task under a parent issue (Epic/Task)."""
    project = JIRA_PROJECT
    fields = {
        "project": {"key": project},
        "summary": summary[:200],
        "issuetype": {"name": "Sub-task"},
        "description": _adf_doc((description or "")[:2000]),
        "parent": {"key": parent},
    }
    if components:
        fields["components"] = [{"name": c} for c in components if c in REPOS]
    if labels:
        fields["labels"] = labels
    created = _request("POST", "/issue", payload={"fields": fields})
    key = created.get("key", "")
    return {"id": key,
            "number": int(key.rsplit("-", 1)[-1]) if key.rsplit("-", 1)[-1].isdigit() else None,
            "title": summary}


async def set_status(client=None, item_id: str = None, status: str = "Backlog",
                     project_key: str = None, **kwargs) -> None:
    """Move a Jira issue to the matching workflow status. Fail closed if absent."""
    key = item_id or kwargs.get("item_id", "")
    if not key or "-" not in key:
        raise RuntimeError(f"not a Jira issue key: {key!r}")
    target = JIRA_STATUS.get(canonical_status(status))
    if target is None:
        raise RuntimeError(f"no Jira status mapping for {status!r}")
    transitions = _request("GET", f"/issue/{key}/transitions").get("transitions", [])
    match = next((t for t in transitions
                  if (t.get("to") or {}).get("name", "").strip().lower() == target.lower()), None)
    if match is None:
        raise RuntimeError(f"no transition to {target!r} for {key}: "
                           + ", ".join((t.get("to") or {}).get("name", "") for t in transitions))
    _request("POST", f"/issue/{key}/transitions", payload={"transition": {"id": match["id"]}})




async def archive_tasks_by_component(repo_component: str, project_key: str = None) -> dict:
    """Archive all issues for a deprecated repo component.
    
    Transitions issues to Done with 'archived' resolution where supported,
    or just transitions to Done with a comment explaining the repo is archived.
    
    Returns dict with counts: {total, archived, errors}
    """
    project = project_key or JIRA_PROJECT
    base = {
        "jql": f"project = {project} AND component = {repo_component} ORDER BY updated DESC",
        "fields": "summary,status,components,labels",
        "maxResults": 100,
    }
    
    results = {"total": 0, "archived": 0, "errors": []}
    token = None
    
    while True:
        params = dict(base)
        if token:
            params["nextPageToken"] = token
        data = _request("GET", "/search/jql", params=params)
        
        for item in data.get("issues", []):
            results["total"] += 1
            key = item.get("key", "")
            f = item.get("fields") or {}
            current_status = (f.get("status") or {}).get("name", "")
            
            try:
                # If already Done, just add a comment
                if canonical_status(current_status) == "Done":
                    _request("POST", f"/issue/{key}/comment",
                             payload={"body": _adf_doc(f"[Archived] Repo {repo_component} is deprecated/archived. Issue closed as part of repo cleanup.")})
                    results["archived"] += 1
                else:
                    # Transition to Done
                    target = JIRA_STATUS["Done"]
                    transitions = _request("GET", f"/issue/{key}/transitions").get("transitions", [])
                    match = next((t for t in transitions
                                  if (t.get("to") or {}).get("name", "").strip().lower() == target.lower()), None)
                    if match:
                        _request("POST", f"/issue/{key}/transitions",
                                 payload={"transition": {"id": match["id"]}})
                        # Add comment
                        _request("POST", f"/issue/{key}/comment",
                                 payload={"body": _adf_doc(f"[Archived] Repo {repo_component} is deprecated/archived. Auto-transitioned to Done as part of repo cleanup.")})
                        results["archived"] += 1
                    else:
                        results["errors"].append(f"{key}: no transition to Done")
            except Exception as e:
                results["errors"].append(f"{key}: {str(e)[:200]}")
        
        token = data.get("nextPageToken")
        if not token:
            break
    
    return results


async def archive_all_deprecated_repos(project_key: str = None) -> dict:
    """Archive tasks for all deprecated repos in ARCHIVED_REPOS."""
    all_results = {}
    for repo in sorted(ARCHIVED_REPOS):
        print(f"Archiving tasks for {repo}...")
        result = await archive_tasks_by_component(repo, project_key)
        all_results[repo] = result
        print(f"  {repo}: {result['archived']}/{result['total']} archived, {len(result['errors'])} errors")
    return all_results


async def fetch_all_issues_by_component(project_key: str = None) -> dict:
    """Fetch all issues grouped by component (repo), including Done status."""
    project = project_key or JIRA_PROJECT
    base = {
        "jql": f"project = {project} ORDER BY component, updated DESC",
        "fields": "summary,status,components,labels",
        "maxResults": 100,
    }
    
    by_component = {}
    token = None
    
    while True:
        params = dict(base)
        if token:
            params["nextPageToken"] = token
        data = _request("GET", "/search/jql", params=params)
        
        for item in data.get("issues", []):
            f = item.get("fields") or {}
            comps = [c.get("name", "") for c in (f.get("components") or [])]
            component = comps[0] if comps else "(no component)"
            if component not in by_component:
                by_component[component] = []
            by_component[component].append({
                "key": item.get("key", ""),
                "summary": f.get("summary", ""),
                "status": (f.get("status") or {}).get("name", ""),
            })
        
        token = data.get("nextPageToken")
        if not token:
            break
    
    return by_component


async def get_project_info(project_key: str = None) -> dict:
    """Legacy-compatible project description."""
    return _request("GET", f"/project/{project_key or JIRA_PROJECT}")


# ---------------------------------------------------------------- Jira Epic/Subtask Helpers (KAN-340)

async def add_comment(key: str, body: str) -> str:
    """Add a comment to a Jira issue. Returns comment ID."""
    payload = {"body": _adf_doc(body)}
    resp = _request("POST", f"/issue/{key}/comment", payload=payload)
    return resp.get("id", "")


async def add_label(key: str, label: str) -> None:
    """Add one label, keeping the ones the issue already carries."""
    issue = await get_issue(key)
    labels = list((issue.get("fields") or {}).get("labels") or [])
    if label in labels:
        return
    labels.append(label)
    _request("PUT", f"/issue/{key}", payload={"fields": {"labels": labels}})


async def assign_issue(key: str, account_id: str) -> None:
    """Assign a Jira issue to a user by accountId."""
    _request("PUT", f"/issue/{key}", payload={"fields": {"assignee": {"id": account_id}}})


async def get_issue(key: str) -> dict:
    """Get a single Jira issue by key with full fields."""
    return _request("GET", f"/issue/{key}", params={"fields": "summary,status,description,components,labels,assignee,issuetype,parent"})


async def get_subtasks(parent_key: str) -> list[dict]:
    """Fetch all subtasks/children of a parent issue (Epic)."""
    project = JIRA_PROJECT
    base = {
        "jql": f"project = {project} AND parent = {parent_key} ORDER BY updated DESC",
        "fields": "summary,status,components,labels,issuetype",
        "maxResults": 100,
    }
    subtasks = []
    token = None
    while True:
        params = dict(base)
        if token:
            params["nextPageToken"] = token
        data = _request("GET", "/search/jql", params=params)
        for item in data.get("issues", []):
            f = item.get("fields") or {}
            itype = ((f.get("issuetype") or {}).get("name", "") or "").lower()
            subtasks.append({
                "id": item.get("key", ""),
                "title": f.get("summary") or "",
                "status": canonical_status((f.get("status") or {}).get("name", "")),
                "type": itype,
                "labels": [str(x) for x in (f.get("labels") or [])],
            })
        token = data.get("nextPageToken")
        if not token:
            break
    return subtasks


async def transition_to(key: str, status_name: str) -> None:
    """Transition issue to a status by name (reuses set_status logic)."""
    await set_status(item_id=key, status=status_name)


def is_parent_done(children: list[dict]) -> bool:
    """Return True if all child issues are Done."""
    if not children:
        return False
    return all(c.get("status") == "Done" for c in children)


def is_pickable_task(issue: dict) -> bool:
    """Check if an issue is a pickable Feature/Task (not Epic/Subtask)."""
    itype = issue.get("type", "").lower()
    return itype in ("feature", "task", "story") and issue.get("status") in ("To Do", "In Progress")


async def self_assign_first_pickable(account_id: str) -> str | None:
    """Find and self-assign first pickable To Do/In Progress task. Returns issue key."""
    tasks = await fetch_open_tasks()
    for t in tasks:
        if is_pickable_task({"type": t.get("labels", "").split(",")[0] if t.get("labels") else "task", "status": t.get("status")}):
            await assign_issue(t["id"], account_id)
            return t["id"]
    return None
