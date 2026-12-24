---
schemaVersion: 1
name: motion-design
description: >
  Guides autonomous dynamic designs (posters, landing heroes, product demos,
  decks, social cards) that embed localized frame-driven <MotionStage> viewports
  inside structured layouts. Use instead of motion-video when motion enhances a
  page or poster rather than filling a full-canvas video reel.
aliases:
  - dynamic-design
  - motion-poster
  - embedded-motion
  - motion-stage
trigger:
  providers: ['*']
  scope: system
disable_model_invocation: false
user_invocable: true
---

## Dynamic Design & Motion Intensity Budget

Choose the lowest motion level that serves the brief—never animate everything at once:

| Level | When to Use | Technique |
|---|---|---|
| **L0 Static** | Print/legal specs, dense forms/tables, `DESIGN.md` specimen boards, or explicit user decline | Pure static HTML/JSX, zero animation loops |
| **L1 CSS Micro-Motion** | Editorial pages or dashboards needing subtle hover/reveal polish without a timeline | CSS transitions / restrained `@keyframes` |
| **L2 Localized `<MotionStage>`** | **Default for dynamic designs**: motion posters, launch heroes, animated product demos, interactive diagrams, showcase slides | 1 (max 2) deterministic `<MotionStage>` focal viewports inside a crisp static layout |
| **L3 Full-Canvas Video** | Standalone promo reels, kinetic typography clips, 16:9 / 9:16 social videos | Load `skill("motion-video")` (`VIDEO_CONFIG` + `useFrame()`) |

## Embedded `<MotionStage>` Authoring Contract

1. **Hook Placement Rule (Critical)**: Call `useFrame()`, `useVideoConfig()`, and `<Sequence>` **only inside a child component rendered beneath `<MotionStage>`**—never in the parent component that returns `<MotionStage>`. Calling `useFrame()` outside a `<MotionStage>` activates a root full-canvas timeline and hijacks viewport scaling.
2. **Required Props**: Always set a stable kebab-case `id`, human-readable `name`, `fps` (30), `durationInFrames` (120–240), `loop={true}`, and a visually peak **`posterFrame`** (never `0` if elements fade in from `opacity: 0`).
3. **Pure Deterministic Code Motion**: Drive every animated value from `useFrame()`, `interpolate()`, `spring()`, `Easing`, `<Sequence>`, and `seededRandom()`. Never use `setInterval`, `setTimeout`, `Date.now()`, `performance.now()`, or `Math.random()`. Never use `React.useMemo`, `React.useCallback`, or `React.memo` inside animated subtrees.
4. **No Nesting or Mixing Modes**: Never nest `<MotionStage>` inside another `<MotionStage>`. Do not declare module-level `VIDEO_CONFIG` on a page that uses localized `<MotionStage>`.

```jsx
function HeroVisual() {
  const frame = useFrame();
  const { fps } = useVideoConfig();
  const scale = spring({ frame, fps, from: 0.92, to: 1 });
  return <div style={{ transform: `scale(${scale})` }}>...</div>;
}

function App() {
  return (
    <main>
      <h1>Static Editable Headline</h1>
      <MotionStage id="hero-visual" name="Hero Visual" width={640} height={420} fps={30} durationInFrames={180} posterFrame={90} loop>
        <HeroVisual />
      </MotionStage>
    </main>
  );
}
```

## Editability, Layout & Brand Discipline

- **Static / Animated Layering**: Keep headlines, body copy, dates, prices, and CTA buttons in normal static JSX (or `TWEAK_DEFAULTS`) outside frame-driven `style` props so point-and-edit Source-Edit and Tweaks stay deterministic.
- **Poster Composition**: Give motion posters a strong typographic masthead, clear metadata/footer anchors, and one generous focal `<MotionStage>` canvas—never clutter the frame with generic floating badges.
- **Brand & Specimen Boundary**: Inherit colors and typography from workspace `DESIGN.md` when present. Never add `<MotionStage>` to a `design-system-board` specimen.
- **Self-Check**: Call `preview(path)` before `done(path)` to verify zero console/asset errors and confirm every `<MotionStage>` looks complete and legible at its settled `posterFrame`. On vision-capable models, pass `preview(path, { motionSample: true })` (with optional `motionStageId`) to inspect a 4-frame horizontal JPEG filmstrip across the loop.
