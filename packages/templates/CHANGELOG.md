# @open-codesign/templates

## 0.1.11

### Patch Changes

- Updated dependencies [ab72f08]
  - @open-codesign/i18n@0.4.1

## 0.1.10

### Patch Changes

- Updated dependencies [5ff6f5c]
- Updated dependencies [8895609]
- Updated dependencies [8c9d5f4]
- Updated dependencies [7a7d7b2]
- Updated dependencies [799778e]
- Updated dependencies [a8c61d9]
- Updated dependencies [c4b80d9]
- Updated dependencies [dcc1799]
- Updated dependencies [dcc1799]
- Updated dependencies [a777cdc]
- Updated dependencies [0f22df7]
- Updated dependencies [98ec9c9]
- Updated dependencies [654bcf8]
- Updated dependencies [053e6bc]
- Updated dependencies [cdfb242]
- Updated dependencies [37dfdd4]
  - @open-codesign/i18n@0.4.0
  - @open-codesign/shared@0.5.0

## 0.1.9

### Patch Changes

- Updated dependencies [ceb2274]
- Updated dependencies
- Updated dependencies [e3235d4]
- Updated dependencies [325d2b9]
- Updated dependencies [014d409]
- Updated dependencies [c5a2063]
- Updated dependencies [900b023]
- Updated dependencies [363e630]
- Updated dependencies [54e6ace]
  - @open-codesign/shared@0.4.0
  - @open-codesign/i18n@0.3.0

## 0.1.8

### Patch Changes

- Updated dependencies [c3d2ff3]
- Updated dependencies [89fe5cd]
- Updated dependencies [029128d]
- Updated dependencies [0d3d63e]
- Updated dependencies [a63feb5]
- Updated dependencies [761b3b8]
- Updated dependencies [3b03e7a]
- Updated dependencies [e24d1f1]
- Updated dependencies [24815f3]
- Updated dependencies [6799d55]
- Updated dependencies [634c1b7]
- Updated dependencies [c9757a0]
- Updated dependencies [75f1e22]
- Updated dependencies [9574745]
- Updated dependencies [e331e69]
- Updated dependencies [856dba8]
- Updated dependencies [ec7f76d]
- Updated dependencies [b7a0090]
- Updated dependencies [c9757a0]
- Updated dependencies [719d089]
- Updated dependencies [c7b0f23]
- Updated dependencies [143cf96]
- Updated dependencies [4cf3393]
- Updated dependencies [787a8e4]
- Updated dependencies [09f21c3]
- Updated dependencies [5f6036b]
  - @open-codesign/shared@0.3.0
  - @open-codesign/i18n@0.2.3

## 0.1.7

### Patch Changes

- a77bb4a: Add three original local-input demo packs, localized feature tags and inspectable
  file lists to Examples. Seed references lazily into a fresh workspace before
  prefilling the prompt, without overwriting existing files or automatically
  submitting a generation.
- Updated dependencies [a77bb4a]
- Updated dependencies [c8a179f]
- Updated dependencies [729e356]
- Updated dependencies [631143d]
- Updated dependencies [f2a9dbb]
- Updated dependencies [71dbd2f]
- Updated dependencies [a8de894]
- Updated dependencies [d199c75]
- Updated dependencies [a3a08e6]
- Updated dependencies [778ee51]
- Updated dependencies [346282c]
- Updated dependencies [729e356]
- Updated dependencies [ef5677c]
- Updated dependencies [729e356]
  - @open-codesign/i18n@0.2.2
  - @open-codesign/shared@0.2.2

## 0.1.6

### Patch Changes

- Updated dependencies [7a1977d]
- Updated dependencies [8ea4bff]
- Updated dependencies [6cbb639]
- Updated dependencies [bf86fea]
- Updated dependencies [7a1977d]
  - @open-codesign/shared@0.3.0
  - @open-codesign/i18n@0.2.1

## 0.1.5

### Patch Changes

- 76a0043: feat(i18n): add full Spanish (ES) language support

  Added comprehensive Spanish (Neutral Latin American) localization.

  - Translated 889 core i18n keys in `packages/i18n`.
  - Translated dashboard templates and examples catalog in `packages/templates`.
  - Registered 'es' locale in the UI (LanguageToggle and Settings).
  - Updated IPC handlers in `apps/desktop` to support Spanish locale persistence.

- 1a59eeb: feat(templates): expand the hand-curated examples gallery

  Expanded the built-in examples library to 84 hand-written prompts, added zh-CN prompt overrides, covered more scaffolds/skills/brand references, and improved the English and Chinese quick-start prompts.

- 4c66392: refactor: make create prompts manifest-first

  - Replace keyword-routed create prompt composition with deterministic base sections plus resource manifest summaries.
  - Move heavyweight guidance into lazy-loaded skills and remove stale single-shot artifact prompt exports.
  - Remove full skill body injection helpers and demote old tool names in the chat working-card UI.
  - Add artifact composition, chart rendering, and craft polish skill manifests for explicit progressive disclosure.

- Updated dependencies [76a0043]
- Updated dependencies [4cec7ea]
- Updated dependencies [4391788]
- Updated dependencies [4c66392]
- Updated dependencies [3d7b74e]
- Updated dependencies [0a0ff2e]
- Updated dependencies [0a0ff2e]
- Updated dependencies [576e341]
- Updated dependencies [19b2909]
- Updated dependencies [6c3a908]
- Updated dependencies [1a59eeb]
- Updated dependencies [a799cab]
- Updated dependencies [b793a8f]
- Updated dependencies [418e5a8]
- Updated dependencies [022e1b6]
- Updated dependencies [441e7c7]
- Updated dependencies [e622d62]
- Updated dependencies [d815de5]
- Updated dependencies [a5f1cc0]
- Updated dependencies [b2a6d15]
- Updated dependencies [863db3c]
- Updated dependencies [013fd34]
- Updated dependencies [5d22e60]
- Updated dependencies [d3a62fe]
  - @open-codesign/i18n@0.2.0
  - @open-codesign/shared@0.2.0
