"""opencode executor - free-allowlist gated, hybrid fallback stubbed."""
import asyncio
import os
import re
import signal
import subprocess

import daemon.config as cfg

REPO_RE = re.compile(r"(?:git@[\w.-]+[:/]|https://[\w.-]+/)[\w./-]+?\.git\b")


def extract_repo(desc: str) -> str | None:
    m = REPO_RE.search(desc or "")
    if m:
        return m.group(0)
    # shorthand like "repo sdachary/narad" or bare org/name in description
    m = re.search(r"\b(sdachary/[\w-]+)\b", desc or "")
    return f"git@github.com:{m.group(1)}.git" if m else None


def ensure_repo(url: str) -> str:
    """Clone-once into cfg.WORK_DIR/<name>; returns local path."""
    name = url.rstrip("/").removesuffix(".git").split("/")[-1]
    p = cfg.WORK_DIR / name
    if not p.exists():
        cfg.WORK_DIR.mkdir(parents=True, exist_ok=True)
        subprocess.run(["git", "clone", "--depth", "50", url, str(p)], check=True, timeout=300)
    return str(p)


async def run(prompt: str, model: str | None = None, timeout: int = 1800, cwd: str = None) -> str:
    model = model or cfg.CFG["model_primary"]
    cfg.cost_gate(model)  # fail closed before touching opencode
    cwd = cwd or str(cfg.WORK_DIR)
    env = {**os.environ, "PWD": cwd}  # bun/opencode trusts $PWD over getcwd
    cmd = [cfg.OPENCODE_BIN, "run", "-m", model, prompt]
    proc = await asyncio.create_subprocess_exec(
        *cmd, cwd=cwd, stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE, env=env, start_new_session=True)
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
