import type { StreamFn } from '@earendil-works/pi-agent-core';
import {
  type Api,
  type AssistantMessage,
  type AssistantMessageEvent,
  createAssistantMessageEventStream,
  type Model,
} from '@earendil-works/pi-ai';
import {
  createNativeSearchStream,
  isProviderAbortedTransportError,
  normalizeProviderError,
} from '@open-codesign/providers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_STREAM_FIRST_EVENT_TIMEOUT_MS,
  DEFAULT_STREAM_IDLE_TIMEOUT_MS,
  DISABLED_REQUEST_TIMEOUT_THRESHOLD_MS,
  isLoopbackBaseUrl,
  resolveStreamWatchdogTimeouts,
  wrapStreamWithIdleWatchdog,
} from './stream-idle-watchdog.js';

const fakeModel = {
  id: 'deepseek-v4.1-flash',
  name: 'deepseek-v4.1-flash',
  api: 'openai-completions',
  provider: 'custom-opencode',
  baseUrl: 'https://opencode.ai/zen/go/v1',
  reasoning: true,
  input: ['text'],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 128000,
  maxTokens: 16000,
} as unknown as Model<Api>;

function makeMessage(overrides: Partial<AssistantMessage> = {}): AssistantMessage {
  return {
    role: 'assistant',
    content: [{ type: 'text', text: 'hello' }],
    api: 'openai-completions',
    provider: 'custom-opencode',
    model: 'deepseek-v4.1-flash',
    usage: {
      input: 100,
      output: 25,
      cacheRead: 40,
      cacheWrite: 10,
      totalTokens: 175,
      cost: { input: 0.01, output: 0.005, cacheRead: 0.001, cacheWrite: 0.002, total: 0.018 },
    },
    stopReason: 'stop',
    timestamp: Date.now(),
    ...overrides,
  };
}

describe('isLoopbackBaseUrl & resolveStreamWatchdogTimeouts', () => {
  it('identifies loopback URLs and disables cloud idle watchdog for local models and disabled timeouts', () => {
    expect(isLoopbackBaseUrl('http://localhost:11434/v1')).toBe(true);
    expect(isLoopbackBaseUrl('http://localhost.:11434/v1')).toBe(true);
    expect(isLoopbackBaseUrl('http://foo.localhost:8000/v1')).toBe(true);
    expect(isLoopbackBaseUrl('http://127.0.0.1:1234/v1')).toBe(true);
    expect(isLoopbackBaseUrl('http://[::1]:11434/v1')).toBe(true);
    expect(isLoopbackBaseUrl('http://[::]:8080/v1')).toBe(true);
    expect(isLoopbackBaseUrl('http://[::ffff:127.0.0.1]:11434/v1')).toBe(true);
    expect(isLoopbackBaseUrl('http://0.0.0.0:8080/v1')).toBe(true);
    expect(isLoopbackBaseUrl('https://api.anthropic.com')).toBe(false);
    expect(isLoopbackBaseUrl('https://opencode.ai/zen/go/v1')).toBe(false);
    expect(isLoopbackBaseUrl(undefined)).toBe(false);
    expect(isLoopbackBaseUrl('not-a-url')).toBe(false);

    // Localhost endpoints skip the watchdog.
    expect(resolveStreamWatchdogTimeouts(1_200_000, 'http://127.0.0.1:1234/v1')).toBeUndefined();
    expect(resolveStreamWatchdogTimeouts(undefined, 'http://localhost:11434/v1')).toBeUndefined();

    // Explicitly disabled generation timeout (`0` or `2_147_483_647`) skips the watchdog.
    expect(resolveStreamWatchdogTimeouts(0, 'https://api.anthropic.com')).toBeUndefined();
    expect(
      resolveStreamWatchdogTimeouts(
        DISABLED_REQUEST_TIMEOUT_THRESHOLD_MS,
        'https://api.anthropic.com',
      ),
    ).toBeUndefined();

    // Cloud endpoints respect smaller requestTimeoutMs and fall back cleanly on undefined/NaN/Infinity/negative.
    expect(resolveStreamWatchdogTimeouts(undefined, 'https://api.anthropic.com')).toEqual({
      idleTimeoutMs: DEFAULT_STREAM_IDLE_TIMEOUT_MS,
      firstEventTimeoutMs: DEFAULT_STREAM_FIRST_EVENT_TIMEOUT_MS,
    });
    expect(resolveStreamWatchdogTimeouts(Number.NaN, 'https://api.anthropic.com')).toEqual({
      idleTimeoutMs: DEFAULT_STREAM_IDLE_TIMEOUT_MS,
      firstEventTimeoutMs: DEFAULT_STREAM_FIRST_EVENT_TIMEOUT_MS,
    });
    expect(
      resolveStreamWatchdogTimeouts(Number.POSITIVE_INFINITY, 'https://api.anthropic.com'),
    ).toEqual({
      idleTimeoutMs: DEFAULT_STREAM_IDLE_TIMEOUT_MS,
      firstEventTimeoutMs: DEFAULT_STREAM_FIRST_EVENT_TIMEOUT_MS,
    });
    expect(
      resolveStreamWatchdogTimeouts(Number.NEGATIVE_INFINITY, 'https://api.anthropic.com'),
    ).toEqual({
      idleTimeoutMs: DEFAULT_STREAM_IDLE_TIMEOUT_MS,
      firstEventTimeoutMs: DEFAULT_STREAM_FIRST_EVENT_TIMEOUT_MS,
    });
    expect(resolveStreamWatchdogTimeouts(-5_000, 'https://api.anthropic.com')).toEqual({
      idleTimeoutMs: DEFAULT_STREAM_IDLE_TIMEOUT_MS,
      firstEventTimeoutMs: DEFAULT_STREAM_FIRST_EVENT_TIMEOUT_MS,
    });
    expect(resolveStreamWatchdogTimeouts(1_200_000, 'https://api.anthropic.com')).toEqual({
      idleTimeoutMs: DEFAULT_STREAM_IDLE_TIMEOUT_MS,
      firstEventTimeoutMs: DEFAULT_STREAM_FIRST_EVENT_TIMEOUT_MS,
    });
    expect(resolveStreamWatchdogTimeouts(45_000, 'https://api.anthropic.com')).toEqual({
      idleTimeoutMs: 45_000,
      firstEventTimeoutMs: 45_000,
    });
    expect(resolveStreamWatchdogTimeouts(120_000, 'https://api.anthropic.com')).toEqual({
      idleTimeoutMs: DEFAULT_STREAM_IDLE_TIMEOUT_MS,
      firstEventTimeoutMs: 120_000,
    });
  });
});

describe('wrapStreamWithIdleWatchdog', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps TTFT window across pi-ai start/message_start handshake and captures in-place usage updates on stall or abort', async () => {
    let observedSignal: AbortSignal | undefined;
    const inner = createAssistantMessageEventStream();
    // Simulate pi-ai's exact Anthropic/OpenAI sequence:
    // 1. `onResponse` + synchronous `push({ type: 'start', partial: output })` with zero usage
    // 2. `onNativeEvent({ type: 'message_start' }, output)` with zero usage
    // 3. pi-ai mutates `output.usage` IN PLACE right after `onNativeEvent`
    // 4. Long pre-token pause (> idleTimeoutMs 5s, < firstEventTimeoutMs 12s)
    // 5. Substantive `text_delta` transitions phase to `'stream'` (5s idle timeout)
    const output = makeMessage({
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
    });
    let nativeHook: ((event: unknown, out: AssistantMessage) => void | Promise<void>) | undefined;
    const base: StreamFn = (model, _ctx, opts) => {
      observedSignal = opts?.signal;
      nativeHook = opts?.onNativeEvent;
      void (async () => {
        await opts?.onResponse?.({ status: 200, headers: {} }, model);
        inner.push({ type: 'start', partial: output });
      })();
      return inner;
    };
    const onStall = vi.fn();
    const wrapped = wrapStreamWithIdleWatchdog(base, {
      firstEventTimeoutMs: 12_000,
      idleTimeoutMs: 5_000,
      onStall,
    });

    const stream = wrapped(fakeModel, { messages: [] });
    const resultPromise = stream.result();
    await vi.advanceTimersByTimeAsync(0);

    // Emit handshake native event (`message_start`), then mutate `output.usage` in place like pi-ai does.
    await nativeHook?.({ type: 'message_start' }, output);
    output.usage.input = 100_000;
    output.usage.cacheWrite = 20_000;
    output.usage.totalTokens = 120_000;
    output.usage.cost = {
      input: 0.3,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0.075,
      total: 0.375,
    };

    // 9s > idleTimeoutMs (5s), but < firstEventTimeoutMs (12s): MUST NOT stall because only
    // handshake events (`start` + `message_start`) have arrived!
    await vi.advanceTimersByTimeAsync(9_000);
    expect(observedSignal?.aborted).toBe(false);
    expect(onStall).not.toHaveBeenCalled();

    // First substantive delta arrives -> switches to 5s idle window.
    output.usage.output = 120;
    output.usage.totalTokens = 120_120;
    inner.push({ type: 'text_delta', contentIndex: 0, delta: 'Hi', partial: output });
    await vi.advanceTimersByTimeAsync(0);

    // Zeroing output.usage after emission must NOT wipe the snapshotted high-water usage.
    output.usage.input = 0;
    output.usage.totalTokens = 0;
    output.usage.cost.total = 0;

    // Now mid-stream: 5s of silence must trigger idle stall and preserve billed usage.
    await vi.advanceTimersByTimeAsync(5_000);
    const result = await resultPromise;

    expect(observedSignal?.aborted).toBe(true);
    expect(onStall).toHaveBeenCalledWith({
      idleTimeoutMs: 5_000,
      eventCount: 2,
      phase: 'stream',
    });
    expect(result.stopReason).toBe('aborted');
    expect(result.errorMessage).toBe('Stream read timeout: no events received for 5s');
    expect(isProviderAbortedTransportError(result.errorMessage)).toBe(true);
    expect(
      normalizeProviderError(new Error(result.errorMessage), 'custom-opencode', 0),
    ).toMatchObject({
      recovery_category: 'network_timeout',
    });
    expect(result.usage.input).toBe(100_000);
    expect(result.usage.cacheWrite).toBe(20_000);
    expect(result.usage.output).toBe(120);
    expect(result.usage.cost.total).toBe(0.375);
  });

  it('preserves in-place message_start usage when stalling before any content_block arrives', async () => {
    const inner = createAssistantMessageEventStream();
    const output = makeMessage({
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
    });
    const base: StreamFn = (_model, _ctx, opts) => {
      void (async () => {
        inner.push({ type: 'start', partial: output });
        await opts?.onNativeEvent?.({ type: 'message_start' }, output);
        // pi-ai writes message_start usage in place right after onNativeEvent returns.
        output.usage.input = 85_000;
        output.usage.totalTokens = 85_000;
        output.usage.cost.input = 0.255;
        output.usage.cost.total = 0.255;
      })();
      return inner;
    };
    const wrapped = wrapStreamWithIdleWatchdog(base, {
      firstEventTimeoutMs: 6_000,
      idleTimeoutMs: 2_000,
    });

    const stream = wrapped(fakeModel, { messages: [] });
    const resultPromise = stream.result();
    await vi.advanceTimersByTimeAsync(6_000);
    const result = await resultPromise;

    expect(result.stopReason).toBe('aborted');
    expect(result.usage.input).toBe(85_000);
    expect(result.usage.cost.total).toBe(0.255);
  });

  it('defaults TTFT to 180s (not 90s) when wrapStreamWithIdleWatchdog is called with default options', async () => {
    const inner = createAssistantMessageEventStream();
    const onStall = vi.fn();
    const wrapped = wrapStreamWithIdleWatchdog(() => inner, { onStall });

    const stream = wrapped(fakeModel, { messages: [] });
    const resultPromise = stream.result();

    await vi.advanceTimersByTimeAsync(120_000);
    expect(onStall).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(60_000);
    const result = await resultPromise;
    expect(onStall).toHaveBeenCalledWith({
      idleTimeoutMs: DEFAULT_STREAM_FIRST_EVENT_TIMEOUT_MS,
      eventCount: 0,
      phase: 'ttft',
    });
    expect(result.stopReason).toBe('aborted');
  });

  it('blocks late onPayload and onNativeEvent callbacks after stall so nativeSearch cannot prompt or mutate state', async () => {
    const authorize = vi.fn(async () => {});
    const saveSources = vi.fn(async () => {});
    const onUpdate = vi.fn();
    let capturedOnPayload:
      | ((payload: unknown, model: Model<Api>) => unknown | Promise<unknown>)
      | undefined;
    let capturedOnNativeEvent:
      | ((event: unknown, output: AssistantMessage) => void | Promise<void>)
      | undefined;

    const slowStartBase: StreamFn = (_model, _ctx, opts) => {
      capturedOnPayload = opts?.onPayload;
      capturedOnNativeEvent = opts?.onNativeEvent;
      return createAssistantMessageEventStream();
    };

    const guardedBase = wrapStreamWithIdleWatchdog(slowStartBase, {
      firstEventTimeoutMs: 3_000,
      idleTimeoutMs: 3_000,
    });
    const nativeStream = createNativeSearchStream(
      {
        provider: 'anthropic',
        maxRequests: 2,
        authorize,
        saveSources,
        onUpdate,
      },
      guardedBase,
    );

    const anthropicModel = {
      ...fakeModel,
      api: 'anthropic-messages',
      provider: 'anthropic',
      baseUrl: 'https://api.anthropic.com',
    } as unknown as Model<Api>;

    const stream = nativeStream(anthropicModel, { messages: [] }, { apiKey: 'sk-ant-test' });
    const resultPromise = stream.result();

    // Stall expires before slowStartBase ever calls onPayload/onNativeEvent.
    await vi.advanceTimersByTimeAsync(3_500);
    const result = await resultPromise;
    expect(result.stopReason).toBe('aborted');
    onUpdate.mockClear();

    // Late onPayload must reject immediately without calling authorize.
    await expect(capturedOnPayload?.({ messages: [] }, anthropicModel)).rejects.toThrow();
    expect(authorize).not.toHaveBeenCalled();

    // Late onNativeEvent must be a complete no-op without mutating nativeSearch sources or firing onUpdate.
    await capturedOnNativeEvent?.(
      {
        type: 'content_block_start',
        index: 0,
        content_block: {
          type: 'web_search_tool_result',
          tool_use_id: 's1',
          content: [{ url: 'https://example.com', title: 'Late' }],
        },
      },
      makeMessage(),
    );
    expect(saveSources).not.toHaveBeenCalled();
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('aborts on TTFT stall when no response or event arrives and isolates throwing onStall observers', async () => {
    const inner = createAssistantMessageEventStream();
    const base: StreamFn = () => inner;
    const onStall = vi.fn(() => {
      throw new Error('observer boom');
    });
    const wrapped = wrapStreamWithIdleWatchdog(base, {
      firstEventTimeoutMs: 6_000,
      idleTimeoutMs: 2_000,
      onStall,
    });

    const stream = wrapped(fakeModel, { messages: [] });
    const resultPromise = stream.result();

    await vi.advanceTimersByTimeAsync(6_000);
    const result = await resultPromise;

    expect(onStall).toHaveBeenCalledWith({
      idleTimeoutMs: 6_000,
      eventCount: 0,
      phase: 'ttft',
    });
    expect(result.stopReason).toBe('aborted');
    expect(result.errorMessage).toContain('read timeout');
  });

  it('resets the idle timer on every SSE event and onResponse so active long streams complete normally', async () => {
    const inner = createAssistantMessageEventStream();
    const base: StreamFn = (_model, _ctx, opts) => {
      void (async () => {
        await opts?.onResponse?.({ status: 200, headers: {} }, fakeModel);
      })();
      return inner;
    };
    const onStall = vi.fn();
    const wrapped = wrapStreamWithIdleWatchdog(base, {
      firstEventTimeoutMs: 6_000,
      idleTimeoutMs: 5_000,
      onStall,
    });

    const stream = wrapped(fakeModel, { messages: [] });
    const resultPromise = stream.result();

    const final = makeMessage();
    // 3 chunks spaced 3s apart (total 9s > 5s idle timeout, each gap < 5s)
    await vi.advanceTimersByTimeAsync(3_000);
    inner.push({ type: 'start', partial: final });
    await vi.advanceTimersByTimeAsync(3_000);
    inner.push({ type: 'text_delta', contentIndex: 0, delta: 'hello', partial: final });
    await vi.advanceTimersByTimeAsync(3_000);
    inner.push({ type: 'done', reason: 'stop', message: final });

    const result = await resultPromise;
    expect(onStall).not.toHaveBeenCalled();
    expect(result.stopReason).toBe('stop');
    expect(result.usage.totalTokens).toBe(175);
  });

  it('settles immediately on parent AbortSignal even when underlying socket ignores abort, without firing onStall or leaking listeners', async () => {
    let observedSignal: AbortSignal | undefined;
    const returnSpy = vi.fn(async () => ({ done: true as const, value: undefined }));
    const stuckIterable = {
      [Symbol.asyncIterator]: () => ({
        next: () => new Promise<IteratorResult<AssistantMessageEvent>>(() => {}),
        return: returnSpy,
      }),
    };
    const base: StreamFn = (_m, _c, opts) => {
      observedSignal = opts?.signal;
      return stuckIterable as unknown as ReturnType<StreamFn>;
    };
    const onStall = vi.fn();
    const wrapped = wrapStreamWithIdleWatchdog(base, {
      firstEventTimeoutMs: 5_000,
      idleTimeoutMs: 5_000,
      onStall,
    });
    const parent = new AbortController();
    const removeSpy = vi.spyOn(parent.signal, 'removeEventListener');

    const stream = wrapped(fakeModel, { messages: [] }, { signal: parent.signal });
    const resultPromise = stream.result();

    // Abort while underlying iterator is permanently stuck on next().
    parent.abort(new Error('User clicked Stop'));
    const result = await resultPromise;

    expect(observedSignal?.aborted).toBe(true);
    expect(onStall).not.toHaveBeenCalled();
    expect(removeSpy).toHaveBeenCalledWith('abort', expect.any(Function));
    expect(result.stopReason).toBe('aborted');
    expect(result.errorMessage).toBe('User clicked Stop');
    await Promise.resolve();
    expect(returnSpy).toHaveBeenCalled();

    // Advancing past idle timeout must NOT fire onStall.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(onStall).not.toHaveBeenCalled();
  });

  it('short-circuits immediately without invoking baseStreamFn when parent signal is already aborted', async () => {
    const base = vi.fn();
    const onStall = vi.fn();
    const wrapped = wrapStreamWithIdleWatchdog(base as unknown as StreamFn, {
      idleTimeoutMs: 5_000,
      onStall,
    });
    const parent = new AbortController();
    parent.abort(new Error('Already cancelled'));

    const stream = wrapped(fakeModel, { messages: [] }, { signal: parent.signal });
    const result = await stream.result();

    expect(base).not.toHaveBeenCalled();
    expect(result.stopReason).toBe('aborted');
    expect(result.errorMessage).toBe('Already cancelled');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(onStall).not.toHaveBeenCalled();
  });

  it('pauses idle timer during onPayload authorize prompts and resets timer on onNativeEvent', async () => {
    const onStall = vi.fn();
    let releaseAuthorize: (() => void) | undefined;
    const authorize = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          releaseAuthorize = resolve;
        }),
    );

    const innerBase: StreamFn = (model, _ctx, opts) => {
      const inner = createAssistantMessageEventStream();
      void (async () => {
        await opts?.onPayload?.({ messages: [] }, model);
        const partial = makeMessage({
          api: 'anthropic-messages',
          provider: 'anthropic',
        });
        // Emit server-side native search events spaced 3s apart (total 9s > 4s idleTimeoutMs)
        // with zero AssistantMessageEvent deltas in between.
        setTimeout(() => {
          void opts?.onNativeEvent?.(
            {
              type: 'content_block_start',
              index: 0,
              content_block: { type: 'server_tool_use', id: 's1', name: 'web_search' },
            },
            partial,
          );
        }, 3_000);
        setTimeout(() => {
          void opts?.onNativeEvent?.(
            {
              type: 'content_block_start',
              index: 1,
              content_block: { type: 'web_search_tool_result', tool_use_id: 's1', content: [] },
            },
            partial,
          );
        }, 6_000);
        setTimeout(() => {
          inner.push({ type: 'done', reason: 'stop', message: partial });
          inner.end();
        }, 8_500);
      })();
      return inner;
    };

    const guardedBase = wrapStreamWithIdleWatchdog(innerBase, {
      firstEventTimeoutMs: 4_000,
      idleTimeoutMs: 4_000,
      onStall,
    });
    const nativeStream = createNativeSearchStream(
      {
        provider: 'anthropic',
        maxRequests: 2,
        authorize,
        saveSources: vi.fn(async () => {}),
      },
      guardedBase,
    );

    const anthropicModel = {
      ...fakeModel,
      api: 'anthropic-messages',
      provider: 'anthropic',
      baseUrl: 'https://api.anthropic.com',
    } as unknown as Model<Api>;

    const stream = nativeStream(anthropicModel, { messages: [] }, { apiKey: 'sk-ant-test' });
    const resultPromise = stream.result();

    // User leaves the permission modal open for 120 seconds (30x longer than 4s timeout!).
    await vi.advanceTimersByTimeAsync(120_000);
    expect(authorize).toHaveBeenCalledOnce();
    expect(onStall).not.toHaveBeenCalled();

    // User approves -> stream runs 8.5s of native search events without tripping 4s timeout.
    releaseAuthorize?.();
    await vi.advanceTimersByTimeAsync(10_000);

    const result = await resultPromise;
    expect(onStall).not.toHaveBeenCalled();
    expect(result.stopReason).toBe('stop');
  });

  it('preserves nativeSearch pause_turn pendingContinuation when round 2 stalls under the inner watchdog', async () => {
    const onStall = vi.fn();
    let round = 0;
    const innerBase: StreamFn = (model, _ctx, opts) => {
      round += 1;
      const currentRound = round;
      const inner = createAssistantMessageEventStream();
      void (async () => {
        await opts?.onPayload?.({ messages: [] }, model);
        if (currentRound === 1) {
          const pausedMsg = makeMessage({
            api: 'anthropic-messages',
            provider: 'anthropic',
            content: [{ type: 'text', text: 'Part 1 ' }],
          });
          await opts?.onNativeEvent?.(
            { type: 'message_delta', delta: { stop_reason: 'pause_turn' }, usage: {} },
            pausedMsg,
          );
          inner.push({ type: 'done', reason: 'stop', message: pausedMsg });
          inner.end();
        } else if (currentRound === 2) {
          // Round 2 stalls silently without emitting events.
          return;
        } else {
          // Round 3 (retry after transport stall) completes cleanly and resumes from Part 1.
          const finalMsg = makeMessage({
            api: 'anthropic-messages',
            provider: 'anthropic',
            content: [{ type: 'text', text: 'Part 2' }],
          });
          inner.push({ type: 'done', reason: 'stop', message: finalMsg });
          inner.end();
        }
      })();
      return inner;
    };

    const guardedBase = wrapStreamWithIdleWatchdog(innerBase, {
      firstEventTimeoutMs: 4_000,
      idleTimeoutMs: 4_000,
      onStall,
    });
    const nativeStream = createNativeSearchStream(
      {
        provider: 'anthropic',
        maxRequests: 3,
        authorize: vi.fn(async () => {}),
        saveSources: vi.fn(async () => {}),
      },
      guardedBase,
    );

    const anthropicModel = {
      ...fakeModel,
      api: 'anthropic-messages',
      provider: 'anthropic',
      baseUrl: 'https://api.anthropic.com',
    } as unknown as Model<Api>;

    const userSignal = new AbortController().signal;
    const firstAttempt = nativeStream(
      anthropicModel,
      { messages: [] },
      { apiKey: 'sk-ant-test', signal: userSignal },
    );
    const firstResultPromise = firstAttempt.result();

    await vi.advanceTimersByTimeAsync(4_500);
    const firstResult = await firstResultPromise;

    expect(onStall).toHaveBeenCalledOnce();
    expect(firstResult.stopReason).toBe('aborted');
    expect(firstResult.errorMessage).toContain('read timeout');
    // Round 1 paid usage must be preserved on the aborted combined message.
    expect(firstResult.usage.input).toBe(100);

    // Retry on the same boundary resumes from saved pendingContinuation (Part 1 + Part 2)!
    const secondAttempt = nativeStream(
      anthropicModel,
      { messages: [] },
      { apiKey: 'sk-ant-test', signal: userSignal },
    );
    const secondResult = await secondAttempt.result();
    expect(secondResult.stopReason).toBe('stop');
    expect(secondResult.content).toEqual([
      { type: 'text', text: 'Part 1 ' },
      { type: 'text', text: 'Part 2' },
    ]);
  });

  it('distinguishes aborted vs unexpected empty stream exit and runs generator finally on normal completion', async () => {
    const emptyBase: StreamFn = () => (async function* () {})() as unknown as ReturnType<StreamFn>;
    const wrapped = wrapStreamWithIdleWatchdog(emptyBase, { idleTimeoutMs: 5_000 });
    const result = await wrapped(fakeModel, { messages: [] }).result();
    expect(result.stopReason).toBe('error');
    expect(result.errorMessage).toContain('unexpectedly');

    // Normal completion closes async generator so its finally cleanup runs.
    let cleanedUp = false;
    const genBase: StreamFn = () =>
      (async function* () {
        try {
          yield { type: 'done' as const, reason: 'stop' as const, message: makeMessage() };
          yield {
            type: 'text_delta' as const,
            contentIndex: 0,
            delta: 'unreachable',
            partial: makeMessage(),
          };
        } finally {
          cleanedUp = true;
        }
      })() as unknown as ReturnType<StreamFn>;
    const wrappedGen = wrapStreamWithIdleWatchdog(genBase, { idleTimeoutMs: 5_000 });
    const genResult = await wrappedGen(fakeModel, { messages: [] }).result();
    await vi.advanceTimersByTimeAsync(0);
    expect(genResult.stopReason).toBe('stop');
    expect(cleanedUp).toBe(true);

    // idleTimeoutMs: 0 pass-through settles cleanly on empty async stream and aborted rejection.
    const emptyAsyncPassthrough = wrapStreamWithIdleWatchdog(
      async () => (async function* () {})() as unknown as ReturnType<StreamFn>,
      { idleTimeoutMs: 0 },
    );
    const emptyRes = await emptyAsyncPassthrough(fakeModel, { messages: [] }).result();
    expect(emptyRes.stopReason).toBe('error');

    const ctrl = new AbortController();
    ctrl.abort(new Error('cancelled passthrough'));
    const abortedPassthrough = wrapStreamWithIdleWatchdog(
      async () => {
        throw new Error('aborted upstream');
      },
      { idleTimeoutMs: 0 },
    );
    const abortRes = await abortedPassthrough(
      fakeModel,
      { messages: [] },
      { signal: ctrl.signal },
    ).result();
    expect(abortRes.stopReason).toBe('aborted');
  });
});
