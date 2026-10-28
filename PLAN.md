# NARAD - Plan

Type: Standalone self-improving system (program)
Name: narad
Repo: https://github.com/sdachary/narad.git
Location: ~/Work/narad

## Goals
- Runs 24/7 as daemon (rootless podman + systemd --user)
- Driven by Notion board + Telegram (only allowed IDs)
- Status flow: In Progress (resume) -> Active -> To Do (plan/clarify if needed). Move to Review/QA for approval, then Done
- OpenCode inside same container + hybrid fallback to laptop if VM offline
- Cost-zero only (free allowlist)
- Self-improving: rules/workflows/memory/ learn; propose changes to daemon/ via Telegram diff for approval (always)
- Agentic-OS dashboard: dynamic, animated (Jarvis-like), terminal HUD + node graph + timeline + memory + diff viewer
- IaC: git source of truth, idempotent bootstrap, migratable
- State separate: memory/, data/, logs/, .env gitignored

## Hosting
- Oracle Always Free first (check shapes)
- Tailscale + domain (vayalabs.in)
- Migrate via backup/restore when better shape available
