---
"@open-codesign/core": patch
"@open-codesign/desktop": patch
---

Harden context management across long design iterations: reset full-file view budgets after context-prune eviction, omit raw base64 image data URLs from text-editor views, carry memory and bounded session context into inline comment revisions while sharing the static system prompt prefix, and throttle routine workspace MEMORY.md background updates.
