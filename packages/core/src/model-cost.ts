import { getModels, getProviders, type KnownProvider } from '@earendil-works/pi-ai';
import { normalizeGeminiModelId } from '@open-codesign/providers';
import type { ModelRef } from '@open-codesign/shared';

export interface ModelCost {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export const ZERO_MODEL_COST: Readonly<ModelCost> = Object.freeze({
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
});

const PREFERRED_PRICING_PROVIDERS = new Set([
  'anthropic',
  'openai',
  'google',
  'deepseek',
  'xai',
  'mistral',
  'groq',
]);

/**
 * Subscription-included or local runtimes that are not billed per token at
 * upstream API list prices. Excluding them prevents cross-provider ID fallback
 * from showing misleading API dollar charges for ChatGPT subscriptions or
 * locally hosted models.
 */
const NON_METERED_PROVIDERS = new Set([
  'chatgpt-codex',
  'openai-codex',
  'github-copilot',
  'ollama',
  'lmstudio',
  'lm-studio',
  'llamacpp',
  'llama-cpp',
]);

function isNonMeteredProvider(provider: string): boolean {
  const normalized = provider.trim().toLowerCase();
  return (
    NON_METERED_PROVIDERS.has(normalized) ||
    normalized.startsWith('ollama-') ||
    normalized.startsWith('ollama:')
  );
}

function isLocalBaseUrl(baseUrl: string | undefined): boolean {
  if (!baseUrl) return false;
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '[::1]' ||
      host === '0.0.0.0' ||
      host.endsWith('.localhost')
    );
  } catch {
    return false;
  }
}

function nonNegativeFinite(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
}

function normalizeCost(raw: Partial<ModelCost> | undefined): ModelCost {
  return {
    input: nonNegativeFinite(raw?.input),
    output: nonNegativeFinite(raw?.output),
    cacheRead: nonNegativeFinite(raw?.cacheRead),
    cacheWrite: nonNegativeFinite(raw?.cacheWrite),
  };
}

function hasPositiveCost(cost: ModelCost): boolean {
  return cost.input > 0 || cost.output > 0 || cost.cacheRead > 0 || cost.cacheWrite > 0;
}

/**
 * Per-million-token pricing for a model: zero for known non-metered
 * subscription/local routes, then exact catalog entry for this provider and
 * model, then a priced catalog entry with the same model id (preferring
 * first-party providers so relays and custom gateways inherit upstream API
 * pricing rather than a zero-priced subscription mirror), then all zeros.
 */
export function resolveModelCost(model: ModelRef, baseUrl: string | undefined): ModelCost {
  if (isNonMeteredProvider(model.provider) || isLocalBaseUrl(baseUrl)) {
    return { ...ZERO_MODEL_COST };
  }

  const modelId = normalizeGeminiModelId(model.modelId, baseUrl);
  const exact = getModels(model.provider as KnownProvider).find((entry) => entry.id === modelId);
  if (exact !== undefined) return normalizeCost(exact.cost);

  let fallbackPriced: ModelCost | undefined;
  for (const provider of getProviders()) {
    const match = getModels(provider).find((entry) => entry.id === modelId);
    if (!match) continue;
    const cost = normalizeCost(match.cost);
    if (!hasPositiveCost(cost)) continue;
    if (PREFERRED_PRICING_PROVIDERS.has(provider)) return cost;
    if (fallbackPriced === undefined) fallbackPriced = cost;
  }

  return fallbackPriced ?? { ...ZERO_MODEL_COST };
}
