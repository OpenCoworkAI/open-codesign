---
'@open-codesign/providers': patch
'@open-codesign/core': patch
---

Enable DeepSeek reasoning detection (`deepseek-r*`, `deepseek-reasoner`, `deepseek-v3.1+`, `deepseek-v4*`, including `:tag`/`:free` suffixes) and gateway-scoped DeepSeek wire compatibility on `deepseek.com` and OpenCode Go (`/go`) endpoints—plus OpenCode Zen catalog alignment and `reasoning` → `reasoning_content` replay normalization for custom provider IDs—without overriding other OpenAI-compatible gateways.
