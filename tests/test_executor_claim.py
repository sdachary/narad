"""Offline checks for roving-executor claim/report lifecycle (KAN-52)."""
import os
import sqlite3
import tempfile
import unittest

import daemon.config as cfg
from daemon import db as dbmod


class ExecutorClaimTest(unittest.TestCase):
    def setUp(self):
        fd, self.path = tempfile.mkstemp(suffix=".db")
        os.close(fd)
        self._orig = cfg.DB_PATH
        cfg.DB_PATH = self.path
        # bypass the module-level connection cache so each test gets a fresh DB
        dbmod._conn = None
        self.conn = dbmod.open_db()
        dbmod.migrate(self.conn)
        self.run_id = dbmod.start_run(self.conn, "nisha-1", "Test run", "To Do", repo="sampada")

    def tearDown(self):
        dbmod._conn = None
        cfg.DB_PATH = self._orig
        try:
            os.unlink(self.path)
        except OSError:
            pass

    def test_claim_then_report(self):
        c = dbmod.claim_task(self.conn, "vishwakarma", self.run_id)
        self.assertTrue(c["ok"], c)
        self.assertEqual(c["executor_id"], "vishwakarma")
        self.assertEqual(c["run_id"], self.run_id)

        rep = dbmod.report_task(self.conn, "vishwakarma", self.run_id, "ok", "done")
        self.assertTrue(rep["ok"], rep)
        self.assertEqual(rep["claim_id"], c["claim_id"])
        # reported claim is no longer pending
        self.assertEqual(dbmod.get_pending_claims(self.conn), [])

    def test_double_claim_rejected(self):
        self.assertTrue(dbmod.claim_task(self.conn, "vishwakarma", self.run_id)["ok"])
        second = dbmod.claim_task(self.conn, "darpan", self.run_id)
        self.assertFalse(second["ok"])
        self.assertIn("already claimed", second["error"])

    def test_unknown_run_rejected(self):
        res = dbmod.claim_task(self.conn, "vishwakarma", 9999)
        self.assertFalse(res["ok"])
        self.assertIn("not found", res["error"])

    def test_report_without_claim_rejected(self):
        res = dbmod.report_task(self.conn, "darpan", self.run_id, "ok")
        self.assertFalse(res["ok"])
        self.assertIn("no active claim", res["error"])

    def test_only_claimant_can_report(self):
        self.assertTrue(dbmod.claim_task(self.conn, "vishwakarma", self.run_id)["ok"])
        wrong = dbmod.report_task(self.conn, "darpan", self.run_id, "ok")
        self.assertFalse(wrong["ok"])
        # the real claimant still can
        self.assertTrue(dbmod.report_task(self.conn, "vishwakarma", self.run_id, "ok")["ok"])

    def test_executor_claim_history(self):
        self.assertTrue(dbmod.claim_task(self.conn, "vishwakarma", self.run_id)["ok"])
        claims = dbmod.get_executor_claims(self.conn, "vishwakarma")
        self.assertEqual(len(claims), 1)
        self.assertEqual(claims[0]["run_id"], self.run_id)


if __name__ == "__main__":
    unittest.main()
