# DELIVERY — what each tier ships, and how it gets there

This is the operational half of the product: the tiers, the manifest that
defines them, the checkout, the webhook that delivers them, and the runbook
when something goes wrong.

---

## 1. The tiers

| Tier | Price (per year, GST-inclusive) | What ships |
|---|---|---|
| **Starter** | ₹9,999 / $119 | The Notion exporter plugin, three templates with their JSON schemas, the PDF preview renderer, `SETUP.md`, `TEMPLATE_AUTHORING.md`, `SECURITY.md`, the source-available `LICENSE`. |
| **Pro** | ₹29,999 / $359 | Everything in Starter, plus `daemon/plugins/finance_embeddings.py` and `docs/EMBEDDINGS.md`. The model itself is a **release download**, not a file in the repo (128 MiB does not belong in a git tree). |
| **Enterprise** | ₹99,999 / $1,199 | Everything in Pro, plus the narad daemon source (`daemon/`), its config (`config/`), the dashboard shell (`web/`), the Rust observer crate (`observer_rs/`), and the deployment files (`Dockerfile`, `docker-compose.yml`, `requirements.txt`, `pyproject.toml`, `.env.example`). White-label rights, and the architecture guardrails (`config/narad.json`: merge tiers, blast-radius caps, protected paths, cost class). |

The prices are in `functions/_lib/tiers.js`, which is also what the checkout
charges and what `GET /api/pay/tiers` serves to the pricing page. One number,
three places that cannot disagree.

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
pricing page (vayalabs.in) ──▶ /api/pay/order   → Razorpay subscription + Checkout.js
                                        │
                                        │  the customer pays Razorpay
                                        ▼
Razorpay ──POST──▶  /api/purchase        (Pages Function, narad project)
                                │
                                ├─ 1. verify X-Razorpay-Signature  (HMAC-SHA256 hex over the raw body)
                                ├─ 2. read the event         (subscription.activated / .charged / .cancelled …)
                                ├─ 3. claim the order id     (D1: narad-license / purchase_orders)
                                ├─ 4. issue or extend the licence (the licence core, in the same project)
                                ├─ 5. copy the bundle     (one tarball fetch → one Git tree per directory)
                                ├─ 6. mark the order done (the key is stored hashed, never in plaintext)
                                └─ 7. send the email (Resend)
```

**Endpoints.** Both paths run the same handler:

| URL | Use |
|---|---|
| `https://narad.vayalabs.in/api/purchase` | The one to give Razorpay. `/api/*` is exempt from Cloudflare Access, so nothing sits in front of it. |
| `https://narad-7hc.pages.dev/webhook/purchase` | The same handler on the Pages domain, where nothing sits in front of it at all. |

**Signature.** `X-Razorpay-Signature` is the HMAC-SHA256 hex digest of the raw
request body, keyed with `PURCHASE_WEBHOOK_SECRET`. The comparison is
constant-time, and a missing or wrong signature is a `401` before anything
else happens — no licence, no repo, no email, no database row.

**The tier comes from the server's plan map, never from the payload.**
`RAZORPAY_PLANS` maps a Razorpay plan id to a tier, and only that map decides
what the customer bought. A customer can write notes on a checkout; a tier in
the notes is a tier the customer chose, so it is ignored.

**Events.**

| Event | What happens |
|---|---|
| `subscription.activated` | The first payment: issue the licence, create the repo, send the onboarding email. |
| `subscription.charged` | A renewal: extend the paid period, re-deliver the bundle into the same repo, send a renewal note. |
| `payment.captured`, `payment_link.paid` | A one-off payment: same as the activation, with the tier's own year as the period. |
| `subscription.cancelled`, `subscription.halted`, `subscription.pending` | Revoke the licence. |
| anything else | Ignored — a `200 {"ok": true, "ignored": true}`, because a webhook that answers 4xx is retried for hours. |

**Idempotency.** The order id is the primary key of `purchase_orders`: the
payment id for a payment, the subscription id otherwise. The row is claimed
*before* any work starts, so a duplicate delivery finds the claim and does
nothing. A completed order replays as `{"ok": true, "replayed": true}` — no
second repo, no second licence, no second email. The one thing a replay may
still finish is the email, if the first attempt lost it.

**Dry run.** With `PURCHASE_DRY_RUN=1` the handler verifies the signature,
reads the event, logs the whole plan (`purchase_dry_run`) and returns it. It
creates nothing: no licence, no repo, no email, no row.

## 4. The public payment API

The pricing page on vayalabs.in opens the checkout. Three endpoints, all under
`/api/`, all with a CORS allow-list of `vayalabs.in` — a wildcard would let
any site start a checkout against our account.

| Endpoint | What it does |
|---|---|
| `GET /api/pay/tiers` | The prices, straight from the manifest, so the page cannot show a stale number. |
| `POST /api/pay/order` | Creates the Razorpay subscription for the tier and returns the public key and the subscription id. The amount and the plan are the server's; the request only carries the tier, the email and the name. |
| `POST /api/pay/verify` | Checks the checkout signature (`HMAC-SHA256` of `"<id>\|<payment id>"`). It confirms the payment and grants nothing. |

**Checkout never grants access.** The licence, the private repo and the
onboarding email all come from the webhook. A customer who closes the browser
after paying still gets everything, because Razorpay sends the event whether
or not anyone is watching.

`POST /api/entitlement` is the other half: a service asks it what a customer
is entitled to right now (tier, end of the paid period, and whether the
guardrails are included). chitragupta is the first caller.

## 5. Configuration (Pages project `narad`)

| Variable | Kind | What it is |
|---|---|---|
| `PURCHASE_WEBHOOK_SECRET` | secret | The HMAC key shared with Razorpay. |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | secret | The Razorpay API credentials. The secret never appears in a response or a log line. |
| `RAZORPAY_PLANS` | plain | JSON: `{"<plan id>":"<tier>"}`. The server's plan map — the only thing that decides a tier. |
| `RAZORPAY_TOTAL_COUNT` | plain | How many annual periods the subscription is charged for (default 10). |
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

## 6. Owner prerequisites before the first paying customer

Six things are not automated, and each is one small action:

1. **Create three Razorpay plans** — Starter, Pro, Enterprise — each for
   ₹9,999 / ₹29,999 / ₹99,999 per year, and put their ids in `RAZORPAY_PLANS`
   as `{"<plan id>":"<tier>"}`. Until a tier has a plan it is not sold: the
   checkout answers `503 no_razorpay_plan_for_tier` and the pricing page marks
   it unavailable.
2. **Set the webhook secret in Razorpay.** The same value as
   `PURCHASE_WEBHOOK_SECRET` in Pages, pointed at
   `https://narad.vayalabs.in/api/purchase`. Razorpay signs the body with it.
3. **Finish KYC and the GSTIN.** Razorpay needs both before it can settle
   INR. This is the commercial gate, and it is a board item, not a code item.
4. **Publish the narad runtime image.** Starter and Pro customers get the
   plugin, not the daemon, so they need the runtime:
   `ghcr.io/sdachary/narad:<tag>`, publicly pullable. Today the image is
   built on oradev and the repo is private.
5. **Make the embeddings model reachable.** The model and tokenizer are
   release assets in a private repository, so a customer's download 404s.
   Publishing the model (or the release) publicly closes this.
6. **Invite the customer to their repo.** The repo is created under our
   account because that is where the token lives, and GitHub can only invite
   by username. The onboarding email asks for it; add the customer as a
   collaborator on the repo when they reply.

International customers pay in USD on a Razorpay Payment Page instead of the
embedded checkout; the payment page posts to the same webhook, and the tier
comes from the same plan map.

## 7. Runbook

**The customer lost the onboarding email.** Redeliver the same event: the
replay path sends the email again and touches nothing else. The licence key
is in `LICENSE_KEY.txt` in their repo; it is never sent by email.

**The customer was refunded, or cancelled.** The cancellation event revokes
the licence by itself. To do it by hand:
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

## 8. Limits worth knowing

- **The repo lives in our account.** We create it because the token can.
  The customer is added as a collaborator afterwards.
- **The bundle is a copy of `main` at delivery time.** It is not a git clone:
  the customer repo has one commit and no history of ours.
- **A renewal refreshes the bundle, it does not merge it.** The files the
  bundle owns are replaced; anything else the customer added is carried over
  untouched. A file the customer edited and the bundle also ships is
  overwritten by the bundle's version — the customer is told to keep their
  own copy outside the repo.
- **The model is not in the repo.** 128 MiB, and a git tree is the wrong place
  for it. `MANIFEST.md` says where to get it.
- **One email per order, one renewal note per renewal.** The replay path can
  finish a lost email, but it will not send a second one for an order that
  already has one.
