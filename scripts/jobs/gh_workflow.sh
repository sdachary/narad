#!/bin/bash
# Dispatch a GitHub workflow and print the run log as the job's evidence.
#
# usage: gh_workflow.sh <repo> <workflow-file> [input=value ...]
#
# The token comes from GH_TOKEN/GITHUB_TOKEN in the (scrubbed) environment the
# job service builds; it is never in argv and never printed. The workflow
# itself owns the secrets it needs - that is why a repo's own CI is the right
# place for a job whose credentials live in the repository's secret store.
set -euo pipefail

if [ "$#" -lt 2 ]; then
  echo "usage: gh_workflow.sh <repo> <workflow-file> [input=value ...]" >&2
  exit 2
fi

REPO="$1"
WORKFLOW="$2"
shift 2

INPUTS=()
for kv in "$@"; do
  INPUTS+=(-f "$kv")
done

before="$(gh run list -R "$REPO" --workflow "$WORKFLOW" --limit 20 \
          --json databaseId --jq '.[].databaseId')"

gh workflow run "$WORKFLOW" -R "$REPO" "${INPUTS[@]}"

run_id=""
deadline=$((SECONDS + ${WAIT_SECONDS:-3600}))
while [ "$SECONDS" -lt "$deadline" ]; do
  for id in $(gh run list -R "$REPO" --workflow "$WORKFLOW" --limit 20 \
              --json databaseId --jq '.[].databaseId'); do
    if ! printf '%s\n' "$before" | grep -qx "$id"; then
      run_id="$id"
      break
    fi
  done
  [ -n "$run_id" ] && break
  sleep 10
done

if [ -z "$run_id" ]; then
  echo "no dispatched run appeared for $WORKFLOW in $REPO" >&2
  exit 1
fi

echo "dispatched $REPO $WORKFLOW -> run $run_id"

if ! gh run watch "$run_id" -R "$REPO" --exit-status --interval 15; then
  echo "run $run_id did not succeed" >&2
  gh run view "$run_id" -R "$REPO" --log 2>/dev/null | tail -200 || true
  exit 1
fi

# The evidence: the workflow's own output (counts, labels, calibration).
gh run view "$run_id" -R "$REPO" --log | tail -600
