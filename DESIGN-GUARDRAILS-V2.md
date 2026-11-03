# NARAD — Guardrails v2: Standing Automation Contract (Decision Record)

> **What this is:** the agreed design for replacing per-run, per-event Telegram approval
> with a standing automation contract. It is the outcome of a documented design review
> (see `DESIGN.md` §10 and the external red-team response quoted in §3) plus the
> owner's three decisions recorded in §5. Written 2026-10-30, against deployed narad
> commit `aa09a12`. Companion to `DESIGN.md` — read that first for system context.

- Owner: S Deepak Achary · narad executor: free-allowlist models only
- Changes: `rules/guardrails.md` §"Always" push clause, `daemon/orchestrator.py` tail,
  `daemon/db.py` (+`merges` table), `daemon/intent.py` (digest actions), webui digest feed.

---

## 1. The problem

narad's first contract — *nothing ships without the owner replying `/approve N`* — solved
safety by converting every completed task into a required owner response. Two days of live
use showed the actual failure mode: **attention demands accumulate faster than value**.
The owner types to assistants directly; a bot that demands typing adds latency and
friction to exactly the work it was meant to absorb.

Secondary flaw found in review: **the agent grades its own work**. The verify pass is a
second opencode run (same model family) reading its own diff; lint/tests are "whatever the
agent chose to run". A weak model can talk its way past itself.

## 2. The new contract (one paragraph)

Narad pushes to a **branch**, CI is the **independent judge**, and merges happen per a
per-repo trust tier. Tier A repos: verified changes **auto-merge on green** — in
possession of real CI, done-criteria verified, blast-radius capped, release dry-run
qualification done — and the owner is then **told**, not asked. Tier B: CI runs, narad
announces, owner issues a **one-tap merge** from the daily digest. Tier C: branch only,
"unverified" is printed honestly. `narad` itself, its rules/workflows/config, and all
protected paths remain **manual-approval forever**. A global `/freeze` rider stops all
merging instantly; `revert last`/`revert <sha>` are honored at any time.

## 3. Reviewed verdict (red-team summary, verbatim points)

The external review ("Claude") confirmed **branch + CI + merge-on-green > direct main
push** for this threat model, with sharp caveats:

- **Verify must be independent of the author.** CI is a deterministic judge; the writing
  agent can't talk its way past a failing test runner. Biggest single gain.
- **Blast radius shrinks**: wrong branch ≠ wrong main. Nothing reaches main without a
  check the agent doesn't control.
- **Failure is quiet, not loud**: a red branch sits in a digest line; a bad main push may
  have already deployed production for deploy-on-push repos.
- **Merge-on-green can still ship garbage**: CI proves tests pass, not that the card's
  intent was met. That gap is answered by done-criteria cards (§7), not CI.
- **CI quality varies by repo**: where CI is thin, "green" ≈ "it built", which is worse
  than an honest "unverified". Hence tiering by *evidence*, not a flat rule (§5).

## 4. Facts in evidence (CI inventory, gathered 2026-10-30)

| repo | CI | real substance | visibility | deploy-on-push |
|---|---|---|---|---|
| sampada   | ✔ strong | rspec, rubocop, brakeman, bundle-audit, npm lint/build/audit, gitleaks | **public** (Actions unmetered) | ⚠ CF Pages frontend |
| karma     | ✔ real   | ruff + pytest (36 tests, live-verified) + gitleaks | private | none |
| fno       | ✔ partial| unittest discover; CF publish currently a stub (secrets absent) | private | optional |
| portfolio | ✔ thin   | shared ci-reusable.yml (build/lint/test/publish inputs) + explicit **deploy.yml** | private | ⚠ CF Worker |
| vishwakarma | ✔ thin | shared ci-reusable.yml + cleanup.yml | private | ⚠ CF Worker (`wrangler.toml`) |
| udhyam    | ✔ thin   | shared ci-reusable.yml (via portfolio repo) | private | none found |
| prayog    | ✘ none   | — | **public** | not found |
| narad     | ✘ none   | assert-only self-checks; deploy-affecting (oradev) | private | itself |

GitHub Actions budget (C1): public repos unmetered; private = 2,000 free minutes/month.
Observed prattle: a repo running a couple of short jobs per day uses ≪ schedule. **No cash
anywhere.** gitleaks ships in every CI'd repo — a free additional security check narad
never had as an agent-level control.

## 5. Tiers and expected behavior (owner decisions made 2026-10-30)

**D1 — done-criteria is a mandatory merge prerequisite for Tier A** (owner-chosen).
**D2 — Tier B merges via digest one-tap; nothing mid-day to answer unless verify fails.**
**D3 — blast radius cap = 10 files / ≤ 500 lines changed, enforced before merge, not reported.**

| Tier | Repos (today) | Behavior after green CI |
|---|---|---|
| **A — auto-merge** | karma, sampada | branch → CI green → done-criteria verified → caps check → **auto-merge, announce with shas** (production-deploy repos in A must first pass the rules of §6.4) |
| **B — one-tap** | fno, portfolio, vishwakarma, udhyam | branch → CI green → digest line *["merged", "merge", "drop"]*; merge only on that tap |
| **C — unverified** | prayog, (any new repo w/o CI) | branch only; report "unverified, owner merges"; no CI = no green |
| **never-auto** | narad (all of it), `rules/`, `workflows/`, `config/`, protected paths (§6.2) | current Telegram-approval gate stands permanently |

Tier assignment can be moved only by the owner's decision after a digest-quoted trust
audit (§8).

## 6. The merge guards

1. **6.1 Blast-radius cap (D3)** — before any Tier A merge, `git diff --numstat` against
   the base must be ≤ 10 files and ≤ 500 lines changed. Over the cap → falls back to
   owner review (a Tier B-style digest tap), never a hard fail of the card.
2. **6.2 Protected paths** (any touched path forces manual review — an agent that can
   edit the CI config can make itself green):
   - `.github/**`, `wrangler.toml`, `pages.toml`, any `*deploy*` workflow
   - lockfiles (`*.lock`, `package-lock.json`, `poetry.lock`, `Gemfile.lock`)
   - secrets-shaped files: `.env*`, `.secrets/**`, `*.pem`, `*.key`, `*.crt`, `id_rsa*`
   - `rules/`, `workflows/`, `config/` (narad itself)  — repository-agnostic.
3. **6.3 Branch protection is the real rule**: `main` gets required status checks +
   required linear history + no-force-push, configured **on GitHub**, so a narad bug can
   still not ship. narad's code is a convenience; GitHub is the enforcer.
4. **6.4 Deploy-on-push sub-rule** — repos whose `main` arms a deploy (today:
   portfolio, vishwakarma, sampada-frontend) are, no matter their CI strength, capped to
   the production watch pattern until mandatory: (a) deploy workflow **requires** the CI
   checks to pass (second gate, same PR), (b) deploy artifacts appear as a digest line
   with version+URL. PTSD check: *workers deploying the wrong thing to production* is the
   failure with no undo.
5. **6.5 Dry-run qualification per repo**: the first **5** qualified merges of each Tier A
   repo are announced as *"would have merged — digest line only"*, no merge fires. Owner
   spot-checks (this satisfies audit question Q8 from `DESIGN.md` §10).
6. **6.6 Runtime kill switch**: `/freeze` dev-only-merging to zero (all tiers), and
   `revert last` / `revert <sha>` = `git revert <sha>` + push branch, honored unconditionally.
   narad may never push a revert without them running — the owner is the only
   force-undo in the system.

## 7. Done-criteria (D1)

The existing "cold-pickable card" standard (§9.3 in `DESIGN.md`) is strengthened: a card
that plans work on a Tier A repo must carry, in the description:

```
Goal:   one sentence, what change
Repos:  `Repo:` lines (resolver already authoritative)
Verify: exact commands (e.g. `ruff check && SECRET_KEY=… pytest tests/ -v`)
Done:   observable criteria (e.g. "test X passes; /api/foo returns 200")
```

- Merge fires only when narad can map each `Done:` item onto something visible in the
  experiment (test output, HTTP probe, file, session-db metric). Unverifiable criteria
  bounce the card back via `ask-owner` before execution starts (fails fast, not at merge).
- Cards missing `Done:` on a Tier A repo are **scheduled as Tier B** (may still run, but
  the merge is a one-tap, not automatic), which is the honest middle ground: don't let
  paperworkless work starve, just don't let it self-approve.
- `Verify:` is what CI must already cover; if narad can't map `Verify:` to existing CI
  steps, narad opens the commentary (a CI-alignment card, not a hack-on-code job).

## 8. Trust is measured by outcomes, not clicks (Q8)

- **Primary metric**: owner revert/override rate per auto-merged change, 2-week rolling.
  - 0 reverts in 2 weeks → owner may widen (move repos into A, raise caps).
  - ≥ 2 reverts in a week → system **auto-shrinks** (suspend Tier A to dry-run mode) and
    says so in the digest, until the owner re-enables.
- **Digest health check**: if the digest console hasn't been opened in 7 days, narad
  flips everything to Tier B (one-tap) — not because something wrong happened, but
  because unwatched autonomy is over-trusted autonomy.
- All merge events live in the `merges` table (`repo, card, sha, tier, caps_file_count,
  caps_line_count, done_check, decision, ts`) — the audit is a `SELECT`, not a story.

## 9. Daily digest (replaces per-event pings)

**One message/day, one tap per pending decision, no other mid-day traffic** except:
verify/check failure of an in-flight card, `/freeze` confirmation, and global events.

```
narad digest — Thu 30 Oct
merged (auto)   karma@aa09a12 — sched loop fix (CI ruff+pytest green, 7+/40-, caps ok)
awaiting tap    vishwakarma@b2c1d33 — branch CI green, [merge] [drop]
unverified      prayog@f44a5bb — no CI, [merge] [drop]
red CI          sampada@cc881e0 — rspec 2 failed; retried once; card held
deployed        portfolio worker v2026-10-30.1 → live, checks green
fell back to me udhyam branch blocked on owner commit conflict
```

Digest becomes read-only after `/freeze`,sheriffing `enabled=False`, and after each
digest-message tap; message boundaries are additive (tap = inline button, no typing).

## 10. Execution roadmap (narad self-implements via board cards, in order)

1. **G1 — `merges` TTL report de + branch-push path in executor** (narad pushes `narad/<card>` branch instead of direct HEAD). No tier logic yet; `daemon/`-own changes stay manual-approved per existing guardrails.
2. **G2 — Tier table + caps from `config/narad.json`** (`"merge_tiers"`, `"caps": {max_files, max_lines}`, `"protected_paths"`); resolver gains tier lookup.
3. **G3 — done-criteria parser + card-validation pass** (Tier A missing-`Done:` → scheduled Tier B; never fails a card mid-run for paperwork).
4. **G4 — check-watcher** (polls GitHub checks API for tier-report runs; free-tier PAT, read:checks only; adds zero new write scopes).
5. **G5 — auto-merge + dry-run qualifier for karma first** (highest-quality CI, real tests, no deploy hookup, 36-test suite, exactly one previous incident). sampada joins after karma's dry-run qualifies.
6. **G6 — digest + inline taps (Tier B), freeze/revert verbs via intent.**
7. **G7 — deploy-on-push second-gate wiring for portfolio/vishwakarma/sampada-frontend.**
8. **G8 — CI bootstrap cards for prayog + narad (public = free unmetered; narad's CI makes rule changes never-auto with reports).**

Cards carry the new done-criteria standard so narad is its own first Tier-A case study.

## 11. Open items (tracked, not blocking)

- Required-checks config on GitHub is a **one-time owner action** per repo (narad can't
  self-serve branch protection); narad prints the exact screen path when a repo first
  hits Tier A.
- Actions-minutes monitor: a weekly digest line "MIN left: N" (private repos), warn < 20%.
- `sampada` deploy branch — confirm `frontend/wrangler.toml` publish origin (on push to
  main, or via workflow only); if workflow-only, its Tier A status is unconditional.
- `fno` CF publish stub is either completed as a project or marked explicitly false in
  the tier table (silently-shipped-pages is the failure mode we don't want to discover).

---

*Guardrails text to replace the push clause in `rules/guardrails.md` once G1–G6 land:*

> **Pushes & merges (v2):** Work ships as `narad/<card-id>` branches. Merges follow the
> per-repo tier table in `config/narad.json`: Tier A auto-merge on green CI + done-criteria
> verified + caps OK + dry-run qualified; Tier B one-tap via digest; Tier C never merges
> without owner action. `narad` itself, `rules/`, `workflows/`, `config/`, all CI/deploy/
> lockfile/secrets paths: never developer-self-approved — Telegram approval, forever.
> `/freeze` immediately suspends all merging; `revert last` / `revert <sha>` always wins;
> narad never pushes a revert without one of them.
