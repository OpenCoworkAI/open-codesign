import { describe, expect, it } from 'vitest';
import {
  BUILTIN_PROVIDERS,
  ConfigV3Schema,
  defaultProviderCapabilities,
  detectWireFromBaseUrl,
  hydrateConfig,
  ImageGenerationSettingsSchema,
  migrateLegacyToV3,
  PROVIDER_SHORTLIST,
  parseConfigFlexible,
  resolveProviderCapabilities,
  SUPPORTED_ONBOARDING_PROVIDERS,
  toPersistedV3,
} from './config';

describe('config v3 schema', () => {
  it.each([
    true,
    false,
    undefined,
  ])('preserves optional image response preferences (%s)', (requestBase64) => {
    const settings = ImageGenerationSettingsSchema.parse({
      schemaVersion: 1,
      ...(requestBase64 === undefined ? {} : { requestBase64 }),
    });
    expect(settings.requestBase64).toBe(requestBase64);
  });

  it.each([
    'true',
    1,
    null,
  ])('rejects malformed image response preferences (%s)', (requestBase64) => {
    expect(() =>
      ImageGenerationSettingsSchema.parse({ schemaVersion: 1, requestBase64 }),
    ).toThrow();
  });
  it('parses a minimal v3 config', () => {
    const raw = {
      version: 3,
      activeProvider: 'anthropic',
      activeModel: 'claude-sonnet-4-6',
      secrets: {},
      providers: {
        anthropic: BUILTIN_PROVIDERS.anthropic,
      },
    };
    const parsed = ConfigV3Schema.parse(raw);
    expect(parsed.version).toBe(3);
    expect(parsed.activeProvider).toBe('anthropic');
  });

  it('accepts provider capability profiles', () => {
    const parsed = ConfigV3Schema.parse({
      version: 3,
      activeProvider: 'custom-lite',
      activeModel: 'gpt-4.1',
      secrets: {},
      providers: {
        'custom-lite': {
          id: 'custom-lite',
          name: 'Lite Gateway',
          builtin: false,
          wire: 'openai-chat',
          baseUrl: 'https://proxy.example.com/v1',
          defaultModel: 'gpt-4.1',
          capabilities: {
            supportsKeyless: true,
            supportsModelsEndpoint: false,
            modelDiscoveryMode: 'manual',
          },
        },
      },
    });
    expect(parsed.providers['custom-lite']?.capabilities?.supportsKeyless).toBe(true);
    expect(parsed.providers['custom-lite']?.capabilities?.modelDiscoveryMode).toBe('manual');
  });

  it('accepts off as an explicit provider reasoning override', () => {
    const parsed = ConfigV3Schema.parse({
      version: 3,
      activeProvider: 'custom-lite',
      activeModel: 'gpt-5',
      secrets: {},
      providers: {
        'custom-lite': {
          id: 'custom-lite',
          name: 'Lite Gateway',
          builtin: false,
          wire: 'openai-chat',
          baseUrl: 'https://proxy.example.com/v1',
          defaultModel: 'gpt-5',
          reasoningLevel: 'off',
        },
      },
    });
    expect(parsed.providers['custom-lite']?.reasoningLevel).toBe('off');
  });

  it('accepts a positive integer provider context window and rejects others', () => {
    const config = (contextWindow: unknown) => ({
      version: 3,
      activeProvider: 'ollama-local',
      activeModel: 'qwen3:32b',
      secrets: {},
      providers: {
        'ollama-local': {
          id: 'ollama-local',
          name: 'Ollama',
          builtin: false,
          wire: 'openai-chat',
          baseUrl: 'http://localhost:11434/v1',
          defaultModel: 'qwen3:32b',
          contextWindow,
        },
      },
    });
    expect(ConfigV3Schema.parse(config(32_768)).providers['ollama-local']?.contextWindow).toBe(
      32_768,
    );
    expect(ConfigV3Schema.safeParse(config(0)).success).toBe(false);
    expect(ConfigV3Schema.safeParse(config(8192.5)).success).toBe(false);
  });

  it('does not treat an explicit off override as reasoning support', () => {
    const caps = defaultProviderCapabilities('custom-lite', {
      wire: 'openai-chat',
      reasoningLevel: 'off',
    });
    expect(caps.supportsReasoning).toBe(false);
  });

  it('includes Atlas Cloud as an OpenAI-compatible builtin provider', () => {
    expect(SUPPORTED_ONBOARDING_PROVIDERS).toContain('atlascloud');
    expect(BUILTIN_PROVIDERS.atlascloud).toMatchObject({
      id: 'atlascloud',
      name: 'Atlas Cloud',
      wire: 'openai-chat',
      baseUrl: 'https://api.atlascloud.ai/v1',
      envKey: 'ATLASCLOUD_API_KEY',
      defaultModel: 'qwen/qwen3.5-flash',
      capabilities: {
        supportsKeyless: false,
        supportsModelsEndpoint: true,
        modelDiscoveryMode: 'models',
      },
    });
    expect(PROVIDER_SHORTLIST.atlascloud).toMatchObject({
      provider: 'atlascloud',
      label: 'Atlas Cloud',
      defaultPrimary: 'qwen/qwen3.5-flash',
    });
    expect(PROVIDER_SHORTLIST.atlascloud.primary).toContain('deepseek-ai/deepseek-v4-pro');
  });

  it('includes LLMTR as an OpenAI-compatible builtin provider', () => {
    expect(SUPPORTED_ONBOARDING_PROVIDERS).toContain('llmtr');
    expect(BUILTIN_PROVIDERS.llmtr).toMatchObject({
      id: 'llmtr',
      name: 'LLMTR',
      wire: 'openai-chat',
      baseUrl: 'https://llmtr.com/v1',
      envKey: 'LLMTR_API_KEY',
      defaultModel: 'qwen/qwen3.8-27b-free',
      capabilities: {
        supportsKeyless: false,
        supportsModelsEndpoint: true,
        modelDiscoveryMode: 'models',
      },
    });
    expect(PROVIDER_SHORTLIST.llmtr).toMatchObject({
      provider: 'llmtr',
      label: 'LLMTR',
      defaultPrimary: 'qwen/qwen3.8-27b-free',
    });
    expect(PROVIDER_SHORTLIST.llmtr.primary).toContain('llmtr/qwen3-8-27b');
  });

  it('rejects unknown wire values', () => {
    const bad = {
      version: 3,
      activeProvider: 'x',
      activeModel: 'm',
      secrets: {},
      providers: {
        x: { ...BUILTIN_PROVIDERS.anthropic, id: 'x', wire: 'bogus' },
      },
    };
    expect(() => ConfigV3Schema.parse(bad)).toThrow();
  });

  it('rejects unknown v3 top-level fields instead of stripping them', () => {
    expect(() =>
      ConfigV3Schema.parse({
        version: 3,
        activeProvider: 'anthropic',
        activeModel: 'claude-sonnet-4-6',
        secrets: {},
        providers: {
          anthropic: BUILTIN_PROVIDERS.anthropic,
        },
        provider: 'anthropic',
      }),
    ).toThrow();
  });

  it('silently strips legacy top-level designSystem on v3 while keeping strict unknown-key rejection', () => {
    const raw = {
      version: 3,
      activeProvider: 'anthropic',
      activeModel: 'claude-sonnet-4-6',
      secrets: {},
      providers: {
        anthropic: BUILTIN_PROVIDERS.anthropic,
      },
      designSystem: {
        schemaVersion: 1,
        rootPath: '/repo/legacy-ds',
        summary: 'Legacy tokens',
        extractedAt: '2026-04-01T00:00:00.000Z',
        colors: ['#111111'],
      },
    };
    const parsed = ConfigV3Schema.parse(raw);
    expect('designSystem' in parsed).toBe(false);
    expect('designSystem' in toPersistedV3(hydrateConfig(parsed))).toBe(false);
    // Does not mutate caller's input object.
    expect('designSystem' in raw).toBe(true);

    // Unknown sibling keys are still rejected by .strict().
    expect(() =>
      ConfigV3Schema.parse({
        ...raw,
        junk: 1,
      }),
    ).toThrow();

    // .superRefine() invariants still run after stripping designSystem.
    expect(() =>
      ConfigV3Schema.parse({
        ...raw,
        activeProvider: 'missing-provider',
      }),
    ).toThrow(/activeProvider/);
  });

  it('drops legacy designSystem when migrating v2 configs via parseConfigFlexible', () => {
    const out = parseConfigFlexible({
      version: 2,
      provider: 'openai',
      modelPrimary: 'gpt-4o',
      secrets: { openai: { ciphertext: 'plain:sk-test' } },
      designSystem: {
        rootPath: '/repo/old',
        summary: 'Old repo scan',
        extractedAt: '2026-03-01T00:00:00.000Z',
      },
    });
    expect(out.version).toBe(3);
    expect('designSystem' in out).toBe(false);
    expect('designSystem' in toPersistedV3(out)).toBe(false);
  });

  it('rejects unknown provider entry fields instead of stripping them', () => {
    expect(() =>
      ConfigV3Schema.parse({
        version: 3,
        activeProvider: 'custom',
        activeModel: 'gpt-4o',
        secrets: {},
        providers: {
          custom: {
            id: 'custom',
            name: 'Custom',
            builtin: false,
            wire: 'openai-chat',
            baseUrl: 'https://proxy.example.com/v1',
            defaultModel: 'gpt-4o',
            apiKey: 'sk-should-not-live-here',
          },
        },
      }),
    ).toThrow();
  });

  it('accepts the explicit no-active-provider empty state', () => {
    const parsed = ConfigV3Schema.parse({
      version: 3,
      activeProvider: '',
      activeModel: '',
      secrets: {},
      providers: {},
    });
    expect(parsed.activeProvider).toBe('');
    expect(parsed.activeModel).toBe('');
  });

  it('rejects one-sided active provider/model state', () => {
    expect(() =>
      ConfigV3Schema.parse({
        version: 3,
        activeProvider: 'openai',
        activeModel: '',
        secrets: {},
        providers: {
          openai: BUILTIN_PROVIDERS.openai,
        },
      }),
    ).toThrow(/activeModel/);

    expect(() =>
      ConfigV3Schema.parse({
        version: 3,
        activeProvider: '',
        activeModel: 'gpt-4o',
        secrets: {},
        providers: {},
      }),
    ).toThrow(/activeModel/);
  });

  it('rejects active providers that have no provider entry', () => {
    expect(() =>
      ConfigV3Schema.parse({
        version: 3,
        activeProvider: 'custom-missing',
        activeModel: 'gpt-test',
        secrets: {
          'custom-missing': { ciphertext: 'plain:sk-test' },
        },
        providers: {},
      }),
    ).toThrow(/activeProvider/);
  });

  it('parses schema-versioned image generation settings', () => {
    const parsed = ConfigV3Schema.parse({
      version: 3,
      activeProvider: 'openai',
      activeModel: 'gpt-4o',
      secrets: {},
      providers: {
        openai: BUILTIN_PROVIDERS.openai,
      },
      imageGeneration: {
        schemaVersion: 1,
        enabled: true,
        provider: 'openrouter',
        credentialMode: 'custom',
        model: 'openai/gpt-5.4-image-2',
        apiKey: { ciphertext: 'plain:sk-test', mask: 'sk-***test' },
      },
    });
    expect(parsed.imageGeneration?.enabled).toBe(true);
    expect(parsed.imageGeneration?.quality).toBe('high');
    expect(parsed.imageGeneration?.size).toBe('1536x1024');
  });

  it('rejects unknown image generation settings fields instead of stripping them', () => {
    expect(() =>
      ConfigV3Schema.parse({
        version: 3,
        activeProvider: 'openai',
        activeModel: 'gpt-4o',
        secrets: {},
        providers: {
          openai: BUILTIN_PROVIDERS.openai,
        },
        imageGeneration: {
          schemaVersion: 1,
          enabled: true,
          provider: 'openai',
          credentialMode: 'inherit',
          model: 'gpt-image-2',
          quality: 'high',
          size: '1536x1024',
          outputFormat: 'png',
          typoedField: true,
        },
      }),
    ).toThrow();
  });

  it('accepts an optional tlsRejectUnauthorized flag', () => {
    const base = {
      version: 3 as const,
      activeProvider: 'anthropic',
      activeModel: 'claude-sonnet-4-6',
      secrets: {},
      providers: {
        anthropic: BUILTIN_PROVIDERS.anthropic,
        'corp-bedrock': {
          id: 'corp-bedrock',
          name: 'Corp Bedrock',
          builtin: false,
          wire: 'openai-chat' as const,
          baseUrl: 'https://gateway.corp.internal/v1',
          defaultModel: 'anthropic.claude-sonnet-4',
          tlsRejectUnauthorized: true,
        },
      },
    };
    const parsed = ConfigV3Schema.parse(base);
    expect(parsed.providers['corp-bedrock']?.tlsRejectUnauthorized).toBe(true);
  });

  it('rejects non-boolean tlsRejectUnauthorized', () => {
    expect(() =>
      ConfigV3Schema.parse({
        version: 3,
        activeProvider: 'anthropic',
        activeModel: 'claude-sonnet-4-6',
        secrets: {},
        providers: {
          anthropic: BUILTIN_PROVIDERS.anthropic,
          'corp-bedrock': {
            id: 'corp-bedrock',
            name: 'Corp Bedrock',
            builtin: false,
            wire: 'openai-chat',
            baseUrl: 'https://gateway.corp.internal/v1',
            defaultModel: 'anthropic.claude-sonnet-4',
            tlsRejectUnauthorized: 'yes',
          },
        },
      }),
    ).toThrow();
  });

  it('round-trips a tlsRejectUnauthorized provider through toPersistedV3', () => {
    const cfg = ConfigV3Schema.parse({
      version: 3,
      activeProvider: 'corp-bedrock',
      activeModel: 'anthropic.claude-sonnet-4',
      secrets: {},
      providers: {
        'corp-bedrock': {
          id: 'corp-bedrock',
          name: 'Corp Bedrock',
          builtin: false,
          wire: 'openai-chat',
          baseUrl: 'https://gateway.corp.internal/v1',
          defaultModel: 'anthropic.claude-sonnet-4',
          tlsRejectUnauthorized: true,
        },
      },
    });
    const hydrated = hydrateConfig(cfg);
    const persisted = toPersistedV3(hydrated);
    expect(persisted.providers['corp-bedrock']?.tlsRejectUnauthorized).toBe(true);
  });
});

describe('migrateLegacyToV3', () => {
  it('seeds builtin providers from an empty v2', () => {
    const legacy = {
      version: 2 as const,
      provider: 'anthropic' as const,
      modelPrimary: 'claude-sonnet-4-6',
      secrets: {},
      baseUrls: {},
    };
    const v3 = migrateLegacyToV3(legacy);
    expect(v3.version).toBe(3);
    expect(v3.activeProvider).toBe('anthropic');
    expect(v3.activeModel).toBe('claude-sonnet-4-6');
    for (const id of SUPPORTED_ONBOARDING_PROVIDERS) {
      expect(v3.providers[id]).toBeDefined();
      expect(v3.providers[id]?.builtin).toBe(true);
    }
  });

  it('preserves encrypted secrets across the migration', () => {
    const legacy = {
      version: 2 as const,
      provider: 'openai' as const,
      modelPrimary: 'gpt-4o',
      secrets: { openai: { ciphertext: 'abc==' } },
      baseUrls: {},
    };
    const v3 = migrateLegacyToV3(legacy);
    expect(v3.secrets['openai']?.ciphertext).toBe('abc==');
  });

  it('overlays custom baseUrl onto builtin provider entry', () => {
    const legacy = {
      version: 2 as const,
      provider: 'anthropic' as const,
      modelPrimary: 'claude-sonnet-4-6',
      secrets: {},
      baseUrls: { anthropic: { baseUrl: 'http://localhost:4000' } },
    };
    const v3 = migrateLegacyToV3(legacy);
    expect(v3.providers['anthropic']?.baseUrl).toBe('http://localhost:4000');
  });

  it('drops legacy modelFast field silently', () => {
    const legacy = {
      version: 1 as const,
      provider: 'anthropic' as const,
      modelPrimary: 'claude-sonnet-4-6',
      modelFast: 'claude-haiku',
      secrets: {},
      baseUrls: {},
    };
    const v3 = migrateLegacyToV3(legacy);
    expect(v3.version).toBe(3);
    expect('modelFast' in v3).toBe(false);
  });
});

describe('parseConfigFlexible', () => {
  it('accepts a v3 object as-is', () => {
    const raw = {
      version: 3,
      activeProvider: 'anthropic',
      activeModel: 'claude-sonnet-4-6',
      secrets: {},
      providers: { anthropic: BUILTIN_PROVIDERS.anthropic },
    };
    const out = parseConfigFlexible(raw);
    expect(out.version).toBe(3);
  });

  it('migrates a v1 object transparently', () => {
    const raw = {
      version: 1,
      provider: 'openrouter',
      modelPrimary: 'anthropic/claude-sonnet-4.6',
      secrets: { openrouter: { ciphertext: 'x' } },
    };
    const out = parseConfigFlexible(raw);
    expect(out.version).toBe(3);
    expect(out.activeProvider).toBe('openrouter');
    expect(Object.keys(out.providers)).toContain('openrouter');
  });

  it('migrates a v2 object transparently', () => {
    const raw = {
      version: 2,
      provider: 'openai',
      modelPrimary: 'gpt-4o',
      secrets: { openai: { ciphertext: 'y' } },
      baseUrls: { openai: { baseUrl: 'https://proxy.example.com/v1' } },
    };
    const out = parseConfigFlexible(raw);
    expect(out.version).toBe(3);
    expect(out.providers['openai']?.baseUrl).toBe('https://proxy.example.com/v1');
  });

  it('throws on schema mismatch', () => {
    expect(() => parseConfigFlexible({ provider: 'nope', modelPrimary: 'x' })).toThrow();
  });

  it('validates legacy migration output against v3 invariants', () => {
    expect(() =>
      parseConfigFlexible({
        version: 2,
        provider: 'openai',
        modelPrimary: '',
        secrets: {},
      }),
    ).toThrow(/activeModel/);
  });

  it.each([
    ['google', 'gemini-2.5-flash'],
    ['groq', 'llama-3.3-70b-versatile'],
    ['cerebras', 'llama-3.3-70b'],
    ['xai', 'grok-2'],
    ['mistral', 'mistral-large-latest'],
    ['amazon-bedrock', 'anthropic.claude-3-5-sonnet-20241022-v2:0'],
    ['azure-openai-responses', 'gpt-4o'],
    ['vercel-ai-gateway', 'openai/gpt-4o'],
  ] as const)('migrates legacy non-shortlist provider %s from both v1 and v2 without failing v3 validation', (provider, model) => {
    for (const version of [1, 2] as const) {
      const migrated = parseConfigFlexible({
        version,
        provider,
        modelPrimary: model,
        secrets: { [provider]: { ciphertext: `enc:${provider}` } },
        baseUrls: { [provider]: { baseUrl: `https://proxy.example.com/${provider}/v1` } },
      });
      expect(migrated.version).toBe(3);
      expect(migrated.activeProvider).toBe(provider);
      expect(migrated.activeModel).toBe(model);
      expect(migrated.secrets[provider]?.ciphertext).toBe(`enc:${provider}`);
      expect(migrated.providers[provider]).toMatchObject({
        id: provider,
        builtin: false,
        baseUrl: `https://proxy.example.com/${provider}/v1`,
        defaultModel: model,
      });
    }
  });
});

describe('detectWireFromBaseUrl', () => {
  it('routes Anthropic URLs to the anthropic wire', () => {
    expect(detectWireFromBaseUrl('https://api.anthropic.com')).toBe('anthropic');
  });
  it('routes Azure to openai-responses', () => {
    expect(detectWireFromBaseUrl('https://org.openai.azure.com/openai')).toBe('openai-responses');
  });
  it('does not classify arbitrary hosts containing the Azure domain string as Azure', () => {
    expect(detectWireFromBaseUrl('https://openai.azure.com.evil.test/v1')).toBe('openai-chat');
  });
  it('defaults to openai-chat', () => {
    expect(detectWireFromBaseUrl('https://api.deepseek.com/v1')).toBe('openai-chat');
    expect(detectWireFromBaseUrl('http://localhost:11434/v1')).toBe('openai-chat');
  });
});

describe('hydrateConfig / toPersistedV3', () => {
  it('round-trips cleanly — derived fields mirror v3 state', () => {
    const v3 = {
      version: 3 as const,
      activeProvider: 'anthropic',
      activeModel: 'claude-sonnet-4-6',
      secrets: {},
      providers: {
        anthropic: { ...BUILTIN_PROVIDERS.anthropic, baseUrl: 'http://localhost:4000' },
      },
    };
    const hydrated = hydrateConfig(v3);
    expect(hydrated.provider).toBe('anthropic');
    expect(hydrated.modelPrimary).toBe('claude-sonnet-4-6');
    expect(hydrated.baseUrls['anthropic']?.baseUrl).toBe('http://localhost:4000');
    const persisted = toPersistedV3(hydrated);
    expect(persisted).not.toHaveProperty('provider');
    expect(persisted).not.toHaveProperty('baseUrls');
    expect(persisted.version).toBe(3);
  });

  it('preserves image generation settings when stripping derived fields', () => {
    const hydrated = hydrateConfig({
      version: 3,
      activeProvider: 'openai',
      activeModel: 'gpt-4o',
      secrets: {},
      providers: { openai: BUILTIN_PROVIDERS.openai },
      imageGeneration: {
        schemaVersion: 1,
        enabled: true,
        provider: 'openai',
        credentialMode: 'inherit',
        model: 'gpt-image-2',
        quality: 'high',
        size: '1536x1024',
        outputFormat: 'png',
      },
    });
    expect(toPersistedV3(hydrated).imageGeneration?.model).toBe('gpt-image-2');
  });
});

describe('provider capability helpers', () => {
  it('derives static-hint model discovery for providers with modelsHint', () => {
    const caps = defaultProviderCapabilities('chatgpt-codex', {
      wire: 'openai-codex-responses',
      requiresApiKey: false,
      modelsHint: ['gpt-5.4'],
    });
    expect(caps.supportsKeyless).toBe(true);
    expect(caps.supportsModelsEndpoint).toBe(false);
    expect(caps.modelDiscoveryMode).toBe('static-hint');
  });

  it('lets explicit capability overrides win over defaults', () => {
    const caps = resolveProviderCapabilities('custom-lite', {
      wire: 'openai-chat',
      capabilities: {
        supportsKeyless: true,
        supportsModelsEndpoint: false,
        modelDiscoveryMode: 'manual',
      },
    });
    expect(caps.supportsKeyless).toBe(true);
    expect(caps.supportsModelsEndpoint).toBe(false);
    expect(caps.modelDiscoveryMode).toBe('manual');
  });

  it('accepts infer-only as a declared discovery mode', () => {
    const parsed = ConfigV3Schema.parse({
      version: 3,
      activeProvider: 'glm',
      activeModel: 'glm-4.6',
      secrets: {},
      providers: {
        glm: {
          id: 'glm',
          name: 'GLM',
          builtin: false,
          wire: 'openai-chat',
          baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
          defaultModel: 'glm-4.6',
          capabilities: {
            supportsModelsEndpoint: false,
            modelDiscoveryMode: 'infer-only',
          },
        },
      },
    });
    expect(parsed.providers['glm']?.capabilities?.modelDiscoveryMode).toBe('infer-only');
  });

  it('derives infer-only when listing is explicitly disabled without a hint', () => {
    const caps = resolveProviderCapabilities('custom-proxy', {
      wire: 'openai-chat',
      capabilities: { supportsModelsEndpoint: false },
    });
    expect(caps.modelDiscoveryMode).toBe('infer-only');
    expect(caps.supportsModelsEndpoint).toBe(false);
  });

  it('derives static-hint for openai-codex-responses even without modelsHint', () => {
    const caps = defaultProviderCapabilities('chatgpt-codex', {
      wire: 'openai-codex-responses',
      requiresApiKey: false,
    });
    expect(caps.modelDiscoveryMode).toBe('static-hint');
    expect(caps.supportsModelsEndpoint).toBe(false);
  });

  it('syncs supportsModelsEndpoint when only modelDiscoveryMode is overridden', () => {
    const caps = resolveProviderCapabilities('custom-lite', {
      wire: 'openai-chat',
      capabilities: { modelDiscoveryMode: 'infer-only' },
    });
    expect(caps.modelDiscoveryMode).toBe('infer-only');
    expect(caps.supportsModelsEndpoint).toBe(false);
  });
});

it('round-trips opt-in web search settings and keeps Tavily in the existing secrets map', () => {
  const cfg = parseConfigFlexible({
    version: 3,
    activeProvider: '',
    activeModel: '',
    webSearch: { enabled: true },
    secrets: { tavily: { ciphertext: 'plain:test-only' } },
  });
  expect(cfg.webSearch).toEqual({ enabled: true, maxCalls: 12, timeoutMs: 15000, maxChars: 10000 });
  expect(parseConfigFlexible(toPersistedV3(cfg))).toEqual(cfg);
  expect(() =>
    ConfigV3Schema.parse({ ...toPersistedV3(cfg), webSearch: { enabled: true, maxCalls: 1000 } }),
  ).toThrow();
  expect(() =>
    ConfigV3Schema.parse({
      ...toPersistedV3(cfg),
      webSearch: { enabled: true, apiKey: 'not-allowed-here' },
    }),
  ).toThrow();
  expect(
    parseConfigFlexible({ version: 3, activeProvider: '', activeModel: '' }).webSearch,
  ).toBeUndefined();
});

it('round-trips opt-in read-only claudeMem settings and enforces strict PR #1 defaults', () => {
  const cfg = parseConfigFlexible({
    version: 3,
    activeProvider: '',
    activeModel: '',
    claudeMem: { enabled: true, project: 'open-codesign' },
  });
  expect(cfg.claudeMem).toEqual({
    enabled: true,
    baseUrl: 'http://127.0.0.1:37777',
    project: 'open-codesign',
    allowRemote: false,
    allowSave: false,
    timeoutMs: 5000,
  });
  expect(parseConfigFlexible(toPersistedV3(cfg))).toEqual(cfg);
  expect(() =>
    ConfigV3Schema.parse({
      ...toPersistedV3(cfg),
      claudeMem: { enabled: true, project: 'open-codesign', allowSave: true },
    }),
  ).toThrow();
  expect(() =>
    ConfigV3Schema.parse({
      ...toPersistedV3(cfg),
      claudeMem: { enabled: true, project: 'bad\nproject' },
    }),
  ).toThrow();
  expect(
    parseConfigFlexible({ version: 3, activeProvider: '', activeModel: '' }).claudeMem,
  ).toBeUndefined();
});

describe('provider thinkingLevelMap', () => {
  it('declares reasoning support even for unrecognized local model ids', () => {
    expect(
      resolveProviderCapabilities('custom-local', {
        wire: 'openai-chat',
        thinkingLevelMap: { off: 'none', low: 'local-low' },
        capabilities: { supportsReasoning: false },
      }).supportsReasoning,
    ).toBe(true);
  });
  const provider = {
    id: 'custom-ninfer',
    name: 'Ninfer',
    builtin: false,
    wire: 'openai-chat',
    baseUrl: 'http://127.0.0.1:8090/v1',
    defaultModel: 'qwen-local',
  };
  const config = (thinkingLevelMap: unknown) => ({
    version: 3,
    activeProvider: 'custom-ninfer',
    activeModel: 'qwen-local',
    secrets: {},
    providers: { 'custom-ninfer': { ...provider, thinkingLevelMap } },
  });

  it('accepts a whitelist remap of thinking levels to wire values', () => {
    const map = { off: 'none', low: 'low', medium: 'medium', xhigh: 'xhigh' };
    expect(ConfigV3Schema.parse(config(map)).providers['custom-ninfer']?.thinkingLevelMap).toEqual(
      map,
    );
  });

  it.each([
    ['an unknown level', { turbo: 'max' }],
    ['an empty wire value', { high: '' }],
    ['a non-string wire value', { high: 3 }],
    ['a non-object map', 'high'],
  ])('rejects %s', (_label, thinkingLevelMap) => {
    expect(() => ConfigV3Schema.parse(config(thinkingLevelMap))).toThrow();
  });
});
