import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildPreviewDocument,
  buildStandaloneDocument,
  Easing,
  interpolate,
  isVideoLoopRange,
  isVideoMetaMessage,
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
  type VideoStateMessage,
} from './video-bridge';

type MessageListener = (event: { data: unknown }) => void;

interface InstalledVideoBridge {
  listeners: Map<string, MessageListener>;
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

  const fakeWindow: Record<string, unknown> = {
    location: { search },
    innerWidth: 1280,
    innerHeight: 720,
    parent: { postMessage },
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

    onMessage?.({ data: { __codesign: true, type: 'VIDEO_SEEK', frame: 75 } });
    expect(bridge.controller.getState().frame).toBe(75);
    expect(bridge.controller.getState().playing).toBe(false);
    expect(bridge.pauseAnim).toHaveBeenCalled();
    expect(bridge.animObj.currentTime).toBe(2500);

    onMessage?.({ data: { __codesign: true, type: 'VIDEO_PLAY' } });
    expect(bridge.controller.getState().playing).toBe(true);

    // Switching into comment mode automatically freezes the current frame.
    onMessage?.({ data: { __codesign: true, type: 'SET_MODE', mode: 'comment' } });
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
  });
});
