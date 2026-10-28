#!/usr/bin/env bash
# Local run (laptop / dev). On oradev the container entrypoint runs daemon.main.
set -euo pipefail
cd "$(dirname "$0")/.."
exec python3 -m daemon.main
