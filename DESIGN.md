# NARAD — Existing Design Report & Evolution Proposal

> **Audience:** an external reviewer (Claude or a human architect). This document describes
> narad **as it actually runs today** (commit `aa09a12`, deployed on oradev), including its
> operational history of failures, then poses the open design questions. Everything
> verifiable here is drawn from the live code; nothing is aspirational unless the
> section says so.

- Owner: S Deepak Achary (`sdachary`, sdachary@gmail.com), Telegram chat id `7757121908`
- Repo: `git@github.com:sdachary/narad.git` (~1,034 LOC of Python + ~1,000 LOC auxiliary)
- Dashboard: `narad.vayalabs.in` (Cloudflare Access (email OTP) → tunnel → webui :8082)

---

## 1. Purpose and hard constraints

Narad is a **self-improving, cost-zero automation daemon** that turns the Notion "ACHA Tasks"
board into executed work: it polls the board, plans/executes cards with AI coding agents,
reports to the owner on Telegram, and ships code only through an owner-controlled approval step.

Three hard constraints were set at inception and have survived every iteration:

| # | Constraint | Where enforced |
|---|---|---|
| C1 | **Cost zero**: every model call must be on a free-allowlist; unknown model → refuse | `daemon/config.py::cost_gate` (fail closed) |
| C2 | **Owner gates**: no `git push`, no destructive ops, no self-code changes without Telegram approval | `rules/guardrails.md` + `approvals` sqlite table |
| C3 | **One brain, always reachable (oradev 24/7)**; Telegram is the owner's interface | deployment topology (§7) |

The owner's desired end-state (stated, 2026-10): *"I don't touch the laptop; I discuss plans
over Telegram; Notion is the handoff surface; the system decides on its own when resources
allow."* The friction report (§10) is about bridging today's design to that end-state.

---

## 2. Current architecture (as-built)

```
                        Notion "ACHA Tasks" data source
                                   │  poll every 60s (v2 API, data_sources/query)
                                   ▼
        ┌────────────────────────── oradev (1GB RAM, 1 vCPU, IP 68.233.97.153) ──────────────────┐
        │  docker: narad  (python daemon, image bakes /app)                                     │
        │   ├── main_loop: notion.fetch_open_tasks → orchestrator.pick_next → orchestrator.act   │
        │   ├── telegram_loop: /slash commands + free-text → intent (free model, JSON contract)  │
        │   ├── webui: SSE dashboard on :8082 (tunnel → narad.vayalabs.in, Access email OTP)     │
        │   └── sqlite /data/narad.db  (runs, approvals, events)   +   memory/lessons.jsonl      │
        │   executor = `opencode run -m <allowlisted-free-model>` subprocess in a work-dir clone │
        └───────────────────────────────────────────────────────────────────────────────────────┘
                                   │  fmt: run pickup/diff/approval-request/completion
                                   ▼
                        Telegram bot → owner (7757121908, allowlist-enforced)
                                   │  owner: /approve <id>  /reject <id>  /pause  free text
                                   ▼
                        resolve() → git add/commit/push (identity via -c) → card → Done
```

### 2.1 Code map (live files, commit `aa09a12`)

| File | LOC | Role |
|---|---|---|
| `daemon/main.py` | 146 | event loops (Notion poll, Telegram), `resolve()` approval executor, `_git_push()` |
| `daemon/orchestrator.py` | 83 | status-priority card picker + per-card lifecycle (`act`) |
| `daemon/executor.py` | 95 | repo resolution (`resolve_repos`), clone-once (`ensure_repo`), opencode subprocess runner (`run`, `hybrid_run`) |
| `daemon/intent.py` | 123 | free-text → `{action,id,reply}` JSON via free model, fail-closed dispatch |
| `daemon/db.py` | 78 | sqlite schema + accessors (`runs`, `approvals`, `events`) |
| `daemon/webui.py` | 302 | SSE dashboard (`/api/state`, `/api/state/stream`) |
| `daemon/config.py` | 32 | env, paths, `cost_gate`, allowlist |
| `daemon/notion.py` | 48 | v2 query + page update (Status is a `select`) |
| `daemon/selfimprove.py` | 37 | review-report builder for approvals; lessons append |
| `daemon/telegram.py` | 36 | send/poll |
| `config/narad.json` | 33 | status priority, model allowlist, `repos` registry, ports |
| `workflows/{execute,plan,resume}.md` | — | prompt templates injected per card status |
| `rules/guardrails.md` | 21 | the constraint list (§6) |
| `test_resolver.py`, `test_intent.py` | — | assert-based self-checks, no network |

### 2.2 Task lifecycle (the heart of the design)

1. **Pick** — `pick_next` walks `status_priority` = `In Progress → Active → To Do`; skips
   cards whose last run is in-flight / `ok` / `planned` / `blocked:*`, retries `error:*`
   after a 30-min backoff. One card at a time; card stays `Active` in Notion during the run.
2. **Resolve repos** — `executor.resolve_repos`: `Repo:` lines in the description are
   **authoritative** when present (fully ignoring prose); otherwise word-boundary matches of
   the `repos` registry keys in title/body. Empty result → `blocked:no-repo`, reported once.
   A card may touch **multiple** work-areas (`runs.repo` is comma-joined paths).
3. **Execute** — clone-once (`--depth 50`) into `$NARAD_WORK_DIR/<name>`, then the
   status workflow:
   - `To Do` → `plan.md`: plan-only, never self-starts (`outcome=planned`);
   - `Active`/`In Progress` → `execute.md`/`resume.md`: opencode makes the change,
     then a **second** opencode sum runs the verify ("lint/typecheck/tests, terse pass/fail").
4. **Report** — `selfimprove.make_review_report` bundles diff-stat + verify verdict into an
   approval row; Telegram gets the readable report + `approval id: N`.
5. **Approval** — owner `/approve N` (or free-text "approve the karma one" → intent):
   `resolve()` → `_git_push()` on every recorded work path → Notion card → `Done` →
   Telegram confirms with pushed shas (`name@sha` per repo). Push shas are the evidence trail.
6. **Self-improve** — ops lessons append to `memory/lessons.jsonl`; changes to `daemon/`
   always require approval; `rules|workflows|config` changes may auto-apply only if additive.

### 2.3 Owner interface details

- Slash commands: `/status /pause /resume /approve <id> /reject <id>`.
- Free-text (deployed 2026-10-30): every non-slash message is classified by the free model
  into exactly `{"action": approve|reject|status|pause|resume|pick|help|none, "id", "reply"}`;
  invalid JSON / unknown action → fail-closed to the status text. `approve`/`reject` route
  through the same `resolve()` gate — the interface changed, the guardrail did not.
- Known UX gap (see §10): narad **demands** attention — an approval request per run means the
  owner must respond before anything ships; requests and hygiene questions pile up.

### 2.4 State model

sqlite (`/data/narad.db`, container-owned):

```sql
runs(id, notion_id, title, status_in, started, finished, outcome, notes, repo)
-- outcomes: ok | planned | blocked:no-repo | error:* (retry after 30-min backoff)
approvals(id, notion_id, action, detail, state['pending'|'approved'|'rejected'], created)
events(ts, kind, text)             -- loop errors, push outcomes, anomalies
memory/lessons.jsonl               -- additive self-improvement memory
```

Restart recovery: on boot, any run with `finished IS NULL` is finalized as
`error: interrupted (daemon restart)` so a crashed run can never wedge `pick_next`.

---

## 3. Cost-gate design (C1)

```
MODEL_ALLOWLIST (config/narad.json) — 11 free models incl.
  primary   opencode/glm-5.3-flash-free     (work execution, self-code changes)
  scout     opencode/mimo-v2.6-flash-free   (plans, verify pass)
```
- `cost_gate(model)` raises `PermissionError` **before** opencode is spawned — fail closed.
- The intent classifier and the executor use the same gate; no path bypasses it.
- No paid provider has ever been authorized; the allowlist is the entire attack surface.

## 4. Executor notes worth preserving (hard-won)

- `opencode run` leaks a bun child server and ignores TERM → the subprocess runs with
  `start_new_session=True` and on timeout **`killpg` SIGKILLs the whole group**
  (orphaned bun servers were eating the 1GB host alive).
- bun trusts `$PWD` over `getcwd()` → executor always passes `env["PWD"] = cwd`.
- The container needs a `-c user.name=user.email=` or `git commit` fails (learned live, §8).
- `ensure_repo` is clone-once; a run that dies mid-clone leaves a partial dir —
  re-pick relies on path existence, so a poisoned dir was observed once (transient
  02:33 UTC race) and cleared manually. **Open hardening item**: atomic clone (`.tmp` + rename)
  or verify HEAD after clone.

## 5. Deployment topology (C3)

- oradev host: 1GB RAM, public IP; docker compose project at `/opt/narad/src`
  (git checkout; **must** `docker compose up -d --build --force-recreate` because `/app`
  is baked into the image — recreate alone reuses stale code; burned once).
- Secrets: `/opt/narad/.env` (root-owned 600): `NOTION_TOKEN`, `NOTION_DATA_SOURCE_ID`,
  `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ALLOWED_IDS=7757121908`.
- Gmail/git push identity: daemonless `-c` injection (see §4); the container has none baked.
- caddy (host, ports 80/443, binds 10.0.0.3) proxies `narad.vayalabs.in` → webui :8082.
  A tailscale daemon holds `:443` too; operator-level detail, not daemon-relevant.
- The daemon is **not** auto-restarting-on-code-push; deploys are manual `--build`
  invocations (single-maintainer loop, acceptable today).

## 6. Guardrails (current text, `rules/guardrails.md`)

**Never:** touch secrets (`*.pem`, `.secrets/`, `id_rsa*`…); push/force-push/reset-hard
without a Telegram approval; `rm -rf` outside task repo scope; network calls to unknown
hosts; redo work already recorded finished in `runs`.

**Always:** free-allowlist gate before every run; verify (lint/tests) after changes, shipped
in the report; one task at a time; pushes **only after owner approval — restated: never
without a Telegram approval**; Telegram announce before run start and after completion /
failure; ask via approval for anything irreversible.

**Self-improve:** lessons.jsonl appends are automatic (safe, additive); `daemon/` changes
ALWAYS require a readable-diff approval; `rules/|workflows/|config/` changes may auto-apply
only if additive.

## 7. Operational history — what actually broke (audit trail)

| Date | Event | Lesson / fix |
|---|---|---|
| 10-29 | karma card approved on phone; push silently never happened | container had no git identity → commit failed → fix: `-c user.*` in `_git_push`, sha returned + logged; sha in the reply is now the evidence |
| 10-29 | deploy "recreate" didn't change daemon behavior | `/app` baked into image; restore requires `--build`. Recorded, cost ~30 min |
| 10-29 | run #21 worked in `/work/karma` when the card was about narad | `extract_repo` regex took the *first* `git@…git` URL anywhere in desc; the registry-seed card text listed siblings before its own `Repo:` line → misfire, approval row + run rows deleted, card rewritten, resolver redesigned (Repo:-lines-authoritative) |
| 10-30 | run #22 `FileNotFoundError: '/work/narad'` with the dir present a second later | transient clone race; manual clear of run rows; flagged §4 hardening item |
| 10-30 | owner replies on TG ignored ×2–3 | free-text path deployed only that day; confirmations of the "realtime" fix still pending |
| 10-30 | owner feedback: **"the telegram bot feels like additional effort"** | the direct trigger for §10 — attention demands ≠ productivity |

## 8. Decision log (survived, with rationale)

- **Roving executor (chosen) over leader/follow for multi-host** — a single Telegram
  consumer avoids `getUpdates` offset theft; all approvals/state stay solely in oradev
  sqlite; laptop degraded state can't fork decision surface.
- **Notion-as-truth, sqlite-as-ops-log** — rules live in the guardrails file + board;
  code never invents state; run history is local-only evidence.
- **Free-text over slash-fanout** — interface: natural language in, tiny JSON contract out,
  fallback to status on failure.
- **Fail-closed everywhere** — cost gate, intent dispatch, pause-resume, clone-timeouts.
- **Boring single-host deploy** — 1GB box, one container; no k8s, no queues, no MCP facade.

## 9. Evolution already queued (approved direction, not yet built)

1. **Bridge split** — orchestrator becomes: *conversation half* (intent: discuss, create
   cards, `ask-owner` when a card is underspecified) and *work half* (claim-lease dispatch).
   New intent actions: `create-card`, `ask-owner`, `plan-task`.
2. **Roving executor** — laptop agent: preflights (omniroute :20128 health, opencode bin,
   github ssh, bridge reach), self-heals known failures (restart omniroute user unit), never
   marks itself eligible on a failed check; heartbeat + `POST /api/agent`,
   `GET /api/claim`, `POST /api/report` on webui; oradev executes locally after lease timeout.
   More executors later = more claimers, same bridge.
3. **Cold-pickable card standard** — every card must carry: goal, repos, constraints,
   verify commands, done-criteria; underspecified cards get bounced back via ask-owner
   rather than guessed at. This is the multi-agent scale-out ticket.
4. **Work-folder hygiene as a recurring quiet task.**

## 10. The open problem this report poses for review

**Owner attention is the bottleneck.** Every consequential event creates a *requirement* to
respond: per-run approval requests, per-item cleanup confirmations, architecture choices.
The owner's own words after using it for two days: *"I don't feel productivity; typing is
direct to the assistant; the Telegram bot feels like additional effort."* The system was
built to remove computer-stewardship work but left **decision-stewardship work** behind,
which may be worse for the human than neither.

**Candidate contract change (needs a red team):**

> *Standing pre-authorization + evidence-after-the-fact.* Verify passes (lint/tests) →
> narad commits and pushes autonomously, marks the card Done, and the Telegram message is an
> announcement ("pushed `name@sha`"), not a request. Verify fails → it stops and asks.
> Revertability preserved (`revert last`, `git revert <sha>` is one command; nothing leaves
> remote main). Guardrail text changes from "never without approval" to "pushes after
> verify-green; owner sets the standing rule once; any `revert` honored immediately; a
> global `/freeze` rider always wins."

Sub-questions for the reviewer (guardrail-system design):

1. Is verify-green + revertability + freeze-switch sufficient safety in this threat model
   (single repo owner, no public CVES concern, free models executing the code)?
2. Should the standing rule be **scope-limited** (per-repo allowlist? "code repos only",
   never `narad` itself, never rules/workflows/config)? Which scopes?
3. What independent signals besides lint/tests would a strict reviewer demand **before**
   first use? (e.g. dry-run–only for first N pushes, blast-radius caps like
   "≤ 10 files / ≤ 500 lines per auto-push", branch-not-main auto-push with
   same-days merge policy?)
4. Digest design: what cadence/shape keeps a daily report *read* instead of ignored?
5. Rate/architecture: with the laptop roving-agent split (§9.2), does the standing rule
   need a per-executor trust tier, or is executor identity enough?
6. With §9.3 (cold-pickable cards), where does "the work is correctly scoped" verification
   sit relative to auto-push — is card-paperwork completeness a prerequisite?
7. Failure asymmetry: a wrong auto-push vs. a lost day of owner latency — is there a
   measured middle ground (e.g. auto-push only for repos with green CI history, push to
   branch + CI, merge-on-green for `main`)?
8. The trap to avoid: **automation of paperwork that owner never reads** (approving the
   message before reading counts as rubber-stamping — auto-push at least makes approval
   honest). Is there a metric for "owner trust should be audited"?

---

## 11. Appendix

**A. Environment (fixed):**
`NOTION_TOKEN`, `NOTION_DATA_SOURCE_ID`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ALLOWED_IDS`,
`NARAD_DB=/data/narad.db`, `NARAD_MEMORY_DIR=/data/memory`, `NARAD_WORK_DIR`,
`NARAD_POLL_SECONDS=60`, `OPENCODE_BIN=opencode`, `NARAD_LOG_LEVEL`.

**B. Notion API gotchas (documented for reproducibility):**
data-sources v2 API; `Status` is a **select** → PATCH
`{"Status":{"select":{"name":"Done"}}}`; description is a single rich_text blob; updates
require explicit verb PATCH (helpers default to POST). Never resolve a page by id prefix —
full UUID only (two distinct cards share the `40958aef-…` prefix family; an early mistake
overwrote a card's description with a sibling card's text).

**C. The repos registry (`config/narad.json`).**
Eight work-areas (karma, fno, prayog, vishwakarma, narad, sampada, udhyam, portfolio), all
ssh remotes under `git@github.com:sdachary/…`. Registry seeded from this repo's own origin —
no hardcoded URLs in code beyond that derivation.

**D. Model-call surface:** three call sites total — executor `run()` (primary),
orchestrator verify pass (scout), and intent classifier (primary, timeout 120 s).
Every site routes through `cfg.cost_gate()`.

**E. Self-checks:** `test_resolver.py` (resolver: desc-only, title-only, multi-repo,
no-repo, ignore-prose cases) and `test_intent.py` (JSON contract validation, no network).
Both assert-based, run in the container image build.

---

*Report generated 2026-10-30 against deployed commit `aa09a12`; sections 1–9 describe
verified-current state, section 10 is the open design review itself.*
