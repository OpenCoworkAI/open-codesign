import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CodesignError, ERROR_CODES } from '@open-codesign/shared';
import { EnvHttpProxyAgent, getGlobalDispatcher } from 'undici';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Mock electron and logger before importing the module under test.
const { setProxyMock } = vi.hoisted(() => ({
  setProxyMock: vi.fn<(config: { proxyRules: string }) => Promise<void>>(async () => {}),
}));
vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn() },
  session: {
    defaultSession: {
      setProxy: (config: { proxyRules: string }) => setProxyMock(config),
    },
  },
}));

vi.mock('electron-log/main', () => ({
  default: {
    scope: () => ({
      warn: vi.fn(),
      info: vi.fn(),
      error: vi.fn(),
    }),
    transports: {
      file: { resolvePathFn: null, maxSize: 0, format: '' },
      console: { level: 'info', format: '' },
    },
    errorHandler: { startCatching: vi.fn() },
    eventLogger: { startLogging: vi.fn() },
    info: vi.fn(),
  },
}));

const readFileMock = vi.fn<(...args: unknown[]) => Promise<string>>();
const writeFileMock = vi.fn<(path: string, text: string) => Promise<void>>(async () => {});

vi.mock('node:fs/promises', () => ({
  readFile: (...args: unknown[]) => readFileMock(...args),
  writeFile: (path: string, text: string) => writeFileMock(path, text),
  mkdir: vi.fn(async () => {}),
}));

import { _resetNetworkDispatcherForTesting } from './network-dispatcher';
import { applyProxyConfig, readPersisted, registerPreferencesIpc } from './preferences-ipc';

describe('readPersisted()', () => {
  beforeEach(() => {
    readFileMock.mockReset();
    writeFileMock.mockReset();
    writeFileMock.mockImplementation(async () => {});
  });

  it('returns defaults when the file does not exist (ENOENT)', async () => {
    const notFound = Object.assign(new Error('no such file'), { code: 'ENOENT' });
    readFileMock.mockRejectedValueOnce(notFound);

    const result = await readPersisted();
    expect(result).toEqual({
      updateChannel: 'stable',
      generationTimeoutSec: 1200,
      checkForUpdatesOnStartup: false,
      dismissedUpdateVersion: '',
      diagnosticsLastReadTs: 0,
      memoryEnabled: true,
      workspaceMemoryAutoUpdate: true,
      userMemoryAutoUpdate: false,
      proxyUrl: '',
      systemNotifications: true,
    });
  });

  it('honors XDG_CONFIG_HOME when computing the persisted file path', async () => {
    const prev = process.env['XDG_CONFIG_HOME'];
    const xdg = join(tmpdir(), 'xdg-test-home');
    process.env['XDG_CONFIG_HOME'] = xdg;
    const notFound = Object.assign(new Error('no such file'), { code: 'ENOENT' });
    readFileMock.mockRejectedValueOnce(notFound);
    try {
      await readPersisted();
      expect(readFileMock).toHaveBeenLastCalledWith(
        join(xdg, 'open-codesign', 'preferences.json'),
        'utf8',
      );
    } finally {
      if (prev === undefined) process.env['XDG_CONFIG_HOME'] = undefined;
      else process.env['XDG_CONFIG_HOME'] = prev;
    }
  });

  it('throws CodesignError with PREFERENCES_READ_FAIL on a non-ENOENT error (e.g. EACCES)', async () => {
    const permissionDenied = Object.assign(new Error('permission denied'), { code: 'EACCES' });
    readFileMock.mockRejectedValueOnce(permissionDenied);

    await expect(readPersisted()).rejects.toBeInstanceOf(CodesignError);

    readFileMock.mockRejectedValueOnce(permissionDenied);
    const err = await readPersisted().catch((e: unknown) => e);
    expect((err as CodesignError).code).toBe(ERROR_CODES.PREFERENCES_READ_FAIL);
  });

  it('throws when persisted preferences are not valid JSON', async () => {
    readFileMock.mockResolvedValueOnce('{"generationTimeoutSec":');

    await expect(readPersisted()).rejects.toMatchObject({
      code: ERROR_CODES.PREFERENCES_READ_FAIL,
    });
  });

  it('throws when persisted preferences contain malformed present fields', async () => {
    readFileMock.mockResolvedValueOnce(
      JSON.stringify({ schemaVersion: 5, generationTimeoutSec: '1200' }),
    );

    await expect(readPersisted()).rejects.toMatchObject({
      code: ERROR_CODES.PREFERENCES_READ_FAIL,
      message: expect.stringContaining('generationTimeoutSec'),
    });
  });

  it.each([
    0, 21600, 43200, 86400,
  ])('preserves a persisted generation timeout of %s seconds', async (generationTimeoutSec) => {
    readFileMock.mockResolvedValueOnce(
      JSON.stringify({ schemaVersion: 10, updateChannel: 'stable', generationTimeoutSec }),
    );
    await expect(readPersisted()).resolves.toMatchObject({ generationTimeoutSec });
  });

  it('ignores unknown fields in persisted preferences from stale local builds', async () => {
    readFileMock.mockResolvedValueOnce(
      JSON.stringify({
        schemaVersion: 8,
        generationTimeoutSec: 900,
        localWorkspaceDefaultMode: 'work-on-project',
      }),
    );

    await expect(readPersisted()).resolves.toMatchObject({ generationTimeoutSec: 900 });
  });

  it('migrates schemaVersion 1 with legacy 120s timeout to the 1200s default', async () => {
    readFileMock.mockResolvedValueOnce(
      JSON.stringify({ schemaVersion: 1, updateChannel: 'stable', generationTimeoutSec: 120 }),
    );
    const result = await readPersisted();
    expect(result.generationTimeoutSec).toBe(1200);
  });

  it('preserves user-chosen non-legacy timeout across the v1 → v2 migration', async () => {
    readFileMock.mockResolvedValueOnce(
      JSON.stringify({ schemaVersion: 1, updateChannel: 'stable', generationTimeoutSec: 300 }),
    );
    const result = await readPersisted();
    expect(result.generationTimeoutSec).toBe(300);
  });

  it('migrates schemaVersion 2 with the old 600s default to 1200s', async () => {
    readFileMock.mockResolvedValueOnce(
      JSON.stringify({ schemaVersion: 2, updateChannel: 'stable', generationTimeoutSec: 600 }),
    );
    const result = await readPersisted();
    expect(result.generationTimeoutSec).toBe(1200);
  });

  it('respects an explicit 600s when schema is already v3 (user chose it post-migration)', async () => {
    readFileMock.mockResolvedValueOnce(
      JSON.stringify({ schemaVersion: 3, updateChannel: 'stable', generationTimeoutSec: 600 }),
    );
    const result = await readPersisted();
    expect(result.generationTimeoutSec).toBe(600);
  });

  it('upgrading from schema 4 seeds diagnosticsLastReadTs to now, not 0', async () => {
    readFileMock.mockResolvedValueOnce(
      JSON.stringify({
        schemaVersion: 4,
        updateChannel: 'stable',
        generationTimeoutSec: 1200,
        checkForUpdatesOnStartup: true,
        dismissedUpdateVersion: '',
      }),
    );
    const before = Date.now();
    const result = await readPersisted();
    const after = Date.now();
    expect(result.diagnosticsLastReadTs).toBeGreaterThanOrEqual(before);
    expect(result.diagnosticsLastReadTs).toBeLessThanOrEqual(after);
  });

  it('preserves an existing diagnosticsLastReadTs across a schema bump', async () => {
    readFileMock.mockResolvedValueOnce(
      JSON.stringify({
        schemaVersion: 4,
        updateChannel: 'stable',
        generationTimeoutSec: 1200,
        checkForUpdatesOnStartup: true,
        dismissedUpdateVersion: '',
        diagnosticsLastReadTs: 12345,
      }),
    );
    const result = await readPersisted();
    expect(result.diagnosticsLastReadTs).toBe(12345);
  });

  it('fresh install (ENOENT) keeps diagnosticsLastReadTs at 0', async () => {
    const notFound = Object.assign(new Error('no such file'), { code: 'ENOENT' });
    readFileMock.mockRejectedValueOnce(notFound);
    const result = await readPersisted();
    expect(result.diagnosticsLastReadTs).toBe(0);
  });

  it('schema migration persists the seed so subsequent reads return the same ts', async () => {
    // Simulate a tiny in-memory filesystem: the first read returns the
    // pre-migration blob, the migration writes back, and the second read sees
    // the written blob.
    let onDisk = JSON.stringify({
      schemaVersion: 4,
      updateChannel: 'stable',
      generationTimeoutSec: 1200,
      checkForUpdatesOnStartup: true,
      dismissedUpdateVersion: '',
    });
    readFileMock.mockImplementation(async () => onDisk);
    writeFileMock.mockImplementation(async (_path: string, text: string) => {
      onDisk = text;
    });
    const first = await readPersisted();
    expect(first.diagnosticsLastReadTs).toBeGreaterThan(0);
    const second = await readPersisted();
    expect(second.diagnosticsLastReadTs).toBe(first.diagnosticsLastReadTs);
  });

  it('schema migration writes the seeded preferences to disk', async () => {
    readFileMock.mockResolvedValueOnce(
      JSON.stringify({
        schemaVersion: 4,
        updateChannel: 'stable',
        generationTimeoutSec: 1200,
        checkForUpdatesOnStartup: true,
        dismissedUpdateVersion: '',
      }),
    );
    writeFileMock.mockImplementationOnce(async () => {});
    const before = Date.now();
    const result = await readPersisted();
    const after = Date.now();
    const lastCall = writeFileMock.mock.calls.at(-1);
    if (!lastCall) throw new Error('writeFile was not called during migration');
    const written = JSON.parse(lastCall[1] as string) as {
      schemaVersion: number;
      diagnosticsLastReadTs: number;
    };
    expect(written.schemaVersion).toBe(10);
    expect(written.diagnosticsLastReadTs).toBe(result.diagnosticsLastReadTs);
    expect(written.diagnosticsLastReadTs).toBeGreaterThanOrEqual(before);
    expect(written.diagnosticsLastReadTs).toBeLessThanOrEqual(after);
  });
});

describe('preferences memory schema fields', () => {
  // Capture ipcMain.handle calls so we can invoke registered handlers directly.
  // biome-ignore lint/suspicious/noExplicitAny: test helper
  const handlers: Record<string, (...args: any[]) => unknown> = {};

  beforeEach(async () => {
    readFileMock.mockReset();
    writeFileMock.mockReset();
    writeFileMock.mockImplementation(async () => {});
    for (const key of Object.keys(handlers)) delete handlers[key];
    const { ipcMain } = await import('electron');
    vi.mocked(ipcMain.handle).mockImplementation((channel, handler) => {
      handlers[channel] = handler;
    });
    // Re-register so the new mockImplementation captures the handlers.
    registerPreferencesIpc();
  });

  it('reads checkForUpdatesOnStartup and dismissedUpdateVersion with v4 defaults when absent', async () => {
    readFileMock.mockResolvedValueOnce(
      JSON.stringify({ schemaVersion: 3, updateChannel: 'stable', generationTimeoutSec: 1200 }),
    );
    const prefs = await readPersisted();
    expect(prefs.checkForUpdatesOnStartup).toBe(false);
    expect(prefs.dismissedUpdateVersion).toBe('');
  });

  it('does not register unversioned preferences channels', () => {
    expect(handlers['preferences:v1:get']).toBeDefined();
    expect(handlers['preferences:v1:update']).toBeDefined();
    expect(handlers['preferences:get']).toBeUndefined();
    expect(handlers['preferences:update']).toBeUndefined();
  });

  it('rejects unknown update fields instead of dropping them', async () => {
    const readCalls = readFileMock.mock.calls.length;
    const writeCalls = writeFileMock.mock.calls.length;
    await expect(
      (handlers['preferences:v1:update'] as (_e: null, raw: unknown) => Promise<unknown>)(null, {
        dismissedUpdateVersion: '0.2.1',
        accidentalField: true,
      }),
    ).rejects.toThrow(/unsupported field/);
    expect(readFileMock).toHaveBeenCalledTimes(readCalls);
    expect(writeFileMock).toHaveBeenCalledTimes(writeCalls);
  });

  it.each([
    0, 21600, 43200, 86400,
  ])('round-trips a generation timeout of %s seconds through preferences:v1:update', async (generationTimeoutSec) => {
    readFileMock.mockResolvedValueOnce(
      JSON.stringify({ schemaVersion: 10, generationTimeoutSec: 1200 }),
    );
    const updated = await (
      handlers['preferences:v1:update'] as (_e: null, raw: unknown) => Promise<unknown>
    )(null, { generationTimeoutSec });
    expect(updated).toMatchObject({ generationTimeoutSec });

    const lastCall = writeFileMock.mock.calls.at(-1);
    if (!lastCall) throw new Error('writeFile was not called');
    expect(JSON.parse(lastCall[1])).toMatchObject({ schemaVersion: 10, generationTimeoutSec });
    readFileMock.mockResolvedValueOnce(lastCall[1]);
    await expect(readPersisted()).resolves.toMatchObject({ generationTimeoutSec });
  });

  it.each([
    -1,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
  ])('rejects an invalid generation timeout of %s before accessing preferences', async (generationTimeoutSec) => {
    await expect(
      (handlers['preferences:v1:update'] as (_e: null, raw: unknown) => Promise<unknown>)(null, {
        generationTimeoutSec,
      }),
    ).rejects.toMatchObject({ code: ERROR_CODES.IPC_BAD_INPUT });
    expect(readFileMock).not.toHaveBeenCalled();
    expect(writeFileMock).not.toHaveBeenCalled();
  });

  it('round-trips dismissedUpdateVersion through preferences:v1:update', async () => {
    // First read (in the update handler) returns the current stored preferences.
    readFileMock.mockResolvedValueOnce(
      JSON.stringify({
        schemaVersion: 4,
        updateChannel: 'stable',
        generationTimeoutSec: 1200,
        checkForUpdatesOnStartup: true,
        dismissedUpdateVersion: '',
      }),
    );
    const updated = await (
      handlers['preferences:v1:update'] as (_e: null, raw: unknown) => Promise<unknown>
    )(null, { dismissedUpdateVersion: '0.2.1' });
    expect((updated as { dismissedUpdateVersion: string }).dismissedUpdateVersion).toBe('0.2.1');

    // Verify writeFile was called with the updated value.
    const lastCall = writeFileMock.mock.calls.at(-1);
    if (!lastCall) throw new Error('writeFile was not called');
    const written = JSON.parse(lastCall[1] as string) as { dismissedUpdateVersion: string };
    expect(written.dismissedUpdateVersion).toBe('0.2.1');
  });

  it('defaults memory on, keeps workspace updates on, and keeps user learning off', async () => {
    readFileMock.mockResolvedValueOnce(
      JSON.stringify({
        schemaVersion: 5,
        updateChannel: 'stable',
        generationTimeoutSec: 1200,
        checkForUpdatesOnStartup: true,
        dismissedUpdateVersion: '',
        diagnosticsLastReadTs: 1,
      }),
    );
    const prefs = await readPersisted();
    expect(prefs.memoryEnabled).toBe(true);
    expect(prefs.workspaceMemoryAutoUpdate).toBe(true);
    expect(prefs.userMemoryAutoUpdate).toBe(false);

    readFileMock.mockResolvedValueOnce(
      JSON.stringify({
        schemaVersion: 6,
        updateChannel: 'stable',
        generationTimeoutSec: 1200,
        checkForUpdatesOnStartup: true,
        dismissedUpdateVersion: '',
        diagnosticsLastReadTs: 1,
        memoryEnabled: true,
        workspaceMemoryAutoUpdate: true,
        userMemoryAutoUpdate: false,
      }),
    );
    const updated = await (
      handlers['preferences:v1:update'] as (_e: null, raw: unknown) => Promise<unknown>
    )(null, { memoryEnabled: false, workspaceMemoryAutoUpdate: false, userMemoryAutoUpdate: true });

    expect(updated).toMatchObject({
      memoryEnabled: false,
      workspaceMemoryAutoUpdate: false,
      userMemoryAutoUpdate: true,
    });
    const lastCall = writeFileMock.mock.calls.at(-1);
    if (!lastCall) throw new Error('writeFile was not called');
    const written = JSON.parse(lastCall[1] as string) as {
      schemaVersion: number;
      memoryEnabled: boolean;
      workspaceMemoryAutoUpdate: boolean;
      userMemoryAutoUpdate: boolean;
    };
    expect(written.schemaVersion).toBe(10);
    expect(written.memoryEnabled).toBe(false);
    expect(written.workspaceMemoryAutoUpdate).toBe(false);
    expect(written.userMemoryAutoUpdate).toBe(true);
  });

  it('round-trips proxyUrl through preferences:v1:update and re-applies the proxy', async () => {
    readFileMock.mockResolvedValueOnce(
      JSON.stringify({
        schemaVersion: 9,
        updateChannel: 'stable',
        generationTimeoutSec: 1200,
        checkForUpdatesOnStartup: false,
        dismissedUpdateVersion: '',
        diagnosticsLastReadTs: 1,
        memoryEnabled: true,
        workspaceMemoryAutoUpdate: true,
        userMemoryAutoUpdate: false,
        proxyUrl: '',
      }),
    );
    setProxyMock.mockClear();
    const updated = await (
      handlers['preferences:v1:update'] as (_e: null, raw: unknown) => Promise<unknown>
    )(null, { proxyUrl: 'http://127.0.0.1:7890' });

    expect((updated as { proxyUrl: string }).proxyUrl).toBe('http://127.0.0.1:7890');
    const lastCall = writeFileMock.mock.calls.at(-1);
    if (!lastCall) throw new Error('writeFile was not called');
    const written = JSON.parse(lastCall[1] as string) as { proxyUrl: string };
    expect(written.proxyUrl).toBe('http://127.0.0.1:7890');
    expect(setProxyMock).toHaveBeenCalledWith({ proxyRules: 'http://127.0.0.1:7890' });
  });

  it('rejects non-string and invalid non-HTTP(S) proxyUrl updates without persisting', async () => {
    await expect(
      (handlers['preferences:v1:update'] as (_e: null, raw: unknown) => Promise<unknown>)(null, {
        proxyUrl: 42,
      }),
    ).rejects.toMatchObject({
      code: ERROR_CODES.IPC_BAD_INPUT,
      message: expect.stringContaining('proxyUrl must be a string'),
    });

    for (const invalid of [
      'not-a-url',
      'socks5://127.0.0.1:1080',
      'ftp://proxy:21',
      'http://',
      'http://127.0.0.1:7890/pac',
      'http://127.0.0.1:7890?a=1',
      'http://127.0.0.1:7890#hash',
      'http://user:100%pass@127.0.0.1:7890',
      'http://127.0.0.1:7890\nfoo',
    ]) {
      writeFileMock.mockClear();
      await expect(
        (handlers['preferences:v1:update'] as (_e: null, raw: unknown) => Promise<unknown>)(null, {
          proxyUrl: invalid,
        }),
      ).rejects.toMatchObject({
        code: ERROR_CODES.IPC_BAD_INPUT,
        message: expect.stringContaining('http:// or https://'),
      });
      expect(writeFileMock).not.toHaveBeenCalled();
    }
  });

  it('leaves system notifications off for installs upgraded from an earlier schema', async () => {
    readFileMock.mockResolvedValueOnce(
      JSON.stringify({ schemaVersion: 9, diagnosticsLastReadTs: 1, proxyUrl: '' }),
    );

    const prefs = await readPersisted();
    expect(prefs.systemNotifications).toBe(false);
  });

  it('keeps an upgraded install opted out when another preference is saved', async () => {
    readFileMock.mockResolvedValueOnce(
      JSON.stringify({ schemaVersion: 9, diagnosticsLastReadTs: 1, proxyUrl: '' }),
    );
    await (handlers['preferences:v1:update'] as (_e: null, raw: unknown) => Promise<unknown>)(
      null,
      { proxyUrl: 'http://127.0.0.1:7890' },
    );

    const lastCall = writeFileMock.mock.calls.at(-1);
    if (!lastCall) throw new Error('writeFile was not called');
    const written = JSON.parse(lastCall[1] as string) as {
      schemaVersion: number;
      systemNotifications: boolean;
    };
    expect(written.schemaVersion).toBe(10);
    expect(written.systemNotifications).toBe(false);
  });

  it('round-trips systemNotifications through preferences:v1:update', async () => {
    readFileMock.mockResolvedValueOnce(
      JSON.stringify({ schemaVersion: 10, diagnosticsLastReadTs: 1, systemNotifications: true }),
    );
    const updated = await (
      handlers['preferences:v1:update'] as (_e: null, raw: unknown) => Promise<unknown>
    )(null, { systemNotifications: false });

    expect((updated as { systemNotifications: boolean }).systemNotifications).toBe(false);
    const lastCall = writeFileMock.mock.calls.at(-1);
    if (!lastCall) throw new Error('writeFile was not called');
    const written = JSON.parse(lastCall[1] as string) as {
      schemaVersion: number;
      systemNotifications: boolean;
    };
    expect(written.schemaVersion).toBe(10);
    expect(written.systemNotifications).toBe(false);
  });

  afterEach(async () => {
    await applyProxyConfig('');
    _resetNetworkDispatcherForTesting();
    delete process.env['HTTP_PROXY'];
    delete process.env['HTTPS_PROXY'];
    delete process.env['http_proxy'];
    delete process.env['https_proxy'];
  });

  it('rejects non-boolean systemNotifications updates and persisted values', async () => {
    await expect(
      (handlers['preferences:v1:update'] as (_e: null, raw: unknown) => Promise<unknown>)(null, {
        systemNotifications: 'yes',
      }),
    ).rejects.toThrow(/systemNotifications must be a boolean/);

    readFileMock.mockResolvedValueOnce(
      JSON.stringify({ schemaVersion: 10, diagnosticsLastReadTs: 1, systemNotifications: 1 }),
    );
    await expect(readPersisted()).rejects.toThrow(/systemNotifications must be a boolean/);
  });
});

describe('applyProxyConfig()', () => {
  beforeEach(() => {
    _resetNetworkDispatcherForTesting();
    setProxyMock.mockClear();
    delete process.env['HTTP_PROXY'];
    delete process.env['HTTPS_PROXY'];
    delete process.env['http_proxy'];
    delete process.env['https_proxy'];
  });

  afterEach(async () => {
    await applyProxyConfig('');
    _resetNetworkDispatcherForTesting();
    delete process.env['HTTP_PROXY'];
    delete process.env['HTTPS_PROXY'];
    delete process.env['http_proxy'];
    delete process.env['https_proxy'];
  });

  it('sets HTTP(S)_PROXY env vars and Chromium proxy when a URL is provided', async () => {
    await applyProxyConfig('http://10.0.0.1:8080');
    expect(process.env['HTTP_PROXY']).toBe('http://10.0.0.1:8080');
    expect(process.env['HTTPS_PROXY']).toBe('http://10.0.0.1:8080');
    expect(setProxyMock).toHaveBeenCalledWith({ proxyRules: 'http://10.0.0.1:8080' });
  });

  it('mirrors the URL into lowercase env var spellings so Node http picks it up', async () => {
    // Pre-seed lowercase to a stale value; the upper-only write would have left
    // this in place and Node's http module would have preferred it.
    process.env['http_proxy'] = 'http://stale-shell-value';
    process.env['https_proxy'] = 'http://stale-shell-value';
    await applyProxyConfig('http://10.0.0.1:8080');
    expect(process.env['http_proxy']).toBe('http://10.0.0.1:8080');
    expect(process.env['https_proxy']).toBe('http://10.0.0.1:8080');
  });

  it('clears env vars (both cases) and Chromium proxy when the URL is empty', async () => {
    process.env['HTTP_PROXY'] = 'http://stale';
    process.env['HTTPS_PROXY'] = 'http://stale';
    process.env['http_proxy'] = 'http://stale';
    process.env['https_proxy'] = 'http://stale';
    await applyProxyConfig('');
    expect(process.env['HTTP_PROXY']).toBeUndefined();
    expect(process.env['HTTPS_PROXY']).toBeUndefined();
    expect(process.env['http_proxy']).toBeUndefined();
    expect(process.env['https_proxy']).toBeUndefined();
    expect(setProxyMock).toHaveBeenCalledWith({ proxyRules: '' });
  });

  it('trims surrounding whitespace before applying', async () => {
    await applyProxyConfig('   http://10.0.0.1:8080   ');
    expect(process.env['HTTP_PROXY']).toBe('http://10.0.0.1:8080');
    expect(process.env['http_proxy']).toBe('http://10.0.0.1:8080');
    expect(setProxyMock).toHaveBeenCalledWith({ proxyRules: 'http://10.0.0.1:8080' });
  });

  it('installs EnvHttpProxyAgent for HTTP(S) proxy and restores original dispatcher when cleared or switched to unsupported scheme', async () => {
    const initial = getGlobalDispatcher();

    // Clearing on cold start is a no-op and keeps the original dispatcher untouched.
    await applyProxyConfig('');
    expect(getGlobalDispatcher()).toBe(initial);

    await applyProxyConfig('http://10.0.0.1:8080');
    const proxyDispatcher = getGlobalDispatcher();
    expect(proxyDispatcher).toBeInstanceOf(EnvHttpProxyAgent);

    // Switching to an unsupported scheme must NOT retain the previous HTTP EnvHttpProxyAgent.
    await applyProxyConfig('socks5://127.0.0.1:1080');
    expect(getGlobalDispatcher()).toBe(initial);
    expect(setProxyMock).toHaveBeenCalledWith({ proxyRules: 'socks5://127.0.0.1:1080' });

    // Switching back to HTTP proxy and then clearing restores the original dispatcher.
    await applyProxyConfig('https://10.0.0.1:8443');
    expect(getGlobalDispatcher()).toBeInstanceOf(EnvHttpProxyAgent);
    await applyProxyConfig('');
    expect(getGlobalDispatcher()).toBe(initial);
  });

  it('serializes overlapping applyProxyConfig calls so the latest update always wins', async () => {
    let releaseFirst!: () => void;
    const firstBlocked = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    setProxyMock.mockImplementationOnce(async () => {
      await firstBlocked;
    });

    const p1 = applyProxyConfig('http://10.0.0.1:8080');
    // Yield a microtask so p1 actually enters Chromium's in-flight setProxy() call.
    await Promise.resolve();
    const p2 = applyProxyConfig('http://10.0.0.2:8080');
    const p3 = applyProxyConfig('');

    releaseFirst();
    await Promise.all([p1, p2, p3]);

    // p2 was superseded while p1 was in flight, and p3 ran last.
    expect(setProxyMock.mock.calls.map((c) => c[0]?.proxyRules)).toEqual([
      'http://10.0.0.1:8080',
      '',
    ]);
    expect(process.env['HTTP_PROXY']).toBeUndefined();
    expect(getGlobalDispatcher()).not.toBeInstanceOf(EnvHttpProxyAgent);
  });

  it('recovers and runs subsequent applyProxyConfig calls even after an earlier setProxy rejection', async () => {
    setProxyMock.mockRejectedValueOnce(new Error('chromium setProxy failed'));
    await expect(applyProxyConfig('http://10.0.0.1:8080')).rejects.toThrow(
      'chromium setProxy failed',
    );

    await expect(applyProxyConfig('')).resolves.toBeUndefined();
    expect(process.env['HTTP_PROXY']).toBeUndefined();
    expect(getGlobalDispatcher()).not.toBeInstanceOf(EnvHttpProxyAgent);
  });
});
