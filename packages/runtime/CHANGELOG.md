# @open-codesign/runtime

## 0.4.0

### Minor Changes

- 5ff6f5c: Add deterministic frame-driven Code-to-Video runtime primitives, preview transport bar with automatic video aspect-ratio fitting, built-in motion-video skill and JSX video scaffolds, and self-contained playable HTML export.
- 8895609: Add frame-anchored inline comments with video timeline prompt enrichment, dynamic frame/scene pin filtering, one-click jump-to-frame from comments and timeline markers, frame-step transport controls, keyboard shortcuts, single-scene looping, and workspace file-tab transport integration.
- 7a7d7b2: Upgrade the design-system specimen board generator to a 4-archetype Show-don't-tell full-token engine, add offline `disableRemoteFonts` + `boardProbe` validation with non-blocking warnings, add `design-system-board.md` skill guidance, and support custom `sampleMode` detection with fingerprint-verified `resetSample` and AI board refinement.
- a8c61d9: Extend the preview overlay Shadow DOM token HUD to comment mode and surface `DESIGN.md` token key badges in `CommentBubble` and `CommentsPanel` via `extractDesignSystemHint` while keeping the underlying selection comment payload unchanged.
- dcc1799: Complete autonomous dynamic design support across phases 2–5:
  - Per-stage frame-anchored comments with stage/frame HUD badges coexisting with DESIGN.md badges, single-shot comment navigation, bridge parent trust checks, and frame preservation across Source-Edit hot-swaps and reloads.
  - Autonomous motion decision skill (`motion-design.md`), static decline guidance, curated motion poster & landing hero scaffolds, copyable `motion-primitives.jsx`, and AST Artifact Map indexing for `VIDEO_CONFIG` and `<MotionStage>`.
  - Automatic `posterFrame` settling in headless `preview` and PNG/PDF/PPTX exporters (without hiding standalone artwork wrappers), plus opt-in vision-gated 4-frame horizontal JPEG filmstrip sampling (`motionSample: true`).
  - Deep deterministic editing with EDITMODE JSON integrity verification, literal-only `<MotionStage>` and `<Sequence>` timing operations in Source-Edit & ElementInspector, and an opt-in zero-dependency MIT GIF89a encoder for localized `<MotionStage>` embedding in native PPTX exports (`embedMotionAsGif: true`).
- dcc1799: Add localized embedded `<MotionStage>` components with multi-stage runtime registry, scoped Web Animations sync, poster-frame seeking, native-layout standalone HTML export, and multi-stage VideoTransportBar switching.

### Patch Changes

- 053e6bc: Fix 26 independently audited bugs (1 High + 25 Medium) across core, providers, shared, exporters, runtime, and desktop:

  - **Core & Providers**: Preserve pi-ai catalog `compat.forceAdaptiveThinking`, `supportsTemperature`, and sparse `thinkingLevelMap` for Claude 4.6/4.7/4.8 (#2); handle blank `input_json_delta` and continuation retry `start` events in Anthropic native search (#12, #33); align `openai-chat` reasoning inference with explicit direct-host exceptions (#13); replace naive JSX scanning in `done` with a JSX-aware lexer (#14); stop agent loops cleanly via `shouldStopAfterTurn` + `clearAllQueues` without synthetic blank errors or duplicate `turn_end` (#35).
  - **Shared & Exporters**: Fix standards-aware HTML entity decoding and protect code/link/table blocks in Markdown export (#8, #28); reserve `index.html`/`README.md`/`manifest.json` case-insensitively and disambiguate colliding ZIP assets (#11); guard Chrome cleanup and temp profile removal across exporters (#27); snapshot `<canvas>` charts before slide-deck DOM cloning even without motion stages (#29); clamp `< 1pt` scaled native PPTX font sizes with warnings and normalize base64 whitespace (#30).
  - **Runtime & Inspector**: Authorize direct editable child chip selection end-to-end (#15); retain connected elements hidden by an active `display: none` preview draft (#20); key sidebar text preview drafts with `sourceEditFieldKey` (#21); support signed negative numeric pixel JSX styles (#45); keep unnamed `<MotionStage>` IDs deterministic across hot swaps (#48); preserve paused `<MotionStage>` state across Tweak compatibility replays (#51).
  - **Desktop UI & Main Process**: Key `ModelSwitcher` discovery/cache by provider+endpoint and discard late responses (#17); attach `ChatMessageList` scroll listeners reliably across empty-to-streaming transitions (#18); scope `inputFiles` and `referenceUrl` per design while preserving same-design URL continuity (#19); guard cold/warm snapshot hydration with source and tab revisions (#39); exclude hidden design-system editors on delete and evict deleted caches (#41); read attachments from opened file handles to EOF+1 instead of trusting stale sizes (#23); skip external/data schemes before safe URI decoding in design-system asset collection (#24); route user-clicked public Markdown links in assistant replies through validated `openExternal` (#38).

- e4ca2f8: Render script-driven HTML Hub thumbnails with a strict thumbnail CSP, first-frame freeze shim, safe WebAudio/media mocking, overlay opt-out, and srcdoc subframe navigation protection.
- Updated dependencies [8895609]
- Updated dependencies [8c9d5f4]
- Updated dependencies [7a7d7b2]
- Updated dependencies [799778e]
- Updated dependencies [a8c61d9]
- Updated dependencies [c4b80d9]
- Updated dependencies [dcc1799]
- Updated dependencies [0f22df7]
- Updated dependencies [98ec9c9]
- Updated dependencies [654bcf8]
- Updated dependencies [053e6bc]
- Updated dependencies [cdfb242]
- Updated dependencies [37dfdd4]
  - @open-codesign/shared@0.5.0

## 0.3.0

### Minor Changes

- Add deterministic element-level visual editing across JSX/TSX and HTML previews: style/attribute/class/structure and static `.map()` item edits, Shadow DOM selection & box-model HUD, canvas floating toolbar, double-click inline text editing, zero-flicker hot-swap refresh, per-file Undo/Redo history, `DESIGN.md` palette sync, and structured AST context for Ask AI.

### Patch Changes

- 325d2b9: Unify deterministic source editing and page tweaks into a collapsible fixed right Inspector rail with live preview drafts, shared palette linkage, and atomic batch apply.
- Updated dependencies [ceb2274]
- Updated dependencies
- Updated dependencies [325d2b9]
- Updated dependencies [014d409]
- Updated dependencies [c5a2063]
- Updated dependencies [900b023]
- Updated dependencies [363e630]
  - @open-codesign/shared@0.4.0

## 0.2.0

### Minor Changes

- 3b03e7a: Add deterministic, local source-definition editing for supported workspace JSX/TSX previews. Select a native element in the Files tab and save an existing static text, allowlisted attribute, or inline-style literal without an LLM call. Keep comments and tweaks separate, and explicitly refuse unsupported or ambiguous targets.

  Bind edits to exact source hashes and preview revisions, validate and reparse a single AST-derived patch in the main process, preserve JSX/TSX BOM bytes, and stage atomic single-file writes with conflict checks. Surface saved-but-refresh-failed warnings without rolling back later external changes. Add preview-only provenance, typed IPC contracts, localized editing controls, and focused safety and lifecycle tests; do not add undo/version UI or session history state.

- 03dea98: Switch multi-page prototypes inside one preview document. Matching `id` and `data-oc-screen` values identify each screen, `#id` links select one screen, and shared chrome stays visible. Inactive screens use the `hidden` attribute so their own layout remains intact.

### Patch Changes

- 5f6036b: Replace regex-based webpage stripping with lazy HTML5 text extraction using parse5, preserving untrusted-text semantics without executing scripts or loading page resources. Replace the preview EDITMODE wildcard expression with a forward-only scan to avoid polynomial work on repeated unmatched markers. Add malformed HTML, deep nesting, and adversarial marker regression coverage.
- 4cf3393: Add a local design system library with built-in previews, personal forks, DESIGN.md imports, session-backed editing and optional system selection when creating designs. Preserve independent workspace copies and connect component annotations to canonical design rules.

  Present system details as a full content view with sidebar actions, a fitted interactive overview and an expandable specification reader. Resolve built-ins from the current app bundle so legacy user-owned references cannot disable shipped systems.

  Initialize the optional library only when handling a request, so unavailable bundled references do not prevent the desktop application from starting.

- 787a8e4: Improve deterministic text editing for generated JSX/TSX: edit independent mixed-child segments, shared local component literals, and lexically traced const/object/static-array string definitions. Display exact source origins and shared-definition scope, bind individual preview fields, and refuse unresolved instance data rather than guessing. Preserve hash conflicts, path safety, and atomic span writes without a model call.

  Unify editing into preview selection and one field panel, removing the separate source picker. Support static segments beside dynamic content, disabled control selection, explicit containing-element navigation, and fresh field validation before saving. Retired source-mode IPC requests are explicitly rejected rather than acting as a bypass. Localize editability reasons, source-definition explanations and inspect/save/refresh messages for Chinese and English interfaces, keeping backend reason codes in collapsed diagnostics.

  Bind resolved HTML-to-JSX previews to the requested file/design/workspace and refresh sources outside the expanded file tree. Add data-driven browser persistence, shared-reference, mutation/escape, mixed-text, ambiguous-mapping and source-conflict regressions.

- Updated dependencies [c3d2ff3]
- Updated dependencies [029128d]
- Updated dependencies [0d3d63e]
- Updated dependencies [a63feb5]
- Updated dependencies [761b3b8]
- Updated dependencies [3b03e7a]
- Updated dependencies [e24d1f1]
- Updated dependencies [24815f3]
- Updated dependencies [6799d55]
- Updated dependencies [c9757a0]
- Updated dependencies [9574745]
- Updated dependencies [e331e69]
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

## 0.1.7

### Patch Changes

- 7e8f7ff: Use system-ui instead of an implicitly downloaded DM Sans font for JSX previews and standalone exports. Request only supported Google Fonts families explicitly referenced by artifact source, with no font-service requests or preconnects for system-font designs. Explicit Fraunces, DM Serif Display, DM Sans and JetBrains Mono choices retain their existing styles.
- a8de894: Add window-local fullscreen preview for runnable JSX and HTML. Hide navigation panels without remounting the artifact, preserve form and navigation state, restore panels on exit, and forward unconsumed sandbox Escape events through the trusted preview bridge.
- 971918b: Allow interactive preview forms to run client-side submit handlers while blocking native form navigation with browser-enforced CSP. Keep standalone exports and connected development-server policies unchanged.
- a3a08e6: Keep canvas comments tied to the host-resolved preview source file, including dedicated file tabs and persisted session comments. Edit prompts now use pi's read/edit tools and describe DOM targets as evidence rather than exact source-code locations; imported components still require source inspection.

  Correct duplicate/special-character ID selection and nested SVG rectangle tracking, preserve existing outlines, and clear stale selection when the selected layer disappears or the preview changes. Store comment rectangles in unscaled iframe coordinates and reject malformed geometry messages.

- 729e356: Preserve React component identity, hook state, effects, and uncontrolled inputs when applying live tweaks to components that read tokens during rendering. Saved tweaks and filesystem watcher acknowledgements no longer rerun the artifact module on this path.

  Artifacts that capture token values at module scope, render static root JSX/fragments/arrays, or use memoized components or memoization hooks (`useMemo` / `useCallback`) retain the previous module-replay behavior so their controls still update. Memoization hooks are conservatively classified even when a particular hook does not read tokens, because closures may capture values before the hook executes. An informational compatibility notice, localized in all four app languages, explains the resulting state reset once per artifact; it is not a runtime error and does not fail preview validation. Structural source replacements still rebuild the preview.

- 0c1beb0: Keep existing fragment links inside the rendered preview even when a workspace
  base URL is present. Scroll to the target instead of requesting a workspace
  directory as a page, and retain the boundary for missing targets and external
  navigation.
- Updated dependencies [729e356]
- Updated dependencies [f2a9dbb]
- Updated dependencies [d199c75]
- Updated dependencies [a3a08e6]
- Updated dependencies [729e356]
- Updated dependencies [ef5677c]
- Updated dependencies [729e356]
  - @open-codesign/shared@0.2.2

## 0.1.6

### Patch Changes

- Updated dependencies [7a1977d]
- Updated dependencies [6cbb639]
  - @open-codesign/shared@0.3.0

## 0.1.5

### Patch Changes

- 4c66392: Harden HTML, URL, marker, stack-frame, and retry parsing paths flagged by CodeQL during the v0.2 mainline promotion.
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
