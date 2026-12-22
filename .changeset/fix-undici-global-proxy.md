---
'@open-codesign/desktop': patch
---

Route Electron main-process `fetch` requests through the configured HTTP(S) proxy (`Settings → Advanced → HTTP proxy`) via undici's `EnvHttpProxyAgent`, while bypassing loopback/`NO_PROXY` hosts and coordinating cleanly with per-provider TLS bypass.
