---
'@open-codesign/core': patch
---

Allow `str_replace_based_edit_tool` to recover from consecutive exact-edit misses after a fresh valid `view_range` (or first full-file `view`), reset unrecovered miss counts on successful edits, and serialize per-path operations to prevent concurrent edit races.
