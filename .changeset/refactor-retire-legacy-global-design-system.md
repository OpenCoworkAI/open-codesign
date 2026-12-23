---
"@open-codesign/shared": minor
"@open-codesign/core": minor
"@open-codesign/i18n": minor
"@open-codesign/desktop": minor
---

Retire the legacy global `StoredDesignSystem` config field, Sidebar repo-link IPC/UI, and `design-system.ts` scanner in favor of workspace-scoped `DESIGN.md` and the Design Systems library while keeping existing `config.json` files with top-level `designSystem` backward-compatible on load.
