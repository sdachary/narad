"""Notion adapter - raw REST via httpx, no SDK."""
import httpx

import daemon.config as cfg


def Headers() -> dict:  # noqa: N802
    return {
        "Authorization": f"Bearer {cfg.NOTION_TOKEN}",
        "Notion-Version": cfg.CFG["notion_version"],
        "Content-Type": "application/json",
    }


async def fetch_open_tasks(client: httpx.AsyncClient) -> list[dict]:
    """All pages in the ACHA Tasks data source; status filtering happens here.

    Code-side filtering (not Notion filter) so the daemon survives select-name drift.
    """
    r = await client.post(f"https://api.notion.com/v1/data_sources/{cfg.NOTION_DS}/query",
                          headers=Headers(), json={})
    r.raise_for_status()
    result = r.json()
    # v1/fallback: some MCP-era ids route differently; body uses full HTTP data source API
    out = []
    for page in result.get("results", []):
        props = page.get("properties", {})
        title = "".join(t.get("plain_text", "")
                        for t in props.get("Name", {}).get("title", []))
        status = (props.get("Status", {}).get("select") or {}).get("name", "")
        desc = "".join(t.get("plain_text", "")
                       for t in props.get("Description", {}).get("rich_text", []))
        out.append({"id": page["id"], "title": title, "status": status, "desc": desc})
    return out


async def create_task(client: httpx.AsyncClient, title: str, desc: str = "",
                      status: str = "Proposed") -> dict:
    """Create a card. Status defaults to Proposed - the owner promotes it to To Do,
    so nothing narad (or the hub) creates can be picked up before review."""
    r = await client.post("https://api.notion.com/v1/pages", headers=Headers(),
                          json={"parent": {"type": "data_source_id", "data_source_id": cfg.NOTION_DS},
                                "properties": {
                                    "Name": {"title": [{"text": {"content": title[:200]}}]},
                                    "Status": {"select": {"name": status}},
                                    "Description": {"rich_text": [{"text": {"content": desc[:2000]}}]}}})
    if r.status_code == 400:
        raise RuntimeError(f"notion create_task: {r.text[:300]}")
    r.raise_for_status()
    return r.json()


def status_matches(want: list[str], have: str) -> bool:
    h = have.strip().lower()
    return any(w.lower() in h for w in want)


async def set_status(client: httpx.AsyncClient, page_id: str, status: str) -> None:
    r = await client.patch(f"https://api.notion.com/v1/pages/{page_id}",
                           headers=Headers(),
                           json={"properties": {"Status": {"select": {"name": status}}}})
    if r.status_code == 400:  # select name may not exist yet -> Notion API rejects; surface it
        raise RuntimeError(f"notion set_status {status!r}: {r.text[:200]}")
    r.raise_for_status()
