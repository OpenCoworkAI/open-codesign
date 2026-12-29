import { type Api, getModel, type Model, streamSimple } from '@earendil-works/pi-ai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildPiModel } from './agent-model.js';
import { reasoningForModel } from './index.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

function anthropicOkSse(): string {
  return [
    {
      type: 'message_start',
      message: {
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-4-7',
        usage: { input_tokens: 4, output_tokens: 0 },
      },
    },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'OK' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } },
    { type: 'message_stop' },
  ]
    .map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
    .join('');
}

function openAIChatOkSse(): string {
  return `${[
    `data: ${JSON.stringify({
      id: 'chat_1',
      object: 'chat.completion.chunk',
      choices: [{ index: 0, delta: { role: 'assistant', content: 'OK' }, finish_reason: null }],
    })}`,
    `data: ${JSON.stringify({
      id: 'chat_1',
      choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
      usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 },
    })}`,
    'data: [DONE]',
  ].join('\n\n')}\n\n`;
}

describe('buildPiModel — Claude 4.6/4.7/4.8 adaptive thinking & temperature compat', () => {
  it.each([
    ['claude-opus-4-6', 'off', { type: 'disabled' }, undefined],
    ['claude-opus-4-6', 'high', { type: 'adaptive', display: 'summarized' }, 'high'],
    ['claude-opus-4-6', 'xhigh', { type: 'adaptive', display: 'summarized' }, 'max'],
    ['claude-opus-4-7', 'off', { type: 'disabled' }, undefined],
    ['claude-opus-4-7', 'high', { type: 'adaptive', display: 'summarized' }, 'high'],
    ['claude-opus-4-7', 'xhigh', { type: 'adaptive', display: 'summarized' }, 'xhigh'],
    ['claude-opus-4-8', 'off', { type: 'disabled' }, undefined],
    ['claude-opus-4-8', 'high', { type: 'adaptive', display: 'summarized' }, 'high'],
    ['claude-opus-4-8', 'xhigh', { type: 'adaptive', display: 'summarized' }, 'xhigh'],
    ['claude-sonnet-4-6', 'off', { type: 'disabled' }, undefined],
    ['claude-sonnet-4-6', 'high', { type: 'adaptive', display: 'summarized' }, 'high'],
    ['claude-sonnet-4-6', 'xhigh', { type: 'adaptive', display: 'summarized' }, 'high'],
  ] as const)('emits adaptive thinking payload for %s at %s without mutating catalog', async (modelId, level, expectedThinking, expectedEffort) => {
    const original = getModel('anthropic', modelId);
    const before = structuredClone(original);
    const piModel = buildPiModel(
      { provider: 'anthropic', modelId },
      'anthropic',
      'https://api.anthropic.com',
      undefined,
    );
    expect(piModel.compat?.forceAdaptiveThinking).toBe(true);

    const payloads: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: unknown, init?: RequestInit) => {
        payloads.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
        return new Response(anthropicOkSse(), {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        });
      }),
    );

    const result = await streamSimple(
      piModel as unknown as Model<Api>,
      { messages: [{ role: 'user', content: 'hi', timestamp: 1 }] },
      {
        apiKey: 'sk-ant-synthetic',
        ...(level === 'off' ? {} : { reasoning: level }),
      },
    ).result();

    expect(result.stopReason).toBe('stop');
    expect(payloads).toHaveLength(1);
    expect(payloads[0]?.['thinking']).toEqual(expectedThinking);
    if (expectedEffort === undefined) {
      expect(payloads[0]?.['output_config']).toBeUndefined();
    } else {
      expect(payloads[0]?.['output_config']).toEqual({ effort: expectedEffort });
    }
    expect(original).toEqual(before);
  });

  it('preserves supportsTemperature=false on Opus 4.7/4.8 while allowing temperature on Opus 4.6 when thinking is off', async () => {
    const payloads: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: unknown, init?: RequestInit) => {
        payloads.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
        return new Response(anthropicOkSse(), {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        });
      }),
    );

    const opus47 = buildPiModel(
      { provider: 'anthropic', modelId: 'claude-opus-4-7' },
      'anthropic',
      'https://api.anthropic.com/v1',
      undefined,
    );
    expect(opus47.compat?.supportsTemperature).toBe(false);
    await streamSimple(
      opus47 as unknown as Model<Api>,
      { messages: [{ role: 'user', content: 'hi', timestamp: 1 }] },
      { apiKey: 'sk-ant-synthetic', temperature: 0.4 },
    ).result();
    expect(payloads[0]?.['temperature']).toBeUndefined();

    const opus46 = buildPiModel(
      { provider: 'anthropic', modelId: 'claude-opus-4-6' },
      'anthropic',
      'https://api.anthropic.com',
      undefined,
    );
    await streamSimple(
      opus46 as unknown as Model<Api>,
      { messages: [{ role: 'user', content: 'hi', timestamp: 1 }] },
      { apiKey: 'sk-ant-synthetic', temperature: 0.4 },
    ).result();
    expect(payloads[1]?.['temperature']).toBe(0.4);
  });

  it('keeps sparse catalog thinkingLevelMap distinct from user whitelists and does not leak compat across mismatched APIs/endpoints', () => {
    const sparse = buildPiModel(
      { provider: 'anthropic', modelId: 'claude-opus-4-7' },
      'anthropic',
      'https://api.anthropic.com',
      undefined,
    );
    expect(sparse.thinkingLevelMap).toEqual({ xhigh: 'xhigh' });

    const whitelist = buildPiModel(
      { provider: 'anthropic', modelId: 'claude-opus-4-7' },
      'anthropic',
      'https://api.anthropic.com',
      undefined,
      undefined,
      undefined,
      { off: 'none', medium: 'medium' },
    );
    expect(whitelist.thinkingLevelMap).toEqual({
      off: 'none',
      minimal: null,
      low: null,
      medium: 'medium',
      high: null,
      xhigh: null,
    });

    const mismatchedApi = buildPiModel(
      { provider: 'anthropic', modelId: 'claude-opus-4-7' },
      'openai-chat',
      'https://proxy.example.test/v1',
      undefined,
    );
    expect(mismatchedApi.compat?.forceAdaptiveThinking).toBeUndefined();
    expect(mismatchedApi.thinkingLevelMap).toBeUndefined();

    const mismatchedEndpoint = buildPiModel(
      { provider: 'anthropic', modelId: 'claude-opus-4-7' },
      'anthropic',
      'https://custom-relay.example.test',
      undefined,
    );
    expect(mismatchedEndpoint.compat?.forceAdaptiveThinking).toBeUndefined();
  });
});

describe('buildPiModel & reasoningForModel — openai-chat reasoning alignment', () => {
  it('transmits default medium reasoning for OpenRouter MiniMax M2 and requested high for unprefixed reasoning models', async () => {
    const payloads: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: unknown, init?: RequestInit) => {
        payloads.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
        return new Response(openAIChatOkSse(), {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        });
      }),
    );

    const defaultLevel = reasoningForModel(
      { provider: 'openrouter', modelId: 'minimax/minimax-m2' },
      'https://openrouter.ai/api/v1',
    );
    expect(defaultLevel).toBe('medium');

    const openRouterMiniMax = buildPiModel(
      { provider: 'openrouter', modelId: 'minimax/minimax-m2' },
      'openai-chat',
      'https://openrouter.ai/api/v1',
      undefined,
    );
    expect(openRouterMiniMax.reasoning).toBe(true);
    await streamSimple(
      openRouterMiniMax as unknown as Model<Api>,
      { messages: [{ role: 'user', content: 'hi', timestamp: 1 }] },
      {
        apiKey: 'sk-or-synthetic',
        ...(defaultLevel !== undefined && defaultLevel !== 'off'
          ? { reasoning: defaultLevel }
          : {}),
      },
    ).result();
    expect(payloads[0]?.['reasoning']).toEqual({ effort: 'medium' });

    const bareDeepSeekR1 = buildPiModel(
      { provider: 'custom-gateway', modelId: 'deepseek-r1' },
      'openai-chat',
      'https://gateway.example.test/v1',
      undefined,
    );
    expect(bareDeepSeekR1.reasoning).toBe(true);
    await streamSimple(
      bareDeepSeekR1 as unknown as Model<Api>,
      { messages: [{ role: 'user', content: 'hi', timestamp: 1 }] },
      { apiKey: 'sk-gw-synthetic', reasoning: 'high' },
    ).result();
    expect(payloads[1]?.['reasoning_effort']).toBe('high');

    // Explicit gateway override stays aligned with non-reasoning hosts.
    expect(
      reasoningForModel(
        { provider: 'openrouter', modelId: 'minimax/minimax-m2' },
        'https://api.minimaxi.com/v1',
      ),
    ).toBeUndefined();
    const directMiniMax = buildPiModel(
      { provider: 'custom-minimax', modelId: 'minimax/minimax-m2.7' },
      'openai-chat',
      'https://api.minimaxi.com/v1',
      undefined,
    );
    expect(directMiniMax.reasoning).toBe(false);
  });
});
