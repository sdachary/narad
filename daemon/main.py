"""Narad daemon entrypoint: notion poll loop + telegram command loop."""
import asyncio
import logging
import os
import re
import subprocess
import time

import httpx

import daemon.config as cfg
import daemon.db as db
import daemon.intent as intent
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
        try:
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
                elif not command.startswith("/"):
                    # free-text owner message: free-model intent, fail closed to status
                    parsed = await intent.intent(client, conn, u["chat"], u["text"], pause)
                    if parsed:
                        await intent.dispatch(parsed, client, conn, u["chat"], pause, resolve)
                    else:
                        ours = conn.execute(
                            "SELECT COUNT(*) c FROM runs WHERE outcome='ok'").fetchone()["c"]
                        await tg.send(client, f"narad alive. paused={pause['paused']}. "
                                              f"completed={ours}", chat_id=u["chat"])
        except Exception as e:  # noqa: BLE001 - DNS blips / API hiccups must not kill the daemon
            log.warning("telegram loop error: %s", e)
            await asyncio.sleep(5)


async def resolve(client, conn, approval_id: str, chat: int, state: str) -> None:
    pending = db.pending_approvals(conn)
    row = next((r for r in pending if str(r["id"]) == approval_id), None)
    if row is None:
        await tg.send(client, f"no pending approval {approval_id}", chat_id=chat)
        return
    db.resolve_approval(conn, row["id"], state)
    if state == "approved":
        title = (conn.execute("SELECT title FROM runs WHERE notion_id=? ORDER BY id DESC LIMIT 1",
                              (row["notion_id"],)).fetchone() or {"title": None})["title"]
        repo = db.last_run_repo(conn, row["notion_id"])
        pushed = "no repo on record"
        if repo:
            try:
                sha = _git_push(repo)
                pushed = f"pushed ({sha})"
            except Exception as e:  # noqa: BLE001 - push failure must not lose the approval
                await tg.send(client, f"push failed for {repo}: {e}", chat_id=chat)
                pushed = "NOT pushed"
            log.info("approval %s: push for %s -> %s", row["id"], repo, pushed)
        async with httpx.AsyncClient() as http:
            await notion.set_status(http, row["notion_id"], cfg.CFG["status_done"])
            await tg.send(client, f"approved: {title} - card Done, work {pushed}", chat_id=chat)
        return
    await tg.send(client, f"approval {approval_id} {state}", chat_id=chat)


def _git_push(repo: str) -> str:
    """repo is runs.repo: comma-joined work paths (one task may touch several)."""
    msg = "narad: apply approved run"
    id_args = ["-c", "user.name=narad", "-c", "user.email=sdachary@gmail.com"]
    shas = []
    for path in [p for p in repo.split(",") if p]:
        # container has no SSH key -> push SSH remotes over HTTPS with the
        # per-repo PAT (M1/K5 split: GITHUB_TOKEN_<REPO>); token goes inline
        # per push and is never written to remote config or disk
        name = os.path.basename(path).upper()
        tok = os.environ.get(f"GITHUB_TOKEN_{name}")
        push_cmd = ["git", "-C", path, "push", "-q"]
        if tok:
            r = subprocess.run(["git", "-C", path, "remote", "get-url", "origin"],
                               capture_output=True, text=True, timeout=30)
            url = r.stdout.strip()
            m = re.match(r"git@github\.com:(.+)/(.+)\.git$", url)
            if m:
                push_cmd.append(f"https://oauth2:{tok}@github.com/{m[1]}/{m[2]}.git")
        for cmd in (["git", "-C", path, *id_args, "add", "-A"],
                    ["git", "-C", path, *id_args, "commit", "-q", "-m", msg],
                    push_cmd):
            r = subprocess.run(cmd, cwd=path, capture_output=True, text=True, timeout=120)
            if r.returncode != 0:
                # ponytail: commit may fail with 'nothing to commit' - that's success
                if "nothing to commit" in r.stdout + r.stderr:
                    continue
                raise RuntimeError(f"{path}: {r.stderr.strip()[-300:]}")
        r = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=path,
                           capture_output=True, text=True, timeout=30)
        sha = r.stdout.strip() or "unknown-sha"
        shas.append(f"{os.path.basename(path)}@{sha}")
    return ",".join(shas) or "unknown-sha"


async def main_loop(client: httpx.AsyncClient, conn, pause: dict) -> None:
    while True:
        if pause["paused"]:
            await asyncio.sleep(5)
            continue
        try:
            pages = await notion.fetch_open_tasks(client)
            page = orchestrator.pick_next(pages, conn, cfg.CFG["status_priority"])
            if page:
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
