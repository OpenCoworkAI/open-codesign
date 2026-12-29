/**
 * Model resolution, wire-protocol capability heuristics, payload sanitization,
 * and assistant token/cost aggregation for the v0.2 agent runtime.
 */

import type { AgentMessage } from '@earendil-works/pi-agent-core';
import { getModel, getProviders } from '@earendil-works/pi-ai';
import {
  type CatalogModelLike,
  claudeCodeIdentityHeaders,
  expandThinkingLevelMap,
  inferReasoning,
  looksLikeClaudeOAuthToken,
  lookupMatchingCatalogCapabilities,
  normalizeGeminiModelId,
  type PiModelCompat,
  shouldForceClaudeCodeIdentity,
} from '@open-codesign/providers';
import {
  CodesignError,
  canonicalBaseUrl,
  ERROR_CODES,
  type ModelRef,
  type ReasoningLevel,
  type ThinkingLevelMap,
  type WireApi,
} from '@open-codesign/shared';
import { resolveContextWindow } from './context-window.js';
import { resolveModelCost } from './model-cost.js';

/** Local mirror of the assistant message shape that pi-agent-core emits (via
 *  pi-ai). Declared here so this module does not take a direct dependency on
 *  `@earendil-works/pi-ai`'s types; keep this shape in lockstep with the real
 *  pi-ai `AssistantMessage` whenever pi-agent-core is upgraded. */
export interface PiAssistantMessage {
  role: 'assistant';
  content: Array<{ type: string; text?: string }>;
  api: string;
  provider: string;
  model: string;
  usage?: {
    input?: number;
    output?: number;
    cacheRead?: number;
    cacheWrite?: number;
    cost?: { total?: number };
  };
  stopReason: 'stop' | 'length' | 'toolUse' | 'error' | 'aborted';
  errorMessage?: string;
  timestamp: number;
}

// ---------------------------------------------------------------------------
// Model resolution — unified single path. We never query pi-ai's registry;
// instead we build the pi-ai Model shape directly from `cfg.providers[id]`
// (wire + baseUrl + modelId). This means:
//   - builtin providers (anthropic/openai/openrouter) take the same path as
//     imported ones (claude-code-imported, codex-*, custom proxies)
//   - there is no "unknown model" error — a missing entry is a config bug
//     the caller must surface, not an error to swallow
//   - cost / context-window metadata comes from pi-ai's registry historically,
//     but the user has opted to drop cost display, so we use optimistic
//     defaults (cost 0) that do not block requests
// ---------------------------------------------------------------------------

export interface PiModel {
  id: string;
  name: string;
  api: string;
  provider: string;
  baseUrl: string;
  reasoning: boolean;
  thinkingLevelMap?: Partial<Record<ReasoningLevel, string | null>>;
  compat?: PiModelCompat;
  input: ('text' | 'image')[];
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number };
  contextWindow: number;
  maxTokens: number;
  headers?: Record<string, string>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isResponsesReasoningItem(value: unknown): boolean {
  return isRecord(value) && value['type'] === 'reasoning';
}

export function sanitizeOpenAIResponsesPayloadForStoreFalse(payload: unknown): unknown {
  if (!isRecord(payload) || payload['store'] !== false || !Array.isArray(payload['input'])) {
    return payload;
  }
  return {
    ...payload,
    input: payload['input'].filter((entry) => !isResponsesReasoningItem(entry)),
  };
}

function apiForWire(wire: WireApi | undefined): string {
  if (wire === 'anthropic') return 'anthropic-messages';
  if (wire === 'openai-responses') return 'openai-responses';
  if (wire === 'openai-codex-responses') return 'openai-codex-responses';
  // openai-chat is the canonical wire for everything else that uses the
  // openai chat-completions wire format (openai, openrouter, deepseek, etc.).
  return 'openai-completions';
}

function supportsOpenAIDeveloperRole(wire: WireApi | undefined, baseUrl: string): boolean {
  if (wire !== 'openai-chat') return true;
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
  wire: WireApi | undefined,
  baseUrl: string,
): PiModel['compat'] | undefined {
  if (wire !== 'openai-chat') return undefined;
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

const TEXT_ONLY_MODEL_DENYLIST =
  /(?:^|[/:-])(?:o1-mini|o3-mini|deepseek-(?:chat|reasoner|r1|v3|coder)|qwen[\d.]*-coder|codestral|codex-mini|devstral|starcoder|codegemma)(?:$|[/:-])/i;

const CONFIRMED_VISION_MODEL_PATTERN =
  /(?:vision|[-_]vl(?:$|[-_.\d])|^vl[-_]|multimodal|gpt-4o|gpt-4\.1|gpt-4\.5|gpt-5|claude-3|claude-sonnet-4|claude-opus-4|claude-haiku-4|gemini-(?:1\.5|2|3)|qwen(?:2\.5|3)-vl|qwen3\.[56]|qvq|kimi-(?:k2\.5|vl)|pixtral|llama-3\.2-(?:11b|90b)|llama-4|glm-4(?:\.[56])?v|minimax-vl|internvl|llava|gemma-3|mistral-(?:small-3\.1|medium-3)|nova-(?:lite|pro|premier)|(?:^|[/:-])(?:o1|o3|o4)(?:$|-(?!mini)))/i;

function lookupPiCatalogImageSupport(provider: string, modelId: string): boolean | null {
  try {
    const providers = getProviders() as readonly string[];
    if (!Array.isArray(providers) || !providers.includes(provider)) {
      return null;
    }
    const catalog = getModel(provider as never, modelId as never) as
      | { input?: readonly string[] }
      | undefined;
    if (catalog && Array.isArray(catalog.input)) {
      return catalog.input.includes('image');
    }
  } catch {
    // Unknown provider/model in pi-ai catalog — fall through to heuristics.
  }
  return null;
}

/**
 * Strict vision capability check used to gate automatic/tool-driven multimodal
 * output (`preview` screenshots and on-demand `view(image)` in Slice 5.4).
 * Checks pi-ai's model catalog first, applies explicit text-only denials on
 * every wire, and returns false for unknown models lacking vision evidence.
 */
export function modelSupportsConfirmedVision(
  provider: string,
  wire: WireApi | undefined,
  modelId: string,
): boolean {
  const catalogSupport = lookupPiCatalogImageSupport(provider, modelId);
  if (catalogSupport !== null) return catalogSupport;
  if (TEXT_ONLY_MODEL_DENYLIST.test(modelId)) return false;
  if (CONFIRMED_VISION_MODEL_PATTERN.test(modelId)) return true;
  if (wire === 'anthropic' || wire === 'openai-codex-responses') {
    return true;
  }
  return false;
}

/**
 * Capability check for `piModel.input` (gating user-explicit prompt image
 * attachments). Respects pi-ai catalog and explicit text-only denials on every
 * wire while preserving compatibility for custom OpenAI-compatible gateways
 * when the user explicitly attaches an image.
 */
function supportsImageInput(provider: string, wire: WireApi | undefined, modelId: string): boolean {
  const catalogSupport = lookupPiCatalogImageSupport(provider, modelId);
  if (catalogSupport !== null) return catalogSupport;
  if (TEXT_ONLY_MODEL_DENYLIST.test(modelId)) return false;
  if (
    wire === 'anthropic' ||
    wire === 'openai-responses' ||
    wire === 'openai-codex-responses' ||
    wire === 'openai-chat'
  ) {
    return true;
  }
  return modelSupportsConfirmedVision(provider, wire, modelId);
}

const BUILTIN_PUBLIC_BASE_URLS: Record<string, string> = {
  anthropic: 'https://api.anthropic.com',
  openai: 'https://api.openai.com/v1',
  atlascloud: 'https://api.atlascloud.ai/v1',
  llmtr: 'https://llmtr.com/v1',
  worldrouter: 'https://inference-api.worldrouter.ai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
};

export function buildPiModel(
  model: ModelRef,
  wire: WireApi | undefined,
  baseUrl: string | undefined,
  contextWindow: number | undefined,
  httpHeaders?: Record<string, string> | undefined,
  apiKey?: string,
  thinkingLevelMap?: ThinkingLevelMap,
): PiModel {
  // Fall through to the canonical public endpoint for the first-party
  // BYOK providers when the caller omitted baseUrl. This is a fact about
  // those endpoints (api.anthropic.com is anthropic), not a registry lookup for a
  // model registry — imported / custom providers still require baseUrl and
  // will throw if absent.
  const resolvedBaseUrl =
    baseUrl && baseUrl.trim().length > 0
      ? baseUrl
      : (BUILTIN_PUBLIC_BASE_URLS[model.provider] ?? '');
  if (resolvedBaseUrl.length === 0) {
    throw new CodesignError(
      `Provider "${model.provider}" has no baseUrl configured. Add one in Settings or re-import the config.`,
      ERROR_CODES.PROVIDER_BASE_URL_MISSING,
    );
  }
  // Defensive: canonicalize stored baseUrl before handing to pi-ai. Rescues
  // legacy configs that persisted pre-normalization (e.g. raw `/v1/chat/completions`
  // pasted in an older build). No-op for configs saved post-fix.
  // For openai-codex-responses, canonicalBaseUrl only strips trailing slashes
  // — pi-ai's codex wire appends `/codex/responses` from the bare base itself.
  const canonicalBase = wire ? canonicalBaseUrl(resolvedBaseUrl, wire) : resolvedBaseUrl;
  const effectiveModelId = normalizeGeminiModelId(model.modelId, canonicalBase);
  const api = apiForWire(wire);
  const catalogCaps = lookupMatchingCatalogCapabilities(
    (provider, id): CatalogModelLike | undefined => {
      const providers = getProviders() as readonly string[];
      if (!Array.isArray(providers) || !providers.includes(provider)) return undefined;
      return getModel(provider as never, id as never) as unknown as CatalogModelLike | undefined;
    },
    {
      provider: model.provider,
      modelId: effectiveModelId,
      api,
      baseUrl: canonicalBase,
      wire,
    },
  );
  const endpointCompat = openAIChatCompatForBaseUrl(wire, canonicalBase);
  const mergedCompat =
    catalogCaps.compat !== undefined && endpointCompat !== undefined
      ? { ...catalogCaps.compat, ...endpointCompat }
      : (endpointCompat ?? catalogCaps.compat);
  const out: PiModel = {
    id: effectiveModelId,
    name: effectiveModelId,
    api,
    provider: model.provider,
    baseUrl: canonicalBase,
    reasoning: catalogCaps.reasoning ?? inferReasoning(wire, effectiveModelId, canonicalBase),
    input: supportsImageInput(model.provider, wire, effectiveModelId)
      ? ['text', 'image']
      : ['text'],
    cost: resolveModelCost(model, canonicalBase),
    contextWindow: resolveContextWindow(model, canonicalBase, contextWindow),
    maxTokens: 32000,
  };
  if (mergedCompat !== undefined) out.compat = mergedCompat;
  // Explicit config beats both catalog defaults and the id heuristic, exactly
  // like the non-agent path in @open-codesign/providers. Keep sparse catalog
  // maps distinct from user-configured whitelists.
  if (thinkingLevelMap !== undefined) {
    out.reasoning = true;
    out.thinkingLevelMap = expandThinkingLevelMap(thinkingLevelMap);
  } else if (catalogCaps.thinkingLevelMap !== undefined) {
    out.thinkingLevelMap = catalogCaps.thinkingLevelMap;
  }
  if (httpHeaders !== undefined) out.headers = httpHeaders;

  // sub2api / claude2api gateways 403 any request without claude-cli
  // identity headers. pi-ai only emits them for sk-ant-oat OAuth tokens —
  // so a custom anthropic baseUrl keyed by a plain token hits the edge WAF.
  // Inject them here too (this path goes through pi-agent-core, which
  // forwards model.headers to pi-ai). User-supplied headers keep precedence.
  // Skip when the key already looks OAuth-shaped: pi-ai's OAuth branch
  // injects the same set, and leaving that the single source keeps us from
  // silently overriding future pi-ai header updates on the OAuth path.
  if (
    shouldForceClaudeCodeIdentity(wire, canonicalBase) &&
    (apiKey === undefined || !looksLikeClaudeOAuthToken(apiKey))
  ) {
    out.headers = { ...claudeCodeIdentityHeaders(), ...(out.headers ?? {}) };
  }
  return out;
}

function finiteUsageNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
}

export function aggregateAssistantUsage(
  messages: readonly AgentMessage[],
  startIndex = 0,
): {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
} {
  const totals = {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    costUsd: 0,
  };
  const start = Math.max(0, startIndex);
  for (let i = start; i < messages.length; i += 1) {
    const message = messages[i];
    if (!message || message.role !== 'assistant') continue;
    const usage = (message as PiAssistantMessage).usage;
    totals.inputTokens += finiteUsageNumber(usage?.input);
    totals.outputTokens += finiteUsageNumber(usage?.output);
    totals.cacheReadTokens += finiteUsageNumber(usage?.cacheRead);
    totals.cacheWriteTokens += finiteUsageNumber(usage?.cacheWrite);
    totals.costUsd += finiteUsageNumber(usage?.cost?.total);
  }
  return totals;
}
