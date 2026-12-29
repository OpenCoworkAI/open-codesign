import { type ChatMessage, CodesignError, type ModelRef } from '@open-codesign/shared';
import { describe, expect, it, vi } from 'vitest';
import type { GenerateOptions, GenerateResult } from './index';
import {
  classifyError,
  completeWithRetry,
  isProviderAbortedTransportError,
  isTransportLevelError,
  type RetryReason,
  withBackoff,
} from './retry';

const MODEL: ModelRef = { provider: 'anthropic', modelId: 'claude-sonnet-4-6' };
const MESSAGES: ChatMessage[] = [{ role: 'user', content: 'hi' }];
const OPTS: GenerateOptions = { apiKey: 'test-key' };

const ok: GenerateResult = { content: 'hello', inputTokens: 1, outputTokens: 1, costUsd: 0 };

class HttpError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly headers?: Record<string, string>,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

describe('isTransportLevelError', () => {
  it.each([
    'thread timeout',
    '400 invalid read timeout parameter',
    '401 invalid key: connection error',
    '429 insufficient_quota: connection error',
    'HTTP 403: socket hang up',
    'HTTP status: 404 stream ended',
    '422 connection reset',
    'invalid_api_key: connection error',
    'invalid key: readtimeout',
    'unauthorized: terminated',
    'forbidden: connection reset',
    'billing error: socket hang up',
    'disconnection error',
    'reconnection reset',
    'websocket hang up',
    'ECONNRESETTING',
    'notETIMEDOUT',
  ])('rejects permanent errors and partial matches (%s)', (message) => {
    expect(isTransportLevelError(message)).toBe(false);
    expect(isProviderAbortedTransportError(message)).toBe(false);
  });

  it.each([
    'Connection error.',
    'socket hang up',
    'Stream read timeout: no events received for 90s',
    'ReadTimeout',
    'read_timeout',
    'read-timeout',
    'read ECONNRESET',
    'connect ETIMEDOUT',
    'connection reset after 400 ms',
    'premature close',
    'stream ended',
    'stream closed',
    'terminated',
    'other side closed',
  ])('recognizes transport failures (%s)', (message) => {
    expect(isTransportLevelError(message)).toBe(true);
  });
});

describe('classifyError', () => {
  it('marks 5xx as retryable', () => {
    expect(classifyError(new HttpError('boom', 503))).toMatchObject({ retry: true });
  });
  it('does not retry 5xx when body says Messages API is not implemented on anthropic wire', () => {
    const d = classifyError(new HttpError('500 not implemented', 500), 'anthropic');
    expect(d.retry).toBe(false);
    expect(d.reason).toMatch(/gateway does not implement Messages API/);
  });
  it('still retries 5xx "not implemented" on openai-chat wire (not a gateway-compat issue)', () => {
    const d = classifyError(new HttpError('500 not implemented', 500), 'openai-chat');
    expect(d.retry).toBe(true);
    expect(d.reason).toMatch(/server error/);
  });
  it('still retries 5xx "not implemented" when wire is unknown (safer default)', () => {
    const d = classifyError(new HttpError('500 not implemented', 500));
    expect(d.retry).toBe(true);
  });
  it('marks 4xx (non-429) as non-retryable', () => {
    expect(classifyError(new HttpError('bad', 400))).toMatchObject({ retry: false });
  });
  it('marks 429 as retryable and parses retry-after seconds', () => {
    const d = classifyError(new HttpError('slow', 429, { 'retry-after': '7' }));
    expect(d.retry).toBe(true);
    expect(d.retryAfterMs).toBe(7000);
  });
  it('does not retry exhausted account quota as a temporary rate limit', () => {
    const error = Object.assign(new HttpError('quota exhausted', 429), {
      code: 'insufficient_quota',
    });
    expect(classifyError(error)).toMatchObject({
      retry: false,
      reason: 'provider quota exhausted (429)',
    });
  });
  it('keeps an explicit per-minute rate limit retryable when its message mentions quota', () => {
    const error = Object.assign(
      new HttpError('Quota exhausted for per-minute requests; retry in 60 seconds', 429),
      { code: 'rate_limit_exceeded' },
    );
    expect(classifyError(error)).toMatchObject({ retry: true, reason: 'rate-limited (429)' });
  });
  it('retries a wrapped transient HTTP failure using its preserved cause', () => {
    expect(
      classifyError(
        new CodesignError('Request failed', 'PROVIDER_ERROR', {
          cause: new HttpError('down', 503),
        }),
      ),
    ).toMatchObject({ retry: true });
  });
  it('treats empty retry-after as no hint (not 0ms)', () => {
    const d = classifyError(new HttpError('slow', 429, { 'retry-after': '' }));
    expect(d.retry).toBe(true);
    expect(d.retryAfterMs).toBeUndefined();
  });
  it('treats whitespace-only retry-after as no hint', () => {
    const d = classifyError(new HttpError('slow', 429, { 'retry-after': '   ' }));
    expect(d.retry).toBe(true);
    expect(d.retryAfterMs).toBeUndefined();
  });
  it('parses HTTP-date retry-after to a delay relative to now', () => {
    const future = new Date(Date.now() + 2_000).toUTCString();
    const d = classifyError(new HttpError('slow', 429, { 'retry-after': future }));
    expect(d.retry).toBe(true);
    expect(d.retryAfterMs).toBeGreaterThanOrEqual(0);
    expect(d.retryAfterMs).toBeLessThanOrEqual(2_500);
  });
  it('marks AbortError as not retryable', () => {
    const err = new DOMException('Aborted', 'AbortError');
    expect(classifyError(err)).toMatchObject({ retry: false, reason: 'aborted' });
  });
  it('marks TypeError (fetch failure) as retryable', () => {
    expect(classifyError(new TypeError('fetch failed'))).toMatchObject({ retry: true });
  });
  it('marks fetch failed: terminated as retryable', () => {
    const d = classifyError(new Error('fetch failed: terminated'));
    expect(d.retry).toBe(true);
    expect(d.reason).toMatch(/transport-level error/);
  });
  it('marks standalone terminated as retryable', () => {
    const d = classifyError(new Error('terminated'));
    expect(d.retry).toBe(true);
    expect(d.reason).toMatch(/transport-level error/);
  });
  it('does not treat unterminated as a terminated transport error', () => {
    const d = classifyError(new Error('unterminated JSON response'));
    expect(d.retry).toBe(false);
  });
  it('marks premature close as retryable', () => {
    const d = classifyError(new Error('premature close'));
    expect(d.retry).toBe(true);
    expect(d.reason).toMatch(/transport-level error/);
  });
  it('marks stream ended as retryable', () => {
    const d = classifyError(new Error('stream ended'));
    expect(d.retry).toBe(true);
    expect(d.reason).toMatch(/transport-level error/);
  });
  it('marks ECONNRESET as retryable via network code', () => {
    const err = Object.assign(new Error('connection reset'), { code: 'ECONNRESET' });
    const d = classifyError(err);
    expect(d.retry).toBe(true);
  });
  it('marks OpenAI SDK Connection error. and socket hang up as retryable transport errors', () => {
    expect(classifyError(new Error('Connection error.'))).toMatchObject({ retry: true });
    expect(classifyError(new Error('socket hang up'))).toMatchObject({ retry: true });
    expect(
      classifyError(new Error('Stream read timeout: no events received for 90s')),
    ).toMatchObject({ retry: true });
  });
  it('recognizes provider-side aborted transport messages for agent replay only', () => {
    expect(isProviderAbortedTransportError('Request was aborted')).toBe(true);
    expect(isProviderAbortedTransportError('Generation aborted by provider')).toBe(true);
    expect(isProviderAbortedTransportError('fetch failed: aborted')).toBe(true);
    expect(isProviderAbortedTransportError('ReadTimeout while waiting for upstream')).toBe(true);
    expect(isProviderAbortedTransportError('Connection reset by upstream')).toBe(true);
    expect(isProviderAbortedTransportError('The user aborted a request')).toBe(false);
    expect(isProviderAbortedTransportError('AbortError: The user aborted a request')).toBe(false);
    expect(isProviderAbortedTransportError('Generation aborted by user')).toBe(false);
  });
  it('does not retry regular errors without transport indicators', () => {
    const d = classifyError(new Error('something went wrong'));
    expect(d.retry).toBe(false);
  });
});

describe('completeWithRetry', () => {
  it.each([
    { status: 401, message: 'invalid key', code: 'invalid_api_key', category: 'auth_key_invalid' },
    { status: 429, message: 'quota exhausted', code: 'insufficient_quota', category: 'billing' },
    {
      status: 403,
      message: 'Country, region, or territory not supported',
      code: 'unsupported_country_region_territory',
      category: 'region_restricted',
    },
  ])('logs $category once without retrying permanent provider failures', async ({
    status,
    message,
    code,
    category,
  }) => {
    const error = new CodesignError('Provider request failed', 'PROVIDER_ERROR', {
      cause: Object.assign(new HttpError(message, status), { code }),
    });
    const impl = vi.fn().mockRejectedValue(error);
    const onRetry = vi.fn();
    const logger = { warn: vi.fn() };
    await expect(
      completeWithRetry(
        MODEL,
        MESSAGES,
        OPTS,
        { maxRetries: 3, baseDelayMs: 1, onRetry, logger },
        impl,
      ),
    ).rejects.toBe(error);
    expect(impl).toHaveBeenCalledTimes(1);
    expect(onRetry).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      'provider.error.final',
      expect.objectContaining({
        upstream_status: status,
        upstream_code: code,
        recovery_category: category,
        retry_count: 0,
      }),
    );
  });
  it('returns the result on first-try success', async () => {
    const impl = vi.fn().mockResolvedValueOnce(ok);
    const out = await completeWithRetry(MODEL, MESSAGES, OPTS, {}, impl);
    expect(out).toEqual(ok);
    expect(impl).toHaveBeenCalledTimes(1);
  });

  it('retries on 503 then succeeds, surfacing each attempt via onRetry', async () => {
    const impl = vi
      .fn()
      .mockRejectedValueOnce(new HttpError('boom', 503))
      .mockResolvedValueOnce(ok);
    const onRetry = vi.fn<(info: RetryReason) => void>();
    const out = await completeWithRetry(MODEL, MESSAGES, OPTS, { baseDelayMs: 1, onRetry }, impl);
    expect(out).toEqual(ok);
    expect(impl).toHaveBeenCalledTimes(2);
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onRetry.mock.calls[0]?.[0].reason).toMatch(/server error/);
  });

  it('throws after exhausting retries', async () => {
    const impl = vi.fn().mockRejectedValue(new HttpError('still down', 500));
    await expect(
      completeWithRetry(MODEL, MESSAGES, OPTS, { baseDelayMs: 1, maxRetries: 3 }, impl),
    ).rejects.toThrow(/still down/);
    expect(impl).toHaveBeenCalledTimes(3);
  });

  it('does not retry on a 401 client error', async () => {
    const impl = vi.fn().mockRejectedValue(new HttpError('unauthorized', 401));
    await expect(
      completeWithRetry(MODEL, MESSAGES, OPTS, { baseDelayMs: 1 }, impl),
    ).rejects.toThrow(/unauthorized/);
    expect(impl).toHaveBeenCalledTimes(1);
  });

  it('honours Retry-After on 429 (delay is at least retryAfterMs)', async () => {
    const impl = vi
      .fn()
      .mockRejectedValueOnce(new HttpError('slow', 429, { 'retry-after': '0.05' }))
      .mockResolvedValueOnce(ok);
    const onRetry = vi.fn<(info: RetryReason) => void>();
    const out = await completeWithRetry(MODEL, MESSAGES, OPTS, { baseDelayMs: 1, onRetry }, impl);
    expect(out).toEqual(ok);
    const info = onRetry.mock.calls[0]?.[0];
    expect(info?.retryAfterMs).toBe(50);
    expect(info?.delayMs).toBeGreaterThanOrEqual(50);
  });

  it('aborts immediately when signal is already aborted', async () => {
    const impl = vi.fn().mockResolvedValue(ok);
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(
      completeWithRetry(MODEL, MESSAGES, { ...OPTS, signal: ctrl.signal }, {}, impl),
    ).rejects.toBeInstanceOf(CodesignError);
    expect(impl).not.toHaveBeenCalled();
  });

  it('aborts mid-backoff when signal fires during retry sleep', async () => {
    const impl = vi.fn().mockRejectedValue(new HttpError('boom', 503));
    const ctrl = new AbortController();
    const promise = completeWithRetry(
      MODEL,
      MESSAGES,
      { ...OPTS, signal: ctrl.signal },
      { baseDelayMs: 5_000, maxRetries: 5 },
      impl,
    );
    setTimeout(() => ctrl.abort(), 10);
    await expect(promise).rejects.toThrow();
    expect(impl).toHaveBeenCalledTimes(1);
  });

  it('emits provider.error on each retried attempt with incrementing retry_count', async () => {
    const impl = vi
      .fn()
      .mockRejectedValueOnce(new HttpError('boom', 500))
      .mockRejectedValueOnce(new HttpError('boom', 500))
      .mockResolvedValueOnce(ok);
    const logger = { warn: vi.fn() };
    await completeWithRetry(
      MODEL,
      MESSAGES,
      OPTS,
      { baseDelayMs: 1, maxRetries: 5, logger, provider: 'anthropic' },
      impl,
    );
    const retryCalls = logger.warn.mock.calls.filter((c) => c[0] === 'provider.error');
    expect(retryCalls.length).toBe(2);
    expect(retryCalls[0]?.[1]).toMatchObject({ upstream_status: 500, retry_count: 0 });
    expect(retryCalls[1]?.[1]).toMatchObject({ upstream_status: 500, retry_count: 1 });
  });

  it('emits provider.error.final on retry exhaustion', async () => {
    const impl = vi.fn().mockRejectedValue(new HttpError('still down', 500));
    const logger = { warn: vi.fn() };
    await expect(
      completeWithRetry(MODEL, MESSAGES, OPTS, { baseDelayMs: 1, maxRetries: 3, logger }, impl),
    ).rejects.toThrow(/still down/);
    const lastCall = logger.warn.mock.calls.at(-1);
    expect(lastCall?.[0]).toBe('provider.error.final');
    expect(lastCall?.[1]).toMatchObject({ upstream_status: 500, retry_count: 2 });
  });

  it('works without a logger (logger is optional)', async () => {
    const impl = vi
      .fn()
      .mockRejectedValueOnce(new HttpError('boom', 503))
      .mockResolvedValueOnce(ok);
    const out = await completeWithRetry(MODEL, MESSAGES, OPTS, { baseDelayMs: 1 }, impl);
    expect(out).toEqual(ok);
  });

  it('passes provider name through to the normalized payload', async () => {
    const impl = vi.fn().mockRejectedValue(new HttpError('bad', 401));
    const logger = { warn: vi.fn() };
    await expect(
      completeWithRetry(
        MODEL,
        MESSAGES,
        OPTS,
        { baseDelayMs: 1, logger, provider: 'anthropic' },
        impl,
      ),
    ).rejects.toThrow();
    expect(logger.warn).toHaveBeenCalledWith(
      'provider.error.final',
      expect.objectContaining({ upstream_provider: 'anthropic' }),
    );
  });

  it('captures upstream_request_id from response headers', async () => {
    const impl = vi
      .fn()
      .mockRejectedValueOnce(new HttpError('throttled', 429, { 'x-request-id': 'req_test' }))
      .mockResolvedValueOnce(ok);
    const logger = { warn: vi.fn() };
    await completeWithRetry(
      MODEL,
      MESSAGES,
      OPTS,
      { baseDelayMs: 1, logger, provider: 'openai' },
      impl,
    );
    const firstCall = logger.warn.mock.calls.find((c) => c[0] === 'provider.error');
    expect(firstCall?.[1]).toMatchObject({ upstream_request_id: 'req_test' });
  });
});

describe('withBackoff', () => {
  it('returns the result on first-try success without invoking onRetry', async () => {
    const onRetry = vi.fn();
    const fn = vi.fn().mockResolvedValueOnce('ok');
    const out = await withBackoff(fn, { baseDelayMs: 1, onRetry });
    expect(out).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(1);
    expect(onRetry).not.toHaveBeenCalled();
  });

  it('retries on 503 then succeeds and surfaces each attempt via onRetry', async () => {
    const onRetry = vi.fn<(info: RetryReason) => void>();
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new HttpError('boom', 503))
      .mockResolvedValueOnce('ok');
    const out = await withBackoff(fn, { baseDelayMs: 1, onRetry });
    expect(out).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onRetry.mock.calls[0]?.[0].reason).toMatch(/server error/);
  });

  it('retries on 429 and honours Retry-After (delay is at least retryAfterMs)', async () => {
    const onRetry = vi.fn<(info: RetryReason) => void>();
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new HttpError('slow', 429, { 'retry-after': '0.05' }))
      .mockResolvedValueOnce('ok');
    await withBackoff(fn, { baseDelayMs: 1, onRetry });
    const info = onRetry.mock.calls[0]?.[0];
    expect(info?.retryAfterMs).toBe(50);
    expect(info?.delayMs).toBeGreaterThanOrEqual(50);
  });

  it('does not retry on a 4xx client error', async () => {
    const fn = vi.fn().mockRejectedValue(new HttpError('unauthorized', 401));
    await expect(withBackoff(fn, { baseDelayMs: 1 })).rejects.toThrow(/unauthorized/);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('exhausts maxRetries and rethrows the last error', async () => {
    const onRetry = vi.fn();
    const fn = vi.fn().mockRejectedValue(new HttpError('still down', 500));
    await expect(withBackoff(fn, { baseDelayMs: 1, maxRetries: 3, onRetry })).rejects.toThrow(
      /still down/,
    );
    expect(fn).toHaveBeenCalledTimes(3);
    expect(onRetry).toHaveBeenCalledTimes(2);
  });

  it('aborts immediately when signal is already aborted', async () => {
    const fn = vi.fn().mockResolvedValue('ok');
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(withBackoff(fn, { signal: ctrl.signal })).rejects.toBeInstanceOf(CodesignError);
    expect(fn).not.toHaveBeenCalled();
  });

  it('aborts mid-backoff when signal fires during retry sleep', async () => {
    const fn = vi.fn().mockRejectedValue(new HttpError('boom', 503));
    const ctrl = new AbortController();
    const promise = withBackoff(fn, {
      baseDelayMs: 5_000,
      maxRetries: 5,
      signal: ctrl.signal,
    });
    setTimeout(() => ctrl.abort(), 10);
    await expect(promise).rejects.toThrow();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('uses a custom classify override when provided', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('weird'));
    const classify = vi.fn(() => ({ retry: false as const, reason: 'never-retry' }));
    await expect(withBackoff(fn, { baseDelayMs: 1, classify })).rejects.toThrow(/weird/);
    expect(classify).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
