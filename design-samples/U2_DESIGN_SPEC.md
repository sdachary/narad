# U2 Design Language Specification (Owner Approved)

## Approved: 2026-11-15

---

## 🎨 Color Palette

| Role | Value | Usage |
|------|-------|-------|
| **Primary** | `#00d4ff` (Sky) | Primary actions, links, focus rings, active states |
| **Secondary** | `#f59e0b` (Orange) | Warnings, pending states, attention |
| **Success** | `#10b981` (Emerald) | Success states, confirmations |
| **Danger** | `#ef4444` (Red) | Errors, destructive actions |
| **Background** | `#03050a` (Dark) / `#ffffff` (Light) | Page backgrounds |
| **Surface** | `#0c0c14` / `#f8fafc` | Cards, panels |
| **Border** | `#1e1e2e` / `#e2e8f0` | Dividers, inputs |
| **Text Primary** | `#fafafa` / `#0f172a` | Headlines, body |
| **Text Muted** | `#7a7a8a` / `#64748b` | Secondary text |

---

## 🔤 Typography

| Role | Font | Weights | Usage |
|------|------|---------|-------|
| **Display** | Space Grotesk | 400-700 | Headlines, hero text, large numbers |
| **Body** | Space Grotesk | 400-600 | Body text, UI labels |
| **Mono** | JetBrains Mono | 400-600 | Code, timestamps, SHA, metrics |

**Scale**: 12px base → 12/14/16/18/20/24/30/36/48/60/72/96px

---

## 🌗 Themes

| Theme | Background | Surface | Text | Accent |
|-------|------------|---------|------|--------|
| **Dark** | `#03050a` | `#0c0c14` | `#fafafa` | `#00d4ff` |
| **Light** | `#ffffff` | `#f8fafc` | `#0f172a` | `#00d4ff` |

**Behavior**: Auto (OS preference) + manual toggle in header. Persisted in localStorage.

---

## 🎭 Motion Language

| Property | Value |
|----------|-------|
| **Library** | Framer Motion |
| **Default Easing** | `[0.22, 1, 0.36, 1]` (spring-like) |
| **Enter** | `opacity: 0 → 1, y: 20 → 0` (300ms) |
| **Exit** | `opacity: 1 → 0, y: 0 → -20` (200ms) |
| **Spring** | `stiffness: 300, damping: 30` |
| **Reduced Motion** | All animations disabled (`prefers-reduced-motion`) |

---

## 🧱 Primitive Components (12)

| Component | Variants | States |
|-----------|----------|--------|
| **Button** | primary/secondary/ghost/danger | default/hover/active/disabled/loading |
| **Card** | default/elevated/outlined | default/hover/selected |
| **Input** | text/textarea/select | default/focus/error/disabled |
| **Modal** | sm/md/lg/full | open/closing |
| **Orb** | sm/md/lg | idle/active/pulse |
| **Canvas** | 2D/3D | idle/rendering |
| **Input** | text/textarea/select | default/focus/error/disabled |
| **Badge** | success/warning/danger/info/neutral | default/pulsing |
| **Table** | default/striped/bordered | hover/selected/loading |
| **Tooltip** | top/bottom/left/right | show/hide |
| **Dropdown** | single/multi/searchable | open/closed |
| **Tabs** | default/underline/pills | active/disabled |

---

## 📐 Border Radius Scale

| Token | Value | Usage |
|-------|-------|-------|
| `radius-sm` | `12px` | Buttons, badges, inputs |
| `radius-md` | `16px` | Cards, modals, dropdowns |
| `radius-lg` | `24px` | Panels, sheets, drawers |

---

## 🌫️ Elevation System (3-Level)

| Level | Box Shadow | Usage |
|-------|------------|-------|
| `shadow-sm` | `0 1px 2px rgba(0,0,0,0.05)` | Buttons, badges, chips |
| `shadow-md` | `0 4px 12px rgba(0,0,0,0.15)` | Cards, dropdowns, tooltips |
| `shadow-lg` | `0 16px 48px rgba(0,0,0,0.2)` | Modals, sheets, popovers |

**Glow accents** (for active/focus): `0 0 20px rgba(0, 212, 255, 0.4)`

---

## ♿ Accessibility

- ✅ WCAG AA contrast on all text
- ✅ `prefers-reduced-motion` respected
- ✅ Focus visible (`outline: 2px solid var(--accent); outline-offset: 2px`)
- ✅ Semantic HTML, ARIA labels
- ✅ Focus trap in modals, restore on close
- ✅ Keyboard navigation (Tab, Enter, Escape, Arrows)

---

## 📱 Responsive Breakpoints

| Breakpoint | Width | Layout |
|------------|-------|--------|
| Mobile | ≤ 640px | Stacked, full-width |
| Tablet | 641-1024px | Side-by-side, reduced padding |
| Desktop | 1025-1440px | Full layout |
| Wide | ≥ 1441px | Expanded, extra panels |

---

## 📦 Implementation Notes

- **Zero dependencies**: Vanilla JS + Framer Motion only
- **CSS Variables**: All tokens as CSS custom properties
- **Tree-shakeable**: Each primitive independently importable
- **SSR-compatible**: No client-only APIs in core components
- **TypeScript**: Full type definitions included

---

## 📋 Next Steps

1. **U3**: Build shell (chat + orb + canvas + Cloudflare Access)
2. **U4**: Composition protocol + validator + sandboxed iframe
3. **R6**: Self-improvement loop (narad writes own cards)

---

*Approved by owner on 2026-11-15. This spec is the single source of truth for U3-U4-R6 implementation.*
