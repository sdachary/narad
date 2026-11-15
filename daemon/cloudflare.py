"""Cloudflare Read-only Client (R3): Read-only token for deploy status & logs.
Covers portfolio, vishwakarma, sampada-frontend (and any Pages/Workers projects)."""
import json
import os
import time
from pathlib import Path
from typing import Dict, List, Any, Optional
from urllib.parse import urljoin

import daemon.config as cfg
import daemon.db as db


class CloudflareReadOnlyClient:
    """Read-only Cloudflare API client using a scoped token."""
    
    BASE_URL = "https://api.cloudflare.com/client/v4/"
    
    def __init__(self, token: Optional[str] = None):
        self.token = token or os.environ.get("CLOUDFLARE_READ_TOKEN")
        if not self.token:
            raise ValueError("CLOUDFLARE_READ_TOKEN required")
        
        self.session_headers = {
            "Authorization": f"Bearer {self.token}",
            "Content-Type": "application/json",
        }
    
    def _request(self, method: str, path: str, params: Optional[Dict] = None) -> Dict[str, Any]:
        """Make a read-only API request."""
        import urllib.request
        
        url = urljoin(self.BASE_URL, path)
        if params:
            query = "&".join(f"{k}={v}" for k, v in params.items())
            url = f"{url}?{query}"
        
        req = urllib.request.Request(
            url,
            method=method,
            headers=self.session_headers
        )
        
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                return json.loads(resp.read().decode())
        except Exception as e:
            return {"success": False, "errors": [{"message": f"{type(e).__name__}: {e}"}]}
    
    # --- Account & Zone Discovery ---
    
    def list_accounts(self) -> List[Dict[str, Any]]:
        """List accounts accessible by the token."""
        return self._request("GET", "accounts").get("result", [])
    
    def list_zones(self, account_id: Optional[str] = None) -> List[Dict[str, Any]]:
        """List zones, optionally filtered by account."""
        params = {"per_page": 100}
        if account_id:
            params["account.id"] = account_id
        return self._request("GET", "zones", params).get("result", [])
    
    # --- Pages Projects ---
    
    def list_pages_projects(self, account_id: str) -> List[Dict[str, Any]]:
        """List Cloudflare Pages projects for an account."""
        return self._request("GET", f"accounts/{account_id}/pages/projects", {"per_page": 100}).get("result", [])
    
    def get_pages_project(self, account_id: str, project_name: str) -> Optional[Dict[str, Any]]:
        """Get a specific Pages project."""
        result = self._request("GET", f"accounts/{account_id}/pages/projects/{project_name}")
        return result.get("result") if result.get("success") else None
    
    def list_pages_deployments(self, account_id: str, project_name: str, limit: int = 20) -> List[Dict[str, Any]]:
        """List recent deployments for a Pages project."""
        return self._request("GET", f"accounts/{account_id}/pages/projects/{project_name}/deployments", 
                            {"per_page": limit}).get("result", [])
    
    def get_pages_deployment(self, account_id: str, project_name: str, deployment_id: str) -> Optional[Dict[str, Any]]:
        """Get a specific deployment with build logs."""
        result = self._request("GET", f"accounts/{account_id}/pages/projects/{project_name}/deployments/{deployment_id}")
        return result.get("result") if result.get("success") else None
    
    # --- Workers ---
    
    def list_workers_scripts(self, account_id: str) -> List[Dict[str, Any]]:
        """List Workers scripts."""
        return self._request("GET", f"accounts/{account_id}/workers/scripts", {"per_page": 100}).get("result", [])
    
    def get_workers_tail(self, account_id: str, script_name: str) -> Optional[Dict[str, Any]]:
        """Get Workers tail (logs) - requires workers:tail permission."""
        return self._request("GET", f"accounts/{account_id}/workers/scripts/{script_name}/tail")
    
    # --- High-level: Deploy Status for Known Repos ---
    
    def get_deploy_status_for_repo(self, repo_name: str) -> Dict[str, Any]:
        """Get deploy status for a known repo (portfolio, vishwakarma, sampada-frontend)."""
        # Map repo names to Cloudflare project patterns
        project_map = {
            "portfolio": "portfolio",
            "vishwakarma": "vishwakarma", 
            "sampada": "sampada-frontend",
        }
        
        project_name = project_map.get(repo_name)
        if not project_name:
            return {"error": f"No Cloudflare project mapping for repo: {repo_name}"}
        
        # Try to find the right account
        accounts = self.list_accounts()
        for account in accounts:
            account_id = account.get("id")
            if not account_id:
                continue
            
            project = self.get_pages_project(account_id, project_name)
            if project:
                deployments = self.list_pages_deployments(account_id, project_name, limit=5)
                latest = deployments[0] if deployments else None
                
                return {
                    "repo": repo_name,
                    "project": project,
                    "latest_deployment": latest,
                    "recent_deployments": deployments,
                    "account_id": account_id
                }
        
        return {"repo": repo_name, "error": "Project not found in any accessible account"}
    
    def get_all_known_deploy_statuses(self) -> Dict[str, Any]:
        """Get deploy status for all known repos."""
        repos = ["portfolio", "vishwakarma", "sampada"]
        return {repo: self.get_deploy_status_for_repo(repo) for repo in repos}


def log_cf_query(query_type: str, params: Dict = None) -> None:
    """Log Cloudflare API queries to events."""
    try:
        conn = db.open_db()
        db.log_event(conn, "cloudflare_query", json.dumps({
            "type": query_type,
            "params": params or {},
            "ts": time.time()
        }))
    except Exception:
        pass


# --- Integration with Knowledge/Researcher ---

def get_cloudflare_deploy_context() -> Dict[str, Any]:
    """Get deploy status context for knowledge/researcher integration."""
    try:
        client = CloudflareReadOnlyClient()
        statuses = client.get_all_known_deploy_statuses()
        
        log_cf_query("deploy_status_all", {"repos": list(statuses.keys())})
        
        return {
            "source": "cloudflare",
            "trusted": True,  # Read-only API, no private data exposure
            "deploy_statuses": statuses,
            "queried_at": time.time()
        }
    except Exception as e:
        return {
            "source": "cloudflare",
            "trusted": True,
            "error": str(e),
            "deploy_statuses": {}
        }


def format_cf_context_for_panel(cf_context: Dict) -> List[str]:
    """Format Cloudflare deploy status for needs-you panel."""
    lines = []
    statuses = cf_context.get("deploy_statuses", {})
    
    for repo, status in statuses.items():
        if "error" in status:
            lines.append(f"deploy  {repo} — {status['error']}")
            continue
        
        latest = status.get("latest_deployment")
        if latest:
            deploy_url = latest.get("url", "")
            status_text = latest.get("status", "unknown")
            created = latest.get("created_on", "")
            short_url = deploy_url.split("//")[-1][:50] if deploy_url else ""
            lines.append(f"deployed {repo} — {status_text} — {short_url}")
        else:
            lines.append(f"awaiting deploy {repo} — no deployments found")
    
    return lines


# --- Token Validation ---

def validate_cf_token(token: Optional[str] = None) -> Dict[str, Any]:
    """Validate that the Cloudflare token has required read permissions."""
    try:
        client = CloudflareReadOnlyClient(token)
        accounts = client.list_accounts()
        
        if not accounts:
            return {"valid": False, "error": "No accounts accessible"}
        
        # Check Pages access
        pages_ok = False
        for account in accounts:
            try:
                projects = client.list_pages_projects(account["id"])
                if projects is not None:
                    pages_ok = True
                    break
            except Exception:
                continue
        
        return {
            "valid": True,
            "accounts": len(accounts),
            "pages_access": pages_ok,
            "account_names": [a.get("name") for a in accounts]
        }
    except Exception as e:
        return {"valid": False, "error": str(e)}