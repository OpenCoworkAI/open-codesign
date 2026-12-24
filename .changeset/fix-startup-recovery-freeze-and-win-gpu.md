---
"@open-codesign/desktop": patch
"@open-codesign/i18n": patch
---

Eliminate severe post-startup UI freezes and blocked Workspace sends by adding a stat-validated read cache to `design-store.json` (`snapshots-db.ts`), skipping non-projectable events and soft-deleted designs during startup run-journal recovery (`run-journal.ts`, `run-event-chat.ts`, `generate-events.ts`), disabling `SkiaGraphite` by default on Windows (`windows-gpu-workarounds.ts`), fixing the keyless localhost CPA probe in `ModelsTab`, adding the missing `settings.providers.custom.allowPrivateNetwork` translation across locales, and decoding lazy design-system thumbnails asynchronously.
