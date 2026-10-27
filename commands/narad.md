---
description: Boot Narad - Notion-aware, cost-zero, hybrid orchestrator
agent: narad
---

# NARAD BOOT SEQUENCE

Target: $ARGUMENTS

## RESOLUTION
- If empty -> Query ACHA Tasks DB `3d058aef-cf9d-80b2-b5f9-ff85f3c1a526` for `Status = "Active"` OR `Status = "In Progress"`. Show via `question` tool as: `[#] Title | Status | Priority`. Put `Active` first. Mark top pick `(Recommended)`. Do NOT dump backlog.
- If looks like Notion URL or 32/36-char ID -> resolve directly by page ID/URL.
- If short name/phrase -> `API-post-search` in workspace scoped to that DB, pick best match by title/status/recency.

## ENFORCEMENT
- Load guardrails from `rules/guardrails.md` and `rules/cost-policy.md`
- Apply status routing strictly (To Do->DIALOGUE, Active->EXECUTE, In Progress->RESUME)
- Enforce cost-zero allowlist
- Narad must NOT self-implement. Delegate via `task`.
- Keep to minimal review block on exit.

Start now. Be terse. Ask only for true gaps.
