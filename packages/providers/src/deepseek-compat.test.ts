import { describe, expect, it } from 'vitest';
import { inferReasoning, isDeepSeekReasoningModelId, openAIChatCompatForModel } from './index';

describe('DeepSeek custom OpenAI-compatible gateway support', () => {
  it('recognizes DeepSeek reasoning models across direct and prefixed IDs', () => {
    expect(isDeepSeekReasoningModelId('deepseek-v4.1-flash')).toBe(true);
    expect(isDeepSeekReasoningModelId('deepseek-ai/deepseek-v4-pro')).toBe(true);
    expect(isDeepSeekReasoningModelId('deepseek/deepseek-r1')).toBe(true);
    expect(isDeepSeekReasoningModelId('deepseek-reasoner')).toBe(true);
    expect(isDeepSeekReasoningModelId('deepseek-v3.2')).toBe(true);
    expect(isDeepSeekReasoningModelId('deepseek-coder')).toBe(false);
    expect(isDeepSeekReasoningModelId('gpt-4o')).toBe(false);
  });

  it('infers reasoning=true for DeepSeek v3/v4/R-series on third-party gateways', () => {
    expect(
      inferReasoning('openai-chat', 'deepseek-v4.1-flash', 'https://opencode.ai/inference/go/v1'),
    ).toBe(true);
    expect(
      inferReasoning('openai-chat', 'deepseek-ai/deepseek-v4-pro', 'https://api.atlascloud.ai/v1'),
    ).toBe(true);
  });

  it('returns DeepSeek compat profile on third-party gateways while preserving OpenAI/DeepInfra defaults', () => {
    expect(
      openAIChatCompatForModel(
        'openai-chat',
        'https://opencode.ai/inference/go/v1',
        'deepseek-v4.1-flash',
      ),
    ).toEqual({
      supportsDeveloperRole: false,
      supportsReasoningEffort: true,
      maxTokensField: 'max_tokens',
      requiresReasoningContentOnAssistantMessages: true,
      thinkingFormat: 'deepseek',
    });

    expect(
      openAIChatCompatForModel('openai-chat', 'https://opencode.ai/inference/go/v1', 'qwen4-max'),
    ).toEqual({
      supportsDeveloperRole: false,
    });

    expect(
      openAIChatCompatForModel('openai-chat', 'https://api.openai.com/v1', 'gpt-5'),
    ).toBeUndefined();

    expect(
      openAIChatCompatForModel(
        'openai-chat',
        'https://api.deepinfra.com/v1/openai',
        'deepseek-v4.1-flash',
      ),
    ).toMatchObject({
      supportsReasoningEffort: false,
      maxTokensField: 'max_tokens',
    });
  });
});
