# licence worker

Issues and validates licence keys for the three narad tiers. Lives in `license/`
inside the narad repo so it versions with the product, but deploys as its own
Cloudflare Worker (own `wrangler.toml`, own D1) so the signing secret never
sits in the daemon's config.

* **Tiers:** `starter`, `pro`, `enterprise`.
* **Storage:** D1. Keys are stored as **sha256 hashes** — a database dump cannot
  be turned back into working keys.
* **Signing:** HMAC-SHA256 over `{key_hash, tier, exp}`. narad holds the same
  `LICENSE_SECRET` and verifies the token **locally**, so a running install
  needs no network per request.
* **Phone-home:** monthly. A token is good for 30 days and there is a further
  **5-day grace**, so a licensed install survives 35 days offline.

## Routes

| Route | Body | Notes |
|---|---|---|
| `POST /issue` | `{tier, customer_email, install_id?}` | Needs `X-Admin-Token`. Returns `{key, tier, signed_token, expires_at}`. The key is shown **once**. |
| `POST /validate` | `{key, install_id, token?}` | Returns `{valid, tier, signed_token, expires_at, grace_until}`. Records `last_seen`, claims the install on first call. |
| `POST /revoke` | `{key}` | Needs `X-Admin-Token`. Sets `revoked=1`; validation fails with `403` from the next call. |
| `GET /health` | — | `{ok, service}`, `503` if D1 is unreachable. |

Failure reasons: `missing_key`, `missing_install_id`, `unknown_key`, `revoked`,
`install_mismatch`, `bad_signature`, `malformed_token`, `no_secret`.

## Setup

```bash
cd /opt/narad/license
npm install
npx wrangler d1 create narad-license          # paste database_id into wrangler.toml
npm run migrate:local                          # or migrate, for the remote DB
npx wrangler secret put LICENSE_SECRET         # invent 32+ random bytes
npx wrangler secret put ADMIN_TOKEN
npm run dev
```

## Test

```bash
npm test
```

miniflare runs a real `workerd` with a real D1, offline: issue → validate →
validate from a second install (refused) → revoke → validate fails, plus a
check that the stored row never contains the plaintext key.

## Verify a token locally (narad side)

```js
import { verifyToken } from "./src/worker.js";
const { ok, tier, exp } = await verifyToken(tokenFromValidate, process.env.LICENSE_SECRET);
```

`ok === false` carries a `reason`; treat any failure as unlicensed and fall back
to the free tier rather than refusing to start.

## Guardrails

* Secrets never live in the repo: `LICENSE_SECRET` and `ADMIN_TOKEN` are Worker
  secrets, `.dev.vars` is gitignored.
* The licence check must degrade gracefully — a network failure or an expired
  token disables paid features, it does not stop narad.
* One key, one install. A key presented from a second `install_id` is refused.
