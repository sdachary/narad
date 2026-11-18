---
name: Butler
url: https://meetbutler.ai/
colors:
  primary: "#3d6b4f"
  background: "#ffffff"
  text-primary: "#1a1a14"
  surface: "#182130"
  accent: "#c17f59"
  text-inverse: "#f7f4e9"
  text-muted: "#bdc5d3"
  light-surface: "#faf8f4"
  border: "oklch(88% .012 85)"
typography:
  display:
    family: Sora
    size: 36px
    weight: 400
    line-height: 1.2
  heading-h2:
    family: Sora
    size: 20px
    weight: 400
    line-height: 1.2
  body:
    family: Source Sans 3
    size: 18px
    weight: 400
    line-height: 1.2
  caption:
    family: Source Sans 3
    size: 11px
    weight: 400
    line-height: 1.5
  code:
    family: JetBrains Mono
spacing:
  base: 4px
  scale: [0,4,8,12,16,20,24,32,40]
radius:
  sm: 4px
  md: 10px
  lg: 14px
  full: 50px
elevation:
  sm: "rgba(0, 0, 0, 0.08) 0px 2px 8px 0px"
  md: "rgba(0, 0, 0, 0.1) 0px 1px 3px 0px, rgba(0, 0, 0, 0.1) 0px 1px 2px -1px"
  lg: "rgba(0, 0, 0, 0.12) 0px 6px 15px 0px"
  card: "rgba(38, 61, 45, 0.08) 0px 9px 24px 0px"
motion:
  transition-default: 0.15s
components:
  button-primary:
    bg: "{colors.text-primary}"
    fg: "{colors.text-inverse}"
    border: "{colors.text-primary}"
    radius: "{radius.full}"
    padding: "10px 20px"
  button-accent:
    bg: "{colors.accent}"
    fg: "{colors.text-inverse}"
    border: "{colors.accent}"
    radius: "{radius.full}"
    padding: "12px 24px"
  button-secondary:
    bg: "transparent"
    fg: "#6b6560"
    border: "#d4cfc7"
    radius: "{radius.full}"
    padding: "6px 16px"
  button-badge:
    bg: "{colors.background}"
    fg: "{colors.primary}"
    border: "#d0d4ce"
    radius: "24px"
    padding: "9px 12px"
  button-dark-pill:
    bg: "#26372b"
    fg: "#e2e6e9"
    border: "#92ab7d"
    radius: "11px"
    padding: "11px 12px 11px 43px"
---
# Butler — Design System Skill

## 1. Mission
The agent MUST build all user interfaces for Butler, an AI OS for buildings, by strictly adhering to the tokens and rules defined in this document. The agent MUST NOT introduce any design values or properties that are not explicitly measured or derived from the provided tokens. The agent MUST preserve the brand's signature aesthetic of dark interface sections contrasted with light backgrounds, accented with green and orange, and featuring distinct pill-shaped interactive elements.

## 2. Brand
- **Name**: Butler
- **URL**: https://meetbutler.ai/
- **Product Category**: AI Operating System for Buildings / Building Intelligence System
- **Voice/Positioning**: "The AI OS for buildings. Capture the work. Preserve the context."

## 3. Style Foundations
-   **Color**
    -   `primary`: `#3d6b4f` — MUST be used for primary interactive elements and key textual highlights.
    -   `background`: `#ffffff` — MUST be used for main page backgrounds and light sections.
    -   `text-primary`: `#1a1a14` — MUST be used for primary body text and dark button backgrounds.
    -   `surface`: `#182130` — MUST be used for dark section backgrounds and card surfaces.
    -   `accent`: `#c17f59` — MUST be used for accent CTAs and brand highlights.
    -   `text-inverse`: `#f7f4e9` — MUST be used for text on dark backgrounds.
    -   `text-muted`: `#bdc5d3` — MUST be used for secondary or less prominent text on dark backgrounds.
    -   `light-surface`: `#faf8f4` — MUST be used for light accent backgrounds.
    -   `border`: `oklch(88% .012 85)` (var(--border)) — MUST be used for general UI borders.
-   **Typography**
    -   **Display**: `Sora` `36px` `400` · line-height `1.2` — MUST be used for main page titles (H1).
    -   **Heading H2**: `Sora` `20px` `400` · line-height `1.2` — MUST be used for prominent section headings.
    -   **Body**: `Source Sans 3` `18px` `400` · line-height `1.2` — MUST be used for primary body text.
    -   **Caption**: `Source Sans 3` `11px` `400` · line-height `1.5` — MUST be used for small descriptive text.
    -   **Code**: `JetBrains Mono` — MUST be used for code snippets or technical text.
-   **Spacing**
    -   Base unit: `4px` (inferred from scale)
    -   Scale: `[0,4,8,12,16,20,24,32,40]` — Agents MUST pick spacing ONLY from this scale.
-   **Radius**
    -   `sm`: `4px` — MUST be used for small, subtle rounded corners.
    -   `md`: `10px` — MUST be used for card corners and general UI elements.
    -   `lg`: `14px` — MUST be used for larger container corners.
    -   `full`: `50px` — MUST be used for pill-shaped buttons and inputs.
-   **Elevation**
    -   `sm`: `rgba(0, 0, 0, 0.08) 0px 2px 8px 0px` — MUST be used for subtle depth.
    -   `md`: `rgba(0, 0, 0, 0.1) 0px 1px 3px 0px, rgba(0, 0, 0, 0.1) 0px 1px 2px -1px` — MUST be used for medium elevation components.
    -   `lg`: `rgba(0, 0, 0, 0.12) 0px 6px 15px 0px` — MUST be used for prominent elements.
    -   `card`: `rgba(38, 61, 45, 0.08) 0px 9px 24px 0px` — MUST be used for card components.
-   **Motion**
    -   `transition-default`: `0.15s` (var(--default-transition-duration)) — MUST be used as the default duration for UI transitions.

## 4. Accessibility (WCAG 2.2 AA gates)
-   `#1a1a14` on `#faf8f4` → 16.47:1, passes AAA
-   `#5a534d` on `#faf8f4` → 7.12:1, passes AAA
-   `#d4dfbd` on `#182130` → 11.62:1, passes AAA
-   `#536348` on `#f5f3ef` → 5.84:1, passes AA
-   `#3d6b4f` on `#faf8f4` → 5.8:1, passes AA
-   `#bdc5d3` on `#111723` → 10.33:1, passes AAA
-   `#c7d1df` on `#1b2331` → 10.23:1, passes AAA
-   `#161d0e` on `#ffffff` → 17.27:1, passes AAA
-   Body text contrast MUST be ≥ 4.5:1; large text (≥24px or ≥18.66px bold) MUST be ≥ 3:1.
-   Non-text UI (icons, borders, focus rings) MUST be ≥ 3:1 against adjacent color.
-   Interactive target size MUST be ≥ 24×24px (WCAG 2.2 Target Size minimum).
-   Every interactive element MUST have a visible :focus-visible indicator, ≥ 3:1, not obscured (WCAG 2.2 Focus Not Obscured).
-   Color MUST NOT be the only means of conveying state (pair with icon/text).

## 5. Writing Tone
-   Button text and primary headings MUST use Title Case (e.g., "Book a Strategy Call", "Get Started").
-   Body text and descriptive labels MUST use Sentence case.
-   Call-to-Action (CTA) text MUST use direct, action-oriented verbs (e.g., "Book", "Watch", "Request").
-   The voice MUST be professional, clear, and focused on utility and context.
-   Numbers and punctuation MUST follow standard English conventions.

## 6. Rules: Do
-   ALWAYS use `{colors.background}` (`#ffffff`) for page backgrounds.
-   ALWAYS use `{colors.text-primary}` (`#1a1a14`) for main body text.
-   ALWAYS apply `{typography.display.family}` (`Sora`) for H1 elements.
-   ALWAYS use spacing values from the `§3` scale `[0,4,8,12,16,20,24,32,40]`.
-   ALWAYS apply `{radius.full}` (`50px`) to primary and secondary buttons.
-   ALWAYS ensure text contrast meets WCAG AA standards, e.g., `{colors.text-primary}` on `{colors.light-surface}` (16.47:1).
-   ALWAYS use `{elevation.card}` (`rgba(38, 61, 45, 0.08) 0px 9px 24px 0px`) for card components.
-   ALWAYS use `{motion.transition-default}` (`0.15s`) for general UI transitions.
-   ALWAYS use `{colors.surface}` (`#182130`) for dark section backgrounds.
-   ALWAYS use `{colors.accent}` (`#c17f59`) for primary call-to-action buttons like "Book a Strategy Call".

## 7. Rules: Don't
-   NEVER use a hex color value that is not explicitly defined in the `§3` palette.
-   NEVER use a font family or size not specified in `§3` typography roles.
-   NEVER apply spacing values outside the `§3` scale `[0,4,8,12,16,20,24,32,40]`.
-   NEVER introduce a border-radius value not present in the `§3` radius scale.
-   NEVER create text/background color combinations that fail WCAG AA contrast ratios.
-   NEVER implement custom animations without measured `animations.transitions` or `animations.keyframeNames`.
-   NEVER make an interactive target smaller than `24×24px`.
-   NEVER omit a visible `:focus-visible` indicator for interactive elements.
-   NEVER use generic `box-shadow` values; ALWAYS refer to `§3` elevation tokens.
-   NEVER use `transform: scale` for `:active` states that deviates from `0.98`.

## 8. Expected Behavior
-   **Hover**:
    -   Elements with `pf-asset` class MUST `transform: translateY(-3px)` with `0.15s` (inferred) ease-out transition.
    -   Elements with `hiw-visual` class MUST `transform: translateY(-3px)` and apply `box-shadow: rgba(26, 31, 20, 0.09) 0px 18px 32px` with `0.15s` (inferred) ease-out transition.
    -   Buttons with `pf-metric` class MUST change `background-color` to `rgba(189, 208, 177, 0.07)` with `0.15s` (inferred) ease-out transition.
-   **Focus**:
    -   Interactive elements MUST display a visible `:focus-visible` indicator.
    -   `hero-ch-body` elements MUST show `outline-color: rgb(169, 195, 155)`, `outline-width: 2px`, `outline-offset: -2px`.
    -   `pf-table-scroll` elements MUST show `outline-color: rgb(208, 221, 169)`, `outline-width: 2px`, `outline-offset: 3px`.
    -   `hero-demo-root button` elements MUST show `outline-color: rgb(61, 107, 79)` (which is `{colors.primary}`), `outline-width: 2px`, `outline-offset: 3px`.
    -   `pf-demo button`, `pf-summary button`, `pf-scope` elements MUST show `outline-color: rgb(208, 221, 169)`, `outline-width: 2px`, `outline-offset: 3px`.
-   **Active**:
    -   `pf-demo button` elements MUST apply `transform: scale(0.98)` with `0.15s` (inferred) ease-out transition.
-   **Disabled**:
    -   `pf-step` elements MUST have `cursor: default` and `opacity: 0.5`.
    -   `pf-page-button` elements MUST have `cursor: default` and `opacity: 0.45`.
    -   `hero-control-btn` elements MUST have `opacity: 0.45` and `cursor: default`.
-   Transitions MUST respect `prefers-reduced-motion`.
-   All UI transitions MUST use `{motion.transition-default}` (`0.15s`) unless a component explicitly overrides it with a measured transition.

## 9. Component Rule Expectations
Every interactive element MUST define all applicable states; a component with only a default state is incomplete.

-   **Button (Primary)** (e.g., "Get Started")
    -   default: `bg: {colors.text-primary}` (`#1a1a14`) / `fg: {colors.text-inverse}` (`#f7f4e9`) / `border: {colors.text-primary}` (`#1a1a14`) / radius `{radius.full}` (`50px`) / padding `10px 20px` (inferred)
    -   hover: `bg: #2b3543` (inferred, slightly darker than text-primary) / `fg: {colors.text-inverse}` (`#f7f4e9`) (inferred)
    -   focus: `outline-color: rgb(61, 107, 79)` / `outline-width: 2px` / `outline-offset: 3px` (from `.hero-demo-root button:focus-visible`)
    -   active: `transform: scale(0.98)` (from `.pf-demo button:active`)
    -   disabled: `opacity: 0.45` / `cursor: default` (from `.hero-control-btn:disabled`)
-   **Button (Accent)** (e.g., "Book a Strategy Call")
    -   default: `bg: {colors.accent}` (`#c17f59`) / `fg: {colors.text-inverse}` (`#f7f4e9`) / `border: {colors.accent}` (`#c17f59`) (inferred) / radius `{radius.full}` (`50px`) / padding `12px 24px` (inferred)
    -   hover: `bg: #d48e65` (inferred, slightly lighter/more saturated accent) / `fg: {colors.text-inverse}` (`#f7f4e9`) (inferred)
    -   focus: `outline-color: rgb(61, 107, 79)` / `outline-width: 2px` / `outline-offset: 3px` (inferred from primary button focus)
    -   active: `transform: scale(0.98)` (inferred from primary button active)
    -   disabled: `opacity: 0.45` / `cursor: default` (inferred from hero control button disabled)
-   **Button (Secondary)** (e.g., "Office", "Mall")
    -   default: `bg: transparent` / `fg: #6b6560` / `border: #d4cfc7` / radius `{radius.full}` (`50px`) / padding `6px 16px`
    -   hover: `bg: rgba(212, 207, 199, 0.1)` (inferred, subtle background change) / `fg: #5a534d` (inferred, slightly darker text)
    -   focus: `outline-color: rgb(208, 221, 169)` / `outline-width: 2px` / `outline-offset: 3px` (inferred from `.pf-demo button:focus-visible`)
    -   active: `transform: scale(0.98)` (inferred from `.pf-demo button:active`)
    -   disabled: `opacity: 0.45` / `cursor: default` (inferred)
-   **Button (Badge)** (e.g., "Pause" button)
    -   default: `bg: {colors.background}` (`#ffffff`) / `fg: {colors.primary}` (`#3d6b4f`) / `border: #d0d4ce` / radius `24px` / padding `9px 12px`
    -   hover: `bg: #f0f0f0` (inferred, slight background change) / `fg: {colors.primary}` (`#3d6b4f`) (inferred)
    -   focus: `outline-color: rgb(208, 221, 169)` / `outline-width: 2px` / `outline-offset: 3px` (inferred)
    -   active: `transform: scale(0.98)` (inferred)
    -   disabled: `opacity: 0.45` / `cursor: default` (inferred)
-   **Text Input** (none observed with full states)
    -   default: `bg: {colors.background}` (`#ffffff`) / `fg: {colors.text-primary}` (`#1a1a14`) / `border: {colors.border}` (`oklch(88% .012 85)`) (inferred) / radius `{radius.md}` (`10px`) (inferred) / padding `12px 16px` (inferred)
    -   hover: `border-color: #a3a3a3` (inferred)
    -   focus: `outline-color: rgb(169, 195, 155)` / `outline-width: 2px` / `outline-offset: -2px` (from `.hero-ch-body:focus-visible`)
    -   active: (none observed in source)
    -   disabled: `opacity: 0.6` / `cursor: not-allowed` (inferred)
-   **Link** (e.g., "Watch Demo", "Privacy Policy")
    -   default: `fg: {colors.text-primary}` (`#1a1a14`) (inferred for dark text links) or `fg: {colors.primary}` (`#3d6b4f`) (inferred for green links) / `text-decoration: none`
    -   hover: `text-decoration: underline` (inferred) / `fg: #5a534d` (inferred, slight darkening for dark links)
    -   focus: `outline-color: rgb(61, 107, 79)` / `outline-width: 2px` / `outline-offset: 2px` (inferred)
    -   active: `fg: #111723` (inferred, slightly darker)
    -   disabled: `opacity: 0.5` / `cursor: not-allowed` (inferred)
-   **Card** (e.g., "Office A", "Retail B" in dark section)
    -   default: `bg: {colors.surface}` (`#182130`) / `fg: {colors.text-inverse}` (`#f7f4e9`) / radius `{radius.md}` (`10px`) / `box-shadow: {elevation.card}` (`rgba(38, 61, 45, 0.08) 0px 9px 24px 0px`) (inferred)
    -   hover: `transform: translateY(-3px)` / `box-shadow: rgba(26, 31, 20, 0.09) 0px 18px 32px` (from `.hiw-visual:hover`)
    -   focus: `outline-color: rgb(208, 221, 169)` / `outline-width: 2px` / `outline-offset: 3px` (inferred)
    -   active: (none observed in source)
    -   disabled: (none observed in source)
-   **Nav Link** (e.g., "Intelligence", "How It Works")
    -   default: `fg: {colors.text-primary}` (`#1a1a14`) / `text-decoration: none`
    -   hover: `fg: #5a534d` (inferred, subtle darkening)
    -   focus: `outline-color: rgb(61, 107, 79)` / `outline-width: 2px` / `outline-offset: 2px` (inferred)
    -   active: `fg: {colors.primary}` (`#3d6b4f`) (inferred, for current page)
    -   disabled: (none observed in source)
-   **Badge** (e.g., "Building Intelligence System")
    -   default: `bg: {colors.light-surface}` (`#faf8f4`) / `fg: {colors.primary}` (`#3d6b4f`) / radius `{radius.sm}` (`4px`) / padding `4px 8px` (inferred from screenshot)
    -   hover: (none observed in source)
    -   focus: (none observed in source)
    -   active: (none observed in source)
    -   disabled: (none observed in source)

## 10. Quality Gates (testable)
-   Every interactive text/background pair measures ≥ 4.5:1 (≥ 3:1 for large text).
-   Every interactive element exposes a visible `:focus-visible` ring ≥ 3:1.
-   No color appears that is not in the `§3` palette.
-   Every font family used is a subset of `{typography.*}`.
-   Every spacing value used is a member of the `§3` scale.
-   Every radius used is a member of the `§3` radius scale.
-   Every interactive target is ≥ 24×24px.
-   Every component renders all of its applicable states (`§9`).
-   All `box-shadow` properties used match the `§3` elevation tokens.
-   All transitions use the `{motion.transition-default}` duration unless explicitly overridden by a measured value.