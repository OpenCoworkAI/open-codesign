import { initI18n } from '@open-codesign/i18n';
import type {
  ActiveRunMessageInputV1,
  ChatAppendInput,
  ChatMessageRow,
} from '@open-codesign/shared';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentStreamEvent } from '../../../preload/index';
import { type CodesignState, useCodesignStore } from '../store';
import { useAgentStream } from './useAgentStream';

const { cleanups } = vi.hoisted(() => ({ cleanups: [] as Array<() => void> }));

vi.mock('react', async () => ({
  ...(await vi.importActual<typeof import('react')>('react')),
  useEffect: (effect: () => undefined | (() => void)) => {
    const cleanup = effect();
    if (cleanup) cleanups.push(cleanup);
  },
  useRef: (current: unknown) => ({ current }),
}));

vi.mock('../store', async () => {
  const actual = await vi.importActual<typeof import('../store')>('../store');
  return {
    ...actual,
    useCodesignStore: Object.assign(
      (selector: (state: CodesignState) => unknown) => selector(actual.useCodesignStore.getState()),
      actual.useCodesignStore,
    ),
  };
});

const initialState = useCodesignStore.getState();
const design = {
  schemaVersion: 1 as const,
  id: 'completion-test',
  name: 'Aurora',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  thumbnailText: null,
  deletedAt: null,
  workspacePath: '/tmp/codesign-completion-test',
};
let listener: ((event: AgentStreamEvent) => void) | undefined;
let windowFocused = true;
const append = vi.fn(async (input: { designId: string; kind: string; payload: unknown }) => ({
  ...input,
  id: 'row',
  seq: 1,
  createdAt: new Date().toISOString(),
}));
const generate = vi.fn();

function emit(
  type: AgentStreamEvent['type'],
  generationId: string,
  extra: Partial<AgentStreamEvent> = {},
): void {
  if (!listener) throw new Error('Agent stream listener not registered');
  listener({
    type,
    generationId,
    designId: design.id,
    message: '400 unsupported reasoning',
    ...extra,
  });
}

beforeAll(async () => {
  await initI18n('en');
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  useCodesignStore.setState({
    ...initialState,
    config: {
      hasKey: true,
      provider: 'custom-local',
      modelPrimary: 'gpt-6-astra',
      baseUrl: null,
      designSystem: null,
    },
    configLoaded: true,
    designs: [design],
    designsLoaded: true,
    currentDesignId: design.id,
    persistAgentRunSnapshot: vi.fn(async () => {}),
    tryAutoPolish: vi.fn(),
  });
  windowFocused = true;
  vi.stubGlobal('document', {
    hasFocus: () => windowFocused,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  vi.stubGlobal('window', {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    setTimeout,
    codesign: {
      generate,
      preferences: { get: vi.fn(async () => ({ systemNotifications: true })) },
      generationStatus: vi.fn(async () => ({ schemaVersion: 1, running: [] })),
      snapshots: {
        list: vi.fn(async () => []),
        create: vi.fn(async () => ({ id: 'snapshot' })),
        setThumbnail: vi.fn(async () => design),
        listDesigns: vi.fn(async () => [design]),
      },
      chat: {
        append,
        updateToolStatus: vi.fn(async () => {}),
        list: vi.fn(async () => []),
        seedFromSnapshots: vi.fn(async () => {}),
        onAgentEvent: (callback: (event: AgentStreamEvent) => void) => {
          listener = callback;
          return () => {
            listener = undefined;
          };
        },
      },
    },
  });
  useAgentStream();
});

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('agent stream / IPC completion ordering', () => {
  it.each([
    { recoveryCategory: 'billing', status: 401, expected: 'remaining quota' },
    { recoveryCategory: 'region_restricted', status: 403, expected: 'Contact the provider' },
    {
      recoveryCategory: 'model_not_supported_role',
      status: 400,
      expected: 'required system and developer message roles',
    },
  ] as const)('uses committed $recoveryCategory metadata with an Electron message-only rejection', async ({
    recoveryCategory,
    status,
    expected,
  }) => {
    generate.mockImplementationOnce(async ({ generationId }: { generationId: string }) => {
      emit('run_settled', generationId, {
        outcome: 'failed',
        chatPersisted: true,
        message: 'Provider request failed',
        providerFailure: { recoveryCategory, status },
      });
      expect(useCodesignStore.getState().generationByDesign[design.id]?.providerFailure).toEqual({
        recoveryCategory,
        status,
      });
      throw new Error(
        "Error invoking remote method 'codesign:v1:generate': Provider request failed",
      );
    });
    await useCodesignStore.getState().sendPrompt({ prompt: 'Synthetic failure' });
    const state = useCodesignStore.getState();
    expect(state.toasts).toHaveLength(1);
    expect(state.toasts[0]?.description).toContain(expected);
    expect(state.generationByDesign[design.id]).toBeUndefined();
    expect(state.reportableErrors[0]?.context).toMatchObject({
      upstream_recovery_category: recoveryCategory,
      upstream_status: status,
    });
  });

  it('does not let old or unknown recovery metadata poison the next successful run', async () => {
    let failedRun = '';
    generate.mockImplementationOnce(async ({ generationId }: { generationId: string }) => {
      failedRun = generationId;
      emit('run_settled', generationId, {
        outcome: 'failed',
        providerFailure: { recoveryCategory: 'billing', status: 429 },
      });
      throw new Error('Provider request failed');
    });
    await useCodesignStore.getState().sendPrompt({ prompt: 'Failed request' });
    generate.mockImplementationOnce(async ({ generationId }: { generationId: string }) => {
      emit('run_settled', failedRun, {
        outcome: 'failed',
        providerFailure: { recoveryCategory: 'region_restricted', status: 403 },
      });
      expect(
        useCodesignStore.getState().generationByDesign[design.id]?.providerFailure,
      ).toBeUndefined();
      emit('run_settled', generationId, { outcome: 'completed' });
      return { artifacts: [], message: 'Completed', inputTokens: 1, outputTokens: 1, costUsd: 0 };
    });
    await useCodesignStore.getState().sendPrompt({ prompt: 'Successful request' });
    const state = useCodesignStore.getState();
    expect(state.generationByDesign[design.id]).toBeUndefined();
    expect(state.generationStage).toBe('done');
    expect(state.toasts.filter((toast) => toast.variant === 'error')).toHaveLength(1);
  });
  it('notifies through the OS only for live runs that complete or fail in the background', async () => {
    const shown: Array<{ title: string; body: string }> = [];
    vi.stubGlobal(
      'Notification',
      class {
        onclick: (() => void) | null = null;
        constructor(title: string, options: { body: string }) {
          shown.push({ title, body: options.body });
        }
      },
    );
    windowFocused = false;

    emit('run_settled', 'completed-run', { outcome: 'completed' });
    emit('run_settled', 'failed-run', { outcome: 'failed' });
    emit('run_settled', 'cancelled-run', { outcome: 'cancelled' });
    emit('run_settled', 'interrupted-run', { outcome: 'interrupted' });
    await vi.advanceTimersByTimeAsync(0);

    expect(shown).toEqual([
      { title: 'Aurora', body: 'Design ready' },
      { title: 'Aurora', body: 'Generation failed' },
    ]);
  });

  it('keeps exactly one canonical active message through delivery, turn end and completion', async () => {
    const get = useCodesignStore.getState;
    const rows: ChatMessageRow[] = [];
    const persist = (input: ChatAppendInput): ChatMessageRow => {
      const row: ChatMessageRow = {
        ...input,
        schemaVersion: 1,
        id: rows.length + 1,
        seq: rows.length + 1,
        snapshotId: input.snapshotId ?? null,
        createdAt: new Date().toISOString(),
      };
      rows.push(row);
      return row;
    };
    const api = window.codesign;
    if (!api) throw new Error('Missing test IPC');
    api.chat.append = vi.fn(async (input) => persist(input));
    const list = vi.fn(async () => [...rows]);
    api.chat.list = list;
    api.sendActiveMessage = vi.fn(async (input: ActiveRunMessageInputV1) => ({
      ...input,
      status: 'pending' as const,
      createdAt: new Date().toISOString(),
    }));
    let finish!: () => void;
    generate.mockImplementationOnce(
      ({ generationId, referenceUrl }: { generationId: string; referenceUrl: string }) => {
        expect(referenceUrl).toBe('https://example.com/reference');
        emit('turn_start', generationId);
        return new Promise((resolve) => {
          finish = () =>
            resolve({
              artifacts: [],
              message: 'Finished',
              inputTokens: 1,
              outputTokens: 1,
              costUsd: 0,
            });
        });
      },
    );
    get().setReferenceUrl('https://example.com/reference');
    const generation = get().sendPrompt({ prompt: 'Start with the reference' });
    await vi.advanceTimersByTimeAsync(0);
    expect(generate).toHaveBeenCalledOnce();
    const generationId = get().generationByDesign[design.id]?.generationId;
    if (!generationId) throw new Error('Missing running generation');
    get().setComposerDraft('Make it warmer');
    await get().sendActiveMessage('Make it warmer', 'steer');
    const pending = get().activeMessagesByDesign[design.id]?.[0];
    if (!pending) throw new Error('Missing pending active message');
    expect(get().chatMessages.map((row) => row.payload)).toEqual([
      { text: 'Start with the reference' },
    ]);
    let resolveOld!: (rows: ChatMessageRow[]) => void;
    const oldRows = [...rows];
    list.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveOld = resolve;
        }),
    );
    const oldLoad = get().loadChatForCurrentDesign();
    await vi.advanceTimersByTimeAsync(0);
    persist({ designId: design.id, kind: 'user', payload: { text: 'Make it warmer' } });
    emit('active_message', generationId, {
      activeMessage: { ...pending, status: 'delivered' },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(get().chatMessages).toEqual(rows);
    persist({ designId: design.id, kind: 'assistant_text', payload: { text: 'Finished' } });
    emit('turn_end', generationId, { finalText: 'Finished', chatPersisted: true });
    emit('agent_end', generationId);
    await vi.advanceTimersByTimeAsync(0);
    expect(get().generationByDesign[design.id]?.submittedContext?.referenceUrl).toBe(
      'https://example.com/reference',
    );
    finish();
    await generation;
    resolveOld(oldRows);
    await oldLoad;
    expect(get().chatMessages).toEqual(rows);
    expect(get().chatMessages.filter((row) => row.kind === 'user')).toHaveLength(2);
    expect(get().chatMessages.filter((row) => row.kind === 'assistant_text')).toHaveLength(1);
    expect(api.chat.append).toHaveBeenCalledOnce();
    expect(get().activeMessagesByDesign[design.id]?.[0]?.status).toBe('delivered');
    expect(get().generationByDesign[design.id]).toBeUndefined();
    expect(get().referenceUrl).toBe('https://example.com/reference');
    expect(get().isGenerating).toBe(false);
  });

  it('keeps assistant fragments in memory across tool start until the host-persisted turn end', async () => {
    const reload = vi.fn(async () => {});
    useCodesignStore.setState({ loadChatForCurrentDesign: reload });
    emit('turn_start', 'fragments');
    emit('text_delta', 'fragments', { delta: 'Before tool. ' });
    emit('tool_call_start', 'fragments', { toolName: 'read', toolCallId: 'read-file' });
    await Promise.resolve();
    expect(append.mock.calls.map(([input]) => input.kind)).toEqual(['tool_call']);
    expect(useCodesignStore.getState().streamingAssistantTextByDesign[design.id]).toBe(
      'Before tool. ',
    );
    emit('text_delta', 'fragments', { delta: 'After tool.' });
    emit('turn_end', 'fragments', {
      finalText: 'Before tool. After tool.',
      chatPersisted: true,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(append.mock.calls.map(([input]) => input.kind)).toEqual(['tool_call']);
    expect(window.codesign?.chat.updateToolStatus).toHaveBeenCalledWith({
      designId: design.id,
      seq: 1,
      status: 'done',
    });
    expect(reload).toHaveBeenCalledOnce();
    expect(useCodesignStore.getState().streamingAssistantTextByDesign[design.id]).toBeUndefined();
    expect(useCodesignStore.getState().generationByDesign[design.id]?.streamedAssistantText).toBe(
      'Before tool. After tool.',
    );
  });

  it('reloads host-persisted assistant text without appending and still finalizes streaming/dedupe', () => {
    const reload = vi.fn(async () => {});
    useCodesignStore.setState({
      loadChatForCurrentDesign: reload,
      generationByDesign: {
        [design.id]: { generationId: 'host-persisted', stage: 'thinking', awaitingResponse: true },
      },
    });
    emit('turn_start', 'host-persisted');
    emit('text_delta', 'host-persisted', { delta: '  Finished the previous turn  ' });
    expect(useCodesignStore.getState().streamingAssistantTextByDesign[design.id]).toBe(
      '  Finished the previous turn  ',
    );
    emit('turn_end', 'host-persisted', {
      finalText: '  Finished the previous turn  ',
      chatPersisted: true,
    });
    expect(append).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledOnce();
    expect(useCodesignStore.getState().streamingAssistantTextByDesign[design.id]).toBeUndefined();
    expect(useCodesignStore.getState().generationByDesign[design.id]).toMatchObject({
      awaitingResponse: true,
      streamedAssistantText: 'Finished the previous turn',
    });
    emit('turn_end', 'host-persisted', { finalText: 'Finished the previous turn' });
    expect(append).not.toHaveBeenCalled();
    emit('agent_end', 'host-persisted');
    expect(useCodesignStore.getState().persistAgentRunSnapshot).toHaveBeenCalledWith({
      designId: design.id,
      finalText: '  Finished the previous turn  ',
    });
    expect(useCodesignStore.getState().generationByDesign[design.id]?.awaitingResponse).toBe(true);
    expect(generate).not.toHaveBeenCalled();
  });

  it('does not replace visible chat for a host-persisted background turn', () => {
    const reload = vi.fn(async () => {});
    useCodesignStore.setState({ loadChatForCurrentDesign: reload });
    emit('turn_start', 'background');
    useCodesignStore.setState({ currentDesignId: 'other-design' });
    emit('turn_end', 'background', { finalText: 'Background result', chatPersisted: true });
    expect(reload).not.toHaveBeenCalled();
    expect(append).not.toHaveBeenCalled();
    expect(useCodesignStore.getState().streamingAssistantTextByDesign[design.id]).toBeUndefined();
  });

  it.each([
    false,
    undefined,
  ])('preserves normal assistant append when chatPersisted is %s', (chatPersisted) => {
    emit('turn_start', 'normal');
    emit('turn_end', 'normal', {
      finalText: 'Normal result',
      ...(chatPersisted !== undefined ? { chatPersisted } : {}),
    });
    expect(append).toHaveBeenCalledWith({
      designId: design.id,
      kind: 'assistant_text',
      payload: { text: 'Normal result' },
    });
  });

  it('reconciles active message outcomes after Stop without reactivating generation', () => {
    const message = {
      schemaVersion: 1 as const,
      designId: design.id,
      generationId: 'stopped',
      messageId: 'pending-message',
      mode: 'follow-up' as const,
      text: 'Keep this recoverable',
      status: 'pending' as const,
      createdAt: '2026-09-17T00:00:00Z',
    };
    useCodesignStore.setState({
      cancelledGenerationIds: new Set(['stopped']),
      activeMessagesByDesign: { [design.id]: [message] },
    });
    emit('active_message', 'stopped', {
      activeMessage: { ...message, status: 'not-delivered', reason: 'Stopped' },
    });
    expect(useCodesignStore.getState().activeMessagesByDesign[design.id]?.[0]?.status).toBe(
      'not-delivered',
    );
    expect(useCodesignStore.getState().isGenerating).toBe(false);
    expect(append).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
  });

  it('ignores active message events whose envelope belongs to a different design', () => {
    useCodesignStore.getState().markGenerationRunning(design.id, 'active');
    emit('active_message', 'active', {
      activeMessage: {
        schemaVersion: 1,
        designId: 'different-design',
        generationId: 'active',
        messageId: 'wrong-design',
        mode: 'steer',
        text: 'Do not merge',
        status: 'pending',
        createdAt: '2026-09-17T00:00:00Z',
      },
    });
    expect(useCodesignStore.getState().activeMessagesByDesign).toEqual({});
  });

  it.each([
    'agent_end',
    'error',
  ] as const)('shows the IPC failure even when %s arrives first', async (eventType) => {
    useCodesignStore.getState().setReferenceUrl('https://example.com/reference');
    generate.mockImplementationOnce(async ({ generationId }: { generationId: string }) => {
      emit('turn_start', generationId);
      emit(eventType, generationId);
      expect(useCodesignStore.getState().generationByDesign[design.id]).toMatchObject({
        generationId,
        awaitingResponse: true,
        submittedContext: { referenceUrl: 'https://example.com/reference', comments: {} },
      });
      throw new Error('400 unsupported reasoning');
    });

    await useCodesignStore.getState().sendPrompt({ prompt: 'Create an Aurora design' });

    expect(useCodesignStore.getState().errorMessage).toContain('400 unsupported reasoning');
    expect(useCodesignStore.getState().generationStage).toBe('error');
    expect(useCodesignStore.getState().isGenerating).toBe(false);
    expect(useCodesignStore.getState().generationByDesign[design.id]).toBeUndefined();
    expect(useCodesignStore.getState().referenceUrl).toBe('https://example.com/reference');
    expect(append.mock.calls.filter(([row]) => row.kind === 'error')).toHaveLength(1);
    expect(useCodesignStore.getState().toasts).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1500);
    expect(useCodesignStore.getState().tryAutoPolish).not.toHaveBeenCalled();
  });

  it('retains artifacts and usage from the response after agent_end', async () => {
    generate.mockImplementationOnce(async ({ generationId }: { generationId: string }) => {
      emit('turn_start', generationId);
      emit('agent_end', generationId);
      return {
        artifacts: [{ content: '<main>Aurora</main>', entryPath: 'App.jsx' }],
        message: 'Ready',
        inputTokens: 100,
        outputTokens: 200,
        costUsd: 0,
      };
    });

    await useCodesignStore.getState().sendPrompt({ prompt: 'Create an Aurora design' });

    expect(useCodesignStore.getState().previewSource).toBe('<main>Aurora</main>');
    expect(useCodesignStore.getState().usageRefreshVersion).toBeGreaterThan(0);
    expect(useCodesignStore.getState().isGenerating).toBe(false);
    await vi.advanceTimersByTimeAsync(1500);
    expect(useCodesignStore.getState().tryAutoPolish).toHaveBeenCalledWith(design.id, 'en');
  });

  it('still finishes a rehydrated run that has no pending local response', () => {
    useCodesignStore.getState().markGenerationRunning(design.id, 'rehydrated');
    emit('agent_end', 'rehydrated');

    expect(useCodesignStore.getState().generationByDesign[design.id]).toBeUndefined();
    expect(useCodesignStore.getState().isGenerating).toBe(false);
    expect(useCodesignStore.getState().generationStage).toBe('done');
  });

  it('does not lose a pending response when main already reports the run finished', async () => {
    generate.mockImplementationOnce(async ({ generationId }: { generationId: string }) => {
      emit('agent_end', generationId);
      await useCodesignStore.getState().syncGenerationStatus();
      throw new Error('late rejection');
    });
    await useCodesignStore.getState().sendPrompt({ prompt: 'Aurora' });
    expect(useCodesignStore.getState().errorMessage).toContain('late rejection');
  });

  it('ignores an old response after a newer run owns the design', async () => {
    generate.mockImplementationOnce(async ({ generationId }: { generationId: string }) => {
      emit('agent_end', generationId);
      useCodesignStore.getState().markGenerationRunning(design.id, 'newer-run');
      throw new Error('old error');
    });
    await useCodesignStore.getState().sendPrompt({ prompt: 'Aurora' });
    expect(useCodesignStore.getState().errorMessage).toBeNull();
    expect(useCodesignStore.getState().activeGenerationId).toBe('newer-run');
    expect(append.mock.calls.filter(([row]) => row.kind === 'error')).toHaveLength(0);
  });

  it('keeps a background response from replacing another design preview', async () => {
    generate.mockImplementationOnce(async ({ generationId }: { generationId: string }) => {
      emit('turn_start', generationId);
      useCodesignStore.setState({ currentDesignId: 'other-design', previewSource: 'Other' });
      emit('turn_end', generationId, { finalText: 'Ready' });
      emit('agent_end', generationId);
      return { artifacts: [{ content: '<main>Aurora</main>' }], message: 'Ready' };
    });
    await useCodesignStore.getState().sendPrompt({ prompt: 'Aurora' });
    expect(useCodesignStore.getState().previewSource).toBe('Other');
    expect(useCodesignStore.getState().previewSourceByDesign[design.id]).toBe(
      '<main>Aurora</main>',
    );
    expect(append.mock.calls.filter(([row]) => row.kind === 'assistant_text')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1500);
  });
});

describe('durable run refresh recovery', () => {
  function durable(
    type: AgentStreamEvent['type'],
    seq: number,
    extra: Partial<AgentStreamEvent> = {},
  ): AgentStreamEvent {
    return {
      type,
      seq,
      schemaVersion: 1,
      runId: 'durable',
      generationId: 'durable',
      designId: design.id,
      chatPersisted: true,
      ...extra,
    };
  }
  async function remount(events: AgentStreamEvent[]) {
    for (const cleanup of cleanups.splice(0)) cleanup();
    const api = window.codesign;
    if (!api) throw new Error('Missing API');
    api.recoverRuns = vi.fn(async () => ({ schemaVersion: 1 as const, events }));
    // biome-ignore lint/correctness/useHookAtTopLevel: React effects are mocked to exercise remount recovery.
    useAgentStream();
    await vi.advanceTimersByTimeAsync(0);
  }

  it('restores partial text and consumes only new deltas after refresh', async () => {
    await remount([
      durable('turn_start', 1),
      durable('text_delta', 2, { delta: 'Before refresh. ' }),
    ]);
    expect(useCodesignStore.getState().streamingAssistantTextByDesign[design.id]).toBe(
      'Before refresh. ',
    );
    listener?.(durable('text_delta', 2, { delta: 'duplicate' }));
    listener?.(durable('text_delta', 3, { delta: 'After refresh.' }));
    expect(useCodesignStore.getState().streamingAssistantTextByDesign[design.id]).toBe(
      'Before refresh. After refresh.',
    );
    expect(append).not.toHaveBeenCalled();
  });

  it('does not notify for run outcomes recovered after a refresh', async () => {
    const shown: string[] = [];
    vi.stubGlobal(
      'Notification',
      class {
        onclick: (() => void) | null = null;
        constructor(title: string) {
          shown.push(title);
        }
      },
    );
    windowFocused = false;

    await remount([
      durable('turn_start', 1),
      durable('run_settled', 2, { outcome: 'completed' }),
      { ...durable('turn_start', 1), runId: 'durable-2', generationId: 'durable-2' },
      {
        ...durable('run_settled', 2, { outcome: 'failed', message: 'Old failure' }),
        runId: 'durable-2',
        generationId: 'durable-2',
      },
    ]);
    await vi.advanceTimersByTimeAsync(0);

    expect(useCodesignStore.getState().isGenerating).toBe(false);
    expect(shown).toEqual([]);
  });

  it('replays persisted chat and terminal outcomes without duplicate writes or automatic generation', async () => {
    useCodesignStore.setState({ previewSource: 'Edited after generation' });
    await remount([
      durable('turn_start', 1),
      durable('tool_call_start', 2, { toolName: 'write', toolCallId: 'tool' }),
      durable('tool_call_result', 3, { toolName: 'write', toolCallId: 'tool', status: 'done' }),
      durable('fs_updated', 4, { path: 'App.jsx', content: 'Old source' }),
      durable('turn_end', 5, { finalText: 'Done' }),
      durable('agent_end', 6),
      durable('run_settled', 7, {
        outcome: 'completed',
        response: { message: 'Done', artifacts: [], inputTokens: 10, outputTokens: 20, costUsd: 0 },
      }),
    ]);
    expect(useCodesignStore.getState().isGenerating).toBe(false);
    expect(useCodesignStore.getState().generationStage).toBe('done');
    expect(useCodesignStore.getState().settledGenerationIds.has('durable')).toBe(true);
    expect(useCodesignStore.getState().previewSource).toBe('Edited after generation');
    expect(append).not.toHaveBeenCalled();
    expect(window.codesign?.chat.updateToolStatus).not.toHaveBeenCalled();
    expect(useCodesignStore.getState().persistAgentRunSnapshot).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1500);
    expect(useCodesignStore.getState().tryAutoPolish).not.toHaveBeenCalled();
  });

  it('refreshes repaired chat even when recovery only returns already-consumed events', async () => {
    await remount([
      durable('turn_start', 1),
      durable('tool_call_start', 2, { toolName: 'read', toolCallId: 'repair' }),
    ]);
    await vi.advanceTimersByTimeAsync(60);
    const api = window.codesign;
    if (!api) throw new Error('Missing API');
    const before = vi.mocked(api.chat.list).mock.calls.length;
    vi.mocked(api.chat.list).mockResolvedValueOnce([
      {
        schemaVersion: 1,
        id: 0,
        seq: 0,
        designId: design.id,
        kind: 'tool_call',
        snapshotId: null,
        payload: {
          toolName: 'read',
          toolCallId: 'repair',
          status: 'done',
          result: 'Recovered result',
        },
        createdAt: new Date().toISOString(),
      },
    ]);
    const focus = vi
      .mocked(window.addEventListener)
      .mock.calls.filter(([name]) => name === 'focus')
      .at(-1)?.[1];
    if (typeof focus !== 'function') throw new Error('Missing focus listener');
    focus(new Event('focus'));
    await vi.advanceTimersByTimeAsync(60);
    expect(api.chat.list).toHaveBeenCalledTimes(before + 1);
    expect(useCodesignStore.getState().chatMessages[0]?.payload).toMatchObject({
      result: 'Recovered result',
    });
    expect(append).not.toHaveBeenCalled();
  });

  it('refreshes the latest main-owned snapshot without creating another snapshot on reattachment', async () => {
    await remount([durable('turn_start', 1)]);
    const api = window.codesign;
    if (!api) throw new Error('Missing API');
    vi.mocked(api.snapshots.list).mockResolvedValueOnce([
      {
        schemaVersion: 1,
        id: 'latest-snapshot',
        designId: design.id,
        parentId: null,
        type: 'initial',
        prompt: null,
        artifactType: 'html',
        artifactSource: '<main>Done</main>',
        createdAt: new Date().toISOString(),
      },
    ]);
    listener?.(
      durable('run_settled', 2, {
        outcome: 'completed',
        response: {
          snapshotId: 'generated-snapshot',
          artifacts: [],
          message: 'Done',
          inputTokens: 1,
          outputTokens: 2,
          costUsd: 0,
        },
      }),
    );
    await vi.advanceTimersByTimeAsync(60);
    expect(useCodesignStore.getState().currentSnapshotId).toBe('latest-snapshot');
    expect(api.snapshots.create).not.toHaveBeenCalled();
    expect(useCodesignStore.getState().persistAgentRunSnapshot).not.toHaveBeenCalled();
  });
  it('does not let an older terminal event clear the newer run text', () => {
    emit('turn_start', 'newer');
    emit('text_delta', 'newer', { delta: 'New work' });
    listener?.(durable('run_settled', 3, { outcome: 'failed', message: 'Old failure' }));
    expect(useCodesignStore.getState().activeGenerationId).toBe('newer');
    expect(useCodesignStore.getState().streamingAssistantTextByDesign[design.id]).toBe('New work');
    expect(useCodesignStore.getState().errorMessage).toBeNull();
  });

  it('does not resurrect a terminal run from an older status snapshot', async () => {
    await remount([
      durable('turn_start', 1),
      durable('run_settled', 2, { outcome: 'interrupted', message: 'Host restarted' }),
    ]);
    const api = window.codesign;
    if (!api) throw new Error('Missing API');
    api.generationStatus = vi.fn(async () => ({
      schemaVersion: 1 as const,
      running: [{ designId: design.id, generationId: 'durable', startedAt: 1 }],
    }));
    await useCodesignStore.getState().syncGenerationStatus();
    expect(useCodesignStore.getState().isGenerating).toBe(false);
    expect(useCodesignStore.getState().errorMessage).toBe('Host restarted');
  });

  it('does not duplicate durable errors during replay', async () => {
    await remount([
      durable('turn_start', 1),
      durable('error', 2, { message: 'Failure' }),
      durable('run_settled', 3, { outcome: 'failed', message: 'Failure' }),
    ]);
    expect(append).not.toHaveBeenCalled();
    expect(useCodesignStore.getState().isGenerating).toBe(false);
  });

  it('keeps the cancelled-run filter through agent_end until durable settlement', () => {
    useCodesignStore.setState({ cancelledGenerationIds: new Set(['durable']) });
    listener?.(durable('agent_end', 2));
    listener?.(durable('text_delta', 3, { delta: 'late' }));
    expect(useCodesignStore.getState().cancelledGenerationIds.has('durable')).toBe(true);
    expect(useCodesignStore.getState().isGenerating).toBe(false);
    listener?.(durable('run_settled', 4, { outcome: 'cancelled' }));
    expect(useCodesignStore.getState().cancelledGenerationIds.has('durable')).toBe(false);
    listener?.(durable('turn_start', 5));
    expect(useCodesignStore.getState().isGenerating).toBe(false);
  });

  it('clears background design generation entry without perturbing viewed design liveUsage or refresh version', () => {
    const visibleLiveUsage = { inputTokens: 120, outputTokens: 30, costUsd: 0.01 };
    useCodesignStore.setState({
      usageRefreshVersion: 3,
      generationByDesign: {
        [design.id]: {
          generationId: 'visible-run',
          stage: 'streaming',
          awaitingResponse: false,
          liveUsage: visibleLiveUsage,
        },
        'other-design': {
          generationId: 'durable',
          stage: 'streaming',
          awaitingResponse: false,
          liveUsage: { inputTokens: 888, outputTokens: 222, costUsd: 0.04 },
        },
      },
    });
    listener?.({
      ...durable('run_settled', 11, {
        outcome: 'completed',
        response: {
          message: 'Done',
          artifacts: [],
          inputTokens: 888,
          outputTokens: 222,
          costUsd: 0.04,
        },
      }),
      designId: 'other-design',
    });
    expect(useCodesignStore.getState().generationByDesign['other-design']).toBeUndefined();
    expect(useCodesignStore.getState().generationByDesign[design.id]?.liveUsage).toEqual(
      visibleLiveUsage,
    );
    expect(useCodesignStore.getState().usageRefreshVersion).toBe(3);
  });

  it('tracks liveUsage per design on turn_end, refreshes visible budget, and ignores malformed payloads', () => {
    useCodesignStore.setState({ usageRefreshVersion: 0 });

    // Background design turn_end stores its own liveUsage without bumping viewed design refresh version.
    listener?.({
      ...durable('turn_end', 10, {
        finalText: '',
        usage: { inputTokens: 888, outputTokens: 222, costUsd: 0.04 },
      }),
      designId: 'other-design',
    });
    expect(useCodesignStore.getState().generationByDesign['other-design']?.liveUsage).toEqual({
      inputTokens: 888,
      outputTokens: 222,
      costUsd: 0.04,
    });
    expect(useCodesignStore.getState().generationByDesign[design.id]?.liveUsage).toBeUndefined();
    expect(useCodesignStore.getState().usageRefreshVersion).toBe(0);

    // Visible design valid turn_end updates its own liveUsage and bumps usageRefreshVersion.
    listener?.(
      durable('turn_end', 11, {
        finalText: '',
        usage: { inputTokens: 500, outputTokens: 150, costUsd: 0.02 },
      }),
    );
    expect(useCodesignStore.getState().generationByDesign[design.id]?.liveUsage).toEqual({
      inputTokens: 500,
      outputTokens: 150,
      costUsd: 0.02,
    });
    expect(useCodesignStore.getState().usageRefreshVersion).toBe(1);

    // Malformed payload on visible design must not clobber valid liveUsage.
    listener?.(
      durable('turn_end', 12, {
        finalText: '',
        usage: { inputTokens: 'bad', outputTokens: 10, costUsd: 0 } as unknown as {
          inputTokens: number;
          outputTokens: number;
          costUsd: number;
        },
      }),
    );
    expect(useCodesignStore.getState().generationByDesign[design.id]?.liveUsage).toEqual({
      inputTokens: 500,
      outputTokens: 150,
      costUsd: 0.02,
    });
    expect(useCodesignStore.getState().usageRefreshVersion).toBe(1);
  });
});
