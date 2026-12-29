import { describe, expect, it, vi } from 'vitest';

const catalog: Record<
  string,
  Array<{
    id: string;
    cost: { input: number; output: number; cacheRead: number; cacheWrite: number };
  }>
> = {
  'github-copilot': [{ id: 'gpt-4.1', cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }],
  openrouter: [{ id: 'gpt-4.1', cost: { input: 2.5, output: 10, cacheRead: 0.6, cacheWrite: 0 } }],
  openai: [
    { id: 'gpt-4.1', cost: { input: 2, output: 8, cacheRead: 0.5, cacheWrite: 0 } },
    { id: 'gpt-5.4', cost: { input: 2.5, output: 15, cacheRead: 0.25, cacheWrite: 0 } },
  ],
  google: [
    { id: 'gemini-2.5-pro', cost: { input: 1.25, output: 10, cacheRead: 0.31, cacheWrite: 0 } },
  ],
  'custom-aggregator': [
    { id: 'vendor-only-model', cost: { input: 1, output: 3, cacheRead: 0.1, cacheWrite: 0.2 } },
    { id: 'gpt-oss-120b', cost: { input: 0.35, output: 0.75, cacheRead: 0, cacheWrite: 0 } },
  ],
};

vi.mock('@earendil-works/pi-ai', () => ({
  getProviders: () => Object.keys(catalog),
  getModels: (provider: string) => catalog[provider] ?? [],
}));

const { ZERO_MODEL_COST, resolveModelCost } = await import('./model-cost.js');

describe('resolveModelCost', () => {
  it("uses the exact catalog pricing for the model's own provider", () => {
    expect(resolveModelCost({ provider: 'openai', modelId: 'gpt-4.1' }, undefined)).toEqual({
      input: 2,
      output: 8,
      cacheRead: 0.5,
      cacheWrite: 0,
    });
    expect(resolveModelCost({ provider: 'github-copilot', modelId: 'gpt-4.1' }, undefined)).toEqual(
      ZERO_MODEL_COST,
    );
  });

  it('prefers first-party priced entries for custom relays over zero-priced or aggregator mirrors', () => {
    expect(resolveModelCost({ provider: 'my-relay', modelId: 'gpt-4.1' }, undefined)).toEqual({
      input: 2,
      output: 8,
      cacheRead: 0.5,
      cacheWrite: 0,
    });
  });

  it('falls back to a non-preferred priced provider when no first-party match exists', () => {
    expect(
      resolveModelCost({ provider: 'my-relay', modelId: 'vendor-only-model' }, undefined),
    ).toEqual({
      input: 1,
      output: 3,
      cacheRead: 0.1,
      cacheWrite: 0.2,
    });
  });

  it('matches Gemini models stored with the models/ prefix', () => {
    expect(
      resolveModelCost(
        { provider: 'gemini-import', modelId: 'models/gemini-2.5-pro' },
        'https://generativelanguage.googleapis.com/v1beta/openai/',
      ),
    ).toEqual({
      input: 1.25,
      output: 10,
      cacheRead: 0.31,
      cacheWrite: 0,
    });
  });

  it('returns a fresh zero cost copy for unknown models', () => {
    const resolved = resolveModelCost({ provider: 'ollama', modelId: 'qwen3:32b' }, undefined);
    expect(resolved).toEqual(ZERO_MODEL_COST);
    expect(resolved).not.toBe(ZERO_MODEL_COST);
  });

  it('never inherits cloud API pricing for subscription or local providers', () => {
    expect(resolveModelCost({ provider: 'chatgpt-codex', modelId: 'gpt-5.4' }, undefined)).toEqual(
      ZERO_MODEL_COST,
    );
    expect(resolveModelCost({ provider: 'ollama', modelId: 'gpt-oss-120b' }, undefined)).toEqual(
      ZERO_MODEL_COST,
    );
    expect(
      resolveModelCost({ provider: 'ollama-local', modelId: 'gpt-oss-120b' }, undefined),
    ).toEqual(ZERO_MODEL_COST);
    expect(
      resolveModelCost(
        { provider: 'my-local-gateway', modelId: 'gpt-4.1' },
        'http://127.0.0.1:11434/v1',
      ),
    ).toEqual(ZERO_MODEL_COST);
    expect(
      resolveModelCost(
        { provider: 'my-local-gateway', modelId: 'gpt-4.1' },
        'http://localhost:1234/v1',
      ),
    ).toEqual(ZERO_MODEL_COST);
  });
});
