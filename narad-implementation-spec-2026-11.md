---
project: narad, mcp-hub
type: implementation-spec
status: ready-for-opencode
date: 2026-11-04
source: narad-master-brief-2026-11.md (decisions below were chosen by the owner, 2026-11-04)
---

# NARAD + MCP-HUB: implementation spec

## 0. How to use this file (instructions for opencode)

- Work **stage by stage, in order**. One stage = one or more small PRs/commits. Do not start a stage until the previous stage's acceptance checks pass.
- Tasks marked **BLOCKED-ON-HOST** need oradev to be reachable. If it is not, do the code-only parts, skip the rest, and say so in the report.
- Every task has an **Accept** line. A task is not done until it passes. Prefer no-network unit tests (`test_*.py`) for logic.
- **No new dependencies** unless a task says so. `httpx` + stdlib only.
- **Never** write secret values into any file, commit, log or report. Reference env var names and file paths only.
- Anything under the **protected paths** (section 2) goes through the owner approval gate. Never auto-merge it.
- If a task conflicts with an invariant in section 2, the invariant wins. Stop and report the conflict instead of working around it.

## 1. Decisions (locked by owner)

| # | Topic | Decision |
|---|---|---|
| D1 | Push policy | **C**: verify-green work goes to a `narad/<card-id>` branch; daily digest; auto-merge to main after a 24h veto window. `daemon/` changes always need explicit approval. |
| D2 | Exposure | **Cloudflare Tunnel + Cloudflare Access**. Outbound `cloudflared`; no inbound :80/:443 on the origin. |
| D3 | MCP facade scope | **Read + propose only.** `approve`, `reject`, `resume` are never exposed through the hub. |
| D4 | Host | **Diagnose first, then zram + earlyoom + cgroup caps.** No migration or second node yet. |
| D5 | Jarvis surface (month one) | **opencode + hub** (P0 then P1). Telegram stays approval/digest channel. |
| D6 | Scoping gate | **Both sides**, via one shared validator so the rules cannot drift. |
| D7 | Memory | **Hub `memory.db` is the source of truth.** Narad keeps `lessons.jsonl` only as a local outbox. |
| D8 | Monitoring | **Dead-man's switch + dual-endpoint probe**, plus the SSE buffering fix. |

### Reconciliations (read these; they refine D3, D6 and D7)

- **D6:** "both sides" is implemented as a single validator function (`daemon/cardcheck.py`) that narad enforces at `pick_next` (hard block) and that the hub's `narad_create_card` calls through narad's API (advisory feedback to the caller). One implementation, two call sites.
- **D7:** the one-arrow rule (hub to narad only; narad never calls the hub) still holds. So the hub **pulls**: a hub-side timer reads narad's lessons via the control API and writes them into `memory.db`. Narad appends to `lessons.jsonl` (the outbox, needed so lessons survive when the hub is down), the hub acknowledges ingestion, and narad may prune acknowledged lines. For reading memory back, narad uses the file bridge (`/data/context.json`, written by the hub timer, used only if younger than 6h). Narad does not depend on the hub being up.
- **D3:** `narad_pause` (the fail-safe direction) is allowed through the hub. `narad_resume` is not. `narad_create_card` creates cards in status **Proposed**, which `pick_next` never picks. Only the owner promotes a card to To Do.

## 2. Invariants (enforced in code, covered by tests)

- **C1** Cost zero: free-allowlist models only; `cost_gate()` raises before any spawn (fail-closed). Unchanged.
- **C2 (amended)**: No push or merge to a protected branch (`main`) happens without either (a) explicit owner approval, or (b) the D1 path: the change lives on a `narad/<card-id>` branch, verify is green, the 24h window has elapsed, nobody vetoed, narad is not frozen, and the diff touches **no protected path**. Narad's own code is never changed without explicit approval.
- **C3** One brain always reachable (oradev 24/7). Unchanged.
- **I4** One-arrow: hub to narad only. Narad is never an MCP client and has no ssh/docker/host reach.
- **I5** One work-claiming component: the narad orchestrator. Hub tools store, query, or propose; they never claim or execute work.
- **I6** Any path that bypasses `cost_gate()` or the approval gate is a bug by construction.

**Protected paths** (never auto-merged; always owner-approved): `daemon/`, `config/` (including `narad.json` and the model allowlist), `Dockerfile*`, `docker-compose*`, `.github/workflows/`, and any file defining `cost_gate`, approvals, or auth.

## 3. Stage H: host recovery and hardening (BLOCKED-ON-HOST)

Goal: oradev stays up and responsive under load. Measure before changing anything.

- **H0 Recover.** Owner reboots oradev from the OCI console (or uses the serial console). This is a manual step. Report once SSH works.
- **H1 Evidence.** Collect and save to `wiki/ops/oradev-oom-2026-11.md` (no secrets): `free -m`, `dmesg -T | grep -iE 'oom|killed process'`, `cat /proc/pressure/{memory,cpu,io}`, `docker stats --no-stream`, `systemctl --failed`, uptime and last-boot reason, `journalctl -k -b -1 | tail -200`.
  - **Accept:** the doc states the most likely cause (OOM, I/O stall, or other) with the evidence lines quoted.
- **H2 Swap and OOM guard.** Enable zram (about 50% of RAM, zstd) and `earlyoom` (protect `sshd`, `tailscaled`, `dockerd`; prefer to kill `opencode`/`bun` children). Persist across reboot.
  - **Accept:** after reboot `swapon --show` shows zram and `systemctl is-active earlyoom` is `active`.
- **H3 Caps.** Give the opencode subprocess its own memory ceiling (a cgroup or systemd slice, or Docker `--memory` with `--memory-swap`) below the container cap, so a runaway executor cannot starve sshd. Keep the daemon cap at 512m unless H1 shows it is too low.
  - **Accept:** a deliberate memory hog in the executor slice is killed while `ssh oradev` stays responsive (test once, document result).
- **H4 Reconcile the firewall docs.** Run `ss -tlnp`, `iptables -S DOCKER-USER`, `ufw status verbose` on the host and an external port scan from oradb. Update `PORTS.md` and the old "22 only" docs to match **live reality**. Note that Docker-published ports bypass UFW; only DOCKER-USER filters them.
  - **Accept:** `PORTS.md` lists each listening port with owner service and exposure (public / tailnet / loopback), and matches the scan.
- **H5 (decision gate, no code).** After a week of H2/H3, if OOM or PSI stalls persist, report that and ask the owner whether to move to an Ampere A1 shape. Do not migrate on your own.

## 4. Stage P0: the contract (code-only, can start while the host is down)

- **P0.1 `daemon/commands.py`** is the single dispatch path. Extract the dispatch from `intent.py` into `commands.py` with a registry of actions: `approve, reject, status, pause, resume, pick, help, freeze, unfreeze, veto, merge, revert, digest`. Telegram, webui (dashboard console) and the future MCP facade all call it. `approve/reject` must still go through `resolve()`.
  - **Accept:** `test_commands.py` (no network) asserts Telegram-intent and HTTP routes produce identical state changes and identical events for the same action.
- **P0.2 `daemon/auth.py`.** Read `NARAD_API_TOKEN` from env. Constant-time compare (`hmac.compare_digest`). If the variable is unset, all POST routes return 503 (fail-closed). Never log the token.
  - **Accept:** unit tests for missing, wrong, right, and unset-token cases.
- **P0.3 POST routes in `webui.py`** (stdlib handler; add `do_POST`): `POST /api/cmd {action, args}`, `POST /api/approve/<id>`, `POST /api/reject/<id>`, `POST /api/ask {text}`, `POST /api/card {...}`. All require `Authorization: Bearer <token>`, return JSON, reject bodies over 64 KB, and call `commands.py`. Keep GET behavior (`/api/state`, SSE `/api/stream`, page) unchanged. Add an unauthenticated `GET /api/healthz` that returns `{"ok":true}` instantly with no I/O.
  - **Accept:** tests for 401 without token, 413 for oversize, and success paths; SSE still streams.
- **P0.4 Dashboard.** If the dashboard gets buttons for the POST routes, it asks the owner to paste the token once and keeps it in `sessionStorage` only (never embedded in the page, never in localStorage).
- **P0.5 Secrets bookkeeping (not values).** Add `NARAD_API_TOKEN` to the names listed in `restore-env.sh` and the backup list. (The caddy basic-auth entry was retired with caddy on 2026-11-05 — the dashboard wall is Cloudflare Access, so there is no basic-auth secret to index.)
  - **Accept:** `grep` shows the variable name in both lists and no value anywhere in the repo.

## 5. Stage T: telemetry first (before enabling D1's auto-merge)

D1 (auto-merge after 24h) must not be switched on without data. Instrument now.

- **T1** Extend the `runs` table (migration, additive only): `push_sha`, `branch`, `verify_status`, `merged_sha`, `merged_at`, `vetoed` (bool), `reverted_sha`, `touched_protected` (bool), `diff_stats`.
- **T2** Add `GET /api/stats`: counts of verify-green runs, vetoes, reverts, and "verify-green but later reverted or vetoed" (the failure-asymmetry measure from the brief's Issue 14).
- **T3** Include those numbers in the digest.
  - **Accept:** a test populates fake runs and asserts the stats; the migration runs idempotently on an existing DB.

## 6. Stage E: exposure and auth (Cloudflare Tunnel + Access)

Do this **before** the control API is reachable by anything except loopback. (BLOCKED-ON-HOST for the live steps.)

- **E1** Run `cloudflared` as a container on oradev, with a **named tunnel** whose token is read from an env file (`CLOUDFLARED_TOKEN`, path reference only). Ingress: the dashboard hostname to `http://narad:8082` on the internal Docker network.
- **E2** DNS: switch `sse.` and `narad.` records from grey-cloud A records pointing at the raw IP to the proxied tunnel CNAME.
- **E3** Cloudflare Access application on those hostnames: single-owner allow policy (email). The browser gets the Access session from the email login - no service token needed for the operator. Create a **service token** for the **monitor** (Gatus) so the external probes pass Access, and send `CF-Access-Client-Id` / `CF-Access-Client-Secret` headers from the probe (read from env, never hardcoded). *Owner change 2026-11-05: the TUI is retired - the dashboard console replaces it.*
- **E4** Remove public :80/:443 on the origin: close in the OCI security list and verify with DOCKER-USER rules. Retire caddy if nothing else needs it; if it stays, it must not be internet-reachable.
- **E5** Keep `NARAD_API_TOKEN` enforcement from P0 on all POST routes (defense in depth).
  - **Accept (all BLOCKED-ON-HOST):** an external scan of 68.233.97.153 shows only the ports PORTS.md says are public (ideally only 22, and only if you want SSH public); the dashboard URL redirects to the Access login when unauthenticated; the monitor probe passes with the Access service token; `curl -N` on `/api/stream` through the tunnel shows events arriving live, not in bursts.

## 7. Stage P1: MCP facade in mcp-hub (read + propose only)

In `mcp_server.py` (or a new `narad_tools.py` imported by it), add thin `@tool` wrappers over `httpx` to `http://127.0.0.1:8082`, token from the hub's `.env` (`NARAD_API_TOKEN`). The hub reaches narad over localhost on oradev, so these calls do not go out through the tunnel.

| Tool | Does | Notes |
|---|---|---|
| `narad_status` | `GET /api/state` | read-only |
| `narad_stats` | `GET /api/stats` | read-only |
| `narad_list_cards` | list Notion cards via narad | read-only |
| `narad_create_card` | `POST /api/card` | status forced to **Proposed**; runs the shared validator and returns its feedback |
| `narad_ask` | `POST /api/ask` | free-form question about state |
| `narad_pause` | `POST /api/cmd {pause}` | fail-safe direction only |
| `narad_recall` | hub-side `memory_search` | no narad call needed |

**Not exposed, by design:** `approve`, `reject`, `resume`, `merge`, `veto`, `unfreeze`, any `daemon/` change.

- Each tool has a short timeout (10 s), returns a clear error if narad is unreachable, and never raises raw tracebacks.
- **Accept:** `test_narad_tools.py` with a mocked httpx server; a test that enumerates the hub's registered tool names and fails if any name matches `approve|reject|resume|merge|veto|unfreeze` in the `narad_` family; opencode, via the existing tunnel, can run `narad_status` once oradev is back.
- Remember the MCP endpoint needs the **trailing slash** (`http://localhost:3001/mcp/`).

## 8. Stage S: shared scoping validator (D6)

- **S1 `daemon/cardcheck.py`**: `validate_card(card) -> (ok: bool, problems: list[str])`. A card is cold-pickable only if it has: a clear goal, target repo(s) present in `config/narad.json`, constraints, verify commands, and done-criteria.
- **S2** `orchestrator.pick_next` skips (and records an event for) cards that fail validation; it never executes them. Cards that fail get a Notion comment or a Telegram note listing the problems, at most once per card.
- **S3** `POST /api/card` and the hub's `narad_create_card` run the same function and return `problems` to the caller before creating the card.
  - **Accept:** table-driven tests of good and bad cards; a test showing a card created directly in Notion with missing fields is skipped by `pick_next`.

## 9. Stage M: standing pre-authorization (D1 = option C)

Prerequisites: Stage T and Stage S are done; at least a week of telemetry exists, or the owner explicitly says to proceed.

- **M1 Branch flow.** After verify passes, `resolve()` pushes to `narad/<card-id>` (never to `main`), records `push_sha`, and queues the run for merge. Runs that touch a protected path **skip the queue** and wait for explicit `/approve N` as today.
- **M2 Merger.** A small loop (in the orchestrator tick) merges `narad/<card-id>` to `main` when all hold: age at least 24h since push, no `/veto`, not frozen, verify re-run green on the branch head, no protected path touched, and a fast-forward or squash merge is clean. It records `merged_sha`, marks the Notion card Done, and appends a lesson.
- **M3 Commands** (via `commands.py`, so Telegram and the dashboard console all get them): `/veto N` (cancels the pending merge), `/merge N` (merge early, owner-initiated), `/revert N` (opens a revert branch for the merged change), `/freeze` and `/unfreeze` (global stop on all pushes and merges; freeze survives restarts).
- **M4 Daily digest** via Telegram at a configurable local hour (default 09:00 Asia/Kolkata): what ran, what is green and waiting on the window (with hours left), what merged, what failed, and the T2 stats. Per-run approval messages are reduced to one line for protected-path items only.
  - **Accept:** tests with a fake clock for the 24h window; a test that a protected-path diff is never merged by the merger; a test that `/freeze` blocks merging and survives a restart; a test that `cost_gate()` still raises on a non-allowlisted model.

## 10. Stage Mem: memory, hub is truth (D7)

- **Mem1** Narad: keep appending to `memory/lessons.jsonl`. Add a monotonically increasing `seq` to each line and expose `GET /api/lessons?after=<seq>` (read-only).
- **Mem2** Hub timer (systemd, every 5 min): fetch lessons after its last stored `seq`, write them to `memory.db` via the existing store function (dedupe by `seq` plus run id), and then record the high-water mark. Optionally call narad `POST /api/lessons/ack {upto}`, after which narad may prune older lines.
- **Mem3** Hub timer writes `/data/context.json` (digest of relevant memory and recent state) atomically (write temp file, then rename). Narad reads it only if its `generated_at` is under 6h old, and treats it as read-only prompt context. A missing or stale file is silently ignored.
  - **Accept:** tests for idempotent ingestion (run twice, no duplicates), for the stale-context rule, and for narad working normally when the hub is down and the file is absent.

## 11. Stage Mon: monitoring (D8)

- **Mon1 SSE buffering.** In caddy (if it remains in the path) add `flush_interval -1` to the `reverse_proxy` for `/api/stream`. If caddy is retired in E4, instead verify the tunnel passes SSE without batching (`curl -N` shows live events) and that `/api/stream` sends periodic comment heartbeats (`: ping`) every 15 s.
- **Mon2 Dual probe in Gatus.** For the hub, probe **both** `/api/healthz` and an MCP handshake against `/mcp/` (with trailing slash); mark the service healthy only if both pass. Use `--max-time 12`. Never use `/api/health` in monitors (it runs live provider probes and takes 6-10 s).
- **Mon3 Dead-man's switch.** From oradev, a systemd timer (every 5 min) pings an external check (healthchecks.io-style free check; URL is a secret in an env file). It runs only if both narad `/api/healthz` and hub `/api/healthz` respond locally. The external service alerts the owner (Telegram or email) when pings stop.
- **Mon4 Fresh-probe rule.** Document in the ops wiki: a green tile is not proof of reachability; always run a direct fresh probe before concluding a host is up.
  - **Accept (BLOCKED-ON-HOST):** stop the daemon on purpose and confirm the external alert fires within the expected window; restart and confirm recovery.

## 12. Deferred (do not build yet)

- **P2 conversation** (`discuss`, `create-card`, `ask-owner`, `remember`, `recall` intents). Build after the P1 console has been used for a while.
- **P3 brain / P4 evolve together** (hub skills feeding narad templates, roving executor with `claim`/`report`/lease).
- **P5 surfaces** (dashboard chat pane, Sandesh). *The TUI command bar is retired: the dashboard console (2026-11-05) covers the command surface.*
- **H5** hardware migration.
Re-plan these after the owner has used stages P0, P1 and M for a while.

## 13. Order of work and dependencies

```
P0 ──► T ──► S ──► M
 │
 └──► E (needs host) ──► P1 ──► Mem ──► Mon
H (needs host) runs first whenever oradev is reachable; P0, T, S can proceed meanwhile.
```

1. Code-only now: P0, T, S (host not needed).
2. When oradev is back: H0 to H4, then E, then P1.
3. Then Mem and Mon. Enable M (auto-merge) last, after telemetry exists.

## 14. Final report format (what opencode sends back after each stage)

- Stage and tasks completed, with the commit shas.
- Each **Accept** check: pass, fail, or BLOCKED-ON-HOST.
- Anything that conflicted with section 2 or was ambiguous, and what you chose.
- The next task you would pick up.
- No secret values, ever.
