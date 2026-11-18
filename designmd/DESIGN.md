---
name: Butler
url: https://meetbutler.ai/
colors:
  primary: '#c17f59'
  background: '#ffffff'
  text-primary: '#1a1a14'
  text-secondary: '#536348'
  text-muted: '#5a534d'
  text-inverse: '#f7f4e9'
  surface-tint: '#faf8f4'
  surface-dark: '#182130'
  surface-dark-alt: '#1a1f36'
  accent-green: '#3d6b4f'
  accent-light-green: '#6b8f5e'
  accent-lighter-green: '#8ba975'
  border-light: '#d0d4ce'
  border-dark: '#303b47'
  border-accent-green: '#92ab7d'
  focus-ring: '#a9c39b'
  hover-tint: 'rgba(189, 208, 177, 0.07)'
  dark-text-light: '#bdc5d3'
  dark-text-lighter: '#c7d1df'
  dark-text-button: '#e2e6e9'
typography:
  display:
    family: 'Sora'
    size: 64px
    weight: 700
    line-height: 1.1
  heading-1:
    family: 'Sora'
    size: 36px
    weight: 400
    line-height: 1.2
  heading-2:
    family: 'Sora'
    size: 20px
    weight: 400
    line-height: 1.2
  body:
    family: 'Source Sans 3'
    size: 16px
    weight: 400
    line-height: 1.5
  body-large:
    family: 'Source Sans 3'
    size: 18px
    weight: 400
    line-height: 1.5
  caption:
    family: 'Source Sans 3'
    size: 11px
    weight: 400
    line-height: 1.5
  caption-small:
    family: 'Source Sans 3'
    size: 9px
    weight: 400
    line-height: 1.5
  code:
    family: 'JetBrains Mono'
    size: 16px
    weight: 400
    line-height: 1.5
spacing:
  base: 4px
  scale: [0, 4, 8, 12, 16, 20, 24, 32, 40]
radius:
  sm: 4px
  md: 9px
  lg: 10px
  xl: 14px
  full: 50%
elevation:
  card: 'rgba(0, 0, 0, 0.08) 0px 2px 8px 0px'
  card-hover: 'rgba(26, 31, 20, 0.09) 0px 18px 32px'
  toast-focus: 'rgba(0, 0, 0, 0.1) 0px 4px 12px, rgba(0, 0, 0, 0.2) 0px 0px 0px 2px'
motion:
  duration-micro: '0.1s'
  duration-fast: '0.15s'
  duration-medium: '0.2s'
  duration-slow: '0.4s'
  easing-standard: 'cubic-bezier(0.4, 0, 0.6, 1)'
  easing-decelerate: 'ease-out'
layout:
  max-width: 1280px
components:
  button-primary:
    bg: '{colors.primary}'
    text: '{colors.text-inverse}'
    radius: '{radius.full}'
    padding: '12px 24px'
  button-secondary:
    bg: '{colors.text-primary}'
    text: '{colors.background}'
    radius: '{radius.full}'
    padding: '6px 16px'
  button-ghost:
    bg: 'transparent'
    text: '{colors.text-primary}'
    border: '1px solid {colors.border-light}'
    radius: '{radius.full}'
    padding: '12px 24px'
  card-standard:
    bg: '{colors.surface-tint}'
    radius: '{radius.lg}'
    shadow: '{elevation.card}'
  card-dark:
    bg: '{colors.surface-dark}'
    radius: '{radius.lg}'
    shadow: '{elevation.card}'
  input-text:
    bg: '{colors.background}'
    border: '1px solid {colors.border-light}'
    radius: '{radius.sm}'
    padding: '8px 12px'
  nav-link:
    text: '{colors.text-primary}'
    font-size: '16px'
    font-weight: '400'
  link-standard:
    text: '{colors.accent-green}'
    text-decoration: 'underline'
  link-secondary:
    text: '{colors.text-secondary}'
    text-decoration: 'none'
  interactive-tag-dark:
    bg: '{colors.surface-dark-alt}'
    text: '{colors.dark-text-button}'
    border: '1px solid {colors.border-dark}'
    radius: '{radius.xl}'
    padding: '11px 12px 11px 43px'
---

# Design System Inspired by Butler

## 1. Visual Theme & Atmosphere
Butler's design system employs a sophisticated, clean aesthetic, primarily driven by a warm, muted color palette. The main background is a crisp `{colors.background}` (`#ffffff`), often contrasted with a soft `{colors.surface-tint}` (`#faf8f4`) for content sections. Headings in `Sora` font, at `64px` (inferred) `700` weight, set in `{colors.text-primary}` (`#1a1a14`), establish a clear, modern typographic hierarchy. Subtle CSS animations, such as `translateY(-3px)` on card hovers, add a touch of interactivity without overwhelming the user.

The brand's visual identity is strongly reinforced by stylized 3D isometric illustrations of buildings and data flows, which are often animated with subtle glows or pulses. These illustrations, combined with a focus on clear information presentation within structured card layouts, create an atmosphere of advanced technology and reliable intelligence. The consistent use of `{colors.primary}` (`#c17f59`) for key calls to action ensures a clear path for user interaction. No Framer Motion, GSAP, Lottie, or video autoplay was detected, maintaining a focused and efficient user experience.

**Key Characteristics**
- Warm, muted color palette with `#faf8f4` and `#1a1a14`.
- `Sora` headings and `Source Sans 3` body text for clarity.
- Stylized 3D isometric illustrations with subtle animation.
- Structured card layouts with `9px` border radius.
- `translateY(-3px)` hover effects on interactive elements.
- Primary CTAs highlighted with `{colors.primary}` (`#c17f59`).
- Ample `24px` to `40px` vertical whitespace for content separation.

## 2. Color Palette & Roles
Butler's color palette balances professional neutrality with warm, inviting accents, defining clear roles for text, backgrounds, and interactive elements.

-   **Primary**
    -   `{colors.primary}` (`#c17f59`) — The main brand accent, used for prominent calls to action like the "Book a Strategy Call" button in the footer.
-   **Accent Colors**
    -   `{colors.accent-green}` (`#3d6b4f`) — A deep green used for positive indicators, some interactive text, and specific elements.
    -   `{colors.accent-light-green}` (`#6b8f5e`) — A lighter green accent, providing subtle highlights and supporting text.
    -   `{colors.accent-lighter-green}` (`#8ba975`) — An even lighter green, primarily observed in subtle border elements for interactive tags.
-   **Interactive**
    -   `{colors.focus-ring}` (`#a9c39b`) — A light green outline specifically for `:focus` states, ensuring accessibility.
    -   `{colors.hover-tint}` (`rgba(189, 208, 177, 0.07)`) — A very subtle light green tint applied to certain interactive elements on hover.
-   **Neutral Scale**
    -   `{colors.text-primary}` (`#1a1a14`) — The dominant dark text color for headings, body content, and also used as a background for secondary buttons.
    -   `{colors.text-secondary}` (`#536348`) — A slightly lighter dark text, used for secondary information and descriptive paragraphs.
    -   `{colors.text-muted}` (`#5a534d`) — A muted brown-grey, used for less prominent text such as captions or disabled states.
    -   `{colors.text-inverse}` (`#f7f4e9`) — A light, creamy text color used exclusively on dark backgrounds for readability.
    -   `{colors.dark-text-light}` (`#bdc5d3`) — A light blue-grey text color for general text on dark backgrounds.
    -   `{colors.dark-text-lighter}` (`#c7d1df`) — A slightly lighter variant of dark text light, used for less prominent text on dark surfaces.
    -   `{colors.dark-text-button}` (`#e2e6e9`) — A very light, almost white text color used for buttons and interactive elements on dark backgrounds.
-   **Surface & Borders**
    -   `{colors.background}` (`#ffffff`) — The main white background for the majority of the page content.
    -   `{colors.surface-tint}` (`#faf8f4`) — A light cream background, used to visually differentiate specific content sections.
    -   `{colors.surface-dark}` (`#182130`) — A deep charcoal background, prominently used for the "Portfolio Intelligence" section.
    -   `{colors.surface-dark-alt}` (`#1a1f36`) — A dark blue-grey background, used for specific interactive tags on dark surfaces.
    -   `{colors.border-light}` (`#d0d4ce`) — A light grey-green border, used for inputs and some ghost buttons.
    -   `{colors.border-dark}` (`#303b47`) — A dark border, used for elements on dark backgrounds.
    -   `{colors.border-accent-green}` (`#92ab7d`) — A subtle green border used for specific interactive tags.

## 3. Typography Rules
-   **Font Family**: Primary headings use 'Sora', body text uses 'Source Sans 3', and code snippets use 'JetBrains Mono'.
-   **Hierarchy**:
    -   **Display**: `Sora` `64px` `700` · line-height `1.1` · tracking `none` · Used for prominent hero section headlines.
    -   **Heading 1**: `Sora` `36px` `400` · line-height `1.2` · tracking `none` · Used for primary section titles.
    -   **Heading 2**: `Sora` `20px` `400` · line-height `1.2` · tracking `none` · Used for sub-section titles and card headings.
    -   **Body**: `Source Sans 3` `16px` `400` · line-height `1.5` · tracking `none` · Standard paragraph text.
    -   **Body Large**: `Source Sans 3` `18px` `400` · line-height `1.5` · tracking `none` · Used for more emphasized body text.
    -   **Caption**: `Source Sans 3` `11px` `400` · line-height `1.5` · tracking `none` · Used for small annotations and labels.
    -   **Caption Small**: `Source Sans 3` `9px` `400` · line-height `1.5` · tracking `none` · Used for very fine print or metadata.
    -   **Code**: `JetBrains Mono` `16px` `400` · line-height `1.5` · tracking `normal` · Used for code snippets or technical data.
-   **Principles**
    -   Prioritize `Sora` for visual impact in headlines and `Source Sans 3` for optimal readability in longer text blocks.
    -   Maintain a generous `1.5` line-height for body text to enhance legibility across all screen sizes.
    -   Emphasize hierarchy through size and color variations rather than excessive bolding, keeping base weights at `400`.
    -   Reserve `JetBrains Mono` for distinct technical information, ensuring it stands out from other text.
    -   Use `text-primary` (`#1a1a14`) on light backgrounds and `text-inverse` (`#f7f4e9`) on dark backgrounds for optimal contrast.

## 4. Component Stylings

### Buttons
Buttons feature rounded, pill-like shapes with distinct background and text colors, providing clear visual cues for interaction. All buttons include subtle `transform` animations on hover and active states, with a clear `opacity` change for disabled states.

#### Primary Button
A prominent call to action button with a warm, inviting background. On hover, it slightly lifts and darkens.
```css
.button-primary {
  background-color: var(--color-primary, #c17f59);
  color: var(--color-text-inverse, #f7f4e9);
  font-family: 'Source Sans 3', ui-sans-serif, system-ui, sans-serif;
  font-size: 16px; /* inferred from body text */
  font-weight: 500; /* inferred from button text */
  padding: 12px 24px;
  border: none;
  border-radius: var(--radius-full, 50%);
  cursor: pointer;
  transition: background-color var(--motion-duration-fast, 0.15s) var(--motion-easing-standard, cubic-bezier(0.4, 0, 0.6, 1)),
              transform var(--motion-duration-fast, 0.15s) var(--motion-easing-standard, cubic-bezier(0.4, 0, 0.6, 1));
}

.button-primary:hover {
  background-color: #b0724f; /* inferred from screenshot */
  transform: translateY(-2px); /* inferred from screenshot */
}

.button-primary:active {
  transform: scale(0.98);
}

.button-primary:disabled {
  opacity: 0.5;
  cursor: default;
}
```

#### Secondary Button
A dark button used for less prominent actions, providing good contrast on light backgrounds.
```css
.button-secondary {
  background-color: var(--color-text-primary, #1a1a14);
  color: var(--color-background, #ffffff);
  font-family: 'Source Sans 3', ui-sans-serif, system-ui, sans-serif;
  font-size: 11px; /* from extracted buttons */
  font-weight: 500; /* from extracted buttons */
  padding: 6px 16px;
  border: none;
  border-radius: var(--radius-full, 50%);
  cursor: pointer;
  transition: background-color var(--motion-duration-fast, 0.15s) var(--motion-easing-standard, cubic-bezier(0.4, 0, 0.6, 1)),
              transform var(--motion-duration-fast, 0.15s) var(--motion-easing-standard, cubic-bezier(0.4, 0, 0.6, 1));
}

.button-secondary:hover {
  background-color: #2a2a24; /* inferred from screenshot */
  transform: translateY(-2px); /* inferred from screenshot */
}

.button-secondary:active {
  transform: scale(0.98);
}

.button-secondary:disabled {
  opacity: 0.5;
  cursor: default;
}
```

#### Ghost Button
A transparent button with a light border, often used for secondary actions or links that need less visual emphasis. The "Watch Demo" button is an example.
```css
.button-ghost {
  background-color: transparent;
  color: var(--color-text-primary, #1a1a14);
  font-family: 'Source Sans 3', ui-sans-serif, system-ui, sans-serif;
  font-size: 16px; /* inferred from body text */
  font-weight: 400; /* inferred from screenshot */
  padding: 12px 24px;
  border: 1px solid var(--color-border-light, #d0d4ce);
  border-radius: var(--radius-full, 50%);
  cursor: pointer;
  transition: background-color var(--motion-duration-fast, 0.15s) var(--motion-easing-standard, cubic-bezier(0.4, 0, 0.6, 1)),
              border-color var(--motion-duration-fast, 0.15s) var(--motion-easing-standard, cubic-bezier(0.4, 0, 0.6, 1)),
              transform var(--motion-duration-fast, 0.15s) var(--motion-easing-standard, cubic-bezier(0.4, 0, 0.6, 1));
}

.button-ghost:hover {
  background-color: var(--color-hover-tint, rgba(189, 208, 177, 0.07));
  border-color: var(--color-accent-light-green, #6b8f5e); /* inferred from screenshot */
  transform: translateY(-2px); /* inferred from screenshot */
}

.button-ghost:active {
  transform: scale(0.98);
}

.button-ghost:disabled {
  opacity: 0.5;
  cursor: default;
}
```

### Cards & Containers
Cards serve as primary content containers, featuring subtle shadows and rounded corners. Interactive cards exhibit a distinct lift and shadow expansion on hover.

#### Standard Card
A light, tinted card used for content blocks, featuring a subtle shadow for depth.
```css
.card-standard {
  background-color: var(--color-surface-tint, #faf8f4);
  color: var(--color-text-primary, #1a1a14);
  border: none;
  border-radius: var(--radius-lg, 10px);
  box-shadow: var(--elevation-card, rgba(0, 0, 0, 0.08) 0px 2px 8px 0px);
  padding: var(--spacing-40, 40px); /* inferred from screenshot */
  transition: transform var(--motion-duration-medium, 0.2s) var(--motion-easing-decelerate, ease-out),
              box-shadow var(--motion-duration-medium, 0.2s) var(--motion-easing-decelerate, ease-out);
}

.card-standard:hover {
  transform: translateY(-3px);
  box-shadow: var(--elevation-card-hover, rgba(26, 31, 20, 0.09) 0px 18px 32px);
}
```

#### Dark Card
A dark card variant used in sections with a dark background, maintaining the same structural properties as the standard card.
```css
.card-dark {
  background-color: var(--color-surface-dark, #182130);
  color: var(--color-text-inverse, #f7f4e9);
  border: none;
  border-radius: var(--radius-lg, 10px);
  box-shadow: var(--elevation-card, rgba(0, 0, 0, 0.08) 0px 2px 8px 0px);
  padding: var(--spacing-40, 40px); /* inferred from screenshot */
  transition: transform var(--motion-duration-medium, 0.2s) var(--motion-easing-decelerate, ease-out),
              box-shadow var(--motion-duration-medium, 0.2s) var(--motion-easing-decelerate, ease-out);
}

.card-dark:hover {
  transform: translateY(-3px); /* inferred from screenshot */
  box-shadow: var(--elevation-card-hover, rgba(26, 31, 20, 0.09) 0px 18px 32px); /* inferred from screenshot */
}
```

### Inputs & Forms
Form elements are clean and functional, with clear focus indicators and disabled states.

#### Text Input
A standard text input field with a light border and a clear focus ring.
```css
.input-text {
  background-color: var(--color-background, #ffffff);
  color: var(--color-text-primary, #1a1a14);
  font-family: 'Source Sans 3', ui-sans-serif, system-ui, sans-serif;
  font-size: 16px; /* inferred from body text */
  font-weight: 400;
  padding: 8px 12px;
  border: 1px solid var(--color-border-light, #d0d4ce);
  border-radius: var(--radius-sm, 4px);
  transition: border-color var(--motion-duration-fast, 0.15s) var(--motion-easing-standard, cubic-bezier(0.4, 0, 0.6, 1));
}

.input-text::placeholder {
  color: var(--color-dark-text-light, #bdc5d3); /* inferred from screenshot */
}

.input-text:focus {
  outline: 2px solid var(--color-focus-ring, #a9c39b);
  outline-offset: -2px;
  border-color: transparent; /* inferred from screenshot */
}

.input-text:disabled {
  opacity: 0.5;
  cursor: default;
}
```

#### Form Label
Labels for form fields are clear and concise, using a slightly bolder weight for prominence.
```css
.form-label {
  color: var(--color-text-primary, #1a1a14);
  font-family: 'Source Sans 3', ui-sans-serif, system-ui, sans-serif;
  font-size: 14px; /* inferred from screenshot */
  font-weight: 500; /* inferred from screenshot */
  line-height: 1.5;
}
```

#### Checkbox/Radio
(none observed in source)

### Navigation
Navigation elements are straightforward, with clear hover and active states.

#### Top Navigation Bar
The main navigation bar at the top of the page, providing access to key sections.
```css
.nav-bar {
  background-color: var(--color-background, #ffffff);
  padding: 16px 40px; /* inferred from screenshot */
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid var(--color-border-light, #d0d4ce); /* inferred from screenshot */
}
```

#### Navigation Link
Individual links within the navigation bar, changing color on hover and indicating the active page.
```css
.nav-link {
  color: var(--color-text-primary, #1a1a14);
  font-family: 'Source Sans 3', ui-sans-serif, system-ui, sans-serif;
  font-size: 16px;
  font-weight: 400;
  text-decoration: none;
  padding: 8px 12px; /* inferred from screenshot */
  transition: color var(--motion-duration-fast, 0.15s) var(--motion-easing-standard, cubic-bezier(0.4, 0, 0.6, 1)),
              border-bottom-color var(--motion-duration-fast, 0.15s) var(--motion-easing-standard, cubic-bezier(0.4, 0, 0.6, 1));
}

.nav-link:hover {
  color: var(--color-primary, #c17f59); /* inferred from screenshot */
}

.nav-link.active,
.nav-link[aria-current="page"] {
  color: var(--color-primary, #c17f59);
  border-bottom: 2px solid var(--color-primary, #c17f59); /* inferred from screenshot */
}
```

#### Dropdown Menu
(none observed in source)

### Links
Links are distinguished by color and underline, with clear hover states.

#### Standard Link
A default link style, typically used within body text, with an underline for clear identification.
```css
.link-standard {
  color: var(--color-accent-green, #3d6b4f);
  text-decoration: underline;
  transition: color var(--motion-duration-fast, 0.15s) var(--motion-easing-standard, cubic-bezier(0.4, 0, 0.6, 1));
}

.link-standard:hover {
  color: var(--color-accent-light-green, #6b8f5e); /* inferred from screenshot */
}

.link-standard:visited {
  color: var(--color-text-secondary, #536348); /* inferred from screenshot */
}
```

#### Secondary Link
A less prominent link style, often used for supplementary information, without an initial underline.
```css
.link-secondary {
  color: var(--color-text-secondary, #536348);
  text-decoration: none;
  transition: color var(--motion-duration-fast, 0.15s) var(--motion-easing-standard, cubic-bezier(0.4, 0, 0.6, 1)),
              text-decoration var(--motion-duration-fast, 0.15s) var(--motion-easing-standard, cubic-bezier(0.4, 0, 0.6, 1));
}

.link-secondary:hover {
  color: var(--color-accent-green, #3d6b4f); /* inferred from screenshot */
  text-decoration: underline;
}

.link-secondary:visited {
  color: var(--color-text-muted, #5a534d); /* inferred from screenshot */
}
```

### Interactive Tags
These components function as interactive labels or complex buttons, often with icons and specific styling for different contexts.

#### Interactive Tag - Dark
A tag used for displaying contextual information, often with an icon, on dark backgrounds.
```css
.interactive-tag-dark {
  background-color: var(--color-surface-dark-alt, #1a1f36);
  color: var(--color-dark-text-button, #e2e6e9);
  font-family: 'Source Sans 3', ui-sans-serif, system-ui, sans-serif;
  font-size: 16px; /* from extracted buttons */
  font-weight: 400; /* from extracted buttons */
  padding: 11px 12px 11px 43px; /* from extracted buttons, includes icon spacing */
  border: 1px solid var(--color-border-dark, #303b47);
  border-radius: var(--radius-xl, 14px);
  display: inline-flex;
  align-items: center;
  gap: var(--spacing-8, 8px); /* inferred for internal spacing */
  cursor: pointer;
  transition: background-color var(--motion-duration-fast, 0.15s) var(--motion-easing-standard, cubic-bezier(0.4, 0, 0.6, 1)),
              border-color var(--motion-duration-fast, 0.15s) var(--motion-easing-standard, cubic-bezier(0.4, 0, 0.6, 1));
}

.interactive-tag-dark:hover {
  background-color: #242a42; /* inferred darker shade */
  border-color: var(--color-accent-green, #3d6b4f); /* inferred from screenshot */
}

.interactive-tag-dark:active {
  transform: scale(0.98); /* inferred from screenshot */
}

.interactive-tag-dark:disabled {
  opacity: 0.5; /* inferred from screenshot */
  cursor: default;
}
```

## 5. Layout Principles
-   **Spacing System**: Butler employs a `4px` base unit for its spacing system, creating a consistent and harmonious layout.
    -   Scale: `[0, 4, 8, 12, 16, 20, 24, 32, 40]`
    -   Usage Context:
        -   `4px`: Very tight spacing, often between icons and text.
        -   `8px`: Small gaps, such as between list items or minor elements.
        -   `12px`: Standard padding for buttons and input fields.
        -   `16px`: Padding within cards, spacing between small components.
        -   `20px`: Medium spacing for component separation.
        -   `24px`: Significant vertical padding for section breaks, spacing between major components.
        -   `32px`: Larger vertical spacing, often for content blocks.
        -   `40px`: Generous padding for hero sections and major content areas.
-   **Grid & Container**: _Note: container widths and column counts are not extracted from the source. The values below are reasonable defaults inferred from the visible layout density._
    -   Max Width: `1280px`
    -   Columns: `12`
    -   Gutter: `24px`
    -   Section Padding: `40px` horizontal, `64px` vertical (inferred from screenshot).
-   **Whitespace Philosophy**: The design emphasizes ample whitespace, particularly generous vertical padding between sections and content blocks. This creates a sense of calm and clarity, allowing content to breathe and preventing visual clutter. Background color changes (`#ffffff` to `#faf8f4` or `#182130`) are frequently used in conjunction with large vertical spacing to clearly delineate content areas.
-   **Border Radius Scale**:
    -   `sm`: `4px` — Used for input fields and small interactive elements.
    -   `md`: `9px` — Applied to cards and medium-sized containers.
    -   `lg`: `10px` — Used for larger content blocks and some interactive elements.
    -   `xl`: `14px` — Applied to interactive tags and more prominent rounded elements.
    -   `full`: `50%` — Utilized for pill-shaped buttons and circular elements.

## 6. Depth & Elevation
Butler uses a subtle elevation system, primarily relying on shadows to indicate interactive elements and hierarchy, with specific z-index values for overlays.

-   **Base (z-0)**: No specific shadow — Default content flow on the page.
-   **Card (z-1)**: `rgba(0, 0, 0, 0.08) 0px 2px 8px 0px` — Standard card elements and static content blocks.
-   **Interactive (z-2)**: `rgba(0, 0, 0, 0.08) 0px 2px 8px 0px` — Images and visual assets within cards, indicating potential interaction.
-   **Floating (z-5)**: `rgba(0, 0, 0, 0.08) 0px 2px 8px 0px` — Elements positioned absolutely at the bottom of sections.
-   **Overlay (z-10)**: `rgba(0, 0, 0, 0.1) 0px 4px 12px, rgba(0, 0, 0, 0.2) 0px 0px 0px 2px` — Toasts, dropdowns, and other temporary UI elements that appear above main content.

**Shadow Philosophy**: Shadows are used sparingly and subtly to provide a sense of depth and hierarchy. The primary `card` shadow is soft and diffused, giving elements a slight lift. On hover, interactive cards gain a more pronounced `card-hover` shadow (`rgba(26, 31, 20, 0.09) 0px 18px 32px`), visually indicating their interactive nature. Overlays use a stronger `toast-focus` shadow to clearly separate them from the underlying content.

## 7. Do's and Don'ts

### Do's
-   **Do** use `text-primary` (`#1a1a14`) for body text on `background` (`#ffffff`) or `surface-tint` (`#faf8f4`); this pair achieves a 16.47 contrast ratio, passing AAA.
-   **Do** apply `radius.full` (`50%`) to all primary and secondary buttons for a consistent pill-shaped aesthetic.
-   **Do** ensure interactive cards, like those in the "How It Works" section, use `transform: translateY(-3px)` and `elevation.card-hover` on hover.
-   **Do** use `spacing.scale[24]` (`24px`) for vertical separation between major content blocks to maintain visual clarity.
-   **Do** set headings in `Sora` `400` weight with `1.2` line-height for a clean, modern presentation.
-   **Do** use `accent-green` (`#3d6b4f`) for standard links within body text, providing a 5.8 contrast ratio on `surface-tint` (`#faf8f4`), passing AA.
-   **Do** ensure all text input fields display a `focus-ring` (`#a9c39b`) outline with a `2px` width and `-2px` offset when focused.
-   **Do** maintain `Source Sans 3` `16px` `400` with `1.5` line-height for all standard paragraph text.
-   **Do** use `surface-dark` (`#182130`) for background elements in the "Portfolio Intelligence" section, paired with `text-inverse` (`#f7f4e9`).

### Don'ts
-   **Don't** use `text-secondary` (`#536348`) on `surface-tint` (`#faf8f4`) for critical information; while 5.84 ratio passes AA, it's not ideal for long-form content.
-   **Don't** introduce custom spacing values; adhere strictly to the `spacing.scale` `[0, 4, 8, 12, 16, 20, 24, 32, 40]` to maintain consistency.
-   **Don't** use `text-primary` (`#1a1a14`) as a background color for `primary` (`#c17f59`) buttons; use `text-inverse` (`#f7f4e9`) for button text.
-   **Don't** apply `elevation.card-hover` to static elements; reserve it exclusively for interactive `card-standard` or `card-dark` components.
-   **Don't** use `Source Sans 3` for display-level typography; `Sora` is designated for `64px` headlines.
-   **Don't** use `border-light` (`#d0d4ce`) on `surface-dark` (`#182130`); use `border-dark` (`#303b47`) for elements on dark backgrounds.
-   **Don't** use `opacity: 1` for `button-primary:disabled`; ensure it remains at `0.5` to clearly indicate non-interactivity.
-   **Don't** use `text-decoration: underline` for `link-secondary` in its base state; it should only appear on hover.

## 8. Responsive Behavior
-   **Measured Breakpoints**:
    -   **Mobile Small** (~359px): Typography scales down, most multi-column layouts collapse to single column.
    -   **Mobile Large** (~600px): Navigation elements may begin to stack or transition to a hamburger menu.
    -   **Tablet** (~767px): Cards may transition from two to one column; padding adjusts.
    -   **Desktop** (~1024px): Full desktop layout with multi-column grids and expanded navigation.
-   **Touch Targets**:
    -   Interactive elements like buttons should maintain a minimum touch target size of `44px` by `44px` (inferred from screenshot).
    -   Ensure a minimum of `8px` `spacing.scale[2]` between adjacent touch targets.
-   **Collapsing Strategy**:
    -   Navigation: Top navigation links (`nav-link`) collapse into a hamburger menu on `max-width: 1023px`.
    -   Cards: Multi-column card layouts, such as those in the "How It Works" section, stack vertically on `max-width: 767px`.
    -   Typography: Display and heading sizes scale down proportionally on `max-width: 767px` to fit smaller viewports.
    -   Padding: Horizontal section padding reduces from `40px` to `24px` on `max-width: 767px` for better content utilization.
    -   Forms: Input fields and labels maintain their vertical stacking and adjust to full width on `max-width: 767px`.
    -   Spacing: Vertical spacing between sections may decrease by `16px` on `max-width: 767px` to optimize screen real estate.

## 9. Agent Prompt Guide
-   **Quick Color Reference**
    -   `primary`: `#c17f59`
    -   `background`: `#ffffff`
    -   `text-primary`: `#1a1a14`
    -   `text-secondary`: `#536348`
    -   `text-muted`: `#5a534d`
    -   `text-inverse`: `#f7f4e9`
    -   `surface-tint`: `#faf8f4`
    -   `surface-dark`: `#182130`
    -   `surface-dark-alt`: `#1a1f36`
    -   `accent-green`: `#3d6b4f`
    -   `accent-light-green`: `#6b8f5e`
    -   `accent-lighter-green`: `#8ba975`
    -   `border-light`: `#d0d4ce`
    -   `border-dark`: `#303b47`
    -   `border-accent-green`: `#92ab7d`
    -   `focus-ring`: `#a9c39b`
    -   `hover-tint`: `rgba(189, 208, 177, 0.07)`
    -   `dark-text-light`: `#bdc5d3`
    -   `dark-text-lighter`: `#c7d1df`
    -   `dark-text-button`: `#e2e6e9`
-   **Iteration Guide**:
    1.  Always use `primary` (`#c17f59`) for main CTAs and `text-primary` (`#1a1a14`) for secondary button backgrounds.
    2.  Ensure `display` typography is `Sora` `64px` `700` with `1.1` line-height.
    3.  Apply `spacing.scale` values `[0, 4, 8, 12, 16, 20, 24, 32, 40]` consistently for all layout and component spacing.
    4.  All buttons must have `radius.full` (`50%`) and a minimum height of `44px` (inferred).
    5.  `card-standard` components always use `surface-tint` (`#faf8f4`) with `radius.lg` (`10px`).
    6.  Input fields must show `focus-ring` (`#a9c39b`) on `:focus` and `opacity: 0.5` on `:disabled`.
    7.  Navigation links (`nav-link`) should transition `color` to `primary` (`#c17f59`) on `:hover` and for the `.active` state.
    8.  `elevation.card` (`rgba(0, 0, 0, 0.08) 0px 2px 8px 0px`) is the default shadow for cards; `elevation.card-hover` for interactive hover states.
    9.  Mobile layouts (`max-width: 767px`) should prioritize vertical stacking and reduced typography sizes.
    10. Ensure `text-primary` (`#1a1a14`) on `surface-tint` (`#faf8f4`) always passes AAA contrast (16.47:1).
    11. All interactive elements must have a `transition` property with `duration-fast` (`0.15s`) and `easing-standard` (`cubic-bezier(0.4, 0, 0.6, 1)`).
    12. Use `text-inverse` (`#f7f4e9`) for all text on `surface-dark` (`#182130`) backgrounds.