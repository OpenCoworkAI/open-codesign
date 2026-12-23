import { type ReactNode, useId } from 'react';

export interface UsageTooltipProps {
  tooltip: ReactNode | null;
  tooltipTestId?: string;
  display?: 'block' | 'inline';
  children: ReactNode;
}

/**
 * Left-aligned wrappable tooltip for compact usage readouts in the narrow chat
 * sidebar. Only adds a tab stop and `role="tooltip"` when tooltip content is
 * present (e.g. a compacted count or token breakdown).
 */
export function UsageTooltip({
  tooltip,
  tooltipTestId,
  display = 'block',
  children,
}: UsageTooltipProps) {
  const tooltipId = useId();
  const displayClass = display === 'block' ? 'block' : 'inline-block';

  if (tooltip === null || tooltip === undefined || tooltip === false || tooltip === '') {
    return display === 'block' ? <span className="block">{children}</span> : children;
  }

  return (
    <span
      className={`relative ${displayClass} group/usage-tip rounded-[var(--radius-sm)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]`}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users need focus access to reveal the exact-count tooltip
      tabIndex={0}
      aria-describedby={tooltipId}
    >
      {children}
      <span
        id={tooltipId}
        role="tooltip"
        data-testid={tooltipTestId}
        className="pointer-events-none select-none absolute left-0 bottom-full mb-1.5 z-50 w-max max-w-[min(260px,calc(100cqi_-_var(--space-12)))] whitespace-normal rounded-[var(--radius-sm)] bg-[var(--color-text-primary)] px-2 py-1 text-[11px] font-medium leading-4 text-[var(--color-background)] opacity-0 transition-opacity duration-150 delay-[300ms] group-hover/usage-tip:opacity-100 group-focus/usage-tip:opacity-100 group-focus-within/usage-tip:opacity-100 shadow-[var(--shadow-card)]"
      >
        {tooltip}
      </span>
    </span>
  );
}
