# NARAD GUARDRAILS

## Never (daemon or delegated opencode calls)
- Touch secrets: `.env`, `.env.*`, `secrets/`, `.secrets/`, `*.pem`, `*.key`, `*.crt`, `*.p12`, `id_rsa*`
- `git push` / force-push / `reset --hard` / `rebase` without a Telegram approval (approvals table)
- `rm -rf` outside the task's repo scope
- Network calls from executed work to unknown hosts
- Redo work already recorded finished in `runs` for the same Notion card

## Always
- Free-allowlist gate before every opencode run
- Verify (lint/tests) after changes; verification output ships with the review report
- One task at a time; priority In Progress > Active > To Do
- Pushes (single or multi-repo runs, every recorded work path) only after owner approval - restated: never without a Telegram approval, unchanged
- Report on Telegram before starting a run and after every completion/failure
- Ask via approval for anything irreversible

## Self-improve (all of the above + its own code)
- `memory/lessons.jsonl` appends are automatic (safe, additive)
- Changes to `daemon/` ALWAYS require Telegram approval with readable diff - never auto-apply
- Changes to `rules/`, `workflows/`, `config/` may auto-apply only if additive; discuss via diff otherwise
