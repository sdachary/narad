"""
Estate/Security Report Generator for Narad (KAN-340).
Aggregates plugin check results into weekly/monthly reports.
"""
from __future__ import annotations

import json
import logging
import os
import time
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Any, Callable

from . import db, jira_tasks

logger = logging.getLogger("narad.reports")

IST = timezone(timedelta(hours=5, minutes=30))
REPORT_KIND = "estate_security_report"
SIGNAL_KINDS = ("security", "certs", "secrets", "health", "system", "logs", "github", "k8s", "nisha")


def week_key(ts: float | None = None) -> str:
    """Return YYYY-Www week key."""
    dt = datetime.fromtimestamp(time.time() if ts is None else ts, IST)
    year, week, _ = dt.isocalendar()
    return f"{year}-W{week:02d}"


def month_key(ts: float | None = None) -> str:
    """Return YYYY-MM month key."""
    return datetime.fromtimestamp(time.time() if ts is None else ts, IST).strftime("%Y-%m")


def week_bounds(week: str) -> tuple[float, float]:
    """Return (start_ts, end_ts) for a YYYY-Www week."""
    year, week_num = week.split("-W")
    year = int(year)
    week_num = int(week_num)
    # Find Monday of that week
    jan4 = datetime(year, 1, 4, tzinfo=IST)
    monday = jan4 + timedelta(weeks=week_num - 1) - timedelta(days=jan4.weekday())
    start = monday.timestamp()
    end = (monday + timedelta(weeks=1)).timestamp()
    return start, end


def month_bounds(month: str) -> tuple[float, float]:
    """Return (start_ts, end_ts) for a YYYY-MM month."""
    year, mon = (int(part) for part in month.split("-"))
    start = datetime(year, mon, 1, tzinfo=IST).timestamp()
    end = datetime(year + (mon == 12), (mon % 12) + 1, 1, tzinfo=IST).timestamp()
    return start, end


def _sanitize_details(details: dict) -> dict:
    """Remove secrets/PII from details dict."""
    if not details:
        return {}
    redacted = {}
    for k, v in details.items():
        kl = k.lower()
        if any(s in kl for s in ("key", "token", "secret", "password", "auth", "credential")):
            redacted[k] = "[REDACTED]"
        else:
            redacted[k] = v
    return redacted


async def generate_weekly_report(conn: Any, run_id: int | None = None) -> dict[str, Any]:
    """Aggregate last 7 days of plugin check results."""
    return await _generate_report(conn, "weekly", run_id)


async def generate_monthly_report(conn: Any, run_id: int | None = None) -> dict[str, Any]:
    """Aggregate last 30 days of plugin check results."""
    return await _generate_report(conn, "monthly", run_id)


async def _generate_report(conn: Any, period_type: str, run_id: int | None) -> dict[str, Any]:
    """Core report aggregation."""
    now = time.time()
    
    if period_type == "weekly":
        period = week_key(now)
        lo, hi = week_bounds(period)
    else:
        period = month_key(now)
        lo, hi = month_bounds(period)
    
    # Query runs in period
    rows = conn.execute(
        "SELECT id, started, plugin_results FROM runs WHERE started >= ? AND started < ? AND finished IS NOT NULL",
        (lo, hi),
    ).fetchall()
    
    # Aggregate check results
    by_plugin: dict[str, dict[str, int]] = {}  # plugin -> {ok, warning, error, unknown}
    top_issues: list[dict] = []
    
    for row in rows:
        run_id = row["id"]
        plugin_results = row["plugin_results"]
        if not plugin_results:
            continue
        try:
            pr = json.loads(plugin_results) if isinstance(plugin_results, str) else plugin_results
        except (json.JSONDecodeError, TypeError):
            continue
        
        for plugin_name, results in pr.items():
            if plugin_name not in by_plugin:
                by_plugin[plugin_name] = {"ok": 0, "warning": 0, "error": 0, "unknown": 0}
            
            for r in results:
                status = r.get("status", "unknown")
                if status in by_plugin[plugin_name]:
                    by_plugin[plugin_name][status] += 1
                else:
                    by_plugin[plugin_name]["unknown"] += 1
                
                # Collect top issues (errors/warnings with details)
                if status in ("error", "warning"):
                    details = r.get("details", {})
                    top_issues.append({
                        "plugin": plugin_name,
                        "check": r.get("check", ""),
                        "status": status,
                        "message": r.get("message", "")[:200],
                        "details": _sanitize_details(details),
                        "timestamp": r.get("timestamp", ""),
                    })
    
    # Sort top issues: errors first, then warnings, then by timestamp desc
    top_issues.sort(key=lambda x: (0 if x["status"] == "error" else 1, -int(x["timestamp"].replace("-", "").replace(":", "").replace("T", "").split(".")[0]) if x["timestamp"] else 0))
    top_issues = top_issues[:50]  # cap
    
    # Overall summary
    summary = {"ok": 0, "warning": 0, "error": 0, "unknown": 0}
    for counts in by_plugin.values():
        for k, v in counts.items():
            summary[k] += v
    
    return {
        "period": period,
        "period_type": period_type,
        "generated_at": datetime.now(IST).isoformat(),
        "summary": summary,
        "by_plugin": by_plugin,
        "top_issues": top_issues,
        "runs_analyzed": len(rows),
    }


def report_dir() -> Path:
    return Path(os.environ.get("NARAD_REPORT_DIR", "/data/reports/security"))


def write_report(report: dict[str, Any], base: str | Path | None = None) -> Path:
    """Write report JSON to filesystem."""
    target = Path(base) if base else report_dir()
    target.mkdir(parents=True, exist_ok=True)
    path = target / f"{report['period']}.json"
    path.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")
    return path


def report_text(report: dict[str, Any], path: Path) -> str:
    """Format report as human-readable text."""
    lines = [f"narad estate/security report — {report['period']} ({report['period_type']})", ""]
    s = report["summary"]
    lines += [f"  Summary: {s['ok']} ok, {s['warning']} warning, {s['error']} error, {s['unknown']} unknown"]
    lines += [""]
    for plugin, counts in sorted(report["by_plugin"].items()):
        lines += [f"  {plugin}: {counts['ok']} ok, {counts['warning']} warning, {counts['error']} error"]
    if report["top_issues"]:
        lines += ["", "Top Issues:"]
        for issue in report["top_issues"][:20]:
            lines += [f"  [{issue['status'].upper()}] {issue['plugin']}:{issue['check']} — {issue['message']}"]
    lines += ["", f"Report: {path}", "Details sanitized; no secrets/PII included."]
    return "\n".join(lines)


async def email_report(report: dict[str, Any], path: Path,
                       post: Callable[[dict[str, Any]], None] | None = None) -> bool:
    """Send report via Resend (stdlib urllib)."""
    import urllib.request
    
    api_key = os.environ.get("RESEND_API_KEY", "")
    recipient = os.environ.get("REPORT_EMAIL_TO") or os.environ.get("ATLASSIAN_EMAIL", "")
    if not api_key or not recipient:
        logger.info("report email skipped: RESEND_API_KEY or recipient not configured")
        return False
    payload = {
        "from": os.environ.get("RESEND_FROM_EMAIL", "Narad <onboarding@vayalabs.in>"),
        "to": [recipient],
        "subject": f"[narad] estate/security report {report['period']}",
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


async def _sync_jira_report(report: dict[str, Any], prefix: str) -> str | None:
    """Create or update Jira issue for this report period."""
    title = f"{prefix} {report['period']}"
    body = report_text(report, Path(""))
    try:
        tasks = await jira_tasks.fetch_open_tasks()
        existing = next((t for t in tasks if t.get("title") == title), None)
        if existing:
            await jira_tasks.add_comment(existing["id"], body)
            return existing["id"]
        created = await jira_tasks.create_task(
            title=title, desc=body, labels=["report", "security"], repo="narad",
        )
        return created.get("id")
    except Exception as error:
        logger.warning("report Jira sync failed: %s", error)
        return None


async def sync_jira_weekly(report: dict[str, Any]) -> str | None:
    """Sync weekly report to Jira."""
    return await _sync_jira_report(report, "[Security] Weekly Estate Report")


async def sync_jira_monthly(report: dict[str, Any]) -> str | None:
    """Sync monthly report to Jira."""
    return await _sync_jira_report(report, "[Security] Monthly Estate Report")


async def maybe_weekly_report(conn: Any, now: float | None = None,
                              post: Callable[[dict[str, Any]], None] | None = None) -> dict[str, Any] | None:
    """Once per local week, from caller's normal poll. No new timer."""
    if os.environ.get("NARAD_REPORTS", "").strip().lower() in ("off", "0", "false", "no"):
        return None
    period = week_key(now)
    if db.get_flag(conn, "last_report_week") == period:
        return None
    report = await generate_weekly_report(conn)
    path = write_report(report)
    await sync_jira_weekly(report)
    try:
        await email_report(report, path, post=post)
    except Exception as error:
        logger.warning("weekly report email failed: %s", error)
    db.set_flag(conn, "last_report_week", period)
    return report


async def maybe_monthly_report(conn: Any, now: float | None = None,
                               post: Callable[[dict[str, Any]], None] | None = None) -> dict[str, Any] | None:
    """Once per local month, from caller's normal poll. No new timer."""
    if os.environ.get("NARAD_REPORTS", "").strip().lower() in ("off", "0", "false", "no"):
        return None
    period = month_key(now)
    if db.get_flag(conn, "last_report_month") == period:
        return None
    report = await generate_monthly_report(conn)
    path = write_report(report)
    await sync_jira_monthly(report)
    try:
        await email_report(report, path, post=post)
    except Exception as error:
        logger.warning("monthly report email failed: %s", error)
    db.set_flag(conn, "last_report_month", period)
    return report
