# SETUP — from a fresh machine to a published Notion page

This is the whole path, with nothing assumed. It takes about fifteen minutes
and makes no paid call until step 6.

---

## 0. What you bought

| Tier | Price (per year, GST-inclusive) | What is in your repo |
|---|---|---|
| **Starter** | ₹9,999 / $119 | The Notion exporter plugin, three templates with their schemas, the PDF preview renderer, and these docs. |
| **Pro** | ₹29,999 / $359 | Everything in Starter, plus the finance embeddings plugin and its model (a release download — see `MANIFEST.md`). |
| **Enterprise** | ₹99,999 / $1,199 | Everything in Pro, plus the whole narad daemon source, its config, the dashboard shell, the nisha workflows, **and the architecture guardrail contract** (config/narad.json, daemon/gitops.py, daemon/immutable_core.py, daemon/checkwatch.py, rules/guardrails.md). White-label rights. |

Your licence is **annual**. It is renewed by the payment provider, not by us,
and when it renews we refresh your repo with the current bundle — your own
files stay where they are, and your licence key does not change.

`MANIFEST.md` in your repo lists every file, generated from the same manifest
the delivery used — it cannot drift from what you actually received.

You need:

- a Linux or macOS machine (any VPS will do) with **Docker**, or **Python 3.12**;
- a **Notion integration token** and a **parent page** to publish into (step 1);
- your **licence** (step 2).

---

## 1. Notion: an integration and a parent page

1. Create an internal integration at <https://www.notion.so/my-integrations>.
   Name it anything. Copy the **Internal Integration Token** (`ntn_…`).
2. Open the page your reports should live under in Notion.
3. In the page's `•••` menu choose **Connections** and add your integration.
   Until you do this, every publish returns 404 — Notion hides pages the
   integration cannot see.
4. Copy that page's id from its URL:
   `https://www.notion.so/Your-Page-<32 hex characters>` → the last part.
5. Keep both values. They go into `.env` in step 4.

The integration only needs "insert content" capabilities. Nothing else is
granted to it, and the daemon never sends the token anywhere except Notion.

---

## 2. Put the licence in place

Your repo has `LICENSE_KEY.txt` at the root. It holds two things:

- the **licence key** (`NARAD-XXXX-…`) — the secret;
- the **signed token** (`v2.…`) — what the daemon actually reads.

The daemon checks the token locally, with a public key compiled into it. It
therefore knows whether it is licensed **without a network call**, and the
token cannot be forged by anyone who has your source code.

```bash
# NARAD_LICENSE_KEY must be the *token* (the v2.… line), not the key itself.
export NARAD_LICENSE_KEY="$(grep 'v2\.' LICENSE_KEY.txt | head -1 | awk '{print $NF}')"

# A stable id for this machine. Any string; keep it the same on this machine.
export NARAD_INSTALL_ID="$(hostname)-$(id -u)"
```

The token is refreshed by a monthly phone-home. If the machine is offline the
daemon keeps working for a five-day grace window, then premium features stop
and the dashboard tells you why.

The token also carries the end of the period you paid for. The daemon stops at
whichever comes first: the token going stale, or your paid period ending. A
renewal does not change your key — `LICENSE_KEY.txt` keeps its value, and
`GET /api/license` shows the new end date.

---

## 3. Run narad

### 3a. Starter and Pro — the runtime image

Your repo holds the plugin, not the runtime. The runtime is a published image:

```bash
docker pull ghcr.io/sdachary/narad:latest
```

Then run it with your plugin mounted next to the runtime's own plugins:

```bash
docker run -d --name narad \
  -p 127.0.0.1:8082:8082 \
  --env-file .env \
  -v "$PWD/daemon/plugins/notion_exporter.py:/app/daemon/plugins/notion_exporter.py:ro" \
  -v "$PWD/daemon/plugins/notion_templates:/app/daemon/plugins/notion_templates:ro" \
  -v "$PWD/daemon/plugins/notion_export:/app/daemon/plugins/notion_export:ro" \
  -v "$PWD/data:/data" \
  ghcr.io/sdachary/narad:latest
```

The runtime looks for plugins in `/app/daemon/plugins`, so your
`notion_exporter.py`, `notion_templates/` and `notion_export/` are picked up on
start — next to the runtime's own plugins, which are left alone.

> If the pull is refused, reply to your onboarding email: we will send you a
> runtime tarball or add you to the release. You do not need the daemon source
> to use the plugin.

### 3b. Enterprise — build from the source in your repo

```bash
docker compose up -d --build narad
```

That builds the image from the `Dockerfile` in your repo and starts narad with
Redis and the tunnel sidecar. A fresh clone builds as it is: the embeddings
model is downloaded on first use, not baked into the image (see
`docs/EMBEDDINGS.md`).

Without Docker:

```bash
python3.12 -m venv .venv && . .venv/bin/activate
pip install -e .
cp .env.example .env       # then edit it, step 4
python -m daemon.main
```

The daemon serves its API on `127.0.0.1:8082`.

---

## 4. The environment file

Create `.env` next to the repo root:

```ini
# Notion (step 1)
NOTION_TOKEN=ntn_your_integration_token
NOTION_TEMPLATE_PARENT_PAGE_ID=your_parent_page_id

# Licence (step 2)
NARAD_LICENSE_KEY=v2.your_token_here
NARAD_INSTALL_ID=your-machine-id

# The daemon's own API token — required for the mutating endpoints.
NARAD_API_TOKEN=any-long-random-string
```

Nothing else is required to publish. The daemon reads `.env` from its working
directory and the environment; an environment variable always wins over the
file.

---

## 5. Dry run — prove the template renders (no token, no network)

This step needs **no Notion token** and makes **no network call at all**. It
renders the template into the Notion block tree and prints it, so you can see
exactly what would be published.

Write the sample data:

```bash
cat > payload.json <<'JSON'
{
  "title": "Acme Traders — finance",
  "as_of": "2026-12-08",
  "currency": "INR",
  "summary": {"net_worth": 1250000.0, "month_income": 240000.0, "month_expense": 158500.5},
  "accounts": [
    {"name": "Current account", "kind": "bank", "balance": 412000.0},
    {"name": "Cash box", "kind": "cash", "balance": 18500.0}
  ],
  "obligations": [
    {"name": "GST for November", "due": "2026-12-20", "amount": 42000.0},
    {"name": "Office rent", "due": "2026-12-05", "amount": 35000.0}
  ],
  "notes": ["Two invoices await the customer GSTIN."]
}
JSON
```

Render it **inside the running daemon** — this works on every tier, because
the daemon is always running and your plugin is mounted into it:

```bash
cat payload.json | docker exec -i narad python -c '
import json, sys
from daemon.plugins.notion_exporter import NotionExporter
payload = json.load(sys.stdin)
result = NotionExporter().export(payload, "finance_dashboard", dry_run=True)
print(result["count"], "blocks, no network calls were made")
'
```

Expected:

```
10 blocks, no network calls were made
```

With the source in your repo (Enterprise) you can also render it directly:

```bash
python - <<'PY'
import json
from daemon.plugins.notion_exporter import NotionExporter

payload = json.load(open("payload.json"))
result = NotionExporter().export(payload, "finance_dashboard", dry_run=True)
print(f'{result["count"]} blocks, no network calls were made')
print(json.dumps(result["blocks"][:3], indent=2))
PY
```

If you see a `SchemaError`, the payload does not match the template's contract
— the error names the exact field path (`$.accounts[0].balance`). The contract
is in `daemon/plugins/notion_templates/schema/finance_dashboard.schema.json`.

The three templates you have are `finance_dashboard`, `gst_compliance` and
`career_tracker`. Each has its own schema; the sample above fits
`finance_dashboard` only.

---

## 6. Publish for real

```bash
curl -sS -X POST http://127.0.0.1:8082/api/notion/publish \
  -H 'content-type: application/json' \
  -d "{\"workflow_id\": \"first-run\", \"template_type\": \"finance_dashboard\", \"workflow_output\": $(cat payload.json)}"
```

Expected:

```json
{"dry_run": false, "template": "finance_dashboard", "page_id": "…", "url": "https://www.notion.so/…", "count": 12}
```

The page is now in Notion under your parent page. **Re-publishing the same
`workflow_id` updates that page instead of creating a second one**, so a
re-run is safe.

---

## 7. If it does not work

| What you see | What it means | What to do |
|---|---|---|
| `402` and *"No licence key"* | The daemon has no token, or the token is not the `v2.…` line. | Copy the token line from `LICENSE_KEY.txt` into `NARAD_LICENSE_KEY`. |
| `402` and *"Tier … does not include this feature"* | The licence is for a different tier. | Check `GET /api/license`. |
| `503` *"Notion publishing is not configured"* | `NOTION_TOKEN` or `NOTION_TEMPLATE_PARENT_PAGE_ID` is missing. | Set both (step 1 and 4) and restart the daemon. |
| `404` from Notion | The integration cannot see the parent page. | Share the parent page with the integration (step 1.3) — Notion hides pages it cannot see. |
| `502` *"Notion rejected the page"* | A block was malformed, or the page is over Notion's limit. | The message names the block index. Notion also caps a create at 100 children; the exporter truncates, so this usually means a bad template. |
| `Connection refused` on 8082 | The daemon is not running. | `docker logs narad`, or run it in the foreground. |

Every failure message is one clean sentence, and the Notion token never
appears in it — see `docs/SECURITY.md`.

---

## 8. Where the licence is checked

The check happens in the daemon, on the request path, not at startup:

- `GET /api/license` — the current state, the tier, the expiry and the
  features it unlocks.
- `POST /api/notion/publish` — a premium feature; without a licence it
  answers 402 and says what is missing.

The daemon verifies the token with a public key and never needs to reach us
to know it is licensed. It phones home monthly to pick up a fresh token and to
learn about a revocation.

---

## 9. Next

- Add your own template: `docs/TEMPLATE_AUTHORING.md`.
- What the code guarantees, and which test proves each guarantee:
  `docs/SECURITY.md`.
- What your tier includes, and what else it needs: `MANIFEST.md`.