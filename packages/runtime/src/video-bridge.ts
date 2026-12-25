/**
 * Deterministic frame-driven runtime and host postMessage bridge for Code-to-Video
 * and localized embedded `<MotionStage>` components.
 *
 * Artifacts opt in by:
 *   - Defining `VIDEO_CONFIG` / calling `defineVideoConfig(...)` / calling
 *     `useFrame()` at the root (full-canvas timeline mode, `mode: 'full'`)
 *   - Rendering one or more `<MotionStage>` containers inside a normal page or
 *     poster (localized embedded mode, `mode: 'embedded'`, never hijacking `#root`)
 *
 * Static and interactive web artifacts that do not reference video primitives do
 * not load this script.
 *
 * All animation primitives here are pure MIT-licensed implementations with zero
 * external dependencies, designed so the exact same JSX source works in:
 *   1. Interactive desktop preview (`PreviewPane` / `FilesTabView` + `VideoTransportBar`)
 *   2. Self-contained playable HTML exports (`exportHtml`)
 *   3. Headless poster-frame and multi-frame capture (`seekAndFlush`, `seekAllToPosterFrames`)
 */

export type VideoStageMode = 'full' | 'embedded';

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
  stageId?: string | undefined;
  stageName?: string | undefined;
  mode?: VideoStageMode | undefined;
  posterFrame?: number | undefined;
}

export interface VideoStageStateSnapshot {
  frame: number;
  playing: boolean;
  rate: number;
  loop: boolean;
  loopRange?: VideoLoopRange | null | undefined;
}

export interface VideoStageEntry {
  meta: VideoConfigMeta;
  state: VideoStageStateSnapshot;
}

export interface VideoMetaMessage {
  __codesign: true;
  type: 'VIDEO_META';
  meta: VideoConfigMeta;
}

export interface VideoStateMessage {
  __codesign: true;
  type: 'VIDEO_STATE';
  stageId?: string | undefined;
  frame: number;
  playing: boolean;
  rate: number;
  loop: boolean;
  loopRange?: VideoLoopRange | null;
}

export interface VideoStagesMessage {
  __codesign: true;
  type: 'VIDEO_STAGES';
  stages: VideoStageEntry[];
}

export type VideoCommandMessage =
  | { __codesign: true; type: 'VIDEO_PLAY'; stageId?: string | undefined }
  | { __codesign: true; type: 'VIDEO_PAUSE'; stageId?: string | undefined }
  | { __codesign: true; type: 'VIDEO_SEEK'; frame: number; stageId?: string | undefined }
  | { __codesign: true; type: 'VIDEO_SET_RATE'; rate: number; stageId?: string | undefined }
  | { __codesign: true; type: 'VIDEO_SET_LOOP'; loop: boolean; stageId?: string | undefined }
  | {
      __codesign: true;
      type: 'VIDEO_SET_LOOP_RANGE';
      range: VideoLoopRange | null;
      stageId?: string | undefined;
    }
  | { __codesign: true; type: 'VIDEO_QUERY'; stageId?: string | undefined };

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
  /\b(?:VIDEO_CONFIG|defineVideoConfig|useFrame|useGlobalFrame|useVideoConfig|CoDesignVideo|MotionStage)\b|<(?:Sequence|MotionStage)\b/;

export function needsVideoRuntime(source: string): boolean {
  return VIDEO_SIGNAL_RE.test(source);
}

function isFinitePositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isValidStageId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length >= 1 &&
    value.length <= 120 &&
    !/[\r\n\0]/.test(value)
  );
}

function isValidStageName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length >= 1 &&
    value.length <= 120 &&
    !/[\r\n\0]/.test(value)
  );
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
  const mode = m['mode'];
  if (mode !== undefined && mode !== 'full' && mode !== 'embedded') return false;
  if (m['stageId'] !== undefined && !isValidStageId(m['stageId'])) return false;
  if (m['stageName'] !== undefined && !isValidStageName(m['stageName'])) {
    return false;
  }
  const minDimension = mode === 'embedded' ? 0 : 120;
  const validWidth =
    isFiniteNonNegative(m['width']) && m['width'] >= minDimension && m['width'] <= 4096;
  const validHeight =
    isFiniteNonNegative(m['height']) && m['height'] >= minDimension && m['height'] <= 4096;
  if (!validWidth || !validHeight) return false;
  if (
    !isFinitePositive(m['durationInFrames']) ||
    !Number.isInteger(m['durationInFrames']) ||
    m['durationInFrames'] < 1 ||
    m['durationInFrames'] > 36_000
  ) {
    return false;
  }
  if (
    m['posterFrame'] !== undefined &&
    (!isFiniteNonNegative(m['posterFrame']) ||
      !Number.isInteger(m['posterFrame']) ||
      m['posterFrame'] >= m['durationInFrames'])
  ) {
    return false;
  }
  return (
    isFinitePositive(m['fps']) &&
    m['fps'] >= 1 &&
    m['fps'] <= 120 &&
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

function isVideoStageStateSnapshot(value: unknown): value is VideoStageStateSnapshot {
  if (typeof value !== 'object' || value === null) return false;
  const d = value as Record<string, unknown>;
  return (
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

export function isVideoStateMessage(data: unknown): data is VideoStateMessage {
  if (typeof data !== 'object' || data === null) return false;
  const d = data as Record<string, unknown>;
  return (
    d['__codesign'] === true &&
    d['type'] === 'VIDEO_STATE' &&
    (d['stageId'] === undefined || isValidStageId(d['stageId'])) &&
    isVideoStageStateSnapshot(d)
  );
}

export function isVideoStagesMessage(data: unknown): data is VideoStagesMessage {
  if (typeof data !== 'object' || data === null) return false;
  const d = data as Record<string, unknown>;
  if (d['__codesign'] !== true || d['type'] !== 'VIDEO_STAGES' || !Array.isArray(d['stages'])) {
    return false;
  }
  if (d['stages'].length > 32) return false;
  return d['stages'].every((entry) => {
    if (typeof entry !== 'object' || entry === null) return false;
    const item = entry as Record<string, unknown>;
    return isVideoConfigMeta(item['meta']) && isVideoStageStateSnapshot(item['state']);
  });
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
  var parsedInitialFrame = hasInitialFrame ? Math.max(0, Math.floor(Number(initialFrameParam))) : 0;
  var autoplayParam = getParam('autoplay');
  var loopParam = getParam('loop');
  var headless = Boolean(window.__CODESIGN_HEADLESS__) || getParam('headless') === '1';

  var defaultAutoplay = headless || hasInitialFrame
    ? false
    : autoplayParam === null
      ? true
      : autoplayParam !== '0' && autoplayParam !== 'false';

  var ROOT_STAGE_ID = 'root';
  var autoStageSeq = 0;

  var registry = {
    stages: [],
    byId: Object.create(null),
    rootStage: null,
    rafId: null,
    lastEmitTs: 0,
    rootFitApplied: false,
    stagesListeners: new Set(),
    stageListeners: new Set(),
    standaloneListeners: new Set(),
    standaloneEmbeddedControls: false,
    pendingLazyRootNotify: false,
    interactionMode: 'default',
    hotSwapFrames: Object.create(null),
    hotSwapTimer: null
  };

  function subscribeStandaloneControls(cb) {
    registry.standaloneListeners.add(cb);
    return function() { registry.standaloneListeners.delete(cb); };
  }
  function getStandaloneEmbeddedControls() {
    return registry.standaloneEmbeddedControls || Boolean(window.__CODESIGN_STANDALONE_EMBEDDED_CONTROLS__);
  }
  function setStandaloneEmbeddedControls(enabled) {
    var next = Boolean(enabled);
    window.__CODESIGN_STANDALONE_EMBEDDED_CONTROLS__ = next;
    if (registry.standaloneEmbeddedControls === next) return;
    registry.standaloneEmbeddedControls = next;
    registry.standaloneListeners.forEach(function(cb) {
      try { cb(); } catch (_e) {}
    });
  }

  function clampNum(val, min, max, fallback) {
    var n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function sanitizeStageLabel(raw) {
    if (typeof raw !== 'string') return '';
    return raw.replace(/[\\r\\n\\t\\0]+/g, ' ').trim().slice(0, 120);
  }

  function hasExplicitStageId(raw, reserveEmbedded) {
    var cleaned = sanitizeStageLabel(raw);
    if (!cleaned.length) return false;
    if (reserveEmbedded && (cleaned === ROOT_STAGE_ID || cleaned === '*')) {
      return false;
    }
    return true;
  }

  function nextAnonymousStageId() {
    autoStageSeq += 1;
    return 'stage-' + autoStageSeq;
  }

  function sanitizeStageId(raw, fallback, reserveEmbedded) {
    var cleaned = sanitizeStageLabel(raw);
    if (cleaned.length > 0) {
      if (reserveEmbedded && (cleaned === ROOT_STAGE_ID || cleaned === '*')) {
        return fallback;
      }
      return cleaned;
    }
    return fallback;
  }

  function normalizeLoopRange(rawRange, durationInFrames) {
    if (!rawRange || typeof rawRange !== 'object') return null;
    var maxFrame = Math.max(0, (durationInFrames || 300) - 1);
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

  function normalizeMeta(raw, mode, stageId) {
    var src = raw && typeof raw === 'object' ? raw : {};
    var resolvedMode = mode === 'embedded' ? 'embedded' : 'full';
    var minDim = resolvedMode === 'embedded' ? 0 : 120;
    var defaultW = resolvedMode === 'embedded' ? 0 : 1280;
    var defaultH = resolvedMode === 'embedded' ? 0 : 720;
    var width = Math.round(clampNum(src.width, minDim, 4096, defaultW));
    var height = Math.round(clampNum(src.height, minDim, 4096, defaultH));
    var fps = Math.round(clampNum(src.fps, 1, 120, 30));
    var durationInFrames = Math.max(1, Math.round(clampNum(src.durationInFrames, 1, 36000, 300)));
    var loop = loopParam !== null
      ? (loopParam !== '0' && loopParam !== 'false')
      : (typeof src.loop === 'boolean' ? src.loop : true);
    var scenes = normalizeScenes(src.scenes, durationInFrames);
    var resolvedId = sanitizeStageId(
      stageId !== undefined ? stageId : src.stageId,
      ROOT_STAGE_ID,
      resolvedMode === 'embedded'
    );
    var rawName = typeof src.stageName === 'string' ? src.stageName : (typeof src.name === 'string' ? src.name : '');
    var stageName = sanitizeStageLabel(rawName);
    var meta = {
      width: width,
      height: height,
      fps: fps,
      durationInFrames: durationInFrames,
      loop: loop,
      scenes: scenes,
      stageId: resolvedId,
      mode: resolvedMode
    };
    if (stageName) {
      meta.stageName = stageName;
    }
    if (src.posterFrame !== undefined && src.posterFrame !== null && Number.isFinite(Number(src.posterFrame))) {
      meta.posterFrame = Math.floor(clampNum(src.posterFrame, 0, Math.max(0, durationInFrames - 1), 0));
    }
    return meta;
  }

  function metaEqual(a, b) {
    if (!a || !b) return false;
    return (
      a.width === b.width &&
      a.height === b.height &&
      a.fps === b.fps &&
      a.durationInFrames === b.durationInFrames &&
      a.loop === b.loop &&
      a.stageId === b.stageId &&
      a.stageName === b.stageName &&
      a.mode === b.mode &&
      a.posterFrame === b.posterFrame &&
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

  function isEditModePaused() {
    return registry.interactionMode === 'comment' || registry.interactionMode === 'source-edit';
  }

  function createStageController(initialRawMeta, mode, stageId) {
    var meta = normalizeMeta(initialRawMeta, mode, stageId);
    var initialFrame = 0;
    var initialPlaying = isEditModePaused() ? false : defaultAutoplay;
    var savedHotSwap = Object.prototype.hasOwnProperty.call(registry.hotSwapFrames, meta.stageId)
      ? registry.hotSwapFrames[meta.stageId]
      : null;
    if (savedHotSwap) {
      initialFrame = Math.min(Math.max(0, meta.durationInFrames - 1), Math.max(0, Math.round(savedHotSwap.frame)));
      initialPlaying = isEditModePaused() ? false : Boolean(savedHotSwap.playing);
    } else if (hasInitialFrame) {
      initialFrame = Math.min(Math.max(0, meta.durationInFrames - 1), parsedInitialFrame);
    } else if (headless && meta.posterFrame !== undefined) {
      initialFrame = meta.posterFrame;
    }

    var ctrl = {
      id: meta.stageId,
      mode: meta.mode,
      meta: meta,
      configured: false,
      registered: false,
      frame: initialFrame,
      playing: initialPlaying,
      rate: 1,
      loopRange: null,
      lastTimestamp: 0,
      accumulatedMs: 0,
      containerEl: null,
      frameListeners: new Set(),
      metaListeners: new Set(),
      subscribeFrame: null,
      getRawFrame: null,
      subscribeMeta: null,
      getRawMeta: null,
      getStateSnapshot: null
    };

    ctrl.subscribeFrame = function(cb) {
      ctrl.frameListeners.add(cb);
      return function() { ctrl.frameListeners.delete(cb); };
    };
    ctrl.getRawFrame = function() {
      return ctrl.frame;
    };
    ctrl.subscribeMeta = function(cb) {
      ctrl.metaListeners.add(cb);
      return function() { ctrl.metaListeners.delete(cb); };
    };
    ctrl.getRawMeta = function() {
      return ctrl.meta;
    };
    ctrl.getStateSnapshot = function() {
      return {
        frame: ctrl.frame,
        playing: ctrl.playing,
        rate: ctrl.rate,
        loop: ctrl.meta.loop,
        loopRange: ctrl.loopRange
      };
    };

    return ctrl;
  }

  function notifyStageFrame(ctrl) {
    ctrl.frameListeners.forEach(function(listener) {
      try { listener(); } catch (_e) {}
    });
  }

  function notifyStageMeta(ctrl) {
    ctrl.metaListeners.forEach(function(listener) {
      try { listener(); } catch (_e) {}
    });
  }

  function getStagesSnapshot() {
    var out = [];
    for (var i = 0; i < registry.stages.length; i++) {
      var st = registry.stages[i];
      out.push({
        meta: st.meta,
        state: st.getStateSnapshot()
      });
    }
    return out;
  }

  function getPrimaryStage() {
    if (registry.rootStage && registry.rootStage.registered) {
      return registry.rootStage;
    }
    return registry.stages.length > 0 ? registry.stages[0] : null;
  }

  function resolveStage(stageId) {
    if (typeof stageId === 'string' && stageId.length > 0) {
      return registry.byId[stageId] || null;
    }
    return getPrimaryStage();
  }

  function emitStages(force, changedStage, includeLegacyMeta) {
    var now = (window.performance && performance.now) ? performance.now() : Date.now();
    if (!force && now - registry.lastEmitTs < 66) return;
    registry.lastEmitTs = now;

    var snapshot = getStagesSnapshot();
    postToHost({
      __codesign: true,
      type: 'VIDEO_STAGES',
      stages: snapshot
    });

    // Backward-compatible VIDEO_META / VIDEO_STATE emissions for primary or explicitly changed stage.
    var legacyTarget = changedStage || getPrimaryStage();
    if (legacyTarget && legacyTarget.registered) {
      if (includeLegacyMeta) {
        postToHost({
          __codesign: true,
          type: 'VIDEO_META',
          meta: legacyTarget.meta
        });
      }
      var stSnap = legacyTarget.getStateSnapshot();
      postToHost({
        __codesign: true,
        type: 'VIDEO_STATE',
        stageId: legacyTarget.id,
        frame: stSnap.frame,
        playing: stSnap.playing,
        rate: stSnap.rate,
        loop: stSnap.loop,
        loopRange: stSnap.loopRange
      });
    }

    registry.stagesListeners.forEach(function(fn) {
      try { fn(snapshot); } catch (_e) {}
    });

    if (legacyTarget && legacyTarget.registered) {
      var primarySnap = legacyTarget.getStateSnapshot();
      registry.stageListeners.forEach(function(fn) {
        try { fn(legacyTarget.meta, primarySnap); } catch (_e) {}
      });
    }
  }

  function syncWebAnimationsForStage(ctrl, frame) {
    var timeMs = (frame / ctrl.meta.fps) * 1000;
    try {
      var anims = null;
      if (ctrl.mode === 'embedded') {
        if (!ctrl.containerEl) return;
        if (typeof ctrl.containerEl.getAnimations === 'function') {
          anims = ctrl.containerEl.getAnimations({ subtree: true });
        } else if (typeof document.getAnimations === 'function') {
          var all = document.getAnimations();
          anims = [];
          for (var j = 0; j < all.length; j++) {
            var candidate = all[j];
            var target = candidate && candidate.effect && candidate.effect.target;
            if (target && typeof ctrl.containerEl.contains === 'function' && ctrl.containerEl.contains(target)) {
              anims.push(candidate);
            }
          }
        }
      } else {
        if (typeof document.getAnimations !== 'function') return;
        anims = document.getAnimations();
      }
      if (!anims) return;
      for (var i = 0; i < anims.length; i++) {
        var anim = anims[i];
        var animTarget = anim && anim.effect && anim.effect.target;
        if (animTarget && typeof animTarget.closest === 'function') {
          if (animTarget.closest('[data-codesign-standalone-control]')) {
            continue;
          }
          if (ctrl.mode === 'full' && animTarget.closest('[data-codesign-motion-stage]')) {
            continue;
          }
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
    var rootStage = registry.rootStage;
    if (!rootStage || !rootStage.registered || rootStage.mode !== 'full') return;
    var root = document.getElementById('root');
    if (!root) return;
    var vw = window.innerWidth || rootStage.meta.width;
    var vh = window.innerHeight || rootStage.meta.height;
    registry.rootFitApplied = true;
    root.style.position = 'relative';
    root.style.overflow = 'hidden';
    if (Math.abs(vw - rootStage.meta.width) <= 2 && Math.abs(vh - rootStage.meta.height) <= 2) {
      root.style.width = '100%';
      root.style.height = '100%';
      root.style.transform = '';
      root.style.transformOrigin = '';
      root.style.margin = '0';
      return;
    }
    var scale = Math.min(vw / rootStage.meta.width, vh / rootStage.meta.height);
    var offsetX = Math.max(0, (vw - rootStage.meta.width * scale) / 2);
    var offsetY = Math.max(0, (vh - rootStage.meta.height * scale) / 2);
    if (document.body && document.body.style) {
      document.body.style.overflow = 'hidden';
    }
    root.style.width = rootStage.meta.width + 'px';
    root.style.height = rootStage.meta.height + 'px';
    root.style.transformOrigin = 'top left';
    root.style.transform = 'translate(' + offsetX.toFixed(2) + 'px, ' + offsetY.toFixed(2) + 'px) scale(' + scale.toFixed(5) + ')';
  }

  function resetViewportStageFit() {
    if (!registry.rootFitApplied) return;
    registry.rootFitApplied = false;
    var root = document.getElementById('root');
    if (root && root.style) {
      root.style.position = '';
      root.style.overflow = '';
      root.style.width = '';
      root.style.height = '';
      root.style.transform = '';
      root.style.transformOrigin = '';
      root.style.margin = '';
    }
    if (document.body && document.body.style) {
      document.body.style.overflow = '';
    }
  }

  function stopLoop() {
    if (registry.rafId !== null) {
      caf(registry.rafId);
      registry.rafId = null;
    }
    for (var i = 0; i < registry.stages.length; i++) {
      registry.stages[i].lastTimestamp = 0;
      registry.stages[i].accumulatedMs = 0;
    }
  }

  function hasAnyPlayingStage() {
    for (var i = 0; i < registry.stages.length; i++) {
      if (registry.stages[i].playing) return true;
    }
    return false;
  }

  function tickAll(ts) {
    var anyPlaying = false;
    var anyChanged = false;
    var forceEmit = false;
    var primaryChanged = null;

    for (var i = 0; i < registry.stages.length; i++) {
      var st = registry.stages[i];
      if (!st.playing) continue;
      if (!st.lastTimestamp) {
        st.lastTimestamp = ts;
      }
      var deltaMs = Math.min(100, Math.max(0, ts - st.lastTimestamp)) * st.rate;
      st.lastTimestamp = ts;
      st.accumulatedMs += deltaMs;
      var frameDurationMs = 1000 / st.meta.fps;

      if (st.accumulatedMs >= frameDurationMs) {
        var steps = Math.floor(st.accumulatedMs / frameDurationMs);
        st.accumulatedMs -= steps * frameDurationMs;
        var next = st.frame + steps;
        var maxFrame = Math.max(0, st.meta.durationInFrames - 1);
        if (st.loopRange) {
          var rangeFrom = st.loopRange.from;
          var rangeTo = st.loopRange.to;
          var span = Math.max(1, rangeTo - rangeFrom + 1);
          if (next > rangeTo || next < rangeFrom) {
            next = rangeFrom + (((next - rangeFrom) % span) + span) % span;
          }
        } else if (next > maxFrame) {
          if (st.meta.loop) {
            next = next % st.meta.durationInFrames;
          } else {
            next = maxFrame;
            st.playing = false;
            st.lastTimestamp = 0;
            st.accumulatedMs = 0;
            forceEmit = true;
          }
        }
        if (next !== st.frame) {
          st.frame = next;
          notifyStageFrame(st);
          anyChanged = true;
          if (st === getPrimaryStage()) {
            primaryChanged = st;
          }
        }
      }
      if (st.playing) {
        anyPlaying = true;
      }
    }

    if (anyChanged || forceEmit) {
      emitStages(forceEmit, primaryChanged || getPrimaryStage(), false);
    }

    if (anyPlaying && !headless) {
      registry.rafId = raf(tickAll);
    } else {
      registry.rafId = null;
    }
  }

  function ensureLoopRunning() {
    if (headless || registry.rafId !== null) return;
    if (!hasAnyPlayingStage()) return;
    registry.rafId = raf(tickAll);
  }

  function commitFrameSync(ctrl, clamped) {
    var applyFrame = function() {
      ctrl.frame = clamped;
      notifyStageFrame(ctrl);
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

  function allocateUniqueStageId(desiredId, ctrl) {
    var isFull = ctrl && ctrl.mode === 'full';
    var base = hasExplicitStageId(desiredId, !isFull)
      ? sanitizeStageLabel(desiredId)
      : (isFull ? ROOT_STAGE_ID : nextAnonymousStageId());
    if (!registry.byId[base] || registry.byId[base] === ctrl) {
      return base;
    }
    var suffix = 2;
    while (true) {
      var suffixStr = '-' + suffix;
      var candidate = base.slice(0, Math.max(1, 120 - suffixStr.length)) + suffixStr;
      if (!registry.byId[candidate] || registry.byId[candidate] === ctrl) {
        return candidate;
      }
      suffix += 1;
    }
  }

  function registerStage(desiredId, ctrl) {
    if (ctrl.registered && registry.byId[ctrl.id] === ctrl) {
      return ctrl.id;
    }
    var assignedId = allocateUniqueStageId(desiredId, ctrl);
    var idChanged = ctrl.id !== assignedId;
    ctrl.id = assignedId;
    if (ctrl.meta.stageId !== assignedId) {
      ctrl.meta = Object.assign({}, ctrl.meta, { stageId: assignedId });
    }
    if (Object.prototype.hasOwnProperty.call(registry.hotSwapFrames, assignedId)) {
      var saved = registry.hotSwapFrames[assignedId];
      delete registry.hotSwapFrames[assignedId];
      var maxFrame = Math.max(0, ctrl.meta.durationInFrames - 1);
      var nextFrame = Math.min(maxFrame, Math.max(0, Math.round(saved.frame)));
      var frameChanged = ctrl.frame !== nextFrame;
      ctrl.frame = nextFrame;
      ctrl.playing = isEditModePaused() ? false : Boolean(saved.playing);
      if (frameChanged) notifyStageFrame(ctrl);
      syncWebAnimationsForStage(ctrl, ctrl.frame);
    } else if (idChanged) {
      var resetFrame = hasInitialFrame
        ? Math.min(Math.max(0, ctrl.meta.durationInFrames - 1), parsedInitialFrame)
        : (headless && ctrl.meta.posterFrame !== undefined ? ctrl.meta.posterFrame : 0);
      if (ctrl.frame !== resetFrame) {
        ctrl.frame = resetFrame;
        notifyStageFrame(ctrl);
      }
      ctrl.playing = isEditModePaused() ? false : defaultAutoplay;
    } else if (isEditModePaused()) {
      ctrl.playing = false;
    }
    ctrl.registered = true;
    registry.byId[assignedId] = ctrl;
    if (ctrl.mode === 'full') {
      registry.stages.unshift(ctrl);
      registry.rootStage = ctrl;
    } else {
      registry.stages.push(ctrl);
    }
    if (ctrl.playing) {
      ensureLoopRunning();
    }
    return assignedId;
  }

  function unregisterStage(ctrl) {
    if (!ctrl || !ctrl.registered) return;
    if (registry.byId[ctrl.id] === ctrl) {
      delete registry.byId[ctrl.id];
    }
    var idx = registry.stages.indexOf(ctrl);
    if (idx >= 0) {
      registry.stages.splice(idx, 1);
    }
    ctrl.registered = false;
    ctrl.lastTimestamp = 0;
    ctrl.accumulatedMs = 0;
    if (registry.rootStage === ctrl) {
      registry.rootStage = null;
      resetViewportStageFit();
    }
    if (!hasAnyPlayingStage()) {
      stopLoop();
    }
    emitStages(true, getPrimaryStage(), true);
  }

  function ensureRootStage(rawConfig, fromRender) {
    var existed = registry.rootStage !== null && registry.rootStage.registered;
    var rootCtrl = registry.rootStage;
    if (!rootCtrl) {
      rootCtrl = createStageController(rawConfig, 'full', ROOT_STAGE_ID);
      registry.rootStage = rootCtrl;
    }
    if (!rootCtrl.registered) {
      registerStage(ROOT_STAGE_ID, rootCtrl);
    }
    if (rawConfig !== undefined) {
      var next = normalizeMeta(rawConfig, 'full', ROOT_STAGE_ID);
      var changed = !rootCtrl.configured || !metaEqual(rootCtrl.meta, next);
      rootCtrl.meta = next;
      rootCtrl.configured = true;
      if (rootCtrl.loopRange) {
        rootCtrl.loopRange = normalizeLoopRange(rootCtrl.loopRange, next.durationInFrames);
      }
      if (rootCtrl.frame >= next.durationInFrames) {
        rootCtrl.frame = Math.max(0, next.durationInFrames - 1);
        if (!fromRender) notifyStageFrame(rootCtrl);
      }
      if (headless && !hasInitialFrame && next.posterFrame !== undefined && !existed) {
        rootCtrl.frame = next.posterFrame;
      }
      if (!fromRender) {
        applyViewportStageFit();
        if (changed) {
          notifyStageMeta(rootCtrl);
          emitStages(true, rootCtrl, true);
        }
      }
    } else if (fromRender && !existed && !registry.pendingLazyRootNotify) {
      registry.pendingLazyRootNotify = true;
      setTimeout(function() {
        registry.pendingLazyRootNotify = false;
        if (registry.rootStage && registry.rootStage.registered) {
          applyViewportStageFit();
          emitStages(true, registry.rootStage, true);
        }
      }, 0);
    }
    if (rootCtrl.playing) {
      ensureLoopRunning();
    }
    return rootCtrl;
  }

  function configure(rawConfig) {
    var rootCtrl = ensureRootStage(rawConfig, false);
    return rootCtrl.meta;
  }

  function playStage(ctrl) {
    if (!ctrl || headless) return;
    var maxFrame = Math.max(0, ctrl.meta.durationInFrames - 1);
    if (ctrl.loopRange) {
      if (ctrl.frame < ctrl.loopRange.from || ctrl.frame > ctrl.loopRange.to) {
        ctrl.frame = ctrl.loopRange.from;
        notifyStageFrame(ctrl);
      }
    } else if (ctrl.frame >= maxFrame && !ctrl.meta.loop) {
      ctrl.frame = 0;
      notifyStageFrame(ctrl);
    }
    ctrl.playing = true;
    ctrl.lastTimestamp = 0;
    ctrl.accumulatedMs = 0;
    ensureLoopRunning();
    emitStages(true, ctrl, false);
  }

  function pauseStage(ctrl) {
    if (!ctrl) return;
    ctrl.playing = false;
    ctrl.lastTimestamp = 0;
    ctrl.accumulatedMs = 0;
    if (!hasAnyPlayingStage()) {
      stopLoop();
    }
    emitStages(true, ctrl, false);
  }

  function pauseAll() {
    var anyWasPlaying = false;
    for (var i = 0; i < registry.stages.length; i++) {
      if (registry.stages[i].playing) {
        anyWasPlaying = true;
      }
      registry.stages[i].playing = false;
      registry.stages[i].lastTimestamp = 0;
      registry.stages[i].accumulatedMs = 0;
    }
    stopLoop();
    if (anyWasPlaying || registry.stages.length > 0) {
      emitStages(true, getPrimaryStage(), false);
    }
  }

  function playAll() {
    if (headless) return;
    for (var i = 0; i < registry.stages.length; i++) {
      var st = registry.stages[i];
      st.playing = true;
      st.lastTimestamp = 0;
      st.accumulatedMs = 0;
    }
    ensureLoopRunning();
    emitStages(true, getPrimaryStage(), false);
  }

  function seekStage(ctrl, targetFrame) {
    if (!ctrl) return 0;
    var maxFrame = Math.max(0, ctrl.meta.durationInFrames - 1);
    var clamped = Math.round(clampNum(targetFrame, 0, maxFrame, 0));
    if (clamped !== ctrl.frame) {
      commitFrameSync(ctrl, clamped);
    }
    syncWebAnimationsForStage(ctrl, clamped);
    emitStages(true, ctrl, false);
    return clamped;
  }

  function setStageRate(ctrl, nextRate) {
    if (!ctrl) return;
    ctrl.rate = clampNum(nextRate, 0.25, 4, 1);
    emitStages(true, ctrl, false);
  }

  function setStageLoop(ctrl, nextLoop) {
    if (!ctrl) return;
    ctrl.meta = Object.assign({}, ctrl.meta, { loop: Boolean(nextLoop) });
    notifyStageMeta(ctrl);
    emitStages(true, ctrl, true);
  }

  function setStageLoopRange(ctrl, rawRange) {
    if (!ctrl) return null;
    ctrl.loopRange = normalizeLoopRange(rawRange, ctrl.meta.durationInFrames);
    if (ctrl.loopRange && (ctrl.frame < ctrl.loopRange.from || ctrl.frame > ctrl.loopRange.to)) {
      commitFrameSync(ctrl, ctrl.loopRange.from);
      syncWebAnimationsForStage(ctrl, ctrl.loopRange.from);
    }
    emitStages(true, ctrl, false);
    return ctrl.loopRange;
  }

  function play(stageId) {
    if (stageId === '*') {
      playAll();
      return;
    }
    var ctrl = resolveStage(stageId);
    if (!ctrl && stageId === undefined) ctrl = ensureRootStage(undefined, false);
    playStage(ctrl);
  }

  function pause(stageId) {
    if (stageId === '*') {
      pauseAll();
      return;
    }
    var ctrl = resolveStage(stageId);
    pauseStage(ctrl);
  }

  function seek(targetFrame, stageId) {
    var ctrl = resolveStage(stageId);
    if (!ctrl && stageId === undefined) ctrl = ensureRootStage(undefined, false);
    return seekStage(ctrl, targetFrame);
  }

  function setRate(nextRate, stageId) {
    var ctrl = resolveStage(stageId);
    setStageRate(ctrl, nextRate);
  }

  function setLoop(nextLoop, stageId) {
    var ctrl = resolveStage(stageId);
    setStageLoop(ctrl, nextLoop);
  }

  function setLoopRange(rawRange, stageId) {
    var ctrl = resolveStage(stageId);
    return setStageLoopRange(ctrl, rawRange);
  }

  function seekAndFlush(targetFrame, stageId) {
    var ctrl = resolveStage(stageId);
    if (!ctrl && stageId === undefined) ctrl = ensureRootStage(undefined, false);
    if (!ctrl) {
      return Promise.resolve(0);
    }
    pauseStage(ctrl);
    var maxFrame = Math.max(0, ctrl.meta.durationInFrames - 1);
    var clamped = Math.round(clampNum(targetFrame, 0, maxFrame, 0));
    var flush = function() {
      ctrl.frame = clamped;
      notifyStageFrame(ctrl);
    };
    if (ReactDOM && typeof ReactDOM.flushSync === 'function') {
      ReactDOM.flushSync(flush);
    } else {
      flush();
    }
    syncWebAnimationsForStage(ctrl, clamped);
    emitStages(true, ctrl, false);
    return new Promise(function(resolve) {
      raf(function() {
        raf(function() {
          resolve(clamped);
        });
      });
    });
  }

  function resolvePosterFrameForStage(ctrl) {
    var maxFrame = Math.max(0, ctrl.meta.durationInFrames - 1);
    if (ctrl.meta.posterFrame !== undefined) {
      return Math.min(maxFrame, Math.max(0, Math.round(ctrl.meta.posterFrame)));
    }
    return Math.min(maxFrame, Math.max(0, Math.round(ctrl.meta.durationInFrames * 0.4)));
  }

  function seekAllToPosterFrames() {
    pauseAll();
    var targets = Object.create(null);
    var applyAll = function() {
      for (var i = 0; i < registry.stages.length; i++) {
        var st = registry.stages[i];
        var target = resolvePosterFrameForStage(st);
        st.frame = target;
        targets[st.id] = target;
        notifyStageFrame(st);
      }
    };
    if (ReactDOM && typeof ReactDOM.flushSync === 'function') {
      ReactDOM.flushSync(applyAll);
    } else {
      applyAll();
    }
    for (var j = 0; j < registry.stages.length; j++) {
      var st2 = registry.stages[j];
      syncWebAnimationsForStage(st2, st2.frame);
    }
    emitStages(true, getPrimaryStage(), false);
    return new Promise(function(resolve) {
      raf(function() {
        raf(function() {
          resolve(targets);
        });
      });
    });
  }

  function prepareHotSwap(options) {
    var preserveRoot = Boolean(options && options.preserveRoot);
    var saved = Object.assign(Object.create(null), registry.hotSwapFrames);
    for (var i = 0; i < registry.stages.length; i++) {
      var st = registry.stages[i];
      if (!st || !st.id) continue;
      saved[st.id] = { frame: st.frame, playing: st.playing };
    }
    registry.hotSwapFrames = saved;
    autoStageSeq = 0;
    if (registry.hotSwapTimer !== null) {
      clearTimeout(registry.hotSwapTimer);
      registry.hotSwapTimer = null;
    }
    registry.hotSwapTimer = setTimeout(function() {
      registry.hotSwapFrames = Object.create(null);
      registry.hotSwapTimer = null;
    }, 2000);
    if (!preserveRoot) {
      if (registry.rootStage && registry.rootStage.registered) {
        unregisterStage(registry.rootStage);
      }
      registry.rootStage = null;
      resetViewportStageFit();
    }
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
    var primary = getPrimaryStage();
    var defaultFps = primary ? primary.meta.fps : 30;
    var fps = Math.max(1, Number(opts.fps) || defaultFps || 30);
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

  var ROOT_SEQUENCE_CTX = { offset: 0, durationInFrames: null };

  var SequenceContext = React && typeof React.createContext === 'function'
    ? React.createContext(ROOT_SEQUENCE_CTX)
    : null;

  var StageContext = React && typeof React.createContext === 'function'
    ? React.createContext(null)
    : null;

  function resolveHookStage() {
    var ctxStage = React && StageContext ? React.useContext(StageContext) : null;
    if (ctxStage) return ctxStage;
    return ensureRootStage(undefined, true);
  }

  function useStageFrame(ctrl) {
    if (!React) return ctrl.frame;
    if (typeof React.useSyncExternalStore === 'function') {
      return React.useSyncExternalStore(ctrl.subscribeFrame, ctrl.getRawFrame, ctrl.getRawFrame);
    }
    var pair = React.useState(ctrl.frame);
    var setFrame = pair[1];
    React.useEffect(function() {
      return ctrl.subscribeFrame(function() { setFrame(ctrl.frame); });
    }, [ctrl]);
    return pair[0];
  }

  function useStageMeta(ctrl) {
    if (!React) return ctrl.meta;
    if (typeof React.useSyncExternalStore === 'function') {
      return React.useSyncExternalStore(ctrl.subscribeMeta, ctrl.getRawMeta, ctrl.getRawMeta);
    }
    return ctrl.meta;
  }

  function useGlobalFrame() {
    var ctrl = resolveHookStage();
    return useStageFrame(ctrl);
  }

  function useFrame() {
    var globalFrame = useGlobalFrame();
    var ctx = React && SequenceContext ? React.useContext(SequenceContext) : null;
    return Math.max(0, globalFrame - (ctx ? ctx.offset : 0));
  }

  function useVideoConfig() {
    var ctrl = resolveHookStage();
    var meta = useStageMeta(ctrl);
    var ctx = React && SequenceContext ? React.useContext(SequenceContext) : null;
    var base = {
      width: meta.width,
      height: meta.height,
      fps: meta.fps,
      durationInFrames: ctx && typeof ctx.durationInFrames === 'number' ? ctx.durationInFrames : meta.durationInFrames,
      totalDurationInFrames: meta.durationInFrames,
      loop: meta.loop,
      scenes: meta.scenes,
      stageId: meta.stageId,
      mode: meta.mode
    };
    if (meta.stageName) base.stageName = meta.stageName;
    if (meta.posterFrame !== undefined) base.posterFrame = meta.posterFrame;
    return base;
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

  // Strictly avoid React.useMemo / React.useCallback / React.memo here so
  // TWEAKS_BRIDGE_SETUP never triggers live-tweak compatibility mode.
  function MotionStage(props) {
    if (!React || !StageContext || !SequenceContext) return null;
    var p = props || {};
    var useIsoLayoutEffect = typeof React.useLayoutEffect === 'function' ? React.useLayoutEffect : React.useEffect;

    var ctrlRef = React.useRef(null);
    var containerRef = React.useRef(null);
    var hasExplicitW = p.width !== undefined && p.width !== null && Number.isFinite(Number(p.width));
    var hasExplicitH = p.height !== undefined && p.height !== null && Number.isFinite(Number(p.height));

    if (!ctrlRef.current) {
      var initialId = hasExplicitStageId(p.id, true)
        ? sanitizeStageLabel(p.id)
        : nextAnonymousStageId();
      ctrlRef.current = createStageController({
        width: hasExplicitW ? Number(p.width) : 0,
        height: hasExplicitH ? Number(p.height) : 0,
        fps: p.fps,
        durationInFrames: p.durationInFrames,
        loop: p.loop,
        scenes: p.scenes,
        name: p.name,
        posterFrame: p.posterFrame
      }, 'embedded', initialId);
    }

    var ctrl = ctrlRef.current;

    useIsoLayoutEffect(function() {
      var wasRegistered = ctrl.registered;
      var requestedId = sanitizeStageId(p.id, ctrl.id, true);
      if (ctrl.registered && ctrl.id !== requestedId && !registry.byId[requestedId]) {
        delete registry.byId[ctrl.id];
        ctrl.id = requestedId;
        registry.byId[requestedId] = ctrl;
      } else if (!ctrl.registered) {
        registerStage(requestedId, ctrl);
      }
      ctrl.containerEl = containerRef.current;
      if (ctrl.containerEl && typeof ctrl.containerEl.setAttribute === 'function') {
        ctrl.containerEl.setAttribute('data-codesign-motion-stage', ctrl.id);
      }

      var measuredW = hasExplicitW
        ? Number(p.width)
        : (ctrl.containerEl && ctrl.containerEl.clientWidth ? Math.round(ctrl.containerEl.clientWidth) : ctrl.meta.width);
      var measuredH = hasExplicitH
        ? Number(p.height)
        : (ctrl.containerEl && ctrl.containerEl.clientHeight ? Math.round(ctrl.containerEl.clientHeight) : ctrl.meta.height);

      var nextMeta = normalizeMeta({
        width: measuredW,
        height: measuredH,
        fps: p.fps,
        durationInFrames: p.durationInFrames,
        loop: p.loop,
        scenes: p.scenes,
        name: p.name,
        posterFrame: p.posterFrame
      }, 'embedded', ctrl.id);

      var metaChanged = !ctrl.configured || !metaEqual(ctrl.meta, nextMeta);
      ctrl.meta = nextMeta;
      ctrl.configured = true;
      if (ctrl.containerEl && typeof ctrl.containerEl.setAttribute === 'function') {
        if (nextMeta.stageName) {
          ctrl.containerEl.setAttribute('data-codesign-stage-name', nextMeta.stageName);
        } else if (typeof ctrl.containerEl.removeAttribute === 'function') {
          ctrl.containerEl.removeAttribute('data-codesign-stage-name');
        }
      }
      if (ctrl.loopRange) {
        ctrl.loopRange = normalizeLoopRange(ctrl.loopRange, nextMeta.durationInFrames);
      }
      if (ctrl.frame >= nextMeta.durationInFrames) {
        ctrl.frame = Math.max(0, nextMeta.durationInFrames - 1);
        notifyStageFrame(ctrl);
      }
      if (metaChanged) {
        notifyStageMeta(ctrl);
      }
      if (!wasRegistered || metaChanged) {
        emitStages(true, ctrl, false);
      }
      if (ctrl.playing) {
        ensureLoopRunning();
      }
    });

    useIsoLayoutEffect(function() {
      var el = containerRef.current;
      var observer = null;
      if (el && (!hasExplicitW || !hasExplicitH) && typeof window.ResizeObserver === 'function') {
        observer = new window.ResizeObserver(function() {
          if (!ctrl.registered || !ctrl.containerEl) return;
          var nextW = hasExplicitW ? ctrl.meta.width : Math.round(clampNum(ctrl.containerEl.clientWidth, 0, 4096, 0));
          var nextH = hasExplicitH ? ctrl.meta.height : Math.round(clampNum(ctrl.containerEl.clientHeight, 0, 4096, 0));
          if (nextW !== ctrl.meta.width || nextH !== ctrl.meta.height) {
            ctrl.meta = Object.assign({}, ctrl.meta, { width: nextW, height: nextH });
            notifyStageMeta(ctrl);
            emitStages(false, ctrl, false);
          }
        });
        observer.observe(el);
      }
      return function() {
        if (observer) observer.disconnect();
      };
    }, [hasExplicitW, hasExplicitH]);

    useIsoLayoutEffect(function() {
      return function() {
        ctrl.containerEl = null;
        unregisterStage(ctrl);
      };
    }, []);

    var baseStyle = {
      position: 'relative',
      overflow: 'hidden'
    };
    if (hasExplicitW) baseStyle.width = Number(p.width);
    if (hasExplicitH) baseStyle.height = Number(p.height);
    var mergedStyle = p.style ? Object.assign({}, baseStyle, p.style) : baseStyle;

    var inner = React.createElement(
      StageContext.Provider,
      { value: ctrl },
      React.createElement(
        SequenceContext.Provider,
        { value: ROOT_SEQUENCE_CTX },
        p.children || null
      )
    );

    var embeddedControlsEnabled = React && typeof React.useSyncExternalStore === 'function'
      ? React.useSyncExternalStore(subscribeStandaloneControls, getStandaloneEmbeddedControls, getStandaloneEmbeddedControls)
      : getStandaloneEmbeddedControls();
    var showStandaloneToggle = embeddedControlsEnabled && !headless;
    var toggleButton = showStandaloneToggle
      ? React.createElement(EmbeddedStandaloneToggle, { ctrl: ctrl })
      : null;

    return React.createElement(
      'div',
      {
        ref: containerRef,
        'data-codesign-motion-stage': ctrl.id,
        'data-codesign-stage-name': ctrl.meta.stageName || undefined,
        className: p.className || undefined,
        style: mergedStyle
      },
      inner,
      toggleButton
    );
  }

  function EmbeddedStandaloneToggle(props) {
    var ctrl = props.ctrl;
    var pair = React.useState(ctrl.playing);
    var playing = pair[0];
    var setPlaying = pair[1];

    React.useEffect(function() {
      var listener = function() {
        setPlaying(ctrl.playing);
      };
      registry.stagesListeners.add(listener);
      return function() {
        registry.stagesListeners.delete(listener);
      };
    }, [ctrl]);

    return React.createElement(
      'button',
      {
        type: 'button',
        'data-codesign-standalone-ui': 'true',
        'data-codesign-standalone-control': 'true',
        'aria-label': playing ? 'Pause animation' : 'Play animation',
        onClick: function(e) {
          e.stopPropagation();
          if (ctrl.playing) pauseStage(ctrl);
          else playStage(ctrl);
        },
        style: {
          position: 'absolute',
          right: 10,
          bottom: 10,
          zIndex: 20,
          padding: '4px 10px',
          borderRadius: 999,
          border: '1px solid rgba(255,255,255,0.2)',
          background: 'rgba(13,17,26,0.72)',
          color: '#f8fafc',
          fontSize: 11,
          fontWeight: 600,
          lineHeight: 1.3,
          cursor: 'pointer',
          backdropFilter: 'blur(8px)'
        }
      },
      playing ? 'Pause' : 'Play'
    );
  }

  window.addEventListener('resize', applyViewportStageFit, { passive: true });

  window.addEventListener('message', function(event) {
    // Trust boundary: when embedded inside a parent host iframe, only accept
    // control commands originating from window.parent.
    var embedded = Boolean(window.parent && window.parent !== window);
    if (embedded && (!event || event.source !== window.parent)) return;
    var d = event && event.data;
    if (!d || typeof d !== 'object' || d.__codesign !== true) return;
    var stageId;
    if (d.stageId !== undefined) {
      if (typeof d.stageId !== 'string') return;
      var cleanedId = sanitizeStageLabel(d.stageId);
      if (!cleanedId) return;
      stageId = cleanedId;
    }
    switch (d.type) {
      case 'VIDEO_PLAY':
        if (registry.interactionMode === 'source-edit') return;
        play(stageId);
        break;
      case 'VIDEO_PAUSE':
        pause(stageId);
        break;
      case 'VIDEO_SEEK':
        if (typeof d.frame !== 'number' || !Number.isFinite(d.frame) || d.frame < 0) return;
        if (stageId !== undefined) {
          var seekTarget = resolveStage(stageId);
          if (seekTarget) {
            pauseStage(seekTarget);
            seekStage(seekTarget, d.frame);
          }
        } else {
          var primaryTarget = getPrimaryStage();
          if (primaryTarget) {
            pauseStage(primaryTarget);
            seekStage(primaryTarget, d.frame);
          }
        }
        break;
      case 'VIDEO_SET_RATE':
        if (typeof d.rate !== 'number' || !Number.isFinite(d.rate) || d.rate <= 0 || d.rate > 16) return;
        setRate(d.rate, stageId);
        break;
      case 'VIDEO_SET_LOOP':
        if (typeof d.loop !== 'boolean') return;
        setLoop(d.loop, stageId);
        break;
      case 'VIDEO_SET_LOOP_RANGE':
        if (d.range !== null && (typeof d.range !== 'object' || typeof d.range.from !== 'number' || typeof d.range.to !== 'number' || !Number.isFinite(d.range.from) || !Number.isFinite(d.range.to))) return;
        setLoopRange(d.range, stageId);
        break;
      case 'VIDEO_QUERY':
        emitStages(true, resolveStage(stageId) || getPrimaryStage(), true);
        break;
      case 'SET_MODE':
        if (d.mode === 'comment' || d.mode === 'source-edit' || d.mode === 'default') {
          registry.interactionMode = d.mode;
          if (d.mode === 'comment' || d.mode === 'source-edit') {
            pauseAll();
          }
        }
        break;
      default:
        break;
    }
  });

  var defaultEmptyMeta = normalizeMeta(null, 'full', ROOT_STAGE_ID);

  var controller = {
    configure: configure,
    play: play,
    pause: pause,
    pauseAll: pauseAll,
    seek: seek,
    seekAndFlush: seekAndFlush,
    seekAllToPosterFrames: seekAllToPosterFrames,
    setRate: setRate,
    setLoop: setLoop,
    setLoopRange: setLoopRange,
    prepareHotSwap: prepareHotSwap,
    setStandaloneEmbeddedControls: setStandaloneEmbeddedControls,
    getStageEntry: function(stageId) {
      if (typeof stageId !== 'string' || !stageId) return null;
      var target = registry.byId[stageId];
      if (!target || !target.registered) return null;
      return {
        meta: target.meta,
        state: target.getStateSnapshot()
      };
    },
    getMeta: function(stageId) {
      var target = resolveStage(stageId);
      return target ? target.meta : defaultEmptyMeta;
    },
    getState: function(stageId) {
      var target = resolveStage(stageId);
      return target ? target.getStateSnapshot() : {
        frame: 0,
        playing: false,
        rate: 1,
        loop: true,
        loopRange: null
      };
    },
    getStages: getStagesSnapshot,
    subscribeStages: function(fn) {
      registry.stagesListeners.add(fn);
      fn(getStagesSnapshot());
      return function() { registry.stagesListeners.delete(fn); };
    },
    subscribeStage: function(fn) {
      registry.stageListeners.add(fn);
      var primary = getPrimaryStage();
      if (primary) {
        fn(primary.meta, primary.getStateSnapshot());
      }
      return function() { registry.stageListeners.delete(fn); };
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
    MotionStage: MotionStage,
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
  window.MotionStage = MotionStage;
  window.seededRandom = seededRandomFn;
  window.Easing = EasingObj;

  function detectWindowVideoConfig() {
    if ((!registry.rootStage || !registry.rootStage.configured) &&
        typeof window.VIDEO_CONFIG === 'object' &&
        window.VIDEO_CONFIG !== null) {
      configure(window.VIDEO_CONFIG);
    }
  }

  setTimeout(detectWindowVideoConfig, 0);
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function' && document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', detectWindowVideoConfig, { once: true });
  }
})();`;
