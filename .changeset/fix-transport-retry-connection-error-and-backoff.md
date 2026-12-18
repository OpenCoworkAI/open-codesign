---
"@open-codesign/providers": patch
"@open-codesign/core": patch
---

Retry transient connection failures with bounded backoff that resets after progress. Skip permanent provider errors and stop immediately if generation is cancelled during backoff.
