---
schemaVersion: 1
name: editmode-protocol
description: >
  Defines TWEAK_DEFAULTS, /*EDITMODE-BEGIN*/ JSON marker syntax, --ocd-tweak-*
  CSS variable bindings, and alternate-state verification rules. Load before
  authoring or revising EDITMODE tweak controls.
aliases: [editmode, tweaks-protocol, tweak-defaults, editmode-controls]
dependencies: []
validationHints:
  - TWEAK_DEFAULTS inside EDITMODE markers is strict flat JSON with camelCase keys
  - every tweak key drives a visible CSS variable or implemented JSX variant
trigger:
  providers: ['*']
  scope: system
disable_model_invocation: false
user_invocable: true
---

# EDITMODE Protocol

When controls are requested or useful, expose a few consequential design
decisions, usually 2–5: brand token, density, type scale, implemented
layout/emphasis, or content visibility. Do not delay the first working slice or
add controls to satisfy a quota. Empty `{}` is valid when controls are
unnecessary or declined.

## Marker Syntax

Declare a flat JSON object near the top of the source:

```js
const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{
  "accentColor": "#28665c",
  "density": 1
}/*EDITMODE-END*/;
```

- Use camelCase keys and `string`, `number`, or `boolean` values only.
- No comments, expressions, trailing commas, arrays, or nested objects inside
  the markers.
- Defaults must match rendered source and current user choices.
- Give options meaningful names and numbers safe ranges. For optional
  `TWEAK_SCHEMA` metadata details, load `skill("craft-polish")`.

## Runtime Bindings

The runtime exposes `--ocd-tweak-<kebab-key>` CSS variables. Bind ordinary
visual values through them, for example
`padding: "calc(var(--ocd-tweak-density) * 1rem)"`.

- Structural choices must select implemented behavior, not inert JSON.
- Apply shared choices across relevant screens.
- `tweaks()` discovers declarations; it does not create bindings or update
  unbound files.

## Verification And Continuity

- Check a representative alternate and restore current defaults before finishing.
- Artifact preview cannot operate the host tweak panel; inspecting source
  variants is not proof of host-panel behavior.
- Preserve user selections in later edits.
- During substantive token changes, explicitly reconcile corresponding
  `DESIGN.md` entries; never assume automatic synchronization.
