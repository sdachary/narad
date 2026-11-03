"""Self-check for the host health poller (daemon/health.py). Run: python3 test_health.py
No host access: temp files only, no network, no subprocess, no docker."""
import json
import os
import tempfile
import time

import daemon.health as health

SNAPSHOT = {
    "ts": 1762000000,
    "host": "oradev",
    "containers": {"running": 2, "total": 3, "available": True},
    "memory": {"total_mb": 977, "available_mb": 485, "used_pct": 50.3},
    "disk": {"total_mb": 45129, "available_mb": 33420, "used_pct": 25.9},
    "load": {"1m": 8.66, "5m": 10.17, "15m": 9.18},
}

def test_health_json_schema():
    with tempfile.NamedTemporaryFile('w', delete=False) as f:
        json.dump(SNAPSHOT, f)
        f.close()
        data = health.read_health(f.name)
        assert data == SNAPSHOT
        assert set(data.keys()) == {"ts", "host", "containers", "memory", "disk", "load"}
        assert set(data["containers"].keys()) == {"running", "total", "available"}
        assert isinstance(data["containers"]["running"], int)
        assert isinstance(data["containers"]["total"], int)
        assert isinstance(data["containers"]["available"], bool)
        assert set(data["memory"].keys()) == {"total_mb", "available_mb", "used_pct"}
        assert set(data["disk"].keys()) == {"total_mb", "available_mb", "used_pct"}
        assert set(data["load"].keys()) == {"1m", "5m", "15m"}
        os.unlink(f.name)

def test_read_health_edge_cases():
    with tempfile.TemporaryDirectory() as tmpdir:
        # Non-existent file
        assert health.read_health(os.path.join(tmpdir, "nonexistent")) is None
        
        # Malformed JSON
        with tempfile.NamedTemporaryFile('w', delete=False) as f:
            f.write('{not json')
            f.close()
            assert health.read_health(f.name) is None
            os.unlink(f.name)
        
        # JSON array
        with tempfile.NamedTemporaryFile('w', delete=False) as f:
            json.dump([1, 2, 3], f)
            f.close()
            assert health.read_health(f.name) is None
            os.unlink(f.name)
        
        # JSON string
        with tempfile.NamedTemporaryFile('w', delete=False) as f:
            json.dump("hello", f)
            f.close()
            assert health.read_health(f.name) is None
            os.unlink(f.name)
        
        # Directory instead of file
        assert health.read_health(tmpdir) is None

def test_poll_health_freshness():
    now = time.time()
    
    # Missing file
    result = health.poll_health("nonexistent")
    assert result == {"ok": False, "stale": False, "data": None, "age_s": None, "reason": "no snapshot"}
    
    # Fresh snapshot
    with tempfile.NamedTemporaryFile('w', delete=False) as f:
        json.dump({"ts": now}, f)
        f.close()
        result = health.poll_health(f.name)
        assert result["ok"] is True
        assert result["stale"] is False
        assert result["data"] == {"ts": now}
        assert 0 <= result["age_s"] < 60
        assert result["reason"] == "ok"
        os.unlink(f.name)
    
    # Stale snapshot
    with tempfile.NamedTemporaryFile('w', delete=False) as f:
        json.dump({"ts": now - 3600}, f)
        f.close()
        result = health.poll_health(f.name)
        assert result["ok"] is False
        assert result["stale"] is True
        assert result["data"] == {"ts": now - 3600}
        assert result["age_s"] > 3000
        assert result["reason"] == "stale"
        os.unlink(f.name)
    
    # Snapshot with no ts key
    with tempfile.NamedTemporaryFile('w', delete=False) as f:
        json.dump({}, f)
        f.close()
        result = health.poll_health(f.name)
        assert result["ok"] is False
        assert result["stale"] is True
        os.unlink(f.name)
    
    # max_age_s is honoured
    with tempfile.NamedTemporaryFile('w', delete=False) as f:
        json.dump({"ts": now - 60}, f)
        f.close()
        result = health.poll_health(f.name, max_age_s=30.0)
        assert result["ok"] is False
        assert result["stale"] is True
        result = health.poll_health(f.name, max_age_s=600.0)
        assert result["ok"] is True
        assert result["stale"] is False
        os.unlink(f.name)

test_health_json_schema()
test_read_health_edge_cases()
test_poll_health_freshness()
print("test_health: all assertions passed")
