import type { Toast } from '../slices/errors.js';

const MAX_TRACKED_WARNING_RUNS = 100;
const surfacedWarningRuns = new Set<string>();

/**
 * Surfaces deduplicated non-fatal run warnings (e.g. context budget trimming,
 * unavailable memory) as info toasts once per `generationId`. Shared by direct
 * IPC completion (`generation.ts`) and live/recovered stream settlement
 * (`useAgentStream.ts`).
 */
export function surfaceRunWarnings(
  generationId: string,
  warnings: readonly string[] | undefined,
  pushToast: (toast: Omit<Toast, 'id'>) => void,
): boolean {
  if (!generationId || !warnings || warnings.length === 0) return false;
  if (surfacedWarningRuns.has(generationId)) return false;

  const unique = [
    ...new Set(warnings.map((item) => item.trim()).filter((item) => item.length > 0)),
  ];
  if (unique.length === 0) return false;

  surfacedWarningRuns.add(generationId);
  if (surfacedWarningRuns.size > MAX_TRACKED_WARNING_RUNS) {
    const oldest = surfacedWarningRuns.values().next().value;
    if (oldest !== undefined) surfacedWarningRuns.delete(oldest);
  }

  const first = unique[0];
  if (first === undefined) return false;
  pushToast({
    variant: 'info',
    title: first,
    ...(unique.length > 1 ? { description: unique.slice(1).join(' ') } : {}),
  });
  return true;
}

/** Test-only reset for unit test isolation. */
export function resetSurfacedRunWarningsForTest(): void {
  surfacedWarningRuns.clear();
}
