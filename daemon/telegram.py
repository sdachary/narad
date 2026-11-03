"""Telegram adapter - long polling, allowlist-gated, httpx only."""
import httpx

import daemon.config as cfg

API = "https://api.telegram.org"


def _check_update(update: dict) -> dict | None:
    msg = update.get("message") or {}
    chat_id = (msg.get("from") or {}).get("id") or msg.get("chat", {}).get("id")
    if chat_id not in cfg.TG_ALLOWED:
        return None
    return {"chat": chat_id, "text": msg.get("text", ""), "name": (msg.get("from") or {}).get("username", "")}


async def send(client: httpx.AsyncClient, text: str, chat_id: int | None = None) -> None:
    target = chat_id or (min(cfg.TG_ALLOWED) if cfg.TG_ALLOWED else None)
    if not target:
        return
    r = await client.post(f"{API}/bot{cfg.TG_TOKEN}/sendMessage",
                          json={"chat_id": target, "text": text[:4000]})
    r.raise_for_status()


async def poll_updates(client: httpx.AsyncClient, offset: int) -> tuple[list[dict], int]:
    """Returns (updates, next_offset). Blocking call (long poll); runs as its own task."""
    r = await client.get(f"{API}/bot{cfg.TG_TOKEN}/getUpdates",
                         params={"timeout": cfg.CFG["telegram_poll_timeout"], "offset": offset},
                         timeout=cfg.CFG["telegram_poll_timeout"] + 10)
    data = r.json()
    updates = [u for u in filter(None, map(_check_update, data.get("result", [])))]
    next_offset = offset
    for u in data.get("result", []):
        next_offset = u["update_id"] + 1
    return updates, next_offset


async def send_run_status(client: httpx.AsyncClient, run_data: dict, state_data: dict) -> None:
    """Format and send run status to Telegram.
    
    Args:
        client: httpx async client
        run_data: Dictionary with run information (id, title, status, etc.)
        state_data: Dictionary with overall state (paused, cycles, etc.)
    """
    # Format the message
    paused = state_data.get("paused", False)
    runs = run_data.get("runs", [])
    running = [r for r in runs if not r.get("finished", False)]
    
    lines = []
    lines.append(f"*narad* status")
    lines.append(f"")
    
    if paused:
        lines.append(f"*Paused*")
    elif running:
        r = running[0]
        lines.append(f"*Run {r.get('id', '?')}*")
        lines.append(f"*{r.get('title', 'No title')}*")
        lines.append(f"Status: {r.get('status_in', '?')}")
    else:
        lines.append(f"*Idle*")
        lines.append(f"Board is quiet")
    
    lines.append(f"")
    lines.append(f"Cycles: {state_data.get('cycles', 0)}")
    lines.append(f"Poll interval: {state_data.get('poll_seconds', 4)}s")
    
    text = "\n".join(lines)
    
    # Send the message
    target = min(cfg.TG_ALLOWED) if cfg.TG_ALLOWED else None
    if not target:
        return
    await client.post(f"{API}/bot{cfg.TG_TOKEN}/sendMessage",
                      json={"chat_id": target, "text": text[:4000]})
