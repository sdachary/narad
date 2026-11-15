"""Immutable Core Guard (R5): Pre-push diff check that rejects changes to core paths.
Core paths: daemon/config.py (cost_gate, allowlist, spend caps), rules/guardrails.md,
merge_tiers/caps/protected_paths/model_allowlist in config/narad.json, auth/step-up code,
narad's own CI workflow, .github/CODEOWNERS.

Mechanism: daemon rejects any run whose diff touches immutable core before push.
For those paths, narad drafts suggestion as a card; owner makes the change by hand.
"""
import os
import re
import subprocess
from pathlib import Path
from typing import List, Dict, Any, Optional, Set

import daemon.config as cfg
import daemon.db as db


# Immutable core paths - changes to these are REJECTED by the daemon
IMMUTABLE_CORE_PATHS = {
    # Cost gate & allowlist
    "daemon/config.py",
    # Guardrails rules
    "rules/guardrails.md",
    # Config keys that control tier logic
    "config/narad.json",  # merge_tiers, caps, protected_paths, model_allowlist
    # Auth & step-up
    "daemon/auth.py",
    "daemon/killswitch.py",  # freeze/liftfreeze/revert logic
    # Narad's own CI
    ".github/workflows/ci.yml",
    ".github/workflows/deploy.yml",
    # CODEOWNERS
    ".github/CODEOWNERS",
}


# Paths that require owner confirmation (never auto-merge)
PROTECTED_NEVER_AUTO = {
    "daemon/",
    "config/",
    "rules/",
    "workflows/",
    ".github/",
    "tests/",
    "scripts/",
    "pyproject.toml",
    "Containerfile",
    "Dockerfile",
    "docker-compose.yml",
}


def _repo_root() -> Path:
    """Get repository root."""
    return Path(cfg.WORK_DIR) / "narad"


def _get_git_diff() -> str:
    """Get the current git diff (staged + unstaged)."""
    repo = _repo_root()
    try:
        # Get both staged and unstaged changes
        result = subprocess.run(
            ["git", "-C", str(repo), "diff", "HEAD"],
            capture_output=True, text=True, timeout=30
        )
        return result.stdout
    except Exception:
        return ""


def _get_changed_files() -> List[str]:
    """Get list of changed files in the current diff."""
    repo = _repo_root()
    try:
        result = subprocess.run(
            ["git", "-C", str(repo), "diff", "--name-only", "HEAD"],
            capture_output=True, text=True, timeout=30
        )
        if result.returncode == 0:
            return [f.strip() for f in result.stdout.split("\n") if f.strip()]
    except Exception:
        pass
    return []


def _is_immutable(path: str) -> bool:
    """Check if a path is in the immutable core."""
    # Normalize path
    path = path.lstrip("/")
    
    # Direct match
    if path in IMMUTABLE_CORE_PATHS:
        return True
    
    # Check if it's under an immutable directory
    for immutable in IMMUTABLE_CORE_PATHS:
        if immutable.endswith("/") and path.startswith(immutable):
            return True
        if not immutable.endswith("/") and path == immutable:
            return True
    
    return False


def _is_protected_never_auto(path: str) -> bool:
    """Check if a path should never be auto-merged."""
    path = path.lstrip("/")
    
    for protected in PROTECTED_NEVER_AUTO:
        if protected.endswith("/") and path.startswith(protected):
            return True
        if not protected.endswith("/") and path == protected:
            return True
    
    return False


def check_immutable_core() -> Dict[str, Any]:
    """Check if current changes touch immutable core paths.
    Returns dict with 'ok' (bool), 'violations' (list), 'message' (str)."""
    changed = _get_changed_files()
    violations = []
    
    for f in changed:
        if _is_immutable(f):
            violations.append({
                "path": f,
                "reason": "immutable_core",
                "message": f"File {f} is part of immutable core - changes must be made by owner manually"
            })
        elif _is_protected_never_auto(f):
            violations.append({
                "path": f,
                "reason": "protected_never_auto",
                "message": f"File {f} is in protected paths - requires owner confirmation (never auto-merge)"
            })
    
    if violations:
        return {
            "ok": False,
            "violations": violations,
            "message": f"Found {len(violations)} immutable/protected path violations"
        }
    
    return {"ok": True, "violations": [], "message": "No immutable core violations"}


def draft_immutable_change_suggestion(file_path: str, diff: str) -> str:
    """Create a suggestion card for an immutable core change.
    Returns the card description for owner to review."""
    return f"""## Immutable Core Change Suggestion

**File:** `{file_path}`
**Status:** Requires owner manual change (daemon cannot push this)

### Diff:
```diff
{diff}
```

### Action Required:
This change touches the immutable core. The daemon cannot push this automatically.
Please review the diff above and apply manually if approved.

### Core Path Categories:
- **daemon/config.py** - cost_gate, allowlist, spend caps
- **rules/guardrails.md** - core safety rules
- **config/narad.json** - merge_tiers, caps, protected_paths, model_allowlist
- **daemon/auth.py, daemon/killswitch.py** - auth & step-up logic
- **.github/workflows/ci.yml, deploy.yml** - narad's own CI
- **.github/CODEOWNERS** - code ownership
"""


def create_core_change_card(conn, file_path: str, diff: str) -> int:
    """Create a Notion card for an immutable core change suggestion."""
    suggestion = draft_immutable_change_suggestion(file_path, diff)
    
    cursor = conn.execute("""
        INSERT INTO runs (notion_id, title, status_in, started, finished, outcome, notes, repo)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        f"core-change-{file_path.replace('/', '-')}-{int(time.time())}",
        f"[CORE] Immutable change suggestion: {file_path}",
        "To Do",
        time.time(),
        None,
        "pending_owner",
        suggestion,
        "narad"
    ))
    conn.commit()
    return cursor.lastrowid


def get_core_change_cards(conn) -> List[Dict[str, Any]]:
    """Get pending core change cards."""
    cursor = conn.execute("""
        SELECT id, notion_id, title, status_in, notes, created
        FROM runs
        WHERE repo='narad' AND outcome='pending_owner'
        ORDER BY created DESC
    """)
    return [dict(row) for row in cursor.fetchall()]


# Integration with push flow
def pre_push_check(conn) -> Dict[str, Any]:
    """Run before any push - rejects if immutable core touched."""
    result = check_immutable_core()
    
    if not result["ok"]:
        # Log the violation
        for v in result["violations"]:
            db.log_event(conn, "immutable_core_violation", json.dumps(v))
            
            # Create a card for each violation
            diff = _get_git_diff()
            # Extract diff for specific file
            file_diff = _extract_file_diff(diff, v["path"])
            create_core_change_card(conn, v["path"], file_diff)
        
        conn.commit()
    
    return result


def _extract_file_diff(full_diff: str, file_path: str) -> str:
    """Extract diff for a specific file from full diff."""
    lines = full_diff.split("\n")
    in_file = False
    file_lines = []
    
    for line in lines:
        if line.startswith("diff --git") and file_path in line:
            in_file = True
            file_lines = [line]
        elif line.startswith("diff --git") and in_file:
            break
        elif in_file:
            file_lines.append(line)
    
    return "\n".join(file_lines) if file_lines else "(diff not available)"


# Pre-commit hook generator
def generate_pre_commit_hook() -> str:
    """Generate a pre-commit hook script that checks immutable core."""
    return f"""#!/bin/bash
# Narad Immutable Core Pre-commit Hook
# Auto-generated - do not edit manually

REPO_ROOT="{_repo_root()}"
cd "$REPO_ROOT" || exit 1

# Get changed files
CHANGED=$(git diff --name-only HEAD)

VIOLATIONS=0
for f in $CHANGED; do
    case "$f" in
        daemon/config.py|rules/guardrails.md|config/narad.json|daemon/auth.py|daemon/killswitch.py|.github/workflows/ci.yml|.github/workflows/deploy.yml|.github/CODEOWNERS)
            echo "ERROR: $f is immutable core - commit rejected"
            VIOLATIONS=$((VIOLATIONS + 1))
            ;;
    esac
done

if [ $VIOLATIONS -gt 0 ]; then
    echo "Found $VIOLATIONS immutable core violations. Commit rejected."
    echo "These changes must be made by the owner manually."
    exit 1
fi

exit 0
"""


def install_pre_commit_hook() -> bool:
    """Install the pre-commit hook."""
    repo = _repo_root()
    hook_path = repo / ".git" / "hooks" / "pre-commit"
    
    try:
        hook_content = generate_pre_commit_hook()
        hook_path.write_text(hook_content)
        hook_path.chmod(0o755)
        return True
    except Exception:
        return False