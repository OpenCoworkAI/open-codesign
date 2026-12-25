import {
  Agent,
  type Dispatcher,
  EnvHttpProxyAgent,
  getGlobalDispatcher,
  setGlobalDispatcher,
} from 'undici';
import { getLogger } from './logger';

/**
 * Outbound undici dispatcher coordination (HTTP(S) proxy + per-provider TLS
 * verification bypass).
 *
 * Node 22's built-in `fetch` is backed by undici, whose default global
 * dispatcher is a plain `Agent` that ignores `HTTP_PROXY` / `HTTPS_PROXY` and
 * `NODE_TLS_REJECT_UNAUTHORIZED`. Both outbound proxy routing and per-provider
 * self-signed TLS bypass therefore share ownership of the global dispatcher:
 *
 * - `setOutboundProxyUrl(proxyUrl)` installs an `EnvHttpProxyAgent` when an
 *   HTTP(S) proxy URL is configured, or restores the original direct dispatcher
 *   when cleared.
 * - `withTlsBypass(enabled, fn)` temporarily swaps in a loose dispatcher with
 *   `rejectUnauthorized: false` (preserving the configured proxy when active)
 *   and restores the base dispatcher on the n→0 refcount transition.
 *
 * Known concurrency window: while a bypass call is in flight, any other
 * outbound HTTPS request issued from the main process (including from
 * built-in providers or unrelated bypass-disabled providers) uses the loose
 * dispatcher too. Documented in
 * docs/superpowers/specs/2026-05-23-tls-bypass-design.md §9.
 */

const log = getLogger('tls-override');

let refCount = 0;
let activeProxyUrl = '';
let defaultGlobalDispatcher: Dispatcher | null = null;
let managedBaseDispatcher: Dispatcher | null = null;
let savedDispatcher: Dispatcher | null = null;
let looseDispatcher: Dispatcher | null = null;

function isSupportedProxyUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function closeDispatcherSafely(dispatcher: Dispatcher | null): void {
  if (dispatcher === null) return;
  const close = (dispatcher as { close?: () => Promise<void> }).close;
  if (typeof close === 'function') {
    void close.call(dispatcher).catch(() => undefined);
  }
}

function getLooseDispatcher(): Dispatcher {
  if (looseDispatcher === null) {
    if (activeProxyUrl.length > 0 && isSupportedProxyUrl(activeProxyUrl)) {
      looseDispatcher = new EnvHttpProxyAgent({
        httpProxy: activeProxyUrl,
        httpsProxy: activeProxyUrl,
        connect: { rejectUnauthorized: false },
        requestTls: { rejectUnauthorized: false },
      });
    } else {
      looseDispatcher = new Agent({ connect: { rejectUnauthorized: false } });
    }
  }
  return looseDispatcher;
}

/**
 * Configure the global undici dispatcher for outbound Node `fetch` calls.
 * Empty string restores the direct default dispatcher.
 */
export function setOutboundProxyUrl(proxyUrl: string): void {
  const cleanUrl = proxyUrl.trim();
  if (defaultGlobalDispatcher === null) {
    defaultGlobalDispatcher =
      refCount > 0 && savedDispatcher !== null ? savedDispatcher : getGlobalDispatcher();
  }

  let nextBase: Dispatcher;
  if (cleanUrl.length === 0) {
    activeProxyUrl = '';
    nextBase = defaultGlobalDispatcher;
  } else if (isSupportedProxyUrl(cleanUrl)) {
    activeProxyUrl = cleanUrl;
    nextBase = new EnvHttpProxyAgent({
      httpProxy: cleanUrl,
      httpsProxy: cleanUrl,
    });
  } else {
    log.warn('outbound.proxy.unsupported_scheme', {
      message: 'Node fetch proxy dispatcher supports http:// and https:// URLs only.',
    });
    activeProxyUrl = '';
    nextBase = defaultGlobalDispatcher;
  }

  const prevManaged = managedBaseDispatcher;
  const prevLoose = looseDispatcher;
  managedBaseDispatcher = nextBase === defaultGlobalDispatcher ? null : nextBase;
  looseDispatcher = null;

  if (refCount > 0) {
    savedDispatcher = nextBase;
    setGlobalDispatcher(getLooseDispatcher());
  } else {
    setGlobalDispatcher(nextBase);
  }

  if (prevManaged !== null && prevManaged !== nextBase) {
    closeDispatcherSafely(prevManaged);
  }
  if (prevLoose !== null) {
    closeDispatcherSafely(prevLoose);
  }
}

function acquireTlsBypass(): void {
  if (refCount === 0) {
    savedDispatcher = getGlobalDispatcher();
    setGlobalDispatcher(getLooseDispatcher());
  }
  refCount++;
  log.warn(`TLS verification bypassed for outbound request (refcount=${refCount})`);
}

function releaseTlsBypass(): void {
  if (refCount === 0) {
    // Defensive: a release without a matching acquire indicates a logic bug.
    // Logging surfaces it; do not throw because callers run inside finally
    // blocks and a throw here would mask the real error.
    log.error('releaseTlsBypass called with refcount already 0');
    return;
  }
  refCount--;
  if (refCount === 0) {
    if (savedDispatcher !== null) setGlobalDispatcher(savedDispatcher);
    savedDispatcher = null;
  }
}

export async function withTlsBypass<T>(enabled: boolean, fn: () => Promise<T>): Promise<T> {
  if (!enabled) return fn();
  acquireTlsBypass();
  try {
    return await fn();
  } finally {
    releaseTlsBypass();
  }
}

/** Test-only: reset module state between vitest cases. */
export function _resetTlsOverrideForTesting(): void {
  if (defaultGlobalDispatcher !== null) {
    setGlobalDispatcher(defaultGlobalDispatcher);
  }
  closeDispatcherSafely(managedBaseDispatcher);
  closeDispatcherSafely(looseDispatcher);
  refCount = 0;
  activeProxyUrl = '';
  defaultGlobalDispatcher = null;
  managedBaseDispatcher = null;
  savedDispatcher = null;
  looseDispatcher = null;
}

/** Test-only: inspect refcount for assertions. */
export function _getTlsBypassRefCount(): number {
  return refCount;
}
