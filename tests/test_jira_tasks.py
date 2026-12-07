"""Offline checks for the Jira task-plane adapter (no network, no credentials)."""
import asyncio
import unittest
from unittest import mock

from daemon import jira_tasks as jt


ISSUE = {
    "key": "KAN-212",
    "fields": {
        "summary": "Fix Samsung TV Plus blocked by Pi-hole",
        "status": {"name": "In Progress"},
        "description": {"type": "doc", "version": 1, "content": [
            {"type": "paragraph", "content": [{"type": "text", "text": "Repo: acharylab-infrastructure"}]},
            {"type": "paragraph", "content": [{"type": "text", "text": "Verify: dig @10.0.1.10"}]},
        ]},
        "labels": ["pihole", "tv-privacy"],
        "components": [{"name": "acharylab-infrastructure"}],
    },
}


class JiraTasksTest(unittest.TestCase):
    def test_status_mapping_and_matching(self):
        self.assertEqual(jt.canonical_status("Idea"), "Backlog")
        self.assertEqual(jt.canonical_status("In Progress"), "In Progress")
        self.assertTrue(jt.status_matches(["In Progress"], "In Progress"))
        self.assertTrue(jt.status_matches(["To Do"], "To Do"))
        self.assertFalse(jt.status_matches(["In Progress"], "To Do"))

    def test_adf_text(self):
        text = jt._adf_text(ISSUE["fields"]["description"])
        self.assertIn("Repo: acharylab-infrastructure", text)
        self.assertIn("Verify: dig @10.0.1.10", text)

    def test_fetch_open_tasks_paginates_and_maps(self):
        calls = []

        def fake(method, path, payload=None, params=None):
            calls.append((method, path, dict(params or {})))
            if len(calls) == 1:
                return {"issues": [ISSUE], "nextPageToken": "page2"}
            return {"issues": [], "nextPageToken": None}

        with mock.patch.object(jt, "_request", side_effect=fake):
            tasks = asyncio.run(jt.fetch_open_tasks())
        self.assertEqual(len(calls), 2)
        self.assertEqual(calls[1][2].get("nextPageToken"), "page2")
        self.assertEqual(len(tasks), 1)
        card = tasks[0]
        self.assertEqual(card["id"], "KAN-212")
        self.assertEqual(card["number"], 212)
        self.assertEqual(card["status"], "In Progress")
        self.assertEqual(card["repo"], "acharylab-infrastructure")
        self.assertEqual(card["labels"], "pihole,tv-privacy")
        self.assertIn("Verify:", card["desc"])

    def test_set_status_picks_named_transition(self):
        calls = []

        def fake(method, path, payload=None, params=None):
            calls.append((method, path, payload))
            if method == "GET":
                return {"transitions": [
                    {"id": "11", "to": {"name": "To Do"}},
                    {"id": "31", "to": {"name": "In Progress"}},
                ]}
            return {}

        with mock.patch.object(jt, "_request", side_effect=fake):
            asyncio.run(jt.set_status(item_id="KAN-212", status="In Progress"))
        self.assertEqual(calls[0][1], "/issue/KAN-212/transitions")
        self.assertEqual(calls[1][2], {"transition": {"id": "31"}})

    def test_set_status_fails_closed_on_missing_transition(self):
        with mock.patch.object(jt, "_request", return_value={"transitions": []}):
            with self.assertRaises(RuntimeError):
                asyncio.run(jt.set_status(item_id="KAN-212", status="Done"))

    def test_create_task_payload_and_transition(self):
        calls = []

        def fake(method, path, payload=None, params=None):
            calls.append((method, path, payload))
            if method == "POST" and path == "/issue":
                return {"key": "KAN-999"}
            if method == "GET":
                return {"transitions": [{"id": "31", "to": {"name": "In Progress"}}]}
            return {}

        with mock.patch.object(jt, "_request", side_effect=fake):
            result = asyncio.run(jt.create_task(title="Demo", desc="body", status="In Progress",
                                                repo="narad"))
        self.assertEqual(result["id"], "KAN-999")
        fields = calls[0][2]["fields"]
        self.assertEqual(fields["project"], {"key": "KAN"})
        self.assertEqual(fields["components"], [{"name": "narad"}])
        self.assertEqual(calls[-1][2], {"transition": {"id": "31"}})


if __name__ == "__main__":
    unittest.main()
