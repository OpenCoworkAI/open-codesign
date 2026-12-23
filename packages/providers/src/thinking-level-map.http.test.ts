import { createServer, type Server } from 'node:http';
import { getModel } from '@earendil-works/pi-ai';
import type { ReasoningLevel, ThinkingLevelMap } from '@open-codesign/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { complete } from './index';

let server: Server | undefined;

afterEach(async () => {
  if (!server) return;
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => {
    server?.close((error) => (error ? reject(error) : resolve()));
  });
  server = undefined;
});

async function request(
  reasoning: ReasoningLevel | undefined,
  thinkingLevelMap: ThinkingLevelMap | undefined,
  registered = false,
) {
  const payloads: Record<string, unknown>[] = [];
  server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    payloads.push(JSON.parse(body) as Record<string, unknown>);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(
      `data: ${JSON.stringify({
        id: 'local-test',
        object: 'chat.completion.chunk',
        choices: [{ index: 0, delta: { role: 'assistant', content: 'OK' }, finish_reason: null }],
      })}\n\n`,
    );
    res.end(
      `data: ${JSON.stringify({
        id: 'local-test',
        choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      })}\n\ndata: [DONE]\n\n`,
    );
  });
  await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing test server address');
  const result = await complete(
    registered
      ? { provider: 'openai', modelId: 'gpt-4o' }
      : { provider: 'custom-ninfer', modelId: 'qwen-local' },
    [{ role: 'user', content: 'hello' }],
    {
      apiKey: 'synthetic-test-key',
      baseUrl: `http://127.0.0.1:${address.port}/v1`,
      wire: 'openai-chat',
      maxTokens: 20,
      timeoutMs: 2_000,
      ...(reasoning !== undefined ? { reasoning } : {}),
      ...(thinkingLevelMap !== undefined ? { thinkingLevelMap } : {}),
    },
  );
  expect(result.content).toBe('OK');
  expect(payloads).toHaveLength(1);
  return payloads[0];
}

describe('thinking level maps through the actual pi HTTP adapter', () => {
  const map = { off: 'none', low: 'low', medium: 'medium', xhigh: 'xhigh' };

  it.each([
    ['off', 'none'],
    ['low', 'low'],
    ['minimal', 'low'],
    ['high', 'xhigh'],
    ['xhigh', 'xhigh'],
    [undefined, 'none'],
  ] as const)('sends %s as %s for a local model with no inferred reasoning', async (level, wire) => {
    expect((await request(level, map))?.['reasoning_effort']).toBe(wire);
  });

  it('never escalates off when the whitelist omits it', async () => {
    expect(await request('off', { low: 'local-low' })).not.toHaveProperty('reasoning_effort');
  });

  it('disables an empty whitelist without sending an unsupported effort', async () => {
    expect(await request('high', {})).not.toHaveProperty('reasoning_effort');
  });

  it('leaves an unconfigured non-reasoning endpoint unchanged', async () => {
    expect(await request('high', undefined)).not.toHaveProperty('reasoning_effort');
  });

  it('overrides registry model capabilities at the configured endpoint without mutating its catalog', async () => {
    const original = getModel('openai', 'gpt-4o');
    const before = structuredClone(original);
    expect((await request('high', map, true))?.['reasoning_effort']).toBe('xhigh');
    expect(original).toEqual(before);
  });
});

async function auxiliaryHttpRequest(opts: {
  model: { provider: string; modelId: string };
  wire?: 'openai-chat' | 'openai-responses';
  reasoning?: ReasoningLevel;
  thinkingLevelMap?: ThinkingLevelMap;
}) {
  const payloads: Record<string, unknown>[] = [];
  const wire = opts.wire ?? 'openai-chat';
  server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    payloads.push(JSON.parse(body) as Record<string, unknown>);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (wire === 'openai-responses') {
      const responseObj = {
        id: 'resp_test',
        status: 'completed',
        output: [
          {
            type: 'message',
            id: 'msg_1',
            role: 'assistant',
            status: 'completed',
            content: [{ type: 'output_text', text: 'OK' }],
          },
        ],
        usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
      };
      res.write(
        `data: ${JSON.stringify({ type: 'response.completed', response: responseObj })}\n\n`,
      );
      res.end();
      return;
    }
    res.write(
      `data: ${JSON.stringify({
        id: 'local-test',
        object: 'chat.completion.chunk',
        choices: [{ index: 0, delta: { role: 'assistant', content: 'OK' }, finish_reason: null }],
      })}\n\n`,
    );
    res.end(
      `data: ${JSON.stringify({
        id: 'local-test',
        choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      })}\n\ndata: [DONE]\n\n`,
    );
  });
  await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing test server address');
  const result = await complete(opts.model, [{ role: 'user', content: 'hello' }], {
    apiKey: 'synthetic-test-key',
    baseUrl: `http://127.0.0.1:${address.port}/v1`,
    ...(opts.wire !== undefined ? { wire: opts.wire } : {}),
    maxTokens: 20,
    timeoutMs: 2_000,
    auxiliary: true,
    ...(opts.reasoning !== undefined ? { reasoning: opts.reasoning } : {}),
    ...(opts.thinkingLevelMap !== undefined ? { thinkingLevelMap: opts.thinkingLevelMap } : {}),
  });
  return { result, payloads };
}

describe('auxiliary reasoning policy through the actual pi HTTP adapters', () => {
  it.each([
    ['openai-chat', { off: 'none', high: 'high' }, undefined, 'none'],
    ['openai-chat', { off: 'none', high: 'high' }, 'low', 'none'],
    ['openai-chat', { off: 'none', high: 'high' }, 'high', 'none'],
    ['openai-responses', { off: 'none', high: 'high' }, undefined, 'none'],
    ['openai-responses', { off: 'none', high: 'high' }, 'low', 'none'],
    ['openai-responses', { off: 'none', high: 'high' }, 'high', 'none'],
    ['openai-responses', { off: 'none', xhigh: 'xhigh' }, undefined, 'none'],
    ['openai-responses', { off: 'none', xhigh: 'xhigh' }, 'low', 'none'],
    ['openai-responses', { off: 'none', xhigh: 'xhigh' }, 'high', 'none'],
    ['openai-responses', { minimal: 'minimal', high: 'high' }, 'high', 'minimal'],
    ['openai-responses', { medium: 'medium', high: 'high' }, 'high', 'medium'],
  ] as const)('sends lightweight/off wire effort on %s for map %j with requested=%s -> %s', async (wire, thinkingLevelMap, reasoning, expectedEffort) => {
    const { payloads } = await auxiliaryHttpRequest({
      model: { provider: 'custom-gateway', modelId: 'gpt-5.4' },
      wire,
      thinkingLevelMap,
      ...(reasoning !== undefined ? { reasoning } : {}),
    });
    expect(payloads).toHaveLength(1);
    const sentEffort =
      wire === 'openai-responses'
        ? (payloads[0]?.['reasoning'] as { effort?: string } | undefined)?.effort
        : (payloads[0]?.['reasoning_effort'] as string | undefined);
    expect(sentEffort).toBe(expectedEffort);
  });

  it('reports clamped catalog effectiveReasoning matching the actual pi wire payload for gpt-5.5-pro', async () => {
    const catalogModel = getModel('openai', 'gpt-5.5-pro');
    if (!catalogModel) return;
    const { result, payloads } = await auxiliaryHttpRequest({
      model: { provider: 'openai', modelId: 'gpt-5.5-pro' },
      wire: 'openai-responses',
    });
    expect(payloads).toHaveLength(1);
    const sentEffort = (payloads[0]?.['reasoning'] as { effort?: string } | undefined)?.effort;
    expect(sentEffort).toBe('medium');
    expect(result.effectiveReasoning).toBe('medium');
  });

  it('rejects incompatible gpt-6-astra explicit off on Responses before making an HTTP request', async () => {
    const payloads: Record<string, unknown>[] = [];
    server = createServer((_req, res) => {
      payloads.push({ hit: true });
      res.writeHead(500);
      res.end();
    });
    await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing test server address');
    await expect(
      complete(
        { provider: 'custom-gateway', modelId: 'gpt-6-astra' },
        [{ role: 'user', content: 'hello' }],
        {
          apiKey: 'synthetic-test-key',
          baseUrl: `http://127.0.0.1:${address.port}/v1`,
          wire: 'openai-responses',
          reasoning: 'off',
          auxiliary: true,
        },
      ),
    ).rejects.toThrow(/gpt-6-astra/);
    expect(payloads).toHaveLength(0);
  });
});
