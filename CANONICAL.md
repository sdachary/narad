# Narad canonical source

`/opt/narad` on **oradev** is the canonical working copy and source of truth
for narad (decision 2026-11-20). GitHub `sdachary/narad` is the sync target;
There is no local working copy — the local folder was deleted 2026-11-20. Work only here on oradev.

Workflow:
- edit/commit/push **on oradev** (`cd /opt/narad && git ...`)
- deploy to the running container with `docker cp` from `/opt/narad`
- run tests with `.venv/bin/python -m pytest tests/ -q -p no:cacheprovider` (venv owned by `ubuntu`)
- `.env` and `data/` are runtime-only and untracked

Git auth uses the `GITHUB_TOKEN` in `.env` via a local credential helper
(username `x-access-token`); no token is stored in `.git/config`.
