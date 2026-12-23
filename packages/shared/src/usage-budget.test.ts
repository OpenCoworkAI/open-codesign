import { describe, expect, it } from 'vitest';
import {
  formatCompactUsageTokens,
  formatUsageCacheHitRate,
  formatUsageCost,
  formatUsageTokens,
  nextLocalMidnight,
  summarizeUsageBudget,
  totalInputUsageTokens,
  totalUsageTokens,
  usageCacheHitRate,
} from './usage-budget';

const now = new Date(2024, 0, 7, 12).getTime();

describe('summarizeUsageBudget', () => {
  it('keeps another design out of the current design totals', () => {
    const budget = summarizeUsageBudget(
      [
        {
          designId: 'a',
          startedAt: new Date(2024, 0, 7, 9).getTime(),
          inputTokens: 10,
          outputTokens: 5,
          costUsd: 0.25,
        },
        {
          designId: 'b',
          startedAt: new Date(2024, 0, 7, 9).getTime(),
          inputTokens: 100,
          outputTokens: 50,
          costUsd: 9,
        },
        {
          designId: 'a',
          startedAt: new Date(2024, 0, 2, 9).getTime(),
          inputTokens: 4,
          outputTokens: 1,
          costUsd: 0.5,
        },
        {
          designId: 'a',
          startedAt: new Date(2023, 11, 31, 23).getTime(),
          inputTokens: 7,
          outputTokens: 3,
          costUsd: 0.125,
        },
        {
          designId: 'a',
          startedAt: new Date(2024, 0, 8, 1).getTime(),
          inputTokens: 1,
          outputTokens: 1,
          costUsd: 0.25,
        },
      ],
      'a',
      now,
    );

    expect(budget.design).toEqual({ inputTokens: 22, outputTokens: 10, costUsd: 1.125 });
    expect(budget.today).toEqual({ inputTokens: 10, outputTokens: 5, costUsd: 0.25 });
    expect(budget.week).toEqual({ inputTokens: 14, outputTokens: 6, costUsd: 0.75 });
  });

  it('counts a record that starts at the local week boundary', () => {
    const budget = summarizeUsageBudget(
      [
        {
          designId: 'a',
          startedAt: new Date(2024, 0, 1).getTime(),
          inputTokens: 2,
          outputTokens: 3,
          costUsd: 0.5,
        },
      ],
      'a',
      now,
    );
    expect(budget.week).toEqual({ inputTokens: 2, outputTokens: 3, costUsd: 0.5 });
    expect(budget.today).toEqual({ inputTokens: 0, outputTokens: 0, costUsd: 0 });
  });

  it('accumulates optional cache read and write tokens across design, today, and week', () => {
    const budget = summarizeUsageBudget(
      [
        {
          designId: 'a',
          startedAt: new Date(2024, 0, 7, 9).getTime(),
          inputTokens: 2000,
          outputTokens: 700,
          cacheReadTokens: 9000,
          cacheWriteTokens: 500,
          costUsd: 0.04,
        },
        {
          designId: 'a',
          startedAt: new Date(2024, 0, 2, 9).getTime(),
          inputTokens: 1000,
          outputTokens: 300,
          cacheReadTokens: 3000,
          costUsd: 0.02,
        },
      ],
      'a',
      now,
    );

    expect(budget.today).toEqual({
      inputTokens: 2000,
      outputTokens: 700,
      cacheReadTokens: 9000,
      cacheWriteTokens: 500,
      costUsd: 0.04,
    });
    expect(budget.design).toEqual({
      inputTokens: 3000,
      outputTokens: 1000,
      cacheReadTokens: 12000,
      cacheWriteTokens: 500,
      costUsd: 0.06,
    });
    expect(totalInputUsageTokens(budget.today)).toBe(11500);
    expect(totalUsageTokens(budget.today)).toBe(12200);
    expect(usageCacheHitRate(budget.today)).toBeCloseTo(9000 / 11500);
    expect(formatUsageCacheHitRate(usageCacheHitRate(budget.today) ?? 0)).toBe('78%');
    expect(usageCacheHitRate({ inputTokens: 1000 })).toBeNull();
  });
});

describe('usage formatting', () => {
  it('formats token counts and small USD amounts', () => {
    expect(formatUsageTokens(1234)).toBe('1,234');
    expect(formatUsageTokens(Number.NaN)).toBe('0');
    expect(formatUsageTokens(Number.POSITIVE_INFINITY)).toBe('0');
    expect(formatUsageTokens(-0)).toBe('0');
    expect(formatUsageTokens(-5)).toBe('0');
    expect(formatUsageTokens(999.4)).toBe('999');
    expect(formatUsageTokens(999.5)).toBe('1,000');
    expect(formatUsageCost(0)).toBe('$0');
    expect(formatUsageCost(1.2)).toBe('$1.2');
    expect(formatUsageCost(0.0125)).toBe('$0.0125');
    expect(formatUsageCost(0.000012)).toBe('$0.000012');
  });

  it('formats compact token counts across boundaries, rounding midpoints, and invalid values', () => {
    // Non-finite, negative, zero, and sub-1,000 fractional inputs
    expect(formatCompactUsageTokens(Number.NaN)).toBe('0');
    expect(formatCompactUsageTokens(Number.POSITIVE_INFINITY)).toBe('0');
    expect(formatCompactUsageTokens(Number.NEGATIVE_INFINITY)).toBe('0');
    expect(formatCompactUsageTokens(-0)).toBe('0');
    expect(formatCompactUsageTokens(-5)).toBe('0');
    expect(formatCompactUsageTokens(0)).toBe('0');
    expect(formatCompactUsageTokens(0.4)).toBe('0');
    expect(formatCompactUsageTokens(0.5)).toBe('1');
    expect(formatCompactUsageTokens(999)).toBe('999');
    expect(formatCompactUsageTokens(999.4)).toBe('999');
    expect(formatCompactUsageTokens(999.5)).toBe('1K');
    expect(formatCompactUsageTokens(999.6)).toBe('1K');

    // K range and rounding boundaries
    expect(formatCompactUsageTokens(1_000)).toBe('1K');
    expect(formatCompactUsageTokens(1_050)).toBe('1.1K');
    expect(formatCompactUsageTokens(1_500)).toBe('1.5K');
    expect(formatCompactUsageTokens(9_950)).toBe('10K');
    expect(formatCompactUsageTokens(12_400)).toBe('12.4K');
    expect(formatCompactUsageTokens(99_949)).toBe('99.9K');
    expect(formatCompactUsageTokens(99_950)).toBe('100K');
    expect(formatCompactUsageTokens(125_400)).toBe('125K');
    expect(formatCompactUsageTokens(999_499)).toBe('999K');
    expect(formatCompactUsageTokens(999_500)).toBe('1M');
    expect(formatCompactUsageTokens(999_950)).toBe('1M');

    // M range including IEEE-754 decimal midpoint 1.005M
    expect(formatCompactUsageTokens(1_004_999)).toBe('1M');
    expect(formatCompactUsageTokens(1_005_000)).toBe('1.01M');
    expect(formatCompactUsageTokens(4_072_909)).toBe('4.07M');
    expect(formatCompactUsageTokens(9_994_999)).toBe('9.99M');
    expect(formatCompactUsageTokens(9_995_000)).toBe('10M');
    expect(formatCompactUsageTokens(10_741_853)).toBe('10.7M');
    expect(formatCompactUsageTokens(999_499_999)).toBe('999M');
    expect(formatCompactUsageTokens(999_500_000)).toBe('1B');

    // B, T, and beyond-T overflow
    expect(formatCompactUsageTokens(1_250_000_000)).toBe('1.25B');
    expect(formatCompactUsageTokens(999_499_999_999)).toBe('999B');
    expect(formatCompactUsageTokens(999_500_000_000)).toBe('1T');
    expect(formatCompactUsageTokens(1_000_000_000_000)).toBe('1T');
    expect(formatCompactUsageTokens(1_005_000_000_000)).toBe('1.01T');
    expect(formatCompactUsageTokens(999_500_000_000_000)).toBe('1,000T');
    expect(formatCompactUsageTokens(1_250_000_000_000_000)).toBe('1,250T');
    expect(formatCompactUsageTokens(1e18)).toBe('1,000,000T');
  });
});

describe('nextLocalMidnight', () => {
  it('lands on the next local midnight and on Monday when the week turns', () => {
    expect(nextLocalMidnight(new Date(2024, 0, 6, 23).getTime())).toBe(
      new Date(2024, 0, 7).getTime(),
    );
    expect(nextLocalMidnight(new Date(2024, 0, 7, 12).getTime())).toBe(
      new Date(2024, 0, 8).getTime(),
    );
    expect(nextLocalMidnight(new Date(2024, 0, 8).getTime())).toBe(new Date(2024, 0, 9).getTime());
  });
});
