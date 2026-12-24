---
"@open-codesign/core": patch
"@open-codesign/providers": patch
"@open-codesign/shared": patch
---

Add a per-stream idle watchdog for cloud SSE streams that preserves partial usage, respects local/disabled timeouts and nativeSearch lifecycles, settles promptly on parent abort, and classifies read timeouts as `network_timeout`.
