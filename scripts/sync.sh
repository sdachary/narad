#!/usr/bin/env bash
set -euo pipefail
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEST="$HOME/.config/opencode"
mkdir -p "$DEST/agents" "$DEST/commands"
cp -v "$SRC/agents/narad.md" "$DEST/agents/narad.md"
cp -v "$SRC/commands/narad.md" "$DEST/commands/narad.md"
echo "[NARAD] Synced agents/commands to $DEST"
echo "[NARAD] Remember to merge config/opencode.narad.jsonc.example into $DEST/opencode.jsonc"
echo "[NARAD] Run: opencode reload"
