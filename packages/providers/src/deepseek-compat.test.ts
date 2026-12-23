import { afterEach, describe, expect, it, vi } from 'vitest';

const getModelMock = vi.fn();
const completeSimpleMock = vi.fn();

vi.mock('@earendil-works/pi-ai', () => ({
  getModel: (...args: unknown[]) => getModelMock(...args),
  completeSimple: (...args: unknown[]) => completeSimpleMock(...args),
}));

import {
  complete,
  inferReasoning,
  isDeepSeekReasoningModelId,
  normalizeDeepSeekReasoningPayload,
  openAIChatCompatForModel,
} from './index';

afterEach(() => {
  getModelMock.mockReset();
  completeSimpleMock.mockReset();
});

describe('DeepSeek reasoning detection and gateway-scoped openai-chat compat', () => {
  it('matches DeepSeek reasoning models including :tag/:free/_suffix and rejects non-reasoning/org-prefix negatives', () => {
    expect(isDeepSeekReasoningModelId('deepseek-v4.1-flash')).toBe(true);
    expect(isDeepSeekReasoningModelId('  deepseek-v4.1-flash  ')).toBe(true);
    expect(isDeepSeekReasoningModelId('deepseek-ai/deepseek-v4-pro')).toBe(true);
    expect(isDeepSeekReasoningModelId('deepseek-v4')).toBe(true);
    expect(isDeepSeekReasoningModelId('deepseek-v4:free')).toBe(true);
    expect(isDeepSeekReasoningModelId('deepseek/deepseek-r1')).toBe(true);
    expect(isDeepSeekReasoningModelId('deepseek/deepseek-r1:free')).toBe(true);
    expect(isDeepSeekReasoningModelId('deepseek/deepseek-r1:nitro')).toBe(true);
    expect(isDeepSeekReasoningModelId('deepseek-r1:32b')).toBe(true);
    expect(isDeepSeekReasoningModelId('deepseek-r1_0528')).toBe(true);
    expect(isDeepSeekReasoningModelId('deepseek-r10')).toBe(true);
    expect(isDeepSeekReasoningModelId('deepseek-reasoner')).toBe(true);
    expect(isDeepSeekReasoningModelId('deepseek-v3.1')).toBe(true);
    expect(isDeepSeekReasoningModelId('deepseek-v3.10')).toBe(true);
    expect(isDeepSeekReasoningModelId('deepseek-v3.1:671b')).toBe(true);
    expect(isDeepSeekReasoningModelId('deepseek-chat-v3.1')).toBe(true);
    expect(isDeepSeekReasoningModelId('deepseek/deepseek-chat-v3.1:free')).toBe(true);
    expect(isDeepSeekReasoningModelId('deepseek-v3.2')).toBe(true);
    expect(isDeepSeekReasoningModelId('deepseek-v3.2-exp')).toBe(true);

    // Non-reasoning variants, version boundaries, and org-prefix spoofing negatives
    expect(isDeepSeekReasoningModelId('deepseek-r0')).toBe(false);
    expect(isDeepSeekReasoningModelId('deepseek-v3')).toBe(false);
    expect(isDeepSeekReasoningModelId('deepseek-v3-0324')).toBe(false);
    expect(isDeepSeekReasoningModelId('deepseek-v3.0')).toBe(false);
    expect(isDeepSeekReasoningModelId('deepseek-v3.01')).toBe(false);
    expect(isDeepSeekReasoningModelId('deepseek-chat')).toBe(false);
    expect(isDeepSeekReasoningModelId('deepseek-coder')).toBe(false);
    expect(isDeepSeekReasoningModelId('deepseek-v40')).toBe(false);
    expect(isDeepSeekReasoningModelId('deepseek-v4-mirror/llama-3')).toBe(false);
    expect(isDeepSeekReasoningModelId('gpt-4o')).toBe(false);
  });

  it('infers reasoning consistently (including trimmed IDs and tags) without flagging non-reasoning V3', () => {
    expect(
      inferReasoning('openai-chat', '  deepseek-v4.1-flash  ', 'https://opencode.ai/zen/go/v1'),
    ).toBe(true);
    expect(
      inferReasoning('openai-chat', 'deepseek/deepseek-r1:free', 'https://openrouter.ai/api/v1'),
    ).toBe(true);
    expect(inferReasoning('openai-chat', 'deepseek-r1:32b', 'http://localhost:11434/v1')).toBe(
      true,
    );
    expect(inferReasoning('openai-chat', 'deepseek-chat-v3.1', 'https://api.deepseek.com/v1')).toBe(
      true,
    );
    expect(inferReasoning('openai-chat', 'deepseek-v3-0324', 'https://api.deepseek.com/v1')).toBe(
      false,
    );
    expect(
      inferReasoning('openai-chat', 'deepseek-v4-mirror/llama-3', 'https://opencode.ai/zen/go/v1'),
    ).toBe(false);
  });

  it('distinguishes DeepSeek V4, legacy DeepSeek reasoning, OpenCode Go, and OpenCode Zen cleanly', () => {
    const expectedV4Compat = {
      supportsDeveloperRole: false,
      supportsStore: false,
      supportsReasoningEffort: true,
      maxTokensField: 'max_tokens',
      requiresReasoningContentOnAssistantMessages: true,
      thinkingFormat: 'deepseek',
    };
    const expectedLegacyCompat = {
      supportsDeveloperRole: false,
      supportsStore: false,
      supportsReasoningEffort: false,
      maxTokensField: 'max_tokens',
      requiresReasoningContentOnAssistantMessages: true,
      thinkingFormat: 'deepseek',
    };

    expect(
      openAIChatCompatForModel(
        'openai-chat',
        'https://opencode.ai/zen/go/v1',
        'deepseek-v4.1-flash',
      ),
    ).toEqual(expectedV4Compat);
    expect(
      openAIChatCompatForModel(
        'openai-chat',
        'https://API.DEEPSEEK.COM:8443/v1',
        'deepseek-v4-pro',
      ),
    ).toEqual(expectedV4Compat);
    expect(
      openAIChatCompatForModel(
        'openai-chat',
        'https://opencode.ai/inference/go/v1',
        '  deepseek-chat-v3.1  ',
      ),
    ).toEqual(expectedLegacyCompat);
    expect(
      openAIChatCompatForModel('openai-chat', 'https://api.deepseek.com/v1', 'deepseek-reasoner'),
    ).toEqual(expectedLegacyCompat);

    // OpenCode Go path matching handles case and trailing-segment boundaries without matching query/substrings.
    expect(
      openAIChatCompatForModel('openai-chat', 'https://opencode.ai/zen/go', 'deepseek-v4.1-flash'),
    ).toEqual(expectedV4Compat);
    expect(
      openAIChatCompatForModel(
        'openai-chat',
        'https://opencode.ai/ZEN/GO/v1',
        'deepseek-v4.1-flash',
      ),
    ).toEqual(expectedV4Compat);

    // OpenCode Zen (/zen/v1 without /go) preserves catalog profile without forcing thinkingFormat: 'deepseek'.
    const expectedZenCompat = {
      supportsDeveloperRole: false,
      supportsStore: false,
      maxTokensField: 'max_tokens',
      requiresReasoningContentOnAssistantMessages: true,
      supportsLongCacheRetention: false,
    };
    expect(
      openAIChatCompatForModel('openai-chat', 'https://opencode.ai/zen/v1', 'deepseek-v4-flash'),
    ).toEqual(expectedZenCompat);
    expect(
      openAIChatCompatForModel(
        'openai-chat',
        'https://opencode.ai/zen/v1/good',
        'deepseek-v4-flash',
      ),
    ).toEqual(expectedZenCompat);
    expect(
      openAIChatCompatForModel(
        'openai-chat',
        'https://opencode.ai/zen/v1?x=/go',
        'deepseek-v4-flash',
      ),
    ).toEqual(expectedZenCompat);

    // Non-reasoning models on opencode.ai / deepseek.com must NOT receive thinkingFormat: 'deepseek'.
    expect(
      openAIChatCompatForModel('openai-chat', 'https://opencode.ai/zen/go/v1', 'qwen4-max'),
    ).toEqual({ supportsDeveloperRole: false });
    expect(
      openAIChatCompatForModel('openai-chat', 'https://api.deepseek.com/v1', 'deepseek-v3-0324'),
    ).toEqual({ supportsDeveloperRole: false });
    expect(
      openAIChatCompatForModel('openai-chat', 'https://api.deepseek.com/v1', 'deepseek-chat'),
    ).toEqual({ supportsDeveloperRole: false });
  });

  it('never clobbers third-party gateways, rejects host spoofing, and falls back safely on malformed URLs', () => {
    const nonDeepSeekWireGateways = [
      'https://api.together.xyz/v1',
      'https://api.together.ai/v1',
      'https://api.siliconflow.cn/v1',
      'https://integrate.api.nvidia.com/v1',
      'https://gateway.ai.cloudflare.com/v1/acct/gw/compat',
      'https://router.huggingface.co/v1',
      'http://localhost:11434/v1',
      'http://127.0.0.1:8000/v1',
      'https://api.atlascloud.ai/v1',
      // Host spoofing attempts
      'https://notdeepseek.com/v1',
      'https://evil-opencode.ai/zen/go/v1',
      'https://deepseek.com.evil.com/v1',
      'https://opencode.ai@evil.com/zen/go/v1',
      'https://evil.com/deepseek.com/v1',
      'not-a-valid-url',
    ];

    for (const url of nonDeepSeekWireGateways) {
      expect(openAIChatCompatForModel('openai-chat', url, 'deepseek-v4.1-flash')).toEqual({
        supportsDeveloperRole: false,
      });
    }

    // OpenRouter and official OpenAI keep undefined so pi-ai applies its native compat.
    expect(
      openAIChatCompatForModel(
        'openai-chat',
        'https://openrouter.ai/api/v1',
        'deepseek/deepseek-r1:free',
      ),
    ).toBeUndefined();
    expect(
      openAIChatCompatForModel('openai-chat', 'https://api.openai.com/v1', 'gpt-5'),
    ).toBeUndefined();

    // DeepInfra preserves its conservative profile.
    expect(
      openAIChatCompatForModel(
        'openai-chat',
        'https://api.deepinfra.com/v1/openai',
        'deepseek-ai/DeepSeek-V4-Flash',
      ),
    ).toMatchObject({
      supportsDeveloperRole: false,
      supportsReasoningEffort: false,
      maxTokensField: 'max_tokens',
    });
  });

  it('normalizes stray assistant reasoning -> reasoning_content without mutating input payloads', () => {
    const original = {
      model: 'deepseek-v4.1-flash',
      messages: [
        { role: 'user', content: 'hi' },
        {
          role: 'assistant',
          content: 'step 1',
          reasoning: 'chain of thought',
          reasoning_content: '',
        },
        { role: 'assistant', content: 'step 2', reasoning_content: 'already valid' },
      ],
    };
    const normalized = normalizeDeepSeekReasoningPayload(original) as {
      messages: Array<Record<string, unknown>>;
    };
    expect(normalized).not.toBe(original);
    expect(normalized.messages[1]).toEqual({
      role: 'assistant',
      content: 'step 1',
      reasoning_content: 'chain of thought',
    });
    expect(normalized.messages[1]).not.toHaveProperty('reasoning');
    expect(normalized.messages[2]).toEqual({
      role: 'assistant',
      content: 'step 2',
      reasoning_content: 'already valid',
    });
    // Original must stay untouched.
    expect(original.messages[1]).toHaveProperty('reasoning', 'chain of thought');
    // Unchanged payload returns same reference.
    const clean = { messages: [{ role: 'assistant', content: 'ok', reasoning_content: 'done' }] };
    expect(normalizeDeepSeekReasoningPayload(clean)).toBe(clean);

    // Edge cases: non-objects, arrays, missing/invalid messages, non-assistant roles, empty reasoning,
    // missing/null reasoning_content, and already-populated reasoning_content.
    expect(normalizeDeepSeekReasoningPayload(null)).toBeNull();
    expect(normalizeDeepSeekReasoningPayload(undefined)).toBeUndefined();
    expect(normalizeDeepSeekReasoningPayload('raw')).toBe('raw');
    const arr: unknown[] = [];
    expect(normalizeDeepSeekReasoningPayload(arr)).toBe(arr);
    const noMessages = { model: 'deepseek-v4.1-flash' };
    expect(normalizeDeepSeekReasoningPayload(noMessages)).toBe(noMessages);
    const nonAssistant = {
      messages: [
        null,
        { role: 'user', content: 'q', reasoning: 'should stay' },
        { role: 'assistant', content: 'empty', reasoning: '' },
        {
          role: 'assistant',
          content: 'keep existing',
          reasoning: 'duplicate',
          reasoning_content: 'canonical',
        },
      ],
    };
    expect(normalizeDeepSeekReasoningPayload(nonAssistant)).toBe(nonAssistant);
    expect(
      normalizeDeepSeekReasoningPayload({
        messages: [
          { role: 'assistant', content: 'a', reasoning: 'from undefined' },
          { role: 'assistant', content: 'b', reasoning: 'from null', reasoning_content: null },
        ],
      }),
    ).toEqual({
      messages: [
        { role: 'assistant', content: 'a', reasoning_content: 'from undefined' },
        { role: 'assistant', content: 'b', reasoning_content: 'from null' },
      ],
    });
  });

  it('wires DeepSeek compat and onPayload normalization into complete() for both synthesized and catalog-hit models', async () => {
    const mockReply = {
      role: 'assistant',
      content: [{ type: 'text', text: 'ok' }],
      api: 'openai-completions',
      provider: 'custom-gw',
      model: 'deepseek-v4.1-flash',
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
    completeSimpleMock.mockResolvedValue(mockReply);

    // 1. Synthesized custom OpenCode Go provider gets DeepSeek V4 compat + onPayload normalizer.
    getModelMock.mockReturnValueOnce(undefined);
    await complete(
      { provider: 'custom-opencode', modelId: 'deepseek-v4.1-flash' },
      [{ role: 'user', content: 'hi' }],
      {
        apiKey: 'sk-test',
        wire: 'openai-chat',
        baseUrl: 'https://opencode.ai/zen/go/v1',
      },
    );
    expect(completeSimpleMock.mock.calls[0]?.[0]).toMatchObject({
      reasoning: true,
      compat: {
        supportsDeveloperRole: false,
        supportsStore: false,
        supportsReasoningEffort: true,
        maxTokensField: 'max_tokens',
        requiresReasoningContentOnAssistantMessages: true,
        thinkingFormat: 'deepseek',
      },
    });
    expect(completeSimpleMock.mock.calls[0]?.[2]?.onPayload).toBe(
      normalizeDeepSeekReasoningPayload,
    );

    // 2. Catalog-hit OpenCode Zen provider keeps supportsLongCacheRetention: false and no thinkingFormat: 'deepseek'.
    getModelMock.mockReturnValueOnce({
      id: 'deepseek-v4-flash',
      api: 'openai-completions',
      provider: 'opencode',
      baseUrl: 'https://opencode.ai/zen/v1',
      reasoning: true,
      compat: { supportsLongCacheRetention: false },
    });
    await complete(
      { provider: 'opencode', modelId: 'deepseek-v4-flash' },
      [{ role: 'user', content: 'hi' }],
      {
        apiKey: 'sk-test',
        wire: 'openai-chat',
        baseUrl: 'https://opencode.ai/zen/v1',
      },
    );
    expect(completeSimpleMock.mock.calls[1]?.[0]?.compat).toEqual({
      supportsDeveloperRole: false,
      supportsStore: false,
      maxTokensField: 'max_tokens',
      requiresReasoningContentOnAssistantMessages: true,
      supportsLongCacheRetention: false,
    });

    // 3. Together AI is not clobbered.
    getModelMock.mockReturnValueOnce(undefined);
    await complete(
      { provider: 'custom-together', modelId: 'deepseek-ai/DeepSeek-R1' },
      [{ role: 'user', content: 'hi' }],
      {
        apiKey: 'sk-test',
        wire: 'openai-chat',
        baseUrl: 'https://api.together.xyz/v1',
      },
    );
    expect(completeSimpleMock.mock.calls[2]?.[0]?.compat).toEqual({
      supportsDeveloperRole: false,
    });
    expect(completeSimpleMock.mock.calls[2]?.[2]?.onPayload).toBeUndefined();
  });
});
