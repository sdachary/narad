# Licence keys

Issues and validates licence keys for the three narad tiers. These are **Pages
Functions** in the narad project (`functions/api/license/*`, core in
`functions/_lib/license.js`), so `wrangler pages deploy web --project-name=narad`
is the only deployment — no second Worker.

* **Tiers:** `starter`, `pro`, `enterprise`.
* **Storage:** D1 `narad-license`, binding `DB` from the root `wrangler.toml`.
  Keys are stored as **sha256 hashes** — a database dump cannot be turned back
  into working keys.
* **Signing:** **Ed25519** (RFC 8032) over `{key_hash, tier, exp, period_end?}`.
  The token is `v2.<b64url(payload)>.<b64url(signature)>`. narad verifies it with the
  **public** half alone, so a running install needs no network per request —
  and the customer, who holds the daemon, cannot mint their own licence.
* **Period:** `period_end` is the end of the paid period, in unix seconds.
  `NULL` is a perpetual licence. The daemon stops at whichever comes first: a
  stale token or the end of the paid period.
* **Phone-home:** monthly. A token is good for 35 days (30-day phone-home plus
  5 days of slack), so a licensed install survives an offline month.

> The daemon and the server must agree on the scheme. The server used to sign
> **HMAC v1** tokens while `daemon/license.py` verified **Ed25519 v2** ones, so
> every real licence was rejected. Both halves passed their own tests, which is
> why it slipped through; `tests/license.test.js` now verifies a token signed
> here with **narad's own Python verifier**, cross-language.

## Routes

| Route | Body | Notes |
|---|---|---|
| `POST /api/license/issue` | `{tier, customer_email, install_id?, period_end?, provider?, provider_event_id?}` | Needs `X-Admin-Token`. Returns `{key, tier, period_end, signed_token, expires_at}`. The key is shown **once**. |
| `POST /api/license/validate` | `{key, install_id, token?}` | Returns `{valid, tier, period_end, signed_token, expires_at, grace_until}`. Records `last_seen`, claims the install on first call. `key` is the licence key or the token; when a `token` is sent it is verified and the row is found through its `key_hash` claim. |
| `POST /api/license/revoke` | `{key}` | Needs `X-Admin-Token`. Sets `revoked=1`; the next validate answers `403`. |
| `GET /api/license/health` | — | `{ok, service}`, `503` if D1 is unreachable. |

The extend and revoke-by-email paths (`extend`, `revokeByEmail` in
`functions/_lib/license.js`) are called in-process by the purchase webhook:
a renewal moves the period, a cancellation ends the entitlement.

Failure reasons: `missing_key`, `missing_install_id`, `unknown_key`, `revoked`,
`install_mismatch`, `bad_signature`, `malformed_token`, `no_secret`,
`no_pubkey`, `db_unavailable`.

## Schema

`migrations/0001_licenses.sql` is the source of truth and `wrangler.toml` points
`migrations_dir` at it:

```bash
npx wrangler d1 migrations apply narad-license --remote
```

`functions/_lib/license.js` also carries the same statements and applies them
idempotently once per isolate. That is a safety net, not the normal path: it
means a fresh database still works if the migration was never run, and
`tests/license.test.js` asserts the inlined copy still matches the migration file
so the two cannot drift silently.

## Test

```bash
cd license
npm install
npm test
```

miniflare runs a real `workerd` with a real D1, offline: issue → validate →
validate from a second install (refused) → revoke → validate fails, plus a check
that the stored row never contains the plaintext key and that the inlined schema
matches the migration.

Two of the checks are **cross-language**, and they are the point of the suite:

* the JS signer reproduces the RFC 8032 §7.1 test vector byte for byte — the
  same vector `tests/test_license.py` pins the Python side to;
* a token signed by the Pages Function is verified by **narad's own Python
  verifier** (`daemon/license.py`), and narad rejects a token signed by a
  different key.

## Secrets

Set once per Pages project, never committed:

```bash
wrangler pages secret put LICENSE_SECRET --project-name narad   # base64 PKCS8 Ed25519 private key
wrangler pages secret put LICENSE_PUBKEY --project-name narad   # 64 hex chars, the public half
wrangler pages secret put ADMIN_TOKEN    --project-name narad   # guards issue/revoke
```

Mirrored in `Work/.secrets/sops/narad-license.env` (sops, mode 600).

### Generate the keypair

Once. The private half signs; the public half verifies. `LICENSE_PUBKEY` and
the daemon's `NARAD_LICENSE_PUBKEY` are the same value.

```bash
node -e 'const c=require("crypto"),k=c.generateKeyPairSync("ed25519");
console.log("LICENSE_SECRET="+k.privateKey.export({type:"pkcs8",format:"der"}).toString("base64"));
console.log("LICENSE_PUBKEY="+k.publicKey.export({type:"spki",format:"der"}).subarray(-32).toString("hex"));'
```

Workers signs Ed25519 through WebCrypto (`crypto.subtle`), so no library and
no second crypto stack. `LICENSE_SECRET` is a PKCS8 blob because that is the
one unambiguous way to import a private key; the public key is raw hex because
that is what `daemon/main.py` already parses.

## Verify a token locally (narad side)

```js
import { verifyToken } from "../functions/_lib/license.js";
const { ok, tier, exp } = await verifyToken(tokenFromValidate, process.env.LICENSE_PUBKEY);
```

`ok === false` carries a `reason`; treat any failure as unlicensed and fall back
to the free tier rather than refusing to start.

## Guardrails

* Secrets never live in the repo; `.dev.vars` is gitignored.
* The licence check degrades gracefully — a network failure or an expired token
  disables paid features, it does not stop narad.
* One key, one install. A key presented from a second `install_id` is refused.

## Enforcement inside narad (KAN-276)

`daemon/license.py` verifies the token **locally** with a public key compiled
in, so a running install never asks the network whether it is licensed.

* `NARAD_LICENSE_KEY` — the **token** issued by `/api/license/issue` (`v2.…`).
  The daemon holds the token, not the raw key, and sends it as both `key` and
  `token` on the phone-home; the server finds the row through the token's
  `key_hash` claim.
* `NARAD_LICENSE_PUBKEY` — the Ed25519 public key, 64 hex chars. The same
  value as the Pages secret `LICENSE_PUBKEY`.
* `NARAD_INSTALL_ID` — stable id for this install, sent with the phone-home.
* `NARAD_LICENSE_SERVER` — e.g. `https://narad.vayalabs.in`. Optional.

States: `unlicensed` (no key, free tier, nothing broken) → `invalid` (bad
signature) → `revoked` / `expired` (fail closed) → `grace` (full function,
warning) → `valid`. A phone-home failure logs and keeps the last known state.

Why Ed25519 and not the HMAC from KAN-275: the customer runs the daemon, so a
shared secret inside it is a secret they can use to mint their own licence. The
stdlib has no Ed25519, so `daemon/license.py` carries the RFC 8032 reference
arithmetic, pinned in tests to the RFC's own vectors.

`GET /api/license` reports state, tier, expiry, grace and per-feature flags.
Premium routes answer **402** with the reason via `premium_gate(feature)`.
