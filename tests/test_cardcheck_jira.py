"""Cardcheck accepts Jira-authored cards (markdown sections + component repo)."""
import unittest

from daemon import cardcheck as cc

FEATURE_DESC = """
## Context
Build the thing.

## Repo / files
- Repo: **sampada** -> `worker/src/api/search.ts`

## Depends on
- KAN-270

## Estimate
L (2-3 days)

## Acceptance criteria
- [ ] returns ranked ids

## Verify
`npm test -- search.test.ts` green.

## Guardrails
Zero-cost only; session-scoped.
"""

SUBTASK_ONLY = "Parent KAN-316. Do the thing. Estimate M (1d)."


class CardcheckJiraTest(unittest.TestCase):
    def test_feature_with_sections_passes(self):
        ok, problems = cc.validate_card({
            "title": "[FE-1.5] Semantic transaction search",
            "desc": FEATURE_DESC,
            "repo": "sampada",
        })
        self.assertTrue(ok, problems)

    def test_missing_guardrails_blocks(self):
        desc = FEATURE_DESC.replace("## Guardrails", "## Notes")
        ok, problems = cc.validate_card({
            "title": "[FE-1.5] Semantic transaction search",
            "desc": desc,
            "repo": "sampada",
        })
        self.assertFalse(ok)
        self.assertTrue(any("constraints" in p for p in problems), problems)

    def test_component_repo_is_authoritative(self):
        # no Repo: line at all, but the component resolves it
        desc = FEATURE_DESC.replace("- Repo: **sampada** -> `worker/src/api/search.ts`", "")
        ok, problems = cc.validate_card({
            "title": "[FE-1.5] Semantic transaction search",
            "desc": desc,
            "repo": "sampada",
        })
        self.assertTrue(ok, problems)

    def test_unknown_component_falls_back_and_blocks(self):
        desc = FEATURE_DESC.replace("- Repo: **sampada** -> `worker/src/api/search.ts`", "")
        ok, problems = cc.validate_card({
            "title": "[FE-1.5] Semantic transaction search",
            "desc": desc,
            "repo": "not-a-repo",
        })
        self.assertFalse(ok)
        self.assertTrue(any("repos" in p for p in problems), problems)

    def test_subtask_without_sections_blocks(self):
        ok, problems = cc.validate_card({
            "title": "[FE-1.5.a] do a step",
            "desc": SUBTASK_ONLY,
            "repo": "sampada",
        })
        self.assertFalse(ok)


if __name__ == "__main__":
    unittest.main()
