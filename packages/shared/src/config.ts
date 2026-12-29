import { z } from 'zod';
import { WebSearchBackendSchema } from './web-search-routing';

// ── Legacy enum (v1/v2) — kept for backward compat & UI shortlist ─────────────

const ProviderIdEnum = z.enum([
  'anthropic',
  'openai',
  'atlascloud',
  'llmtr',
  'worldrouter',
  'google',
  'openrouter',
  'groq',
  'cerebras',
  'xai',
  'mistral',
  'amazon-bedrock',
  'azure-openai-responses',
  'vercel-ai-gateway',
]);

export const SUPPORTED_ONBOARDING_PROVIDERS = [
  'anthropic',
  'openai',
  'atlascloud',
  'llmtr',
  'worldrouter',
  'openrouter',
  'ollama',
] as const;
export type SupportedOnboardingProvider = (typeof SUPPORTED_ONBOARDING_PROVIDERS)[number];

/** Default Ollama local endpoint. Users override via Settings if they run
 *  Ollama on a different host/port. */
export const OLLAMA_DEFAULT_BASE_URL = 'http://localhost:11434/v1';
export const OLLAMA_DEFAULT_MODEL = 'llama3.2';

// ── Wire types (v3) ──────────────────────────────────────────────────────────

export const WireApiSchema = z.enum([
  'openai-chat',
  'openai-responses',
  'anthropic',
  'openai-codex-responses',
]);
export type WireApi = z.infer<typeof WireApiSchema>;

/**
 * System-managed provider id for ChatGPT subscription (OAuth). Lives in
 * shared so both the desktop main process (which owns the OAuth flow and
 * writes the ProviderEntry) and peripheral helpers (e.g. keyless-allowed
 * checks in `provider-settings`) reference the same literal without
 * introducing import cycles.
 */
export const CHATGPT_CODEX_PROVIDER_ID = 'chatgpt-codex';

// ── Secrets & Base URLs ─────────────────────────────────────────────────────

export const SecretRef = z
  .object({
    ciphertext: z.string().min(1),
    /**
     * Display-only mask like "sk-ant-***xyz9". Persisted at save time so the
     * Settings page can render the row without calling `safeStorage.decryptString`
     * (which on unsigned macOS builds triggers a keychain password prompt).
     * Optional for backwards compat: older configs without a mask will be
     * migrated on first read by decrypting once and writing the mask back.
     */
    mask: z.string().optional(),
  })
  .strict();
export type SecretRef = z.infer<typeof SecretRef>;

export const BaseUrlRef = z
  .object({
    baseUrl: z.string().url(),
  })
  .strict();
export type BaseUrlRef = z.infer<typeof BaseUrlRef>;

// ── ProviderEntry (v3) ───────────────────────────────────────────────────────

export const REASONING_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh'] as const;
export const ReasoningLevelSchema = z.enum(REASONING_LEVELS);
export type ReasoningLevel = z.infer<typeof ReasoningLevelSchema>;

/** Only listed levels are supported; values are the endpoint's effort strings. */
export const ThinkingLevelMapSchema = z.partialRecord(ReasoningLevelSchema, z.string().min(1));
export type ThinkingLevelMap = z.infer<typeof ThinkingLevelMapSchema>;

/**
 * Clamp a requested level onto the provider's configured whitelist, mirroring
 * pi-ai's `clampThinkingLevel()`: prefer the closest deeper level, then the
 * closest shallower one. Never escalate `off`; the adapter may still send an
 * explicitly configured `map.off` value. Absent maps leave the level unchanged.
 */
export function clampToThinkingLevelMap(
  level: ReasoningLevel,
  map: ThinkingLevelMap | undefined,
): ReasoningLevel {
  if (level === 'off' || map === undefined || map[level] !== undefined) return level;
  const requestedIndex = REASONING_LEVELS.indexOf(level);
  for (let i = requestedIndex + 1; i < REASONING_LEVELS.length; i++) {
    const candidate = REASONING_LEVELS[i] as ReasoningLevel;
    if (map[candidate] !== undefined) return candidate;
  }
  for (let i = requestedIndex - 1; i >= 0; i--) {
    const candidate = REASONING_LEVELS[i] as ReasoningLevel;
    if (map[candidate] !== undefined) return candidate;
  }
  return 'off';
}

export const ProviderModelDiscoveryModeSchema = z.enum([
  'models',
  'static-hint',
  'manual',
  'infer-only',
]);
export type ProviderModelDiscoveryMode = z.infer<typeof ProviderModelDiscoveryModeSchema>;

export const ProviderCapabilitiesSchema = z
  .object({
    supportsKeyless: z.boolean().optional(),
    supportsModelsEndpoint: z.boolean().optional(),
    supportsReasoning: z.boolean().optional(),
    requiresClaudeCodeIdentity: z.boolean().optional(),
    modelDiscoveryMode: ProviderModelDiscoveryModeSchema.optional(),
  })
  .strict();
export type ProviderCapabilities = z.infer<typeof ProviderCapabilitiesSchema>;

export const IMAGE_GENERATION_SCHEMA_VERSION = 1 as const;

export const ImageGenerationProviderSchema = z.enum([
  'openai',
  'openrouter',
  CHATGPT_CODEX_PROVIDER_ID,
]);
export type ImageGenerationProvider = z.infer<typeof ImageGenerationProviderSchema>;

export const ImageGenerationCredentialModeSchema = z.enum(['inherit', 'custom']);
export type ImageGenerationCredentialMode = z.infer<typeof ImageGenerationCredentialModeSchema>;

export const ImageGenerationQualitySchema = z.enum(['auto', 'low', 'medium', 'high']);
export type ImageGenerationQuality = z.infer<typeof ImageGenerationQualitySchema>;

export const ImageGenerationSizeSchema = z.enum(['auto', '1024x1024', '1536x1024', '1024x1536']);
export type ImageGenerationSize = z.infer<typeof ImageGenerationSizeSchema>;

export const ImageGenerationOutputFormatSchema = z.enum(['png', 'jpeg', 'webp']);
export type ImageGenerationOutputFormat = z.infer<typeof ImageGenerationOutputFormatSchema>;

export const ImageGenerationSettingsSchema = z
  .object({
    schemaVersion: z.literal(IMAGE_GENERATION_SCHEMA_VERSION),
    enabled: z.boolean().default(false),
    provider: ImageGenerationProviderSchema.default('openai'),
    credentialMode: ImageGenerationCredentialModeSchema.default('inherit'),
    model: z.string().min(1).default('gpt-image-2'),
    baseUrl: z.string().url().optional(),
    requestBase64: z.boolean().optional(),
    apiKey: SecretRef.optional(),
    quality: ImageGenerationQualitySchema.default('high'),
    size: ImageGenerationSizeSchema.default('1536x1024'),
    outputFormat: ImageGenerationOutputFormatSchema.default('png'),
  })
  .strict();
export type ImageGenerationSettings = z.infer<typeof ImageGenerationSettingsSchema>;

export const ProviderEntrySchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    builtin: z.boolean(),
    wire: WireApiSchema,
    baseUrl: z.string().url(),
    envKey: z.string().min(1).optional(),
    defaultModel: z.string().min(1),
    modelsHint: z.array(z.string()).optional(),
    httpHeaders: z.record(z.string(), z.string()).optional(),
    queryParams: z.record(z.string(), z.string()).optional(),
    /**
     * Imported providers can explicitly require a stored secret. Codex uses this
     * for providers with `requires_openai_auth = true`; keyless endpoints must
     * explicitly set `requiresApiKey: false` or `capabilities.supportsKeyless`.
     */
    requiresApiKey: z.boolean().optional(),
    /**
     * Per-provider reasoning effort override. When set, overrides the
     * model-family default from `reasoningForModel` in core. Useful for
     * proxies that gate reasoning tiers by plan (Claude Code consumer-tier
     * accepts only 'medium') or for users who want to dial depth up/down
     * per endpoint. The UI surfaces this as a "Reasoning depth" dropdown.
     */
    reasoningLevel: ReasoningLevelSchema.optional(),
    /**
     * Per-provider remap of thinking levels to provider-specific wire values.
     * Needed by OpenAI-compatible runtimes that accept a different effort
     * vocabulary than the OpenAI one (for example `none|low|medium|xhigh`).
     * Setting `xhigh` also unlocks the "xhigh" dropdown entry, which pi-ai
     * hides unless a model maps it. See `ThinkingLevelMapSchema`.
     */
    thinkingLevelMap: ThinkingLevelMapSchema.optional(),
    /**
     * Context window, in tokens, of the models served through this provider.
     * Overrides pi-ai's model catalog in core's `resolveContextWindow`; needed
     * for local runtimes and relays whose windows the catalog does not know.
     * The UI surfaces this as "Context window".
     */
    contextWindow: z.number().int().positive().optional(),
    capabilities: ProviderCapabilitiesSchema.optional(),
    /**
     * Per-provider opt-in to skip TLS certificate verification on outbound
     * HTTPS requests for this provider. Intended for users on corporate
     * networks whose internal OpenAI-compatible gateways are served with
     * self-signed or private-CA certificates that Node's default trust
     * store rejects. Built-in providers force-ignore this flag at runtime
     * (see apps/desktop/src/main/connection-ipc.ts and
     * apps/desktop/src/main/ipc/generate.ts). See issue #229.
     */
    tlsRejectUnauthorized: z.boolean().optional(),
  })
  .strict();
export type ProviderEntry = z.infer<typeof ProviderEntrySchema>;

export interface ProviderCapabilityInput {
  wire: WireApi;
  requiresApiKey?: boolean | undefined;
  modelsHint?: string[] | undefined;
  reasoningLevel?: ReasoningLevel | undefined;
  thinkingLevelMap?: ThinkingLevelMap | undefined;
  capabilities?: ProviderCapabilities | undefined;
}

export interface ResolvedProviderCapabilities {
  supportsKeyless: boolean;
  supportsModelsEndpoint: boolean;
  supportsReasoning: boolean;
  requiresClaudeCodeIdentity: boolean;
  modelDiscoveryMode: ProviderModelDiscoveryMode;
}

export function deriveModelDiscoveryMode(
  entry: ProviderCapabilityInput,
): ProviderModelDiscoveryMode {
  if (entry.wire === 'openai-codex-responses') return 'static-hint';
  if (entry.modelsHint !== undefined && entry.modelsHint.length > 0) return 'static-hint';
  return 'models';
}

function resolveDeclaredDiscoveryMode(
  defaults: ResolvedProviderCapabilities,
  explicit: ProviderCapabilities,
): ProviderModelDiscoveryMode {
  if (explicit.modelDiscoveryMode !== undefined) return explicit.modelDiscoveryMode;
  if (explicit.supportsModelsEndpoint === false && defaults.modelDiscoveryMode === 'models') {
    return 'infer-only';
  }
  return defaults.modelDiscoveryMode;
}

export function defaultProviderCapabilities(
  _providerId: string,
  entry: ProviderCapabilityInput,
): ResolvedProviderCapabilities {
  const modelDiscoveryMode = deriveModelDiscoveryMode(entry);
  return {
    supportsKeyless: entry.requiresApiKey === false,
    supportsModelsEndpoint: modelDiscoveryMode === 'models',
    supportsReasoning:
      entry.thinkingLevelMap !== undefined ||
      (entry.reasoningLevel !== undefined && entry.reasoningLevel !== 'off') ||
      entry.wire === 'anthropic' ||
      entry.wire === 'openai-responses' ||
      entry.wire === 'openai-codex-responses',
    requiresClaudeCodeIdentity: false,
    modelDiscoveryMode,
  };
}

export function resolveProviderCapabilities(
  providerId: string,
  entry: ProviderCapabilityInput,
): ResolvedProviderCapabilities {
  const defaults = defaultProviderCapabilities(providerId, entry);
  const explicit = entry.capabilities ?? {};
  const modelDiscoveryMode = resolveDeclaredDiscoveryMode(defaults, explicit);
  return {
    supportsKeyless: explicit.supportsKeyless ?? defaults.supportsKeyless,
    supportsModelsEndpoint: modelDiscoveryMode === 'models',
    supportsReasoning:
      entry.thinkingLevelMap !== undefined ||
      (explicit.supportsReasoning ?? defaults.supportsReasoning),
    requiresClaudeCodeIdentity:
      explicit.requiresClaudeCodeIdentity ?? defaults.requiresClaudeCodeIdentity,
    modelDiscoveryMode,
  };
}

export const BUILTIN_PROVIDERS: Readonly<Record<SupportedOnboardingProvider, ProviderEntry>> = {
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic Claude',
    builtin: true,
    wire: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    defaultModel: 'claude-sonnet-4-6',
    capabilities: {
      supportsKeyless: false,
      supportsModelsEndpoint: true,
      supportsReasoning: true,
      requiresClaudeCodeIdentity: false,
      modelDiscoveryMode: 'models',
    },
  },
  openai: {
    id: 'openai',
    name: 'OpenAI',
    builtin: true,
    wire: 'openai-chat',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o',
    capabilities: {
      supportsKeyless: false,
      supportsModelsEndpoint: true,
      supportsReasoning: false,
      requiresClaudeCodeIdentity: false,
      modelDiscoveryMode: 'models',
    },
  },
  atlascloud: {
    id: 'atlascloud',
    name: 'Atlas Cloud',
    builtin: true,
    wire: 'openai-chat',
    baseUrl: 'https://api.atlascloud.ai/v1',
    envKey: 'ATLASCLOUD_API_KEY',
    defaultModel: 'qwen/qwen3.5-flash',
    capabilities: {
      supportsKeyless: false,
      supportsModelsEndpoint: true,
      supportsReasoning: false,
      requiresClaudeCodeIdentity: false,
      modelDiscoveryMode: 'models',
    },
  },
  llmtr: {
    id: 'llmtr',
    name: 'LLMTR',
    builtin: true,
    wire: 'openai-chat',
    baseUrl: 'https://llmtr.com/v1',
    envKey: 'LLMTR_API_KEY',
    defaultModel: 'qwen/qwen3.8-27b-free',
    capabilities: {
      supportsKeyless: false,
      supportsModelsEndpoint: true,
      supportsReasoning: false,
      requiresClaudeCodeIdentity: false,
      modelDiscoveryMode: 'models',
    },
  },
  worldrouter: {
    id: 'worldrouter',
    name: 'WorldRouter',
    builtin: true,
    wire: 'openai-chat',
    baseUrl: 'https://inference-api.worldrouter.ai/v1',
    envKey: 'WORLDROUTER_API_KEY',
    defaultModel: 'claude-sonnet-5-5',
    capabilities: {
      supportsKeyless: false,
      supportsModelsEndpoint: true,
      supportsReasoning: false,
      requiresClaudeCodeIdentity: false,
      modelDiscoveryMode: 'models',
    },
  },
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter',
    builtin: true,
    wire: 'openai-chat',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'anthropic/claude-sonnet-4.6',
    capabilities: {
      supportsKeyless: false,
      supportsModelsEndpoint: true,
      supportsReasoning: false,
      requiresClaudeCodeIdentity: false,
      modelDiscoveryMode: 'models',
    },
  },
  ollama: {
    id: 'ollama',
    name: 'Ollama (local)',
    builtin: true,
    wire: 'openai-chat',
    baseUrl: OLLAMA_DEFAULT_BASE_URL,
    defaultModel: OLLAMA_DEFAULT_MODEL,
    requiresApiKey: false,
    capabilities: {
      supportsKeyless: true,
      supportsModelsEndpoint: true,
      supportsReasoning: false,
      requiresClaudeCodeIdentity: false,
      modelDiscoveryMode: 'models',
    },
  },
} as const;

// ── ConfigSchema v3 — canonical on-disk shape ────────────────────────────────

/**
 * Canonical v3 config shape written to disk. All `writeConfig` calls emit
 * exactly this shape. Reads accept v1/v2 as well (see `parseConfigFlexible`),
 * migrating transparently.
 *
 * The `Config` TypeScript type additionally exposes legacy `provider` /
 * `modelPrimary` / `baseUrls` accessors as read-only derived views — existing
 * consumers keep working without rewrites. These derived fields are NOT
 * persisted. Writers must use v3 fields only.
 */
const ConfigV3ObjectSchema = z
  .object({
    version: z.literal(3),
    // `activeProvider` / `activeModel` are ALLOWED to be empty: that's the
    // legal "no active provider" state the app lands in once the last
    // provider is deleted. Consumers (`toState`, `resolveActiveCredentials`,
    // Settings UI) already branch on hasKey/undefined-entry for this case.
    // The previous `.min(1)` invariant made the empty state unrepresentable
    // on disk — writing it succeeded but the next boot rejected the file,
    // hanging the main process before the window could open.
    activeProvider: z.string(),
    activeModel: z.string(),
    secrets: z.record(z.string(), SecretRef).default({}),
    providers: z.record(z.string(), ProviderEntrySchema).default({}),
    imageGeneration: ImageGenerationSettingsSchema.optional(),
    webSearch: z
      .object({
        enabled: z.boolean().default(false),
        maxCalls: z.number().int().min(1).max(50).default(12),
        timeoutMs: z.number().int().min(1000).max(60000).default(15000),
        maxChars: z.number().int().min(1000).max(12000).default(10000),
        /**
         * Which backend to use. Optional and default-free on purpose: an
         * absent value must round-trip as absent so configs written before
         * routing existed keep parsing to their exact old shape. Routing
         * treats absent-on-existing-webSearch as `tavily`.
         */
        backend: WebSearchBackendSchema.optional(),
        /** Opt-in to provider-native web search tools. Absent means off. */
        nativeEnabled: z.boolean().optional(),
        /** Per-turn cap on native tool requests; absent means caller default. */
        maxNativeRequests: z.number().int().min(1).max(50).optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine((config, ctx) => {
    const hasActiveProvider = config.activeProvider.length > 0;
    const hasActiveModel = config.activeModel.length > 0;
    if (!hasActiveProvider && hasActiveModel) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['activeModel'],
        message: 'activeModel must be empty when activeProvider is empty',
      });
    }
    if (hasActiveProvider && !hasActiveModel) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['activeModel'],
        message: 'activeModel must be non-empty when activeProvider is set',
      });
    }
    if (hasActiveProvider && config.providers[config.activeProvider] === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['activeProvider'],
        message: `activeProvider "${config.activeProvider}" has no provider entry`,
      });
    }
  });

export const ConfigV3Schema = z.preprocess((raw) => {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return raw;
  if (!Object.prototype.hasOwnProperty.call(raw, 'designSystem')) return raw;
  const { designSystem: _legacyDesignSystem, ...rest } = raw as Record<string, unknown>;
  return rest;
}, ConfigV3ObjectSchema);
export type ConfigV3 = z.infer<typeof ConfigV3Schema>;

/**
 * Runtime config view — v3 on disk, plus derived legacy accessors for
 * backward compat with v0.1 consumer code. Only the v3 fields are written.
 */
export interface Config extends ConfigV3 {
  /** @deprecated Use `activeProvider`. Derived from v3 state. */
  readonly provider: string;
  /** @deprecated Use `activeModel`. Derived from v3 state. */
  readonly modelPrimary: string;
  /** @deprecated Use `providers[id].baseUrl`. Derived from v3 state. */
  readonly baseUrls: Record<string, BaseUrlRef | undefined>;
}

export const ConfigSchema = ConfigV3Schema;

const LegacyConfigSchema = z.object({
  version: z.union([z.literal(1), z.literal(2)]).optional(),
  provider: ProviderIdEnum,
  modelPrimary: z.string(),
  modelFast: z.string().optional(),
  secrets: z.partialRecord(ProviderIdEnum, SecretRef).default({}),
  baseUrls: z.partialRecord(ProviderIdEnum, BaseUrlRef).default({}),
});
type LegacyConfig = z.infer<typeof LegacyConfigSchema>;

function cloneBuiltin(id: SupportedOnboardingProvider): ProviderEntry {
  return { ...BUILTIN_PROVIDERS[id] };
}

type LegacyProviderId = z.infer<typeof ProviderIdEnum>;
type LegacyNonShortlistProviderId = Exclude<LegacyProviderId, SupportedOnboardingProvider>;

interface LegacyMigrationTemplate {
  name: string;
  wire: WireApi;
  baseUrl: string;
  defaultModel: string;
  envKey?: string;
}

/**
 * Migration defaults for legacy v1/v2 providers that are no longer part of the
 * v3 onboarding shortlist. Keeps upgraded configs schema-valid and editable in
 * Settings instead of failing boot with CONFIG_SCHEMA_INVALID.
 */
const LEGACY_NON_SHORTLIST_PROVIDERS: Record<
  LegacyNonShortlistProviderId,
  LegacyMigrationTemplate
> = {
  google: {
    name: 'Google',
    wire: 'openai-chat',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
    envKey: 'GEMINI_API_KEY',
  },
  groq: {
    name: 'Groq',
    wire: 'openai-chat',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    envKey: 'GROQ_API_KEY',
  },
  cerebras: {
    name: 'Cerebras',
    wire: 'openai-chat',
    baseUrl: 'https://api.cerebras.ai/v1',
    defaultModel: 'llama-3.3-70b',
    envKey: 'CEREBRAS_API_KEY',
  },
  xai: {
    name: 'xAI',
    wire: 'openai-chat',
    baseUrl: 'https://api.x.ai/v1',
    defaultModel: 'grok-2',
    envKey: 'XAI_API_KEY',
  },
  mistral: {
    name: 'Mistral',
    wire: 'openai-chat',
    baseUrl: 'https://api.mistral.ai/v1',
    defaultModel: 'mistral-large-latest',
    envKey: 'MISTRAL_API_KEY',
  },
  'amazon-bedrock': {
    name: 'Amazon Bedrock',
    wire: 'openai-chat',
    baseUrl: 'https://bedrock-runtime.us-east-1.amazonaws.com',
    defaultModel: 'anthropic.claude-3-5-sonnet-20241022-v2:0',
  },
  'azure-openai-responses': {
    name: 'Azure OpenAI',
    wire: 'openai-responses',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o',
  },
  'vercel-ai-gateway': {
    name: 'Vercel AI Gateway',
    wire: 'openai-chat',
    baseUrl: 'https://gateway.ai.vercel.app/v1',
    defaultModel: 'openai/gpt-4o',
    envKey: 'AI_GATEWAY_API_KEY',
  },
};

function isLegacyNonShortlistProvider(id: string): id is LegacyNonShortlistProviderId {
  return Object.prototype.hasOwnProperty.call(LEGACY_NON_SHORTLIST_PROVIDERS, id);
}

/**
 * Pure: migrate a validated v1/v2 config to v3. Seeds the onboarding builtin
 * providers, materializes any referenced non-shortlist legacy providers as
 * editable custom entries, and overlays stored baseUrls and secrets.
 */
export function migrateLegacyToV3(legacy: LegacyConfig): ConfigV3 {
  const providers: Record<string, ProviderEntry> = {};
  for (const key of SUPPORTED_ONBOARDING_PROVIDERS) {
    providers[key] = cloneBuiltin(key);
  }
  const referencedLegacyIds = new Set<string>([
    legacy.provider,
    ...Object.keys(legacy.baseUrls ?? {}),
    ...Object.keys(legacy.secrets ?? {}),
  ]);
  for (const id of referencedLegacyIds) {
    if (providers[id] !== undefined || !isLegacyNonShortlistProvider(id)) continue;
    const template = LEGACY_NON_SHORTLIST_PROVIDERS[id];
    const customBaseUrl = legacy.baseUrls?.[id]?.baseUrl;
    const defaultModel =
      id === legacy.provider && legacy.modelPrimary.trim().length > 0
        ? legacy.modelPrimary
        : template.defaultModel;
    providers[id] = {
      id,
      name: template.name,
      builtin: false,
      wire: template.wire,
      baseUrl: customBaseUrl ?? template.baseUrl,
      defaultModel,
      ...(template.envKey !== undefined ? { envKey: template.envKey } : {}),
    };
  }
  for (const [id, ref] of Object.entries(legacy.baseUrls ?? {})) {
    if (ref === undefined) continue;
    const existing = providers[id];
    if (existing !== undefined) {
      providers[id] = { ...existing, baseUrl: ref.baseUrl };
    }
  }
  const secrets: Record<string, SecretRef> = {};
  for (const [id, ref] of Object.entries(legacy.secrets ?? {})) {
    if (ref !== undefined) secrets[id] = ref;
  }
  const out: ConfigV3 = {
    version: 3,
    activeProvider: legacy.provider,
    activeModel: legacy.modelPrimary,
    secrets,
    providers,
  };
  return out;
}

/**
 * Single entry point for parsing raw config objects. Detects version and
 * either returns a v3 `Config` directly or runs the legacy migrator first.
 * Always returns the full `Config` runtime view with derived legacy fields.
 */
export function parseConfigFlexible(raw: unknown): Config {
  const v3 = parseV3OrMigrate(raw);
  return hydrateConfig(v3);
}

function parseV3OrMigrate(raw: unknown): ConfigV3 {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return ConfigV3Schema.parse(raw);
  }
  const r = raw as Record<string, unknown>;
  if (r['version'] === 3) {
    return ConfigV3Schema.parse(raw);
  }
  const legacy = LegacyConfigSchema.parse(raw);
  return ConfigV3Schema.parse(migrateLegacyToV3(legacy));
}

/**
 * Attach derived legacy accessors to a bare v3 config. Idempotent.
 */
export function hydrateConfig(v3: ConfigV3): Config {
  const baseUrls: Record<string, BaseUrlRef | undefined> = {};
  for (const [id, entry] of Object.entries(v3.providers)) {
    if (entry !== undefined) baseUrls[id] = { baseUrl: entry.baseUrl };
  }
  return {
    ...v3,
    provider: v3.activeProvider,
    modelPrimary: v3.activeModel,
    baseUrls,
  };
}

/**
 * Strip derived fields before writing to disk. Always returns a pure v3 shape.
 */
export function toPersistedV3(cfg: Config | ConfigV3): ConfigV3 {
  return {
    version: 3,
    activeProvider: cfg.activeProvider,
    activeModel: cfg.activeModel,
    secrets: cfg.secrets,
    ...(cfg.webSearch !== undefined ? { webSearch: cfg.webSearch } : {}),
    providers: cfg.providers,
    ...(cfg.imageGeneration !== undefined ? { imageGeneration: cfg.imageGeneration } : {}),
  };
}

// ── OnboardingState ──────────────────────────────────────────────────────────

export interface OnboardingState {
  hasKey: boolean;
  provider: string | null;
  modelPrimary: string | null;
  baseUrl: string | null;
}

export interface ProviderShortlist {
  provider: SupportedOnboardingProvider;
  label: string;
  keyHelpUrl: string;
  primary: string[];
  defaultPrimary: string;
}

export const PROVIDER_SHORTLIST: Record<SupportedOnboardingProvider, ProviderShortlist> = {
  anthropic: {
    provider: 'anthropic',
    label: 'Anthropic Claude',
    keyHelpUrl: 'https://console.anthropic.com/settings/keys',
    primary: ['claude-sonnet-4-6', 'claude-opus-4-1'],
    defaultPrimary: 'claude-sonnet-4-6',
  },
  openai: {
    provider: 'openai',
    label: 'OpenAI',
    keyHelpUrl: 'https://platform.openai.com/api-keys',
    primary: ['gpt-4o', 'gpt-4.1'],
    defaultPrimary: 'gpt-4o',
  },
  atlascloud: {
    provider: 'atlascloud',
    label: 'Atlas Cloud',
    keyHelpUrl: 'https://atlascloud.ai/',
    primary: ['qwen/qwen3.5-flash', 'deepseek-ai/deepseek-v4-pro'],
    defaultPrimary: 'qwen/qwen3.5-flash',
  },
  llmtr: {
    provider: 'llmtr',
    label: 'LLMTR',
    keyHelpUrl: 'https://llmtr.com/docs/en/api-keys/',
    primary: ['qwen/qwen3.8-27b-free', 'llmtr/qwen3-8-27b'],
    defaultPrimary: 'qwen/qwen3.8-27b-free',
  },
  worldrouter: {
    provider: 'worldrouter',
    label: 'WorldRouter',
    keyHelpUrl: 'https://www.worldrouter.ai/dashboard/api-keys',
    primary: ['claude-sonnet-5-5', 'gemini-4-neon'],
    defaultPrimary: 'claude-sonnet-5-5',
  },
  openrouter: {
    provider: 'openrouter',
    label: 'OpenRouter',
    keyHelpUrl: 'https://openrouter.ai/keys',
    primary: ['anthropic/claude-sonnet-4.6', 'openai/gpt-4o'],
    defaultPrimary: 'anthropic/claude-sonnet-4.6',
  },
  ollama: {
    provider: 'ollama',
    label: 'Ollama (local)',
    keyHelpUrl: 'https://ollama.com/download',
    primary: [OLLAMA_DEFAULT_MODEL, 'llama3.1', 'qwen2.5'],
    defaultPrimary: OLLAMA_DEFAULT_MODEL,
  },
};

export function isSupportedOnboardingProvider(p: string): p is SupportedOnboardingProvider {
  return (SUPPORTED_ONBOARDING_PROVIDERS as readonly string[]).includes(p);
}

/**
 * Auto-detect a sensible wire from a base URL. Used by the Custom provider
 * form to preselect the radio — user can always override.
 */
export function detectWireFromBaseUrl(baseUrl: string): WireApi {
  const lower = baseUrl.toLowerCase();
  if (lower.includes('anthropic')) return 'anthropic';
  let host = '';
  try {
    host = new URL(baseUrl).hostname.toLowerCase();
  } catch {
    host = '';
  }
  const isAzureOpenAiHost = host === 'openai.azure.com' || host.endsWith('.openai.azure.com');
  if (isAzureOpenAiHost || lower.includes('/responses')) {
    return 'openai-responses';
  }
  return 'openai-chat';
}
