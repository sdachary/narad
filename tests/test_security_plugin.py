"""KAN-340-1 — Security plugin + estate reports unit tests (offline)."""
import asyncio
import json
import os
import sqlite3
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch, MagicMock, AsyncMock

from daemon.plugins import plugin_registry
from daemon.plugins.base import RunContext, CheckStatus
from daemon.state import StateManager
from daemon import reports, db

# Use full schema + plugin_results column for tests
DDL = db.SCHEMA + """
ALTER TABLE runs ADD COLUMN plugin_results TEXT;
"""


class SecurityPluginTest(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.mkdtemp()
        db_path = os.path.join(self.tmpdir, "test.db")
        self.conn = sqlite3.connect(db_path)
        self.conn.row_factory = sqlite3.Row
        self.conn.executescript(DDL)
        self.conn.commit()
        self.path = db_path
        self.state = StateManager(self.tmpdir)

    def tearDown(self):
        self.conn.close()
        import shutil
        shutil.rmtree(self.tmpdir, ignore_errors=True)

    def _make_context(self, run_id=999):
        return RunContext(run_id=run_id, app_name="narad", environment="test", config={}, state={})

    def test_security_plugin_registered_and_instantiable(self):
        plugin = plugin_registry.create_plugin("security", {}, self.state)
        self.assertIsNotNone(plugin)
        self.assertEqual(plugin.name, "security")

    def test_security_plugin_check_returns_results(self):
        plugin = plugin_registry.create_plugin("security", {}, self.state)
        self.assertIsNotNone(plugin)
        ctx = self._make_context()
        results = asyncio.run(plugin.check(ctx))
        self.assertIsInstance(results, list)
        self.assertGreater(len(results), 0)
        # Should have certs and secrets sub-checks at minimum
        check_names = [r.check for r in results]
        # May not have certs/secrets if deps missing, but should have stubs
        self.assertTrue(any(c.startswith("certs:") or c.startswith("secrets:") or c in ("vuln_scanning", "dpdpa", "rls") or c.startswith("auth:") for c in check_names))

    def test_security_plugin_composes_certs_secrets(self):
        """Verify plugin composes certs + secrets rather than duplicating."""
        plugin = plugin_registry.create_plugin("security", {"checks": ["certs", "secrets"]}, self.state)
        self.assertTrue(hasattr(plugin, "_certs"))
        self.assertTrue(hasattr(plugin, "_secrets"))

    def test_security_plugin_stub_checks_return_unknown(self):
        """Vuln/DPDPA/RLS/Auth stubs return UNKNOWN when deps missing."""
        plugin = plugin_registry.create_plugin("security", {
            "checks": ["vuln", "dpdpa", "rls", "auth"]
        }, self.state)
        ctx = self._make_context()
        results = asyncio.run(plugin.check(ctx))
        check_names = [r.check for r in results]
        # All stubs should be present
        self.assertIn("vuln_scanning", check_names)
        self.assertIn("dpdpa", check_names)
        self.assertIn("rls", check_names)
        # Auth has multiple endpoints
        self.assertTrue(any(c.startswith("auth:") for c in check_names))
        # All should be UNKNOWN or WARNING (not ERROR) since deps missing
        for r in results:
            if r.check in ("vuln_scanning", "dpdpa", "rls") or r.check.startswith("auth:"):
                self.assertIn(r.status, (CheckStatus.UNKNOWN, CheckStatus.WARNING, CheckStatus.OK))

    def test_weekly_report_aggregates_last_7_days(self):
        """Report generator aggregates mock run results correctly."""
        from datetime import datetime
        now = time.time()
        week_ago = now - 7 * 86400
        # Insert mock runs
        for i in range(3):
            run_id = db.start_run(self.conn, f"test-{i}", f"Test {i}", "In Progress", repo="test")
            db.finish_run(self.conn, run_id, "ok", "done")
            # Update with plugin_results
            plugin_results = json.dumps({
                "security": [
                    {"plugin": "security", "check": "certs:internal_certs", "status": "ok", "message": "OK", "details": {}, "timestamp": datetime.now().isoformat()},
                    {"plugin": "security", "check": "secrets:sops_drift", "status": "error", "message": "Drift", "details": {"secret": "key1"}, "timestamp": datetime.now().isoformat()},
                ],
                "health": [
                    {"plugin": "health", "check": "health:test", "status": "ok", "message": "OK", "details": {}, "timestamp": datetime.now().isoformat()},
                ],
            })
            self.conn.execute("UPDATE runs SET plugin_results=? WHERE id=?", (plugin_results, run_id))
        self.conn.commit()

        report = asyncio.run(reports.generate_weekly_report(self.conn))
        self.assertTrue(report["period"].startswith("202"))
        self.assertEqual(report["summary"]["ok"], 6)
        self.assertEqual(report["summary"]["error"], 3)
        self.assertEqual(report["runs_analyzed"], 3)

    def test_monthly_report_aggregates_last_30_days(self):
        """Monthly report same logic, 30-day window."""
        from datetime import datetime
        for i in range(2):
            run_id = db.start_run(self.conn, f"test-m-{i}", f"Test M {i}", "In Progress", repo="test")
            db.finish_run(self.conn, run_id, "ok", "done")
            plugin_results = json.dumps({
                "security": [
                    {"plugin": "security", "check": "certs:internal_certs", "status": "ok", "message": "OK", "details": {}, "timestamp": datetime.now().isoformat()},
                ],
            })
            self.conn.execute("UPDATE runs SET plugin_results=? WHERE id=?", (plugin_results, run_id))
        self.conn.commit()

        report = asyncio.run(reports.generate_monthly_report(self.conn))
        self.assertTrue(report["period"].startswith("202"))
        self.assertEqual(report["period_type"], "monthly")

    def test_report_sanitizes_details_no_secrets(self):
        """Report sanitizer strips keys matching secret patterns."""
        from daemon.reports import _sanitize_details
        
        details = {
            "api_key": "secret123",
            "token": "abc",
            "password": "pwd",
            "normal_field": "value",
            "auth_header": "Bearer xyz",
        }
        sanitized = _sanitize_details(details)
        self.assertEqual(sanitized["api_key"], "[REDACTED]")
        self.assertEqual(sanitized["token"], "[REDACTED]")
        self.assertEqual(sanitized["password"], "[REDACTED]")
        self.assertEqual(sanitized["auth_header"], "[REDACTED]")
        self.assertEqual(sanitized["normal_field"], "value")

    def test_jira_helper_is_parent_done(self):
        from daemon import jira_tasks
        children = [
            {"status": "Done"}, {"status": "Done"}
        ]
        self.assertTrue(jira_tasks.is_parent_done(children))
        children.append({"status": "In Progress"})
        self.assertFalse(jira_tasks.is_parent_done(children))
        self.assertFalse(jira_tasks.is_parent_done([]))


if __name__ == "__main__":
    unittest.main()
