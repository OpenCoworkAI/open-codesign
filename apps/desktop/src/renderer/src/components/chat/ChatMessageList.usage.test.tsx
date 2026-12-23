// @vitest-environment happy-dom

import { initI18n } from '@open-codesign/i18n';
import type { ChatMessageRow } from '@open-codesign/shared';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatMessageList } from './ChatMessageList';

function row(
  seq: number,
  kind: ChatMessageRow['kind'],
  payload: Record<string, unknown>,
): ChatMessageRow {
  return {
    schemaVersion: 1,
    id: seq,
    designId: 'design-1',
    seq,
    kind,
    payload,
    snapshotId: null,
    createdAt: '2026-12-18T00:00:00Z',
  };
}

describe('ChatMessageList per-turn and live usage display', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    await initI18n('en');
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it('shows settled per-turn usage once at the end of each reply and omits cost when zero', async () => {
    const messages: ChatMessageRow[] = [
      row(1, 'user', { text: 'Build a poster' }),
      row(2, 'tool_call', {
        runId: 'run-1',
        toolName: 'write',
        args: { path: 'App.jsx' },
        status: 'done',
        verbGroup: 'Editing',
        startedAt: '2026-12-18T00:00:00Z',
      }),
      row(3, 'assistant_text', {
        runId: 'run-1',
        text: 'Created your poster.',
        usage: { inputTokens: 1000, outputTokens: 200, costUsd: 0.01 },
      }),
      row(4, 'artifact_delivered', {
        runId: 'run-1',
        filename: 'App.jsx',
        createdAt: '2026-12-18T00:00:01Z',
        usage: { inputTokens: 10000, outputTokens: 2400, costUsd: 0.04 },
      }),
      row(5, 'user', { text: 'Explain the colors' }),
      row(6, 'assistant_text', {
        runId: 'run-2',
        text: 'Using warm neutrals.',
        usage: { inputTokens: 1200, outputTokens: 300, costUsd: 0 },
      }),
      // Legacy row without usage renders no usage line.
      row(7, 'assistant_text', { text: 'Legacy reply' }),
    ];

    await act(async () => {
      root.render(<ChatMessageList messages={messages} loading={false} />);
    });

    const settledLines = [...container.querySelectorAll('[data-testid="turn-usage"]')].map(
      (el) => el.textContent,
    );
    expect(settledLines).toEqual(['12.4K tokens · $0.04', '1.5K tokens']);
    const tooltips = [...container.querySelectorAll('[data-testid="turn-usage-exact"]')].map(
      (el) => el.textContent,
    );
    expect(tooltips).toEqual(['12,400 tokens · $0.04', '1,500 tokens']);
    expect(container.querySelector('[data-testid="live-turn-usage"]')).toBeNull();
  });

  it('shows live usage under the in-progress turn and suppresses duplicate settled usage for the active run', async () => {
    const messages: ChatMessageRow[] = [
      row(1, 'user', { text: 'Refine spacing' }),
      row(2, 'assistant_text', {
        runId: 'run-live',
        text: 'Checking layout first.',
        usage: { inputTokens: 500, outputTokens: 100, costUsd: 0.005 },
      }),
    ];

    await act(async () => {
      root.render(
        <ChatMessageList
          messages={messages}
          loading={false}
          isGenerating
          activeGenerationId="run-live"
          liveUsage={{ inputTokens: 1800, outputTokens: 450, costUsd: 0.012 }}
          pendingToolCalls={[
            {
              toolName: 'preview',
              args: {},
              status: 'running',
              verbGroup: 'Previewing',
              startedAt: '2026-12-18T00:00:02Z',
            },
          ]}
        />,
      );
    });

    expect(container.querySelectorAll('[data-testid="turn-usage"]')).toHaveLength(0);
    const liveLines = [...container.querySelectorAll('[data-testid="live-turn-usage"]')].map(
      (el) => el.textContent,
    );
    expect(liveLines).toEqual(['2.3K tokens · $0.012']);
    expect(container.querySelector('[data-testid="live-turn-usage-exact"]')?.textContent).toBe(
      '2,250 tokens · $0.012',
    );
  });

  it('includes cache read/write tokens in totals and shows cache hit rate when cache hits occur', async () => {
    const messages: ChatMessageRow[] = [
      row(1, 'user', { text: 'Refine cards' }),
      row(2, 'assistant_text', {
        runId: 'run-cached',
        text: 'Refined card spacing.',
        usage: {
          inputTokens: 2100,
          outputTokens: 700,
          cacheReadTokens: 9100,
          cacheWriteTokens: 500,
          costUsd: 0.04,
        },
      }),
      row(3, 'user', { text: 'Quick note' }),
      row(4, 'assistant_text', {
        runId: 'run-cached-free',
        text: 'Done.',
        usage: {
          inputTokens: 200,
          outputTokens: 100,
          cacheReadTokens: 800,
          costUsd: 0,
        },
      }),
    ];

    await act(async () => {
      root.render(<ChatMessageList messages={messages} loading={false} />);
    });

    const settledLines = [...container.querySelectorAll('[data-testid="turn-usage"]')].map(
      (el) => el.textContent,
    );
    expect(settledLines).toEqual(['12.4K tokens · 78% cached · $0.04', '1.1K tokens · 80% cached']);
    const tooltips = [...container.querySelectorAll('[data-testid="turn-usage-exact"]')].map(
      (el) => el.textContent,
    );
    expect(tooltips).toEqual(['12,400 tokens · 78% cached · $0.04', '1,100 tokens · 80% cached']);
  });

  it('omits the exact-count tooltip below 1,000 tokens and renders compact M counts in zh-CN', async () => {
    const messages: ChatMessageRow[] = [
      row(1, 'user', { text: 'Quick tweak' }),
      row(2, 'assistant_text', {
        runId: 'run-small',
        text: 'Adjusted padding.',
        usage: { inputTokens: 600, outputTokens: 250, costUsd: 0 },
      }),
      row(3, 'user', { text: 'Big pass' }),
      row(4, 'assistant_text', {
        runId: 'run-large',
        text: 'Rebuilt system.',
        usage: { inputTokens: 1_005_000, outputTokens: 0, costUsd: 0.42 },
      }),
    ];

    await initI18n('zh-CN');
    await act(async () => {
      root.render(<ChatMessageList messages={messages} loading={false} />);
    });

    const settledLines = [...container.querySelectorAll('[data-testid="turn-usage"]')].map(
      (el) => el.textContent,
    );
    expect(settledLines).toEqual(['850 tokens', '1.01M tokens · $0.42']);
    const tooltips = [...container.querySelectorAll('[data-testid="turn-usage-exact"]')];
    expect(tooltips).toHaveLength(1);
    expect(tooltips[0]?.className).toContain('select-none');
    expect(tooltips[0]?.textContent).toBe('1,005,000 tokens · $0.42');

    // Non-compacted turn line has no keyboard focus wrapper; compacted turn line is accessible.
    const smallSpan = container.querySelectorAll('[data-testid="turn-usage"]')[0];
    expect(smallSpan?.closest('[tabindex="0"]')).toBeNull();
    const largeTrigger = container
      .querySelectorAll('[data-testid="turn-usage"]')[1]
      ?.closest('[tabindex="0"]');
    expect(largeTrigger).not.toBeNull();
    expect(largeTrigger?.getAttribute('aria-describedby')).toBe(tooltips[0]?.getAttribute('id'));
  });
});
