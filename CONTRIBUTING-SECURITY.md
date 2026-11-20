# Cloudflare token rotation (narad #29)

Cloudflare Pages deployments (`wrangler pages deploy`) do not support native
GitHub Actions OIDC token exchange — `wrangler` needs an API token. The
`CLOUDFLARE_API_TOKEN` GitHub Actions secret is therefore static by necessity.

Compensating controls:
- Scope the token to Pages:Edit on the `narad` project only (no account-wide access)
- Rotate every 90 days via Cloudflare dashboard -> My Profile -> API Tokens
- After rotation, update the GitHub Actions secret `CLOUDFLARE_API_TOKEN`
- The Cloudflare Access service token (`CF_ACCESS_CLIENT_ID/SECRET`) is separate
  and is set as Pages secrets via `wrangler pages secret put`

When Cloudflare adds OIDC support for Pages, replace the `apiToken` input in
`.github/workflows/preview.yml` with an OIDC exchange step.

## Type safety (narad #22)

`mypy` currently reports ~163 pre-existing errors across 35 daemon files, so it
cannot be a required CI gate yet. Run it non-blocking:

    .venv/bin/python -m mypy -p daemon  # report only, do not block merges
    for f in $(find web/shell -name '*.js' -not -path '*/dist/*'); do node --check "$f"; done

JS syntax IS checked in CI. Reduce mypy errors file-by-file; when the count hits
zero, flip the CI job from report-only to required.
