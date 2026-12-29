# Open CoDesign

**English**: [README.md](./README.md)

> 你的提示词，你的模型，你的电脑。
>
> Open CoDesign 是一个开源、本地优先（Local-first）的 AI 设计工作台——把提示词、本地素材与设计系统变成可交互原型、幻灯片、动效视频与设计规范，并在本地工作区中结合确定性可视化编辑精细打磨。

[官网](https://opencoworkai.github.io/open-codesign/) · [快速开始](#快速开始) · [最近更新](#最近更新) · [更新日志](./CHANGELOG.md) · [最新发版](https://github.com/OpenCoworkAI/open-codesign/releases) · [社区讨论](https://github.com/OpenCoworkAI/open-codesign/discussions) · [文档](https://opencoworkai.github.io/open-codesign/quickstart) · [参与贡献](./CONTRIBUTING.md) · [安全说明](./SECURITY.md)

**开源本地替代方案：** [Claude Design](https://opencoworkai.github.io/open-codesign/claude-design-alternative) · [v0 by Vercel](https://opencoworkai.github.io/open-codesign/v0-alternative) · [Lovable](https://opencoworkai.github.io/open-codesign/lovable-alternative) · [Bolt.new](https://opencoworkai.github.io/open-codesign/bolt-alternative) · [Figma AI](https://opencoworkai.github.io/open-codesign/figma-ai-alternative)

<p align="center">
  <img src="./website/public/screenshots/product-hero.png" alt="Open CoDesign：左边是提示词与对话，右边是实时生成的可交互设计" width="1000" />
</p>

<p align="center">
  <a href="https://github.com/OpenCoworkAI/open-codesign/releases"><img alt="GitHub release" src="https://img.shields.io/github/v/release/OpenCoworkAI/open-codesign?label=release&color=c96442" /></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-MIT-blue" /></a>
  <a href="https://github.com/OpenCoworkAI/open-codesign/actions"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/OpenCoworkAI/open-codesign/ci.yml?label=CI" /></a>
  <a href="https://github.com/OpenCoworkAI/open-codesign/stargazers"><img alt="Stars" src="https://img.shields.io/github/stars/OpenCoworkAI/open-codesign?style=social" /></a>
  <a href="#%E7%A4%BE%E7%BE%A4"><img alt="微信用户群" src="https://img.shields.io/badge/%E5%BE%AE%E4%BF%A1-%E7%94%A8%E6%88%B7%E7%BE%A4-07C160?logo=wechat&logoColor=white" /></a>
</p>

<p align="center">
  <a href="https://github.com/OpenCoworkAI/open-codesign/commits/main"><img alt="最近提交" src="https://img.shields.io/github/last-commit/OpenCoworkAI/open-codesign?label=%E6%9C%80%E8%BF%91%E6%8F%90%E4%BA%A4&color=40b4a1" /></a>
  <a href="https://github.com/OpenCoworkAI/open-codesign/pulse"><img alt="月提交量" src="https://img.shields.io/github/commit-activity/m/OpenCoworkAI/open-codesign?label=%E6%9C%88%E6%8F%90%E4%BA%A4" /></a>
  <a href="https://github.com/OpenCoworkAI/open-codesign/graphs/contributors"><img alt="贡献者" src="https://img.shields.io/github/contributors/OpenCoworkAI/open-codesign?label=%E8%B4%A1%E7%8C%AE%E8%80%85" /></a>
  <a href="https://github.com/OpenCoworkAI/open-codesign/releases"><img alt="下载量" src="https://img.shields.io/github/downloads/OpenCoworkAI/open-codesign/total?label=%E4%B8%8B%E8%BD%BD%E9%87%8F&color=6c5ce7" /></a>
</p>

<p align="center">
  <sub><code>ai-design</code> · <code>design-workbench</code> · <code>claude-design-alternative</code> · <code>v0-alternative</code> · <code>lovable-alternative</code> · <code>bolt-alternative</code> · <code>figma-alternative</code> · <code>prompt-to-design</code> · <code>code-to-video</code> · <code>design-systems</code> · <code>byok</code> · <code>local-first</code> · <code>multi-model</code> · <code>electron</code></sub>
</p>

---

## 它是什么

**Open CoDesign 是一个开源、本地优先的 AI 设计工作台**，可以把自然语言提示词、本地文件和设计系统直接变成可编辑的交互原型、演示文稿、营销视觉和帧驱动动效视频，而且所有源码与资源都保留在你电脑的真实文件夹中。

与纯云端生成器不同，每个设计都对应一个本地工作区（`App.jsx`、HTML/CSS、素材、`DESIGN.md`），同时结合**长周期设计 Agent** 与**确定性可视化编辑器**。支持 BYOK 接入 20+ 主流模型（Claude、GPT、Gemini、DeepSeek、Kimi、GLM、Ollama、OpenRouter 或任意 OpenAI 兼容中转），也支持 ChatGPT Plus / Pro / Team 订阅登录使用 Codex 模型。一键导入 Claude Code 或 Codex 配置，90 秒内即可开跑。

---

## 最近更新

- **v0.5.0 / v0.5.1** — **自主动态设计与设计系统升级**：帧驱动 Code-to-Video 运行时与局部嵌入式 `<MotionStage>`、时间轴控制条与帧级批注、PPTX 动效 GIF 导出 · 内置 25 套离线可交互品牌 `DESIGN.md` 样板 · 代码库 Design Token 导入（CSS/SCSS/Tailwind/DTCG）· `DESIGN.md` Token HUD 与批注徽标 · AST 产物图谱与缓存友好的上下文引擎
- **v0.4.0** — **确定性可视化编辑**：在 JSX/HTML 预览画布上直接进行元素级样式、文案、属性与结构编辑，带 Shadow DOM 盒模型 HUD、无闪烁热替换与单文件 Undo/Redo · 统一右侧 Inspector 面板 · 按 provider 自定义 `thinkingLevelMap` · 基于真实生成契约的连接测试
- **v0.3.0** — **设计系统库与可编辑导出**：可复用的本地 Design System Library · 确定性本地源码编辑 · 布局感知的可编辑原生 PPTX（Beta）与 PNG 导出 · 支持 DOCX/PPTX/XLSX 文档附件 · Agent-native CLI
- **v0.2.0** — **Agentic Design**：带真实工作区的 pi 设计会话 · 带权限确认的本地工具链 · `DESIGN.md` 设计系统 · provider 诊断与安全加固

[查看全部发版记录 →](https://github.com/OpenCoworkAI/open-codesign/releases) · [更新日志 →](./CHANGELOG.md)

---

## 核心亮点

<table>
  <tr>
    <td width="50%">
      <a href="./website/public/screenshots/inspector-motion-stage.png">
        <img src="./website/public/screenshots/inspector-motion-stage.png" alt="统一 Inspector 面板：页面 Token、元素级直改与嵌入式 MotionStage" />
      </a>
      <p><b>确定性可视化编辑 &amp; 统一 Inspector。</b><br/>无需调用模型、不耗 Token，直接在 JSX/HTML 预览中点选修改文字、样式、属性与页面 Token，带盒模型 HUD、热替换和 Undo/Redo。</p>
    </td>
    <td width="50%">
      <a href="./website/public/screenshots/design-system-specimen.png">
        <img src="./website/public/screenshots/design-system-specimen.png" alt="内置 Linear 品牌 DESIGN.md 样板与实时色板同步" />
      </a>
      <p><b>设计系统库 &amp; <code>DESIGN.md</code>。</b><br/>内置 25 套离线品牌设计系统样板，支持一键选用与 Fork，也可以直接扫描本地 CSS / Tailwind / DTCG 代码库提取 Token。</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <a href="./website/public/screenshots/motion-video-studio.png">
        <img src="./website/public/screenshots/motion-video-studio.png" alt="帧驱动 Code-to-Video 工作台：多场景时间轴与可播放 HTML 导出" />
      </a>
      <p><b>自主动态设计 &amp; Code-to-Video。</b><br/>支持帧精确动效与局部 <code>&lt;MotionStage&gt;</code>，提供多场景时间轴、单场景循环、帧级锚定批注，以及独立可播放 HTML 和 PPTX 动效 GIF 导出。</p>
    </td>
    <td width="50%">
      <a href="./website/public/screenshots/comment-mode.png">
        <img src="./website/public/screenshots/comment-mode.png" alt="点击任意元素添加批注，让模型只修改局部区域" />
      </a>
      <p><b>精准批注，不用重写整段提示词。</b><br/>点一下元素或视频帧、落一个批注，让 Agent 只改这一块，其余设计保持原样。</p>
    </td>
  </tr>
</table>

---

## 看它怎么生成

从一条空白提示词开始，Agent 会自己规划、编辑真实工作区文件、在沙箱预览中自检，交付带有完整交互状态的成品：

![从零开始生成设计](./website/public/demos/generate-from-scratch.gif)

---

## 为什么是 Open CoDesign？

作为 Claude Design、v0、Lovable 和 Figma AI 的开源桌面替代方案，它面向希望把模型选择权、源文件和工作流留在自己手里的创作者与团队。

| | **Open CoDesign** | Claude Design | v0 by Vercel | Lovable |
|---|:---:|:---:|:---:|:---:|
| 开源 | ✅ MIT | ❌ 闭源 | ❌ 闭源 | ❌ 闭源 |
| 桌面原生 | ✅ Electron | ❌ 仅 Web | ❌ 仅 Web | ❌ 仅 Web |
| 支持自带 Key | ✅ 任意提供商 | ❌ 仅 Anthropic | ❌ 仅 Vercel | ⚠️ 有限制 |
| 本地 / 离线 | ✅ 本地工作区文件 | ❌ 云端 | ❌ 云端 | ❌ 云端 |
| 模型支持 | ✅ 20+（Claude、GPT、Gemini、Ollama…） | Claude only | GPT / Claude | Multi-LLM |
| 可视化直改 | ✅ 确定性 JSX/HTML Inspector | ⚠️ 有限制 | ⚠️ 有限制 | ⚠️ 有限制 |
| 动效与视频 | ✅ 帧驱动运行时 + HTML/GIF 导出 | ❌ | ❌ | ❌ |
| 设计系统 | ✅ `DESIGN.md` + 25 套品牌样板 + 代码库导入 | ⚠️ 有限制 | ❌ | ❌ |
| 可编辑导出 | ✅ HTML、PNG、PDF、PPTX、ZIP、Markdown | ⚠️ 有限制 | ⚠️ 有限制 | ⚠️ 有限制 |
| 价格 | ✅ 应用免费，仅承担模型 provider 成本 | 💳 订阅制 | 💳 订阅制 | 💳 订阅制 |

---

## 你能得到什么

### 模型与提供商
- **统一 BYOK 模型接入**：支持 Anthropic、OpenAI、Google Gemini、DeepSeek、Kimi、GLM、OpenRouter、SiliconFlow、Atlas Cloud、LLMTR、WorldRouter、LiteLLM Gateway、Opper、本地 Ollama 以及任意 OpenAI 兼容中转（支持无 Key 的 IP 白名单网关）。
- **一键导入与订阅登录**：一键带入 Claude Code / Codex 的 API Key 配置，或直接使用 ChatGPT Plus / Pro / Team 订阅登录调用 Codex 模型。
- **动态模型目录与连接诊断**：展示真实模型列表，支持按 provider 配置 `thinkingLevelMap` 推理档位映射，并通过真实生成契约校验连通性。

### 生成、编辑与设计系统
- **每个设计拥有真实本地工作区**：源码（`App.jsx` / HTML / CSS）、素材、`DESIGN.md`、`MEMORY.md` 均保存在磁盘文件夹，会话历史以 pi JSONL 留在本地，并在隔离的沙箱 iframe 中渲染（内置本地 React 18 + Babel）。
- **80+ 内置示例 & 3 套多文件素材包**：开箱即用的丰富模板与真实素材包（**Daymark**、**Common Ground**、**Trailhead**），配合 **23 个按需设计方法技能**、**13 个 JSX 组件技能**和 **36+ Scaffolds**。
- **多模态参考输入**：支持直接导入图片、SVG 草图、CSV 数据、Markdown 需求文档以及 Office 文件（**DOCX / PPTX / XLSX**）。
- **确定性可视化编辑 & 统一 Inspector**：在 JSX/HTML 预览中直接修改文案、样式、属性、类名和结构，配合 Shadow DOM 盒模型 HUD、热替换、Undo/Redo 与源码绑定微调——全程不调 LLM。详见 [SOURCE_EDITING.md](./SOURCE_EDITING.md)。
- **设计系统库 & 代码库 Token 导入**：内置 25 套离线品牌 `DESIGN.md` 样板，支持本地 Fork、`DESIGN.md` 色板同步，以及从本地 CSS/SCSS、Tailwind v3/v4、DTCG JSON 代码库自动提取设计 Token。
- **自主动态设计与 Code-to-Video**：帧精确动效与局部嵌入式 `<MotionStage>`，自带多场景时间轴、单场景循环和帧级锚定批注。
- **局部批注与过程可控**：支持元素级/帧级批注、运行中排队追问或下一步转向、随时取消且保留上下文，以及可选的 AI 图像生成（OpenAI / OpenRouter / ChatGPT 订阅）。
- **拆解为 UI Kit**：一键将设计或图片拆解为适合下游 Coding Agent 接手的 `ui_kits/<slug>/` 组件包（`index.html`、`components/*.tsx`、`tokens.css`、`manifest.json`、`README.md`），并通过 12 项布尔视觉一致性检查自检。详见 [BENCHMARKS.md](./BENCHMARKS.md)。

### 导出与发布
- **六种真实导出格式**：**HTML**（内联本地资源与独立可播放动效）、**PNG**、**PDF**（本地 Chrome）、**PPTX**（默认高保真图文 + 布局感知的可编辑原生对象/图表 Beta + 可选动效 GIF 嵌入）、**ZIP**（保留可编辑源码）、**Markdown**。
- **可校验的 GitHub Releases**：提供 macOS（Apple Silicon）DMG、Windows（x64 / ARM64）安装包以及 Linux（AppImage / deb / rpm），每次发版附带 `SHA256SUMS.txt` 与 CycloneDX SBOM（`*-sbom.cdx.json`）。

---

## 快速开始

**第一次产出结果，大约需要：** 3 分钟

**你需要准备：** 一个 API Key、ChatGPT 订阅登录，或者本地 Ollama

**支持平台：** macOS 12+（Apple Silicon；Intel Mac 用户请停留在 [v0.3.0](https://github.com/OpenCoworkAI/open-codesign/releases/tag/v0.3.0)）、Windows 10+、Linux（glibc ≥ 2.31）

### 1. 安装

**包管理器**（推荐）：

```bash
# macOS (Apple Silicon)
brew install --cask opencoworkai/tap/open-codesign

# Windows — Scoop
scoop bucket add opencoworkai https://github.com/OpenCoworkAI/scoop-bucket
scoop install opencoworkai/open-codesign
```

**或从 [最新 GitHub Release](https://github.com/OpenCoworkAI/open-codesign/releases/latest) 直接下载安装包**：

| 平台 | 文件 |
|---|---|
| macOS（Apple Silicon） | `open-codesign-*-arm64.dmg` |
| Windows（x64） | `open-codesign-*-x64-setup.exe` |
| Windows（ARM64） | `open-codesign-*-arm64-setup.exe` |
| Linux（x64，AppImage） | `open-codesign-*-x64.AppImage` |
| Linux（x64，Debian/Ubuntu） | `open-codesign-*-x64.deb` |
| Linux（x64，Fedora/RHEL） | `open-codesign-*-x64.rpm` |

<details>
<summary><b>更多包管理器</b></summary>

| 管理器 | 命令 | 状态 |
|---|---|---|
| Homebrew Cask（macOS） | `brew install --cask opencoworkai/tap/open-codesign` | 🟢 可用 |
| Scoop（Windows） | `scoop bucket add opencoworkai https://github.com/OpenCoworkAI/scoop-bucket && scoop install opencoworkai/open-codesign` | 🟢 可用 |
| winget（Windows） | `winget install OpenCoworkAI.OpenCoDesign` | 🟡 PR 已提交，等待 Microsoft review |
| Flathub（Linux） | `flatpak install flathub ai.opencowork.codesign` | ⏸ 延后处理，需要签名构建 + AppStream 元数据 |
| Snap（Linux） | `snap install --dangerous open-codesign-*.snap` | 🟡 随 release 尽量附带，尚未接入 Snap Store |

每次 stable tag push 后，CI 会自动将 SHA 同步回 `packaging/`，并在 `HOMEBREW_TAP_TOKEN` 配好时更新 Homebrew 下游仓库。`winget` 与 `scoop` 清单由 `packaging/update-shas.sh` 同步，供手动提交。各渠道流程见 `packaging/*/README.md`。
</details>

> **未签名安装包提示：** 当前安装包还没有 Apple notarization 和 Windows Authenticode 签名。**macOS Sequoia 15+** 起，右键 → 打开已不能绕过 Gatekeeper，“系统设置 → 隐私与安全性”里的“仍要打开”也经常失败。最可靠的一行命令：
>
> ```sh
> xattr -cr "/Applications/Open CoDesign.app"
> ```
>
> 跑完直接双击打开即可。（0.1.x 旧版本路径为 `/Applications/open-codesign.app`。）
> **Windows**：SmartScreen → 更多信息 → 仍要运行。
>
> 想要可验证构建可以自行从源码编译，详见 [CONTRIBUTING.md](./CONTRIBUTING.md)。

### 2. 添加模型 Provider

首次启动时，Open CoDesign 会打开设置页，按你已有的入口选择即可：

- **ChatGPT 订阅登录**：直接登录 ChatGPT 使用 Codex 模型，无需粘贴 API Key。
- **API Key**：填入 Anthropic（`sk-ant-...`）、OpenAI（`sk-...`）、Google Gemini、DeepSeek、OpenRouter、SiliconFlow、Atlas Cloud、LLMTR、WorldRouter、LiteLLM 或其他支持的 provider key。
- **本地 / 无 Key**：使用 Ollama，或配置 IP 白名单的 OpenAI 兼容网关。

凭证保存在 `~/.config/open-codesign/config.toml`（系统支持时使用 OS `safeStorage` 加密）以及本地 ChatGPT OAuth token store 中。除你指定的模型请求外，数据不会离开本机。

### 3. 直接接入你现有的开发环境

如果你已经在用 Claude Code 或 Codex，API Key 形式的 provider 配置可以一键导入：

![一键导入 Claude Code 或 Codex 配置](./website/public/demos/claude-code-import.gif)

### 4. 开始你的第一个设计

从 **80+ 内置示例**或 **3 套多文件素材包**起步，挑选 25 套内置品牌中的**设计系统**，或者直接输入你的需求——几秒内即可在沙箱中看到可交互、可直接微调的设计成品。

---

## 内置设计方法

- **先出结果，必要时再追问。** Agent 会自主决定可逆的视觉与排版细节并先交付可预览版本；只有缺少关键业务事实、素材或明确约束时，才会发起简短的结构化提问。
- **按需加载设计技能。** 23 个专项设计方法技能（布局构图、应用导航、移动端界面、动效设计、图表、演示文稿、中文排版、无障碍状态等）仅在任务需要时按需加载，不浪费上下文。
- **以 `DESIGN.md` 为设计系统真相源。** 品牌配色、字体与组件规则沉淀为可编辑的工作区文件而非模型记忆，保证多页面与多轮迭代的视觉一致性。

---

<details>
<summary><b>技术说明与运行边界（Linux 密钥后端、无 Key 端点、排队/转向、源码并发、验证边界）</b></summary>

### Linux 安全密钥后端选择

在 Electron 未自动识别的 Linux 桌面环境中，即使安装了 Secret Service 或 KWallet，Electron 仍可能回退到不安全的 `basic_text` 后端；Open CoDesign 会拒绝在该后端下保存新 API Key。

如需指定已安装并运行的安全后端，请在应用配置目录（通常为 `${XDG_CONFIG_HOME:-$HOME/.config}/open-codesign`，或“设置 → 工作区”中显示的路径）创建 `linux-password-store.json`：

```json
{"schemaVersion": 1, "passwordStore": "gnome-libsecret"}
```

按实际运行的服务选择 `gnome-libsecret`、`kwallet`、`kwallet5` 或 `kwallet6`，完全退出并重启应用即可。显式 `--password-store` 启动参数优先级更高；删除该文件可恢复自动检测。切换后端可能需要重新输入旧后端加密的密钥。详见 [Electron safeStorage 文档](https://www.electronjs.org/docs/latest/api/safe-storage#safestoragegetselectedstoragebackend-linux)。

### 无 Key 自定义端点与离线字体

- 若自定义端点无需 API Key，可在表单中勾选 **无需 API Key**，选择协议类型（含 **OpenAI Responses**）、填写 Base URL 和默认模型即可。本地/私网端点测试需单独确认网络访问；自动模型发现不会发送 API Key。
- JSX 预览与独立 HTML 导出默认使用 `system-ui`，不主动下载远程字体；仅当作品显式引用受支持的 Google Fonts（Fraunces、DM Serif Display、DM Sans、JetBrains Mono）时才加载对应字体。

### 素材包、原型范围与生成中排队/转向

- **素材包**（**Daymark**、**Common Ground**、**Trailhead**）会将 MIT 协议的虚构参考素材（需求文档、JSON、CSV、SVG 草图、Token）复制到全新工作区并预填输入框，不会自动发送或覆盖已有工作区。预览与导出中的本地资源均相对源文件在当前工作区内解析。
- **交互原型定位**：应用类需求默认生成有界、联动的本地可交互原型（共享内存状态、表单校验与空状态），不包含生产后端、真实登录或真实支付。
- **排队追问（Queue follow-up）与下一步转向（Steer next step）**：生成进行中按 `Enter` 可排队追加纯文本请求，或选择在当前回复与工具批次结束后注入下一步指引（不会打断文件写入、流式输出、权限确认或未回答的提问）。未送达的请求在停止、报错或重启后可恢复且不会自动重发，送达回执记录在现有本地 pi JSONL 会话中。

### 源码绑定微调、并发写入与预览自检

- **源码绑定微调**：微调面板读取当前预览文件中 `/*EDITMODE-BEGIN*/` 与 `/*EDITMODE-END*/` 之间的扁平 JSON（及可选 `TWEAK_SCHEMA`）。条件保存会在进程内按规范文件路径串行化（覆盖文件 IPC、Agent 编辑、Scaffold 与导入），检测到字节冲突时拒绝覆盖；外部编辑器进程不在进程内锁的串行范围内。确定性源码编辑规则详见 [SOURCE_EDITING.md](./SOURCE_EDITING.md)。
- **有界交互自检**：`preview` 单次最多执行 16 个声明式步骤（操作与断言合计，单步 2 秒、总计 20 秒预算），每次从干净文档运行；超过 16 步会返回可恢复的校验错误，引导 Agent 拆分为独立的短链路校验。
- **`DESIGN.md` 扩展兼容**：组件中字符串值的扩展属性（如 `minHeight`、`borderRadius`）遵循固定版本的 Google `DESIGN.md` 消费规则予以保留并给出非阻塞警告；非法 Token 结构与运行时错误仍会阻止完成。
- **导出资源解析**：JSX/TSX 中的静态字面量本地图片与 CSS URL 会在导出前自动内联，动态拼接路径不做静态收集。

</details>

---

## Star 历史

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

## 基于这些技术构建

- Electron + React 19 + Vite 6 + Tailwind v4
- `@earendil-works/pi-ai` 与 `pi-coding-agent`（`0.79+`，模型 / provider 与 agent loop 基础能力）
- `electron-builder`

## 问题反馈

遇到 Bug 或有功能建议？

1. 先在 [已有 Issues](https://github.com/OpenCoworkAI/open-codesign/issues) 中搜索。
2. **导出诊断包** —— 设置 → 诊断（API Key 和提示词会自动脱敏）。
3. 使用 [Bug 报告](https://github.com/OpenCoworkAI/open-codesign/issues/new?template=bug_report.yml) 或 [功能建议](https://github.com/OpenCoworkAI/open-codesign/issues/new?template=feature_request.yml) 模板提交新 Issue。
4. 安全漏洞请参考 [SECURITY.md](./SECURITY.md)。

## OpenCoworkAI 的更多项目

如果你喜欢 Open CoDesign，也欢迎看看我们早期的项目 [Open Cowork](https://github.com/OpenCoworkAI/open-cowork) —— 一个面向 Windows 和 macOS 的开源 AI Agent 桌面应用，支持一键安装、多模型、沙箱隔离和内置技能。

## 社群

Open CoDesign 在 [LINUX DO](https://linux.do/) 社区首发，感谢佬友们的反馈和建议。

- **[GitHub Discussions](https://github.com/OpenCoworkAI/open-codesign/discussions)** — 在 [Show & Tell](https://github.com/OpenCoworkAI/open-codesign/discussions/categories/show-and-tell) 晒你生成的设计，[Q&A](https://github.com/OpenCoworkAI/open-codesign/discussions/categories/q-a) 提使用问题，[Ideas](https://github.com/OpenCoworkAI/open-codesign/discussions/categories/ideas) 提功能建议。
- **[LINUX DO](https://linux.do/)** — 中文讨论、使用心得、反馈（首发社区）。
- **GitHub Issues** — [可复现的 bug 报告](https://github.com/OpenCoworkAI/open-codesign/issues)。

中文用户交流群（微信）：

<p align="center">
  <img src="https://raw.githubusercontent.com/OpenCoworkAI/open-codesign/main/website/public/community/wechat-group.jpg" alt="Open CoDesign 用户交流群微信二维码" width="260" />
</p>

> ⚠️ 微信群二维码每 7 天自动失效（当前截至 **5 月 16 日** 有效）。扫码失败请到 [GitHub Issues](https://github.com/OpenCoworkAI/open-codesign/issues) 留言，我们会更新这里的图片。

## 参与贡献

- **Agent-native CLI**：如需脱离桌面窗口进行诊断、工作区检查与 HTML 导出，详见 [apps/cli/README.md](./apps/cli/README.md)（源码目录运行 `pnpm --silent cli --help`）。
- **后台离屏 UI 调试**：如需在隔离离屏 Electron 实例中验证界面（不抢占桌面焦点），可使用 `debug ui` 或连续交互的 `debug session`，详见 [BACKGROUND_DEBUG.md](./apps/desktop/BACKGROUND_DEBUG.md)。
- 请先阅读 [CONTRIBUTING.md](./CONTRIBUTING.md)，大改动前建议先开 Issue，发 PR 前运行 `pnpm lint && pnpm typecheck && pnpm test`。

## 许可证

MIT。你可以 fork、发布、商用。第三方依赖声明保留在 [NOTICE](./NOTICE)。

## 如何引用这个项目

如果你在论文、文章或产品对比中引用 Open CoDesign，可以使用下面的格式：

```bibtex
@misc{open_codesign_github,
  author       = {OpenCoworkAI Contributors},
  title        = {Open CoDesign: An Open-Source Desktop AI Design Workbench},
  year         = {2026},
  howpublished = {\url{https://github.com/OpenCoworkAI/open-codesign}},
  note         = {GitHub repository}
}
```

或者直接使用仓库根目录下的机器可读文件 [`CITATION.cff`](./CITATION.cff)。
