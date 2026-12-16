"""KAN-386/KAN-387: real security checks, all offline with injected boundaries."""

import asyncio
import json
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from daemon.plugins.base import CheckStatus, RunContext  # noqa: E402
from daemon.plugins.security import SecurityPlugin  # noqa: E402


class FakeResponse:
    def __init__(self, status_code, payload=None):
        self.status_code = status_code
        self._payload = payload

    def json(self):
        if self._payload is None:
            raise ValueError("no json")
        return self._payload


class FakeClient:
    def __init__(self, routes):
        self.routes = routes
        self.calls = []

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def get(self, url, headers=None):
        self.calls.append(url)
        for suffix, response in self.routes.items():
            if url.endswith(suffix):
                return response
        return FakeResponse(404)


class SecurityChecksTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.state = None
        self.context = RunContext(run_id=1, app_name="narad", environment="test", config={}, state={})

    def tearDown(self):
        self.tmp.cleanup()

    def _plugin(self, **config):
        return SecurityPlugin(config, self.state)

    def _find(self, results, name):
        return next(r for r in results if r.check == name)

    def test_trivy_critical_count_is_an_error(self):
        plugin = self._plugin(checks=["vuln"], vuln={
            "scanner": "trivy", "targets": ["img:tag"], "max_critical": 0, "max_high": 0,
        })
        payload = {"Results": [{"Vulnerabilities": [{"Severity": "CRITICAL"}, {"Severity": "HIGH"}]}]}
        plugin._which = lambda name: f"/usr/bin/{name}"
        plugin._run_scan = lambda argv, timeout: subprocess.CompletedProcess(
            argv, 0, stdout=json.dumps(payload), stderr="")
        results = asyncio.run(plugin._check_vuln_scanning(self.context))
        result = results[0]
        self.assertEqual(result.status, CheckStatus.ERROR)
        self.assertEqual(result.details["critical"], 1)
        self.assertEqual(result.details["high"], 1)

    def test_grype_clean_scan_is_ok(self):
        plugin = self._plugin(checks=["vuln"], vuln={"scanner": "grype", "targets": ["img:tag"]})
        plugin._which = lambda name: f"/usr/bin/{name}"
        plugin._run_scan = lambda argv, timeout: subprocess.CompletedProcess(
            argv, 0, stdout=json.dumps({"matches": []}), stderr="")
        result = asyncio.run(plugin._check_vuln_scanning(self.context))[0]
        self.assertEqual(result.status, CheckStatus.OK)

    def test_stale_vuln_report_is_not_trusted(self):
        path = Path(self.tmp.name) / "scan.json"
        path.write_text(json.dumps({"Results": []}), encoding="utf-8")
        old = time.time() - 10 * 86400
        import os
        os.utime(path, (old, old))
        plugin = self._plugin(checks=["vuln"], vuln={"scan_report": str(path), "max_age_days": 7})
        result = asyncio.run(plugin._check_vuln_scanning(self.context))[0]
        self.assertEqual(result.status, CheckStatus.WARNING)

    def test_dpdp_log_with_raw_identifier_is_an_error(self):
        path = Path(self.tmp.name) / "consent.jsonl"
        path.write_text(json.dumps({"ts": "2026-12-16T00:00:00Z", "user_hash": "abc",
                                    "purpose": "accounting", "consent": True,
                                    "email": "owner@example.com"}) + "\n", encoding="utf-8")
        plugin = self._plugin(checks=["dpdpa"], dpdpa={"consent_log": str(path)})
        result = asyncio.run(plugin._check_dpdpa(self.context))[0]
        self.assertEqual(result.status, CheckStatus.ERROR)

    def test_dpdp_structured_log_is_ok(self):
        path = Path(self.tmp.name) / "consent.jsonl"
        path.write_text(json.dumps({"ts": "2026-12-16T00:00:00Z", "user_hash": "abc",
                                    "purpose": "accounting", "consent": True}) + "\n", encoding="utf-8")
        plugin = self._plugin(checks=["dpdpa"], dpdpa={"consent_log": str(path),
                                                       "required_purposes": ["accounting"]})
        result = asyncio.run(plugin._check_dpdpa(self.context))[0]
        self.assertEqual(result.status, CheckStatus.OK)

    def test_rls_audit_reports_tables_without_policies(self):
        client = FakeClient({"/rpc/narad_rls_audit": FakeResponse(
            200, {"policy_count": 3, "tables_without_policies": ["book_rows"]})})
        plugin = self._plugin(checks=["rls"], rls={"postgrest_url": "http://pgrst:3000"})
        plugin._http_client = lambda **kwargs: client
        result = asyncio.run(plugin._check_rls(self.context))[0]
        self.assertEqual(result.status, CheckStatus.ERROR)
        self.assertEqual(result.details["tables_without_policies"], ["book_rows"])

    def test_rls_fallback_count_validates_minimum(self):
        client = FakeClient({"/rpc/count_rls_policies": FakeResponse(200, 12)})
        plugin = self._plugin(checks=["rls"], rls={"postgrest_url": "http://pgrst:3000",
                                                   "min_policies": 5})
        plugin._http_client = lambda **kwargs: client
        result = asyncio.run(plugin._check_rls(self.context))[0]
        self.assertEqual(result.status, CheckStatus.OK)
        self.assertEqual(result.details["policy_count"], 12)

    def test_anonymous_access_to_protected_endpoint_is_an_error(self):
        client = FakeClient({
            "/api/health": FakeResponse(200, {"ok": True}),
            "/api/license/validate": FakeResponse(200, {"licensed": True}),
        })
        plugin = self._plugin(checks=["auth"], auth={
            "base_url": "http://narad:8082",
            "sample_endpoints": ["/api/health", "/api/license/validate"],
            "protected_endpoints": ["/api/license/validate"],
        })
        plugin._http_client = lambda **kwargs: client
        results = asyncio.run(plugin._check_auth(self.context))
        self.assertEqual(self._find(results, "auth:/api/health").status, CheckStatus.OK)
        self.assertEqual(self._find(results, "auth:/api/license/validate").status, CheckStatus.ERROR)

    def test_oidc_issuer_mismatch_is_an_error(self):
        client = FakeClient({
            "/api/health": FakeResponse(200, {"ok": True}),
            "/.well-known/openid-configuration": FakeResponse(
                200, {"issuer": "https://wrong.example", "audience": "narad"}),
        })
        plugin = self._plugin(checks=["auth"], auth={
            "base_url": "http://narad:8082", "sample_endpoints": ["/api/health"],
            "oidc_config_url": "http://narad:8082/.well-known/openid-configuration",
            "issuer": "https://correct.example", "audience": "narad",
        })
        plugin._http_client = lambda **kwargs: client
        results = asyncio.run(plugin._check_auth(self.context))
        self.assertEqual(self._find(results, "auth:oidc").status, CheckStatus.ERROR)


if __name__ == "__main__":
    unittest.main()
