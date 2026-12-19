export interface UsageSnapshot {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  costUsd: number;
}

export function isFiniteUsageNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

export function coerceUsageSnapshot(result: {
  inputTokens?: unknown;
  outputTokens?: unknown;
  cacheReadTokens?: unknown;
  cacheWriteTokens?: unknown;
  costUsd?: unknown;
}): { usage: UsageSnapshot; rejected: string[] } {
  const rejected: string[] = [];
  const pick = (label: string, v: unknown): number => {
    if (v === undefined) return 0;
    if (isFiniteUsageNumber(v)) return v;
    rejected.push(label);
    return 0;
  };
  const cacheReadTokens = pick('cacheReadTokens', result.cacheReadTokens);
  const cacheWriteTokens = pick('cacheWriteTokens', result.cacheWriteTokens);
  return {
    usage: {
      inputTokens: pick('inputTokens', result.inputTokens),
      outputTokens: pick('outputTokens', result.outputTokens),
      ...(cacheReadTokens > 0 ? { cacheReadTokens } : {}),
      ...(cacheWriteTokens > 0 ? { cacheWriteTokens } : {}),
      costUsd: pick('costUsd', result.costUsd),
    },
    rejected,
  };
}
