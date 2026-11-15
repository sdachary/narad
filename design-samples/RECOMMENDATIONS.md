# Narad Collider Dashboard - Recommendations Summary

## 🎯 Executive Summary

The **Narad Collider** is a production-ready Three.js visualization that simulates a particle accelerator as a metaphor for the narad CI/CD pipeline. The visualization is complete and performant (60fps). The remaining work is **data integration** — replacing simulated runs with real narad pipeline data.

---

## 📊 Recommendations Summary Table

| # | Category | Recommendation | Priority | Effort | Impact | Owner |
|---|----------|----------------|----------|--------|--------|-------|
| **1** | **Data Integration** | Replace simulated runs with real Notion cards via `/api/collider/stream` SSE | **P0** | 5h | 🔴 Critical | Backend |
| **2** | **Data Integration** | Wire Check-watcher → Station transitions (PICK→EXECUTE→VERIFY→APPROVE→PUSH) | **P0** | 4h | 🔴 Critical | Backend |
| **3** | **Data Integration** | Wire Dry-run qualifier → Collision bursts (`/agree` `/disagree` → green/amber/red bursts) | **P0** | 3h | 🔴 Critical | Backend |
| **4** | **Real-time** | Add WebSocket server for sub-second push (SSE fallback) | **P1** | 4h | 🟡 High | Backend |
| **5** | **Real-time** | Add `last_seq` reconnection + `types=` filtering to Collider | **P1** | 2h | 🟡 High | Frontend |
| **6** | **UX** | Station drill-down: click station → show runs with logs/diff | **P1** | 3h | 🟡 High | Frontend |
| **7** | **UX** | Run timeline: horizontal progress bar across 6 stations | **P1** | 2h | 🟡 High | Frontend |
| **8** | **UX** | Dry-run panel: show `/agree`/`/disagree` marks, counts, 90% threshold | **P1** | 2h | 🟡 High | Frontend |
| **9** | **UX** | Run detail modal: click run → logs, diff, checks, dry-run marks | **P2** | 3h | 🟢 Medium | Frontend |
| **10** | **UX** | Collision replay: replay burst for failed runs | **P2** | 2h | 🟢 Medium | Frontend |
| **11** | **UX** | Historical replay: timeline scrubber for past pipeline states | **P2** | 3h | 🟢 Medium | Frontend |
| **12** | **UX** | Multi-repo filter: narad/sampada/karma/prayog/vishwakarma | **P2** | 2h | 🟢 Medium | Frontend |
| **13** | **UX** | Alert overlay: red pulse on station when fail rate > threshold | **P2** | 1h | 🟢 Medium | Frontend |
| **14** | **Infra** | Quality tier persistence (LocalStorage + Auto tier) | **P1** | 1h | 🟡 High | Frontend |
| **15** | **Infra** | Mobile layout (≤640px) polish | **P2** | 2h | 🟢 Medium | Frontend |
| **16** | **Infra** | Accessibility: ARIA, keyboard nav, prefers-reduced-motion | **P2** | 2h | 🟢 Medium | Frontend |
| **17** | **Infra** | Immutable core guard pre-push hook | **P1** | 2h | 🟡 High | Backend |
| **17** | **Infra** | Branch protection setup (narad/karma manual) | **P1** | 1h | 🟡 High | Owner |
| **18** | **Infra** | GitHub secrets: `ORADEV_HOST`, `ORADEV_USER`, `ORADEV_SSH_KEY` | **P1** | 0.5h | 🟡 High | Owner |

---

## 🎨 Design System Recommendations (U2)

| Element | Current | Recommended | Notes |
|---------|---------|-------------|-------|
| **Primary Accent** | `#41e0ff` (cyan) | Keep | Brand color, good contrast on dark |
| **Secondary Accent** | `#ffb02e` (amber) | Keep | Warning/awaiting state |
| **Success** | `#5cf08c` (green) | Keep | Success/merged state |
| **Danger** | `#ff5d62` (red) | Keep | Error/failed state |
| **Background** | `#03050a` (near-black) | Keep | Deep dark, good for glow effects |
| **Panel** | `rgba(7,11,17,.74)` | Keep | Glassmorphism with blur |
| **Primary Font** | `Chakra Petch` | Keep | Technical, monospace feel |
| **Mono Font** | `JetBrains Mono` | Keep | Code/terminal aesthetic |
| **Border Radius** | `8-16px` | Standardize to 8px/12px/16px | Consistent scale |
| **Shadow System** | Ad-hoc | Define 3 levels: sm/md/lg | Consistent elevation |
| **Motion** | Ad-hoc | Define easings: `ease-out`, `ease-in-out`, `spring` | Consistent feel |

---

## 🧩 Component Library (U2 Deliverables)

| Component | Variants | States | Props |
|-----------|----------|--------|-------|
| **Button** | primary/secondary/ghost/danger | default/hover/active/disabled/loading | `size`, `icon`, `fullWidth` |
| **Card** | default/elevated/outlined | default/hover/selected | `padding`, `border`, `shadow` |
| **Input** | text/textarea/select | default/focus/error/disabled | `label`, `placeholder`, `error` |
| **Badge** | success/warning/danger/info/neutral | default/pulsing | `size`, `dot`, `count` |
| **Table** | default/striped/bordered | hover/selected/loading | `columns`, `sortable`, `pagination` |
| **Modal** | sm/md/lg/full | open/closing | `title`, `footer`, `closeOnOverlay` |
| **Tooltip** | top/bottom/left/right | show/hide | `content`, `delay` |
| **Dropdown** | single/multi/searchable | open/closed | `options`, `placeholder`, `maxHeight` |
| **Tabs** | default/underline/pills | active/disabled | `variant`, `onChange` |
| **Progress** | linear/circular/step | indeterminate/determinate | `value`, `max`, `label` |
| **Chart** | line/area/bar/candlestick | loading/error/empty | `data`, `height`, `tooltip` |
| **Timeline** | horizontal/vertical | past/current/future | `items`, `currentTime` |
| **Tree/Graph** | force/circular/grid | static/interactive | `nodes`, `edges`, `onNodeClick` |

---

## 📱 Responsive Breakpoints

| Breakpoint | Width | Layout Changes |
|------------|-------|----------------|
| **Mobile** | ≤ 640px | Stack panels, hide runs table, compact controls, larger touch targets |
| **Tablet** | 641-1024px | Side-by-side panels, reduced HUD |
| **Desktop** | 1025-1440px | Full layout, all panels visible |
| **Wide** | ≥ 1441px | Expanded charts, extra panels |

---

## ♿ Accessibility Checklist

| Requirement | Status | Notes |
|-------------|--------|-------|
| **Color contrast** | ✅ | WCAG AA on all text |
| **Keyboard navigation** | ⚠️ | Tab order, focus visible, escape to close |
| **Screen reader** | ⚠️ | ARIA labels, live regions for live data |
| **Reduced motion** | ✅ | `prefers-reduced-motion` respected |
| **Focus management** | ⚠️ | Focus trap in modals, restore on close |
| **Zoom support** | ✅ | Works at 200% zoom |

---

## 🚀 Quick Wins (Week 1)

| Task | Time | Value |
|------|------|-------|
| Connect SSE endpoint to Collider | 2h | Real data immediately visible |
| Wire Check-watcher → Station colors | 2h | Pipeline visibility |
| Add Dry-run panel | 2h | Owner approval workflow |
| Add Run detail modal | 3h | Debug without leaving Collider |
| Persist quality tier | 1h | UX continuity |

---

## 📈 Success Metrics

| Metric | Target | Current |
|--------|--------|---------|
| **End-to-end latency** | < 2s | N/A (mock) |
| **Frame rate** | 60 fps | ✅ 60fps |
| **Reconnection time** | < 3s | N/A |
| **Memory usage** | < 200MB | ~150MB |
| **Accessibility score** | 100% | ~80% |
| **Mobile usability** | 100% | ~60% |

---

*Last updated: 2026-11-15 | Narad v2.0 | Ready for implementation*