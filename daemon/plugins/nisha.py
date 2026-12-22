"""
Narad Plugin for NISHA Content Manager
=======================================

Jira-triggered Content Manager delegator.

Place at: /opt/narad/daemon/plugins/nisha.py
"""

import json
import logging
from typing import Any, Dict, List, Optional

import httpx

from daemon import db as narad_db, jira_tasks
from .base import BasePlugin, CheckResult, CheckStatus, RunContext

log = logging.getLogger("narad.plugins.nisha")

NISHA_REPO = "sdachary/nisha"
PIPELINE_WORKFLOW = "batch.yml"


class NishaPlugin(BasePlugin):
    """Content Manager subagent delegator for NISHA pipeline."""
    
    name = "nisha"
    version = "2.0.0"
    poll_interval = 300
    
    def __init__(self, config: Dict[str, Any], state_manager):
        super().__init__(config, state_manager)
        self.token = config.get("github_token") or config.get("token")
        self.repo = config.get("repo", NISHA_REPO)
        self.pipeline_workflow = config.get("pipeline_workflow", PIPELINE_WORKFLOW)
        self._client: Optional[httpx.AsyncClient] = None
        self._seen_tasks: set[str] = set()
    
    async def _get_client(self) -> httpx.AsyncClient:
        if self._client is None:
            headers = {"Accept": "application/vnd.github+json"}
            if self.token:
                headers["Authorization"] = "Bearer " + self.token
            self._client = httpx.AsyncClient(
                base_url="https://api.github.com",
                headers=headers,
                timeout=30.0,
            )
        return self._client
    
    async def check(self, context: RunContext) -> List[CheckResult]:
        results = []
        
        if not self.token:
            return [CheckResult(
                plugin=self.name,
                check="config",
                status=CheckStatus.ERROR,
                message="GitHub token not configured",
                run_id=context.run_id,
            )]
        
        try:
            jira_results = await self._check_jira_tasks(context.run_id)
            results.extend(jira_results)
            
            workflow_results = await self._check_workflow_runs(context.run_id)
            results.extend(workflow_results)
            
            approval_results = await self._check_approval_gates(context.run_id)
            results.extend(approval_results)
            
        except Exception as e:
            log.exception("NISHA check failed")
            results.append(CheckResult(
                plugin=self.name,
                check="error",
                status=CheckStatus.ERROR,
                message="NISHA check failed: " + str(e),
                run_id=context.run_id,
            ))
        
        return results
    
    async def _check_jira_tasks(self, run_id: int) -> List[CheckResult]:
        results = []
        
        try:
            tasks = [t for t in await jira_tasks.fetch_open_tasks()
                     if t.get("repo") == "nisha"
                     and (t.get("status") or "").lower() in ("to do", "in progress")]
            
            for task in tasks[:20]:
                task_key = task["id"]
                
                if task_key not in self._seen_tasks:
                    self._seen_tasks.add(task_key)
                    
                    await self._delegate_pipeline(task, context_run_id=run_id)
                    
                    results.append(CheckResult(
                        plugin=self.name,
                        check="jira:task:" + task_key,
                        status=CheckStatus.INFO,
                        message="Delegated " + task_key + " to NISHA pipeline",
                        details={
                            "task_key": task_key,
                            "summary": task.get("title", ""),
                            "status": task.get("status", ""),
                        },
                        run_id=run_id,
                    ))
        
        except Exception as e:
            log.warning("Jira task check failed: " + str(e))
            results.append(CheckResult(
                plugin=self.name,
                check="jira:error",
                status=CheckStatus.WARNING,
                message="Jira check failed: " + str(e),
                run_id=run_id,
            ))
        
        return results
    
    async def _delegate_pipeline(self, task: Dict, context_run_id: int):
        task_key = task["id"]
        labels = [s.strip() for s in (task.get("labels") or "").split(",")]
        
        episode_id = next((label for label in labels if label.startswith("ep-")), None)
        if not episode_id:
            log.warning("Task " + task_key + " missing episode_id, skipping")
            return
        
        script_text = await self._load_script_from_vault(episode_id, task.get("desc", ""))
        
        pipeline_inputs = {
            "episode_id": episode_id,
            "script_text": script_text,
            "target_platforms": ["youtube"],
            "jira_task_key": task_key,
        }
        
        await self._trigger_workflow(pipeline_inputs)
        
        await self._update_jira_task(task_key, "In Progress", 
            "Pipeline triggered for " + episode_id + ". Workflow: " + self.pipeline_workflow)
    
    async def _load_script_from_vault(self, episode_id: str, fallback: str) -> str:
        client = await self._get_client()
        
        script_file = "wiki/plans/scripts/" + episode_id + ".md"
        
        resp = await client.get("/repos/sdachary/acharylab-knowledge/contents/" + script_file)
        if resp.status_code == 200:
            import base64
            content = base64.b64decode(resp.json()["content"]).decode()
            return content
        
        return fallback or "Episode " + episode_id + " script not found"
    
    async def _trigger_workflow(self, inputs: Dict):
        client = await self._get_client()
        
        resp = await client.post(
            "/repos/" + self.repo + "/actions/workflows/" + self.pipeline_workflow + "/dispatches",
            json={
                "ref": "main",
                "inputs": {
                    "episodes": inputs["episode_id"],
                    "stages": "stills,voice,talk,assemble",
                    "resume": "false",
                }
            }
        )
        
        if resp.status_code not in (201, 204):
            log.error("Workflow dispatch failed: " + str(resp.status_code) + " " + resp.text)
        else:
            log.info("Triggered workflow for " + inputs["episode_id"])
    
    async def _update_jira_task(self, task_key: str, status: str, comment: str):
        try:
            await jira_tasks.add_comment(task_key, comment)
            await jira_tasks.transition_to(task_key, status)
        except Exception as e:
            log.warning("Jira update failed: " + str(e))
    
    async def _check_workflow_runs(self, run_id: int) -> List[CheckResult]:
        results = []
        client = await self._get_client()
        
        try:
            resp = await client.get(
                "/repos/" + self.repo + "/actions/runs",
                params={
                    "per_page": 20,
                    "workflow": self.pipeline_workflow,
                    "status": "in_progress",
                }
            )
            
            if resp.status_code != 200:
                return results
            
            data = resp.json()
            for run in data.get("workflow_runs", []):
                run_id_gh = run["id"]
                conclusion = run.get("conclusion")
                status = run.get("status")
                
                inputs = run.get("inputs", {})
                episode = inputs.get("episodes", "unknown")
                
                if conclusion == "success":
                    results.append(CheckResult(
                        plugin=self.name,
                        check="pipeline:" + episode + ":complete",
                        status=CheckStatus.INFO,
                        message="Pipeline complete for " + episode,
                        details={
                            "repo": self.repo,
                            "run_id": run_id_gh,
                            "run_number": run["run_number"],
                            "episode": episode,
                            "html_url": run["html_url"],
                        },
                        run_id=run_id,
                    ))
                    
                    await self._update_jira_task_from_run(episode, "Done", 
                        "Pipeline completed successfully. [View run](" + run["html_url"] + ")")
                
                elif conclusion == "failure":
                    results.append(CheckResult(
                        plugin=self.name,
                        check="pipeline:" + episode + ":failed",
                        status=CheckStatus.ERROR,
                        message="Pipeline failed for " + episode,
                        details={
                            "repo": self.repo,
                            "run_id": run_id_gh,
                            "run_number": run["run_number"],
                            "episode": episode,
                            "html_url": run["html_url"],
                        },
                        run_id=run_id,
                    ))
                    
                    await self._update_jira_task_from_run(episode, "In Review",
                        "Pipeline failed. [View run](" + run["html_url"] + ")")
                
                elif status == "in_progress":
                    jobs_resp = await client.get("/repos/" + self.repo + "/actions/runs/" + str(run_id_gh) + "/jobs")
                    if jobs_resp.status_code == 200:
                        jobs = jobs_resp.json().get("jobs", [])
                        for job in jobs:
                            if "approval" in job.get("name", "").lower() and job.get("status") == "in_progress":
                                results.append(CheckResult(
                                    plugin=self.name,
                                    check="pipeline:" + episode + ":gate:" + job["name"],
                                    status=CheckStatus.WARNING,
                                    message="Pipeline waiting for approval: " + job["name"],
                                    details={
                                        "repo": self.repo,
                                        "run_id": run_id_gh,
                                        "job_id": job["id"],
                                        "job_name": job["name"],
                                        "html_url": job["html_url"],
                                    },
                                    run_id=run_id,
                                ))
        
        except Exception as e:
            log.warning("Workflow check failed: " + str(e))
        
        return results
    
    async def _update_jira_task_from_run(self, episode: str, status: str, comment: str):
        try:
            tasks = await jira_tasks.fetch_open_tasks()
            for task in tasks:
                if task.get("repo") == "nisha" and episode in (task.get("labels") or "").split(","):
                    await self._update_jira_task(task["id"], status, comment)
                    break
        except Exception as e:
            log.warning("Jira update from run failed: " + str(e))
    
    async def _check_approval_gates(self, run_id: int) -> List[CheckResult]:
        results = []
        client = await self._get_client()
        
        try:
            resp = await client.get(
                "/repos/" + self.repo + "/actions/runs",
                params={
                    "per_page": 10,
                    "workflow": self.pipeline_workflow,
                    "status": "in_progress",
                }
            )
            
            if resp.status_code != 200:
                return results
            
            data = resp.json()
            for run in data.get("workflow_runs", []):
                run_id_gh = run["id"]
                
                jobs_resp = await client.get("/repos/" + self.repo + "/actions/runs/" + str(run_id_gh) + "/jobs")
                if jobs_resp.status_code != 200:
                    continue
                
                jobs = jobs_resp.json().get("jobs", [])
                for job in jobs:
                    job_name = job.get("name", "")
                    if "approval" in job_name.lower() and job.get("status") == "in_progress":
                        gate_key = str(run_id_gh) + ":" + str(job["id"])
                        if gate_key not in self._seen_tasks:
                            self._seen_tasks.add(gate_key)
                            
                            await self._create_approval_entry(run, job, gate_key)
                            
                            results.append(CheckResult(
                                plugin=self.name,
                                check="approval:" + job_name,
                                status=CheckStatus.WARNING,
                                message="Approval gate pending: " + job_name,
                                details={
                                    "repo": self.repo,
                                    "run_id": run_id_gh,
                                    "job_id": job["id"],
                                    "job_name": job_name,
                                    "gate_key": gate_key,
                                    "html_url": job["html_url"],
                                },
                                run_id=run_id,
                            ))
        
        except Exception as e:
            log.warning("Approval gate check failed: " + str(e))
        
        return results
    
    async def _create_approval_entry(self, run: Dict, job: Dict, gate_key: str):
        try:
            notion_id = "nisha-pipeline-" + gate_key
            conn = narad_db.open_db()
            if narad_db.has_pending_approval(conn, notion_id):
                return
            
            detail = json.dumps({
                "repo": self.repo,
                "run_id": run["id"],
                "run_number": run["run_number"],
                "job_id": job["id"],
                "job_name": job["name"],
                "html_url": job["html_url"],
                "gate_key": gate_key,
            })
            
            narad_db.add_approval(conn, notion_id, "pipeline_gate", detail)
            log.info("Created NISHA pipeline approval: " + notion_id)
            
        except Exception as e:
            log.warning("Failed to create approval entry: " + str(e))
    
    async def post_approval(self, gate_key: str, approved: bool, comment: str = "") -> bool:
        if not self.token:
            return False
        
        client = await self._get_client()
        
        try:
            run_id_gh, job_id = gate_key.split(":", 1)
            
            resp = await client.get("/repos/" + self.repo + "/actions/runs/" + run_id_gh + "/jobs")
            if resp.status_code != 200:
                return False
            
            jobs = resp.json().get("jobs", [])
            approval_job = None
            for job in jobs:
                if str(job["id"]) == job_id and "approval" in job.get("name", "").lower():
                    approval_job = job
                    break
            
            if not approval_job:
                return False
            
            env_name = approval_job.get("environment", {}).get("name")
            if env_name:
                review_resp = await client.post(
                    "/repos/" + self.repo + "/deployments",
                    json={
                        "environment": env_name,
                        "state": "success" if approved else "error",
                        "description": comment or ("Approved by Narad" if approved else "Rejected by Narad"),
                    }
                )
                return review_resp.status_code in (200, 201)
            
            return False
            
        except Exception as e:
            log.error("Failed to post approval: " + str(e))
            return False


def create_plugin(config: Dict[str, Any], state_manager) -> "NishaPlugin":
    return NishaPlugin(config, state_manager)
