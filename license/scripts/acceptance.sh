#!/usr/bin/env bash
# Acceptance loop against a running worker (npm run dev, or the deployed URL).
#
#   ./scripts/acceptance.sh http://127.0.0.1:8787
#
# issue -> validate -> validate from a second install (refused) -> revoke ->
# validate fails. Needs ADMIN_TOKEN and LICENSE_SECRET in the environment, and
# wrangler for the revoke step.
set -euo pipefail

BASE=${1:-http://127.0.0.1:8787}
ADMIN=${ADMIN_TOKEN:?ADMIN_TOKEN must be set}
EMAIL=${EMAIL:-buyer@example.com}
WRANGLER_CONFIG=${WRANGLER_CONFIG:-wrangler.dev.toml}

say() { printf '\n== %s\n' "$1"; }

say "health"
curl -fsS "$BASE/health"; echo

say "issue"
ISSUED=$(curl -fsS -X POST "$BASE/issue" \
  -H 'content-type: application/json' -H "X-Admin-Token: $ADMIN" \
  -d "{\"tier\":\"pro\",\"customer_email\":\"$EMAIL\"}")
echo "$ISSUED" | sed -E 's/("key": *")[^"]+/\1<redacted>/'
KEY=$(printf '%s' "$ISSUED" | python3 -c 'import json,sys;print(json.load(sys.stdin)["key"])')
TOKEN=$(printf '%s' "$ISSUED" | python3 -c 'import json,sys;print(json.load(sys.stdin)["signed_token"])')

say "validate (first install)"
VALIDATED=$(curl -fsS -X POST "$BASE/validate" -H 'content-type: application/json' \
  -d "{\"key\":\"$KEY\",\"token\":\"$TOKEN\",\"install_id\":\"acceptance-1\"}")
echo "$VALIDATED" | python3 -c 'import json,sys;d=json.load(sys.stdin);print({k:d[k] for k in ("valid","tier","grace_until")})'

say "validate (second install must be refused)"
curl -s -o /dev/null -w 'status=%{http_code}\n' -X POST "$BASE/validate" \
  -H 'content-type: application/json' \
  -d "{\"key\":\"$KEY\",\"install_id\":\"acceptance-2\"}"

say "revoke"
HASH=$(printf '%s' "$KEY" | sha256sum | cut -d' ' -f1)
npx wrangler d1 execute narad-license --local --config "$WRANGLER_CONFIG" \
  --command "UPDATE licenses SET revoked = 1 WHERE key_hash = '$HASH'" >/dev/null
echo "revoked $HASH"

say "validate (must fail)"
curl -s -w '\nstatus=%{http_code}\n' -X POST "$BASE/validate" \
  -H 'content-type: application/json' \
  -d "{\"key\":\"$KEY\",\"install_id\":\"acceptance-1\"}"
