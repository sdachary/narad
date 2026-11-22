"""
GitHub/GitLab CI/CD Plugin for Narad.
Monitors deployment status from GitHub Actions and GitLab CI/CD.

Enhanced with AcharyLab Project Tracker (Project #4) support.
"""
from datetime import datetime, timedelta
from typing import Any

import httpx

from .base import BasePlugin, CheckResult, CheckStatus, RunContext


class GitHubPlugin(BasePlugin):
    """GitHub Actions deployment monitor."""
    
    name = "github"
    version = "1.0.0"
    poll_interval = 60
    
    def __init__(self, config: dict[str, Any], state_manager):
        super().__init__(config, state_manager)
        self.token = config.get("token") or config.get("github_token")
        self.repos = config.get("repos", [])
        self.poll_interval = config.get("poll_interval", 60)
        self.project_number = config.get("project_number", 4)  # AcharyLab Project Tracker
        self._client: httpx.AsyncClient | None = None
    
    async def _get_client(self, token: str | None = None) -> httpx.AsyncClient:
        token = token or self.token
        # Cache one client per token (repos may use different PATs)
        if not hasattr(self, "_clients"):
            self._clients: dict[str, httpx.AsyncClient] = {}
        if token not in self._clients:
            headers = {}
            if token:
                headers["Authorization"] = f"Bearer {token}"
            headers["Accept"] = "application/vnd.github+json"
            self._clients[token] = httpx.AsyncClient(
                base_url="https://api.github.com",
                headers=headers,
                timeout=30.0,
            )
        return self._clients[token]
    
    async def check(self, context: RunContext) -> list[CheckResult]:
        """Check GitHub Actions workflow runs for configured repos."""
        if not self.token:
            return [CheckResult(
                plugin=self.name,
                check="config",
                status=CheckStatus.ERROR,
                message="GitHub token not configured",
                run_id=context.run_id,
            )]
        
        if not self.repos:
            return [CheckResult(
                plugin=self.name,
                check="config",
                status=CheckStatus.WARNING,
                message="No repositories configured",
                run_id=context.run_id,
            )]
        
        results = []
        
        for repo_config in self.repos:
            owner = repo_config.get("owner")
            repo = repo_config.get("repo")
            if not owner or not repo:
                continue
            
            client = await self._get_client(repo_config.get("token") or self.token)
            
            try:
                results.extend(await self._check_repo_deployments(
                    client, owner, repo, context.run_id
                ))
            except Exception as e:
                results.append(CheckResult(
                    plugin=self.name,
                    check=f"{owner}/{repo}",
                    status=CheckStatus.ERROR,
                    message=f"Failed to check {owner}/{repo}: {e!s}",
                    run_id=context.run_id,
                ))
        
        return results
    
    async def _check_repo_deployments(
        self, 
        client: httpx.AsyncClient, 
        owner: str, 
        repo: str, 
        run_id: int
    ) -> list[CheckResult]:
        """Check recent workflow runs for a repository."""
        results = []
        
        # Get recent workflow runs
        resp = await client.get(
            f"/repos/{owner}/{repo}/actions/runs",
            params={
                "per_page": 20,
                "status": "completed",
                "created": f">{datetime.utcnow() - timedelta(hours=24):%Y-%m-%d}",
            }
        )
        
        if resp.status_code != 200:
            return [CheckResult(
                plugin=self.name,
                check=f"{owner}/{repo}",
                status=CheckStatus.ERROR,
                message=f"GitHub API error: {resp.status_code}",
                run_id=run_id,
            )]
        
        data = resp.json()
        workflow_runs = data.get("workflow_runs", [])
        
        for run in workflow_runs:
            # Check if this is a deployment workflow
            workflow_name = run.get("name", "").lower()
            if any(kw in workflow_name for kw in ["deploy", "release", "cd", "continuous"]):
                status = self._map_github_status(run.get("conclusion"))
                
                results.append(CheckResult(
                    plugin=self.name,
                    check=f"{owner}/{repo}:{run.get('name')}",
                    status=status,
                    message=f"Workflow {run.get('name')} {run.get('conclusion', 'unknown')}",
                    details={
                        "repo": f"{owner}/{repo}",
                        "workflow": run.get("name"),
                        "run_number": run.get("run_number"),
                        "conclusion": run.get("conclusion"),
                        "html_url": run.get("html_url"),
                        "created_at": run.get("created_at"),
                        "updated_at": run.get("updated_at"),
                    },
                    run_id=run_id,
                ))
        
        return results
    
    def _map_github_status(self, conclusion: str | None) -> CheckStatus:
        mapping = {
            "success": CheckStatus.OK,
            "failure": CheckStatus.ERROR,
            "cancelled": CheckStatus.WARNING,
            "skipped": CheckStatus.WARNING,
            "timed_out": CheckStatus.ERROR,
            "action_required": CheckStatus.ERROR,
        }
        return mapping.get(conclusion, CheckStatus.UNKNOWN)
    
    async def check_project_tasks(self, context: RunContext) -> list[CheckResult]:
        """Check AcharyLab Project Tracker (Project #4) for task updates.
        
        This method uses the github_tasks module to fetch tasks from the project.
        """
        try:
            from daemon import github_tasks as tasks
            
            project_tasks = await tasks.fetch_project_tasks(self.project_number)
            
            results = []
            for task in project_tasks:
                # Check for status changes or new tasks
                status = CheckStatus.OK if task.get("status") == "Done" else CheckStatus.WARNING
                
                results.append(CheckResult(
                    plugin=self.name,
                    check=f"project:{self.project_number}:task:{task.get('id')}",
                    status=status,
                    message=f"Task: {task.get('title')} [{task.get('status')}]",
                    details={
                        "project_number": self.project_number,
                        "task_id": task.get("id"),
                        "task_number": task.get("number"),
                        "title": task.get("title"),
                        "status": task.get("status"),
                        "repo": task.get("repo"),
                        "labels": task.get("labels"),
                    },
                    run_id=context.run_id,
                ))
            
            return results
        except Exception as e:
            return [CheckResult(
                plugin=self.name,
                check=f"project:{self.project_number}",
                status=CheckStatus.ERROR,
                message=f"Failed to check project tasks: {e!s}",
                run_id=context.run_id,
            )]


class GitLabPlugin(BasePlugin):
    """GitLab CI/CD deployment monitor."""
    
    name = "gitlab"
    version = "1.0.0"
    poll_interval = 60
    
    def __init__(self, config: dict[str, Any], state_manager):
        super().__init__(config, state_manager)
        self.token = config.get("token") or config.get("gitlab_token")
        self.url = config.get("url", "https://gitlab.com")
        self.projects = config.get("projects", [])
        self.poll_interval = config.get("poll_interval", 60)
        self._client: httpx.AsyncClient | None = None
    
    async def _get_client(self) -> httpx.AsyncClient:
        if self._client is None:
            headers = {}
            if self.token:
                headers["PRIVATE-TOKEN"] = self.token
            self._client = httpx.AsyncClient(
                base_url=f"{self.url}/api/v4",
                headers=headers,
                timeout=30.0,
            )
        return self._client
    
    async def check(self, context: RunContext) -> list[CheckResult]:
        """Check GitLab CI/CD pipelines for configured projects."""
        if not self.token:
            return [CheckResult(
                plugin=self.name,
                check="config",
                status=CheckStatus.ERROR,
                message="GitLab token not configured",
                run_id=context.run_id,
            )]
        
        if not self.projects:
            return [CheckResult(
                plugin=self.name,
                check="config",
                status=CheckStatus.WARNING,
                message="No projects configured",
                run_id=context.run_id,
            )]
        
        results = []
        client = await self._get_client()
        
        for project_config in self.projects:
            project_id = project_config.get("id") or project_config.get("path")
            if not project_id:
                continue
            
            try:
                results.extend(await self._check_project_pipelines(
                    client, project_id, context.run_id
                ))
            except Exception as e:
                results.append(CheckResult(
                    plugin=self.name,
                    check=f"project:{project_id}",
                    status=CheckStatus.ERROR,
                    message=f"Failed to check project {project_id}: {e!s}",
                    run_id=context.run_id,
                ))
        
        return results
    
    async def _check_project_pipelines(
        self, 
        client: httpx.AsyncClient, 
        project_id: str, 
        run_id: int
    ) -> list[CheckResult]:
        """Check recent pipelines for a project."""
        results = []
        
        # Get recent pipelines
        since = (datetime.utcnow() - timedelta(hours=24)).isoformat()
        resp = await client.get(
            f"/projects/{project_id}/pipelines",
            params={
                "per_page": 20,
                "status": "finished",
                "updated_after": since,
            }
        )
        
        if resp.status_code != 200:
            return [CheckResult(
                plugin=self.name,
                check=f"project:{project_id}",
                status=CheckStatus.ERROR,
                message=f"GitLab API error: {resp.status_code}",
                run_id=run_id,
            )]
        
        pipelines = resp.json()
        
        for pipeline in pipelines:
            # Check if this is a deployment pipeline
            # Could filter by ref (main, production, etc.)
            status = self._map_gitlab_status(pipeline.get("status"))
            
            results.append(CheckResult(
                plugin=self.name,
                check=f"project:{project_id}:pipeline:{pipeline.get('id')}",
                status=status,
                message=f"Pipeline #{pipeline.get('id')} {pipeline.get('status', 'unknown')}",
                details={
                    "project_id": project_id,
                    "pipeline_id": pipeline.get("id"),
                    "ref": pipeline.get("ref"),
                    "sha": pipeline.get("sha"),
                    "status": pipeline.get("status"),
                    "web_url": pipeline.get("web_url"),
                    "created_at": pipeline.get("created_at"),
                    "finished_at": pipeline.get("finished_at"),
                },
                run_id=run_id,
            ))
        
        return results
    
    def _map_gitlab_status(self, status: str | None) -> CheckStatus:
        mapping = {
            "success": CheckStatus.OK,
            "failed": CheckStatus.ERROR,
            "canceled": CheckStatus.WARNING,
            "skipped": CheckStatus.WARNING,
            "pending": CheckStatus.WARNING,
            "running": CheckStatus.WARNING,
            "created": CheckStatus.WARNING,
        }
        return mapping.get(status, CheckStatus.UNKNOWN)


# Import timedelta for GitHubPlugin
from datetime import timedelta