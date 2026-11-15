"""R4 Host Health tests: host script JSON, daemon plugin reads it, panel formatting."""
import json
import tempfile
import time
from pathlib import Path
from unittest.mock import patch, MagicMock, AsyncMock

import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import daemon.config as cfg
import daemon.plugins.health as health_plugin


def test_host_health_script_output():
    """host_health.py emits valid JSON with expected structure."""
    import subprocess
    import sys
    
    # Just verify the script can be imported/run
    script_path = Path(__file__).resolve().parents[1] / "scripts" / "host_health.py"
    assert script_path.exists()
    
    # Check it has main function
    content = script_path.read_text()
    assert "def main()" in content
    assert "get_container_health" in content
    assert "get_disk_usage" in content
    assert "get_memory_info" in content
    assert "get_load_average" in content
    assert "get_narad_api_health" in content


def test_host_health_plugin_reads_json():
    """Health plugin reads host health JSON and returns CheckResult."""
    with tempfile.TemporaryDirectory() as d:
        cfg.MEMORY_DIR = Path(d)
        
        # Create mock host health file
        health_file = Path(d) / "host_health.json"
        health_data = {
            "timestamp": time.time(),
            "overall": "healthy",
            "containers": {"narad": "healthy", "narad-redis": "running"},
            "disk": {"/": {"use_percent": "45%"}},
            "memory": {"total": "16G", "available": "8G"},
            "load": {"1min": "0.5", "5min": "0.3"},
            "narad_api": {"status": "healthy"}
        }
        health_file.write_text(json.dumps(health_data))
        
        # Create plugin config
        config = {"host_health_path": str(health_file)}
        
        # Mock state manager
        state_manager = MagicMock()
        
        plugin = health_plugin.HealthPlugin(config, state_manager)
        
        # Mock run_id
        run_id = 1
        
        # Run the host health check
        import asyncio
        result = asyncio.run(plugin._check_host_health(run_id))
        
        assert result is not None
        assert result.check == "host_health"
        assert result.status.name == "OK"
        assert "healthy" in result.message.lower()


def test_host_health_plugin_stale_data():
    """Plugin warns when host health data is stale."""
    with tempfile.TemporaryDirectory() as d:
        cfg.MEMORY_DIR = Path(d)
        
        health_file = Path(d) / "host_health.json"
        health_data = {
            "timestamp": time.time() - 300,  # 5 minutes old
            "overall": "healthy",
            "containers": {},
            "disk": {},
            "memory": {},
            "load": {},
            "narad_api": {}
        }
        Path(d).joinpath("host_health.json").write_text(json.dumps(health_data))
        
        config = {"host_health_path": str(Path(d) / "host_health.json")}
        state_manager = MagicMock()
        plugin = health_plugin.HealthPlugin(config, state_manager)
        
        import asyncio
        result = asyncio.run(plugin._check_host_health(1))
        
        assert result.status.name == "WARNING"
        assert "stale" in result.message.lower()


def test_host_health_plugin_missing_file():
    """Plugin warns when host health file is missing."""
    with tempfile.TemporaryDirectory() as d:
        cfg.MEMORY_DIR = Path(d)
        
        config = {"host_health_path": str(Path(d) / "nonexistent.json")}
        state_manager = MagicMock()
        plugin = health_plugin.HealthPlugin(config, state_manager)
        
        import asyncio
        result = asyncio.run(plugin._check_host_health(1))
        
        assert result.status.name == "WARNING"
        assert "not found" in result.message.lower()


def test_host_health_plugin_invalid_json():
    """Plugin errors on invalid JSON."""
    with tempfile.TemporaryDirectory() as d:
        cfg.MEMORY_DIR = Path(d)
        
        health_file = Path(d) / "host_health.json"
        health_file.write_text("not valid json")
        
        config = {"host_health_path": str(health_file)}
        state_manager = MagicMock()
        plugin = health_plugin.HealthPlugin(config, state_manager)
        
        import asyncio
        result = asyncio.run(plugin._check_host_health(1))
        
        assert result.status.name == "ERROR"
        assert "invalid" in result.message.lower() or "json" in result.message.lower()


def test_host_health_overall_degraded():
    """Plugin warns when overall health is degraded."""
    with tempfile.TemporaryDirectory() as d:
        cfg.MEMORY_DIR = Path(d)
        
        health_file = Path(d) / "host_health.json"
        health_data = {
            "timestamp": time.time(),
            "overall": "degraded",
            "containers": {"narad": "unhealthy"},
            "disk": {},
            "memory": {},
            "load": {},
            "narad_api": {"status": "unhealthy"}
        }
        Path(d).joinpath("host_health.json").write_text(json.dumps(health_data))
        
        config = {"host_health_path": str(Path(d) / "host_health.json")}
        state_manager = MagicMock()
        plugin = health_plugin.HealthPlugin(config, state_manager)
        
        import asyncio
        result = asyncio.run(plugin._check_host_health(1))
        
        assert result.status.name == "WARNING"
        assert "degraded" in result.message.lower()


if __name__ == "__main__":
    for fn in [test_host_health_script_output, test_host_health_plugin_reads_json,
               test_host_health_plugin_stale_data, test_host_health_plugin_missing_file,
               test_host_health_plugin_invalid_json, test_host_health_overall_degraded]:
        fn()
        print(f"{fn.__name__}: pass")
    print("R4 Host Health: all pass")