"""KAN-409: the Jira job service runs allowlisted argv only and never auto-Dones."""

import asyncio
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from daemon.plugins import jobs  # noqa: E402

ALLOWLIST = {
    "defaults": {"timeout": 900, "approval_required": True},
    "repos": {
        "fno": {
            "cwd": "/tmp/work/fno",
            "sops_secret_group": "fno",
            "protected_paths": [".github/"],
            "jobs": {
                "research count": {
                    "argv": ["python", "scripts/research_pipeline.py", "--count-only"],
                },
                "research evaluate": {
                    "argv": ["python", "scripts/research_pipeline.py", "--skip-fetch"],
                    "verify_argv": ["python", "scripts/verify_research.py"],
                },
                "research window": {
                    "argv": ["python", "scripts/research_pipeline.py",
                             "--start", "{start}", "--end", "{end}"],
                },
            },
        }
    },
}


def card(key="KAN-410", desc="Repo: fno\nCommand: research count",
         labels=("oradev-job",), status="To Do"):
    return {"id": key, "title": "fno research", "desc": desc,
            "labels": ",".join(labels), "status": status}


class FakeJira:
    def __init__(self, cards=None):
        self.cards = cards or []
        self.comments = []
        self.labels = []
        self.statuses = []
        self.fail_transitions = set()

    async def fetch_open_tasks(self):
        return list(self.cards)

    async def add_comment(self, key, body):
        self.comments.append((key, body))

    async def transition_to(self, key, status):
        if status in self.fail_transitions:
            raise RuntimeError(f"no transition to {status}")
        self.statuses.append((key, status))

    async def add_label(self, key, label):
        self.labels.append((key, label))


class FakeProc:
    def __init__(self, returncode=0, stdout="", stderr=""):
        self.returncode = returncode
        self.stdout = stdout
        self.stderr = stderr


class JobsTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.jobs_dir = Path(self.tmp.name)
        self._env = os.environ.get("NARAD_JOBS_DIR")
        os.environ["NARAD_JOBS_DIR"] = str(self.jobs_dir)

    def tearDown(self):
        if self._env is None:
            os.environ.pop("NARAD_JOBS_DIR", None)
        else:
            os.environ["NARAD_JOBS_DIR"] = self._env
        self.tmp.cleanup()

    # ---------------------------------------------------------- allowlist

    def test_unknown_repo_is_refused(self):
        job, reason = jobs.resolve_job(ALLOWLIST, "sadhan", "research count")
        self.assertIsNone(job)
        self.assertIn("not in the allowlist", reason)

    def test_unknown_command_is_refused(self):
        job, reason = jobs.resolve_job(ALLOWLIST, "fno", "rm -rf /")
        self.assertIsNone(job)
        self.assertIn("not allowlisted", reason)

    def test_args_fill_the_template_and_must_all_be_used(self):
        job, _ = jobs.resolve_job(ALLOWLIST, "fno", "research window",
                                  ["2024-07-05", "2026-12-16"])
        self.assertEqual(job.argv,
                         ("python", "scripts/research_pipeline.py",
                          "--start", "2024-07-05", "--end", "2026-12-16"))
        job, reason = jobs.resolve_job(ALLOWLIST, "fno", "research window", ["2024-07-05"])
        self.assertIsNone(job)
        self.assertIn("missing argument", reason)
        job, reason = jobs.resolve_job(ALLOWLIST, "fno", "research window",
                                       ["2024-07-05", "2026-12-16", "extra"])
        self.assertIsNone(job)
        self.assertIn("not used", reason)

    def test_command_in_the_issue_is_never_executed_as_argv(self):
        job, reason = jobs.resolve_job(ALLOWLIST, "fno", "python -c 'import os'")
        self.assertIsNone(job)
        self.assertIn("not allowlisted", reason)

    # ------------------------------------------------------------- secrets

    def test_secret_is_in_the_environment_never_in_the_argv(self):
        job, _ = jobs.resolve_job(ALLOWLIST, "fno", "research count")
        os.environ["UNRELATED_SECRET"] = "leak"
        try:
            cmd = jobs.build_command(job, {"ORACLE_PASSWORD": "s3cr3t"})
        finally:
            os.environ.pop("UNRELATED_SECRET", None)
        self.assertEqual(cmd.argv, ("python", "scripts/research_pipeline.py", "--count-only"))
        self.assertNotIn("s3cr3t", cmd.describe())
        self.assertNotIn("s3cr3t", json.dumps(cmd.plan()))
        self.assertEqual(cmd.env["ORACLE_PASSWORD"], "s3cr3t")
        self.assertNotIn("UNRELATED_SECRET", cmd.env)

    def test_secret_group_is_decrypted_at_call_time(self):
        captured = {}

        def fake_run(cmd, **kwargs):
            captured["cmd"] = cmd
            return FakeProc(stdout="ORACLE_USER=fno_app\nORACLE_PASSWORD=pw\n"
                                   "sops_mac=abc\n")

        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "fno.env").write_text("encrypted")
            env = jobs.load_secret_group("fno", directory=d, runner=fake_run)
        self.assertEqual(captured["cmd"][0], "sops")
        self.assertEqual(env.get("ORACLE_USER"), "fno_app")
        self.assertNotIn("sops_mac", env)

    def test_missing_secret_group_fails_closed(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(RuntimeError):
                jobs.load_secret_group("nope", directory=d)

    # -------------------------------------------------------------- runner

    def test_protected_path_change_stops_the_job(self):
        def fake_run(cmd, **kwargs):
            return FakeProc(stdout=" M .github/workflows/research-train.yml\n M notes.md\n")

        touched = jobs.dirty_protected("/tmp/work/fno", (".github/",), runner=fake_run)
        self.assertEqual(touched, [".github/workflows/research-train.yml"])

    def test_red_verify_is_never_ok(self):
        job, _ = jobs.resolve_job(ALLOWLIST, "fno", "research evaluate")

        def fake_run(cmd, **kwargs):
            if "verify_research.py" in cmd[-1]:
                return FakeProc(returncode=1, stdout="VERIFY FAILED: 0 labels")
            return FakeProc(stdout="{\"state\": \"blocked\"}")

        result = jobs.run_job(job, {}, runner=fake_run)
        self.assertEqual(result["state"], "verify_red")
        self.assertEqual(result["verify"]["rc"], 1)

    def test_green_run_keeps_the_real_counts(self):
        job, _ = jobs.resolve_job(ALLOWLIST, "fno", "research evaluate")

        def fake_run(cmd, **kwargs):
            if "verify_research.py" in cmd[-1]:
                return FakeProc(stdout="labels: 86\nfrozen_test model: baseline brier: 0.0\n")
            return FakeProc(stdout='{"diagnostics": {"labels": 86, "chains_in_window": 936}}')

        result = jobs.run_job(job, {}, runner=fake_run)
        self.assertEqual(result["state"], "ok")
        self.assertIn("86", result["stdout"])
        self.assertIn("brier", result["verify"]["stdout"])

    # --------------------------------------------------------------- cycle

    def test_missing_approval_never_claims(self):
        jira = FakeJira([card(labels=("oradev-job",))])
        started = []
        outcome = asyncio.run(jobs.claim_and_start(
            jira, ALLOWLIST, starter=lambda: started.append("started")))
        self.assertEqual(outcome["state"], "idle")
        self.assertEqual(started, [])
        self.assertEqual(jira.statuses, [])
        self.assertIn(("KAN-410", jobs.AWAITING_LABEL), jira.labels)

    def test_approved_job_is_claimed_and_the_oneshot_started(self):
        jira = FakeJira([card(labels=("oradev-job", jobs.APPROVAL_LABEL))])
        started = []
        outcome = asyncio.run(jobs.claim_and_start(
            jira, ALLOWLIST, starter=lambda: started.append("started")))
        self.assertEqual(outcome["state"], "claimed")
        self.assertEqual(jira.statuses, [("KAN-410", "In Progress")])
        self.assertEqual(started, ["started"])
        claim = json.loads((self.jobs_dir / "current.json").read_text())
        self.assertEqual(claim["key"], "KAN-410")
        self.assertEqual(claim["job"]["argv"],
                         ["python", "scripts/research_pipeline.py", "--count-only"])

    def test_transition_failure_still_claims_an_approved_job(self):
        jira = FakeJira([card(labels=("oradev-job", jobs.APPROVAL_LABEL))])
        jira.fail_transitions.add("In Progress")
        started = []
        outcome = asyncio.run(jobs.claim_and_start(
            jira, ALLOWLIST, starter=lambda: started.append("started")))
        self.assertEqual(outcome["state"], "claimed")
        self.assertEqual(started, ["started"])

    def test_in_progress_job_does_not_need_a_no_op_transition(self):
        jira = FakeJira([card(labels=("oradev-job", jobs.APPROVAL_LABEL),
                              status="In Progress")])
        started = []
        outcome = asyncio.run(jobs.claim_and_start(
            jira, ALLOWLIST, starter=lambda: started.append("started")))
        self.assertEqual(outcome["state"], "claimed")
        self.assertEqual(jira.statuses, [])
        self.assertEqual(started, ["started"])

    def test_claim_marker_prevents_a_second_run(self):
        jira = FakeJira([card(labels=("oradev-job", jobs.APPROVAL_LABEL))])
        started = []
        asyncio.run(jobs.claim_and_start(
            jira, ALLOWLIST, starter=lambda: started.append("started")))
        (self.jobs_dir / "current.json").unlink()
        outcome = asyncio.run(jobs.claim_and_start(
            jira, ALLOWLIST, starter=lambda: started.append("started")))
        self.assertEqual(outcome["state"], "idle")
        self.assertEqual(started, ["started"])

    def test_not_allowlisted_job_is_labelled_and_never_claimed(self):
        jira = FakeJira([card(desc="Repo: fno\nCommand: deploy prod",
                              labels=("oradev-job", jobs.APPROVAL_LABEL))])
        started = []
        asyncio.run(jobs.claim_and_start(jira, ALLOWLIST,
                                         starter=lambda: started.append("x")))
        self.assertEqual(started, [])
        self.assertEqual(jira.statuses, [])
        self.assertIn(("KAN-410", jobs.INVALID_LABEL), jira.labels)

    def test_result_is_commented_with_counts_and_moved_to_in_review_only(self):
        jira = FakeJira()
        result = {"key": "KAN-410", "state": "ok", "rc": 0,
                  "stdout": '{"diagnostics": {"labels": 86, "chains_in_window": 936}}',
                  "stderr": "",
                  "verify": {"rc": 0,
                             "stdout": "labels: 86\nfrozen_test model: baseline brier: 0.0"},
                  "job": {"repo": "fno", "name": "research evaluate",
                          "cwd": "/opt/narad/work/fno"}}
        (self.jobs_dir / "result-KAN-410.json").write_text(json.dumps(result))
        asyncio.run(jobs.finalize(jira))
        self.assertEqual(len(jira.comments), 1)
        body = jira.comments[0][1]
        self.assertIn("86", body)
        self.assertIn("brier", body)
        self.assertIn("chains_in_window", body)
        self.assertEqual(jira.statuses, [("KAN-410", "In Review")])
        self.assertNotIn(("KAN-410", "Done"), jira.statuses)

    def test_finalize_retries_transition_without_duplicate_evidence(self):
        jira = FakeJira()
        jira.fail_transitions.add("In Review")
        result = {"key": "KAN-410", "state": "ok", "rc": 0,
                  "stdout": '{"diagnostics": {"labels": 86}}', "stderr": "",
                  "job": {"repo": "fno", "name": "research evaluate",
                          "cwd": "/opt/narad"}}
        result_path = self.jobs_dir / "result-KAN-410.json"
        result_path.write_text(json.dumps(result))

        first = asyncio.run(jobs.finalize(jira))
        second = asyncio.run(jobs.finalize(jira))
        self.assertEqual(len(jira.comments), 1)
        self.assertIn("transition:", first[0]["error"])
        self.assertIn("transition:", second[0]["error"])
        self.assertTrue(result_path.exists())

        jira.fail_transitions.clear()
        asyncio.run(jobs.finalize(jira))
        self.assertEqual(len(jira.comments), 1)
        self.assertEqual(jira.statuses, [("KAN-410", "In Review")])
        self.assertTrue((self.jobs_dir / "done" / "result-KAN-410.json").exists())

    def test_evidence_comment_never_carries_a_secret(self):
        result = {"state": "ok", "rc": 0, "stdout": "count 936", "stderr": "",
                  "plan": {"command": "python scripts/research_pipeline.py --count-only"},
                  "job": {"repo": "fno", "name": "research count", "cwd": "/w"}}
        body = jobs.evidence_comment("KAN-410", result["job"], result)
        self.assertIn("count 936", body)
        self.assertNotIn("ORACLE_PASSWORD", body)


if __name__ == "__main__":
    unittest.main()
