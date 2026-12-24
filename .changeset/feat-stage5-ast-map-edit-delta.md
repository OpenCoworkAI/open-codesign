---
"@open-codesign/shared": minor
"@open-codesign/core": minor
"@open-codesign/desktop": minor
---

Add an AST-backed Design Artifact Map to `inspect_workspace` (lazily reusing `@babel/parser`, `parse5`, `inspectEditmodeSpan`, and fenced-code-aware Markdown heading scanning) and a compact neutral workspace-change delta (`open-codesign.agent-baseline.v1`, file hashes + `TWEAK_DEFAULTS` only) promoted on durable completion with a dedicated Tier 2 degradable budget slot.
