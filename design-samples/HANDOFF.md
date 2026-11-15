# Narad Collider → Real-time Dashboard Handoff

## 🎯 Mission
Wire the **Narad Collider** (Three.js particle accelerator visualization) to **real narad data** — replace simulated runs with actual Notion cards, GitHub PR status, check-watcher events, dry-run qualifier marks, and needs-you panel state.

---

## 📋 Current State

| Component | Status | Notes |
|-----------|--------|-------|
| **Visualization** | ✅ Complete | Three.js WebGL2, 60fps, 6 stations, 26 runs, particle beams, collision bursts |
| **HUD** | ✅ Complete | Stages sidebar, runs list, station labels, camera modes (orbit/tunnel/detector/chase), quality tiers |
| **Simulation** | 🟡 Simulated | Runs spawn/advance through 6 stations, collision bursts at stations, state machine (run/await/fail/ok) |
| **Data Source** | 🔴 **Mock only** | Runs, stations, cards, totals all hardcoded/random |

---

## 🔌 Integration Points Required

| Collider Module | Real Data Source | API/Method |
|----------------|------------------|------------|
| **Run spawning** | Notion ACHA Tasks DB (Status: "To Do"/"Active") | `notion.fetch_open_tasks()` → `pick_next()` |
| **Run state (PICK→EXECUTE→VERIFY→APPROVE→PUSH)** | Check-watcher + Dry-run qualifier | `checkwatch.tick()` → `dryrun.status()` |
| **Station mapping** | Narad pipeline stages (G1-G8) | `STAGES` array ↔ `daemon/orchestrator.py` workflows |
| **Collision bursts** | Check-watcher events + Dry-run marks | `checkwatch.tick()` events + `dryrun.record_for_sha()` |
| **Run completion (OK/FAIL)** | GitHub PR merged / check-watcher fail | GitHub webhook or polling `checkwatch.watch_pr()` |
| **Station labels (POLL/PICK/EXECUTE/VERIFY/APPROVE/PUSH)** | Narad pipeline stages (G1-G8) | `config/narad.json` → `daemon/orchestrator.py` workflows |
| **Run cards (P0·commands.py dispatch, etc.)** | Notion card titles | Notion API `fetch_open_tasks()` |
| **Run counts per station** | Check-watcher `watch_retries` + `merges` table | SQLite queries on `merges` + `watch_retries` |
| **Quality tiers (low/medium/high/ultra/8k)** | User preference / GPU capability | LocalStorage + `renderer.capabilities` |

---

## 🔌 Recommended Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    NARAD COLLIDER (Browser)                 │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────┐  │
│  │  WebSocket  │  │   SSE/REST  │  │   LocalStorage      │  │
│  │  (Live)     │  │  (Polling)  │  │  (Prefs)            │  │
│  └──────┬──────┘  └──────┬──────┘  └──────────┬──────────┘  │
│         │               │                      │             │
│         ▼               ▼                      ▼             │
│  ┌─────────────────────────────────────────────────────────┐  │
│  │              COLLIDER STATE MANAGER                      │  │
│  │  • Run store (slot→run)    • Station counts             │  │
│  │  • Quality tier            • Camera mode                │  │
│  │  • Particle systems        • Label projections          │  │
│  └─────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                    NARAD DAEMON (oradev)                    │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────┐   │
│  │  Notion API  │  │ GitHub API   │  │  SQLite (local)  │   │
│  │  (Tasks)     │  │  (PRs/Checks)│  │  (merges, runs)  │   │
│  └──────┬───────┘  └──────┬───────┘  └────────┬─────────┘   │
│         │                 │                     │             │
│         ▼                 ▼                     ▼             │
│  ┌─────────────────────────────────────────────────────────┐  │
│  │              ORCHESTRATOR / CHECKWATCHER                │  │
│  │  • Notion poll (60s)    • Check-watcher (600s)         │  │
│  │  • Dry-run qualifier    • Dry-run marks (/agree)       │  │
│  │  • Immutable core guard • Needs-you panel              │  │
│  └─────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
```

---

## 📡 API Contract (Collidor ↔ Daemon)

### WebSocket (Preferred) or SSE Endpoint
```
GET /api/stream?types=run,check_watch,dryrun,needsyou&last_seq=0
```

**Event Types:**
```typescript
type ColliderEvent =
  | { type: 'run_spawned'; run: RunData }
  | { type: 'run_advanced'; runId: number; station: number; state: RunState }
  | { type: 'run_completed'; runId: number; outcome: 'ok' | 'fail' }
  | { type: 'check_watch'; repo: string; pr: number; sha: string; status: 'green'|'red'|'pending'|'none' }
  | { type: 'dryrun_mark'; sha: string; agree: boolean; repo: string; counts: { agree: number; total: number } }
  | { type: 'needs_you'; items: NeedsYouItem[] }
  | { type: 'station_counts'; counts: number[]; awaiting: number }
  | { type: 'totals'; pushed: number; failed: number }
```

### REST Fallback (Polling)
```
GET /api/collider/state     // Full snapshot
GET /api/collider/runs      // Active runs
GET /api/collider/stations  // Station counts
GET /api/collider/totals    // pushed/failed counts
```

---

## 🗄️ Data Mapping (Simulated → Real)

| Simulated Field | Real Source | Transformation |
|-----------------|-------------|----------------|
| `run.id` | Notion card ID | `page.id` |
| `run.card` | Notion title | `page.properties.Name.title[0].plain_text` |
| `run.state` | Pipeline stage | `PICK|EXECUTE|VERIFY|APPROVE|PUSH` → `run|await|fail|ok` |
| `run.ang` | Pipeline progress | `station_index / 6 * 2π` |
| `run.spr` | Progress within station | `0.0` (enter) → `1.0` (exit) |
| `run.slot` | Station index | `0-5` (station index) |
| `run.willFail` | Pre-computed risk | Check-watcher `checks_state` + Dry-run `status` |
| `run.approved` | Owner approval | `/approve` command executed |
| `station.counts[r]` | Runs in station | Count runs where `segOf(run.ang) === station` |
| `totals.pushed` | Merged PRs | `merges` table `decision='ok'` count |
| `totals.failed` | Failed verifies | `merges` table `decision='fail'` count |
| `awaiting` | Cards awaiting approval | Count runs with `state='await'` |

---

## 🎯 Implementation Priority

| Priority | Task | Effort | Dependency |
|----------|------|--------|------------|
| **P0** | Add `/api/collider/state` REST endpoint | 2h | Daemon api.py |
| **P0** | Add `/api/collider/stream` SSE endpoint | 3h | Daemon api.py + event stream |
| **P0** | Map Notion cards → Run spawns | 2h | Orchestrator + Notion API |
| **P0** | Map Check-watcher → Station transitions | 3h | Checkwatcher + Collider state machine |
| **P0** | Map Dry-run marks → Collision bursts | 2h | Dryrun + Collider bursts |
| **P1** | WebSocket server for real-time push | 4h | Daemon + FastAPI WebSocket |
| **P1** | Station label sync (config-driven) | 1h | Config + STAGES array |
| **P1** | Quality tier persistence (LocalStorage) | 1h | Collider UI |
| **P2** | WebSocket reconnection + backoff | 2h | Collider JS |
| **P2** | Mobile layout (≤640px) polish | 2h | Collider CSS |
| **P2** | Accessibility (ARIA, keyboard nav) | 2h | Collider HTML/JS |

---

## 🎨 Dashboard Enhancement Recommendations

| Feature | Description | Value |
|---------|-------------|-------|
| **Station drill-down** | Click station → show runs in that stage with logs | Debug pipeline bottlenecks |
| **Run timeline** | Horizontal timeline showing run progress through stations | Visual pipeline health |
| **Collision replay** | Replay collision burst for failed runs | Post-mortem debugging |
| **Dry-run panel** | Show `/agree`/`/disagree` marks, counts, threshold | Owner approval workflow |
| **Needs-you integration** | Show awaiting-approval cards in HUD | Owner action visibility |
| **Run detail modal** | Click run → show logs, diff, checks, dry-run marks | Deep dive without leaving Collider |
| **Historical replay** | Scrub timeline to see past pipeline states | Trend analysis |
| **Multi-repo view** | Filter by repo (narad/sampada/karma/etc.) | Multi-project visibility |
| **Alert overlay** | Red pulse on station when fail rate > threshold | Proactive alerting |

---

## 🛠️ Implementation Checklist

### Backend (Daemon)
- [ ] Add `TypedEventStream` event types: `run_spawned`, `run_advanced`, `run_completed`, `check_watch`, `dryrun_mark`, `station_counts`
- [ ] Add REST endpoints: `/api/collider/state`, `/api/collider/stream`
- [ ] Wire `orchestrator.main_loop` → emit `run_spawned` on `act()`
- [ ] Wire `checkwatch.tick()` → emit `check_watch` + `station_counts`
- [ ] Wire `dryrun.record_for_sha()` → emit `dryrun_mark`
- [ ] Wire `orchestrator.telegram_loop` `/agree` `/disagree` → `dryrun.record_for_sha`
- [ ] Add `immutable_core.check_immutable_core()` pre-push hook

### Frontend (Collider)
- [ ] Replace `runs[]` simulation with SSE/WebSocket consumer
- [ ] Replace `simulate(dt)` with event-driven state updates
- [ ] Add `EventSource` or `WebSocket` client with reconnection/backoff
- [ ] Map `run.state` → Collider states: `run|await|fail|ok|fading`
- [ ] Map `station_counts` → HUD stage counts
- [ ] Map `totals` → HUD totals
- [ ] Map `dryrun_mark` → collision burst color (amber=await, green=ok, red=fail)
- [ ] Add `last_seq` reconnection logic
- [ ] Add `types=` filter for event filtering
- [ ] Persist `tierKey` + `ceiling` in LocalStorage

---

## 📊 Success Metrics

| Metric | Target | Measurement |
|--------|--------|-------------|
| **End-to-end latency** | < 2s | Notion card → Collider run spawn |
| **Check-watcher latency** | < 5s | GitHub check → Collider station update |
| **Dry-run mark latency** | < 1s | `/agree` → Collider burst |
| **Frame rate** | 60 fps | Collider `requestAnimationFrame` |
| **Reconnection time** | < 3s | SSE/WebSocket disconnect → reconnect |
| **Memory usage** | < 200MB | Browser tab memory |

---

## 🚀 Quick Start for Next Developer

```bash
# 1. Clone & install
git clone https://github.com/sdachary/narad
cd narad
pip install -r requirements.txt
pip install -e .

# 2. Run tests
python -m pytest tests/ -v

# 3. Start daemon (local)
cd narad
cp .env.example .env  # Fill in NOTION_TOKEN, TELEGRAM_BOT_TOKEN, etc.
python -m daemon.main

# 4. Open Collider
# Open narad-design-samples/Narad Collider.html in browser
# Or serve: npx serve narad-design-samples

# 5. Verify SSE endpoint
curl http://localhost:8082/api/collider/stream?last_seq=0
```

---

## 📝 Key Files to Modify

| File | Purpose |
|------|---------|
| `daemon/api.py` | Add `/api/collider/*` endpoints, SSE stream |
| `daemon/orchestrator.py` | Emit events on run spawn/advance/complete |
| `daemon/checkwatch.py` | Emit events on check-watcher ticks |
| `daemon/dryrun.py` | Emit events on `/agree` `/disagree` |
| `daemon/immutable_core.py` | Pre-push hook integration |
| `narad-design-samples/Narad Collider.html` | Replace simulation with SSE consumer |
| `narad-design-samples/index.html` | Gallery entry point |

---

## 📞 Escalation

| Issue | Owner | Channel |
|-------|-------|---------|
| Three.js/renderer bugs | Frontend lead | Discord #narad-frontend |
| Daemon event emission | Backend lead | Discord #narad-backend |
| Notion/GitHub API issues | DevOps | Discord #narad-ops |
| Design/UX decisions | Product owner | Direct message |

---

*Generated: 2026-11-15 | Narad v2.0 | Collider integration ready for implementation*