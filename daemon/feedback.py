"""Customer feedback loop (KAN-278).

Signals are counts only, keyed on template_id. No query text, no descriptions,
no emails, no customer identifiers ever enter the events table: the payload key
set is fixed and aggregation drops any row that does not match it exactly.

Reporting is opt-out (NARAD_FEEDBACK=off) and only paid installs report. The
monthly step is self-gated by a flag in the existing db.flags table, so it
runs once per month from the normal 60s poll — no new timer to deploy.
"""

from __future__ import annotations

import json
import logging
import os
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable

from . import db, jira_tasks

logger = logging.getLogger("narad.feedback")

IST = timezone(timedelta(hours=5, minutes=30))
FEEDBACK_KIND = "feedback_signal"
SIGNALS = ("notion_publish", "template_view", "edit_count")
PAYLOAD_KEYS = frozenset(("template_id", "signal", "count", "month"))
ISSUE_PREFIX = "[template] v2 candidates \u2014 "


# ---------------------------------------------------------------- opt-out / gate

def enabled() -> bool:
    """NARAD_FEEDBACK=off disables emitting AND reporting."""
    return os.environ.get("NARAD_FEEDBACK", "").strip().lower() not in (
        "off", "0", "false", "no",
    )


def paid_install() -> bool:
    """Reuse the license decision, offline: free/unlicensed installs never report."""
    from .license import LicenseManager

    pubkey_hex = os.environ.get("NARAD_LICENSE_PUBKEY", "")
    if not pubkey_hex:
        return False
    try:
        pubkey = bytes.fromhex(pubkey_hex)
    except ValueError:
        return False
    manager = LicenseManager(
        pubkey, state_path=os.environ.get("NARAD_LICENSE_STATE", "/data/license.json")
    )
    return manager.status().allows("feedback")


def month_key(ts: float | None = None) -> str:
    return datetime.fromtimestamp(time.time() if ts is None else ts, IST).strftime("%Y-%m")


def month_bounds(month: str) -> tuple[float, float]:
    year, mon = (int(part) for part in month.split("-"))
    start = datetime(year, mon, 1, tzinfo=IST)
    end = datetime(year + (mon == 12), (mon % 12) + 1, 1, tzinfo=IST)
    return start.timestamp(), end.timestamp()


# ---------------------------------------------------------------- emitter

def signal_payload(template_id: str, signal: str, *, count: int = 1,
                   month: str | None = None) -> dict[str, Any]:
    """The complete allowlisted payload — callers cannot attach extra fields."""
    if signal not in SIGNALS:
        raise ValueError(f"signal not allowed: {signal}")
    template = str(template_id).strip()
    if not template or len(template) > 128:
        raise ValueError("template_id must be 1-128 characters")
    n = int(count)
    if n < 1:
        raise ValueError("count must be positive")
    return {
        "template_id": template[:128], "signal": signal, "count": n,
        "month": month or month_key(),
    }


def emit_signal(conn: Any, template_id: str, signal: str, *, count: int = 1,
                month: str | None = None) -> dict[str, Any] | None:
    if not enabled():
        return None
    payload = signal_payload(template_id, signal, count=count, month=month)
    db.log_event(conn, FEEDBACK_KIND, json.dumps(payload, sort_keys=True))
    return payload


# ---------------------------------------------------------------- aggregation

def aggregate(conn: Any, month: str | None = None) -> dict[str, Any]:
    month = month or month_key()
    lo, hi = month_bounds(month)
    rows = conn.execute(
        "SELECT text FROM events WHERE kind = ? AND ts >= ? AND ts < ?",
        (FEEDBACK_KIND, lo, hi),
    ).fetchall()
    totals: dict[tuple[str, str], int] = {}
    for row in rows:
        try:
            payload = json.loads(row[0])
        except (TypeError, ValueError):
            continue
        if not isinstance(payload, dict) or frozenset(payload) != PAYLOAD_KEYS:
            continue  # never count a payload carrying anything but the allowlist
        key = (payload["template_id"], payload["signal"])
        totals[key] = totals.get(key, 0) + int(payload["count"])
    ranked = [
        {"template_id": k[0], "signal": k[1], "count": n}
        for k, n in sorted(totals.items(), key=lambda item: (-item[1], item[0]))
    ]
    return {
        "month": month,
        "generated_at": datetime.now(IST).isoformat(),
        "signals": ranked,
    }


# ---------------------------------------------------------------- report / email

def feedback_dir() -> Path:
    return Path(os.environ.get("NARAD_FEEDBACK_DIR", "/data/feedback"))


def write_report(report: dict[str, Any], base: str | Path | None = None) -> Path:
    target = Path(base) if base else feedback_dir()
    target.mkdir(parents=True, exist_ok=True)
    path = target / f"{report['month']}.json"
    path.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")
    return path


def report_text(report: dict[str, Any], path: Path) -> str:
    lines = [f"narad template feedback \u2014 {report['month']}", ""]
    lines += [f"  {s['count']:>5}  {s['signal']:<15} {s['template_id']}"
              for s in report["signals"]] or ["  no signals this month"]
    lines += ["", f"Report: {path}", "Signals are counts only; no customer content is collected."]
    return "\n".join(lines)


def email_report(report: dict[str, Any], path: Path,
                 post: Callable[[dict[str, Any]], None] | None = None) -> bool:
    """Resend via stdlib urllib, no new dependency. Returns False when unconfigured."""
    api_key = os.environ.get("RESEND_API_KEY", "")
    recipient = os.environ.get("FEEDBACK_EMAIL_TO") or os.environ.get("ATLASSIAN_EMAIL", "")
    if not api_key or not recipient:
        logger.info("feedback email skipped: RESEND_API_KEY or recipient not configured")
        return False
    payload = {
        "from": os.environ.get("RESEND_FROM_EMAIL", "Narad <onboarding@vayalabs.in>"),
        "to": [recipient],
        "subject": f"[narad] template feedback {report['month']}",
        "text": report_text(report, path),
    }
    if post is not None:
        post(payload)
        return True
    request = urllib.request.Request(
        "https://api.resend.com/emails",
        data=json.dumps(payload).encode(),
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=20) as response:
        response.read()
    return True


# ---------------------------------------------------------------- Jira backlog

async def _update_issue(key: str, body: str) -> None:
    # Reuse the existing Jira auth/transport instead of a second client.
    await jira_tasks._request("PUT", f"/issue/{key}",
                              payload={"fields": {"description": jira_tasks._adf_doc(body)}})


def issue_body(report: dict[str, Any]) -> str:
    lines = [f"Top template signals for {report['month']} (counts only, no content):", ""]
    lines += [f"- {s['template_id']}: {s['signal']} x{s['count']}" for s in report["signals"]]
    lines += ["", "Emit more template_view / edit_count signals to improve the ranking."]
    return "\n".join(lines)


async def sync_jira(report: dict[str, Any], *,
                    fetch: Callable[..., Any] | None = None,
                    create: Callable[..., Any] | None = None,
                    update: Callable[..., Any] | None = None) -> str | None:
    """Create the month's backlog issue once; update it on later monthly runs."""
    title = ISSUE_PREFIX + report["month"]
    body = issue_body(report)
    try:
        tasks = await (fetch or jira_tasks.fetch_open_tasks)()
        existing = next((t for t in tasks if t.get("title") == title), None)
        if existing:
            await (update or _update_issue)(existing["id"], body)
            return existing["id"]
        created = await (create or jira_tasks.create_task)(
            title=title, desc=body, labels=["feedback", "product-pipeline"], repo="narad",
        )
        return created.get("id")
    except Exception as error:  # a dead Jira must not lose the report or the email
        logger.warning("feedback Jira sync failed: %s", error)
        return None


# ---------------------------------------------------------------- monthly driver

async def maybe_monthly_report(conn: Any, now: float | None = None, *,
                               base: str | Path | None = None,
                               post: Callable[[dict[str, Any]], None] | None = None,
                               fetch: Callable[..., Any] | None = None,
                               create: Callable[..., Any] | None = None,
                               update: Callable[..., Any] | None = None) -> dict[str, Any] | None:
    """Once per local month, from the caller's normal poll. No new timer."""
    if not enabled():
        return None
    month = month_key(now)
    if db.get_flag(conn, "last_feedback_month") == month:
        return None
    if not paid_install():
        return None
    report = aggregate(conn, month)
    path = write_report(report, base)
    await sync_jira(report, fetch=fetch, create=create, update=update)
    try:
        email_report(report, path, post=post)
    except Exception as error:
        logger.warning("feedback email failed: %s", error)
    # Set only after the report is written, so a failed run retries next poll.
    db.set_flag(conn, "last_feedback_month", month)
    return report
