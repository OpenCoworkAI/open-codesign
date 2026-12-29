/**
 * Single-instance headless system Chrome reuse pool for `preview` and `done`.
 *
 * Launching a fresh Chrome process + disposable profile dir on every preview or
 * done verification adds ~0.5–2s of cold-start overhead inside tight agent
 * edit → preview → done self-healing loops. This pool keeps one isolated
 * headless Chrome process warm on demand and lends each caller an isolated
 * `BrowserContext` (incognito-style storage/cookies/cache isolation) + `Page`.
 *
 * Lifecycle guarantees:
 * - Lazy-loaded: neither `puppeteer-core` nor system Chrome is touched until
 *   the first verification/preview request arrives.
 * - Single-flight launch: concurrent callers share one in-flight launch without
 *   exceeding `maxUses`.
 * - Abort isolation: cancelling one caller never kills a shared browser used by
 *   other callers or a flight already published as `current`; if the sole
 *   waiter cancels during cold launch, the launch is aborted and its disposable
 *   profile directory is removed before rejecting.
 * - Idle eviction + max-use rotation: closes the browser and removes its
 *   temporary profile after `idleTimeoutMs` with zero active leases, or rotates
 *   once `maxUses` leases have been served.
 * - Crash & stall recovery: disconnects or failed context creation retire the
 *   unhealthy browser (draining any active peer leases before force-closing)
 *   and transparently retry once on a fresh browser, fenced against concurrent
 *   `shutdown()` calls.
 */

import { rmSync } from 'node:fs';
import { mkdtemp as fsMkdtemp, rm as fsRm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findSystemChrome as defaultFindSystemChrome } from '@open-codesign/exporters';
import type { Browser, BrowserContext, LaunchOptions, Page } from 'puppeteer-core';
import { getLogger } from './logger';

const DEFAULT_IDLE_TIMEOUT_MS = 90_000;
const DEFAULT_MAX_USES = 50;
const DEFAULT_CLOSE_TIMEOUT_MS = 5_000;
const DEFAULT_FORCE_CLOSE_TIMEOUT_MS = 2_000;

export interface HeadlessBrowserPoolDeps {
  findSystemChrome?: () => Promise<string>;
  launch?: (options: LaunchOptions) => Promise<Browser>;
  mkdtemp?: (prefix: string) => Promise<string>;
  rm?: typeof fsRm;
}

export interface HeadlessBrowserPoolConfig {
  idleTimeoutMs?: number;
  maxUses?: number;
  closeTimeoutMs?: number;
  forceCloseTimeoutMs?: number;
  deps?: HeadlessBrowserPoolDeps;
}

export interface IsolatedPageOptions {
  signal?: AbortSignal | undefined;
  /** Invoked if context cleanup stalled and the pool recovered by recycling/retiring the browser. */
  onCleanupWarning?: ((message: string) => void) | undefined;
  /** Invoked if cleanup itself failed even when the caller callback also threw. */
  onCleanupError?: ((error: Error) => void) | undefined;
}

export interface HeadlessBrowserPoolStats {
  connected: boolean;
  activeLeases: number;
  totalUses: number;
  hasInFlightLaunch: boolean;
}

export interface HeadlessBrowserPool {
  withIsolatedPage<T>(options: IsolatedPageOptions, run: (page: Page) => Promise<T>): Promise<T>;
  shutdown(): Promise<void>;
  stats(): HeadlessBrowserPoolStats;
}

interface ManagedBrowser {
  readonly id: number;
  readonly browser: Browser;
  readonly userDataDir: string;
  readonly lifetime: AbortController;
  uses: number;
  activeLeases: number;
  retired: boolean;
  forceCloseOnDrain: boolean;
  closingPromise: Promise<Error | null> | null;
  onDisconnected: (() => void) | null;
}

interface InFlightLaunch {
  readonly promise: Promise<ManagedBrowser>;
  readonly settled: Promise<void>;
  readonly lifetime: AbortController;
  waiters: number;
  cancelled: boolean;
  published: boolean;
}

async function defaultLaunch(options: LaunchOptions): Promise<Browser> {
  const puppeteer = (await import('puppeteer-core')).default;
  return puppeteer.launch(options);
}

function toError(err: unknown, fallback: string): Error {
  if (err instanceof Error) return err;
  if (typeof err === 'string' && err.length > 0) return new Error(err);
  return new Error(fallback);
}

function abortError(signal: AbortSignal, fallback = 'Operation aborted'): Error {
  return toError(signal.reason, fallback);
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error(`${label} timed out after ${timeoutMs}ms`)),
          timeoutMs,
        );
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Races an async resource-creation call against an AbortSignal. If the signal
 * aborts first, rejects immediately and schedules `onLateResolve` so any
 * resource created after cancellation is disposed instead of leaked.
 */
async function raceWithAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal | undefined,
  onLateResolve?: (value: T) => void,
): Promise<T> {
  if (signal === undefined) return promise;
  signal.throwIfAborted();

  let aborted = false;
  let onAbort: (() => void) | undefined;

  try {
    return await new Promise<T>((resolve, reject) => {
      onAbort = () => {
        aborted = true;
        reject(abortError(signal));
      };
      signal.addEventListener('abort', onAbort, { once: true });

      promise.then(
        (value) => {
          if (aborted) {
            onLateResolve?.(value);
            return;
          }
          resolve(value);
        },
        (err: unknown) => {
          if (aborted) return;
          reject(err);
        },
      );
    });
  } finally {
    if (onAbort !== undefined) {
      signal.removeEventListener('abort', onAbort);
    }
  }
}

function buildLaunchArgs(): string[] {
  return [
    '--headless=new',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    // Suppress "Chrome is not the default browser" and similar first-run
    // dialogs that would otherwise stall the launch handshake.
    '--no-first-run',
    '--no-default-browser-check',
    // Chrome's zygote refuses to start as uid 0 without this. Containers,
    // dev VMs, and CI runners frequently run as root; gating to root keeps
    // the production launch path unchanged on macOS/Windows/user-mode Linux.
    ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
  ];
}

function isBrowserConnected(browser: Browser): boolean {
  return browser.connected;
}

function getLiveChildProcess(browser: Browser): ReturnType<Browser['process']> {
  try {
    const child = typeof browser.process === 'function' ? browser.process() : null;
    if (child && !child.killed && child.exitCode === null && child.signalCode === null) {
      return child;
    }
  } catch {
    /* ignore */
  }
  return null;
}

async function waitForBrowserExit(browser: Browser, timeoutMs: number): Promise<boolean> {
  const child = getLiveChildProcess(browser);
  if (!isBrowserConnected(browser) && child === null) return true;

  const waiters: Array<Promise<void>> = [];
  if (isBrowserConnected(browser) && typeof browser.once === 'function') {
    waiters.push(
      new Promise<void>((resolve) => {
        const done = () => resolve();
        browser.once('disconnected', done);
      }),
    );
  }
  if (child !== null && typeof child.once === 'function') {
    waiters.push(
      new Promise<void>((resolve) => {
        const done = () => resolve();
        child.once('exit', done);
        child.once('close', done);
      }),
    );
  }
  if (waiters.length === 0) {
    return !isBrowserConnected(browser) && getLiveChildProcess(browser) === null;
  }

  try {
    await withTimeout(Promise.all(waiters), timeoutMs, 'Browser exit wait');
  } catch {
    /* timeout handled by final liveness check below */
  }
  return !isBrowserConnected(browser) && getLiveChildProcess(browser) === null;
}

export function createHeadlessBrowserPool(
  config: HeadlessBrowserPoolConfig = {},
): HeadlessBrowserPool {
  const idleTimeoutMs = config.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
  const maxUses = Math.max(1, config.maxUses ?? DEFAULT_MAX_USES);
  const closeTimeoutMs = config.closeTimeoutMs ?? DEFAULT_CLOSE_TIMEOUT_MS;
  const forceCloseTimeoutMs = config.forceCloseTimeoutMs ?? DEFAULT_FORCE_CLOSE_TIMEOUT_MS;

  const findSystemChrome = config.deps?.findSystemChrome ?? defaultFindSystemChrome;
  const launch = config.deps?.launch ?? defaultLaunch;
  const mkdtemp = config.deps?.mkdtemp ?? fsMkdtemp;
  const rm = config.deps?.rm ?? fsRm;

  let nextEntryId = 1;
  let shutdownGeneration = 0;
  let current: ManagedBrowser | null = null;
  let inFlightLaunch: InFlightLaunch | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  // Tracks all live browsers (current + retired-but-draining) until fully closed.
  const activeEntries = new Set<ManagedBrowser>();
  const closingEntries = new Set<Promise<Error | null>>();
  const pendingLaunchCleanups = new Set<Promise<void>>();
  let exitListenerAttached = false;

  const log = () => getLogger('headless-browser-pool');

  const killBrowserProcess = (browser: Browser): void => {
    const child = getLiveChildProcess(browser);
    if (child === null) return;
    try {
      child.kill();
    } catch {
      /* best-effort process kill */
    }
  };

  const onProcessExit = (): void => {
    if (inFlightLaunch !== null) {
      try {
        inFlightLaunch.lifetime.abort();
      } catch {
        /* noop */
      }
    }
    for (const entry of activeEntries) {
      try {
        entry.lifetime.abort();
        killBrowserProcess(entry.browser);
        if (config.deps?.rm === undefined) {
          rmSync(entry.userDataDir, { recursive: true, force: true });
        }
      } catch {
        /* best-effort sync cleanup on abrupt process exit */
      }
    }
  };

  const syncExitListener = (): void => {
    const needsListener =
      activeEntries.size > 0 ||
      inFlightLaunch !== null ||
      closingEntries.size > 0 ||
      pendingLaunchCleanups.size > 0;
    if (needsListener && !exitListenerAttached) {
      process.once('exit', onProcessExit);
      exitListenerAttached = true;
    } else if (!needsListener && exitListenerAttached) {
      process.off('exit', onProcessExit);
      exitListenerAttached = false;
    }
  };

  const clearIdleTimer = (): void => {
    if (idleTimer !== null) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  };

  const removeProfileDir = async (userDataDir: string): Promise<void> => {
    await rm(userDataDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  };

  const retireEntry = (entry: ManagedBrowser, options: { forceOnDrain?: boolean } = {}): void => {
    entry.retired = true;
    if (options.forceOnDrain) {
      entry.forceCloseOnDrain = true;
    }
    if (current === entry) {
      current = null;
      clearIdleTimer();
    }
  };

  const closeEntry = (
    entry: ManagedBrowser,
    options: { force?: boolean } = {},
  ): Promise<Error | null> => {
    retireEntry(entry, { forceOnDrain: Boolean(options.force) });
    if (entry.onDisconnected !== null) {
      try {
        entry.browser.off?.('disconnected', entry.onDisconnected);
      } catch {
        /* ignore listener cleanup failures */
      }
      entry.onDisconnected = null;
    }
    if (entry.closingPromise !== null) {
      if (options.force) {
        entry.lifetime.abort();
        killBrowserProcess(entry.browser);
      }
      return entry.closingPromise;
    }

    const closing = (async (): Promise<Error | null> => {
      let closeError: Error | null = null;

      const forceTerminate = async (initialReason?: string): Promise<void> => {
        entry.lifetime.abort();
        killBrowserProcess(entry.browser);
        const exited = await waitForBrowserExit(entry.browser, forceCloseTimeoutMs);
        if (!exited) {
          closeError = new Error('Browser remained connected after forced termination');
          log().error('browserPool.close.failed', {
            entryId: entry.id,
            message: closeError.message,
          });
        } else if (initialReason !== undefined) {
          log().warn('browserPool.close.recovered', {
            entryId: entry.id,
            message: initialReason,
          });
        }
      };

      if (isBrowserConnected(entry.browser)) {
        const browserClose = Promise.resolve().then(() => entry.browser.close());
        // Suppress unhandled rejection if we race/abandon it.
        browserClose.catch(() => {});

        if (options.force) {
          await forceTerminate();
        } else {
          try {
            await withTimeout(browserClose, closeTimeoutMs, 'Browser close');
            // Ensure the underlying OS process also exited before deleting userDataDir.
            if (getLiveChildProcess(entry.browser) !== null) {
              await forceTerminate('Browser process lingered after close');
            }
          } catch (err) {
            const reason = err instanceof Error ? err.message : String(err);
            if (isBrowserConnected(entry.browser) || getLiveChildProcess(entry.browser) !== null) {
              await forceTerminate(reason);
            }
          }
        }
      } else if (getLiveChildProcess(entry.browser) !== null) {
        await forceTerminate('Browser process remained alive after disconnect');
      }

      try {
        await removeProfileDir(entry.userDataDir);
      } catch (rmErr) {
        const error = toError(rmErr, 'Profile directory cleanup failed');
        if (closeError === null) closeError = error;
        log().error('browserPool.profileCleanup.failed', {
          entryId: entry.id,
          message: error.message,
        });
      }

      return closeError;
    })();

    entry.closingPromise = closing;
    closingEntries.add(closing);
    void closing.finally(() => {
      activeEntries.delete(entry);
      closingEntries.delete(closing);
      syncExitListener();
    });
    syncExitListener();
    return closing;
  };

  const scheduleIdleEviction = (): void => {
    clearIdleTimer();
    const entry = current;
    if (entry === null || entry.activeLeases > 0 || entry.retired) return;
    if (idleTimeoutMs <= 0) {
      void closeEntry(entry);
      return;
    }
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (current === entry && entry.activeLeases === 0) {
        void closeEntry(entry);
      }
    }, idleTimeoutMs);
    idleTimer.unref?.();
  };

  const startLaunch = (launchGen: number): InFlightLaunch => {
    const lifetime = new AbortController();
    let resolveSettled!: () => void;
    const settled = new Promise<void>((resolve) => {
      resolveSettled = resolve;
    });

    const flight: InFlightLaunch = {
      promise: null as unknown as Promise<ManagedBrowser>,
      settled,
      lifetime,
      waiters: 0,
      cancelled: false,
      published: false,
    };

    const launchPromise = (async (): Promise<ManagedBrowser> => {
      let userDataDir: string | null = null;
      let browser: Browser | null = null;
      try {
        const executablePath = await findSystemChrome();
        if (flight.cancelled || lifetime.signal.aborted || launchGen !== shutdownGeneration) {
          throw abortError(lifetime.signal, 'Browser launch cancelled');
        }
        userDataDir = await mkdtemp(join(tmpdir(), 'codesign-chrome-pool-'));
        if (flight.cancelled || lifetime.signal.aborted || launchGen !== shutdownGeneration) {
          throw abortError(lifetime.signal, 'Browser launch cancelled');
        }
        browser = await launch({
          executablePath,
          headless: true,
          userDataDir,
          downloadBehavior: { policy: 'deny' },
          signal: lifetime.signal,
          args: buildLaunchArgs(),
        });
        if (flight.cancelled || lifetime.signal.aborted || launchGen !== shutdownGeneration) {
          throw abortError(lifetime.signal, 'Browser launch cancelled');
        }

        const entry: ManagedBrowser = {
          id: nextEntryId++,
          browser,
          userDataDir,
          lifetime,
          uses: 0,
          activeLeases: 0,
          retired: false,
          forceCloseOnDrain: false,
          closingPromise: null,
          onDisconnected: null,
        };

        const onDisconnected = (): void => {
          if (entry.closingPromise !== null) return;
          log().warn('browserPool.disconnected', { entryId: entry.id });
          retireEntry(entry);
          if (entry.activeLeases === 0) {
            void closeEntry(entry);
          }
        };
        entry.onDisconnected = onDisconnected;
        browser.once?.('disconnected', onDisconnected);

        flight.published = true;
        if (inFlightLaunch === flight) {
          inFlightLaunch = null;
        }
        activeEntries.add(entry);
        current = entry;
        syncExitListener();
        return entry;
      } catch (err) {
        if (inFlightLaunch === flight) {
          inFlightLaunch = null;
        }
        if (browser !== null) {
          lifetime.abort();
          try {
            const closing = Promise.resolve().then(() => browser?.close());
            closing.catch(() => {});
            killBrowserProcess(browser);
            await waitForBrowserExit(browser, forceCloseTimeoutMs);
          } catch {
            /* best-effort cleanup of aborted launch */
          }
        }
        if (userDataDir !== null) {
          try {
            await removeProfileDir(userDataDir);
          } catch (rmErr) {
            log().warn('browserPool.abortedProfileCleanup.failed', {
              message: rmErr instanceof Error ? rmErr.message : String(rmErr),
            });
          }
        }
        syncExitListener();
        throw err;
      } finally {
        resolveSettled();
      }
    })();

    // Prevent unhandled rejections if every waiter aborts independently.
    launchPromise.catch(() => {});
    (flight as { promise: Promise<ManagedBrowser> }).promise = launchPromise;
    inFlightLaunch = flight;
    pendingLaunchCleanups.add(settled);
    void settled.finally(() => {
      pendingLaunchCleanups.delete(settled);
      syncExitListener();
    });
    syncExitListener();
    return flight;
  };

  const acquireEntry = async (launchGen: number, signal?: AbortSignal): Promise<ManagedBrowser> => {
    while (true) {
      signal?.throwIfAborted();
      if (launchGen !== shutdownGeneration) {
        throw new Error('Headless browser pool shut down');
      }

      if (current !== null) {
        const healthy = !current.retired && isBrowserConnected(current.browser);
        const exhausted = current.uses >= maxUses;
        if (healthy && !exhausted) {
          clearIdleTimer();
          current.activeLeases += 1;
          current.uses += 1;
          return current;
        }
        const stale = current;
        retireEntry(stale);
        if (stale.activeLeases === 0) {
          void closeEntry(stale);
        }
      }

      const flight = inFlightLaunch ?? startLaunch(launchGen);
      flight.waiters += 1;

      let onAbort: (() => void) | undefined;
      let waiterDone = false;

      let entry: ManagedBrowser;
      try {
        entry = await new Promise<ManagedBrowser>((resolve, reject) => {
          if (signal?.aborted) {
            reject(abortError(signal));
            return;
          }

          const finishWaiter = () => {
            if (waiterDone) return;
            waiterDone = true;
            if (onAbort !== undefined) {
              signal?.removeEventListener('abort', onAbort);
            }
          };

          onAbort = () => {
            finishWaiter();
            flight.waiters = Math.max(0, flight.waiters - 1);
            // Never abort a flight that has already published `current` (another caller may own it).
            if (!flight.published && flight.waiters === 0) {
              flight.cancelled = true;
              if (inFlightLaunch === flight) {
                inFlightLaunch = null;
              }
              flight.lifetime.abort(signal?.reason);
              // Wait for aborted launch's profile cleanup before surfacing cancellation.
              void withTimeout(flight.settled, closeTimeoutMs, 'Cancelled launch cleanup')
                .catch(() => {})
                .finally(() => {
                  reject(abortError(signal as AbortSignal));
                });
              return;
            }
            reject(abortError(signal as AbortSignal));
          };

          signal?.addEventListener('abort', onAbort, { once: true });

          flight.promise.then(
            (resolvedEntry) => {
              if (waiterDone) return;
              finishWaiter();
              flight.waiters = Math.max(0, flight.waiters - 1);
              resolve(resolvedEntry);
            },
            (err: unknown) => {
              if (waiterDone) return;
              finishWaiter();
              flight.waiters = Math.max(0, flight.waiters - 1);
              reject(err);
            },
          );
        });
      } catch (err) {
        if (!waiterDone) {
          waiterDone = true;
          if (onAbort !== undefined) {
            signal?.removeEventListener('abort', onAbort);
          }
          flight.waiters = Math.max(0, flight.waiters - 1);
        }
        throw err;
      }

      if (signal?.aborted) {
        if (entry.activeLeases === 0 && current === entry) {
          scheduleIdleEviction();
        }
        throw abortError(signal);
      }

      if (launchGen !== shutdownGeneration) {
        throw new Error('Headless browser pool shut down');
      }

      // If another concurrent waiter already consumed `maxUses` or retired this entry, loop to get a fresh one.
      if (entry.retired || !isBrowserConnected(entry.browser) || entry.uses >= maxUses) {
        retireEntry(entry);
        if (entry.activeLeases === 0) {
          void closeEntry(entry);
        }
        continue;
      }

      clearIdleTimer();
      entry.activeLeases += 1;
      entry.uses += 1;
      return entry;
    }
  };

  const releaseEntry = (entry: ManagedBrowser): void => {
    entry.activeLeases = Math.max(0, entry.activeLeases - 1);
    if (entry.activeLeases > 0) return;

    if (entry.retired || !isBrowserConnected(entry.browser)) {
      void closeEntry(entry, { force: entry.forceCloseOnDrain });
      return;
    }

    if (entry === current) {
      if (entry.uses >= maxUses) {
        void closeEntry(entry);
      } else {
        scheduleIdleEviction();
      }
    }
  };

  const disposeContextBestEffort = (entry: ManagedBrowser, context: BrowserContext): void => {
    void withTimeout(context.close(), closeTimeoutMs, 'Late context cleanup').catch(() => {
      retireEntry(entry, { forceOnDrain: true });
      if (entry.activeLeases === 0) {
        void closeEntry(entry, { force: true });
      }
    });
  };

  const openIsolatedContext = async (
    launchGen: number,
    signal?: AbortSignal,
  ): Promise<{ entry: ManagedBrowser; context: BrowserContext; page: Page }> => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const entry = await acquireEntry(launchGen, signal);
      let context: BrowserContext | null = null;
      try {
        signal?.throwIfAborted();
        context = await raceWithAbort(
          entry.browser.createBrowserContext({
            downloadBehavior: { policy: 'deny' },
          }),
          signal,
          (lateContext) => disposeContextBestEffort(entry, lateContext),
        );
        signal?.throwIfAborted();
        const createdContext = context;
        const page = await raceWithAbort(createdContext.newPage(), signal, () =>
          disposeContextBestEffort(entry, createdContext),
        );
        return { entry, context: createdContext, page };
      } catch (err) {
        let contextCleanupFailed = false;
        if (context !== null) {
          try {
            await withTimeout(context.close(), closeTimeoutMs, 'Failed context cleanup');
          } catch {
            contextCleanupFailed = true;
          }
        }

        if (signal?.aborted) {
          if (contextCleanupFailed) {
            retireEntry(entry, { forceOnDrain: true });
          }
          releaseEntry(entry);
          throw abortError(signal);
        }

        // Retire unhealthy entry; only force-close immediately if no peer lease is active on it.
        retireEntry(entry, { forceOnDrain: true });
        releaseEntry(entry);
        if (entry.activeLeases === 0) {
          await closeEntry(entry, { force: true });
        }

        if (launchGen !== shutdownGeneration) {
          throw new Error('Headless browser pool shut down');
        }
        if (attempt === 1) {
          throw err;
        }
      }
    }
    throw new Error('Failed to open isolated browser page');
  };

  const withIsolatedPage = async <T>(
    options: IsolatedPageOptions,
    run: (page: Page) => Promise<T>,
  ): Promise<T> => {
    const { signal, onCleanupWarning, onCleanupError } = options;
    signal?.throwIfAborted();

    const launchGen = shutdownGeneration;
    const { entry, context, page } = await openIsolatedContext(launchGen, signal);
    let result!: T;
    let runError: unknown;
    let hasRunError = false;
    let cleanupError: Error | null = null;

    try {
      result = await raceWithAbort(run(page), signal);
    } catch (err) {
      hasRunError = true;
      runError = err;
    } finally {
      let contextCloseError: unknown;
      try {
        await withTimeout(context.close(), closeTimeoutMs, 'Browser context close');
      } catch (err) {
        contextCloseError = err;
      }

      if (contextCloseError !== undefined) {
        const reason =
          contextCloseError instanceof Error
            ? contextCloseError.message
            : String(contextCloseError);
        // Retire this browser so no new callers attach. Only force-terminate immediately
        // if no other active peer lease is currently using it.
        retireEntry(entry, { forceOnDrain: true });
        const hasActivePeers = entry.activeLeases > 1;
        releaseEntry(entry);

        if (hasActivePeers) {
          const message = `Graceful preview cleanup failed; shared browser retired for recycling: ${reason}`;
          log().warn('browserPool.contextClose.retired', { entryId: entry.id, message });
          onCleanupWarning?.(message);
        } else {
          const closeErr = await closeEntry(entry, { force: true });
          if (closeErr !== null) {
            cleanupError = closeErr;
            onCleanupError?.(closeErr);
          } else {
            const message = `Graceful preview cleanup failed; isolated browser was terminated: ${reason}`;
            log().warn('browserPool.contextClose.recovered', { entryId: entry.id, message });
            onCleanupWarning?.(message);
          }
        }
      } else {
        releaseEntry(entry);
      }
    }

    if (hasRunError) {
      throw runError;
    }
    if (cleanupError !== null) {
      throw cleanupError;
    }
    return result;
  };

  const shutdown = async (): Promise<void> => {
    shutdownGeneration += 1;
    clearIdleTimer();

    const flight = inFlightLaunch;
    if (flight !== null) {
      flight.cancelled = true;
      inFlightLaunch = null;
      flight.lifetime.abort(new Error('Headless browser pool shut down'));
    }

    if (pendingLaunchCleanups.size > 0) {
      await Promise.allSettled(
        [...pendingLaunchCleanups].map((p) =>
          withTimeout(p, closeTimeoutMs, 'Shutdown launch cleanup').catch(() => {}),
        ),
      );
    }

    const entriesToClose = [...activeEntries];
    await Promise.allSettled(entriesToClose.map((entry) => closeEntry(entry)));

    if (closingEntries.size > 0) {
      await Promise.allSettled([...closingEntries]);
    }

    syncExitListener();
  };

  const stats = (): HeadlessBrowserPoolStats => ({
    connected: current !== null && !current.retired && isBrowserConnected(current.browser),
    activeLeases: current?.activeLeases ?? 0,
    totalUses: current?.uses ?? 0,
    hasInFlightLaunch: inFlightLaunch !== null,
  });

  return {
    withIsolatedPage,
    shutdown,
    stats,
  };
}

const defaultPool = createHeadlessBrowserPool();

export function withHeadlessBrowserPage<T>(
  options: IsolatedPageOptions,
  run: (page: Page) => Promise<T>,
): Promise<T> {
  return defaultPool.withIsolatedPage(options, run);
}

export function shutdownHeadlessBrowserPool(): Promise<void> {
  return defaultPool.shutdown();
}

export function getHeadlessBrowserPoolStats(): HeadlessBrowserPoolStats {
  return defaultPool.stats();
}
