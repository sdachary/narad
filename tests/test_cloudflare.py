"""R3 Cloudflare Read-only tests: client structure, deploy status, token validation,
panel formatting, query logging."""
import json
import tempfile
import time
from pathlib import Path
from unittest.mock import patch, MagicMock

import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import daemon.config as cfg
import daemon.cloudflare as cf
import daemon.db as db


def test_client_requires_token():
    """CloudflareReadOnlyClient requires a token."""
    with patch.dict('os.environ', {}, clear=True):
        try:
            cf.CloudflareReadOnlyClient()
            assert False, "Should have raised ValueError"
        except ValueError as e:
            assert "CLOUDFLARE_READ_TOKEN required" in str(e)


def test_client_init_with_token():
    """Client initializes with provided token."""
    client = cf.CloudflareReadOnlyClient(token="test-token")
    assert client.token == "test-token"
    assert "Authorization" in client.session_headers


def test_validate_cf_token_structure():
    """validate_cf_token returns expected structure."""
    with patch('daemon.cloudflare.CloudflareReadOnlyClient') as mock_client_class:
        mock_client = MagicMock()
        mock_client.list_accounts.return_value = [{"id": "acc1", "name": "test-account"}]
        mock_client.list_pages_projects.return_value = [{"name": "portfolio"}]
        mock_client_class.return_value = mock_client
        
        result = cf.validate_cf_token("test-token")
        
        assert result["valid"] is True
        assert result["accounts"] == 1
        assert result["pages_access"] is True
        assert "test-account" in result["account_names"]


def test_validate_cf_token_invalid():
    """validate_cf_token handles errors."""
    with patch('daemon.cloudflare.CloudflareReadOnlyClient') as mock_client_class:
        mock_client = MagicMock()
        mock_client.list_accounts.side_effect = Exception("API Error")
        mock_client_class.return_value = mock_client
        
        result = cf.validate_cf_token("bad-token")
        
        assert result["valid"] is False
        assert "error" in result


def test_get_deploy_status_for_repo():
    """get_deploy_status_for_repo returns structured status."""
    client = cf.CloudflareReadOnlyClient(token="test")
    
    with patch.object(client, 'list_accounts', return_value=[{"id": "acc1", "name": "test"}]):
        with patch.object(client, 'get_pages_project', return_value={
            "name": "portfolio",
            "production_branch": "main"
        }):
            with patch.object(client, 'list_pages_deployments', return_value=[
                {
                    "id": "deploy1",
                    "url": "https://portfolio.example.com",
                    "status": "success",
                    "created_on": "2026-11-15T10:00:00Z"
                }
            ]):
                status = client.get_deploy_status_for_repo("portfolio")
                
                assert status["repo"] == "portfolio"
                assert "latest_deployment" in status
                assert status["latest_deployment"]["status"] == "success"
                assert status["project"]["name"] == "portfolio"


def test_get_deploy_status_unknown_repo():
    """get_deploy_status_for_repo handles unknown repos."""
    client = cf.CloudflareReadOnlyClient(token="test")
    status = client.get_deploy_status_for_repo("unknown-repo")
    
    assert "error" in status
    assert "No Cloudflare project mapping" in status["error"]


def test_format_cf_context_for_panel():
    """format_cf_context_for_panel returns panel-ready lines."""
    cf_context = {
        "deploy_statuses": {
            "portfolio": {
                "latest_deployment": {
                    "url": "https://portfolio.example.com",
                    "status": "success",
                    "created_on": "2026-11-15T10:00:00Z"
                }
            },
            "vishwakarma": {
                "error": "Project not found"
            }
        }
    }
    
    lines = cf.format_cf_context_for_panel(cf_context)
    
    assert len(lines) == 2
    assert "deployed portfolio" in lines[0]
    assert "success" in lines[0]
    assert "portfolio.example.com" in lines[0]
    assert "deploy  vishwakarma" in lines[1]
    assert "Project not found" in lines[1]


def test_log_cf_query():
    """log_cf_query writes to events."""
    with tempfile.TemporaryDirectory() as d:
        import daemon.config as cfg_mod
        cfg_mod.MEMORY_DIR = Path(d)
        cfg_mod.DB_PATH = str(Path(d) / "test.db")
        
        conn = db.open_db()
        conn.executescript("CREATE TABLE IF NOT EXISTS events(ts REAL, kind TEXT, text TEXT);")
        
        cf.log_cf_query("deploy_status", {"repo": "portfolio"})
        
        row = conn.execute("SELECT kind, text FROM events WHERE kind='cloudflare_query'").fetchone()
        assert row is not None
        data = json.loads(row["text"])
        assert data["type"] == "deploy_status"
        assert data["params"]["repo"] == "portfolio"


def test_get_cloudflare_deploy_context():
    """get_cloudflare_deploy_context returns context with trusted flag."""
    with patch('daemon.cloudflare.CloudflareReadOnlyClient') as mock_client_class:
        mock_client = MagicMock()
        mock_client.list_accounts.return_value = [{"id": "acc1"}]
        mock_client.get_pages_project.return_value = {"name": "portfolio"}
        mock_client.list_pages_deployments.return_value = []
        mock_client_class.return_value = mock_client
        
        context = cf.get_cloudflare_deploy_context()
        
        assert context["source"] == "cloudflare"
        assert context["trusted"] is True
        assert "deploy_statuses" in context


if __name__ == "__main__":
    import time
    from pathlib import Path
    
    for fn in [test_client_requires_token, test_client_init_with_token,
               test_validate_cf_token_structure, test_validate_cf_token_invalid,
               test_get_deploy_status_for_repo, test_get_deploy_status_unknown_repo,
               test_format_cf_context_for_panel, test_log_cf_query,
               test_get_cloudflare_deploy_context]:
        fn()
        print(f"{fn.__name__}: pass")
    print("R3 Cloudflare Read-only: all pass")