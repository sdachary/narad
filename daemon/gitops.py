"""Git plumbing for the branch + merge-window flow (stage M).

Every write narad makes to a repo goes through here: one writer, so the
protected-path rule cannot diverge between the push path and the merge path.
Nothing here ever pushes to the default branch directly - the push always
creates ``narad/<card-id>`` and the merge step is the only thing that touches
the default branch.

G1 addition: PR creation via GitHub API (daemon holds the credential).
"""
import asyncio
import fnmatch
import json
import os
import re
import subprocess
import urllib.request

import daemon.config as cfg
from daemon.api import get_event_stream, StreamEvent, EventType

# content that must never ride an automatic merge (spec: cost_gate / approvals / auth)
PROTECTED_WORDS = ("cost_gate", "approval", "narad_api_token", "model_allowlist",
                   "def check(", "auth")


def _run(args, cwd, timeout=120):
    return subprocess.run(args, cwd=cwd, capture_output=True, text=True, timeout=timeout)


def _git(repo_path, *args, timeout=120):
    return _run(["git", "-C", repo_path, *args], repo_path, timeout=timeout)


def _id_args():
    return ["-c", "user.name=narad", "-c", "user.email=sdachary@gmail.com"]


def protected_dirs() -> list[str]:
    return list(cfg.CFG.get("protected_paths", []))


def protected_files() -> list[str]:
    return list(cfg.CFG.get("protected_files", []))


def tier_for(repo_path: str) -> str:
    """Merge tier for a repo (G2 §5): A auto-merge, B one-tap, C unverified,
    never-auto = Telegram gate. Unknown repo -> C (fail-safe: no CI = no green)."""
    name = os.path.basename(repo_path.rstrip("/")).lower()
    for tier, repos in (cfg.CFG.get("merge_tiers") or {}).items():
        if name in repos:
            return tier
    return "C"


def caps_ok(info: dict) -> bool:
    """Blast-radius cap (D3 §6.1): <= max_files / max_lines changed.
    Missing numstat is treated as zero (fail-open there is fail-safe here: the
    stats gate the *auto* merge only; over-cap just means owner review)."""
    caps = cfg.CFG.get("caps") or {}
    files_n, lines_n = info.get("numstat", (0, 0))
    return files_n <= caps.get("max_files", 10) and lines_n <= caps.get("max_lines", 500)


def touches_protected(files: list[str], patch: str = "") -> bool:
    """True when the change touches a protected path or defines a gate.

    Fail-safe: over-protecting only means the owner approves more.
    """
    for f in files:
        norm = f.replace("\\", "/")
        if any(norm.startswith(d) for d in protected_dirs()):
            return True
        if any(fnmatch.fnmatch(os.path.basename(norm), pat) for pat in protected_files()):
            return True
    added = "\n".join(l for l in (patch or "").splitlines()
                      if l.startswith("+") and not l.startswith("+++"))
    low = added.lower()
    return any(w.lower() in low for w in PROTECTED_WORDS)


def stage_and_diff(repo_path: str) -> dict:
    """Stage the work tree and describe the change. Raises on git failure."""
    add = _git(repo_path, "add", "-A")
    if add.returncode != 0:
        raise RuntimeError(f"git add failed: {add.stderr.strip()[-300:]}")
    files = [l.strip() for l in _git(repo_path, "diff", "--cached", "--name-only").stdout.splitlines()
             if l.strip()]
    patch = _git(repo_path, "diff", "--cached").stdout
    stats = _git(repo_path, "diff", "--cached", "--stat").stdout.strip()
    files_n, lines_n = 0, 0
    for line in _git(repo_path, "diff", "--cached", "--numstat").stdout.splitlines():
        parts = line.split("\t")
        if len(parts) >= 3 and parts[0] != "-":  # "-" = binary, no line counts
            files_n += 1
            lines_n += int(parts[0]) + int(parts[1])
    return {"files": files, "patch": patch, "stats": stats[:2000],
            "numstat": (files_n, lines_n),
            "protected": touches_protected(files, patch)}


def default_branch(repo_path: str) -> str:
    r = _git(repo_path, "symbolic-ref", "--short", "refs/remotes/origin/HEAD")
    if r.returncode == 0 and r.stdout.strip():
        return r.stdout.strip().split("/")[-1]
    return "main"


def head_sha(repo_path: str) -> str:
    r = _git(repo_path, "rev-parse", "HEAD")
    return r.stdout.strip() if r.returncode == 0 else ""


def _push_url_args(repo_path: str) -> list[str]:
    """SSH remotes need the per-repo PAT (the container has no GitHub key)."""
    name = os.path.basename(repo_path.rstrip("/")).upper()
    tok = os.environ.get(f"GITHUB_TOKEN_{name}")
    if not tok:
        return []
    r = _git(repo_path, "remote", "get-url", "origin")
    m = re.match(r"git@github\.com:(.+)/(.+)\.git$", r.stdout.strip())
    if not m:
        return []
    return [f"https://oauth2:{tok}@github.com/{m[1]}/{m[2]}.git"]


def _push(repo_path: str, ref: str) -> None:
    args = ["git", "-C", repo_path, "push", "-q"]
    extra = _push_url_args(repo_path)
    if extra:
        args.append(extra[0])
    args += ["origin", ref]
    r = _run(args, repo_path, timeout=180)
    if r.returncode != 0:
        raise RuntimeError(f"push failed: {r.stderr.strip()[-300:]}")


def push_branch(repo_path: str, branch: str, message: str = "narad: apply run") -> str:
    """Commit the staged change on <branch> and push it. Never touches main."""
    _git(repo_path, "checkout", "-B", branch)
    c = _run(["git", "-C", repo_path, *_id_args(), "commit", "-q", "-m", message], repo_path)
    if c.returncode != 0 and "nothing to commit" not in (c.stdout + c.stderr):
        raise RuntimeError(f"commit failed: {c.stderr.strip()[-300:]}")
    _push(repo_path, f"{branch}:{branch}")
    return head_sha(repo_path)


def _github_token(repo_path: str) -> str | None:
    """Get the per-repo GitHub token for API calls."""
    name = os.path.basename(repo_path.rstrip("/")).upper()
    return os.environ.get(f"GITHUB_TOKEN_{name}")


def create_pr(repo_path: str, branch: str, title: str, body: str = "") -> dict:
    """Create a PR for <branch> against the default branch.
    Returns the PR data (number, url, etc.) from GitHub API."""
    token = _github_token(repo_path)
    if not token:
        raise RuntimeError("No GITHUB_TOKEN_<REPO> env var for this repo")
    r = _git(repo_path, "remote", "get-url", "origin")
    m = re.match(r"git@github\.com:(.+)/(.+)\.git$", r.stdout.strip())
    if not m:
        raise RuntimeError("Origin is not a GitHub SSH remote")
    owner, repo = m[1], m[2]
    base = default_branch(repo_path)
    url = f"https://api.github.com/repos/{owner}/{repo}/pulls"
    payload = json.dumps({"title": title, "head": branch, "base": base, "body": body})
    req = urllib.request.Request(url, data=payload.encode(), headers={
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
    })
    with urllib.request.urlopen(req) as resp:
        return json.loads(resp.read())


def enable_auto_merge(repo_path: str, pr_number: int) -> None:
    """Enable auto-merge on a PR (merge method: squash)."""
    token = _github_token(repo_path)
    if not token:
        raise RuntimeError("No GITHUB_TOKEN_<REPO> env var for this repo")
    r = _git(repo_path, "remote", "get-url", "origin")
    m = re.match(r"git@github\.com:(.+)/(.+)\.git$", r.stdout.strip())
    if not m:
        raise RuntimeError("Origin is not a GitHub SSH remote")
    owner, repo = m[1], m[2]
    url = f"https://api.github.com/repos/{owner}/{repo}/pulls/{pr_number}/auto-merge"
    payload = json.dumps({"merge_method": "squash"})
    req = urllib.request.Request(url, data=payload.encode(), method="PUT", headers={
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
    })
    with urllib.request.urlopen(req) as resp:
        if resp.status not in (200, 201, 204):
            raise RuntimeError(f"enable auto-merge failed: {resp.status}")


def merge_branch(repo_path: str, branch: str) -> str:
    """Merge <branch> into the default branch: fast-forward if possible, else squash.

    A conflict aborts and raises - a dirty merge is never left behind.
    """
    base = default_branch(repo_path)
    _git(repo_path, "checkout", base)
    ff = _git(repo_path, "merge", "--ff-only", branch)
    if ff.returncode != 0:
        sq = _git(repo_path, "merge", "--squash", branch)
        if sq.returncode != 0:
            _git(repo_path, "merge", "--abort")
            raise RuntimeError(f"merge conflict on {branch}: {sq.stderr.strip()[-300:]}")
        cm = _run(["git", "-C", repo_path, *_id_args(), "commit", "-q",
                   "-m", f"narad: merge {branch}"], repo_path)
        if cm.returncode != 0:
            raise RuntimeError(f"merge commit failed: {cm.stderr.strip()[-300:]}")
    _push(repo_path, base)
    sha = head_sha(repo_path)
    
    # Emit DEPLOY event for Collider
    repo_name = os.path.basename(repo_path.rstrip("/"))
    event_stream = get_event_stream()
    if event_stream:
        event = StreamEvent(
            type=EventType.DEPLOY,
            payload={
                "repo": repo_name,
                "branch": base,
                "sha": sha,
                "status": "success",
                "url": f"https://github.com/{repo_name}/commit/{sha}",
            },
            sequence=event_stream._next_seq()
        )
        asyncio.create_task(event_stream.publish(event))
    
    return sha


def revert_branch(repo_path: str, sha: str) -> tuple[str, str]:
    """Open a revert branch for a merged sha. Does NOT merge it - the owner decides."""
    branch = f"narad/revert-{sha[:8]}"
    base = default_branch(repo_path)
    _git(repo_path, "checkout", "-B", branch, base)
    r = _git(repo_path, "revert", "--no-edit", sha)
    if r.returncode != 0:
        _git(repo_path, "revert", "--abort")
        raise RuntimeError(f"revert failed: {r.stderr.strip()[-300:]}")
    _push(repo_path, f"{branch}:{branch}")
    return branch, head_sha(repo_path)
