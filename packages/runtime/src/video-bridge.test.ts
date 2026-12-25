import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildPreviewDocument,
  buildStandaloneDocument,
  Easing,
  interpolate,
  isVideoLoopRange,
  isVideoMetaMessage,
  isVideoStagesMessage,
  isVideoStateMessage,
  needsVideoRuntime,
  seededRandom,
  spring,
  VIDEO_STANDALONE_PLAYER_MARKER,
} from './index';
import {
  VIDEO_BRIDGE_SETUP,
  type VideoConfigMeta,
  type VideoLoopRange,
  type VideoStageEntry,
  type VideoStateMessage,
} from './video-bridge';

type MessageListener = (event: { data: unknown; source?: unknown }) => void;

interface InstalledVideoBridge {
  listeners: Map<string, MessageListener>;
  parent: { postMessage: ReturnType<typeof vi.fn> };
  postMessage: ReturnType<typeof vi.fn>;
  flushSync: ReturnType<typeof vi.fn>;
  pauseAnim: ReturnType<typeof vi.fn>;
  animObj: { currentTime: number; pause: ReturnType<typeof vi.fn>; effect: null };
  getLastRafCallback: () => ((ts: number) => void) | null;
  sequenceComponent: (props: Record<string, unknown>) => {
    type: unknown;
    props: Record<string, unknown>;
  } | null;
  controller: {
    configure: (cfg: Partial<VideoConfigMeta>) => VideoConfigMeta;
    play: () => void;
    pause: () => void;
    seek: (frame: number) => number;
    seekAndFlush: (frame: number) => Promise<number>;
    setRate: (rate: number) => void;
    setLoop: (loop: boolean) => void;
    setLoopRange: (range: VideoLoopRange | null) => VideoLoopRange | null;
    getMeta: () => VideoConfigMeta;
    getState: () => Omit<VideoStateMessage, '__codesign' | 'type'>;
  };
}

function installVideoBridge(search = ''): InstalledVideoBridge {
  const listeners = new Map<string, MessageListener>();
  const postMessage = vi.fn();
  const flushSync = vi.fn((fn: () => void) => fn());
  const pauseAnim = vi.fn();
  const animObj = { currentTime: 0, pause: pauseAnim, effect: null };
  const rootStyle: Record<string, string> = {};
  let lastRafCb: ((ts: number) => void) | null = null;

  const fakeParent = { postMessage };
  const fakeWindow: Record<string, unknown> = {
    location: { search },
    innerWidth: 1280,
    innerHeight: 720,
    parent: fakeParent,
    React: {
      createContext: (defaultValue: unknown) => ({
        Provider: 'SequenceProvider',
        _currentValue: defaultValue,
      }),
      useSyncExternalStore: (_sub: unknown, getSnap: () => unknown) => getSnap(),
      useContext: (ctx: { _currentValue: unknown }) => ctx._currentValue,
      createElement: (type: unknown, props: unknown, children: unknown) => ({
        type,
        props,
        children,
      }),
    },
    ReactDOM: {
      flushSync,
    },
    addEventListener: vi.fn((type: string, listener: MessageListener) => {
      listeners.set(type, listener);
    }),
    requestAnimationFrame: vi.fn((cb: (ts: number) => void) => {
      lastRafCb = cb;
      return 42;
    }),
    cancelAnimationFrame: vi.fn(),
  };

  const fakeDocument = {
    body: { style: {} },
    getElementById: vi.fn((id: string) => (id === 'root' ? { style: rootStyle } : null)),
    getAnimations: vi.fn(() => [animObj]),
  };

  vi.stubGlobal('window', fakeWindow);
  vi.stubGlobal('document', fakeDocument);

  new Function(VIDEO_BRIDGE_SETUP)();

  return {
    listeners,
    parent: fakeParent,
    postMessage,
    flushSync,
    pauseAnim,
    animObj,
    getLastRafCallback: () => lastRafCb,
    sequenceComponent: fakeWindow['Sequence'] as InstalledVideoBridge['sequenceComponent'],
    controller: fakeWindow['__codesign_video__'] as InstalledVideoBridge['controller'],
  };
}

describe('video runtime math & detection', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('detects video sources without false positives on ordinary React components', () => {
    expect(needsVideoRuntime('function App() { return <div>Static prototype</div>; }')).toBe(false);
    expect(needsVideoRuntime('const spring = 12; function interpolate() {}')).toBe(false);
    expect(needsVideoRuntime('const VIDEO_CONFIG = { fps: 30, durationInFrames: 180 };')).toBe(
      true,
    );
    expect(needsVideoRuntime('function App() { const f = useFrame(); return <div/>; }')).toBe(true);
    expect(
      needsVideoRuntime('<Sequence from={0} durationInFrames={60}><span>Intro</span></Sequence>'),
    ).toBe(true);
    expect(
      needsVideoRuntime(
        '<MotionStage id="hero" fps={30} durationInFrames={120}><span>Hero</span></MotionStage>',
      ),
    ).toBe(true);
  });

  it('interpolates piecewise ranges with safe clamping by default', () => {
    expect(interpolate(-10, [0, 30], [0, 100])).toBe(0);
    expect(interpolate(15, [0, 30], [0, 100])).toBe(50);
    expect(interpolate(99, [0, 30], [0, 100])).toBe(100);
    expect(interpolate(45, [0, 30], [0, 100], { extrapolateRight: 'extend' })).toBe(150);
    expect(interpolate(50, [0, 20, 80, 100], [0, 1, 1, 0])).toBe(1);
    expect(interpolate(90, [0, 20, 80, 100], [0, 1, 1, 0])).toBeCloseTo(0.5, 5);
    expect(interpolate(15, [0, 30], [0, 1], { easing: Easing.cubicOut })).toBeGreaterThan(0.8);
  });

  it('computes deterministic spring trajectories and respects delay/clamping', () => {
    expect(spring({ frame: 0, fps: 30 })).toBe(0);
    expect(spring({ frame: 10, fps: 30, delay: 15 })).toBe(0);
    const f12a = spring({ frame: 12, fps: 30 });
    const f12b = spring({ frame: 12, fps: 30 });
    expect(f12a).toBe(f12b);
    expect(f12a).toBeGreaterThan(0.4);
    const clamped = spring({
      frame: 25,
      fps: 30,
      config: { stiffness: 300, damping: 5, overshootClamping: true },
    });
    expect(clamped).toBeLessThanOrEqual(1);
    expect(spring({ frame: 90, fps: 30, from: 20, to: 120, durationInFrames: 60 })).toBe(120);
  });

  it('produces repeatable pseudo-random values in [0, 1)', () => {
    const a = seededRandom('particle-7');
    const b = seededRandom('particle-7');
    const c = seededRandom('particle-8');
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(1);
  });

  it('validates VIDEO_META and VIDEO_STATE message shapes', () => {
    expect(
      isVideoMetaMessage({
        __codesign: true,
        type: 'VIDEO_META',
        meta: {
          width: 1280,
          height: 720,
          fps: 30,
          durationInFrames: 360,
          loop: true,
          scenes: [{ name: 'Intro', from: 0, durationInFrames: 120 }],
        },
      }),
    ).toBe(true);
    expect(isVideoMetaMessage({ __codesign: true, type: 'VIDEO_META', meta: { fps: 0 } })).toBe(
      false,
    );
    expect(
      isVideoStateMessage({
        __codesign: true,
        type: 'VIDEO_STATE',
        frame: 42,
        playing: false,
        rate: 1.5,
        loop: true,
        loopRange: { from: 30, to: 89 },
      }),
    ).toBe(true);
    expect(isVideoLoopRange({ from: 30, to: 89 })).toBe(true);
    expect(isVideoLoopRange({ from: 90, to: 30 })).toBe(false);
    expect(
      isVideoStateMessage({
        __codesign: true,
        type: 'VIDEO_STATE',
        frame: 42,
        playing: false,
        rate: 1.5,
        loop: true,
        loopRange: { from: 90, to: 30 },
      }),
    ).toBe(false);

    // Embedded stages allow 0..4096 dimensions (responsive containers) and posterFrame
    expect(
      isVideoStagesMessage({
        __codesign: true,
        type: 'VIDEO_STAGES',
        stages: [
          {
            meta: {
              stageId: 'hero-demo',
              stageName: 'Hero Demo',
              mode: 'embedded',
              width: 0,
              height: 0,
              fps: 30,
              durationInFrames: 180,
              posterFrame: 90,
              loop: true,
              scenes: [],
            },
            state: {
              frame: 24,
              playing: true,
              rate: 1,
              loop: true,
              loopRange: null,
            },
          },
        ],
      }),
    ).toBe(true);

    // Full stages still require dimensions >= 120 and posterFrame < durationInFrames
    expect(
      isVideoStagesMessage({
        __codesign: true,
        type: 'VIDEO_STAGES',
        stages: [
          {
            meta: {
              stageId: 'root',
              mode: 'full',
              width: 80,
              height: 80,
              fps: 30,
              durationInFrames: 120,
              loop: true,
              scenes: [],
            },
            state: { frame: 0, playing: true, rate: 1, loop: true },
          },
        ],
      }),
    ).toBe(false);
    expect(
      isVideoMetaMessage({
        __codesign: true,
        type: 'VIDEO_META',
        meta: {
          stageId: 'hero',
          mode: 'embedded',
          width: 400,
          height: 300,
          fps: 30,
          durationInFrames: 120,
          posterFrame: 120,
          loop: true,
          scenes: [],
        },
      }),
    ).toBe(false);
  });
});

describe('video bridge host protocol & document injection', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('posts VIDEO_META on configure and responds to host seek/play/comment commands', () => {
    const bridge = installVideoBridge('?autoplay=0');
    bridge.controller.configure({
      width: 720,
      height: 1280,
      fps: 30,
      durationInFrames: 180,
      loop: false,
      scenes: [{ name: 'Reel Hook', from: 0, durationInFrames: 90 }],
    });

    expect(bridge.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        __codesign: true,
        type: 'VIDEO_META',
        meta: expect.objectContaining({ width: 720, height: 1280, durationInFrames: 180 }),
      }),
      '*',
    );

    const onMessage = bridge.listeners.get('message');
    expect(onMessage).toBeDefined();

    // Untrusted non-parent sources must be ignored (H4 trust boundary).
    onMessage?.({ source: {}, data: { __codesign: true, type: 'VIDEO_SEEK', frame: 99 } });
    expect(bridge.controller.getState().frame).toBe(0);

    onMessage?.({
      source: bridge.parent,
      data: { __codesign: true, type: 'VIDEO_SEEK', frame: 75 },
    });
    expect(bridge.controller.getState().frame).toBe(75);
    expect(bridge.controller.getState().playing).toBe(false);
    expect(bridge.pauseAnim).toHaveBeenCalled();
    expect(bridge.animObj.currentTime).toBe(2500);

    onMessage?.({ source: bridge.parent, data: { __codesign: true, type: 'VIDEO_PLAY' } });
    expect(bridge.controller.getState().playing).toBe(true);

    // Switching into comment mode automatically freezes the current frame.
    onMessage?.({
      source: bridge.parent,
      data: { __codesign: true, type: 'SET_MODE', mode: 'comment' },
    });
    expect(bridge.controller.getState().playing).toBe(false);

    // Switching into source-edit mode freezes playback and ignores VIDEO_PLAY until exited.
    onMessage?.({
      source: bridge.parent,
      data: { __codesign: true, type: 'SET_MODE', mode: 'source-edit' },
    });
    onMessage?.({ source: bridge.parent, data: { __codesign: true, type: 'VIDEO_PLAY' } });
    expect(bridge.controller.getState().playing).toBe(false);
  });

  it('loops within VIDEO_SET_LOOP_RANGE, flushes React synchronously on seek, and stamps Sequence bounds', () => {
    const bridge = installVideoBridge('?autoplay=0');
    bridge.controller.configure({
      width: 1280,
      height: 720,
      fps: 30,
      durationInFrames: 300,
      loop: false,
      scenes: [
        { name: 'Intro', from: 0, durationInFrames: 90 },
        { name: 'Metrics', from: 90, durationInFrames: 120 },
      ],
    });

    const onMessage = bridge.listeners.get('message');
    bridge.flushSync.mockClear();
    onMessage?.({
      source: bridge.parent,
      data: {
        __codesign: true,
        type: 'VIDEO_SET_LOOP_RANGE',
        range: { from: 90, to: 94 },
      },
    });
    // Frame was 0 (< 90), so setting loopRange jumps synchronously into range start.
    expect(bridge.flushSync).toHaveBeenCalledOnce();
    expect(bridge.controller.getState()).toMatchObject({
      frame: 90,
      loopRange: { from: 90, to: 94 },
    });

    const seqEl = bridge.sequenceComponent({
      name: 'Metrics',
      from: 90,
      durationInFrames: 120,
      children: null,
    });
    expect(seqEl?.props).toMatchObject({
      'data-codesign-sequence': 'Metrics',
      'data-codesign-sequence-from': '90',
      'data-codesign-sequence-duration': '120',
    });

    // Advance RAF ticks across the upper boundary (94 -> wraps back to 90 even when global loop=false).
    bridge.controller.seek(94);
    bridge.controller.play();
    const tick1 = bridge.getLastRafCallback();
    tick1?.(1000);
    const tick2 = bridge.getLastRafCallback();
    tick2?.(1040); // +40ms > 33.33ms (1 frame @ 30fps) -> wraps 94 + 1 => 90
    expect(bridge.controller.getState().frame).toBe(90);

    // Clearing loopRange restores normal timeline bounds.
    onMessage?.({
      source: bridge.parent,
      data: {
        __codesign: true,
        type: 'VIDEO_SET_LOOP_RANGE',
        range: null,
      },
    });
    expect(bridge.controller.getState().loopRange).toBeNull();
  });

  it('injects standalone player only into standalone video documents unless disabled', () => {
    const staticJsx = 'function App() { return <h1>Static Page</h1>; }';
    const videoJsx = `
      const VIDEO_CONFIG = { width: 1280, height: 720, fps: 30, durationInFrames: 240 };
      function App() { const f = useFrame(); return <div>Frame {f}</div>; }
    `;

    expect(buildPreviewDocument(staticJsx)).not.toContain('CODESIGN_VIDEO_RUNTIME');
    expect(buildStandaloneDocument(staticJsx)).not.toContain('CODESIGN_VIDEO_RUNTIME');

    const previewDoc = buildPreviewDocument(videoJsx);
    expect(previewDoc).toContain('CODESIGN_VIDEO_RUNTIME');
    expect(previewDoc).not.toContain(VIDEO_STANDALONE_PLAYER_MARKER);

    const standalonePlayable = buildStandaloneDocument(videoJsx);
    expect(standalonePlayable).toContain('CODESIGN_VIDEO_RUNTIME');
    expect(standalonePlayable).toContain(VIDEO_STANDALONE_PLAYER_MARKER);

    const standaloneChromeless = buildStandaloneDocument(videoJsx, { videoPlayer: false });
    expect(standaloneChromeless).toContain('CODESIGN_VIDEO_RUNTIME');
    expect(standaloneChromeless).not.toContain(VIDEO_STANDALONE_PLAYER_MARKER);

    // Mixed HTML with <MotionStage> also receives React/Babel + video runtime
    const mixedEmbeddedHtml =
      '<!doctype html><html><body><div id="root"></div><script type="text/babel">function App(){return <MotionStage id="hero" durationInFrames={90}><div/></MotionStage>;}</script></body></html>';
    const previewEmbeddedHtml = buildPreviewDocument(mixedEmbeddedHtml, { path: 'index.html' });
    expect(previewEmbeddedHtml).toContain('CODESIGN_JSX_RUNTIME');
    expect(previewEmbeddedHtml).toContain('CODESIGN_VIDEO_RUNTIME');
  });

  it('does not falsely hijack #root on startup when no VIDEO_CONFIG exists, and supports multi-stage targeting, scoped Web Animations, poster frames, and hot-swap cleanup', async () => {
    vi.useFakeTimers();
    const listeners = new Map<string, MessageListener>();
    const postMessage = vi.fn();
    const flushSync = vi.fn((fn: () => void) => fn());
    const rootStyle: Record<string, string> = {};
    const bodyStyle: Record<string, string> = {};
    const globalAnim = {
      currentTime: 0,
      pause: vi.fn(),
      effect: { target: { closest: () => null } },
    };
    const stage1Anim = { currentTime: 0, pause: vi.fn(), effect: null };
    const stage2Anim = { currentTime: 0, pause: vi.fn(), effect: null };
    const rafCallbacks: Array<(ts: number) => void> = [];

    type EffectFn = () => undefined | (() => void);
    const cleanups: Array<() => void> = [];
    const mountedRefs: Array<{ current: unknown }> = [];
    let currentRefIdx = 0;

    const fakeWindow: Record<string, unknown> = {
      location: { search: '?autoplay=0' },
      innerWidth: 1440,
      innerHeight: 900,
      parent: { postMessage },
      React: {
        createContext: (defaultValue: unknown) => ({
          Provider: 'CtxProvider',
          _currentValue: defaultValue,
        }),
        useRef: (init: unknown) => {
          const idx = currentRefIdx++;
          if (!mountedRefs[idx]) mountedRefs[idx] = { current: init };
          return mountedRefs[idx];
        },
        useLayoutEffect: (fn: EffectFn) => {
          const cleanup = fn();
          if (typeof cleanup === 'function') cleanups.push(cleanup);
        },
        useEffect: (fn: EffectFn) => {
          const cleanup = fn();
          if (typeof cleanup === 'function') cleanups.push(cleanup);
        },
        useSyncExternalStore: (_sub: unknown, getSnap: () => unknown) => getSnap(),
        useContext: (ctx: { _currentValue: unknown }) => ctx._currentValue,
        createElement: (type: unknown, props: unknown, ...children: unknown[]) => ({
          type,
          props,
          children,
        }),
      },
      ReactDOM: { flushSync },
      addEventListener: vi.fn((type: string, listener: MessageListener) => {
        listeners.set(type, listener);
      }),
      requestAnimationFrame: vi.fn((cb: (ts: number) => void) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      }),
      cancelAnimationFrame: vi.fn(),
    };

    const fakeDocument = {
      readyState: 'complete',
      body: { style: bodyStyle },
      getElementById: vi.fn((id: string) => (id === 'root' ? { style: rootStyle } : null)),
      getAnimations: vi.fn(() => [globalAnim]),
      addEventListener: vi.fn(),
    };

    vi.stubGlobal('window', fakeWindow);
    vi.stubGlobal('document', fakeDocument);

    new Function(VIDEO_BRIDGE_SETUP)();
    vi.runAllTimers();

    const ctrl = fakeWindow['__codesign_video__'] as {
      getStages: () => VideoStageEntry[];
      seekAndFlush: (frame: number, stageId?: string) => Promise<number>;
      seekAllToPosterFrames: () => Promise<Record<string, number>>;
      prepareHotSwap: () => void;
      configure: (cfg: Partial<VideoConfigMeta>) => VideoConfigMeta;
    };

    // No VIDEO_CONFIG and no <MotionStage> mounted yet -> zero stages, #root untouched!
    expect(ctrl.getStages()).toEqual([]);
    expect(rootStyle['transform']).toBeUndefined();
    expect(bodyStyle['overflow']).toBeUndefined();

    // Mount two embedded <MotionStage> instances (including duplicate id disambiguation)
    const MotionStage = fakeWindow['MotionStage'] as (props: Record<string, unknown>) => {
      props: Record<string, unknown>;
    };
    const el1 = {
      clientWidth: 480,
      clientHeight: 320,
      setAttribute: vi.fn(),
      removeAttribute: vi.fn(),
      getAnimations: vi.fn(() => [stage1Anim]),
    };
    const el2 = {
      clientWidth: 360,
      clientHeight: 240,
      setAttribute: vi.fn(),
      removeAttribute: vi.fn(),
      getAnimations: vi.fn(() => [stage2Anim]),
    };

    // Simulate first stage mount
    mountedRefs[1] = { current: el1 };
    currentRefIdx = 0;
    MotionStage({
      id: 'hero-demo',
      name: 'Hero Demo',
      fps: 30,
      durationInFrames: 180,
      posterFrame: 90,
      loop: true,
    });

    // Simulate second stage mount with colliding id -> disambiguated to hero-demo-2
    mountedRefs[3] = { current: el2 };
    currentRefIdx = 2;
    MotionStage({
      id: 'hero-demo',
      name: 'Secondary Widget',
      fps: 60,
      durationInFrames: 240,
      loop: true,
    });

    const stages = ctrl.getStages();
    expect(stages.map((s) => s.meta.stageId)).toEqual(['hero-demo', 'hero-demo-2']);
    expect(stages[0]?.meta).toMatchObject({
      mode: 'embedded',
      width: 480,
      height: 320,
      posterFrame: 90,
    });
    expect(el2.setAttribute).toHaveBeenCalledWith('data-codesign-motion-stage', 'hero-demo-2');
    // Embedded stages never lock #root!
    expect(rootStyle['transform']).toBeUndefined();
    expect(bodyStyle['overflow']).toBeUndefined();

    // Seek ONLY stage 1 -> only stage1Anim is synced; globalAnim and stage2Anim untouched!
    const onMessage = listeners.get('message');
    const fakeParent = fakeWindow['parent'];
    onMessage?.({
      source: fakeParent,
      data: { __codesign: true, type: 'VIDEO_SEEK', stageId: 'hero-demo', frame: 60 },
    });
    expect(ctrl.getStages()[0]?.state.frame).toBe(60);
    expect(ctrl.getStages()[1]?.state.frame).toBe(0);
    expect(stage1Anim.pause).toHaveBeenCalledOnce();
    expect(stage1Anim.currentTime).toBe(2000);
    expect(stage2Anim.pause).not.toHaveBeenCalled();
    expect(globalAnim.pause).not.toHaveBeenCalled();

    // Play both, then SET_MODE comment pauses ALL stages
    onMessage?.({
      source: fakeParent,
      data: { __codesign: true, type: 'VIDEO_PLAY', stageId: 'hero-demo' },
    });
    onMessage?.({
      source: fakeParent,
      data: { __codesign: true, type: 'VIDEO_PLAY', stageId: 'hero-demo-2' },
    });
    expect(ctrl.getStages().every((s) => s.state.playing)).toBe(true);
    onMessage?.({
      source: fakeParent,
      data: { __codesign: true, type: 'SET_MODE', mode: 'comment' },
    });
    expect(ctrl.getStages().every((s) => !s.state.playing)).toBe(true);

    // seekAllToPosterFrames resolves declared posterFrame (90) and fallback 40% (96)
    const posterPromise = ctrl.seekAllToPosterFrames();
    while (rafCallbacks.length > 0) rafCallbacks.shift()?.(16);
    const posterMap = await posterPromise;
    expect(posterMap).toEqual({ 'hero-demo': 90, 'hero-demo-2': 96 });

    // Hot-swap cleanup resets a full root stage and #root styles, and preserves embedded stage frames
    ctrl.configure({ width: 1280, height: 720, fps: 30, durationInFrames: 120 });
    expect(rootStyle['transform']).toContain('scale(');
    ctrl.prepareHotSwap();
    expect(rootStyle['transform']).toBe('');
    expect(ctrl.getStages().some((s) => s.meta.stageId === 'root')).toBe(false);

    // Unmounting all embedded stages emits empty VIDEO_STAGES
    postMessage.mockClear();
    for (const fn of cleanups) fn();
    expect(ctrl.getStages()).toEqual([]);
    expect(postMessage).toHaveBeenCalledWith(
      { __codesign: true, type: 'VIDEO_STAGES', stages: [] },
      '*',
    );

    // Re-mounting hero-demo immediately after prepareHotSwap restores its preserved frame (90)
    mountedRefs[5] = { current: el1 };
    currentRefIdx = 4;
    MotionStage({
      id: 'hero-demo',
      name: 'Hero Demo',
      fps: 30,
      durationInFrames: 180,
      posterFrame: 90,
      loop: true,
    });
    expect(ctrl.getStages()[0]?.state.frame).toBe(90);
    expect(ctrl.getStages()[0]?.state.playing).toBe(false);
    vi.useRealTimers();
  });

  it('preserves unnamed MotionStage identity, frames, and comment anchors across hot swaps with collision checks', () => {
    vi.useFakeTimers();
    const listeners = new Map<string, MessageListener>();
    const postMessage = vi.fn();
    const flushSync = vi.fn((fn: () => void) => fn());
    const cleanups: Array<() => void> = [];
    let mountedRefs: Array<{ current: unknown }> = [];
    let currentRefIdx = 0;

    const fakeWindow: Record<string, unknown> = {
      location: { search: '?autoplay=0' },
      innerWidth: 1280,
      innerHeight: 720,
      parent: { postMessage },
      React: {
        createContext: (defaultValue: unknown) => ({
          Provider: 'CtxProvider',
          _currentValue: defaultValue,
        }),
        useRef: (init: unknown) => {
          const idx = currentRefIdx++;
          if (!mountedRefs[idx]) mountedRefs[idx] = { current: init };
          return mountedRefs[idx];
        },
        useLayoutEffect: (fn: () => undefined | (() => void)) => {
          const cleanup = fn();
          if (typeof cleanup === 'function') cleanups.push(cleanup);
        },
        useEffect: (fn: () => undefined | (() => void)) => {
          const cleanup = fn();
          if (typeof cleanup === 'function') cleanups.push(cleanup);
        },
        useSyncExternalStore: (_sub: unknown, getSnap: () => unknown) => getSnap(),
        useContext: (ctx: { _currentValue: unknown }) => ctx._currentValue,
        createElement: (type: unknown, props: unknown, ...children: unknown[]) => ({
          type,
          props,
          children,
        }),
      },
      ReactDOM: { flushSync },
      addEventListener: vi.fn((type: string, listener: MessageListener) => {
        listeners.set(type, listener);
      }),
      requestAnimationFrame: vi.fn(() => 1),
      cancelAnimationFrame: vi.fn(),
    };

    const fakeDocument = {
      readyState: 'complete',
      body: { style: {} },
      getElementById: vi.fn(() => null),
      getAnimations: vi.fn(() => []),
      addEventListener: vi.fn(),
    };

    vi.stubGlobal('window', fakeWindow);
    vi.stubGlobal('document', fakeDocument);

    new Function(VIDEO_BRIDGE_SETUP)();
    vi.runAllTimers();

    const ctrl = fakeWindow['__codesign_video__'] as {
      getStages: () => VideoStageEntry[];
      getStageEntry: (id: string) => VideoStageEntry | null;
      seek: (frame: number, stageId?: string) => number;
      pause: (stageId?: string) => void;
      prepareHotSwap: (opts?: { preserveRoot?: boolean }) => void;
    };
    const MotionStage = fakeWindow['MotionStage'] as (props: Record<string, unknown>) => {
      props: Record<string, unknown>;
    };

    const makeEl = () => {
      const attrs = new Map<string, string>();
      return {
        clientWidth: 400,
        clientHeight: 240,
        attrs,
        setAttribute: vi.fn((k: string, v: string) => {
          attrs.set(k, v);
        }),
        removeAttribute: vi.fn((k: string) => {
          attrs.delete(k);
        }),
        getAnimations: vi.fn(() => []),
      };
    };

    const mountTree = (specs: Array<Record<string, unknown>>) => {
      mountedRefs = [];
      currentRefIdx = 0;
      const elements: Array<ReturnType<typeof makeEl>> = [];
      for (const spec of specs) {
        const el = makeEl();
        elements.push(el);
        mountedRefs[currentRefIdx + 1] = { current: el };
        MotionStage(spec);
      }
      return elements;
    };

    // Initial mount: unnamed #1, explicit hero (must not advance anonymous counter), unnamed #2
    const initialEls = mountTree([
      { fps: 30, durationInFrames: 180 },
      { id: 'hero', fps: 30, durationInFrames: 240 },
      { fps: 30, durationInFrames: 150 },
    ]);
    expect(ctrl.getStages().map((s) => s.meta.stageId)).toEqual(['stage-1', 'hero', 'stage-2']);
    expect(initialEls[0]?.attrs.get('data-codesign-motion-stage')).toBe('stage-1');
    expect(initialEls[1]?.attrs.get('data-codesign-motion-stage')).toBe('hero');
    expect(initialEls[2]?.attrs.get('data-codesign-motion-stage')).toBe('stage-2');

    // Seek and pause each stage
    ctrl.seek(88, 'stage-1');
    ctrl.pause('stage-1');
    ctrl.seek(123, 'hero');
    ctrl.pause('hero');
    ctrl.seek(42, 'stage-2');
    ctrl.pause('stage-2');

    // Hot swap: insert a new named stage at the top and remount the tree
    ctrl.prepareHotSwap();
    while (cleanups.length > 0) cleanups.shift()?.();
    const swappedEls = mountTree([
      { id: 'intro', fps: 30, durationInFrames: 120 },
      { fps: 30, durationInFrames: 180 },
      { id: 'hero', fps: 30, durationInFrames: 240 },
      { fps: 30, durationInFrames: 150 },
    ]);

    expect(ctrl.getStages().map((s) => s.meta.stageId)).toEqual([
      'intro',
      'stage-1',
      'hero',
      'stage-2',
    ]);
    expect(ctrl.getStageEntry('stage-1')?.state).toMatchObject({ frame: 88, playing: false });
    expect(ctrl.getStageEntry('hero')?.state).toMatchObject({ frame: 123, playing: false });
    expect(ctrl.getStageEntry('stage-2')?.state).toMatchObject({ frame: 42, playing: false });
    expect(ctrl.getStageEntry('intro')?.state).toMatchObject({ frame: 0, playing: false });
    expect(swappedEls[1]?.attrs.get('data-codesign-motion-stage')).toBe('stage-1');
    expect(swappedEls[3]?.attrs.get('data-codesign-motion-stage')).toBe('stage-2');

    // Collision check: explicit id="stage-1" alongside a newly colliding unnamed stage
    ctrl.prepareHotSwap();
    while (cleanups.length > 0) cleanups.shift()?.();
    mountTree([
      { id: 'stage-1', fps: 30, durationInFrames: 180 },
      { fps: 30, durationInFrames: 180 },
    ]);
    expect(ctrl.getStages().map((s) => s.meta.stageId)).toEqual(['stage-1', 'stage-1-2']);
    // Explicit stage-1 retains frame 88; newly colliding unnamed stage gets clean default frame 0
    expect(ctrl.getStageEntry('stage-1')?.state.frame).toBe(88);
    expect(ctrl.getStageEntry('stage-1-2')?.state.frame).toBe(0);
    vi.useRealTimers();
  });
});
