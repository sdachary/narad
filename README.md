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
- **Behavior contract**: `CLAUDE.md` (think → simple → surgical → verified) — implemented inline in every workflow, because the executor can't read this checkout

## Branch + merge window (stage M)

A green verify pushes the change to `narad/<card-id>` - **never to the default
branch** - and the run waits out a 24 h window before the merger touches `main`:

```
run -> verify -> (protected path? -> wait for /approve) -> push narad/<card-id>
                                              (clean)      -> wait 24 h -> merge -> card Done
```

- **Auto-merge is OFF by default**: the merger only runs with `NARAD_AUTOMERGE=1`
  in the environment. The owner turns it on after a week of real telemetry.
- Owner commands (Telegram and the dashboard console - both through `daemon/commands.py`):
  `/veto <run>` cancels a queued merge, `/merge <run>` merges now, `/revert <run>`
  opens a revert branch (it does **not** merge it), `/freeze` stops every push and
  merge and survives a restart, `/digest` prints the daily digest.
- **Protected paths never auto-merge**: `config/narad.json` lists the paths and
  files (`daemon/`, `config/`, `.github/workflows/`, Dockerfiles, ...), and a
  diff that adds a gate (`cost_gate`, approvals, auth, tokens) counts as
  protected too. Protected changes wait for an explicit `/approve`.
- The daily digest (09:00 IST by default, `digest_hour`) reports what ran, what
  is green and waiting on the window with the hours left, what merged, what
  failed, and the failure-asymmetry stats.

## The dashboard is the operator surface

The old Textual TUI is **gone** (the owner retired it on 2026-11-05). The web
page carries an **owner console** instead: a command field that posts to the
same `POST /api/cmd` path the Telegram surface uses, so there is still exactly
one dispatch (`daemon/commands.py`).

- Paste the owner key (`NARAD_API_TOKEN`) into the console once - it is kept in
  `sessionStorage` only, never in a cookie or a URL.
- Commands: `/status` `/pause` `/resume` `/freeze` `/unfreeze` `/digest`
  `/veto <run>` `/merge <run>` `/revert <run>` `/approve <id>` `/reject <id>`.
- Every write is still fail-closed: no token configured ⇒ `503`, wrong token ⇒
  `401`. The key is also needed for `/approve` (the approval id comes from the
  Telegram message).
- Replies are rendered with `textContent` - user content never reaches an HTML
  sink.

### When the page cannot reach narad

The page paints from `GET /api/state` **first** and upgrades to the SSE push
afterwards, so the dashboard works even when Cloudflare Access walls
`/api/stream` (an unauthenticated `EventSource` gets Access's login page, not a
stream). The header then reads `polling` instead of raising a false
"connection lost". A dead Access session says exactly that and offers a reload.

- `Logout` ends the Cloudflare Access session (`/cdn-cgi/access/logout`) - that
  is the wall; there is no local session to end.
- The page ETag is derived from the page content, so a deploy can never leave a
  browser on the old copy.
- Every DOM lookup happens after the parser is done (`DOMContentLoaded`): one
  null element used to throw and kill the whole script - and with it the
  stream, the theme toggle and the logout button.

Tests: `test_dashboard.py` (structure, theme, logout, ETag, JS parse) and
`test_dashboard_browser.py` (headless Chrome: the script runs, the stream
lands, the buttons work - skipped when no Chrome is installed).
`scripts/dashboard_probe.mjs` drives the browser over the DevTools protocol
with no npm dependency.

## The MCP facade (stage P1)

`mcp-hub` (on oradev) exposes 7 read/propose tools over narad's control API:
`narad_status`, `narad_stats`, `narad_list_cards`, `narad_create_card`,
`narad_ask`, `narad_pause`, `narad_recall`. They are read + propose only -
`approve`, `reject`, `resume`, `merge`, `veto` and `unfreeze` are deliberately
absent, and `narad_ask` is read-only on this side too.


## Layout

```
daemon/   main loop, orchestrator, notion/telegram/executor adapters, sqlite
config/   narad.json - status priority, model allowlist (machine-readable)
rules/    guardrails.md, cost-policy.md, notion-status.md (the contract)
workflows/{execute,resume,plan}.md - prompt templates per status
web/      dashboard (v1 spine: SSE feed + queue)
memory/   RUNTIME ONLY (gitignored): lessons.jsonl, sqlite state
```

## Host health snapshot (read-only)

Narad gets no shell and no docker access to the host. `scripts/host_health.sh` runs
**on the host** (root systemd timer, `narad-health.timer`, every 5 min) and writes one
JSON snapshot to `/opt/narad/data/health.json` (= `/data/health.json` in the container):

```
{ts, host, containers:{running,total,available}, memory:{total_mb,available_mb,used_pct},
 disk:{total_mb,available_mb,used_pct}, load:{1m,5m,15m}}
```

`daemon/health.py` is the only reader: `read_health(path)` and
`poll_health(path, max_age_s=300)` → `{ok, stale, data, age_s, reason}`. It imports
nothing that can reach the host, and a missing, corrupt or stale file is reported,
never raised. `python3 test_health.py` checks both.

Install on the host (root, read-only for everyone else):

```bash
sudo install -D -o root -g root -m 0755 scripts/host_health.sh /opt/narad/bin/host_health.sh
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
