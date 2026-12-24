import { initI18n } from '@open-codesign/i18n';
import type {
  ChatAppendInput,
  CommentCreateInput,
  CommentRow,
  CommentUpdateInput,
  LocalInputFile,
  OnboardingState,
  SelectedElement,
} from '@open-codesign/shared';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetTimeline, snapshotTimeline } from './lib/action-timeline';
import {
  coerceUsageSnapshot,
  extractCodesignErrorCode,
  extractUpstreamContext,
  useCodesignStore,
} from './store';

const READY_CONFIG: OnboardingState = {
  hasKey: true,
  provider: 'anthropic',
  modelPrimary: 'claude-sonnet-4-6',
  baseUrl: null,
};

const initialState = useCodesignStore.getState();
const DEFAULT_DESIGN = {
  schemaVersion: 1 as const,
  id: 'design-default',
  name: 'Existing design',
  createdAt: '2024-01-01T00:00:00.000Z',
  updatedAt: '2024-01-01T00:00:00.000Z',
  thumbnailText: null,
  deletedAt: null,
  workspacePath: '/tmp/open-codesign-test-workspace',
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function resetStore() {
  useCodesignStore.setState({
    ...initialState,
    previewSource: null,
    generationByDesign: {},
    isGenerating: false,
    activeGenerationId: null,
    generatingDesignId: null,
    generationStage: 'idle',
    cancelledGenerationIds: new Set(),
    errorMessage: null,
    lastError: null,
    config: READY_CONFIG,
    configLoaded: true,
    toastMessage: null,
    iframeErrors: [],
    toasts: [],
    queuedCommentIds: [],
  });
}

function setWorkspaceBackedDesign(id = DEFAULT_DESIGN.id) {
  useCodesignStore.setState({
    designs: [{ ...DEFAULT_DESIGN, id }],
    designsLoaded: true,
    currentDesignId: id,
  });
}

function mockSnapshotsApi() {
  return {
    list: vi.fn(async () => []),
    listDesigns: vi.fn(async () => useCodesignStore.getState().designs),
    setThumbnail: vi.fn(async (id: string, thumbnailText: string | null) => ({
      ...DEFAULT_DESIGN,
      id,
      thumbnailText,
    })),
    create: vi.fn(async (input: { designId: string; artifactSource: string }) => ({
      schemaVersion: 1 as const,
      id: `snapshot-${input.designId}`,
      designId: input.designId,
      parentId: null,
      type: 'initial' as const,
      prompt: null,
      artifactType: 'html' as const,
      artifactSource: input.artifactSource,
      createdAt: new Date().toISOString(),
      message: null,
    })),
  };
}

function mockChatApi() {
  return {
    seedFromSnapshots: vi.fn(async (_designId: string) => {}),
    list: vi.fn(async (_designId: string) => []),
    append: vi.fn(async (input: { designId: string; kind: string; payload: unknown }) => ({
      id: `${input.kind}-1`,
      designId: input.designId,
      kind: input.kind,
      payload: input.payload,
      snapshotId: null,
      createdAt: new Date().toISOString(),
      seq: 1,
    })),
    updateToolStatus: vi.fn(async () => {}),
    onAgentEvent: vi.fn(() => () => {}),
  };
}

function mockCommentsApi() {
  return {
    list: vi.fn(async (_designId: string) => []),
    add: vi.fn(async (_input: CommentCreateInput) => null as CommentRow | null),
    update: vi.fn(async (_designId: string, _id: string, _patch: CommentUpdateInput) => null),
    remove: vi.fn(async (_designId: string, _id: string) => ({ removed: false })),
    markApplied: vi.fn(async (_designId: string, _ids: string[], _snapshotId: string) => []),
    markAppliedIfUnchanged: vi.fn(async () => ({
      schemaVersion: 1,
      applied: [],
      conflictedIds: [],
    })),
  };
}

function commentRow(overrides: Partial<CommentRow> = {}): CommentRow {
  return {
    schemaVersion: 1,
    id: overrides.id ?? 'comment-1',
    designId: overrides.designId ?? DEFAULT_DESIGN.id,
    snapshotId: overrides.snapshotId ?? 'snapshot-current',
    kind: overrides.kind ?? 'edit',
    selector: overrides.selector ?? '#hero',
    tag: overrides.tag ?? 'section',
    outerHTML: overrides.outerHTML ?? '<section id="hero">Hero</section>',
    rect: overrides.rect ?? { top: 1, left: 2, width: 3, height: 4 },
    text: overrides.text ?? 'Make it stronger',
    status: overrides.status ?? 'pending',
    createdAt: overrides.createdAt ?? '2026-05-12T00:00:00.000Z',
    appliedInSnapshotId: overrides.appliedInSnapshotId ?? null,
    ...(overrides.scope ? { scope: overrides.scope } : {}),
    ...(overrides.parentOuterHTML ? { parentOuterHTML: overrides.parentOuterHTML } : {}),
  };
}

beforeEach(() => {
  resetStore();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useCodesignStore iframe error handling', () => {
  it('clears stale iframe errors when starting a new generation', async () => {
    let resolveGenerate: ((value: unknown) => void) | undefined;
    const generate = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveGenerate = resolve;
        }),
    );

    vi.stubGlobal('window', {
      codesign: {
        generate,
        chat: mockChatApi(),
        snapshots: mockSnapshotsApi(),
      },
    });

    setWorkspaceBackedDesign();
    useCodesignStore.setState({ iframeErrors: ['old iframe error'] });

    const sendPromise = useCodesignStore.getState().sendPrompt({ prompt: 'make a landing page' });

    expect(useCodesignStore.getState().iframeErrors).toEqual([]);
    expect(useCodesignStore.getState().isGenerating).toBe(true);

    // sendPrompt awaits buildHistoryFromChat before invoking generate — flush
    // that microtask so the mock is called and resolveGenerate captured.
    await vi.waitFor(() => expect(generate).toHaveBeenCalled());

    resolveGenerate?.({
      artifacts: [{ content: '<html></html>' }],
      message: 'Done.',
    });
    await sendPromise;

    expect(generate).toHaveBeenCalledOnce();
  });

  it('deduplicates consecutive identical iframe errors', () => {
    const { pushIframeError } = useCodesignStore.getState();

    pushIframeError('first');
    pushIframeError('first'); // duplicate — should be skipped
    pushIframeError('second');
    pushIframeError('second'); // duplicate — should be skipped
    pushIframeError('third');

    expect(useCodesignStore.getState().iframeErrors).toEqual(['first', 'second', 'third']);
  });

  it('caps iframeErrors at 50 entries and drops the oldest when exceeded', () => {
    const { pushIframeError } = useCodesignStore.getState();

    for (let i = 0; i < 55; i++) {
      pushIframeError(`error-${i}`);
    }

    const errors = useCodesignStore.getState().iframeErrors;
    expect(errors).toHaveLength(50);
    // oldest (0-4) should have been shifted out; newest (5-54) remain
    expect(errors[0]).toBe('error-5');
    expect(errors[49]).toBe('error-54');
  });
});

describe('useCodesignStore prompt attachments', () => {
  it('moves sent attachments into the user chat payload and clears the draft files', async () => {
    const attachments: LocalInputFile[] = [
      { path: 'references/screenshot.png', name: 'screenshot.png', size: 42_000 },
    ];
    const generatedPayloads: unknown[] = [];
    const generate = vi.fn((payload: unknown) => {
      generatedPayloads.push(payload);
      return Promise.resolve({
        artifacts: [{ content: '<html>ok</html>' }],
        message: 'Done.',
      });
    });
    const appended: ChatAppendInput[] = [];
    const append = vi.fn(async (input: ChatAppendInput) => ({
      schemaVersion: 1 as const,
      id: `${input.kind}-1`,
      designId: input.designId,
      seq: appended.push(input) - 1,
      kind: input.kind,
      payload: input.payload,
      snapshotId: input.snapshotId ?? null,
      createdAt: new Date().toISOString(),
    }));

    vi.stubGlobal('window', {
      codesign: {
        generate,
        chat: { ...mockChatApi(), append },
        comments: mockCommentsApi(),
        snapshots: mockSnapshotsApi(),
      },
      setTimeout,
    });

    setWorkspaceBackedDesign();
    useCodesignStore.setState({ inputFiles: attachments });

    await useCodesignStore.getState().sendPrompt({ prompt: 'Use this screenshot' });

    expect(generatedPayloads[0]).toMatchObject({ attachments });
    const appendedUserPayload = appended.find(
      (input) =>
        input.kind === 'user' &&
        typeof input.payload === 'object' &&
        input.payload !== null &&
        'attachments' in input.payload,
    )?.payload;
    expect(appendedUserPayload).toEqual({
      text: 'Use this screenshot',
      attachments,
    });
    expect(useCodesignStore.getState().inputFiles).toEqual([]);
  });
});

describe('useCodesignStore streaming assistant text', () => {
  it('keeps streaming assistant text isolated per design', () => {
    const { setStreamingAssistantText } = useCodesignStore.getState();

    setStreamingAssistantText({ designId: 'design-a', text: 'A is drafting' });
    setStreamingAssistantText({ designId: 'design-b', text: 'B is editing' });

    expect(useCodesignStore.getState().streamingAssistantTextByDesign).toMatchObject({
      'design-a': 'A is drafting',
      'design-b': 'B is editing',
    });

    setStreamingAssistantText({ designId: 'design-a', text: '' });

    expect(useCodesignStore.getState().streamingAssistantTextByDesign).toEqual({
      'design-b': 'B is editing',
    });
    expect(useCodesignStore.getState().streamingAssistantText?.designId).toBe('design-b');
  });
});

describe('useCodesignStore inline comments', () => {
  it('reopens a saved file comment in its source tab, preserving raw geometry', () => {
    const row = { ...commentRow(), sourcePath: 'screens/tablet.html' };
    useCodesignStore.setState({
      comments: [row],
      canvasTabs: [{ kind: 'files' }, { kind: 'file', path: 'App.jsx' }],
      activeCanvasTab: 1,
    });
    useCodesignStore.getState().openCommentBubble({
      sourcePath: row.sourcePath,
      selector: row.selector,
      tag: row.tag,
      outerHTML: row.outerHTML,
      rect: row.rect,
      existingCommentId: row.id,
    });
    const state = useCodesignStore.getState();
    expect(state.canvasTabs[state.activeCanvasTab]).toEqual({ kind: 'file', path: row.sourcePath });
    expect(state.commentBubble?.rect).toEqual(row.rect);
    expect(state.commentBubble?.sourcePath).toBe(row.sourcePath);
    expect(state.interactionMode).toBe('comment');
  });

  it('does not save or retarget an anchor after the design changes during snapshot lookup', async () => {
    const pending = deferred<Array<{ id: string }>>();
    const add = vi.fn();
    vi.stubGlobal('window', {
      codesign: {
        comments: { ...mockCommentsApi(), add },
        snapshots: { ...mockSnapshotsApi(), list: vi.fn(() => pending.promise) },
      },
    });
    setWorkspaceBackedDesign('design-a');
    const row = commentRow();
    const saving = useCodesignStore.getState().addComment({
      kind: 'edit',
      selector: '#target',
      tag: 'button',
      outerHTML: '<button/>',
      rect: row.rect,
      text: 'Only here',
      sourcePath: 'screens/tablet.html',
    });
    setWorkspaceBackedDesign('design-b');
    pending.resolve([{ id: 'snapshot-a' }]);
    expect(await saving).toBeNull();
    expect(add).not.toHaveBeenCalled();
    expect(useCodesignStore.getState().currentSnapshotId).toBeNull();
  });

  it('carries the file-tab source through a deterministic directed edit without changing siblings', async () => {
    const original = '<button>Reserve sibling</button><button>Reserve selected</button>';
    const workspace = new Map([
      ['App.jsx', 'function App(){ return <h1>Main source</h1> }'],
      ['screens/mobile.html', original],
      ['screens/tablet.html', original],
    ]);
    const generate = vi.fn(async (payload: { prompt: string }) => {
      expect(payload.prompt).toContain('Source file: screens/tablet.html');
      expect(payload.prompt).toContain('&lt;button&gt;Reserve selected&lt;/button&gt;');
      const target = /Source file: ([^\n]+)/.exec(payload.prompt)?.[1];
      if (!target || !workspace.has(target)) throw new Error('Missing source target');
      const source = workspace.get(target) ?? '';
      const updated = source.replace(
        '<button>Reserve selected</button>',
        '<button>Confirm booking</button>',
      );
      workspace.set(target, updated);
      return { artifacts: [{ content: updated }], message: 'Deterministic edit applied.' };
    });
    vi.stubGlobal('window', {
      codesign: {
        generate,
        chat: mockChatApi(),
        comments: mockCommentsApi(),
        snapshots: mockSnapshotsApi(),
      },
      setTimeout,
    });
    setWorkspaceBackedDesign();
    useCodesignStore.setState({
      selectedElement: {
        sourcePath: 'screens/tablet.html',
        selector: '/button[2]',
        tag: 'button',
        outerHTML: '<button>Reserve selected</button>',
        rect: { top: 10, left: 20, width: 120, height: 40 },
      },
    });
    await useCodesignStore.getState().applyInlineComment('Rename to Confirm booking');
    expect(generate).toHaveBeenCalledOnce();
    expect(workspace.get('screens/tablet.html')).toBe(
      '<button>Reserve sibling</button><button>Confirm booking</button>',
    );
    expect(workspace.get('screens/mobile.html')).toBe(original);
    expect(workspace.get('App.jsx')).toContain('Main source');
    expect(useCodesignStore.getState().previewSource).toContain('Confirm booking');
  });

  it('saves a comment without starting generation', async () => {
    const row = commentRow({ id: 'saved-comment', text: 'Keep this note' });
    const generate = vi.fn();
    const comments = {
      ...mockCommentsApi(),
      add: vi.fn(async () => row),
    };

    vi.stubGlobal('window', {
      codesign: {
        generate,
        chat: mockChatApi(),
        comments,
        snapshots: {
          ...mockSnapshotsApi(),
          list: vi.fn(async () => [{ id: row.snapshotId }]),
        },
      },
    });

    setWorkspaceBackedDesign();

    const saved = await useCodesignStore.getState().submitComment({
      kind: 'edit',
      selector: row.selector,
      tag: row.tag,
      outerHTML: row.outerHTML,
      rect: row.rect,
      text: row.text,
      scope: 'element',
    });

    expect(saved).toMatchObject({ id: row.id, status: 'pending' });
    expect(generate).not.toHaveBeenCalled();
    expect(useCodesignStore.getState().comments).toEqual([row]);
    expect(useCodesignStore.getState().queuedCommentIds).toEqual([]);
  });

  it('updates the existing pending comment for the same snapshot and selector', async () => {
    const existing = commentRow({
      id: 'same-selector-comment',
      selector: '#hero',
      text: 'First saved note',
    });
    const updated = { ...existing, text: 'First saved note\nSecond note' };
    const add = vi.fn(async () => {
      throw new Error('should not create duplicate comment');
    });
    const update = vi.fn(async () => updated);

    vi.stubGlobal('window', {
      codesign: {
        chat: mockChatApi(),
        comments: {
          ...mockCommentsApi(),
          add,
          update,
        },
        snapshots: mockSnapshotsApi(),
      },
    });

    setWorkspaceBackedDesign();
    useCodesignStore.setState({
      comments: [existing],
      currentSnapshotId: existing.snapshotId,
    });

    const saved = await useCodesignStore.getState().submitComment({
      kind: 'edit',
      selector: existing.selector,
      tag: existing.tag,
      outerHTML: existing.outerHTML,
      rect: existing.rect,
      text: updated.text,
      scope: 'element',
    });

    expect(saved).toEqual(updated);
    expect(add).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith(DEFAULT_DESIGN.id, existing.id, { text: updated.text });
    expect(useCodesignStore.getState().comments).toEqual([updated]);
  });

  it('updates the existing pending comment for the same selector when the current snapshot is unavailable', async () => {
    const existing = commentRow({
      id: 'same-selector-no-current-snapshot',
      snapshotId: 'snapshot-stale',
      selector: '#hero',
      text: 'First saved note',
    });
    const updated = { ...existing, text: 'First saved note\nSecond note' };
    const add = vi.fn(async () => {
      throw new Error('should not create duplicate comment');
    });
    const update = vi.fn(async () => updated);

    vi.stubGlobal('window', {
      codesign: {
        chat: mockChatApi(),
        comments: {
          ...mockCommentsApi(),
          add,
          update,
        },
        snapshots: mockSnapshotsApi(),
      },
    });

    setWorkspaceBackedDesign();
    useCodesignStore.setState({
      comments: [existing],
      currentSnapshotId: null,
    });

    const saved = await useCodesignStore.getState().submitComment({
      kind: 'edit',
      selector: existing.selector,
      tag: existing.tag,
      outerHTML: existing.outerHTML,
      rect: existing.rect,
      text: updated.text,
      scope: 'element',
    });

    expect(saved).toEqual(updated);
    expect(add).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith(DEFAULT_DESIGN.id, existing.id, { text: updated.text });
    expect(useCodesignStore.getState().comments).toEqual([updated]);
  });

  it('closes the open bubble when its saved comment is deleted', async () => {
    const existing = commentRow({
      id: 'delete-active-comment',
      selector: '#hero',
      text: 'Delete me while open',
    });
    const remove = vi.fn(async () => {});

    vi.stubGlobal('window', {
      codesign: {
        chat: mockChatApi(),
        comments: {
          ...mockCommentsApi(),
          remove,
        },
        snapshots: mockSnapshotsApi(),
      },
    });

    setWorkspaceBackedDesign();
    useCodesignStore.setState({
      comments: [existing],
      selectedElement: {
        selector: existing.selector,
        tag: existing.tag,
        outerHTML: existing.outerHTML,
        rect: existing.rect,
      },
      commentBubble: {
        selector: existing.selector,
        tag: existing.tag,
        outerHTML: existing.outerHTML,
        rect: existing.rect,
        existingCommentId: existing.id,
        initialText: existing.text,
      },
    });

    await useCodesignStore.getState().removeComment(existing.id);

    expect(remove).toHaveBeenCalledWith(DEFAULT_DESIGN.id, existing.id);
    expect(useCodesignStore.getState().comments).toEqual([]);
    expect(useCodesignStore.getState().commentBubble).toBeNull();
    expect(useCodesignStore.getState().selectedElement).toBeNull();
  });

  it('sends only the requested pending comment when commentIds is provided', async () => {
    const generatePayloads: Array<Record<string, unknown>> = [];
    const generate = vi.fn((payload: Record<string, unknown>) => {
      generatePayloads.push(payload);
      return Promise.resolve({
        artifacts: [{ content: '<html>ok</html>' }],
        message: 'Applied.',
      });
    });
    const nextSnapshot = {
      schemaVersion: 1 as const,
      id: 'snapshot-next',
      designId: DEFAULT_DESIGN.id,
      parentId: null,
      type: 'edit' as const,
      prompt: null,
      artifactType: 'html' as const,
      artifactSource: '<html>ok</html>',
      createdAt: new Date().toISOString(),
      message: null,
    };
    const target = commentRow({
      id: 'comment-target',
      selector: '#target',
      outerHTML: '<section id="target">Target</section>',
      text: 'Make only this target warmer',
    });
    const other = commentRow({
      id: 'comment-other',
      selector: '#other',
      outerHTML: '<section id="other">Other</section>',
      text: 'Do not send this one yet',
    });
    const markApplied = vi.fn(async (_designId: string, ids: string[], snapshotId: string) => ({
      schemaVersion: 1,
      conflictedIds: [],
      applied: ids.map((id) => ({
        ...(id === target.id ? target : other),
        status: 'applied' as const,
        appliedInSnapshotId: snapshotId,
      })),
    }));

    vi.stubGlobal('window', {
      codesign: {
        generate,
        chat: mockChatApi(),
        comments: { ...mockCommentsApi(), markAppliedIfUnchanged: markApplied },
        snapshots: {
          ...mockSnapshotsApi(),
          list: vi.fn(async () => [nextSnapshot]),
        },
      },
    });

    setWorkspaceBackedDesign();
    useCodesignStore.setState({
      comments: [target, other],
      currentSnapshotId: 'snapshot-current',
    });

    await useCodesignStore.getState().sendPrompt({ prompt: '', commentIds: [target.id] });

    expect(generate).toHaveBeenCalledOnce();
    const generatedPrompt = String(generatePayloads[0]?.['prompt'] ?? '');
    expect(generatedPrompt).toContain(target.selector);
    expect(generatedPrompt).toContain(target.text);
    expect(generatedPrompt).not.toContain(other.selector);
    expect(generatedPrompt).not.toContain(other.text);
    expect(markApplied).toHaveBeenCalledWith(
      DEFAULT_DESIGN.id,
      [target.id],
      nextSnapshot.id,
      expect.any(Object),
    );
  });

  it('keeps Apply sending every queued pending comment', async () => {
    const generatePayloads: Array<Record<string, unknown>> = [];
    const generate = vi.fn((payload: Record<string, unknown>) => {
      generatePayloads.push(payload);
      return Promise.resolve({
        artifacts: [{ content: '<html>ok</html>' }],
        message: 'Applied.',
      });
    });
    const nextSnapshot = {
      schemaVersion: 1 as const,
      id: 'snapshot-all',
      designId: DEFAULT_DESIGN.id,
      parentId: null,
      type: 'edit' as const,
      prompt: null,
      artifactType: 'html' as const,
      artifactSource: '<html>ok</html>',
      createdAt: new Date().toISOString(),
      message: null,
    };
    const first = commentRow({ id: 'comment-a', selector: '#a', text: 'Edit A' });
    const second = commentRow({ id: 'comment-b', selector: '#b', text: 'Edit B' });
    const markApplied = vi.fn(async (_designId: string, ids: string[], snapshotId: string) => ({
      schemaVersion: 1,
      conflictedIds: [],
      applied: ids.map((id) => ({
        ...(id === first.id ? first : second),
        status: 'applied' as const,
        appliedInSnapshotId: snapshotId,
      })),
    }));

    vi.stubGlobal('window', {
      codesign: {
        generate,
        chat: mockChatApi(),
        comments: { ...mockCommentsApi(), markAppliedIfUnchanged: markApplied },
        snapshots: {
          ...mockSnapshotsApi(),
          list: vi.fn(async () => [nextSnapshot]),
        },
      },
    });

    setWorkspaceBackedDesign();
    useCodesignStore.setState({ comments: [first, second] });
    useCodesignStore.getState().queueCommentForPrompt(first.id);
    useCodesignStore.getState().queueCommentForPrompt(second.id);

    await useCodesignStore.getState().sendPrompt({ prompt: '' });

    const generatedPrompt = String(generatePayloads[0]?.['prompt'] ?? '');
    expect(generatedPrompt).toContain(first.text);
    expect(generatedPrompt).toContain(second.text);
    expect(markApplied).toHaveBeenCalledWith(
      DEFAULT_DESIGN.id,
      [first.id, second.id],
      nextSnapshot.id,
      expect.any(Object),
    );
    expect(useCodesignStore.getState().queuedCommentIds).toEqual([]);
  });

  it('does not send saved-only pending comments until they are queued for chat', async () => {
    const generatePayloads: Array<Record<string, unknown>> = [];
    const generate = vi.fn((payload: Record<string, unknown>) => {
      generatePayloads.push(payload);
      return Promise.resolve({
        artifacts: [{ content: '<html>ok</html>' }],
        message: 'Applied.',
      });
    });
    const queued = commentRow({ id: 'comment-queued', selector: '#queued', text: 'Send this' });
    const savedOnly = commentRow({
      id: 'comment-saved',
      selector: '#saved',
      text: 'Keep this in comments only',
    });

    vi.stubGlobal('window', {
      codesign: {
        generate,
        chat: mockChatApi(),
        comments: mockCommentsApi(),
        snapshots: mockSnapshotsApi(),
      },
    });

    setWorkspaceBackedDesign();
    useCodesignStore.setState({ comments: [queued, savedOnly] });
    useCodesignStore.getState().queueCommentForPrompt(queued.id);

    await useCodesignStore.getState().sendPrompt({ prompt: 'Apply my queued feedback' });

    const generatedPrompt = String(generatePayloads[0]?.['prompt'] ?? '');
    expect(generatedPrompt).toContain(queued.text);
    expect(generatedPrompt).not.toContain(savedOnly.text);
  });

  it('routes inline comment edits through the main generate path with scoped prompt context', async () => {
    const generatePayloads: Array<Record<string, unknown>> = [];
    const generate = vi.fn((payload: Record<string, unknown>) => {
      generatePayloads.push(payload);
      return Promise.resolve({
        artifacts: [{ content: '<html>ok</html>' }],
        message: 'Applied.',
      });
    });

    vi.stubGlobal('window', {
      codesign: {
        generate,
        chat: mockChatApi(),
        comments: mockCommentsApi(),
        snapshots: mockSnapshotsApi(),
      },
      setTimeout,
    });

    setWorkspaceBackedDesign();
    useCodesignStore.setState({
      previewSource:
        'function App(){ return <button id="cta">Buy</button>; }\nReactDOM.createRoot(document.getElementById("root")).render(<App/>);',
      selectedElement: {
        selector: '#cta',
        tag: 'button',
        outerHTML: '<button id="cta">Buy</button>',
        rect: { top: 0, left: 0, width: 120, height: 40 },
      },
    });

    await useCodesignStore.getState().applyInlineComment('make it bolder');

    expect(generate).toHaveBeenCalledOnce();
    const generatedPrompt = String(generatePayloads[0]?.['prompt'] ?? '');
    expect(generatedPrompt).toContain('Edit 1 target');
    expect(generatedPrompt).toContain('#cta');
    expect(generatedPrompt).toContain('make it bolder');
    expect(generatedPrompt).toContain('apply every edit below');
    expect(useCodesignStore.getState().selectedElement).toBeNull();
  });
});

describe('useCodesignStore generation cancellation', () => {
  beforeAll(async () => {
    await initI18n('en');
  });

  it('renames default designs immediately before model title generation settles', async () => {
    const designId = 'design-auto-title';
    let designRow = {
      ...DEFAULT_DESIGN,
      id: designId,
      name: 'Untitled design 1',
      workspacePath: '/tmp/open-codesign-auto-title',
    };
    const generateTask = deferred<{ artifacts: Array<{ content: string }>; message: string }>();
    const titleTask = deferred<string>();
    const generate = vi.fn(() => generateTask.promise);
    const generateTitle = vi.fn(() => titleTask.promise);
    const renameDesign = vi.fn(async (_id: string, name: string) => {
      designRow = { ...designRow, name };
      return designRow;
    });
    const listDesigns = vi.fn(async () => [designRow]);

    vi.stubGlobal('window', {
      codesign: {
        generate,
        generateTitle,
        chat: mockChatApi(),
        snapshots: {
          ...mockSnapshotsApi(),
          listDesigns,
          renameDesign,
        },
      },
      setTimeout,
    });

    useCodesignStore.setState({
      designs: [designRow],
      designsLoaded: true,
      currentDesignId: designId,
    });

    const run = useCodesignStore.getState().sendPrompt({
      prompt: '设计 Apple Watch 跑步教练屏幕',
    });

    await vi.waitFor(() =>
      expect(renameDesign).toHaveBeenCalledWith(designId, '设计 Apple Watch 跑步教练屏幕', {
        renameWorkspace: false,
      }),
    );
    expect(generateTitle).toHaveBeenCalledOnce();

    titleTask.resolve('Apple Watch 跑步教练');
    await vi.waitFor(() =>
      expect(renameDesign).toHaveBeenCalledWith(designId, 'Apple Watch 跑步教练', {
        renameWorkspace: false,
      }),
    );

    generateTask.resolve({ artifacts: [{ content: '<html></html>' }], message: 'Done.' });
    await run;
  });

  it('ignores stale completions from a cancelled generation after a resubmit', async () => {
    const pendingById = new Map<
      string,
      ReturnType<typeof deferred<{ artifacts: Array<{ content: string }>; message: string }>>
    >();
    const cancelGeneration = vi.fn(() => Promise.resolve());
    const generate = vi.fn((payload: { generationId?: string }) => {
      if (!payload.generationId) throw new Error('missing generationId');
      const task = deferred<{ artifacts: Array<{ content: string }>; message: string }>();
      pendingById.set(payload.generationId, task);
      return task.promise;
    });

    vi.stubGlobal('window', {
      codesign: {
        generate,
        cancelGeneration,
        chat: mockChatApi(),
        snapshots: mockSnapshotsApi(),
      },
      setTimeout,
    });

    setWorkspaceBackedDesign();
    const firstRun = useCodesignStore.getState().sendPrompt({ prompt: 'first prompt' });
    const firstId = useCodesignStore.getState().activeGenerationId;
    if (!firstId) throw new Error('expected first generation id');
    await vi.waitFor(() => expect(pendingById.has(firstId)).toBe(true));

    useCodesignStore.getState().cancelGeneration();

    // Drain microtasks so the cancel IPC promise resolves and clears state
    await Promise.resolve();

    const secondRun = useCodesignStore.getState().sendPrompt({ prompt: 'second prompt' });
    const secondId = useCodesignStore.getState().activeGenerationId;
    if (!secondId) throw new Error('expected second generation id');
    expect(secondId).not.toBe(firstId);
    await vi.waitFor(() => expect(pendingById.has(secondId)).toBe(true));

    pendingById.get(firstId)?.resolve({
      artifacts: [{ content: '<html>old</html>' }],
      message: 'Old result',
    });
    await firstRun;

    expect(useCodesignStore.getState().activeGenerationId).toBe(secondId);
    expect(useCodesignStore.getState().isGenerating).toBe(true);
    expect(useCodesignStore.getState().previewSource).toBeNull();

    pendingById.get(secondId)?.resolve({
      artifacts: [{ content: '<html>fresh</html>' }],
      message: 'Fresh result',
    });
    await secondRun;

    expect(cancelGeneration).toHaveBeenCalledWith(firstId);
    expect(useCodesignStore.getState().previewSource).toBe('<html>fresh</html>');
    expect(useCodesignStore.getState().isGenerating).toBe(false);
  });

  it('does not resurrect a stopped generation from late stream status events', async () => {
    const cancelGeneration = vi.fn(() => Promise.resolve());

    vi.stubGlobal('window', {
      codesign: {
        cancelGeneration,
        chat: mockChatApi(),
        snapshots: mockSnapshotsApi(),
      },
      setTimeout,
    });

    useCodesignStore.setState({
      currentDesignId: DEFAULT_DESIGN.id,
      generationByDesign: {
        [DEFAULT_DESIGN.id]: { generationId: 'gen-stop-me', stage: 'streaming' },
      },
      isGenerating: true,
      activeGenerationId: 'gen-stop-me',
      generatingDesignId: DEFAULT_DESIGN.id,
      generationStage: 'streaming',
    });

    useCodesignStore.getState().cancelGeneration();

    expect(useCodesignStore.getState().isGenerating).toBe(false);
    expect(useCodesignStore.getState().activeGenerationId).toBeNull();

    useCodesignStore
      .getState()
      .markGenerationRunning(DEFAULT_DESIGN.id, 'gen-stop-me', 'streaming');

    expect(useCodesignStore.getState().generationByDesign).toEqual({});
    expect(useCodesignStore.getState().isGenerating).toBe(false);
    expect(cancelGeneration).toHaveBeenCalledWith('gen-stop-me');
  });

  it('refreshes main-process generation status before accepting a resubmit for the same design', async () => {
    const generate = vi.fn(async () => ({
      artifacts: [{ content: '<html></html>' }],
      message: 'ok',
    }));
    const generationStatus = vi.fn(async () => ({
      schemaVersion: 1 as const,
      running: [
        { designId: DEFAULT_DESIGN.id, generationId: 'gen-main-still-running', startedAt: 42 },
      ],
    }));

    vi.stubGlobal('window', {
      codesign: {
        generate,
        generationStatus,
        chat: mockChatApi(),
        snapshots: mockSnapshotsApi(),
      },
      setTimeout,
    });

    setWorkspaceBackedDesign();

    await useCodesignStore.getState().sendPrompt({ prompt: 'continue this design' });

    expect(generationStatus).toHaveBeenCalledOnce();
    expect(generate).not.toHaveBeenCalled();
    expect(useCodesignStore.getState().generationByDesign[DEFAULT_DESIGN.id]).toEqual({
      generationId: 'gen-main-still-running',
      startedAt: 42,
      stage: 'thinking',
    });
  });

  it('sets errorMessage and pushes a toast when window.codesign is missing during cancel', () => {
    vi.stubGlobal('window', { setTimeout });

    useCodesignStore.setState({
      currentDesignId: DEFAULT_DESIGN.id,
      generationByDesign: {
        [DEFAULT_DESIGN.id]: { generationId: 'gen-123', stage: 'streaming' },
      },
      isGenerating: true,
      activeGenerationId: 'gen-123',
      generatingDesignId: DEFAULT_DESIGN.id,
    });

    useCodesignStore.getState().cancelGeneration();

    const state = useCodesignStore.getState();
    expect(state.errorMessage).toBeTruthy();
    expect(state.lastError).toBe(state.errorMessage);
    expect(state.toasts.at(-1)).toMatchObject({
      variant: 'error',
    });
  });

  it('surfaces current-generation failures even when the message contains abort wording', async () => {
    const pendingById = new Map<
      string,
      ReturnType<typeof deferred<{ artifacts: Array<{ content: string }>; message: string }>>
    >();
    const generate = vi.fn((payload: { generationId?: string }) => {
      if (!payload.generationId) throw new Error('missing generationId');
      const task = deferred<{ artifacts: Array<{ content: string }>; message: string }>();
      pendingById.set(payload.generationId, task);
      return task.promise;
    });

    vi.stubGlobal('window', {
      codesign: {
        generate,
        cancelGeneration: vi.fn(() => Promise.resolve()),
        chat: mockChatApi(),
      },
      setTimeout,
    });

    setWorkspaceBackedDesign();
    const run = useCodesignStore.getState().sendPrompt({ prompt: 'first prompt' });
    const generationId = useCodesignStore.getState().activeGenerationId;
    if (!generationId) throw new Error('expected generation id');

    await vi.waitFor(() => expect(pendingById.has(generationId)).toBe(true));

    pendingById.get(generationId)?.reject(new Error('Upstream proxy aborted the response'));
    await run;

    const state = useCodesignStore.getState();
    expect(state.isGenerating).toBe(false);
    expect(state.activeGenerationId).toBeNull();
    expect(state.errorMessage).toBe('Upstream proxy aborted the response');
    expect(state.lastError).toBe('Upstream proxy aborted the response');
    expect(state.toasts.at(-1)).toMatchObject({
      variant: 'error',
    });
    expect(state.toasts.at(-1)?.description).toContain('Upstream proxy aborted the response');
  });
});

describe('useCodesignStore view navigation', () => {
  it('starts on hub view', () => {
    expect(useCodesignStore.getState().view).toBe('hub');
  });

  it('setView("settings") switches to settings', () => {
    useCodesignStore.getState().setView('settings');
    expect(useCodesignStore.getState().view).toBe('settings');
  });

  it('setView("workspace") switches back from settings', () => {
    useCodesignStore.getState().setView('settings');
    useCodesignStore.getState().setView('workspace');
    expect(useCodesignStore.getState().view).toBe('workspace');
  });

  it('leaves comment mode and closes comment UI when navigating away from workspace', () => {
    const selection: SelectedElement = {
      selector: '#hero',
      tag: 'section',
      outerHTML: '<section id="hero">Hero</section>',
      rect: { top: 0, left: 0, width: 10, height: 10 },
    };
    useCodesignStore.setState({
      view: 'workspace',
      interactionMode: 'comment',
      selectedElement: selection,
      commentBubble: selection,
    });

    useCodesignStore.getState().setView('hub');

    expect(useCodesignStore.getState()).toMatchObject({
      view: 'hub',
      interactionMode: 'default',
      selectedElement: null,
      commentBubble: null,
    });
  });

  it('leaves comment mode when opening settings directly', () => {
    useCodesignStore.setState({
      view: 'workspace',
      interactionMode: 'comment',
      commentBubble: {
        selector: '#hero',
        tag: 'section',
        outerHTML: '<section id="hero">Hero</section>',
        rect: { top: 0, left: 0, width: 10, height: 10 },
      },
    });

    useCodesignStore.getState().openSettingsTab('diagnostics');

    expect(useCodesignStore.getState()).toMatchObject({
      view: 'settings',
      settingsTab: 'diagnostics',
      interactionMode: 'default',
      commentBubble: null,
    });
  });
});

describe('useCodesignStore token usage tracking', () => {
  beforeAll(async () => {
    await initI18n('en');
  });

  it('attaches usage to the appended chat row and bumps usageRefreshVersion when generate resolves', async () => {
    const generate = vi.fn(() =>
      Promise.resolve({
        artifacts: [{ content: '<html>ok</html>' }],
        message: 'Done.',
        inputTokens: 1200,
        outputTokens: 800,
        costUsd: 0.0125,
      }),
    );
    const chat = mockChatApi();

    vi.stubGlobal('window', {
      codesign: { generate, chat, snapshots: mockSnapshotsApi() },
      setTimeout,
    });

    setWorkspaceBackedDesign();
    useCodesignStore.setState({ usageRefreshVersion: 0 });

    await useCodesignStore.getState().sendPrompt({ prompt: 'design landing' });

    const state = useCodesignStore.getState();
    expect(state.usageRefreshVersion).toBe(1);
    const artifactCall = chat.append.mock.calls.find(
      (args) => (args[0] as { kind?: string }).kind === 'artifact_delivered',
    );
    expect(
      (artifactCall?.[0] as { payload?: Record<string, unknown> })?.payload?.['usage'],
    ).toEqual({
      inputTokens: 1200,
      outputTokens: 800,
      costUsd: 0.0125,
    });
  });

  it('treats missing usage fields as zero without crashing or attaching zero usage', async () => {
    const generate = vi.fn(() =>
      Promise.resolve({
        artifacts: [{ content: '<html>ok</html>' }],
        message: 'Done.',
      }),
    );
    const chat = mockChatApi();

    vi.stubGlobal('window', {
      codesign: { generate, chat, snapshots: mockSnapshotsApi() },
      setTimeout,
    });

    setWorkspaceBackedDesign();
    useCodesignStore.setState({ usageRefreshVersion: 0 });
    await useCodesignStore.getState().sendPrompt({ prompt: 'fallback' });

    const state = useCodesignStore.getState();
    expect(state.usageRefreshVersion).toBe(1);
    const artifactCall = chat.append.mock.calls.find(
      (args) => (args[0] as { kind?: string }).kind === 'artifact_delivered',
    );
    expect(
      (artifactCall?.[0] as { payload?: Record<string, unknown> })?.payload?.['usage'],
    ).toBeUndefined();
  });
});

describe('coerceUsageSnapshot', () => {
  it('rejects NaN inputs and reports the field', () => {
    const { usage, rejected } = coerceUsageSnapshot({
      inputTokens: Number.NaN,
      outputTokens: 200,
      costUsd: 0.01,
    });
    expect(usage.inputTokens).toBe(0);
    expect(usage.outputTokens).toBe(200);
    expect(usage.costUsd).toBe(0.01);
    expect(rejected).toEqual(['inputTokens']);
  });

  it('rejects Infinity inputs and reports the field', () => {
    const { usage, rejected } = coerceUsageSnapshot({
      inputTokens: 100,
      outputTokens: Number.POSITIVE_INFINITY,
      costUsd: Number.NEGATIVE_INFINITY,
    });
    expect(usage.outputTokens).toBe(0);
    expect(usage.costUsd).toBe(0);
    expect(rejected).toEqual(['outputTokens', 'costUsd']);
  });

  it('accepts finite zero without rejecting', () => {
    const { usage, rejected } = coerceUsageSnapshot({
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
    });
    expect(usage).toEqual({ inputTokens: 0, outputTokens: 0, costUsd: 0 });
    expect(rejected).toEqual([]);
  });
});

// Simulate the escape handler logic from App.tsx: in settings view, ESC goes
// back to previousView; in workspace, ESC is no longer a view-jump (only
// closes local overlays, none of which are exercised here).
function pressEscape(view: ReturnType<typeof useCodesignStore.getState>['view']): void {
  const store = useCodesignStore.getState();
  if (view === 'settings') {
    const prev = store.previousView;
    store.setView(prev === 'settings' ? 'hub' : prev);
  }
}

describe('ESC key: settings view returns to previousView', () => {
  it('ESC from settings (entered from workspace) returns to workspace', () => {
    useCodesignStore.setState({ view: 'workspace', previousView: 'hub' });
    useCodesignStore.getState().setView('settings');
    pressEscape('settings');

    expect(useCodesignStore.getState().view).toBe('workspace');
  });

  it('ESC from settings (entered from hub) returns to hub', () => {
    useCodesignStore.setState({ view: 'hub', previousView: 'hub' });
    useCodesignStore.getState().setView('settings');
    pressEscape('settings');

    expect(useCodesignStore.getState().view).toBe('hub');
  });

  it('ESC is a no-op when view is workspace', () => {
    useCodesignStore.setState({ view: 'workspace', previousView: 'hub' });
    pressEscape('workspace');

    expect(useCodesignStore.getState().view).toBe('workspace');
  });
});

describe('useCodesignStore active provider routing', () => {
  beforeAll(async () => {
    await initI18n('en');
  });

  it('sendPrompt uses the active provider from config after setActiveProvider updates config', async () => {
    const generate = vi.fn(() =>
      Promise.resolve({ artifacts: [{ content: '<html></html>' }], message: 'Done.' }),
    );

    vi.stubGlobal('window', {
      codesign: { generate, chat: mockChatApi(), snapshots: mockSnapshotsApi() },
      setTimeout,
    });
    setWorkspaceBackedDesign();

    const openaiConfig: OnboardingState = {
      hasKey: true,
      provider: 'openai',
      modelPrimary: 'gpt-4o',
      baseUrl: null,
    };

    // Simulate setActiveProvider result updating the store config.
    useCodesignStore.getState().completeOnboarding(openaiConfig);

    await useCodesignStore.getState().sendPrompt({ prompt: 'make a button' });

    expect(generate).toHaveBeenCalledOnce();
    const call = generate.mock.calls[0] as unknown as [
      { model: { provider: string; modelId: string } },
    ];
    const payload = call[0];
    expect(payload.model.provider).toBe('openai');
    expect(payload.model.modelId).toBe('gpt-4o');
  });
});

describe('useCodesignStore previewViewport', () => {
  it('defaults to desktop', () => {
    expect(useCodesignStore.getState().previewViewport).toBe('desktop');
  });

  it('switches to tablet via setPreviewViewport', () => {
    useCodesignStore.getState().setPreviewViewport('tablet');
    expect(useCodesignStore.getState().previewViewport).toBe('tablet');
  });

  it('switches to mobile via setPreviewViewport', () => {
    useCodesignStore.getState().setPreviewViewport('mobile');
    expect(useCodesignStore.getState().previewViewport).toBe('mobile');
  });

  it('switches back to desktop via setPreviewViewport', () => {
    useCodesignStore.getState().setPreviewViewport('mobile');
    useCodesignStore.getState().setPreviewViewport('desktop');
    expect(useCodesignStore.getState().previewViewport).toBe('desktop');
  });
});

// ---------------------------------------------------------------------------
// Design management
// ---------------------------------------------------------------------------

describe('useCodesignStore design management', () => {
  beforeAll(async () => {
    await initI18n('en');
  });

  it('isolates preview + currentDesignId per design when switchDesign is called', async () => {
    const designs = [
      {
        schemaVersion: 1 as const,
        id: 'design-a',
        name: 'A',
        createdAt: '2024-01-01T00:00:00.000Z',
        updatedAt: '2024-01-01T00:00:00.000Z',
        thumbnailText: null,
        deletedAt: null,
      },
      {
        schemaVersion: 1 as const,
        id: 'design-b',
        name: 'B',
        createdAt: '2024-01-02T00:00:00.000Z',
        updatedAt: '2024-01-02T00:00:00.000Z',
        thumbnailText: null,
        deletedAt: null,
      },
    ];

    vi.stubGlobal('window', {
      codesign: {
        chat: mockChatApi(),
        comments: mockCommentsApi(),
        snapshots: {
          listDesigns: vi.fn(() => Promise.resolve(designs)),
          list: vi.fn(() => Promise.resolve([])),
        },
      },
      setTimeout,
    });

    useCodesignStore.setState({ currentDesignId: 'design-a' });
    await useCodesignStore.getState().switchDesign('design-b');

    expect(useCodesignStore.getState().currentDesignId).toBe('design-b');

    await useCodesignStore.getState().switchDesign('design-a');
    expect(useCodesignStore.getState().currentDesignId).toBe('design-a');
  });

  it('hydrates switchDesign preview directly from workspace files when no snapshot exists', async () => {
    const design = {
      schemaVersion: 1 as const,
      id: 'workspace-only',
      name: 'Workspace only',
      createdAt: '2024-01-01T00:00:00.000Z',
      updatedAt: '2024-01-02T00:00:00.000Z',
      thumbnailText: null,
      deletedAt: null,
      workspacePath: '/tmp/workspace-only',
    };
    const source =
      'function App(){ return <main id="workspace-only">Hi</main>; }\nReactDOM.createRoot(document.getElementById("root")).render(<App/>);';
    const read = vi.fn(async (_designId: string, path: string) => {
      if (path !== 'App.jsx') throw new Error(`missing ${path}`);
      return { path, content: source };
    });

    vi.stubGlobal('window', {
      codesign: {
        files: { read },
        chat: mockChatApi(),
        comments: mockCommentsApi(),
        snapshots: {
          listDesigns: vi.fn(() => Promise.resolve([design])),
          list: vi.fn(() => Promise.resolve([])),
        },
      },
      setTimeout,
    });

    await useCodesignStore.getState().switchDesign(design.id);

    expect(useCodesignStore.getState().currentDesignId).toBe(design.id);
    await vi.waitFor(() => {
      expect(useCodesignStore.getState().previewSource).toBe(source);
    });
    expect(useCodesignStore.getState().previewSourceByDesign[design.id]).toBe(source);
    expect(useCodesignStore.getState().canvasTabs).toEqual([
      expect.objectContaining({ kind: 'files' }),
      { kind: 'file', path: 'App.jsx' },
    ]);
  });

  it('resumes system editors from the current workspace rather than an old JSX snapshot', async () => {
    const design = { ...DEFAULT_DESIGN, id: 'system-editor', designSystemId: 'my-system' };
    const latest = 'function App(){return <main>New tokens</main>;}';
    const stale = 'function App(){return <main>Old tokens</main>;}';
    vi.stubGlobal('window', {
      codesign: {
        files: { read: vi.fn(async (_id: string, path: string) => ({ path, content: latest })) },
        chat: mockChatApi(),
        comments: mockCommentsApi(),
        snapshots: {
          ...mockSnapshotsApi(),
          list: vi.fn(async () => [{ id: 'old', artifactSource: stale }]),
          listDesigns: vi.fn(async () => [design]),
        },
      },
      setTimeout,
    });
    useCodesignStore.setState({ designs: [design], currentDesignId: null });
    await useCodesignStore.getState().switchDesign(design.id);
    await vi.waitFor(() => expect(useCodesignStore.getState().previewSource).toBe(latest));
  });

  it('selects a cold generating design before preview hydration resolves', async () => {
    const designA = { ...DEFAULT_DESIGN, id: 'design-a', workspacePath: '/tmp/design-a' };
    const designB = { ...DEFAULT_DESIGN, id: 'design-b', workspacePath: '/tmp/design-b' };
    const snapshotList = deferred<never[]>();
    const appSource = deferred<{ path: string; content: string }>();
    const source =
      'function App(){ return <main id="design-b">Working</main>; }\nReactDOM.createRoot(document.getElementById("root")).render(<App/>);';
    const read = vi.fn((_designId: string, path: string) => {
      if (path === 'App.jsx') return appSource.promise;
      return Promise.reject(new Error(`missing ${path}`));
    });

    vi.stubGlobal('window', {
      codesign: {
        files: { read },
        chat: mockChatApi(),
        comments: mockCommentsApi(),
        snapshots: {
          list: vi.fn((id: string) =>
            id === 'design-b' ? snapshotList.promise : Promise.resolve([]),
          ),
        },
      },
      setTimeout,
    });

    useCodesignStore.setState({
      designs: [designA, designB],
      currentDesignId: 'design-a',
      previewSource: '<html><body>A</body></html>',
      previewSourceByDesign: { 'design-a': '<html><body>A</body></html>' },
      recentDesignIds: ['design-a'],
      designsViewOpen: true,
      generationByDesign: {
        'design-b': { generationId: 'gen-design-b', stage: 'streaming' },
      },
    });

    const switchPromise = useCodesignStore.getState().switchDesign('design-b');

    expect(useCodesignStore.getState().currentDesignId).toBe('design-b');
    expect(useCodesignStore.getState().previewSource).toBeNull();
    expect(useCodesignStore.getState().designsViewOpen).toBe(false);
    expect(useCodesignStore.getState().isGenerating).toBe(true);
    expect(useCodesignStore.getState().activeGenerationId).toBe('gen-design-b');

    snapshotList.resolve([]);
    await vi.waitFor(() => expect(read).toHaveBeenCalledWith('design-b', 'App.jsx'));
    appSource.resolve({ path: 'App.jsx', content: source });
    await switchPromise;

    await vi.waitFor(() => {
      expect(useCodesignStore.getState().previewSource).toBe(source);
    });
    expect(useCodesignStore.getState().previewSourceByDesign['design-b']).toBe(source);
    expect(useCodesignStore.getState().canvasTabs).toEqual([
      expect.objectContaining({ kind: 'files' }),
      { kind: 'file', path: 'App.jsx' },
    ]);
  });

  it('createNewDesign resets messages + preview and stores the new id as current', async () => {
    const created = {
      schemaVersion: 1 as const,
      id: 'fresh',
      name: 'Untitled design 1',
      createdAt: '2024-01-01T00:00:00.000Z',
      updatedAt: '2024-01-01T00:00:00.000Z',
      thumbnailText: null,
      deletedAt: null,
      workspacePath: '/tmp/fresh',
    };

    vi.stubGlobal('window', {
      codesign: {
        chat: mockChatApi(),
        comments: mockCommentsApi(),
        snapshots: {
          createDesign: vi.fn(() => Promise.resolve(created)),
          listDesigns: vi.fn(() => Promise.resolve([created])),
          list: vi.fn(() => Promise.resolve([])),
        },
      },
      setTimeout,
    });

    useCodesignStore.setState({
      previewSource: '<html>old</html>',
      currentDesignId: 'old-id',
    });

    const result = await useCodesignStore.getState().createNewDesign();
    expect(result?.id).toBe('fresh');
    const state = useCodesignStore.getState();
    expect(state.currentDesignId).toBe('fresh');
    expect(state.previewSource).toBeNull();
  });

  it('passes the selected workspace path into createDesign instead of rebinding afterward', async () => {
    const created = {
      schemaVersion: 1 as const,
      id: 'fresh',
      name: 'Untitled design 1',
      createdAt: '2024-01-01T00:00:00.000Z',
      updatedAt: '2024-01-01T00:00:00.000Z',
      thumbnailText: null,
      deletedAt: null,
      workspacePath: '/tmp/chosen',
    };
    const createDesign = vi.fn(() => Promise.resolve(created));
    const updateWorkspace = vi.fn();

    vi.stubGlobal('window', {
      codesign: {
        chat: mockChatApi(),
        comments: mockCommentsApi(),
        snapshots: {
          createDesign,
          updateWorkspace,
          listDesigns: vi.fn(() => Promise.resolve([created])),
          list: vi.fn(() => Promise.resolve([])),
        },
      },
      setTimeout,
    });

    await useCodesignStore.getState().createNewDesign('/tmp/chosen');

    expect(createDesign).toHaveBeenCalledWith('Untitled design 1', '/tmp/chosen');
    expect(updateWorkspace).not.toHaveBeenCalled();
  });

  it('imports picked files into the workspace and attaches imported paths to the prompt', async () => {
    const imported = [
      {
        path: 'references/brief.md',
        absolutePath: '/workspace/references/brief.md',
        name: 'brief.md',
        size: 42,
        mediaType: 'text/markdown',
        kind: 'reference' as const,
        source: 'composer' as const,
      },
    ];
    const importToWorkspace = vi.fn(async () => imported);
    vi.stubGlobal('window', {
      codesign: {
        pickInputFiles: vi.fn(async () => [
          { path: '/external/brief.md', name: 'brief.md', size: 42 },
        ]),
        files: { importToWorkspace },
      },
      setTimeout,
    });
    setWorkspaceBackedDesign();

    await useCodesignStore.getState().pickInputFiles();

    expect(importToWorkspace).toHaveBeenCalledWith({
      designId: DEFAULT_DESIGN.id,
      source: 'composer',
      files: [{ path: '/external/brief.md', name: 'brief.md', size: 42 }],
      timestamp: expect.any(String),
    });
    expect(useCodesignStore.getState().inputFiles).toEqual([
      { path: 'references/brief.md', name: 'brief.md', size: 42 },
    ]);
  });

  it('can import workspace files without attaching them to the current prompt', async () => {
    const imported = [
      {
        path: 'assets/logo.png',
        absolutePath: '/workspace/assets/logo.png',
        name: 'logo.png',
        size: 4,
        mediaType: 'image/png',
        kind: 'asset' as const,
        source: 'workspace' as const,
      },
    ];
    const importToWorkspace = vi.fn(async () => imported);
    vi.stubGlobal('window', {
      codesign: {
        files: { importToWorkspace },
      },
      setTimeout,
    });
    setWorkspaceBackedDesign();

    const result = await useCodesignStore.getState().importFilesToWorkspace({
      source: 'workspace',
      files: [{ path: '/external/logo.png', name: 'logo.png', size: 4 }],
      attach: false,
    });

    expect(result).toEqual(imported);
    expect(useCodesignStore.getState().inputFiles).toEqual([]);
  });

  it('allows switchDesign while another design is generating (generation stays bound to its origin)', async () => {
    vi.stubGlobal('window', {
      codesign: {
        chat: mockChatApi(),
        comments: mockCommentsApi(),
        snapshots: {
          list: vi.fn(() => Promise.resolve([])),
        },
      },
      setTimeout,
    });

    useCodesignStore.setState({
      currentDesignId: 'design-a',
      generationByDesign: {
        'design-a': { generationId: 'gen-design-a', stage: 'streaming' },
      },
      isGenerating: true,
      generatingDesignId: 'design-a',
    });

    await useCodesignStore.getState().switchDesign('design-b');

    const state = useCodesignStore.getState();
    expect(state.currentDesignId).toBe('design-b');
    expect(state.generationByDesign['design-a']).toBeDefined();
    expect(state.isGenerating).toBe(false);
    expect(state.generatingDesignId).toBeNull();
  });

  it('allows creating a new design while another design is generating', async () => {
    const created = {
      ...DEFAULT_DESIGN,
      id: 'design-b',
      name: 'Untitled design 2',
      workspacePath: '/tmp/design-b',
    };
    const createDesign = vi.fn(() => Promise.resolve(created));
    vi.stubGlobal('window', {
      codesign: {
        chat: mockChatApi(),
        comments: mockCommentsApi(),
        snapshots: {
          createDesign,
          listDesigns: vi.fn(() => Promise.resolve([DEFAULT_DESIGN, created])),
          list: vi.fn(() => Promise.resolve([])),
        },
      },
      setTimeout,
    });

    useCodesignStore.setState({
      designs: [DEFAULT_DESIGN],
      currentDesignId: DEFAULT_DESIGN.id,
      generationByDesign: {
        [DEFAULT_DESIGN.id]: { generationId: 'gen-design-a', stage: 'streaming' },
      },
      isGenerating: true,
      generatingDesignId: DEFAULT_DESIGN.id,
    });

    const result = await useCodesignStore.getState().createNewDesign();

    expect(result?.id).toBe('design-b');
    expect(createDesign).toHaveBeenCalledWith('Untitled design 1', undefined);
    expect(useCodesignStore.getState().currentDesignId).toBe('design-b');
    expect(useCodesignStore.getState().generationByDesign[DEFAULT_DESIGN.id]).toBeDefined();
  });

  it('allows a second design to start generating while the first design is still running', async () => {
    const designA = { ...DEFAULT_DESIGN, id: 'design-a', workspacePath: '/tmp/design-a' };
    const designB = { ...DEFAULT_DESIGN, id: 'design-b', workspacePath: '/tmp/design-b' };
    const pendingById = new Map<
      string,
      ReturnType<typeof deferred<{ artifacts: Array<{ content: string }>; message: string }>>
    >();
    const generate = vi.fn((payload: { generationId?: string; designId?: string }) => {
      if (!payload.generationId) throw new Error('missing generationId');
      const task = deferred<{ artifacts: Array<{ content: string }>; message: string }>();
      pendingById.set(payload.generationId, task);
      return task.promise;
    });

    vi.stubGlobal('window', {
      codesign: {
        generate,
        chat: mockChatApi(),
        comments: mockCommentsApi(),
        snapshots: {
          ...mockSnapshotsApi(),
          list: vi.fn(() => Promise.resolve([])),
        },
      },
      setTimeout,
    });

    useCodesignStore.setState({
      designs: [designA, designB],
      currentDesignId: 'design-a',
    });

    const firstRun = useCodesignStore.getState().sendPrompt({ prompt: 'first prompt' });
    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
    const firstPayload = generate.mock.calls[0]?.[0] as { generationId: string; designId: string };

    await useCodesignStore.getState().switchDesign('design-b');
    expect(useCodesignStore.getState().isGenerating).toBe(false);

    const secondRun = useCodesignStore.getState().sendPrompt({ prompt: 'second prompt' });
    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(2));
    const secondPayload = generate.mock.calls[1]?.[0] as {
      generationId: string;
      designId: string;
    };

    expect(firstPayload.designId).toBe('design-a');
    expect(secondPayload.designId).toBe('design-b');
    expect(Object.keys(useCodesignStore.getState().generationByDesign).sort()).toEqual([
      'design-a',
      'design-b',
    ]);

    pendingById.get(secondPayload.generationId)?.resolve({
      artifacts: [{ content: '<html>second</html>' }],
      message: 'Second done',
    });
    await secondRun;
    expect(useCodesignStore.getState().currentDesignId).toBe('design-b');
    expect(useCodesignStore.getState().previewSource).toBe('<html>second</html>');
    expect(useCodesignStore.getState().generationStage).toBe('done');

    pendingById.get(firstPayload.generationId)?.resolve({
      artifacts: [{ content: '<html>first</html>' }],
      message: 'First done',
    });
    await firstRun;

    expect(useCodesignStore.getState().currentDesignId).toBe('design-b');
    expect(useCodesignStore.getState().previewSource).toBe('<html>second</html>');
    expect(useCodesignStore.getState().generationStage).toBe('done');
    expect(useCodesignStore.getState().previewSourceByDesign['design-a']).toBe(
      '<html>first</html>',
    );
    expect(useCodesignStore.getState().generationByDesign).toEqual({});
  });

  it('scopes auto-rename, previousSource, and input clearing to the originating design when switching during history load', async () => {
    const designA = {
      schemaVersion: 1 as const,
      id: 'design-a',
      name: 'Untitled design 1',
      workspacePath: '/tmp/workspaces/design-a',
      workspaceMode: 'blank-canvas' as const,
      previewMode: 'managed-file' as const,
      previewUrl: null,
      thumbnailText: null,
      deletedAt: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const designB = {
      schemaVersion: 1 as const,
      id: 'design-b',
      name: 'Untitled design 2',
      workspacePath: '/tmp/workspaces/design-b',
      workspaceMode: 'blank-canvas' as const,
      previewMode: 'managed-file' as const,
      previewUrl: null,
      thumbnailText: null,
      deletedAt: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    const historyDeferred = deferred<unknown[]>();
    const renameDesign = vi.fn(async (_id: string, _name: string, _opts?: unknown) => designA);
    const generate = vi.fn(async (_payload: { designId?: string; previousSource?: string }) => ({
      artifacts: [{ content: '<html>generated-a</html>' }],
      message: 'Done A',
    }));

    vi.stubGlobal('window', {
      codesign: {
        generate,
        chat: {
          ...mockChatApi(),
          list: vi.fn((designId: string) =>
            designId === 'design-a' ? historyDeferred.promise : Promise.resolve([]),
          ),
        },
        comments: mockCommentsApi(),
        snapshots: {
          ...mockSnapshotsApi(),
          list: vi.fn(() => Promise.resolve([])),
          listDesigns: vi.fn(() => Promise.resolve([designA, designB])),
          renameDesign,
        },
      },
      setTimeout,
    });

    useCodesignStore.setState({
      designs: [designA, designB],
      currentDesignId: 'design-a',
      previewSource: null,
      previewSourceByDesign: { 'design-b': '<html>design-b-source</html>' },
      inputFiles: [{ name: 'ref.png', path: 'ref.png', size: 100 }],
    });

    const runA = useCodesignStore.getState().sendPrompt({ prompt: 'Create launch poster' });
    await Promise.resolve();

    // Switch to cached design B while design A is still awaiting chat history.
    await useCodesignStore.getState().switchDesign('design-b');
    useCodesignStore.setState({
      inputFiles: [{ name: 'b-file.png', path: 'b-file.png', size: 200 }],
    });

    historyDeferred.resolve([]);
    await runA;

    expect(renameDesign).toHaveBeenCalled();
    for (const call of renameDesign.mock.calls) {
      expect(call[0]).toBe('design-a');
    }
    expect(generate).toHaveBeenCalledTimes(1);
    const payload = generate.mock.calls[0]?.[0];
    expect(payload?.designId).toBe('design-a');
    expect(payload?.previousSource).toBeUndefined();
    // Design B's composer files must not be cleared by design A's prompt completion.
    expect(useCodesignStore.getState().inputFiles).toEqual([
      { name: 'b-file.png', path: 'b-file.png', size: 200 },
    ]);
  });

  it('blocks generation when another session is already running for the same workspace', async () => {
    const designA = { ...DEFAULT_DESIGN, id: 'design-a', workspacePath: '/tmp/shared' };
    const designB = { ...DEFAULT_DESIGN, id: 'design-b', workspacePath: '/tmp/shared/' };
    const generate = vi.fn(async () => ({
      artifacts: [{ content: '<html>blocked</html>' }],
      message: 'should not run',
    }));

    vi.stubGlobal('window', {
      codesign: {
        generate,
        chat: mockChatApi(),
        comments: mockCommentsApi(),
        snapshots: mockSnapshotsApi(),
      },
      setTimeout,
    });

    useCodesignStore.setState({
      designs: [designA, designB],
      currentDesignId: 'design-b',
      generationByDesign: {
        'design-a': { generationId: 'gen-design-a', stage: 'streaming' },
      },
    });

    await useCodesignStore.getState().sendPrompt({ prompt: 'same workspace prompt' });

    expect(generate).not.toHaveBeenCalled();
    expect(useCodesignStore.getState().toasts[0]?.title).toBe(
      'A generation is already running for this workspace',
    );
  });

  it('refreshes the current design when selecting it again from the hub', async () => {
    const designId = 'design-current-refresh';
    const placeholder =
      '<!doctype html><html><body><!-- artifact source lives in index.jsx --></body></html>';
    const jsxSource =
      'function App(){ return <main id="fresh-current">Fresh</main>; }\nReactDOM.createRoot(document.getElementById("root")).render(<App/>);';

    vi.stubGlobal('window', {
      codesign: {
        chat: mockChatApi(),
        comments: mockCommentsApi(),
        files: {
          read: vi.fn(async (_id: string, path: string) => ({
            path,
            content: path === 'index.jsx' ? jsxSource : placeholder,
          })),
        },
        snapshots: {
          list: vi.fn(() =>
            Promise.resolve([
              {
                schemaVersion: 1,
                id: 'snap-1',
                designId,
                parentId: null,
                type: 'initial',
                prompt: null,
                artifactType: 'html',
                artifactSource: placeholder,
                createdAt: '2024-01-01T00:00:00.000Z',
              },
            ]),
          ),
        },
      },
      setTimeout,
    });

    useCodesignStore.setState({
      currentDesignId: designId,
      previewSource: placeholder,
      previewSourceByDesign: { [designId]: placeholder },
      recentDesignIds: [designId],
      designsViewOpen: true,
    });

    await useCodesignStore.getState().switchDesign(designId);

    expect(useCodesignStore.getState().designsViewOpen).toBe(false);
    await vi.waitFor(() => expect(useCodesignStore.getState().previewSource).toBe(jsxSource));
    expect(useCodesignStore.getState().previewSourceByDesign[designId]).toBe(jsxSource);
  });

  it('blocks softDeleteDesign while a generation is running so applyGenerateSuccess cannot leak into a stale design', async () => {
    const softDeleteDesign = vi.fn(() => Promise.resolve());
    vi.stubGlobal('window', {
      codesign: {
        chat: mockChatApi(),
        comments: mockCommentsApi(),
        snapshots: {
          softDeleteDesign,
          listDesigns: vi.fn(() => Promise.resolve([])),
        },
      },
      setTimeout,
    });

    useCodesignStore.setState({
      currentDesignId: 'design-a',
      generationByDesign: {
        'design-a': { generationId: 'gen-design-a', stage: 'streaming' },
      },
      isGenerating: true,
      generatingDesignId: 'design-a',
    });

    await useCodesignStore.getState().softDeleteDesign('design-a');

    expect(softDeleteDesign).not.toHaveBeenCalled();
    expect(useCodesignStore.getState().currentDesignId).toBe('design-a');
    expect(useCodesignStore.getState().toasts.at(-1)?.variant).toBe('info');
  });
});

describe('useCodesignStore previewZoom', () => {
  it('defaults previewZoom to 100', () => {
    expect(useCodesignStore.getState().previewZoom).toBe(100);
    expect(useCodesignStore.getState().previewZoomMode).toBe('fit');
  });

  it('updates previewZoom via setPreviewZoom and switches to manual mode', () => {
    useCodesignStore.getState().setPreviewZoomFit(82);
    useCodesignStore.getState().setPreviewZoom(150);
    expect(useCodesignStore.getState().previewZoom).toBe(150);
    expect(useCodesignStore.getState().previewZoomMode).toBe('manual');
  });

  it('updates previewZoom via setPreviewZoomFit while preserving fit mode', () => {
    useCodesignStore.getState().setPreviewZoom(125);
    useCodesignStore.getState().setPreviewZoomFit(74);
    expect(useCodesignStore.getState().previewZoom).toBe(74);
    expect(useCodesignStore.getState().previewZoomMode).toBe('fit');
  });
});
describe('useCodesignStore artifact persistence', () => {
  beforeAll(async () => {
    await initI18n('en');
  });

  it('writes a snapshot after generate.ok and rehydrates the preview on switchDesign', async () => {
    const designId = 'design-persist';
    const designRow = {
      schemaVersion: 1 as const,
      id: designId,
      name: 'Untitled design 1',
      createdAt: '2024-01-01T00:00:00.000Z',
      updatedAt: '2024-01-01T00:00:00.000Z',
      thumbnailText: null,
      deletedAt: null,
      workspacePath: '/tmp/design-persist',
    };

    // Stand-in for the persisted snapshots store.
    type SnapshotRow = {
      schemaVersion: 1;
      id: string;
      designId: string;
      parentId: string | null;
      type: 'initial' | 'edit' | 'fork';
      prompt: string | null;
      artifactType: 'html' | 'react' | 'svg';
      artifactSource: string;
      createdAt: string;
      message?: string;
    };
    const snapshotsByDesign = new Map<string, SnapshotRow[]>();
    let nextSnapshotId = 1;

    const generate = vi.fn(() =>
      Promise.resolve({
        artifacts: [{ type: 'html', content: '<html><body>persisted</body></html>' }],
        message: 'Generated.',
      }),
    );
    const setThumbnail = vi.fn(() => Promise.resolve(designRow));
    const renameDesign = vi.fn(() => Promise.resolve(designRow));
    const listDesigns = vi.fn(() => Promise.resolve([designRow]));
    const list = vi.fn((id: string) =>
      Promise.resolve([...(snapshotsByDesign.get(id) ?? [])].reverse()),
    );
    const create = vi.fn((input: Omit<SnapshotRow, 'id' | 'createdAt' | 'schemaVersion'>) => {
      const row: SnapshotRow = {
        schemaVersion: 1,
        id: `snap-${nextSnapshotId++}`,
        createdAt: new Date().toISOString(),
        ...input,
      };
      const bucket = snapshotsByDesign.get(input.designId) ?? [];
      bucket.push(row);
      snapshotsByDesign.set(input.designId, bucket);
      return Promise.resolve(row);
    });

    vi.stubGlobal('window', {
      codesign: {
        generate,
        chat: mockChatApi(),
        comments: mockCommentsApi(),
        snapshots: {
          listDesigns,
          list,
          create,
          setThumbnail,
          renameDesign,
        },
      },
      setTimeout,
    });

    useCodesignStore.setState({ currentDesignId: designId, designs: [designRow] });

    await useCodesignStore.getState().sendPrompt({ prompt: 'make a hero section' });
    // persistDesignState fires-and-forgets; drain microtasks until create resolves.
    for (let i = 0; i < 5; i++) await Promise.resolve();

    expect(create).toHaveBeenCalledOnce();
    const createArg = create.mock.calls[0]?.[0];
    expect(createArg).toMatchObject({
      designId,
      parentId: null,
      type: 'initial',
      artifactType: 'html',
      artifactSource: '<html><body>persisted</body></html>',
      prompt: 'make a hero section',
    });
    expect(snapshotsByDesign.get(designId)).toHaveLength(1);

    // Simulate a fresh app load: blow away in-memory state then switchDesign.
    useCodesignStore.setState({
      currentDesignId: null,
      previewSource: null,
    });

    await useCodesignStore.getState().switchDesign(designId);

    const restored = useCodesignStore.getState();
    expect(restored.currentDesignId).toBe(designId);
    expect(restored.previewSource).toBe('<html><body>persisted</body></html>');
  });

  it('persists referenced JSX source instead of the placeholder index.html', async () => {
    const designId = 'design-referenced-source';
    const designRow = {
      schemaVersion: 1 as const,
      id: designId,
      name: 'Referenced source',
      createdAt: '2024-01-01T00:00:00.000Z',
      updatedAt: '2024-01-01T00:00:00.000Z',
      thumbnailText: null,
      deletedAt: null,
      workspacePath: '/tmp/codesign',
    };
    const placeholder =
      '<!doctype html><html><body><!-- artifact source lives in index.jsx --></body></html>';
    const jsxSource =
      'function App(){ return <main id="real-source">Hi</main>; }\nReactDOM.createRoot(document.getElementById("root")).render(<App/>);';
    const create = vi.fn((input) => Promise.resolve({ id: 'snap-1', ...input }));

    vi.stubGlobal('window', {
      codesign: {
        files: {
          read: vi.fn(async (_id: string, path: string) => ({
            path,
            content: path === 'index.jsx' ? jsxSource : placeholder,
          })),
        },
        snapshots: {
          list: vi.fn(() => Promise.resolve([])),
          create,
          listDesigns: vi.fn(() => Promise.resolve([designRow])),
        },
      },
      setTimeout,
    });

    useCodesignStore.setState({
      currentDesignId: designId,
      designs: [designRow],
      previewSource: placeholder,
      chatMessages: [
        {
          schemaVersion: 1,
          id: 1,
          designId,
          seq: 1,
          kind: 'user',
          payload: { text: 'make a messaging screen' },
          snapshotId: null,
          createdAt: '2024-01-01T00:00:00.000Z',
        },
      ],
    });

    await useCodesignStore.getState().persistAgentRunSnapshot({ designId });

    expect(create).toHaveBeenCalledOnce();
    expect(create.mock.calls[0]?.[0]).toMatchObject({
      artifactSource: jsxSource,
      prompt: 'make a messaging screen',
    });
    expect(useCodesignStore.getState().previewSource).toBe(jsxSource);
  });

  it('persists a completed background run from the per-design preview pool', async () => {
    const activeDesignId = 'active-design';
    const backgroundDesignId = 'background-design';
    const activeSource = '<main>active</main>';
    const backgroundSource =
      'function App(){ return <main id="background">Done</main>; }\nReactDOM.createRoot(document.getElementById("root")).render(<App/>);';
    const activeDesign = { ...DEFAULT_DESIGN, id: activeDesignId };
    const backgroundDesign = {
      ...DEFAULT_DESIGN,
      id: backgroundDesignId,
      name: 'Background design',
    };
    const create = vi.fn((input) => Promise.resolve({ id: 'snap-background', ...input }));
    const listDesigns = vi.fn(() => Promise.resolve([activeDesign, backgroundDesign]));

    vi.stubGlobal('window', {
      codesign: {
        files: {
          read: vi.fn(async (_id: string, path: string) => ({
            path,
            content: backgroundSource,
          })),
        },
        snapshots: {
          list: vi.fn(() => Promise.resolve([])),
          create,
          listDesigns,
        },
      },
      setTimeout,
    });

    useCodesignStore.setState({
      currentDesignId: activeDesignId,
      designs: [activeDesign, backgroundDesign],
      previewSource: activeSource,
      previewSourceByDesign: {
        [activeDesignId]: activeSource,
        [backgroundDesignId]: backgroundSource,
      },
      recentDesignIds: [backgroundDesignId, activeDesignId],
      chatMessages: [],
    });

    await useCodesignStore
      .getState()
      .persistAgentRunSnapshot({ designId: backgroundDesignId, finalText: 'Done.' });

    expect(create).toHaveBeenCalledOnce();
    expect(create.mock.calls[0]?.[0]).toMatchObject({
      designId: backgroundDesignId,
      artifactSource: backgroundSource,
      prompt: null,
      message: 'Done.',
    });
    expect(listDesigns).toHaveBeenCalledOnce();
    expect(useCodesignStore.getState().currentDesignId).toBe(activeDesignId);
    expect(useCodesignStore.getState().previewSource).toBe(activeSource);
  });

  it('falls back to workspace App.jsx when a background run is not in the preview pool', async () => {
    const activeDesignId = 'active-design';
    const backgroundDesignId = 'background-design';
    const activeSource = '<main>active</main>';
    const backgroundSource =
      'function App(){ return <main id="workspace-background">Done</main>; }\nReactDOM.createRoot(document.getElementById("root")).render(<App/>);';
    const create = vi.fn((input) => Promise.resolve({ id: 'snap-background', ...input }));
    const read = vi.fn(async (_id: string, path: string) => {
      if (path !== 'App.jsx') throw new Error(`missing ${path}`);
      return { path, content: backgroundSource };
    });

    vi.stubGlobal('window', {
      codesign: {
        files: { read },
        snapshots: {
          list: vi.fn(() => Promise.resolve([])),
          create,
          listDesigns: vi.fn(() => Promise.resolve([])),
        },
      },
      setTimeout,
    });

    useCodesignStore.setState({
      currentDesignId: activeDesignId,
      previewSource: activeSource,
      previewSourceByDesign: { [activeDesignId]: activeSource },
      recentDesignIds: [activeDesignId],
      chatMessages: [],
    });

    await useCodesignStore.getState().persistAgentRunSnapshot({ designId: backgroundDesignId });

    expect(read).toHaveBeenCalledWith(backgroundDesignId, 'App.jsx');
    expect(create).toHaveBeenCalledOnce();
    expect(create.mock.calls[0]?.[0]).toMatchObject({
      designId: backgroundDesignId,
      artifactSource: backgroundSource,
    });
    expect(useCodesignStore.getState().previewSource).toBe(activeSource);
  });

  it('skips snapshot persistence when a referenced workspace source cannot be read', async () => {
    const designId = 'design-missing-source';
    const placeholder =
      '<!doctype html><html><body><!-- artifact source lives in index.jsx --></body></html>';
    const create = vi.fn();

    vi.stubGlobal('window', {
      codesign: {
        files: {
          read: vi.fn(async () => {
            throw new Error('index.jsx is missing');
          }),
        },
        snapshots: {
          list: vi.fn(() => Promise.resolve([])),
          create,
          listDesigns: vi.fn(() => Promise.resolve([])),
        },
      },
      setTimeout,
    });

    useCodesignStore.setState({
      currentDesignId: designId,
      previewSource: placeholder,
      chatMessages: [
        {
          schemaVersion: 1,
          id: 1,
          designId,
          seq: 1,
          kind: 'user',
          payload: { text: 'make a dashboard' },
          snapshotId: null,
          createdAt: '2024-01-01T00:00:00.000Z',
        },
      ],
    });

    await useCodesignStore.getState().persistAgentRunSnapshot({ designId });

    expect(create).not.toHaveBeenCalled();
    expect(useCodesignStore.getState().previewSource).toBe(placeholder);
    expect(useCodesignStore.getState().toasts.at(-1)).toMatchObject({
      variant: 'error',
      description: 'index.jsx is missing',
    });
  });

  it('resolves referenced workspace source before exporting', async () => {
    const designId = 'design-export-source';
    const placeholder =
      '<!doctype html><html><body><!-- artifact source lives in index.jsx --></body></html>';
    const jsxSource =
      'function App(){ return <main id="export-source">Export</main>; }\nReactDOM.createRoot(document.getElementById("root")).render(<App/>);';
    const exportFile = vi.fn((_input: unknown) =>
      Promise.resolve({ status: 'saved', path: '/tmp/export.html' }),
    );

    vi.stubGlobal('window', {
      codesign: {
        files: {
          read: vi.fn(async (_id: string, path: string) => ({
            path,
            content: path === 'index.jsx' ? jsxSource : placeholder,
          })),
        },
        export: exportFile,
      },
      setTimeout,
    });

    useCodesignStore.setState({
      currentDesignId: designId,
      previewSource: placeholder,
      previewSourceByDesign: { [designId]: placeholder },
      recentDesignIds: [designId],
    });

    await useCodesignStore.getState().exportActive('html');

    expect(exportFile).toHaveBeenCalledOnce();
    expect(exportFile.mock.calls[0]?.[0]).toMatchObject({
      format: 'html',
      artifactSource: jsxSource,
    });
    expect(useCodesignStore.getState().previewSource).toBe(jsxSource);
  });
});

describe('PPTX export requests', () => {
  beforeAll(async () => {
    await initI18n('en');
  });
  afterEach(resetTimeline);

  it.each([
    [undefined, { format: 'pptx' }],
    ['image', { format: 'pptx', renderMode: 'image' }],
    ['native', { format: 'pptx', renderMode: 'native' }],
  ] as const)('records mode %s in the local export action timeline', async (renderMode, expected) => {
    resetTimeline();
    vi.stubGlobal('window', {
      codesign: { export: vi.fn().mockResolvedValue({ status: 'saved', path: '/tmp/deck.pptx' }) },
      setTimeout,
    });
    useCodesignStore.setState({ currentDesignId: null, previewSource: '<section>Deck</section>' });
    await useCodesignStore.getState().exportActive('pptx', renderMode);
    const exports = snapshotTimeline().filter((entry) => entry.type === 'design.export');
    expect(exports).toHaveLength(1);
    expect(exports[0]?.data).toEqual(expected);
  });

  it.each([
    undefined,
    'image',
    'native',
  ] as const)('forwards the selected mode %s without changing the default', async (renderMode) => {
    const exportFile = vi.fn().mockResolvedValue({ status: 'saved', path: '/tmp/deck.pptx' });
    vi.stubGlobal('window', { codesign: { export: exportFile }, setTimeout });
    useCodesignStore.setState({ currentDesignId: null, previewSource: '<section>Deck</section>' });

    await useCodesignStore.getState().exportActive('pptx', renderMode);

    expect(exportFile).toHaveBeenCalledOnce();
    expect(exportFile.mock.calls[0]?.[0]).toMatchObject({
      format: 'pptx',
      artifactSource: '<section>Deck</section>',
    });
    if (renderMode === undefined) {
      expect(exportFile.mock.calls[0]?.[0]).not.toHaveProperty('renderMode');
    } else {
      expect(exportFile.mock.calls[0]?.[0]).toHaveProperty('renderMode', renderMode);
    }
  });

  it('shows exporter warnings and research warnings alongside both saved paths', async () => {
    const exportWarnings = ['Slide 2 uses an image fallback.'];
    const researchWarnings = ['Some sources are stale.'];
    const exportFile = vi.fn().mockResolvedValue({
      status: 'saved',
      path: '/tmp/deck.pptx',
      sourcesPath: '/tmp/deck.sources.md',
      exportWarnings,
      researchWarnings,
    });
    vi.stubGlobal('window', { codesign: { export: exportFile }, setTimeout });
    useCodesignStore.setState({ currentDesignId: null, previewSource: '<section>Deck</section>' });

    await useCodesignStore.getState().exportActive('pptx', 'native');

    const toast = useCodesignStore.getState().toastMessage;
    expect(toast).toContain('/tmp/deck.pptx');
    expect(toast).toContain('/tmp/deck.sources.md');
    expect(toast).toContain(exportWarnings[0]);
    expect(toast).toContain(researchWarnings[0]);
    expect(exportWarnings).toEqual(['Slide 2 uses an image fallback.']);
    expect(researchWarnings).toEqual(['Some sources are stale.']);
  });
});

describe('loadDesigns startup', () => {
  it('shares in-flight startup initialization instead of creating duplicate blank designs', async () => {
    const creation = deferred<typeof DEFAULT_DESIGN>();
    let created = false;
    const createDesign = vi.fn(async () => {
      const design = await creation.promise;
      created = true;
      return design;
    });
    const listDesigns = vi.fn(async () => (created ? [DEFAULT_DESIGN] : []));
    vi.stubGlobal('window', {
      codesign: {
        snapshots: { ...mockSnapshotsApi(), listDesigns, createDesign },
        chat: mockChatApi(),
        comments: mockCommentsApi(),
      },
      setTimeout,
    });

    const first = useCodesignStore.getState().ensureCurrentDesign();
    const second = useCodesignStore.getState().ensureCurrentDesign();
    await vi.waitFor(() => expect(createDesign).toHaveBeenCalled());
    const third = useCodesignStore.getState().ensureCurrentDesign();
    creation.resolve(DEFAULT_DESIGN);
    await Promise.all([first, second, third]);

    expect(createDesign).toHaveBeenCalledTimes(1);
    expect(listDesigns).toHaveBeenCalledTimes(2);
    expect(useCodesignStore.getState().currentDesignId).toBe(DEFAULT_DESIGN.id);
    expect(useCodesignStore.getState().designs).toEqual([DEFAULT_DESIGN]);
  });

  it('retries startup after a failed design-list read without swallowing the error', async () => {
    const error = new Error('Design storage unavailable');
    const listDesigns = vi.fn().mockRejectedValueOnce(error).mockResolvedValue([DEFAULT_DESIGN]);
    const createDesign = vi.fn();
    vi.stubGlobal('window', {
      codesign: {
        snapshots: { ...mockSnapshotsApi(), listDesigns, createDesign },
        chat: mockChatApi(),
        comments: mockCommentsApi(),
      },
      setTimeout,
    });

    await expect(useCodesignStore.getState().ensureCurrentDesign()).rejects.toBe(error);
    await useCodesignStore.getState().ensureCurrentDesign();

    expect(listDesigns).toHaveBeenCalledTimes(2);
    expect(createDesign).not.toHaveBeenCalled();
    expect(useCodesignStore.getState().currentDesignId).toBe(DEFAULT_DESIGN.id);
  });

  it('retries startup when creating the initial design failed', async () => {
    const createDesign = vi
      .fn()
      .mockRejectedValueOnce(new Error('Workspace unavailable'))
      .mockResolvedValue(DEFAULT_DESIGN);
    const listDesigns = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValue([DEFAULT_DESIGN]);
    vi.stubGlobal('window', {
      codesign: {
        snapshots: { ...mockSnapshotsApi(), listDesigns, createDesign },
        chat: mockChatApi(),
        comments: mockCommentsApi(),
      },
      setTimeout,
    });

    await useCodesignStore.getState().ensureCurrentDesign();
    expect(useCodesignStore.getState().currentDesignId).toBeNull();
    await useCodesignStore.getState().ensureCurrentDesign();

    expect(createDesign).toHaveBeenCalledTimes(2);
    expect(useCodesignStore.getState().currentDesignId).toBe(DEFAULT_DESIGN.id);
  });

  it('populates designs from listDesigns IPC so persisted work reappears after relaunch', async () => {
    const designs = [
      {
        schemaVersion: 1 as const,
        id: 'design-1',
        name: 'Persisted A',
        createdAt: '2024-01-01T00:00:00.000Z',
        updatedAt: '2024-01-02T00:00:00.000Z',
        thumbnailText: null,
        deletedAt: null,
      },
      {
        schemaVersion: 1 as const,
        id: 'design-2',
        name: 'Persisted B',
        createdAt: '2024-01-01T00:00:00.000Z',
        updatedAt: '2024-01-01T00:00:00.000Z',
        thumbnailText: null,
        deletedAt: null,
      },
    ];

    vi.stubGlobal('window', {
      codesign: {
        snapshots: {
          listDesigns: vi.fn(() => Promise.resolve(designs)),
        },
      },
      setTimeout,
    });

    useCodesignStore.setState({ designs: [], designsLoaded: false });
    await useCodesignStore.getState().loadDesigns();

    const state = useCodesignStore.getState();
    expect(state.designs).toHaveLength(2);
    expect(state.designs.map((d) => d.id)).toEqual(['design-1', 'design-2']);
    expect(state.designsLoaded).toBe(true);
  });
});

describe('useCodesignStore interaction mode', () => {
  it('clears a pending anchor when switching file tabs', () => {
    const selection = {
      sourcePath: 'screens/mobile.html',
      selector: '#reserve',
      tag: 'button',
      outerHTML: '<button id="reserve">Reserve</button>',
      rect: { top: 10, left: 20, width: 100, height: 40 },
    };
    useCodesignStore.setState({
      canvasTabs: [
        { kind: 'files' },
        { kind: 'file', path: 'screens/mobile.html' },
        { kind: 'file', path: 'screens/tablet.html' },
      ],
      activeCanvasTab: 1,
      selectedElement: selection,
      commentBubble: selection,
      liveRects: { '#reserve': selection.rect },
    });
    useCodesignStore.getState().setActiveCanvasTab(2);
    expect(useCodesignStore.getState()).toMatchObject({
      selectedElement: null,
      commentBubble: null,
      liveRects: {},
    });
  });
  it('defaults to "default" mode with no selected element', () => {
    const state = useCodesignStore.getState();
    expect(state.interactionMode).toBe('default');
    expect(state.selectedElement).toBeNull();
  });

  it('setInteractionMode("comment") enters comment mode without touching selectedElement', () => {
    useCodesignStore.getState().setInteractionMode('comment');
    expect(useCodesignStore.getState().interactionMode).toBe('comment');
    expect(useCodesignStore.getState().selectedElement).toBeNull();
  });

  it('setInteractionMode("default") clears selectedElement when leaving comment mode', () => {
    const selection: SelectedElement = {
      selector: '.btn',
      tag: 'button',
      outerHTML: '<button class="btn">x</button>',
      rect: { top: 0, left: 0, width: 10, height: 10 },
    };
    useCodesignStore.setState({ interactionMode: 'comment', selectedElement: selection });

    useCodesignStore.getState().setInteractionMode('default');

    const s = useCodesignStore.getState();
    expect(s.interactionMode).toBe('default');
    expect(s.selectedElement).toBeNull();
  });
});

describe('useCodesignStore liveRects', () => {
  it('applyLiveRects replaces the measured set and drops disappeared selectors', () => {
    useCodesignStore.setState({ liveRects: {} });
    useCodesignStore.getState().applyLiveRects([
      { selector: '#a', rect: { top: 10, left: 20, width: 30, height: 40 } },
      { selector: '#b', rect: { top: 1, left: 2, width: 3, height: 4 } },
    ]);
    expect(useCodesignStore.getState().liveRects).toEqual({
      '#a': { top: 10, left: 20, width: 30, height: 40 },
      '#b': { top: 1, left: 2, width: 3, height: 4 },
    });

    useCodesignStore
      .getState()
      .applyLiveRects([{ selector: '#a', rect: { top: 99, left: 20, width: 30, height: 40 } }]);
    expect(useCodesignStore.getState().liveRects['#a']?.top).toBe(99);
    expect(useCodesignStore.getState().liveRects['#b']).toBeUndefined();
  });

  it('clearLiveRects wipes the map (used on design switch)', () => {
    useCodesignStore.setState({
      liveRects: { '#a': { top: 1, left: 2, width: 3, height: 4 } },
    });
    useCodesignStore.getState().clearLiveRects();
    expect(useCodesignStore.getState().liveRects).toEqual({});
  });

  it('applyLiveRects clears stale geometry when no watched elements remain visible', () => {
    const map = { '#a': { top: 1, left: 2, width: 3, height: 4 } };
    useCodesignStore.setState({ liveRects: map });
    useCodesignStore.getState().applyLiveRects([]);
    expect(useCodesignStore.getState().liveRects).toEqual({});
  });
});

describe('useCodesignStore pushToast -> recordRendererError', () => {
  beforeAll(async () => {
    await initI18n('en');
  });

  it('pushToast for an error auto-creates a ReportableError and fires recordRendererError', async () => {
    const recordRendererError = vi.fn().mockResolvedValue({ eventId: 42 });
    vi.stubGlobal('window', {
      codesign: {
        diagnostics: { recordRendererError },
      },
    });

    useCodesignStore.setState({ reportableErrors: [] });
    useCodesignStore.getState().pushToast({
      variant: 'error',
      title: 'Boom',
      description: 'Something broke',
    });

    // Allow the fire-and-forget promise to flush.
    await Promise.resolve();
    await Promise.resolve();

    expect(recordRendererError).toHaveBeenCalledTimes(1);
    const payload = recordRendererError.mock.calls[0]?.[0];
    expect(payload).toMatchObject({
      schemaVersion: 1,
      code: 'RENDERER_ERROR',
      scope: 'renderer',
      message: 'Something broke',
    });
    expect(useCodesignStore.getState().reportableErrors).toHaveLength(1);
  });

  it('uses toast.title as the message when description is absent', async () => {
    const recordRendererError = vi.fn().mockResolvedValue({ eventId: null });
    vi.stubGlobal('window', {
      codesign: {
        diagnostics: { recordRendererError },
      },
    });

    useCodesignStore.setState({ reportableErrors: [] });
    useCodesignStore.getState().pushToast({
      variant: 'error',
      title: 'Plain failure',
    });

    await Promise.resolve();
    await Promise.resolve();

    expect(recordRendererError).toHaveBeenCalledWith(
      expect.objectContaining({
        schemaVersion: 1,
        code: 'RENDERER_ERROR',
        scope: 'renderer',
        message: 'Plain failure',
      }),
    );
  });

  it('does not call recordRendererError for non-error toasts', async () => {
    const recordRendererError = vi.fn();
    vi.stubGlobal('window', {
      codesign: {
        diagnostics: { recordRendererError },
      },
    });

    useCodesignStore.getState().pushToast({ variant: 'info', title: 'hello' });
    await Promise.resolve();
    expect(recordRendererError).not.toHaveBeenCalled();
  });
});

describe('useCodesignStore report dialog slice', () => {
  it('openReportDialog sets activeReportLocalId and closeReportDialog clears it', () => {
    useCodesignStore.setState({ activeReportLocalId: null });
    useCodesignStore.getState().openReportDialog('local-7');
    expect(useCodesignStore.getState().activeReportLocalId).toBe('local-7');
    useCodesignStore.getState().closeReportDialog();
    expect(useCodesignStore.getState().activeReportLocalId).toBeNull();
  });

  it('createReportableError caps the ring at MAX_REPORTABLE (100)', () => {
    vi.stubGlobal('window', { codesign: undefined });
    useCodesignStore.setState({ reportableErrors: [] });
    const state = useCodesignStore.getState();
    for (let i = 0; i < 105; i += 1) {
      state.createReportableError({
        code: 'X',
        scope: 'test',
        message: `msg-${i}`,
      });
    }
    expect(useCodesignStore.getState().reportableErrors).toHaveLength(100);
    expect(useCodesignStore.getState().reportableErrors[0]?.message).toBe('msg-5');
  });

  it('getReportableError returns the record by localId', () => {
    vi.stubGlobal('window', { codesign: undefined });
    useCodesignStore.setState({ reportableErrors: [] });
    const id = useCodesignStore.getState().createReportableError({
      code: 'IMPORT_FAILED',
      scope: 'onboarding',
      message: 'could not read opencode config',
    });
    const found = useCodesignStore.getState().getReportableError(id);
    expect(found?.code).toBe('IMPORT_FAILED');
    expect(found?.message).toBe('could not read opencode config');
    expect(found?.fingerprint).toMatch(/^[0-9a-f]{8}$/);
  });

  it('patches persistedEventId + persistedFingerprint after recordRendererError resolves', async () => {
    const recordRendererError = vi
      .fn()
      .mockResolvedValue({ schemaVersion: 1, eventId: 123, fingerprint: 'main-side-fp' });
    vi.stubGlobal('window', { codesign: { diagnostics: { recordRendererError } } });
    useCodesignStore.setState({ reportableErrors: [] });
    const id = useCodesignStore.getState().createReportableError({
      code: 'X',
      scope: 'y',
      message: 'boom',
    });
    await Promise.resolve();
    await Promise.resolve();
    const record = useCodesignStore.getState().getReportableError(id);
    expect(record?.persistedEventId).toBe(123);
    expect(record?.persistedFingerprint).toBe('main-side-fp');
  });

  it('omits persistedFingerprint when main does not echo one back', async () => {
    const recordRendererError = vi.fn().mockResolvedValue({ schemaVersion: 1, eventId: 7 });
    vi.stubGlobal('window', { codesign: { diagnostics: { recordRendererError } } });
    useCodesignStore.setState({ reportableErrors: [] });
    const id = useCodesignStore.getState().createReportableError({
      code: 'X',
      scope: 'y',
      message: 'boom',
    });
    await Promise.resolve();
    await Promise.resolve();
    const record = useCodesignStore.getState().getReportableError(id);
    expect(record?.persistedEventId).toBe(7);
    expect(record?.persistedFingerprint).toBeUndefined();
  });
});

describe('extractCodesignErrorCode', () => {
  it('returns the code property when it is a non-empty string', () => {
    expect(extractCodesignErrorCode({ code: 'ATTACHMENT_TOO_LARGE' })).toBe('ATTACHMENT_TOO_LARGE');
  });

  it('returns undefined for missing / empty / non-string code', () => {
    expect(extractCodesignErrorCode({})).toBeUndefined();
    expect(extractCodesignErrorCode({ code: '' })).toBeUndefined();
    expect(extractCodesignErrorCode({ code: 42 })).toBeUndefined();
    expect(extractCodesignErrorCode(null)).toBeUndefined();
    expect(extractCodesignErrorCode('string')).toBeUndefined();
  });

  it('reads code off a real Error with a .code property', () => {
    const err = new Error('boom') as Error & { code?: string };
    err.code = 'CONFIG_MISSING';
    expect(extractCodesignErrorCode(err)).toBe('CONFIG_MISSING');
  });
});

describe('extractUpstreamContext', () => {
  it('picks up NormalizedProviderError fields off a caught error', () => {
    const err = Object.assign(new Error('http 429'), {
      upstream_provider: 'openai',
      upstream_status: 429,
      upstream_request_id: 'req-7',
      retry_count: 3,
    });
    expect(extractUpstreamContext(err)).toEqual({
      upstream_provider: 'openai',
      upstream_status: 429,
      upstream_request_id: 'req-7',
      retry_count: 3,
    });
  });

  it('returns undefined when no upstream fields are present', () => {
    expect(extractUpstreamContext(new Error('plain'))).toBeUndefined();
    expect(extractUpstreamContext({})).toBeUndefined();
    expect(extractUpstreamContext(null)).toBeUndefined();
  });
});

describe('applyGenerateError via sendPrompt', () => {
  beforeAll(async () => {
    await initI18n('en');
  });

  async function runFailingGenerate(
    err: unknown,
    extras: Record<string, unknown> = {},
  ): Promise<void> {
    const recordRendererError = vi.fn().mockResolvedValue({ eventId: null });
    vi.stubGlobal('window', {
      codesign: {
        generate: vi.fn().mockRejectedValue(err),
        diagnostics: { recordRendererError },
        ...extras,
      },
    });
    resetStore();
    setWorkspaceBackedDesign();
    useCodesignStore.setState({ reportableErrors: [] });
    await useCodesignStore.getState().sendPrompt({ prompt: 'hello' });
    await Promise.resolve();
    await Promise.resolve();
  }

  it('preserves CodesignError.code from a rejected generate IPC', async () => {
    const err = Object.assign(new Error('file too big'), { code: 'ATTACHMENT_TOO_LARGE' });
    await runFailingGenerate(err);
    const records = useCodesignStore.getState().reportableErrors;
    expect(records).toHaveLength(1);
    expect(records[0]?.code).toBe('ATTACHMENT_TOO_LARGE');
    expect(records[0]?.scope).toBe('generate');
  });

  it('falls back to GENERATION_FAILED when no code is present', async () => {
    await runFailingGenerate(new Error('opaque network blip'));
    const records = useCodesignStore.getState().reportableErrors;
    expect(records).toHaveLength(1);
    expect(records[0]?.code).toBe('GENERATION_FAILED');
  });

  it('classifies opaque terminated transport failures while keeping the raw detail', async () => {
    const err = new Error(
      "Error invoking remote method 'codesign:v1:generate': CodesignError: terminated",
    );

    await runFailingGenerate(err);

    const state = useCodesignStore.getState();
    expect(state.lastError).toContain('The provider connection ended before the turn completed');
    expect(state.lastError).toContain('Technical detail: terminated');
    expect(state.lastError).not.toBe('terminated');
    expect(state.toasts[0]?.description).toBe(state.lastError);
    expect(state.reportableErrors[0]?.message).toBe(err.message);
    expect(state.reportableErrors[0]?.context).toMatchObject({
      diagnostic_category: 'transport-interrupted',
      display_message: state.lastError,
    });
  });

  it('offers an Advanced settings action for generation timeouts', async () => {
    const err = Object.assign(
      new Error(
        "Error invoking remote method 'codesign:v1:generate': CodesignError: Generation aborted after 1200s (Settings -> Advanced -> Generation timeout).",
      ),
      { code: 'GENERATION_TIMEOUT' },
    );

    await runFailingGenerate(err);

    const state = useCodesignStore.getState();
    expect(state.toasts[0]?.description).toContain('configured timeout');
    expect(state.reportableErrors[0]?.context).toMatchObject({
      diagnostic_category: 'generation-timeout',
      recovery_action: 'openSettings',
    });

    state.toasts[0]?.action?.onClick();
    expect(useCodesignStore.getState().view).toBe('settings');
    expect(useCodesignStore.getState().settingsTab).toBe('advanced');
  });

  it('attaches upstream context from a NormalizedProviderError-shaped error', async () => {
    const err = Object.assign(new Error('http 502'), {
      code: 'PROVIDER_HTTP_5XX',
      upstream_provider: 'anthropic',
      upstream_status: 502,
      upstream_baseurl: 'https://secret-relay.example.com/v1',
      retry_count: 2,
    });
    await runFailingGenerate(err);
    const records = useCodesignStore.getState().reportableErrors;
    expect(records[0]?.code).toBe('PROVIDER_HTTP_5XX');
    expect(records[0]?.context).toMatchObject({
      upstream_provider: 'anthropic',
      upstream_status: 502,
      upstream_baseurl: '[url omitted]',
      retry_count: 2,
      diagnostic_category: 'upstream-server-error',
    });
  });

  it('classifies 403 blocked generation errors as gateway WAF blocks', async () => {
    const err = Object.assign(
      new Error(
        "Error invoking remote method 'codesign:v1:generate': CodesignError: 403 Your request was blocked.",
      ),
      {
        code: 'PROVIDER_ERROR',
        upstream_provider: 'anthropic',
        upstream_status: 403,
        upstream_baseurl: 'https://relay.example.com/v1',
      },
    );

    await runFailingGenerate(err);

    const state = useCodesignStore.getState();
    expect(state.toasts[0]?.description).toContain('gateway or reverse proxy blocked');
    expect(state.toasts[0]?.description).not.toContain('API key invalid');
    expect(state.reportableErrors[0]?.context).toMatchObject({
      diagnostic_category: 'gateway-waf-blocked',
      display_message: '403 Your request was blocked.',
    });
  });

  it('cleans Electron IPC wrapper for toast/chat while preserving raw report context', async () => {
    const rawMessage =
      "Error invoking remote method 'codesign:v1:generate': CodesignError: 404 model 'models/gemini-2.5-pro' not found";
    const err = Object.assign(new Error(rawMessage), {
      code: 'PROVIDER_ERROR',
      upstream_provider: 'ollama',
      upstream_model_id: 'models/gemini-2.5-pro',
      upstream_status: 404,
    });

    await runFailingGenerate(err);

    const state = useCodesignStore.getState();
    expect(state.lastError).toBe("404 model 'models/gemini-2.5-pro' not found");
    expect(state.toasts[0]?.description).toContain("404 model 'models/gemini-2.5-pro' not found");
    expect(state.toasts[0]?.description).not.toContain('Error invoking remote method');

    const record = state.reportableErrors[0];
    expect(record?.message).toBe(rawMessage);
    expect(record?.context).toMatchObject({
      diagnostic_category: 'model-id-shape',
      display_message: "404 model 'models/gemini-2.5-pro' not found",
      recovery_action: 'normalizeModelId',
      upstream_model_id: 'models/gemini-2.5-pro',
    });
  });

  it('cleans Electron IPC wrapper when validation errors have no ErrorName prefix', async () => {
    const rawMessage =
      'Error invoking remote method \'codesign:v1:generate\': [\n  { "message": "Invalid url", "path": ["referenceUrl"] }\n]';

    await runFailingGenerate(new Error(rawMessage));

    const state = useCodesignStore.getState();
    expect(state.lastError).toContain('Invalid url');
    expect(state.lastError).not.toContain('Error invoking remote method');
    expect(state.toasts[0]?.description).not.toContain('Error invoking remote method');
  });

  it('offers a safe provider update action for model-id diagnostics', async () => {
    const nextConfig = { ...READY_CONFIG, modelPrimary: 'gemini-2.5-pro' };
    const updateProvider = vi.fn().mockResolvedValue(nextConfig);
    const err = Object.assign(
      new Error(
        "Error invoking remote method 'codesign:v1:generate': CodesignError: 404 model 'models/gemini-2.5-pro' not found",
      ),
      {
        code: 'PROVIDER_ERROR',
        upstream_provider: 'ollama',
        upstream_model_id: 'models/gemini-2.5-pro',
        upstream_status: 404,
      },
    );

    await runFailingGenerate(err, { config: { updateProvider } });
    useCodesignStore.getState().toasts[0]?.action?.onClick();
    await Promise.resolve();

    expect(updateProvider).toHaveBeenCalledWith({
      id: 'ollama',
      defaultModel: 'gemini-2.5-pro',
    });
  });

  it('offers the model-id fix for models/ prefixed 400 errors with no body', async () => {
    const nextConfig = { ...READY_CONFIG, modelPrimary: 'gemini-2.5-flash' };
    const updateProvider = vi.fn().mockResolvedValue(nextConfig);
    const err = Object.assign(
      new Error(
        "Error invoking remote method 'codesign:v1:generate': CodesignError: 400 status code (no body)",
      ),
      {
        code: 'PROVIDER_ERROR',
        upstream_provider: 'custom-cliproxyapi',
        upstream_model_id: 'models/gemini-2.5-flash',
        upstream_status: 400,
      },
    );

    await runFailingGenerate(err, { config: { updateProvider } });
    useCodesignStore.getState().toasts[0]?.action?.onClick();
    await Promise.resolve();

    expect(useCodesignStore.getState().reportableErrors[0]?.context).toMatchObject({
      diagnostic_category: 'model-id-shape',
      recovery_action: 'normalizeModelId',
    });
    expect(updateProvider).toHaveBeenCalledWith({
      id: 'custom-cliproxyapi',
      defaultModel: 'gemini-2.5-flash',
    });
  });

  it('offers a safe provider update action for reasoning-policy diagnostics', async () => {
    const updateProvider = vi.fn().mockResolvedValue(READY_CONFIG);
    const err = Object.assign(
      new Error(
        "Error invoking remote method 'codesign:v1:generate': CodesignError: 400 The `reasoning_content` in the thinking mode must be passed back to the API.",
      ),
      {
        code: 'PROVIDER_ERROR',
        upstream_provider: 'custom-deepseek',
        upstream_status: 400,
      },
    );

    await runFailingGenerate(err, { config: { updateProvider } });
    useCodesignStore.getState().toasts[0]?.action?.onClick();
    await Promise.resolve();

    expect(updateProvider).toHaveBeenCalledWith({
      id: 'custom-deepseek',
      reasoningLevel: 'off',
    });
  });
});

describe('useCodesignStore workspace rebind confirmation flow', () => {
  const mockDesign = {
    schemaVersion: 1 as const,
    id: 'design-1',
    name: 'Test Design',
    createdAt: '2024-01-01T00:00:00.000Z',
    updatedAt: '2024-01-01T00:00:00.000Z',
    thumbnailText: null,
    deletedAt: null,
    workspacePath: '/old/path',
  };

  it('requestWorkspaceRebind sets pending state with design and new path', () => {
    useCodesignStore.setState({ designs: [mockDesign], currentDesignId: 'design-1' });

    useCodesignStore.getState().requestWorkspaceRebind(mockDesign, '/new/path');

    const state = useCodesignStore.getState();
    expect(state.workspaceRebindPending).toEqual({
      design: mockDesign,
      newPath: '/new/path',
    });
  });

  it('cancelWorkspaceRebind clears pending state', () => {
    useCodesignStore.setState({
      workspaceRebindPending: {
        design: mockDesign,
        newPath: '/new/path',
      },
    });

    useCodesignStore.getState().cancelWorkspaceRebind();

    expect(useCodesignStore.getState().workspaceRebindPending).toBeNull();
  });

  it('confirmWorkspaceRebind(false) calls updateWorkspace with migrateFiles=false, refreshes designs, and clears pending', async () => {
    const updatedDesign = { ...mockDesign, workspacePath: '/new/path' };
    const updateWorkspace = vi.fn().mockResolvedValue(updatedDesign);
    const listDesigns = vi.fn().mockResolvedValue([updatedDesign]);

    vi.stubGlobal('window', {
      codesign: {
        snapshots: {
          updateWorkspace,
          listDesigns,
        },
      },
    });

    useCodesignStore.setState({
      designs: [mockDesign],
      currentDesignId: 'design-1',
      workspaceRebindPending: {
        design: mockDesign,
        newPath: '/new/path',
      },
    });

    await useCodesignStore.getState().confirmWorkspaceRebind(false);

    expect(updateWorkspace).toHaveBeenCalledWith('design-1', '/new/path', false);
    expect(listDesigns).toHaveBeenCalledOnce();
    expect(useCodesignStore.getState().workspaceRebindPending).toBeNull();
    expect(useCodesignStore.getState().designs[0]?.workspacePath).toBe('/new/path');
  });

  it('confirmWorkspaceRebind(true) calls updateWorkspace with migrateFiles=true, refreshes designs, and clears pending', async () => {
    const updatedDesign = { ...mockDesign, workspacePath: '/new/path' };
    const updateWorkspace = vi.fn().mockResolvedValue(updatedDesign);
    const listDesigns = vi.fn().mockResolvedValue([updatedDesign]);

    vi.stubGlobal('window', {
      codesign: {
        snapshots: {
          updateWorkspace,
          listDesigns,
        },
      },
    });

    useCodesignStore.setState({
      designs: [mockDesign],
      currentDesignId: 'design-1',
      workspaceRebindPending: {
        design: mockDesign,
        newPath: '/new/path',
      },
    });

    await useCodesignStore.getState().confirmWorkspaceRebind(true);

    expect(updateWorkspace).toHaveBeenCalledWith('design-1', '/new/path', true);
    expect(listDesigns).toHaveBeenCalledOnce();
    expect(useCodesignStore.getState().workspaceRebindPending).toBeNull();
    expect(useCodesignStore.getState().designs[0]?.workspacePath).toBe('/new/path');
  });

  it('confirmWorkspaceRebind handles updateWorkspace errors gracefully', async () => {
    const updateWorkspace = vi.fn().mockRejectedValue(new Error('Update failed'));

    vi.stubGlobal('window', {
      codesign: {
        snapshots: {
          updateWorkspace,
        },
      },
    });

    useCodesignStore.setState({
      designs: [mockDesign],
      currentDesignId: 'design-1',
      workspaceRebindPending: {
        design: mockDesign,
        newPath: '/new/path',
      },
    });

    await expect(useCodesignStore.getState().confirmWorkspaceRebind(false)).rejects.toThrow(
      'Update failed',
    );
    // Pending state should still be cleared on error
    expect(useCodesignStore.getState().workspaceRebindPending).toBeNull();
  });
});

describe('useCodesignStore generation-blocking workspace guards', () => {
  const mockDesign = {
    schemaVersion: 1 as const,
    id: 'design-1',
    name: 'Test Design',
    createdAt: '2024-01-01T00:00:00.000Z',
    updatedAt: '2024-01-01T00:00:00.000Z',
    thumbnailText: null,
    deletedAt: null,
    workspacePath: null,
  };

  it('blocks requestWorkspaceRebind when current design is generating', () => {
    useCodesignStore.setState({
      designs: [mockDesign],
      currentDesignId: 'design-1',
      generationByDesign: {
        'design-1': { generationId: 'gen-design-1', stage: 'streaming' },
      },
      isGenerating: true,
      generatingDesignId: 'design-1',
      workspaceRebindPending: null,
    });

    useCodesignStore.getState().requestWorkspaceRebind(mockDesign, '/new/path');

    // Should not set pending state when generation is active
    expect(useCodesignStore.getState().workspaceRebindPending).toBeNull();
  });

  it('allows requestWorkspaceRebind when a different design is generating', () => {
    useCodesignStore.setState({
      designs: [mockDesign, { ...mockDesign, id: 'design-2' }],
      currentDesignId: 'design-1',
      generationByDesign: {
        'design-2': { generationId: 'gen-design-2', stage: 'streaming' },
      },
      isGenerating: true,
      generatingDesignId: 'design-2',
      workspaceRebindPending: null,
    });

    useCodesignStore.getState().requestWorkspaceRebind(mockDesign, '/new/path');

    // Should allow rebind when generation is for a different design
    expect(useCodesignStore.getState().workspaceRebindPending).toEqual({
      design: mockDesign,
      newPath: '/new/path',
    });
  });

  it('allows requestWorkspaceRebind when not generating', () => {
    useCodesignStore.setState({
      designs: [mockDesign],
      currentDesignId: 'design-1',
      isGenerating: false,
      generatingDesignId: null,
      workspaceRebindPending: null,
    });

    useCodesignStore.getState().requestWorkspaceRebind(mockDesign, '/new/path');

    expect(useCodesignStore.getState().workspaceRebindPending).toEqual({
      design: mockDesign,
      newPath: '/new/path',
    });
  });
});
