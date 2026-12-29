import { describe, expect, it } from 'vitest';
import {
  type AccumulatedRunUsage,
  accumulateTurnUsage,
  extractTurnStepUsage,
  reconcileRunUsage,
} from './run-usage';

describe('run usage accumulation and retry reconciliation', () => {
  it('retains failed-attempt spend when core retries and returns only retained-turn usage', () => {
    const runUsage = { inputTokens: 0, outputTokens: 0, costUsd: 0 };

    // Failed attempt before transport retry reports nonzero spend.
    expect(accumulateTurnUsage(runUsage, { input: 30, output: 3, cost: { total: 0.03 } })).toBe(
      true,
    );
    // Successful retry turn reports its own spend.
    expect(accumulateTurnUsage(runUsage, { input: 50, output: 4, cost: { total: 0.05 } })).toBe(
      true,
    );

    // Core strips the failed attempt before computing its final response usage.
    const reconciled = reconcileRunUsage(runUsage, {
      inputTokens: 50,
      outputTokens: 4,
      costUsd: 0.05,
    });
    expect(reconciled).toEqual({ inputTokens: 80, outputTokens: 7, costUsd: 0.08 });
  });

  it('falls back to final response usage when turn_end did not report usage and drops negatives', () => {
    const runUsage = { inputTokens: 0, outputTokens: 0, costUsd: 0 };
    expect(
      accumulateTurnUsage(runUsage, { input: -10, output: Number.NaN, cost: { total: -1 } }),
    ).toBe(false);

    expect(
      reconcileRunUsage(runUsage, { inputTokens: 120, outputTokens: 40, costUsd: 0.02 }),
    ).toEqual({ inputTokens: 120, outputTokens: 40, costUsd: 0.02 });
  });

  it('accumulates and reconciles cacheRead and cacheWrite tokens across turns', () => {
    const runUsage: AccumulatedRunUsage = { inputTokens: 0, outputTokens: 0, costUsd: 0 };

    expect(
      accumulateTurnUsage(runUsage, {
        input: 1000,
        output: 200,
        cacheRead: 0,
        cacheWrite: 500,
        cost: { total: 0.01 },
      }),
    ).toBe(true);
    expect(
      accumulateTurnUsage(runUsage, {
        input: 400,
        output: 300,
        cacheRead: 4200,
        cacheWrite: 0,
        cost: { total: 0.015 },
      }),
    ).toBe(true);

    expect(runUsage).toEqual({
      inputTokens: 1400,
      outputTokens: 500,
      cacheReadTokens: 4200,
      cacheWriteTokens: 500,
      costUsd: 0.025,
    });
    expect(
      extractTurnStepUsage({ input: 400, output: 300, cacheRead: 4200, cost: { total: 0.015 } }),
    ).toEqual({
      inputTokens: 400,
      outputTokens: 300,
      cacheReadTokens: 4200,
      cacheWriteTokens: 0,
      costUsd: 0.015,
    });
    expect(
      reconcileRunUsage(runUsage, {
        inputTokens: 1200,
        outputTokens: 500,
        cacheReadTokens: 4500,
        cacheWriteTokens: 400,
        costUsd: 0.02,
      }),
    ).toEqual({
      inputTokens: 1400,
      outputTokens: 500,
      cacheReadTokens: 4500,
      cacheWriteTokens: 500,
      costUsd: 0.025,
    });
  });
});
