"""KAN-385: Jira-native opencode execution is approval-gated and never auto-Done."""

import asyncio
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from daemon import jira_autonomous as ja  # noqa: E402


class FakeJira:
    def __init__(self):
        self.calls = []

    async def add_comment(self, key, body):
        self.calls.append(("comment", key, body))

    async def transition_to(self, key, status):
        self.calls.append(("status", key, status))


class FakeHub:
    def __init__(self):
        self.writes = []

    async def memory_write(self, key, value, namespace="narad"):
        self.writes.append((key, value, namespace))


class JiraAutonomousTest(unittest.TestCase):
    def setUp(self):
        self.task = ja.JiraTask(
            key="KAN-385",
            summary="Add a loopback gate",
            description="Repo: narad\nAdd a test and a short note.",
            component="narad",
        )
        self.hub = FakeHub()
        self.original_hub = ja.context_handoff.mcp_hub
        ja.context_handoff.mcp_hub = self.hub

    def tearDown(self):
        ja.context_handoff.mcp_hub = self.original_hub

    def test_brief_is_self_contained_and_names_the_repo(self):
        brief = ja.build_brief(self.task, "narad")
        self.assertIn("KAN-385", brief)
        self.assertIn("Repo: narad", brief)
        self.assertIn("Offline tests", brief)
        self.assertNotIn("ATLASSIAN_API_TOKEN", brief)

    def test_unapproved_run_only_plans_and_remembers(self):
        calls = []

        async def runner(*args, **kwargs):
            calls.append("runner")
            return ""

        result = asyncio.run(ja.execute_task(
            self.task, approved=False, runner=runner,
            repo_resolver=lambda task: "narad",
        ))
        self.assertEqual(result["state"], "awaiting_approval")
        self.assertEqual(calls, [])
        self.assertEqual(self.hub.writes[0][0], "jira_autonomous:KAN-385")

    def test_approved_green_run_pushes_and_moves_to_in_review(self):
        jira = FakeJira()
        pushed = []

        async def runner(*args, **kwargs):
            return "implemented"

        async def verifier(path):
            return "tests pass, green"

        result = asyncio.run(ja.execute_task(
            self.task, approved=True, runner=runner, verifier=verifier,
            repo_resolver=lambda task: "narad", path_for_area=lambda a: "/opt/narad",
            stage=lambda path: {"files": ["daemon/api.py"], "patch": "", "protected": False},
            push=lambda path, branch, message: pushed.append((path, branch, message)) or "abc123",
            jira=jira,
        ))
        self.assertEqual(result["state"], "pushed")
        self.assertEqual(pushed[0][1], "narad/kan-385")
        self.assertEqual(jira.calls[-1], ("status", "KAN-385", "In Review"))
        self.assertNotIn(("status", "KAN-385", "Done"), jira.calls)

    def test_red_verification_never_pushes(self):
        pushed = []

        async def runner(*args, **kwargs):
            return "implemented"

        async def verifier(path):
            return "tests FAIL"

        result = asyncio.run(ja.execute_task(
            self.task, approved=True, runner=runner, verifier=verifier,
            repo_resolver=lambda task: "narad", path_for_area=lambda a: "/opt/narad",
            push=lambda *args: pushed.append(args),
        ))
        self.assertEqual(result["state"], "verify_red")
        self.assertEqual(pushed, [])

    def test_protected_change_never_pushes(self):
        pushed = []

        async def runner(*args, **kwargs):
            return "implemented"

        async def verifier(path):
            return "green"

        result = asyncio.run(ja.execute_task(
            self.task, approved=True, runner=runner, verifier=verifier,
            repo_resolver=lambda task: "narad", path_for_area=lambda a: "/opt/narad",
            stage=lambda path: {"files": ["daemon/config.py"], "protected": True},
            push=lambda *args: pushed.append(args),
        ))
        self.assertEqual(result["state"], "protected")
        self.assertEqual(pushed, [])


if __name__ == "__main__":
    unittest.main()
