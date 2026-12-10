"""KAN-278 — anonymised feedback signals, aggregation and monthly driver.

Runs offline: sqlite in a temp file, no Resend/Jira credentials, no network.
"""

import asyncio
import json
import os
import sqlite3
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from daemon import db, feedback

DDL = (
    "CREATE TABLE events(ts REAL, kind TEXT, text TEXT);"
    "CREATE TABLE flags(k TEXT PRIMARY KEY, v TEXT);"
)


class FeedbackTest(unittest.TestCase):
    def setUp(self):
        handle, path = tempfile.mkstemp(suffix=".db")
        os.close(handle)
        self.conn = sqlite3.connect(path)
        self.conn.row_factory = sqlite3.Row  # db.get_flag reads by column name
        self.conn.executescript(DDL)
        self.conn.commit()
        self.path = path

    def tearDown(self):
        self.conn.close()
        os.unlink(self.path)

    def _event(self, payload, ts=None, kind=None):
        self.conn.execute(
            "INSERT INTO events(ts, kind, text) VALUES(?,?,?)",
            (ts or time.time(), kind or feedback.FEEDBACK_KIND, json.dumps(payload, sort_keys=True)),
        )
        self.conn.commit()

    def test_payload_is_a_fixed_allowlist(self):
        payload = feedback.signal_payload(
            "finance_dashboard", "template_view", count=3, month="2026-12"
        )
        self.assertEqual(frozenset(payload), feedback.PAYLOAD_KEYS)
        self.assertEqual(payload["template_id"], "finance_dashboard")
        self.assertEqual(payload["count"], 3)
        with self.assertRaises(ValueError):
            feedback.signal_payload("t", "query_text")
        with self.assertRaises(ValueError):
            feedback.signal_payload("t", "notion_publish", count=0)

    def test_opt_out_disables_emission(self):
        with patch.dict(os.environ, {"NARAD_FEEDBACK": "off"}):
            self.assertIsNone(feedback.emit_signal(self.conn, "t", "notion_publish"))
        self.assertEqual(self.conn.execute("SELECT COUNT(*) FROM events").fetchone()[0], 0)
        with patch.dict(os.environ, {"NARAD_FEEDBACK": "on"}):
            emitted = feedback.emit_signal(self.conn, "t", "notion_publish")
        self.assertEqual(frozenset(emitted), feedback.PAYLOAD_KEYS)
        self.assertEqual(self.conn.execute("SELECT COUNT(*) FROM events").fetchone()[0], 1)

    def test_aggregate_counts_only_allowlisted_payloads_in_the_month(self):
        now = feedback.month_bounds("2026-12")[0] + 3600
        old = feedback.month_bounds("2026-11")[0] + 3600
        self._event(feedback.signal_payload("a", "template_view", count=2, month="2026-12"), now)
        self._event(feedback.signal_payload("a", "template_view", count=3, month="2026-12"), now)
        self._event(feedback.signal_payload("b", "edit_count", count=1, month="2026-12"), now)
        self._event(feedback.signal_payload("a", "template_view", count=99, month="2026-11"), old)
        self._event({"template_id": "a", "signal": "notion_publish", "count": 5,
                     "month": "2026-12", "email": "someone@example.com"}, now)
        self._event({"kind": "unrelated"}, now, kind="other")

        report = feedback.aggregate(self.conn, "2026-12")
        self.assertEqual(report["month"], "2026-12")
        self.assertEqual(report["signals"], [
            {"template_id": "a", "signal": "template_view", "count": 5},
            {"template_id": "b", "signal": "edit_count", "count": 1},
        ])

    def test_monthly_report_is_once_per_month_and_writes_a_file(self):
        self._event(feedback.signal_payload("a", "notion_publish", count=4, month="2026-12"))
        posts = []
        created = []

        async def fake_fetch():
            return []

        async def fake_create(**kwargs):
            created.append(kwargs)
            return {"id": "KAN-999"}

        with tempfile.TemporaryDirectory() as tmp:
            with patch.dict(os.environ, {"NARAD_FEEDBACK": "on",
                                         "RESEND_API_KEY": "fake-key",
                                         "FEEDBACK_EMAIL_TO": "owner@example.com"}), \
                 patch.object(feedback, "paid_install", return_value=True):
                report = asyncio.run(feedback.maybe_monthly_report(
                    self.conn, now=feedback.month_bounds("2026-12")[0] + 60,
                    base=tmp, post=posts.append, fetch=fake_fetch, create=fake_create,
                ))
                again = asyncio.run(feedback.maybe_monthly_report(
                    self.conn, now=feedback.month_bounds("2026-12")[0] + 120,
                    base=tmp, post=posts.append, fetch=fake_fetch, create=fake_create,
                ))

            self.assertEqual(report["signals"][0]["count"], 4)
            self.assertIsNone(again, "a second run in the same month must be a no-op")
            path = Path(tmp) / "2026-12.json"
            self.assertTrue(path.exists())
            self.assertEqual(json.loads(path.read_text())["month"], "2026-12")
            self.assertEqual(len(posts), 1)
            self.assertEqual(posts[0]["subject"], "[narad] template feedback 2026-12")
            self.assertEqual(len(created), 1)
            self.assertEqual(created[0]["title"], feedback.ISSUE_PREFIX + "2026-12")

    def test_jira_issue_is_updated_not_duplicated(self):
        month = "2026-12"
        report = feedback.aggregate(self.conn, month)
        updated = []

        async def fake_fetch():
            return [{"id": "KAN-77", "title": feedback.ISSUE_PREFIX + month}]

        async def fake_update(key, body):
            updated.append((key, body))

        key = asyncio.run(feedback.sync_jira(report, fetch=fake_fetch, update=fake_update))
        self.assertEqual(key, "KAN-77")
        self.assertEqual(len(updated), 1)

    def test_free_install_does_not_report(self):
        with tempfile.TemporaryDirectory() as tmp:
            with patch.dict(os.environ, {"NARAD_FEEDBACK": "on"}), \
                 patch.object(feedback, "paid_install", return_value=False):
                result = asyncio.run(feedback.maybe_monthly_report(self.conn, base=tmp))
            self.assertIsNone(result)
            self.assertEqual(list(Path(tmp).iterdir()), [])

    def test_email_skipped_when_unconfigured(self):
        with patch.dict(os.environ, {"RESEND_API_KEY": "", "FEEDBACK_EMAIL_TO": "",
                                     "ATLASSIAN_EMAIL": ""}):
            self.assertFalse(feedback.email_report({"month": "2026-12"}, Path("x.json")))


if __name__ == "__main__":
    unittest.main()
