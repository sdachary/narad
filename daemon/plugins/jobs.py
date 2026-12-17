"""Jira-only on-demand job service (KAN-409).

Trigger: a KAN issue labelled ``oradev-job`` whose description carries
``Repo:`` and ``Command:`` lines. Nothing else dispatches a job - there is no
CLI path and no web path. The daemon polls, claims one job, and starts the
``narad-jobs.service`` oneshot that runs it.

Safety rules, all fail-closed:

- The command in the issue is a KEY, never a command line. It must match a job
  in the allowlist (``config/jobs.yaml``); an unknown repo or command is
  refused and the issue is labelled ``oradev-job-invalid``.
- The allowlisted argv is a template that is filled from the issue ``Args:``
  line and then run argv-only through :class:`daemon.executor.Command`
  (no shell, safe to log).
- Secrets are decrypted from the named sops group at call time and handed to
  the child through :func:`daemon.executor._scrubbed_env` - never in argv,
  never in a log line, never in the Jira comment.
- Approval: when the job says ``approval_required`` the issue must carry the
  ``oradev-job-approved`` label. Without it the job is not run at all.
- Evidence: the run records a review handoff with a comment carrying the
  command output (real counts) and targets In Review. A job is never marked Done.
- A red verify, a protected-path change or a missing approval stops the job.
"""

from __future__ import annotations

import asyncio
import json
import os
import re
import subprocess
import sys
import time
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

import yaml

from daemon import executor, jira_tasks
from daemon.plugins.base import BasePlugin, CheckResult, CheckStatus, RunContext

JOB_LABEL = "oradev-job"
APPROVAL_LABEL = "oradev-job-approved"
INVALID_LABEL = "oradev-job-invalid"
AWAITING_LABEL = "oradev-job-awaiting-approval"
JOB_SERVICE = "narad-jobs.service"

COMMAND_LINE_RE = re.compile(r"(?m)^\s*Command:\s*(\S.*)$")
ARGS_LINE_RE = re.compile(r"(?m)^\s*Args:\s*(\S.*)$")
PLACEHOLDER_RE = re.compile(r"\{([A-Za-z0-9_]+)\}")

# How much command output is kept for the evidence comment. The head and the
# tail are both kept: the head carries the state, the tail the diagnostics.
MAX_OUTPUT = 20000


# --------------------------------------------------------------- locations


def jobs_dir() -> Path:
    d = Path(os.environ.get("NARAD_JOBS_DIR", "/data/jobs"))
    d.mkdir(parents=True, exist_ok=True)
    return d


def allowlist_path() -> Path:
    return Path(os.environ.get("NARAD_JOBS_CONFIG")
                or (executor.cfg.ROOT / "config" / "jobs.yaml"))


def sops_dir() -> Path:
    return Path(os.environ.get("NARAD_SOPS_DIR", "/home/ubuntu/Work/.secrets/sops"))


# ------------------------------------------------------------------ models


@dataclass(frozen=True)
class JobRequest:
    key: str
    summary: str = ""
    description: str = ""
    labels: tuple[str, ...] = ()
    status: str = ""

    @property
    def approved(self) -> bool:
        return APPROVAL_LABEL in self.labels


@dataclass(frozen=True)
class Job:
    repo: str
    name: str
    argv: tuple[str, ...]
    cwd: str
    timeout: int = 900
    verify_argv: tuple[str, ...] = ()
    secret_group: str = ""
    approval_required: bool = True
    protected_paths: tuple[str, ...] = ()
    clone_url: str = ""
    branch: str = "main"


# --------------------------------------------------------------- allowlist


def load_allowlist(path: str | Path | None = None) -> dict[str, Any]:
    p = Path(path) if path else allowlist_path()
    data = yaml.safe_load(p.read_text()) or {}
    if not isinstance(data, dict):
        raise RuntimeError(f"{p} is not a mapping")
    return data


def fill_template(argv: list[str], args: list[str]) -> tuple[tuple[str, ...], int]:
    """Fill ``{name}`` placeholders from the issue Args line, left to right.

    Fail closed: a placeholder without an argument, or an argument nobody
    consumes, is an error - never a silently dropped value.
    """
    used = 0

    def repl(m: re.Match[str]) -> str:
        nonlocal used
        if used >= len(args):
            raise ValueError(f"missing argument for {{{m.group(1)}}}")
        value = args[used]
        used += 1
        return value

    out = tuple(PLACEHOLDER_RE.sub(repl, str(tok)) for tok in argv)
    return out, used


def resolve_job(allowlist: dict[str, Any], repo: str, command: str,
                args: list[str] | None = None) -> tuple[Job | None, str]:
    """Resolve an issue's (repo, command) to an allowlisted job.

    Returns ``(None, reason)`` when the request is not allowed.
    """
    args = list(args or [])
    if not repo:
        return None, "no Repo: line in the issue"
    if not command:
        return None, "no Command: line in the issue"
    repos = allowlist.get("repos") or {}
    repo_cfg = repos.get(repo)
    if not isinstance(repo_cfg, dict):
        return None, f"repo {repo!r} is not in the allowlist"
    jobs = repo_cfg.get("jobs") or {}
    job_cfg = jobs.get(command)
    if not isinstance(job_cfg, dict):
        return None, f"command {command!r} is not allowlisted for {repo}"
    argv = job_cfg.get("argv") or []
    if not argv:
        return None, f"job {command!r} has no argv"
    try:
        filled, used = fill_template(list(argv), args)
    except ValueError as exc:
        return None, str(exc)
    if used < len(args):
        return None, f"{len(args) - used} argument(s) not used by {command!r}"
    defaults = allowlist.get("defaults") or {}
    cwd = job_cfg.get("cwd") or repo_cfg.get("cwd") or ""
    if not cwd:
        return None, f"job {command!r} has no cwd"
    timeout = int(job_cfg.get("timeout", repo_cfg.get("timeout",
                                                      defaults.get("timeout", 900))))
    approval = job_cfg.get("approval_required",
                           repo_cfg.get("approval_required",
                                        defaults.get("approval_required", True)))
    protected = job_cfg.get("protected_paths")
    if protected is None:
        protected = repo_cfg.get("protected_paths", defaults.get("protected_paths", []))
    job = Job(
        repo=repo,
        name=command,
        argv=filled,
        cwd=str(cwd),
        timeout=timeout,
        verify_argv=tuple(str(a) for a in (job_cfg.get("verify_argv") or [])),
        secret_group=str(job_cfg.get("secret_group",
                                     repo_cfg.get("sops_secret_group", "")) or ""),
        approval_required=bool(approval),
        protected_paths=tuple(str(p) for p in (protected or [])),
        clone_url=str(job_cfg.get("clone_url", repo_cfg.get("clone_url", "")) or ""),
        branch=str(job_cfg.get("branch", repo_cfg.get("branch", "main")) or "main"),
    )
    return job, ""


# ----------------------------------------------------------------- secrets


def load_secret_group(group: str, directory: str | Path | None = None,
                      runner=subprocess.run) -> dict[str, str]:
    """Decrypt one sops group at call time. Values never leave this function.

    The child process gets them in its environment; they are never written to
    argv, a log line or a Jira comment.
    """
    if not group:
        return {}
    base = Path(directory) if directory else sops_dir()
    path = base / f"{group}.env"
    if not path.exists():
        raise RuntimeError(f"sops group {group!r} is missing at {path}")
    proc = runner(["sops", "-d", str(path)], capture_output=True,
                  text=True, timeout=120)
    if proc.returncode != 0:
        # The sops error can contain the file path and a reason, never a value.
        raise RuntimeError(f"sops could not decrypt group {group!r}: "
                           f"{proc.stderr.strip()[:200]}")
    env: dict[str, str] = {}
    for line in proc.stdout.splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        if key.startswith("sops_"):
            continue
        env[key] = value.strip().strip('"').strip("'")
    return env


# ------------------------------------------------------------------ runner


def build_command(job: Job, secret_env: dict[str, str]) -> executor.Command:
    """argv-only command with a scrubbed environment plus the secret group."""
    env = executor._scrubbed_env(job.cwd)
    env.update(secret_env)
    return executor.Command(argv=job.argv, cwd=job.cwd, timeout=job.timeout, env=env)


def clip(text: str, limit: int = MAX_OUTPUT) -> str:
    t = text or ""
    if len(t) <= limit:
        return t
    head = limit // 3
    return (t[:head] + f"\n... [{len(t) - limit} characters clipped] ...\n"
            + t[-(limit - head):])


def dirty_protected(cwd: str, protected_paths: tuple[str, ...],
                    runner=subprocess.run) -> list[str]:
    """Changed paths in the job's working tree that are protected."""
    if not protected_paths:
        return []
    proc = runner(["git", "-C", cwd, "status", "--porcelain"],
                  capture_output=True, text=True, timeout=120)
    changed: list[str] = []
    for line in (proc.stdout or "").splitlines():
        if len(line) < 4:
            continue
        path = line[3:].strip().strip('"')
        if " -> " in path:
            path = path.split(" -> ", 1)[1]
        changed.append(path)
    return [p for p in changed
            if any(p.startswith(prefix) for prefix in protected_paths)]


def ensure_checkout(job: Job, runner=subprocess.run) -> None:
    """A job that declares a clone_url gets a fresh checkout of it.

    A job that runs elsewhere - a repository's own CI, for example - declares
    no clone_url and only needs its working directory to exist. Fail closed: a
    missing checkout is an error, never a silent run against old code.
    """
    cwd = Path(job.cwd)
    if not job.clone_url:
        if not cwd.exists():
            raise RuntimeError(f"working directory {cwd} does not exist")
        return
    if not cwd.exists():
        executor.ensure_repo(job.clone_url)
        if not cwd.exists():
            raise RuntimeError(f"checkout {cwd} is missing after cloning "
                               f"{job.clone_url}")
    proc = runner(["git", "-C", str(cwd), "pull", "--ff-only", "origin", job.branch],
                  capture_output=True, text=True, timeout=300)
    if proc.returncode != 0:
        raise RuntimeError(f"git pull failed in {cwd}: "
                           f"{(proc.stderr or proc.stdout).strip()[:200]}")


def run_job(job: Job, secret_env: dict[str, str], runner=subprocess.run) -> dict[str, Any]:
    """Run the job and its verify step; returns the evidence payload."""
    cmd = build_command(job, secret_env)
    result: dict[str, Any] = {"plan": cmd.plan()}
    try:
        proc = runner(cmd.argv, cwd=cmd.cwd, env=cmd.env, capture_output=True,
                      text=True, timeout=cmd.timeout)
    except subprocess.TimeoutExpired as exc:
        result.update({"state": "timeout", "rc": None,
                       "stdout": clip(exc.stdout if isinstance(exc.stdout, str) else ""),
                       "stderr": clip(exc.stderr if isinstance(exc.stderr, str) else "")})
        return result
    result.update({"state": "ok" if proc.returncode == 0 else "failed",
                   "rc": proc.returncode,
                   "stdout": clip(proc.stdout), "stderr": clip(proc.stderr)})
    if job.verify_argv:
        vcmd = executor.Command(argv=job.verify_argv, cwd=job.cwd,
                                timeout=cmd.timeout, env=cmd.env)
        v = runner(vcmd.argv, cwd=vcmd.cwd, env=vcmd.env, capture_output=True,
                   text=True, timeout=vcmd.timeout)
        result["verify"] = {"rc": v.returncode, "stdout": clip(v.stdout),
                            "stderr": clip(v.stderr)}
        if v.returncode != 0:
            result["state"] = "verify_red"
    return result


# ------------------------------------------------------------------ jira


def parse_request(description: str) -> tuple[str, str, list[str]]:
    """(repo, command, args) from the issue description."""
    m = executor.REPO_LINE_RE.search(description or "")
    repo = m.group(1).strip() if m else ""
    m = COMMAND_LINE_RE.search(description or "")
    command = m.group(1).strip() if m else ""
    m = ARGS_LINE_RE.search(description or "")
    args = m.group(1).split() if m else []
    return repo, command, args


async def fetch_requests(adapter=None) -> list[JobRequest]:
    """Every open KAN issue that asks for a job."""
    adapter = adapter or jira_tasks
    cards = await adapter.fetch_open_tasks()
    out: list[JobRequest] = []
    for card in cards:
        labels = tuple(x.strip() for x in str(card.get("labels") or "").split(",")
                       if x.strip())
        if JOB_LABEL not in labels:
            continue
        # Pickable: status is To Do or In Progress (after someone picked it up).
        # The canonical status from fetch_open_tasks is already normalized.
        status = card.get("status", "")
        if not jira_tasks.status_matches(["to do", "in progress"], status):
            continue
        out.append(JobRequest(key=card.get("id", ""),
                              summary=card.get("title", ""),
                              description=card.get("desc", ""),
                              labels=labels,
                              status=status))
    return out


def evidence_comment(key: str, job: dict[str, Any], result: dict[str, Any]) -> str:
    """The Jira comment: real command output, not a green check."""
    plan = result.get("plan") or {}
    lines = [
        f"Narad job {key} - {job.get('repo', '?')} / {job.get('name', '?')}",
        "",
        f"Command: {plan.get('command', '(not run)')}",
        f"Working directory: {job.get('cwd', '?')}",
        f"Exit code: {result.get('rc')}",
        f"State: {result.get('state', 'unknown')}",
    ]
    if job.get("verify_argv"):
        lines.append(f"Verify exit code: {(result.get('verify') or {}).get('rc')}")
    stdout = (result.get("stdout") or "").strip()
    if stdout:
        lines += ["", "--- output ---", stdout]
    stderr = (result.get("stderr") or "").strip()
    if stderr:
        lines += ["", "--- stderr ---", stderr]
    verify_out = ((result.get("verify") or {}).get("stdout") or "").strip()
    if verify_out:
        lines += ["", "--- verify output ---", verify_out]
    lines += ["", "No commit, no push, no merge. Review handoff target: In Review; "
                  "narad never marks a job Done."]
    return "\n".join(lines)


# ------------------------------------------------------------------- cycle


def start_job_service() -> str:
    """Ask systemd to run the job oneshot (the daemon starts it on a claim)."""
    proc = subprocess.run(["systemctl", "start", "--no-block", JOB_SERVICE],
                          capture_output=True, text=True, timeout=60)
    if proc.returncode != 0:
        raise RuntimeError(f"could not start {JOB_SERVICE}: "
                           f"{(proc.stderr or proc.stdout).strip()[:200]}")
    return f"{JOB_SERVICE} started"


async def finalize(adapter=None) -> list[dict[str, Any]]:
    """Record evidence and move a finished job to In Review.

    Both Jira steps are persisted independently.  If the workflow has no
    In Review transition yet, the evidence comment is still posted once and
    the result is retained until that transition becomes available.
    """
    adapter = adapter or jira_tasks
    out: list[dict[str, Any]] = []
    for path in sorted(jobs_dir().glob("result-*.json")):
        try:
            result = json.loads(path.read_text())
        except (OSError, json.JSONDecodeError):
            continue
        key = result.get("key") or ""
        if not key:
            path.unlink(missing_ok=True)
            continue
        if not result.get("commented"):
            comment = evidence_comment(key, result.get("job") or {}, result)
            try:
                await adapter.add_comment(key, comment)
            except Exception as exc:  # noqa: BLE001 - retry without losing the result
                out.append({"key": key, "state": result.get("state"),
                            "error": f"comment: {exc}"})
                continue
            result["commented"] = True
            path.write_text(json.dumps(result, indent=2, default=str))
        if not result.get("transitioned"):
            try:
                await adapter.transition_to(key, "In Review")
            except Exception as exc:  # noqa: BLE001 - retry without losing the result
                out.append({"key": key, "state": result.get("state"),
                            "error": f"transition: {exc}"})
                continue
            result["transitioned"] = True
            path.write_text(json.dumps(result, indent=2, default=str))
        out.append({"key": key, "state": result.get("state"), "jira": "In Review"})
        done = jobs_dir() / "done"
        done.mkdir(parents=True, exist_ok=True)
        path.replace(done / path.name)
    return out


async def claim_and_start(adapter=None, allowlist: dict[str, Any] | None = None,
                          starter=None) -> dict[str, Any]:
    """Claim the next allowed, approved job and start the oneshot for it."""
    adapter = adapter or jira_tasks
    allow = load_allowlist() if allowlist is None else allowlist
    starter = starter or start_job_service
    current = jobs_dir() / "current.json"
    if current.exists():
        return {"state": "busy"}
    for req in await fetch_requests(adapter):
        # Use canonical status matching for pickable states.
        if not jira_tasks.status_matches(["to do", "in progress"], req.status):
            continue
        claim_path = jobs_dir() / f"claim-{req.key}.json"
        if claim_path.exists():
            continue
        repo, command, args = parse_request(req.description)
        job, reason = resolve_job(allow, repo, command, args)
        if job is None:
            if INVALID_LABEL not in req.labels:
                await adapter.add_label(req.key, INVALID_LABEL)
                await adapter.add_comment(
                    req.key,
                    f"Narad refused this job: {reason}. The command is never taken "
                    f"from the issue - it must match config/jobs.yaml. Fix the issue "
                    f"and remove the {INVALID_LABEL} label to try again.")
            continue
        if job.approval_required and not req.approved:
            if AWAITING_LABEL not in req.labels:
                await adapter.add_label(req.key, AWAITING_LABEL)
                await adapter.add_comment(
                    req.key,
                    f"Narad job {repo} / {command} is waiting for approval: add the "
                    f"{APPROVAL_LABEL} label to this issue. Nothing has run.")
            continue
        if not jira_tasks.status_matches(["in progress"], req.status):
            try:
                await adapter.transition_to(req.key, "In Progress")
            except Exception:  # noqa: BLE001 - a concurrent transition is harmless
                pass
        claim = {"key": req.key, "repo": repo, "command": command,
                 "job": asdict(job), "claimed_at": time.time(),
                 "plan": build_command(job, {}).plan()}
        claim_path.write_text(json.dumps(claim, indent=2, default=str))
        current.write_text(json.dumps(claim, indent=2, default=str))
        starter()
        return {"key": req.key, "state": "claimed", "job": command}
    return {"state": "idle"}


async def run_cycle(adapter=None, allowlist: dict[str, Any] | None = None,
                    starter=None) -> dict[str, Any]:
    """One jobs tick: finish a finished job, then claim and start the next."""
    finalized = await finalize(adapter)
    claimed = await claim_and_start(adapter, allowlist, starter)
    return {"finalized": finalized, "claimed": claimed}


# -------------------------------------------------------------- the runner


def run_claimed() -> int:
    """Execute the claimed job. This is what narad-jobs.service runs."""
    current = jobs_dir() / "current.json"
    if not current.exists():
        print("no claimed job")
        return 0
    try:
        claim = json.loads(current.read_text())
        job = Job(**claim["job"])
        key = claim.get("key", "")
        try:
            secret_env = load_secret_group(job.secret_group)
        except Exception as exc:  # noqa: BLE001 - report, never leak the secret
            result = {"state": "secret_error", "rc": None, "stdout": "",
                      "stderr": str(exc), "plan": build_command(job, {}).plan()}
        else:
            try:
                ensure_checkout(job)
            except Exception as exc:  # noqa: BLE001 - report and stop the job
                result = {"state": "checkout_error", "rc": None, "stdout": "",
                          "stderr": str(exc), "plan": build_command(job, {}).plan()}
            else:
                touched = dirty_protected(job.cwd, job.protected_paths)
                if touched:
                    result = {"state": "protected", "rc": None, "stdout": "",
                              "stderr": "protected paths changed: " + ", ".join(touched),
                              "plan": build_command(job, {}).plan()}
                else:
                    result = run_job(job, secret_env)
        result.update({"key": key, "job": asdict(job), "finished_at": time.time()})
        (jobs_dir() / f"result-{key}.json").write_text(
            json.dumps(result, indent=2, default=str))
        current.unlink(missing_ok=True)
        print(json.dumps({"key": key, "state": result.get("state")}, default=str))
        return 0
    except Exception as exc:  # noqa: BLE001 - the oneshot must always report
        print(f"job runner failed: {exc}", file=sys.stderr)
        return 1


# ----------------------------------------------------------------- plugin


class JobsPlugin(BasePlugin):
    """Polls KAN for `oradev-job` issues and runs the allowlisted job."""

    name = "jobs"
    version = "1.0.0"
    poll_interval = 300

    async def check(self, context: RunContext) -> list[CheckResult]:
        try:
            outcome = await run_cycle()
        except Exception as exc:  # noqa: BLE001 - one bad cycle must not kill the daemon
            return [CheckResult(plugin=self.name, check="cycle",
                                status=CheckStatus.ERROR,
                                message=f"jobs cycle failed: {exc}",
                                run_id=context.run_id)]
        claimed = outcome.get("claimed") or {}
        return [CheckResult(
            plugin=self.name,
            check="jobs",
            status=CheckStatus.OK,
            message=f"claimed {claimed.get('key', 'nothing')}"
                    f" ({claimed.get('job', '-')})",
            details=outcome,
            run_id=context.run_id,
        )]


def plan_job(repo: str, command: str, args: list[str] | None = None,
             allowlist: dict[str, Any] | None = None) -> dict[str, Any]:
    """Dry-run: resolve a job and describe the command. Nothing is executed."""
    allow = load_allowlist() if allowlist is None else allowlist
    job, reason = resolve_job(allow, repo, command, args or [])
    if job is None:
        return {"state": "refused", "reason": reason}
    cmd = build_command(job, {})
    return {"state": "planned", "repo": job.repo, "command": job.name,
            "job": asdict(job), "plan": cmd.plan()}


def main(argv: list[str] | None = None) -> int:
    argv = list(argv if argv is not None else sys.argv[1:])
    mode = argv[0] if argv else "poll"
    if mode == "poll":
        print(json.dumps(asyncio.run(run_cycle()), indent=2, default=str))
        return 0
    if mode == "run-claimed":
        return run_claimed()
    if mode == "plan":
        if len(argv) < 3:
            print("usage: python -m daemon.plugins.jobs plan <repo> <command> [args...]",
                  file=sys.stderr)
            return 2
        print(json.dumps(plan_job(argv[1], argv[2], argv[3:]), indent=2, default=str))
        return 0
    print("usage: python -m daemon.plugins.jobs [poll|run-claimed|plan]",
          file=sys.stderr)
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
