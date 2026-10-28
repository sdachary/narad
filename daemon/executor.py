"""opencode executor - free-allowlist gated, hybrid fallback stubbed."""
import asyncio
import shlex

import daemon.config as cfg


async def run(prompt: str, model: str | None = None, timeout: int = 1800) -> str:
    model = model or cfg.CFG["model_primary"]
    cfg.cost_gate(model)  # fail closed before touching opencode
    cmd = [cfg.OPENCODE_BIN, "run", "-m", model, prompt]
    proc = await asyncio.create_subprocess_exec(
        *cmd, cwd=str(cfg.WORK_DIR), stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE)
    try:
        out, err = await asyncio.wait_for(proc.communicate(), timeout=timeout)
    except (asyncio.TimeoutError, FileNotFoundError):
        proc.kill()
        raise RuntimeError(f"opencode run failed/killed (cwd={cfg.WORK_DIR})")
    if proc.returncode != 0:
        tail = err.decode(errors="replace")[-500:]
        raise RuntimeError(f"opencode rc={proc.returncode}: {tail}")
    return out.decode(errors="replace")


# ponytail: laptop-over-tailnet fallback planned for first laptop-off test; local-only
# until there's evidence the fallback path is reachable (avoid unproven plumbing)
async def hybrid_run(prompt: str, model: str) -> str:
    try:
        return await run(prompt, model)
    except (RuntimeError, FileNotFoundError) as e:
        raise RuntimeError(f"no executor available: {e}") from e
