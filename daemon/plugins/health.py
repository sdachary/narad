"""
Custom Health Endpoint Monitoring Plugin for Narad.
Monitors HTTP/HTTPS health endpoints AND host health (from host script).
"""
import asyncio
import json
import os
import ssl
import time
from pathlib import Path
from typing import Any

import httpx

from .base import BasePlugin, CheckResult, CheckStatus, RunContext


class HealthPlugin(BasePlugin):
    """Custom health endpoint monitoring."""
    
    name = "health"
    version = "1.0.0"
    poll_interval = 30
    
    def __init__(self, config: dict[str, Any], state_manager):
        super().__init__(config, state_manager)
        self.endpoints = config.get("endpoints", [])
        self.poll_interval = config.get("poll_interval", 30)
        self.timeout = config.get("timeout", 10)
        self.host_health_path = Path(config.get("host_health_path", "/opt/narad/data/health.json"))
        self.gatus_url = config.get("gatus_status_url") or os.environ.get("GATUS_STATUS_URL", "")
        self._client: httpx.AsyncClient | None = None
    
    async def _get_client(self) -> httpx.AsyncClient:
        if self._client is None:
            # Create client with custom SSL context for self-signed certs
            ssl_context = ssl.create_default_context()
            ssl_context.check_hostname = False
            ssl_context.verify_mode = ssl.CERT_NONE
            
            self._client = httpx.AsyncClient(
                timeout=self.timeout,
                verify=False,  # For self-signed certs
                follow_redirects=True,
            )
        return self._client
    
    async def check(self, context: RunContext) -> list[CheckResult]:
        """Check all configured health endpoints AND host health."""
        results = []
        
        # Host health check (from host script JSON)
        host_result = await self._check_host_health(context.run_id)
        if host_result:
            results.append(host_result)
        
        # Dynamic endpoint source: Gatus status API (single source of truth while
        # Gatus is active). When Gatus is retired, drop gatus_status_url and list
        # endpoints under config.endpoints below.
        if self.gatus_url:
            results.extend(await self._check_gatus(context.run_id))
            return results

        # Static endpoint checks (fallback / post-Gatus)
        if not self.endpoints:
            results.append(CheckResult(
                plugin=self.name,
                check="config",
                status=CheckStatus.WARNING,
                message="No health endpoints configured",
                run_id=context.run_id,
            ))
        else:
            client = await self._get_client()
            
            # Check endpoints concurrently
            tasks = [
                self._check_endpoint(client, endpoint, context.run_id)
                for endpoint in self.endpoints
            ]
            
            endpoint_results = await asyncio.gather(*tasks, return_exceptions=True)
            
            for i, result in enumerate(endpoint_results):
                if isinstance(result, Exception):
                    endpoint = self.endpoints[i]
                    name = endpoint.get("name", f"endpoint-{i}")
                    results.append(CheckResult(
                        plugin=self.name,
                        check=f"health:{name}",
                        status=CheckStatus.ERROR,
                        message=f"Health check failed: {result!s}",
                        details={"endpoint": name, "error": str(result)},
                        run_id=context.run_id,
                    ))
                elif result:
                    results.extend(result)
        
        return results
    
    async def _check_gatus(self, run_id: int) -> list[CheckResult]:
        """Mirror Gatus endpoint statuses dynamically; add/remove in Gatus syncs automatically."""
        client = await self._get_client()
        try:
            resp = await client.get(self.gatus_url)
            resp.raise_for_status()
            groups = resp.json()
        except Exception as exc:
            return [CheckResult(
                plugin=self.name,
                check="gatus-sync",
                status=CheckStatus.ERROR,
                message=f"Gatus status sync failed: {exc!s}",
                details={"source": "gatus", "url": self.gatus_url},
                run_id=run_id,
            )]

        results = []
        for group in groups:
            name = group.get("name") or group.get("key") or "endpoint"
            latest = (group.get("results") or [None])[0]
            if not latest:
                continue
            ok = bool(latest.get("success"))
            failed = [c.get("condition") for c in (latest.get("conditionResults") or []) if not c.get("success")]
            duration_ms = round((latest.get("duration") or 0) / 1_000_000, 1)
            status = CheckStatus.OK if ok else CheckStatus.ERROR
            results.append(CheckResult(
                plugin=self.name,
                check=f"health:{name}",
                status=status,
                message=f"{name} {'OK' if ok else 'failing'}" + (f" ({', '.join(failed)})" if failed else ""),
                details={
                    "endpoint": name,
                    "source": "gatus",
                    "status_code": latest.get("status"),
                    "response_time_ms": duration_ms,
                    "conditions_failed": failed,
                    "timestamp": latest.get("timestamp"),
                },
                run_id=run_id,
            ))
        return results

    async def _check_endpoint(self, client: httpx.AsyncClient, endpoint: dict, run_id: int) -> list[CheckResult]:
        """Check a single health endpoint."""
        name = endpoint.get("name", "unknown")
        url = endpoint.get("url")
        expected_status = endpoint.get("expected_status", 200)
        expected_json = endpoint.get("expected_json")  # Optional JSON path checks
        headers = endpoint.get("headers", {})
        method = endpoint.get("method", "GET")
        
        if not url:
            return [CheckResult(
                plugin=self.name,
                check=f"health:{name}",
                status=CheckStatus.ERROR,
                message=f"Health endpoint {name} missing URL",
                run_id=run_id,
            )]
        
        try:
            # Prepare request
            request_kwargs = {
                "url": url,
                "headers": headers,
                "timeout": self.timeout,
            }
            
            # Add authentication if configured
            auth = endpoint.get("auth")
            if auth:
                if auth.get("type") == "basic":
                    request_kwargs["auth"] = (auth.get("username"), auth.get("password"))
                elif auth.get("type") == "bearer":
                    if "headers" not in request_kwargs:
                        request_kwargs["headers"] = {}
                    request_kwargs["headers"]["Authorization"] = f"Bearer {auth.get('token')}"
            
            # Make request
            if method.upper() == "GET":
                resp = await client.get(**request_kwargs)
            elif method.upper() == "POST":
                body = endpoint.get("body")
                resp = await client.post(json=body, **request_kwargs)
            else:
                resp = await client.request(method, **request_kwargs)
            
            results = []
            
            # Check status code
            if resp.status_code != expected_status:
                results.append(CheckResult(
                    plugin=self.name,
                    check=f"health:{name}",
                    status=CheckStatus.ERROR,
                    message=f"Health endpoint {name} returned {resp.status_code}, expected {expected_status}",
                    details={
                        "endpoint": name,
                        "url": url,
                        "expected_status": expected_status,
                        "actual_status": resp.status_code,
                        "response_time_ms": resp.elapsed.total_seconds() * 1000 if resp.elapsed else None,
                    },
                    run_id=run_id,
                ))
                return results
            
            # Check response time
            response_time = resp.elapsed.total_seconds() * 1000 if resp.elapsed else 0
            if response_time > 5000:  # 5 seconds
                return [CheckResult(
                    plugin=self.name,
                    check=f"health:{name}",
                    status=CheckStatus.WARNING,
                    message=f"Health endpoint {name} slow: {response_time:.0f}ms",
                    details={
                        "endpoint": name,
                        "response_time_ms": round(response_time, 2),
                        "threshold_ms": 5000,
                    },
                    run_id=run_id,
                )]
            
            # Check JSON response if expected
            expected_json = self.endpoints[0].get("expected_json") if self.endpoints else None
            if expected_json:
                try:
                    resp.json()
                    # Simple JSON path check - could be extended
                    # For now, just verify it's valid JSON
                except Exception:
                    return [CheckResult(
                        plugin=self.name,
                        check=f"health:{name}",
                        status=CheckStatus.ERROR,
                        message=f"Health endpoint {name} returned invalid JSON",
                        run_id=run_id,
                    )]
            
            # Success
            return [CheckResult(
                plugin=self.name,
                check=f"health:{name}",
                status=CheckStatus.OK,
                message=f"Health endpoint {name} OK ({response_time:.0f}ms)",
                details={
                    "endpoint": name,
                    "url": url,
                    "status_code": resp.status_code,
                    "response_time_ms": round(response_time, 2),
                },
                run_id=run_id,
            )]
        
        except httpx.TimeoutException:
            return [CheckResult(
                plugin=self.name,
                check=f"health:{name}",
                status=CheckStatus.ERROR,
                message=f"Health endpoint {name} timeout ({self.timeout}s)",
                details={"endpoint": name, "url": url, "timeout": self.timeout},
                run_id=run_id,
            )]
        except httpx.ConnectError:
            return [CheckResult(
                plugin=self.name,
                check=f"health:{name}",
                status=CheckStatus.ERROR,
                message=f"Health endpoint {name} connection failed",
                details={"endpoint": name, "url": url},
                run_id=run_id,
            )]
        except Exception as e:
            return [CheckResult(
                plugin=self.name,
                check=f"health:{name}",
                status=CheckStatus.ERROR,
                message=f"Health endpoint {name} check failed: {e!s}",
                run_id=run_id,
            )]

    async def _check_host_health(self, run_id: int) -> CheckResult | None:
        """Check host health from the JSON file written by host script."""
        try:
            if not self.host_health_path.exists():
                return CheckResult(
                    plugin=self.name,
                    check="host_health",
                    status=CheckStatus.WARNING,
                    message="Host health file not found",
                    details={"path": str(self.host_health_path)},
                    run_id=run_id,
                )
            
            # Read file in thread pool to avoid blocking
            def read_file():
                with open(self.host_health_path, "r") as f:
                    return f.read()
            
            content = await asyncio.to_thread(read_file)
            
            data = json.loads(content)
            
            # host_health.sh writes {"ts", "containers", "memory", "disk", "load"};
            # accept both ts/timestamp and derive overall when absent.
            overall = data.get("overall")
            timestamp = data.get("ts") or data.get("timestamp") or 0
            age = time.time() - timestamp
            if not overall:
                containers_ok = data.get("containers", {}).get("available", False)
                disk_used = data.get("disk", {}).get("used_pct", 100)
                mem_used = data.get("memory", {}).get("used_pct", 100)
                overall = "healthy" if containers_ok and disk_used < 90 and mem_used < 90 else "degraded"

            
            if age > 400:  # narad-health.timer runs every 5 min
                return CheckResult(
                    plugin=self.name,
                    check="host_health",
                    status=CheckStatus.WARNING,
                    message=f"Host health data stale ({age:.0f}s old)",
                    details={"age_seconds": age, "timestamp": timestamp},
                    run_id=run_id,
                )
            
            if overall == "healthy":
                return CheckResult(
                    plugin=self.name,
                    check="host_health",
                    status=CheckStatus.OK,
                    message=f"Host healthy (data {age:.0f}s old)",
                    details={
                        "containers": data.get("containers", {}),
                        "disk": data.get("disk", {}),
                        "memory": data.get("memory", {}),
                        "load": data.get("load", {}),
                        "narad_api": data.get("narad_api", {}),
                        "age_seconds": age,
                    },
                    run_id=run_id,
                )
            
            # Degraded
            return CheckResult(
                plugin=self.name,
                check="host_health",
                status=CheckStatus.WARNING,
                message=f"Host degraded: {data.get('overall', 'unknown')}",
                details=data,
                run_id=run_id,
            )
            
        except json.JSONDecodeError:
            return CheckResult(
                plugin=self.name,
                check="host_health",
                status=CheckStatus.ERROR,
                message="Host health JSON invalid",
                details={"path": str(self.host_health_path)},
                run_id=run_id,
            )
        except Exception as e:
            return CheckResult(
                plugin=self.name,
                check="host_health",
                status=CheckStatus.ERROR,
                message=f"Host health check failed: {e}",
                run_id=run_id,
            )