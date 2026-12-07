---
schemaVersion: 1
name: motion-video
description: >
  Authors deterministic frame-driven motion videos and animated reels in App.jsx
  that play smoothly in the preview timeline and export as self-contained
  playable HTML. Use when the user asks for a promo video, product launch reel,
  kinetic typography clip, animated social card, or code-to-video motion piece.
aliases:
  - code-to-video
  - video-reel
  - motion-graphics
trigger:
  providers: ['*']
  scope: system
disable_model_invocation: false
user_invocable: true
---

## Frame-Driven Code-to-Video Rules

### 1. Determinism First (Never Use Wall-Clock Timers)
Every visual property in a video artifact MUST be a pure function of the current `frame`.
- **Required**: Declare `VIDEO_CONFIG` at module scope and compute motion from `useFrame()`, `useVideoConfig()`, `interpolate()`, `spring()`, `<Sequence>`, and `seededRandom()`.
- **Forbidden**: Do NOT drive story progression with `setInterval`, `setTimeout`, `Date.now()`, `performance.now()`, or `Math.random()`. Wall-clock timers break timeline scrubbing and deterministic frame capture.

### 2. Host-Provided Video Primitives (No Imports Needed)
When `VIDEO_CONFIG` or `useFrame` appears in `App.jsx`, the Open CoDesign runtime automatically injects these globals alongside `React` and `ReactDOM`:

```jsx
const VIDEO_CONFIG = {
  width: 1280,           // 1280x720 (16:9), 1920x1080 (16:9), 720x1280 (9:16), or 1080x1080 (1:1)
  height: 720,
  fps: 30,
  durationInFrames: 360, // e.g. 12s at 30fps
  loop: true,
  scenes: [
    { name: 'Brand Hook', from: 0, durationInFrames: 120 },
    { name: 'Core Metrics', from: 120, durationInFrames: 120 },
    { name: 'Call to Action', from: 240, durationInFrames: 120 },
  ],
};
```

Available globals:
- `useFrame()` — returns the 0-based frame index (automatically offset-relative when called inside `<Sequence from={...}>`).
- `useVideoConfig()` — returns `{ width, height, fps, durationInFrames, totalDurationInFrames, loop, scenes }`.
- `interpolate(frame, inputRange, outputRange, { easing, extrapolateLeft, extrapolateRight })` — defaults to `'clamp'` on both ends so elements never fly off-canvas after a transition finishes.
- `Easing` — `Easing.linear`, `Easing.easeIn`, `Easing.easeOut`, `Easing.easeInOut`, `Easing.cubicIn`, `Easing.cubicOut`, `Easing.cubicInOut`, `Easing.backOut`.
- `spring({ frame, fps, delay, from, to, durationInFrames, config: { damping, stiffness, mass, overshootClamping } })` — deterministic damped spring.
- `<Sequence from={startFrame} durationInFrames={len} name="Scene Name">` — mounts children only within `[from, from + durationInFrames)` and shifts `useFrame()` inside to start at `0`.
- `seededRandom(seed)` — repeatable `[0, 1)` number for particles, stars, or bars without frame-to-frame flicker.

### 3. Pacing, Readability, and Safe Margins
- **Hold time**: Headlines need at least `60` frames (2s @ 30fps) of settled legibility after entrance; multi-card metrics or code snippets need `90–120` frames (3–4s).
- **Stagger discipline**: Offset sibling cards or lines by `6–10` frames using `spring({ frame, fps, delay: index * 8 })`.
- **Clean exits**: Fade or translate outgoing elements over the last `14–20` frames of a `<Sequence>` (`interpolate(frame, [durationInFrames - 16, durationInFrames], [1, 0])`) so scene cuts feel intentional rather than abrupt.
- **Safe area**: Keep essential text inside an `8%` inset from all four canvas edges so nothing clips on 16:9 or 9:16 playback stages.

### 4. Tweaks Integration & Brand Fidelity
- Expose editable copy and palette tokens (`accent`, `background`, `headline`, `subcopy`, `ctaLabel`) via `TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{...}/*EDITMODE-END*/` and read them inside components so live tweaks update the paused or playing frame without resetting playback.
- Inherit typography and colors from workspace `DESIGN.md` when present instead of inventing arbitrary palettes.
