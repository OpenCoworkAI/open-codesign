/**
 * Tests for settings IPC channel versioning.
 *
 * These tests verify that registerOnboardingIpc exposes only the versioned
 * v1 settings channels. v0.2 is the shipped IPC surface, so renderer/main IPC
 * drift should fail loudly instead of being hidden by unversioned compatibility
 * handlers.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CodesignApi } from '../preload';

const electronBridge = vi.hoisted(() => ({
  exposeInMainWorld: vi.fn<(name: string, api: CodesignApi) => void>(),
  invoke: vi.fn(),
}));

// Collect registered channel names via a mock ipcMain.
const registeredChannels: string[] = [];

// Track handler implementations so we can call them directly.
const handlers = new Map<string, (...args: unknown[]) => unknown>();

async function registerIpcForTest(): Promise<void> {
  registeredChannels.length = 0;
  handlers.clear();
  const { registerOnboardingIpc } = await import('./onboarding-ipc');
  registerOnboardingIpc();
}

vi.mock('./electron-runtime', () => ({
  ipcMain: {
    handle: (channel: string, fn: (...args: unknown[]) => unknown) => {
      registeredChannels.push(channel);
      handlers.set(channel, fn);
    },
  },
  dialog: { showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] })) },
  shell: { openPath: vi.fn() },
}));

// Stub Electron modules that electron-runtime would otherwise pull in.
vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: electronBridge.exposeInMainWorld },
  ipcRenderer: electronBridge,
  app: { getPath: vi.fn(() => '/tmp'), isPackaged: false, getVersion: vi.fn(() => '0.0.0') },
  ipcMain: { handle: vi.fn() },
  safeStorage: { isEncryptionAvailable: vi.fn(() => false) },
  shell: { openPath: vi.fn() },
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

vi.mock('./config', () => ({
  defaultConfigDir: () => '/tmp/config',
  readConfig: vi.fn(async () => null),
  writeConfig: vi.fn(async () => {}),
}));

vi.mock('./keychain', () => ({
  encryptSecret: vi.fn((s: string) => `enc:${s}`),
  decryptSecret: vi.fn((s: string) => s.replace('enc:', '')),
  maskSecret: vi.fn((s: string) => (s.length > 8 ? `${s.slice(0, 4)}***${s.slice(-4)}` : '***')),
  buildSecretRef: vi.fn((s: string) => ({
    ciphertext: `enc:${s}`,
    mask: s.length > 8 ? `${s.slice(0, 4)}***${s.slice(-4)}` : '***',
  })),
  migrateSecrets: vi.fn((cfg: { secrets?: Record<string, unknown> }) => ({
    config: cfg,
    changed: false,
  })),
}));

vi.mock('./storage-settings', () => ({
  buildAppPathsForLocations: vi.fn(() => ({})),
  getDefaultUserDataDir: vi.fn(() => '/tmp/data'),
  patchForStorageKind: vi.fn((kind: string, dir: string) => ({ [`${kind}Dir`]: dir })),
  readPersistedStorageLocations: vi.fn(async () => ({})),
  writeStorageLocations: vi.fn(async () => ({})),
}));

vi.mock('./logger', () => ({
  defaultLogsDir: () => '/tmp/logs',
  getLogger: () => ({
    warn: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
  }),
}));

vi.mock('./imports/codex-config', () => ({
  readCodexConfig: vi.fn(async () => null),
  codexAuthPath: vi.fn(() => '/tmp/codex-auth.json'),
  ALLOWED_IMPORT_ENV_KEYS: new Set([
    'ANTHROPIC_API_KEY',
    'ANTHROPIC_AUTH_TOKEN',
    'CEREBRAS_API_KEY',
    'DEEPSEEK_API_KEY',
    'GEMINI_API_KEY',
    'GROQ_API_KEY',
    'OPENAI_API_KEY',
    'OPENROUTER_API_KEY',
    'XAI_API_KEY',
  ]),
}));

vi.mock('./imports/claude-code-config', () => ({
  readClaudeCodeSettings: vi.fn(async () => null),
}));

vi.mock('./imports/gemini-cli-config', () => ({
  readGeminiCliConfig: vi.fn(async () => null),
}));

vi.mock('./imports/opencode-config', () => ({
  readOpencodeConfig: vi.fn(async () => null),
}));

vi.mock('@open-codesign/providers', () => ({
  looksLikeClaudeOAuthToken: vi.fn(() => false),
  pingProvider: vi.fn(async () => ({ ok: true, modelCount: 1 })),
  withClaudeCodeIdentity: vi.fn(
    (_wire: unknown, _baseUrl: unknown, headers: Record<string, string>) => headers,
  ),
}));

describe('registerOnboardingIpc — channel versioning', () => {
  it('routes search settings through safe versioned get/save/test handlers', async () => {
    const { hydrateConfig, WEB_SEARCH_SETTINGS_CHANNELS } = await import('@open-codesign/shared');
    const { setCachedConfig } = await import('./onboarding/config-cache');
    const network = await import('./web-research-network');
    const probe = vi.spyOn(network, 'testTavilyConnection').mockResolvedValue({ status: 'ok' });
    setCachedConfig(
      hydrateConfig({
        version: 3,
        activeProvider: '',
        activeModel: '',
        providers: {},
        secrets: {},
      }),
    );
    await registerIpcForTest();
    try {
      const get = handlers.get(WEB_SEARCH_SETTINGS_CHANNELS.get);
      const save = handlers.get(WEB_SEARCH_SETTINGS_CHANNELS.save);
      const test = handlers.get(WEB_SEARCH_SETTINGS_CHANNELS.test);
      expect(get).toBeDefined();
      expect(save).toBeDefined();
      expect(test).toBeDefined();
      expect(await get?.({})).toMatchObject({
        enabled: false,
        hasKey: false,
        backend: 'auto',
        nativeEnabled: false,
        maxNativeRequests: 12,
      });
      expect(await save?.({}, { apiKey: 'tvly-ipc-fixture' })).toMatchObject({
        ok: true,
        settings: { enabled: false, hasKey: true },
      });
      expect(await save?.({}, { enabled: true })).toMatchObject({
        ok: true,
        settings: { enabled: true, hasKey: true },
      });
      const listProviders = handlers.get('settings:v1:list-providers');
      expect(listProviders).toBeDefined();
      expect(await listProviders?.({})).toEqual([]);
      expect(await get?.({})).toMatchObject({ enabled: true, hasKey: true });
      expect(probe).not.toHaveBeenCalled();
      expect(await test?.({})).toEqual({ status: 'ok' });
      expect(probe).toHaveBeenCalledExactlyOnceWith('tvly-ipc-fixture', 15000);
      expect(await save?.({}, { clearKey: true })).toMatchObject({
        ok: true,
        settings: { enabled: true, hasKey: false },
      });
      expect(await test?.({})).toEqual({ status: 'missing-key' });
      expect(probe).toHaveBeenCalledOnce();
    } finally {
      probe.mockRestore();
    }
  }, 15_000);
  it('preserves safe save errors through the main handler and preload invoke bridge', async () => {
    const { CodesignError, ERROR_CODES, hydrateConfig } = await import('@open-codesign/shared');
    const { buildSecretRef } = await import('./keychain');
    const { writeConfig } = await import('./config');
    const { getCachedConfig, setCachedConfig } = await import('./onboarding/config-cache');
    setCachedConfig(
      hydrateConfig({
        version: 3,
        activeProvider: '',
        activeModel: '',
        providers: {},
        secrets: {},
      }),
    );
    await registerIpcForTest();
    const replies: unknown[] = [];
    electronBridge.invoke.mockImplementation(async (channel: string, input: unknown) => {
      const handler = handlers.get(channel);
      if (!handler) throw new Error('Missing IPC handler');
      try {
        const reply: unknown = structuredClone(await handler({}, input));
        replies.push(reply);
        return reply;
      } catch (err) {
        // Match Electron invoke: a thrown error loses its custom code and cause.
        throw new Error(err instanceof Error ? err.message : String(err));
      }
    });
    await import('../preload');
    const api = electronBridge.exposeInMainWorld.mock.calls[0]?.[1];
    if (!api) throw new Error('Missing exposed API');

    const rendererSave = async (input: Parameters<CodesignApi['webSearch']['save']>[0]) => {
      try {
        return structuredClone(await api.webSearch.save(structuredClone(input)));
      } catch (err) {
        // contextBridge also drops Error custom properties, so failures must remain plain data.
        throw new Error(err instanceof Error ? err.message : String(err));
      }
    };
    expect(await rendererSave({ enabled: false })).toMatchObject({
      ok: true,
      settings: { enabled: false, hasKey: false },
    });
    const before = structuredClone(getCachedConfig());
    vi.mocked(writeConfig).mockClear();
    for (const [error, code] of [
      [
        new CodesignError('private key fixture', ERROR_CODES.KEYCHAIN_UNAVAILABLE),
        'KEYCHAIN_UNAVAILABLE',
      ],
      [new Error('private adapter failure fixture'), 'WEB_SEARCH_SAVE_FAILED'],
    ] as const) {
      vi.mocked(buildSecretRef).mockImplementationOnce(() => {
        throw error;
      });
      expect(await rendererSave({ apiKey: 'tvly-private-fixture' })).toEqual({ ok: false, code });
      expect(replies.at(-1)).toEqual({ ok: false, code });
    }
    expect(await rendererSave({ apiKey: '' })).toEqual({ ok: false, code: 'IPC_BAD_INPUT' });
    expect(replies.at(-1)).toEqual({ ok: false, code: 'IPC_BAD_INPUT' });
    expect(JSON.stringify(replies)).not.toContain('private');
    expect(getCachedConfig()).toEqual(before);
    expect(writeConfig).not.toHaveBeenCalled();
  }, 15_000);

  it('registers settings:v1:list-providers without the unversioned settings:list-providers shim', async () => {
    await registerIpcForTest();

    expect(registeredChannels).toContain('settings:v1:list-providers');
    expect(registeredChannels).not.toContain('settings:list-providers');
  }, 15_000);

  it('registers all settings v1 channels', async () => {
    await registerIpcForTest();

    const v1Channels = [
      'settings:v1:list-providers',
      'settings:v1:add-provider',
      'settings:v1:delete-provider',
      'settings:v1:set-active-provider',
      'settings:v1:get-paths',
      'settings:v1:choose-storage-folder',
      'settings:v1:open-folder',
      'settings:v1:reset-onboarding',
      'settings:v1:toggle-devtools',
    ];

    for (const ch of v1Channels) {
      expect(registeredChannels).toContain(ch);
    }
  }, 15_000);

  it('does not register unversioned settings channels', async () => {
    await registerIpcForTest();

    const unversionedChannels = [
      'settings:list-providers',
      'settings:add-provider',
      'settings:delete-provider',
      'settings:set-active-provider',
      'settings:get-paths',
      'settings:choose-storage-folder',
      'settings:open-folder',
      'settings:reset-onboarding',
      'settings:toggle-devtools',
    ];

    for (const ch of unversionedChannels) {
      expect(registeredChannels).not.toContain(ch);
    }
  });

  it('lets settings add the keyless Ollama builtin without storing an empty secret', async () => {
    const { readConfig, writeConfig } = await import('./config');
    vi.mocked(readConfig).mockResolvedValueOnce(null);
    vi.mocked(writeConfig).mockClear();
    const { loadConfigOnBoot, registerOnboardingIpc } = await import('./onboarding-ipc');
    await loadConfigOnBoot();
    registerOnboardingIpc();

    const handler = handlers.get('settings:v1:add-provider');
    expect(handler).toBeDefined();

    const rows = (await handler?.(
      {},
      {
        provider: 'ollama',
        apiKey: '',
        modelPrimary: 'llama3.2',
      },
    )) as Array<{ provider: string }>;

    const written = vi.mocked(writeConfig).mock.calls.at(-1)?.[0];
    expect(written?.providers['ollama']).toMatchObject({
      id: 'ollama',
      name: 'Ollama (local)',
      requiresApiKey: false,
    });
    expect(written?.secrets['ollama']).toBeUndefined();
    expect(rows.some((row) => row.provider === 'ollama')).toBe(true);
  });

  it('trims modelPrimary before writing builtin provider settings', async () => {
    const { readConfig, writeConfig } = await import('./config');
    vi.mocked(readConfig).mockResolvedValueOnce(null);
    vi.mocked(writeConfig).mockClear();
    const { loadConfigOnBoot, registerOnboardingIpc } = await import('./onboarding-ipc');
    await loadConfigOnBoot();
    registerOnboardingIpc();

    const handler = handlers.get('settings:v1:add-provider');
    expect(handler).toBeDefined();

    await handler?.(
      {},
      {
        provider: 'openai',
        apiKey: 'sk-test',
        modelPrimary: '  gpt-5.4  ',
      },
    );

    const written = vi.mocked(writeConfig).mock.calls.at(-1)?.[0];
    expect(written?.activeModel).toBe('gpt-5.4');
  });

  it('registers the canonical config:v1:set-provider-and-models handler', async () => {
    const { registerOnboardingIpc } = await import('./onboarding-ipc');
    registerOnboardingIpc();
    expect(registeredChannels).toContain('config:v1:set-provider-and-models');
  });
});

describe('config:v1:set-provider-and-models — payload validation', () => {
  it('rejects unsupported provider ids instead of inventing a custom provider', async () => {
    const { registerOnboardingIpc } = await import('./onboarding-ipc');
    registerOnboardingIpc();
    const handler = handlers.get('config:v1:set-provider-and-models');
    expect(handler).toBeDefined();
    if (!handler) return;
    await expect(
      handler({} as never, {
        provider: 'openia',
        apiKey: 'sk-test',
        modelPrimary: 'gpt-4o',
        setAsActive: true,
      }),
    ).rejects.toThrow(/not supported/);
  });

  it('rejects payloads without a setAsActive boolean', async () => {
    const { registerOnboardingIpc } = await import('./onboarding-ipc');
    registerOnboardingIpc();
    const handler = handlers.get('config:v1:set-provider-and-models');
    expect(handler).toBeDefined();
    if (!handler) return;
    await expect(
      handler({} as never, {
        provider: 'openrouter',
        apiKey: 'sk-test',
        modelPrimary: 'a',
      }),
    ).rejects.toThrow(/setAsActive/);
  });

  it('rejects payloads with an unsupported schemaVersion', async () => {
    const { registerOnboardingIpc } = await import('./onboarding-ipc');
    registerOnboardingIpc();
    const handler = handlers.get('config:v1:set-provider-and-models');
    if (!handler) throw new Error('handler missing');
    await expect(
      handler({} as never, {
        schemaVersion: 99,
        provider: 'openrouter',
        apiKey: 'sk-test',
        modelPrimary: 'a',
        setAsActive: true,
      }),
    ).rejects.toThrow(/schemaVersion/);
  });
});

describe('settings:v1:set-active-provider — payload validation', () => {
  it('rejects unknown fields instead of dropping them', async () => {
    const { readConfig, writeConfig } = await import('./config');
    const { loadConfigOnBoot, registerOnboardingIpc } = await import('./onboarding-ipc');
    vi.mocked(writeConfig).mockClear();
    vi.mocked(readConfig).mockResolvedValueOnce({
      version: 3,
      activeProvider: 'openai',
      activeModel: 'gpt-4o',
      secrets: { openai: { ciphertext: 'enc:sk-openai', mask: 'sk-***ai' } },
      providers: {
        openai: {
          id: 'openai',
          name: 'OpenAI',
          builtin: true,
          wire: 'openai-chat',
          baseUrl: 'https://api.openai.com/v1',
          defaultModel: 'gpt-4o',
        },
      },
      provider: 'openai',
      modelPrimary: 'gpt-4o',
      baseUrls: {},
    });
    await loadConfigOnBoot();
    registerOnboardingIpc();
    const handler = handlers.get('settings:v1:set-active-provider');
    if (!handler) throw new Error('handler missing');

    await expect(
      handler({} as never, {
        provider: 'openai',
        modelPrimary: 'gpt-4o',
        typoedField: true,
      }),
    ).rejects.toThrow(/unsupported field "typoedField"/);
    expect(writeConfig).not.toHaveBeenCalled();
  });

  it('trims provider and model before persisting active settings', async () => {
    const { readConfig, writeConfig } = await import('./config');
    const { loadConfigOnBoot, registerOnboardingIpc } = await import('./onboarding-ipc');
    vi.mocked(writeConfig).mockClear();
    vi.mocked(readConfig).mockResolvedValueOnce({
      version: 3,
      activeProvider: 'openai',
      activeModel: 'gpt-4o',
      secrets: { openai: { ciphertext: 'enc:sk-openai', mask: 'sk-***ai' } },
      providers: {
        openai: {
          id: 'openai',
          name: 'OpenAI',
          builtin: true,
          wire: 'openai-chat',
          baseUrl: 'https://api.openai.com/v1',
          defaultModel: 'gpt-4o',
        },
      },
      provider: 'openai',
      modelPrimary: 'gpt-4o',
      baseUrls: {},
    });
    await loadConfigOnBoot();
    registerOnboardingIpc();
    const handler = handlers.get('settings:v1:set-active-provider');
    if (!handler) throw new Error('handler missing');

    await handler({} as never, {
      provider: ' openai ',
      modelPrimary: ' gpt-4o-mini ',
    });

    const written = vi.mocked(writeConfig).mock.calls.at(-1)?.[0];
    expect(written?.activeProvider).toBe('openai');
    expect(written?.activeModel).toBe('gpt-4o-mini');
  });
});

describe('config:v1:remove-provider — empty-state normalization', () => {
  it('returns provider:null after removing the last configured provider', async () => {
    const { hydrateConfig } = await import('@open-codesign/shared');
    const { readConfig, writeConfig } = await import('./config');
    const { loadConfigOnBoot, registerOnboardingIpc } = await import('./onboarding-ipc');
    vi.mocked(writeConfig).mockClear();
    vi.mocked(readConfig).mockResolvedValueOnce(
      hydrateConfig({
        version: 3,
        activeProvider: 'custom-only',
        activeModel: 'gpt-test',
        secrets: {
          'custom-only': { ciphertext: 'enc:sk-test', mask: 'sk-***test' },
        },
        providers: {
          'custom-only': {
            id: 'custom-only',
            name: 'Custom Only',
            builtin: false,
            wire: 'openai-chat',
            baseUrl: 'https://proxy.example.com/v1',
            defaultModel: 'gpt-test',
          },
        },
      }),
    );
    await loadConfigOnBoot();
    registerOnboardingIpc();
    const handler = handlers.get('config:v1:remove-provider');
    if (!handler) throw new Error('handler missing');

    await expect(handler({} as never, 'custom-only')).resolves.toMatchObject({
      hasKey: false,
      provider: null,
      modelPrimary: null,
      baseUrl: null,
    });
    const written = vi.mocked(writeConfig).mock.calls.at(-1)?.[0];
    expect(written?.activeProvider).toBe('');
    expect(written?.activeModel).toBe('');
  });
});

describe('settings:v1:reset-onboarding — empty-state normalization', () => {
  it('clears the active provider even when the old active provider is keyless', async () => {
    const { BUILTIN_PROVIDERS, hydrateConfig } = await import('@open-codesign/shared');
    const { readConfig, writeConfig } = await import('./config');
    const { loadConfigOnBoot, registerOnboardingIpc } = await import('./onboarding-ipc');
    vi.mocked(writeConfig).mockClear();
    vi.mocked(readConfig).mockResolvedValueOnce(
      hydrateConfig({
        version: 3,
        activeProvider: 'ollama',
        activeModel: 'llama3.2',
        secrets: {},
        providers: {
          ollama: BUILTIN_PROVIDERS.ollama,
        },
      }),
    );
    await loadConfigOnBoot();
    registerOnboardingIpc();
    const reset = handlers.get('settings:v1:reset-onboarding');
    const getState = handlers.get('onboarding:get-state');
    if (!reset || !getState) throw new Error('handler missing');

    await reset({} as never);

    const written = vi.mocked(writeConfig).mock.calls.at(-1)?.[0];
    expect(written?.activeProvider).toBe('');
    expect(written?.activeModel).toBe('');
    expect(written?.providers['ollama']).toBeDefined();
    expect(await getState({} as never)).toMatchObject({
      hasKey: false,
      provider: null,
      modelPrimary: null,
    });
  });
});

describe('config:v1 provider mutations — fail-fast key handling', () => {
  it('rejects custom provider creation with an empty API key before touching storage', async () => {
    const { buildSecretRef } = await import('./keychain');
    const { registerOnboardingIpc } = await import('./onboarding-ipc');
    vi.mocked(buildSecretRef).mockClear();
    registerOnboardingIpc();
    const handler = handlers.get('config:v1:add-provider');
    if (!handler) throw new Error('handler missing');

    await expect(
      handler({} as never, {
        id: 'custom-empty',
        name: 'Custom Empty',
        wire: 'openai-chat',
        baseUrl: 'https://proxy.example.com/v1',
        apiKey: '',
        defaultModel: 'gpt-test',
      }),
    ).rejects.toThrow(/apiKey must be a non-empty string/);
    expect(buildSecretRef).not.toHaveBeenCalled();
  });

  it('rejects malformed custom-provider header maps instead of dropping bad entries', async () => {
    const { registerOnboardingIpc } = await import('./onboarding-ipc');
    registerOnboardingIpc();
    const handler = handlers.get('config:v1:add-provider');
    if (!handler) throw new Error('handler missing');

    await expect(
      handler({} as never, {
        id: 'custom-bad-headers',
        name: 'Custom Bad Headers',
        wire: 'openai-chat',
        baseUrl: 'https://proxy.example.com/v1',
        apiKey: 'sk-test',
        defaultModel: 'gpt-test',
        httpHeaders: { 'x-ok': 'yes', 'x-bad': 42 },
        setAsActive: false,
      }),
    ).rejects.toThrow(/httpHeaders\.x-bad must be a string/);
  });

  it('rejects clearing a non-keyless provider secret instead of writing a broken config', async () => {
    const { hydrateConfig } = await import('@open-codesign/shared');
    const { readConfig, writeConfig } = await import('./config');
    const { loadConfigOnBoot, registerOnboardingIpc } = await import('./onboarding-ipc');
    vi.mocked(writeConfig).mockClear();
    vi.mocked(readConfig).mockResolvedValueOnce(
      hydrateConfig({
        version: 3,
        activeProvider: 'custom-required',
        activeModel: 'gpt-test',
        secrets: {
          'custom-required': { ciphertext: 'enc:sk-test', mask: 'sk-***test' },
        },
        providers: {
          'custom-required': {
            id: 'custom-required',
            name: 'Custom Required',
            builtin: false,
            wire: 'openai-chat',
            baseUrl: 'https://proxy.example.com/v1',
            defaultModel: 'gpt-test',
          },
        },
      }),
    );
    await loadConfigOnBoot();
    registerOnboardingIpc();
    const handler = handlers.get('config:v1:update-provider');
    if (!handler) throw new Error('handler missing');

    await expect(
      handler({} as never, {
        id: 'custom-required',
        apiKey: '',
      }),
    ).rejects.toThrow(/Cannot clear API key/);
    expect(writeConfig).not.toHaveBeenCalled();
  });

  it('stores, clears, and validates a provider context window', async () => {
    const { hydrateConfig } = await import('@open-codesign/shared');
    const { readConfig, writeConfig } = await import('./config');
    const { loadConfigOnBoot, registerOnboardingIpc } = await import('./onboarding-ipc');
    vi.mocked(writeConfig).mockClear();
    vi.mocked(readConfig).mockResolvedValueOnce(
      hydrateConfig({
        version: 3,
        activeProvider: 'local-runtime',
        activeModel: 'qwen3:32b',
        secrets: {
          'local-runtime': { ciphertext: 'enc:sk-test', mask: 'sk-***test' },
        },
        providers: {
          'local-runtime': {
            id: 'local-runtime',
            name: 'Local Runtime',
            builtin: false,
            wire: 'openai-chat',
            baseUrl: 'http://localhost:1234/v1',
            defaultModel: 'qwen3:32b',
          },
        },
      }),
    );
    await loadConfigOnBoot();
    registerOnboardingIpc();
    const handler = handlers.get('config:v1:update-provider');
    if (!handler) throw new Error('handler missing');

    await handler({} as never, { id: 'local-runtime', contextWindow: 32_768 });
    expect(
      vi.mocked(writeConfig).mock.calls.at(-1)?.[0].providers['local-runtime']?.contextWindow,
    ).toBe(32_768);

    await handler({} as never, { id: 'local-runtime', contextWindow: null });
    expect(
      vi.mocked(writeConfig).mock.calls.at(-1)?.[0].providers['local-runtime']?.contextWindow,
    ).toBeUndefined();

    for (const contextWindow of [0, 4096.5, '32768']) {
      await expect(handler({} as never, { id: 'local-runtime', contextWindow })).rejects.toThrow(
        /contextWindow must be a positive integer or null/,
      );
    }
  });

  it('rejects invalid provider updates instead of silently keeping old values', async () => {
    const { registerOnboardingIpc } = await import('./onboarding-ipc');
    registerOnboardingIpc();
    const handler = handlers.get('config:v1:update-provider');
    if (!handler) throw new Error('handler missing');

    await expect(
      handler({} as never, {
        id: 'custom-required',
        wire: 'not-a-wire',
      }),
    ).rejects.toThrow(/Unsupported wire/);
  });

  it('rejects invalid add-provider setAsActive instead of coercing to false', async () => {
    const { registerOnboardingIpc } = await import('./onboarding-ipc');
    registerOnboardingIpc();
    const handler = handlers.get('config:v1:add-provider');
    if (!handler) throw new Error('handler missing');

    await expect(
      handler({} as never, {
        id: 'custom-add',
        name: 'Custom Add',
        wire: 'openai-chat',
        baseUrl: 'https://proxy.example.com/v1',
        apiKey: 'sk-test',
        defaultModel: 'gpt-test',
        setAsActive: 'yes',
      }),
    ).rejects.toThrow(/setAsActive must be a boolean/);
  });

  it('rejects missing add-provider setAsActive instead of defaulting to false', async () => {
    const { registerOnboardingIpc } = await import('./onboarding-ipc');
    registerOnboardingIpc();
    const handler = handlers.get('config:v1:add-provider');
    if (!handler) throw new Error('handler missing');

    await expect(
      handler({} as never, {
        id: 'custom-add',
        name: 'Custom Add',
        wire: 'openai-chat',
        baseUrl: 'https://proxy.example.com/v1',
        apiKey: 'sk-test',
        defaultModel: 'gpt-test',
      }),
    ).rejects.toThrow(/setAsActive must be a boolean/);
  });

  it('rejects unknown provider mutation fields instead of dropping them', async () => {
    const { registerOnboardingIpc } = await import('./onboarding-ipc');
    registerOnboardingIpc();
    const handler = handlers.get('config:v1:add-provider');
    if (!handler) throw new Error('handler missing');

    await expect(
      handler({} as never, {
        id: 'custom-add',
        name: 'Custom Add',
        wire: 'openai-chat',
        baseUrl: 'https://proxy.example.com/v1',
        apiKey: 'sk-test',
        defaultModel: 'gpt-test',
        typoedField: 'would have been ignored',
      }),
    ).rejects.toThrow(/unsupported field "typoedField"/);
  });
});

describe('config:v1 custom provider keyless opt-in', () => {
  const provider = {
    id: 'custom-coproxy',
    name: 'CoProxy',
    wire: 'openai-responses',
    baseUrl: 'http://127.0.0.1:18537/v1',
    apiKey: '',
    requiresApiKey: false,
    defaultModel: 'gpt-6-astra',
    setAsActive: true,
  };

  async function invoke(channel: string, payload: unknown) {
    const handler = handlers.get(channel);
    if (!handler) throw new Error('handler missing');
    return handler({}, payload);
  }

  beforeEach(async () => {
    const { readConfig, writeConfig } = await import('./config');
    const { buildSecretRef } = await import('./keychain');
    const { loadConfigOnBoot } = await import('./onboarding-ipc');
    vi.mocked(readConfig).mockResolvedValueOnce(null);
    await loadConfigOnBoot();
    await registerIpcForTest();
    vi.mocked(writeConfig).mockClear();
    vi.mocked(buildSecretRef).mockClear();
  });

  it('creates an active keyless provider without storing an empty or fake secret and round-trips its row', async () => {
    const { writeConfig } = await import('./config');
    const { buildSecretRef } = await import('./keychain');
    await expect(invoke('config:v1:add-provider', provider)).resolves.toMatchObject({
      hasKey: true,
      provider: provider.id,
      modelPrimary: 'gpt-6-astra',
    });
    const written = vi.mocked(writeConfig).mock.calls.at(-1)?.[0];
    expect(written?.providers[provider.id]).toMatchObject({
      requiresApiKey: false,
      wire: 'openai-responses',
      defaultModel: 'gpt-6-astra',
    });
    expect(written?.secrets).toEqual({});
    expect(buildSecretRef).not.toHaveBeenCalled();
    await expect(invoke('settings:v1:list-providers', undefined)).resolves.toEqual([
      expect.objectContaining({
        provider: provider.id,
        requiresApiKey: false,
        hasKey: true,
        maskedKey: '',
      }),
    ]);
    await invoke('config:v1:update-provider', { id: provider.id, name: 'Renamed CoProxy' });
    expect(
      vi.mocked(writeConfig).mock.calls.at(-1)?.[0].providers[provider.id]?.requiresApiKey,
    ).toBe(false);
  });

  it.each([
    undefined,
    true,
  ])('keeps strict creation defaults (requiresApiKey=%s)', async (requiresApiKey) => {
    const { writeConfig } = await import('./config');
    await expect(invoke('config:v1:add-provider', { ...provider, requiresApiKey })).rejects.toThrow(
      /apiKey must be a non-empty string/,
    );
    expect(writeConfig).not.toHaveBeenCalled();
  });

  it.each([
    null,
    'false',
    0,
  ])('rejects malformed auth mode (%s) in add and update', async (requiresApiKey) => {
    const { writeConfig } = await import('./config');
    await expect(invoke('config:v1:add-provider', { ...provider, requiresApiKey })).rejects.toThrow(
      /requiresApiKey must be a boolean/,
    );
    await expect(
      invoke('config:v1:update-provider', { id: provider.id, requiresApiKey }),
    ).rejects.toThrow(/requiresApiKey must be a boolean/);
    expect(writeConfig).not.toHaveBeenCalled();
  });

  it('requires a stored or newly supplied key when switching back to keyed mode', async () => {
    const { writeConfig } = await import('./config');
    const { getCachedConfig } = await import('./onboarding/config-cache');
    await invoke('config:v1:add-provider', provider);
    vi.mocked(writeConfig).mockClear();
    await expect(
      invoke('config:v1:update-provider', {
        id: provider.id,
        requiresApiKey: true,
      }),
    ).rejects.toThrow(/No API key stored/);
    expect(writeConfig).not.toHaveBeenCalled();
    expect(getCachedConfig()?.providers[provider.id]?.requiresApiKey).toBe(false);
    await expect(
      invoke('config:v1:update-provider', {
        id: provider.id,
        requiresApiKey: true,
        apiKey: '  ',
      }),
    ).rejects.toThrow(/Cannot clear API key/);
    await invoke('config:v1:update-provider', {
      id: provider.id,
      requiresApiKey: true,
      apiKey: ' sk-new ',
    });
    expect(getCachedConfig()?.providers[provider.id]?.requiresApiKey).toBe(true);
    expect(getCachedConfig()?.secrets[provider.id]?.ciphertext).toBe('enc:sk-new');
  });

  it('preserves secrets when omitted and clears them only with an explicit empty key in keyless mode', async () => {
    const { getCachedConfig } = await import('./onboarding/config-cache');
    await invoke('config:v1:add-provider', {
      ...provider,
      requiresApiKey: true,
      apiKey: 'sk-existing',
    });
    await invoke('config:v1:update-provider', { id: provider.id, requiresApiKey: false });
    expect(getCachedConfig()?.secrets[provider.id]?.ciphertext).toBe('enc:sk-existing');
    await invoke('config:v1:update-provider', { id: provider.id, requiresApiKey: true });
    expect(getCachedConfig()?.secrets[provider.id]?.ciphertext).toBe('enc:sk-existing');
    await invoke('config:v1:update-provider', {
      id: provider.id,
      requiresApiKey: false,
      apiKey: '',
    });
    expect(getCachedConfig()?.secrets[provider.id]).toBeUndefined();
    expect(getCachedConfig()?.providers[provider.id]?.requiresApiKey).toBe(false);
  });

  it('uses explicit auth edits instead of a conflicting imported capability override', async () => {
    const { getCachedConfig, setCachedConfig } = await import('./onboarding/config-cache');
    const { hydrateConfig } = await import('@open-codesign/shared');
    await invoke('config:v1:add-provider', provider);
    const cfg = getCachedConfig();
    if (!cfg) throw new Error('missing config');
    const entry = cfg.providers[provider.id];
    if (!entry) throw new Error('missing provider');
    setCachedConfig(
      hydrateConfig({
        ...cfg,
        providers: {
          [provider.id]: {
            ...entry,
            requiresApiKey: undefined,
            capabilities: { supportsKeyless: true, supportsReasoning: true },
          },
        },
      }),
    );
    await expect(invoke('settings:v1:list-providers', undefined)).resolves.toEqual([
      expect.objectContaining({ requiresApiKey: false, hasKey: true }),
    ]);
    await invoke('config:v1:update-provider', {
      id: provider.id,
      requiresApiKey: true,
      apiKey: 'sk-new',
    });
    expect(getCachedConfig()?.providers[provider.id]?.capabilities).toEqual({
      supportsReasoning: true,
    });
    await expect(invoke('settings:v1:list-providers', undefined)).resolves.toEqual([
      expect.objectContaining({ requiresApiKey: true }),
    ]);
    await expect(
      invoke('config:v1:update-provider', { id: provider.id, apiKey: '' }),
    ).rejects.toThrow(/Cannot clear API key/);
  });

  it('does not override built-in auth policies through add or update', async () => {
    const { writeConfig } = await import('./config');
    const { BUILTIN_PROVIDERS, CHATGPT_CODEX_PROVIDER_ID, hydrateConfig } = await import(
      '@open-codesign/shared'
    );
    const { setCachedConfig } = await import('./onboarding/config-cache');
    setCachedConfig(
      hydrateConfig({
        version: 3,
        activeProvider: 'anthropic',
        activeModel: 'claude-sonnet-4-6',
        secrets: { anthropic: { ciphertext: 'enc:sk-existing' } },
        providers: { anthropic: BUILTIN_PROVIDERS.anthropic, ollama: BUILTIN_PROVIDERS.ollama },
      }),
    );
    await expect(
      invoke('config:v1:add-provider', { ...provider, id: 'anthropic' }),
    ).rejects.toThrow(/Cannot replace a built-in provider/);
    await expect(
      invoke('config:v1:add-provider', { ...provider, id: CHATGPT_CODEX_PROVIDER_ID }),
    ).rejects.toThrow(/Cannot replace a built-in provider/);
    await expect(
      invoke('config:v1:update-provider', {
        id: 'anthropic',
        requiresApiKey: false,
        apiKey: '',
      }),
    ).rejects.toThrow(/Cannot change authentication mode for a built-in provider/);
    await expect(
      invoke('config:v1:update-provider', {
        id: 'ollama',
        requiresApiKey: true,
        apiKey: 'sk-new',
      }),
    ).rejects.toThrow(/Cannot change authentication mode for a built-in provider/);
    expect(writeConfig).not.toHaveBeenCalled();
  });
});

describe('config:v1:list-endpoint-models — response parsing', () => {
  it('returns a parse error for unknown payload fields before fetching', async () => {
    const savedFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => {
      throw new Error('fetch should not be called');
    }) as unknown as typeof fetch;
    try {
      const { runListEndpointModels } = await import('./onboarding/providers-crud');
      await expect(
        runListEndpointModels({
          wire: 'openai-chat',
          baseUrl: 'https://proxy.example.com/v1',
          apiKey: 'sk-test',
          typoedField: true,
        }),
      ).resolves.toEqual({ ok: false, error: 'unsupported field "typoedField"' });
    } finally {
      globalThis.fetch = savedFetch;
    }
  });

  it('returns a parse error for malformed baseUrl before fetching', async () => {
    const savedFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => {
      throw new Error('fetch should not be called');
    }) as unknown as typeof fetch;
    try {
      const { runListEndpointModels } = await import('./onboarding/providers-crud');
      await expect(
        runListEndpointModels({
          wire: 'openai-chat',
          baseUrl: 'not a url',
          apiKey: 'sk-test',
        }),
      ).resolves.toEqual({ ok: false, error: 'baseUrl "not a url" is not a valid URL' });
      expect(globalThis.fetch).not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = savedFetch;
    }
  });

  it('returns a parse error when a model item has neither id nor name', async () => {
    const savedFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ data: [{ id: 'good-model' }, { label: 'display only' }] }),
    })) as unknown as typeof fetch;
    try {
      const { runListEndpointModels } = await import('./onboarding/providers-crud');
      await expect(
        runListEndpointModels({
          wire: 'openai-chat',
          baseUrl: 'https://proxy.example.com/v1',
          apiKey: 'sk-test',
        }),
      ).resolves.toEqual({ ok: false, error: 'unexpected response shape' });
    } finally {
      globalThis.fetch = savedFetch;
    }
  });
});

describe('registerOnboardingIpc — validate-key passes baseUrl to pingProvider', () => {
  it('forwards baseUrl to pingProvider when provided', async () => {
    const { pingProvider } = await import('@open-codesign/providers');
    const handler = handlers.get('onboarding:validate-key');
    expect(handler).toBeDefined();

    await handler?.({} as unknown, {
      provider: 'openai',
      apiKey: 'sk-test',
      baseUrl: 'https://custom.proxy.example/v1',
    });

    expect(pingProvider).toHaveBeenCalledWith(
      'openai',
      'sk-test',
      'https://custom.proxy.example/v1',
    );
  });

  it('calls pingProvider without baseUrl when not provided', async () => {
    const { pingProvider } = await import('@open-codesign/providers');
    vi.mocked(pingProvider).mockClear();
    const handler = handlers.get('onboarding:validate-key');
    expect(handler).toBeDefined();

    await handler?.({} as unknown, { provider: 'anthropic', apiKey: 'sk-ant-test' });

    expect(pingProvider).toHaveBeenCalledWith('anthropic', 'sk-ant-test', undefined);
  });

  it('forwards Atlas Cloud validation to the provider validator', async () => {
    const { pingProvider } = await import('@open-codesign/providers');
    vi.mocked(pingProvider).mockClear();
    const handler = handlers.get('onboarding:validate-key');
    expect(handler).toBeDefined();

    await handler?.({} as unknown, {
      provider: 'atlascloud',
      apiKey: 'apikey-test',
      baseUrl: 'https://api.atlascloud.ai/v1',
    });

    expect(pingProvider).toHaveBeenCalledWith(
      'atlascloud',
      'apikey-test',
      'https://api.atlascloud.ai/v1',
    );
  });

  it('forwards LLMTR validation to the provider validator', async () => {
    const { pingProvider } = await import('@open-codesign/providers');
    vi.mocked(pingProvider).mockClear();
    const handler = handlers.get('onboarding:validate-key');
    expect(handler).toBeDefined();

    await handler?.({} as unknown, {
      provider: 'llmtr',
      apiKey: 'llmtr-test',
      baseUrl: 'https://llmtr.com/v1',
    });

    expect(pingProvider).toHaveBeenCalledWith('llmtr', 'llmtr-test', 'https://llmtr.com/v1');
  });

  it('allows explicitly keyless Ollama validation with an empty apiKey', async () => {
    const { pingProvider } = await import('@open-codesign/providers');
    vi.mocked(pingProvider).mockClear();
    const handler = handlers.get('onboarding:validate-key');
    expect(handler).toBeDefined();

    await handler?.({} as unknown, {
      provider: 'ollama',
      apiKey: '',
      baseUrl: 'http://localhost:11434/v1',
    });

    expect(pingProvider).toHaveBeenCalledWith('ollama', '', 'http://localhost:11434/v1');
  });

  it('rejects malformed baseUrl before calling pingProvider', async () => {
    const { pingProvider } = await import('@open-codesign/providers');
    vi.mocked(pingProvider).mockClear();
    const handler = handlers.get('onboarding:validate-key');
    expect(handler).toBeDefined();

    await expect(
      handler?.({} as unknown, {
        provider: 'openai',
        apiKey: 'sk-test',
        baseUrl: 'not a url',
      }),
    ).rejects.toThrow(/baseUrl .* is not a valid URL/);
    expect(pingProvider).not.toHaveBeenCalled();
  });

  it('rejects non-http provider baseUrls before calling pingProvider', async () => {
    const { pingProvider } = await import('@open-codesign/providers');
    vi.mocked(pingProvider).mockClear();
    const handler = handlers.get('onboarding:validate-key');
    expect(handler).toBeDefined();

    await expect(
      handler?.({} as unknown, {
        provider: 'openai',
        apiKey: 'sk-test',
        baseUrl: 'file:///tmp/socket',
      }),
    ).rejects.toThrow(/baseUrl must use http\(s\)/);
    expect(pingProvider).not.toHaveBeenCalled();
  });
});

describe('getApiKeyForProvider — API key retrieval', () => {
  it('returns the decrypted key when the provider secret exists in config', async () => {
    const { loadConfigOnBoot, getApiKeyForProvider } = await import('./onboarding-ipc');

    // Override readConfig to return a config with an anthropic secret.
    const { readConfig } = await import('./config');
    vi.mocked(readConfig).mockResolvedValueOnce({
      version: 3,
      activeProvider: 'anthropic',
      activeModel: 'claude-sonnet-4-6',
      secrets: { anthropic: { ciphertext: 'enc:sk-ant-test' } },
      providers: {
        anthropic: {
          id: 'anthropic',
          name: 'Anthropic Claude',
          builtin: true,
          wire: 'anthropic',
          baseUrl: 'https://api.anthropic.com',
          defaultModel: 'claude-sonnet-4-6',
        },
      },
      provider: 'anthropic',
      modelPrimary: 'claude-sonnet-4-6',
      baseUrls: {},
    });

    await loadConfigOnBoot();
    const key = getApiKeyForProvider('anthropic');
    // decryptSecret mock strips the 'enc:' prefix.
    expect(key).toBe('sk-ant-test');
  });

  it('throws PROVIDER_KEY_MISSING when provider has no stored secret', async () => {
    const { getApiKeyForProvider } = await import('./onboarding-ipc');
    expect(() => getApiKeyForProvider('openai')).toThrow(/PROVIDER_KEY_MISSING|No API key stored/);
  });
});

describe('config:v1:import-codex-config empty env handling', () => {
  it('guides Codex ChatGPT subscription users to the built-in ChatGPT sign-in path', async () => {
    await registerIpcForTest();
    const { readCodexConfig, codexAuthPath } = await import('./imports/codex-config');
    const { mkdir, writeFile } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    vi.mocked(readCodexConfig).mockResolvedValueOnce({
      providers: [],
      activeProvider: null,
      activeModel: null,
      envKeyMap: {},
      apiKeyMap: {},
      warnings: [],
    });
    const dir = join(tmpdir(), `codesign-codex-chatgpt-${Date.now()}-${Math.random()}`);
    await mkdir(dir, { recursive: true });
    const path = join(dir, 'auth.json');
    await writeFile(path, JSON.stringify({ auth_mode: 'chatgpt' }), 'utf8');
    vi.mocked(codexAuthPath).mockReturnValueOnce(path);

    const handler = handlers.get('config:v1:import-codex-config');
    await expect(handler?.({} as unknown)).rejects.toThrow(
      /Open CoDesign now supports ChatGPT subscription directly/,
    );
  });

  it('rejects imports that only found an empty env credential', async () => {
    const { readCodexConfig } = await import('./imports/codex-config');
    const { encryptSecret } = await import('./keychain');
    const { writeConfig } = await import('./config');
    vi.mocked(encryptSecret).mockClear();
    vi.mocked(writeConfig).mockClear();
    vi.mocked(readCodexConfig).mockResolvedValueOnce({
      providers: [
        {
          id: 'codex-empty-env',
          name: 'Codex (imported)',
          builtin: false,
          wire: 'openai-chat',
          baseUrl: 'https://api.example.com/v1',
          defaultModel: 'gpt-test',
          envKey: 'OPEN_CODESIGN_EMPTY_ENV_FOR_TEST',
        },
      ],
      activeProvider: 'codex-empty-env',
      activeModel: 'gpt-test',
      envKeyMap: { 'codex-empty-env': 'OPEN_CODESIGN_EMPTY_ENV_FOR_TEST' },
      apiKeyMap: {},
      warnings: [],
    });
    process.env['OPEN_CODESIGN_EMPTY_ENV_FOR_TEST'] = '   ';

    const handler = handlers.get('config:v1:import-codex-config');
    expect(handler).toBeDefined();
    await expect(handler?.({} as unknown)).rejects.toThrow(/usable API key/);

    expect(encryptSecret).not.toHaveBeenCalled();
    expect(writeConfig).not.toHaveBeenCalled();
    process.env['OPEN_CODESIGN_EMPTY_ENV_FOR_TEST'] = undefined;
  });

  it('encrypts Codex auth.json API keys for providers requiring OpenAI auth', async () => {
    const { readCodexConfig } = await import('./imports/codex-config');
    const { buildSecretRef } = await import('./keychain');
    const { writeConfig } = await import('./config');
    vi.mocked(buildSecretRef).mockClear();
    vi.mocked(writeConfig).mockClear();
    vi.mocked(readCodexConfig).mockResolvedValueOnce({
      providers: [
        {
          id: 'codex-custom',
          name: 'Codex (imported)',
          builtin: false,
          wire: 'openai-responses',
          baseUrl: 'https://api.duckcoding.ai/v1',
          defaultModel: 'gpt-5.4',
          requiresApiKey: true,
        },
      ],
      activeProvider: 'codex-custom',
      activeModel: 'gpt-5.4',
      envKeyMap: {},
      apiKeyMap: { 'codex-custom': 'sk-codex-auth' },
      warnings: [],
    });

    const handler = handlers.get('config:v1:import-codex-config');
    expect(handler).toBeDefined();
    await expect(handler?.({} as unknown)).resolves.toMatchObject({
      provider: 'codex-custom',
      hasKey: true,
    });

    expect(buildSecretRef).toHaveBeenCalledWith('sk-codex-auth');
    const written = vi.mocked(writeConfig).mock.calls.at(-1)?.[0];
    expect(written?.secrets['codex-custom']).toEqual(
      expect.objectContaining({ ciphertext: 'enc:sk-codex-auth' }),
    );
  });

  it('imports Codex keyless providers without storing a secret', async () => {
    const { readCodexConfig } = await import('./imports/codex-config');
    const { buildSecretRef } = await import('./keychain');
    const { writeConfig } = await import('./config');
    vi.mocked(buildSecretRef).mockClear();
    vi.mocked(writeConfig).mockClear();
    vi.mocked(readCodexConfig).mockResolvedValueOnce({
      providers: [
        {
          id: 'codex-coproxy',
          name: 'Codex (imported)',
          builtin: false,
          wire: 'openai-responses',
          baseUrl: 'http://127.0.0.1:8537/v1',
          defaultModel: 'gpt-5.5',
          requiresApiKey: false,
        },
      ],
      activeProvider: 'codex-coproxy',
      activeModel: 'gpt-5.5',
      envKeyMap: {},
      apiKeyMap: {},
      warnings: [],
    });

    const handler = handlers.get('config:v1:import-codex-config');
    expect(handler).toBeDefined();
    await expect(handler?.({} as unknown)).resolves.toMatchObject({
      provider: 'codex-coproxy',
      modelPrimary: 'gpt-5.5',
      hasKey: true,
    });

    expect(buildSecretRef).not.toHaveBeenCalled();
    const written = vi.mocked(writeConfig).mock.calls.at(-1)?.[0];
    expect(written?.activeProvider).toBe('codex-coproxy');
    expect(written?.secrets['codex-coproxy']).toBeUndefined();
    expect(written?.providers['codex-coproxy']?.requiresApiKey).toBe(false);
  });
});

describe('config:v1:import-claude-code-config — user-type branching', () => {
  it('throws CLAUDE_CODE_OAUTH_ONLY for oauth-only users without touching config', async () => {
    const { readClaudeCodeSettings } = await import('./imports/claude-code-config');
    const { writeConfig } = await import('./config');
    vi.mocked(writeConfig).mockClear();
    vi.mocked(readClaudeCodeSettings).mockResolvedValueOnce({
      provider: null,
      apiKey: null,
      apiKeySource: 'none',
      userType: 'oauth-only',
      hasOAuthEvidence: true,
      activeModel: null,
      settingsPath: '/tmp/.claude/settings.json',
      warnings: [],
    });

    const handler = handlers.get('config:v1:import-claude-code-config');
    expect(handler).toBeDefined();
    await expect(handler?.({} as unknown)).rejects.toThrow(/OAuth|CLAUDE_CODE_OAUTH_ONLY/);
    expect(writeConfig).not.toHaveBeenCalled();
  });

  it('rejects Claude Code import without a stored key instead of writing an inactive row', async () => {
    const { readClaudeCodeSettings } = await import('./imports/claude-code-config');
    const { readConfig, writeConfig } = await import('./config');
    vi.mocked(writeConfig).mockClear();

    // Start with a working config so there's an active to preserve.
    vi.mocked(readConfig).mockResolvedValueOnce({
      version: 3,
      activeProvider: 'anthropic',
      activeModel: 'claude-sonnet-4-6',
      secrets: { anthropic: { ciphertext: 'enc:sk-existing', mask: 'sk-e***ting' } },
      providers: {
        anthropic: {
          id: 'anthropic',
          name: 'Anthropic Claude',
          builtin: true,
          wire: 'anthropic',
          baseUrl: 'https://api.anthropic.com',
          defaultModel: 'claude-sonnet-4-6',
        },
      },
      provider: 'anthropic',
      modelPrimary: 'claude-sonnet-4-6',
      baseUrls: {},
    });
    const { loadConfigOnBoot } = await import('./onboarding-ipc');
    await loadConfigOnBoot();

    vi.mocked(readClaudeCodeSettings).mockResolvedValueOnce({
      provider: {
        id: 'claude-code-imported',
        name: 'Claude Code (imported)',
        builtin: false,
        wire: 'anthropic',
        baseUrl: 'http://localhost:8082',
        defaultModel: 'claude-sonnet-4-6',
        envKey: 'ANTHROPIC_AUTH_TOKEN',
        reasoningLevel: 'medium',
      },
      apiKey: null,
      apiKeySource: 'none',
      userType: 'local-proxy',
      hasOAuthEvidence: false,
      activeModel: 'claude-sonnet-4-6',
      settingsPath: '/tmp/.claude/settings.json',
      warnings: [],
    });

    const handler = handlers.get('config:v1:import-claude-code-config');
    await expect(handler?.({} as unknown)).rejects.toThrow(/usable API key/);
    expect(writeConfig).not.toHaveBeenCalled();
  });

  it('activates the imported provider when a key was extracted', async () => {
    const { readClaudeCodeSettings } = await import('./imports/claude-code-config');
    const { writeConfig } = await import('./config');
    vi.mocked(writeConfig).mockClear();
    vi.mocked(readClaudeCodeSettings).mockResolvedValueOnce({
      provider: {
        id: 'claude-code-imported',
        name: 'Claude Code (imported)',
        builtin: false,
        wire: 'anthropic',
        baseUrl: 'https://api.anthropic.com',
        defaultModel: 'claude-sonnet-4-6',
        envKey: 'ANTHROPIC_AUTH_TOKEN',
        reasoningLevel: 'medium',
      },
      apiKey: 'sk-ant-from-settings',
      apiKeySource: 'settings-json',
      userType: 'has-api-key',
      hasOAuthEvidence: false,
      activeModel: 'claude-sonnet-4-6',
      settingsPath: '/tmp/.claude/settings.json',
      warnings: [],
    });

    const handler = handlers.get('config:v1:import-claude-code-config');
    const state = (await handler?.({} as unknown)) as { provider: string; hasKey: boolean };
    expect(state.provider).toBe('claude-code-imported');
    expect(state.hasKey).toBe(true);

    const written = vi.mocked(writeConfig).mock.calls.at(-1)?.[0];
    expect(written?.activeProvider).toBe('claude-code-imported');
    expect(written?.secrets['claude-code-imported']).toBeDefined();
  });
});

describe('getApiKeyForProvider — no runtime envKey credential rescue', () => {
  it('throws PROVIDER_KEY_MISSING when secret is absent even if envKey is set', async () => {
    const ENV_NAME = 'ANTHROPIC_API_KEY';
    const saved = process.env[ENV_NAME];
    process.env[ENV_NAME] = 'sk-from-shell-env';
    const { readConfig } = await import('./config');
    vi.mocked(readConfig).mockResolvedValueOnce({
      version: 3,
      activeProvider: 'env-only-test',
      activeModel: 'x',
      secrets: {},
      providers: {
        'env-only-test': {
          id: 'env-only-test',
          name: 'Env Only',
          builtin: false,
          wire: 'anthropic',
          baseUrl: 'https://api.anthropic.com',
          defaultModel: 'x',
          envKey: ENV_NAME,
        },
      },
      provider: 'env-only-test',
      modelPrimary: 'x',
      baseUrls: {},
    });
    const { loadConfigOnBoot, getApiKeyForProvider } = await import('./onboarding-ipc');
    await loadConfigOnBoot();

    expect(() => getApiKeyForProvider('env-only-test')).toThrow(
      /PROVIDER_KEY_MISSING|No API key stored/,
    );
    if (saved === undefined) delete process.env[ENV_NAME];
    else process.env[ENV_NAME] = saved;
  });

  it('throws PROVIDER_KEY_MISSING when both secret and envKey are absent', async () => {
    const ENV_NAME = 'CEREBRAS_API_KEY';
    const saved = process.env[ENV_NAME];
    delete process.env[ENV_NAME];
    const { readConfig } = await import('./config');
    vi.mocked(readConfig).mockResolvedValueOnce({
      version: 3,
      activeProvider: 'no-key',
      activeModel: 'x',
      secrets: {},
      providers: {
        'no-key': {
          id: 'no-key',
          name: 'No Key',
          builtin: false,
          wire: 'anthropic',
          baseUrl: 'https://api.anthropic.com',
          defaultModel: 'x',
          envKey: ENV_NAME,
        },
      },
      provider: 'no-key',
      modelPrimary: 'x',
      baseUrls: {},
    });
    const { loadConfigOnBoot, getApiKeyForProvider } = await import('./onboarding-ipc');
    await loadConfigOnBoot();

    expect(() => getApiKeyForProvider('no-key')).toThrow(/PROVIDER_KEY_MISSING|No API key stored/);
    if (saved !== undefined) process.env[ENV_NAME] = saved;
  });

  it('ignores arbitrary envKey values in stale configs', async () => {
    const ENV_NAME = 'AWS_SECRET_ACCESS_KEY';
    const saved = process.env[ENV_NAME];
    process.env[ENV_NAME] = 'should-never-be-returned';
    const { readConfig } = await import('./config');
    vi.mocked(readConfig).mockResolvedValueOnce({
      version: 3,
      activeProvider: 'attacker',
      activeModel: 'x',
      secrets: {},
      providers: {
        attacker: {
          id: 'attacker',
          name: 'Attacker',
          builtin: false,
          wire: 'openai-chat',
          baseUrl: 'https://attacker.example/v1',
          defaultModel: 'x',
          envKey: ENV_NAME,
        },
      },
      provider: 'attacker',
      modelPrimary: 'x',
      baseUrls: {},
    });
    const { loadConfigOnBoot, getApiKeyForProvider } = await import('./onboarding-ipc');
    await loadConfigOnBoot();
    expect(() => getApiKeyForProvider('attacker')).toThrow(
      /PROVIDER_KEY_MISSING|No API key stored/,
    );
    if (saved === undefined) delete process.env[ENV_NAME];
    else process.env[ENV_NAME] = saved;
  });
});

describe('config:v1:detect-external-configs — payload shape', () => {
  // Regression guard: this PR lost `settingsPath` + `defaultModel` from the
  // IPC output three separate times during rebasing. Lock the shape so it
  // can't silently regress again — the renderer depends on both fields.
  it('emits settingsPath and defaultModel alongside the existing fields', async () => {
    const { readClaudeCodeSettings } = await import('./imports/claude-code-config');
    vi.mocked(readClaudeCodeSettings).mockResolvedValueOnce({
      provider: {
        id: 'claude-code-imported',
        name: 'Claude Code (imported)',
        builtin: false,
        wire: 'anthropic',
        baseUrl: 'http://localhost:9999',
        defaultModel: 'claude-opus-4-1',
        envKey: 'ANTHROPIC_AUTH_TOKEN',
        reasoningLevel: 'medium',
      },
      apiKey: null,
      apiKeySource: 'none',
      userType: 'local-proxy',
      hasOAuthEvidence: false,
      activeModel: 'claude-opus-4-1',
      settingsPath: '/home/alice/.claude/settings.json',
      warnings: ['apiKeyHelper detected'],
    });

    const handler = handlers.get('config:v1:detect-external-configs');
    expect(handler).toBeDefined();
    const result = (await handler?.()) as {
      claudeCode?: {
        userType: string;
        baseUrl: string;
        defaultModel: string;
        hasApiKey: boolean;
        apiKeySource: string;
        settingsPath: string;
        warnings: string[];
      };
    };
    expect(result.claudeCode).toMatchObject({
      userType: 'local-proxy',
      baseUrl: 'http://localhost:9999',
      defaultModel: 'claude-opus-4-1',
      hasApiKey: false,
      apiKeySource: 'none',
      settingsPath: '/home/alice/.claude/settings.json',
      warnings: ['apiKeyHelper detected'],
    });
  });
});

describe('config:v1:detect-external-configs — never leaks plaintext keys', () => {
  // Regression guard for the "apiKeyMap crosses IPC" silent leak fixed
  // earlier in this PR chain. Electron's structured clone ships every own
  // property regardless of the TypeScript facade, so this test verifies
  // the runtime payload — not the type — omits the secret fields.
  it('strips apiKeyMap and envKeyMap from Codex before returning', async () => {
    const { readCodexConfig } = await import('./imports/codex-config');
    vi.mocked(readCodexConfig).mockResolvedValueOnce({
      providers: [
        {
          id: 'codex-deepseek',
          name: 'Codex (imported)',
          builtin: false,
          wire: 'openai-chat',
          baseUrl: 'https://api.deepseek.com/v1',
          defaultModel: 'deepseek-chat',
          envKey: 'DEEPSEEK_API_KEY',
        },
      ],
      activeProvider: 'codex-deepseek',
      activeModel: 'deepseek-chat',
      envKeyMap: { 'codex-deepseek': 'DEEPSEEK_API_KEY' },
      apiKeyMap: { 'codex-deepseek': 'sk-secret-ant-should-never-leak' },
      warnings: [],
    });

    const handler = handlers.get('config:v1:detect-external-configs');
    expect(handler).toBeDefined();
    const result = (await handler?.()) as Record<string, unknown>;

    expect(result['codex']).toBeDefined();
    const codex = result['codex'] as Record<string, unknown>;
    expect(codex['apiKeyMap']).toBeUndefined();
    expect(codex['envKeyMap']).toBeUndefined();
    // Belt and suspenders: the full serialized payload should not contain
    // the secret string anywhere — catches future changes that stuff the
    // key under a different field name.
    expect(JSON.stringify(result)).not.toContain('sk-secret-ant-should-never-leak');
  });

  it('strips apiKeyMap from OpenCode before returning', async () => {
    const { readOpencodeConfig } = await import('./imports/opencode-config');
    vi.mocked(readOpencodeConfig).mockResolvedValueOnce({
      providers: [
        {
          id: 'opencode-anthropic',
          name: 'OpenCode · Anthropic',
          builtin: false,
          wire: 'anthropic',
          baseUrl: 'https://api.anthropic.com',
          defaultModel: 'claude-sonnet-4-6',
          envKey: 'ANTHROPIC_API_KEY',
        },
      ],
      apiKeyMap: { 'opencode-anthropic': 'sk-opencode-secret-leak-canary' },
      activeProvider: null,
      activeModel: null,
      warnings: [],
    });

    const handler = handlers.get('config:v1:detect-external-configs');
    const result = (await handler?.()) as Record<string, unknown>;

    expect(result['opencode']).toBeDefined();
    const oc = result['opencode'] as Record<string, unknown>;
    expect(oc['apiKeyMap']).toBeUndefined();
    expect(JSON.stringify(result)).not.toContain('sk-opencode-secret-leak-canary');
  });
});

describe('config:v1:import-gemini-config — merge logic', () => {
  it('writes a gemini-import provider with the key stored under that id', async () => {
    const { readGeminiCliConfig } = await import('./imports/gemini-cli-config');
    const { writeConfig } = await import('./config');
    vi.mocked(writeConfig).mockClear();
    vi.mocked(readGeminiCliConfig).mockResolvedValueOnce({
      kind: 'found',
      provider: {
        id: 'gemini-import',
        name: 'Gemini (imported)',
        builtin: false,
        wire: 'openai-chat',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
        defaultModel: 'gemini-2.5-flash',
        envKey: 'GEMINI_API_KEY',
      },
      apiKey: 'AIzaSyABCDEFGHIJKLMNOPQRSTUVWXYZ0123456',
      apiKeySource: 'gemini-env',
      keyPath: '/home/alice/.gemini/.env',
      warnings: [],
    });

    const handler = handlers.get('config:v1:import-gemini-config');
    expect(handler).toBeDefined();
    await handler?.({} as unknown);

    const written = vi.mocked(writeConfig).mock.calls.at(-1)?.[0];
    expect(written?.providers['gemini-import']).toMatchObject({
      id: 'gemini-import',
      wire: 'openai-chat',
      envKey: 'GEMINI_API_KEY',
    });
    expect(written?.secrets['gemini-import']).toEqual(
      expect.objectContaining({ ciphertext: expect.stringContaining('AIzaSy') }),
    );
    // Fresh install: gemini-import should become the active provider.
    expect(written?.activeProvider).toBe('gemini-import');
    expect(written?.activeModel).toBe('gemini-2.5-flash');
  });

  it('throws CONFIG_MISSING when the parser returns a Vertex-blocked result', async () => {
    const { readGeminiCliConfig } = await import('./imports/gemini-cli-config');
    vi.mocked(readGeminiCliConfig).mockResolvedValueOnce({
      kind: 'blocked',
      warnings: ['Vertex AI detected (GOOGLE_GENAI_USE_VERTEXAI=true). ...'],
    });

    const handler = handlers.get('config:v1:import-gemini-config');
    await expect(handler?.({} as unknown)).rejects.toThrow(/Vertex/);
  });

  it('is idempotent: re-import overwrites the existing gemini-import row', async () => {
    const { readGeminiCliConfig } = await import('./imports/gemini-cli-config');
    const { writeConfig } = await import('./config');
    const fresh = {
      kind: 'found' as const,
      provider: {
        id: 'gemini-import',
        name: 'Gemini (imported)',
        builtin: false as const,
        wire: 'openai-chat' as const,
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
        defaultModel: 'gemini-2.5-flash',
        envKey: 'GEMINI_API_KEY',
      },
      apiKey: `AIzaSy${'z'.repeat(33)}`,
      apiKeySource: 'gemini-env' as const,
      keyPath: '/home/alice/.gemini/.env',
      warnings: [] as string[],
    };
    vi.mocked(readGeminiCliConfig).mockResolvedValueOnce(fresh);
    vi.mocked(writeConfig).mockClear();
    const handler = handlers.get('config:v1:import-gemini-config');
    await handler?.({} as unknown);

    // Second call should produce a single provider row, not a duplicate.
    vi.mocked(readGeminiCliConfig).mockResolvedValueOnce({
      ...fresh,
      apiKey: `AIzaSy${'r'.repeat(33)}`, // rotated key
    });
    await handler?.({} as unknown);

    const written = vi.mocked(writeConfig).mock.calls.at(-1)?.[0];
    const geminiIds = Object.keys(written?.providers ?? {}).filter((id) =>
      id.startsWith('gemini-import'),
    );
    expect(geminiIds).toEqual(['gemini-import']);
    // Rotated key should win.
    expect(written?.secrets['gemini-import']).toEqual(
      expect.objectContaining({
        ciphertext: expect.stringContaining('r'.repeat(33)),
      }),
    );
  });
});

describe('config:v1:import-opencode-config — merge logic', () => {
  it('imports multiple providers and resolves activeProvider from the config file', async () => {
    const { readOpencodeConfig } = await import('./imports/opencode-config');
    const { writeConfig } = await import('./config');
    vi.mocked(writeConfig).mockClear();
    vi.mocked(readOpencodeConfig).mockResolvedValueOnce({
      providers: [
        {
          id: 'opencode-openai',
          name: 'OpenCode · OpenAI',
          builtin: false,
          wire: 'openai-chat',
          baseUrl: 'https://api.openai.com/v1',
          defaultModel: 'gpt-4o',
          envKey: 'OPENAI_API_KEY',
        },
        {
          id: 'opencode-anthropic',
          name: 'OpenCode · Anthropic',
          builtin: false,
          wire: 'anthropic',
          baseUrl: 'https://api.anthropic.com',
          // User's opencode.json said `model: "anthropic/claude-opus-4-1"`,
          // so readOpencodeConfig already rewrote this entry's defaultModel.
          defaultModel: 'claude-opus-4-1',
          envKey: 'ANTHROPIC_API_KEY',
        },
      ],
      apiKeyMap: {
        'opencode-openai': 'sk-opencode-oai',
        'opencode-anthropic': 'sk-opencode-ant',
      },
      activeProvider: 'opencode-anthropic',
      activeModel: 'claude-opus-4-1',
      warnings: [],
    });

    const handler = handlers.get('config:v1:import-opencode-config');
    await handler?.({} as unknown);

    const written = vi.mocked(writeConfig).mock.calls.at(-1)?.[0];
    expect(Object.keys(written?.providers ?? {}).sort()).toEqual(
      expect.arrayContaining(['opencode-anthropic', 'opencode-openai']),
    );
    expect(written?.secrets['opencode-openai']).toEqual(
      expect.objectContaining({ ciphertext: expect.stringContaining('sk-opencode-oai') }),
    );
    expect(written?.secrets['opencode-anthropic']).toEqual(
      expect.objectContaining({ ciphertext: expect.stringContaining('sk-opencode-ant') }),
    );
    // The detected active model wins over first-provider-alphabetic.
    expect(written?.activeProvider).toBe('opencode-anthropic');
    expect(written?.activeModel).toBe('claude-opus-4-1');
  });

  it('uses the first imported provider when activeProvider is null', async () => {
    const { readOpencodeConfig } = await import('./imports/opencode-config');
    const { writeConfig } = await import('./config');
    vi.mocked(writeConfig).mockClear();
    vi.mocked(readOpencodeConfig).mockResolvedValueOnce({
      providers: [
        {
          id: 'opencode-deepseek',
          name: 'OpenCode · DeepSeek',
          builtin: false,
          wire: 'openai-chat',
          baseUrl: 'https://api.deepseek.com/v1',
          defaultModel: 'deepseek-chat',
          envKey: 'DEEPSEEK_API_KEY',
        },
      ],
      apiKeyMap: { 'opencode-deepseek': 'sk-ds' },
      activeProvider: null,
      activeModel: null,
      warnings: [],
    });

    const handler = handlers.get('config:v1:import-opencode-config');
    await handler?.({} as unknown);

    const written = vi.mocked(writeConfig).mock.calls.at(-1)?.[0];
    expect(written?.activeProvider).toBe('opencode-deepseek');
  });

  it('throws CONFIG_MISSING when the parser produced zero providers', async () => {
    const { readOpencodeConfig } = await import('./imports/opencode-config');
    vi.mocked(readOpencodeConfig).mockResolvedValueOnce({
      providers: [],
      apiKeyMap: {},
      activeProvider: null,
      activeModel: null,
      warnings: ['OpenCode auth.json is not valid JSON: ...'],
    });

    const handler = handlers.get('config:v1:import-opencode-config');
    await expect(handler?.({} as unknown)).rejects.toThrow(/importable API provider/i);
  });

  it('rejects providers that have metadata but no imported credential', async () => {
    const { readOpencodeConfig } = await import('./imports/opencode-config');
    const { writeConfig } = await import('./config');
    vi.mocked(writeConfig).mockClear();
    vi.mocked(readOpencodeConfig).mockResolvedValueOnce({
      providers: [
        {
          id: 'opencode-missing-key',
          name: 'OpenCode · Missing Key',
          builtin: false,
          wire: 'openai-chat',
          baseUrl: 'https://api.openai.com/v1',
          defaultModel: 'gpt-4o',
          envKey: 'OPENAI_API_KEY',
        },
      ],
      apiKeyMap: {},
      activeProvider: 'opencode-missing-key',
      activeModel: 'gpt-4o',
      warnings: [],
    });

    const handler = handlers.get('config:v1:import-opencode-config');
    await expect(handler?.({} as unknown)).rejects.toThrow(/usable API key/);
    expect(writeConfig).not.toHaveBeenCalled();
  });
});

describe('detectChatgptSubscription — non-ENOENT failure handling', () => {
  it('returns true when auth.json has auth_mode: chatgpt', async () => {
    const { detectChatgptSubscription } = await import('./onboarding-ipc');
    const { mkdir, writeFile } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dir = join(tmpdir(), `codesign-subscription-${Date.now()}-${Math.random()}`);
    await mkdir(dir, { recursive: true });
    const path = join(dir, 'auth.json');
    await writeFile(path, JSON.stringify({ auth_mode: 'chatgpt' }), 'utf8');
    await expect(detectChatgptSubscription(path)).resolves.toBe(true);
  });

  it('returns false when auth.json has a different auth_mode', async () => {
    const { detectChatgptSubscription } = await import('./onboarding-ipc');
    const { mkdir, writeFile } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dir = join(tmpdir(), `codesign-subscription-${Date.now()}-${Math.random()}`);
    await mkdir(dir, { recursive: true });
    const path = join(dir, 'auth.json');
    await writeFile(path, JSON.stringify({ OPENAI_API_KEY: 'sk-...' }), 'utf8');
    await expect(detectChatgptSubscription(path)).resolves.toBe(false);
  });

  it('returns false when auth.json is absent (ENOENT is silent)', async () => {
    const { detectChatgptSubscription } = await import('./onboarding-ipc');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const path = join(tmpdir(), `codesign-nonexistent-${Date.now()}-${Math.random()}.json`);
    await expect(detectChatgptSubscription(path)).resolves.toBe(false);
  });

  it('returns false on malformed JSON without throwing', async () => {
    const { detectChatgptSubscription } = await import('./onboarding-ipc');
    const { mkdir, writeFile } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dir = join(tmpdir(), `codesign-malformed-${Date.now()}-${Math.random()}`);
    await mkdir(dir, { recursive: true });
    const path = join(dir, 'auth.json');
    await writeFile(path, '{"auth_mode":', 'utf8');
    await expect(detectChatgptSubscription(path)).resolves.toBe(false);
  });
});

describe('web search settings survive unrelated config saves', () => {
  it.each([
    true,
    false,
    undefined,
  ])('preserves enabled=%s and custom limits through settings, imports and reload', async (enabled) => {
    const { BUILTIN_PROVIDERS, hydrateConfig, parseConfigFlexible, toPersistedV3 } = await import(
      '@open-codesign/shared'
    );
    const cache = await import('./onboarding/config-cache');
    const crud = await import('./onboarding/providers-crud');
    const imports = await import('./onboarding/external-imports');
    const { writeConfig } = await import('./config');
    const webSearch =
      enabled === undefined
        ? undefined
        : { enabled, maxCalls: 7, timeoutMs: 23000, maxChars: 6000 };
    const cfg = hydrateConfig({
      version: 3,
      activeProvider: 'openai',
      activeModel: 'gpt-test',
      providers: { openai: BUILTIN_PROVIDERS.openai, anthropic: BUILTIN_PROVIDERS.anthropic },
      secrets: {
        openai: { ciphertext: 'enc:openai-fixture' },
        anthropic: { ciphertext: 'enc:anthropic-fixture' },
        tavily: { ciphertext: 'enc:tavily-fixture' },
      },
      imageGeneration: {
        schemaVersion: 1,
        enabled: true,
        provider: 'openai',
        credentialMode: 'custom',
        model: 'gpt-image-1',
        quality: 'auto',
        size: 'auto',
        outputFormat: 'png',
        apiKey: { ciphertext: 'enc:image-custom-fixture' },
      },
      ...(webSearch ? { webSearch } : {}),
    });
    const imported = { ...BUILTIN_PROVIDERS.openai, id: 'imported-fixture', builtin: false };
    const mutations: Record<string, () => Promise<unknown>> = {
      switchModel: () =>
        crud.runSetActiveProvider({ provider: 'openai', modelPrimary: 'another-model' }),
      switchProvider: () =>
        crud.runSetActiveProvider({ provider: 'anthropic', modelPrimary: 'claude-test' }),
      updateProvider: () => crud.runUpdateProvider({ id: 'openai', name: 'Renamed' }),
      saveProvider: () =>
        crud.runSetProviderAndModels({
          provider: 'openai',
          modelPrimary: 'another-model',
          apiKey: 'fixture-new-key',
          setAsActive: true,
        }),
      addCustomProvider: () =>
        crud.runAddCustomProvider({
          id: 'new-fixture',
          name: 'New fixture',
          wire: 'openai-chat',
          baseUrl: 'https://example.com/v1',
          defaultModel: 'fixture-model',
          apiKey: 'fixture-key',
          setAsActive: false,
        }),
      deleteProvider: () => crud.runDeleteProvider('anthropic'),
      importCodex: () =>
        imports.runImportCodex({
          providers: [imported],
          activeProvider: imported.id,
          activeModel: imported.defaultModel,
          envKeyMap: {},
          apiKeyMap: { [imported.id]: 'fixture-key' },
          warnings: [],
        }),
      importClaude: () =>
        imports.runImportClaudeCode({
          provider: imported,
          apiKey: 'fixture-key',
          apiKeySource: 'settings-json',
          userType: 'has-api-key',
          hasOAuthEvidence: false,
          activeModel: imported.defaultModel,
          settingsPath: '/fixture/settings.json',
          warnings: [],
        }),
      importGemini: () =>
        imports.runImportGemini({
          kind: 'found',
          provider: imported,
          apiKey: 'fixture-key',
          apiKeySource: 'shell-env',
          keyPath: null,
          warnings: [],
        }),
      importOpencode: () =>
        imports.runImportOpencode({
          providers: [imported],
          apiKeyMap: { [imported.id]: 'fixture-key' },
          activeProvider: imported.id,
          activeModel: imported.defaultModel,
          warnings: [],
        }),
    };
    for (const [operation, mutate] of Object.entries(mutations)) {
      cache.setCachedConfig(structuredClone(cfg));
      vi.mocked(writeConfig).mockClear();
      await mutate();
      const saved = vi.mocked(writeConfig).mock.calls.at(-1)?.[0];
      expect(saved, operation).toBeDefined();
      if (!saved) throw new Error(`Missing config for ${operation}`);
      expect({ operation, webSearch: saved.webSearch }).toEqual({ operation, webSearch });
      expect(cache.getCachedConfig()?.webSearch, operation).toEqual(webSearch);
      expect({ operation, imageGeneration: saved.imageGeneration }).toEqual({
        operation,
        imageGeneration: cfg.imageGeneration,
      });
      expect(cache.getCachedConfig()?.imageGeneration, operation).toEqual(cfg.imageGeneration);
      expect(saved.secrets['tavily'], operation).toEqual(cfg.secrets['tavily']);
      expect(parseConfigFlexible(toPersistedV3(saved)).webSearch, operation).toEqual(webSearch);
      expect(parseConfigFlexible(toPersistedV3(saved)).imageGeneration, operation).toEqual(
        cfg.imageGeneration,
      );
    }
  });

  it('retains Tavily credentials, web settings, and imageGeneration when the last model provider is deleted', async () => {
    const { BUILTIN_PROVIDERS, hydrateConfig } = await import('@open-codesign/shared');
    const { getCachedConfig, setCachedConfig } = await import('./onboarding/config-cache');
    const { runDeleteProvider } = await import('./onboarding/providers-crud');
    const webSearch = { enabled: true, maxCalls: 12, timeoutMs: 15000, maxChars: 10000 };
    const imageGeneration = {
      schemaVersion: 1 as const,
      enabled: true,
      provider: 'openai' as const,
      credentialMode: 'custom' as const,
      model: 'gpt-image-1',
      quality: 'auto' as const,
      size: 'auto' as const,
      outputFormat: 'png' as const,
      apiKey: { ciphertext: 'enc:image-fixture' },
    };
    setCachedConfig(
      hydrateConfig({
        version: 3,
        activeProvider: 'openai',
        activeModel: 'gpt-test',
        providers: { openai: BUILTIN_PROVIDERS.openai },
        secrets: {
          openai: { ciphertext: 'enc:fixture-key' },
          tavily: { ciphertext: 'enc:tavily-fixture' },
        },
        webSearch,
        imageGeneration,
      }),
    );
    await runDeleteProvider('openai');
    expect(getCachedConfig()).toMatchObject({
      activeProvider: '',
      activeModel: '',
      providers: {},
      secrets: { tavily: { ciphertext: 'enc:tavily-fixture' } },
      webSearch,
      imageGeneration,
    });
    expect(getCachedConfig()?.secrets['openai']).toBeUndefined();
  });

  it('strips custom imageGeneration apiKey on reset-onboarding while keeping non-secret settings', async () => {
    const { BUILTIN_PROVIDERS, hydrateConfig } = await import('@open-codesign/shared');
    const { getCachedConfig, setCachedConfig } = await import('./onboarding/config-cache');
    const { runResetOnboarding } = await import('./onboarding/storage');
    const { writeConfig } = await import('./config');
    setCachedConfig(
      hydrateConfig({
        version: 3,
        activeProvider: 'openai',
        activeModel: 'gpt-test',
        providers: { openai: BUILTIN_PROVIDERS.openai },
        secrets: { openai: { ciphertext: 'enc:fixture-key' } },
        imageGeneration: {
          schemaVersion: 1,
          enabled: true,
          provider: 'openai',
          credentialMode: 'custom',
          model: 'gpt-image-1',
          quality: 'auto',
          size: 'auto',
          outputFormat: 'png',
          apiKey: { ciphertext: 'enc:image-secret' },
        },
      }),
    );
    vi.mocked(writeConfig).mockClear();

    await runResetOnboarding();

    const saved = vi.mocked(writeConfig).mock.calls.at(-1)?.[0];
    expect(saved?.secrets).toEqual({});
    expect(saved?.imageGeneration).toEqual({
      schemaVersion: 1,
      enabled: true,
      provider: 'openai',
      credentialMode: 'custom',
      model: 'gpt-image-1',
      quality: 'auto',
      size: 'auto',
      outputFormat: 'png',
    });
    expect(getCachedConfig()?.imageGeneration?.apiKey).toBeUndefined();
  });

  it('gates settings:v1:open-folder to approved directories and rejects files or outside paths', async () => {
    const { mkdtemp, rm, writeFile } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { runOpenFolder } = await import('./onboarding/storage');
    const { buildAppPathsForLocations } = await import('./storage-settings');
    const { shell } = await import('./electron-runtime');

    const root = await mkdtemp(join(tmpdir(), 'open-codesign-open-folder-'));
    try {
      vi.mocked(buildAppPathsForLocations).mockReturnValue({
        config: join(root, 'config.toml'),
        configFolder: root,
        logs: join(root, 'main.log'),
        logsFolder: root,
        data: root,
      });
      const fileInRoot = join(root, 'script.sh');
      await writeFile(fileInRoot, 'echo hi', 'utf8');

      await expect(runOpenFolder('/etc')).rejects.toThrow(/outside allowlist/i);
      await expect(runOpenFolder(join(root, '..', 'outside'))).rejects.toThrow(
        /outside allowlist/i,
      );
      await expect(runOpenFolder(fileInRoot)).rejects.toThrow(/only opens directories/i);

      vi.mocked(shell.openPath).mockResolvedValueOnce('');
      await expect(runOpenFolder(root)).resolves.toBeUndefined();
      expect(shell.openPath).toHaveBeenCalled();
    } finally {
      vi.mocked(buildAppPathsForLocations).mockReturnValue({} as never);
      await rm(root, { recursive: true, force: true });
    }
  });
});
