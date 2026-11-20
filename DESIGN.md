# Design System: Narad Shell

## 1. Visual Theme & Atmosphere
An operator's console with the calm of a well-lit studio. Warm paper surfaces, terracotta as the single action colour, green reserved only for healthy state. Density 7 (dashboard), variance 5 (ordered, grid-first), motion 4 (purposeful pulses only). Nothing glows; status is carried by shape, colour and space.

## 2. Color Palette & Roles
- **Paper White** (#FFFFFF) — primary surface, header, cards
- **Warm Cream** (#FAF8F4) — secondary surface, tab strip, subtle fills
- **Ink** (#1A1A14) — primary text, headings, numbers
- **Ink Secondary** (#536348) — supporting text, labels
- **Ink Muted** (#5A534D) — metadata, timestamps, disabled states
- **Hairline** (#D0D4CE) — 1px structural borders
- **Terracotta** (#C17F59) — the only action accent: focused tabs, active controls
- **Field Green** (#3D6B4F) — operational status only (not decoration)
- **Amber** (#A2682A) — degraded status
- **Brick** (#8F3B2E) — outage, destructive action
- Banned: purple/neon gradients, pure black, off-palette grays.

## 3. Typography Rules
- **Display:** Sora (self-hosted) — tracking -0.025em, fluid clamp, weight-driven hierarchy
- **Body:** Sora 400, 1.65 line height, 65ch measure
- **Mono:** JetBrains Mono (self-hosted) — code, metadata, timestamps, all dashboard numbers
- Banned: Inter, system-ui as display, serif fonts, emoji as icons.

## 4. Component Stylings
- **Buttons:** flat, 1px border, no glow; active presses translateY(-1px); primary terracotta fill, secondary ghost
- **Cards:** 12px radius, 1px hairline border, near-invisible tinted shadow; used only for grouping, never nested
- **Inputs:** label above, 0.5rem stack gap, focus ring in terracotta with 2px offset
- **Loaders:** skeleton matching final layout; no circular spinners
- **Empty states:** one short sentence plus the action that fills the space
- **Icons:** authored 1.8px-stroke SVG only; no unicode glyphs

## 5. Layout Principles
CSS Grid for all structure; max-width 1400px centred; single-column collapse under 768px; no horizontal scroll; min-height 100dvh; no flexbox percentage math; no overlapping elements.

## 6. Motion & Interaction
Spring-like cubic-bezier(.2,.8,.2,1), 300-450ms, transform and opacity only. Campus zones mount with a 70ms stagger. Live components pulse (status dots, stream indicator); reduced-motion renders the final state immediately. One authored moment per view, no scattered effects.

## 7. Anti-Patterns (Banned)
Emoji or unicode glyph icons, Inter, pure black, neon glows, gradient text, 3-equal-card rows, kicker labels over headings, fake round numbers, AI clichés ("seamless", "elevate"), filler copy, h-screen, z-index spam, decorative charts, icon-only buttons without accessible labels.
