# Narad

Narad is a Notion-status driven, hybrid, cost-zero orchestrator for OpenCode.

## Philosophy
- Commander > Driver (Tony Stark + Jarvis)
- Objective first, discussion only when needed
- Resume if "In Progress"
- Execute if "Active"
- Clarify if "To Do"
- Hybrid (laptop + free cloud) but cost must be 0
- Review by exception

## Quick Start
1. `cd ~/Work/narad && ./scripts/sync.sh`
2. Merge `config/opencode.narad.jsonc.example` into `~/.config/opencode/opencode.jsonc`
3. `opencode reload`
4. In OpenCode: `/narad` or `/narad <Notion URL/title>`

## Maintain
```bash
git -C ~/Work/narad remote add origin <your-repo-url>
git -C ~/Work/narad branch -M main
git -C ~/Work/narad push -u origin main
```

## Guardrails
See `rules/guardrails.md`, `rules/cost-policy.md`, `rules/notion-status.md`
