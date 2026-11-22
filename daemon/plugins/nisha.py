"""
NISHA Catwalk-AB Integration for Narad.

Detects GitHub Actions approval gates for nisha/catwalk-ab workflow,
creates Narad approval entries, and posts approvals back to GitHub.
"""

import json
import logging
import os
import time
from typing import Any

import httpx

from .base import BasePlugin, CheckResult, CheckStatus, RunContext

log = logging.getLogger("narad.plugins.nisha")

# NISHA-specific configuration
NISHA_REPO = "sdachary/nisha"
NISHA_WORKFLOW = "catwalk-ab"
APPROVAL_ISSUE_TITLE_PREFIX = "Review Catwalk"
APPROVAL_LABELS = ["catwalk-ab", "approval-gate"]

# QC gate thresholds (from NISHA pipeline)
IDENTITY_GATE_MIN = 0.52  # to_ref_min threshold
QC_SCORE_MIN = 0.7  # minimum QC score


class NishaPlugin(BasePlugin):
    """NISHA Catwalk-AB pipeline integration."""
    
    name = "nisha"
    version = "1.0.0"
    poll_interval = 60
    
    def __init__(self, config: dict[str, Any], state_manager):
        super().__init__(config, state_manager)
        self.token = config.get("token") or os.environ.get("GITHUB_TOKEN_SAMPADA")
        self.repo = config.get("repo", NISHA_REPO)
        self.poll_interval = config.get("poll_interval", 60)
        self._client: httpx.AsyncClient | None = None
        self._seen_issues: set[int] = set()
    
    async def _get_client(self) -> httpx.AsyncClient:
        if self._client is None:
            headers = {}
            if self.token:
                headers["Authorization"] = f"Bearer {self.token}"
            headers["Accept"] = "application/vnd.github+json"
            self._client = httpx.AsyncClient(
                base_url="https://api.github.com",
                headers=headers,
                timeout=30.0,
            )
        return self._client
    
    async def check(self, context: RunContext) -> list[CheckResult]:
        """Check NISHA catwalk-ab workflow for approval gates."""
        if not self.token:
            return [CheckResult(
                plugin=self.name,
                check="config",
                status=CheckStatus.ERROR,
                message="GitHub token not configured",
                run_id=context.run_id,
            )]
        
        client = await self._get_client()
        results = []
        
        try:
            # 1. Check workflow runs for catwalk-ab
            results.extend(await self._check_workflow_runs(client, context.run_id))
            
            # 2. Check for approval issues needing action
            results.extend(await self._check_approval_issues(client, context.run_id))
            
        except Exception as e:
            results.append(CheckResult(
                plugin=self.name,
                check="error",
                status=CheckStatus.ERROR,
                message=f"NISHA check failed: {e!s}",
                run_id=context.run_id,
            ))
        
        return results
    
    async def _check_workflow_runs(self, client: httpx.AsyncClient, run_id: int) -> list[CheckResult]:
        """Check recent catwalk-ab workflow runs."""
        results = []
        
        resp = await client.get(
            f"/repos/{self.repo}/actions/runs",
            params={
                "per_page": 10,
                "workflow": "pipeline.yml",
                "status": "in_progress",
            }
        )
        
        if resp.status_code != 200:
            return [CheckResult(
                plugin=self.name,
                check="workflow_runs",
                status=CheckStatus.ERROR,
                message=f"GitHub API error: {resp.status_code}",
                run_id=run_id,
            )]
        
        data = resp.json()
        for run in data.get("workflow_runs", []):
            inputs = run.get("inputs", {})
            if inputs.get("pipeline") == "catwalk-ab":
                style = inputs.get("catwalk_style", "unknown")
                status = run.get("status")
                conclusion = run.get("conclusion")
                
                # Check if waiting for approval
                jobs_resp = await client.get(f"/repos/{self.repo}/actions/runs/{run['id']}/jobs")
                if jobs_resp.status_code == 200:
                    jobs = jobs_resp.json().get("jobs", [])
                    waiting_approval = any(
                        "approval" in j.get("name", "").lower() and j.get("status") == "in_progress"
                        for j in jobs
                    )
                    
                    if waiting_approval:
                        results.append(CheckResult(
                            plugin=self.name,
                            check=f"catwalk-ab:{style}:gate",
                            status=CheckStatus.WARNING,
                            message=f"Catwalk {style} waiting for approval",
                            details={
                                "repo": self.repo,
                                "run_id": run["id"],
                                "run_number": run["run_number"],
                                "style": style,
                                "html_url": run["html_url"],
                                "waiting_approval": True,
                            },
                            run_id=run_id,
                        ))
        
        return results
    
    async def _check_approval_issues(self, client: httpx.AsyncClient, run_id: int) -> list[CheckResult]:
        """Check for manual-approval issues that need action."""
        results = []
        
        # Search for approval issues
        resp = await client.get(
            f"/repos/{self.repo}/issues",
            params={
                "state": "open",
                "labels": "approval-gate",
                "per_page": 20,
            }
        )
        
        if resp.status_code != 200:
            return results
        
        issues = resp.json()
        
        for issue in issues:
            issue_num = issue["number"]
            title = issue.get("title", "")
            
            # Check if it's a catwalk-ab approval issue
            if not any(prefix in title for prefix in ["Review Catwalk Stills", "Review Catwalk Clips", "Final Review"]):
                continue
            
            # Track new issues
            if issue_num not in self._seen_issues:
                self._seen_issues.add(issue_num)
                
                # Determine gate type
                gate_type = "unknown"
                if "Stills" in title:
                    gate_type = "stills"
                elif "Clips" in title:
                    gate_type = "clips"
                elif "Final" in title:
                    gate_type = "final"
                
                style = "unknown"
                for s in ["fashion", "seductive", "bodypos"]:
                    if s in title.lower():
                        style = s
                        break
                
                # Create Narad approval entry
                await self._create_narad_approval(issue_num, gate_type, style, issue)
                
                results.append(CheckResult(
                    plugin=self.name,
                    check=f"catwalk-ab:{style}:{gate_type}:gate",
                    status=CheckStatus.WARNING,
                    message=f"Catwalk {style} {gate_type} gate awaiting approval (Issue #{issue_num})",
                    details={
                        "repo": self.repo,
                        "issue_number": issue_num,
                        "gate_type": gate_type,
                        "style": style,
                        "html_url": issue["html_url"],
                        "needs_approval": True,
                    },
                    run_id=run_id,
                ))
        
        return results
    
    async def _create_narad_approval(self, issue_num: int, gate_type: str, style: str, issue: dict) -> None:
        """Create approval entry in Narad's database."""
        try:
            conn = self.state_manager.db
            if not conn:
                return
            
            # Use a synthetic notion_id for NISHA gates
            notion_id = f"nisha-catwalk-{style}-{gate_type}-{issue_num}"
            
            # Check if already exists
            existing = conn.execute(
                "SELECT id FROM approvals WHERE notion_id=? AND state='pending'",
                (notion_id,)
            ).fetchone()
            
            if existing:
                return  # Already tracked
            
            # Create approval entry
            detail = json.dumps({
                "repo": self.repo,
                "issue_number": issue_num,
                "gate_type": gate_type,
                "style": style,
                "title": issue.get("title", ""),
                "html_url": issue.get("html_url", ""),
                "created_at": issue.get("created_at", ""),
            })
            
            conn.execute(
                "INSERT INTO approvals (notion_id, action, detail, state, created) VALUES (?, ?, ?, 'pending', ?)",
                (notion_id, "catwalk_gate", detail, time.time())
            )
            conn.commit()
            
            log.info(f"Created NISHA approval: {notion_id}")
            
        except Exception as e:
            log.warning(f"Failed to create NISHA approval: {e}")
    
    async def post_approval(self, issue_num: int, approved: bool, comment: str = "") -> bool:
        """Post approval/rejection to GitHub issue."""
        if not self.token:
            return False
        
        client = await self._get_client()
        
        try:
            # Get issue to verify it's still open
            issue_resp = await client.get(f"/repos/{self.repo}/issues/{issue_num}")
            if issue_resp.status_code != 200:
                return False
            
            issue = issue_resp.json()
            if issue.get("state") != "open":
                return False
            
            # Post comment with approval
            state_text = "APPROVED \u2705" if approved else "REJECTED \u274c"
            body = f"## Narad Approval: {state_text}\n\n{comment}"
            
            comment_resp = await client.post(
                f"/repos/{self.repo}/issues/{issue_num}/comments",
                json={"body": body}
            )
            
            if comment_resp.status_code != 201:
                return False
            
            # Close the issue (approval gate passed)
            close_resp = await client.patch(
                f"/repos/{self.repo}/issues/{issue_num}",
                json={"state": "closed", "state_reason": "completed" if approved else "not_planned"}
            )
            
            return close_resp.status_code == 200
            
        except Exception as e:
            log.error(f"Failed to post approval to issue {issue_num}: {e}")
            return False


# Add to plugin registry
def create_plugin(config: dict[str, Any], state_manager) -> "NishaPlugin":
    return NishaPlugin(config, state_manager)
