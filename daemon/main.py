"""Narad daemon entrypoint: notion poll loop + telegram command loop."""
import asyncio
import logging
import os
import time

import httpx

import daemon.commands as commands
import daemon.config as cfg
import daemon.db as db
import daemon.intent as intent
import daemon.merger as merger
import daemon.notion as notion
import daemon.orchestrator as orchestrator
import daemon.telegram as tg
import daemon.webui as webui

logging.basicConfig(level=os.environ.get("NARAD_LOG_LEVEL", "info").upper(),
                    format="%(asctime)s %(levelname)s %(name)s %(message)s")
# httpx logs the full request URL of every call at INFO - and the Telegram bot
# token lives in that URL's path. Those lines wrote the token into the container
# log, so httpx is dropped to WARNING (errors still come through).
logging.getLogger("httpx").setLevel(logging.WARNING)
log = logging.getLogger("narad")


async def telegram_loop(client: httpx.AsyncClient, conn, pause: dict) -> None:
    """Slash commands route through daemon.commands (the one dispatch path);
    free text goes to the intent model and is fail-closed to a status reply."""
    offset = 0
    while True:
        try:
            updates, offset = await tg.poll_updates(client, offset)
            for u in updates:
                text = u["text"].strip()
                parts = text.lower().split()
                if parts and parts[0].startswith("/"):
                    if parts[0] in ("/approve", "/reject", "/veto", "/merge", "/revert") and len(parts) > 1:
                        await commands.execute(conn, pause, parts[0][1:], parts[1],
                                               chat=u["chat"], client=client)
                    else:
                        out = await commands.execute(conn, pause, parts[0].lstrip("/"),
                                                     chat=u["chat"], client=client)
                        await tg.send(client, out["reply"], chat_id=u["chat"])
                    continue
                # free-text owner message: free-model intent, fail closed to status
                parsed = await intent.intent(client, conn, u["chat"], u["text"], pause)
                if parsed:
                    await intent.dispatch(parsed, client, conn, u["chat"], pause)
                else:
                    out = await commands.execute(conn, pause, "status",
                                                 chat=u["chat"], client=client)
                    await tg.send(client, out["reply"], chat_id=u["chat"])
        except Exception as e:  # noqa: BLE001 - DNS blips / API hiccups must not kill the daemon
            log.warning("telegram loop error: %s", e)
            await asyncio.sleep(5)


async def main_loop(client: httpx.AsyncClient, conn, pause: dict) -> None:
    while True:
        if pause["paused"]:
            await asyncio.sleep(5)
            continue
        try:
            pages = await notion.fetch_open_tasks(client)
            page = orchestrator.pick_next(
                pages, conn, cfg.CFG["status_priority"],
                notify=lambda t: asyncio.ensure_future(tg.send(client, t)))
            if page:
                await orchestrator.act(client, conn, page)
            # stage M: the merger tick (no-op unless NARAD_AUTOMERGE=1) and the daily digest
            await merger.merge_tick(conn, client)
            await merger.maybe_digest(conn, client)
        except Exception as e:  # noqa: BLE001
            log.exception("main loop error")
            db.log_event(conn, "loop_error", str(e))
        await asyncio.sleep(cfg.POLL_SECONDS)


async def run():
    missing = cfg.check_env()
    if missing:
        raise SystemExit(f"missing env: {missing}")
    conn = db.open_db()
    # runs orphaned by a daemon crash (finished IS NULL) would poison pick_next forever
    conn.execute("UPDATE runs SET finished=?, outcome='error: interrupted (daemon restart)' "
                 "WHERE finished IS NULL", (time.time(),))
    conn.commit()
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
