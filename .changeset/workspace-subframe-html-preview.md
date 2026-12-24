---
"@open-codesign/desktop": patch
---

Allow workspace-local `.html`/`.htm` child `<iframe>` embeds during interactive headless preview and `done()` verification while continuing to block main-frame navigation, external URLs, symlinks outside the workspace, non-HTML files, and cross-design `workspace://` subframe escapes.
