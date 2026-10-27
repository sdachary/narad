# NOTION STATUS RULESET

DB: 3d058aef-cf9d-80b2-b5f9-ff85f3c1a526

## MAPPING
| Status | Mode | Intent |
| --- | --- | --- |
| To Do | DIALOGUE | Clarify goal+plan+AC only. Don't code. Lock then execute. |
| Active | EXECUTE | Go now. Follow checklist strictly. |
| In Progress | RESUME | Git diff + comments first. Finish remaining only. |
| Blocked | GUARD | Don't proceed. Ask for unblock or switch task. |
| Done | GUARD | Read-only. Only act on explicit "reopen". |
| Cancelled | GUARD | Ignore unless explicitly told. |

## EXTRACTION
Always fetch: title, status, priority, assignee, checklist, description, comments (last 3), relations.
