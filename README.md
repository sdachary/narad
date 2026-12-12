# Narad

A self-hosted security and DevOps observer running on **oradev**. It watches CI, services and host health, streams live events over SSE, and gives the owner one browser dashboard for status, a lightweight campus map, and an approval queue. Task tracking lives in Jira (`KAN`); Notion is retired.

## What it does today

- **Service Status** — the landing tab. Per-service SVG pulses, Gatus-style uptime strips (last 60 checks), 7-day uptime, persisted check history in `localStorage`, live SSE updates with reconnect indicator. Data comes from narad's own health plugin, not a second monitoring stack.
- **Campus** — lightweight 2D zone map (Compute / Applications / Infrastructure / Edge & Ops) with room pulses driven by live health. No WebGL; the old Three.js tower was removed.
- **Needs You** — owner approvals for protected actions (revert, freeze, lift-freeze) using single-use nonces plus an explicit `CONFIRM`.
- **Chat** — streams answers from `/api/ask/stream` with `/api/ask` JSON fallback; mutate intents are refused in chat.
- **Monitoring plugins** — GitHub/GitLab CI, Kubernetes, system metrics, logs, secrets, certificates and HTTP health checks. Discovered dynamically from `daemon/plugins/`.
- **Alerts** — deduplicated Telegram notifications; structured JSON logs (optional OTLP signal).
- **Task plane** — `daemon/jira_tasks.py` calls Jira Cloud REST (KAN project) with ATLASSIAN_EMAIL + ATLASSIAN_API_TOKEN. GitHub Project #4 is closed history; Jira KAN is the single source of truth for tasks.

## Live endpoints

| Surface | URL |
|---|---|
| Dashboard | `https://narad.vayalabs.in/shell/` (Cloudflare Access) |
| Health | `https://narad.vayalabs.in/api/healthz` |
| State snapshot | `https://narad.vayalabs.in/api/collider/state` |
| SSE stream | `https://narad.vayalabs.in/api/stream` |
| Container | `http://127.0.0.1:8082` on oradev |

The static shell is served by Cloudflare Pages; `functions/` proxies `/api/*` to the origin through a Cloudflare Access service token. The `narad-cloudflared` tunnel container must be running or APIs return 530.

## Deploy

The canonical working copy is **`/opt/narad` on oradev** (see [CANONICAL.md](CANONICAL.md)). There is no local clone.

```bash
# on oradev, as ubuntu with passwordless sudo
cd /opt/narad
sudo -n git pull --ff-only origin main
sudo -n docker compose up -d --build narad

# refresh the Cloudflare Pages shell: copy web/. + functions to a writable temp dir
rm -rf /tmp/narad_pages && mkdir -p /tmp/narad_pages
cp -a web/. functions /tmp/narad_pages/
cd /tmp/narad_pages
set -a; source /tmp/cf.env; set +a            # CF token from SOPS cloudflare.env
npx wrangler pages deploy . --project-name narad --branch main
```

Deploying only `web/` drops the Functions (APIs 404); including `wrangler.toml` makes wrangler deploy an empty `web/web`. Both assets and functions must be at the deploy root.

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

Source-available licence — see [LICENSE](LICENSE). You may use and modify it; you may not resell the core.
