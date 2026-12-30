"""
Subagent Delegation Module for Narad

Extracted from orchestrator.py to provide reusable subagent delegation logic.
Each subagent runs as an isolated opencode session with deny-all + allowlist tools.
"""

import asyncio
import logging
import os
import subprocess
import tempfile
from pathlib import Path
from typing import Dict, Any, Optional

import daemon.config as cfg
import daemon.telegram as tg
from daemon import db, gitops, jira_tasks as tasks
from daemon.config import CFG

logger = logging.getLogger("narad.subagent_delegation")

# Subagent tool allowlists (from agent configs)
SUBAGENT_TOOLS = {
    "nisha": [
        "kaggle", "edge-tts", "ffmpeg", "manim", "moviepy", "whisper",
        "youtube_upload", "instagram_graph_api", "python"
    ],
    "chitragupta": [
        "ledger", "invoice", "gst", "expense", "sql", "python"
    ],
    "sampada": [
        "projection", "risk", "portfolio", "sql", "python"
    ],
    "vishwakarma": [
        "vm", "docker", "n8n", "cert", "dns", "oci", "python"
    ],
    "sadhan": [
        "resume", "job_fit", "skills_gap", "learning", "supabase", "python"
    ],
    "fno": [
        "signal", "decision_terminal", "python"
    ],
    "darpan": [
        "dashboard", "auth", "notifications", "worker", "python"
    ],
}

# Subagent agent config paths
SUBAGENT_AGENTS = {
    name: f"/opt/narad/agents/narad-{name}.md"
    for name in SUBAGENT_TOOLS.keys()
}

# Default opencode model for subagents
SUBAGENT_MODEL = CFG.get("model_scout", "opencode/glm-5.3-flash-free")


async def _run_opencode_session(
    subagent: str,
    brief: str,
    cwd: str,
    model: Optional[str] = None
) -> Dict[str, Any]:
    """
    Run an isolated opencode session for a subagent.
    
    Uses the subagent's deny-all agent config with explicit tool allowlist.
    Returns the session output and metadata.
    """
    if subagent not in SUBAGENT_TOOLS:
        raise ValueError(f"Unknown subagent: {subagent}")
    
    # Build the prompt for the subagent
    prompt = _build_subagent_prompt(subagent)
    
    # Run opencode with the subagent's agent config
    agent_config = SUBAGENT_AGENTS.get(subagent)
    model = model or SUBAGENT_MODEL
    
    cmd = [
        "opencode", "run",
        "--agent", subagent,
        "--model", model,
        "--prompt", prompt
    ]
    
    logger.info(f"Starting opencode session for {subagent} in {cwd}")
    
    # Run with timeout
    try:
        result = await asyncio.wait_for(
            asyncio.to_thread(
                subprocess.run,
                cmd,
                cwd=cwd,
                capture_output=True,
                text=True,
                timeout=7200  # 2 hours max
            ),
            timeout=7200
        )
        
        return {
            "stdout": result.stdout,
            "stderr": result.stderr,
            "returncode": result.returncode,
            "success": result.returncode == 0
        }
    except asyncio.TimeoutError:
        return {
            "stdout": "",
            "stderr": f"Timeout after 7200s",
            "returncode": -1,
            "success": False
        }
    except Exception as e:
        logger.error(f"Subagent {subagent} failed: {e}")
        return {
            "stdout": "",
            "stderr": str(e),
            "returncode": -1,
            "success": False
        }


def _build_subagent_prompt(subagent: str) -> str:
    """Build the prompt for a subagent based on its contract."""
    contracts = {
        "nisha": (
            "You are Nisha, the Content Manager for the OpenCode tutorial series. "
            "Generate video/shorts content for the Dev tutorial series. "
            "Follow the campaign brief exactly. Use only allowed tools."
        ),
        "chitragupta": (
            "You are Chitragupta, the Bookkeeper. Handle ledger entries, invoices, "
            "GST returns, expense categorization, and financial reports."
        ),
        "sampada": (
            "You are Sampada, the Finance Analyst. Run projections, risk analysis, "
            "and portfolio health checks."
        ),
        "vishwakarma": (
            "You are Vishwakarma, the Infra Provisioner. Provision VMs, deploy Docker, "
            "manage n8n, provision certificates, and manage DNS."
        ),
        "sadhan": (
            "You are Sadhan, the Career Coach. Analyze resumes, score job fit, "
            "identify skills gaps, and create learning plans."
        ),
        "fno": (
            "You are FNO, the Trading Oracle. Generate signals, update the decision "
            "terminal, and calculate expectancy."
        ),
        "darpan": (
            "You are Darpan, the User Portal. Render dashboards, manage auth, "
            "and send notifications."
        ),
    }
    return contracts.get(subagent, "You are a specialized subagent. Follow the brief exactly.")


async def delegate_to_subagent(
    subagent: str,
    task: Dict[str, Any],
    parent_key: str,
    model: Optional[str] = None
) -> Dict[str, Any]:
    """
    Delegate a task to a subagent via isolated opencode session.
    
    This is the main entry point for subagent delegation from Narad's orchestrator.
    
    Args:
        subagent: Subagent name (nisha, chitragupta, sampada, vishwakarma, sadhan, fno, darpan)
        task: Task dict with brief, assets, schedule
        parent_key: Parent Jira issue key (epic)
        model: Optional model override
    
    Returns:
        Dict with result, artifacts, and Jira subtask key
    """
    if subagent not in SUBAGENT_TOOLS:
        raise ValueError(f"Unknown subagent: {subagent}")
    
    logger.info(f"Delegating to {subagent}: {task.get('brief', '')[:80]}")
    
    # 1. Create Jira subtask under parent
    subtask = await tasks.create_subtask(
        parent=parent_key,
        summary=f"[{subagent.upper()}] {task.get('brief', '')[:80]}",
        description=task.get("brief", ""),
        components=[subagent],
        labels=["subagent", f"delegated-from-{parent_key}"]
    )
    subtask_key = subtask["key"]
    
    logger.info(f"Created subtask {subtask_key} for {subagent}")
    
    # 2. Prepare context (brief + relevant repo context via CBM if needed)
    context = _build_subagent_context(subagent, task)
    
    # 3. Determine working directory (repo root for code subagents)
    cwd = _get_subagent_cwd(subagent)
    
    # 4. Run opencode session with subagent's deny-all config
    result = await _run_opencode_session(subagent, context, cwd)
    
    # 5. Collect artifacts
    artifacts = _collect_artifacts(subagent, cwd)
    
    # 6. Update Jira subtask with evidence
    await _update_subtask_evidence(subtask_key, result, artifacts)
    
    # 7. Transition subtask based on result
    if result["success"]:
        await tasks.transition(subtask_key, "Done")
        await tasks.add_comment(subtask_key, f"Subagent {subagent} completed successfully.")
    else:
        await tasks.transition(subtask_key, "In Review")
        await tasks.add_comment(subtask_key, f"Subagent {subagent} failed: {result['stderr'][:500]}")
    
    return {
        "subagent": subagent,
        "subtask_key": subtask_key,
        "result": result,
        "artifacts": artifacts,
        "cwd": cwd
    }


def _build_subagent_context(subagent: str, task: Dict[str, Any]) -> str:
    """Build the context/prompt for the subagent based on the task."""
    brief = task.get("brief", "")
    assets = task.get("assets", [])
    schedule = task.get("schedule", "")
    
    context_parts = [
        f"Subagent: {subagent}",
        f"Brief: {brief}",
    ]
    
    if assets:
        context_parts.append(f"Assets: {', '.join(assets)}")
    if schedule:
        context_parts.append(f"Schedule: {schedule}")
    
    # Add subagent-specific instructions
    instructions = {
        "nisha": "Generate video/shorts content for the Dev tutorial series. Use SDXL for stills, edge-tts for voice, Wav2Lip for talking head, MoviePy+Manim for assembly.",
        "chitragupta": "Handle ledger entry, invoice generation, GST return, expense categorization, or financial report.",
        "sampada": "Run financial projection, risk analysis, or portfolio health check.",
        "vishwakarma": "Provision VM, deploy Docker service, manage n8n, provision certificate, or manage DNS.",
        "sadhan": "Analyze resume, score job fit, identify skills gap, or create learning plan.",
        "fno": "Generate trading signal, update decision terminal, calculate expectancy.",
        "darpan": "Render dashboard, manage auth, send notifications.",
    }
    
    context_parts.append(f"Instructions: {instructions.get(subagent, 'Follow the brief exactly.')}")
    
    return "\n\n".join(context_parts)


def _get_subagent_cwd(subagent: str) -> str:
    """Get the working directory for a subagent."""
    cwd_map = {
        "nisha": "/opt/narad",  # Tutorial pipeline runs from narad root
        "chitragupta": "/opt/chitragupta",
        "sampada": "/opt/sampada",
        "vishwakarma": "/opt/vishwakarma",
        "sadhan": "/opt/sadhan",
        "fno": "/opt/fno",
        "darpan": "/opt/darpan",
    }
    return cwd_map.get(subagent, "/opt/narad")


def _collect_artifacts(subagent: str, cwd: str) -> list:
    """Collect output artifacts from subagent run."""
    artifacts = []
    out_dirs = {
        "nisha": ["/opt/narad/tools/tutorial-pipeline/pilot/outputs", "/home/ubuntu/wiki/tools/tutorial-pipeline/pilot/outputs"],
        "chitragupta": ["/opt/chitragupta/output"],
        "sampada": ["/opt/sampada/output"],
        "vishwakarma": ["/opt/vishwakarma/output"],
    }
    
    for out_dir in out_dirs.get(subagent, []):
        path = Path(out_dir)
        if path.exists():
            for f in path.rglob("*"):
                if f.is_file():
                    artifacts.append(str(f))
    
    return artifacts


async def _update_subtask_evidence(subtask_key: str, result: Dict, artifacts: list):
    """Update Jira subtask with execution evidence."""
    if result["success"]:
        evidence = f"Subagent completed successfully.\n\nOutput:\n{result['stdout'][-2000:]}"
    else:
        evidence = f"Subagent failed.\n\nError:\n{result['stderr'][-2000:]}"
    
    if artifacts:
        evidence += f"\n\nArtifacts:\n" + "\n".join(f"- {a}" for a in artifacts)
    
    # Use jira_tasks to add comment
    from daemon import jira_tasks as tasks
    await tasks.add_comment(subtask_key, evidence)


# Validation helper
def validate_subagent_contract(contract_path: str) -> bool:
    """Validate a subagent contract YAML against the schema."""
    import json, yaml, jsonschema
    
    schema_path = Path(__file__).resolve().parents[1] / "apps/subagent.schema.json"
    with open(schema_path) as f:
        schema = json.load(f)
    with open(contract_path) as f:
        contract = yaml.safe_load(f)
    jsonschema.validate(contract, schema)
    return True


if __name__ == "__main__":
    # Quick test
    import sys
    print("Subagent delegation module loaded")
    print(f"Available subagents: {list(SUBAGENT_TOOLS.keys())}")
