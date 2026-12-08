import {
  BUILTIN_PROVIDERS,
  CodesignError,
  ERROR_CODES,
  isSupportedOnboardingProvider,
  type SupportedOnboardingProvider,
  stripInferenceEndpointSuffix,
} from '@open-codesign/shared';
import { looksLikeClaudeOAuthToken, withClaudeCodeIdentity } from './claude-code-compat';

export type ValidateResult =
  | { ok: true; modelCount: number }
  | { ok: false; code: '401' | '402' | '429' | 'network' | 'parse'; message: string };

interface ProviderEndpoint {
  url: string;
  method?: 'GET' | 'POST';
  headers: (apiKey: string) => Record<string, string>;
  body?: string;
}

/**
 * Normalize a user-supplied baseUrl so that appending /v1/models never
 * produces a double /v1/ segment, and so that pasting the full inference
 * endpoint (e.g. /v1/chat/completions) still resolves to the API root.
 *
 * - openai / openrouter: strip trailing /v1 — we append /v1/models below
 * - anthropic: strip trailing /v1 — we append /v1/models below
 */
function normalizeValidateBaseUrl(baseUrl: string): string {
  return stripInferenceEndpointSuffix(baseUrl).replace(/\/v1$/, '');
}

function endpoint(provider: SupportedOnboardingProvider, baseUrl?: string): ProviderEndpoint {
  switch (provider) {
    case 'anthropic': {
      const root = baseUrl ? normalizeValidateBaseUrl(baseUrl) : 'https://api.anthropic.com';
      return {
        url: `${root}/v1/models`,
        headers: (apiKey) => {
          const auth = looksLikeClaudeOAuthToken(apiKey)
            ? { authorization: `Bearer ${apiKey}`, 'anthropic-version': '2023-06-01' }
            : { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' };
          return withClaudeCodeIdentity('anthropic', baseUrl, auth);
        },
      };
    }
    case 'openai': {
      const root = baseUrl ? normalizeValidateBaseUrl(baseUrl) : 'https://api.openai.com';
      return {
        url: `${root}/v1/models`,
        headers: (apiKey) => ({ authorization: `Bearer ${apiKey}` }),
      };
    }
    case 'atlascloud': {
      const root = baseUrl ? normalizeValidateBaseUrl(baseUrl) : 'https://api.atlascloud.ai';
      return {
        url: `${root}/v1/models`,
        headers: (apiKey) => ({ authorization: `Bearer ${apiKey}` }),
      };
    }
    case 'iteracompute': {
      // GET /v1/models is public (returns 200 without auth), so validate with a minimal chat request.
      const root = normalizeValidateBaseUrl(baseUrl ?? BUILTIN_PROVIDERS.iteracompute.baseUrl);
      return {
        url: `${root}/v1/chat/completions`,
        method: 'POST',
        headers: (apiKey) => ({
          authorization: `Bearer ${apiKey}`,
          'content-type': 'application/json',
        }),
        body: JSON.stringify({
          model: BUILTIN_PROVIDERS.iteracompute.defaultModel,
          messages: [{ role: 'user', content: 'ping' }],
          max_tokens: 128,
        }),
      };
    }
    case 'llmtr': {
      // GET /v1/models answers 200 for any key, so validation is a one-token chat.
      const root = normalizeValidateBaseUrl(baseUrl ?? BUILTIN_PROVIDERS.llmtr.baseUrl);
      return {
        url: `${root}/v1/chat/completions`,
        method: 'POST',
        headers: (apiKey) => ({
          authorization: `Bearer ${apiKey}`,
          'content-type': 'application/json',
        }),
        body: JSON.stringify({
          model: BUILTIN_PROVIDERS.llmtr.defaultModel,
          messages: [{ role: 'user', content: 'ping' }],
          max_tokens: 1,
        }),
      };
    }
    case 'openrouter': {
      const root = baseUrl ? normalizeValidateBaseUrl(baseUrl) : 'https://openrouter.ai/api';
      return {
        url: `${root}/v1/models`,
        headers: (apiKey) => ({ authorization: `Bearer ${apiKey}` }),
      };
    }
    case 'ollama': {
      // Local Ollama — OpenAI-compat endpoint at /v1. No auth header; the
      // caller (renderer) may still pass a non-empty apiKey as a sentinel
      // that we harmlessly drop here.
      const root = baseUrl ? normalizeValidateBaseUrl(baseUrl) : 'http://localhost:11434';
      return {
        url: `${root}/v1/models`,
        headers: () => ({}),
      };
    }
  }
}

function statusToCode(status: number): '401' | '402' | '429' | null {
  if (status === 401 || status === 403) return '401';
  if (status === 402) return '402';
  if (status === 429) return '429';
  return null;
}

function statusMessage(provider: SupportedOnboardingProvider, status: number): string {
  if (status === 401 || status === 403) {
    return `Invalid ${provider} API key (HTTP ${status}). Double-check the key, then try again.`;
  }
  if (status === 402) {
    return `${provider} reports the account has no credit (HTTP 402). Add billing or pick another provider.`;
  }
  if (status === 429) {
    return `${provider} rate-limited the validation request (HTTP 429). Wait a moment and retry.`;
  }
  return `${provider} returned HTTP ${status}.`;
}

export async function pingProvider(
  provider: string,
  apiKey: string,
  baseUrl?: string,
): Promise<ValidateResult> {
  if (!isSupportedOnboardingProvider(provider)) {
    throw new CodesignError(
      `Provider "${provider}" is not supported by the first-run provider shortcut. Supported: anthropic, openai, atlascloud, iteracompute, llmtr, openrouter, ollama. Add custom providers in Settings, or use ChatGPT subscription sign-in for chatgpt-codex.`,
      ERROR_CODES.PROVIDER_NOT_SUPPORTED,
    );
  }
  // Keyless builtins (local Ollama) legitimately validate with an empty key;
  // all other providers must have one. Keeping the empty-check means a
  // user who forgets to paste their Anthropic/OpenAI key still gets a fast
  // PROVIDER_AUTH_MISSING instead of a confusing 401 from the network.
  const isKeyless = BUILTIN_PROVIDERS[provider].requiresApiKey === false;
  if (!isKeyless && (!apiKey || apiKey.trim().length === 0)) {
    throw new CodesignError('API key is empty', ERROR_CODES.PROVIDER_AUTH_MISSING);
  }

  const ep = endpoint(provider, baseUrl);
  let res: Response;
  try {
    res = await fetch(ep.url, {
      method: ep.method ?? 'GET',
      headers: ep.headers(apiKey),
      ...(ep.body !== undefined ? { body: ep.body } : {}),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Network request failed';
    return { ok: false, code: 'network', message };
  }

  if (!res.ok) {
    const code = statusToCode(res.status);
    if (code !== null) {
      return { ok: false, code, message: statusMessage(provider, res.status) };
    }
    return {
      ok: false,
      code: 'network',
      message: `${provider} returned an unexpected HTTP ${res.status}.`,
    };
  }

  if (ep.method === 'POST') {
    return { ok: true, modelCount: 0 };
  }

  let body: unknown;
  try {
    body = await res.json();
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid JSON in response';
    return { ok: false, code: 'parse', message };
  }

  const modelCount = countModels(body);
  if (modelCount === null) {
    return { ok: false, code: 'parse', message: 'Unexpected /models response shape' };
  }
  return { ok: true, modelCount };
}

function countModelItems(items: unknown[]): number | null {
  for (const item of items) {
    if (item === null || typeof item !== 'object') return null;
    const record = item as { id?: unknown; name?: unknown };
    if (typeof record.id !== 'string' && typeof record.name !== 'string') return null;
  }
  return items.length;
}

function countModels(body: unknown): number | null {
  if (body === null || typeof body !== 'object') return null;
  const data = (body as { data?: unknown }).data;
  if (Array.isArray(data)) return countModelItems(data);
  const models = (body as { models?: unknown }).models;
  if (Array.isArray(models)) return countModelItems(models);
  return null;
}
