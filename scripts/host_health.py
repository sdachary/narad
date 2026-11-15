#!/usr/bin/env python3
"""oradev health script - emits JSON health status for narad daemon to poll.
Run on host (oradev) via cron or systemd timer. No docker.sock access needed."""
import json
import subprocess
import sys
import time
from pathlib import Path
from typing import Dict, Any, List


def run_cmd(cmd: List[str], timeout: int = 5) -> Dict[str, Any]:
    """Run a command and return structured result."""
    try:
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return {
            "ok": result.returncode == 0,
            "stdout": result.stdout.strip(),
            "stderr": result.stderr.strip(),
            "returncode": result.returncode
        }
    except subprocess.TimeoutExpired:
        return {"ok": False, "error": "timeout"}
    except Exception as e:
        return {"ok": False, "error": str(e)}


def get_container_health() -> Dict[str, Any]:
    """Get health status of narad containers."""
    containers = ["narad", "narad-redis", "narad-cloudflared", "pihole", "unbound"]
    results = {}
    
    for name in containers:
        result = run_cmd(["docker", "inspect", "--format", "{{.State.Health.Status}}", name])
        if result["ok"]:
            results[name] = result["stdout"]
        else:
            # Fallback to basic status
            result = run_cmd(["docker", "inspect", "--format", "{{.State.Status}}", name])
            results[name] = result["stdout"] if result["ok"] else "unknown"
    
    return results


def get_disk_usage() -> Dict[str, Any]:
    """Get disk usage for key paths."""
    paths = ["/", "/opt/narad", "/var/lib/docker"]
    results = {}
    
    for path in paths:
        result = run_cmd(["df", "-h", path])
        if result["ok"]:
            lines = result["stdout"].split("\n")
            if len(lines) >= 2:
                parts = lines[1].split()
                if len(parts) >= 5:
                    results[path] = {
                        "size": parts[1],
                        "used": parts[2],
                        "available": parts[3],
                        "use_percent": parts[4]
                    }
    
    return results


def get_memory_info() -> Dict[str, Any]:
    """Get memory info."""
    result = run_cmd(["free", "-h"])
    if result["ok"]:
        lines = result["stdout"].split("\n")
        mem_line = next((l for l in lines if l.startswith("Mem:")), None)
        if mem_line:
            parts = mem_line.split()
            return {
                "total": parts[1],
                "used": parts[2],
                "free": parts[3],
                "available": parts[6] if len(parts) > 6 else parts[3]
            }
    return {}


def get_load_average() -> Dict[str, Any]:
    """Get load average."""
    try:
        with open("/proc/loadavg", "r") as f:
            load = f.read().strip().split()[:3]
            return {"1min": load[0], "5min": load[1], "15min": load[2]}
    except Exception:
        return {}


def get_narad_api_health() -> Dict[str, Any]:
    """Check narad's internal health endpoint."""
    import urllib.request
    try:
        req = urllib.request.Request("http://127.0.0.1:8082/health", method="GET")
        with urllib.request.urlopen(req, timeout=3) as resp:
            return json.loads(resp.read().decode())
    except Exception as e:
        return {"ok": False, "error": str(e)}


def main() -> int:
    """Main health check - emits JSON to stdout."""
    timestamp = time.time()
    
    health = {
        "timestamp": timestamp,
        "hostname": "oradev",
        "containers": get_container_health(),
        "disk": get_disk_usage(),
        "memory": get_memory_info(),
        "load": get_load_average(),
        "narad_api": get_narad_api_health(),
    }
    
    # Overall health determination
    narad_ok = health["narad_api"].get("status") == "healthy"
    containers_ok = all(
        s in ("healthy", "running") 
        for s in health["containers"].values()
    )
    
    health["overall"] = "healthy" if (narad_ok and containers_ok) else "degraded"
    
    # Write to file (atomic write)
    output_path = Path("/opt/narad/health/host_health.json")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    
    tmp_path = output_path.with_suffix(".tmp")
    tmp_path.write_text(json.dumps(health, indent=2))
    tmp_path.rename(output_path)
    
    # Also print to stdout for systemd journal
    print(json.dumps(health, indent=2))
    
    return 0 if health["overall"] == "healthy" else 1


if __name__ == "__main__":
    sys.exit(main())