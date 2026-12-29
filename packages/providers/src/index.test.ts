import { type ChatMessage, ERROR_CODES, type ModelRef } from '@open-codesign/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

const getModelMock = vi.fn();
const completeSimpleMock = vi.fn();

vi.mock('@earendil-works/pi-ai', () => ({
  getModel: (...args: unknown[]) => getModelMock(...args),
  completeSimple: (...args: unknown[]) => completeSimpleMock(...args),
}));

import {
  CompletionLengthError,
  clampToThinkingLevelMap,
  complete,
  detectProviderFromKey,
  expandThinkingLevelMap,
  inferReasoning,
  resolveAuxiliaryReasoning,
} from './index';

const MODEL: ModelRef = { provider: 'openai', modelId: 'gpt-4o' };

afterEach(() => {
  getModelMock.mockReset();
  completeSimpleMock.mockReset();
});

describe('detectProviderFromKey', () => {
  it('recognizes Atlas Cloud API keys', () => {
    expect(detectProviderFromKey(' apikey-test ')).toBe('atlascloud');
  });

  it('recognizes LLMTR API keys', () => {
    expect(detectProviderFromKey(' llmtr-test ')).toBe('llmtr');
  });

  it('recognizes WorldRouter API keys before the generic sk- prefix', () => {
    expect(detectProviderFromKey(' sk-worldrouter-test ')).toBe('worldrouter');
    expect(detectProviderFromKey('sk-test')).toBe('openai');
  });
});

describe('complete', () => {
  it.each([
    [undefined, 'low'],
    ['high', 'high'],
    ['off', undefined],
  ] as const)('uses the Astra reasoning default unless overridden with %s', async (override, expected) => {
    completeSimpleMock.mockResolvedValueOnce({
      content: [{ type: 'text', text: 'OK' }],
      stopReason: 'stop',
      usage: { input: 1, output: 1, cost: { total: 0 } },
    });

    await complete(
      { provider: 'custom-coproxy-local', modelId: 'gpt-6-astra' },
      [{ role: 'user', content: 'Reply OK' }],
      {
        apiKey: '',
        allowKeyless: true,
        wire: 'openai-responses',
        baseUrl: 'http://127.0.0.1:18537/v1',
        ...(override !== undefined ? { reasoning: override } : {}),
      },
    );

    expect(completeSimpleMock.mock.calls[0]?.[2].reasoning).toBe(expected);
  });

  it('adapts shared chat history into pi-ai context for follow-up turns', async () => {
    getModelMock.mockReturnValue({
      id: 'gpt-4o',
      api: 'openai-completions',
      provider: 'openai',
    });
    completeSimpleMock.mockImplementationOnce(async (_model, context) => {
      expect(context.systemPrompt).toBe('You are open-codesign.');
      expect(context.messages).toEqual([
        {
          role: 'user',
          content: '介绍一下你自己',
          timestamp: 2,
        },
        {
          role: 'assistant',
          content: [{ type: 'text', text: '我是一个设计助手。' }],
          api: 'openai-completions',
          provider: 'openai',
          model: 'gpt-4o',
          usage: {
            input: 0,
            output: 0,
            cacheRead: 0,
            cacheWrite: 0,
            totalTokens: 0,
            cost: {
              input: 0,
              output: 0,
              cacheRead: 0,
              cacheWrite: 0,
              total: 0,
            },
          },
          stopReason: 'stop',
          timestamp: 3,
        },
        {
          role: 'user',
          content: '你可以干什么',
          timestamp: 4,
        },
      ]);

      return {
        role: 'assistant',
        content: [{ type: 'text', text: '我可以帮你生成设计稿。' }],
        api: 'openai-completions',
        provider: 'openai',
        model: 'gpt-4o',
        usage: {
          input: 12,
          output: 34,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 46,
          cost: {
            input: 0,
            output: 0,
            cacheRead: 0,
            cacheWrite: 0,
            total: 0.01,
          },
        },
        stopReason: 'stop',
        timestamp: Date.now(),
      };
    });

    const messages: ChatMessage[] = [
      { role: 'system', content: 'You are open-codesign.' },
      { role: 'user', content: '介绍一下你自己' },
      { role: 'assistant', content: '我是一个设计助手。' },
      { role: 'user', content: '你可以干什么' },
    ];

    const result = await complete(MODEL, messages, { apiKey: 'sk-test' });

    expect(result).toEqual({
      content: '我可以帮你生成设计稿。',
      inputTokens: 12,
      outputTokens: 34,
      costUsd: 0.01,
    });
  });

  it('throws instead of returning truncated output when pi-ai stops on length', async () => {
    getModelMock.mockReturnValue({
      id: 'gpt-4o',
      api: 'openai-completions',
      provider: 'openai',
    });
    completeSimpleMock.mockResolvedValueOnce({
      role: 'assistant',
      content: [{ type: 'text', text: 'partial artifact' }],
      api: 'openai-completions',
      provider: 'openai',
      model: 'gpt-4o',
      usage: {
        input: 1,
        output: 1,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 2,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: 'length',
      timestamp: Date.now(),
    });

    await expect(
      complete(MODEL, [{ role: 'user', content: 'hi' }], { apiKey: 'sk-test' }),
    ).rejects.toMatchObject({
      name: 'CompletionLengthError',
      code: ERROR_CODES.PROVIDER_ERROR,
      message: expect.stringContaining('token limit'),
      usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 },
    });
  });

  it('synthesizes a pass-through Model when openrouter id is missing from registry', async () => {
    getModelMock.mockReturnValue(undefined);
    completeSimpleMock.mockImplementationOnce(async (model, _context) => {
      expect(model).toEqual({
        id: 'xiaomi/mimo-v2-flash:free',
        name: 'xiaomi/mimo-v2-flash:free',
        api: 'openai-completions',
        provider: 'openrouter',
        baseUrl: 'https://openrouter.ai/api/v1',
        reasoning: true,
        input: ['text'],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: 131072,
        maxTokens: 131072,
      });
      return {
        role: 'assistant',
        content: [{ type: 'text', text: 'ok' }],
        api: 'openai-completions',
        provider: 'openrouter',
        model: 'xiaomi/mimo-v2-flash:free',
        usage: {
          input: 1,
          output: 1,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 2,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
        stopReason: 'stop',
        timestamp: Date.now(),
      };
    });

    const result = await complete(
      { provider: 'openrouter', modelId: 'xiaomi/mimo-v2-flash:free' },
      [{ role: 'user', content: 'hi' }],
      { apiKey: 'sk-or-test' },
    );

    expect(result.content).toBe('ok');
  });

  it('throws PROVIDER_MODEL_UNKNOWN for non-openrouter providers when registry misses', async () => {
    getModelMock.mockReturnValue(undefined);

    await expect(
      complete({ provider: 'openai', modelId: 'gpt-future' }, [{ role: 'user', content: 'hi' }], {
        apiKey: 'sk-test',
      }),
    ).rejects.toMatchObject({ code: 'PROVIDER_MODEL_UNKNOWN' });
    expect(completeSimpleMock).not.toHaveBeenCalled();
  });

  it('allows keyless custom gateways by passing a local placeholder key and extra headers', async () => {
    getModelMock.mockReturnValue(undefined);
    completeSimpleMock.mockImplementationOnce(async (_model, _context, opts) => {
      expect(opts.apiKey).toBe('open-codesign-keyless');
      expect(opts.headers).toEqual({ 'x-proxy-auth': 'local' });
      return {
        role: 'assistant',
        content: [{ type: 'text', text: 'ok' }],
        api: 'openai-completions',
        provider: 'codex-proxy',
        model: 'gpt-5.3-codex',
        usage: {
          input: 1,
          output: 1,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 2,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
        stopReason: 'stop',
        timestamp: Date.now(),
      };
    });

    const result = await complete(
      { provider: 'codex-proxy', modelId: 'gpt-5.3-codex' },
      [{ role: 'user', content: 'hi' }],
      {
        apiKey: '',
        allowKeyless: true,
        wire: 'openai-chat',
        baseUrl: 'https://proxy.example.test/v1',
        httpHeaders: { 'x-proxy-auth': 'local' },
      },
    );

    expect(result.content).toBe('ok');
  });

  it('rejects whitespace-only apiKey unless keyless mode is explicit', async () => {
    await expect(
      complete(MODEL, [{ role: 'user', content: 'hi' }], { apiKey: '   ' }),
    ).rejects.toMatchObject({ code: ERROR_CODES.PROVIDER_AUTH_MISSING });
    expect(completeSimpleMock).not.toHaveBeenCalled();
  });

  it('uses the keyless placeholder for whitespace-only apiKey in explicit keyless mode', async () => {
    getModelMock.mockReturnValue(undefined);
    completeSimpleMock.mockImplementationOnce(async (_model, _context, opts) => {
      expect(opts.apiKey).toBe('open-codesign-keyless');
      return {
        role: 'assistant',
        content: [{ type: 'text', text: 'ok' }],
        api: 'openai-completions',
        provider: 'local-proxy',
        model: 'llama3',
        usage: {
          input: 1,
          output: 1,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 2,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
        stopReason: 'stop',
        timestamp: Date.now(),
      };
    });

    const result = await complete(
      { provider: 'local-proxy', modelId: 'llama3' },
      [{ role: 'user', content: 'hi' }],
      {
        apiKey: '   ',
        allowKeyless: true,
        wire: 'openai-chat',
        baseUrl: 'http://localhost:11434/v1',
      },
    );

    expect(result.content).toBe('ok');
  });

  it('canonicalizes openai-chat baseUrl the same way generate and connection tests do', async () => {
    getModelMock.mockReturnValue(undefined);
    completeSimpleMock.mockImplementationOnce(async (model, _context, opts) => {
      expect(opts.baseUrl).toBe('https://gateway.example.com/v1');
      expect(model.baseUrl).toBe('https://gateway.example.com/v1');
      return {
        role: 'assistant',
        content: [{ type: 'text', text: 'ok' }],
        api: 'openai-completions',
        provider: 'gateway',
        model: 'gpt-4o',
        usage: {
          input: 1,
          output: 1,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 2,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
        stopReason: 'stop',
        timestamp: Date.now(),
      };
    });

    await complete({ provider: 'gateway', modelId: 'gpt-4o' }, [{ role: 'user', content: 'hi' }], {
      apiKey: 'sk-test',
      wire: 'openai-chat',
      baseUrl: 'https://gateway.example.com',
    });
    expect(completeSimpleMock).toHaveBeenCalledTimes(1);
  });

  it('appends image inputs to the final user turn for openai-codex-responses', async () => {
    getModelMock.mockReturnValue({
      id: 'gpt-5.4',
      api: 'openai-codex-responses',
      provider: 'openai-codex',
      input: ['text', 'image'],
    });
    completeSimpleMock.mockImplementationOnce(async (_model, context) => {
      expect(context.messages).toEqual([
        {
          role: 'user',
          content: 'earlier turn',
          timestamp: 1,
        },
        {
          role: 'assistant',
          content: [{ type: 'text', text: 'tell me more' }],
          api: 'openai-codex-responses',
          provider: 'openai-codex',
          model: 'gpt-5.4',
          usage: {
            input: 0,
            output: 0,
            cacheRead: 0,
            cacheWrite: 0,
            totalTokens: 0,
            cost: {
              input: 0,
              output: 0,
              cacheRead: 0,
              cacheWrite: 0,
              total: 0,
            },
          },
          stopReason: 'stop',
          timestamp: 2,
        },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'use this screenshot' },
            { type: 'image', data: 'AAAA', mimeType: 'image/png' },
          ],
          timestamp: 3,
        },
      ]);
      return {
        role: 'assistant',
        content: [{ type: 'text', text: 'ok' }],
        api: 'openai-codex-responses',
        provider: 'openai-codex',
        model: 'gpt-5.4',
        usage: {
          input: 1,
          output: 1,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 2,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
        stopReason: 'stop',
        timestamp: Date.now(),
      };
    });

    const result = await complete(
      { provider: 'chatgpt-codex', modelId: 'gpt-5.4' },
      [
        { role: 'user', content: 'earlier turn' },
        { role: 'assistant', content: 'tell me more' },
        { role: 'user', content: 'use this screenshot' },
      ],
      {
        apiKey: 'token',
        wire: 'openai-codex-responses',
        userImages: [{ data: 'AAAA', mimeType: 'image/png' }],
      },
    );

    expect(result.content).toBe('ok');
  });

  it('keeps image inputs for synthesized openai-chat models', async () => {
    getModelMock.mockReturnValue(undefined);
    completeSimpleMock.mockImplementationOnce(async (model, context) => {
      expect(model).toMatchObject({
        api: 'openai-completions',
        input: ['text', 'image'],
        baseUrl: 'https://gateway.example.test/v1',
      });
      expect(context.messages).toEqual([
        {
          role: 'user',
          content: [
            { type: 'text', text: 'use this screenshot' },
            { type: 'image', data: 'AAAA', mimeType: 'image/png' },
          ],
          timestamp: 1,
        },
      ]);
      return {
        role: 'assistant',
        content: [{ type: 'text', text: 'ok' }],
        api: 'openai-completions',
        provider: 'custom-openai',
        model: 'local-text-or-vision-model',
        usage: {
          input: 1,
          output: 1,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 2,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
        stopReason: 'stop',
        timestamp: Date.now(),
      };
    });

    const result = await complete(
      { provider: 'custom-openai', modelId: 'local-text-or-vision-model' },
      [{ role: 'user', content: 'use this screenshot' }],
      {
        apiKey: 'sk-test',
        wire: 'openai-chat',
        baseUrl: 'https://gateway.example.test/v1',
        userImages: [{ data: 'AAAA', mimeType: 'image/png' }],
      },
    );

    expect(result.content).toBe('ok');
  });

  it('synthesizes openai-chat PiModel with reasoning=false for Qwen DashScope (#183)', async () => {
    getModelMock.mockReturnValue(undefined);
    completeSimpleMock.mockImplementationOnce(async (model) => {
      expect(model.reasoning).toBe(false);
      expect(model.api).toBe('openai-completions');
      expect(model.baseUrl).toBe('https://dashscope.aliyuncs.com/compatible-mode/v1');
      return {
        role: 'assistant',
        content: [{ type: 'text', text: 'ok' }],
        api: 'openai-completions',
        provider: 'custom-qwen',
        model: 'qwen3.6-plus',
        usage: {
          input: 1,
          output: 1,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 2,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
        stopReason: 'stop',
        timestamp: Date.now(),
      };
    });

    await complete(
      { provider: 'custom-qwen', modelId: 'qwen3.6-plus' },
      [{ role: 'user', content: 'hi' }],
      {
        apiKey: 'sk-test',
        wire: 'openai-chat',
        baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      },
    );
  });

  it('synthesizes custom openai-chat reasoning models without developer-role support', async () => {
    getModelMock.mockReturnValue(undefined);
    completeSimpleMock.mockImplementationOnce(async (model) => {
      expect(model.reasoning).toBe(true);
      expect(model.compat?.supportsDeveloperRole).toBe(false);
      expect(model.baseUrl).toBe('https://services.ai.azure.com/openai/v1');
      return {
        role: 'assistant',
        content: [{ type: 'text', text: 'ok' }],
        api: 'openai-completions',
        provider: 'custom-azure',
        model: 'gpt-5.5',
        usage: {
          input: 1,
          output: 1,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 2,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
        stopReason: 'stop',
        timestamp: Date.now(),
      };
    });

    const result = await complete(
      { provider: 'custom-azure', modelId: 'gpt-5.5' },
      [{ role: 'user', content: 'hello' }],
      {
        apiKey: 'sk-test',
        wire: 'openai-chat',
        baseUrl: 'https://services.ai.azure.com/openai/v1',
      },
    );

    expect(result.content).toBe('ok');
  });

  it('uses conservative OpenAI-chat compat for DeepInfra endpoints', async () => {
    getModelMock.mockReturnValue(undefined);
    completeSimpleMock.mockImplementationOnce(async (model) => {
      expect(model.api).toBe('openai-completions');
      expect(model.baseUrl).toBe('https://api.deepinfra.com/v1/openai');
      expect(model.compat).toMatchObject({
        supportsDeveloperRole: false,
        supportsReasoningEffort: false,
        supportsStore: false,
        supportsStrictMode: false,
        maxTokensField: 'max_tokens',
      });
      return {
        role: 'assistant',
        content: [{ type: 'text', text: 'ok' }],
        api: 'openai-completions',
        provider: 'custom-deepinfra',
        model: 'deepseek-ai/DeepSeek-V4-Flash',
        usage: {
          input: 1,
          output: 1,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 2,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
        stopReason: 'stop',
        timestamp: Date.now(),
      };
    });

    await complete(
      { provider: 'custom-deepinfra', modelId: 'deepseek-ai/DeepSeek-V4-Flash' },
      [{ role: 'user', content: 'hello' }],
      {
        apiKey: 'sk-test',
        wire: 'openai-chat',
        baseUrl: 'https://api.deepinfra.com/v1/openai',
      },
    );
  });

  it('synthesizes Kimi and MiniMax openai-chat models with reasoning disabled', async () => {
    getModelMock.mockReturnValue(undefined);
    completeSimpleMock.mockImplementation(async (model) => {
      expect(model.reasoning).toBe(false);
      expect(model.api).toBe('openai-completions');
      expect(model.compat?.supportsDeveloperRole).toBe(false);
      return {
        role: 'assistant',
        content: [{ type: 'text', text: 'ok' }],
        api: 'openai-completions',
        provider: model.provider,
        model: model.id,
        usage: {
          input: 1,
          output: 1,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 2,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
        stopReason: 'stop',
        timestamp: Date.now(),
      };
    });

    await complete(
      { provider: 'custom-azure-kimi', modelId: 'Kimi-K2.6-2026-04-20' },
      [{ role: 'user', content: 'hello' }],
      {
        apiKey: 'sk-test',
        wire: 'openai-chat',
        baseUrl: 'https://services.ai.azure.com/openai/v1',
      },
    );
    await complete(
      { provider: 'custom-minimax', modelId: 'minimax/minimax-m2.7' },
      [{ role: 'user', content: 'hello' }],
      {
        apiKey: 'sk-test',
        wire: 'openai-chat',
        baseUrl: 'https://api.minimaxi.com/v1',
      },
    );
  });

  it('forwards the per-request timeout to pi-ai', async () => {
    completeSimpleMock.mockResolvedValueOnce({
      content: [{ type: 'text', text: 'OK' }],
      stopReason: 'stop',
      usage: { input: 1, output: 1, cost: { total: 0 } },
    });

    await complete(
      { provider: 'custom-lmstudio', modelId: 'qwen3.6-35b-a3b' },
      [{ role: 'user', content: 'Reply OK' }],
      {
        apiKey: '',
        allowKeyless: true,
        wire: 'openai-chat',
        baseUrl: 'http://127.0.0.1:1234/v1',
        timeoutMs: 7_200_000,
      },
    );

    expect(completeSimpleMock.mock.calls[0]?.[2].timeoutMs).toBe(7_200_000);
  });

  it('omits pi-ai reasoning option when caller explicitly sets reasoning off', async () => {
    getModelMock.mockReturnValue(undefined);
    completeSimpleMock.mockImplementationOnce(async (_model, _context, opts) => {
      expect(opts.reasoning).toBeUndefined();
      return {
        role: 'assistant',
        content: [{ type: 'text', text: 'ok' }],
        api: 'openai-completions',
        provider: 'custom-openai',
        model: 'gpt-5.5',
        usage: {
          input: 1,
          output: 1,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 2,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
        stopReason: 'stop',
        timestamp: Date.now(),
      };
    });

    const result = await complete(
      { provider: 'custom-openai', modelId: 'gpt-5.5' },
      [{ role: 'user', content: 'hello' }],
      {
        apiKey: 'sk-test',
        wire: 'openai-chat',
        baseUrl: 'https://proxy.example.com/v1',
        reasoning: 'off',
      },
    );

    expect(result.content).toBe('ok');
  });

  it('rejects oversized combined image inputs for openai-codex-responses', async () => {
    getModelMock.mockReturnValue({
      id: 'gpt-5.4',
      api: 'openai-codex-responses',
      provider: 'openai-codex',
      input: ['text', 'image'],
    });

    await expect(
      complete(
        { provider: 'chatgpt-codex', modelId: 'gpt-5.4' },
        [{ role: 'user', content: 'use these screenshots' }],
        {
          apiKey: 'token',
          wire: 'openai-codex-responses',
          userImages: [
            { data: 'A'.repeat(2_700_000), mimeType: 'image/png' },
            { data: 'A'.repeat(2_700_000), mimeType: 'image/png' },
          ],
        },
      ),
    ).rejects.toMatchObject({ code: 'ATTACHMENT_TOO_LARGE' });
  });

  it('strips models/ prefix from modelId when routing through Gemini OpenAI-compat endpoint', async () => {
    getModelMock.mockReturnValue(undefined);
    completeSimpleMock.mockImplementationOnce(async (piModel) => {
      expect(piModel.id).toBe('gemini-2-pro');
      return {
        role: 'assistant',
        content: [{ type: 'text', text: 'hi' }],
        api: 'openai-completions',
        provider: 'custom-gemini',
        model: 'gemini-2-pro',
        usage: {
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 0,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
        stopReason: 'stop',
        timestamp: Date.now(),
      };
    });

    await complete(
      { provider: 'custom-gemini', modelId: 'models/gemini-2-pro' },
      [{ role: 'user', content: 'hello' }],
      {
        apiKey: 'token',
        wire: 'openai-chat',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/',
      },
    );

    expect(getModelMock).toHaveBeenCalledWith('custom-gemini', 'gemini-2-pro');
  });
});

describe('complete — openai-responses strict instructions', () => {
  it('injects top-level instructions and strips system/developer input items via onPayload', async () => {
    getModelMock.mockReturnValue({
      id: 'gpt-5.1',
      api: 'openai-responses',
      provider: 'openai',
    });

    let capturedOnPayload:
      | ((payload: unknown) => unknown | Promise<unknown | undefined>)
      | undefined;

    completeSimpleMock.mockImplementationOnce(async (_model, _context, opts) => {
      capturedOnPayload = opts.onPayload;
      return {
        role: 'assistant',
        content: [{ type: 'text', text: 'ok' }],
        api: 'openai-responses',
        provider: 'openai',
        model: 'gpt-5.1',
        usage: {
          input: 1,
          output: 1,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 2,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
        stopReason: 'stop',
        timestamp: Date.now(),
      };
    });

    await complete(
      { provider: 'openai', modelId: 'gpt-5.1' },
      [
        { role: 'system', content: 'You are open-codesign.' },
        { role: 'user', content: 'hi' },
      ],
      { apiKey: 'sk-test' },
    );

    expect(capturedOnPayload).toBeDefined();

    const params = {
      input: [
        { role: 'system', content: 'ignored' },
        { role: 'developer', content: 'ignored' },
        { role: 'user', content: [{ type: 'input_text', text: 'hi' }] },
      ],
    };
    const mutated = (await capturedOnPayload?.(params)) as {
      instructions?: string;
      input: Array<{ role: string }>;
    };

    expect(mutated.instructions).toBe('You are open-codesign.');
    expect(mutated.input.map((entry) => entry.role)).toEqual(['user']);
  });

  it('does not attach onPayload when systemPrompt is empty', async () => {
    getModelMock.mockReturnValue({
      id: 'gpt-5.1',
      api: 'openai-responses',
      provider: 'openai',
    });

    completeSimpleMock.mockImplementationOnce(async (_model, _context, opts) => {
      expect(opts.onPayload).toBeUndefined();
      return {
        role: 'assistant',
        content: [{ type: 'text', text: 'ok' }],
        api: 'openai-responses',
        provider: 'openai',
        model: 'gpt-5.1',
        usage: {
          input: 1,
          output: 1,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 2,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
        stopReason: 'stop',
        timestamp: Date.now(),
      };
    });

    await complete({ provider: 'openai', modelId: 'gpt-5.1' }, [{ role: 'user', content: 'hi' }], {
      apiKey: 'sk-test',
    });
  });

  it('does not attach onPayload for anthropic-messages wire even with systemPrompt', async () => {
    getModelMock.mockReturnValue({
      id: 'claude-4.7-sonnet',
      api: 'anthropic-messages',
      provider: 'anthropic',
    });

    completeSimpleMock.mockImplementationOnce(async (_model, _context, opts) => {
      expect(opts.onPayload).toBeUndefined();
      return {
        role: 'assistant',
        content: [{ type: 'text', text: 'ok' }],
        api: 'anthropic-messages',
        provider: 'anthropic',
        model: 'claude-4.7-sonnet',
        usage: {
          input: 1,
          output: 1,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 2,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
        stopReason: 'stop',
        timestamp: Date.now(),
      };
    });

    await complete(
      { provider: 'anthropic', modelId: 'claude-4.7-sonnet' },
      [
        { role: 'system', content: 'You are open-codesign.' },
        { role: 'user', content: 'hi' },
      ],
      { apiKey: 'sk-ant-test' },
    );
  });
});

describe('thinkingLevelMap', () => {
  it('expands the whitelist and marks unlisted levels unsupported', () => {
    expect(
      expandThinkingLevelMap({ off: 'none', low: 'low', medium: 'medium', xhigh: 'xhigh' }),
    ).toEqual({
      off: 'none',
      minimal: null,
      low: 'low',
      medium: 'medium',
      high: null,
      xhigh: 'xhigh',
    });
  });

  it('flags the synthesized model as reasoning and forwards the map to pi-ai', async () => {
    completeSimpleMock.mockResolvedValueOnce({
      content: [{ type: 'text', text: 'OK' }],
      stopReason: 'stop',
      usage: { input: 1, output: 1, cost: { total: 0 } },
    });

    await complete(
      { provider: 'custom-ninfer', modelId: 'qwen-local' },
      [{ role: 'user', content: 'Reply OK' }],
      {
        apiKey: '',
        allowKeyless: true,
        wire: 'openai-chat',
        baseUrl: 'http://127.0.0.1:8090/v1',
        reasoning: 'xhigh',
        thinkingLevelMap: { off: 'none', low: 'low', medium: 'medium', xhigh: 'xhigh' },
      },
    );

    const [model, , piOpts] = completeSimpleMock.mock.calls[0] as [
      { reasoning?: boolean; thinkingLevelMap?: Record<string, string | null> },
      unknown,
      { reasoning?: string },
    ];
    expect(model.reasoning).toBe(true);
    expect(model.thinkingLevelMap).toEqual({
      off: 'none',
      minimal: null,
      low: 'low',
      medium: 'medium',
      high: null,
      xhigh: 'xhigh',
    });
    expect(piOpts.reasoning).toBe('xhigh');
  });

  it('clamps a masked requested level before forwarding it to pi-ai', async () => {
    completeSimpleMock.mockResolvedValueOnce({
      content: [{ type: 'text', text: 'OK' }],
      stopReason: 'stop',
      usage: { input: 1, output: 1, cost: { total: 0 } },
    });

    await complete(
      { provider: 'custom-ninfer', modelId: 'qwen-local' },
      [{ role: 'user', content: 'Reply OK' }],
      {
        apiKey: '',
        allowKeyless: true,
        wire: 'openai-chat',
        baseUrl: 'http://127.0.0.1:8090/v1',
        reasoning: 'high',
        thinkingLevelMap: { off: 'none', low: 'low', medium: 'medium', xhigh: 'xhigh' },
      },
    );

    const piOpts = completeSimpleMock.mock.calls[0]?.[2] as { reasoning?: string };
    expect(piOpts.reasoning).toBe('xhigh');
  });
});

describe('clampToThinkingLevelMap', () => {
  const map = { off: 'none', low: 'low', medium: 'medium', xhigh: 'xhigh' };

  it('passes listed levels through unchanged', () => {
    expect(clampToThinkingLevelMap('medium', map)).toBe('medium');
    expect(clampToThinkingLevelMap('off', map)).toBe('off');
  });

  it('prefers the closest deeper level, then the closest shallower one', () => {
    const sparse = { off: 'none', medium: 'medium', xhigh: 'xhigh' };
    expect(clampToThinkingLevelMap('minimal', sparse)).toBe('medium');
    expect(clampToThinkingLevelMap('low', sparse)).toBe('medium');
    expect(clampToThinkingLevelMap('high', map)).toBe('xhigh');
  });

  it('falls back to the closest shallower level when nothing deeper is listed', () => {
    const shallow = { off: 'none', low: 'low', medium: 'medium' };
    expect(clampToThinkingLevelMap('high', shallow)).toBe('medium');
    expect(clampToThinkingLevelMap('xhigh', shallow)).toBe('medium');
  });

  it('never escalates off, even when the map omits it', () => {
    expect(clampToThinkingLevelMap('off', { low: 'low' })).toBe('off');
  });

  it('clamps to off when an explicit whitelist lists no levels', () => {
    expect(clampToThinkingLevelMap('high', {})).toBe('off');
  });

  it('passes the level through untouched when no map is configured', () => {
    expect(clampToThinkingLevelMap('high', undefined)).toBe('high');
  });
});

describe('inferReasoning', () => {
  it('returns false for Qwen DashScope via openai-chat (#183)', () => {
    expect(
      inferReasoning(
        'openai-chat',
        'qwen3.6-plus',
        'https://dashscope.aliyuncs.com/compatible-mode/v1',
      ),
    ).toBe(false);
  });

  it('returns false for DeepSeek via openai-chat', () => {
    expect(inferReasoning('openai-chat', 'deepseek-chat', 'https://api.deepseek.com/v1')).toBe(
      false,
    );
  });

  it('returns false for GLM (BigModel) via openai-chat', () => {
    expect(inferReasoning('openai-chat', 'glm-4.6v', 'https://open.bigmodel.cn/api/paas/v4')).toBe(
      false,
    );
  });

  it('returns false for OpenAI official non-reasoning model (gpt-4o)', () => {
    expect(inferReasoning('openai-chat', 'gpt-4o', 'https://api.openai.com/v1')).toBe(false);
  });

  it('returns true for OpenAI official gpt-5 family via openai-chat', () => {
    expect(inferReasoning('openai-chat', 'gpt-5-turbo', 'https://api.openai.com/v1')).toBe(true);
  });

  it('returns true for OpenAI official o3 family via openai-chat', () => {
    expect(inferReasoning('openai-chat', 'o3-mini', 'https://api.openai.com/v1')).toBe(true);
  });

  it('returns true for openai-responses regardless of model id (preserves #134 fix)', () => {
    expect(inferReasoning('openai-responses', 'gpt-5.4', 'https://proxy.example/v1')).toBe(true);
  });

  it('returns true for anthropic wire', () => {
    expect(inferReasoning('anthropic', 'claude-opus-4-5', 'https://api.anthropic.com')).toBe(true);
  });

  it('returns false when wire is undefined', () => {
    expect(inferReasoning(undefined, 'gpt-4o', 'https://api.openai.com/v1')).toBe(false);
  });

  it('returns true for third-party openai-chat with reasoning model ID (issue #188)', () => {
    // univibe/custom proxy with Claude 4 model
    expect(inferReasoning('openai-chat', 'claude-opus-4-6', 'https://api.univibe.cc/openai')).toBe(
      true,
    );
    expect(
      inferReasoning('openai-chat', 'claude-sonnet-4-6', 'https://api.univibe.cc/openai'),
    ).toBe(true);
    // OpenRouter-style paths on custom proxy
    expect(
      inferReasoning('openai-chat', 'anthropic/claude-opus-4-6', 'https://my-proxy.example/v1'),
    ).toBe(true);
    // OpenAI-style namespaced paths on custom proxy
    expect(inferReasoning('openai-chat', 'openai/o3-mini', 'https://my-proxy.example/v1')).toBe(
      true,
    );
    expect(inferReasoning('openai-chat', 'openai/gpt-5.1', 'https://my-proxy.example/v1')).toBe(
      true,
    );
    // o1 on custom proxy
    expect(inferReasoning('openai-chat', 'o1-mini', 'https://my-proxy.example/v1')).toBe(true);
    // qwen/qwq on custom proxy
    expect(
      inferReasoning('openai-chat', 'qwen/qwq-32b-preview', 'https://my-proxy.example/v1'),
    ).toBe(true);
  });

  it('returns false for third-party openai-chat with non-reasoning model ID', () => {
    expect(
      inferReasoning(
        'openai-chat',
        'Kimi-K2.6-2026-04-20',
        'https://services.ai.azure.com/openai/v1',
      ),
    ).toBe(false);
    expect(
      inferReasoning('openai-chat', 'moonshotai/kimi-k2-instruct', 'https://my-proxy.example/v1'),
    ).toBe(false);
    expect(inferReasoning('openai-chat', 'MiniMax-M2.7', 'https://api.minimaxi.com/v1')).toBe(
      false,
    );
    expect(
      inferReasoning('openai-chat', 'minimax/minimax-m2.7', 'https://api.minimaxi.com/v1'),
    ).toBe(false);
    expect(
      inferReasoning(
        'openai-chat',
        'qwen3.6-plus',
        'https://dashscope.aliyuncs.com/compatible-mode/v1',
      ),
    ).toBe(false);
    expect(inferReasoning('openai-chat', 'deepseek-chat', 'https://api.deepseek.com/v1')).toBe(
      false,
    );
    expect(inferReasoning('openai-chat', 'glm-4.6v', 'https://open.bigmodel.cn/api/paas/v4')).toBe(
      false,
    );
    expect(
      inferReasoning(
        'openai-chat',
        'qwen3-32b',
        'https://dashscope.aliyuncs.com/compatible-mode/v1',
      ),
    ).toBe(false);
    expect(
      inferReasoning(
        'openai-chat',
        'qwen/qwen3-30b-a3b-instruct-2507',
        'https://my-proxy.example/v1',
      ),
    ).toBe(false);
    expect(
      inferReasoning('openai-chat', 'deepseek-r1', 'https://api.deepinfra.com/v1/openai'),
    ).toBe(false);
  });

  it('returns true for MiniMax M2 on OpenRouter and unprefixed reasoning models on openai-chat gateways', () => {
    expect(
      inferReasoning('openai-chat', 'minimax/minimax-m2', 'https://openrouter.ai/api/v1'),
    ).toBe(true);
    expect(
      inferReasoning('openai-chat', 'minimax/minimax-m2.7', 'https://openrouter.ai/api/v1'),
    ).toBe(true);
    expect(inferReasoning('openai-chat', 'deepseek-reasoner', 'https://api.deepseek.com/v1')).toBe(
      true,
    );
    expect(inferReasoning('openai-chat', 'deepseek-r1', 'https://my-proxy.example/v1')).toBe(true);
    expect(
      inferReasoning(
        'openai-chat',
        'gemini-2.5-pro',
        'https://generativelanguage.googleapis.com/v1beta/openai',
      ),
    ).toBe(true);
    expect(inferReasoning('openai-chat', 'claude-3.7-sonnet', 'https://my-proxy.example/v1')).toBe(
      true,
    );
    expect(inferReasoning('openai-chat', 'grok-3-mini', 'https://my-proxy.example/v1')).toBe(true);
    expect(inferReasoning('openai-chat', 'qwen3-235b-a22b', 'https://my-proxy.example/v1')).toBe(
      true,
    );
  });
});

describe('resolveAuxiliaryReasoning', () => {
  it('handles gpt-6-astra required reasoning, prefers mapped low, and flags incompatible explicit off / off-only / empty maps on Responses', () => {
    expect(
      resolveAuxiliaryReasoning({
        modelId: 'gpt-6-astra',
        api: 'openai-responses',
        reasoningSupported: true,
      }),
    ).toEqual({ reasoning: 'low', effectiveReasoning: 'low', reasoningActive: true });

    expect(
      resolveAuxiliaryReasoning({
        modelId: 'openai/gpt-6-astra',
        api: 'openai-responses',
        reasoningSupported: true,
        requestedReasoning: 'high',
      }),
    ).toEqual({ reasoning: 'low', effectiveReasoning: 'low', reasoningActive: true });

    // Prefer the required default ('low') over 'minimal' when both are mapped.
    expect(
      resolveAuxiliaryReasoning({
        modelId: 'gpt-6-astra',
        api: 'openai-responses',
        reasoningSupported: true,
        requestedReasoning: 'high',
        thinkingLevelMap: { minimal: 'minimal', low: 'low', high: 'high' },
      }),
    ).toEqual({ reasoning: 'low', effectiveReasoning: 'low', reasoningActive: true });

    // Explicit off, off-only, and empty maps on Responses are flagged incompatible instead of silently escalating or sending none.
    expect(
      resolveAuxiliaryReasoning({
        modelId: 'gpt-6-astra',
        api: 'openai-responses',
        reasoningSupported: true,
        requestedReasoning: 'off',
      }),
    ).toMatchObject({
      reasoning: undefined,
      effectiveReasoning: 'off',
      reasoningActive: false,
      incompatibleReason: expect.stringContaining('gpt-6-astra'),
    });

    expect(
      resolveAuxiliaryReasoning({
        modelId: 'gpt-6-astra',
        api: 'openai-responses',
        reasoningSupported: true,
        requestedReasoning: 'high',
        thinkingLevelMap: { off: 'none' },
      }),
    ).toMatchObject({
      reasoning: undefined,
      effectiveReasoning: 'off',
      reasoningActive: false,
      incompatibleReason: expect.stringContaining('thinkingLevelMap'),
    });

    expect(
      resolveAuxiliaryReasoning({
        modelId: 'gpt-6-astra',
        api: 'openai-responses',
        reasoningSupported: true,
        thinkingLevelMap: {},
      }),
    ).toMatchObject({
      reasoning: undefined,
      effectiveReasoning: 'off',
      reasoningActive: false,
      incompatibleReason: expect.stringContaining('thinkingLevelMap'),
    });
  });

  it('prefers supported off on sparse maps before escalating above low, while picking minimal/medium when off is absent', () => {
    for (const requestedReasoning of [undefined, 'low', 'high'] as const) {
      expect(
        resolveAuxiliaryReasoning({
          modelId: 'gpt-5.4',
          api: 'openai-responses',
          reasoningSupported: true,
          requestedReasoning,
          thinkingLevelMap: { off: 'none', high: 'high' },
        }),
      ).toEqual({ reasoning: undefined, effectiveReasoning: 'off', reasoningActive: false });

      expect(
        resolveAuxiliaryReasoning({
          modelId: 'gpt-5.4',
          api: 'openai-responses',
          reasoningSupported: true,
          requestedReasoning,
          thinkingLevelMap: { off: 'none', xhigh: 'xhigh' },
        }),
      ).toEqual({ reasoning: undefined, effectiveReasoning: 'off', reasoningActive: false });
    }

    expect(
      resolveAuxiliaryReasoning({
        modelId: 'gpt-5.4',
        api: 'openai-responses',
        reasoningSupported: true,
        thinkingLevelMap: { off: 'none', low: 'low', high: 'high' },
      }),
    ).toEqual({ reasoning: 'low', effectiveReasoning: 'low', reasoningActive: true });

    expect(
      resolveAuxiliaryReasoning({
        modelId: 'gpt-5.4',
        api: 'openai-responses',
        reasoningSupported: true,
        requestedReasoning: 'high',
        thinkingLevelMap: { minimal: 'minimal', high: 'high' },
      }),
    ).toEqual({ reasoning: 'minimal', effectiveReasoning: 'minimal', reasoningActive: true });

    expect(
      resolveAuxiliaryReasoning({
        modelId: 'gpt-5.4',
        api: 'openai-responses',
        reasoningSupported: true,
        requestedReasoning: 'high',
        thinkingLevelMap: { medium: 'medium', high: 'high' },
      }),
    ).toEqual({ reasoning: 'medium', effectiveReasoning: 'medium', reasoningActive: true });

    expect(
      resolveAuxiliaryReasoning({
        modelId: 'gpt-5.4',
        api: 'openai-responses',
        reasoningSupported: true,
        requestedReasoning: 'high',
        thinkingLevelMap: {},
      }),
    ).toEqual({ reasoning: undefined, effectiveReasoning: 'off', reasoningActive: false });
  });

  it('clamps catalog partial thinkingLevelMap so effectiveReasoning agrees with the clamped wire effort', () => {
    // Models like gpt-5.5-pro mark off/minimal/low null while leaving medium/high/xhigh supported.
    expect(
      resolveAuxiliaryReasoning({
        modelId: 'gpt-5.5-pro',
        api: 'openai-responses',
        reasoningSupported: true,
        catalogThinkingLevelMap: { off: null, minimal: null, low: null },
      }),
    ).toEqual({ reasoning: 'medium', effectiveReasoning: 'medium', reasoningActive: true });
  });

  it('disables optional native thinking on Anthropic Messages and native Google, while respecting transport differences', () => {
    expect(
      resolveAuxiliaryReasoning({
        modelId: 'claude-sonnet-4-6',
        api: 'anthropic-messages',
        reasoningSupported: true,
        requestedReasoning: 'high',
      }),
    ).toEqual({ reasoning: undefined, effectiveReasoning: 'off', reasoningActive: false });

    // Proxy whitelist excluding off preserves shallowest legal tier when requested.
    expect(
      resolveAuxiliaryReasoning({
        modelId: 'claude-sonnet-4-6',
        api: 'anthropic-messages',
        reasoningSupported: true,
        requestedReasoning: 'high',
        thinkingLevelMap: { medium: 'medium', high: 'high' },
      }),
    ).toEqual({ reasoning: 'medium', effectiveReasoning: 'medium', reasoningActive: true });

    // Same Claude model on an OpenAI-compatible gateway uses the gateway transport policy.
    expect(
      resolveAuxiliaryReasoning({
        modelId: 'claude-sonnet-4-6',
        api: 'openai-completions',
        reasoningSupported: true,
        requestedReasoning: 'high',
      }),
    ).toEqual({ reasoning: 'low', effectiveReasoning: 'low', reasoningActive: true });

    expect(
      resolveAuxiliaryReasoning({
        modelId: 'gemini-2.5-pro',
        api: 'google-generative-ai',
        reasoningSupported: true,
        requestedReasoning: 'high',
      }),
    ).toEqual({ reasoning: undefined, effectiveReasoning: 'off', reasoningActive: false });

    // Gemini on OpenAI-compat preset without reasoning support stays off.
    expect(
      resolveAuxiliaryReasoning({
        modelId: 'gemini-2.5-pro',
        api: 'openai-completions',
        reasoningSupported: false,
      }),
    ).toEqual({ reasoning: undefined, effectiveReasoning: 'off', reasoningActive: false });
  });

  it('explicitly requests low on OpenAI o3/gpt-5/Codex routes, omits on non-reasoning and DeepInfra, and preserves unset on unknown routes', () => {
    expect(
      resolveAuxiliaryReasoning({
        modelId: 'o3',
        api: 'openai-completions',
        reasoningSupported: true,
      }),
    ).toEqual({ reasoning: 'low', effectiveReasoning: 'low', reasoningActive: true });

    expect(
      resolveAuxiliaryReasoning({
        modelId: 'gpt-5.4',
        api: 'openai-codex-responses',
        reasoningSupported: true,
        requestedReasoning: 'xhigh',
      }),
    ).toEqual({ reasoning: 'low', effectiveReasoning: 'low', reasoningActive: true });

    expect(
      resolveAuxiliaryReasoning({
        modelId: 'gpt-4o',
        api: 'openai-completions',
        reasoningSupported: false,
        requestedReasoning: 'high',
      }),
    ).toEqual({ reasoning: undefined, effectiveReasoning: 'off', reasoningActive: false });

    expect(
      resolveAuxiliaryReasoning({
        modelId: 'deepseek-r1',
        api: 'openai-completions',
        reasoningSupported: true,
        requestedReasoning: 'high',
        compat: { supportsReasoningEffort: false },
      }),
    ).toEqual({ reasoning: undefined, effectiveReasoning: 'off', reasoningActive: false });

    expect(
      resolveAuxiliaryReasoning({
        modelId: 'anthropic/claude-sonnet-4',
        api: 'openai-completions',
        reasoningSupported: true,
      }),
    ).toEqual({ reasoning: undefined, effectiveReasoning: 'off', reasoningActive: false });
  });

  it('complete({ auxiliary: true }) applies provider-aware policy, rejects incompatible Astra off before transport, and propagates metadata on CompletionLengthError', async () => {
    getModelMock.mockReturnValueOnce({
      id: 'claude-sonnet-4-6',
      api: 'anthropic-messages',
      provider: 'anthropic',
      reasoning: true,
      cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
    });
    completeSimpleMock.mockResolvedValueOnce({
      content: [{ type: 'text', text: 'Short Title' }],
      stopReason: 'stop',
      usage: { input: 20, output: 5, cost: { total: 0.0001 } },
    });

    const anthropicRes = await complete(
      { provider: 'anthropic', modelId: 'claude-sonnet-4-6' },
      [{ role: 'user', content: 'hi' }],
      { apiKey: 'sk-ant', reasoning: 'high', auxiliary: true },
    );
    expect(completeSimpleMock.mock.calls[0]?.[2].reasoning).toBeUndefined();
    expect(anthropicRes).toMatchObject({
      content: 'Short Title',
      effectiveReasoning: 'off',
      costKnown: true,
      api: 'anthropic-messages',
    });

    // Synthesized custom Responses endpoint with sparse map picks minimal and marks costKnown=false.
    getModelMock.mockReturnValueOnce(undefined);
    completeSimpleMock.mockResolvedValueOnce({
      content: [{ type: 'text', text: '' }],
      stopReason: 'length',
      usage: { input: 40, output: 200, cost: { total: 0 } },
    });

    let caught: unknown;
    try {
      await complete(
        { provider: 'custom', modelId: 'gpt-5.4' },
        [{ role: 'user', content: 'hi' }],
        {
          apiKey: 'sk-test',
          baseUrl: 'https://relay.example/v1',
          wire: 'openai-responses',
          reasoning: 'high',
          thinkingLevelMap: { minimal: 'minimal', high: 'high' },
          maxTokens: 200,
          auxiliary: true,
        },
      );
    } catch (err) {
      caught = err;
    }
    expect(completeSimpleMock.mock.calls[1]?.[2].reasoning).toBe('minimal');
    expect(caught).toBeInstanceOf(CompletionLengthError);
    expect((caught as CompletionLengthError).usage).toEqual({
      inputTokens: 40,
      outputTokens: 200,
      costUsd: 0,
      effectiveReasoning: 'minimal',
      costKnown: false,
      api: 'openai-responses',
    });

    // Astra explicit off on Responses fails cleanly BEFORE calling pi.completeSimple.
    getModelMock.mockReturnValueOnce(undefined);
    await expect(
      complete({ provider: 'custom', modelId: 'gpt-6-astra' }, [{ role: 'user', content: 'hi' }], {
        apiKey: 'sk-test',
        baseUrl: 'https://relay.example/v1',
        wire: 'openai-responses',
        reasoning: 'off',
        auxiliary: true,
      }),
    ).rejects.toThrow(/gpt-6-astra/);
    expect(completeSimpleMock).toHaveBeenCalledTimes(2);
  });
});
