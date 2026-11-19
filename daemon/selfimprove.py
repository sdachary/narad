"""Self-improvement: append lessons after every run; rule edits always need Telegram diff approval."""
import json
import subprocess

import daemon.config as cfg
import daemon.db as db
import daemon.executor as executor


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
