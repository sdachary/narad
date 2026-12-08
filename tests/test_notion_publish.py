"""Tests for Notion publishing and idempotency (KAN-272).

The unit tests run offline against a mock Notion transport, so the contract is
pinned without an account. The integration test at the bottom is skipped unless
NOTION_INTEGRATION_TOKEN is set, and it cleans up after itself: a test that
leaves pages in a real workspace is a test nobody runs twice.
"""

import json
import os
import sqlite3
import tempfile
import unittest

import httpx

from daemon import db as dbmod
from daemon.plugins import notion_exporter as ne


PAYLOAD = {
    "title": "Sharma Traders — finance",
    "as_of": "2026-12-08",
    "currency": "INR",
    "summary": {"net_worth": 1250000.0, "month_income": 240000.0, "month_expense": 158500.5},
    "accounts": [{"name": "Current account", "kind": "bank", "balance": 412000.0}],
    "obligations": [{"name": "GST for November", "due": "2026-12-20", "amount": 42000.0}],
    "notes": ["Two invoices await the customer's GSTIN."],
}


class FakeNotion:
    """A tiny stand-in for the Notion API: pages, children, and failures."""

    def __init__(self):
        self.pages: dict[str, dict] = {}
        self.children: dict[str, list] = {}
        self.requests: list[tuple[str, str]] = []
        self.fail_next = None
        self._counter = 0

    def transport(self) -> httpx.MockTransport:
        return httpx.MockTransport(self.handle)

    def handle(self, request: httpx.Request) -> httpx.Response:
        self.requests.append((request.method, request.url.path))
        if self.fail_next:
            status, body = self.fail_next
            self.fail_next = None
            return httpx.Response(status, text=body)

        # The client's base_url is https://api.notion.com/v1, so the path arrives
        # as /v1/pages; strip the version to match the routes as documented.
        path = request.url.path.replace("/v1", "", 1)
        if request.method == "POST" and path == "/pages":
            self._counter += 1
            page_id = f"page-{self._counter}"
            payload = json.loads(request.content)
            self.pages[page_id] = {
                "id": page_id,
                "url": f"https://notion.so/{page_id}",
                "archived": False,
                "last_edited_time": "2026-12-08T00:00:00Z",
            }
            self.children[page_id] = payload.get("children", [])
            return httpx.Response(200, json=self.pages[page_id])

        if request.method == "GET" and path.startswith("/blocks/") and path.endswith("/children"):
            page_id = path.split("/")[2]
            return httpx.Response(200, json={"results": [
                {"id": f"block-{i}"} for i in range(len(self.children.get(page_id, [])))
            ]})

        if request.method == "DELETE" and path.startswith("/blocks/"):
            return httpx.Response(200, json={"object": "block", "archived": True})

        if request.method == "PATCH" and path.startswith("/blocks/") and path.endswith("/children"):
            page_id = path.split("/")[2]
            self.children[page_id] = json.loads(request.content).get("children", [])
            return httpx.Response(200, json={"object": "list", "results": self.children[page_id]})

        if request.method == "GET" and path.startswith("/pages/"):
            page_id = path.split("/")[2]
            if page_id not in self.pages:
                return httpx.Response(404, json={"message": "not found"})
            return httpx.Response(200, json=self.pages[page_id])

        return httpx.Response(404, json={"message": f"no route {request.method} {path}"})


class PublishTest(unittest.TestCase):
    def setUp(self):
        self.fake = FakeNotion()
        self.client = ne.NotionClient("fake-token-for-tests", transport=self.fake.transport())
        handle, self.db_path = tempfile.mkstemp(suffix=".db")
        os.close(handle)
        self.conn = dbmod.open_db_at(self.db_path) if hasattr(dbmod, "open_db_at") else self._conn()
        self.publisher = ne.NotionPublisher(ne.NotionExporter(), self.client, self.conn)

    def _conn(self):
        conn = sqlite3.connect(self.db_path)
        conn.executescript(
            "CREATE TABLE IF NOT EXISTS events(ts REAL, kind TEXT, text TEXT);"
            "CREATE TABLE IF NOT EXISTS notion_pages("
            " workflow_id TEXT PRIMARY KEY, page_id TEXT NOT NULL, url TEXT,"
            " template TEXT, blocks INTEGER, published REAL NOT NULL, updated REAL NOT NULL);"
        )
        conn.commit()
        return conn

    def tearDown(self):
        self.client.close()
        self.conn.close()
        os.unlink(self.db_path)

    def test_first_publish_creates_one_page(self):
        result = self.publisher.publish(PAYLOAD, "finance_dashboard",
                                        workflow_id="wf-1", parent_page_id="parent-1")
        self.assertFalse(result["updated"])
        self.assertEqual(result["page_id"], "page-1")
        self.assertTrue(result["url"])
        self.assertTrue(result["duplicate_link"].endswith("duplicate=true"))
        self.assertEqual(len(self.fake.pages), 1)

    def test_republishing_the_same_workflow_does_not_duplicate(self):
        first = self.publisher.publish(PAYLOAD, "finance_dashboard",
                                       workflow_id="wf-1", parent_page_id="parent-1")
        second = self.publisher.publish(PAYLOAD, "finance_dashboard",
                                        workflow_id="wf-1", parent_page_id="parent-1")
        self.assertEqual(second["page_id"], first["page_id"])
        self.assertTrue(second["updated"])
        self.assertEqual(len(self.fake.pages), 1, "a republish created a second page")

    def test_a_different_workflow_gets_its_own_page(self):
        self.publisher.publish(PAYLOAD, "finance_dashboard",
                               workflow_id="wf-1", parent_page_id="parent-1")
        self.publisher.publish(PAYLOAD, "finance_dashboard",
                               workflow_id="wf-2", parent_page_id="parent-1")
        self.assertEqual(len(self.fake.pages), 2)

    def test_republish_replaces_the_blocks_rather_than_appending(self):
        self.publisher.publish(PAYLOAD, "finance_dashboard",
                               workflow_id="wf-1", parent_page_id="parent-1")
        before = len(self.fake.children["page-1"])
        edited = json.loads(json.dumps(PAYLOAD))
        edited["notes"] = []
        self.publisher.publish(edited, "finance_dashboard",
                               workflow_id="wf-1", parent_page_id="parent-1")
        after = len(self.fake.children["page-1"])
        self.assertLess(after, before, "old blocks were not cleared")

    def test_workflow_id_is_required(self):
        with self.assertRaises(ne.NotionExporterError) as caught:
            self.publisher.publish(PAYLOAD, "finance_dashboard",
                                   workflow_id="", parent_page_id="parent-1")
        self.assertIn("workflow_id", str(caught.exception))

    def test_a_4xx_is_logged_to_events_and_raised_cleanly(self):
        self.fake.fail_next = (400, '{"message":"body failed validation"}')
        with self.assertRaises(ne.NotionExporterError) as caught:
            self.publisher.publish(PAYLOAD, "finance_dashboard",
                                   workflow_id="wf-1", parent_page_id="parent-1")
        message = str(caught.exception)
        self.assertIn("400", message)
        self.assertNotIn("Traceback", message)

        row = self.conn.execute(
            "SELECT kind, text FROM events WHERE kind = 'notion_publish_failed'").fetchone()
        self.assertIsNotNone(row, "the failure was not recorded in events")
        self.assertIn("wf-1", row[1])
        self.assertIn("400", row[1])

    def test_the_token_never_appears_in_the_result_or_the_event(self):
        secret = "secret_notion_token_value_12345"
        client = ne.NotionClient(secret, transport=self.fake.transport())
        publisher = ne.NotionPublisher(ne.NotionExporter(), client, self.conn)
        result = publisher.publish(PAYLOAD, "finance_dashboard",
                                   workflow_id="wf-t", parent_page_id="parent-1")
        client.close()
        self.assertNotIn(secret, json.dumps(result))
        for _, text in self.conn.execute("SELECT kind, text FROM events").fetchall():
            self.assertNotIn(secret, text)

    def test_the_token_never_appears_in_a_failure_message(self):
        secret = "secret_notion_token_value_67890"
        self.fake.fail_next = (401, f'{{"message":"bad token {secret}"}}')
        client = ne.NotionClient(secret, transport=self.fake.transport())
        publisher = ne.NotionPublisher(ne.NotionExporter(), client, self.conn)
        try:
            publisher.publish(PAYLOAD, "finance_dashboard",
                              workflow_id="wf-f", parent_page_id="parent-1")
        except ne.NotionExporterError as error:
            # Notion echoed the token back; it must not reach the caller. The
            # body is truncated by the client before it becomes a message, but a
            # short echo could still fit, so redact it explicitly.
            self.assertNotIn(secret, str(error))
        finally:
            client.close()

    def test_duplicate_link_is_a_real_url_with_the_duplicate_flag(self):
        result = self.publisher.publish(PAYLOAD, "finance_dashboard",
                                        workflow_id="wf-1", parent_page_id="parent-1")
        self.assertTrue(result["duplicate_link"].startswith("https://notion.so/page-1"))
        self.assertIn("duplicate=true", result["duplicate_link"])


@unittest.skipUnless(os.environ.get("NOTION_INTEGRATION_TOKEN"),
                     "NOTION_INTEGRATION_TOKEN not set")
class NotionIntegrationTest(unittest.TestCase):
    """Real workspace, opt-in, and it deletes what it creates."""

    def test_publish_to_a_scratch_page_then_archive_it(self):
        token = os.environ["NOTION_INTEGRATION_TOKEN"]
        parent = os.environ.get("NOTION_TEMPLATE_PARENT_PAGE_ID", "")
        if not parent:
            self.skipTest("NOTION_TEMPLATE_PARENT_PAGE_ID not set")

        handle, path = tempfile.mkstemp(suffix=".db")
        os.close(handle)
        conn = sqlite3.connect(path)
        conn.executescript(
            "CREATE TABLE IF NOT EXISTS events(ts REAL, kind TEXT, text TEXT);"
            "CREATE TABLE IF NOT EXISTS notion_pages("
            " workflow_id TEXT PRIMARY KEY, page_id TEXT NOT NULL, url TEXT,"
            " template TEXT, blocks INTEGER, published REAL NOT NULL, updated REAL NOT NULL);"
        )
        client = ne.NotionClient(token)
        try:
            result = ne.NotionPublisher(ne.NotionExporter(), client, conn).publish(
                PAYLOAD, "finance_dashboard", workflow_id="integration-test",
                parent_page_id=parent)
            self.assertTrue(result["page_id"])
            # archive rather than leave litter in a real workspace
            response = client._client.patch(f"/pages/{result['page_id']}",
                                            json={"archived": True})
            self.assertLess(response.status_code, 400)
        finally:
            client.close()
            conn.close()
            os.unlink(path)


if __name__ == "__main__":
    unittest.main()
