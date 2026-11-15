# Narad - Security & DevOps Observer

A self-hosted, terminal-first observability platform for monitoring deployments, infrastructure health, security posture, and application logs across multiple repositories and services.

## Features

- **Multi-source Monitoring**: GitHub Actions, GitLab CI/CD, Kubernetes, System metrics, Logs, Certificates, Secrets
- **Real-time Updates**: SSE streaming with automatic fallback polling
- **Zero-cost AI**: Local Ollama integration for log/failure analysis (no API costs)
- **Terminal Dashboard**: Full-featured TUI with keyboard navigation
- **Web Dashboard**: Responsive web UI with dark theme
- **Alerting**: Deduplicated alerts via Telegram
- **Self-hosted**: Single binary/container, no external dependencies
- **Free Forever**: All components use free/open-source tools

## Quick Start

```bash
# Clone and configure
git clone https://github.com/sdachary/narad.git
cd narad
cp .env.example .env
# Edit .env with your tokens

# Deploy with Docker Compose
docker compose up -d --build

# Access dashboards
# Web UI: https://narad.yourdomain.com/
# SSE: https://sse.yourdomain.in/api/stream
# TUI: python narad_tui.py
# API: https://narad.yourdomain.com/api/state
```

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        Narad Core                                │
├─────────────────────────────────────────────────────────────────┤
│  Scheduler │ State Manager │ API Server │ Plugin Manager        │
├─────────────────────────────────────────────────────────────────┤
│                    Plugins (Modular)                             │
│  ┌─────────┐ ┌─────────┐ ┌──────────┐ ┌─────────┐ ┌─────────┐  │
│  │ GitHub  │ │ GitLab  │ │   K8s    │ │ Secrets │ │ Certs   │  │
│  └─────────┘ └─────────┘ └──────────┘ └─────────┘ └─────────┘  │
│  ┌─────────┐ ┌─────────┐ ┌──────────┐ ┌─────────┐ ┌─────────┐  │
│  │ System  │ │  Logs   │ │  Health  │ │  Rules  │ │ Ollama  │  │
│  └─────────┘ └─────────┘ └──────────┘ └─────────┘ └─────────┘  │
├─────────────────────────────────────────────────────────────────┤
│  Storage: SQLite (runs, config) + JSONL (events, audit)         │
│  Queue/Cache: Redis | AI: Ollama (local LLM)                    │
└─────────────────────────────────────────────────────────────────┘
```

## Monitoring Capabilities

| Plugin | What it Monitors | Poll Interval |
|--------|------------------|---------------|
| **GitHub/GitLab** | CI/CD pipeline status, deployment workflows | 60s |
| **Kubernetes** | Pods, nodes, certificates, resources | 30s |
| **Secrets** | SOPS/SealedSecrets drift from GitOps | 1h |
| **Certificates** | Let's Encrypt, cert-manager, internal TLS | 24h |
| **System** | Disk, CPU, memory, load, network | 60s |
| **Logs** | journalctl + log files error patterns | 60s |
| **Health** | Custom HTTP/HTTPS endpoints | 30s |

## Configuration

All configuration via YAML files in `config/`:

```yaml
# config/narad.yaml - Global settings
narad:
  poll_interval: 300
  data_dir: "/data"

plugins:
  github:
    enabled: true
    poll_interval: 60
    config:
      token: "${GITHUB_TOKEN}"
      repos:
        - owner: "myorg"
          repo: "app1"

  k8s:
    enabled: true
    poll_interval: 30
    config:
      namespaces: ["production", "staging"]
      checks: ["pods", "nodes", "certificates", "resources"]
```

## Access Methods

| Method | URL | Auth | Best For |
|--------|-----|------|----------|
| Web UI | `https://narad.yourdomain.com/` | Basic Auth | Browser access |
| SSE Stream | `https://sse.yourdomain.in/api/stream` | Auto | Real-time updates |
| Tailnet | `http://100.122.170.36:8082/` | None | Direct access |
| SSH Tunnel | `ssh -L 8082:127.0.0.1:8082 oradev` | SSH | Local development |
| TUI | `python narad_tui.py` | None | Terminal dashboard |
| API | `GET /api/state` | Basic Auth | Automation |

## Deployment

### Docker Compose (Recommended)
```bash
docker compose up -d --build
```

### Manual
```bash
pip install -e .
python -m daemon.main
```

### TUI Only
```bash
python narad_tui.py
```

## Environment Variables

Copy `.env.example` to `.env` and configure:

```bash
# Required
TELEGRAM_BOT_TOKEN=your_bot_token
TELEGRAM_ALLOWED_IDS=123456789
GITHUB_TOKEN=ghp_xxx

# Optional
GITLAB_TOKEN=glpat_xxx
OPENCODE_API_KEY=xxx
INTERNAL_API_TOKEN=xxx
```

## CLI Commands

```bash
# List recent runs
narad runs

# Show run details
narad run-detail 42

# Show recent events
narad events

# System status
narad status

# Test Ollama connection
narad ollama-test --host http://ollama:11434

# Analyze logs with Ollama
narad ollama-analyze < logs.txt

# Test plugins
narad test-plugins

# Test rules engine
narad test-rules
```

## Security

- **Read-only by design**: No write access to infrastructure
- **No credential storage**: Uses Vault/External Secrets for secrets
- **mTLS ready**: Can be configured with mutual TLS
- **Audit logging**: All queries and actions logged to JSONL
- **Network policies**: Can run in isolated network namespace

## Requirements

- Python 3.12+
- Docker & Docker Compose (for containerized deployment)
- Kubernetes cluster (for K8s plugin)
- Ollama (optional, for AI analysis)
- Redis (included in docker-compose)

## License

MIT License - see LICENSE file for details.

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Run tests: `python -m pytest`
5. Submit a PR

## Architecture Decisions

See [NARAD-DECISIONS.md](NARAD-DECISIONS.md) for detailed architecture decision records.

## Design Samples

See [design-samples/](design-samples/) for interactive dashboard prototypes:

- **Narad Collider** - Three.js particle accelerator visualization (6 stations, 26 runs)
- **Futuristic Trading Dashboard** - Real-time candlesticks, RSI/MACD, order book
- **Node Network Particles** - Force-directed graph with particle trails
- **Futuristic Terminal** - Command input, tabs, positions table, order book

See [design-samples/README.md](design-samples/README.md) for details.

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for version history.