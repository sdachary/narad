"""Offline tests for the notion_exporter plugin (KAN-271).

No Notion account, no token, no network. The dry-run path is asserted to make
zero HTTP calls by pointing an httpx transport at a handler that fails the test
if it is ever reached.
"""

import asyncio
import json
import unittest
from pathlib import Path

import httpx

from daemon.plugins import notion_exporter as ne
from daemon.plugins.base import RunContext


SAMPLE = {
    "title": "Sharma Traders — finance",
    "as_of": "2026-12-08",
    "currency": "INR",
    "summary": {"net_worth": 1250000.0, "month_income": 240000.0, "month_expense": 158500.5},
    "accounts": [
        {"name": "Current account", "kind": "bank", "balance": 412000.0},
        {"name": "Cash box", "kind": "cash", "balance": 18500.0},
    ],
    "obligations": [
        {"name": "GST for November", "due": "2026-12-20", "amount": 42000.0},
        {"name": "Office rent", "due": "2026-12-05", "amount": 35000.0},
    ],
    "notes": ["Two invoices await the customer's GSTIN."],
}


def context():
    return RunContext(run_id=1, app_name="narad", environment="test",
                      config={}, state={})


class SchemaValidationTest(unittest.TestCase):
    def setUp(self):
        self.exporter = ne.NotionExporter()

    def test_valid_input_passes(self):
        self.exporter.render(SAMPLE, "finance_dashboard")

    def test_missing_required_field_names_the_field(self):
        payload = dict(SAMPLE)
        del payload["obligations"]
        with self.assertRaises(ne.SchemaError) as caught:
            self.exporter.render(payload, "finance_dashboard")
        self.assertIn("obligations", str(caught.exception))

    def test_wrong_type_points_at_the_path(self):
        payload = json.loads(json.dumps(SAMPLE))
        payload["accounts"][1]["balance"] = "eighteen thousand"
        with self.assertRaises(ne.SchemaError) as caught:
            self.exporter.render(payload, "finance_dashboard")
        self.assertIn("accounts[1].balance", str(caught.exception))

    def test_bad_date_is_rejected(self):
        payload = json.loads(json.dumps(SAMPLE))
        payload["as_of"] = "08/12/2026"
        with self.assertRaises(ne.SchemaError) as caught:
            self.exporter.render(payload, "finance_dashboard")
        self.assertIn("as_of", str(caught.exception))

    def test_unknown_field_is_rejected_not_ignored(self):
        """A typo'd field would silently vanish from the page."""
        payload = json.loads(json.dumps(SAMPLE))
        payload["obligaton"] = []
        with self.assertRaises(ne.SchemaError) as caught:
            self.exporter.render(payload, "finance_dashboard")
        self.assertIn("obligaton", str(caught.exception))

    def test_unexpected_account_kind_is_rejected(self):
        payload = json.loads(json.dumps(SAMPLE))
        payload["accounts"][0]["kind"] = "crypto"
        with self.assertRaises(ne.SchemaError) as caught:
            self.exporter.render(payload, "finance_dashboard")
        # the message names the field and the allowed values, not just "invalid"
        self.assertIn("accounts[0].kind", str(caught.exception))
        self.assertIn("bank", str(caught.exception))

    def test_a_boolean_is_not_a_number(self):
        payload = json.loads(json.dumps(SAMPLE))
        payload["summary"]["net_worth"] = True
        with self.assertRaises(ne.SchemaError):
            self.exporter.render(payload, "finance_dashboard")

    def test_error_message_for_a_whole_object_is_readable(self):
        with self.assertRaises(ne.SchemaError) as caught:
            ne.validate([], {"type": "object"}, path="$")
        self.assertIn("expected object", str(caught.exception))


class DryRunTest(unittest.TestCase):
    def setUp(self):
        self.exporter = ne.NotionExporter()

    def test_dry_run_makes_zero_network_calls(self):
        calls = []

        def explode(request):
            calls.append(request)
            raise AssertionError(f"dry_run made a network call: {request.url}")

        transport = httpx.MockTransport(explode)
        client = ne.NotionClient("fake-token-for-test", transport=transport)
        result = self.exporter.export(SAMPLE, "finance_dashboard", dry_run=True, client=client)
        self.assertTrue(result["dry_run"])
        self.assertEqual(calls, [], "dry_run must not touch the network")
        client.close()

    def test_dry_run_returns_a_block_tree(self):
        result = self.exporter.export(SAMPLE, "finance_dashboard", dry_run=True)
        blocks = result["blocks"]
        self.assertGreater(len(blocks), 4)
        for block in blocks:
            self.assertEqual(block["object"], "block")
            self.assertIn(block["type"], ne._VALID_TYPES)
            self.assertIn(block["type"], block)

    def test_rendered_content_reaches_the_blocks(self):
        blocks = self.exporter.export(SAMPLE, "finance_dashboard", dry_run=True)["blocks"]
        text = json.dumps(blocks)
        self.assertIn("Sharma Traders", text)
        self.assertIn("Current account", text)
        self.assertIn("GST for November", text)
        self.assertIn("2026-12-08", text)

    def test_empty_lists_render_a_sentence_not_an_empty_table(self):
        payload = json.loads(json.dumps(SAMPLE))
        payload["accounts"], payload["obligations"], payload["notes"] = [], [], []
        blocks = self.exporter.export(payload, "finance_dashboard", dry_run=True)["blocks"]
        text = json.dumps(blocks)
        self.assertIn("No accounts recorded", text)
        self.assertIn("Nothing due", text)
        self.assertNotIn("table", [b["type"] for b in blocks])

    def test_missing_template_is_loud(self):
        with self.assertRaises(ne.NotionExporterError):
            self.exporter.export(SAMPLE, "no_such_template", dry_run=True)


class BlockShapeTest(unittest.TestCase):
    def setUp(self):
        self.exporter = ne.NotionExporter()

    def test_table_children_match_their_width(self):
        blocks = self.exporter.export(SAMPLE, "finance_dashboard", dry_run=True)["blocks"]
        table = next(b for b in blocks if b["type"] == "table")
        width = table["table"]["table_width"]
        self.assertEqual(width, 3)
        for row in table["table"]["children"]:
            self.assertEqual(len(row["table_row"]["cells"]), width)

    def test_validator_rejects_a_missing_object_key(self):
        with self.assertRaises(ne.NotionExporterError) as caught:
            ne.validate_blocks([{"type": "paragraph", "paragraph": {}}])
        self.assertIn("object must be 'block'", str(caught.exception))

    def test_validator_rejects_an_unknown_type(self):
        with self.assertRaises(ne.NotionExporterError) as caught:
            ne.validate_blocks([{"object": "block", "type": "blob", "blob": {}}])
        self.assertIn("unknown type", str(caught.exception))

    def test_validator_rejects_a_ragged_table(self):
        bad = {"object": "block", "type": "table", "table": {
            "table_width": 3, "children": [
                {"object": "block", "type": "table_row",
                 "table_row": {"cells": [{"type": "text", "text": {"content": "x"}}]}},
            ]}}
        with self.assertRaises(ne.NotionExporterError) as caught:
            ne.validate_blocks([bad])
        self.assertIn("cells", str(caught.exception))

    def test_validator_rejects_an_empty_tree(self):
        with self.assertRaises(ne.NotionExporterError):
            ne.validate_blocks([])


class LivePathTest(unittest.TestCase):
    """The non-dry-run path, against a mock transport. Still no real network."""

    def test_publish_sends_one_page_create(self):
        seen = {}

        def handler(request):
            seen["url"] = str(request.url)
            seen["body"] = json.loads(request.content)
            seen["notion_version"] = request.headers.get("Notion-Version")
            return httpx.Response(200, json={"id": "page-1", "url": "https://notion.so/page-1"})

        client = ne.NotionClient("fake-token", transport=httpx.MockTransport(handler))
        result = ne.NotionExporter().export(
            SAMPLE, "finance_dashboard", dry_run=False,
            client=client, parent_page_id="parent-1")
        client.close()

        self.assertFalse(result["dry_run"])
        self.assertEqual(result["page_id"], "page-1")
        self.assertTrue(seen["url"].endswith("/pages"))
        self.assertEqual(seen["notion_version"], ne.NOTION_VERSION)
        self.assertEqual(seen["body"]["parent"], {"page_id": "parent-1"})
        self.assertEqual(seen["body"]["properties"]["title"]["title"][0]["text"]["content"],
                         SAMPLE["title"])

    def test_no_token_is_an_error_not_a_silent_skip(self):
        with self.assertRaises(ne.NotionExporterError) as caught:
            ne.NotionClient("")
        self.assertIn("NOTION_INTEGRATION_TOKEN", str(caught.exception))

    def test_live_mode_requires_a_client_and_a_parent(self):
        with self.assertRaises(ne.NotionExporterError) as caught:
            ne.NotionExporter().export(SAMPLE, "finance_dashboard", dry_run=False)
        self.assertIn("NotionClient", str(caught.exception))

    def test_a_4xx_becomes_a_clean_error(self):
        client = ne.NotionClient(
            "fake-token",
            transport=httpx.MockTransport(
                lambda request: httpx.Response(400, text='{"message":"bad block"}')))
        with self.assertRaises(ne.NotionExporterError) as caught:
            ne.NotionExporter().export(SAMPLE, "finance_dashboard", dry_run=False,
                                       client=client, parent_page_id="p")
        client.close()
        self.assertIn("400", str(caught.exception))

    def test_the_token_is_never_in_the_error(self):
        client = ne.NotionClient("super-secret-token-value",
                                 transport=httpx.MockTransport(
                                     lambda request: httpx.Response(401, text="nope")))
        try:
            ne.NotionExporter().export(SAMPLE, "finance_dashboard", dry_run=False,
                                       client=client, parent_page_id="p")
        except ne.NotionExporterError as error:
            self.assertNotIn("super-secret-token-value", str(error))
        finally:
            client.close()


class GoldenSnapshotTest(unittest.TestCase):
    """A template change that alters output must be a visible diff, not a drift."""

    def test_rendering_the_fixture_reproduces_the_golden_tree(self):
        here = Path(__file__).resolve().parent
        fixture = here / "fixtures" / "notion"
        payload = json.loads((fixture / "finance_dashboard.input.json").read_text())
        expected = json.loads((fixture / "finance_dashboard.expected.json").read_text())
        actual = ne.NotionExporter().export(payload, "finance_dashboard", dry_run=True)["blocks"]
        self.assertEqual(actual, expected)

    def test_the_golden_file_is_a_valid_block_tree(self):
        here = Path(__file__).resolve().parent
        expected = json.loads(
            (here / "fixtures" / "notion" / "finance_dashboard.expected.json").read_text())
        ne.validate_blocks(expected)


class RegistrationTest(unittest.TestCase):
    def test_plugin_auto_registers(self):
        """The issue requires registration without touching main.py.

        Registration fills the class registry; instances only exist after a run
        creates them, so asserting on get_all_plugins() would test the wrong map.
        """
        from daemon.plugins import plugin_registry

        self.assertIn(ne.NotionExporterPlugin.name, plugin_registry._plugin_classes)

    def test_check_reports_the_templates_without_network(self):
        plugin = ne.NotionExporterPlugin({}, None)
        results = asyncio.run(plugin.check(context()))
        self.assertEqual(len(results), 1)
        self.assertEqual(results[0].status.value, "ok")
        self.assertIn("finance_dashboard.j2", results[0].details["templates"])


if __name__ == "__main__":
    unittest.main()
