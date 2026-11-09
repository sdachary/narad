# Narad Role Assignment for acharylab-infrastructure

**Date**: 2026-11-09  
**Context**: Mapping Narad v2 capabilities to acharylab-infrastructure reality

---

## Executive Summary

Based on the actual infrastructure (oradev + oradb), here's the definitive role assignment for Narad v2. The infrastructure has **two Oracle Cloud VMs** (oradev + oradb) with specific services running on each. Narad v2 will be the **single observability layer** that consolidates all monitoring.

---

## Infrastructure Map

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                         ACHARYLAB INFRASTRUCTURE                            │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  ┌─────────────────────────────┐     ┌─────────────────────────────────┐  │
│  │        oradev (dev/CA/DNS)  │     │           oradb (prod)          │  │
│  │  10.0.1.10 / 100.122.170.36 │     │  10.0.1.46 / 140.245.227.176   │  │
│  │  2 vCPU / 954 MiB           │     │  2 vCPU / 956 MiB               │  │
│  ├─────────────────────────────┤     ├─────────────────────────────────┤  │
│  │ SERVICES:                    │     │ SERVICES:                       │  │
│  │  • mcp-hub (MCP Hub :3000)  │     │  • Caddy :443 (reverse proxy)   │  │
│  │  • ttyd (:7681)             │     │  • PostgreSQL 16 (:5432)        │  │
│  │  • Pi-hole :53/8081/9443    │     │  • Redis :6379                  │  │
│  │  • Unbound :5335            │     │  • Docker (4 containers)        │  │
│  │  • step-ca :8443            │     │    - sampada (Rails :3002)      │  │
│  │  • Tailscale :41641/udp     │     │    - sampada-sidekiq            │  │
│  │  • fail2ban, cron           │     │    - gatus :8080 (monitoring)   │  │
│  │  • Tailscale (100.122.170.36)│     │    - supabase_postgrest :3000   │  │
│  ├─────────────────────────────┤     ├─────────────────────────────────┤  │
│  │ NETWORK:                     │     │  • better-auth :4000            │  │
│  │  • Tailscale (100.122.170.36)│     │  • sadhan :4002                 │  │
│  │  • UFW (22 only) + fail2ban  │     │  • mail-relay :4001            │  │
│  │  • UFW active (22 only)      │     │  • mail-relay :4001            │  │
│  └─────────────────────────────┘     │  • supabase_postgrest :3000     │  │
│                                      │  • gatus :8080 (monitoring)     │  │
│                                      └─────────────────────────────────┘  │
│                                                                             │
│  NETWORK:                                                                  │
│  • Tailscale mesh: oradev (100.122.170.36) ↔ oradb (100.122.170.x)       │
│  • OCI Security Lists: oradev (22 only), oradb (OCI SG 22 only)         │
│  • Caddy :443 is Cloudflare-proxied (NO direct 443 from internet)        │
│  • All domain traffic: *.vayalabs.in → Cloudflare → Caddy → services    │
│                                                                             │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## Narad Role Assignment Matrix

| Domain | Narad Owns | Infrastructure Provides | External/Owner Action |
|--------|------------|------------------------|----------------------|
| **Infra Observability** | ✅ All polling, checks, normalization | Provides service endpoints | Define SLOs per service |
| **CI/CD Observability** | ✅ GitHub/GitLab polling | GitHub/GitLab repos exist | Configure repos to watch |
| **K8s Observability** | ⚠️ K8s plugin incomplete | No K8s cluster (oradb is VMs) | **NA** - No K8s cluster |
| **Secret Drift** | ✅ SOPS/SealedSecrets ready | SOPS/SealedSecrets in use | Configure repos to scan |
| **Cert Monitoring** | ✅ LE + cert-manager + TLS | Caddy + Cloudflare certs | Domain list in config |
| **System Metrics** | ✅ psutil on oradb | oradb has psutil | Install psutil on oradev too |
| **Log Analysis** | ✅ journalctl + file tails | journald + app logs | Log paths in config |
| **Health Endpoints** | ✅ HTTP(S) + TCP + DNS | All services have /health | Add /health to each service |
| **Cert Expiry** | ✅ LE + cert-manager + TLS | Caddy + Cloudflare certs | Domain list in config |
| **Uptime Monitoring** | ⚠️ Gatus exists | Gatus runs on oradb:8080 | **NARAD WILL REPLACE GATUS** |
| **CI/CD Visibility** | ✅ GitHub/GitLab ready | GitHub Actions + GitLab CI | Repo list in config |
| **Secret Drift** | ✅ SOPS/SealedSecrets ready | SOPS in use | Repo paths in config |
| **Cert Expiry** | ✅ LE + cert-manager + TLS | Caddy + CF certs | Domain list in config |
| **Log Analysis** | ✅ journalctl + file tails | journald + app logs | Log paths in config |
| **AI Log Analysis** | ✅ Ollama ready | ollama on oradev | Model: llama3.1:8b |
| **Alerting** | ✅ Telegram + dedup | Telegram bot configured | Chat IDs in .env |
| **Auth/Access** | ✅ Cloudflare Access + Token | Cloudflare Access + CF Worker | Domain config |

---

## Service-to-Narad Mapping (Who Owns What)

| Service | Host | Narad Plugin | Check Type | Endpoint | Owner |
|---------|------|--------------|------------|----------|-------|
| **mcp-hub** | oradev:3000 | Health | HTTP /mcp-hub/api/healthz | Tailscale HTTPS | Narad |
| **ttyd** | oradev:7681 | Health | TCP :7681 | Tailscale | Narad |
| **Pi-hole DNS** | oradev:53 | Health | DNS A + PTR | Local/10.0.1.10 | Narad |
| **Unbound** | oradev:5335 | Health | TCP :5335 | Local | Narad |
| **step-ca** | oradev:8443 | Certs | TLS expiry | Local | Narad |
| **mcp-hub TLS** | Tailscale | Certs | TLS expiry | Tailscale HTTPS | Narad |
| **Pi-hole TLS** | Tailscale | Certs | TLS expiry | Tailscale HTTPS | Narad |
| **Caddy** | oradb:443 | Certs | TLS expiry | Cloudflare HTTPS | Narad |
| **sampada** | oradb:3002 | Health | HTTP /up | 172.17.0.1:3002 | Narad |
| **sampada** | oradb:3002 | CI/CD | GitHub Actions | GitHub API | Narad |
| **sadhan** | oradb:4002 | Health | HTTP /api/health | 127.0.0.1:4002 | Narad |
| **sadhan** | oradb:4002 | CI/CD | GitHub Actions | GitHub API | Narad |
| **better-auth** | oradb:4000 | Health | HTTP /health | Local | Narad |
| **mail-relay** | oradb:4001 | Health | HTTP /health | Local | Narad |
| **supabase_postgrest** | oradb:3000 | Health | HTTP /health | Docker | Narad |
| **gatus** | oradb:8080 | **REPLACE** | — | — | **Narad OWNS** |
| **PostgreSQL** | oradb:5432 | System | pg_isready + metrics | Local/Private | Narad |
| **Redis** | oradb:6379 | System | INFO + metrics | Local | Narad |
| **Caddy** | oradb:443 | Certs + Health | TLS + HTTP | CF → Caddy | Narad |
| **better-auth** | oradb:4000 | Health | HTTP /health | Local | Narad |
| **sadhan** | oradb:4002 | Certs | TLS expiry | Cloudflare HTTPS | Narad |
| **mail-relay** | oradb:4001 | Health | HTTP /health | Local | Narad |
| **supabase_postgrest** | oradb:3000 | Health | HTTP /health | Docker | Narad |
| **gatus** | oradb:8080 | **REPLACE** | — | — | **Narad OWNS** |
| **PostgreSQL** | oradb:5432 | System | pg_isready + metrics | Local/Private | Narad |
| **Redis** | oradb:6379 | System | INFO + metrics | Local | Narad |
| **Caddy** | oradb:443 | Certs + Health | TLS + HTTP | CF → Caddy | Narad |
| **better-auth** | oradb:4000 | Health | HTTP /health | Local | Narad |
| **sadhan** | oradb:4002 | Certs | TLS expiry | Cloudflare HTTPS | Narad |
| **mail-relay** | oradb:4001 | Health | HTTP /health | Local | Narad |
| **supabase_postgrest** | oradb:3000 | Health | HTTP /health | Docker | Narad |

---

## Narad Ownership Boundaries

### ✅ NARAD FULLY OWNS (Single Source of Truth)

| Capability | Narad Owns | Replaces |
|------------|------------|----------|
| **Uptime Monitoring** | ✅ | **Gatus** (remove gatus container) |
| **Certificate Expiry** | ✅ | Manual checks |
| **CI/CD Pipeline Status** | ✅ | Manual GitHub/GitLab checks |
| **Secret Drift Detection** | ✅ | Manual SOPS diffs |
| **System Metrics** | ✅ | htop/glances |
| **Log Error Detection** | ✅ | Manual grep |
| **Certificate Expiry** | ✅ | Manual openssl checks |
| **CI/CD Pipeline Status** | ✅ | Manual GitHub/GitLab checks |
| **Secret Drift Detection** | ✅ | Manual SOPS diffs |
| **Log Error Detection** | ✅ | Manual grep |
| **AI Log Analysis** | ✅ | Manual review |
| **Alerting/Notification** | ✅ | Manual Telegram |
| **Uptime History** | ✅ | Gatus history |
| **SLO/SLI Tracking** | ✅ | Manual |

---

## Infrastructure Responsibilities (External to Narad)

| Responsibility | Owner | Narad Role |
|----------------|-------|------------|
| **Server Provisioning** | Terraform/OCI CLI | Observe only |
| **OS Patching** | apt/unattended-upgrades | Report patch status |
| **Kernel Updates** | apt | Report reboot required |
| **Docker/Containerd** | apt/docker | Monitor container health |
| **Tailscale Mesh** | Tailscale | Monitor connectivity |
| **Cloudflare DNS/Proxy** | Cloudflare Dashboard | Monitor cert + proxy status |
| **Caddy Config** | Caddyfile (git) | Validate config syntax |
| **Caddy TLS Certs** | Caddy (auto) | Monitor expiry |
| **PostgreSQL** | systemd/postgres | Monitor health + metrics |
| **Redis** | systemd | Monitor memory/keys |
| **Docker/Containerd** | systemd | Monitor containers |
| **Tailscale** | systemd | Monitor peer connectivity |
| **Pi-hole/Unbound** | Docker/systemd | Monitor DNS resolution |
| **step-ca** | Docker | Monitor cert expiry |
| **fail2ban** | systemd | Monitor ban count |
| **Caddy TLS** | Caddy (auto) | Monitor expiry |
| **Cloudflare Certs** | Cloudflare | Monitor expiry |
| **GitHub/GitLab Runners** | GitHub/GitLab | Monitor queue depth |
| **Tailscale Mesh** | Tailscale | Monitor peer status |

---

## Narad Plugin-to-Infrastructure Mapping

| Plugin | Infrastructure Targets | Config Location |
|--------|------------------------|-----------------|
| **github** | GitHub Actions (all repos) | `config/plugins/github.yaml` |
| **gitlab** | GitLab CI/CD (if any) | `config/plugins/gitlab.yaml` |
| **k8s** | **DISABLED** - No K8s cluster | `config/plugins/k8s.yaml` (enabled: false) |
| **secrets** | SOPS (all repos) + SealedSecrets (oradb) | `config/plugins/secrets.yaml` |
| **certs** | Caddy (oradb), step-ca (oradev), CF | `config/plugins/certs.yaml` |
| **system** | oradb (primary), oradev (secondary) | `config/plugins/system.yaml` |
| **logs** | journalctl (oradev/oradb), app logs | `config/plugins/logs.yaml` |
| **health** | All /health endpoints + TCP/DNS | `config/plugins/health.yaml` |

---

## Deployment Architecture for Narad

```
┌─────────────────────────────────────────────────────────────────┐
│                    NARAD DEPLOYMENT ON ORADB                    │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │ Docker Compose on oradb                                 │   │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐              │   │
│  │  │  narad   │  │  redis   │  │  ollama  │              │   │
│  │  │ (512MB)  │  │ (128MB)  │  │ (4GB)    │              │   │
│  │  └──────────┘  └──────────┘  └──────────┘              │   │
│  │        │            │            │                      │   │
│  │        └────────────┼────────────┘                      │   │
│  │                     ▼                                   │   │
│  │            ┌──────────────────┐                         │   │
│  │            │   Caddy :443     │◀── Cloudflare Proxy     │   │
│  │            │  (TLS + Auth)    │   (Cloudflare Access)   │   │
│  │            └──────────────────┘                         │   │
│  └─────────────────────────────────────────────────────────┘   │
│                                                                 │
│  NETWORK:                                                        │
│  • oradb private: 10.0.1.46                                     │
│  • oradb tailnet: 100.122.170.x                                 │
│  • OCI SG: 22 only (SSH)                                        │
│  • Caddy binds :443 (Cloudflare-proxied)                        │
│  • Ollama binds :11434 (local only)                             │
│  • Redis binds :6379 (local only)                               │   │
│  • Narad binds :8082 (internal)                                 │   │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

---

## Configuration Files to Create/Update

| File | Purpose | Status |
|------|---------|--------|
| `config/narad.yaml` | Global settings | ✅ Exists |
| `config/plugins/github.yaml` | GitHub repos to watch | ✅ Exists |
| `config/plugins/k8s.yaml` | **DISABLED** (enabled: false) | ✅ Exists |
| `config/plugins/secrets.yaml` | SOPS/SealedSecrets config | ✅ Exists |
| `config/plugins/certs.yaml` | Cert monitoring domains | ✅ Exists |
| `config/plugins/system.yaml` | System metrics thresholds | ✅ Exists |
| `config/plugins/logs.yaml` | Log sources + patterns | ✅ Exists |
| `config/plugins/health.yaml` | All /health endpoints | ✅ Exists |
| `config/apps/*.yaml` | Per-app overrides | 🔄 Create for each app |

---

## .env Template for Deployment

```bash
# /opt/narad/.env (on oradb)
# Telegram
TELEGRAM_BOT_TOKEN=your_bot_token
TELEGRAM_ALLOWED_IDS=7757121908

# GitHub/GitLab
GITHUB_TOKEN=ghp_xxx
GITLAB_TOKEN=glpat_xxx

# Database
NARAD_DB=/data/narad.db
NARAD_MEMORY_DIR=/data/memory
NARAD_POLL_SECONDS=60
NARAD_LOG_LEVEL=INFO

# AI
OPENCODE_API_KEY=xxx
OLLAMA_HOST=http://ollama:11434
OLLAMA_MODEL=llama3.1:8b

# Internal API
INTERNAL_API_TOKEN=xxx

# GitHub tokens (different contexts)
GITHUB_TOKEN_SAMPADA=github_pat_xxx
GITHUB_TOKEN_NARAD=github_pat_xxx

# Internal API
INTERNAL_API_TOKEN=xxx
```

---

## Immediate Actions to Complete Narad

### Phase 1 (This Week) - Critical Fixes
1. **Fix Scheduler** - Per-plugin poll intervals in `scheduler.py` ✅ DONE
2. **Register All Plugins** - Wire K8s, Secrets, Certs, System, Logs, Health in `main.py` 🔄 IN PROGRESS
3. **Fix WebUI API** - `/api/state` returns 500 in tests (db_state issue)
4. **Wire Auth** - NARAD_API_TOKEN validation in `webui.py`
5. **Wire Alerts** - Rules engine → alert engine → Telegram

### Phase 2: Plugin Completion (Week 2)
- [ ] K8s Plugin - Disable (no K8s cluster) or implement for future
2. **Secrets Plugin** - SOPS/SealedSecrets diff implementation
3. **Certs Plugin** - Let's Encrypt + cert-manager + Caddy TLS
4. **System Plugin** - Disk, CPU, RAM, load, network
5. **Logs Plugin** - journalctl + file tailing
6. **Health Plugin** - HTTP/HTTPS/TCP/DNS endpoints

### Phase 3: Integration & Polish
1. **Wire Alerts** - Rules → AlertEngine → Telegram
2. **Wire Ollama** - Rules → Ollama analysis on errors
3. **WebUI Polish** - Real-time SSE, theme toggle, retry button
4. **Replace Gatus** - Remove gatus container, Narad owns uptime
2. **Deploy** - `docker compose up -d` on oradb
3. **Validate** - All endpoints green in Narad dashboard

---

## Decision: Narad Owns Observability End-to-End

| Decision | Rationale |
|----------|-----------|
| **Narad replaces Gatus** | Single observability layer, no duplicate monitoring |
| **Narad on oradb** | Co-located with services, tailnet access, sufficient resources |
| **Ollama on oradb** | 4GB RAM available, local LLM for log analysis |
| **Redis on oradb** | Local queue/cache, no external dependency |
| **Caddy stays** | Cloudflare → Caddy → Narad (auth at edge) |
| **Narad on :8082** | Internal port, Caddy proxies :443 → :8082 |
| **No K8s plugin** | No K8s cluster in infra - disable plugin |

---

**Next Step**: Complete Phase 1 implementation (scheduler fix, plugin registration, webui auth, alert wiring) then deploy to oradb for validation.