---
"@open-codesign/core": patch
"@open-codesign/providers": patch
"@open-codesign/shared": patch
"@open-codesign/exporters": patch
"@open-codesign/runtime": patch
"@open-codesign/desktop": patch
---

Fix 26 independently audited bugs (1 High + 25 Medium) across core, providers, shared, exporters, runtime, and desktop:

- **Core & Providers**: Preserve pi-ai catalog `compat.forceAdaptiveThinking`, `supportsTemperature`, and sparse `thinkingLevelMap` for Claude 4.6/4.7/4.8 (#2); handle blank `input_json_delta` and continuation retry `start` events in Anthropic native search (#12, #33); align `openai-chat` reasoning inference with explicit direct-host exceptions (#13); replace naive JSX scanning in `done` with a JSX-aware lexer (#14); stop agent loops cleanly via `shouldStopAfterTurn` + `clearAllQueues` without synthetic blank errors or duplicate `turn_end` (#35).
- **Shared & Exporters**: Fix standards-aware HTML entity decoding and protect code/link/table blocks in Markdown export (#8, #28); reserve `index.html`/`README.md`/`manifest.json` case-insensitively and disambiguate colliding ZIP assets (#11); guard Chrome cleanup and temp profile removal across exporters (#27); snapshot `<canvas>` charts before slide-deck DOM cloning even without motion stages (#29); clamp `< 1pt` scaled native PPTX font sizes with warnings and normalize base64 whitespace (#30).
- **Runtime & Inspector**: Authorize direct editable child chip selection end-to-end (#15); retain connected elements hidden by an active `display: none` preview draft (#20); key sidebar text preview drafts with `sourceEditFieldKey` (#21); support signed negative numeric pixel JSX styles (#45); keep unnamed `<MotionStage>` IDs deterministic across hot swaps (#48); preserve paused `<MotionStage>` state across Tweak compatibility replays (#51).
- **Desktop UI & Main Process**: Key `ModelSwitcher` discovery/cache by provider+endpoint and discard late responses (#17); attach `ChatMessageList` scroll listeners reliably across empty-to-streaming transitions (#18); scope `inputFiles` and `referenceUrl` per design while preserving same-design URL continuity (#19); guard cold/warm snapshot hydration with source and tab revisions (#39); exclude hidden design-system editors on delete and evict deleted caches (#41); read attachments from opened file handles to EOF+1 instead of trusting stale sizes (#23); skip external/data schemes before safe URI decoding in design-system asset collection (#24); route user-clicked public Markdown links in assistant replies through validated `openExternal` (#38).
