---
'@open-codesign/core': patch
---

Compact oversized tool calls using pi-ai's canonical `toolCall.arguments` field and exclude `toolResult.details` from context byte estimates because providers never receive this local metadata.
