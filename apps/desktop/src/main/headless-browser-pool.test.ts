import { EventEmitter } from 'node:events';
import type { Browser, BrowserContext, LaunchOptions, Page } from 'puppeteer-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHeadlessBrowserPool } from './headless-browser-pool';

vi.mock('./logger', () => ({
  getLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

interface FakeContext {
  context: BrowserContext;
  page: Page;
  closed: boolean;
  options: unknown;
}

interface FakeBrowserControl {
  browser: Browser;
  userDataDir: string;
  signal: AbortSignal | undefined;
  contexts: FakeContext[];
  closeCalls: number;
  killCalls: number;
  disconnect(): void;
  setConnected(value: boolean): void;
  failNextCreateContext(error: Error): void;
  stallNextContextClose(forever?: boolean): void;
  refuseClose(): void;
  ignoreLaunchAbort(): void;
}

function makeFakeBrowser(options: LaunchOptions): FakeBrowserControl {
  const emitter = new EventEmitter();
  let connected = true;
  let closeCalls = 0;
  let killCalls = 0;
  let nextCreateError: Error | null = null;
  let stallContextClose = false;
  let refuseCloseFlag = false;
  let ignoreSignalAbort = false;
  const contexts: FakeContext[] = [];

  const childEmitter = new EventEmitter();
  const child = {
    killed: false,
    exitCode: null as number | null,
    signalCode: null as string | null,
    once(event: string, listener: (...args: unknown[]) => void) {
      childEmitter.once(event, listener);
      return child;
    },
    kill() {
      killCalls += 1;
      this.killed = true;
      if (!refuseCloseFlag) {
        this.signalCode = 'SIGTERM';
        connected = false;
        childEmitter.emit('exit', null, 'SIGTERM');
        emitter.emit('disconnected');
      }
      return true;
    },
  };

  options.signal?.addEventListener(
    'abort',
    () => {
      if (!refuseCloseFlag && !ignoreSignalAbort) {
        child.signalCode = 'SIGTERM';
        connected = false;
        childEmitter.emit('exit', null, 'SIGTERM');
        emitter.emit('disconnected');
      }
    },
    { once: true },
  );

  const browser = {
    get connected() {
      return connected;
    },
    once(event: string, listener: (...args: unknown[]) => void) {
      emitter.once(event, listener);
      return browser;
    },
    off(event: string, listener: (...args: unknown[]) => void) {
      emitter.off(event, listener);
      return browser;
    },
    process() {
      return child;
    },
    async createBrowserContext(ctxOptions?: unknown) {
      if (nextCreateError !== null) {
        const err = nextCreateError;
        nextCreateError = null;
        throw err;
      }
      if (!connected) {
        throw new Error('Browser disconnected');
      }
      const shouldStall = stallContextClose;
      stallContextClose = false;
      const page = { close: vi.fn(async () => {}) } as unknown as Page;
      const entry: FakeContext = {
        context: null as unknown as BrowserContext,
        page,
        closed: false,
        options: ctxOptions,
      };
      entry.context = {
        async newPage() {
          return page;
        },
        async close() {
          if (shouldStall) {
            await new Promise<void>(() => {});
          }
          entry.closed = true;
        },
      } as unknown as BrowserContext;
      contexts.push(entry);
      return entry.context;
    },
    async close() {
      closeCalls += 1;
      if (refuseCloseFlag) {
        await new Promise<void>(() => {});
      }
      connected = false;
      child.exitCode = 0;
      childEmitter.emit('exit', 0, null);
      emitter.emit('disconnected');
    },
  } as unknown as Browser;

  return {
    browser,
    userDataDir: options.userDataDir ?? '',
    signal: options.signal,
    contexts,
    get closeCalls() {
      return closeCalls;
    },
    get killCalls() {
      return killCalls;
    },
    disconnect() {
      connected = false;
      emitter.emit('disconnected');
    },
    setConnected(value: boolean) {
      connected = value;
    },
    failNextCreateContext(error: Error) {
      nextCreateError = error;
    },
    stallNextContextClose() {
      stallContextClose = true;
    },
    refuseClose() {
      refuseCloseFlag = true;
    },
    ignoreLaunchAbort() {
      ignoreSignalAbort = true;
    },
  };
}

function makeHarness(config?: {
  idleTimeoutMs?: number;
  maxUses?: number;
  closeTimeoutMs?: number;
  forceCloseTimeoutMs?: number;
}) {
  const launched: FakeBrowserControl[] = [];
  const removedDirs: string[] = [];
  let dirSeq = 0;

  const findSystemChrome = vi.fn(async () => '/fake/chrome');
  const mkdtemp = vi.fn(async (prefix: string) => `${prefix}${++dirSeq}`);
  const rm = vi.fn(async (dir: string) => {
    removedDirs.push(dir);
  });
  const launch = vi.fn(async (options: LaunchOptions) => {
    const fake = makeFakeBrowser(options);
    launched.push(fake);
    return fake.browser;
  });

  const pool = createHeadlessBrowserPool({
    ...config,
    deps: {
      findSystemChrome,
      launch,
      mkdtemp,
      rm: rm as unknown as typeof import('node:fs/promises').rm,
    },
  });

  return { pool, launched, removedDirs, findSystemChrome, launch, mkdtemp, rm };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('createHeadlessBrowserPool', () => {
  it('reuses a single browser across calls while isolating each call in a fresh BrowserContext', async () => {
    const h = makeHarness({ idleTimeoutMs: 60_000 });
    expect(h.launch).not.toHaveBeenCalled();

    const p1 = await h.pool.withIsolatedPage({}, async (page) => page);
    const p2 = await h.pool.withIsolatedPage({}, async (page) => page);

    expect(p1).not.toBe(p2);
    expect(h.findSystemChrome).toHaveBeenCalledTimes(1);
    expect(h.launch).toHaveBeenCalledTimes(1);
    expect(h.launched[0]?.contexts).toHaveLength(2);
    expect(h.launched[0]?.contexts.every((c) => c.closed)).toBe(true);
    expect(h.launched[0]?.contexts[0]?.options).toEqual({
      downloadBehavior: { policy: 'deny' },
    });
    expect(h.pool.stats()).toEqual({
      connected: true,
      activeLeases: 0,
      totalUses: 2,
      hasInFlightLaunch: false,
    });

    await h.pool.shutdown();
    expect(h.launched[0]?.closeCalls).toBe(1);
    expect(h.removedDirs).toEqual([h.launched[0]?.userDataDir]);
  });

  it('deduplicates concurrent launches (single-flight) and isolates concurrent contexts', async () => {
    let releaseLaunch!: () => void;
    const launchGate = new Promise<void>((resolve) => {
      releaseLaunch = resolve;
    });
    const h = makeHarness();
    h.launch.mockImplementation(async (options) => {
      await launchGate;
      const fake = makeFakeBrowser(options);
      h.launched.push(fake);
      return fake.browser;
    });

    const first = h.pool.withIsolatedPage({}, async () => 'one');
    const second = h.pool.withIsolatedPage({}, async () => 'two');

    await vi.waitFor(() => expect(h.launch).toHaveBeenCalledTimes(1));
    expect(h.pool.stats().hasInFlightLaunch).toBe(true);

    releaseLaunch();
    await expect(Promise.all([first, second])).resolves.toEqual(['one', 'two']);

    expect(h.findSystemChrome).toHaveBeenCalledTimes(1);
    expect(h.launch).toHaveBeenCalledTimes(1);
    expect(h.launched[0]?.contexts).toHaveLength(2);
    expect(h.launched[0]?.contexts.every((c) => c.closed)).toBe(true);

    await h.pool.shutdown();
  });

  it('evicts the warm browser and deletes its profile after idleTimeoutMs', async () => {
    vi.useFakeTimers();
    const h = makeHarness({ idleTimeoutMs: 5_000 });

    await h.pool.withIsolatedPage({}, async () => 'ok');
    expect(h.pool.stats().connected).toBe(true);

    // A new call before expiry resets the idle timer.
    await vi.advanceTimersByTimeAsync(4_000);
    await h.pool.withIsolatedPage({}, async () => 'ok2');
    expect(h.launch).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(4_000);
    expect(h.pool.stats().connected).toBe(true);

    await vi.advanceTimersByTimeAsync(1_500);
    expect(h.pool.stats().connected).toBe(false);
    expect(h.launched[0]?.closeCalls).toBe(1);
    expect(h.removedDirs).toEqual([h.launched[0]?.userDataDir]);

    // Subsequent call lazily launches a fresh browser.
    await h.pool.withIsolatedPage({}, async () => 'ok3');
    expect(h.launch).toHaveBeenCalledTimes(2);
    await h.pool.shutdown();
  });

  it('rotates the browser once maxUses is reached', async () => {
    const h = makeHarness({ maxUses: 2, idleTimeoutMs: 60_000 });

    await h.pool.withIsolatedPage({}, async () => '1');
    expect(h.launch).toHaveBeenCalledTimes(1);
    expect(h.pool.stats().connected).toBe(true);

    await h.pool.withIsolatedPage({}, async () => '2');
    // Reached maxUses and idle => closed immediately.
    await vi.waitFor(() => {
      expect(h.launched[0]?.closeCalls).toBe(1);
      expect(h.removedDirs).toEqual([h.launched[0]?.userDataDir]);
    });

    await h.pool.withIsolatedPage({}, async () => '3');
    expect(h.launch).toHaveBeenCalledTimes(2);
    await h.pool.shutdown();
  });

  it('recovers automatically after an unexpected browser disconnect or failed context creation', async () => {
    const h = makeHarness({ idleTimeoutMs: 60_000 });

    await h.pool.withIsolatedPage({}, async () => 'warm');
    h.launched[0]?.disconnect();
    await vi.waitFor(() => expect(h.removedDirs).toEqual([h.launched[0]?.userDataDir]));

    // Next call launches a replacement browser.
    await h.pool.withIsolatedPage({}, async () => 'after-disconnect');
    expect(h.launch).toHaveBeenCalledTimes(2);

    // Now simulate a race where the browser looks connected but createBrowserContext throws.
    h.launched[1]?.failNextCreateContext(new Error('Target closed'));
    await expect(h.pool.withIsolatedPage({}, async () => 'retried')).resolves.toBe('retried');
    expect(h.launch).toHaveBeenCalledTimes(3);

    await h.pool.shutdown();
  });

  it('aborts cold launch and cleans its profile when the sole waiter cancels', async () => {
    const h = makeHarness();
    const controller = new AbortController();
    h.launch.mockImplementation(
      (options) =>
        new Promise((_resolve, reject) => {
          options.signal?.addEventListener('abort', () => reject(new Error('Launch aborted')), {
            once: true,
          });
        }),
    );

    const running = h.pool.withIsolatedPage({ signal: controller.signal }, async () => 'never');
    const rejection = expect(running).rejects.toThrow('Stopped');
    await vi.waitFor(() => expect(h.launch).toHaveBeenCalledOnce());

    const dir = h.launch.mock.calls[0]?.[0]?.userDataDir;
    expect(dir).toBeTypeOf('string');
    controller.abort(new Error('Stopped'));
    await rejection;

    expect(h.removedDirs).toEqual([dir]);
    expect(h.pool.stats().hasInFlightLaunch).toBe(false);
  });

  it('does not abort a shared cold launch when one of two concurrent waiters cancels', async () => {
    let releaseLaunch!: () => void;
    const launchGate = new Promise<void>((resolve) => {
      releaseLaunch = resolve;
    });
    const h = makeHarness();
    h.launch.mockImplementation(async (options) => {
      await launchGate;
      if (options.signal?.aborted) throw new Error('Should not have aborted');
      const fake = makeFakeBrowser(options);
      h.launched.push(fake);
      return fake.browser;
    });

    const controllerA = new AbortController();
    const callA = h.pool.withIsolatedPage({ signal: controllerA.signal }, async () => 'A');
    const callB = h.pool.withIsolatedPage({}, async () => 'B');

    await vi.waitFor(() => expect(h.launch).toHaveBeenCalledTimes(1));
    controllerA.abort(new Error('A cancelled'));
    await expect(callA).rejects.toThrow('A cancelled');

    releaseLaunch();
    await expect(callB).resolves.toBe('B');
    expect(h.launch).toHaveBeenCalledTimes(1);
    expect(h.launched[0]?.contexts).toHaveLength(1);

    await h.pool.shutdown();
  });

  it('force-recycles the browser and emits a cleanup warning when context.close stalls', async () => {
    const h = makeHarness({ closeTimeoutMs: 50, forceCloseTimeoutMs: 50 });
    const warnings: string[] = [];

    await h.pool.withIsolatedPage({}, async () => 'warm');
    h.launched[0]?.stallNextContextClose();

    await expect(
      h.pool.withIsolatedPage({ onCleanupWarning: (msg) => warnings.push(msg) }, async () => 'ran'),
    ).resolves.toBe('ran');

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/isolated browser was terminated/);
    expect(h.launched[0]?.signal?.aborted).toBe(true);
    expect(h.removedDirs).toEqual([h.launched[0]?.userDataDir]);
    expect(h.pool.stats().connected).toBe(false);

    // Next call starts cleanly on a fresh browser.
    await expect(h.pool.withIsolatedPage({}, async () => 'fresh')).resolves.toBe('fresh');
    expect(h.launch).toHaveBeenCalledTimes(2);
    await h.pool.shutdown();
  });

  it('throws if a stalled context cannot be recovered by force-terminating the browser', async () => {
    const h = makeHarness({ closeTimeoutMs: 30, forceCloseTimeoutMs: 30 });

    await h.pool.withIsolatedPage({}, async () => 'warm');
    h.launched[0]?.stallNextContextClose();
    h.launched[0]?.refuseClose();

    await expect(h.pool.withIsolatedPage({}, async () => 'ran')).rejects.toThrow(
      /Forced browser termination timed out|remained connected/,
    );
  });

  it('rejects a pre-aborted call before discovering or launching Chrome', async () => {
    const h = makeHarness();
    const controller = new AbortController();
    controller.abort(new Error('Already stopped'));

    await expect(
      h.pool.withIsolatedPage({ signal: controller.signal }, async () => 'never'),
    ).rejects.toThrow('Already stopped');

    expect(h.findSystemChrome).not.toHaveBeenCalled();
    expect(h.launch).not.toHaveBeenCalled();
  });

  it('retires rather than force-killing a shared browser when one peer stalls context.close', async () => {
    const h = makeHarness({ closeTimeoutMs: 40, forceCloseTimeoutMs: 40 });
    const warnings: string[] = [];

    let releasePeer!: () => void;
    const peerGate = new Promise<void>((resolve) => {
      releasePeer = resolve;
    });

    const peer = h.pool.withIsolatedPage({}, async () => {
      await peerGate;
      return 'peer-ok';
    });

    await vi.waitFor(() => expect(h.pool.stats().activeLeases).toBe(1));
    h.launched[0]?.stallNextContextClose();

    await expect(
      h.pool.withIsolatedPage(
        { onCleanupWarning: (msg) => warnings.push(msg) },
        async () => 'stalled-done',
      ),
    ).resolves.toBe('stalled-done');

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/retired for recycling/);
    // Peer is still running, so the browser must NOT be force-killed yet.
    expect(h.launched[0]?.signal?.aborted).toBe(false);
    expect(h.launched[0]?.killCalls).toBe(0);
    expect(h.launched[0]?.browser.connected).toBe(true);

    releasePeer();
    await expect(peer).resolves.toBe('peer-ok');

    // Once the peer drains, the retired browser is force-closed and cleaned up.
    await vi.waitFor(() => {
      expect(h.launched[0]?.signal?.aborted).toBe(true);
      expect(h.removedDirs).toEqual([h.launched[0]?.userDataDir]);
    });
  });

  it('aborts promptly if createBrowserContext hangs and disposes the late-created context', async () => {
    const h = makeHarness({ idleTimeoutMs: 60_000 });
    await h.pool.withIsolatedPage({}, async () => 'warm');

    let resolveLateContext!: (ctx: BrowserContext) => void;
    const lateClose = vi.fn(async () => {});
    const fakeBrowser = h.launched[0]?.browser;
    expect(fakeBrowser).toBeDefined();
    vi.spyOn(fakeBrowser as Browser, 'createBrowserContext').mockImplementationOnce(
      () =>
        new Promise<BrowserContext>((resolve) => {
          resolveLateContext = resolve;
        }),
    );

    const controller = new AbortController();
    const pending = h.pool.withIsolatedPage({ signal: controller.signal }, async () => 'never');
    await vi.waitFor(() => expect(resolveLateContext).toBeTypeOf('function'));

    controller.abort(new Error('Aborted during create'));
    await expect(pending).rejects.toThrow('Aborted during create');

    resolveLateContext({
      newPage: vi.fn(),
      close: lateClose,
    } as unknown as BrowserContext);
    await vi.waitFor(() => expect(lateClose).toHaveBeenCalledTimes(1));

    await h.pool.shutdown();
  });

  it('enforces maxUses=1 even when two callers arrive concurrently on a cold pool', async () => {
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const h = makeHarness({ maxUses: 1, idleTimeoutMs: 60_000 });

    const call1 = h.pool.withIsolatedPage({}, async () => {
      await firstGate;
      return 'one';
    });
    const call2 = h.pool.withIsolatedPage({}, async () => 'two');

    await expect(call2).resolves.toBe('two');
    expect(h.launch).toHaveBeenCalledTimes(2);

    releaseFirst();
    await expect(call1).resolves.toBe('one');
    await h.pool.shutdown();
    expect(h.removedDirs).toHaveLength(2);
  });

  it('fences create retries against concurrent shutdown and closes retired browsers on shutdown', async () => {
    const h = makeHarness({ idleTimeoutMs: 60_000 });
    await h.pool.withIsolatedPage({}, async () => 'warm');

    let rejectCreate!: (err: Error) => void;
    vi.spyOn(h.launched[0]?.browser as Browser, 'createBrowserContext').mockImplementationOnce(
      () =>
        new Promise<BrowserContext>((_resolve, reject) => {
          rejectCreate = reject;
        }),
    );

    const pending = h.pool.withIsolatedPage({}, async () => 'never');
    await vi.waitFor(() => expect(rejectCreate).toBeTypeOf('function'));

    const shuttingDown = h.pool.shutdown();
    rejectCreate(new Error('Browser closed by shutdown'));

    await expect(pending).rejects.toThrow(/shut down/);
    await shuttingDown;
    // Must NOT launch a second browser after shutdown!
    expect(h.launch).toHaveBeenCalledTimes(1);
    expect(h.removedDirs).toEqual([h.launched[0]?.userDataDir]);
  });

  it('kills a lingering child process on disconnect before removing its profile dir', async () => {
    const h = makeHarness({ idleTimeoutMs: 60_000 });
    await h.pool.withIsolatedPage({}, async () => 'warm');

    // Simulate a child process that ignores Puppeteer's abort signal after CDP disconnect.
    h.launched[0]?.ignoreLaunchAbort();
    h.launched[0]?.disconnect();
    await vi.waitFor(() => {
      expect(h.launched[0]?.killCalls).toBe(1);
      expect(h.removedDirs).toEqual([h.launched[0]?.userDataDir]);
    });
  });

  it('surfaces cleanup errors via onCleanupError even when run(page) also throws', async () => {
    const h = makeHarness({ closeTimeoutMs: 30, forceCloseTimeoutMs: 30 });
    const cleanupErrors: Error[] = [];

    await h.pool.withIsolatedPage({}, async () => 'warm');
    h.launched[0]?.stallNextContextClose();
    h.launched[0]?.refuseClose();

    await expect(
      h.pool.withIsolatedPage({ onCleanupError: (err) => cleanupErrors.push(err) }, async () => {
        throw new Error('run boom');
      }),
    ).rejects.toThrow('run boom');

    expect(cleanupErrors).toHaveLength(1);
    expect(cleanupErrors[0]?.message).toMatch(/remained connected/);
  });
});
