"""Stage M: the branch + 24h merge window, the merger loop and the daily digest.

Auto-merge is **off** unless ``NARAD_AUTOMERGE=1`` - the owner flips it after a
week of real telemetry (spec: standing pre-authorization, D1 = option C).
Everything else works now: ``/veto``, ``/merge`` (owner-initiated, early),
``/revert`` and the daily digest.
"""
import os
import time
from datetime import datetime, timedelta, timezone

import daemon.config as cfg
import daemon.db as db
import daemon.gitops as gitops
import daemon.jira_tasks as tasks
import daemon.telegram as tg

IST = timezone(timedelta(hours=5, minutes=30))
DEFAULT_WINDOW_HOURS = 24


def automerge_enabled() -> bool:
    return os.environ.get("NARAD_AUTOMERGE", "").strip().lower() in ("1", "true", "yes", "on")


def window_hours() -> int:
    try:
        return int(cfg.CFG.get("merge_window_hours", DEFAULT_WINDOW_HOURS))
    except (TypeError, ValueError):
        return DEFAULT_WINDOW_HOURS


def pending(conn) -> list:
    """Runs that were pushed to a branch and are waiting to be merged."""
    return conn.execute(
        "SELECT * FROM runs WHERE push_sha IS NOT NULL AND push_sha<>'' "
        "AND (merged_sha IS NULL OR merged_sha='') AND COALESCE(vetoed,0)=0 "
        "ORDER BY id").fetchall()


def window_end(row, hours: int | None = None) -> float:
    hours = window_hours() if hours is None else hours
    pushed = row["pushed_at"] if "pushed_at" in row.keys() else None
    base = pushed or row["finished"] or row["started"] or 0
    return float(base) + hours * 3600


def merge_ready(row, now: float, hours: int | None = None) -> tuple[bool, str]:
    """The M2 gate list: age, no veto, not frozen, no protected path."""
    if row["touched_protected"]:
        return False, "protected path - owner approval required"
    if now < window_end(row, hours):
        return False, "waiting for the merge window"
    return True, "ready"


def verdict(text: str) -> str:
    """Green/red from a verify summary. Unknown fails closed."""
    t = (text or "").lower()
    for bad in ("fail", "error", "not passing", "✗", "broken"):
        if bad in t:
            return "red"
    for good in ("pass", "green", "ok", "success"):
        if good in t:
            return "green"
    return "red"


async def verify_branch(repo: str) -> str:
    """Re-run the repo's own verify on the branch head."""
    import daemon.executor as executor
    out = await executor.hybrid_run(
        "Verify the last change in this repo: run lint/typecheck/tests defined for it, "
        "summarize pass/fail tersely.", model=cfg.CFG["model_scout"], cwd=repo)
    return verdict(out)


async def merge_run(conn, row, client, *, verify=None, merge=None, hours=None,
                    force: bool = False) -> dict:
    """Merge one queued run: re-verify the branch head, merge it, close the card.

    `force=True` is the owner's explicit /merge: it skips the protected-path
    hold (the owner IS the approval) but never the freeze.
    """
    repo = row["repo"]
    if not repo:
        return {"ok": False, "run": row["id"], "reason": "no repo on record"}
    if db.get_flag(conn, "global_freeze"):
        return {"ok": False, "run": row["id"], "reason": "frozen"}
    if row["touched_protected"] and not force:
        return {"ok": False, "run": row["id"], "reason": "protected path - owner approval required"}
    v = verify or verify_branch
    res = await v(repo)
    if res != "green":
        db.log_event(conn, "merge_verify_red", f"run {row['id']}: verify {res}")
        return {"ok": False, "run": row["id"], "reason": f"verify {res} on the branch head"}
    try:
        sha = (merge or gitops.merge_branch)(repo, row["branch"])
    except Exception as e:  # noqa: BLE001 - a failed merge must not kill the loop
        db.log_event(conn, "merge_failed", f"run {row['id']}: {e}")
        return {"ok": False, "run": row["id"], "reason": str(e)[:200]}
    db.record_merge(conn, row["id"], sha)
    try:
        await tasks.set_status(client, row["notion_id"], cfg.CFG["status_done"])
    except Exception as e:  # noqa: BLE001 - the card can be fixed later, the merge is done
        db.log_event(conn, "task_status_failed", f"run {row['id']}: {e}")
    db.append_lesson(f"merged {row['title']}", {"run_id": row["id"], "sha": sha[:8]})
    await tg.send(client, f"merged: {row['title']} -> {sha[:8]}")
    return {"ok": True, "run": row["id"], "sha": sha[:8]}


async def merge_tick(conn, client, now: float | None = None, *, verify=None, merge=None) -> list[dict]:
    """The merger loop (one tick). Merges every run whose window has passed."""
    now = time.time() if now is None else now
    if not automerge_enabled():
        return []
    if db.get_flag(conn, "global_freeze"):
        return []
    out = []
    for row in pending(conn):
        ok, _reason = merge_ready(row, now)
        if not ok:
            continue
        out.append(await merge_run(conn, row, client, verify=verify, merge=merge))
    return out


def digest_body(conn, now: float | None = None) -> str:
    """M4: what ran, what waits on the window, what merged, what failed, plus T2 stats."""
    now = time.time() if now is None else now
    local = datetime.fromtimestamp(now, IST)
    since = now - 86400
    lines = [f"*narad daily digest* - {local:%Y-%m-%d %H:%M} IST", ""]

    ran = conn.execute("SELECT id,title,outcome,verify_status FROM runs WHERE started>=? "
                        "ORDER BY id DESC", (since,)).fetchall()
    lines.append(f"*ran (24h)*: {len(ran)}")
    for r in ran[:10]:
        lines.append(f"  #{r['id']} {str(r['title'])[:60]} - {r['outcome']}")

    waiting = pending(conn)
    lines.append("")
    lines.append(f"*green, waiting on the window*: {len(waiting)}")
    for r in waiting[:10]:
        left = max(0, int((window_end(r) - now) // 3600 + 1))
        lines.append(f"  #{r['id']} {str(r['title'])[:50]} - {left}h left ({r['branch']})")

    merged = conn.execute("SELECT id,title,merged_sha FROM runs WHERE merged_at>=? "
                           "ORDER BY id DESC", (since,)).fetchall()
    lines.append("")
    lines.append(f"*merged (24h)*: {len(merged)}")
    for r in merged[:10]:
        lines.append(f"  #{r['id']} {str(r['title'])[:60]} - {str(r['merged_sha'])[:8]}")

    failed = conn.execute("SELECT id,title,outcome FROM runs WHERE started>=? AND outcome LIKE 'error%' "
                           "ORDER BY id DESC", (since,)).fetchall()
    lines.append("")
    lines.append(f"*failed (24h)*: {len(failed)}")
    for r in failed[:10]:
        lines.append(f"  #{r['id']} {str(r['title'])[:60]} - {str(r['outcome'])[:80]}")

    st = db.stats(conn)
    lines.append("")
    lines.append(f"*stats*: runs={st['runs']} green={st['verify_green']} pushed={st['pushed']} "
                 f"merged={st['merged']} vetoed={st['vetoed']} reverted={st['reverted']} "
                 f"green_but_bad={st['green_but_bad']} protected={st['touched_protected']}")
    return "\n".join(lines)


async def maybe_digest(conn, client, now: float | None = None) -> bool:
    """Send the daily digest once per local day, at the configured hour."""
    now = time.time() if now is None else now
    local = datetime.fromtimestamp(now, IST)
    try:
        hour = int(cfg.CFG.get("digest_hour", 9))
    except (TypeError, ValueError):
        hour = 9
    if local.hour != hour:
        return False
    today = local.strftime("%Y-%m-%d")
    if db.get_flag(conn, "last_digest") == today:
        return False
    await tg.send(client, digest_body(conn, now))
    db.set_flag(conn, "last_digest", today)
    return True
