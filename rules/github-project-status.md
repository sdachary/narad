# GITHUB PROJECT STATUS RULESET

Project: GitHub Project #4 "AcharyLab Project Tracker" (user sdachary)
Project ID: PVT_kwHOBtKY8s4BsU13
Status field ID: PVTSSF_lAHOBtKY8s4BsU13zhqjgRE
Status options: Backlog, Todo, In Progress, Done

**GitHub Project #4 is the single source of truth for all tasks.**
Notion is decommissioned — do not read from or write to Notion.

## Priority (machine copy in config/narad.json: status_priority)
1. **In Progress** -> resume: read git status/diff/log + comments + checklist; finish remaining items only
2. **Todo** -> plan + clarify ONLY critical gaps on Telegram (scout model); do NOT self-start

## Transitions
- Running: issue moved to In Progress when picked up
- Done: only via Telegram `/approve <id>` on the review report (approvals table)
- Backlog / Done / Won't Do: ignored unless Telegram says otherwise

## Matching
Statuses matched case-insensitively by substring (`status_priority` entries) so
option-name drift ("Todo" vs "To Do") does not break pickup.
