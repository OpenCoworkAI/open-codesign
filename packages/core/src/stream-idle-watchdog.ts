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
 * Default per-event stream idle timeout (90s).
 *
 * Unlike total generation timeout (which defaults to 20 min for long multi-turn
 * designs), this watchdog resets on every SSE chunk (`start`, `thinking_delta`,
 * `text_delta`, `toolcall_delta`, etc.). Active long-running code generation
 * never trips it, while a silent half-open socket or stalled upstream gateway
 * aborts within 90s with a retryable `read timeout` error so `agent.ts`'s
 * transport retry loop can recover automatically.
 */
export const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 90_000;

/**
 * Default safety ceiling for pure chain-of-thought characters emitted with zero
 * visible text or tool calls in a single turn (~15k thinking tokens).
 * Prevents runaway reasoning loops from silently burning 65k+ tokens before
 * producing a single byte of output.
 */
export const DEFAULT_MAX_THINKING_CHARS_WITHOUT_OUTPUT = 48_000;

export function isRunawayThinkingError(errorMessage: string | undefined): boolean {
  return (
    typeof errorMessage === 'string' && errorMessage.toLowerCase().includes('runaway thinking')
  );
}

export type SimpleStreamFn = (
  model: Model<Api>,
  context: Context,
  options?: SimpleStreamOptions,
) => AssistantMessageEventStream | Promise<AssistantMessageEventStream>;

export interface StreamWatchdogOptions {
  idleTimeoutMs?: number | undefined;
  maxThinkingCharsWithoutOutput?: number | undefined;
  onStall?: ((info: { idleTimeoutMs: number; eventCount: number }) => void) | undefined;
  onRunawayThinking?:
    | ((info: {
        thinkingChars: number;
        limit: number;
        headSample: string;
        tailSample: string;
      }) => void)
    | undefined;
}

function makeAbortedMessage(
  model: { api: string; provider: string; id: string },
  stopReason: 'aborted' | 'error',
  errorMessage: string,
): AssistantMessage {
  return {
    role: 'assistant',
    content: [],
    api: model.api as AssistantMessage['api'],
    provider: model.provider as AssistantMessage['provider'],
    model: model.id,
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason,
    errorMessage,
    timestamp: Date.now(),
  };
}

export function wrapStreamWithIdleWatchdog(
  baseStreamFn: SimpleStreamFn,
  configOrTimeout: number | StreamWatchdogOptions = DEFAULT_STREAM_IDLE_TIMEOUT_MS,
  legacyOnStall?: (info: { idleTimeoutMs: number; eventCount: number }) => void,
): SimpleStreamFn {
  const opts: StreamWatchdogOptions =
    typeof configOrTimeout === 'number'
      ? { idleTimeoutMs: configOrTimeout, onStall: legacyOnStall }
      : configOrTimeout;

  const idleTimeoutMs = opts.idleTimeoutMs ?? DEFAULT_STREAM_IDLE_TIMEOUT_MS;
  const maxThinkingChars =
    opts.maxThinkingCharsWithoutOutput ?? DEFAULT_MAX_THINKING_CHARS_WITHOUT_OUTPUT;

  const idleEnabled = Number.isFinite(idleTimeoutMs) && idleTimeoutMs > 0;
  const thinkingGuardEnabled = Number.isFinite(maxThinkingChars) && maxThinkingChars > 0;

  if (!idleEnabled && !thinkingGuardEnabled) {
    return baseStreamFn;
  }

  return (model, context, options) => {
    const out = createAssistantMessageEventStream();
    const childController = new AbortController();
    const parentSignal = options?.signal;

    const onParentAbort = () => {
      childController.abort(parentSignal?.reason);
    };
    if (parentSignal) {
      if (parentSignal.aborted) {
        childController.abort(parentSignal.reason);
      } else {
        parentSignal.addEventListener('abort', onParentAbort, { once: true });
      }
    }

    let settled = false;
    let eventCount = 0;
    let thinkingChars = 0;
    let thinkingHead = '';
    let thinkingTail = '';
    let hasOutput = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const failTerminal = (stopReason: 'aborted' | 'error', message: string) => {
      if (settled) return;
      settled = true;
      clearTimer();
      out.push({
        type: 'error',
        reason: stopReason,
        error: makeAbortedMessage(model, stopReason, message),
      });
    };

    const armTimer = () => {
      clearTimer();
      if (!idleEnabled || settled) return;
      timer = setTimeout(() => {
        if (settled || parentSignal?.aborted) return;
        const seconds = Math.max(1, Math.round(idleTimeoutMs / 1000));
        const message = `Stream read timeout: no events received for ${seconds}s`;
        opts.onStall?.({ idleTimeoutMs, eventCount });
        childController.abort(new Error(message));
        failTerminal('aborted', message);
      }, idleTimeoutMs);
    };

    armTimer();

    void (async () => {
      try {
        const inner = await baseStreamFn(model, context, {
          ...options,
          signal: childController.signal,
        });
        for await (const event of inner as AsyncIterable<AssistantMessageEvent>) {
          if (settled) break;
          eventCount += 1;
          if (event.type === 'done' || event.type === 'error') {
            settled = true;
            clearTimer();
            out.push(event);
            break;
          }
          if (
            event.type === 'text_delta' ||
            event.type === 'toolcall_start' ||
            event.type === 'toolcall_delta'
          ) {
            hasOutput = true;
          } else if (
            thinkingGuardEnabled &&
            !hasOutput &&
            event.type === 'thinking_delta' &&
            typeof event.delta === 'string'
          ) {
            thinkingChars += event.delta.length;
            if (thinkingHead.length < 400) {
              thinkingHead += event.delta.slice(0, 400 - thinkingHead.length);
            }
            thinkingTail = (thinkingTail + event.delta).slice(-400);
            if (thinkingChars >= maxThinkingChars) {
              const message = `Stream read timeout: runaway thinking exceeded ${maxThinkingChars} chars without output`;
              opts.onRunawayThinking?.({
                thinkingChars,
                limit: maxThinkingChars,
                headSample: thinkingHead,
                tailSample: thinkingTail,
              });
              childController.abort(new Error(message));
              failTerminal('aborted', message);
              break;
            }
          }
          armTimer();
          out.push(event);
        }
        if (!settled) {
          failTerminal('error', 'Stream ended unexpectedly before terminal event');
        }
      } catch (err) {
        if (!settled) {
          const message = err instanceof Error ? err.message : String(err);
          failTerminal(childController.signal.aborted ? 'aborted' : 'error', message);
        }
      } finally {
        clearTimer();
        parentSignal?.removeEventListener('abort', onParentAbort);
      }
    })();

    return out;
  };
}
