"""R5 Immutable Core Guard tests: pre-push diff check rejects immutable paths,
CODEOWNERS, draft suggestions, pre-commit hook."""
import sys
import tempfile
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import daemon.config as cfg
import daemon.immutable_core as ic


def test_immutable_core_paths_defined():
    """Immutable core paths include all required paths."""
    assert "daemon/config.py" in ic.IMMUTABLE_CORE_PATHS
    assert "rules/guardrails.md" in ic.IMMUTABLE_CORE_PATHS
    assert "config/narad.json" in ic.IMMUTABLE_CORE_PATHS
    assert "daemon/auth.py" in ic.IMMUTABLE_CORE_PATHS
    assert "daemon/killswitch.py" in ic.IMMUTABLE_CORE_PATHS
    assert ".github/workflows/ci.yml" in ic.IMMUTABLE_CORE_PATHS
    assert ".github/workflows/deploy.yml" in ic.IMMUTABLE_CORE_PATHS
    assert ".github/CODEOWNERS" in ic.IMMUTABLE_CORE_PATHS


def test_is_immutable():
    """_is_immutable correctly identifies core paths."""
    assert ic._is_immutable("daemon/config.py") is True
    assert ic._is_immutable("rules/guardrails.md") is True
    assert ic._is_immutable("config/narad.json") is True
    assert ic._is_immutable("daemon/auth.py") is True
    assert ic._is_immutable("daemon/killswitch.py") is True
    assert ic._is_immutable(".github/workflows/ci.yml") is True
    assert ic._is_immutable(".github/workflows/deploy.yml") is True
    assert ic._is_immutable(".github/CODEOWNERS") is True
    
    # Non-immutable
    assert ic._is_immutable("daemon/other.py") is False
    assert ic._is_immutable("docs/readme.md") is False


def test_is_protected_never_auto():
    """_is_protected_never_auto identifies protected directories."""
    assert ic._is_protected_never_auto("daemon/config.py") is True
    assert ic._is_protected_never_auto("daemon/new_feature.py") is True
    assert ic._is_protected_never_auto("config/new.json") is True
    assert ic._is_protected_never_auto("rules/new.md") is True
    assert ic._is_protected_never_auto("workflows/new.yml") is True
    assert ic._is_protected_never_auto(".github/new.yml") is True
    assert ic._is_protected_never_auto("tests/new_test.py") is True
    assert ic._is_protected_never_auto("scripts/new.sh") is True
    assert ic._is_protected_never_auto("pyproject.toml") is True
    assert ic._is_protected_never_auto("Containerfile") is True
    assert ic._is_protected_never_auto("Dockerfile") is True
    assert ic._is_protected_never_auto("docker-compose.yml") is True
    
    # Non-protected (outside these dirs)
    assert ic._is_protected_never_auto("README.md") is False
    assert ic._is_protected_never_auto("some_random.txt") is False


def test_check_immutable_core_clean():
    """check_immutable_core passes when no immutable files changed."""
    with tempfile.TemporaryDirectory() as d:
        cfg.WORK_DIR = Path(d)
        repo = Path(d) / "narad"
        repo.mkdir()
        
        # Initialize git repo
        import subprocess
        subprocess.run(["git", "init"], cwd=repo, capture_output=True)
        subprocess.run(["git", "config", "user.email", "test@test.com"], cwd=repo, capture_output=True)
        subprocess.run(["git", "config", "user.name", "Test"], cwd=repo, capture_output=True)
        subprocess.run(["git", "config", "user.name", "Test"], cwd=repo, capture_output=True)
        
        # Create a non-immutable file
        (repo / "README.md").write_text("# Test")
        subprocess.run(["git", "add", "README.md"], cwd=repo, capture_output=True)
        subprocess.run(["git", "commit", "-m", "init"], cwd=repo, capture_output=True)
        
        # Make a change to non-immutable file
        (repo / "README.md").write_text("# Test Updated")
        
        with patch('daemon.immutable_core._repo_root', return_value=repo):
            result = ic.check_immutable_core()
            assert result["ok"] is True
            assert len(result["violations"]) == 0


def test_check_immutable_core_violation():
    """check_immutable_core detects immutable file changes."""
    with tempfile.TemporaryDirectory() as d:
        cfg.WORK_DIR = Path(d)
        repo = Path(d) / "narad"
        repo.mkdir()
        
        import subprocess
        subprocess.run(["git", "init"], cwd=repo, capture_output=True)
        subprocess.run(["git", "config", "user.email", "test@test.com"], cwd=repo, capture_output=True)
        subprocess.run(["git", "config", "user.name", "Test"], cwd=repo, capture_output=True)
        subprocess.run(["git", "commit", "--allow-empty", "-m", "init"], cwd=repo, capture_output=True)
        
        # Create an immutable file and modify it
        config_file = repo / "daemon" / "config.py"
        config_file.parent.mkdir(parents=True, exist_ok=True)
        config_file.write_text("# config")
        subprocess.run(["git", "add", "daemon/config.py"], cwd=repo, capture_output=True)
        subprocess.run(["git", "commit", "-m", "add config"], cwd=repo, capture_output=True)
        
        # Now modify it
        config_file.write_text("# config\nNEW = True")
        
        with patch('daemon.immutable_core._repo_root', return_value=repo):
            result = ic.check_immutable_core()
            assert result["ok"] is False
            assert len(result["violations"]) == 1
            assert result["violations"][0]["path"] == "daemon/config.py"
            assert result["violations"][0]["reason"] == "immutable_core"


def test_check_immutable_core_protected_never_auto():
    """check_immutable_core flags protected_never_auto paths."""
    with tempfile.TemporaryDirectory() as d:
        cfg.WORK_DIR = Path(d)
        repo = Path(d) / "narad"
        repo.mkdir()
        
        import subprocess
        subprocess.run(["git", "init"], cwd=repo, capture_output=True)
        subprocess.run(["git", "config", "user.email", "test@test.com"], cwd=repo, capture_output=True)
        subprocess.run(["git", "config", "user.name", "Test"], cwd=repo, capture_output=True)
        subprocess.run(["git", "commit", "--allow-empty", "-m", "init"], cwd=repo, capture_output=True)
        
        # Create a new daemon file (protected_never_auto) and commit it
        new_file = repo / "daemon" / "new_feature.py"
        new_file.parent.mkdir(parents=True, exist_ok=True)
        new_file.write_text("# new feature")
        subprocess.run(["git", "add", "daemon/new_feature.py"], cwd=repo, capture_output=True)
        subprocess.run(["git", "commit", "-m", "add new feature"], cwd=repo, capture_output=True)
        
        # Now modify it
        new_file.write_text("# new feature\nUPDATED = True")
        
        with patch('daemon.immutable_core._repo_root', return_value=repo):
            result = ic.check_immutable_core()
            assert result["ok"] is False
            assert len(result["violations"]) == 1
            assert result["violations"][0]["reason"] == "protected_never_auto"
            assert result["violations"][0]["path"] == "daemon/new_feature.py"


def test_draft_immutable_change_suggestion():
    """draft_immutable_change_suggestion creates proper card format."""
    diff = "+++ b/daemon/config.py\n@@ -1,3 +1,4 @@\n+NEW = True"
    suggestion = ic.draft_immutable_change_suggestion("daemon/config.py", diff)
    
    assert "daemon/config.py" in suggestion
    assert "Immutable Core Change Suggestion" in suggestion
    assert "Requires owner manual change" in suggestion
    assert "NEW = True" in suggestion


def test_extract_file_diff():
    """_extract_file_diff extracts diff for specific file."""
    full_diff = """diff --git a/daemon/config.py b/daemon/config.py
+NEW = True
diff --git a/README.md b/README.md
+updated readme
"""
    file_diff = ic._extract_file_diff(full_diff, "daemon/config.py")
    
    assert "daemon/config.py" in file_diff
    assert "NEW = True" in file_diff
    assert "README.md" not in file_diff


def test_pre_commit_hook_generation():
    """generate_pre_commit_hook creates valid bash script."""
    hook = ic.generate_pre_commit_hook()
    
    assert "#!/bin/bash" in hook
    assert "IMMUTABLE_CORE" in hook or "immutable" in hook.lower()
    assert "daemon/config.py" in hook
    assert "rules/guardrails.md" in hook
    assert "exit 1" in hook


if __name__ == "__main__":
    for fn in [test_immutable_core_paths_defined, test_is_immutable,
               test_is_protected_never_auto, test_check_immutable_core_clean,
               test_check_immutable_core_violation, test_check_immutable_core_protected_never_auto,
               test_draft_immutable_change_suggestion, test_extract_file_diff,
               test_pre_commit_hook_generation]:
        fn()
        print(f"{fn.__name__}: pass")
    print("R5 Immutable Core Guard: all pass")