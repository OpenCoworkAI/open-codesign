import { afterEach, describe, expect, it, vi } from 'vitest';
import { isIframeErrorMessage } from './iframe-errors';
import {
  isTweakCompatibilityNotice,
  TWEAKS_BRIDGE_LISTENER,
  TWEAKS_BRIDGE_SETUP,
} from './tweaks-bridge';
import { VIDEO_BRIDGE_SETUP, type VideoStageEntry } from './video-bridge';

type MessageListener = (event: { data: unknown }) => void;

function installTweaksBridge() {
  const listeners = new Map<string, MessageListener>();
  const setProperty = vi.fn();
  const transform = vi.fn();
  const render = vi.fn();
  const useMemo = vi.fn((factory: () => unknown, _dependencies: unknown[]) => factory());
  const useCallback = vi.fn((callback: () => unknown, _dependencies: unknown[]) => callback);
  const fakeWindow = {
    Babel: { transform },
    parent: { postMessage: vi.fn() },
    React: {
      useMemo,
      useCallback,
      isValidElement: (value: unknown) => typeof value === 'object' && value !== null,
      cloneElement: vi.fn((element: object) => ({ ...element })),
    },
    ReactDOM: {
      createRoot: vi.fn(() => ({ render })),
    },
    addEventListener: vi.fn((type: string, listener: MessageListener) => {
      listeners.set(type, listener);
    }),
    requestAnimationFrame: vi.fn((callback: () => void) => {
      callback();
      return 1;
    }),
  };
  const fakeDocument = {
    documentElement: {
      style: { setProperty },
    },
  };
  vi.stubGlobal('window', fakeWindow);
  vi.stubGlobal('document', fakeDocument);

  new Function(TWEAKS_BRIDGE_SETUP)();
  new Function(TWEAKS_BRIDGE_LISTENER)();

  return {
    listeners,
    setProperty,
    transform,
    render,
    useMemo,
    useCallback,
    window: fakeWindow as typeof fakeWindow & {
      __codesign_tweaks__: {
        applyInitial: (source: string) => void;
        resetForSwap: () => void;
        tokens: Record<string, string>;
        runModule: (run: () => void) => void;
      };
    },
  };
}

describe('tweaks bridge', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('hydrates initial EDITMODE tokens into canonical CSS custom properties', () => {
    const bridge = installTweaksBridge();

    bridge.window.__codesign_tweaks__.applyInitial(
      'const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{"accentColor":"#f97316","density":1.25,"darkMode":false}/*EDITMODE-END*/;',
    );

    expect(bridge.setProperty).toHaveBeenCalledWith('--ocd-tweak-accent-color', '#f97316');
    expect(bridge.setProperty).toHaveBeenCalledWith('--ocd-tweak-density', '1.25');
    expect(bridge.setProperty).toHaveBeenCalledWith('--ocd-tweak-dark-mode', '0');
  });

  it('applies live updates without invoking Babel', () => {
    const bridge = installTweaksBridge();
    const listener = bridge.listeners.get('message');
    const root = bridge.window.ReactDOM.createRoot();
    const component = () => null;
    const element = { type: component, key: 'stable', props: {} };
    root.render(element);
    expect(listener).toBeDefined();

    listener?.({
      data: {
        type: 'codesign:tweaks:update',
        tokens: { accentColor: '#0ea5e9', radiusBase: '12px', enabled: true },
      },
    });

    expect(bridge.setProperty).toHaveBeenCalledWith('--ocd-tweak-accent-color', '#0ea5e9');
    expect(bridge.setProperty).toHaveBeenCalledWith('--ocd-tweak-radius-base', '12px');
    expect(bridge.setProperty).toHaveBeenCalledWith('--ocd-tweak-enabled', '1');
    expect(bridge.render).toHaveBeenCalledTimes(2);
    expect(bridge.render.mock.calls[1]?.[0]).toEqual(element);
    expect(bridge.render.mock.calls[1]?.[0]).not.toBe(element);
    expect(bridge.render.mock.calls[1]?.[0].type).toBe(component);
    expect(bridge.window.React.cloneElement).toHaveBeenCalledExactlyOnceWith(element);
    expect(bridge.transform).not.toHaveBeenCalled();
  });

  it('retains a cloneable token object and reports fallback once without an iframe error', () => {
    const bridge = installTweaksBridge();
    const api = bridge.window.__codesign_tweaks__;
    api.applyInitial('/*EDITMODE-BEGIN*/{"heading":"Original"}/*EDITMODE-END*/');
    const tokens = api.tokens;
    const root = bridge.window.ReactDOM.createRoot();
    const run = vi.fn(() => root.render({ type: () => null, props: structuredClone(api.tokens) }));
    api.runModule(run);
    expect(bridge.window.parent.postMessage).not.toHaveBeenCalled();
    const listener = bridge.listeners.get('message');
    listener?.({ data: { type: 'codesign:tweaks:update', tokens: { heading: 'Original' } } });
    expect(run).toHaveBeenCalledOnce();
    for (const heading of ['First', 'Second']) {
      listener?.({ data: { type: 'codesign:tweaks:update', tokens: { heading } } });
    }
    expect(api.tokens).toBe(tokens);
    expect(structuredClone(api.tokens)).toEqual({ heading: 'Second' });
    expect(run).toHaveBeenCalledTimes(3);
    expect(bridge.window.parent.postMessage).toHaveBeenCalledOnce();
    const notice = bridge.window.parent.postMessage.mock.calls[0]?.[0];
    expect(isTweakCompatibilityNotice(notice)).toBe(true);
    expect(isIframeErrorMessage(notice)).toBe(false);
  });

  it('rejects malformed compatibility notices', () => {
    for (const data of [
      null,
      {},
      { type: 'IFRAME_ERROR', message: 'wrong type' },
      {
        type: 'codesign:tweaks:compatibility',
        message: 42,
      },
    ])
      expect(isTweakCompatibilityNotice(data)).toBe(false);
  });

  it.each([
    'useMemo',
    'useCallback',
  ] as const)('forwards %s unchanged and reports conservative replay only on changed tokens', (hook) => {
    const bridge = installTweaksBridge();
    const api = bridge.window.__codesign_tweaks__;
    api.applyInitial('/*EDITMODE-BEGIN*/{"heading":"Original"}/*EDITMODE-END*/');
    const root = bridge.window.ReactDOM.createRoot();
    const run = vi.fn(() => root.render({ type: () => null, props: {} }));
    api.runModule(run);
    const captured = api.tokens['heading'];
    const factory = vi.fn(() => captured);
    const dependencies: unknown[] = [];
    const result = bridge.window.React[hook](factory, dependencies);
    expect(bridge[hook]).toHaveBeenCalledExactlyOnceWith(factory, dependencies);
    expect(result).toBe(hook === 'useMemo' ? captured : factory);
    expect(factory).toHaveBeenCalledTimes(hook === 'useMemo' ? 1 : 0);
    expect(bridge.window.parent.postMessage).not.toHaveBeenCalled();
    for (const heading of ['Original', 'First', 'Second']) {
      bridge.listeners.get('message')?.({
        data: { type: 'codesign:tweaks:update', tokens: { heading } },
      });
    }
    expect(run).toHaveBeenCalledTimes(3);
    expect(bridge.window.parent.postMessage).toHaveBeenCalledOnce();
    const notice = bridge.window.parent.postMessage.mock.calls[0]?.[0];
    expect(isTweakCompatibilityNotice(notice)).toBe(true);
    expect(isIframeErrorMessage(notice)).toBe(false);
  });

  it('resets replay state for hot swaps while keeping root and tokens intact', () => {
    const bridge = installTweaksBridge();
    const api = bridge.window.__codesign_tweaks__;
    api.applyInitial('/*EDITMODE-BEGIN*/{"accent":"#111"}/*EDITMODE-END*/');
    const root = bridge.window.ReactDOM.createRoot();
    const firstComp = () => null;
    api.runModule(() => {
      bridge.window.React.useMemo(() => 1, []);
      root.render({ type: firstComp, props: {} });
    });

    api.resetForSwap();
    const secondComp = () => null;
    const secondRun = vi.fn(() => root.render({ type: secondComp, props: {} }));
    api.runModule(secondRun);

    // Updating tokens after swap clones the swapped element without triggering compatibility replay.
    bridge.listeners.get('message')?.({
      data: { type: 'codesign:tweaks:update', tokens: { accent: '#222' } },
    });
    expect(secondRun).toHaveBeenCalledOnce();
    expect(bridge.render.mock.calls.at(-1)?.[0]?.type).toBe(secondComp);
    expect(bridge.window.parent.postMessage).not.toHaveBeenCalled();
  });

  it('preserves paused MotionStage frames, unnamed stage IDs, and surviving root across compatibility replay', () => {
    vi.useFakeTimers();
    const listeners = new Map<
      string,
      Array<(event: { source?: unknown; data: unknown }) => void>
    >();
    const setProperty = vi.fn();
    const postMessage = vi.fn();
    const cleanups: Array<() => void> = [];
    const rafCallbacks = new Map<number, (ts: number) => void>();
    let nextRafId = 1;
    let mountedRefs: Array<{ current: unknown }> = [];
    let currentRefIdx = 0;

    const fakeWindow: Record<string, unknown> = {
      location: { search: '' },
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
        useMemo: vi.fn((factory: () => unknown) => factory()),
        useCallback: vi.fn((cb: () => unknown) => cb),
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
        isValidElement: (value: unknown) => typeof value === 'object' && value !== null,
        cloneElement: vi.fn((element: object) => ({ ...element })),
        createElement: (type: unknown, props: unknown, ...children: unknown[]) => ({
          type,
          props,
          children,
        }),
      },
      ReactDOM: {
        flushSync: vi.fn((fn: () => void) => fn()),
        createRoot: vi.fn(() => ({
          render: (element: { type: () => void }) => {
            while (cleanups.length > 0) cleanups.shift()?.();
            mountedRefs = [];
            currentRefIdx = 0;
            if (typeof element?.type === 'function') element.type();
          },
        })),
      },
      addEventListener: vi.fn(
        (type: string, listener: (event: { source?: unknown; data: unknown }) => void) => {
          const list = listeners.get(type) ?? [];
          list.push(listener);
          listeners.set(type, list);
        },
      ),
      requestAnimationFrame: vi.fn((cb: (ts: number) => void) => {
        const id = nextRafId++;
        rafCallbacks.set(id, cb);
        return id;
      }),
      cancelAnimationFrame: vi.fn((id: number) => {
        rafCallbacks.delete(id);
      }),
    };

    const fakeDocument = {
      readyState: 'complete',
      documentElement: { style: { setProperty } },
      body: { style: {} },
      getElementById: vi.fn(() => ({ style: {} })),
      getAnimations: vi.fn(() => []),
      addEventListener: vi.fn(),
    };

    vi.stubGlobal('window', fakeWindow);
    vi.stubGlobal('document', fakeDocument);

    new Function(TWEAKS_BRIDGE_SETUP)();
    new Function(VIDEO_BRIDGE_SETUP)();
    new Function(TWEAKS_BRIDGE_LISTENER)();
    vi.runAllTimers();

    const tweaks = fakeWindow['__codesign_tweaks__'] as {
      applyInitial: (source: string) => void;
      runModule: (run: () => void) => void;
      tokens: Record<string, string>;
    };
    const video = fakeWindow['__codesign_video__'] as {
      configure: (cfg: Record<string, unknown>) => void;
      seek: (frame: number, stageId?: string) => number;
      pause: (stageId?: string) => void;
      getStages: () => VideoStageEntry[];
      getStageEntry: (id: string) => VideoStageEntry | null;
    };
    const MotionStage = fakeWindow['MotionStage'] as (props: Record<string, unknown>) => unknown;
    const React = fakeWindow['React'] as {
      useMemo: (fn: () => unknown, deps: unknown[]) => unknown;
    };
    const ReactDOM = fakeWindow['ReactDOM'] as {
      createRoot: () => { render: (el: unknown) => void };
    };

    // Surviving full-stage root configured outside module replay
    video.configure({ width: 1280, height: 720, fps: 30, durationInFrames: 300 });
    video.seek(55, 'root');
    video.pause('root');

    tweaks.applyInitial('/*EDITMODE-BEGIN*/{"accent":"#111"}/*EDITMODE-END*/');
    const makeEl = () => ({
      clientWidth: 480,
      clientHeight: 320,
      setAttribute: vi.fn(),
      removeAttribute: vi.fn(),
      getAnimations: vi.fn(() => []),
    });

    const run = vi.fn(() => {
      const root = ReactDOM.createRoot();
      const App = () => {
        React.useMemo(() => tweaks.tokens['accent'], []);
        mountedRefs[currentRefIdx + 1] = { current: makeEl() };
        MotionStage({ id: 'hero', fps: 30, durationInFrames: 180 });
        mountedRefs[currentRefIdx + 1] = { current: makeEl() };
        MotionStage({ fps: 30, durationInFrames: 120 });
      };
      root.render({ type: App, props: {} });
    });
    tweaks.runModule(run);

    // Pause both embedded stages at non-zero frames in default mode (defaultAutoplay=true)
    video.seek(83, 'hero');
    video.pause('hero');
    video.seek(42, 'stage-1');
    video.pause('stage-1');
    expect(video.getStageEntry('hero')?.state).toMatchObject({ frame: 83, playing: false });
    expect(video.getStageEntry('stage-1')?.state).toMatchObject({ frame: 42, playing: false });

    const flushRaf = (ts = 16) => {
      const pending = Array.from(rafCallbacks.entries());
      rafCallbacks.clear();
      for (const [, cb] of pending) cb(ts);
    };

    const dispatchMessage = (data: unknown) => {
      for (const listener of listeners.get('message') ?? []) {
        listener({ source: fakeWindow['parent'], data });
      }
    };

    // Rapid tweak updates trigger compatibility replay while preserving paused state, frames, unnamed IDs, and surviving root
    dispatchMessage({ type: 'codesign:tweaks:update', tokens: { accent: '#222' } });
    flushRaf(100);
    dispatchMessage({ type: 'codesign:tweaks:update', tokens: { accent: '#333' } });
    flushRaf(150);
    // An extra animation frame must not advance paused stages (no autoplay regression)
    flushRaf(200);

    expect(run).toHaveBeenCalledTimes(3);
    expect(video.getStageEntry('hero')?.state).toMatchObject({ frame: 83, playing: false });
    expect(video.getStageEntry('stage-1')?.state).toMatchObject({ frame: 42, playing: false });
    expect(video.getStageEntry('root')?.state).toMatchObject({ frame: 55, playing: false });
    expect(video.getStages().map((s) => s.meta.stageId)).toEqual(['root', 'hero', 'stage-1']);

    const compatNotices = postMessage.mock.calls
      .map((call) => call[0])
      .filter((msg) => isTweakCompatibilityNotice(msg));
    expect(compatNotices).toHaveLength(1);
    vi.useRealTimers();
  });
});
