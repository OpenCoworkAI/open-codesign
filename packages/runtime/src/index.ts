/**
 * Sandbox runtime for preview iframes.
 *
 * `buildSrcdoc` preserves the original artifact-generation contract: a bare
 * JSX module is wrapped in vendored React + ReactDOM + @babel/standalone, while
 * full HTML documents stay HTML and receive preview overlay/runtime injection
 * only when needed.
 *
 * `buildPreviewDocument` is the workspace-file entry point. It classifies
 * `.html`, `.jsx`, and `.tsx` sources, wraps standalone React snippets through
 * the same runtime, and can inject a workspace `baseHref` for relative assets.
 */

import { ensureEditmodeMarkers } from '@open-codesign/shared';
import {
  findHtmlStartTag,
  getHtmlAttribute,
  insertAfterHtmlStartTag,
  insertBeforeHtmlEndTag,
  removeCspMetaTags,
  transformHtmlElementBlocks,
} from '@open-codesign/shared/html-utils';

import BABEL_STANDALONE from '../vendor/babel.standalone.js?raw';
import DESIGN_CANVAS_JSX from '../vendor/design-canvas.jsx?raw';
import IOS_FRAME_JSX from '../vendor/ios-frame.jsx?raw';
import REACT_UMD from '../vendor/react.umd.js?raw';
import REACT_DOM_UMD from '../vendor/react-dom.umd.js?raw';

import { bindEditmodeTokensToRuntime } from './editmode-runtime';
import { buildOverlayScript, OVERLAY_SCRIPT } from './overlay';
import {
  instrumentSourceForEditing,
  type SourceEditOverlayContext,
  type SourceEditPreviewOptions,
} from './source-edit-instrumentation';
import { TWEAKS_BRIDGE_LISTENER, TWEAKS_BRIDGE_SETUP } from './tweaks-bridge';
import { needsVideoRuntime, VIDEO_BRIDGE_SETUP, VIDEO_POST_COMPILE_HOOK } from './video-bridge';
import {
  VIDEO_STANDALONE_PLAYER_MARKER,
  VIDEO_STANDALONE_PLAYER_SCRIPT,
} from './video-standalone-player';

export type { IframeErrorMessage } from './iframe-errors';
export { isIframeErrorMessage } from './iframe-errors';
export type {
  ElementRectsMessage,
  OverlayMessage,
  SourceEditElementSnapshot,
  SourceEditHotSwappedMessage,
  SourceEditInlineEditRequestMessage,
} from './overlay';
export {
  buildOverlayScript,
  isElementRectsMessage,
  isOverlayMessage,
  isSourceEditElementSnapshot,
  isSourceEditHotSwappedMessage,
  isSourceEditInlineEditRequestMessage,
  OVERLAY_SCRIPT,
  SOURCE_EDIT_HUD_ATTRIBUTE,
  SOURCE_EDIT_PREVIEW_STYLE_ID,
} from './overlay';
export type { SourceEditFieldState } from './source-edit-binding';
export type {
  SourceEditAncestor,
  SourceEditOverlayContext,
  SourceEditPreviewOptions,
  SourceEditSelection,
} from './source-edit-instrumentation';
export {
  instrumentSourceForEditing,
  isSourceEditSelection,
  SOURCE_EDIT_ATTRIBUTE,
  SOURCE_EDIT_ITEM_INDEX_ATTRIBUTE,
} from './source-edit-instrumentation';
export { isTweakCompatibilityNotice } from './tweaks-bridge';
export type {
  ExtrapolateMode,
  InterpolateOptions,
  SpringConfig,
  SpringOptions,
  VideoCommandMessage,
  VideoConfigMeta,
  VideoLoopRange,
  VideoMetaMessage,
  VideoSceneMeta,
  VideoStageEntry,
  VideoStageMode,
  VideoStageStateSnapshot,
  VideoStagesMessage,
  VideoStateMessage,
} from './video-bridge';
export {
  Easing,
  interpolate,
  isVideoConfigMeta,
  isVideoLoopRange,
  isVideoMetaMessage,
  isVideoStagesMessage,
  isVideoStateMessage,
  needsVideoRuntime,
  seededRandom,
  spring,
} from './video-bridge';
export { VIDEO_STANDALONE_PLAYER_MARKER } from './video-standalone-player';

const JSX_TEMPLATE_BEGIN = '<!-- AGENT_BODY_BEGIN -->';
const JSX_TEMPLATE_END = '<!-- AGENT_BODY_END -->';
const OVERLAY_MARKER = '<!-- CODESIGN_OVERLAY_SCRIPT -->';
const JSX_RUNTIME_MARKER = '<!-- CODESIGN_JSX_RUNTIME -->';
const STANDALONE_RUNTIME_MARKER = '<!-- CODESIGN_STANDALONE_RUNTIME -->';
const VIDEO_RUNTIME_MARKER = '<!-- CODESIGN_VIDEO_RUNTIME -->';
export type RenderableSourceKind = 'html' | 'jsx' | 'tsx' | 'unknown';

export interface BuildPreviewDocumentOptions {
  /** Workspace-relative path, used to classify .jsx/.tsx/.html files. */
  path?: string | undefined;
  /** Optional absolute file:// base URL so relative assets resolve in srcdoc/data URLs. */
  baseHref?: string | undefined;
  /**
   * Inject interactive selection/error overlay and hot-swap listeners for
   * un-wrapped workspace sources. Defaults to true; decorative Hub thumbnails
   * pass false to skip MutationObserver, polling, and IFRAME_ERROR postMessage
   * overhead. Pre-wrapped legacy `AGENT_BODY_BEGIN` srcdocs pass through as-is.
   */
  overlay?: boolean | undefined;
  /** Skip automatic Google Fonts `<link>` injection so previews stay strictly offline. */
  disableRemoteFonts?: boolean | undefined;
}

export interface BuildStandaloneDocumentOptions
  extends Omit<BuildPreviewDocumentOptions, 'overlay'> {
  /**
   * Inject the self-contained player stage + controls when the source uses the
   * video runtime. Defaults to true for standalone HTML files; exporters that
   * rasterize static/chromeless frames pass false.
   */
  videoPlayer?: boolean | undefined;
}

export interface BuildInteractivePreviewDocumentOptions
  extends Omit<BuildPreviewDocumentOptions, 'overlay'> {
  sourceEdit?: SourceEditPreviewOptions | undefined;
}

function extensionKind(path: string | undefined): RenderableSourceKind {
  const lower = path?.toLowerCase() ?? '';
  if (lower.endsWith('.tsx')) return 'tsx';
  if (lower.endsWith('.jsx')) return 'jsx';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  return 'unknown';
}

function looksLikeFullHtmlDocument(source: string): boolean {
  const head = source.trimStart().slice(0, 2048).toLowerCase();
  return head.startsWith('<!doctype') || head.startsWith('<html');
}

function looksLikeJsxSource(source: string): boolean {
  return (
    source.includes(JSX_TEMPLATE_BEGIN) ||
    source.includes('EDITMODE-BEGIN') ||
    source.includes('ReactDOM.createRoot') ||
    containsAppDeclaration(source) ||
    containsUppercaseJsxTag(source)
  );
}

export function classifyRenderableSource(
  source: string,
  path?: string | undefined,
): RenderableSourceKind {
  if (looksLikeFullHtmlDocument(source)) return 'html';
  const ext = extensionKind(path);
  if (ext === 'tsx') return 'tsx';
  if (ext === 'jsx') return 'jsx';
  if (looksLikeJsxSource(source)) return 'jsx';
  if (ext === 'html') return 'html';
  return 'unknown';
}

export function isRenderableSourceKind(kind: RenderableSourceKind): kind is 'html' | 'jsx' | 'tsx' {
  return kind === 'html' || kind === 'jsx' || kind === 'tsx';
}

export function isRenderablePath(path: string): boolean {
  return isRenderableSourceKind(extensionKind(path));
}

function normalizeArtifactSourceReferencePath(reference: string): string | null {
  let normalized = reference.trim().replaceAll('\\', '/');
  while (normalized.startsWith('./')) normalized = normalized.slice(2);
  if (
    normalized.length === 0 ||
    normalized.startsWith('/') ||
    hasWindowsDrivePrefix(normalized) ||
    hasUrlSchemePrefix(normalized)
  ) {
    return null;
  }
  const lower = normalized.toLowerCase();
  if (!isRenderablePath(normalized) || (!lower.endsWith('.jsx') && !lower.endsWith('.tsx'))) {
    return null;
  }
  const parts = normalized.split('/');
  if (parts.some((part) => part.length === 0 || part === '.' || part === '..')) {
    return null;
  }
  return normalized;
}

function hasWindowsDrivePrefix(value: string): boolean {
  if (value.length < 3) return false;
  const first = value.charCodeAt(0);
  const isLetter = (first >= 65 && first <= 90) || (first >= 97 && first <= 122);
  return isLetter && value[1] === ':' && value[2] === '/';
}

function hasUrlSchemePrefix(value: string): boolean {
  const colon = value.indexOf(':');
  if (colon <= 0) return false;
  const first = value.charCodeAt(0);
  const firstOk = (first >= 65 && first <= 90) || (first >= 97 && first <= 122);
  if (!firstOk) return false;
  for (let i = 1; i < colon; i += 1) {
    const code = value.charCodeAt(i);
    const ok =
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122) ||
      (code >= 48 && code <= 57) ||
      value[i] === '+' ||
      value[i] === '.' ||
      value[i] === '-';
    if (!ok) return false;
  }
  return true;
}

function isIdentifierBoundary(ch: string | undefined): boolean {
  return ch === undefined || !/[A-Za-z0-9_$]/u.test(ch);
}

function containsNamedDeclaration(source: string, name: 'App' | '_App'): boolean {
  for (const keyword of ['function', 'const', 'let']) {
    let index = source.indexOf(keyword);
    while (index >= 0) {
      const before = source[index - 1];
      const after = source[index + keyword.length];
      if (isIdentifierBoundary(before) && isIdentifierBoundary(after)) {
        let cursor = index + keyword.length;
        while (cursor < source.length && source[cursor]?.trim().length === 0) cursor += 1;
        if (
          source.slice(cursor, cursor + name.length) === name &&
          isIdentifierBoundary(source[cursor + name.length])
        ) {
          return true;
        }
      }
      index = source.indexOf(keyword, index + keyword.length);
    }
  }
  return false;
}

function containsAppDeclaration(source: string): boolean {
  return containsNamedDeclaration(source, 'App') || containsNamedDeclaration(source, '_App');
}

function isUppercaseAscii(ch: string | undefined): boolean {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return code >= 65 && code <= 90;
}

function containsUppercaseJsxTag(source: string): boolean {
  let index = source.indexOf('<');
  while (index >= 0) {
    if (isUppercaseAscii(source[index + 1])) return true;
    index = source.indexOf('<', index + 1);
  }
  return false;
}

export function findArtifactSourceReference(source: string): string | null {
  let cursor = 0;
  const prefix = 'artifact source lives in';
  while (cursor < source.length) {
    const start = source.indexOf('<!--', cursor);
    if (start < 0) return null;
    const end = source.indexOf('-->', start + 4);
    if (end < 0) return null;
    const body = source.slice(start + 4, end).trim();
    if (body.toLowerCase().startsWith(prefix)) {
      return normalizeArtifactSourceReferencePath(body.slice(prefix.length).trim());
    }
    cursor = end + 3;
  }
  return null;
}

export function resolveArtifactSourceReferencePath(
  currentPath: string,
  reference: string,
): string | null {
  const normalizedReference = normalizeArtifactSourceReferencePath(reference);
  if (normalizedReference === null) return null;
  const normalizedCurrent = currentPath.replaceAll('\\', '/');
  const slash = normalizedCurrent.lastIndexOf('/');
  if (slash === -1) return normalizedReference;
  const base = normalizedCurrent.slice(0, slash);
  return base.length > 0 ? `${base}/${normalizedReference}` : normalizedReference;
}

export function requiresPreviewScripts(source: string, path?: string | undefined): boolean {
  const kind = classifyRenderableSource(source, path);
  if (kind === 'jsx' || kind === 'tsx') return true;
  if (kind === 'html') return needsJsxRuntimeInHtml(source) || needsVideoRuntime(source);
  return false;
}

function escapeForScriptLiteral(jsx: string): string {
  // HTML parses script terminators case-insensitively, before JavaScript strings.
  // Escape every opening delimiter in the preview/export copy, not the source file.
  return JSON.stringify(jsx).replaceAll('<', '\\u003c');
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function baseTag(baseHref: string | undefined): string {
  return baseHref ? `<base href="${escapeHtmlAttr(baseHref)}" />\n` : '';
}

function runtimeFontLinks(source: string): string {
  const families = [
    {
      pattern: /(?<![\w-])Fraunces(?=\s*(?:['"`,;}\]]|$))/i,
      query:
        'Fraunces:ital,opsz,wght@0,9..144,300;0,9..144,400;0,9..144,500;1,9..144,300;1,9..144,400',
    },
    {
      pattern: /(?<![\w-])DM[ _]+Serif[ _]+Display(?=\s*(?:['"`,;}\]]|$))/i,
      query: 'DM+Serif+Display:ital@0;1',
    },
    {
      pattern: /(?<![\w-])DM[ _]+Sans(?=\s*(?:['"`,;}\]]|$))/i,
      query: 'DM+Sans:opsz,wght@9..40,300;9..40,400;9..40,500',
    },
    {
      pattern: /(?<![\w-])JetBrains[ _]+Mono(?=\s*(?:['"`,;}\]]|$))/i,
      query: 'JetBrains+Mono:wght@400;500',
    },
  ]
    .filter(({ pattern }) => pattern.test(source))
    .map(({ query }) => `family=${query}`);
  if (families.length === 0) return '';
  const url = `https://fonts.googleapis.com/css2?${families.join('&')}&display=swap`;
  return `<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link data-codesign-runtime-fonts href="${escapeHtmlAttr(url)}" rel="stylesheet" />
`;
}

function autoMountJsxIfNeeded(source: string): string {
  if (source.includes('ReactDOM.createRoot')) return source;
  const component = containsNamedDeclaration(source, 'App')
    ? 'App'
    : containsNamedDeclaration(source, '_App')
      ? '_App'
      : null;
  if (component === null) return source;
  return `${source.trimEnd()}\n\nReactDOM.createRoot(document.getElementById('root')).render(<${component} />);`;
}

function transformOptionsForKind(kind: 'jsx' | 'tsx'): { presets: unknown[]; filename: string } {
  if (kind === 'tsx') {
    return {
      filename: 'artifact.tsx',
      presets: [['typescript', { allExtensions: true, isTSX: true }], 'react'],
    };
  }
  return { filename: 'artifact.jsx', presets: ['react'] };
}

function compileAndRunScript(
  source: string,
  kind: 'jsx' | 'tsx',
  opts: { liveTweaks?: boolean; videoRuntime?: boolean } = {},
): string {
  const runtimeSource = opts.liveTweaks ? bindEditmodeTokensToRuntime(source) : source;
  const sourceLiteral = escapeForScriptLiteral(runtimeSource);
  const optionsLiteral = JSON.stringify(transformOptionsForKind(kind));
  const postCompile = opts.videoRuntime
    ? `\n    if (window.__codesign_video__) { compiled += ${JSON.stringify(VIDEO_POST_COMPILE_HOOK)}; }`
    : '';
  const execute = opts.liveTweaks
    ? 'window.__codesign_tweaks__.runModule(function() { execute(window.React, window.ReactDOM); });'
    : 'execute(window.React, window.ReactDOM);';
  return `<script>
(function() {
  var source = ${sourceLiteral};
  var options = ${optionsLiteral};
  try {
    var compiled = window.Babel.transform(source, options).code;${postCompile}
    var execute = new Function('React', 'ReactDOM', compiled);
    ${execute}
  } catch (err) {
    setTimeout(function() { throw err; }, 0);
  }
})();
</script>`;
}

function jsxRuntimeComponentScripts(): string {
  return [
    compileAndRunScript(IOS_FRAME_JSX, 'jsx'),
    compileAndRunScript(DESIGN_CANVAS_JSX, 'jsx'),
  ].join('\n');
}

function applyInitialTweaksScript(source: string): string {
  const sourceLiteral = escapeForScriptLiteral(source);
  return `<script>if(window.__codesign_tweaks__){window.__codesign_tweaks__.applyInitial(${sourceLiteral});}</script>`;
}

function jsxRuntimeBaseScripts(): string {
  return [
    `<script>${REACT_UMD}</script>`,
    `<script>${REACT_DOM_UMD}</script>`,
    `<script>${BABEL_STANDALONE}</script>`,
    jsxRuntimeComponentScripts(),
  ].join('\n');
}

function hotSwapHelperScript(): string {
  return `<script>
(function() {
  'use strict';
  window.__codesign_hot_swap__ = function(instrumentedSrc, kind) {
    if (typeof instrumentedSrc !== 'string') return false;
    if (kind !== 'jsx' && kind !== 'tsx') return false;
    if (!window.Babel || typeof window.Babel.transform !== 'function' || !window.React || !window.ReactDOM) return false;
    var normalized = instrumentedSrc;
    if (normalized.indexOf('ReactDOM.createRoot') === -1) {
      var mountTarget = /(?:^|[^A-Za-z0-9_$])(?:function|const|let)\\s+App(?=$|[^A-Za-z0-9_$])/.test(normalized)
        ? 'App'
        : /(?:^|[^A-Za-z0-9_$])(?:function|const|let)\\s+_App(?=$|[^A-Za-z0-9_$])/.test(normalized)
          ? '_App'
          : null;
      if (mountTarget) {
        normalized = normalized.replace(/\\s+$/, '') + "\\n\\nReactDOM.createRoot(document.getElementById('root')).render(<" + mountTarget + ' />);';
      }
    }
    var beginRe = /\\/\\*\\s*EDITMODE-BEGIN\\s*\\*\\//g;
    var endRe = /\\/\\*\\s*EDITMODE-END\\s*\\*\\//g;
    var chunks = [];
    var cursor = 0;
    while (cursor < normalized.length) {
      beginRe.lastIndex = cursor;
      var begin = beginRe.exec(normalized);
      if (!begin) break;
      endRe.lastIndex = beginRe.lastIndex;
      var end = endRe.exec(normalized);
      if (!end) break;
      chunks.push(normalized.slice(cursor, begin.index), 'window.__codesign_tweaks__.tokens');
      cursor = endRe.lastIndex;
    }
    var runtimeSrc = chunks.length ? (chunks.push(normalized.slice(cursor)), chunks.join('')) : normalized;
    var babelOpts = kind === 'tsx'
      ? { filename: 'artifact.tsx', presets: [['typescript', { allExtensions: true, isTSX: true }], 'react'] }
      : { filename: 'artifact.jsx', presets: ['react'] };
    var compiled = window.Babel.transform(runtimeSrc, babelOpts).code;
    if (window.__codesign_video__) {
      compiled += ${JSON.stringify(VIDEO_POST_COMPILE_HOOK)};
    }
    var execute = new Function('React', 'ReactDOM', compiled);
    var runSwap = function() {
      if (window.__codesign_video__ && typeof window.__codesign_video__.prepareHotSwap === 'function') {
        window.__codesign_video__.prepareHotSwap();
      }
      var tweaks = window.__codesign_tweaks__;
      if (tweaks && typeof tweaks.runModule === 'function') {
        if (typeof tweaks.resetForSwap === 'function') {
          tweaks.resetForSwap();
        }
        if (/\\/\\*\\s*EDITMODE-BEGIN\\s*\\*\\//.test(instrumentedSrc) && typeof tweaks.applyInitial === 'function') {
          tweaks.applyInitial(instrumentedSrc);
        }
        tweaks.runModule(function() {
          execute(window.React, window.ReactDOM);
        });
      } else {
        execute(window.React, window.ReactDOM);
      }
    };
    if (typeof window.ReactDOM.flushSync === 'function') {
      window.ReactDOM.flushSync(runSwap);
    } else {
      runSwap();
    }
    return true;
  };
})();
</script>`;
}

function wrapJsxAsSrcdoc(
  jsx: string,
  opts: {
    kind?: 'jsx' | 'tsx';
    baseHref?: string | undefined;
    sourceEdit?: SourceEditOverlayContext;
    overlay?: boolean | undefined;
    disableRemoteFonts?: boolean | undefined;
  } = {},
): string {
  const kind = opts.kind ?? 'jsx';
  const includeOverlay = opts.overlay !== false;
  // v0.2 requires canonical EDITMODE markers. `ensureEditmodeMarkers` is kept
  // as a no-op compatibility hook for older call sites.
  const normalized = autoMountJsxIfNeeded(ensureEditmodeMarkers(jsx));
  const videoRuntime = needsVideoRuntime(normalized);
  const videoBridgeTag = videoRuntime
    ? `\n${VIDEO_RUNTIME_MARKER}\n<script>${VIDEO_BRIDGE_SETUP}</script>`
    : '';
  const fontLinks = opts.disableRemoteFonts ? '' : runtimeFontLinks(jsx);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
${baseTag(opts.baseHref)}${fontLinks}<style>*,*::before,*::after{box-sizing:border-box;margin:0;padding:0;}html,body,#root{height:100%;}body{font-family:system-ui,sans-serif;background:var(--color-artifact-bg, #ffffff);}</style>
</head>
<body>
<div id="root"></div>
<script>${REACT_UMD}</script>
<script>${REACT_DOM_UMD}</script>
<script>${BABEL_STANDALONE}</script>
<script>${TWEAKS_BRIDGE_SETUP}</script>${videoBridgeTag}
${includeOverlay ? hotSwapHelperScript() : ''}
${jsxRuntimeComponentScripts()}
${applyInitialTweaksScript(normalized)}
${includeOverlay && opts.sourceEdit ? `<script>${buildOverlayScript(opts.sourceEdit)}</script>` : ''}
${JSX_TEMPLATE_BEGIN}
${compileAndRunScript(normalized, kind, { liveTweaks: true, videoRuntime })}
${JSX_TEMPLATE_END}
${includeOverlay ? `<script>${TWEAKS_BRIDGE_LISTENER}</script>` : ''}
${includeOverlay && !opts.sourceEdit ? `<script>${OVERLAY_SCRIPT}</script>` : ''}
</body>
</html>`;
}

function wrapJsxAsStandaloneDocument(
  jsx: string,
  opts: {
    kind?: 'jsx' | 'tsx';
    baseHref?: string | undefined;
    videoPlayer?: boolean | undefined;
    disableRemoteFonts?: boolean | undefined;
  } = {},
): string {
  const kind = opts.kind ?? 'jsx';
  const normalized = autoMountJsxIfNeeded(ensureEditmodeMarkers(jsx));
  const videoRuntime = needsVideoRuntime(normalized);
  const headlessBootstrap =
    videoRuntime && opts.videoPlayer === false
      ? '\n<script>window.__CODESIGN_HEADLESS__=true;</script>'
      : '';
  const videoBridgeTag = videoRuntime
    ? `\n${VIDEO_RUNTIME_MARKER}${headlessBootstrap}\n<script>${VIDEO_BRIDGE_SETUP}</script>`
    : '';
  const standalonePlayerTag =
    videoRuntime && (opts.videoPlayer ?? true)
      ? `\n${VIDEO_STANDALONE_PLAYER_MARKER}\n<script>${VIDEO_STANDALONE_PLAYER_SCRIPT}</script>`
      : '';
  const fontLinks = opts.disableRemoteFonts ? '' : runtimeFontLinks(jsx);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
${baseTag(opts.baseHref)}${fontLinks}<style>*,*::before,*::after{box-sizing:border-box;margin:0;padding:0;}html,body,#root{height:100%;}body{font-family:system-ui,sans-serif;background:var(--color-artifact-bg, #ffffff);}</style>
</head>
<body>
<div id="root"></div>
${STANDALONE_RUNTIME_MARKER}
${jsxRuntimeBaseScripts()}
<script>${TWEAKS_BRIDGE_SETUP}</script>${videoBridgeTag}
${applyInitialTweaksScript(normalized)}
${compileAndRunScript(normalized, kind, { videoRuntime })}${standalonePlayerTag}
</body>
</html>`;
}

function overlayScriptTag(sourceEdit?: SourceEditOverlayContext): string {
  const script = sourceEdit ? buildOverlayScript(sourceEdit) : OVERLAY_SCRIPT;
  return `${OVERLAY_MARKER}<script>${script}</script>`;
}

// HTML payloads authored by the agent occasionally mix a `<!doctype html>`
// shell with Babel-transpiled JSX inside (`<script type="text/babel">`) or
// references to the window-scoped component library (IOSDevice, DesignCanvas,
// …). Without the React + Babel stack those references die silently and the
// iframe renders blank — the model then misdiagnoses this as "Babel missing"
// and rewrites everything in plain HTML. Detecting the mixed-mode case and
// injecting the same runtime the JSX branch uses keeps both authoring styles
// viable; pure HTML + CDN-library pages (Chart.js etc.) match no signal and
// pay zero inline-script cost.
function needsJsxRuntimeInHtml(html: string): boolean {
  return (
    hasTextBabelScript(html) ||
    html.includes('ReactDOM.createRoot') ||
    html.includes('React.createElement') ||
    html.includes('IOSDevice') ||
    html.includes('DesignCanvas') ||
    html.includes('AppleWatchUltra') ||
    html.includes('AndroidPhone') ||
    html.includes('MacOSSafari') ||
    /\b(?:useFrame|useVideoConfig)\s*\(|<(?:Sequence\b[^>]*\bdurationInFrames\b|MotionStage\b)/.test(
      html,
    )
  );
}

function hasTextBabelScript(html: string): boolean {
  let found = false;
  transformHtmlElementBlocks(html, 'script', ({ attrs, tag }) => {
    if (getHtmlAttribute(attrs, 'type')?.toLowerCase() === 'text/babel') found = true;
    return tag;
  });
  return found;
}

function jsxRuntimeScripts(): string {
  return [
    `<script>${REACT_UMD}</script>`,
    `<script>${REACT_DOM_UMD}</script>`,
    `<script>${BABEL_STANDALONE}</script>`,
    `<script>${TWEAKS_BRIDGE_SETUP}</script>`,
    jsxRuntimeComponentScripts(),
  ].join('\n');
}

function stripHostJsxRuntimeScripts(html: string): string {
  return transformHtmlElementBlocks(html, 'script', ({ attrs, tag }) => {
    const rawSrc = getHtmlAttribute(attrs, 'src');
    if (rawSrc === null) return tag;
    let url: URL;
    try {
      url = new URL(rawSrc);
    } catch {
      return tag;
    }
    return isKnownHostJsxRuntimePath(url.pathname) ? '' : tag;
  });
}

function isKnownHostJsxRuntimePath(path: string): boolean {
  const parts = path.toLowerCase().split('/').filter(Boolean);
  const last = parts[parts.length - 1] ?? '';
  const parent = parts[parts.length - 2] ?? '';
  const pkg = parts[parts.length - 3] ?? '';
  if (parent === 'umd' && pkg.startsWith('react@')) {
    return last === 'react.development.js' || last === 'react.production.min.js';
  }
  if (parent === 'umd' && pkg.startsWith('react-dom@')) {
    return last === 'react-dom.development.js' || last === 'react-dom.production.min.js';
  }
  return last === 'babel.min.js' && parts.some((part) => part.startsWith('@babel'));
}

function inlineScriptLooksLikeJsx(scriptBody: string): boolean {
  return (
    scriptBody.includes('ReactDOM.createRoot') &&
    (scriptBody.includes('.render(<') ||
      scriptBody.includes('return (<') ||
      scriptBody.includes('return <') ||
      containsUppercaseJsxTag(scriptBody))
  );
}

function markInlineJsxScriptsAsBabel(html: string): string {
  return transformHtmlElementBlocks(html, 'script', ({ attrs, body, tag }) => {
    if (getHtmlAttribute(attrs, 'src') !== null || getHtmlAttribute(attrs, 'type') !== null) {
      return tag;
    }
    if (!inlineScriptLooksLikeJsx(body)) return tag;
    return `<script type="text/babel"${attrs}>${body}</script>`;
  });
}

function injectJsxRuntimeIntoHtml(html: string): string {
  if (html.includes(JSX_RUNTIME_MARKER)) return html;
  const cleaned = markInlineJsxScriptsAsBabel(stripHostJsxRuntimeScripts(html));
  const stack = `${JSX_RUNTIME_MARKER}\n${jsxRuntimeScripts()}`;
  // Insert at the very top of <body> so user's own `<script type="text/babel">`
  // tags (which typically sit inside <body>) see React/Babel already loaded.
  if (findHtmlStartTag(cleaned, 'body'))
    return insertAfterHtmlStartTag(cleaned, 'body', `\n${stack}`);
  const withHead = insertBeforeHtmlEndTag(cleaned, 'head', `${stack}\n`);
  if (withHead !== cleaned) return withHead;
  return `${stack}\n${cleaned}`;
}

function injectStandaloneJsxRuntimeIntoHtml(html: string): string {
  if (html.includes(STANDALONE_RUNTIME_MARKER)) return html;
  const cleaned = markInlineJsxScriptsAsBabel(stripHostJsxRuntimeScripts(html));
  const stack = `${STANDALONE_RUNTIME_MARKER}\n${jsxRuntimeBaseScripts()}`;
  if (findHtmlStartTag(cleaned, 'body'))
    return insertAfterHtmlStartTag(cleaned, 'body', `\n${stack}`);
  const withHead = insertBeforeHtmlEndTag(cleaned, 'head', `${stack}\n`);
  if (withHead !== cleaned) return withHead;
  return `${stack}\n${cleaned}`;
}

function injectVideoRuntimeIntoHtml(html: string, opts: { videoPlayer?: boolean } = {}): string {
  if (html.includes(VIDEO_RUNTIME_MARKER)) return html;
  const headlessBootstrap =
    opts.videoPlayer === false ? '\n<script>window.__CODESIGN_HEADLESS__=true;</script>' : '';
  const bridgeStack = `${VIDEO_RUNTIME_MARKER}${headlessBootstrap}\n<script>${VIDEO_BRIDGE_SETUP}</script>`;
  let withBridge: string;
  if (html.includes(JSX_RUNTIME_MARKER)) {
    const tweaksTag = `<script>${TWEAKS_BRIDGE_SETUP}</script>`;
    const tweaksIdx = html.indexOf(tweaksTag);
    if (tweaksIdx >= 0) {
      const insertPos = tweaksIdx + tweaksTag.length;
      withBridge = `${html.slice(0, insertPos)}\n${bridgeStack}${html.slice(insertPos)}`;
    } else if (findHtmlStartTag(html, 'body')) {
      withBridge = insertAfterHtmlStartTag(html, 'body', `\n${bridgeStack}`);
    } else {
      withBridge = `${bridgeStack}\n${html}`;
    }
  } else if (html.includes(STANDALONE_RUNTIME_MARKER)) {
    const reactDomTag = `<script>${REACT_DOM_UMD}</script>`;
    const reactDomIdx = html.indexOf(reactDomTag);
    if (reactDomIdx >= 0) {
      const insertPos = reactDomIdx + reactDomTag.length;
      withBridge = `${html.slice(0, insertPos)}\n${bridgeStack}${html.slice(insertPos)}`;
    } else if (findHtmlStartTag(html, 'body')) {
      withBridge = insertAfterHtmlStartTag(html, 'body', `\n${bridgeStack}`);
    } else {
      withBridge = `${bridgeStack}\n${html}`;
    }
  } else if (findHtmlStartTag(html, 'body')) {
    withBridge = insertAfterHtmlStartTag(html, 'body', `\n${bridgeStack}`);
  } else {
    const withHead = insertBeforeHtmlEndTag(html, 'head', `${bridgeStack}\n`);
    withBridge = withHead !== html ? withHead : `${bridgeStack}\n${html}`;
  }

  if (!opts.videoPlayer || withBridge.includes(VIDEO_STANDALONE_PLAYER_MARKER)) {
    return withBridge;
  }
  const playerTag = `${VIDEO_STANDALONE_PLAYER_MARKER}\n<script>${VIDEO_STANDALONE_PLAYER_SCRIPT}</script>`;
  const withBodyEnd = insertBeforeHtmlEndTag(withBridge, 'body', `${playerTag}\n`);
  if (withBodyEnd !== withBridge) return withBodyEnd;
  return `${withBridge}\n${playerTag}`;
}

function injectOverlayIntoHtmlDocument(
  html: string,
  sourceEdit?: SourceEditOverlayContext,
): string {
  if (html.includes(OVERLAY_MARKER) || html.includes("type: 'ELEMENT_SELECTED'")) {
    return html;
  }
  const script = overlayScriptTag(sourceEdit);
  const withBody = insertBeforeHtmlEndTag(html, 'body', script);
  if (withBody !== html) return withBody;
  const withHtml = insertBeforeHtmlEndTag(html, 'html', script);
  if (withHtml !== html) return withHtml;
  return `${html}${script}`;
}

const PREVIEW_VIEWPORT_MARKER = '<!-- OPEN-CODESIGN-PREVIEW-VIEWPORT -->';

function previewViewportSupportTags(): string {
  return `${PREVIEW_VIEWPORT_MARKER}
${PREVIEW_VIEWPORT_META}
<style data-open-codesign="preview-viewport">:root{--codesign-preview-width:100vw;--codesign-preview-height:100vh;}*,*::before,*::after{box-sizing:border-box;}html,body{max-width:100%;}</style>
<script data-open-codesign="preview-viewport">
(() => {
  const sync = () => {
    document.documentElement.style.setProperty('--codesign-preview-width', \`\${window.innerWidth}px\`);
    document.documentElement.style.setProperty('--codesign-preview-height', \`\${window.innerHeight}px\`);
  };
  sync();
  window.addEventListener('resize', sync, { passive: true });
})();
</script>`;
}

const PREVIEW_VIEWPORT_META =
  '<meta name="viewport" content="width=device-width, initial-scale=1.0" data-open-codesign="viewport" />';

function injectPreviewViewportSupportIntoHtmlDocument(html: string): string {
  if (html.includes(PREVIEW_VIEWPORT_MARKER)) return html;
  const tags = previewViewportSupportTags();
  const support = hasViewportMeta(html) ? tags.split(`${PREVIEW_VIEWPORT_META}\n`).join('') : tags;
  const withHead = insertBeforeHtmlEndTag(html, 'head', `${support}\n`);
  if (withHead !== html) return withHead;
  if (findHtmlStartTag(html, 'html')) {
    return insertAfterHtmlStartTag(html, 'html', `\n<head>\n${support}\n</head>`);
  }
  return `${support}\n${html}`;
}

function hasViewportMeta(html: string): boolean {
  const lower = html.toLowerCase();
  let cursor = 0;
  while (cursor < html.length) {
    const start = lower.indexOf('<meta', cursor);
    if (start < 0) return false;
    const end = html.indexOf('>', start);
    if (end < 0) return false;
    const attrs = html.slice(start + 5, end);
    if (getHtmlAttribute(attrs, 'name')?.toLowerCase() === 'viewport') return true;
    cursor = end + 1;
  }
  return false;
}

function injectBaseHrefIntoHtmlDocument(html: string, baseHref: string | undefined): string {
  if (!baseHref || findHtmlStartTag(html, 'base')) return html;
  const tag = baseTag(baseHref).trimEnd();
  if (findHtmlStartTag(html, 'head')) return insertAfterHtmlStartTag(html, 'head', `\n${tag}`);
  if (findHtmlStartTag(html, 'html')) {
    return insertAfterHtmlStartTag(html, 'html', `\n<head>\n${tag}\n</head>`);
  }
  return `${tag}\n${html}`;
}

/**
 * Wrap an agent artifact in the vendored React + Babel skeleton, ready for
 * use as an iframe `srcdoc`. Already-wrapped payloads pass through unchanged.
 */
export function extractAndUpgradeArtifact(source: string): string {
  if (source.includes(JSX_TEMPLATE_BEGIN)) return source;
  return wrapJsxAsSrcdoc(source);
}

export function buildPreviewDocument(
  userSource: string,
  opts: BuildPreviewDocumentOptions = {},
): string {
  const stripped = removeCspMetaTags(userSource);
  // Already-wrapped srcdoc (round-trip safe). When the workspace preview path
  // supplies a base URL, inject it once so relative assets still resolve.
  if (stripped.includes(JSX_TEMPLATE_BEGIN)) {
    return injectBaseHrefIntoHtmlDocument(stripped, opts.baseHref);
  }

  const classified = classifyRenderableSource(stripped, opts.path);
  const kind = classified === 'unknown' && opts.path === undefined ? 'jsx' : classified;
  if (kind === 'unknown') {
    throw new Error(`Unsupported preview file type: ${opts.path ?? 'unknown'}`);
  }

  if (kind === 'html') {
    const withJsx = needsJsxRuntimeInHtml(stripped) ? injectJsxRuntimeIntoHtml(stripped) : stripped;
    const withRuntime = needsVideoRuntime(stripped) ? injectVideoRuntimeIntoHtml(withJsx) : withJsx;
    const withViewport = injectPreviewViewportSupportIntoHtmlDocument(
      injectBaseHrefIntoHtmlDocument(withRuntime, opts.baseHref),
    );
    return opts.overlay === false ? withViewport : injectOverlayIntoHtmlDocument(withViewport);
  }

  return wrapJsxAsSrcdoc(stripped, {
    kind,
    baseHref: opts.baseHref,
    overlay: opts.overlay,
    disableRemoteFonts: opts.disableRemoteFonts,
  });
}

export const INTERACTIVE_PREVIEW_SANDBOX = 'allow-scripts allow-forms';

export function prepareInteractivePreviewHotSwap(
  source: string,
  sourceEdit: SourceEditPreviewOptions,
): {
  instrumentedSource: string;
  context: SourceEditOverlayContext;
} {
  if (looksLikeFullHtmlDocument(source) || source.includes(JSX_TEMPLATE_BEGIN)) {
    throw new Error('Source edit preview supports only original JSX or TSX source.');
  }
  const instrumented = instrumentSourceForEditing(source, sourceEdit);
  return {
    instrumentedSource: instrumented.source,
    context: instrumented.context,
  };
}

export function buildInteractivePreviewDocument(
  userSource: string,
  opts: BuildInteractivePreviewDocumentOptions = {},
): string {
  let preview: string;
  if (opts.sourceEdit) {
    if (userSource.includes(JSX_TEMPLATE_BEGIN)) {
      throw new Error('Source edit preview supports only original JSX or TSX source.');
    }
    const ext = extensionKind(opts.path);
    const classified = classifyRenderableSource(userSource, opts.path);
    if (ext === 'html' && classified === 'html') {
      const instrumented = instrumentSourceForEditing(userSource, opts.sourceEdit, { html: true });
      const stripped = removeCspMetaTags(instrumented.source);
      const withJsx = needsJsxRuntimeInHtml(stripped)
        ? injectJsxRuntimeIntoHtml(stripped)
        : stripped;
      const withRuntime = needsVideoRuntime(stripped)
        ? injectVideoRuntimeIntoHtml(withJsx)
        : withJsx;
      preview = injectOverlayIntoHtmlDocument(
        injectPreviewViewportSupportIntoHtmlDocument(
          injectBaseHrefIntoHtmlDocument(withRuntime, opts.baseHref),
        ),
        instrumented.context,
      );
    } else {
      if ((ext !== 'jsx' && ext !== 'tsx') || looksLikeFullHtmlDocument(userSource)) {
        throw new Error('Source edit preview supports only original JSX or TSX source.');
      }
      const instrumented = instrumentSourceForEditing(userSource, opts.sourceEdit);
      preview = wrapJsxAsSrcdoc(instrumented.source, {
        kind: ext,
        baseHref: opts.baseHref,
        sourceEdit: instrumented.context,
        disableRemoteFonts: opts.disableRemoteFonts,
      });
    }
  } else {
    preview = buildPreviewDocument(userSource, opts);
  }
  const document = preview.replace(/^\s*<!doctype[^>]*>/iu, '');
  // Apply before even malformed authored head markup. Submit events may run,
  // but browser-enforced CSP also blocks form.submit(), which bypasses events.
  return `<!doctype html>
<meta http-equiv="Content-Security-Policy" content="form-action 'none'" data-codesign-form-policy />
${document}`;
}

function ensureStandaloneShell(html: string): string {
  const trimmed = html.trim();
  if (/^<!doctype/i.test(trimmed)) return trimmed;
  if (/<html[\s>]/i.test(trimmed)) return `<!doctype html>\n${trimmed}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body>
${trimmed}
</body>
</html>`;
}

export function buildStandaloneDocument(
  userSource: string,
  opts: BuildStandaloneDocumentOptions = {},
): string {
  const stripped = removeCspMetaTags(userSource);
  const classified = classifyRenderableSource(stripped, opts.path);
  const kind = classified === 'unknown' && opts.path === undefined ? 'jsx' : classified;
  if (kind === 'unknown') {
    return injectBaseHrefIntoHtmlDocument(ensureStandaloneShell(stripped), opts.baseHref);
  }
  if (kind === 'html') {
    const withJsx = needsJsxRuntimeInHtml(stripped)
      ? injectStandaloneJsxRuntimeIntoHtml(stripped)
      : stripped;
    const shelled = ensureStandaloneShell(withJsx);
    const html = needsVideoRuntime(stripped)
      ? injectVideoRuntimeIntoHtml(shelled, { videoPlayer: opts.videoPlayer ?? true })
      : shelled;
    return injectBaseHrefIntoHtmlDocument(html, opts.baseHref);
  }
  return wrapJsxAsStandaloneDocument(stripped, {
    kind,
    baseHref: opts.baseHref,
    videoPlayer: opts.videoPlayer,
    disableRemoteFonts: opts.disableRemoteFonts,
  });
}

/**
 * Build a complete srcdoc HTML string for the preview iframe. Strips any
 * stray CSP meta tags from the agent payload, then wraps it as JSX.
 *
 * Legacy-HTML compatibility: snapshots created before the JSX-only switchover
 * stored raw HTML documents (starting with `<!doctype` or `<html>`). Feeding
 * these through `wrapJsxAsSrcdoc` produces "Unexpected token" errors because
 * Babel tries to parse the HTML as JSX. Detect and pass them through verbatim.
 */
export function buildSrcdoc(
  userSource: string,
  opts?: { disableRemoteFonts?: boolean | undefined },
): string {
  return buildPreviewDocument(
    userSource,
    opts?.disableRemoteFonts !== undefined
      ? { disableRemoteFonts: opts.disableRemoteFonts }
      : undefined,
  );
}
