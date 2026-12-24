import {
  Agent,
  type Dispatcher,
  EnvHttpProxyAgent,
  getGlobalDispatcher,
  setGlobalDispatcher,
} from 'undici';
import { getLogger } from './logger';

const log = getLogger('network-dispatcher');

const LOOPBACK_NO_PROXY = ['localhost', '127.0.0.1', '::1'] as const;

interface ProxyDispatcherPair {
  cacheKey: string;
  strict: EnvHttpProxyAgent | null;
  loose: EnvHttpProxyAgent | null;
}

let baseDispatcher: Dispatcher | null = null;
let managedDispatcher: Dispatcher | null = null;
let looseDirectDispatcher: Agent | null = null;
let proxyPair: ProxyDispatcherPair | null = null;
let activeProxyUrl: string | null = null;
let tlsBypassRefCount = 0;
let shuttingDown = false;

function hasWhitespaceOrControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) return true;
    const ch = value[i];
    if (ch !== undefined && /\s/.test(ch)) return true;
  }
  return false;
}

/**
 * Validate and normalize an HTTP(S) proxy URL. Returns the canonical proxy
 * origin (with optional credentials, no path/query/hash/trailing slash) when
 * valid for both Chromium `proxyRules` and undici `ProxyAgent`, else `null`.
 */
export function parseHttpProxyUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || hasWhitespaceOrControlChar(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
      return null;
    }
    // Undici's ProxyAgent rejects non-root paths, queries, and hashes via parseOrigin().
    if (parsed.pathname !== '/' || parsed.search !== '' || parsed.hash !== '') {
      return null;
    }
    // Undici's ProxyAgent decodes credentials with decodeURIComponent(); reject malformed %.
    decodeURIComponent(parsed.username);
    decodeURIComponent(parsed.password);
    const auth =
      parsed.username || parsed.password
        ? `${parsed.username}${parsed.password ? `:${parsed.password}` : ''}@`
        : '';
    return `${parsed.protocol}//${auth}${parsed.host}`;
  } catch {
    return null;
  }
}

/**
 * Build a `noProxy` list for `EnvHttpProxyAgent` that always bypasses local
 * loopback hosts (Ollama, LiteLLM, local preview port probes) while preserving
 * any user-supplied `no_proxy` / `NO_PROXY` entries.
 */
export function buildMergedNoProxy(envNoProxy?: string): string {
  const raw = envNoProxy ?? process.env['no_proxy'] ?? process.env['NO_PROXY'] ?? '';
  const seen = new Set<string>();
  const entries: string[] = [];
  for (const candidate of [...LOOPBACK_NO_PROXY, ...raw.split(/[,\s]+/)]) {
    const entry = candidate.trim();
    if (entry.length === 0) continue;
    const key = entry.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push(entry);
  }
  return entries.join(',');
}

function closeDispatcherSafely(dispatcher: Dispatcher | null): void {
  if (
    dispatcher === null ||
    dispatcher === baseDispatcher ||
    typeof dispatcher.close !== 'function'
  ) {
    return;
  }
  void dispatcher.close().catch((err: unknown) => {
    log.warn('dispatcher.close.fail', {
      message: err instanceof Error ? err.message : String(err),
    });
  });
}

function closeProxyPairSafely(pair: ProxyDispatcherPair | null): void {
  if (pair === null) return;
  closeDispatcherSafely(pair.strict);
  closeDispatcherSafely(pair.loose);
}

function createEnvProxyAgent(
  proxyUrl: string,
  noProxy: string,
  tlsBypass: boolean,
): EnvHttpProxyAgent {
  return new EnvHttpProxyAgent({
    httpProxy: proxyUrl,
    httpsProxy: proxyUrl,
    noProxy,
    ...(tlsBypass
      ? {
          connect: { rejectUnauthorized: false },
          requestTls: { rejectUnauthorized: false },
        }
      : {}),
  });
}

/**
 * Atomically transition `(activeProxyUrl, tlsBypassRefCount)` to the target
 * global undici dispatcher. Any new dispatcher is constructed BEFORE mutating
 * module state so a constructor failure can never poison `activeProxyUrl` or
 * leak `tlsBypassRefCount`.
 *
 * Strict and loose `EnvHttpProxyAgent` instances for the active
 * `(proxyUrl, noProxy)` tuple are cached as a pair so toggling `withTlsBypass`
 * does not close in-flight redirect-following dispatchers or drop keep-alive
 * pools. Old pairs are closed only when proxy settings change, clear, or shut down.
 */
function applyDispatcherState(nextProxyUrl: string | null, nextRefCount: number): void {
  if (nextProxyUrl === null && nextRefCount === 0) {
    const oldPair = proxyPair;
    proxyPair = null;
    activeProxyUrl = null;
    tlsBypassRefCount = 0;
    if (managedDispatcher !== null) {
      managedDispatcher = null;
      if (baseDispatcher !== null) setGlobalDispatcher(baseDispatcher);
    }
    closeProxyPairSafely(oldPair);
    return;
  }

  const capturedBase = baseDispatcher ?? getGlobalDispatcher();

  if (nextProxyUrl === null) {
    const target = looseDirectDispatcher ?? new Agent({ connect: { rejectUnauthorized: false } });
    const oldPair = proxyPair;
    baseDispatcher = capturedBase;
    looseDirectDispatcher = target;
    proxyPair = null;
    activeProxyUrl = null;
    tlsBypassRefCount = nextRefCount;
    if (managedDispatcher !== target) {
      managedDispatcher = target;
      setGlobalDispatcher(target);
    }
    closeProxyPairSafely(oldPair);
    return;
  }

  const tlsBypass = nextRefCount > 0;
  const noProxy = buildMergedNoProxy();
  const cacheKey = `${nextProxyUrl}|${noProxy}`;
  const reusablePair = proxyPair !== null && proxyPair.cacheKey === cacheKey ? proxyPair : null;
  const nextPair: ProxyDispatcherPair = reusablePair ?? {
    cacheKey,
    strict: null,
    loose: null,
  };

  // Allocate before committing any state so errors leave current state intact.
  const existingTarget = tlsBypass ? nextPair.loose : nextPair.strict;
  const target = existingTarget ?? createEnvProxyAgent(nextProxyUrl, noProxy, tlsBypass);

  if (tlsBypass) nextPair.loose = target;
  else nextPair.strict = target;

  const oldPair = reusablePair === null ? proxyPair : null;
  baseDispatcher = capturedBase;
  proxyPair = nextPair;
  activeProxyUrl = nextProxyUrl;
  tlsBypassRefCount = nextRefCount;

  if (managedDispatcher !== target) {
    managedDispatcher = target;
    setGlobalDispatcher(target);
  }
  closeProxyPairSafely(oldPair);
}

/**
 * Configure or clear the global undici proxy dispatcher while preserving any
 * active `withTlsBypass` override. Passing `null` clears any active proxy and
 * restores direct connections (or the loose direct agent if TLS bypass is active).
 */
export function setGlobalProxyUrl(proxyUrl: string | null): void {
  if (shuttingDown) return;
  if (proxyUrl === null) {
    applyDispatcherState(null, tlsBypassRefCount);
    return;
  }
  const normalized = parseHttpProxyUrl(proxyUrl);
  if (normalized === null) {
    throw new Error('Invalid HTTP(S) proxy URL');
  }
  applyDispatcherState(normalized, tlsBypassRefCount);
}

export function acquireTlsBypassDispatcher(): number {
  if (shuttingDown) return tlsBypassRefCount;
  applyDispatcherState(activeProxyUrl, tlsBypassRefCount + 1);
  return tlsBypassRefCount;
}

export function releaseTlsBypassDispatcher(): boolean {
  if (shuttingDown) return true;
  if (tlsBypassRefCount === 0) return false;
  const nextRefCount = tlsBypassRefCount - 1;
  try {
    applyDispatcherState(activeProxyUrl, nextRefCount);
  } catch (err) {
    log.error('dispatcher.release.fail', {
      message: err instanceof Error ? err.message : String(err),
    });
    tlsBypassRefCount = nextRefCount;
    if (nextRefCount === 0) {
      const oldPair = proxyPair;
      proxyPair = null;
      activeProxyUrl = null;
      managedDispatcher = null;
      if (baseDispatcher !== null) setGlobalDispatcher(baseDispatcher);
      closeProxyPairSafely(oldPair);
    }
  }
  return true;
}

export function getTlsBypassRefCount(): number {
  return tlsBypassRefCount;
}

/**
 * Gracefully close all undici dispatchers owned by this module on app shutdown
 * and restore the original global dispatcher.
 */
export async function shutdownNetworkDispatcher(): Promise<void> {
  shuttingDown = true;
  const toClose = new Set<Dispatcher>();
  for (const candidate of [
    managedDispatcher,
    looseDirectDispatcher,
    proxyPair?.strict ?? null,
    proxyPair?.loose ?? null,
  ]) {
    if (candidate !== null && candidate !== baseDispatcher) {
      toClose.add(candidate);
    }
  }
  const savedBase = baseDispatcher;
  const hadManaged = managedDispatcher !== null;

  managedDispatcher = null;
  looseDirectDispatcher = null;
  proxyPair = null;
  activeProxyUrl = null;
  tlsBypassRefCount = 0;

  if (hadManaged && savedBase !== null) {
    setGlobalDispatcher(savedBase);
  }

  await Promise.all(
    [...toClose].map(async (dispatcher) => {
      if (typeof dispatcher.close !== 'function') return;
      try {
        await dispatcher.close();
      } catch (err) {
        log.warn('dispatcher.shutdown.fail', {
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }),
  );
}

/** Test-only: reset dispatcher coordinator state between vitest cases. */
export function _resetNetworkDispatcherForTesting(): void {
  const toClose = new Set<Dispatcher>();
  for (const candidate of [
    managedDispatcher,
    looseDirectDispatcher,
    proxyPair?.strict ?? null,
    proxyPair?.loose ?? null,
  ]) {
    if (candidate !== null && candidate !== baseDispatcher) {
      toClose.add(candidate);
    }
  }
  const savedBase = baseDispatcher;
  const shouldRestore = managedDispatcher !== null && savedBase !== null;

  baseDispatcher = null;
  managedDispatcher = null;
  looseDirectDispatcher = null;
  proxyPair = null;
  activeProxyUrl = null;
  tlsBypassRefCount = 0;
  shuttingDown = false;

  if (shouldRestore) {
    setGlobalDispatcher(savedBase);
  }
  for (const dispatcher of toClose) {
    if (typeof dispatcher.close === 'function') {
      void dispatcher.close().catch(() => {});
    }
  }
}
