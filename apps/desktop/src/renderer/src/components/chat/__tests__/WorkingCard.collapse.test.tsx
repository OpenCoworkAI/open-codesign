// @vitest-environment happy-dom

import { initI18n } from '@open-codesign/i18n';
import type { ChatMessageRow, ChatToolCallPayload } from '@open-codesign/shared';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatMessageList } from '../ChatMessageList';
import { buildActivityRows, InlineTodoList, PreparingActivity, WorkingCard } from '../WorkingCard';

function makeCall(
  p: Partial<ChatToolCallPayload> & Pick<ChatToolCallPayload, 'toolName'>,
): ChatToolCallPayload {
  return {
    args: {},
    status: 'done',
    startedAt: '2026-12-21T00:00:00.000Z',
    verbGroup: 'Working',
    ...p,
  };
}

function makeRow(
  seq: number,
  kind: ChatMessageRow['kind'],
  payload: unknown,
  designId = 'design-1',
): ChatMessageRow {
  return {
    schemaVersion: 1,
    id: seq,
    designId,
    seq,
    kind,
    payload,
    snapshotId: null,
    createdAt: '2026-12-21T00:00:00.000Z',
  };
}

describe('WorkingCard collapsible activity ledger', () => {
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
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('defaults settled multi-step activity to collapsed, toggles open with aria-controls, and keeps readable spacing', async () => {
    const calls: ChatToolCallPayload[] = [
      makeCall({
        toolName: 'str_replace_based_edit_tool',
        command: 'view',
        args: { path: 'a.jsx' },
      }),
      makeCall({
        toolName: 'str_replace_based_edit_tool',
        command: 'view',
        args: { path: 'b.jsx' },
      }),
      makeCall({ toolName: 'preview', args: { path: 'App.jsx' } }),
    ];

    await act(async () => {
      root.render(<WorkingCard calls={calls} />);
    });

    const toggle = container.querySelector(
      '[data-testid="activity-ledger-toggle"]',
    ) as HTMLButtonElement | null;
    expect(toggle).not.toBeNull();
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    expect(toggle?.getAttribute('aria-controls')).toBeNull();
    expect(toggle?.textContent).toBe('Activity, 3 steps');
    expect(container.querySelector('[data-testid="activity-ledger-body"]')).toBeNull();

    await act(async () => {
      toggle?.click();
    });

    const body = container.querySelector('[data-testid="activity-ledger-body"]');
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    expect(body).not.toBeNull();
    expect(toggle?.getAttribute('aria-controls')).toBe(body?.getAttribute('id'));
  });

  it('keeps short 1-2 step settled activity expanded by default while remaining collapsible', async () => {
    const calls: ChatToolCallPayload[] = [
      makeCall({
        toolName: 'str_replace_based_edit_tool',
        command: 'view',
        args: { path: 'a.jsx' },
      }),
      makeCall({ toolName: 'preview', args: { path: 'App.jsx' } }),
    ];

    await act(async () => {
      root.render(<WorkingCard calls={calls} />);
    });

    const toggle = container.querySelector(
      '[data-testid="activity-ledger-toggle"]',
    ) as HTMLButtonElement | null;
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('[data-testid="activity-ledger-body"]')).not.toBeNull();

    await act(async () => {
      toggle?.click();
    });

    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('[data-testid="activity-ledger-body"]')).toBeNull();
  });

  it('stays expanded across tool-call gaps while generation is active and folds once settled', async () => {
    const messages: ChatMessageRow[] = [
      makeRow(1, 'user', { text: 'Build a poster' }),
      makeRow(2, 'tool_call', {
        runId: 'run-1',
        ...makeCall({
          toolName: 'str_replace_based_edit_tool',
          command: 'view',
          args: { path: 'a.jsx' },
        }),
      }),
      makeRow(3, 'tool_call', {
        runId: 'run-1',
        ...makeCall({
          toolName: 'str_replace_based_edit_tool',
          command: 'view',
          args: { path: 'b.jsx' },
        }),
      }),
      makeRow(4, 'tool_call', {
        runId: 'run-1',
        ...makeCall({ toolName: 'preview', args: { path: 'App.jsx' } }),
      }),
    ];

    // All 3 tool rows are 'done', simulating the model thinking gap before tool #4.
    await act(async () => {
      root.render(
        <ChatMessageList
          messages={messages}
          loading={false}
          isGenerating
          activeGenerationId="run-1"
        />,
      );
    });

    let toggle = container.querySelector('[data-testid="activity-ledger-toggle"]');
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    expect(toggle?.textContent).toBe('Working, 3 steps');
    expect(container.querySelector('[data-testid="activity-ledger-body"]')).not.toBeNull();

    // Once the generation finishes, the settled multi-step ledger folds cleanly.
    await act(async () => {
      root.render(
        <ChatMessageList
          messages={messages}
          loading={false}
          isGenerating={false}
          activeGenerationId={null}
        />,
      );
    });

    toggle = container.querySelector('[data-testid="activity-ledger-toggle"]');
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    expect(toggle?.textContent).toBe('Activity, 3 steps');
    expect(container.querySelector('[data-testid="activity-ledger-body"]')).toBeNull();
  });

  it('does not flash-expand old or unlabelled trailing buckets when a new run starts', async () => {
    const oldRunMessages: ChatMessageRow[] = [
      makeRow(1, 'user', { text: 'Turn 1' }),
      makeRow(2, 'tool_call', {
        runId: 'run-1',
        ...makeCall({
          toolName: 'str_replace_based_edit_tool',
          command: 'view',
          args: { path: 'a.jsx' },
        }),
      }),
      makeRow(3, 'tool_call', {
        runId: 'run-1',
        ...makeCall({
          toolName: 'str_replace_based_edit_tool',
          command: 'view',
          args: { path: 'b.jsx' },
        }),
      }),
      makeRow(4, 'tool_call', {
        runId: 'run-1',
        ...makeCall({ toolName: 'preview', args: { path: 'App.jsx' } }),
      }),
    ];

    // New run-2 starts before its user row lands: run-1 bucket must remain collapsed.
    await act(async () => {
      root.render(
        <ChatMessageList
          messages={oldRunMessages}
          loading={false}
          isGenerating
          activeGenerationId="run-2"
        />,
      );
    });
    expect(
      container
        .querySelector('[data-testid="activity-ledger-toggle"]')
        ?.getAttribute('aria-expanded'),
    ).toBe('false');
    expect(container.querySelector('[data-testid="activity-ledger-toggle"]')?.textContent).toBe(
      'Activity, 3 steps',
    );

    // Even when activeGenerationId is null, a trailing bucket with an explicit old runId stays settled.
    await act(async () => {
      root.render(
        <ChatMessageList
          messages={oldRunMessages}
          loading={false}
          isGenerating
          activeGenerationId={null}
        />,
      );
    });
    expect(
      container
        .querySelector('[data-testid="activity-ledger-toggle"]')
        ?.getAttribute('aria-expanded'),
    ).toBe('false');

    // Legacy unlabelled bucket must also NOT flash-expand when run-2 starts.
    const legacyMessages: ChatMessageRow[] = [
      makeRow(1, 'user', { text: 'Legacy turn' }),
      makeRow(
        2,
        'tool_call',
        makeCall({
          toolName: 'str_replace_based_edit_tool',
          command: 'view',
          args: { path: 'a.jsx' },
        }),
      ),
      makeRow(
        3,
        'tool_call',
        makeCall({
          toolName: 'str_replace_based_edit_tool',
          command: 'view',
          args: { path: 'b.jsx' },
        }),
      ),
      makeRow(4, 'tool_call', makeCall({ toolName: 'preview', args: { path: 'App.jsx' } })),
    ];
    await act(async () => {
      root.render(
        <ChatMessageList
          messages={legacyMessages}
          loading={false}
          isGenerating
          activeGenerationId="run-2"
          pendingToolCalls={[
            makeCall({ toolName: 'preview', args: { path: 'App.jsx' }, status: 'running' }),
          ]}
        />,
      );
    });
    const toggles = [...container.querySelectorAll('[data-testid="activity-ledger-toggle"]')];
    expect(toggles).toHaveLength(2);
    expect(toggles[0]?.getAttribute('aria-expanded')).toBe('false');
    expect(toggles[1]?.getAttribute('aria-expanded')).toBe('true');
    expect(toggles[1]?.textContent).toBe('Working, 1 step');
  });

  it('auto-expands on newly arriving errors, errorText changes, or blocked rows after manual collapse', async () => {
    const initialCalls: ChatToolCallPayload[] = [
      makeCall({
        toolName: 'str_replace_based_edit_tool',
        command: 'view',
        args: { path: 'a.jsx' },
      }),
      makeCall({
        toolName: 'str_replace_based_edit_tool',
        command: 'view',
        args: { path: 'b.jsx' },
      }),
      makeCall({ toolName: 'preview', args: { path: 'App.jsx' }, status: 'running' }),
    ];

    await act(async () => {
      root.render(<WorkingCard calls={initialCalls} active />);
    });

    const toggle = container.querySelector(
      '[data-testid="activity-ledger-toggle"]',
    ) as HTMLButtonElement | null;
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');

    // User manually collapses while running.
    await act(async () => {
      toggle?.click();
    });
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');

    // First failure arrives -> auto-expands.
    const firstErrorCalls: ChatToolCallPayload[] = [
      ...initialCalls.slice(0, 2),
      makeCall({
        toolName: 'preview',
        args: { path: 'App.jsx' },
        status: 'error',
        error: { message: 'Render crashed' },
      }),
    ];
    await act(async () => {
      root.render(<WorkingCard calls={firstErrorCalls} active />);
    });
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');

    // User collapses again after reading the first failure.
    await act(async () => {
      toggle?.click();
    });
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');

    // A second blocked call (status: 'done') arrives -> auto-expands again.
    const secondIssueCalls: ChatToolCallPayload[] = [
      ...firstErrorCalls,
      makeCall({
        toolName: 'str_replace_based_edit_tool',
        command: 'str_replace',
        args: { path: 'App.jsx' },
        status: 'done',
        result: {
          content: [],
          details: { command: 'str_replace', result: { requiresView: true } },
        },
      }),
    ];
    await act(async () => {
      root.render(<WorkingCard calls={secondIssueCalls} active />);
    });
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');

    // Collapsing again keeps it collapsed when no further issues change.
    await act(async () => {
      toggle?.click();
    });
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
  });

  it('never hides blocked calls even with status done, empty content, or blocked done tool, and keeps attention header when collapsed', async () => {
    const calls: ChatToolCallPayload[] = [
      makeCall({
        toolName: 'str_replace_based_edit_tool',
        command: 'view',
        args: { path: 'a.jsx' },
      }),
      makeCall({
        toolName: 'str_replace_based_edit_tool',
        command: 'view',
        args: { path: 'b.jsx' },
      }),
      makeCall({
        toolName: 'str_replace_based_edit_tool',
        command: 'str_replace',
        args: { path: 'App.jsx' },
        status: 'done',
        result: {
          content: [],
          details: { command: 'str_replace', result: { requiresView: true } },
        },
      }),
      makeCall({
        toolName: 'done',
        args: { path: 'App.jsx' },
        status: 'done',
        result: {
          content: [],
          details: { status: 'blocked', reason: 'todos_required' },
        },
      }),
    ];

    await act(async () => {
      root.render(<WorkingCard calls={calls} />);
    });

    const toggle = container.querySelector(
      '[data-testid="activity-ledger-toggle"]',
    ) as HTMLButtonElement | null;
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    expect(toggle?.textContent).toBe('Needs attention, 4 steps');
    const bodyText = container.querySelector('[data-testid="activity-ledger-body"]')?.textContent;
    expect(bodyText).toContain('view_required');
    expect(bodyText).toContain('todos_required');

    // Manually collapsing must preserve the Needs attention header & error indicator dot.
    await act(async () => {
      toggle?.click();
    });
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    expect(toggle?.textContent).toBe('Needs attention, 4 steps');
    expect(toggle?.querySelector('span')?.className).toContain('--color-error');
  });

  it('collapses superseded earlier todo buckets across multi-bucket turns while keeping incomplete latest todos visible', async () => {
    const multiBucketIncomplete: ChatMessageRow[] = [
      makeRow(1, 'user', { text: 'Build page' }),
      makeRow(2, 'tool_call', {
        runId: 'run-multi',
        ...makeCall({
          toolName: 'set_todos',
          args: {
            items: [
              { text: 'Layout grid', checked: false },
              { text: 'Check mobile', checked: false },
            ],
          },
        }),
      }),
      makeRow(3, 'tool_call', {
        runId: 'run-multi',
        ...makeCall({
          toolName: 'str_replace_based_edit_tool',
          command: 'view',
          args: { path: 'a.jsx' },
        }),
      }),
      makeRow(4, 'tool_call', {
        runId: 'run-multi',
        ...makeCall({ toolName: 'preview', args: { path: 'App.jsx' } }),
      }),
      makeRow(5, 'assistant_text', { runId: 'run-multi', text: 'Next refining layout.' }),
      makeRow(6, 'tool_call', {
        runId: 'run-multi',
        ...makeCall({
          toolName: 'set_todos',
          args: {
            items: [
              { text: 'Layout grid', checked: true },
              { text: 'Check mobile', checked: false },
            ],
          },
        }),
      }),
      makeRow(7, 'tool_call', {
        runId: 'run-multi',
        ...makeCall({
          toolName: 'str_replace_based_edit_tool',
          command: 'view',
          args: { path: 'b.jsx' },
        }),
      }),
      makeRow(8, 'tool_call', {
        runId: 'run-multi',
        ...makeCall({ toolName: 'preview', args: { path: 'App.jsx' } }),
      }),
    ];

    await act(async () => {
      root.render(<ChatMessageList messages={multiBucketIncomplete} loading={false} />);
    });

    // Bucket 1 was superseded by Bucket 2's set_todos -> collapses; Bucket 2 still has unchecked item -> stays expanded.
    let toggles = [...container.querySelectorAll('[data-testid="activity-ledger-toggle"]')];
    expect(toggles).toHaveLength(2);
    expect(toggles[0]?.getAttribute('aria-expanded')).toBe('false');
    expect(toggles[1]?.getAttribute('aria-expanded')).toBe('true');

    // Once Turn 3 completes all todos, ALL settled buckets collapse cleanly.
    const multiBucketDone: ChatMessageRow[] = [
      ...multiBucketIncomplete,
      makeRow(9, 'assistant_text', { runId: 'run-multi', text: 'Finishing up.' }),
      makeRow(10, 'tool_call', {
        runId: 'run-multi',
        ...makeCall({
          toolName: 'set_todos',
          args: {
            items: [
              { text: 'Layout grid', checked: true },
              { text: 'Check mobile', checked: true },
            ],
          },
        }),
      }),
      makeRow(11, 'tool_call', {
        runId: 'run-multi',
        ...makeCall({
          toolName: 'str_replace_based_edit_tool',
          command: 'view',
          args: { path: 'c.jsx' },
        }),
      }),
      makeRow(12, 'tool_call', {
        runId: 'run-multi',
        ...makeCall({ toolName: 'preview', args: { path: 'App.jsx' } }),
      }),
    ];

    await act(async () => {
      root.render(<ChatMessageList messages={multiBucketDone} loading={false} />);
    });

    toggles = [...container.querySelectorAll('[data-testid="activity-ledger-toggle"]')];
    expect(toggles).toHaveLength(3);
    expect(toggles.map((el) => el.getAttribute('aria-expanded'))).toEqual([
      'false',
      'false',
      'false',
    ]);
  });

  it('re-attaches scroll detachment listener after loading transitions to populated messages', async () => {
    const scrollIntoViewMock = vi.fn();
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(scrollIntoViewMock);

    // Simulate switching designs: mount with loading=true and empty messages first.
    await act(async () => {
      root.render(<ChatMessageList messages={[]} loading />);
    });

    const loadedMessages: ChatMessageRow[] = [
      makeRow(1, 'user', { text: 'Design a card' }, 'design-2'),
      makeRow(2, 'assistant_text', { text: 'Initial reply' }, 'design-2'),
    ];
    await act(async () => {
      root.render(<ChatMessageList messages={loadedMessages} loading={false} />);
    });
    scrollIntoViewMock.mockClear();

    // User scrolls up (> 48px away from bottom) in the parent scroll container.
    Object.defineProperty(container, 'scrollHeight', { value: 1000, configurable: true });
    Object.defineProperty(container, 'clientHeight', { value: 400, configurable: true });
    Object.defineProperty(container, 'scrollTop', { value: 100, configurable: true });
    await act(async () => {
      container.dispatchEvent(new Event('scroll'));
    });

    // Subsequent streaming text must NOT yank the user back to the bottom.
    await act(async () => {
      root.render(
        <ChatMessageList
          messages={loadedMessages}
          loading={false}
          isGenerating
          streamingText="Streaming update..."
        />,
      );
    });
    expect(scrollIntoViewMock).not.toHaveBeenCalled();
  });

  it('keeps PreparingActivity and InlineTodoList non-collapsible and isolates collapse state across designs', async () => {
    await act(async () => {
      root.render(
        <>
          <PreparingActivity />
          <InlineTodoList
            call={makeCall({
              toolName: 'set_todos',
              args: { todos: [{ content: 'Polish typography', status: 'pending' }] },
            })}
          />
        </>,
      );
    });

    expect(container.querySelectorAll('[data-testid="activity-ledger-toggle"]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-testid="activity-ledger-body"]')).toHaveLength(2);

    // Switching designs resets manual expand state on ChatMessageList buckets.
    const designAMessages: ChatMessageRow[] = [
      makeRow(
        1,
        'tool_call',
        makeCall({
          toolName: 'str_replace_based_edit_tool',
          command: 'view',
          args: { path: 'a.jsx' },
        }),
        'design-A',
      ),
      makeRow(
        2,
        'tool_call',
        makeCall({
          toolName: 'str_replace_based_edit_tool',
          command: 'view',
          args: { path: 'b.jsx' },
        }),
        'design-A',
      ),
      makeRow(
        3,
        'tool_call',
        makeCall({ toolName: 'preview', args: { path: 'App.jsx' } }),
        'design-A',
      ),
    ];
    const designBMessages: ChatMessageRow[] = [
      makeRow(
        1,
        'tool_call',
        makeCall({
          toolName: 'str_replace_based_edit_tool',
          command: 'view',
          args: { path: 'x.jsx' },
        }),
        'design-B',
      ),
      makeRow(
        2,
        'tool_call',
        makeCall({
          toolName: 'str_replace_based_edit_tool',
          command: 'view',
          args: { path: 'y.jsx' },
        }),
        'design-B',
      ),
      makeRow(
        3,
        'tool_call',
        makeCall({ toolName: 'preview', args: { path: 'App.jsx' } }),
        'design-B',
      ),
    ];

    await act(async () => {
      root.render(<ChatMessageList messages={designAMessages} loading={false} />);
    });
    const toggleA = container.querySelector(
      '[data-testid="activity-ledger-toggle"]',
    ) as HTMLButtonElement | null;
    expect(toggleA?.getAttribute('aria-expanded')).toBe('false');

    await act(async () => {
      toggleA?.click();
    });
    expect(toggleA?.getAttribute('aria-expanded')).toBe('true');

    await act(async () => {
      root.render(<ChatMessageList messages={designBMessages} loading={false} />);
    });
    const toggleB = container.querySelector('[data-testid="activity-ledger-toggle"]');
    expect(toggleB?.getAttribute('aria-expanded')).toBe('false');
  });

  it('does not merge later edits into a blocked done file row, preserves blocked skill/set_title/empty reason, and does not let failed set_todos supersede earlier todos', async () => {
    // 1. Blocked status:'done' edit IMMEDIATELY followed by retry on same file must NOT merge or spuriously re-expand after manual collapse.
    const blockedThenRetry: ChatToolCallPayload[] = [
      makeCall({
        toolName: 'str_replace_based_edit_tool',
        command: 'view',
        args: { path: 'a.jsx' },
      }),
      makeCall({
        toolName: 'skill',
        args: { name: 'layout' },
        status: 'done',
        result: {
          content: [],
          details: { status: 'blocked', reason: 'skill_blocked' },
        },
      }),
      makeCall({
        toolName: 'set_title',
        args: { title: 'Blocked' },
        status: 'done',
        result: {
          content: [],
          details: { status: 'blocked', reason: 'title_blocked' },
        },
      }),
      makeCall({
        toolName: 'str_replace_based_edit_tool',
        command: 'str_replace',
        args: { path: 'App.jsx' },
        status: 'done',
        result: {
          content: [],
          details: { status: 'blocked', reason: '   ' },
        },
      }),
    ];

    await act(async () => {
      root.render(<WorkingCard calls={blockedThenRetry} active />);
    });
    const toggle = container.querySelector(
      '[data-testid="activity-ledger-toggle"]',
    ) as HTMLButtonElement | null;
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    const bodyText = container.querySelector('[data-testid="activity-ledger-body"]')?.textContent;
    expect(bodyText).toContain('blocked');
    expect(bodyText).toContain('skill_blocked');
    expect(bodyText).toContain('title_blocked');

    // User manually collapses; next running str_replace on App.jsx must NOT merge into the blocked row or force-expand.
    await act(async () => {
      toggle?.click();
    });
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');

    await act(async () => {
      root.render(
        <WorkingCard
          calls={[
            ...blockedThenRetry,
            makeCall({
              toolName: 'str_replace_based_edit_tool',
              command: 'str_replace',
              args: { path: 'App.jsx' },
              status: 'running',
            }),
          ]}
          active
        />,
      );
    });
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    expect(toggle?.textContent).toBe('Needs attention, 5 steps');

    // 2. Multi-bucket without runId: failed set_todos in Bucket 2 must NOT collapse Bucket 1's unfinished todos,
    // and sliding-window front eviction must preserve manual collapse state.
    const multiNoRunId: ChatMessageRow[] = [
      makeRow(1, 'user', { text: 'Old turn' }),
      makeRow(2, 'assistant_text', { text: 'Old reply' }),
      makeRow(3, 'user', { text: 'Current turn' }),
      makeRow(
        4,
        'tool_call',
        makeCall({
          toolName: 'set_todos',
          args: { items: [{ text: 'Finish hero', checked: false }] },
        }),
      ),
      makeRow(
        5,
        'tool_call',
        makeCall({
          toolName: 'str_replace_based_edit_tool',
          command: 'view',
          args: { path: 'a.jsx' },
        }),
      ),
      makeRow(6, 'tool_call', makeCall({ toolName: 'preview', args: { path: 'App.jsx' } })),
      makeRow(7, 'assistant_text', { text: 'Updating plan.' }),
      makeRow(
        8,
        'tool_call',
        makeCall({
          toolName: 'set_todos',
          status: 'error',
          args: {},
          error: { message: 'Invalid todos schema' },
        }),
      ),
      makeRow(
        9,
        'tool_call',
        makeCall({
          toolName: 'str_replace_based_edit_tool',
          command: 'view',
          args: { path: 'b.jsx' },
        }),
      ),
      makeRow(10, 'tool_call', makeCall({ toolName: 'preview', args: { path: 'App.jsx' } })),
    ];

    await act(async () => {
      root.render(<ChatMessageList messages={multiNoRunId} loading={false} />);
    });
    const bucketToggles = [...container.querySelectorAll('[data-testid="activity-ledger-toggle"]')];
    expect(bucketToggles).toHaveLength(2);
    // Bucket 1 remains expanded because Bucket 2's errored set_todos did NOT supersede it.
    expect(bucketToggles[0]?.getAttribute('aria-expanded')).toBe('true');
    // Bucket 2 remains expanded and shows its todo error text.
    expect(bucketToggles[1]?.getAttribute('aria-expanded')).toBe('true');
    expect(container.textContent).toContain('Invalid todos schema');

    // Collapse Bucket 1 manually, then evict leading rows (simulating >220 row UI window slice):
    // Bucket 1 must keep its collapsed state because its key is stable on firstSeq, not items.length.
    await act(async () => {
      (bucketToggles[0] as HTMLButtonElement | undefined)?.click();
    });
    expect(bucketToggles[0]?.getAttribute('aria-expanded')).toBe('false');

    await act(async () => {
      root.render(<ChatMessageList messages={multiNoRunId.slice(2)} loading={false} />);
    });
    const afterEvictToggles = [
      ...container.querySelectorAll('[data-testid="activity-ledger-toggle"]'),
    ];
    expect(afterEvictToggles[0]?.getAttribute('aria-expanded')).toBe('false');
  });

  it('does not merge a blocked status:done file edit into a preceding healthy edit on the same path', async () => {
    const healthyThenBlocked: ChatToolCallPayload[] = [
      makeCall({
        toolName: 'str_replace_based_edit_tool',
        command: 'create',
        args: { path: 'App.jsx' },
        status: 'done',
      }),
      makeCall({
        toolName: 'str_replace_based_edit_tool',
        command: 'str_replace',
        args: { path: 'App.jsx' },
        status: 'done',
        result: {
          content: [{ type: 'text', text: 'old_str not found in App.jsx' }],
          details: { status: 'blocked', reason: 'exact_edit_blocked' },
        },
      }),
      makeCall({
        toolName: 'str_replace_based_edit_tool',
        command: 'str_replace',
        args: { path: 'App.jsx' },
        status: 'done',
      }),
    ];

    const rows = buildActivityRows(healthyThenBlocked);
    expect(rows).toHaveLength(3);
    expect(rows[0]?.editCount).toBeUndefined();
    expect(rows[0]?.errorText).toBeUndefined();
    expect(rows[1]?.errorText).toBe('old_str not found in App.jsx');
    expect(rows[2]?.editCount).toBeUndefined();
    expect(rows[2]?.errorText).toBeUndefined();

    await act(async () => {
      root.render(<WorkingCard calls={healthyThenBlocked} active={false} />);
    });
    const toggle = container.querySelector('[data-testid="activity-ledger-toggle"]');
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    expect(toggle?.textContent).toBe('Needs attention, 3 steps');
    expect(container.querySelector('[data-testid="activity-ledger-body"]')?.textContent).toContain(
      'old_str not found in App.jsx',
    );
  });

  it('resets file-row merging across blocked done/set_title, failed set_todos, and textless error file rows', () => {
    const acrossBlockedDone = buildActivityRows([
      makeCall({
        toolName: 'str_replace_based_edit_tool',
        command: 'str_replace',
        args: { path: 'App.jsx' },
        status: 'done',
      }),
      makeCall({
        toolName: 'done',
        args: { path: 'App.jsx' },
        status: 'done',
        result: {
          content: [],
          details: { status: 'blocked', reason: 'todos_required' },
        },
      }),
      makeCall({
        toolName: 'str_replace_based_edit_tool',
        command: 'str_replace',
        args: { path: 'App.jsx' },
        status: 'running',
      }),
    ]);
    expect(acrossBlockedDone).toHaveLength(3);
    expect(acrossBlockedDone[0]?.status).toBe('done');
    expect(acrossBlockedDone[0]?.editCount).toBeUndefined();
    expect(acrossBlockedDone[1]?.errorText).toBe('todos_required');
    expect(acrossBlockedDone[2]?.status).toBe('running');

    const acrossBlockedTitle = buildActivityRows([
      makeCall({
        toolName: 'str_replace_based_edit_tool',
        command: 'str_replace',
        args: { path: 'App.jsx' },
        status: 'done',
      }),
      makeCall({
        toolName: 'set_title',
        args: { title: 'Blocked' },
        status: 'done',
        result: {
          content: [],
          details: { status: 'blocked', reason: 'title_blocked' },
        },
      }),
      makeCall({
        toolName: 'str_replace_based_edit_tool',
        command: 'str_replace',
        args: { path: 'App.jsx' },
        status: 'done',
      }),
    ]);
    expect(acrossBlockedTitle).toHaveLength(3);
    expect(acrossBlockedTitle[0]?.editCount).toBeUndefined();
    expect(acrossBlockedTitle[1]?.errorText).toBe('title_blocked');
    expect(acrossBlockedTitle[2]?.editCount).toBeUndefined();

    const acrossErroredTodos = buildActivityRows([
      makeCall({
        toolName: 'str_replace_based_edit_tool',
        command: 'str_replace',
        args: { path: 'App.jsx' },
        status: 'done',
      }),
      makeCall({
        toolName: 'set_todos',
        args: {},
        status: 'error',
        error: { message: 'Invalid todos schema' },
      }),
      makeCall({
        toolName: 'str_replace_based_edit_tool',
        command: 'str_replace',
        args: { path: 'App.jsx' },
        status: 'done',
      }),
    ]);
    expect(acrossErroredTodos).toHaveLength(3);
    expect(acrossErroredTodos[0]?.editCount).toBeUndefined();
    expect(acrossErroredTodos[1]?.kind).toBe('todos');
    expect(acrossErroredTodos[1]?.errorText).toBe('Invalid todos schema');
    expect(acrossErroredTodos[2]?.editCount).toBeUndefined();

    const acrossTextlessError = buildActivityRows([
      makeCall({
        toolName: 'str_replace_based_edit_tool',
        command: 'str_replace',
        args: { path: 'App.jsx' },
        status: 'done',
      }),
      makeCall({
        toolName: 'str_replace_based_edit_tool',
        command: 'str_replace',
        args: { path: 'App.jsx' },
        status: 'error',
      }),
      makeCall({
        toolName: 'str_replace_based_edit_tool',
        command: 'str_replace',
        args: { path: 'App.jsx' },
        status: 'done',
      }),
    ]);
    expect(acrossTextlessError).toHaveLength(3);
    expect(acrossTextlessError[0]?.editCount).toBeUndefined();
    expect(acrossTextlessError[1]?.status).toBe('error');
    expect(acrossTextlessError[1]?.errorText).toBeUndefined();
    expect(acrossTextlessError[2]?.editCount).toBeUndefined();
  });
});
