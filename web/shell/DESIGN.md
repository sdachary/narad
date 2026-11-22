# Narad Dashboard — Reimagined Design Specification

## Vision
**"Infrastructure, alive"** → A command center, not a monitoring tool. Single unified canvas, WebSocket-first, density-adaptive, keyboard-driven.

---

## Design Tokens

### Color Palette (Dark Mode Only)
```css
:root {
  /* Base */
  --bg-deep: #08080c;        /* Deepest background */
  --bg-base: #0d0d14;        /* Primary surface */
  --bg-elevated: #14141c;    /* Cards, panels */
  --bg-hover: #1c1c26;       /* Hover states */
  
  /* Borders */
  --border-hairline: #262632;   /* 1px borders */
  --border-soft: #2d2d3a;       /* Subtle dividers */
  --border-focus: #00d4aa;      /* Focus rings */
  
  /* Text */
  --fg-primary: #f0f0f5;        /* Primary text */
  --fg-secondary: #a0a0b0;      /* Secondary text */
  --fg-muted: #686878;          /* Muted/labels */
  --fg-inverse: #0a0a0c;        /* On accent */
  
  /* Semantic (meaningful only) */
  --accent-emerald: #00d4aa;    /* Healthy, success, confirm */
  --accent-amber: #f5b800;      /* Warning, degraded, attention */
  --accent-coral: #ff5c5c;      /* Critical, error, destructive */
  --accent-cobalt: #3b82f6;     /* Info, links, neutral actions */
  
  /* Semantic surfaces (10% opacity) */
  --emerald-soft: rgba(0, 212, 170, 0.1);
  --amber-soft: rgba(245, 184, 0, 0.1);
  --coral-soft: rgba(255, 92, 92, 0.1);
  --cobalt-soft: rgba(59, 130, 246, 0.1);
}
```

### Typography
```css
:root {
  /* Display — Metrics, headlines */
  --font-display: "Geist", "JetBrains Mono", ui-monospace, monospace;
  --display-xl: clamp(32px, 4vw, 48px) / 1.1 --font-display;
  --display-lg: clamp(24px, 3vw, 32px) / 1.15 --font-display;
  --display-md: clamp(20px, 2.5vw, 24px) / 1.2 --font-display;
  --display-sm: clamp(16px, 2vw, 18px) / 1.25 --font-display;
  
  /* UI — Labels, body, controls */
  --font-ui: "Geist", -apple-system, BlinkMacSystemFont, sans-serif;
  --ui-lg: 15px / 1.5 --font-ui;
  --ui-md: 13px / 1.5 --font-ui;
  --ui-sm: 12px / 1.5 --font-ui;
  --ui-xs: 11px / 1.5 --font-ui;
  
  /* Mono — Data, code, technical */
  --font-mono: "JetBrains Mono", "Geist Mono", ui-monospace, monospace;
  --mono-lg: 14px / 1.4 --font-mono;
  --mono-md: 13px / 1.4 --font-mono;
  --mono-sm: 12px / 1.4 --font-mono;
  --mono-xs: 11px / 1.4 --font-mono;
}
```

### Spacing System
```css
:root {
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 20px;
  --space-6: 24px;
  --space-8: 32px;
  --space-10: 40px;
  --space-12: 48px;
  --space-16: 64px;
}
```

### Radius
```css
:root {
  --radius-none: 0;
  --radius-sm: 4px;
  --radius-md: 8px;
  --radius-lg: 12px;
  --radius-xl: 16px;
  --radius-full: 9999px;
}
```

### Shadows (Minimal, Purposeful)
```css
:root {
  --shadow-elevate: 0 4px 24px rgba(0,0,0,0.4);
  --shadow-modal: 0 8px 48px rgba(0,0,0,0.5);
  --shadow-tooltip: 0 2px 12px rgba(0,0,0,0.35);
}
```

### Transitions
```css
:root {
  --transition-fast: 120ms ease-out;
  --transition-normal: 200ms ease-out;
  --transition-slow: 320ms ease-out;
}
```

### Density Modes (User Selectable)
```css
[data-density="compact"]   { --density-mult: 0.75; }
[data-density="comfortable"] { --density-mult: 1; }
[data-density="spacious"]  { --density-mult: 1.35; }
```

---

## Layout Architecture

### Grid System
- **12-column fluid grid** with 16px gutters
- **Max width**: 1920px (centered)
- **Breakpoints**: 
  - Desktop: ≥1280px (full layout)
  - Tablet: 768-1279px (collapsed side panels)
  - Mobile: <768px (stacked, drawer navigation)

### Primary Layout (Desktop)
```
┌─────────────────────────────────────────────────────────────────┐
│ HEADER (56px) - Fixed, backdrop-blur, z:100                     │
├─────────────┬───────────────────────────────────────┬───────────┤
│             │                                       │           │
│  SIDENAV    │           MAIN CANVAS                 │  DRAWER   │
│  (240px)    │  (flex-1, min-width: 0)               │  (320px)  │
│             │                                       │           │
│  Collapsible│  ┌─ SYSTEM PULSE ──────────────────┐  │  Context  │
│  to 56px    │  │  (full-width, ~120px)           │  │  Panel    │
│  on hover   │  ├─ SERVICE TOPOLOGY ──────────────┤  │  (detail, │
│             │  │  (flex-1, primary workspace)    │  │  actions) │
│             │  ├─ COLLIDER PIPELINE ─────────────┤  │           │
│             │  │  (~100px, fixed height)         │  │           │
│             │  └─ SERVICE GRID ──────────────────┘  │           │
│             │     (flex-1, auto-flow, min 280px)   │           │
│             │                                       │           │
└─────────────┴───────────────────────────────────────┴───────────┘
```

---

## Components Specification

### 1. Header / Command Bar
**Height**: 56px, fixed, `backdrop-filter: blur(12px)`, `bg: rgba(13,13,20,0.92)`

**Left Cluster** (gap: 12px):
- Logomark: 28×28px, geometric "N" (SVG, emerald fill)
- Wordmark: "Narad" — `display-sm`, 500 weight
- Tagline: "infrastructure, alive" — `mono-xs`, `fg-muted`

**Center Cluster** (gap: 16px):
- Global Health Pill: 
  - Status dot: 8px, `border-radius: full`, semantic color
  - Label: `mono-sm`, `fg-primary`
  - Uptime: `mono-xs`, `fg-muted`
- Incident Count: 
  - Icon + count, `mono-sm`, semantic color
  - Click → opens Incident View

**Right Cluster** (gap: 8px):
- Search/Command Palette: `⌘K` hint, `mono-xs`, click → opens palette
- Notifications Bell: icon, badge (red, `fg-inverse`), click → dropdown
- Density Selector: Compact/Comfortable/Spacious icons
- User Avatar: 32px, initials, click → user menu

**Keyboard**: `⌘K` opens palette, `⌘Shift+K` toggles sidenav

---

### 2. System Pulse (Hero Metrics)
**Height**: ~120px, full-width, `bg-base`, hairline bottom border

**Layout**: 3 metric cards (gapless bento, equal width) + Incident Timeline (right 30%)

**Metric Card** (each):
```
┌─────────────────────────────────────┐
│ LABEL              │  mono-xs, fg-muted, uppercase, tracking-wide
│ VALUE              │  display-lg, semantic color, tabular-nums
│ SUBTEXT            │  mono-xs, fg-muted
└─────────────────────────────────────┘
```
- No rounded corners, hairline borders between cards
- Hover: `bg-elevated`, subtle scale(1.005)

**Cards**:
1. **UPTIME** — `99.97%` (emerald) / `7d rolling`
2. **ERROR BUDGET** — `94.2%` (amber if <95%, else emerald) / `14d window`
3. **INCIDENTS** — `0 active` (emerald) / `0 this week`

**Incident Timeline** (right):
- 7-day horizontal micro-bar chart
- Each day = 1 vertical bar (width: 4px, gap: 2px)
- Height = incident severity (0-100%)
- Colors: emerald/amber/coral
- Tooltip on hover: date, count, severity
- Caption: "No incidents in 30 days" (`mono-xs`, `fg-muted`)

---

### 3. Service Topology (Primary Workspace)
**Flex**: 1, minimum height: 500px

**Toolbar** (top, 48px):
- View selector: Topology / List / Grid (segmented control)
- Filter: Search input + multi-select (Status, Team, Environment)
- Time range: Last 1h / 6h / 24h / 7d / Custom
- Layout: Force-directed / Hierarchical / Circular (radio)
- Legend: Status colors + node types

**Canvas**:
- **Force-directed graph** (D3.js or Cytoscape.js)
- Nodes = Services, Edges = Dependencies
- Real-time health overlay on nodes

**Node Visual**:
```
┌─────────────────────────┐
│  ● status ring (3px)    │  ← semantic color, pulse if degraded
│  [icon]  SERVICE NAME   │  ← mono-sm, fg-primary
│  p99: 142ms  err: 0.02% │  ← mono-xs, fg-secondary
│  ████████░░ 94.2%        │  ← error budget bar (4px height)
└─────────────────────────┘
```
- Size: 220×120px (comfortable), scales with density
- Hover: elevate, show connections, preview card
- Click: select → opens drawer with full detail
- Multi-select: Shift+Click → bulk actions

**Edge Visual**:
- Curved bezier, `border-hairline`, animated dash for traffic direction
- Hover: highlight, show throughput/latency tooltip
- Color: `fg-muted` default, semantic if degraded path

**Minimap** (bottom-right): Overview with viewport indicator

**Empty State**: Centered illustration + "No services discovered. Configure health checks to populate topology."

---

### 4. Collider Pipeline
**Height**: 100px fixed, full-width, `bg-elevated`, hairline top border

**Station Row** (6 stations, equal width, gap: 8px):
```
┌─────────────────────────────────────────────┐
│  POLL        │  PICK       │  EXECUTE       │
│  ────────────┼────────────┼────────────────┤
│  [3]  ████░░ │  [1]  ██░░░ │  [2]  ███░░░ │
│  12/s   45%  │  3/s  22%  │  8/s  61%      │
└─────────────────────────────────────────────┘
```
- Station label: `mono-xs`, `fg-muted`, uppercase
- Count badge: `display-sm`, `fg-primary`
- Throughput bar: 4px height, emerald fill, `bg-base` track
- Throughput rate: `mono-xs`, `fg-secondary`
- Hover: expand to show queue detail, avg latency, error rate
- Color coding: station border = semantic (green=healthy, amber=backed up, red=blocked)

**Auto-hide on mobile**, toggleable on desktop

---

### 5. Service Grid (Auto-flow Cards)
**Flex**: 1, `grid-template-columns: repeat(auto-fill, minmax(280px, 1fr))`, gap: 16px

**Service Card** (aspect ratio ~4:3, min-height 200px):
```
┌─────────────────────────────────────────────┐
│  ●  SERVICE NAME          v1.2.3  [prod]    │  ← Header: status dot, name, version, env badge
│  ─────────────────────────────────────────  │
│  SLO: 99.9%     EB: 94.2% ████████░░        │  ← SLO target, error budget, budget bar
│  p50: 42ms    p99: 187ms    err: 0.02%     │  ← Key metrics row (mono-sm)
│  ─────────────────────────────────────────  │
│  ████████░░░░░░░░░░░░░░░░░░░░░░░  (24h)    │  ← Sparkline: latency (emerald) / errors (coral)
│  ─────────────────────────────────────────  │
│  Last deploy: 2h ago  ✓  v1.2.3 → v1.2.4   │  ← Footer: deploy status, version diff
│  [View]  [Logs]  [Traces]  [Config]         │  ← Action links (ghost, mono-xs)
└─────────────────────────────────────────────┘
```
- `bg-elevated`, `border-hairline`, `radius-md`
- Hover: `border-emerald` (if healthy), elevate shadow
- Click anywhere (except links) → opens drawer
- Status dot: 10px, pulse animation if degraded/critical
- Error budget bar: gradient emerald→amber→coral based on %
- Sparkline: SVG, 24h, hover for values

**Skeleton Loader**: Shimmer animation while loading

---

### 6. Right Drawer (Context Panel)
**Width**: 320px, fixed right, slide-in, `z: 80`

**Tabs**: Overview / Metrics / Logs / Traces / Config / Deployments / Related

**Overview Tab**:
```
┌────────────────────────────────────┐
│  SERVICE NAME        v1.2.4 [prod] │
│  ────────────────────────────────  │
│  ● Healthy          Uptime: 99.97% │
│  Team: platform     Owner: @alex   │
│  Repo: org/repo     Env: production│
│  ────────────────────────────────  │
│  SLO Target: 99.9%                 │
│  Error Budget: 94.2% ████████░░    │
│  Burn Rate: 0.06x (good)           │
│  ────────────────────────────────  │
│  [Acknowledge]  [Runbook]  [Page]  │  ← Primary actions
└────────────────────────────────────┘
```

**Metrics Tab**: Expandable metric cards (latency, throughput, errors, saturation) with mini charts

**Deployments Tab**: Recent 10 deployments with status, duration, rollback button

---

### 7. Command Palette (⌘K)
**Centered modal**, 640×480, `z: 200`, `backdrop-blur`

**Sections** (navigable with arrows):
- **Jump to Service** (fuzzy search, shows health, env)
- **Commands** (Acknowledge, Page, Runbook, Deploy, Rollback)
- **Incidents** (Active, Recent, Search)
- **Settings** (Density, Theme, Notifications, Shortcuts)
- **Help** (Shortcuts, API docs, Changelog)

**Keyboard**: `↑/↓` navigate, `Enter` execute, `Esc` close, `Tab` switch section

---

### 8. Incident View (War Room)
**Full-screen modal**, `z: 300`

**Header**: Incident ID, severity badge, title, status, timeline
**Body**: Split — Timeline (left, 60%) / Context (right, 40%)
**Timeline**: Events with timestamp, source, actor, action
**Context**: Related services, runbooks, similar incidents, action buttons
**Footer**: Resolution flow (Acknowledge → Investigate → Mitigate → Resolve → Postmortem)

---

### 9. Needs You Panel (Integrated)
**Collapsible section** in Service Grid header or separate route `/needs-you`

**List Items**:
```
┌─────────────────────────────────────────┐
│  ●  Approve deploy: sampada v2.4.1      │
│     platform • 2m ago • [Approve][View] │
├─────────────────────────────────────────┤
│  ⏪  Revert: bepara-api v1.8.0          │
│     platform • 15m ago • [Confirm][View]│
├─────────────────────────────────────────┤
│  🔍  Review: darpan config change       │
│     security • 1h ago • [Review][View]  │
└─────────────────────────────────────────┘
```
- Priority sorting (critical → warning → info)
- Inline actions with step-up confirmation
- Keyboard: `j/k` navigate, `Enter` expand, `a` approve, `r` reject

---

## Motion & Interaction

### State Transitions
- Health changes: dot color morph (300ms ease), card border transition
- Pipeline throughput: bar width animate (500ms spring)
- Drawer: slide + fade (200ms ease-out)
- Modal: scale(0.96)→1 + fade (160ms ease-out)
- Command palette: slide down + fade (120ms ease-out)

### Live Indicators
- WebSocket status: pulsing dot in header (emerald=connected, amber=reconnecting)
- Pipeline: subtle throughput bar pulse on new events
- Topology: node ring pulse (2s) if degraded
- Service cards: sparkline redraw on new data (staggered 50ms)

### Reduced Motion
`@media (prefers-reduced-motion: reduce)`:
- All transitions: 1ms
- No pulses, no animated bars
- Instant state changes

---

## Accessibility

### Color
- Semantic colors meet WCAG AA on both `bg-base` and `bg-elevated`
- Never color-only: status always has icon + label
- Focus rings: `2px solid var(--border-focus)`, offset 2px

### Keyboard
- Every interactive element reachable
- `Tab` order logical (header → sidenav → main → drawer)
- `Esc` closes modals, drawers, palette
- `⌘K` always opens palette
- Arrow keys in grids, lists, palette

### Screen Readers
- Live regions for health changes (`aria-live="polite"`)
- Status announcements: "Service sampada degraded, error rate 2.3%"
- Incident timeline: `role="log"`, `aria-live="assertive"`
- All icons have `aria-label` or hidden text

---

## Data Contracts (API → UI)

### Service Health (WebSocket)
```typescript
interface ServiceHealth {
  id: string;
  name: string;
  version: string;
  environment: string;
  status: 'healthy' | 'degraded' | 'critical' | 'unknown';
  slo: { target: number; errorBudget: number; burnRate: number };
  metrics: {
    latency: { p50: number; p95: number; p99: number };
    throughput: number; // req/s
    errorRate: number;  // 0-1
    saturation: number; // 0-1
  };
  sparkline: { latency: number[]; errors: number[]; timestamps: number[] };
  lastDeploy: { version: string; timestamp: number; status: 'success' | 'failed' | 'rolling' };
  topology: { dependencies: string[]; dependents: string[] };
}
```

### Collider Pipeline (WebSocket)
```typescript
interface PipelineStation {
  id: string; // poll, pick, execute, verify, approve, push
  label: string;
  count: number;
  throughput: number; // items/s
  throughputPct: number; // 0-1 of capacity
  avgLatencyMs: number;
  errorRate: number;
  queueDepth: number;
  status: 'healthy' | 'backed_up' | 'blocked';
}
```

### Incident (WebSocket + REST)
```typescript
interface Incident {
  id: string;
  severity: 'critical' | 'major' | 'minor';
  title: string;
  status: 'investigating' | 'identified' | 'mitigating' | 'resolved' | 'postmortem';
  affectedServices: string[];
  timeline: IncidentEvent[];
  runbookUrl?: string;
  similarIncidents: string[];
}
```

---

## Implementation Notes

### Module Structure (Existing Shell)
```
/web/shell/
├── components/
│   ├── Header.tsx           # Command bar
│   ├── SystemPulse.tsx      # Hero metrics
│   ├── ServiceTopology.tsx  # Graph canvas
│   ├── ColliderPipeline.tsx # Station row
│   ├── ServiceGrid.tsx      # Auto-flow cards
│   ├── ServiceCard.tsx      # Individual card
│   ├── RightDrawer.tsx      # Context panel
│   ├── CommandPalette.tsx   # ⌘K modal
│   ├── IncidentView.tsx     # War room
│   ├── NeedsYouPanel.tsx    # Approvals
│   └── DensitySelector.tsx  # User preference
├── hooks/
│   ├── useWebSocket.ts      # WS connection + reconnect
│   ├── useServiceHealth.ts  # Health data + derived state
│   ├── usePipeline.ts       # Pipeline data
│   ├── useIncidents.ts      # Incident data
│   └── useKeyboard.ts       # Global shortcuts
├── utils/
│   ├── graph.ts             # Cytoscape/D3 wrapper
│   ├── sparkline.ts         # SVG sparkline generator
│   ├── format.ts            # Numbers, durations, relative time
│   └── density.ts           # Density mode persistence
├── styles/
│   ├── design-tokens.css    # CSS custom properties (this spec)
│   ├── shell.css            # Global layout, utilities
│   └── components.css       # Component styles
└── main.ts                  # App bootstrap
```

### WebSocket Connection
- Single connection, multiplexed channels
- Auto-reconnect with exponential backoff (1s, 2s, 4s, 8s, max 30s)
- Heartbeat: 30s ping/pong
- Channel subscription per view (topology, pipeline, incidents)
- Optimistic UI for actions (acknowledge, approve)

### Performance
- Virtualized service grid (react-window or custom)
- Canvas-based topology (not DOM nodes)
- Debounced sparkline updates (500ms)
- Memoized derived state (error budget, burn rate)
- Code-split: topology, incident view, command palette

---

## Rollout Plan

### Phase 1: Foundation (Week 1)
- [ ] Design tokens CSS (`design-tokens.css`)
- [ ] Header/Command Bar component
- [ ] WebSocket hook + connection manager
- [ ] Density system + persistence

### Phase 2: Core Canvas (Week 2)
- [ ] System Pulse (hero metrics)
- [ ] Service Topology (Cytoscape.js)
- [ ] Service Grid + Cards
- [ ] Collider Pipeline

### Phase 3: Interactions (Week 3)
- [ ] Right Drawer (detail panel)
- [ ] Command Palette (⌘K)
- [ ] Incident View (war room)
- [ ] Needs You Panel

### Phase 4: Polish (Week 4)
- [ ] Reduced motion support
- [ ] Keyboard navigation audit
- [ ] Screen reader testing
- [ ] Performance profiling
- [ ] Mobile responsive

---

## Open Questions

1. **Topology Layout Algorithm**: Force-directed vs hierarchical vs circular — user preference per service set?
2. **Historical Data**: How far back for sparklines/trends? (24h, 7d, 30d configurable?)
3. **Multi-cluster**: Single view or cluster selector in header?
4. **Runbook Integration**: Markdown files in repo? External wiki? Embedded?
5. **Team Ownership**: Display in card/drawer? Source from GitHub CODEOWNERS?
6. **Cost Data**: Cloud cost per service? Separate view?
7. **Capacity Planning**: Saturation trends, predictive scaling alerts?