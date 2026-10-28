# NOTION STATUS RULESET

DB: 3d058aef-cf9d-80b2-b5f9-ff85f3c1a526
data_source: 3d058aef-cf9d-8014-b60d-000ba7a410c3

## Priority (machine copy in config/narad.json: status_priority)
1. **In Progress** -> resume: read git status/diff/log + comments + checklist; finish remaining items only
2. **Active** -> execute immediately with full context from the card
3. **To Do** -> plan + clarify ONLY critical gaps on Telegram (scout model); do NOT self-start

## Transitions
- Running: card is marked In Progress when picked up
- Done: only via Telegram `/approve <id>` on the review report (approvals table)
- Done/Blocked/Cancelled: ignored unless Telegram says otherwise

## Matching
Statuses matched case-insensitively by substring (`status_priority` entries) so Notion
select-name drift ("Not started" vs "To Do") does not break pickup.
