export interface UsageRecord {
  designId: string;
  startedAt: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number | undefined;
  cacheWriteTokens?: number | undefined;
  costUsd: number;
}

export interface UsageTotals {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number | undefined;
  cacheWriteTokens?: number | undefined;
  costUsd: number;
}

function finiteNonNegative(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
}

export interface UsageBudget {
  design: UsageTotals;
  today: UsageTotals;
  week: UsageTotals;
}

function startOfLocalDay(now: number): number {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** The next local midnight after now. Monday 00:00 is the week boundary too. */
export function nextLocalMidnight(now: number): number {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
}

/** Local weeks start on Monday. */
function startOfLocalWeek(now: number): number {
  const date = new Date(now);
  const daysSinceMonday = (date.getDay() + 6) % 7;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - daysSinceMonday).getTime();
}

function add(total: UsageTotals, record: UsageRecord): void {
  total.inputTokens += finiteNonNegative(record.inputTokens);
  total.outputTokens += finiteNonNegative(record.outputTokens);
  const cacheRead = finiteNonNegative(record.cacheReadTokens);
  const cacheWrite = finiteNonNegative(record.cacheWriteTokens);
  if (cacheRead > 0) total.cacheReadTokens = (total.cacheReadTokens ?? 0) + cacheRead;
  if (cacheWrite > 0) total.cacheWriteTokens = (total.cacheWriteTokens ?? 0) + cacheWrite;
  total.costUsd += finiteNonNegative(record.costUsd);
}

export function summarizeUsageBudget(
  records: readonly UsageRecord[],
  designId: string,
  now: number,
): UsageBudget {
  const design: UsageTotals = { inputTokens: 0, outputTokens: 0, costUsd: 0 };
  const today: UsageTotals = { inputTokens: 0, outputTokens: 0, costUsd: 0 };
  const week: UsageTotals = { inputTokens: 0, outputTokens: 0, costUsd: 0 };
  const dayStart = startOfLocalDay(now);
  const weekStart = startOfLocalWeek(now);
  for (const record of records) {
    if (record.designId !== designId || !Number.isFinite(record.startedAt)) continue;
    add(design, record);
    if (record.startedAt > now) continue;
    if (record.startedAt >= weekStart) add(week, record);
    if (record.startedAt >= dayStart) add(today, record);
  }
  return { design, today, week };
}

export function totalInputUsageTokens(
  usage: Pick<UsageTotals, 'inputTokens' | 'cacheReadTokens' | 'cacheWriteTokens'>,
): number {
  return (
    finiteNonNegative(usage.inputTokens) +
    finiteNonNegative(usage.cacheReadTokens) +
    finiteNonNegative(usage.cacheWriteTokens)
  );
}

export function totalUsageTokens(
  usage: Pick<UsageTotals, 'inputTokens' | 'outputTokens' | 'cacheReadTokens' | 'cacheWriteTokens'>,
): number {
  return totalInputUsageTokens(usage) + finiteNonNegative(usage.outputTokens);
}

/** Fraction in [0, 1] of total input tokens served from prompt cache, or null when no cache read occurred. */
export function usageCacheHitRate(
  usage: Pick<UsageTotals, 'inputTokens' | 'cacheReadTokens' | 'cacheWriteTokens'>,
): number | null {
  const cacheRead = finiteNonNegative(usage.cacheReadTokens);
  if (cacheRead <= 0) return null;
  const totalInput = totalInputUsageTokens(usage);
  return totalInput > 0 ? Math.min(1, cacheRead / totalInput) : null;
}

export function formatUsageCacheHitRate(rate: number): string {
  const clamped = Number.isFinite(rate) ? Math.max(0, Math.min(1, rate)) : 0;
  return `${Math.round(clamped * 100)}%`;
}

const USAGE_TOKEN_FORMATTER = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

const COMPACT_USAGE_TOKEN_UNITS: ReadonlyArray<{
  threshold: number;
  suffix: string;
  twoDecimalsBelowTen: boolean;
}> = [
  { threshold: 1_000, suffix: 'K', twoDecimalsBelowTen: false },
  { threshold: 1_000_000, suffix: 'M', twoDecimalsBelowTen: true },
  { threshold: 1_000_000_000, suffix: 'B', twoDecimalsBelowTen: true },
  { threshold: 1_000_000_000_000, suffix: 'T', twoDecimalsBelowTen: true },
];

function trimTrailingZeros(text: string): string {
  return text.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}

export function formatUsageTokens(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  return USAGE_TOKEN_FORMATTER.format(value);
}

/**
 * Compact human-readable token formatter (`K` / `M` / `B` / `T`) for tight
 * inline UI slots such as the sidebar footer and per-turn usage line. Keeps
 * exact counts intact below 1,000 and cleanly promotes boundary round-ups
 * (e.g. 999,500 -> 1M).
 */
export function formatCompactUsageTokens(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  const rounded = Math.round(value);
  if (rounded < 1_000) return String(rounded);

  for (let i = COMPACT_USAGE_TOKEN_UNITS.length - 1; i >= 0; i -= 1) {
    const unit = COMPACT_USAGE_TOKEN_UNITS[i];
    if (!unit || rounded < unit.threshold) continue;
    const scaled = rounded / unit.threshold;
    const digits = scaled < 10 && unit.twoDecimalsBelowTen ? 2 : scaled < 100 ? 1 : 0;
    const factor = 10 ** digits;
    const roundedScaled =
      digits === 0 ? Math.round(scaled) : Math.round((rounded * factor) / unit.threshold) / factor;
    if (roundedScaled >= 1_000) {
      const next = COMPACT_USAGE_TOKEN_UNITS[i + 1];
      if (next) return `1${next.suffix}`;
      return `${USAGE_TOKEN_FORMATTER.format(roundedScaled)}${unit.suffix}`;
    }
    return `${trimTrailingZeros(roundedScaled.toFixed(digits))}${unit.suffix}`;
  }
  return String(rounded);
}

export function formatUsageCost(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '$0';
  const digits = value >= 1 ? 2 : value >= 0.01 ? 4 : 6;
  return `$${trimTrailingZeros(value.toFixed(digits))}`;
}
