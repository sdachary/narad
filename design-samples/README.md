# Narad Design Samples

Interactive dashboard prototypes built with vanilla JavaScript, Canvas 2D, and Tailwind CSS. Zero dependencies, 60fps, accessibility-first.

## Samples

| Sample | Description | Tech |
|--------|-------------|------|
| [Narad Collider](Narad%20Collider.html) | Three.js particle accelerator - 6 stations, 26 runs, collision bursts | Three.js, WebGL2 |
| [Futuristic Trading Dashboard](Futuristic%20Trading%20Dashboard.html) | Candlesticks, RSI/MACD, order book, positions, mini charts | Canvas 2D, Chart.js-like |
| [Node Network Particles](Node%20Network%20Particles.html) | Force-directed graph, particle trails, multi-layout | Canvas 2D, physics |
| [Futuristic Terminal](Futuristic%20Terminal%20Dashboard.html) | Terminal UI, command input, tabs, order book, mini charts | Canvas 2D, terminal UI |

## Quick Start

```bash
# Open any sample directly in browser
open design-samples/Narad\ Collider.html

# Or serve locally
cd design-samples
npx serve .
# Open http://localhost:3000
```

## Tech Stack

- **Vanilla JavaScript** (ES2022 modules)
- **Canvas 2D / WebGL2** (Three.js for Collider)
- **Tailwind CSS** (via CDN)
- **Zero npm dependencies** - runs in browser directly

## Design System

See [U2_DESIGN_SPEC.md](U2_DESIGN_SPEC.md) for the approved design language:

- **Primary**: `#00d4ff` (Sky) | **Secondary**: `#f59e0b` (Orange)
- **Typography**: Space Grotesk + JetBrains Mono
- **Themes**: Dark (`#03050a`) + Light (`#ffffff`), auto + manual
- **Motion**: Framer Motion, spring physics
- **Radius**: 12/16/24px | **Shadows**: 3-level + glow
- **Primitives**: 12 components (Button, Card, Input, Modal, Orb, Canvas, Badge, Table, Tooltip, Dropdown, Tabs, Progress)

## Performance

- **60fps** target on all samples
- **Zero npm dependencies** - runs directly in browser
- **prefers-reduced-motion** respected
- **Accessibility**: WCAG AA, keyboard nav, focus visible, reduced motion

## Gallery

| Sample | Preview |
|--------|---------|
| Collider | ![Collider](https://via.placeholder.com/300x150/03050a/00d4ff?text=Narad+Collider) |
| Trading | ![Trading](https://via.placeholder.com/300x150/03050a/00d4ff?text=Trading+Dashboard) |
| Node Network | ![Network](https://via.placeholder.com/300x150/03050a/00d4ff?text=Node+Network) |
| Terminal | ![Terminal](https://via.placeholder.com/300x150/03050a/00d4ff?text=Terminal+Dashboard) |

## Development

```bash
# No build step needed - edit HTML/JS/CSS directly
# All samples are self-contained single HTML files

# For local development with live reload:
npx serve design-samples
```

## License

MIT - Part of Narad project