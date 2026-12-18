export interface AccumulatedRunUsage {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

function nonNegativeFiniteUsage(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

export function accumulateTurnUsage(
  total: AccumulatedRunUsage,
  turnUsage: { input?: unknown; output?: unknown; cost?: { total?: unknown } } | undefined,
): boolean {
  total.inputTokens += nonNegativeFiniteUsage(turnUsage?.input);
  total.outputTokens += nonNegativeFiniteUsage(turnUsage?.output);
  total.costUsd += nonNegativeFiniteUsage(turnUsage?.cost?.total);
  return total.inputTokens > 0 || total.outputTokens > 0 || total.costUsd > 0;
}

/**
 * Keep the larger of live per-turn spend (which retains failed attempts before
 * retry transcript stripping) and the final retained-transcript total from core.
 */
export function reconcileRunUsage(
  accumulated: AccumulatedRunUsage,
  finalUsage: { inputTokens?: unknown; outputTokens?: unknown; costUsd?: unknown },
): AccumulatedRunUsage {
  return {
    inputTokens: Math.max(
      nonNegativeFiniteUsage(accumulated.inputTokens),
      nonNegativeFiniteUsage(finalUsage.inputTokens),
    ),
    outputTokens: Math.max(
      nonNegativeFiniteUsage(accumulated.outputTokens),
      nonNegativeFiniteUsage(finalUsage.outputTokens),
    ),
    costUsd: Math.max(
      nonNegativeFiniteUsage(accumulated.costUsd),
      nonNegativeFiniteUsage(finalUsage.costUsd),
    ),
  };
}
