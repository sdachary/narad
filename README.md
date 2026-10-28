# NARAD

Standalone, self-improving automation system. Not an agent-in-TUI - a daemon driven
by the Notion board and commanded from Telegram, with an agentic-OS dashboard.

## How it works

```
Notion (ACHA Tasks) --poll--> orchestrator --> opencode executor (free models only)
                                   |                       |
                             Telegram reports/approvals <--+
                                   |
                        sqlite (runs/approvals/events) + lessons.jsonl (self-learning)
```

- **Board-driven**: In Progress -> resume, Active -> execute, To Do -> plan/clarify (see `rules/notion-status.md`)
- **Telegram-first**: reports, plans, review diffs, approvals (`/approve <id>`), `/pause` `/resume` `/status`
- **Self-improving**: every run ends in `memory/lessons.jsonl`; rule/config changes go through Telegram-diff approval
- **Cost-zero enforced**: free-allowlist gate fails closed (`daemon/config.py::cost_gate`)
- **Harbored**: rootless-friendly Containerfile; deployed on oradev via `acharylab-infrastructure/compose/oradev/narad/`

## Layout

```
daemon/   main loop, orchestrator, notion/telegram/executor adapters, sqlite
config/   narad.json - status priority, model allowlist (machine-readable)
rules/    guardrails.md, cost-policy.md, notion-status.md (the contract)
workflows/{execute,resume,plan}.md - prompt templates per status
web/      dashboard (v1 spine: SSE feed + queue)
memory/   RUNTIME ONLY (gitignored): lessons.jsonl, sqlite state
```

## Run locally

```bash
cp .env.example .env   # fill tokens
python3 -m daemon.main
```

## Migrate/move machines

State lives in `/data` (sqlite + memory) outside git. On a new VM:
`git clone` this repo + `acharylab-infrastructure` compose entry + restore
`/opt/narad` from the oradev backup repo. See infra repo README for the full path.

## Secrets

Never committed. Deployed as `/opt/narad/.env` (root 600) per the pihole pattern;
opencode auth.json provided via `/opt/narad/install-auth.sh` in the container.
