import {
  type Api,
  type AssistantMessage,
  createAssistantMessageEventStream,
  type Model,
} from '@earendil-works/pi-ai';
import { isProviderAbortedTransportError } from '@open-codesign/providers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type SimpleStreamFn, wrapStreamWithIdleWatchdog } from './stream-idle-watchdog';

const fakeModel = {
  id: 'deepseek-v4.1-flash',
  name: 'deepseek-v4.1-flash',
  api: 'openai-completions',
  provider: 'custom-opencode',
  baseUrl: 'https://example.com/v1',
  reasoning: true,
  input: ['text'],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 128000,
  maxTokens: 16000,
} as unknown as Model<Api>;

function doneMessage(): AssistantMessage {
  return {
    role: 'assistant',
    content: [{ type: 'text', text: 'hello' }],
    api: 'openai-completions',
    provider: 'custom-opencode',
    model: 'deepseek-v4.1-flash',
    usage: {
      input: 10,
      output: 5,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 15,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: 'stop',
    timestamp: Date.now(),
  };
}

describe('wrapStreamWithIdleWatchdog', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('aborts a stalled stream with a retryable read timeout error', async () => {
    let observedSignal: AbortSignal | undefined;
    const stalledStream: SimpleStreamFn = (_model, _ctx, opts) => {
      observedSignal = opts?.signal;
      return createAssistantMessageEventStream();
    };
    const onStall = vi.fn();
    const wrapped = wrapStreamWithIdleWatchdog(stalledStream, 5_000, onStall);

    const stream = await wrapped(fakeModel, { messages: [] });
    const resultPromise = stream.result();

    await vi.advanceTimersByTimeAsync(5_000);

    const result = await resultPromise;
    expect(observedSignal?.aborted).toBe(true);
    expect(onStall).toHaveBeenCalledWith({ idleTimeoutMs: 5_000, eventCount: 0 });
    expect(result.stopReason).toBe('aborted');
    expect(result.errorMessage).toContain('read timeout');
    expect(isProviderAbortedTransportError(result.errorMessage)).toBe(true);
  });

  it('resets the idle timer on every event so active long streams complete normally', async () => {
    const inner = createAssistantMessageEventStream();
    const activeStream: SimpleStreamFn = () => inner;
    const onStall = vi.fn();
    const wrapped = wrapStreamWithIdleWatchdog(activeStream, 5_000, onStall);

    const stream = await wrapped(fakeModel, { messages: [] });
    const resultPromise = stream.result();

    const partial = doneMessage();
    // Emit 3 chunks spaced 3s apart (total 9s > 5s idle timeout, but each gap < 5s)
    await vi.advanceTimersByTimeAsync(3_000);
    inner.push({ type: 'start', partial });
    await vi.advanceTimersByTimeAsync(3_000);
    inner.push({ type: 'text_delta', contentIndex: 0, delta: 'hel', partial });
    await vi.advanceTimersByTimeAsync(3_000);
    inner.push({ type: 'done', reason: 'stop', message: partial });

    const result = await resultPromise;
    expect(onStall).not.toHaveBeenCalled();
    expect(result.stopReason).toBe('stop');
  });

  it('propagates parent AbortSignal without firing onStall', async () => {
    let observedSignal: AbortSignal | undefined;
    const inner = createAssistantMessageEventStream();
    const base: SimpleStreamFn = (_m, _c, opts) => {
      observedSignal = opts?.signal;
      opts?.signal?.addEventListener('abort', () => {
        inner.push({
          type: 'error',
          reason: 'aborted',
          error: { ...doneMessage(), stopReason: 'aborted', errorMessage: 'User cancelled' },
        });
      });
      return inner;
    };
    const onStall = vi.fn();
    const wrapped = wrapStreamWithIdleWatchdog(base, 5_000, onStall);
    const parent = new AbortController();

    const stream = await wrapped(fakeModel, { messages: [] }, { signal: parent.signal });
    const resultPromise = stream.result();
    parent.abort();

    const result = await resultPromise;
    expect(observedSignal?.aborted).toBe(true);
    expect(onStall).not.toHaveBeenCalled();
    expect(result.stopReason).toBe('aborted');
  });

  it('aborts runaway thinking that exceeds maxThinkingCharsWithoutOutput with zero output', async () => {
    let observedSignal: AbortSignal | undefined;
    const inner = createAssistantMessageEventStream();
    const base: SimpleStreamFn = (_m, _c, opts) => {
      observedSignal = opts?.signal;
      return inner;
    };
    const onRunaway = vi.fn();
    const wrapped = wrapStreamWithIdleWatchdog(base, {
      idleTimeoutMs: 60_000,
      maxThinkingCharsWithoutOutput: 20,
      onRunawayThinking: onRunaway,
    });

    const stream = await wrapped(fakeModel, { messages: [] });
    const resultPromise = stream.result();
    const partial = doneMessage();
    inner.push({ type: 'thinking_delta', contentIndex: 0, delta: '0123456789', partial });
    inner.push({ type: 'thinking_delta', contentIndex: 0, delta: '0123456789', partial });

    const result = await resultPromise;
    expect(observedSignal?.aborted).toBe(true);
    expect(onRunaway).toHaveBeenCalledWith({
      thinkingChars: 20,
      limit: 20,
      headSample: '01234567890123456789',
      tailSample: '01234567890123456789',
    });
    expect(result.stopReason).toBe('aborted');
    expect(result.errorMessage).toContain('runaway thinking');
    expect(isProviderAbortedTransportError(result.errorMessage)).toBe(true);
  });
});
