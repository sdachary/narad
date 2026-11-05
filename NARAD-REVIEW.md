# NARAD — Consolidated System & Guardrails-Design Review Document

> **Purpose:** one self-contained file for an external reviewer (Claude). Sections 1–9
> describe narad **as it actually runs today** (commit `aa09a12`, deployed on oradev);
> sections 10–13 are the agreed **Guardrails v2** design that replaces per-run approvals,
> already decided by the owner and awaiting implementation review. Please red-team both:
> the as-built description for accuracy, and v2 for holes we haven't seen.
>
> Everything verifiable is drawn from the live code; nothing is aspirational unless a
> section says so. Written 2026-10-30.

---

## Part I — The system as built

## 1. Purpose and hard constraints

Narad is a **self-improving, cost-zero automation daemon** that turns a Notion "ACHA Tasks"
board into executed work: it polls the board, plans/executes cards with AI coding agents
(free-allowlist models only), reports to the owner on Telegram, and ships code through an
owner-controlled approval step.

| # | Constraint | Enforced at |
|---|---|---|
| C1 | **Cost zero** — every model call on a free-allowlist; unknown model → refuse | `daemon/config.py::cost_gate` (fail closed) |
| C2 | **Owner gates** — no push / destructive op / self-code change without approval | `rules/guardrails.md` + `approvals` sqlite table |
| C3 | **One brain, always reachable** — oradev 24/7; Telegram is the owner's interface | deployment topology (§5) |

Owner end-state: *"I don't touch the laptop; I discuss plans over Telegram; Notion is the
handoff surface; the system decides on its own when resources allow."* Part II exists
because the first contract made that end-state impossible in practice.

## 2. Architecture (as-built)

```
                        Notion "ACHA Tasks" data source
                                   │  poll every 60s (v2 API, data_sources/query)
                                   ▼
        ┌────────────────────────── oradev (1GB RAM, 1 vCPU) ──────────────────┐
        │  docker: narad (python daemon, /app baked into image)                │
        │   ├── main_loop: notion.fetch_open_tasks → pick_next → act           │
        │   ├── telegram_loop: /slash + free-text → intent JSON (fail closed)  │
        │   ├── webui: SSE dashboard :8082 (caddy → narad.vayalabs.in)         │
        │   └── sqlite /data/narad.db (runs, approvals, events) + lessons.jsonl│
        │   executor = `opencode run -m <free-model>` in a work-dir clone      │
        └──────────────────────────────────────────────────────────────────────┘
                                   ▼
                Telegram bot → owner (chat id allowlisted)
                                   ▼
                resolve() → git push → card → Done (shas = evidence trail)
```

### 2.1 Code map (~1,034 LOC + aux)

| File | LOC | Role |
|---|---|---|
| `daemon/main.py` | 146 | event loops, `resolve()` approval executor, `_git_push()` |
| `daemon/orchestrator.py` | 83 | status-priority card picker + per-card lifecycle |
| `daemon/executor.py` | 95 | repo resolution, clone-once, opencode subprocess runner |
| `daemon/intent.py` | 123 | free-text → `{action,id,reply}` JSON, fail-closed dispatch |
| `daemon/db.py` | 78 | sqlite schema + accessors |
| `daemon/webui.py` | 302 | SSE dashboard |
| `daemon/config.py` | 32 | env, paths, `cost_gate`, allowlist |
| `daemon/notion.py` | 48 | v2 query + page update |
| `daemon/selfimprove.py` | 37 | review-report builder; lessons append |
| `config/narad.json` | 33 | status priority, model allowlist, 8-repo registry |
| `rules/guardrails.md` | 21 | constraint list (§6) |

### 2.2 Task lifecycle

1. **Pick** — `pick_next` walks `In Progress → Active → To Do`; one card at a time;
   skips in-flight/done/planned; retries `error:*` after 30-min backoff.
2. **Resolve repos** — `Repo:` lines in the description are **authoritative** when present
   (registry prose ignored); else word-boundary registry matches. Empty → `blocked:no-repo`.
3. **Execute** — clone-once (`--depth 50`) into `$NARAD_WORK_DIR/<name>`; `To Do` → plan-only
   (never self-starts); `Active` → opencode makes the change, then a **second** opencode pass
   runs verify ("lint/typecheck/tests, terse pass/fail").
4. **Report** — diff-stat + verify verdict → approval row → Telegram report + `approval id: N`.
5. **Approve** — owner `/approve N` (or free-text → intent): `resolve()` → `_git_push()` on
   every recorded work path → card → Done → confirm with `name@sha` per repo.
6. **Self-improve** — lessons append automatic; `daemon/` changes always require approval.

### 2.3 Owner interface

- Slash: `/status /pause /resume /approve <id> /reject <id>`.
- Free-text (deployed 2026-10-30): classified by free model into strict JSON
  `{action: approve|reject|status|pause|resume|pick|help|none, id, reply}`; invalid → fail
  closed to status text. Approve/reject route through the **same** `resolve()` gate.

### 2.4 State model

```sql
runs(id, notion_id, title, status_in, started, finished, outcome, notes, repo)
approvals(id, notion_id, action, detail, state, created)
events(ts, kind, text)
memory/lessons.jsonl   -- additive
```
On boot, runs with `finished IS NULL` are finalized `error: interrupted (daemon restart)`.

## 3. Cost gate (C1)

11 free models in the allowlist (primary: `opencode/glm-5.3-flash-free`; scout:
`opencode/mimo-v2.6-flash-free`). `cost_gate()` raises **before** opencode spawns — fail
closed. Three call sites total (executor, verify pass, intent classifier); none bypass it.
No paid provider ever authorized.

## 4. Hard-won executor facts

- `opencode run` leaks a bun child server and ignores TERM → subprocess runs with
  `start_new_session=True`; on timeout `killpg` SIGKILLs the group.
- bun trusts `$PWD` over `getcwd()` → executor always sets `env["PWD"] = cwd`.
- Container needs `-c user.name=user.email` for git commit (learned live).
- `ensure_repo` is clone-once, **not atomic** — a mid-clone death left a poisoned dir once
  (transient race). Open hardening item: `.tmp` + rename or HEAD check.
- Deploy requires `docker compose up -d --build --force-recreate` — `/app` baked into
  image; recreate alone reuses stale code (burned once).

## 5. Deployment topology

oradev: 1GB RAM, public IP; docker compose at `/opt/narad/src`; secrets in
`/opt/narad/.env` (root 600): Notion token/data-source, TG bot token, allowed ids.
the Cloudflare tunnel + Access (email OTP) fronts `narad.vayalabs.in` → webui :8082;
caddy's basic-auth wall was retired 2026-11-05. Deploys are manual
`--build` invocations (single-maintainer loop, acceptable today).

## 6. Guardrails, first version (`rules/guardrails.md`, current text)

**Never:** secrets; **push/force-push/reset-hard without a Telegram approval**; `rm -rf`
outside task repo; unknown-host network calls; redo finished work.
**Always:** cost gate; verify in report; one task at time; pushes only after approval;
announce before/after runs; irreversible things → approval.
**Self-improve:** lessons additive-auto; `daemon/` changes always approved;
`rules|workflows|config` additive-only changes may auto-apply.

## 7. Operational history — what actually broke

| Date | Event | Lesson |
|---|---|---|
| 10-29 | TG-approved push never happened | container had no git identity → `-c user.*`, shas returned as evidence |
| 10-29 | deploy "recreate" stale | `--build` required, `/app` baked |
| 10-29 | run worked in wrong repo | first-URL regex misfire → resolver redesigned (Repo:-lines-authoritative) |
| 10-30 | clone race left poisoned dir | non-atomic clone-once; flagged in §4 |
| 10-30 | owner TG replies ignored ×2 | free-text path deployed only that day |
| 10-30 | **owner: "the telegram bot feels additional effort"** | direct trigger for Part II |

## 8. Decision log (survived)

- **Roving executor over leader/follow** — single Telegram consumer avoids offset theft;
  all state in oradev sqlite only.
- **Notion-as-truth, sqlite-as-ops-log** — code never invents state.
- **Free-text over slash-fanout** — natural language in, tiny JSON contract out.
- **Fail-closed everywhere** — cost gate, intent, pause, clone-timeouts.
- **Boring single-host deploy** — 1GB box, one container, no queues.

## 9. Queue already approved (direction, not built)

1. **Bridge split** of orchestrator (conversation half + work half; intents `create-card`,
   `ask-owner`, `plan-task`).
2. **Roving executor** on laptop (preflight + self-heal + heartbeat + claim/report API;
   oradev executes after lease timeout).
3. **Cold-pickable card standard** — goal / repos / constraints / verify / done-criteria.
4. Recurring work-folder hygiene.

---

## Part II — Guardrails v2 (decided, pre-implementation)

## 10. The problem Part II solves

**Owner attention is the bottleneck.** The first contract converted every completed task
into a required owner response — per-run approvals, per-item confirmations. Two days of
live use: *"I don't feel productivity; the bot is additional effort."* Attention demands
accumulate faster than value.

Secondary flaw: **the agent grades its own work.** The verify pass is a second opencode run
of the same model family reading its own diff. A weak model can talk its way past itself.

**External red-team verdict (Claude, quoted in part):** branch + CI + merge-on-green is
better than direct main push *but only if the merge step is itself automatic* — "if merging
becomes a thing Deepak has to approve, you've rebuilt the attention problem with extra
steps." Verify becomes independent of the author; blast radius shrinks from "main is wrong"
to "a branch is wrong"; failure becomes quiet (a red branch sits in the digest) instead of
loud (production already deployed). Caveats: CI is only as good as the repo's tests;
merge-on-green can still ship garbage (that gap is filled by done-criteria, §13); CI
quality must be tiered by **evidence**, not a flat rule.

## 11. The v2 contract (one paragraph)

Narad pushes to a **`narad/<card-id>` branch**; CI is the **independent judge**; merges
follow a **per-repo trust tier**. Tier A repos (real CI): verified changes **auto-merge on
green** — done-criteria verified + blast-radius caps + dry-run qualification — and the
owner is then **told, not asked**. Tier B (thin CI): CI runs, one-tap merge from the daily
digest. Tier C (no CI): branch only, "unverified" printed honestly. `narad` itself,
`rules/`, `workflows/`, `config/`, and all protected paths: **manual approval forever**.
`/freeze` stops all merging instantly; `revert last` / `revert <sha>` always honored;
branch protection on GitHub is the real enforcer.

**Owner decisions recorded 2026-10-30:**
- **D1** — done-criteria is a *mandatory* merge prerequisite for Tier A (CI proves tests
  pass, not intent; done-criteria covers intent).
- **D2** — Tier B merges via digest one-tap; no mid-day pings unless verify fails.
- **D3** — blast-radius caps **10 files / ≤ 500 lines**, enforced before merge (over-cap
  falls back to owner review, never a card failure).

## 12. Tier table and guards

### 12.1 Tier assignment (evidence-based, repo by repo)

**CI inventory (fact-gathered 2026-10-30):**

| repo | CI substance | visibility | deploy-on-push |
|---|---|---|---|
| sampada | rspec, rubocop, brakeman, bundle-audit, npm lint/build/audit, gitleaks — **strong** | public (Actions unmetered) | ⚠ CF Pages frontend |
| karma | ruff + pytest (36 tests) + gitleaks — **real** | private | none |
| fno | unittest discover; CF publish currently a **stub** (secrets absent) | private | optional |
| portfolio | shared ci-reusable.yml + explicit **deploy.yml** — thin | private | ⚠ CF Worker |
| vishwakarma | shared ci-reusable.yml + cleanup.yml — thin | private | ⚠ CF Worker |
| udhyam | shared ci-reusable.yml (via portfolio) — thin | private | none found |
| prayog | **none** | public | not found |
| narad | assert-only self-checks; deploy-affecting | private | itself |

**C1 check:** public repos unmetered; private = 2,000 free Actions-minutes/month; observed
usage ≪ schedule. **No cash anywhere.** gitleaks already ships in every CI'd repo.

| Tier | Repos (today) | Behavior after green |
|---|---|---|
| **A — auto-merge** | karma, sampada | branch → CI green → done-criteria verified → caps OK → dry-run qualified → **auto-merge, announce shas** |
| **B — one-tap** | fno, portfolio, vishwakarma, udhyam | branch → CI green → digest line `[merge] [drop]` |
| **C — unverified** | prayog, any new repo w/o CI | branch only; "unverified, owner merges" |
| **never-auto** | narad (all), `rules/`, `workflows/`, `config/`, protected paths | Telegram approval, forever |

Deploy-on-push repos (portfolio, vishwakarma, sampada-frontend) additionally require the
§12.4 sub-rule before Tier A status regardless of CI strength.

### 12.2 Protected paths — any touched path forces manual review
*(an agent that can edit the CI config can make itself green)*
`.github/**`, `wrangler.toml` / `pages.toml`, any `*deploy*` workflow; lockfiles
(`*.lock`, `package-lock.json`, `poetry.lock`, `Gemfile.lock`); secrets-shaped files
(`.env*`, `.secrets/**`, `*.pem`, `*.key`, `*.crt`, `id_rsa*`); narad's own
`rules/`, `workflows/`, `config/`.

### 12.3 Blast-radius cap (D3)
`git diff --numstat` vs base must be ≤ 10 files and ≤ 500 lines before any Tier A merge.
Over cap → falls back to one-tap owner review, never a hard card failure.

### 12.4 Deploy-on-push sub-rule
Repo whose `main` arms a deploy: (a) deploy workflow **requires** the CI checks to pass
(second gate, same PR); (b) deploy artifacts appear as a digest line with version + URL.
*The failure with no undo is a worker deploying the wrong thing to production.*

### 12.5 Dry-run qualification
First **5** qualified merges of each Tier A repo are announce-only — *"would have merged —
digest line only"* — nothing fires. Owner spot-checks. This is also the trust audit
(§13).

### 12.6 Kill switches
`/freeze` suspends all merging (all tiers, immediate). `revert last` / `revert <sha>` =
`git revert` + push, honored **unconditionally**, at any time. narad never pushes a revert
without one of these — the owner is the only undo force in the system.

### 12.7 Branch protection lives on GitHub, not in narad
`main` gets required status checks + no-force-push, configured **on GitHub**. narad's code
is a convenience; if narad has a bug, GitHub still refuses. (One-time owner action per
repo — narad prints the exact screen path when a repo first hits Tier A.)

## 13. Done-criteria (D1) — the card standard

A card planning work on a Tier A repo must carry, in its description:

```
Goal:   one sentence, what change
Repos:  `Repo:` lines (resolver already authoritative)
Verify: exact commands (e.g. `ruff check && SECRET_KEY=… pytest tests/ -v`)
Done:   observable criteria (e.g. "test X passes; /api/foo returns 200")
```

- Merge fires only when narad can map each `Done:` item onto something **observable** in
  the run (test output, HTTP probe, file, metric). Unverifiable criteria → card bounces
  via `ask-owner` **before execution starts** (fail fast, not at merge).
- Cards missing `Done:` on a Tier A repo are **scheduled as Tier B** — paperworkless work
  may still run, it just doesn't self-approve.
- `Verify:` is what CI must already cover; a mismatch becomes a CI-alignment card, not a
  hack-on-code workaround.

## 14. Trust is measured by outcomes, not clicks

- **Primary metric:** owner revert/override rate on auto-merged changes, 2-week rolling.
  - 0 reverts in 2 weeks → owner may widen (repos into A, raise caps).
  - ≥ 2 reverts in a week → system **auto-shrinks**: Tier A suspends to dry-run mode until
    owner re-enables; the digest says so.
- **Digest health:** digest untouched for 7 days → everything demoted to Tier B
  (unwatched autonomy is over-trusted autonomy).
- **Audit trail:** every merge event lands in a `merges` table
  (`repo, card, sha, tier, files, lines, done_check, decision, ts`) — the audit is a
  `SELECT`, not a story.
- Addressing the rubber-stamp trap: outcomes (reverts) replace clicks (either auto-approve
  or approve-without-reading). Clawback capability (revert + freeze) is always warm.

## 15. Daily digest — the one message a day

One message/day, one tap per pending decision, no other mid-day traffic **except**:
verify failure of an in-flight card, `/freeze` confirmation, unusual global events.

```
narad digest — Thu 30 Oct
merged (auto)   karma@a1b2c3d — sched loop fix (CI ruff+pytest green, 7+/40-, caps ok)
awaiting tap    vishwakarma@b2c1d9 — branch CI green, [merge] [drop]
unverified      prayog@f44a5bb — no CI, [merge] [drop]
red CI          sampada@cc881e0 — rspec 2 failed; retried once; card held
deployed        portfolio worker v2026-10-30.1 → live, checks green
fell back       udhyam branch conflicts with owner commit; needs me
MIN left        1,940 / 2,000 (private Actions minutes this month)
```

## 16. Execution roadmap (narad self-implements via board cards, in order)

| # | Card | Notes |
|---|---|---|
| G1 | **Branch-push path** — executor pushes `narad/<card-id>` instead of direct HEAD; `merges` table added. No tier logic yet; narad's own changes stay manually approved. | first |
| G2 | **Tier table + caps in config** — `"merge_tiers"`, `"caps"`, `"protected_paths"` keys; resolver gains tier lookup. | |
| G3 | **Done-criteria parser + validation pass** — missing `Done:` on Tier A → scheduled Tier B; never fails a card mid-run over paperwork. | |
| G4 | **Check-watcher** — polls GitHub checks API (free-tier PAT, read:checks only, zero new write scopes). | |
| G5 | **Auto-merge + dry-run qualifier for karma first** — best CI (real tests, no deploy hookup); sampada joins after karma qualifies. | |
| G6 | **Digest + inline taps (Tier B), freeze/revert intents.** | |
| G7 | **Deploy-on-push second-gate wiring** — portfolio, vishwakarma, sampada-frontend. | |
| G8 | **CI bootstrap cards for prayog + narad** — prayog public = free & unmetered; narad CI makes rule changes at least verifiable post-hoc. | |

Cards carry the new done-criteria standard — narad is its own first tier-A case study.

## 17. Open items (tracked, non-blocking)

1. Branch-protection config: one-time owner action per repo (narad can't self-serve).
2. `sampada` frontend deploy origin: confirm whether `frontend/wrangler.toml` publishes
   on push to main or workflow-only — workflow-only makes its Tier A unconditional.
3. `fno` CF publish stub: complete it as a project or mark it explicitly false in the tier
   table (silently-shipped-pages is not a failure we want to discover late).
4. Non-atomic clone-once hardening (§4).
5. Weekly "MIN left" Actions-minutes line, warn < 20%.

## 18. Guardrails text (replaces the push clause in `rules/guardrails.md` once G1–G6 land)

> **Pushes & merges (v2):** Work ships as `narad/<card-id>` branches. Merges follow the
> per-repo tier table in `config/narad.json`: Tier A auto-merge on green CI + done-criteria
> verified + caps OK + dry-run qualified; Tier B one-tap via digest; Tier C never merges
> without owner action. Narad itself, `rules/`, `workflows/`, `config/`, and all CI/deploy/
> lockfile/secrets paths: never self-approved — Telegram approval, forever. `/freeze`
> immediately suspends all merging; `revert last` / `revert <sha>` always wins; narad never
> pushes a revert without one of them.

---

## 19. What we ask the reviewer (Claude) to attack

1. Is verify-green + done-criteria + caps + dry-run + GitHub branch protection **sufficient**
   for this threat model (single repo owner, no public exploitation concern, free models
   executing the code)? What's the weakest link we still trust implicitly?
2. The tier table is our judgment call: karma/sampada auto-merge, four one-tap, prayog
   unverified, narad never. Any tier you would move, and on what evidence *this quarter*?
3. Done-criteria is a paperwork standard — the obvious failure is write-for-the-checker
   cards ("Done: tests pass") that carry no semantic commitment. How do we keep `Done:`
   from becoming rubber-stamp text at card level too?
4. Digest design: will one message a day actually get read, or does it become the next
   ignored notification? What makes a merge-request line impossible to misread?
5. The laptop roving executor (§9.2) adds executor identity to the trust equation — does
   the tier system need a per-executor dimension, or is repo-tier enough?
6. Failure asymmetry check: a wrong Tier A merge vs. a wasted owner tap — is the dry-run
   count (5) and the revert-rate thresholds (0 / ≥2 per week) sane numbers or guesses?
   What would you start with?
7. Anything in this contract that becomes unsafe under a paid model later — and what
   guard must already exist today to be paid-safe tomorrow?

---

*Consolidated 2026-10-30 against deployed narad commit `aa09a12`. Part I = as-built fact;
Part II = owner-decided design awaiting implementation (roadmap G1–G8). Working artifacts
`DESIGN.md` (system report) and `DESIGN-GUARDRAILS-V2.md` (decision record) remain in the
repo; this file is the single handoff document.*
