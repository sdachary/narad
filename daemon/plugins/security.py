"""
Security Plugin for Narad.
Composes certs + secrets plugins and adds stubs for vuln scanning, DPDPA, RLS, auth.
"""
from typing import Any

from .base import BasePlugin, CheckResult, CheckStatus, RunContext
from .certs import CertsPlugin
from .secrets import SecretsPlugin


class SecurityPlugin(BasePlugin):
    """Aggregated security posture plugin."""

    name = "security"
    version = "1.0.0"
    poll_interval = 86400  # daily
    enabled = True

    def __init__(self, config: dict[str, Any], state_manager):
        super().__init__(config, state_manager)
        self.checks = config.get("checks", ["certs", "secrets", "vuln", "dpdpa", "rls", "auth"])
        self.poll_interval = config.get("poll_interval", 86400)

        # Compose existing plugins (reuse, don't duplicate)
        self._certs = CertsPlugin(config.get("certs", {}), state_manager)
        self._secrets = SecretsPlugin(config.get("secrets", {}), state_manager)

        # Stub configs
        self.vuln_config = config.get("vuln", {"scanner": "trivy", "max_age_days": 7})
        self.dpdpa_config = config.get("dpdpa", {"consent_log": "/var/log/narad/dpdp_consent.log"})
        self.rls_config = config.get("rls", {"postgrest_url": "http://postgrest:3000"})
        self.auth_config = config.get("auth", {"sample_endpoints": ["/api/health", "/api/license/validate"]})

    async def check(self, context: RunContext) -> list[CheckResult]:
        """Run all configured security checks."""
        results = []

        if "certs" in self.checks:
            try:
                cert_results = await self._certs.check(context)
                for r in cert_results:
                    r.plugin = "security"
                    r.check = f"certs:{r.check}"
                results.extend(cert_results)
            except Exception as e:
                results.append(CheckResult(
                    plugin=self.name, check="certs:error",
                    status=CheckStatus.ERROR, message=f"Certs plugin error: {e}",
                    run_id=context.run_id,
                ))

        if "secrets" in self.checks:
            try:
                secret_results = await self._secrets.check(context)
                for r in secret_results:
                    r.plugin = "security"
                    r.check = f"secrets:{r.check}"
                results.extend(secret_results)
            except Exception as e:
                results.append(CheckResult(
                    plugin=self.name, check="secrets:error",
                    status=CheckStatus.ERROR, message=f"Secrets plugin error: {e}",
                    run_id=context.run_id,
                ))

        if "vuln" in self.checks:
            results.extend(await self._check_vuln_scanning(context))

        if "dpdpa" in self.checks:
            results.extend(await self._check_dpdpa(context))

        if "rls" in self.checks:
            results.extend(await self._check_rls(context))

        if "auth" in self.checks:
            results.extend(await self._check_auth(context))

        return results

    async def _check_vuln_scanning(self, context: RunContext) -> list[CheckResult]:
        """Stub: check for vulnerability scanner presence and last scan age."""
        import shutil

        scanner = self.vuln_config.get("scanner", "trivy")
        max_age = self.vuln_config.get("max_age_days", 7)

        scanner_path = shutil.which(scanner)
        if not scanner_path:
            return [CheckResult(
                plugin=self.name, check="vuln_scanning",
                status=CheckStatus.WARNING,
                message=f"Vulnerability scanner '{scanner}' not found in PATH",
                details={"scanner": scanner, "installed": False},
                run_id=context.run_id,
            )]

        return [CheckResult(
            plugin=self.name, check="vuln_scanning",
            status=CheckStatus.UNKNOWN,
            message=f"Vulnerability scanner '{scanner}' available; scan execution not implemented",
            details={"scanner": scanner, "installed": True, "last_scan_age_days": None, "max_age_days": max_age},
            run_id=context.run_id,
        )]

    async def _check_dpdpa(self, context: RunContext) -> list[CheckResult]:
        """Stub: check DPDP consent log existence."""
        from pathlib import Path

        consent_log = Path(self.dpdpa_config.get("consent_log", "/var/log/narad/dpdp_consent.log"))

        if not consent_log.exists():
            return [CheckResult(
                plugin=self.name, check="dpdpa",
                status=CheckStatus.WARNING,
                message=f"DPDP consent log not found at {consent_log}",
                details={"path": str(consent_log), "exists": False},
                run_id=context.run_id,
            )]

        return [CheckResult(
            plugin=self.name, check="dpdpa",
            status=CheckStatus.OK,
            message=f"DPDP consent log exists at {consent_log}",
            details={"path": str(consent_log), "exists": True},
            run_id=context.run_id,
        )]

    async def _check_rls(self, context: RunContext) -> list[CheckResult]:
        """Stub: check PostgREST RLS policy count."""
        import httpx

        postgrest_url = self.rls_config.get("postgrest_url", "http://postgrest:3000")

        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                resp = await client.get(
                    f"{postgrest_url}/rpc/count_rls_policies",
                    headers={"Accept": "application/json"},
                )
                if resp.status_code == 200:
                    count = resp.json()
                    return [CheckResult(
                        plugin=self.name, check="rls",
                        status=CheckStatus.OK if count > 0 else CheckStatus.WARNING,
                        message=f"Found {count} RLS policies",
                        details={"policy_count": count, "postgrest_url": postgrest_url},
                        run_id=context.run_id,
                    )]
                else:
                    return [CheckResult(
                        plugin=self.name, check="rls",
                        status=CheckStatus.UNKNOWN,
                        message=f"RLS check endpoint not available (HTTP {resp.status_code})",
                        details={"postgrest_url": postgrest_url, "status_code": resp.status_code},
                        run_id=context.run_id,
                    )]
        except Exception as e:
            return [CheckResult(
                plugin=self.name, check="rls",
                status=CheckStatus.UNKNOWN,
                message=f"RLS check failed: {e}",
                details={"postgrest_url": postgrest_url, "error": str(e)},
                run_id=context.run_id,
            )]

    async def _check_auth(self, context: RunContext) -> list[CheckResult]:
        """Stub: validate JWT issuer/audience on sample endpoints."""
        import httpx

        endpoints = self.auth_config.get("sample_endpoints", ["/api/health", "/api/license/validate"])
        results = []

        for endpoint in endpoints:
            try:
                async with httpx.AsyncClient(timeout=5.0) as client:
                    resp = await client.get(f"http://localhost:8082{endpoint}")
                    results.append(CheckResult(
                        plugin=self.name, check=f"auth:{endpoint}",
                        status=CheckStatus.OK if resp.status_code < 500 else CheckStatus.ERROR,
                        message=f"Auth endpoint {endpoint} responded {resp.status_code}",
                        details={"endpoint": endpoint, "status_code": resp.status_code},
                        run_id=context.run_id,
                    ))
            except Exception as e:
                results.append(CheckResult(
                    plugin=self.name, check=f"auth:{endpoint}",
                    status=CheckStatus.UNKNOWN,
                    message=f"Auth check failed for {endpoint}: {e}",
                    details={"endpoint": endpoint, "error": str(e)},
                    run_id=context.run_id,
                ))

        return results
