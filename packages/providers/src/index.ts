/**
 * Wrappers around @earendil-works/pi-ai that fill capability gaps documented
 * in docs/research/05-pi-ai-boundary.md. App code MUST go through this
 * package - never import a provider SDK directly.
 *
 * Tier 1 implementations: minimum viable. Tier 2 features tracked separately.
 */

import type { OpenAICompletionsCompat } from '@earendil-works/pi-ai';
import {
  type ChatMessage,
  CodesignError,
  canonicalBaseUrl,
  clampToThinkingLevelMap,
  ERROR_CODES,
  type ModelRef,
  REASONING_LEVELS,
  type ReasoningLevel as SharedReasoningLevel,
  type ThinkingLevelMap,
  type WireApi,
} from '@open-codesign/shared';
import {
  claudeCodeIdentityHeaders,
  looksLikeClaudeOAuthToken,
  shouldForceClaudeCodeIdentity,
} from './claude-code-compat';
import { normalizeGeminiModelId } from './gemini-compat';

/** Subset of pi-ai's `ThinkingLevel` we expose. Maps directly to its `reasoning`
 * field, which Anthropic adapters translate to extended-thinking effort/budget
 * (and OpenAI/Gemini adapters translate to their respective reasoning knobs).
 *
 * `off` is an Open CoDesign config/UI override and is intentionally omitted
 * before calling pi-ai. */
export type ReasoningLevel = SharedReasoningLevel;
export { clampToThinkingLevelMap } from '@open-codesign/shared';

type PiReasoningLevel = Exclude<ReasoningLevel, 'off'>;

export interface GenerateOptions {
  apiKey: string;
  baseUrl?: string;
  signal?: AbortSignal;
  /** Hard cap on output tokens. When omitted, pi-ai uses roughly 1/3 of
   *  the model's context window. */
  maxTokens?: number;
  /** When set, asks the provider to "think before answering". On Anthropic
   *  Claude 4.x models this enables extended thinking; on OpenAI/Gemini it
   *  maps to their reasoning effort. Older/non-reasoning models ignore it. */
  reasoning?: ReasoningLevel;
  /** Whitelist of supported thinking levels and their endpoint wire values. */
  thinkingLevelMap?: ThinkingLevelMap;
  /** v3 wire override — when set, a synthetic PiModel is constructed so
   *  custom endpoints (DeepSeek, Ollama, LiteLLM, Azure, …) route through
   *  the correct pi-ai adapter even if the provider id isn't in pi-ai's
   *  registry. */
  wire?: WireApi;
  /** Extra HTTP headers (merged last). Supports Codex-style static headers
   *  for gateways that require custom auth keys. */
  httpHeaders?: Record<string, string>;
  userImages?: Array<{ data: string; mimeType: string }>;
  /**
   * Allow OpenAI-compatible keyless gateways. The upstream SDK still requires
   * a non-empty apiKey string to instantiate its client, so this uses a local
   * placeholder while auth is supplied by `httpHeaders` or by the gateway.
   */
  allowKeyless?: boolean;
  /** Per-HTTP-request timeout forwarded to pi-ai; SDKs default to 10 minutes. */
  timeoutMs?: number;
  /** Retry budget for explicit bounded checks; normal calls keep pi defaults. */
  maxRetries?: number;
}

export interface GenerateResult {
  content: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

/** A length stop is not a successful completion. Keep usage, never partial
 * content, so bounded callers can retry without under-reporting token cost. */
export class CompletionLengthError extends CodesignError {
  constructor(public readonly usage: Omit<GenerateResult, 'content'>) {
    super(
      'Provider stopped before completion because the response hit the token limit',
      ERROR_CODES.PROVIDER_ERROR,
    );
    this.name = 'CompletionLengthError';
  }
}

interface PiTextContent {
  type: 'text';
  text: string;
}

interface PiImageContent {
  type: 'image';
  data: string;
  mimeType: string;
}

interface PiUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  totalTokens: number;
  cost: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    total: number;
  };
}

interface PiUserMessage {
  role: 'user';
  content: string | (PiTextContent | PiImageContent)[];
  timestamp: number;
}

interface PiAssistantMessage {
  role: 'assistant';
  content: Array<{ type: string; text?: string }>;
  api: string;
  provider: string;
  model: string;
  usage: PiUsage;
  stopReason: 'stop' | 'length' | 'toolUse' | 'error' | 'aborted';
  errorMessage?: string;
  timestamp: number;
}

interface PiContext {
  systemPrompt?: string;
  messages: Array<PiUserMessage | PiAssistantMessage>;
}

export type OpenAIChatCompat = OpenAICompletionsCompat;

interface PiModel {
  id: string;
  api: string;
  provider: string;
  name?: string;
  baseUrl?: string;
  reasoning?: boolean;
  thinkingLevelMap?: Partial<Record<SharedReasoningLevel, string | null>>;
  compat?: OpenAIChatCompat;
  input?: string[];
  cost?: { input: number; output: number; cacheRead: number; cacheWrite: number };
  contextWindow?: number;
  maxTokens?: number;
}

/**
 * OpenRouter is a pass-through gateway whose catalog grows faster than pi-ai's
 * generated registry. When a model id is unknown to pi-ai, we synthesize a
 * Model object so the request can still go through. Defaults match pi-ai's
 * shape for OpenRouter entries (verified against 0.67.68).
 *
 * Notes:
 *  - reasoning: true lets upstream try reasoning; the retry layer self-heals
 *    on 400 "not supported" responses.
 *  - contextWindow / maxTokens are best-effort; pi-ai uses them for budgeting,
 *    not validation.
 *  - cost zeroed because we don't know it; only display is affected.
 */
function synthesizeOpenRouterModel(modelId: string): PiModel {
  return {
    id: modelId,
    name: modelId,
    api: 'openai-completions',
    provider: 'openrouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    reasoning: true,
    input: ['text'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 131072,
    maxTokens: 131072,
  };
}

const EMPTY_USAGE: PiUsage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    total: 0,
  },
};

const MAX_TOTAL_CODEX_IMAGE_BYTES = 4_000_000;

/**
 * `reasoning: true` on a synthesized PiModel makes pi-ai's openai-responses /
 * openai-chat adapters write the system prompt with role `'developer'`
 * instead of `'system'`. That's OpenAI-Responses-only; every OpenAI-compat
 * gateway out there (DashScope/Qwen, DeepSeek, GLM/BigModel, Moonshot, …)
 * rejects `developer` with HTTP 400. So only claim reasoning when we
 * actually know the target accepts it. (#183)
 */
function isOpenAIOfficial(baseUrl: string | undefined): boolean {
  if (!baseUrl) return false;
  return /^https:\/\/api\.openai\.com(\/|$)/.test(baseUrl);
}

function isReasoningModelId(modelId: string): boolean {
  return /^(o[134]|gpt-[56])/i.test(modelId);
}

export function requiredReasoningDefault(modelId: string): PiReasoningLevel | undefined {
  // Astra rejects pi-ai's implicit "none", including on custom Responses gateways.
  return /^(?:openai\/)?gpt-6-astra$/i.test(modelId) ? 'low' : undefined;
}

/**
 * Some vendors use OpenAI-compatible chat endpoints but reject the
 * reasoning/developer-role path. Check these before the broad reasoning
 * allowlist below so namespaced catalog IDs do not accidentally opt in.
 */
const OPENAI_CHAT_NON_REASONING_MODEL_PATTERN = new RegExp(
  ['(^|/)kimi[-/]', '(^|/)moonshot[-/]', '(^|/)minimax[-/]'].join('|'),
  'i',
);

function isKnownOpenAIChatNonReasoningModelId(modelId: string): boolean {
  return OPENAI_CHAT_NON_REASONING_MODEL_PATTERN.test(modelId);
}

const DEEPSEEK_REASONING_MODEL_PATTERN_SOURCE =
  '(?:^|/)deepseek-(?:r[1-9]\\d*|reasoner|(?:chat-)?v3\\.[1-9]\\d*|v4)(?:[.:_-][^/]*)?$';

const DEEPSEEK_V4_MODEL_ID_PATTERN = /(?:^|\/)deepseek-v4(?:[.:_-][^/]*)?$/i;

const DEEPSEEK_REASONING_MODEL_ID_PATTERN = new RegExp(
  DEEPSEEK_REASONING_MODEL_PATTERN_SOURCE,
  'i',
);

/**
 * Matches DeepSeek reasoning-capable model IDs (e.g. `deepseek-r1`,
 * `deepseek-r1:32b`, `deepseek/deepseek-r1:free`, `deepseek-reasoner`,
 * `deepseek-v3.1`, `deepseek-chat-v3.1`, `deepseek-v3.2`,
 * `deepseek-v4.1-flash`, `deepseek-ai/deepseek-v4-pro`) while excluding
 * non-reasoning base models (`deepseek-chat`, `deepseek-v3`,
 * `deepseek-v3-0324`, `deepseek-v3.0`, `deepseek-coder`) and org prefixes
 * (e.g. `deepseek-v4-mirror/llama-3`).
 */
export function isDeepSeekReasoningModelId(modelId: string): boolean {
  return DEEPSEEK_REASONING_MODEL_ID_PATTERN.test(modelId.trim());
}

/**
 * Matches reasoning-capable model IDs commonly proxied through OpenAI-compatible
 * gateways (OpenRouter, univibe, sub2api, OpenCode Go, etc).
 */
const REASONING_MODEL_ID_PATTERN = new RegExp(
  [
    ':thinking$',
    '(^|/)claude-(?:opus|sonnet)-4',
    '^(?:openai/)?(?:o1|o3|o4|gpt-[56])(?:[-.].*)?$',
    DEEPSEEK_REASONING_MODEL_PATTERN_SOURCE,
    '^qwen/qwq',
  ].join('|'),
  'i',
);

export function inferReasoning(
  wire: GenerateOptions['wire'],
  modelId: string,
  baseUrl: string | undefined,
): boolean {
  const trimmedModelId = modelId.trim();
  switch (wire) {
    case 'anthropic':
      return true;
    case 'openai-responses':
    case 'openai-codex-responses':
      return true;
    case 'openai-chat':
      if (isKnownOpenAIChatNonReasoningModelId(trimmedModelId)) {
        return false;
      }
      // For official OpenAI, check both base URL and model ID pattern
      if (isOpenAIOfficial(baseUrl)) {
        return isReasoningModelId(trimmedModelId);
      }
      // For third-party OpenAI-compatible gateways, heuristically match
      // common reasoning model IDs — many gateways still require the
      // reasoning flag to get extended thinking output.
      return REASONING_MODEL_ID_PATTERN.test(trimmedModelId);
    default:
      return false;
  }
}

/**
 * Expand a whitelist `ProviderEntry.thinkingLevelMap` into the full map pi-ai
 * reads. Unlisted levels become `null` (explicitly unsupported) because the
 * TOML config cannot spell `null` itself; pi-ai then hides them from
 * `getSupportedThinkingLevels()` and clamps requests onto a supported level
 * instead of sending an effort value the endpoint rejects.
 */
export function expandThinkingLevelMap(
  map: ThinkingLevelMap,
): Record<SharedReasoningLevel, string | null> {
  const expanded: Record<SharedReasoningLevel, string | null> = {
    off: null,
    minimal: null,
    low: null,
    medium: null,
    high: null,
    xhigh: null,
  };
  for (const level of REASONING_LEVELS) {
    const wireValue = map[level];
    if (wireValue !== undefined) expanded[level] = wireValue;
  }
  return expanded;
}

const DEEPINFRA_OPENAI_CHAT_COMPAT: OpenAIChatCompat = {
  supportsDeveloperRole: false,
  supportsReasoningEffort: false,
  supportsStore: false,
  supportsStrictMode: false,
  maxTokensField: 'max_tokens',
};

const DEEPSEEK_V4_OPENAI_CHAT_COMPAT: OpenAIChatCompat = {
  supportsDeveloperRole: false,
  supportsStore: false,
  supportsReasoningEffort: true,
  maxTokensField: 'max_tokens',
  requiresReasoningContentOnAssistantMessages: true,
  thinkingFormat: 'deepseek',
};

const DEEPSEEK_LEGACY_REASONING_OPENAI_CHAT_COMPAT: OpenAIChatCompat = {
  supportsDeveloperRole: false,
  supportsStore: false,
  supportsReasoningEffort: false,
  maxTokensField: 'max_tokens',
  requiresReasoningContentOnAssistantMessages: true,
  thinkingFormat: 'deepseek',
};

const OPENCODE_ZEN_DEEPSEEK_COMPAT: OpenAIChatCompat = {
  supportsDeveloperRole: false,
  supportsStore: false,
  maxTokensField: 'max_tokens',
  requiresReasoningContentOnAssistantMessages: true,
  supportsLongCacheRetention: false,
};

function supportsOpenAIDeveloperRoleHost(host: string): boolean {
  return host === 'api.openai.com' || host.endsWith('.openai.com') || host === 'openrouter.ai';
}

function isDeepSeekOfficialHost(host: string): boolean {
  return host === 'deepseek.com' || host.endsWith('.deepseek.com');
}

function isOpenCodeHost(host: string): boolean {
  return host === 'opencode.ai' || host.endsWith('.opencode.ai');
}

function isOpenCodeGoPath(pathname: string): boolean {
  return /\/go(?:\/|$)/i.test(pathname);
}

/**
 * pi-ai only rewrites streamed `delta.reasoning` signatures to
 * `reasoning_content` when `model.provider === "opencode-go"`. Custom provider
 * IDs targeting OpenCode Go (`custom-*`) replay assistant turns with
 * `{ reasoning: "<CoT>", reasoning_content: "" }`. Move non-empty `reasoning`
 * into `reasoning_content` and drop the stray `reasoning` field without
 * mutating the input payload.
 */
export function normalizeDeepSeekReasoningPayload(payload: unknown): unknown {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return payload;
  const record = payload as Record<string, unknown>;
  const messages = record['messages'];
  if (!Array.isArray(messages)) return payload;
  let changed = false;
  const nextMessages = messages.map((msg) => {
    if (typeof msg !== 'object' || msg === null) return msg;
    const m = msg as Record<string, unknown>;
    if (m['role'] !== 'assistant') return msg;
    const reasoning = m['reasoning'];
    const reasoningContent = m['reasoning_content'];
    if (
      typeof reasoning === 'string' &&
      reasoning.length > 0 &&
      (reasoningContent === undefined || reasoningContent === null || reasoningContent === '')
    ) {
      changed = true;
      const { reasoning: _dropped, ...rest } = m;
      return { ...rest, reasoning_content: reasoning };
    }
    return msg;
  });
  return changed ? { ...record, messages: nextMessages } : payload;
}

/**
 * Select OpenAI-compatible chat wire compatibility overrides for a given
 * `(wire, baseUrl, modelId)`. Only confirmed DeepSeek-wire endpoints
 * (`deepseek.com` and OpenCode Go `/go` paths) receive `thinkingFormat: 'deepseek'`;
 * OpenCode Zen (`/zen/v1`) preserves its catalog-aligned profile, and third-party
 * gateways (Together, SiliconFlow, NVIDIA NIM, Cloudflare, OpenRouter, Ollama,
 * vLLM) are never clobbered with DeepSeek wire parameters.
 */
export function openAIChatCompatForModel(
  wire: GenerateOptions['wire'],
  baseUrl: string | undefined,
  modelId: string,
): OpenAIChatCompat | undefined {
  if (wire !== 'openai-chat' || baseUrl === undefined) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    return { supportsDeveloperRole: false };
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'api.deepinfra.com' || host.endsWith('.deepinfra.com')) {
    return { ...DEEPINFRA_OPENAI_CHAT_COMPAT };
  }
  if (isDeepSeekReasoningModelId(modelId)) {
    if (
      isDeepSeekOfficialHost(host) ||
      (isOpenCodeHost(host) && isOpenCodeGoPath(parsed.pathname))
    ) {
      return DEEPSEEK_V4_MODEL_ID_PATTERN.test(modelId.trim())
        ? { ...DEEPSEEK_V4_OPENAI_CHAT_COMPAT }
        : { ...DEEPSEEK_LEGACY_REASONING_OPENAI_CHAT_COMPAT };
    }
    if (isOpenCodeHost(host)) {
      return { ...OPENCODE_ZEN_DEEPSEEK_COMPAT };
    }
  }
  if (!supportsOpenAIDeveloperRoleHost(host)) {
    return { supportsDeveloperRole: false };
  }
  return undefined;
}

/**
 * Synthesize a PiModel for a wire + custom baseUrl so custom provider ids
 * (DeepSeek, Ollama, LiteLLM, Azure, …) route to the correct pi-ai adapter
 * without being in pi-ai's model registry.
 */
function synthesizeWireModel(
  provider: string,
  modelId: string,
  wire: GenerateOptions['wire'],
  baseUrl: string | undefined,
  thinkingLevelMap?: ThinkingLevelMap,
): PiModel {
  const supportsImageInput =
    wire === 'anthropic' ||
    wire === 'openai-chat' ||
    wire === 'openai-responses' ||
    wire === 'openai-codex-responses';
  const api =
    wire === 'anthropic'
      ? 'anthropic-messages'
      : wire === 'openai-responses'
        ? 'openai-responses'
        : wire === 'openai-codex-responses'
          ? 'openai-codex-responses'
          : 'openai-completions';
  const base: PiModel = {
    id: modelId,
    name: modelId,
    api,
    provider,
    reasoning: inferReasoning(wire, modelId, baseUrl),
    input: supportsImageInput ? ['text', 'image'] : ['text'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 131072,
    maxTokens: 131072,
  };
  if (baseUrl !== undefined) base.baseUrl = baseUrl;
  const compat = openAIChatCompatForModel(wire, baseUrl, modelId);
  if (compat !== undefined) base.compat = compat;
  // A configured map is an explicit declaration that the endpoint reasons and
  // which levels it accepts, so it takes precedence over the id heuristic.
  if (thinkingLevelMap !== undefined) {
    base.reasoning = true;
    base.thinkingLevelMap = expandThinkingLevelMap(thinkingLevelMap);
  }
  return base;
}

/**
 * Single non-streaming completion. Tier 1: thin shim, no caching, no retry.
 * Tier 2 will swap to pi-ai's streaming API and emit ArtifactEvents directly.
 *
 * Lazy-imports pi-ai so the bundle is not loaded at app startup.
 */
export async function complete(
  model: ModelRef,
  messages: ChatMessage[],
  opts: GenerateOptions,
): Promise<GenerateResult> {
  const trimmedApiKey = opts.apiKey.trim();
  if (trimmedApiKey.length === 0 && opts.allowKeyless !== true) {
    throw new CodesignError('Missing API key', ERROR_CODES.PROVIDER_AUTH_MISSING);
  }
  const apiKey = trimmedApiKey.length > 0 ? trimmedApiKey : 'open-codesign-keyless';
  const baseUrl =
    opts.baseUrl !== undefined && opts.wire !== undefined
      ? canonicalBaseUrl(opts.baseUrl, opts.wire)
      : opts.baseUrl;

  // Gemini's OpenAI-compat endpoint rejects the `models/` prefix that its own
  // /models listing returns (issue #175). Normalize on the wire only; Settings
  // keeps the prefixed form so provider/model UX stays in sync with /models.
  const effectiveModelId = normalizeGeminiModelId(model.modelId, baseUrl);

  const pi = (await import('@earendil-works/pi-ai')) as unknown as {
    getModel: (provider: string, modelId: string) => PiModel | undefined;
    completeSimple: (
      model: PiModel,
      context: PiContext,
      opts: {
        apiKey: string;
        baseUrl?: string;
        signal?: AbortSignal;
        maxTokens?: number;
        reasoning?: PiReasoningLevel;
        headers?: Record<string, string>;
        onPayload?: (payload: unknown) => unknown;
        timeoutMs?: number;
        maxRetries?: number;
      },
    ) => Promise<PiAssistantMessage>;
  };

  let piModel = pi.getModel(model.provider, effectiveModelId);
  if (!piModel) {
    if (opts.wire !== undefined) {
      piModel = synthesizeWireModel(
        model.provider,
        effectiveModelId,
        opts.wire,
        baseUrl,
        opts.thinkingLevelMap,
      );
    } else if (model.provider === 'openrouter') {
      piModel = synthesizeOpenRouterModel(effectiveModelId);
    } else {
      throw new CodesignError(
        `Unknown model ${model.provider}:${model.modelId}`,
        ERROR_CODES.PROVIDER_MODEL_UNKNOWN,
      );
    }
  }

  // A catalog hit supplies capabilities, not permission to override the
  // configured transport. SDK adapters read model.api/baseUrl, not piOpts.
  if (opts.wire !== undefined) {
    const routed = synthesizeWireModel(
      model.provider,
      effectiveModelId,
      opts.wire,
      baseUrl ?? piModel.baseUrl,
      opts.thinkingLevelMap,
    );
    const { compat: _catalogCompat, ...catalog } = piModel;
    piModel = {
      ...catalog,
      api: routed.api,
      ...(routed.baseUrl !== undefined ? { baseUrl: routed.baseUrl } : {}),
      ...(routed.reasoning !== undefined ? { reasoning: routed.reasoning } : {}),
      ...(routed.thinkingLevelMap !== undefined
        ? { thinkingLevelMap: routed.thinkingLevelMap }
        : {}),
    };
    if (routed.compat !== undefined) piModel.compat = routed.compat;
  } else if (baseUrl !== undefined || opts.thinkingLevelMap !== undefined) {
    piModel = {
      ...piModel,
      ...(baseUrl !== undefined ? { baseUrl } : {}),
      ...(opts.thinkingLevelMap !== undefined
        ? {
            reasoning: true,
            thinkingLevelMap: expandThinkingLevelMap(opts.thinkingLevelMap),
          }
        : {}),
    };
  }

  const piContext = toPiContext(messages, piModel, opts);

  const piOpts: {
    apiKey: string;
    baseUrl?: string;
    signal?: AbortSignal;
    maxTokens?: number;
    reasoning?: PiReasoningLevel;
    headers?: Record<string, string>;
    onPayload?: (payload: unknown) => unknown;
    timeoutMs?: number;
    maxRetries?: number;
  } = {
    apiKey,
  };
  if (baseUrl !== undefined) piOpts.baseUrl = baseUrl;
  if (opts.signal !== undefined) piOpts.signal = opts.signal;
  if (opts.maxTokens !== undefined) piOpts.maxTokens = opts.maxTokens;
  if (opts.timeoutMs !== undefined) piOpts.timeoutMs = opts.timeoutMs;
  if (opts.maxRetries !== undefined) piOpts.maxRetries = opts.maxRetries;
  const requestedReasoning = opts.reasoning ?? requiredReasoningDefault(effectiveModelId);
  const reasoning =
    requestedReasoning === undefined
      ? undefined
      : clampToThinkingLevelMap(requestedReasoning, opts.thinkingLevelMap);
  if (reasoning !== undefined && reasoning !== 'off') piOpts.reasoning = reasoning;
  if (opts.httpHeaders !== undefined) piOpts.headers = { ...opts.httpHeaders };

  // Strict OpenAI-Responses gateways (e.g. sub2api-style routers) 400 when
  // they see BOTH a system/developer item in `input[]` AND no top-level
  // `instructions`. pi-ai's plain `openai-responses` wire injects the former
  // but not the latter, so we mirror the codex wire's strict behavior here:
  // set `instructions` and strip system/developer entries from `input[]`.
  if (piModel.api === 'openai-responses' && piContext.systemPrompt) {
    const systemPrompt = piContext.systemPrompt;
    piOpts.onPayload = (payload) => {
      const params = payload as {
        instructions?: string;
        input?: Array<{ role?: string }>;
      };
      params.instructions = systemPrompt;
      if (Array.isArray(params.input)) {
        params.input = params.input.filter(
          (entry) => entry.role !== 'system' && entry.role !== 'developer',
        );
      }
      return params;
    };
  } else if (
    piModel.api === 'openai-completions' &&
    piModel.compat?.requiresReasoningContentOnAssistantMessages === true
  ) {
    piOpts.onPayload = normalizeDeepSeekReasoningPayload;
  }

  // sub2api / claude2api gateways 403 requests without claude-cli identity
  // headers. pi-ai only injects those on OAuth tokens — paste a
  // sub2api-issued key and you hit the plain API-key branch. Force the
  // identity headers for custom anthropic endpoints so the WAF admits us.
  // User-supplied httpHeaders keep precedence.
  if (shouldForceClaudeCodeIdentity(opts.wire, baseUrl) && !looksLikeClaudeOAuthToken(apiKey)) {
    piOpts.headers = { ...claudeCodeIdentityHeaders(), ...(piOpts.headers ?? {}) };
  }

  validateCodexImageInputs(opts);
  const result = await pi.completeSimple(piModel, piContext, piOpts);

  assertCompleteStop(result);

  const text = result.content
    .filter((c) => c.type === 'text' && typeof c.text === 'string')
    .map((c) => c.text ?? '')
    .join('');

  return {
    content: text,
    inputTokens: result.usage?.input ?? 0,
    outputTokens: result.usage?.output ?? 0,
    costUsd: result.usage?.cost?.total ?? 0,
  };
}

function assertCompleteStop(result: PiAssistantMessage): void {
  if (result.stopReason === 'stop') return;
  if (result.stopReason === 'aborted') {
    throw new CodesignError(
      result.errorMessage ?? 'Generation aborted by provider',
      ERROR_CODES.PROVIDER_ABORTED,
    );
  }
  if (result.stopReason === 'length') {
    throw new CompletionLengthError({
      inputTokens: result.usage?.input ?? 0,
      outputTokens: result.usage?.output ?? 0,
      costUsd: result.usage?.cost?.total ?? 0,
    });
  }
  const message =
    result.stopReason === 'toolUse'
      ? 'Provider returned an unresolved tool call in a non-tool completion'
      : (result.errorMessage ?? 'Provider returned an error');
  throw new CodesignError(message, ERROR_CODES.PROVIDER_ERROR);
}

function validateCodexImageInputs(opts: GenerateOptions): void {
  if (opts.wire !== 'openai-codex-responses' || (opts.userImages?.length ?? 0) === 0) return;
  const totalImageBytes = (opts.userImages ?? []).reduce((sum, image) => {
    // Count trailing = padding to avoid regex ReDoS warning from CodeQL
    // base64: 4 chars -> 3 bytes, each = padding represents 1 byte less
    let len = image.data.length;
    if (len >= 2 && image.data[len - 1] === '=' && image.data[len - 2] === '=') {
      len -= 2;
    } else if (len >= 1 && image.data[len - 1] === '=') {
      len -= 1;
    }
    return sum + Math.floor((len * 3) / 4);
  }, 0);
  if (totalImageBytes > MAX_TOTAL_CODEX_IMAGE_BYTES) {
    throw new CodesignError(
      'Attached images are too large in total for ChatGPT Codex. Reduce image count or image size.',
      ERROR_CODES.ATTACHMENT_TOO_LARGE,
    );
  }
}

function toPiContext(messages: ChatMessage[], model: PiModel, opts: GenerateOptions): PiContext {
  const systemPrompt = messages
    .filter((message) => message.role === 'system')
    .map((message) => message.content.trim())
    .filter((content) => content.length > 0)
    .join('\n\n');
  const userImages = opts.userImages ?? [];

  let lastUserIndex = -1;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]?.role === 'user') {
      lastUserIndex = index;
      break;
    }
  }

  return {
    ...(systemPrompt.length > 0 ? { systemPrompt } : {}),
    messages: messages.flatMap((message, index) => {
      const timestamp = index + 1;

      if (message.role === 'system') {
        return [];
      }

      if (message.role === 'user') {
        if (index === lastUserIndex && userImages.length > 0) {
          return {
            role: 'user',
            content: [
              { type: 'text', text: message.content },
              ...userImages.map((image) => ({
                type: 'image' as const,
                data: image.data,
                mimeType: image.mimeType,
              })),
            ],
            timestamp,
          };
        }
        return {
          role: 'user',
          content: message.content,
          timestamp,
        };
      }

      return {
        role: 'assistant',
        content:
          message.content.trim().length === 0 ? [] : [{ type: 'text', text: message.content }],
        api: model.api,
        provider: model.provider,
        model: model.id,
        usage: EMPTY_USAGE,
        stopReason: 'stop',
        timestamp,
      };
    }),
  };
}

/**
 * Detect API provider from a pasted key prefix. Used by the onboarding flow
 * to spare the user from picking a provider manually.
 */
export function detectProviderFromKey(key: string): ModelRef['provider'] | null {
  const trimmed = key.trim();
  if (trimmed.startsWith('sk-ant-')) return 'anthropic';
  if (trimmed.startsWith('sk-or-')) return 'openrouter';
  if (trimmed.startsWith('apikey-')) return 'atlascloud';
  if (trimmed.startsWith('llmtr-')) return 'llmtr';
  if (trimmed.startsWith('sk-')) return 'openai';
  if (trimmed.startsWith('AIza')) return 'google';
  if (trimmed.startsWith('xai-')) return 'xai';
  if (trimmed.startsWith('gsk_')) return 'groq';
  return null;
}

export {
  claudeCodeIdentityHeaders,
  isOfficialAnthropicBaseUrl,
  looksLikeClaudeOAuthToken,
  shouldForceClaudeCodeIdentity,
  withClaudeCodeIdentity,
} from './claude-code-compat';
export type { NormalizedProviderError, RecoveryCategory } from './errors';
export {
  classifyRecoveryCategory,
  normalizeProviderError,
  recoveryHintFor,
} from './errors';
export { looksLikeGatewayMissingMessagesApi } from './gateway-compat';
export { isGeminiOpenAICompat, normalizeGeminiModelId } from './gemini-compat';
export type {
  GenerateImageOptions,
  GenerateImageResult,
  ImageAspectRatio,
  ImageGenerationProvider,
  ImageOutputFormat,
  ImageQuality,
  ImageSize,
} from './images';
export { defaultImageBaseUrl, defaultImageModel, generateImage } from './images';
export type { NativeSearchOptions, NativeSearchSource, NativeSearchUpdate } from './native-search';
export { createNativeSearchStream } from './native-search';
export type {
  BackoffOptions,
  CompleteWithRetryOptions,
  RetryDecision,
  RetryReason,
} from './retry';
export {
  classifyError,
  completeWithRetry,
  isProviderAbortedTransportError,
  isTransportLevelError,
  sleepWithAbort,
  withBackoff,
} from './retry';

export { filterActive } from './skill-injector';
export type { ValidateResult } from './validate';
export { pingProvider } from './validate';

// Tier 2 surface (not yet implemented):
//   structuredComplete<T>(model, schema, messages, opts): Promise<T>
//   streamArtifacts(model, messages, opts): AsyncIterable<ArtifactEvent>
//   streamWithAlternates(models[], messages, opts)
//   completeWithRetry(model, messages, opts, { maxRetries, baseDelayMs })
//   completeWithPdf(pdfBase64, prompt, opts)
