#!/usr/bin/env bash
# Fails loudly if any dependency is unreachable. Used by healthcheck + compose healthcheck later.
set -euo pipefail
cd "$(dirname "$0")/.."
source .env 2>/dev/null || true

python3 - <<'EOF'
import sys, urllib.request
import daemon.config as cfg

missing = cfg.check_env()
if missing:
    print(f"FATAL missing env: {missing}"); sys.exit(1)

def head(url, tok_header=None):
    req = urllib.request.Request(url, method="GET")
    if tok_header:
        req.add_header("Authorization", f"Bearer {tok_header}")
        req.add_header("Notion-Version", "2022-06-28")
    return urllib.request.urlopen(req, timeout=10).status

head(f"https://api.telegram.org/bot{cfg.TG_TOKEN}/getMe")
print("telegram: ok")
head("https://api.notion.com/v1/users/me", cfg.NOTION_TOKEN)
print("notion: ok")
print("healthcheck: pass")
EOF
