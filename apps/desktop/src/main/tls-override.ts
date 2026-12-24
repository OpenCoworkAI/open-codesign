import { getLogger } from './logger';
import {
  _resetNetworkDispatcherForTesting,
  acquireTlsBypassDispatcher,
  getTlsBypassRefCount,
  releaseTlsBypassDispatcher,
} from './network-dispatcher';

/**
 * Per-provider TLS verification bypass.
 *
 * Some users run open-codesign against internal OpenAI-compatible gateways
 * served with self-signed or private-CA certificates. Node 22's built-in fetch
 * is implemented by undici, which intentionally ignores
 * NODE_TLS_REJECT_UNAUTHORIZED. The only working bypass is to install a
 * dispatcher whose connect agent has rejectUnauthorized:false.
 *
 * This helper exposes a single high-order wrapper, withTlsBypass(enabled, fn).
 * Global undici dispatcher ownership is coordinated by `network-dispatcher.ts`
 * so TLS bypass composes cleanly with any user-configured HTTP(S) proxy and
 * concurrent proxy updates never clobber or roll back each other.
 *
 * Known concurrency window: while a bypass call is in flight, any other
 * outbound HTTPS request issued from the main process (including from
 * built-in providers or unrelated bypass-disabled providers) uses the loose
 * dispatcher too. In practice this is rare because the app issues serial
 * requests per user, but if the user manually parallelizes a strict
 * provider's request with a bypass-enabled provider's request, the strict
 * one will silently skip verification for the overlap. Documented in
 * docs/superpowers/specs/2026-05-23-tls-bypass-design.md §9.
 */

const log = getLogger('tls-override');

function acquireTlsBypass(): void {
  const refCount = acquireTlsBypassDispatcher();
  log.warn(`TLS verification bypassed for outbound request (refcount=${refCount})`);
}

function releaseTlsBypass(): void {
  if (!releaseTlsBypassDispatcher()) {
    // Defensive: a release without a matching acquire indicates a logic bug.
    // Logging surfaces it; do not throw because callers run inside finally
    // blocks and a throw here would mask the real error.
    log.error('releaseTlsBypass called with refcount already 0');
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
  _resetNetworkDispatcherForTesting();
}

/** Test-only: inspect refcount for assertions. */
export function _getTlsBypassRefCount(): number {
  return getTlsBypassRefCount();
}
