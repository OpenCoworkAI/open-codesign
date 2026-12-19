---
"@open-codesign/desktop": minor
---

Add a single-instance headless system Chrome reuse pool (`headless-browser-pool.ts`) shared by the `preview` and `done` runtime verifiers, lending an isolated `BrowserContext` per call with single-flight launch, idle eviction, max-use rotation, abort isolation, crash/stall recovery, and graceful shutdown on app exit.
