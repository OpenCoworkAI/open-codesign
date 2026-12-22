import { buildPreviewDocument, requiresPreviewScripts } from '@open-codesign/runtime';
import type { Design } from '@open-codesign/shared';
import { DEFAULT_SOURCE_ENTRY } from '@open-codesign/shared';
import { Plus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { inferPreviewSourcePath, resolveDesignPreviewSource } from '../../preview/workspace-source';
import { useCodesignStore } from '../../store';

// Hub cards render many iframes in parallel; live CSS animations / transitions /
// autoplaying media in each one thrash compositor + GPU for no user value (the
// thumbnail is decorative). Inject a stylesheet that freezes motion so cards
// behave like static snapshots without requiring screenshotting infrastructure.
const THUMBNAIL_STYLE = `<style data-codesign-thumbnail-style>
*, *::before, *::after {
  animation-duration: 0s !important;
  animation-delay: 0s !important;
  animation-iteration-count: 1 !important;
  transition-duration: 0s !important;
  transition-delay: 0s !important;
  scroll-behavior: auto !important;
  scrollbar-width: none !important;
}
*::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }
html, body { overflow: hidden !important; margin: 0 !important; }
video, audio { display: none !important; }
</style>`;

// Exported for direct execution tests so the injected freeze shim is verified
// behaviorally (WebAudio chains, multi-widget rAF frame batching, setTimeout
// caps, DOMContentLoaded-deferred settle window, WAAPI/SMIL pause, headless
// video flag) rather than only via substrings.
export const THUMBNAIL_FREEZE_SHIM_BODY = `(function(){
  try {
    window.__CODESIGN_HEADLESS__ = true;
    var hasOwn = Object.prototype.hasOwnProperty;
    var MAX_FRAMES = 3;
    var MAX_CB_PER_FRAME = 64;
    var SETTLE_MS = 1200;
    var HARD_CAP_MS = 5000;
    var MAX_TIMEOUTS = 32;
    var frameCount = 0;
    var rafFrozen = false;
    var timersFrozen = false;
    var allFrozen = false;
    var domReady = typeof document === 'undefined' || document.readyState !== 'loading';
    var timeoutCount = 0;
    var nextRafId = 1;
    var frameScheduled = false;
    var scheduledRafId = 0;
    var pendingRaf = [];
    var cancelledRaf = new Set();
    var activeTimeouts = new Set();
    var origRaf = window.requestAnimationFrame;
    var origCancelRaf = window.cancelAnimationFrame;
    var origSetTimeout = window.setTimeout;
    var origClearTimeout = window.clearTimeout;
    var settleTimerId;
    var hardCapTimerId;

    function freezeAnimations() {
      try {
        if (typeof document === 'undefined') return;
        if (typeof document.getAnimations === 'function') {
          var anims = document.getAnimations();
          for (var i = 0; i < anims.length; i += 1) {
            try { anims[i].pause(); } catch (_e) {}
          }
        }
        if (typeof document.querySelectorAll === 'function') {
          var svgs = document.querySelectorAll('svg');
          for (var j = 0; j < svgs.length; j += 1) {
            try {
              if (typeof svgs[j].pauseAnimations === 'function') svgs[j].pauseAnimations();
            } catch (_e) {}
          }
        }
      } catch (_e) {}
    }

    function freezeAll() {
      if (allFrozen) return;
      allFrozen = true;
      rafFrozen = true;
      timersFrozen = true;
      if (frameScheduled && scheduledRafId && typeof origCancelRaf === 'function') {
        try { origCancelRaf.call(window, scheduledRafId); } catch (_e) {}
      }
      frameScheduled = false;
      scheduledRafId = 0;
      pendingRaf = [];
      cancelledRaf.clear();
      if (typeof origClearTimeout === 'function') {
        if (settleTimerId !== undefined) {
          try { origClearTimeout.call(window, settleTimerId); } catch (_e) {}
        }
        if (hardCapTimerId !== undefined) {
          try { origClearTimeout.call(window, hardCapTimerId); } catch (_e) {}
        }
      }
      activeTimeouts.forEach(function(id) {
        if (typeof origClearTimeout === 'function') {
          try { origClearTimeout.call(window, id); } catch (_e) {}
        }
      });
      activeTimeouts.clear();
      freezeAnimations();
    }

    if (typeof origRaf === 'function') {
      var flushFrame = function(ts) {
        frameScheduled = false;
        scheduledRafId = 0;
        if (allFrozen) {
          pendingRaf = [];
          return;
        }
        var batch = pendingRaf;
        pendingRaf = [];
        frameCount += 1;
        if (frameCount >= MAX_FRAMES) rafFrozen = true;
        for (var i = 0; i < batch.length; i += 1) {
          var item = batch[i];
          if (cancelledRaf.has(item.id)) {
            cancelledRaf.delete(item.id);
            continue;
          }
          try { item.cb(ts); } catch (_e) {}
        }
        if (rafFrozen) freezeAnimations();
      };
      window.requestAnimationFrame = function(cb) {
        if (rafFrozen || typeof cb !== 'function') return 0;
        if (pendingRaf.length >= MAX_CB_PER_FRAME) return 0;
        var id = nextRafId;
        nextRafId += 1;
        pendingRaf.push({ id: id, cb: cb });
        if (!frameScheduled) {
          frameScheduled = true;
          scheduledRafId = origRaf.call(window, flushFrame);
        }
        return id;
      };
      window.cancelAnimationFrame = function(id) {
        var norm = Number(id) | 0;
        if (norm > 0) cancelledRaf.add(norm);
      };
    }

    window.setInterval = function() { return 0; };
    window.clearInterval = function() {};

    if (typeof origSetTimeout === 'function') {
      var armSettleTimer = function() {
        domReady = true;
        if (allFrozen || settleTimerId !== undefined) return;
        settleTimerId = origSetTimeout.call(window, freezeAll, SETTLE_MS);
      };
      hardCapTimerId = origSetTimeout.call(window, freezeAll, HARD_CAP_MS);
      if (domReady) {
        armSettleTimer();
      } else if (typeof document.addEventListener === 'function') {
        document.addEventListener('DOMContentLoaded', armSettleTimer, { once: true });
      }

      window.setTimeout = function(fn, delay) {
        if (timersFrozen) return 0;
        var numericDelay = Number(delay);
        var maxAllowedDelay = domReady ? SETTLE_MS : HARD_CAP_MS;
        if (Number.isFinite(numericDelay) && numericDelay > maxAllowedDelay) return 0;
        if (timeoutCount >= MAX_TIMEOUTS) return 0;
        timeoutCount += 1;
        var safeDelay = Number.isFinite(numericDelay) ? numericDelay : 0;
        var extraArgs = [];
        for (var k = 2; k < arguments.length; k += 1) extraArgs.push(arguments[k]);
        var handle;
        handle = origSetTimeout.call(window, function() {
          activeTimeouts.delete(handle);
          if (timersFrozen) return;
          if (typeof fn === 'function') fn.apply(window, extraArgs);
        }, safeDelay);
        activeTimeouts.add(handle);
        return handle;
      };
      window.clearTimeout = function(id) {
        if (typeof settleTimerId === 'number' || typeof hardCapTimerId === 'number') {
          var normId = Number(id) | 0;
          if (normId === settleTimerId || normId === hardCapTimerId) return;
          activeTimeouts.delete(normId);
          if (typeof origClearTimeout === 'function') origClearTimeout.call(window, normId);
          return;
        }
        if (id === settleTimerId || id === hardCapTimerId) return;
        activeTimeouts.delete(id);
        if (typeof origClearTimeout === 'function') origClearTimeout.call(window, id);
      };
    }

    function makeAudioBuffer(channels, length, sampleRate) {
      var rawCh = Number(channels);
      var safeChannels = Number.isFinite(rawCh) && rawCh >= 1
        ? Math.min(8, Math.floor(rawCh))
        : 1;
      var rawRate = Number(sampleRate);
      var safeRate = Number.isFinite(rawRate) && rawRate > 0
        ? Math.min(192000, Math.max(3000, rawRate))
        : 44100;
      var rawLen = Number(length);
      var safeLen = Number.isFinite(rawLen) && rawLen >= 1
        ? Math.min(44100, Math.floor(rawLen))
        : Math.min(44100, Math.floor(safeRate));
      var data = new Float32Array(safeLen);
      return {
        duration: safeLen / safeRate,
        length: safeLen,
        numberOfChannels: safeChannels,
        sampleRate: safeRate,
        getChannelData: function() { return data; },
        copyFromChannel: function() {},
        copyToChannel: function() {},
      };
    }
    var AUDIO_PARAM_PROPS = Object.create(null);
    var paramNames = [
      'gain', 'frequency', 'detune', 'Q', 'playbackRate', 'pan', 'delayTime',
      'threshold', 'knee', 'ratio', 'attack', 'release', 'offset',
      'positionX', 'positionY', 'positionZ',
    ];
    for (var p = 0; p < paramNames.length; p += 1) AUDIO_PARAM_PROPS[paramNames[p]] = 1;

    function makeAudioNode(ctx, initial) {
      var target = initial || {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        channelCount: 2,
        fftSize: 256,
        frequencyBinCount: 128,
        context: ctx,
      };
      var proxy = new Proxy(target, {
        get: function(t, prop) {
          if (prop === 'then') return undefined;
          if (hasOwn.call(t, prop)) return t[prop];
          if (prop === Symbol.toPrimitive) {
            return function(hint) { return hint === 'number' ? 0 : ''; };
          }
          if (prop === 'valueOf') return function() { return 0; };
          if (prop === 'toString') return function() { return '[object AudioNode]'; };
          if (prop === 'connect') return function(dest) { return dest || proxy; };
          if (typeof prop === 'string' && AUDIO_PARAM_PROPS[prop]) {
            t[prop] = makeAudioNode(ctx, {
              value: 0,
              defaultValue: 0,
              minValue: -3.4e38,
              maxValue: 3.4e38,
            });
            return t[prop];
          }
          return function() { return proxy; };
        },
        set: function(t, prop, val) {
          t[prop] = val;
          return true;
        },
      });
      return proxy;
    }
    function MockAudioContext() {
      var ctx = Object.create(MockAudioContext.prototype);
      ctx.state = 'suspended';
      ctx.sampleRate = 44100;
      ctx.currentTime = 0;
      ctx.baseLatency = 0;
      ctx.outputLatency = 0;
      ctx.audioWorklet = { addModule: function() { return Promise.resolve(); } };
      ctx.resume = function() { return Promise.resolve(); };
      ctx.suspend = function() { return Promise.resolve(); };
      ctx.close = function() { return Promise.resolve(); };
      ctx.createBuffer = function(ch, len, rate) { return makeAudioBuffer(ch, len, rate); };
      ctx.decodeAudioData = function(_buf, onSuccess) {
        var b = makeAudioBuffer(1, 44100, 44100);
        if (typeof onSuccess === 'function') {
          try { onSuccess(b); } catch (_e) {}
        }
        return Promise.resolve(b);
      };
      ctx.startRendering = function() { return Promise.resolve(makeAudioBuffer(1, 44100, 44100)); };
      var proxy = new Proxy(ctx, {
        get: function(t, prop) {
          if (prop === 'then') return undefined;
          if (hasOwn.call(t, prop)) return t[prop];
          if (prop === Symbol.toPrimitive) {
            return function(hint) { return hint === 'number' ? 0 : ''; };
          }
          if (prop === 'toString') return function() { return '[object AudioContext]'; };
          if (prop === 'destination' || prop === 'listener') {
            t[prop] = makeAudioNode(proxy);
            return t[prop];
          }
          return function() { return makeAudioNode(proxy); };
        },
        set: function(t, prop, val) {
          t[prop] = val;
          return true;
        },
      });
      return proxy;
    }
    if (typeof Proxy === 'function') {
      window.AudioContext = MockAudioContext;
      window.webkitAudioContext = MockAudioContext;
      window.OfflineAudioContext = MockAudioContext;
    }
    if (typeof window.HTMLMediaElement === 'function' && window.HTMLMediaElement.prototype) {
      try {
        window.HTMLMediaElement.prototype.play = function() { return Promise.resolve(); };
      } catch (_e) {}
    }
    if (window.speechSynthesis && typeof window.speechSynthesis.speak === 'function') {
      try { window.speechSynthesis.speak = function() {}; } catch (_e) {}
    }
  } catch (_e) {}
})();`;

const THUMBNAIL_FREEZE_SHIM = `<script data-codesign-thumbnail-freeze>${THUMBNAIL_FREEZE_SHIM_BODY}</script>`;

const EXECUTABLE_SCRIPT_MIME_TYPES = new Set([
  'module',
  'text/babel',
  'application/ecmascript',
  'application/javascript',
  'application/x-ecmascript',
  'application/x-javascript',
  'text/ecmascript',
  'text/javascript',
  'text/javascript1.0',
  'text/javascript1.1',
  'text/javascript1.2',
  'text/javascript1.3',
  'text/javascript1.4',
  'text/javascript1.5',
  'text/jscript',
  'text/livescript',
  'text/x-ecmascript',
  'text/x-javascript',
]);

// Raw-text / RCDATA elements are opaque regardless of scripting state;
// `<noscript>` is opaque only when scripting is enabled, so static-card
// refresh stripping must still descend into `<noscript>`.
const RAW_TEXT_ELEMENTS = ['script', 'style', 'textarea', 'title', 'xmp'] as const;
const SCRIPTING_OPAQUE_ELEMENTS = [...RAW_TEXT_ELEMENTS, 'noscript'] as const;

const NAMED_ATTR_ENTITIES: Record<string, string> = {
  amp: '&',
  apos: "'",
  colon: ':',
  gt: '>',
  lt: '<',
  nbsp: ' ',
  quot: '"',
};

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// Strict WHATWG HTML5 §2.5.1 ASCII whitespace (does not treat Unicode NBSP
// `\u00A0` as an attribute delimiter).
function isAsciiWhitespace(ch: string | undefined): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';
}

function isTagNameBoundary(ch: string | undefined): boolean {
  return ch === '>' || ch === '/' || isAsciiWhitespace(ch);
}

function skipTagName(html: string, nameStart: number): number {
  let i = nameStart;
  while (i < html.length && !isTagNameBoundary(html[i])) i += 1;
  return i;
}

// WHATWG HTML5 §13.2.5.45–50 comment end scanner: handles abrupt-closing
// comments (`<!-->`, `<!--->`) and incorrectly-closed comments (`--!>`).
function findHtmlCommentEnd(html: string, lt: number): number {
  if (html[lt + 4] === '>') return lt + 5;
  if (html[lt + 4] === '-' && html[lt + 5] === '>') return lt + 6;
  const stdEnd = html.indexOf('-->', lt + 4);
  const bangEnd = html.indexOf('--!>', lt + 4);
  if (stdEnd < 0 && bangEnd < 0) return html.length;
  if (stdEnd >= 0 && (bangEnd < 0 || stdEnd < bangEnd)) return stdEnd + 3;
  return bangEnd + 4;
}

// HTML5-aligned attribute entity decoder: supports semicolon-less numeric
// character references (`&#114efresh`, `&#x72&#x65...`, `&#114&#101;fresh`)
// without greedily spanning across subsequent `&` tokens.
function decodeHtmlAttributeEntities(input: string): string {
  if (!input.includes('&')) return input;
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    if (input[i] !== '&') {
      out += input[i];
      continue;
    }
    if (input[i + 1] === '#') {
      const isHex = input[i + 2] === 'x' || input[i + 2] === 'X';
      const digitStart = i + (isHex ? 3 : 2);
      let digitEnd = digitStart;
      while (digitEnd < input.length) {
        const ch = input[digitEnd] ?? '';
        const ok = isHex ? /[0-9a-fA-F]/.test(ch) : /[0-9]/.test(ch);
        if (!ok) break;
        digitEnd += 1;
      }
      if (digitEnd > digitStart) {
        const code = Number.parseInt(input.slice(digitStart, digitEnd), isHex ? 16 : 10);
        if (
          !Number.isFinite(code) ||
          code <= 0 ||
          code > 0x10ffff ||
          (code >= 0xd800 && code <= 0xdfff)
        ) {
          out += '\uFFFD';
        } else {
          out += String.fromCodePoint(code);
        }
        i = input[digitEnd] === ';' ? digitEnd : digitEnd - 1;
        continue;
      }
    }
    let nameEnd = i + 1;
    while (nameEnd < input.length && /[a-zA-Z]/.test(input[nameEnd] ?? '')) nameEnd += 1;
    if (nameEnd > i + 1 && input[nameEnd] === ';') {
      const entityName = input.slice(i + 1, nameEnd).toLowerCase();
      const decoded = Object.hasOwn(NAMED_ATTR_ENTITIES, entityName)
        ? NAMED_ATTR_ENTITIES[entityName]
        : undefined;
      if (decoded !== undefined) {
        out += decoded;
        i = nameEnd;
        continue;
      }
    }
    out += '&';
  }
  return out;
}

// Zero-allocation ASCII case-insensitive prefix check so scanning 3 MB JSX
// srcDocs never copies the entire string with `.toLowerCase()`.
function startsWithIgnoreCase(str: string, lowerPrefix: string, offset: number): boolean {
  if (offset + lowerPrefix.length > str.length) return false;
  for (let i = 0; i < lowerPrefix.length; i += 1) {
    let code = str.charCodeAt(offset + i);
    if (code >= 65 && code <= 90) code += 32;
    if (code !== lowerPrefix.charCodeAt(i)) return false;
  }
  return true;
}

// HTML5-aligned tag close finder: consumes a leading `=` as part of the
// attribute name (§13.2.5.32) and only enters quoted mode immediately after
// `=` (§13.2.5.35), so stray quotes in unquoted values (`x=a"b`) or `="x`
// attributes cannot swallow the closing `>`.
function findTagCloseIndex(html: string, attrStart: number): number {
  let i = attrStart;
  while (i < html.length) {
    while (i < html.length && (isAsciiWhitespace(html[i]) || html[i] === '/')) i += 1;
    if (i >= html.length) return -1;
    if (html[i] === '>') return i;
    if (html[i] === '=') i += 1;
    while (
      i < html.length &&
      !isAsciiWhitespace(html[i]) &&
      html[i] !== '=' &&
      html[i] !== '/' &&
      html[i] !== '>'
    ) {
      i += 1;
    }
    while (i < html.length && isAsciiWhitespace(html[i])) i += 1;
    if (html[i] !== '=') continue;
    i += 1;
    while (i < html.length && isAsciiWhitespace(html[i])) i += 1;
    const ch = html[i];
    if (ch === '"' || ch === "'") {
      const endQuote = html.indexOf(ch, i + 1);
      if (endQuote < 0) return -1;
      i = endQuote + 1;
    } else {
      while (i < html.length && !isAsciiWhitespace(html[i]) && html[i] !== '>') i += 1;
    }
  }
  return -1;
}

// HTML5-aligned attribute reader: treats `/` as an attribute separator, consumes
// leading `=` as part of an attribute name (§13.2.5.32), and decodes HTML5
// character references including semicolon-less numeric entities.
function readHtmlAttribute(tagAttrs: string, attrName: string): string | null {
  const target = attrName.toLowerCase();
  let i = 0;
  while (i < tagAttrs.length) {
    while (i < tagAttrs.length && (isAsciiWhitespace(tagAttrs[i]) || tagAttrs[i] === '/')) {
      i += 1;
    }
    if (i >= tagAttrs.length) break;
    const nameStart = i;
    if (tagAttrs[i] === '=') i += 1;
    while (
      i < tagAttrs.length &&
      !isAsciiWhitespace(tagAttrs[i]) &&
      tagAttrs[i] !== '=' &&
      tagAttrs[i] !== '/'
    ) {
      i += 1;
    }
    const key = tagAttrs.slice(nameStart, i).toLowerCase();
    while (i < tagAttrs.length && isAsciiWhitespace(tagAttrs[i])) i += 1;
    if (tagAttrs[i] !== '=') {
      if (key === target) return '';
      continue;
    }
    i += 1;
    while (i < tagAttrs.length && isAsciiWhitespace(tagAttrs[i])) i += 1;
    const ch = tagAttrs[i];
    let rawValue = '';
    if (ch === '"' || ch === "'") {
      const valStart = i + 1;
      const valEnd = tagAttrs.indexOf(ch, valStart);
      if (valEnd < 0) {
        rawValue = tagAttrs.slice(valStart);
        i = tagAttrs.length;
      } else {
        rawValue = tagAttrs.slice(valStart, valEnd);
        i = valEnd + 1;
      }
    } else {
      const valStart = i;
      while (i < tagAttrs.length && !isAsciiWhitespace(tagAttrs[i])) i += 1;
      rawValue = tagAttrs.slice(valStart, i);
    }
    if (key === target) return decodeHtmlAttributeEntities(rawValue);
  }
  return null;
}

function findRawTextCloseBounds(
  html: string,
  tagNameLower: string,
  from: number,
): { closeStart: number; closeEnd: number } {
  const closingPrefix = `</${tagNameLower}`;
  let i = from;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt < 0) return { closeStart: html.length, closeEnd: html.length };
    if (startsWithIgnoreCase(html, closingPrefix, lt)) {
      const next = html[lt + closingPrefix.length];
      if (next === '>' || isAsciiWhitespace(next) || next === '/') {
        const gt = findTagCloseIndex(html, lt + closingPrefix.length);
        return { closeStart: lt, closeEnd: gt < 0 ? html.length : gt + 1 };
      }
    }
    i = lt + 1;
  }
  return { closeStart: html.length, closeEnd: html.length };
}

function matchOpaqueStartTag(html: string, lt: number, elements: readonly string[]): string | null {
  for (const tag of elements) {
    if (startsWithIgnoreCase(html, `<${tag}`, lt) && isTagNameBoundary(html[lt + 1 + tag.length])) {
      return tag;
    }
  }
  return null;
}

// Advance past generic start tags, end tags (including attributes per HTML5
// §13.2.5.7), and bogus comments / PIs / declarations (`<?...>`, `<!...>`) so
// quoted markup inside them never leaks into subsequent scanner states.
function skipGenericMarkupToken(html: string, lt: number): number | null {
  const nextCh = html[lt + 1];
  if (nextCh === undefined) return null;
  if (/[a-z]/i.test(nextCh)) {
    const close = findTagCloseIndex(html, skipTagName(html, lt + 1));
    return close >= 0 ? close + 1 : null;
  }
  if (nextCh === '/' && /[a-z]/i.test(html[lt + 2] ?? '')) {
    const close = findTagCloseIndex(html, skipTagName(html, lt + 2));
    return close >= 0 ? close + 1 : null;
  }
  if (nextCh === '?' || nextCh === '!' || nextCh === '/') {
    const gt = html.indexOf('>', lt + 2);
    return gt < 0 ? html.length : gt + 1;
  }
  return null;
}

function removeRefreshMetaTags(html: string): string {
  // Fast path: skip full token scan on large JSX bundles that contain neither
  // `refresh` nor numeric character references (`&#...`).
  if (!/refresh|&#/i.test(html)) return html;
  let out = '';
  let cursor = 0;
  while (cursor < html.length) {
    const lt = html.indexOf('<', cursor);
    if (lt < 0) {
      out += html.slice(cursor);
      break;
    }
    out += html.slice(cursor, lt);
    if (html.startsWith('<!--', lt)) {
      const next = findHtmlCommentEnd(html, lt);
      out += html.slice(lt, next);
      cursor = next;
      continue;
    }
    // Intentionally excludes `<noscript>` so static (`sandbox=""`) cards still
    // strip `<noscript><meta http-equiv="refresh">` tags.
    const opaqueTag = matchOpaqueStartTag(html, lt, RAW_TEXT_ELEMENTS);
    if (opaqueTag !== null) {
      const openClose = findTagCloseIndex(html, lt + 1 + opaqueTag.length);
      const next =
        openClose < 0
          ? html.length
          : findRawTextCloseBounds(html, opaqueTag, openClose + 1).closeEnd;
      out += html.slice(lt, next);
      cursor = next;
      continue;
    }
    if (startsWithIgnoreCase(html, '<meta', lt) && isTagNameBoundary(html[lt + 5])) {
      const close = findTagCloseIndex(html, lt + 5);
      if (close < 0) {
        out += html.slice(lt);
        break;
      }
      const attrs = html.slice(lt + 5, close);
      if (readHtmlAttribute(attrs, 'http-equiv')?.trim().toLowerCase() === 'refresh') {
        cursor = close + 1;
        continue;
      }
      out += html.slice(lt, close + 1);
      cursor = close + 1;
      continue;
    }
    const skipped = skipGenericMarkupToken(html, lt);
    if (skipped !== null) {
      out += html.slice(lt, skipped);
      cursor = skipped;
      continue;
    }
    out += '<';
    cursor = lt + 1;
  }
  return out;
}

function insertBeforeSafeClosingTag(html: string, tagName: string, content: string): string | null {
  const closingPrefix = `</${tagName.toLowerCase()}`;
  let cursor = 0;
  while (cursor < html.length) {
    const lt = html.indexOf('<', cursor);
    if (lt < 0) break;
    if (html.startsWith('<!--', lt)) {
      cursor = findHtmlCommentEnd(html, lt);
      continue;
    }
    if (startsWithIgnoreCase(html, closingPrefix, lt)) {
      if (isTagNameBoundary(html[lt + closingPrefix.length])) {
        return `${html.slice(0, lt)}${content}${html.slice(lt)}`;
      }
    }
    const opaqueTag = matchOpaqueStartTag(html, lt, SCRIPTING_OPAQUE_ELEMENTS);
    if (opaqueTag !== null) {
      const openClose = findTagCloseIndex(html, lt + 1 + opaqueTag.length);
      cursor =
        openClose < 0
          ? html.length
          : findRawTextCloseBounds(html, opaqueTag, openClose + 1).closeEnd;
      continue;
    }
    const skipped = skipGenericMarkupToken(html, lt);
    if (skipped !== null) {
      cursor = skipped;
      continue;
    }
    cursor = lt + 1;
  }
  return null;
}

function workspaceCspSource(baseHref: string | undefined): string {
  if (!baseHref) return '';
  try {
    const parsed = new URL(baseHref);
    if (parsed.protocol !== 'workspace:') return '';
    // Fail closed when hostname is empty or outside valid design IDs.
    if (!parsed.hostname || !/^[a-z0-9_-]+$/i.test(parsed.hostname)) return '';
    if (/^[a-z0-9-]+$/i.test(parsed.hostname)) {
      return `workspace://${parsed.hostname.toLowerCase()}`;
    }
    // CSP3 host-source grammar disallows `_` in host labels; valid design IDs
    // containing underscores fall back to the workspace scheme.
    return 'workspace:';
  } catch {
    return '';
  }
}

// Strict offline-first thumbnail CSP: blocks external network scripts, image
// beacons, connect/XHR/WebSocket/sendBeacon, media, workers, nested frames,
// plugins, and form submissions while permitting workspace assets and vendored
// Google Fonts stylesheets used by runtimeFontLinks().
export function buildThumbnailCsp(allowScripts: boolean, baseHref?: string): string {
  const ws = workspaceCspSource(baseHref);
  const wsSuffix = ws ? ` ${ws}` : '';
  const scriptSrc = allowScripts
    ? `'unsafe-inline' 'unsafe-eval' blob: data:${wsSuffix}`
    : "'none'";
  return [
    "default-src 'none'",
    `script-src ${scriptSrc}`,
    `style-src 'unsafe-inline' data: blob:${wsSuffix} https://fonts.googleapis.com`,
    `img-src data: blob:${wsSuffix}`,
    `font-src data: blob:${wsSuffix} https://fonts.gstatic.com`,
    "connect-src 'none'",
    "media-src 'none'",
    "worker-src 'none'",
    "frame-src 'none'",
    "child-src 'none'",
    "object-src 'none'",
    "form-action 'none'",
    `base-uri ${ws || "'none'"}`,
  ].join('; ');
}

export function injectThumbnailStyle(
  srcDoc: string,
  freezeScripts = false,
  baseHref?: string,
): string {
  const sanitized = removeRefreshMetaTags(srcDoc);
  // Strip UTF-8 BOM unconditionally so BOM-prefixed documents without a doctype
  // never leave a non-ASCII character inside <head> that prematurely opens <body>.
  const withoutBom = sanitized.replace(/^\uFEFF/, '');
  const withoutDoctype = withoutBom.replace(/^\s*<!doctype[^>]*>/iu, '');
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="${escapeHtmlAttr(buildThumbnailCsp(freezeScripts, baseHref))}" data-codesign-thumbnail-csp />`;
  const topPrefix = freezeScripts ? `${cspMeta}\n${THUMBNAIL_FREEZE_SHIM}` : cspMeta;
  const withStyle =
    insertBeforeSafeClosingTag(withoutDoctype, 'head', THUMBNAIL_STYLE) ??
    insertBeforeSafeClosingTag(withoutDoctype, 'body', THUMBNAIL_STYLE) ??
    insertBeforeSafeClosingTag(withoutDoctype, 'html', THUMBNAIL_STYLE) ??
    `${withoutDoctype}\n${THUMBNAIL_STYLE}`;
  return `<!doctype html>\n${topPrefix}\n${withStyle}`;
}

export function needsJsxRuntime(source: string, path?: string): boolean {
  return requiresPreviewScripts(source, path);
}

function isExecutableScriptType(rawType: string | null): boolean {
  if (rawType === null) return true;
  const mime = rawType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (mime.length === 0) return true;
  return EXECUTABLE_SCRIPT_MIME_TYPES.has(mime);
}

function isAllowedThumbnailScriptSrc(rawSrc: string): boolean {
  const trimmed = rawSrc.trim();
  if (trimmed.length === 0 || trimmed.startsWith('//')) return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    const scheme = trimmed.slice(0, trimmed.indexOf(':')).toLowerCase();
    return scheme === 'workspace' || scheme === 'blob' || scheme === 'data';
  }
  return true;
}

// Single-pass HTML token scanner so `<!--` inside JSON/script/pre blocks cannot
// truncate the rest of the document and `<textarea>`/`<style>`/`<noscript>`
// examples do not trigger false positives.
function hasExecutableScriptTag(source: string): boolean {
  let cursor = 0;
  while (cursor < source.length) {
    const lt = source.indexOf('<', cursor);
    if (lt < 0) return false;
    if (source.startsWith('<!--', lt)) {
      cursor = findHtmlCommentEnd(source, lt);
      continue;
    }
    if (startsWithIgnoreCase(source, '<script', lt) && isTagNameBoundary(source[lt + 7])) {
      const openClose = findTagCloseIndex(source, lt + 7);
      if (openClose < 0) return false;
      const attrs = source.slice(lt + 7, openClose);
      const bodyStart = openClose + 1;
      const { closeStart, closeEnd } = findRawTextCloseBounds(source, 'script', bodyStart);
      const body = source.slice(bodyStart, closeStart);
      if (isExecutableScriptType(readHtmlAttribute(attrs, 'type'))) {
        const src = readHtmlAttribute(attrs, 'src');
        if (src !== null) {
          if (isAllowedThumbnailScriptSrc(src)) return true;
        } else if (body.trim().length > 0) {
          return true;
        }
      }
      cursor = closeEnd;
      continue;
    }
    const opaqueTag = matchOpaqueStartTag(source, lt, SCRIPTING_OPAQUE_ELEMENTS);
    if (opaqueTag !== null) {
      const openClose = findTagCloseIndex(source, lt + 1 + opaqueTag.length);
      cursor =
        openClose < 0
          ? source.length
          : findRawTextCloseBounds(source, opaqueTag, openClose + 1).closeEnd;
      continue;
    }
    const skipped = skipGenericMarkupToken(source, lt);
    if (skipped !== null) {
      cursor = skipped;
      continue;
    }
    cursor = lt + 1;
  }
  return false;
}

export function needsThumbnailScripts(source: string, path?: string): boolean {
  return requiresPreviewScripts(source, path) || hasExecutableScriptTag(source);
}

export interface DesignCardPreviewProps {
  design: Design;
}

interface PreviewCardSource {
  content: string;
  path: string;
}

// Two-tier cache: in-memory (hot path, survives tab switches in a single
// session) + localStorage (cold start after reopening the app). Keyed on
// designId + updatedAt so a fresh generate invalidates automatically.
const memCache = new Map<string, PreviewCardSource>();
const CACHE_VERSION = 'v3';
const LEGACY_LS_PREFIX = 'designCardPreview:v2:';
const LS_PREFIX = `designCardPreview:${CACHE_VERSION}:`;
const LS_MAX_CHARS = 300_000; // ~ 300 KB per entry ceiling; skip caching huge sources
const LS_MAX_ENTRIES = 40;
const MEM_MAX_ENTRIES = 40;
const inflightReads = new Map<string, Promise<PreviewCardSource | null>>();

function cacheKey(id: string, updatedAt: string): string {
  return `${CACHE_VERSION}:${id}:${updatedAt}`;
}

function requestKey(id: string, updatedAt: string): string {
  return `${id}:${updatedAt}`;
}

// Map preserves insertion order, so delete+set on access makes the eviction
// loop drop the least-recently-used key when the cache overflows.
function memCacheTouch(key: string, value: PreviewCardSource): void {
  memCache.delete(key);
  memCache.set(key, value);
  while (memCache.size > MEM_MAX_ENTRIES) {
    const oldest = memCache.keys().next().value;
    if (oldest === undefined) break;
    memCache.delete(oldest);
  }
}

export function parseCachedPreview(raw: string): PreviewCardSource | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      (parsed as Record<string, unknown>)['schemaVersion'] === 1 &&
      typeof (parsed as Record<string, unknown>)['content'] === 'string' &&
      typeof (parsed as Record<string, unknown>)['path'] === 'string'
    ) {
      return {
        content: (parsed as Record<string, string>)['content'] ?? '',
        path: (parsed as Record<string, string>)['path'] ?? DEFAULT_SOURCE_ENTRY,
      };
    }
  } catch {
    // Legacy v2 values were raw source strings.
  }
  return raw.trim().length > 0 ? { content: raw, path: inferPreviewSourcePath(raw) } : null;
}

function readCache(key: string): PreviewCardSource | null {
  const hit = memCache.get(key);
  if (hit !== undefined) {
    memCacheTouch(key, hit);
    return hit;
  }
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LS_PREFIX + key);
    const legacyRaw = raw ?? localStorage.getItem(LEGACY_LS_PREFIX + key);
    if (legacyRaw === null) return null;
    const parsed = parseCachedPreview(legacyRaw);
    if (parsed !== null) memCacheTouch(key, parsed);
    return parsed;
  } catch {
    return null;
  }
}

function writeCache(key: string, source: PreviewCardSource): void {
  memCacheTouch(key, source);
  if (typeof localStorage === 'undefined') return;
  const raw = JSON.stringify({ schemaVersion: 1, path: source.path, content: source.content });
  if (raw.length > LS_MAX_CHARS) return;
  try {
    // Best-effort eviction: if localStorage is near its quota, pruning the
    // oldest preview keys lets the new one fit. We cap total entries, too.
    pruneOldestCacheEntriesIfNeeded();
    localStorage.setItem(LS_PREFIX + key, raw);
  } catch {
    // Quota exceeded or storage disabled — ignore, we still have in-memory.
  }
}

export function clearPreviewCardCachesForTest(): void {
  memCache.clear();
  inflightReads.clear();
}

export function hubScrollRootForCard(el: HTMLElement): Element | null {
  return el.closest('[data-codesign-hub-scroll-root]');
}

export function workspaceBaseHrefForPreview(
  design: Pick<Design, 'id' | 'workspacePath'>,
  sourcePath: string,
): string | undefined {
  if (!design.workspacePath) return undefined;
  const slashIndex = sourcePath.replaceAll('\\', '/').lastIndexOf('/');
  const dir = slashIndex >= 0 ? sourcePath.slice(0, slashIndex + 1) : '';
  const encodedDir = dir
    .split('/')
    .filter((segment) => segment.length > 0)
    .map(encodeURIComponent)
    .join('/');
  return `workspace://${design.id}/${encodedDir}${encodedDir.length > 0 ? '/' : ''}`;
}

function pruneOldestCacheEntriesIfNeeded(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(LS_PREFIX)) keys.push(k);
    }
    if (keys.length < LS_MAX_ENTRIES) return;
    // Oldest-first via the updatedAt segment of the key; not perfectly LRU but
    // we don't need strict correctness — just bounded growth.
    keys.sort();
    for (let i = 0; i < keys.length - LS_MAX_ENTRIES + 1; i++) {
      const k = keys[i];
      if (k !== undefined) localStorage.removeItem(k);
    }
  } catch {
    /* noop */
  }
}

function previewCardSourceFromRaw(content: string): PreviewCardSource | null {
  return content.trim().length > 0 ? { content, path: inferPreviewSourcePath(content) } : null;
}

export function readPreviewSourceForCard(
  designId: string,
  updatedAt: string,
): Promise<PreviewCardSource | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  const key = requestKey(designId, updatedAt);
  const existing = inflightReads.get(key);
  if (existing !== undefined) return existing;

  const bridge = window.codesign;
  if (!bridge) return Promise.resolve(null);
  const read = resolveDesignPreviewSource({
    designId,
    read: bridge.files?.read,
    listSnapshots: bridge.snapshots.list,
    preferSnapshotSource: true,
  }).finally(() => {
    inflightReads.delete(key);
  });
  inflightReads.set(key, read);
  return read;
}

export function DesignCardPreview({ design }: DesignCardPreviewProps) {
  const livePreviewSource = useCodesignStore((s) => s.previewSourceByDesign[design.id]);
  const isGenerating = useCodesignStore((s) => s.generationByDesign[design.id] !== undefined);
  const [previewSource, setPreviewSource] = useState<PreviewCardSource | null>(() =>
    readCache(cacheKey(design.id, design.updatedAt)),
  );
  const [failed, setFailed] = useState(false);
  const [visible, setVisible] = useState(false);
  const [scale, setScale] = useState(0.22);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    const key = cacheKey(design.id, design.updatedAt);
    const liveSource =
      typeof livePreviewSource === 'string' ? previewCardSourceFromRaw(livePreviewSource) : null;
    if (liveSource !== null) {
      writeCache(key, liveSource);
      setPreviewSource(liveSource);
      setFailed(false);
      return;
    }
    const cached = readCache(key);
    setPreviewSource((current) => cached ?? current);
    setFailed(false);
  }, [design.id, design.updatedAt, livePreviewSource]);

  useEffect(() => {
    if (isGenerating) setFailed(false);
  }, [isGenerating]);

  // Mount the iframe only after the card has scrolled into (or near) the
  // viewport. Stops every card in the grid from paying the iframe-creation
  // cost on tab switch.
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            io.disconnect();
            break;
          }
        }
      },
      // Pre-mount a little above/below the viewport so scrolling feels instant.
      { root: hubScrollRootForCard(el), rootMargin: '320px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Keep the iframe scaled to fully cover the card so cream/white strips never
  // peek through on the right or bottom edges. Pick max(W/1280, H/960) so the
  // shorter axis still fills.
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let scheduled: { kind: 'raf' | 'timeout'; id: number } | null = null;
    const updateScale = () => {
      const rect = el.getBoundingClientRect();
      const w = rect.width;
      const h = rect.height;
      if (w <= 0 || h <= 0) return;
      const next = Math.max(w / 1280, h / 960);
      setScale((prev) => (Math.abs(prev - next) > 0.001 ? next : prev));
    };
    const scheduleScaleUpdate = () => {
      if (scheduled !== null) return;
      const flush = () => {
        scheduled = null;
        updateScale();
      };
      if (typeof window.requestAnimationFrame === 'function') {
        scheduled = { kind: 'raf', id: window.requestAnimationFrame(flush) };
      } else {
        scheduled = { kind: 'timeout', id: window.setTimeout(flush, 0) };
      }
    };
    const cancelScheduledScaleUpdate = () => {
      if (scheduled === null) return;
      if (scheduled.kind === 'raf') window.cancelAnimationFrame(scheduled.id);
      else window.clearTimeout(scheduled.id);
      scheduled = null;
    };
    updateScale();
    const ro = new ResizeObserver(scheduleScaleUpdate);
    ro.observe(el);
    return () => {
      ro.disconnect();
      cancelScheduledScaleUpdate();
    };
  }, []);

  useEffect(() => {
    if (!visible) return;
    const key = cacheKey(design.id, design.updatedAt);
    const cached = readCache(key);
    if (cached !== null) {
      setPreviewSource(cached);
      setFailed(false);
      return;
    }
    if (typeof window === 'undefined' || !window.codesign) return;
    let cancelled = false;
    void readPreviewSourceForCard(design.id, design.updatedAt)
      .then((result) => {
        if (cancelled || !mounted.current) return;
        if (result === null) {
          setFailed(!isGenerating);
          return;
        }
        writeCache(key, result);
        setPreviewSource(result);
        setFailed(false);
      })
      .catch(() => {
        if (!cancelled && mounted.current) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, design.id, design.updatedAt, isGenerating]);

  // JSX sources need React+Babel; script-driven HTML (Canvas, SVG+JS, vanilla
  // apps) also needs scripts for its initial frame. We pair allow-scripts with
  // a strict thumbnail CSP, overlay opt-out, and THUMBNAIL_FREEZE_SHIM so
  // animations, timers, and audio stay bounded after initial paint.
  const previewSourcePath = previewSource?.path ?? DEFAULT_SOURCE_ENTRY;
  const allowThumbnailScripts = useMemo(
    () => (previewSource ? needsThumbnailScripts(previewSource.content, previewSourcePath) : false),
    [previewSource, previewSourcePath],
  );
  const baseHref = useMemo(
    () =>
      workspaceBaseHrefForPreview(
        { id: design.id, workspacePath: design.workspacePath },
        previewSourcePath,
      ),
    [design.id, design.workspacePath, previewSourcePath],
  );
  const srcDoc = useMemo(() => {
    if (!previewSource) return null;
    const base = buildPreviewDocument(previewSource.content, {
      path: previewSourcePath,
      baseHref,
      overlay: false,
    });
    return injectThumbnailStyle(base, allowThumbnailScripts, baseHref);
  }, [allowThumbnailScripts, baseHref, previewSource, previewSourcePath]);

  return (
    <div ref={rootRef} className="absolute inset-0 overflow-hidden bg-white">
      {srcDoc ? (
        // Scale wrapper → iframe strategy: Chromium may defer script execution
        // for iframes with a direct CSS `transform: scale(...)` when the
        // post-transform visible size is tiny (hub thumbnails post-scale look
        // like ~280x211). Putting transform on a PARENT and letting the iframe
        // keep its natural 1280x960 matches PreviewPane's layout and lets the
        // renderer treat the iframe as full-size for execution scheduling.
        <div
          style={{
            width: '1280px',
            height: '960px',
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
          }}
        >
          <iframe
            key={allowThumbnailScripts ? 'scripted' : 'static'}
            title={design.name}
            sandbox={allowThumbnailScripts ? 'allow-scripts' : ''}
            srcDoc={srcDoc}
            className="pointer-events-none border-0"
            style={{ width: '1280px', height: '960px' }}
          />
        </div>
      ) : failed ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-[var(--space-2)] bg-[var(--color-background-secondary)] text-[var(--color-text-muted)]">
          <Plus className="w-5 h-5 opacity-40" strokeWidth={1.5} aria-hidden />
          <span
            className="text-[15px] italic opacity-70"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Untitled
          </span>
        </div>
      ) : (
        <div className="absolute inset-0 bg-[linear-gradient(110deg,var(--color-background-secondary)_0%,rgba(0,0,0,0.03)_40%,var(--color-background-secondary)_80%)] animate-pulse" />
      )}
    </div>
  );
}
