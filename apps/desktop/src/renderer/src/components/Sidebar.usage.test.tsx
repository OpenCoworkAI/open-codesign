// @vitest-environment happy-dom

import { initI18n } from '@open-codesign/i18n';
import type { UsageBudget } from '@open-codesign/shared';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SidebarUsageSummary } from './Sidebar';

describe('SidebarUsageSummary', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    await initI18n('en');
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
    await initI18n('en');
  });

  it('omits redundant tooltips when counts are zero or under 1,000', async () => {
    const zeroBudget: UsageBudget = {
      design: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
      today: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
      week: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
    };

    await act(async () => {
      root.render(<SidebarUsageSummary usageBudget={zeroBudget} />);
    });

    expect(container.querySelector('[data-testid="design-usage-summary"]')?.textContent).toBe(
      'Design 0 tokens · $0',
    );
    expect(container.querySelector('[data-testid="window-usage-summary"]')?.textContent).toBe(
      'Today 0 · $0 · Week 0 · $0',
    );
    expect(container.querySelectorAll('[role="tooltip"]')).toHaveLength(0);
    expect(container.querySelectorAll('[tabindex="0"]')).toHaveLength(0);

    const smallBudget: UsageBudget = {
      design: { inputTokens: 500, outputTokens: 250, costUsd: 0.002 },
      today: { inputTokens: 500, outputTokens: 250, costUsd: 0.002 },
      week: { inputTokens: 700, outputTokens: 200, costUsd: 0.003 },
    };

    await act(async () => {
      root.render(<SidebarUsageSummary usageBudget={smallBudget} />);
    });

    expect(container.querySelector('[data-testid="design-usage-summary"]')?.textContent).toBe(
      'Design 750 tokens · $0.002',
    );
    // Breakdown tooltip stays present without duplicating the uncompacted design total.
    expect(container.querySelector('[data-testid="design-usage-breakdown"]')?.textContent).toBe(
      'Input 500 · Output 250',
    );
    // Today/Week are both < 1,000 so no window tooltip is rendered.
    expect(container.querySelector('[data-testid="window-usage-exact"]')).toBeNull();
  });

  it('renders compact K/M counts inline and exposes exact totals plus breakdown in accessible tooltips', async () => {
    const budget: UsageBudget = {
      design: {
        inputTokens: 1_200_000,
        outputTokens: 341_853,
        cacheReadTokens: 9_000_000,
        cacheWriteTokens: 200_000,
        costUsd: 0.42,
      },
      today: { inputTokens: 12_000, outputTokens: 400, costUsd: 0.04 },
      week: { inputTokens: 4_000_000, outputTokens: 72_909, costUsd: 0.18 },
    };

    await act(async () => {
      root.render(<SidebarUsageSummary usageBudget={budget} />);
    });

    expect(container.querySelector('[data-testid="design-usage-summary"]')?.textContent).toBe(
      'Design 10.7M tokens · $0.42',
    );
    expect(container.querySelector('[data-testid="window-usage-summary"]')?.textContent).toBe(
      'Today 12.4K · $0.04 · Week 4.07M · $0.18',
    );

    const designTooltip = container.querySelector('[data-testid="design-usage-breakdown"]');
    expect(designTooltip?.getAttribute('role')).toBe('tooltip');
    expect(designTooltip?.className).toContain('select-none');
    expect(designTooltip?.querySelectorAll('span.block')).toHaveLength(2);
    expect(designTooltip?.textContent).toBe(
      'Design 10,741,853 tokens · $0.42 Input 1,200,000 · Cached 9,000,000 (87%) · Cache write 200,000 · Output 341,853',
    );
    const designTrigger = container
      .querySelector('[data-testid="design-usage-summary"]')
      ?.closest('[tabindex="0"]');
    expect(designTrigger?.getAttribute('aria-describedby')).toBe(designTooltip?.getAttribute('id'));

    const windowTooltip = container.querySelector('[data-testid="window-usage-exact"]');
    expect(windowTooltip?.getAttribute('role')).toBe('tooltip');
    expect(windowTooltip?.textContent).toBe('Today 12,400 · $0.04 · Week 4,072,909 · $0.18');
    const windowTrigger = container
      .querySelector('[data-testid="window-usage-summary"]')
      ?.closest('[tabindex="0"]');
    expect(windowTrigger?.getAttribute('aria-describedby')).toBe(windowTooltip?.getAttribute('id'));
  });

  it('formats zh-CN compact labels and exact tooltips cleanly', async () => {
    await initI18n('zh-CN');
    const budget: UsageBudget = {
      design: { inputTokens: 100_000, outputTokens: 25_400, costUsd: 0.15 },
      today: { inputTokens: 500, outputTokens: 100, costUsd: 0 },
      week: { inputTokens: 1_005_000, outputTokens: 0, costUsd: 0.5 },
    };

    await act(async () => {
      root.render(<SidebarUsageSummary usageBudget={budget} />);
    });

    expect(container.querySelector('[data-testid="design-usage-summary"]')?.textContent).toBe(
      '本设计 125K tokens · $0.15',
    );
    expect(container.querySelector('[data-testid="design-usage-breakdown"]')?.textContent).toBe(
      '本设计 125,400 tokens · $0.15 输入 100,000 · 输出 25,400',
    );
    expect(container.querySelector('[data-testid="window-usage-summary"]')?.textContent).toBe(
      '今日 600 · $0 · 本周 1.01M · $0.5',
    );
    expect(container.querySelector('[data-testid="window-usage-exact"]')?.textContent).toBe(
      '今日 600 · $0 · 本周 1,005,000 · $0.5',
    );
  });

  it('activates the window exact tooltip right at the 999 -> 1,000 boundary', async () => {
    const at999: UsageBudget = {
      design: { inputTokens: 999, outputTokens: 0, costUsd: 0 },
      today: { inputTokens: 999, outputTokens: 0, costUsd: 0 },
      week: { inputTokens: 999, outputTokens: 0, costUsd: 0 },
    };
    await act(async () => {
      root.render(<SidebarUsageSummary usageBudget={at999} />);
    });
    expect(container.querySelector('[data-testid="window-usage-summary"]')?.textContent).toBe(
      'Today 999 · $0 · Week 999 · $0',
    );
    expect(container.querySelector('[data-testid="window-usage-exact"]')).toBeNull();

    const at1000: UsageBudget = {
      design: { inputTokens: 1_000, outputTokens: 0, costUsd: 0 },
      today: { inputTokens: 999, outputTokens: 0, costUsd: 0 },
      week: { inputTokens: 1_000, outputTokens: 0, costUsd: 0 },
    };
    await act(async () => {
      root.render(<SidebarUsageSummary usageBudget={at1000} />);
    });
    expect(container.querySelector('[data-testid="window-usage-summary"]')?.textContent).toBe(
      'Today 999 · $0 · Week 1K · $0',
    );
    expect(container.querySelector('[data-testid="window-usage-exact"]')?.textContent).toBe(
      'Today 999 · $0 · Week 1,000 · $0',
    );
  });
});
