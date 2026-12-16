"""Jira-native opencode task execution on oradev (KAN-340-3).

One task, one repo, one branch. Nothing mutates a repo or Jira until a human
has explicitly approved the run; an unapproved call returns a plan and writes
only a MCP Hub memory record. Never pushes to the default branch.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Awaitable, Callable

from daemon import context_handoff, executor, gitops, jira_tasks, merger

VERIFY_PROMPT = (
    "Verify the last change in this repo: run lint/typecheck/tests defined "
    "for it, summarize pass/fail tersely."
)


@dataclass(frozen=True)
class JiraTask:
    key: str
    summary: str
    description: str = ""
    component: str = "narad"
    status: str = "To Do"


def build_brief(task: JiraTask, area: str) -> str:
    """A self-contained brief: the agent gets no laptop or Jira context."""
    return "\n".join([
        f"Task: {task.key} — {task.summary}",
        f"Repo: {area}",
        f"Jira status: {task.status}",
        "",
        task.description.strip() or "(no description supplied)",
        "",
        "Rules:",
        "- One repo only; make the smallest coherent change.",
        "- Offline tests with fixtures; no network calls in tests.",
        "- Small commits, message starts with the issue key.",
        "- Do not change credentials, CI secrets, or live/deploy configuration.",
        "- Do not mark the Jira issue Done; narad moves it to In Review after push.",
    ])


def resolve_area(task: JiraTask) -> str | None:
    """Component is authoritative; fall back to a Repo: line in the description."""
    registry = executor.registry()
    if task.component in registry:
        return task.component
    found = executor.resolve_repos(task.summary, task.description)
    return found[0] if found else None


async def _remember(key: str, payload: dict[str, Any]) -> None:
    try:
        await context_handoff.mcp_hub.memory_write(
            f"jira_autonomous:{key}", payload, namespace="narad"
        )
    except Exception:
        pass  # memory is an aid, never a reason to fail an otherwise valid run


async def execute_task(
    task: JiraTask,
    *,
    approved: bool = False,
    runner: Callable[..., Awaitable[str]] | None = None,
    verifier: Callable[..., Awaitable[str]] | None = None,
    repo_resolver: Callable[[JiraTask], str | None] | None = None,
    path_for_area: Callable[[str], str] | None = None,
    stage: Callable[[str], dict] | None = None,
    push: Callable[[str, str, str], str] | None = None,
    jira: Any = None,
) -> dict[str, Any]:
    """Plan by default; implement, verify and push only when approved."""
    area = (repo_resolver or resolve_area)(task)
    if not area:
        return {"state": "blocked", "reason": "no-repo", "key": task.key}
    brief = build_brief(task, area)
    if not approved:
        await _remember(task.key, {"state": "awaiting_approval", "brief": brief})
        return {"state": "awaiting_approval", "key": task.key, "brief": brief}

    path = (path_for_area or (lambda a: executor.ensure_repo(executor.repo_url(a))))(area)
    run = runner or executor.hybrid_run
    output = await run(brief, cwd=path)
    verify_text = (
        await verifier(path) if verifier
        else await run(VERIFY_PROMPT, model=executor.cfg.CFG.get("model_scout"), cwd=path)
    )
    verdict = merger.verdict(verify_text)
    result: dict[str, Any] = {
        "key": task.key, "area": area, "path": path,
        "output": output[-800:], "verify": verdict,
    }
    if verdict != "green":
        result["state"] = "verify_red"
        await _remember(task.key, result)
        return result

    info = (stage or gitops.stage_and_diff)(path)
    if not info.get("files"):
        result["state"] = "no-change"
        await _remember(task.key, result)
        return result
    if info.get("protected"):
        result["state"] = "protected"
        await _remember(task.key, result)
        return result

    branch = f"narad/{task.key.lower()}"
    sha = (push or gitops.push_branch)(path, branch, f"{task.key}: {task.summary}")
    result.update({"state": "pushed", "branch": branch, "sha": sha})

    adapter = jira or jira_tasks
    try:
        await adapter.add_comment(
            task.key,
            f"Narad implemented {task.key}: branch `{branch}`, sha `{sha}`, verify green.",
        )
        await adapter.transition_to(task.key, "In Review")
        result["jira"] = "In Review"
    except Exception as exc:
        result["jira"] = f"comment/transition failed: {exc}"
    await _remember(task.key, result)
    return result
