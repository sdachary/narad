# GitHub PAT Creation for Narad (G1 Credential Split)

Per G1 §10.6, Narad needs **one fine-grained PAT per repo** with minimal scopes:
- Push `narad/*` branches only
- Create pull requests
- Enable auto-merge
- Read status checks
- **NO** `main` write
- **NO** admin
- **NO** bypass protection

---

## Step-by-step (repeat for each Tier A/B repo)

### 1. Open GitHub PAT settings
Go to: **Settings → Developer settings → Personal access tokens → Fine-grained tokens**
Or direct: `https://github.com/settings/personal-access-tokens/new`

### 2. Token configuration

| Field | Value |
|-------|-------|
| **Token name** | `narad-<repo>` (e.g., `narad-sampada`) |
| **Expiration** | 90 days (or custom; rotate before expiry) |
| **Resource owner** | Your account / organization |
| **Repository access** | **Only select repositories** → pick the target repo |
| **Permissions** | See below |

### 3. Permissions (exact scopes)

**Repository permissions (Read/Write):**

| Permission | Access | Notes |
|------------|--------|-------|
| **Contents** | Read & Write | Required for `git push narad/*` |
| **Pull requests** | Read & Write | Required to create PRs & enable auto-merge |
| **Status checks** | Read-only | Required to read CI status for auto-merge |

**All other permissions: No access** (leave at "No access")

**Critical - DO NOT GRANT:**
- ❌ Administration
- ❌ Actions (write)
- ❌ Codespaces
- ❌ Dependabot alerts
- ❌ Deployments
- ❌ Discussions
- ❌ Environments
- ❌ Issues
- ❌ Metadata (read is implicit)
- ❌ Pages
- ❌ Projects
- ❌ Security events
- ❌ Secrets
- ❌ Variables
- ❌ Webhooks

### 4. Generate and store

1. Click **Generate token**
2. **Copy the token immediately** (shown only once)
3. Add to oradev environment as `GITHUB_TOKEN_<REPO_UPPER>`:
   ```bash
   # Example for sampada:
   export GITHUB_TOKEN_SAMPADA="ghp_xxxxxxxxxxxx"
   # Add to /opt/narad/.env or systemd environment
   ```

### 5. Branch protection (one-time owner action per Tier A repo)

After PAT is created, enable branch protection on `main`:

1. Repo → **Settings → Branches → Add rule**
2. **Branch name pattern**: `main`
3. ✅ **Require a pull request before merging**
4. ✅ **Require status checks to pass before merging** → select all required CI jobs
5. ✅ **Require branches to be up to date before merging**
6. ✅ **Include administrators** (this is critical — narad's identity must NOT be admin)
7. ✅ **Restrict who can push to matching branches** → leave empty (no one pushes directly)

### 6. Verify

Test the token works:
```bash
# In the repo work tree
git push -q https://oauth2:$GITHUB_TOKEN_SAMPADA@github.com/sdachary/sampada.git narad/test-branch:narad/test-branch
# Should succeed

# Try to push to main (should FAIL)
git push -q https://oauth2:$GITHUB_TOKEN_SAMPADA@github.com/sdachary/sampada.git HEAD:main
# Should fail with 403/permission denied
```

---

## Repo → Env var mapping

| Repo | Env var | GitHub org/repo |
|------|---------|-----------------|
| sampada | `GITHUB_TOKEN_SAMPADA` | sdachary/sampada |
| karma | `GITHUB_TOKEN_KARMA` | sdachary/karma |
| fno | `GITHUB_TOKEN_FNO` | sdachary/fno |
| portfolio | `GITHUB_TOKEN_PORTFOLIO` | sdachary/portfolio |
| vishwakarma | `GITHUB_TOKEN_VISHWAKARMA` | sdachary/vishwakarma |
| udhyam | `GITHUB_TOKEN_UDHYAM` | sdachary/udhyam |
| prayog | `GITHUB_TOKEN_PRAYOG` | sdachary/prayog |

---

## Rotation

- Tokens expire in 90 days (configurable)
- Rotate before expiry: generate new → update env → restart narad daemon
- Old token auto-revoked on expiry
- Monitor: `narad stats` shows merge activity per repo

---

## Security notes

- **Never** use a classic token (broad scopes, no repo restriction)
- **Never** share tokens across repos
- **Never** add narad's identity as a collaborator with write access
- The daemon holds tokens; the agent subprocess **never** receives them (§10.6 env scrub)
- Revoking a token on GitHub is the out-of-band kill switch (independent of narad)