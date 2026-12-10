---
'@open-codesign/providers': patch
'@open-codesign/core': patch
---

Add OpenRouter `HTTP-Referer` and `X-Title` attribution headers across OpenRouter image generation, text completions, agent sessions, and provider validation requests while keeping caller `httpHeaders` precedence and non-OpenRouter providers unchanged.
