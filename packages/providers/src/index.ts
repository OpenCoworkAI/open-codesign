/**
 * Wrappers around @earendil-works/pi-ai that fill capability gaps documented
 * in docs/research/05-pi-ai-boundary.md. App code MUST go through this
 * package - never import a provider SDK directly.
 *
 * Tier 1 implementations: minimum viable. Tier 2 features tracked separately.
 */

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
  /**
   * Marks lightweight background/auxiliary calls (memory summarization, title
   * generation). Applies a provider- and transport-aware lightweight reasoning
   * cap so high-effort main-agent settings don't waste thinking tokens on
   * auxiliary tasks.
   */
  auxiliary?: boolean;
}

export interface GenerateResult {
  content: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  /** Effective reasoning level applied to this auxiliary request (`'off'` when omitted/disabled). */
  effectiveReasoning?: ReasoningLevel;
  /** False when the resolved model carries zero/unknown pricing metadata (e.g. synthesized custom endpoints). */
  costKnown?: boolean;
  /** Resolved pi-ai wire API (e.g. `'openai-codex-responses'`), populated for auxiliary requests. */
  api?: string;
}

export interface AuxiliaryReasoningInput {
  modelId: string;
  api: string;
  reasoningSupported: boolean;
  requestedReasoning?: ReasoningLevel | undefined;
  /** Configured provider whitelist (unlisted levels are unsupported). */
  thinkingLevelMap?: ThinkingLevelMap | undefined;
  /** Partial catalog map from pi-ai (only keys mapped to `null` are unsupported; absent keys are supported). */
  catalogThinkingLevelMap?: Partial<Record<ReasoningLevel, string | null>> | undefined;
  compat?: PiModel['compat'] | undefined;
}

export interface AuxiliaryReasoningResolution {
  /** Reasoning level passed to pi-ai (`undefined` omits `piOpts.reasoning`). */
  reasoning: PiReasoningLevel | undefined;
  /** Effective policy level matching the final clamped wire effort (`'off'` when omitted/disabled). */
  effectiveReasoning: ReasoningLevel;
  /** True when active reasoning/thinking effort is requested. */
  reasoningActive: boolean;
  /** Non-empty when the requested auxiliary combination is known to be rejected by the transport. */
  incompatibleReason?: string | undefined;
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

export interface PiModelCompat {
  supportsDeveloperRole?: boolean;
  supportsReasoningEffort?: boolean;
  supportsStore?: boolean;
  supportsStrictMode?: boolean;
  maxTokensField?: 'max_completion_tokens' | 'max_tokens';
  supportsUsageInStreaming?: boolean;
  requiresToolResultName?: boolean;
  requiresAssistantAfterToolResult?: boolean;
  requiresThinkingAsText?: boolean;
  requiresReasoningContentOnAssistantMessages?: boolean;
  thinkingFormat?:
    | 'openai'
    | 'openrouter'
    | 'deepseek'
    | 'together'
    | 'zai'
    | 'qwen'
    | 'chat-template'
    | 'qwen-chat-template'
    | 'string-thinking'
    | 'ant-ling';
  cacheControlFormat?: 'anthropic';
  sendSessionAffinityHeaders?: boolean;
  supportsLongCacheRetention?: boolean;
  sendSessionIdHeader?: boolean;
  supportsEagerToolInputStreaming?: boolean;
  supportsCacheControlOnTools?: boolean;
  supportsTemperature?: boolean;
  forceAdaptiveThinking?: boolean;
  allowEmptySignature?: boolean;
}

interface PiModel {
  id: string;
  api: string;
  provider: string;
  name?: string;
  baseUrl?: string;
  reasoning?: boolean;
  thinkingLevelMap?: Partial<Record<SharedReasoningLevel, string | null>>;
  compat?: PiModelCompat;
  input?: string[];
  cost?: { input: number; output: number; cacheRead: number; cacheWrite: number };
  contextWindow?: number;
  maxTokens?: number;
}

export interface CatalogModelCapabilities {
  compat?: PiModelCompat;
  thinkingLevelMap?: Partial<Record<SharedReasoningLevel, string | null>>;
  reasoning?: boolean;
}

export interface CatalogModelLike {
  api: string;
  provider: string;
  baseUrl?: string;
  reasoning?: boolean;
  thinkingLevelMap?: Partial<Record<SharedReasoningLevel, string | null>>;
  compat?: PiModelCompat;
}

const OFFICIAL_CATALOG_PROVIDER_ENDPOINTS: ReadonlyArray<{
  provider: string;
  api: string;
  endpoint: string;
}> = [
  { provider: 'anthropic', api: 'anthropic-messages', endpoint: 'https://api.anthropic.com' },
  { provider: 'openrouter', api: 'openai-completions', endpoint: 'https://openrouter.ai/api/v1' },
  { provider: 'openai', api: 'openai-responses', endpoint: 'https://api.openai.com/v1' },
  { provider: 'openai', api: 'openai-completions', endpoint: 'https://api.openai.com/v1' },
  { provider: 'deepseek', api: 'openai-completions', endpoint: 'https://api.deepseek.com' },
];

function trimTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47) end -= 1;
  return end === value.length ? value : value.slice(0, end);
}

function normalizeEndpointForCatalogMatch(
  url: string | undefined,
  wire: GenerateOptions['wire'],
): string | undefined {
  if (!url || url.trim().length === 0) return undefined;
  const canonical = wire ? canonicalBaseUrl(url, wire) : trimTrailingSlashes(url.trim());
  try {
    const parsed = new URL(canonical);
    const pathname = trimTrailingSlashes(parsed.pathname);
    return `${parsed.protocol.toLowerCase()}//${parsed.host.toLowerCase()}${pathname}`;
  } catch {
    return trimTrailingSlashes(canonical).toLowerCase();
  }
}

function catalogMatchesEndpoint(
  catalogBaseUrl: string | undefined,
  targetBaseUrl: string | undefined,
  wire: GenerateOptions['wire'],
): boolean {
  if (targetBaseUrl === undefined) return true;
  const normalizedCatalog = normalizeEndpointForCatalogMatch(catalogBaseUrl, wire);
  const normalizedTarget = normalizeEndpointForCatalogMatch(targetBaseUrl, wire);
  return normalizedCatalog !== undefined && normalizedCatalog === normalizedTarget;
}

/**
 * Extracts reusable pi-ai catalog capabilities (`compat`, sparse
 * `thinkingLevelMap`, `reasoning`) for a matching provider, endpoint, and API.
 *
 * - Never mutates the catalog entry (all nested objects are shallow-cloned).
 * - Keeps sparse catalog `thinkingLevelMap` distinct from user whitelists.
 * - Only reuses `compat` and `reasoning` when API and endpoint both match so
 *   first-party defaults never leak onto mismatched third-party gateways.
 */
export function resolveCatalogModelCapabilities(
  catalog: CatalogModelLike | undefined,
  target: {
    provider: string;
    api: string;
    baseUrl?: string | undefined;
    wire?: GenerateOptions['wire'];
  },
): CatalogModelCapabilities {
  if (!catalog || catalog.api !== target.api) return {};
  const endpointMatches = catalogMatchesEndpoint(catalog.baseUrl, target.baseUrl, target.wire);
  if (endpointMatches) {
    return {
      ...(catalog.compat !== undefined ? { compat: { ...catalog.compat } } : {}),
      ...(catalog.thinkingLevelMap !== undefined
        ? { thinkingLevelMap: { ...catalog.thinkingLevelMap } }
        : {}),
      ...(typeof catalog.reasoning === 'boolean' ? { reasoning: catalog.reasoning } : {}),
    };
  }
  // Preserve same-provider, same-API model thinking constraints (e.g. gpt-5.5-pro
  // disallowing off/minimal/low on Responses) even when routed via a local proxy/test
  // server, without leaking endpoint-specific compat or reasoning defaults.
  if (catalog.provider === target.provider && catalog.thinkingLevelMap !== undefined) {
    return { thinkingLevelMap: { ...catalog.thinkingLevelMap } };
  }
  return {};
}

export function lookupMatchingCatalogCapabilities(
  getModelFn: (provider: string, modelId: string) => CatalogModelLike | undefined,
  target: {
    provider: string;
    modelId: string;
    api: string;
    baseUrl?: string | undefined;
    wire?: GenerateOptions['wire'];
  },
): CatalogModelCapabilities {
  let catalog: CatalogModelLike | undefined;
  try {
    catalog = getModelFn(target.provider, target.modelId);
  } catch {
    catalog = undefined;
  }
  if (!catalog && target.baseUrl !== undefined) {
    const normalizedTarget = normalizeEndpointForCatalogMatch(target.baseUrl, target.wire);
    const official = OFFICIAL_CATALOG_PROVIDER_ENDPOINTS.find(
      (entry) => entry.api === target.api && entry.endpoint === normalizedTarget,
    );
    if (official) {
      try {
        catalog = getModelFn(official.provider, target.modelId);
      } catch {
        catalog = undefined;
      }
    }
  }
  return resolveCatalogModelCapabilities(catalog, target);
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

const OPENAI_AUX_EFFORT_REASONING_RE = /^(?:openai\/)?(?:o[34]|gpt-5|gpt-6)(?:[-.].*)?$/i;
const OPTIONAL_NATIVE_THINKING_APIS = new Set([
  'anthropic-messages',
  'google-generative-ai',
  'google-vertex',
  'google-gemini-cli',
]);

function minPiReasoningLevel(a: PiReasoningLevel, b: PiReasoningLevel): PiReasoningLevel {
  return REASONING_LEVELS.indexOf(a) <= REASONING_LEVELS.indexOf(b) ? a : b;
}

/**
 * Selects the best lightweight effort from a configured whitelist (`ThinkingLevelMap`).
 *
 * 1. Prefer the shallowest non-off level within `maxPreferred` (e.g. `minimal` or `low`).
 * 2. Before escalating deeper than `maxPreferred` (to `medium`/`high`/`xhigh`),
 *    prefer a supported `'off'` tier (`return undefined`) so sparse maps like
 *    `{ off: 'none', high: 'high' }` or `{ off: 'none', xhigh: 'xhigh' }` never
 *    accidentally escalate an auxiliary call to expensive thinking.
 * 3. Only when `'off'` is also absent from the whitelist (e.g. `{ medium, high }`),
 *    fall back to the shallowest legal non-off tier.
 */
function selectAuxiliaryWhitelistLevel(
  map: ThinkingLevelMap,
  maxPreferred: PiReasoningLevel,
): PiReasoningLevel | undefined {
  const maxIdx = REASONING_LEVELS.indexOf(maxPreferred);
  for (let i = 1; i <= maxIdx; i += 1) {
    const level = REASONING_LEVELS[i] as PiReasoningLevel;
    if (map[level] !== undefined) return level;
  }
  if (map.off !== undefined) return undefined;
  for (let i = maxIdx + 1; i < REASONING_LEVELS.length; i += 1) {
    const level = REASONING_LEVELS[i] as PiReasoningLevel;
    if (map[level] !== undefined) return level;
  }
  return undefined;
}

/**
 * Selects a legal non-off level for mandatory-reasoning models (e.g. `gpt-6-astra`),
 * preferring `requiredDefault` when mapped, then the shallowest supported non-off level.
 */
function selectMandatoryWhitelistLevel(
  map: ThinkingLevelMap,
  requiredDefault: PiReasoningLevel,
): PiReasoningLevel | undefined {
  if (map[requiredDefault] !== undefined) return requiredDefault;
  for (let i = 1; i < REASONING_LEVELS.length; i += 1) {
    const level = REASONING_LEVELS[i] as PiReasoningLevel;
    if (map[level] !== undefined) return level;
  }
  return undefined;
}

/**
 * Mirrors pi-ai's catalog `clampThinkingLevel()`: only keys explicitly mapped to
 * `null` in the catalog are unsupported; absent keys remain supported. Searches
 * deeper first, then shallower, so logged `effectiveReasoning` matches the actual
 * wire payload sent by pi-ai (e.g. `gpt-5.5-pro` clamping `low` -> `medium`).
 */
function clampToCatalogThinkingMap(
  level: PiReasoningLevel,
  catalogMap: Partial<Record<ReasoningLevel, string | null>> | undefined,
): PiReasoningLevel {
  if (catalogMap === undefined || catalogMap[level] !== null) return level;
  const idx = REASONING_LEVELS.indexOf(level);
  for (let i = idx + 1; i < REASONING_LEVELS.length; i += 1) {
    const candidate = REASONING_LEVELS[i] as PiReasoningLevel;
    if (catalogMap[candidate] !== null) return candidate;
  }
  for (let i = idx - 1; i >= 1; i -= 1) {
    const candidate = REASONING_LEVELS[i] as PiReasoningLevel;
    if (catalogMap[candidate] !== null) return candidate;
  }
  return level;
}

const RESPONSES_APIS = new Set(['openai-responses', 'openai-codex-responses']);

/**
 * Resolves a lightweight, provider- and transport-aware reasoning policy for
 * auxiliary LLM calls (memory updates, title generation).
 *
 * - Never silently escalates explicit `'off'`; reports an explicit incompatibility
 *   error when a mandatory Responses model (e.g. `gpt-6-astra`) is paired with
 *   explicit `'off'` or an empty/off-only whitelist.
 * - Respects endpoint compat flags (e.g. DeepInfra `supportsReasoningEffort: false`).
 * - Disables optional native thinking on Anthropic / Google native APIs unless
 *   the caller passed a non-off request against a whitelist that excludes `'off'`.
 * - On sparse whitelists, prefers supported `'off'` over escalating deeper than
 *   `'low'` (`{ off, high }` / `{ off, xhigh }` stay off; `{ minimal, high }`
 *   selects `minimal`; `{ medium, high }` without `off` selects `medium`).
 * - Clamps non-whitelist selections against the catalog model's partial
 *   `thinkingLevelMap` so `effectiveReasoning` matches the actual wire payload.
 * - Preserves unset behavior on unknown custom/OpenRouter/compat endpoints so
 *   we never fabricate reasoning from model name alone.
 */
export function resolveAuxiliaryReasoning(
  input: AuxiliaryReasoningInput,
): AuxiliaryReasoningResolution {
  const {
    modelId,
    api,
    reasoningSupported,
    requestedReasoning,
    thinkingLevelMap,
    catalogThinkingLevelMap,
    compat,
  } = input;
  const offResult: AuxiliaryReasoningResolution = {
    reasoning: undefined,
    effectiveReasoning: 'off',
    reasoningActive: false,
  };
  const active = (level: PiReasoningLevel): AuxiliaryReasoningResolution => ({
    reasoning: level,
    effectiveReasoning: level,
    reasoningActive: true,
  });

  if (compat?.supportsReasoningEffort === false) return offResult;

  const requiredDefault = requiredReasoningDefault(modelId);
  const mandatoryOnResponses = requiredDefault !== undefined && RESPONSES_APIS.has(api);

  if (requestedReasoning === 'off') {
    if (mandatoryOnResponses) {
      return {
        ...offResult,
        incompatibleReason: `Model ${modelId} rejects disabled reasoning ('off') on ${api}; choose '${requiredDefault}' or higher for auxiliary requests.`,
      };
    }
    return offResult;
  }

  if (requiredDefault !== undefined) {
    if (thinkingLevelMap !== undefined) {
      const chosen = selectMandatoryWhitelistLevel(thinkingLevelMap, requiredDefault);
      if (chosen === undefined) {
        if (mandatoryOnResponses) {
          return {
            ...offResult,
            incompatibleReason: `Model ${modelId} requires a non-off reasoning level on ${api}, but thinkingLevelMap defines no supported non-off tier.`,
          };
        }
        return offResult;
      }
      return active(chosen);
    }
    return active(clampToCatalogThinkingMap(requiredDefault, catalogThinkingLevelMap));
  }

  if (!reasoningSupported && thinkingLevelMap === undefined) {
    return offResult;
  }

  if (OPTIONAL_NATIVE_THINKING_APIS.has(api)) {
    if (
      requestedReasoning !== undefined &&
      thinkingLevelMap !== undefined &&
      thinkingLevelMap.off === undefined
    ) {
      const chosen = selectAuxiliaryWhitelistLevel(
        thinkingLevelMap,
        minPiReasoningLevel(requestedReasoning, 'low'),
      );
      if (chosen !== undefined) return active(chosen);
    }
    return offResult;
  }

  if (thinkingLevelMap !== undefined) {
    if (requestedReasoning !== undefined) {
      const chosen = selectAuxiliaryWhitelistLevel(
        thinkingLevelMap,
        minPiReasoningLevel(requestedReasoning, 'low'),
      );
      return chosen === undefined ? offResult : active(chosen);
    }
    if (OPENAI_AUX_EFFORT_REASONING_RE.test(modelId)) {
      const chosen = selectAuxiliaryWhitelistLevel(thinkingLevelMap, 'low');
      return chosen === undefined ? offResult : active(chosen);
    }
    return offResult;
  }

  if (requestedReasoning !== undefined) {
    const target = minPiReasoningLevel(requestedReasoning, 'low');
    return active(clampToCatalogThinkingMap(target, catalogThinkingLevelMap));
  }

  if (reasoningSupported && OPENAI_AUX_EFFORT_REASONING_RE.test(modelId)) {
    return active(clampToCatalogThinkingMap('low', catalogThinkingLevelMap));
  }

  return offResult;
}

/**
 * Some vendors use OpenAI-compatible chat endpoints that reject the
 * reasoning/developer-role path unless explicitly overridden via a configured
 * `thinkingLevelMap`. Check these before the reasoning allowlist below.
 */
const OPENAI_CHAT_NON_REASONING_MODEL_PATTERN = new RegExp(
  ['(^|/)kimi[-/]', '(^|/)moonshot[-/]'].join('|'),
  'i',
);

const OPENAI_CHAT_MINIMAX_MODEL_PATTERN = /(^|\/)minimax-m\d/i;

function extractHostname(baseUrl: string | undefined): string {
  if (!baseUrl) return '';
  try {
    return new URL(baseUrl).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function isDirectMiniMaxHost(host: string): boolean {
  return (
    host === 'api.minimaxi.com' ||
    host.endsWith('.minimaxi.com') ||
    host === 'api.minimax.io' ||
    host.endsWith('.minimax.io') ||
    host === 'api.minimax.chat' ||
    host.endsWith('.minimax.chat')
  );
}

/**
 * Explicit OpenAI-chat gateway exceptions whose endpoints reject OpenAI-style
 * reasoning parameters unless overridden via `thinkingLevelMap`.
 */
function isKnownOpenAIChatNonReasoningHost(baseUrl: string | undefined): boolean {
  const host = extractHostname(baseUrl);
  if (!host) return false;
  return (
    host === 'dashscope.aliyuncs.com' ||
    host.endsWith('.dashscope.aliyuncs.com') ||
    host === 'api.deepinfra.com' ||
    host.endsWith('.deepinfra.com') ||
    host === 'api.moonshot.cn' ||
    host === 'api.moonshot.ai' ||
    host === 'open.bigmodel.cn' ||
    isDirectMiniMaxHost(host)
  );
}

function isKnownOpenAIChatNonReasoningModelId(modelId: string): boolean {
  return OPENAI_CHAT_NON_REASONING_MODEL_PATTERN.test(modelId);
}

/**
 * Matches reasoning-capable model IDs commonly served through OpenAI-compatible
 * gateways (OpenRouter, DeepSeek, Gemini OpenAI-compat, univibe, sub2api, etc.)
 * without enabling reasoning blindly on non-reasoning models/endpoints.
 */
const REASONING_MODEL_ID_PATTERN = new RegExp(
  [
    ':thinking$',
    '(?:^|/)claude-(?:opus|sonnet)-4',
    '(?:^|/)claude-3[.-]7-sonnet(?:$|[-.])',
    '^(?:openai/)?(?:o1|o3|o4|gpt-[56])(?:[-.].*)?$',
    '(?:^|/)deepseek-(?:r\\d|reasoner)(?:$|[-.])',
    '(?:^|/)gemini-2\\.5-',
    '(?:^|/)grok-3-mini(?:$|[-.])',
    '(?:^|/)qwq(?:$|[-.])',
    '(?:^|/)qwen3-(?!.*(?:instruct|coder))',
  ].join('|'),
  'i',
);

export function inferReasoning(
  wire: GenerateOptions['wire'],
  modelId: string,
  baseUrl: string | undefined,
): boolean {
  switch (wire) {
    case 'anthropic':
      return true;
    case 'openai-responses':
    case 'openai-codex-responses':
      return true;
    case 'openai-chat':
      if (isKnownOpenAIChatNonReasoningModelId(modelId)) {
        return false;
      }
      if (isKnownOpenAIChatNonReasoningHost(baseUrl)) {
        return false;
      }
      // For official OpenAI, check both base URL and model ID pattern
      if (isOpenAIOfficial(baseUrl)) {
        return isReasoningModelId(modelId);
      }
      if (OPENAI_CHAT_MINIMAX_MODEL_PATTERN.test(modelId)) {
        return true;
      }
      // For third-party OpenAI-compatible gateways, heuristically match
      // common reasoning model IDs — many gateways still require the
      // reasoning flag to get extended thinking output.
      return REASONING_MODEL_ID_PATTERN.test(modelId);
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

function supportsOpenAIDeveloperRole(
  wire: GenerateOptions['wire'],
  baseUrl: string | undefined,
): boolean {
  if (wire !== 'openai-chat' || baseUrl === undefined) return true;
  const host = (() => {
    try {
      return new URL(baseUrl).hostname.toLowerCase();
    } catch {
      return '';
    }
  })();
  return host === 'api.openai.com' || host.endsWith('.openai.com') || host === 'openrouter.ai';
}

function openAIChatCompatForBaseUrl(
  wire: GenerateOptions['wire'],
  baseUrl: string | undefined,
): PiModel['compat'] | undefined {
  if (wire !== 'openai-chat' || baseUrl === undefined) return undefined;
  let host = '';
  try {
    host = new URL(baseUrl).hostname.toLowerCase();
  } catch {
    return { supportsDeveloperRole: false };
  }
  if (host === 'api.deepinfra.com' || host.endsWith('.deepinfra.com')) {
    return {
      supportsDeveloperRole: false,
      supportsReasoningEffort: false,
      supportsStore: false,
      supportsStrictMode: false,
      maxTokensField: 'max_tokens',
    };
  }
  if (!supportsOpenAIDeveloperRole(wire, baseUrl)) {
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
  const compat = openAIChatCompatForBaseUrl(wire, baseUrl);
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
    const targetBaseUrl = baseUrl ?? piModel.baseUrl;
    const routed = synthesizeWireModel(
      model.provider,
      effectiveModelId,
      opts.wire,
      targetBaseUrl,
      opts.thinkingLevelMap,
    );
    const catalogCaps = lookupMatchingCatalogCapabilities(pi.getModel, {
      provider: model.provider,
      modelId: effectiveModelId,
      api: routed.api,
      baseUrl: targetBaseUrl,
      wire: opts.wire,
    });
    const mergedCompat =
      catalogCaps.compat !== undefined && routed.compat !== undefined
        ? { ...catalogCaps.compat, ...routed.compat }
        : (routed.compat ?? catalogCaps.compat);
    const mergedReasoning =
      opts.thinkingLevelMap !== undefined ? true : (catalogCaps.reasoning ?? routed.reasoning);
    const mergedThinkingLevelMap =
      opts.thinkingLevelMap !== undefined ? routed.thinkingLevelMap : catalogCaps.thinkingLevelMap;
    const {
      compat: _catalogCompat,
      thinkingLevelMap: _catalogThinkingLevelMap,
      ...catalog
    } = piModel;
    piModel = {
      ...catalog,
      api: routed.api,
      ...(routed.baseUrl !== undefined ? { baseUrl: routed.baseUrl } : {}),
      ...(mergedReasoning !== undefined ? { reasoning: mergedReasoning } : {}),
      ...(mergedThinkingLevelMap !== undefined ? { thinkingLevelMap: mergedThinkingLevelMap } : {}),
      ...(mergedCompat !== undefined ? { compat: mergedCompat } : {}),
    };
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
  let effectiveReasoning: ReasoningLevel;
  if (opts.auxiliary === true) {
    const resolved = resolveAuxiliaryReasoning({
      modelId: effectiveModelId,
      api: piModel.api,
      reasoningSupported: piModel.reasoning === true,
      requestedReasoning: opts.reasoning,
      thinkingLevelMap: opts.thinkingLevelMap,
      catalogThinkingLevelMap:
        opts.thinkingLevelMap === undefined ? piModel.thinkingLevelMap : undefined,
      compat: piModel.compat,
    });
    if (resolved.incompatibleReason !== undefined) {
      throw new CodesignError(resolved.incompatibleReason, ERROR_CODES.PROVIDER_ERROR);
    }
    effectiveReasoning = resolved.effectiveReasoning;
    if (resolved.reasoning !== undefined) piOpts.reasoning = resolved.reasoning;
  } else {
    const requestedReasoning = opts.reasoning ?? requiredReasoningDefault(effectiveModelId);
    const reasoning =
      requestedReasoning === undefined
        ? undefined
        : clampToThinkingLevelMap(requestedReasoning, opts.thinkingLevelMap);
    effectiveReasoning = reasoning ?? 'off';
    if (reasoning !== undefined && reasoning !== 'off') piOpts.reasoning = reasoning;
  }
  const costKnown =
    piModel.cost !== undefined && (piModel.cost.input > 0 || piModel.cost.output > 0);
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
  const auxiliaryMeta =
    opts.auxiliary === true
      ? {
          effectiveReasoning,
          costKnown: costKnown || (result.usage?.cost?.total ?? 0) > 0,
          api: piModel.api,
        }
      : undefined;

  assertCompleteStop(result, auxiliaryMeta);

  const text = result.content
    .filter((c) => c.type === 'text' && typeof c.text === 'string')
    .map((c) => c.text ?? '')
    .join('');

  return {
    content: text,
    inputTokens: result.usage?.input ?? 0,
    outputTokens: result.usage?.output ?? 0,
    costUsd: result.usage?.cost?.total ?? 0,
    ...(auxiliaryMeta ?? {}),
  };
}

function assertCompleteStop(
  result: PiAssistantMessage,
  auxiliaryMeta?: { effectiveReasoning: ReasoningLevel; costKnown: boolean; api: string },
): void {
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
      ...(auxiliaryMeta ?? {}),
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
  if (trimmed.startsWith('sk-worldrouter-')) return 'worldrouter';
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
