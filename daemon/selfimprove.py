"""Self-improvement: append lessons after every run; rule edits always need Telegram diff approval.

R6 Self-Improvement Loop integration:
- Generates improvement proposals from run patterns, code quality, security, performance
- Creates Notion cards for owner review (Backlog → To Do → execution)
- Executes approved proposals via opencode
- Verifies and merges changes
"""
import subprocess
import time

from daemon import db
from daemon.proposal_generator import generate_proposals
from daemon.improvement_loop import run_improvement_cycle


def learn(conn, run_id: int, run_meta: dict) -> None:
    outcome = run_meta.get("outcome", "")
    note = run_meta.get("notes", "")
    lesson = f"run {run_id} {outcome}: {note[:300]}" if outcome != "ok" else f"run {run_id} ok: {note[:200]}"
    db.append_lesson(lesson, {"run_id": run_id, "outcome": outcome})


def git_diff_summary(repo_path: str) -> str:
    """What changed in the work tree - sent with the review report."""
    try:
        status = subprocess.run(["git", "status", "--porcelain"], cwd=repo_path,
                                capture_output=True, text=True, timeout=10).stdout
        stat = subprocess.run(["git", "diff", "--stat"], cwd=repo_path,
                              capture_output=True, text=True, timeout=10).stdout
        return f"{status.strip()}\n\n{stat.strip()}"[:2500]
    except Exception as e:  # noqa: BLE001 - reporting must never kill orchestration
        return f"(git diff unavailable: {e})"


# Approval flow (used by orchestrator):
# 1. build review report (diff + verify output) -> telegram
# 2. db.add_approval(notion_id, "complete_task", report) -> /approve <id> moves card to Done
# 3. daemon/ code self-edits ALWAYS come through the same approvals table (guardrails.md)
def make_review_report(run_id: int, title: str, verify_output: str,
                       repo_path: str | None = None) -> str:
    diff = git_diff_summary(repo_path) if repo_path else "(no repo path)"
    return (f"run {run_id} complete: {title}\n\n=== git change ===\n{diff}"
            f"\n\n=== verify ===\n{verify_output[:1500]}\n\n/approve to move card to Done.")


# R6: Self-Improvement Loop functions

def trigger_proposal_generation(conn) -> dict:
    """Manually trigger proposal generation (e.g., from Telegram command)."""
    return generate_proposals(conn)


async def run_self_improvement_cycle(conn, tg_client) -> dict:
    """Run a full self-improvement cycle (propose → review → execute → merge)."""
    return await run_improvement_cycle(conn, tg_client)


def get_pending_proposals(conn, limit: int = 20) -> list[dict]:
    """Get pending proposals for display."""
    rows = db.list_proposals(conn, limit=limit)
    return [dict(row) for row in rows]


def approve_proposal(conn, proposal_id: int, reviewer: str = "owner") -> bool:
    """Approve a proposal for execution."""
    return db.update_proposal_status(conn, proposal_id, "approved", reviewed_by=reviewer)


def reject_proposal(conn, proposal_id: int, reviewer: str = "owner", notes: str = "") -> bool:
    """Reject a proposal."""
    return db.update_proposal_status(conn, proposal_id, "rejected", reviewed_by=reviewer, review_notes=notes)


def schedule_improvement_loop(conn, tg_client, interval_seconds: int = 3600) -> None:
    """Schedule the improvement loop to run periodically.
    
    This is a placeholder - actual scheduling would be done by the orchestrator
    or a separate background task.
    """
    # Store the interval for the orchestrator to use
    db.set_flag(conn, "improvement_loop_interval", str(interval_seconds))
    db.set_flag(conn, "improvement_loop_enabled", "1")
    db.log_event(conn, "improvement_loop_scheduled", f"interval={interval_seconds}s")
