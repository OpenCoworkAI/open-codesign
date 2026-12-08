---
"@open-codesign/desktop": patch
---

Normalize scheme-less reference URLs before validation, so `example.com` is treated as `https://example.com` instead of failing with `Invalid url`.
