"""Narad daemon entrypoint: notion poll loop + telegram command loop."""
import asyncio
import logging
import os

import httpx

import daemon.config as cfg
import daemon.db as db
import daemon.notion as notion
import daemon.orchestrator as orchestrator
import daemon.telegram as tg
import daemon.webui as webui

logging.basicConfig(level=os.environ.get("NARAD_LOG_LEVEL", "info").upper(),
                    format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("narad")


async def telegram_loop(client: httpx.AsyncClient, conn, pause: dict) -> None:
    """Commands: /status /pause /resume /approve <id> /reject <id>."""
    offset = 0
    while True:
        updates, offset = await tg.poll_updates(client, offset)
        for u in updates:
            command = u["text"].strip().lower()
            if command == "/status":
                ours = conn.execute("SELECT COUNT(*) c FROM runs WHERE outcome='ok'").fetchone()["c"]
                await tg.send(client, f"narad alive. paused={pause['paused']}. completed={ours}",
                              chat_id=u["chat"])
            elif command == "/pause":
                pause["paused"] = True
                await tg.send(client, "paused - no new task pickup", chat_id=u["chat"])
            elif command == "/resume":
                pause["paused"] = False
                await tg.send(client, "resumed", chat_id=u["chat"])
            elif command.startswith("/approve "):
                await resolve(client, conn, command.split()[1], u["chat"], "approved")
            elif command.startswith("/reject "):
                await resolve(client, conn, command.split()[1], u["chat"], "rejected")


async def resolve(client, conn, approval_id: str, chat: int, state: str) -> None:
    pending = db.pending_approvals(conn)
    row = next((r for r in pending if str(r["id"]) == approval_id), None)
    if row is None:
        await tg.send(client, f"no pending approval {approval_id}", chat_id=chat)
        return
    db.resolve_approval(conn, row["id"], state)
    if state == "approved":
        async with httpx.AsyncClient() as http:
            await notion.set_status(http, row["notion_id"], cfg.CFG["status_done"])
    await tg.send(client, f"approval {approval_id} {state}", chat_id=chat)


async def main_loop(client: httpx.AsyncClient, conn, pause: dict) -> None:
    import time
    while True:
        if pause["paused"]:
            await asyncio.sleep(5)
            continue
        try:
            pages = await notion.fetch_open_tasks(client)
            page = orchestrator.pick_next(pages, cfg.CFG["status_priority"])
            if page:
                last = conn.execute(
                    "SELECT started, outcome FROM runs WHERE notion_id=? AND finished IS NOT NULL "
                    "ORDER BY id DESC LIMIT 1", (page["id"],)).fetchone()
                done = last and (last["outcome"].startswith("ok") or last["outcome"] == "planned")
                # failed/blocked cards retry after 30min backoff (never a 60s storm)
                if not done and (last is None or time.time() - last["started"] > 1800):
                    await orchestrator.act(client, conn, page)
        except Exception as e:  # noqa: BLE001
            log.exception("main loop error")
            db.log_event(conn, "loop_error", str(e))
        await asyncio.sleep(cfg.POLL_SECONDS)


async def run():
    missing = cfg.check_env()
    if missing:
        raise SystemExit(f"missing env: {missing}")
    conn = db.open_db()
    pause = {"paused": False}
    async with httpx.AsyncClient() as client:
        webui.start_webui(conn, pause)
        await tg.send(client, "narad up")
        await asyncio.gather(main_loop(client, conn, pause),
                             telegram_loop(client, conn, pause))


if __name__ == "__main__":
    try:
        asyncio.run(run())
    except KeyboardInterrupt:
        pass
