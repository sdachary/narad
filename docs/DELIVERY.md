# DELIVERY — what each tier ships, and how it gets there

This is the operational half of the product: the tiers, the manifest that
defines them, the webhook that delivers them, and the runbook when something
goes wrong.

---

## 1. The tiers

| Tier | Price | What ships |
|---|---|---|
| **Starter** | $297 | The Notion exporter plugin, three templates with their JSON schemas, the PDF preview renderer, `SETUP.md`, `TEMPLATE_AUTHORING.md`, `SECURITY.md`, the source-available `LICENSE`. |
| **Pro** | $997 | Everything in Starter, plus `daemon/plugins/finance_embeddings.py` and `docs/EMBEDDINGS.md`. The model itself is a **release download**, not a file in the repo (128 MiB does not belong in a git tree). |
| **Enterprise** | $2,997 | Everything in Pro, plus the narad daemon source (`daemon/`), its config (`config/`), the dashboard shell (`web/`), the Rust observer crate (`observer_rs/`), and the deployment files (`Dockerfile`, `docker-compose.yml`, `requirements.txt`, `pyproject.toml`, `.env.example`). White-label rights. |

## 2. The manifest is the source of truth

`functions/_lib/tiers.js` is the manifest. It names, for every tier, the
directories and files that ship; the provisioner copies exactly those paths
out of the source repo (`sdachary/narad` by default). There is no second copy
of the code and no hand-written file list, so a tier cannot claim to ship
something the bundle does not contain.

Two things make that claim checkable:

- **The customer's repo carries the manifest.** `MANIFEST.md` is generated
  from the same module at delivery time and lists every file in the bundle.
- **The tests pin it.** `license/tests/purchase.test.js` asserts that the
  Starter bundle holds the exporter, the templates and the docs — and not the
  rest of the source repo.

Files that are never copied, whatever a tier says: `__pycache__`, `.git`,
`.venv`, `node_modules`, `.pytest_cache`, and the model assets under
`finance-embeddings/` (128 MiB). The one exception is
`finance-embeddings/README.md` in Enterprise: the `Dockerfile` copies that
directory, so the directory has to exist in the build context or the image
build fails. The README says where to put the model files if you want them
baked in.

## 3. How a purchase is delivered

```
payment provider ──POST──▶  /api/purchase        (Pages Function, narad project)
                                │
                                ├─ 1. verify X-Signature  (HMAC-SHA256 hex over the raw body)
                                ├─ 2. claim order_id      (D1: narad-license / purchase_orders)
                                ├─ 3. issue the licence   (the licence core, in the same project)
                                ├─ 4. copy the bundle     (one tarball fetch → one Git tree per directory)
                                ├─ 5. write the delivery files (README, SETUP, LICENSE, LICENSE_KEY.txt, MANIFEST)
                                ├─ 6. mark the order done (the key is stored hashed, never in plaintext)
                                └─ 7. send the onboarding email (Resend)
```

**Endpoints.** Both paths run the same handler:

| URL | Use |
|---|---|
| `https://narad.vayalabs.in/api/purchase` | The one to give a payment provider. `/api/*` is exempt from Cloudflare Access, so nothing sits in front of it. |
| `https://narad-7hc.pages.dev/webhook/purchase` | The path the issue names, on the Pages domain. On the custom domain `/webhook/*` is behind Access and a provider cannot get through it. |

**Payload.**

```json
{
  "order_id": "order-123",
  "customer_email": "buyer@example.com",
  "customer_name": "Jane Buyer",
  "tier": "pro"
}
```

**Signature.** `X-Signature` is the HMAC-SHA256 hex digest of the raw request
body, keyed with `PURCHASE_WEBHOOK_SECRET` (LemonSqueezy's scheme).
`X-Signature-Sha256` is accepted as an alias. The comparison is
constant-time, and a missing or wrong signature is a `401` before anything
else happens — no licence, no repo, no email, no database row.

**Idempotency.** `order_id` is the primary key of `purchase_orders`. The row
is claimed *before* any work starts, so a duplicate delivery finds the claim
and does nothing. A completed order replays as `{"ok": true, "replayed":
true}` — no second repo, no second licence, no second email. The one thing a
replay may still finish is the email, if the first attempt lost it.

**Dry run.** With `PURCHASE_DRY_RUN=1` the handler verifies the signature,
reads the order, logs the whole plan (`purchase_dry_run`) and returns it. It
creates nothing: no licence, no repo, no email, no row.

## 4. Configuration (Pages project `narad`)

| Variable | Kind | What it is |
|---|---|---|
| `PURCHASE_WEBHOOK_SECRET` | secret | The HMAC key shared with the payment provider. |
| `GITHUB_TOKEN` | secret | A token that can create a private repo and push a tree. It creates the repo **under the account that owns the token**. |
| `RESEND_API_KEY` | secret | The sending key. |
| `RESEND_FROM_EMAIL` | plain | The from address, e.g. `Narad <onboarding@vayalabs.in>`. |
| `GITHUB_OWNER` | plain | The account the customer repos are created in (`sdachary`). |
| `SOURCE_REPOSITORY` | plain | Where the bundle is copied from (`sdachary/narad`). |
| `SOURCE_REF` | plain | The branch to copy (`main`). |
| `ADMIN_TOKEN`, `LICENSE_SECRET`, `LICENSE_PUBKEY` | secret | Already there — the licence core uses them. |

The customer repo is created with `auto_init`, then one Git tree per
top-level directory, one commit and one ref update. That is deliberate: a
Pages Function gets 50 subrequests on the free plan, and a 121-file bundle
cannot be copied file by file.

## 5. Owner prerequisites before the first paying customer

Four things are not automated, and each is one small action:

1. **Set the webhook secret in the payment provider.** The same value as
   `PURCHASE_WEBHOOK_SECRET` in Pages. The provider signs the body with it.
2. **Publish the narad runtime image.** Starter and Pro customers get the
   plugin, not the daemon, so they need the runtime:
   `ghcr.io/sdachary/narad:<tag>`, publicly pullable. Today the image is
   built on oradev and the repo is private.
3. **Make the embeddings model reachable.** The model and tokenizer are
   release assets in a private repository, so a customer's download 404s.
   Publishing the model (or the release) publicly closes this.
4. **Invite the customer to their repo.** The repo is created under our
   account because that is where the token lives, and GitHub can only invite
   by username. The onboarding email asks for it; add the customer as a
   collaborator on the repo when they reply.

## 6. Runbook

**The customer lost the onboarding email.** Redeliver the same webhook: the
replay path sends the email again and touches nothing else. The licence key
is in `LICENSE_KEY.txt` in their repo; it is never sent by email.

**The customer was refunded.** Revoke the licence:
`POST /api/license/revoke` with the `X-Admin-Token` header and
`{"key": "NARAD-XXXX-…"}`. The daemon sees the revocation on its next
phone-home and fails closed.

**The repo name was taken.** The handler appends a short hash of the order id
(`jane-buyer-narad-1a2b3c`) and creates the second repo. Both exist; the
order row records which one the customer got.

**A delivery failed halfway.** The order row is removed and any licence
issued for a bundle that never arrived is revoked, so a redelivery starts
clean. If the repo was already created, the row is kept and marked done, and
the redelivery only finishes the email — you never get two repos.

**The bundle drifted from the tier.** Change `functions/_lib/tiers.js`, not
the copy in a customer repo. The manifest is the contract, and the next
delivery follows it.

## 7. Limits worth knowing

- **The repo lives in our account.** We create it because the token can.
  The customer is added as a collaborator afterwards.
- **The bundle is a copy of `main` at delivery time.** It is not a git clone:
  the customer repo has one commit and no history of ours.
- **The model is not in the repo.** 128 MiB, and a git tree is the wrong place
  for it. `MANIFEST.md` says where to get it.
- **One email per order, ever.** The replay path can finish a lost email,
  but it will not send a second one for an order that already has one.
