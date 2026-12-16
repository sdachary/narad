"""Security Plugin for Narad.

Composes certs + secrets plugins and runs real vuln, DPDPA, RLS and auth
checks. All network/subprocess boundaries are injectable so the plugin is
testable offline.
"""

from __future__ import annotations

import asyncio
import json
import re
import shutil
import subprocess
import time
from pathlib import Path
from typing import Any

import httpx

from .base import BasePlugin, CheckResult, CheckStatus, RunContext
from .certs import CertsPlugin
from .secrets import SecretsPlugin

PII_PATTERNS = (
    re.compile(r"\b\d{2}[A-Z]{5}\d{4}[A-Z]\d[Z][A-Z0-9]\b"),  # GSTIN shape
    re.compile(r"\b[A-Z]{5}\d{4}[A-Z]\b"),                    # PAN shape
    re.compile(r"\b[\w.+-]+@[\w-]+\.[\w.-]+\b"),              # email
    re.compile(r"\b\d{10}\b"),                                # phone
)


class SecurityPlugin(BasePlugin):
    """Aggregated security posture plugin."""

    name = "security"
    version = "2.0.0"
    poll_interval = 86400
    enabled = True

    def __init__(self, config: dict[str, Any], state_manager):
        super().__init__(config, state_manager)
        self.checks = config.get("checks", ["certs", "secrets", "vuln", "dpdpa", "rls", "auth"])
        self.poll_interval = config.get("poll_interval", 86400)

        self._certs = CertsPlugin(config.get("certs", {}), state_manager)
        self._secrets = SecretsPlugin(config.get("secrets", {}), state_manager)

        self.vuln_config = config.get("vuln", {"scanner": "trivy", "max_age_days": 7})
        self.dpdpa_config = config.get("dpdpa", {"consent_log": "/var/log/narad/dpdp_consent.log"})
        self.rls_config = config.get("rls", {"postgrest_url": "http://postgrest:3000"})
        self.auth_config = config.get("auth", {"sample_endpoints": ["/api/health", "/api/license/validate"]})

        # Boundaries. Tests replace these; production uses the real implementations.
        self._run_scan = subprocess.run
        self._which = shutil.which
        self._http_client = lambda **kwargs: httpx.AsyncClient(**kwargs)

    async def check(self, context: RunContext) -> list[CheckResult]:
        results: list[CheckResult] = []
        if "certs" in self.checks:
            try:
                for result in await self._certs.check(context):
                    result.plugin = "security"
                    result.check = f"certs:{result.check}"
                    results.append(result)
            except Exception as exc:
                results.append(self._result("certs:error", CheckStatus.ERROR,
                                            f"Certs plugin error: {exc}", context))
        if "secrets" in self.checks:
            try:
                for result in await self._secrets.check(context):
                    result.plugin = "security"
                    result.check = f"secrets:{result.check}"
                    results.append(result)
            except Exception as exc:
                results.append(self._result("secrets:error", CheckStatus.ERROR,
                                            f"Secrets plugin error: {exc}", context))
        if "vuln" in self.checks:
            results.extend(await self._check_vuln_scanning(context))
        if "dpdpa" in self.checks:
            results.extend(await self._check_dpdpa(context))
        if "rls" in self.checks:
            results.extend(await self._check_rls(context))
        if "auth" in self.checks:
            results.extend(await self._check_auth(context))
        return results

    def _result(self, check: str, status: CheckStatus, message: str,
                context: RunContext, details: dict | None = None) -> CheckResult:
        return CheckResult(plugin=self.name, check=check, status=status,
                           message=message, details=details or {}, run_id=context.run_id)

    @staticmethod
    def _severity_counts(payload: Any) -> dict[str, int]:
        counts = {"critical": 0, "high": 0}
        severities: list[str] = []
        if isinstance(payload, dict) and "Results" in payload:  # Trivy
            for group in payload.get("Results") or []:
                for item in group.get("Vulnerabilities") or []:
                    severities.append(str(item.get("Severity", "")).lower())
        elif isinstance(payload, dict) and "matches" in payload:  # Grype
            for match in payload.get("matches") or []:
                severities.append(str((match.get("vulnerability") or {}).get("severity", "")).lower())
        for severity in severities:
            if severity in ("critical", "crit"):
                counts["critical"] += 1
            elif severity == "high":
                counts["high"] += 1
        return counts

    async def _check_vuln_scanning(self, context: RunContext) -> list[CheckResult]:
        scanner = self.vuln_config.get("scanner", "trivy")
        max_age = int(self.vuln_config.get("max_age_days", 7))
        max_critical = int(self.vuln_config.get("max_critical", 0))
        max_high = int(self.vuln_config.get("max_high", 0))
        timeout = int(self.vuln_config.get("timeout", 300))
        targets = list(self.vuln_config.get("targets") or [])
        report_path = self.vuln_config.get("scan_report")

        if report_path:
            path = Path(str(report_path))
            if not path.exists():
                return [self._result("vuln_scanning", CheckStatus.WARNING,
                                     f"Vulnerability report not found at {path}", context,
                                     {"scanner": scanner, "exists": False})]
            age_days = (time.time() - path.stat().st_mtime) / 86400
            if age_days > max_age:
                return [self._result("vuln_scanning", CheckStatus.WARNING,
                                     f"Vulnerability report is {age_days:.1f} days old (max {max_age})",
                                     context, {"scanner": scanner, "age_days": round(age_days, 1),
                                               "max_age_days": max_age})]
            try:
                payload = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, ValueError) as exc:
                return [self._result("vuln_scanning", CheckStatus.WARNING,
                                     f"Vulnerability report unreadable: {exc}", context,
                                     {"scanner": scanner, "exists": True})]
            last_scan_age = round(age_days, 1)
        else:
            if not self._which(scanner):
                return [self._result("vuln_scanning", CheckStatus.WARNING,
                                     f"Vulnerability scanner '{scanner}' not found in PATH", context,
                                     {"scanner": scanner, "installed": False})]
            if not targets:
                return [self._result("vuln_scanning", CheckStatus.WARNING,
                                     "No vulnerability scan targets configured", context,
                                     {"scanner": scanner, "installed": True})]
            severity = self.vuln_config.get("severity", "CRITICAL,HIGH")
            if scanner == "grype":
                argv = [scanner, "-o", "json", *targets]
            else:
                argv = [scanner, "image", "--format", "json", "--severity", severity, *targets]
            try:
                completed = await asyncio.to_thread(self._run_scan, argv, timeout)
            except Exception as exc:
                return [self._result("vuln_scanning", CheckStatus.ERROR,
                                     f"Vulnerability scan failed: {exc}", context,
                                     {"scanner": scanner, "command": argv[0]})]
            if completed.returncode != 0:
                return [self._result("vuln_scanning", CheckStatus.ERROR,
                                     f"Vulnerability scanner exited {completed.returncode}",
                                     context, {"scanner": scanner, "command": argv[0]})]
            try:
                payload = json.loads(completed.stdout)
            except ValueError:
                return [self._result("vuln_scanning", CheckStatus.WARNING,
                                     "Vulnerability scanner returned non-JSON output", context,
                                     {"scanner": scanner, "command": argv[0]})]
            last_scan_age = 0.0

        counts = self._severity_counts(payload)
        details = {"scanner": scanner, "installed": True, "last_scan_age_days": last_scan_age,
                   "max_age_days": max_age, **counts}
        if counts["critical"] > max_critical or counts["high"] > max_high:
            status = CheckStatus.ERROR
            message = f"Vulnerabilities over threshold: {counts['critical']} critical, {counts['high']} high"
        elif counts["critical"] or counts["high"]:
            status = CheckStatus.WARNING
            message = f"Vulnerabilities present: {counts['critical']} critical, {counts['high']} high"
        else:
            status = CheckStatus.OK
            message = "No critical or high vulnerabilities found"
        return [self._result("vuln_scanning", status, message, context, details)]

    async def _check_dpdpa(self, context: RunContext) -> list[CheckResult]:
        path = Path(str(self.dpdpa_config.get("consent_log", "/var/log/narad/dpdp_consent.log")))
        max_age_hours = int(self.dpdpa_config.get("max_age_hours", 24))
        required = set(self.dpdpa_config.get("required_purposes") or [])
        if not path.exists():
            return [self._result("dpdpa", CheckStatus.WARNING,
                                 f"DPDP consent log not found at {path}", context,
                                 {"path": str(path), "exists": False})]
        try:
            lines = [line for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
        except OSError as exc:
            return [self._result("dpdpa", CheckStatus.WARNING,
                                 f"DPDP consent log unreadable: {exc}", context,
                                 {"path": str(path), "exists": True})]
        rows = []
        for line in lines[-500:]:
            try:
                rows.append(json.loads(line))
            except ValueError:
                continue
        if not rows:
            return [self._result("dpdpa", CheckStatus.WARNING,
                                 "DPDP consent log has no parseable events", context,
                                 {"path": str(path), "events": 0})]
        for row in rows:
            if any(pattern.search(json.dumps(row)) for pattern in PII_PATTERNS):
                return [self._result("dpdpa", CheckStatus.ERROR,
                                     "DPDP consent log contains a raw identifier shape", context,
                                     {"path": str(path), "events": len(rows)})]
        missing_fields = [row for row in rows
                          if not all(key in row for key in ("ts", "user_hash", "purpose", "consent"))]
        if missing_fields:
            return [self._result("dpdpa", CheckStatus.ERROR,
                                 "DPDP consent event is missing required fields", context,
                                 {"path": str(path), "invalid_events": len(missing_fields)})]
        purposes = {str(row.get("purpose")) for row in rows}
        missing_purposes = sorted(required - purposes)
        if missing_purposes:
            return [self._result("dpdpa", CheckStatus.WARNING,
                                 f"DPDP consent log missing purposes: {', '.join(missing_purposes)}",
                                 context, {"path": str(path), "missing_purposes": missing_purposes})]
        return [self._result("dpdpa", CheckStatus.OK,
                             f"DPDP consent log has {len(rows)} structured events",
                             context, {"path": str(path), "events": len(rows),
                                       "max_age_hours": max_age_hours})]

    async def _get_json(self, url: str) -> tuple[int, Any]:
        async with self._http_client(timeout=5.0) as client:
            response = await client.get(url, headers={"Accept": "application/json"})
            try:
                payload = response.json()
            except ValueError:
                payload = None
            return response.status_code, payload

    async def _check_rls(self, context: RunContext) -> list[CheckResult]:
        base = str(self.rls_config.get("postgrest_url", "http://postgrest:3000")).rstrip("/")
        min_policies = int(self.rls_config.get("min_policies", 1))
        rpc = str(self.rls_config.get("audit_rpc", "narad_rls_audit"))
        try:
            status, payload = await self._get_json(f"{base}/rpc/{rpc}")
        except Exception as exc:
            return [self._result("rls", CheckStatus.WARNING, f"RLS check failed: {exc}", context,
                                 {"postgrest_url": base, "error": str(exc)})]
        if status != 200:
            status, payload = await self._get_json(f"{base}/rpc/count_rls_policies")
        if status != 200:
            return [self._result("rls", CheckStatus.UNKNOWN,
                                 f"RLS check endpoint unavailable (HTTP {status})", context,
                                 {"postgrest_url": base, "status_code": status})]
        if isinstance(payload, dict):
            count = int(payload.get("policy_count", 0))
            without = list(payload.get("tables_without_policies") or [])
        elif isinstance(payload, int):
            count, without = payload, []
        else:
            return [self._result("rls", CheckStatus.WARNING, "RLS check returned unexpected shape",
                                 context, {"postgrest_url": base})]
        if without or count < min_policies:
            return [self._result("rls", CheckStatus.ERROR,
                                 f"RLS gap: {count} policies, {len(without)} tables without policies",
                                 context, {"policy_count": count, "tables_without_policies": without,
                                           "min_policies": min_policies})]
        return [self._result("rls", CheckStatus.OK, f"Found {count} RLS policies", context,
                             {"policy_count": count, "tables_without_policies": [],
                              "min_policies": min_policies})]

    async def _check_auth(self, context: RunContext) -> list[CheckResult]:
        base = str(self.auth_config.get("base_url", "http://localhost:8082")).rstrip("/")
        endpoints = list(self.auth_config.get("sample_endpoints") or [])
        protected = set(self.auth_config.get("protected_endpoints") or ["/api/license/validate"])
        results: list[CheckResult] = []
        for endpoint in endpoints:
            try:
                status, _ = await self._get_json(base + endpoint)
                if endpoint in protected:
                    ok = status in (401, 403)
                    message = f"Protected endpoint {endpoint} {'rejects' if ok else 'allows'} anonymous access (HTTP {status})"
                else:
                    ok = status < 500
                    message = f"Auth endpoint {endpoint} responded {status}"
                results.append(self._result(f"auth:{endpoint}", CheckStatus.OK if ok else CheckStatus.ERROR,
                                            message, context, {"endpoint": endpoint, "status_code": status}))
            except Exception as exc:
                results.append(self._result(f"auth:{endpoint}", CheckStatus.WARNING,
                                            f"Auth check failed for {endpoint}: {exc}", context,
                                            {"endpoint": endpoint, "error": str(exc)}))
        oidc_url = self.auth_config.get("oidc_config_url")
        if not oidc_url:
            results.append(self._result("auth:oidc", CheckStatus.UNKNOWN,
                                        "JWT issuer/audience check not configured", context))
            return results
        try:
            status, payload = await self._get_json(str(oidc_url))
        except Exception as exc:
            results.append(self._result("auth:oidc", CheckStatus.WARNING,
                                        f"OIDC config unreachable: {exc}", context))
            return results
        expected_issuer = self.auth_config.get("issuer")
        expected_audience = self.auth_config.get("audience")
        actual_issuer = (payload or {}).get("issuer")
        actual_audience = (payload or {}).get("audience")
        ok = status == 200 and actual_issuer == expected_issuer and (
            expected_audience is None or actual_audience == expected_audience
        )
        results.append(self._result("auth:oidc", CheckStatus.OK if ok else CheckStatus.ERROR,
                                    f"OIDC issuer/audience {'match' if ok else 'mismatch'}", context,
                                    {"issuer_ok": actual_issuer == expected_issuer,
                                     "audience_ok": expected_audience is None or actual_audience == expected_audience}))
        return results
