export const OPENROUTER_HTTP_REFERER = 'https://github.com/OpenCoworkAI/open-codesign';
export const OPENROUTER_APP_TITLE = 'Open CoDesign';

export function isOpenRouterBaseUrl(baseUrl: string | undefined): boolean {
  if (!baseUrl) return false;
  let parsed: URL;
  try {
    parsed = new URL(baseUrl.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.port && parsed.port !== '443') return false;
  const host = parsed.hostname.toLowerCase();
  return host === 'openrouter.ai' || host.endsWith('.openrouter.ai');
}

export function isOpenRouterTarget(
  provider: string | undefined,
  baseUrl: string | undefined,
): boolean {
  if (provider?.trim().toLowerCase() === 'openrouter') return true;
  return isOpenRouterBaseUrl(baseUrl);
}

export function openRouterAttributionHeaders(): Record<string, string> {
  return {
    'HTTP-Referer': OPENROUTER_HTTP_REFERER,
    'X-Title': OPENROUTER_APP_TITLE,
  };
}

export function withOpenRouterAttribution(
  provider: string | undefined,
  baseUrl: string | undefined,
  extraHeaders?: Record<string, string> | undefined,
): Record<string, string> {
  const caller = extraHeaders ?? {};
  if (!isOpenRouterTarget(provider, baseUrl)) {
    return { ...caller };
  }
  const lowerKeys = new Set(Object.keys(caller).map((k) => k.toLowerCase()));
  return {
    ...(lowerKeys.has('http-referer') ? {} : { 'HTTP-Referer': OPENROUTER_HTTP_REFERER }),
    ...(lowerKeys.has('x-title') ? {} : { 'X-Title': OPENROUTER_APP_TITLE }),
    ...caller,
  };
}
