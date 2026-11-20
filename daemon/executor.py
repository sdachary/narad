"""opencode executor - free-allowlist gated, hybrid fallback stubbed."""
import asyncio
import json
import os
import re
import shlex
import signal
import subprocess
from dataclasses import dataclass, field

import daemon.config as cfg

REPO_LINE_RE = re.compile(r"(?m)^\s*Repo:\s*(\S.*)$")


@dataclass(frozen=True)
class Command:
    """Structured command object — no shell strings, safe to log/plan (narad #15)."""
    argv: tuple[str, ...]
    cwd: str | None = None
    timeout: int = 120
    env: dict[str, str] = field(default_factory=dict, repr=False, compare=False)

    def describe(self) -> str:
        return shlex.join(self.argv)

    def plan(self) -> dict:
        return {"command": self.describe(), "cwd": self.cwd, "timeout": self.timeout,
                "note": "dry-run: nothing executed"}

# Keys that must NEVER leak into the agent subprocess (G1 env scrub, §10.6)
FORBIDDEN_ENV_PREFIXES = ("NOTION_", "TELEGRAM_", "GITHUB_", "GH_")
FORBIDDEN_ENV_EXACT = {"NOTION_TOKEN", "NOTION_DATA_SOURCE_ID", "TELEGRAM_BOT_TOKEN"}


def _scrubbed_env(cwd: str) -> dict[str, str]:
    """Return an environment with only allowlisted keys.
    Allowlist: PATH, HOME, PWD, LANG, plus what opencode strictly needs.
    All tokens are stripped — the daemon holds credentials and performs pushes."""
    allow = {"PATH", "HOME", "PWD", "LANG", "OPENCODE_BIN", "NARAD_WORK_DIR"}
    env = {}
    for k, v in os.environ.items():
        if k in allow:
            env[k] = v
        elif k.startswith("PYTHON") or k.startswith("PY_"):
            # Python internals that don't carry secrets
            env[k] = v
    env["PWD"] = cwd
    return env


def registry() -> dict[str, str]:
    """Work-area name -> ssh remote, seeded in config/narad.json from this repo's own origin."""
    return cfg.CFG.get("repos") or {}


def _work_area(repo_line: str) -> str | None:
    """'Repo:' line value -> registry key. Accepts the bare name or a git url whose
    basename is a registry key. Unknown targets are ignored (registry is the map)."""
    v = repo_line.strip()
    if v in registry():
        return v
    base = v.rstrip("/").removesuffix(".git").rsplit("/", 1)[-1]
    return base if base in registry() else None


def resolve_repos(title: str, desc: str) -> list[str]:
    """Ordered, deduped work-areas for a task.
    'Repo:' lines are authoritative: when any resolves, registry-looking prose in
    title/text is ignored (cards cite sibling crates in passing all the time).
    Without one, fall back to registry keys named in title or text (word boundary)."""
    areas: list[str] = []
    seen: set[str] = set()
    for m in REPO_LINE_RE.finditer(desc or ""):
        k = _work_area(m.group(1))
        if k and k not in seen:
            seen.add(k)
            areas.append(k)
    if areas:
        return areas
    text = f"{title or ''}\n{desc or ''}"
    for k in registry():
        if k not in seen and re.search(rf"\b{re.escape(k)}\b", text):
            seen.add(k)
            areas.append(k)
    return areas


def repo_url(work_area: str) -> str:
    return registry()[work_area]


def ensure_repo(url: str) -> str:
    """Clone-once into cfg.WORK_DIR/<name>; returns local path."""
    name = url.rstrip("/").removesuffix(".git").split("/")[-1]
    p = cfg.WORK_DIR / name
    if not p.exists():
        cfg.WORK_DIR.mkdir(parents=True, exist_ok=True)
        cmd = Command(("git", "clone", "--depth", "50", url, str(p)), cwd=str(cfg.WORK_DIR), timeout=300)
        subprocess.run(cmd.argv, cwd=cmd.cwd, check=True, timeout=cmd.timeout)
    return str(p)


async def run(prompt: str, model: str | None = None, timeout: int = 1800,
              cwd: str = None, dry_run: bool = False) -> str:
    model = model or cfg.CFG["model_primary"]
    cfg.cost_gate(model)  # fail closed before touching opencode
    cwd = cwd or str(cfg.WORK_DIR)
    env = _scrubbed_env(cwd)
    cmd = Command((cfg.OPENCODE_BIN, "run", "-m", model, prompt), cwd=cwd,
                  timeout=timeout, env=env)
    if dry_run:
        return json.dumps(cmd.plan(), indent=2)
    proc = await asyncio.create_subprocess_exec(
        *cmd.argv, cwd=cmd.cwd, stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE, env=cmd.env, start_new_session=True)
    try:
        out, err = await asyncio.wait_for(proc.communicate(), timeout=timeout)
    except (asyncio.TimeoutError, FileNotFoundError):
        # ponytail: opencode ignores TERM and leaks a bun server child; kill the
        # whole process group or orphaned servers eat the 1GB host alive
        try:
            os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
        except ProcessLookupError:
            pass
        raise RuntimeError(f"opencode run failed/killed (cwd={cfg.WORK_DIR})")
    if proc.returncode != 0:
        tail = err.decode(errors="replace")[-500:]
        raise RuntimeError(f"opencode rc={proc.returncode}: {tail}")
    return out.decode(errors="replace")


# ponytail: laptop-over-tailnet fallback planned for first laptop-off test; local-only
# until there's evidence the fallback path is reachable (avoid unproven plumbing)
async def hybrid_run(prompt: str, model: str = None, cwd: str = None) -> str:
    try:
        return await run(prompt, model, cwd=cwd)
    except (RuntimeError, FileNotFoundError) as e:
        raise RuntimeError(f"no executor available: {e}") from e
