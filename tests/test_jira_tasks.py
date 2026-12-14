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
# Append these tests to test_jira_tasks.py

import asyncio
import unittest
from unittest import mock

from daemon import jira_tasks as jt


class JiraHelpersTest(unittest.TestCase):
    def test_add_comment_creates_adf(self):
        calls = []

        def fake(method, path, payload=None, params=None):
            calls.append((method, path, payload))
            return {"id": "comment-123"}

        with mock.patch.object(jt, "_request", side_effect=fake):
            cid = asyncio.run(jt.add_comment("KAN-212", "Test comment body"))
        self.assertEqual(cid, "comment-123")
        self.assertEqual(calls[0][0], "POST")
        self.assertEqual(calls[0][1], "/issue/KAN-212/comment")
        self.assertIn("body", calls[0][2])
        self.assertEqual(calls[0][2]["body"]["type"], "doc")

    def test_assign_issue_sets_assignee(self):
        calls = []

        def fake(method, path, payload=None, params=None):
            calls.append((method, path, payload))
            return {}

        with mock.patch.object(jt, "_request", side_effect=fake):
            asyncio.run(jt.assign_issue("KAN-212", "acc-123"))
        self.assertEqual(calls[0][0], "PUT")
        self.assertEqual(calls[0][1], "/issue/KAN-212")
        self.assertEqual(calls[0][2]["fields"]["assignee"], {"id": "acc-123"})

    def test_get_issue_returns_full_fields(self):
        calls = []

        def fake(method, path, payload=None, params=None):
            calls.append((method, path, params))
            return {"key": "KAN-212", "fields": {"summary": "Test", "status": {"name": "To Do"}}}

        with mock.patch.object(jt, "_request", side_effect=fake):
            issue = asyncio.run(jt.get_issue("KAN-212"))
        self.assertEqual(issue["key"], "KAN-212")
        self.assertEqual(issue["fields"]["summary"], "Test")
        self.assertIn("fields", calls[0][2])

    def test_get_subtasks_returns_children(self):
        calls = []

        def fake(method, path, payload=None, params=None):
            calls.append((method, path, params))
            if calls[-1][2].get("nextPageToken"):
                return {"issues": [], "nextPageToken": None}
            return {
                "issues": [
                    {"key": "KAN-213", "fields": {"summary": "Sub 1", "status": {"name": "To Do"}, "issuetype": {"name": "Task"}}},
                    {"key": "KAN-214", "fields": {"summary": "Sub 2", "status": {"name": "Done"}, "issuetype": {"name": "Sub-task"}}},
                ],
                "nextPageToken": "page2"
            }

        with mock.patch.object(jt, "_request", side_effect=fake):
            subs = asyncio.run(jt.get_subtasks("KAN-212"))
        self.assertEqual(len(subs), 2)
        self.assertEqual(subs[0]["id"], "KAN-213")
        self.assertEqual(subs[0]["status"], "To Do")
        self.assertEqual(subs[1]["id"], "KAN-214")
        self.assertEqual(subs[1]["status"], "Done")
        self.assertEqual(len(calls), 2)

    def test_transition_to_reuses_set_status(self):
        calls = []

        def fake(method, path, payload=None, params=None):
            calls.append((method, path, payload))
            if method == "GET":
                return {"transitions": [{"id": "31", "to": {"name": "In Progress"}}]}
            return {}

        with mock.patch.object(jt, "_request", side_effect=fake):
            asyncio.run(jt.transition_to("KAN-212", "In Progress"))
        self.assertEqual(calls[0][0], "GET")
        self.assertEqual(calls[1][0], "POST")

    def test_is_parent_done_all_done_true(self):
        children = [
            {"status": "Done"}, {"status": "Done"}
        ]
        self.assertTrue(jt.is_parent_done(children))

    def test_is_parent_done_one_open_false(self):
        children = [
            {"status": "Done"}, {"status": "In Progress"}
        ]
        self.assertFalse(jt.is_parent_done(children))

    def test_is_parent_done_empty_false(self):
        self.assertFalse(jt.is_parent_done([]))

    def test_is_pickable_task_feature_task(self):
        self.assertTrue(jt.is_pickable_task({"type": "feature", "status": "To Do"}))
        self.assertTrue(jt.is_pickable_task({"type": "task", "status": "In Progress"}))
        self.assertTrue(jt.is_pickable_task({"type": "story", "status": "To Do"}))

    def test_is_pickable_task_excludes_subtask_epic(self):
        self.assertFalse(jt.is_pickable_task({"type": "subtask", "status": "To Do"}))
        self.assertFalse(jt.is_pickable_task({"type": "epic", "status": "To Do"}))
        self.assertFalse(jt.is_pickable_task({"type": "sub-task", "status": "To Do"}))

