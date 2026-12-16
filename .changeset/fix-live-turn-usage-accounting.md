---
'@open-codesign/desktop': patch
---

Report cumulative per-turn token and cost usage on `turn_end` events and persist it in `RunJournal` so the usage budget updates live during generation and retains spent usage if a run is cancelled or fails.
