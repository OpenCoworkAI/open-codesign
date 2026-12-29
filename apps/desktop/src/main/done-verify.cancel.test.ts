import { existsSync } from 'node:fs';
import type { LaunchOptions } from 'puppeteer-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeRuntimeVerifier } from './done-verify';
import { shutdownHeadlessBrowserPool } from './headless-browser-pool';

const chrome = vi.hoisted(() => ({
  find: vi.fn(async () => 'synthetic-chrome'),
  launch: vi.fn<(options: LaunchOptions) => Promise<never>>(),
}));
vi.mock('@open-codesign/exporters', () => ({ findSystemChrome: chrome.find }));
vi.mock('puppeteer-core', () => ({ default: { launch: chrome.launch } }));
vi.mock('./logger', () => ({ getLogger: () => ({ warn: vi.fn(), error: vi.fn() }) }));

beforeEach(() => {
  chrome.find.mockClear();
  chrome.launch.mockReset();
});

afterEach(async () => {
  await shutdownHeadlessBrowserPool();
});

describe('done browser executor cancellation', () => {
  it('rejects an already aborted verification before locating or launching a browser', async () => {
    const controller = new AbortController();
    controller.abort(new Error('Stopped'));
    await expect(
      makeRuntimeVerifier()('<html><body>Test</body></html>', {
        path: 'index.html',
        signal: controller.signal,
      }),
    ).rejects.toThrow('Stopped');
    expect(chrome.find).not.toHaveBeenCalled();
    expect(chrome.launch).not.toHaveBeenCalled();
  });

  it('aborts the pooled cold launch and cleans its disposable profile when the sole caller cancels', async () => {
    const controller = new AbortController();
    chrome.launch.mockImplementation(
      (options) =>
        new Promise((_resolve, reject) => {
          options.signal?.addEventListener('abort', () => reject(new Error('Launch cancelled')), {
            once: true,
          });
        }),
    );
    const running = makeRuntimeVerifier()('<html><body>Test</body></html>', {
      path: 'index.html',
      signal: controller.signal,
    });
    const rejected = expect(running).rejects.toThrow('Stopped');
    await vi.waitFor(() => expect(chrome.launch).toHaveBeenCalledOnce());
    const options = chrome.launch.mock.calls[0]?.[0];
    expect(options?.signal).toBeInstanceOf(AbortSignal);
    expect(options?.signal?.aborted).toBe(false);
    expect(options?.userDataDir).toBeTypeOf('string');
    controller.abort(new Error('Stopped'));
    await rejected;
    expect(options?.signal?.aborted).toBe(true);
    expect(existsSync(options?.userDataDir ?? '')).toBe(false);
  });
});
