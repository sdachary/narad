# JIRA KAN STATUS RULESET

Project: Jira Cloud `KAN` (VayaLabs) — https://vayalabs.atlassian.net

**Jira KAN is the single source of truth for all tasks.** GitHub Project #4 was
closed 2026-12-01 and is history only. Notion is decommissioned for task tracking.
The adapter is `daemon/jira_tasks.py` (Jira Cloud v3 REST, Basic auth).

## Status mapping (Jira -> narad canonical)
- Idea -> Backlog (ignored, not cold-pickable)
- To Do -> To Do (plan + clarify critical gaps only)
- In Progress -> In Progress (resume: git status/diff/log + comments; finish remaining items)
- In Review -> In Review (await human approval)
- Done -> Done (ignored unless Telegram says otherwise)

Options in `config/narad.json`: status_priority = ["In Progress", "Active", "To Do"],
status_running = "In Progress", status_done = "Done". Matching is case-insensitive
substring, so option-name drift does not break pickup.

## Transitions
- Running: issue moved to In Progress when picked up
- Done: only via Telegram `/approve <id>` on the review report (approvals table)
- Idea / Backlog / Done / Won't Do: ignored unless Telegram says otherwise

## Card shape
`fetch_open_tasks()` returns `{id: KAN-key, number, title, status, desc, repo, labels}`.
`repo` comes from the Jira component (fallback: matching label). A card is only
cold-pickable when it states a goal, a `Repo:` line, `Constraints:`, `Verify:` and
`Done:` — the shared validator in `daemon/cardcheck.py` enforces this.
