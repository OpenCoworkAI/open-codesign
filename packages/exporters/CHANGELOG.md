# @open-codesign/exporters

## 0.3.1

### Patch Changes

- e36d6c3: Support relative workspace media in the main preview canvas by injecting the `workspace://<designId>/` base href into `PreviewSlot`, add RFC 9110 single-range `206 Partial Content` (`Accept-Ranges: bytes`, `416 Range Not Satisfiable`) responses to the `workspace://` protocol handler for smooth `<video>` looping and seeking, and map `.mp4`, `.webm`, `.mp3`, `.ogg`, `.wav`, and `.avif` MIME types when inlining workspace assets during HTML export.

## 0.3.0

### Minor Changes

- 5ff6f5c: Add deterministic frame-driven Code-to-Video runtime primitives, preview transport bar with automatic video aspect-ratio fitting, built-in motion-video skill and JSX video scaffolds, and self-contained playable HTML export.
- dcc1799: Complete autonomous dynamic design support across phases 2–5:
  - Per-stage frame-anchored comments with stage/frame HUD badges coexisting with DESIGN.md badges, single-shot comment navigation, bridge parent trust checks, and frame preservation across Source-Edit hot-swaps and reloads.
  - Autonomous motion decision skill (`motion-design.md`), static decline guidance, curated motion poster & landing hero scaffolds, copyable `motion-primitives.jsx`, and AST Artifact Map indexing for `VIDEO_CONFIG` and `<MotionStage>`.
  - Automatic `posterFrame` settling in headless `preview` and PNG/PDF/PPTX exporters (without hiding standalone artwork wrappers), plus opt-in vision-gated 4-frame horizontal JPEG filmstrip sampling (`motionSample: true`).
  - Deep deterministic editing with EDITMODE JSON integrity verification, literal-only `<MotionStage>` and `<Sequence>` timing operations in Source-Edit & ElementInspector, and an opt-in zero-dependency MIT GIF89a encoder for localized `<MotionStage>` embedding in native PPTX exports (`embedMotionAsGif: true`).

### Patch Changes

- 053e6bc: Fix 26 independently audited bugs (1 High + 25 Medium) across core, providers, shared, exporters, runtime, and desktop:

  - **Core & Providers**: Preserve pi-ai catalog `compat.forceAdaptiveThinking`, `supportsTemperature`, and sparse `thinkingLevelMap` for Claude 4.6/4.7/4.8 (#2); handle blank `input_json_delta` and continuation retry `start` events in Anthropic native search (#12, #33); align `openai-chat` reasoning inference with explicit direct-host exceptions (#13); replace naive JSX scanning in `done` with a JSX-aware lexer (#14); stop agent loops cleanly via `shouldStopAfterTurn` + `clearAllQueues` without synthetic blank errors or duplicate `turn_end` (#35).
  - **Shared & Exporters**: Fix standards-aware HTML entity decoding and protect code/link/table blocks in Markdown export (#8, #28); reserve `index.html`/`README.md`/`manifest.json` case-insensitively and disambiguate colliding ZIP assets (#11); guard Chrome cleanup and temp profile removal across exporters (#27); snapshot `<canvas>` charts before slide-deck DOM cloning even without motion stages (#29); clamp `< 1pt` scaled native PPTX font sizes with warnings and normalize base64 whitespace (#30).
  - **Runtime & Inspector**: Authorize direct editable child chip selection end-to-end (#15); retain connected elements hidden by an active `display: none` preview draft (#20); key sidebar text preview drafts with `sourceEditFieldKey` (#21); support signed negative numeric pixel JSX styles (#45); keep unnamed `<MotionStage>` IDs deterministic across hot swaps (#48); preserve paused `<MotionStage>` state across Tweak compatibility replays (#51).
  - **Desktop UI & Main Process**: Key `ModelSwitcher` discovery/cache by provider+endpoint and discard late responses (#17); attach `ChatMessageList` scroll listeners reliably across empty-to-streaming transitions (#18); scope `inputFiles` and `referenceUrl` per design while preserving same-design URL continuity (#19); guard cold/warm snapshot hydration with source and tab revisions (#39); exclude hidden design-system editors on delete and evict deleted caches (#41); read attachments from opened file handles to EOF+1 instead of trusting stale sizes (#23); skip external/data schemes before safe URI decoding in design-system asset collection (#24); route user-clicked public Markdown links in assistant replies through validated `openExternal` (#38).

- c23f894: Fix eight high-severity reliability, security, and export bugs across desktop main process and exporters:

  - Prevent workspace rename and files-panel AB-BA lock deadlocks when a second rename queues behind a pending rename.
  - Preserve `imageGeneration` settings and custom encrypted API keys across provider/model mutations and external config imports, while stripping custom image keys on onboarding reset.
  - Route main-process Node `fetch` (undici) traffic through the configured Settings Proxy URL via `EnvHttpProxyAgent` and coordinate it with per-provider TLS bypass.
  - Enforce canonical allowlist and directory checks on `settings:v1:open-folder` and path-traversal/symlink checks on `diagnostics:v1:showItemInFolder`.
  - Guard synchronous startup storage initialization so malformed `storage-settings.json` or offline custom drives fall back to defaults with bilingual recovery warnings instead of crashing launch.
  - Enforce canonical `realpath` workspace containment on ZIP local asset collection and `DESIGN.md` bundling.
  - Fix default HTML prettifier placeholder leaks for minified or adjacent `<style>`, `<script>`, `<pre>`, and `<textarea>` blocks.
  - Fix single-active 16:9 slide deck exports so PDF and image-mode PPTX capture all slides and native PPTX preserves Grid/Flex layout on inactive slides.

- e3bc45c: Preserve network-idle export wait strategies with the updated Puppeteer content-loading API.
- Updated dependencies [5ff6f5c]
- Updated dependencies [8895609]
- Updated dependencies [8c9d5f4]
- Updated dependencies [7a7d7b2]
- Updated dependencies [799778e]
- Updated dependencies [a8c61d9]
- Updated dependencies [c4b80d9]
- Updated dependencies [dcc1799]
- Updated dependencies [dcc1799]
- Updated dependencies [0f22df7]
- Updated dependencies [98ec9c9]
- Updated dependencies [654bcf8]
- Updated dependencies [053e6bc]
- Updated dependencies [cdfb242]
- Updated dependencies [e4ca2f8]
- Updated dependencies [37dfdd4]
  - @open-codesign/runtime@0.4.0
  - @open-codesign/shared@0.5.0

## 0.2.1

### Patch Changes

- Updated dependencies [ceb2274]
- Updated dependencies
- Updated dependencies [325d2b9]
- Updated dependencies [014d409]
- Updated dependencies [c5a2063]
- Updated dependencies [900b023]
- Updated dependencies [363e630]
  - @open-codesign/shared@0.4.0
  - @open-codesign/runtime@0.3.0

## 0.2.0

### Minor Changes

- 634c1b7: Add a beta editable PPTX export that renders HTML/JSX slides into native measured-line text boxes, basic shapes, and independent images while preserving the existing image-first default and legacy text-only library mode. Normalize preview ancestors to design coordinates, support inactive slide containers, resolve actual platform fonts without embedding them, and keep ordinary text editable alongside isolated backgrounds, nonuniform borders, and generated decorations. Multiline text is edited as separate line objects; unsupported compositing, clipping, and complex content can still require warned subtree rasterization.

  Preserve CSS paint order between translucent decoration and positioned `z-index:auto` content so background grids do not cover editable text. Recognize a unique explicitly marked or proportioned poster and export its actual page aspect ratio without the preview stage, while retaining ordinary deck sizing.

  Fit unstructured root/body content into one page with a warning when no slide containers or unique poster artboard are found, and reject explicit custom selectors with no matches. Add descriptive model validation, XML-character sanitation, a persistent PptxGenJS 4.0.1 XML/package repair patch, and browser plus dev-only XML-parser regression coverage. A private deck and portrait poster were opened, rendered, saved, and reopened in installed Windows PowerPoint with their objects and text retained. Document the Beta compatibility matrix, manual acceptance checklist, and synthetic fallback regressions; macOS PowerPoint and WPS remain unverified. Arbitrary CSS fidelity is not guaranteed, and small clipping/font differences can remain.

- e94c3c1: Preserve rich text and list markers as editable text, regular HTML tables as
  native tables, and marked bar, line, and pie charts as native data charts in
  editable PPTX exports. Keep centered cover images and translated layers
  independently editable, map rectangular inset-clipped images to native picture
  cropping, and report local fallbacks for unsupported table
  decoration and chart restyling. Add package structure and multi-page quality
  regressions plus a reproducible PowerPoint/WPS acceptance checklist.
- 5f6036b: Add opt-in Tavily web search and bounded public-page reading through native agent tools. Persist workspace sources, evidence and stable slide usage, and generate independent Markdown companions in ordinary exports without adding citations to slides by default.

### Patch Changes

- 1d33526: Add a Node CLI for safe diagnostics, read-only workspace inspection and HTML export without
  Electron. Share desktop workspace readers and design classification through core subpaths,
  and prevent HTML asset inlining from following symlinks outside the workspace.
- e94c3c1: Export all pages of decks that mount one slide at a time behind numbered navigation, and keep ordinary table borders editable on each side of a cell. Preserve explicit chart colors, legend visibility, value labels and doughnut holes, retain horizontal category order, and respect suppressed CSS list markers.

  Ask generated slide charts to retain the matching style metadata by default.

- e94c3c1: Keep basic SVG slide charts editable as native shapes, lines, and text instead
  of rasterizing every unmarked SVG. Preserve viewBox scale, label colors, bar
  corners, and threshold lines; warn when chart data series are unavailable.
  Support horizontal native bar chart metadata and request chart data in the
  general slide and research generation guidance.
- e331e69: Add PNG to the Export menu. It renders the active design with the installed Chrome, like PDF export, and saves a full-page screenshot at 2x. Decks that show one slide at a time are expanded so every slide appears in order.
- 15e4cf3: Remove the unused vulnerable image-size dependency from PptxGenJS 4.0.1.
- Updated dependencies [c3d2ff3]
- Updated dependencies [029128d]
- Updated dependencies [0d3d63e]
- Updated dependencies [a63feb5]
- Updated dependencies [761b3b8]
- Updated dependencies [3b03e7a]
- Updated dependencies [5f6036b]
- Updated dependencies [e24d1f1]
- Updated dependencies [24815f3]
- Updated dependencies [6799d55]
- Updated dependencies [c9757a0]
- Updated dependencies [9574745]
- Updated dependencies [e331e69]
- Updated dependencies [03dea98]
- Updated dependencies [856dba8]
- Updated dependencies [ec7f76d]
- Updated dependencies [b7a0090]
- Updated dependencies [c9757a0]
- Updated dependencies [719d089]
- Updated dependencies [143cf96]
- Updated dependencies [4cf3393]
- Updated dependencies [787a8e4]
- Updated dependencies [09f21c3]
- Updated dependencies [5f6036b]
  - @open-codesign/shared@0.3.0
  - @open-codesign/runtime@0.2.0

## 0.1.7

### Patch Changes

- 0db17ee: Avoid injecting a duplicate Tailwind CDN script into exports when another external script follows an existing Tailwind script.
- 726f08e: Resolve literal local asset references before JSX/TSX is encoded into standalone
  HTML. HTML and browser-rendered exports now inline these assets, while ZIP exports
  collect and rebase them without changing the included editable source. Preserve
  CSS URL quoting and safely encode text assets in quoted attributes.
- Updated dependencies [729e356]
- Updated dependencies [f2a9dbb]
- Updated dependencies [7e8f7ff]
- Updated dependencies [a8de894]
- Updated dependencies [d199c75]
- Updated dependencies [971918b]
- Updated dependencies [a3a08e6]
- Updated dependencies [729e356]
- Updated dependencies [729e356]
- Updated dependencies [ef5677c]
- Updated dependencies [729e356]
- Updated dependencies [0c1beb0]
  - @open-codesign/shared@0.2.2
  - @open-codesign/runtime@0.1.7

## 0.1.6

### Patch Changes

- Updated dependencies [7a1977d]
- Updated dependencies [6cbb639]
  - @open-codesign/shared@0.3.0
  - @open-codesign/runtime@0.1.6

## 0.1.5

### Patch Changes

- 0d4c5cf: Clean aborted transport retry history before replaying an agent turn, and keep HTML/ZIP exports offline by default by making Tailwind CDN injection opt-in for saved HTML bundles.
- 4c66392: Harden HTML, URL, marker, stack-frame, and retry parsing paths flagged by CodeQL during the v0.2 mainline promotion.
- 69d09fa: Improve exporter fidelity by resolving workspace-local assets, bundling ZIP resources, preserving Markdown tables, supporting PDF header/footer options, and rendering PPTX slides from Chrome screenshots.
- 80f9fc4: Paginate PPTX image exports with fallback slide selectors when artifacts do not define section slides.
- Updated dependencies [4cec7ea]
- Updated dependencies [4391788]
- Updated dependencies [4c66392]
- Updated dependencies [0a0ff2e]
- Updated dependencies [19b2909]
- Updated dependencies [6c3a908]
- Updated dependencies [418e5a8]
- Updated dependencies [022e1b6]
- Updated dependencies [441e7c7]
- Updated dependencies [e622d62]
- Updated dependencies [d815de5]
- Updated dependencies [a5f1cc0]
- Updated dependencies [b2a6d15]
- Updated dependencies [013fd34]
- Updated dependencies [d3a62fe]
  - @open-codesign/shared@0.2.0
  - @open-codesign/runtime@0.1.5
