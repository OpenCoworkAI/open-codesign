---
'@open-codesign/desktop': patch
---

Route Electron main-process `fetch` requests through the configured HTTP(S) proxy via undici's `ProxyAgent` so Settings → Proxy takes effect for LLM provider API calls.
