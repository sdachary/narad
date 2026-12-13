# Narad

**Owner-only AGI control plane** for Vaya Labs. Runs on **oradev**. Watches CI, services, host health, streams live events over SSE, and gives the owner one browser dashboard for status, a lightweight campus map, and an approval queue. Task tracking lives in Jira (`KAN`); Notion is retired.

Narad does **not** serve customers. Vaya Labs (`vayalabs.in`) handles marketing, pricing, checkout, and payment. Narad only manages entitlements and licences for Vaya Labs products.

## What it does today

- **Service Status** — the landing tab. Per-service SVG pulses, Gatus-style uptime strips (last 60 checks), 7-day uptime, persisted check history in `localStorage`, live SSE updates with reconnect indicator. Data comes from narad's own health plugin, not a second monitoring stack.
- **Campus** — lightweight 2D zone map (Compute / Applications / Infrastructure / Edge & Ops) with room pulses driven by live health. No WebGL; the old Three.js tower was removed.
- **Needs You** — owner approvals for protected actions (revert, freeze, lift-freeze) using single-use nonces plus an explicit `CONFIRM`.
- **Chat** — streams answers from `/api/ask/stream` with `/api/ask` JSON fallback; mutate intents are refused in chat.
- **Monitoring plugins** — GitHub/GitLab CI, Kubernetes, system metrics, logs, secrets, certificates and HTTP health checks. Discovered dynamically from `daemon/plugins/`.
- **Alerts** — deduplicated Telegram notifications; structured JSON logs (optional OTLP signal).
- **Task plane** — `daemon/jira_tasks.py` calls Jira Cloud REST (KAN project) with ATLASSIAN_EMAIL + ATLASSIAN_API_TOKEN. GitHub Project #4 is closed history; Jira KAN is the single source of truth for tasks.
- **Licence & entitlement** — Ed25519 offline verification, monthly phone-home + 5-day grace, admin API for issue/revoke/extend, service-to-service entitlement check for chitragupta (tenant #1).
- **Self-evolution** — proposes rule/plugin/arch changes via PR + Telegram digest; owner approves major changes.

## Live endpoints (owner-only, Cloudflare Access)

| Surface | URL |
|---|---|
| Dashboard | `https://narad.vayalabs.in/shell/` |
| Health | `https://narad.vayalabs.in/api/healthz` |
| State snapshot | `https://narad.vayalabs.in/api/collider/state` |
| SSE stream | `https://narad.vayalabs.in/api/stream` |
| Entitlement (chitragupta) | `POST https://narad.vayalabs.in/api/entitlement` (X-Admin-Token) |
| Licence admin | `POST /api/license/{issue,validate,revoke,extend,health}` (X-Admin-Token) |
| Container | `http://127.0.0.1:8082` on oradev |

The static shell is served by Cloudflare Pages; `functions/` proxies `/api/*` to the origin through a Cloudflare Access service token. The `narad-cloudflared` tunnel container must be running or APIs return 530.

## Deploy

The canonical working copy is **`/opt/narad` on oradev** (see [CANONICAL.md](CANONICAL.md)). There is no local clone.

```bash
# on oradev, as ubuntu with passwordless sudo
cd /opt/narad
sudo -n git pull --ff-only origin main
sudo -n docker compose up -d --build narad
```

Cloudflare Pages deploys automatically from `main` through the Git integration for
`sdachary/narad`. The build command is blank and the output directory is `web`
(`pages_build_output_dir` in `wrangler.toml`); Pages Functions stay at the
repository root. Production is `https://narad.vayalabs.in`; the project hostname
is `narad-7hc.pages.dev`. No Cloudflare API token is required for production
Pages deployments.

## Develop and verify on oradev

```bash
cd /opt/narad
.venv/bin/python -m pytest tests/ -q
for f in $(find web/shell -name '*.js' -not -path '*/dist/*'); do node --check "$f"; done
sudo -n git add -A && sudo -n git commit -m "..." && sudo -n git push origin main
```

Config lives in `config/narad.json` (status priorities, repos, merge tiers, caps) and `config/narad.yaml` (plugin settings). Secrets are in `/opt/narad/.env`; `.env` and `data/` are untracked.

## Docs

- [DESIGN.md](DESIGN.md) — visual system (Butler warm palette, Sora + JetBrains Mono, terracotta accent)
- [NARAD-DECISIONS.md](NARAD-DECISIONS.md) — architecture decision records
- [ARCHITECTURE-NOTES.md](ARCHITECTURE-NOTES.md) — daemon module split
- [EVENT_SOURCING.md](EVENT_SOURCING.md) — SQLite + JSONL + typed stream events
- [CONTRIBUTING-SECURITY.md](CONTRIBUTING-SECURITY.md) — Cloudflare token rotation, OIDC status
- [license/README.md](license/README.md) — licence-key Worker (issue/validate, D1, offline grace)
- [docs/SETUP.md](docs/SETUP.md) — customer setup: a fresh machine to a published Notion page
- [docs/TEMPLATE_AUTHORING.md](docs/TEMPLATE_AUTHORING.md) — adding a Notion template
- [docs/SECURITY.md](docs/SECURITY.md) — no-egress, PII and audit guarantees, and the tests that enforce them
- [docs/DELIVERY.md](docs/DELIVERY.md) — the paid tiers and how the purchase webhook delivers them
- [docs/EMBEDDINGS.md](docs/EMBEDDINGS.md) — the finance embeddings model (Pro tier)
- [logs/session.md in the wiki](https://github.com/sdachary/acharylab-knowledge) — session history

## Notes

- Notion was decommissioned in November 2026. Do not add Notion tokens or MCP servers.
- Jira (`KAN`) is the task source of truth; GitHub Project #4 is closed history.
- The 3D Three.js campus, design prototypes and temporary debug scripts were removed; see git history if needed.
- **Commerce surface (pricing, checkout, Razorpay, Gumroad, provisioner) moved to `vayalabs-commerce` repo. Narad is owner-only.**

Source-available licence — see [LICENSE](LICENSE). You may use and modify it; you may not resell the core.
