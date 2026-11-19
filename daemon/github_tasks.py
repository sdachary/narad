"""GitHub Projects v2 adapter for narad - raw GraphQL via httpx, no SDK.

GitHub Projects adapter for narad. GitHub Project #4 is the single
source of truth for tasks. Credentials are the same GitHub token mcp-hub uses
(GITHUB_TOKEN in .env), so narad and the hub share one project view.

Public API kept identical so orchestrator/commands/merger/webui/api callers
need no changes.
"""

import httpx

import daemon.config as cfg

CANONICAL_STATUS = {
    "backlog": "Backlog",
    "todo": "To Do",
    "todos": "To Do",
    "inprogress": "In Progress",
    "active": "In Progress",
    "done": "Done",
    "won'tdo": "Won't Do",
}

GH_OPTION_ID = {
    "Backlog": "41191ae2",
    "Todo": "f75ad846",
    "In Progress": "47fc9ee4",
    "Done": "98236657",
}
STATUS_TO_GH = {
    "Backlog": "Backlog", "To Do": "Todo", "Todo": "Todo",
    "In Progress": "In Progress", "Active": "In Progress", "Done": "Done",
}


def _squash(text: str) -> str:
    return "".join(text.split()).lower()


def canonical_status(raw: str) -> str:
    name = raw.strip()
    return CANONICAL_STATUS.get(_squash(name), name)


def _headers() -> dict:
    return {"Authorization": f"Bearer {cfg.GITHUB_TOKEN}",
            "Content-Type": "application/json",
            "Accept": "application/vnd.github+json"}


async def _gql(client: httpx.AsyncClient, query: str, variables: dict) -> dict:
    r = await client.post("https://api.github.com/graphql", headers=_headers(),
                          json={"query": query, "variables": variables})
    r.raise_for_status()
    data = r.json()
    if "errors" in data:
        raise RuntimeError(f"github graphql: {str(data['errors'])[:300]}")
    return data["data"]


def _to_task(item: dict) -> dict | None:
    c = item.get("content") or {}
    if not c.get("number"):
        return None
    status = "Backlog"
    for fv in item.get("fieldValues", {}).get("nodes", []):
        f = fv.get("field") or {}
        if f.get("name") == "Status":
            status = canonical_status(fv.get("name", "Backlog"))
            break
    labels = [l["name"] for l in c.get("labels", {}).get("nodes", [])]
    return {
        "id": item["id"],                     # project item id PVTI_...
        "issue_node_id": c.get("id", ""),
        "number": c["number"],
        "title": c.get("title", ""),
        "status": status,
        "desc": c.get("body") or "",
        "repo": (c.get("repository") or {}).get("name", ""),
        "labels": ",".join(labels),
    }


async def fetch_open_tasks(client: httpx.AsyncClient) -> list[dict]:
    query = """
    query($login: String!, $number: Int!, $limit: Int!) {
      user(login: $login) { projectV2(number: $number) { items(first: $limit) {
        nodes {
          id
          content { ... on Issue {
            id number title body state
            repository { name }
            labels(first: 10) { nodes { name } }
          } }
          fieldValues(first: 20) { nodes {
            ... on ProjectV2ItemFieldSingleSelectValue {
              field { ... on ProjectV2SingleSelectField { name } }
              name
            }
          } }
        }
      } } }
    }
    """
    data = await _gql(client, query, {"login": cfg.GITHUB_ORG,
                                      "number": cfg.GITHUB_PROJECT_NUMBER,
                                      "limit": 100})
    items = data["user"]["projectV2"]["items"]["nodes"]
    return [t for t in (_to_task(i) for i in items) if t]


async def create_task(client: httpx.AsyncClient, title: str, desc: str = "",
                      status: str = "Backlog") -> dict:
    r = await client.post(
        f"https://api.github.com/repos/{cfg.GITHUB_ORG}/{cfg.GITHUB_DEFAULT_REPO}/issues",
        headers=_headers(),
        json={"title": title[:200], "body": desc[:2000],
              "labels": [cfg.GITHUB_DEFAULT_REPO, "backlog"]})
    if r.status_code >= 400:
        raise RuntimeError(f"github create_task: {r.status_code} {r.text[:300]}")
    issue = r.json()
    await _gql(client, """
      mutation($p: ID!, $c: ID!) {
        addProjectV2ItemById(input: {projectId: $p, contentId: $c}) { item { id } }
      }
    """, {"p": cfg.GITHUB_PROJECT_ID, "c": issue["node_id"]})
    return {"id": issue["node_id"], "number": issue["number"], "title": title}


async def set_status(client: httpx.AsyncClient, item_id: str, status: str) -> None:
    name = canonical_status(status)
    gh = STATUS_TO_GH.get(name, name)
    oid = GH_OPTION_ID.get(gh)
    if not oid:
        raise RuntimeError(f"github set_status: unknown status {status!r}")
    await _gql(client, """
      mutation($p: ID!, $i: ID!, $f: ID!, $o: String!) {
        updateProjectV2ItemFieldValue(input: {
          projectId: $p, itemId: $i, fieldId: $f,
          value: {singleSelectOptionId: $o}
        }) { projectV2Item { id } }
      }
    """, {"p": cfg.GITHUB_PROJECT_ID, "i": item_id,
          "f": cfg.GITHUB_STATUS_FIELD_ID, "o": oid})


def status_matches(want: list[str], have: str) -> bool:
    h = _squash(canonical_status(have))
    return any(_squash(canonical_status(w)) in h for w in want)
