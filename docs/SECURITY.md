# SECURITY — what this code guarantees, and which test proves it

This is a short list of promises, each with the test that enforces it. If a
promise is not listed here, do not assume it.

Run every test named below with:

```bash
python -m pytest tests/test_notion_exporter.py tests/test_notion_publish.py \
                 tests/test_notion_templates_golden.py tests/test_license.py \
                 tests/test_feedback.py -q
```

---

## 1. No egress by default

**The promise.** The Notion exporter's default path makes **zero network
calls**. Rendering a template, validating a payload and building the block
tree are all local. The only code that talks to Notion is the explicit
publish, and the only endpoint it touches is `api.notion.com`.

- `tests/test_notion_exporter.py::test_dry_run_makes_zero_network_calls` —
  the client is a transport that raises on any request; the dry run passes.
- `tests/test_notion_exporter.py::test_publish_sends_one_page_create` — the
  live path makes exactly one request, and it is the page create.
- `tests/test_notion_exporter.py::test_no_token_is_an_error_not_a_silent_skip` —
  without a token the live path fails loudly; it does not quietly skip.

**The shape of it.** The Notion client is two endpoints and one header, not
the Notion SDK: `POST /v1/pages`, `PATCH /v1/blocks/{id}/children`, `GET
/v1/pages/{id}`. There is no analytics, no telemetry and no "helpful" extra
call.

**The embeddings model** runs locally on CPU (ONNX). It downloads once from a
release and then never phones out; there is no embedding API call.

## 2. The licence is checked locally, with no shared secret

**The promise.** The daemon decides whether it is licensed **offline**, using
a public key compiled into it. The licence server's private key is never in
the customer's hands, so a customer cannot mint their own licence — that is
the whole point of Ed25519 over an HMAC.

- `tests/test_license.py::test_the_signer_matches_the_RFC_8032_test_vector` —
  the signature is checked against the RFC's own vector, not against itself.
- `tests/test_license.py::test_a_token_signed_here_is_accepted_by_narad_s_own_verifier`
  and `::test_narad_rejects_a_token_the_server_did_not_sign` — the two halves
  are checked against each other *and* against the RFC.
- `tests/test_license.py::test_a_foreign_key_cannot_mint_a_token` — another
  keypair is worthless.
- `tests/test_license.py::test_revoked_fails_closed_even_when_not_expired`
  and `::test_expired_past_grace_fails_closed` — revocation and expiry fail
  closed.
- `tests/test_license.py::test_the_phone_home_finds_the_row_from_the_token_alone`
  — the token alone identifies the licence.

**What it does phone home for.** A monthly check-in that refreshes the token
and learns about a revocation. It never sends your data, and a failed
phone-home does not stop the daemon: the last known state is kept and the
daemon logs it. The five-day grace window exists so a missed check-in
becomes a warning, not an outage.

## 3. Secrets never leave the process, and never reach an error

**The promise.** The Notion token is read from the environment at call time,
passed into the client as an argument, and **redacted from anything that
leaves the client**. Notion quotes the offending request in some 4xx bodies,
and those bodies are logged — so the redaction happens at the boundary, not
by trusting the upstream.

- `tests/test_notion_exporter.py::test_the_token_is_never_in_the_error` — a
  4xx that quotes the token does not leak it.
- `tests/test_notion_publish.py::test_the_token_never_appears_in_the_result_or_the_event`
  and `::test_the_token_never_appears_in_a_failure_message` — nor in the
  response body, nor in the event log, nor in the exception the caller sees.
- `tests/test_notion_publish.py::test_a_4xx_is_logged_to_events_and_raised_cleanly`
  — failures are still recorded; they are recorded without the secret.

**Licence keys** are stored as SHA-256 hashes, never in plaintext
(`tests/test_license.py::test_keys_are_stored_hashed_never_in_plaintext`).
The key itself appears exactly once: in the `LICENSE_KEY.txt` file in your
own private repo.

## 4. PII: the feedback loop carries counts, never content

**The promise.** The customer feedback loop reports **counts**, not content.
The payload is a fixed allowlist of keys and numbers — no strings from your
data can ride along, because the emitter cannot write a string that is not in
the allowlist.

- `tests/test_feedback.py::test_payload_is_a_fixed_allowlist` — the payload
  keys are exactly the allowed set.
- `tests/test_feedback.py::test_aggregate_counts_only_allowlisted_payloads_in_the_month`
  — the monthly aggregate counts allowed payloads only.
- `tests/test_feedback.py::test_opt_out_disables_emission` — `NARAD_FEEDBACK=off`
  stops it entirely.
- `tests/test_feedback.py::test_free_install_does_not_report` — only a paid
  install reports at all.

## 5. Audit model

**What is recorded.** The daemon appends to its local SQLite event log
(`log_event` in `daemon/db.py`):

| Event | What it says |
|---|---|
| `notion_publish_ok` | the workflow id and the Notion page id — no content |
| a publish failure | the clean error sentence — no token, no payload |
| embed calls | the hashed user id (16 hex chars of SHA-256), the input count and the model name — no input text |

**What is not recorded.** The Notion token, the licence key, the published
payload, and any free-text customer content.

**Idempotency is part of the audit.** A publish is keyed by `workflow_id`:
re-running it updates the same page instead of creating a second one, so the
event log tells you what happened without the workspace filling up with
duplicates (`tests/test_notion_publish.py::test_republishing_the_same_workflow_does_not_duplicate`).

---

## 6. Architecture guardrails (Enterprise tier, KAN-349)

**The promise.** The Enterprise tier includes the **narad guardrail contract** — the same architecture enforcement that protects Vaya Labs facilities. This contract is not present in Starter or Pro tiers (which do not ship the daemon source).

The contract has three parts:

| File | What it enforces |
|---|---|
| `config/narad.json` | The registry (13 repos), `merge_tiers` A/B/C with `never-auto: [narad]`, `caps` (max_files: 10, max_lines: 500), `ci_cost_class`, `protected_paths/files`, `model_allowlist` (cost-zero, fail-closed). |
| `daemon/gitops.py` | Merge windows, blast-radius caps (`caps_ok`), protected-path gate (`touches_protected`), tier-based merge logic (`tier_for`). |
| `daemon/immutable_core.py` | Pre-push diff rejection on immutable core paths (`daemon/config.py`, `rules/guardrails.md`, `config/narad.json`, auth/step-up code, narad's CI, CODEOWNERS). |
| `daemon/checkwatch.py` | Auto-merge watch for Tier A repos (polling, dry-run gate, fail-closed on missing checks). |
| `rules/guardrails.md` | Never/Always/Self-improve rules for the daemon and delegated opencode calls. |

**Tests that enforce the guardrails:**

- `tests/test_gitops.py::test_caps_ok_blocks_over_cap` — blast-radius cap fails closed on auto-merge.
- `tests/test_gitops.py::test_touches_protected_catches_config_and_daemon` — protected-path gate catches changes to daemon/, config/, rules/.
- `tests/test_immutable_core.py::test_immutable_core_rejects_config_changes` — pre-push diff rejects changes to `daemon/config.py` and `config/narad.json`.
- `tests/test_immutable_core.py::test_immutable_core_rejects_guardrails_changes` — rejects changes to `rules/guardrails.md`.
- `tests/test_checkwatch.py::test_dry_run_blocks_until_repo_graduates` — dry-run gate enforces recorded merges before auto-merge.

**What the guardrails do not do:**

- They do not prevent you from editing code — they require **owner approval** for protected paths.
- They do not ship to Pro or Starter — those tiers do not include the daemon source.
- They do not phone home to enforce — the contract is enforced locally in your deployment.

---

## 7. What this is not

Being explicit about the edges, because a security document that only lists
the good parts is marketing:

- **The code you hold, you can read.** A customer has the daemon source. That
  is why the licence is a *signature* and not a shared secret: source access
  must not mean licence forging.
- **The Exporter validates structure, not truth.** It guarantees the block
  tree is well-formed and that the payload matches the schema. It cannot
  know whether a number is correct.
- **The dry run is not a sandbox.** It makes no network calls, but it runs your
  template. A template is Jinja2, not arbitrary Python — but do not ship a
  template you would not run yourself.
- **The licence is per organisation, not per machine.** A second machine on
  the same key is refused once the first one has claimed it; that is the
  sharing limit, and it is enforced by the server, not by the daemon.
- **The audit log is local.** It lives in your own database (`/data`). It is
  yours; nothing is shipped anywhere.

## 8. Reporting a problem

Reply to your onboarding email. Include the request id and the event log
around the failure. Do not include the Notion token or the licence key — we
never need them, and you should never send them.
