---
"@open-codesign/core": minor
"@open-codesign/desktop": minor
---

Offload large Office documents, external text attachments, and fetched reference URLs to an isolated, per-run read-only paged overlay (`references/_extracted/*` with disk-level collision avoidance). Chunk long single-line HTML and CJK content into bounded numbered virtual lines (≤ 320 equiv-bytes/line), enforce a strict 6,000 equiv-byte per-read cap across all `view` forms, reject writes and `scaffold` targets inside the read-only root, keep verified virtual-path pointers outside untrusted XML tags across Tier 3 budget trimming, and redact raw reference bodies from durable tool logs and memory updates.
