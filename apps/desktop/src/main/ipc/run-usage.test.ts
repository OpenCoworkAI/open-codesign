import { describe, expect, it } from 'vitest';
import { accumulateTurnUsage, reconcileRunUsage } from './run-usage';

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
});
