export interface AccumulatedRunUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  costUsd: number;
}

export interface RawTurnUsage {
  input?: unknown;
  output?: unknown;
  cacheRead?: unknown;
  cacheWrite?: unknown;
  cost?: { total?: unknown };
}

export interface TurnStepUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
}

function nonNegativeFiniteUsage(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

export function extractTurnStepUsage(turnUsage: RawTurnUsage | undefined): TurnStepUsage {
  return {
    inputTokens: nonNegativeFiniteUsage(turnUsage?.input),
    outputTokens: nonNegativeFiniteUsage(turnUsage?.output),
    cacheReadTokens: nonNegativeFiniteUsage(turnUsage?.cacheRead),
    cacheWriteTokens: nonNegativeFiniteUsage(turnUsage?.cacheWrite),
    costUsd: nonNegativeFiniteUsage(turnUsage?.cost?.total),
  };
}

export function accumulateTurnUsage(
  total: AccumulatedRunUsage,
  turnUsage: RawTurnUsage | undefined,
): boolean {
  const step = extractTurnStepUsage(turnUsage);
  total.inputTokens += step.inputTokens;
  total.outputTokens += step.outputTokens;
  if (step.cacheReadTokens > 0) {
    total.cacheReadTokens = (total.cacheReadTokens ?? 0) + step.cacheReadTokens;
  }
  if (step.cacheWriteTokens > 0) {
    total.cacheWriteTokens = (total.cacheWriteTokens ?? 0) + step.cacheWriteTokens;
  }
  total.costUsd += step.costUsd;
  return (
    total.inputTokens > 0 ||
    total.outputTokens > 0 ||
    (total.cacheReadTokens ?? 0) > 0 ||
    (total.cacheWriteTokens ?? 0) > 0 ||
    total.costUsd > 0
  );
}

/**
 * Keep the larger of live per-turn spend (which retains failed attempts before
 * retry transcript stripping) and the final retained-transcript total from core.
 */
export function reconcileRunUsage(
  accumulated: AccumulatedRunUsage,
  finalUsage: {
    inputTokens?: unknown;
    outputTokens?: unknown;
    cacheReadTokens?: unknown;
    cacheWriteTokens?: unknown;
    costUsd?: unknown;
  },
): AccumulatedRunUsage {
  const cacheReadTokens = Math.max(
    nonNegativeFiniteUsage(accumulated.cacheReadTokens),
    nonNegativeFiniteUsage(finalUsage.cacheReadTokens),
  );
  const cacheWriteTokens = Math.max(
    nonNegativeFiniteUsage(accumulated.cacheWriteTokens),
    nonNegativeFiniteUsage(finalUsage.cacheWriteTokens),
  );
  return {
    inputTokens: Math.max(
      nonNegativeFiniteUsage(accumulated.inputTokens),
      nonNegativeFiniteUsage(finalUsage.inputTokens),
    ),
    outputTokens: Math.max(
      nonNegativeFiniteUsage(accumulated.outputTokens),
      nonNegativeFiniteUsage(finalUsage.outputTokens),
    ),
    ...(cacheReadTokens > 0 ? { cacheReadTokens } : {}),
    ...(cacheWriteTokens > 0 ? { cacheWriteTokens } : {}),
    costUsd: Math.max(
      nonNegativeFiniteUsage(accumulated.costUsd),
      nonNegativeFiniteUsage(finalUsage.costUsd),
    ),
  };
}
