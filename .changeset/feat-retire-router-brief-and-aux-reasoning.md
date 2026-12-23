---
"@open-codesign/core": minor
"@open-codesign/providers": minor
"@open-codesign/shared": minor
"@open-codesign/i18n": minor
"@open-codesign/desktop": minor
---

Retire per-turn `routeRunPreferences` and `DesignSessionBriefV1` auxiliary LLM calls, converge session memory on workspace `MEMORY.md` + global `user.md` + host-computed `Design Context Pack`, preserve static tool schemas across explicit refusal turns, and route remaining auxiliary calls (`MEMORY.md`, `user.md`, `generateTitle`) through provider- and transport-aware lightweight reasoning with bounded title retry and usage observability.
