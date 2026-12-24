---
"@open-codesign/desktop": patch
---

Use `copyFileSync` instead of `cpSync` in `copyPromptSections()` in `electron.vite.config.ts` to avoid Node 24 Windows path copy errors during desktop builds.
