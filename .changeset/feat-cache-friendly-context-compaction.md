---
"@open-codesign/core": minor
---

Replace per-turn sliding-window pruning in `context-prune` with cache-friendly segmented watermark compaction (`compactedPrefixEnd` / `aggressivePrefixEnd` / `extremePrefixEnd`), token-equivalent image accounting with a separate 4 MB raw image wire cap, budget-derived thresholds for small context windows, and shared retry-safe compaction state across `agent.ts` retries.
