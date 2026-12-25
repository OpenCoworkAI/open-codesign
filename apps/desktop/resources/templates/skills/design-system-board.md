---
schemaVersion: 1
name: design-system-board
description: >
  Guides how to design, build, and refine bespoke, principle-driven
  design-system boards (App.jsx) from DESIGN.md. Use whenever creating,
  overhauling, or polishing a design system specimen in the Design System
  Editor.
aliases: [design-board, system-board, specimen-board, style-guide-board]
dependencies: []
validationHints:
  - board layout architecture internalizes DESIGN.md principles without Do/Don't text lists
  - every token in DESIGN.md colors, typography, rounded, spacing, and components carries a fine-grained data-design-system anchor
  - intrinsic content wrapper carries data-design-system-canvas with viewport min-height kept outside
  - zero external network requests, CDN scripts, or remote font links
  - preview() self-check verifies visual craft, >=2 working React interactions, and zero console or asset errors
trigger:
  providers: ['*']
  scope: system
disable_model_invocation: false
user_invocable: true
---

## Purpose

A design-system board (`App.jsx`) is a living, runnable visual specimen of
`DESIGN.md`. It should make someone feel the brand's exact visual grammar
within one second of opening it—not look like a generic documentation page or
a boilerplate 2×2 card grid.

## Core Rule: Show, Don't Tell

Read the entire `DESIGN.md`—both YAML frontmatter and every Markdown prose
section (`Overview`, `Colors`, `Typography`, `Layout`, `Elevation & Depth`,
`Shapes`, `Components`, `Do's & Don'ts`).

Translate those rules directly into the board's own architecture:

- **Surface & polarity**: If `colors.background` is dark, live in dark mode
  with the exact surface steps and hairline borders defined in `DESIGN.md`.
- **Geometry & elevation**: If `rounded` is `0px` or `Elevation & Depth` calls
  for flat surfaces, keep corners razor-sharp and drop shadows absent on inline
  cards. If the system uses layered cards or soft long shadows, reflect that
  elevation deliberately.
- **Typographic character**: Match the exact `fontWeight`, `lineHeight`,
  `letterSpacing`, and display-to-body ratio. Thin 300 display headlines,
  tight negative tracking, or tabular monospaced metadata should be visible at
  a glance.
- **Density & grid**: Reflect whether the system is compact and enterprise-dense
  or spacious and editorial.
- **Never render Do/Don't text lists**: Do not paste prose guidelines or
  "Do / Don't" bullet columns onto the canvas. Obey the rules in the rendered
  UI itself.
- **Never copy a generic 2×2 template**: Choose a composition tailored to this
  design system's personality and above-the-fold 4:3 silhouette (`1280×960`).

## Required Structure

### 1. Iconic Mini UI Slice (Above the Fold)

Include one compact, authentic interactive product slice that proves the
tokens work together in context (for example: a keyboard-driven issue row /
command bar for a dark developer tool, a dense rectilinear data grid with
status rail for an enterprise system, an editorial masthead with clean metrics
for a monochrome system, or a layered checkout/card surface for an expressive
brand).

Provide at least **2 real React state interactions** (such as tab/view
switching, primary action state toggling, filter/search input, or density
toggle). Keep one enabled primary action marked with
`data-design-system-role="primary-button"` and its canonical
`data-design-system="components.<primaryKey>"`.

### 2. Full Token Coverage With Fine-Grained Anchors

Every single token declared in `DESIGN.md` frontmatter must be rendered visibly
and carry an exact `data-design-system="<path>"` attribute so point-and-comment
edits target the right token:

- **Colors (`colors.*`)**: Render every color token—never truncate to 8.
  Group semantically (Surfaces, Text & Borders, Brand & Accents, Semantic
  Status, Extended) and show each hex value plus readable WCAG contrast info.
  Each swatch carries `data-design-system="colors.<key>"`.
- **Typography (`typography.*`)**: Render every typography token (`display`,
  `body`, `mono`, and any custom scale) as a real specimen using its actual
  `fontFamily`, `fontSize`, `fontWeight`, `lineHeight`, and `letterSpacing`,
  tagged with `data-design-system="typography.<key>"`.
- **Radii (`rounded.*`)**: Render every corner-radius token as a visual shape
  tile applying its actual `borderRadius`, tagged with
  `data-design-system="rounded.<key>"`.
- **Spacing (`spacing.*`)**: Render every spacing token as a proportional
  visual scale bar with its dimension label, tagged with
  `data-design-system="spacing.<key>"`.
- **Components (`components.*`)**: Resolve `{token}` references and render real
  interactive/styled component specimens for every component entry, tagged with
  `data-design-system="components.<key>"`.

### 3. Canvas Bounds Contract

Place `data-design-system-canvas` on the intrinsic content wrapper that
encloses all board sections. Keep any viewport-filling `min-height: 100vh`
outside that wrapper so fit-to-canvas measurement expands and shrinks cleanly.
Ensure zero horizontal overflow at `1280px` width.

### 4. Strict Offline & Safety Discipline

- **Zero external network requests**: Never add `<link>` tags to Google Fonts
  or remote CSS, remote `<img>` URLs, or CDN `<script>` tags. Use the
  system-safe font stacks from `DESIGN.md` and inline SVG or CSS geometry.
- **No unsafe dynamic code**: Never use `eval`, `new Function`, or
  `dangerouslySetInnerHTML`. Treat all `DESIGN.md` strings as escaped data.
- **No invented brand values**: Every hex value, font stack, weight, radius,
  and spacing step must come from `DESIGN.md` (or user-provided files).

## Self-Check Workflow

1. Validate `DESIGN.md` frontmatter so there are zero schema errors.
2. Call `preview()` on `App.jsx` at `1280×960` (and test interactive controls
   with `steps` when appropriate).
3. Verify:
   - Zero console errors, zero page errors, zero asset/network errors.
   - Strong visual contrast and zero horizontal overflow.
   - All `DESIGN.md` tokens appear with accurate `data-design-system` anchors.
   - At least two real interactive controls update visible DOM state cleanly.
4. Call `done()` only after `preview()` confirms the board matches `DESIGN.md`.
