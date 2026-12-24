---
"@open-codesign/desktop": patch
"@open-codesign/exporters": patch
---

Fix eight high-severity reliability, security, and export bugs across desktop main process and exporters:

- Prevent workspace rename and files-panel AB-BA lock deadlocks when a second rename queues behind a pending rename.
- Preserve `imageGeneration` settings and custom encrypted API keys across provider/model mutations and external config imports, while stripping custom image keys on onboarding reset.
- Route main-process Node `fetch` (undici) traffic through the configured Settings Proxy URL via `EnvHttpProxyAgent` and coordinate it with per-provider TLS bypass.
- Enforce canonical allowlist and directory checks on `settings:v1:open-folder` and path-traversal/symlink checks on `diagnostics:v1:showItemInFolder`.
- Guard synchronous startup storage initialization so malformed `storage-settings.json` or offline custom drives fall back to defaults with bilingual recovery warnings instead of crashing launch.
- Enforce canonical `realpath` workspace containment on ZIP local asset collection and `DESIGN.md` bundling.
- Fix default HTML prettifier placeholder leaks for minified or adjacent `<style>`, `<script>`, `<pre>`, and `<textarea>` blocks.
- Fix single-active 16:9 slide deck exports so PDF and image-mode PPTX capture all slides and native PPTX preserves Grid/Flex layout on inactive slides.
