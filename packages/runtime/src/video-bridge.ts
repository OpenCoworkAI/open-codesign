/**
 * Deterministic frame-driven runtime and host postMessage bridge for Code-to-Video.
 *
 * Artifacts opt in by defining `VIDEO_CONFIG` (or calling `defineVideoConfig(...)`)
 * or invoking `useFrame()` / `useVideoConfig()`. Static and interactive web
 * artifacts that do not reference video primitives do not load this script.
 *
 * All animation primitives here are pure MIT-licensed implementations with zero
 * external dependencies, designed so the exact same JSX source works in:
 *   1. Interactive desktop preview (`PreviewPane` + `VideoTransportBar`)
 *   2. Self-contained playable HTML exports (`exportHtml`)
 *   3. Future headless frame-by-frame video encoders (`seekAndFlush(frame)`)
 */

export interface VideoSceneMeta {
  name: string;
  from: number;
  durationInFrames: number;
}

export interface VideoLoopRange {
  from: number;
  to: number;
}

export interface VideoConfigMeta {
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
  loop: boolean;
  scenes: VideoSceneMeta[];
}

export interface VideoMetaMessage {
  __codesign: true;
  type: 'VIDEO_META';
  meta: VideoConfigMeta;
}

export interface VideoStateMessage {
  __codesign: true;
  type: 'VIDEO_STATE';
  frame: number;
  playing: boolean;
  rate: number;
  loop: boolean;
  loopRange?: VideoLoopRange | null;
}

export type VideoCommandMessage =
  | { __codesign: true; type: 'VIDEO_PLAY' }
  | { __codesign: true; type: 'VIDEO_PAUSE' }
  | { __codesign: true; type: 'VIDEO_SEEK'; frame: number }
  | { __codesign: true; type: 'VIDEO_SET_RATE'; rate: number }
  | { __codesign: true; type: 'VIDEO_SET_LOOP'; loop: boolean }
  | { __codesign: true; type: 'VIDEO_SET_LOOP_RANGE'; range: VideoLoopRange | null }
  | { __codesign: true; type: 'VIDEO_QUERY' };

export type ExtrapolateMode = 'clamp' | 'extend' | 'identity';

export interface InterpolateOptions {
  extrapolateLeft?: ExtrapolateMode;
  extrapolateRight?: ExtrapolateMode;
  easing?: (t: number) => number;
}

export interface SpringConfig {
  damping?: number;
  stiffness?: number;
  mass?: number;
  overshootClamping?: boolean;
}

export interface SpringOptions {
  frame: number;
  fps: number;
  delay?: number;
  from?: number;
  to?: number;
  durationInFrames?: number;
  config?: SpringConfig;
}

const VIDEO_SIGNAL_RE =
  /\b(?:VIDEO_CONFIG|defineVideoConfig|useFrame|useGlobalFrame|useVideoConfig|CoDesignVideo)\b|<Sequence\b/;

export function needsVideoRuntime(source: string): boolean {
  return VIDEO_SIGNAL_RE.test(source);
}

function isFinitePositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isVideoSceneMeta(value: unknown): value is VideoSceneMeta {
  if (typeof value !== 'object' || value === null) return false;
  const s = value as Record<string, unknown>;
  return (
    typeof s['name'] === 'string' &&
    s['name'].length <= 120 &&
    typeof s['from'] === 'number' &&
    Number.isFinite(s['from']) &&
    s['from'] >= 0 &&
    isFinitePositive(s['durationInFrames'])
  );
}

export function isVideoConfigMeta(value: unknown): value is VideoConfigMeta {
  if (typeof value !== 'object' || value === null) return false;
  const m = value as Record<string, unknown>;
  return (
    isFinitePositive(m['width']) &&
    m['width'] >= 120 &&
    m['width'] <= 4096 &&
    isFinitePositive(m['height']) &&
    m['height'] >= 120 &&
    m['height'] <= 4096 &&
    isFinitePositive(m['fps']) &&
    m['fps'] >= 1 &&
    m['fps'] <= 120 &&
    isFinitePositive(m['durationInFrames']) &&
    m['durationInFrames'] >= 1 &&
    m['durationInFrames'] <= 36_000 &&
    typeof m['loop'] === 'boolean' &&
    Array.isArray(m['scenes']) &&
    m['scenes'].length <= 64 &&
    m['scenes'].every(isVideoSceneMeta)
  );
}

export function isVideoMetaMessage(data: unknown): data is VideoMetaMessage {
  if (typeof data !== 'object' || data === null) return false;
  const d = data as Record<string, unknown>;
  return d['__codesign'] === true && d['type'] === 'VIDEO_META' && isVideoConfigMeta(d['meta']);
}

export function isVideoLoopRange(value: unknown): value is VideoLoopRange {
  if (typeof value !== 'object' || value === null) return false;
  const r = value as Record<string, unknown>;
  return (
    typeof r['from'] === 'number' &&
    Number.isFinite(r['from']) &&
    r['from'] >= 0 &&
    typeof r['to'] === 'number' &&
    Number.isFinite(r['to']) &&
    r['to'] >= r['from']
  );
}

export function isVideoStateMessage(data: unknown): data is VideoStateMessage {
  if (typeof data !== 'object' || data === null) return false;
  const d = data as Record<string, unknown>;
  return (
    d['__codesign'] === true &&
    d['type'] === 'VIDEO_STATE' &&
    typeof d['frame'] === 'number' &&
    Number.isFinite(d['frame']) &&
    d['frame'] >= 0 &&
    typeof d['playing'] === 'boolean' &&
    typeof d['rate'] === 'number' &&
    Number.isFinite(d['rate']) &&
    d['rate'] > 0 &&
    typeof d['loop'] === 'boolean' &&
    (d['loopRange'] === undefined || d['loopRange'] === null || isVideoLoopRange(d['loopRange']))
  );
}

export const Easing = {
  linear: (t: number): number => t,
  easeIn: (t: number): number => t * t,
  easeOut: (t: number): number => 1 - (1 - t) * (1 - t),
  easeInOut: (t: number): number => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
  cubicIn: (t: number): number => t * t * t,
  cubicOut: (t: number): number => 1 - (1 - t) ** 3,
  cubicInOut: (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  backOut: (t: number): number => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
  },
} as const;

export function interpolate(
  input: number,
  inputRange: readonly number[],
  outputRange: readonly number[],
  options: InterpolateOptions = {},
): number {
  if (inputRange.length < 2 || inputRange.length !== outputRange.length) {
    throw new Error('interpolate requires matching inputRange and outputRange of length >= 2');
  }
  const extrapolateLeft = options.extrapolateLeft ?? 'clamp';
  const extrapolateRight = options.extrapolateRight ?? 'clamp';
  const easing = options.easing ?? Easing.linear;

  const firstIn = inputRange[0] ?? 0;
  const lastIn = inputRange[inputRange.length - 1] ?? 1;
  const firstOut = outputRange[0] ?? 0;
  const lastOut = outputRange[outputRange.length - 1] ?? 1;

  if (input <= firstIn) {
    if (extrapolateLeft === 'clamp') return firstOut;
    if (extrapolateLeft === 'identity') return input;
    const nextIn = inputRange[1] ?? firstIn + 1;
    const nextOut = outputRange[1] ?? firstOut;
    const span = nextIn - firstIn;
    if (span === 0) return firstOut;
    return firstOut + ((input - firstIn) / span) * (nextOut - firstOut);
  }

  if (input >= lastIn) {
    if (extrapolateRight === 'clamp') return lastOut;
    if (extrapolateRight === 'identity') return input;
    const prevIn = inputRange[inputRange.length - 2] ?? lastIn - 1;
    const prevOut = outputRange[outputRange.length - 2] ?? lastOut;
    const span = lastIn - prevIn;
    if (span === 0) return lastOut;
    return prevOut + ((input - prevIn) / span) * (lastOut - prevOut);
  }

  let segIndex = 0;
  for (let i = 1; i < inputRange.length; i += 1) {
    if (input <= (inputRange[i] ?? lastIn)) {
      segIndex = i - 1;
      break;
    }
  }
  const inStart = inputRange[segIndex] ?? firstIn;
  const inEnd = inputRange[segIndex + 1] ?? lastIn;
  const outStart = outputRange[segIndex] ?? firstOut;
  const outEnd = outputRange[segIndex + 1] ?? lastOut;
  const span = inEnd - inStart;
  if (span === 0) return outStart;
  const rawProgress = (input - inStart) / span;
  const eased = easing(Math.max(0, Math.min(1, rawProgress)));
  return outStart + eased * (outEnd - outStart);
}

export function spring(options: SpringOptions): number {
  const fps = Math.max(1, options.fps || 30);
  const delay = options.delay ?? 0;
  const from = options.from ?? 0;
  const to = options.to ?? 1;
  const localFrame = options.frame - delay;
  if (localFrame <= 0) return from;
  if (options.durationInFrames !== undefined && localFrame >= options.durationInFrames) {
    return to;
  }

  const damping = Math.max(0.1, options.config?.damping ?? 14);
  const stiffness = Math.max(1, options.config?.stiffness ?? 120);
  const mass = Math.max(0.1, options.config?.mass ?? 1);
  const overshootClamping = options.config?.overshootClamping ?? false;

  const totalSeconds = Math.min(10, localFrame / fps);
  const step = 1 / 240;
  let position = 0;
  let velocity = 0;
  let elapsed = 0;

  while (elapsed < totalSeconds) {
    const dt = Math.min(step, totalSeconds - elapsed);
    const springForce = -stiffness * (position - 1);
    const dampingForce = -damping * velocity;
    const acceleration = (springForce + dampingForce) / mass;
    velocity += acceleration * dt;
    position += velocity * dt;
    if (overshootClamping && position > 1) {
      position = 1;
      velocity = 0;
      break;
    }
    elapsed += dt;
  }

  return from + position * (to - from);
}

export function seededRandom(seed: number | string): number {
  let h = 2166136261 >>> 0;
  const str = String(seed);
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h += h << 13;
  h ^= h >>> 7;
  h += h << 3;
  h ^= h >>> 17;
  h += h << 5;
  return (h >>> 0) / 4294967296;
}

export const VIDEO_POST_COMPILE_HOOK =
  '\n;if (typeof VIDEO_CONFIG !== "undefined" && window.__codesign_video__ && typeof window.__codesign_video__.configure === "function") { window.__codesign_video__.configure(VIDEO_CONFIG); }';

export const VIDEO_BRIDGE_SETUP = `(function() {
  'use strict';
  if (window.__codesign_video__) return;
  var React = window.React || null;
  var ReactDOM = window.ReactDOM || null;

  var raf = typeof window.requestAnimationFrame === 'function'
    ? window.requestAnimationFrame.bind(window)
    : function(cb) { return setTimeout(function() { cb(Date.now()); }, 16); };
  var caf = typeof window.cancelAnimationFrame === 'function'
    ? window.cancelAnimationFrame.bind(window)
    : function(id) { clearTimeout(id); };

  var searchParams = null;
  try {
    searchParams = new URLSearchParams(window.location.search || '');
  } catch (_e) {
    searchParams = null;
  }
  function getParam(key) {
    return searchParams ? searchParams.get(key) : null;
  }

  var initialFrameParam = getParam('frame');
  var hasInitialFrame = initialFrameParam !== null && initialFrameParam !== '' && !isNaN(Number(initialFrameParam));
  var autoplayParam = getParam('autoplay');
  var loopParam = getParam('loop');
  var headless = Boolean(window.__CODESIGN_HEADLESS__) || getParam('headless') === '1';

  var defaultAutoplay = headless || hasInitialFrame
    ? false
    : autoplayParam === null
      ? true
      : autoplayParam !== '0' && autoplayParam !== 'false';

  var state = {
    meta: {
      width: 1280,
      height: 720,
      fps: 30,
      durationInFrames: 300,
      loop: loopParam === null ? true : loopParam !== '0' && loopParam !== 'false',
      scenes: []
    },
    configured: false,
    frame: hasInitialFrame ? Math.max(0, Math.floor(Number(initialFrameParam))) : 0,
    playing: defaultAutoplay,
    rate: 1,
    loopRange: null,
    rafId: null,
    lastTimestamp: 0,
    accumulatedMs: 0,
    lastStatePostTs: 0,
    frameListeners: new Set(),
    metaListeners: new Set(),
    stageListeners: new Set()
  };

  function clampNum(val, min, max, fallback) {
    var n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function normalizeLoopRange(rawRange, durationInFrames) {
    if (!rawRange || typeof rawRange !== 'object') return null;
    var maxFrame = Math.max(0, (durationInFrames || state.meta.durationInFrames) - 1);
    var from = Math.round(clampNum(rawRange.from, 0, maxFrame, 0));
    var to = Math.round(clampNum(rawRange.to, from, maxFrame, maxFrame));
    return { from: from, to: to };
  }

  function normalizeScenes(rawScenes, durationInFrames) {
    if (!Array.isArray(rawScenes)) return [];
    var out = [];
    for (var i = 0; i < rawScenes.length && out.length < 64; i++) {
      var item = rawScenes[i];
      if (!item || typeof item !== 'object') continue;
      var name = typeof item.name === 'string' && item.name.trim()
        ? item.name.trim().slice(0, 120)
        : 'Scene ' + (out.length + 1);
      var from = Math.floor(clampNum(item.from, 0, Math.max(0, durationInFrames - 1), 0));
      var dur = Math.floor(clampNum(item.durationInFrames, 1, durationInFrames, Math.max(1, durationInFrames - from)));
      out.push({ name: name, from: from, durationInFrames: dur });
    }
    return out;
  }

  function normalizeMeta(raw) {
    var src = raw && typeof raw === 'object' ? raw : {};
    var width = Math.round(clampNum(src.width, 120, 4096, 1280));
    var height = Math.round(clampNum(src.height, 120, 4096, 720));
    var fps = Math.round(clampNum(src.fps, 1, 120, 30));
    var durationInFrames = Math.max(1, Math.round(clampNum(src.durationInFrames, 1, 36000, 300)));
    var loop = loopParam !== null
      ? (loopParam !== '0' && loopParam !== 'false')
      : (typeof src.loop === 'boolean' ? src.loop : true);
    var scenes = normalizeScenes(src.scenes, durationInFrames);
    return {
      width: width,
      height: height,
      fps: fps,
      durationInFrames: durationInFrames,
      loop: loop,
      scenes: scenes
    };
  }

  function metaEqual(a, b) {
    if (!a || !b) return false;
    return (
      a.width === b.width &&
      a.height === b.height &&
      a.fps === b.fps &&
      a.durationInFrames === b.durationInFrames &&
      a.loop === b.loop &&
      JSON.stringify(a.scenes) === JSON.stringify(b.scenes)
    );
  }

  function postToHost(payload) {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(payload, '*');
      }
    } catch (_e) {
      /* ignore cross-frame post errors */
    }
  }

  function emitMeta() {
    postToHost({
      __codesign: true,
      type: 'VIDEO_META',
      meta: state.meta
    });
    state.stageListeners.forEach(function(fn) {
      try { fn(state.meta, getSnapshot()); } catch (_e) {}
    });
  }

  function emitState(force) {
    var now = (window.performance && performance.now) ? performance.now() : Date.now();
    if (!force && now - state.lastStatePostTs < 66) return;
    state.lastStatePostTs = now;
    postToHost({
      __codesign: true,
      type: 'VIDEO_STATE',
      frame: state.frame,
      playing: state.playing,
      rate: state.rate,
      loop: state.meta.loop,
      loopRange: state.loopRange
    });
    state.stageListeners.forEach(function(fn) {
      try { fn(state.meta, getSnapshot()); } catch (_e) {}
    });
  }

  function notifyFrame() {
    state.frameListeners.forEach(function(listener) {
      try { listener(); } catch (_e) {}
    });
  }

  function notifyMeta() {
    state.metaListeners.forEach(function(listener) {
      try { listener(); } catch (_e) {}
    });
  }

  function syncWebAnimations(frame) {
    if (typeof document.getAnimations !== 'function') return;
    var timeMs = (frame / state.meta.fps) * 1000;
    try {
      var anims = document.getAnimations();
      for (var i = 0; i < anims.length; i++) {
        var anim = anims[i];
        if (anim && anim.effect && anim.effect.target && anim.effect.target.closest && anim.effect.target.closest('[data-codesign-standalone-ui]')) {
          continue;
        }
        try {
          anim.pause();
          anim.currentTime = timeMs;
        } catch (_e2) {}
      }
    } catch (_e) {}
  }

  function applyViewportStageFit() {
    if (window.__CODESIGN_STANDALONE_PLAYER_ACTIVE__) return;
    var root = document.getElementById('root');
    if (!root) return;
    var vw = window.innerWidth || state.meta.width;
    var vh = window.innerHeight || state.meta.height;
    root.style.position = 'relative';
    root.style.overflow = 'hidden';
    if (Math.abs(vw - state.meta.width) <= 2 && Math.abs(vh - state.meta.height) <= 2) {
      root.style.width = '100%';
      root.style.height = '100%';
      root.style.transform = '';
      root.style.transformOrigin = '';
      root.style.margin = '0';
      return;
    }
    var scale = Math.min(vw / state.meta.width, vh / state.meta.height);
    var offsetX = Math.max(0, (vw - state.meta.width * scale) / 2);
    var offsetY = Math.max(0, (vh - state.meta.height * scale) / 2);
    document.body.style.overflow = 'hidden';
    root.style.width = state.meta.width + 'px';
    root.style.height = state.meta.height + 'px';
    root.style.transformOrigin = 'top left';
    root.style.transform = 'translate(' + offsetX.toFixed(2) + 'px, ' + offsetY.toFixed(2) + 'px) scale(' + scale.toFixed(5) + ')';
  }

  function stopLoop() {
    if (state.rafId !== null) {
      caf(state.rafId);
      state.rafId = null;
    }
    state.lastTimestamp = 0;
    state.accumulatedMs = 0;
  }

  function tick(ts) {
    if (!state.playing) {
      state.rafId = null;
      return;
    }
    if (!state.lastTimestamp) {
      state.lastTimestamp = ts;
    }
    var deltaMs = Math.min(100, Math.max(0, ts - state.lastTimestamp)) * state.rate;
    state.lastTimestamp = ts;
    state.accumulatedMs += deltaMs;
    var frameDurationMs = 1000 / state.meta.fps;

    if (state.accumulatedMs >= frameDurationMs) {
      var steps = Math.floor(state.accumulatedMs / frameDurationMs);
      state.accumulatedMs -= steps * frameDurationMs;
      var next = state.frame + steps;
      var maxFrame = Math.max(0, state.meta.durationInFrames - 1);
      if (state.loopRange) {
        var rangeFrom = state.loopRange.from;
        var rangeTo = state.loopRange.to;
        var span = Math.max(1, rangeTo - rangeFrom + 1);
        if (next > rangeTo || next < rangeFrom) {
          next = rangeFrom + (((next - rangeFrom) % span) + span) % span;
        }
      } else if (next > maxFrame) {
        if (state.meta.loop) {
          next = next % state.meta.durationInFrames;
        } else {
          next = maxFrame;
          state.playing = false;
          state.frame = next;
          stopLoop();
          notifyFrame();
          emitState(true);
          return;
        }
      }
      if (next !== state.frame) {
        state.frame = next;
        notifyFrame();
        emitState(false);
      }
    }
    state.rafId = raf(tick);
  }

  function startLoop() {
    if (state.rafId !== null || headless) return;
    state.lastTimestamp = 0;
    state.accumulatedMs = 0;
    state.rafId = raf(tick);
  }

  function getSnapshot() {
    return {
      frame: state.frame,
      playing: state.playing,
      rate: state.rate,
      loop: state.meta.loop,
      loopRange: state.loopRange
    };
  }

  function configure(rawConfig) {
    var next = normalizeMeta(rawConfig);
    var changed = !state.configured || !metaEqual(state.meta, next);
    state.meta = next;
    state.configured = true;
    if (state.loopRange) {
      state.loopRange = normalizeLoopRange(state.loopRange, next.durationInFrames);
    }
    if (state.frame >= next.durationInFrames) {
      state.frame = Math.max(0, next.durationInFrames - 1);
      notifyFrame();
    }
    applyViewportStageFit();
    if (changed) {
      notifyMeta();
      emitMeta();
      emitState(true);
    }
    if (state.playing) {
      startLoop();
    }
    return next;
  }

  function play() {
    if (headless) return;
    var maxFrame = Math.max(0, state.meta.durationInFrames - 1);
    if (state.loopRange) {
      if (state.frame < state.loopRange.from || state.frame > state.loopRange.to) {
        state.frame = state.loopRange.from;
        notifyFrame();
      }
    } else if (state.frame >= maxFrame && !state.meta.loop) {
      state.frame = 0;
      notifyFrame();
    }
    state.playing = true;
    startLoop();
    emitState(true);
  }

  function pause() {
    state.playing = false;
    stopLoop();
    emitState(true);
  }

  function commitFrameSync(clamped) {
    var applyFrame = function() {
      state.frame = clamped;
      notifyFrame();
    };
    if (ReactDOM && typeof ReactDOM.flushSync === 'function') {
      try {
        ReactDOM.flushSync(applyFrame);
      } catch (_e) {
        applyFrame();
      }
    } else {
      applyFrame();
    }
  }

  function seek(targetFrame) {
    var maxFrame = Math.max(0, state.meta.durationInFrames - 1);
    var clamped = Math.round(clampNum(targetFrame, 0, maxFrame, 0));
    if (clamped !== state.frame) {
      commitFrameSync(clamped);
    }
    syncWebAnimations(clamped);
    emitState(true);
    return clamped;
  }

  function setRate(nextRate) {
    state.rate = clampNum(nextRate, 0.25, 4, 1);
    emitState(true);
  }

  function setLoop(nextLoop) {
    state.meta = Object.assign({}, state.meta, { loop: Boolean(nextLoop) });
    notifyMeta();
    emitMeta();
    emitState(true);
  }

  function setLoopRange(rawRange) {
    state.loopRange = normalizeLoopRange(rawRange, state.meta.durationInFrames);
    if (state.loopRange && (state.frame < state.loopRange.from || state.frame > state.loopRange.to)) {
      commitFrameSync(state.loopRange.from);
      syncWebAnimations(state.loopRange.from);
    }
    emitState(true);
    return state.loopRange;
  }

  function seekAndFlush(targetFrame) {
    pause();
    var maxFrame = Math.max(0, state.meta.durationInFrames - 1);
    var clamped = Math.round(clampNum(targetFrame, 0, maxFrame, 0));
    var flush = function() {
      state.frame = clamped;
      notifyFrame();
    };
    if (ReactDOM && typeof ReactDOM.flushSync === 'function') {
      ReactDOM.flushSync(flush);
    } else {
      flush();
    }
    syncWebAnimations(clamped);
    return new Promise(function(resolve) {
      raf(function() {
        raf(function() {
          resolve(clamped);
        });
      });
    });
  }

  // --- MIT Animation Primitives ---
  var EasingObj = {
    linear: function(t) { return t; },
    easeIn: function(t) { return t * t; },
    easeOut: function(t) { return 1 - (1 - t) * (1 - t); },
    easeInOut: function(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; },
    cubicIn: function(t) { return t * t * t; },
    cubicOut: function(t) { return 1 - Math.pow(1 - t, 3); },
    cubicInOut: function(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; },
    backOut: function(t) {
      var c1 = 1.70158;
      var c3 = c1 + 1;
      return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    }
  };

  function interpolateFn(input, inputRange, outputRange, options) {
    if (!Array.isArray(inputRange) || !Array.isArray(outputRange) || inputRange.length < 2 || inputRange.length !== outputRange.length) {
      return Array.isArray(outputRange) && outputRange.length > 0 ? Number(outputRange[0]) || 0 : 0;
    }
    var opts = options || {};
    var extrapolateLeft = opts.extrapolateLeft || 'clamp';
    var extrapolateRight = opts.extrapolateRight || 'clamp';
    var easing = typeof opts.easing === 'function' ? opts.easing : EasingObj.linear;
    var firstIn = inputRange[0];
    var lastIn = inputRange[inputRange.length - 1];
    var firstOut = outputRange[0];
    var lastOut = outputRange[outputRange.length - 1];

    if (input <= firstIn) {
      if (extrapolateLeft === 'clamp') return firstOut;
      if (extrapolateLeft === 'identity') return input;
      var spanL = inputRange[1] - firstIn;
      return spanL === 0 ? firstOut : firstOut + ((input - firstIn) / spanL) * (outputRange[1] - firstOut);
    }
    if (input >= lastIn) {
      if (extrapolateRight === 'clamp') return lastOut;
      if (extrapolateRight === 'identity') return input;
      var prevIdx = inputRange.length - 2;
      var spanR = lastIn - inputRange[prevIdx];
      return spanR === 0 ? lastOut : outputRange[prevIdx] + ((input - inputRange[prevIdx]) / spanR) * (lastOut - outputRange[prevIdx]);
    }

    var seg = 0;
    for (var i = 1; i < inputRange.length; i++) {
      if (input <= inputRange[i]) {
        seg = i - 1;
        break;
      }
    }
    var inS = inputRange[seg];
    var inE = inputRange[seg + 1];
    var outS = outputRange[seg];
    var outE = outputRange[seg + 1];
    var span = inE - inS;
    if (span === 0) return outS;
    var p = Math.max(0, Math.min(1, (input - inS) / span));
    return outS + easing(p) * (outE - outS);
  }

  function springFn(options) {
    var opts = options || {};
    var fps = Math.max(1, Number(opts.fps) || state.meta.fps || 30);
    var delay = Number(opts.delay) || 0;
    var from = opts.from !== undefined ? Number(opts.from) : 0;
    var to = opts.to !== undefined ? Number(opts.to) : 1;
    var localFrame = (Number(opts.frame) || 0) - delay;
    if (localFrame <= 0) return from;
    if (opts.durationInFrames !== undefined && localFrame >= Number(opts.durationInFrames)) return to;

    var cfg = opts.config || {};
    var damping = Math.max(0.1, cfg.damping !== undefined ? Number(cfg.damping) : 14);
    var stiffness = Math.max(1, cfg.stiffness !== undefined ? Number(cfg.stiffness) : 120);
    var mass = Math.max(0.1, cfg.mass !== undefined ? Number(cfg.mass) : 1);
    var overshootClamping = Boolean(cfg.overshootClamping);

    var totalSeconds = Math.min(10, localFrame / fps);
    var step = 1 / 240;
    var pos = 0;
    var vel = 0;
    var t = 0;
    while (t < totalSeconds) {
      var dt = Math.min(step, totalSeconds - t);
      var acc = (-stiffness * (pos - 1) - damping * vel) / mass;
      vel += acc * dt;
      pos += vel * dt;
      if (overshootClamping && pos > 1) {
        pos = 1;
        break;
      }
      t += dt;
    }
    return from + pos * (to - from);
  }

  function seededRandomFn(seed) {
    var h = 2166136261 >>> 0;
    var s = String(seed);
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    h += h << 13;
    h ^= h >>> 7;
    h += h << 3;
    h ^= h >>> 17;
    h += h << 5;
    return (h >>> 0) / 4294967296;
  }

  var SequenceContext = React && typeof React.createContext === 'function'
    ? React.createContext({ offset: 0, durationInFrames: null })
    : null;

  function subscribeFrame(cb) {
    state.frameListeners.add(cb);
    return function() { state.frameListeners.delete(cb); };
  }
  function getRawFrame() {
    return state.frame;
  }
  function subscribeMeta(cb) {
    state.metaListeners.add(cb);
    return function() { state.metaListeners.delete(cb); };
  }
  function getRawMeta() {
    return state.meta;
  }

  function useGlobalFrame() {
    if (!React) return state.frame;
    if (typeof React.useSyncExternalStore === 'function') {
      return React.useSyncExternalStore(subscribeFrame, getRawFrame, getRawFrame);
    }
    var pair = React.useState(state.frame);
    var setFrame = pair[1];
    React.useEffect(function() {
      return subscribeFrame(function() { setFrame(state.frame); });
    }, []);
    return pair[0];
  }

  function useFrame() {
    var globalFrame = useGlobalFrame();
    var ctx = React && SequenceContext ? React.useContext(SequenceContext) : null;
    return Math.max(0, globalFrame - (ctx ? ctx.offset : 0));
  }

  function useVideoConfig() {
    var meta = React && typeof React.useSyncExternalStore === 'function'
      ? React.useSyncExternalStore(subscribeMeta, getRawMeta, getRawMeta)
      : state.meta;
    var ctx = React && SequenceContext ? React.useContext(SequenceContext) : null;
    if (ctx && typeof ctx.durationInFrames === 'number') {
      return {
        width: meta.width,
        height: meta.height,
        fps: meta.fps,
        durationInFrames: ctx.durationInFrames,
        totalDurationInFrames: meta.durationInFrames,
        loop: meta.loop,
        scenes: meta.scenes
      };
    }
    return {
      width: meta.width,
      height: meta.height,
      fps: meta.fps,
      durationInFrames: meta.durationInFrames,
      totalDurationInFrames: meta.durationInFrames,
      loop: meta.loop,
      scenes: meta.scenes
    };
  }

  function Sequence(props) {
    if (!React || !SequenceContext) return null;
    var globalFrame = useGlobalFrame();
    var parentCtx = React.useContext(SequenceContext);
    var parentOffset = parentCtx ? parentCtx.offset : 0;
    var from = Math.max(0, Math.floor(Number(props && props.from) || 0));
    var absStart = parentOffset + from;
    var hasDuration = props && props.durationInFrames !== undefined && props.durationInFrames !== null;
    var dur = hasDuration ? Math.max(1, Math.floor(Number(props.durationInFrames) || 1)) : null;

    if (globalFrame < absStart) return null;
    if (dur !== null && globalFrame >= absStart + dur) return null;

    var nextCtx = { offset: absStart, durationInFrames: dur };
    var content = React.createElement(
      SequenceContext.Provider,
      { value: nextCtx },
      props ? props.children : null
    );
    if (props && props.layout === 'none') {
      return content;
    }
    var baseStyle = {
      position: 'absolute',
      inset: 0,
      width: '100%',
      height: '100%'
    };
    var mergedStyle = props && props.style ? Object.assign({}, baseStyle, props.style) : baseStyle;
    return React.createElement(
      'div',
      {
        'data-codesign-sequence': (props && props.name) ? String(props.name) : undefined,
        'data-codesign-sequence-from': String(absStart),
        'data-codesign-sequence-duration': dur !== null ? String(dur) : undefined,
        className: props && props.className ? props.className : undefined,
        style: mergedStyle
      },
      content
    );
  }

  window.addEventListener('resize', applyViewportStageFit, { passive: true });

  window.addEventListener('message', function(event) {
    var d = event && event.data;
    if (!d || typeof d !== 'object' || d.__codesign !== true) return;
    switch (d.type) {
      case 'VIDEO_PLAY':
        play();
        break;
      case 'VIDEO_PAUSE':
        pause();
        break;
      case 'VIDEO_SEEK':
        pause();
        seek(d.frame);
        break;
      case 'VIDEO_SET_RATE':
        setRate(d.rate);
        break;
      case 'VIDEO_SET_LOOP':
        setLoop(d.loop);
        break;
      case 'VIDEO_SET_LOOP_RANGE':
        setLoopRange(d.range);
        break;
      case 'VIDEO_QUERY':
        emitMeta();
        emitState(true);
        break;
      case 'SET_MODE':
        if (d.mode === 'comment' && state.playing) {
          pause();
        }
        break;
      default:
        break;
    }
  });

  var controller = {
    configure: configure,
    play: play,
    pause: pause,
    seek: seek,
    seekAndFlush: seekAndFlush,
    setRate: setRate,
    setLoop: setLoop,
    setLoopRange: setLoopRange,
    getMeta: function() { return state.meta; },
    getState: getSnapshot,
    subscribeStage: function(fn) {
      state.stageListeners.add(fn);
      fn(state.meta, getSnapshot());
      return function() { state.stageListeners.delete(fn); };
    }
  };

  var api = {
    defineVideoConfig: configure,
    useFrame: useFrame,
    useGlobalFrame: useGlobalFrame,
    useVideoConfig: useVideoConfig,
    interpolate: interpolateFn,
    spring: springFn,
    Sequence: Sequence,
    seededRandom: seededRandomFn,
    Easing: EasingObj
  };

  window.__codesign_video__ = controller;
  window.CoDesignVideo = api;
  window.defineVideoConfig = configure;
  window.useFrame = useFrame;
  window.useGlobalFrame = useGlobalFrame;
  window.useVideoConfig = useVideoConfig;
  window.interpolate = interpolateFn;
  window.spring = springFn;
  window.Sequence = Sequence;
  window.seededRandom = seededRandomFn;
  window.Easing = EasingObj;

  setTimeout(function() {
    if (!state.configured) {
      if (typeof window.VIDEO_CONFIG === 'object' && window.VIDEO_CONFIG !== null) {
        configure(window.VIDEO_CONFIG);
      } else {
        configure(state.meta);
      }
    }
  }, 0);
})();`;
