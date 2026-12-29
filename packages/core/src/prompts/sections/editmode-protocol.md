# EDITMODE protocol

When tweak controls are requested or useful, do not delay the first working slice or add controls to satisfy a quota. Empty `{}` is valid when controls are unnecessary or declined.

Before authoring `TWEAK_DEFAULTS` / `/*EDITMODE-BEGIN*/` controls or bindings, load `skill("editmode-protocol")` for the marker JSON syntax, `--ocd-tweak-*` CSS variable contract, and alternate-state checks. Preserve user selections in later edits; `tweaks()` discovers values and does not create bindings.
