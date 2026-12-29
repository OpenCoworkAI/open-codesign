# Open CoDesign

**简体中文**: [README.zh-CN.md](./README.zh-CN.md)

> Your prompts. Your model. Your laptop.
>
> An open-source, local-first AI design workbench for interactive prototypes, slide decks, motion videos, and design systems — combining an agentic workspace with deterministic visual editing.

[Website](https://opencoworkai.github.io/open-codesign/) · [Quickstart](#quickstart) · [What's new](#whats-new) · [Changelog](./CHANGELOG.md) · [Releases](https://github.com/OpenCoworkAI/open-codesign/releases) · [Discussions](https://github.com/OpenCoworkAI/open-codesign/discussions) · [Docs](https://opencoworkai.github.io/open-codesign/quickstart) · [Contributing](./CONTRIBUTING.md) · [Security](./SECURITY.md)

**Open-source alternative to:** [Claude Design](https://opencoworkai.github.io/open-codesign/claude-design-alternative) · [v0 by Vercel](https://opencoworkai.github.io/open-codesign/v0-alternative) · [Lovable](https://opencoworkai.github.io/open-codesign/lovable-alternative) · [Bolt.new](https://opencoworkai.github.io/open-codesign/bolt-alternative) · [Figma AI](https://opencoworkai.github.io/open-codesign/figma-ai-alternative)

<p align="center">
  <img src="./website/public/screenshots/product-hero.png" alt="Open CoDesign — prompt on the left, live interactive artifact on the right" width="1000" />
</p>

<p align="center">
  <a href="https://github.com/OpenCoworkAI/open-codesign/releases"><img alt="GitHub release" src="https://img.shields.io/github/v/release/OpenCoworkAI/open-codesign?label=release&color=c96442" /></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-MIT-blue" /></a>
  <a href="https://github.com/OpenCoworkAI/open-codesign/actions"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/OpenCoworkAI/open-codesign/ci.yml?label=CI" /></a>
  <a href="https://github.com/OpenCoworkAI/open-codesign/stargazers"><img alt="Stars" src="https://img.shields.io/github/stars/OpenCoworkAI/open-codesign?style=social" /></a>
  <a href="#community"><img alt="WeChat Group" src="https://img.shields.io/badge/WeChat-Group-07C160?logo=wechat&logoColor=white" /></a>
</p>

<p align="center">
  <a href="https://github.com/OpenCoworkAI/open-codesign/commits/main"><img alt="Last commit" src="https://img.shields.io/github/last-commit/OpenCoworkAI/open-codesign?label=last%20commit&color=40b4a1" /></a>
  <a href="https://github.com/OpenCoworkAI/open-codesign/pulse"><img alt="Commit activity" src="https://img.shields.io/github/commit-activity/m/OpenCoworkAI/open-codesign?label=commits%2Fmonth" /></a>
  <a href="https://github.com/OpenCoworkAI/open-codesign/graphs/contributors"><img alt="Contributors" src="https://img.shields.io/github/contributors/OpenCoworkAI/open-codesign" /></a>
  <a href="https://github.com/OpenCoworkAI/open-codesign/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/OpenCoworkAI/open-codesign/total?label=downloads&color=6c5ce7" /></a>
</p>

<p align="center">
  <sub><code>ai-design</code> · <code>design-workbench</code> · <code>claude-design-alternative</code> · <code>v0-alternative</code> · <code>lovable-alternative</code> · <code>bolt-alternative</code> · <code>figma-alternative</code> · <code>prompt-to-design</code> · <code>code-to-video</code> · <code>design-systems</code> · <code>byok</code> · <code>local-first</code> · <code>multi-model</code> · <code>electron</code></sub>
</p>

---

## What it is

**Open CoDesign is an open-source, local-first AI design workbench** that turns prompts, local files, and design systems into editable prototypes, slide decks, marketing visuals, and frame-driven motion videos — all inside real folders on your laptop.

Unlike cloud-only generators, every design lives in a local workspace (`App.jsx`, HTML/CSS, assets, `DESIGN.md`) backed by a long-running agent loop **and** a deterministic visual editor. Use any model you already pay for — BYOK across 20+ providers (Claude, GPT, Gemini, DeepSeek, Kimi, GLM, Ollama, OpenRouter, or any OpenAI-compatible relay) or sign in with a ChatGPT Plus / Pro / Team subscription for Codex models. One-click import from Claude Code or Codex gets you running in under 90 seconds.

---

## What's new

- **v0.5.0 / v0.5.1** — **Autonomous motion & Design Systems**: frame-driven Code-to-Video runtime & embedded `<MotionStage>`, timeline transport & frame-anchored comments, PPTX motion GIF export · 25 bundled offline brand `DESIGN.md` specimen boards · codebase design-token import (CSS/SCSS/Tailwind/DTCG) · `DESIGN.md` token HUD & comment badges · AST artifact map & cache-friendly context engine
- **v0.4.0** — **Deterministic visual editing**: element-level style, copy, attribute, and structure edits directly on JSX/HTML previews with Shadow DOM HUD, hot-swap refresh, and per-file Undo/Redo · unified Inspector rail · per-provider `thinkingLevelMap` · real generate-contract connection tests
- **v0.3.0** — **Design System Library & editable exports**: reusable local design system library · deterministic local source editing · layout-aware editable PPTX beta & PNG export · Office document (DOCX/PPTX/XLSX) attachment support · Agent-native CLI
- **v0.2.0** — **Agentic Design**: workspace-backed pi sessions · permissioned local tools · `DESIGN.md` design systems · provider diagnostics & security hardening

[Full release history →](https://github.com/OpenCoworkAI/open-codesign/releases) · [Changelog →](./CHANGELOG.md)

---

## Highlights

<table>
  <tr>
    <td width="50%">
      <a href="./website/public/screenshots/inspector-motion-stage.png">
        <img src="./website/public/screenshots/inspector-motion-stage.png" alt="Unified Inspector rail with live page tokens, element editing, and embedded MotionStage" />
      </a>
      <p><b>Visual editing &amp; unified Inspector.</b><br/>Edit text, styles, attributes, and page tokens directly on JSX/HTML previews — with box-model HUD, hot-swap updates, and Undo/Redo, without spending LLM tokens.</p>
    </td>
    <td width="50%">
      <a href="./website/public/screenshots/design-system-specimen.png">
        <img src="./website/public/screenshots/design-system-specimen.png" alt="Bundled Linear DESIGN.md specimen board with live palette sync" />
      </a>
      <p><b>Design System Library &amp; <code>DESIGN.md</code>.</b><br/>Start from 25 bundled offline brand specimen boards, fork them locally, or import tokens straight from your CSS, Tailwind, or DTCG codebase.</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <a href="./website/public/screenshots/motion-video-studio.png">
        <img src="./website/public/screenshots/motion-video-studio.png" alt="Frame-driven Code-to-Video studio with multi-scene timeline transport and playable HTML export" />
      </a>
      <p><b>Autonomous motion &amp; Code-to-Video.</b><br/>Build frame-accurate motion sequences and embedded <code>&lt;MotionStage&gt;</code> demos with scene tabs, single-scene looping, frame-anchored comments, and playable HTML or PPTX GIF export.</p>
    </td>
    <td width="50%">
      <a href="./website/public/screenshots/comment-mode.png">
        <img src="./website/public/screenshots/comment-mode.png" alt="Click any element, drop a pin, and let the model rewrite that region" />
      </a>
      <p><b>Comment, don’t retype.</b><br/>Click any element or video frame, drop a pin, and let the agent revise only that region while keeping the rest of your design intact.</p>
    </td>
  </tr>
</table>

---

## See it generate

From a blank prompt to a finished artifact, the agent plans, writes real workspace files, self-checks in a sandboxed preview, and delivers interactive states out of the box:

![Generate a design from scratch](./website/public/demos/generate-from-scratch.gif)

---

## Why Open CoDesign?

An open-source, desktop-native alternative to Claude Design, v0, Lovable, and Figma AI — built for teams and makers who want full ownership of their models, files, and workflow.

| | **Open CoDesign** | Claude Design | v0 by Vercel | Lovable |
|---|:---:|:---:|:---:|:---:|
| Open source | ✅ MIT | ❌ Closed | ❌ Closed | ❌ Closed |
| Desktop native | ✅ Electron | ❌ Web only | ❌ Web only | ❌ Web only |
| Bring your own key | ✅ Any provider | ❌ Anthropic only | ❌ Vercel only | ⚠️ Limited |
| Local / offline | ✅ Local workspace files | ❌ Cloud | ❌ Cloud | ❌ Cloud |
| Models | ✅ 20+ (Claude, GPT, Gemini, Ollama…) | Claude only | GPT / Claude | Multi-LLM |
| Visual direct editing | ✅ Deterministic JSX/HTML Inspector | ⚠️ Limited | ⚠️ Limited | ⚠️ Limited |
| Motion &amp; video | ✅ Frame-driven runtime + HTML/GIF export | ❌ | ❌ | ❌ |
| Design systems | ✅ `DESIGN.md` + 25 brand boards + codebase import | ⚠️ Limited | ❌ | ❌ |
| Editable export | ✅ HTML, PNG, PDF, PPTX, ZIP, Markdown | ⚠️ Limited | ⚠️ Limited | ⚠️ Limited |
| Price | ✅ Free app, pay only your model provider | 💳 Subscription | 💳 Subscription | 💳 Subscription |

---

## What you get

### Models and providers
- **Unified BYOK provider model** — Anthropic, OpenAI, Google Gemini, DeepSeek, Kimi, GLM, OpenRouter, SiliconFlow, Atlas Cloud, LLMTR, WorldRouter, LiteLLM Gateway, Opper, local Ollama, or any OpenAI-compatible relay (including keyless IP-allowlisted endpoints).
- **One-click import and sign-in** — import existing Claude Code or Codex API-key configs without copy-pasting, or sign in directly with a ChatGPT Plus / Pro / Team subscription for Codex models.
- **Dynamic model catalog & diagnostics** — real provider model lists, custom per-provider `thinkingLevelMap` for reasoning endpoints, and real generation-contract connection tests.

### Design, editing, and systems
- **Real workspace per design** — every design owns a local folder (`App.jsx`, HTML/CSS, assets, `DESIGN.md`, `MEMORY.md`) backed by local pi JSONL sessions, rendered in an isolated sandboxed iframe (vendored React 18 + Babel on-device).
- **80+ built-in examples & 3 asset-backed starter packs** — launch from curated templates or multi-file starter packs (**Daymark**, **Common Ground**, **Trailhead**), supported by **23 on-demand method skills**, **13 JSX design-skill modules**, and **36+ scaffolds**.
- **Rich reference inputs** — drop in images, SVG sketches, CSV data, Markdown briefs, and Office files (**DOCX / PPTX / XLSX**).
- **Deterministic visual editing & unified Inspector** — edit copy, styles, attributes, classes, and structure directly in JSX/HTML previews with Shadow DOM HUD, hot-swap refresh, Undo/Redo, and source-backed page tweaks — no LLM round-trip required. See [SOURCE_EDITING.md](./SOURCE_EDITING.md).
- **Design System Library & codebase token import** — 25 bundled offline brand `DESIGN.md` specimen boards, personal forks, `DESIGN.md` palette sync, and automated token extraction from local CSS/SCSS, Tailwind v3/v4, or DTCG JSON codebases.
- **Autonomous motion & Code-to-Video** — frame-accurate motion scenes and embedded `<MotionStage>` components with multi-scene timeline transport, single-scene looping, and frame-anchored comments.
- **Comment mode & agent steering** — pin element-level or frame-level revisions, queue follow-ups or steer mid-run, cancel anytime without losing prior turns, and opt in to AI image generation (OpenAI, OpenRouter, or signed-in ChatGPT subscription).
- **Decompose to UI Kit** — turn a design or image into a componentized `ui_kits/<slug>/` handoff bundle (`index.html`, `components/*.tsx`, `tokens.css`, `manifest.json`, `README.md`) checked by a 12-question boolean visual parity rubric. See [BENCHMARKS.md](./BENCHMARKS.md).

### Export and packaging
- **Six export formats** — **HTML** (inlined local assets & self-contained playable motion), **PNG**, **PDF** (local Chrome), **PPTX** (image-first default, layout-aware editable native objects/charts Beta, and opt-in motion GIF embedding), **ZIP** (preserves editable source), and **Markdown**.
- **Verifiable GitHub Releases** — DMG (macOS Apple Silicon), setup EXE (Windows x64 / ARM64), and AppImage / deb / rpm (Linux x64), each shipped with `SHA256SUMS.txt` and a CycloneDX SBOM (`*-sbom.cdx.json`).

---

## Quickstart

**Time to first artifact:** about 3 minutes

**Requires:** one API key, ChatGPT subscription sign-in, or local Ollama

**Runs on:** macOS 12+ (Apple Silicon; Intel Mac users can stay on [v0.3.0](https://github.com/OpenCoworkAI/open-codesign/releases/tag/v0.3.0)), Windows 10+, Linux (glibc ≥ 2.31)

### 1. Install

**Package manager** (recommended):

```bash
# macOS (Apple Silicon)
brew install --cask opencoworkai/tap/open-codesign

# Windows — Scoop
scoop bucket add opencoworkai https://github.com/OpenCoworkAI/scoop-bucket
scoop install opencoworkai/open-codesign
```

**Or direct download** from the [latest GitHub Release](https://github.com/OpenCoworkAI/open-codesign/releases/latest):

| Platform | File |
|---|---|
| macOS (Apple Silicon) | `open-codesign-*-arm64.dmg` |
| Windows (x64) | `open-codesign-*-x64-setup.exe` |
| Windows (ARM64) | `open-codesign-*-arm64-setup.exe` |
| Linux (x64, AppImage) | `open-codesign-*-x64.AppImage` |
| Linux (x64, Debian/Ubuntu) | `open-codesign-*-x64.deb` |
| Linux (x64, Fedora/RHEL) | `open-codesign-*-x64.rpm` |

<details>
<summary><b>More package managers</b></summary>

| Manager | Command | Status |
|---|---|---|
| Homebrew Cask (macOS) | `brew install --cask opencoworkai/tap/open-codesign` | 🟢 Live |
| Scoop (Windows) | `scoop bucket add opencoworkai https://github.com/OpenCoworkAI/scoop-bucket && scoop install opencoworkai/open-codesign` | 🟢 Live |
| winget (Windows) | `winget install OpenCoworkAI.OpenCoDesign` | 🟡 PR submitted; waiting for Microsoft review |
| Flathub (Linux) | `flatpak install flathub ai.opencowork.codesign` | ⏸ Deferred; needs signed build + AppStream metadata |
| Snap (Linux) | `snap install --dangerous open-codesign-*.snap` | 🟡 Attached to releases best-effort; Snap Store publish not yet wired |

After each stable tag push, CI syncs SHAs back into `packaging/` and publishes downstream Homebrew updates when `HOMEBREW_TAP_TOKEN` is configured. `winget` and `scoop` manifests in `packaging/` are synced by `packaging/update-shas.sh` for manual submission. See each `packaging/*/README.md` for channel details.
</details>

> **Unsigned installer note:** installers are not notarized or Authenticode-signed yet. On **macOS Sequoia 15+**, right-click → Open no longer bypasses Gatekeeper, and "Open Anyway" in System Settings often fails. Reliable one-liner:
>
> ```sh
> xattr -cr "/Applications/Open CoDesign.app"
> ```
>
> Then double-click normally. (Older 0.1.x builds installed as `/Applications/open-codesign.app`.)
> On **Windows**: SmartScreen → More info → Run anyway.
>
> Want a verified build? Compile from source — see [CONTRIBUTING.md](./CONTRIBUTING.md).

### 2. Add a provider

On first launch, Open CoDesign opens Settings. Pick the path that matches how you already use models:

- **ChatGPT subscription** — sign in with ChatGPT to use Codex models without pasting an API key.
- **API key** — paste Anthropic (`sk-ant-...`), OpenAI (`sk-...`), Google Gemini, DeepSeek, OpenRouter, SiliconFlow, Atlas Cloud, LLMTR, WorldRouter, LiteLLM, or another supported provider key.
- **Local / keyless** — use Ollama or an IP-allowlisted OpenAI-compatible gateway.

Credentials stay in `~/.config/open-codesign/config.toml` (encrypted via OS `safeStorage` when available) and the local ChatGPT OAuth token store. Nothing leaves your machine except requests to the model provider you choose.

### 3. Bring your existing stack

Already using Claude Code or Codex? API-key provider configs import in one click:

![Import from Claude Code or Codex in one click](./website/public/demos/claude-code-import.gif)

### 4. Start designing

Pick from **80+ built-in examples**, load one of the **3 multi-file starter packs**, choose a **Design System** from the 25 bundled brand boards, or type your own prompt. A live, editable artifact appears in seconds.

---

## Built-in design craft

- **Build first, clarify blockers.** The agent makes reversible visual decisions, notes material assumptions, and delivers a working preview immediately — only pausing to ask when essential facts or references are genuinely missing.
- **On-demand method skills.** Instead of bloating every prompt, 23 specialized method skills (composition, app navigation, mobile layouts, motion design, charts, pitch decks, CJK typography, accessibility) load on demand as the task calls for them.
- **`DESIGN.md` as source of truth.** Brand colors, typography, and component rules live as editable workspace files rather than model memory, keeping multi-screen work consistent across turns.

---

<details>
<summary><b>Technical notes &amp; operational boundaries (Linux secure storage, keyless endpoints, queueing, editing, verification)</b></summary>

### Linux secure-storage selection

On Linux desktops Electron does not recognize, an installed Secret Service or KWallet can be missed and Electron may fall back to `basic_text`. Open CoDesign refuses to save new API keys with `basic_text`.

To persist your installed secure backend, create `linux-password-store.json` in the app config folder (normally `${XDG_CONFIG_HOME:-$HOME/.config}/open-codesign`, or the custom folder in Settings → Workspace):

```json
{"schemaVersion": 1, "passwordStore": "gnome-libsecret"}
```

Choose `gnome-libsecret`, `kwallet`, `kwallet5`, or `kwallet6` to match your running secret service, then fully quit and restart. An explicit `--password-store` flag takes precedence; remove the file to restore automatic detection. Changing providers may require re-entering previously encrypted keys. See [Electron's safeStorage documentation](https://www.electronjs.org/docs/latest/api/safe-storage#safestoragegetselectedstoragebackend-linux).

### Keyless custom endpoints &amp; offline fonts

- For a custom endpoint that does not require an API key, select **No API key required**, choose its wire protocol (including **OpenAI Responses**), set its base URL and default model, and leave the key empty. Local/private endpoint probes require explicit network confirmation. Automatic discovery never sends API keys.
- JSX previews and standalone exports default to `system-ui` without downloading remote fonts. Supported Google Fonts (Fraunces, DM Serif Display, DM Sans, JetBrains Mono) load only when explicitly referenced by the artifact.

### Starter packs, prototypes &amp; active-run queueing

- **Starter packs** (**Daymark**, **Common Ground**, **Trailhead**) copy MIT-licensed fictional reference files (briefs, JSON, CSV, SVG sketches, tokens) into a fresh workspace and prefill the composer without auto-submitting or overwriting existing workspaces. Local asset references in preview and export resolve relative to the source file inside the bound workspace.
- **Interactive prototypes**: app requests aim for bounded, connected local prototypes with shared in-memory state, realistic empty/validation states, and working navigation — not production backends or live auth/payments.
- **Queue follow-up &amp; Steer next step**: while generating, **Queue follow-up** (`Enter`) queues a text request for when the run would finish, and **Steer next step** delivers it after the current assistant response and tool batch complete (without interrupting file writes, streaming tokens, permissions, or unanswered questions). Active-run messages are text-only; undelivered items remain recoverable on stop, error, or restart and are never auto-resent. Receipts are stored in the existing local pi session JSONL.

### Source-backed tweaks, concurrency &amp; preview verification

- **Source-backed tweaks** read a flat JSON object between `/*EDITMODE-BEGIN*/` and `/*EDITMODE-END*/` (with optional `TWEAK_SCHEMA`) in the active preview file. Conditional saves compare expected bytes against disk inside an in-process per-canonical-file writer queue shared across file IPC, agent edits, scaffolds, and imports, rejecting stale writes when conflicts occur. External processes are not serialized by this in-process queue. See [SOURCE_EDITING.md](./SOURCE_EDITING.md) for deterministic source-editing rules.
- **Bounded interaction self-checks**: `preview` executes up to 16 declarative steps (actions + assertions combined, 2s/step and 20s total budget) against a fresh document per call; exceeding 16 returns a recoverable validation error so the agent can split into independent short journeys.
- **`DESIGN.md` compatibility**: string-valued component extensions (such as `minHeight` or `borderRadius`) are preserved with non-blocking warnings per the pinned Google `DESIGN.md` consumer rules; malformed token structures and runtime failures still block completion.
- **Exports**: literal local image and CSS URL references in JSX/TSX are statically resolved before export; dynamically computed paths are not collected.

</details>

---

## Star History

<p align="center">
  <a href="https://star-history.com/#OpenCoworkAI/open-codesign&Date">
    <img
      alt="Star History Chart"
      src="https://api.star-history.com/image?repos=OpenCoworkAI/open-codesign&type=Date"
      width="720"
    />
  </a>
</p>

---

## Built on

- Electron + React 19 + Vite 6 + Tailwind v4
- `@earendil-works/pi-ai` and `pi-coding-agent` (`0.79+`, model/provider and agent-loop primitives)
- `electron-builder`

## Reporting issues

Found a bug or have a feature request?

1. **Search** [existing issues](https://github.com/OpenCoworkAI/open-codesign/issues) first.
2. **Generate a diagnostics bundle** — Settings → Diagnostics (API keys and prompts are redacted automatically).
3. **Open a new issue** using our [bug report](https://github.com/OpenCoworkAI/open-codesign/issues/new?template=bug_report.yml) or [feature request](https://github.com/OpenCoworkAI/open-codesign/issues/new?template=feature_request.yml) template.
4. For security vulnerabilities, see [SECURITY.md](./SECURITY.md).

## More from OpenCoworkAI

If you like Open CoDesign, check out our earlier project, [Open Cowork](https://github.com/OpenCoworkAI/open-cowork) — an open-source AI agent desktop app for Windows and macOS with one-click install, multi-model support, sandbox isolation, and built-in skills.

## Community

Open CoDesign first launched on the [LINUX DO](https://linux.do/) community — thanks to everyone there for the early feedback and discussion.

- **[GitHub Discussions](https://github.com/OpenCoworkAI/open-codesign/discussions)** — share your designs in [Show & Tell](https://github.com/OpenCoworkAI/open-codesign/discussions/categories/show-and-tell), ask questions in [Q&A](https://github.com/OpenCoworkAI/open-codesign/discussions/categories/q-a), and propose features in [Ideas](https://github.com/OpenCoworkAI/open-codesign/discussions/categories/ideas).
- **[LINUX DO](https://linux.do/)** — Chinese-speaking discussion, usage tips, and feedback (primary community).
- **GitHub Issues** — [bug reports and reproducible problems](https://github.com/OpenCoworkAI/open-codesign/issues).

### WeChat group

For Chinese-speaking users, we also keep a WeChat group for product updates, usage questions, and community discussion.

<p align="center">
  <img
    src="https://raw.githubusercontent.com/OpenCoworkAI/open-codesign/main/website/public/community/wechat-group.jpg"
    alt="Open CoDesign WeChat group QR code"
    width="260"
  />
</p>

> ⚠️ The WeChat QR code rotates every 7 days and is currently valid until **May 16**.
> If the code has expired, please leave a message in [GitHub Issues](https://github.com/OpenCoworkAI/open-codesign/issues) and we will refresh the image in-repo.

See also the Chinese README: [README.zh-CN.md#社群](./README.zh-CN.md#%E7%A4%BE%E7%BE%A4).

## Contributing

- **Agent-native CLI**: for headless diagnostics, workspace inspection, and HTML export from a source checkout, see [apps/cli/README.md](./apps/cli/README.md) (`pnpm --silent cli --help`).
- **Background UI verification**: to verify Open CoDesign's desktop UI in an isolated offscreen Electron instance without taking over the desktop, use `debug ui` or continuous `debug session` — see [BACKGROUND_DEBUG.md](./apps/desktop/BACKGROUND_DEBUG.md).
- Read [CONTRIBUTING.md](./CONTRIBUTING.md), open an issue before large changes, and run `pnpm lint && pnpm typecheck && pnpm test` before opening a PR.

## License

MIT — fork it, ship it, sell it. Third-party notices remain in [NOTICE](./NOTICE).

## Cite this project

If you reference Open CoDesign in a paper, article, or product comparison, please cite the repository as:

```bibtex
@misc{open_codesign_github,
  author       = {OpenCoworkAI Contributors},
  title        = {Open CoDesign: An Open-Source Desktop AI Design Workbench},
  year         = {2026},
  howpublished = {\url{https://github.com/OpenCoworkAI/open-codesign}},
  note         = {GitHub repository}
}
```

Or use the machine-readable [`CITATION.cff`](./CITATION.cff) at the repo root.
