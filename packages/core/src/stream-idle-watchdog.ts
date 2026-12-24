import type { StreamFn } from '@earendil-works/pi-agent-core';
import {
  type Api,
  type AssistantMessage,
  type AssistantMessageEvent,
  type AssistantMessageEventStream,
  type Context,
  createAssistantMessageEventStream,
  type Model,
  type SimpleStreamOptions,
} from '@earendil-works/pi-ai';

/**
 * Default per-event stream idle timeout (90s) once substantive SSE or native
 * provider events are flowing.
 *
 * Resets on every SSE event and native provider event so long-running active
 * generation never trips it, while a silent half-open socket or stalled cloud
 * gateway aborts cleanly with a retryable `read timeout` error.
 */
export const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 90_000;

/**
 * Default first-event (TTFT) timeout (180s) before the first substantive
 * content/thinking/tool/server-tool event arrives, giving large prompts and
 * silent pre-token reasoning phases room to start while still catching hung
 * gateways far earlier than a 20m run timeout.
 */
export const DEFAULT_STREAM_FIRST_EVENT_TIMEOUT_MS = 180_000;

/**
 * Sentinel matching `generationRequestTimeoutMs(0)` (2^31 - 1 ms) when the user
 * explicitly disables generation timeouts (e.g. overnight runs).
 */
export const DISABLED_REQUEST_TIMEOUT_THRESHOLD_MS = 2_147_483_647;

export type StreamIdleStallPhase = 'ttft' | 'stream';

export interface StreamIdleStallInfo {
  idleTimeoutMs: number;
  eventCount: number;
  phase: StreamIdleStallPhase;
}

export interface StreamIdleWatchdogOptions {
  /** Inter-event idle timeout once streaming events begin. */
  idleTimeoutMs?: number | undefined;
  /** Time-to-first-event timeout before the first substantive event arrives. */
  firstEventTimeoutMs?: number | undefined;
  /** Diagnostic hook invoked after a stall aborts the stream (errors ignored). */
  onStall?: ((info: StreamIdleStallInfo) => void) | undefined;
}

export type SyncStreamFn = (
  model: Model<Api>,
  context: Context,
  options?: SimpleStreamOptions,
) => AssistantMessageEventStream;

const PRE_TOKEN_NATIVE_EVENT_TYPES = new Set([
  'message_start',
  'response.created',
  'response.in_progress',
  'response.queued',
]);

function isPreTokenNativeEvent(event: unknown): boolean {
  if (typeof event !== 'object' || event === null) return false;
  const type = (event as Record<string, unknown>)['type'];
  return typeof type === 'string' && PRE_TOKEN_NATIVE_EVENT_TYPES.has(type);
}

export function isLoopbackBaseUrl(baseUrl: string | undefined): boolean {
  if (!baseUrl) return false;
  try {
    const rawHost = new URL(baseUrl).hostname.toLowerCase();
    const unbracketed =
      rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost;
    const host = unbracketed.endsWith('.') ? unbracketed.slice(0, -1) : unbracketed;
    return (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host === '::1' ||
      host === '::' ||
      host === '0.0.0.0' ||
      host === '::ffff:0:0' ||
      /^127(?:\.\d{1,3}){3}$/.test(host) ||
      /^::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}$/.test(host)
    );
  } catch {
    return false;
  }
}

/**
 * Compute watchdog thresholds for a request, returning `undefined` when the
 * watchdog should stay off (loopback local-model endpoints or explicitly
 * disabled generation timeouts). Invalid non-finite/negative values fall back
 * to defaults instead of silently disabling protection.
 */
export function resolveStreamWatchdogTimeouts(
  requestTimeoutMs: number | undefined,
  baseUrl: string | undefined,
): { idleTimeoutMs: number; firstEventTimeoutMs: number } | undefined {
  if (isLoopbackBaseUrl(baseUrl)) return undefined;
  if (requestTimeoutMs !== undefined && Number.isFinite(requestTimeoutMs)) {
    if (requestTimeoutMs === 0 || requestTimeoutMs >= DISABLED_REQUEST_TIMEOUT_THRESHOLD_MS) {
      return undefined;
    }
    if (requestTimeoutMs > 0) {
      return {
        idleTimeoutMs: Math.min(DEFAULT_STREAM_IDLE_TIMEOUT_MS, requestTimeoutMs),
        firstEventTimeoutMs: Math.min(DEFAULT_STREAM_FIRST_EVENT_TIMEOUT_MS, requestTimeoutMs),
      };
    }
  }
  return {
    idleTimeoutMs: DEFAULT_STREAM_IDLE_TIMEOUT_MS,
    firstEventTimeoutMs: DEFAULT_STREAM_FIRST_EVENT_TIMEOUT_MS,
  };
}

function cloneUsage(usage: AssistantMessage['usage']): AssistantMessage['usage'] {
  return {
    ...usage,
    cost: { ...usage.cost },
  };
}

function emptyUsage(): AssistantMessage['usage'] {
  return {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  };
}

function usageTokenMass(usage: AssistantMessage['usage']): number {
  const sum = usage.input + usage.output + usage.cacheRead + usage.cacheWrite;
  return Math.max(usage.totalTokens, sum);
}

function pickBestUsage(
  a: AssistantMessage['usage'] | undefined,
  b: AssistantMessage['usage'] | undefined,
): AssistantMessage['usage'] | undefined {
  if (!a) return b;
  if (!b) return a;
  const massA = usageTokenMass(a);
  const massB = usageTokenMass(b);
  if (massB !== massA) return massB > massA ? b : a;
  return b.cost.total > a.cost.total ? b : a;
}

function reasonToMessage(reason: unknown, fallback: string): string {
  if (reason instanceof Error && reason.message.trim().length > 0) return reason.message;
  if (typeof reason === 'string' && reason.trim().length > 0) return reason;
  return fallback;
}

function makeTerminalMessage(
  model: Model<Api>,
  stopReason: 'aborted' | 'error',
  errorMessage: string,
  usage: AssistantMessage['usage'] | undefined,
): AssistantMessage {
  return {
    role: 'assistant',
    content: [],
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage: usage ? cloneUsage(usage) : emptyUsage(),
    stopReason,
    errorMessage,
    timestamp: Date.now(),
  };
}

function normalizePositiveTimeout(value: number | undefined, fallback: number): number | undefined {
  if (value === undefined) return fallback;
  if (value === 0) return undefined;
  if (!Number.isFinite(value) || value < 0) return fallback;
  return value;
}

export function wrapStreamWithIdleWatchdog(
  baseStreamFn: StreamFn,
  options: StreamIdleWatchdogOptions = {},
): SyncStreamFn {
  const idleTimeoutMs = normalizePositiveTimeout(
    options.idleTimeoutMs,
    DEFAULT_STREAM_IDLE_TIMEOUT_MS,
  );

  if (idleTimeoutMs === undefined) {
    return (model, context, streamOptions) => {
      try {
        const result = baseStreamFn(model, context, streamOptions);
        if (!(result instanceof Promise)) return result;
        const out = createAssistantMessageEventStream();
        void result
          .then(async (inner) => {
            let sawTerminal = false;
            for await (const event of inner as AsyncIterable<AssistantMessageEvent>) {
              if (event.type === 'done' || event.type === 'error') sawTerminal = true;
              out.push(event);
            }
            if (!sawTerminal) {
              const aborted = Boolean(streamOptions?.signal?.aborted);
              const stopReason = aborted ? 'aborted' : 'error';
              const msg = aborted
                ? reasonToMessage(streamOptions?.signal?.reason, 'Request aborted')
                : 'Stream ended unexpectedly before terminal event';
              out.push({
                type: 'error',
                reason: stopReason,
                error: makeTerminalMessage(model, stopReason, msg, undefined),
              });
            }
            out.end();
          })
          .catch((err) => {
            const aborted = Boolean(streamOptions?.signal?.aborted);
            const stopReason = aborted ? 'aborted' : 'error';
            const msg = err instanceof Error ? err.message : String(err);
            out.push({
              type: 'error',
              reason: stopReason,
              error: makeTerminalMessage(model, stopReason, msg, undefined),
            });
            out.end();
          });
        return out;
      } catch (err) {
        const out = createAssistantMessageEventStream();
        const aborted = Boolean(streamOptions?.signal?.aborted);
        const stopReason = aborted ? 'aborted' : 'error';
        const msg = err instanceof Error ? err.message : String(err);
        out.push({
          type: 'error',
          reason: stopReason,
          error: makeTerminalMessage(model, stopReason, msg, undefined),
        });
        out.end();
        return out;
      }
    };
  }

  const ttftFallback =
    options.idleTimeoutMs === undefined ? DEFAULT_STREAM_FIRST_EVENT_TIMEOUT_MS : idleTimeoutMs;
  const firstEventTimeoutMs = normalizePositiveTimeout(options.firstEventTimeoutMs, ttftFallback);
  const ttftTimeoutMs = firstEventTimeoutMs ?? idleTimeoutMs;

  return (model, context, streamOptions) => {
    const out = createAssistantMessageEventStream();
    const parentSignal = streamOptions?.signal;

    // Already aborted on entry: settle immediately without arming timers or
    // starting an upstream request.
    if (parentSignal?.aborted) {
      out.push({
        type: 'error',
        reason: 'aborted',
        error: makeTerminalMessage(
          model,
          'aborted',
          reasonToMessage(parentSignal.reason, 'Request aborted'),
          undefined,
        ),
      });
      out.end();
      return out;
    }

    const childController = new AbortController();
    let settled = false;
    let eventCount = 0;
    let hasStreamActivity = false;
    let activePayloadHooks = 0;
    // Retain both a live reference to the latest partial AssistantMessage (so
    // in-place `output.usage` writes by pi-ai after `onNativeEvent` / `start`
    // are captured on stall/abort) and a cloned high-water snapshot (so a
    // subsequent zero-overwrite cannot erase previously billed usage).
    let lastPartial: AssistantMessage | undefined;
    let highWaterUsage: AssistantMessage['usage'] | undefined;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let innerIterator: AsyncIterator<AssistantMessageEvent> | null = null;

    const recordPartial = (partial: AssistantMessage | undefined) => {
      if (!partial) return;
      lastPartial = partial;
      if (partial.usage) {
        const best = pickBestUsage(highWaterUsage, partial.usage);
        if (best) highWaterUsage = cloneUsage(best);
      }
    };

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const cleanup = () => {
      clearTimer();
      parentSignal?.removeEventListener('abort', onParentAbort);
    };

    const closeIteratorBestEffort = () => {
      const iterator = innerIterator;
      innerIterator = null;
      if (iterator?.return) {
        void Promise.resolve()
          .then(() => iterator.return?.())
          .catch(() => {});
      }
    };

    const settleWithError = (
      stopReason: 'aborted' | 'error',
      message: string,
      abortChildReason?: unknown,
    ) => {
      if (settled) return;
      settled = true;
      cleanup();
      const resolvedUsage = pickBestUsage(highWaterUsage, lastPartial?.usage);
      out.push({
        type: 'error',
        reason: stopReason,
        error: makeTerminalMessage(model, stopReason, message, resolvedUsage),
      });
      out.end();
      if (abortChildReason !== undefined && !childController.signal.aborted) {
        childController.abort(abortChildReason);
      }
      closeIteratorBestEffort();
    };

    const onParentAbort = () => {
      const reason = parentSignal?.reason;
      const message = reasonToMessage(reason, 'Request aborted');
      settleWithError('aborted', message, reason ?? new Error(message));
    };

    parentSignal?.addEventListener('abort', onParentAbort, { once: true });

    const armTimer = () => {
      clearTimer();
      if (settled || activePayloadHooks > 0 || parentSignal?.aborted) return;
      const phase: StreamIdleStallPhase = hasStreamActivity ? 'stream' : 'ttft';
      const activeTimeoutMs = phase === 'stream' ? idleTimeoutMs : ttftTimeoutMs;
      timer = setTimeout(() => {
        timer = null;
        if (settled || activePayloadHooks > 0 || parentSignal?.aborted) return;
        const seconds = Math.max(1, Math.round(activeTimeoutMs / 1000));
        const message = `Stream read timeout: no events received for ${seconds}s`;
        settleWithError('aborted', message, new Error(message));
        try {
          options.onStall?.({ idleTimeoutMs: activeTimeoutMs, eventCount, phase });
        } catch {
          // Observer failures must never surface as unhandled timer exceptions.
        }
      }, activeTimeoutMs);
    };

    armTimer();

    const wrappedOptions: SimpleStreamOptions = {
      ...streamOptions,
      signal: childController.signal,
      ...(streamOptions?.onPayload !== undefined
        ? {
            onPayload: async (payload, target) => {
              if (settled || childController.signal.aborted) {
                throw new Error(reasonToMessage(childController.signal.reason, 'Request aborted'));
              }
              activePayloadHooks += 1;
              clearTimer();
              try {
                const nextPayload = await streamOptions.onPayload?.(payload, target);
                if (settled || childController.signal.aborted) {
                  throw new Error(
                    reasonToMessage(childController.signal.reason, 'Request aborted'),
                  );
                }
                return nextPayload;
              } finally {
                activePayloadHooks -= 1;
                if (!settled && activePayloadHooks === 0) armTimer();
              }
            },
          }
        : {}),
      onResponse: async (response, target) => {
        if (settled || childController.signal.aborted) return;
        if (activePayloadHooks === 0) armTimer();
        try {
          return await streamOptions?.onResponse?.(response, target);
        } finally {
          if (!settled && activePayloadHooks === 0) armTimer();
        }
      },
      onNativeEvent: async (event, output) => {
        if (settled || childController.signal.aborted) return;
        recordPartial(output);
        if (!isPreTokenNativeEvent(event)) {
          hasStreamActivity = true;
        }
        if (activePayloadHooks === 0) armTimer();
        try {
          return await streamOptions?.onNativeEvent?.(event, output);
        } finally {
          if (!settled && activePayloadHooks === 0) armTimer();
        }
      },
    };

    void (async () => {
      try {
        const maybeInner = baseStreamFn(model, context, wrappedOptions);
        const inner = maybeInner instanceof Promise ? await maybeInner : maybeInner;
        const iterator = (inner as AsyncIterable<AssistantMessageEvent>)[Symbol.asyncIterator]();
        if (settled) {
          void Promise.resolve()
            .then(() => iterator.return?.())
            .catch(() => {});
          return;
        }
        innerIterator = iterator;
        while (!settled) {
          const step = await iterator.next();
          if (settled) break;
          if (step.done) break;
          const event = step.value;
          if (event.type === 'done' || event.type === 'error') {
            settled = true;
            cleanup();
            out.push(event);
            out.end();
            closeIteratorBestEffort();
            return;
          }
          eventCount += 1;
          if (event.type !== 'start') {
            hasStreamActivity = true;
          }
          if ('partial' in event) {
            recordPartial(event.partial);
          }
          armTimer();
          out.push(event);
        }
        if (!settled) {
          if (parentSignal?.aborted || childController.signal.aborted) {
            const reason = parentSignal?.aborted
              ? parentSignal.reason
              : childController.signal.reason;
            settleWithError('aborted', reasonToMessage(reason, 'Request aborted'));
          } else {
            settleWithError('error', 'Stream ended unexpectedly before terminal event');
          }
        }
      } catch (err) {
        if (!settled) {
          const aborted = Boolean(parentSignal?.aborted || childController.signal.aborted);
          const message = err instanceof Error ? err.message : String(err);
          settleWithError(aborted ? 'aborted' : 'error', message);
        }
      } finally {
        cleanup();
      }
    })();

    return out;
  };
}
