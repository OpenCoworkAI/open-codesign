import { initI18n } from '@open-codesign/i18n';
import type { Design } from '@open-codesign/shared';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCodesignStore } from './store';

function makeDesign(id: string, overrides: Partial<Design> = {}): Design {
  return {
    schemaVersion: 1,
    id,
    name: `Design ${id}`,
    workspacePath: `/tmp/workspaces/${id}`,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    thumbnailText: null,
    deletedAt: null,
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function mockChatApi() {
  return {
    list: vi.fn(async () => []),
    append: vi.fn(async (input: { designId: string; kind: string; payload: unknown }) => ({
      schemaVersion: 1 as const,
      id: 1,
      designId: input.designId,
      seq: 1,
      kind: input.kind,
      payload: input.payload,
      snapshotId: null,
      createdAt: '2026-01-01T00:00:00.000Z',
    })),
    seedFromSnapshots: vi.fn(async () => {}),
    updateToolStatus: vi.fn(async () => {}),
  };
}

function mockCommentsApi() {
  return {
    list: vi.fn(async () => []),
    create: vi.fn(async () => null),
    update: vi.fn(async () => null),
    remove: vi.fn(async () => {}),
    markAppliedIfUnchanged: vi.fn(async () => ({
      schemaVersion: 1 as const,
      applied: [],
      conflictedIds: [],
    })),
  };
}

describe('store design scoping, hydration freshness, and deletion (#19, #39, #41)', () => {
  const initialState = useCodesignStore.getState();

  beforeAll(async () => {
    await initI18n('en');
  });

  beforeEach(() => {
    vi.clearAllMocks();
    useCodesignStore.setState({
      ...initialState,
      config: {
        hasKey: true,
        provider: 'openai',
        modelPrimary: 'gpt-4o',
        baseUrl: null,
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    useCodesignStore.setState(initialState);
  });

  describe('#19 composer inputFiles and referenceUrl scoping', () => {
    it('isolates inputFiles and referenceUrl across design switches and clears on createNewDesign', async () => {
      const designA = makeDesign('a');
      const designB = makeDesign('b');
      const designC = makeDesign('c');
      const generate = vi.fn(async (_payload: Record<string, unknown>) => ({
        artifacts: [],
        message: 'Done',
      }));

      vi.stubGlobal('window', {
        codesign: {
          generate,
          chat: mockChatApi(),
          comments: mockCommentsApi(),
          snapshots: {
            list: vi.fn(async () => []),
            listDesigns: vi.fn(async () => [designA, designB, designC]),
            createDesign: vi.fn(async () => designC),
          },
        },
        setTimeout,
      });

      useCodesignStore.setState({
        designs: [designA, designB],
        currentDesignId: 'a',
      });

      useCodesignStore.getState().attachImportedFiles([
        {
          path: 'references/spec-a.md',
          absolutePath: '/tmp/workspaces/a/references/spec-a.md',
          name: 'spec-a.md',
          size: 120,
          mediaType: 'text/markdown',
          kind: 'reference',
          source: 'composer',
        },
      ]);
      useCodesignStore.getState().setReferenceUrl('https://design-a.example/ref');

      // Switch to B: A's draft files and URL must not leak into B.
      await useCodesignStore.getState().switchDesign('b');
      expect(useCodesignStore.getState().inputFiles).toEqual([]);
      expect(useCodesignStore.getState().referenceUrl).toBe('');

      // Sending a prompt in B must not receive A's attachments or referenceUrl.
      await useCodesignStore.getState().sendPrompt({ prompt: 'Prompt for B' });
      expect(generate).toHaveBeenCalledWith(
        expect.objectContaining({
          designId: 'b',
          attachments: [],
        }),
      );
      expect(generate.mock.calls[0]?.[0]).not.toHaveProperty('referenceUrl');

      // Set B-specific context, then switch back to A: A's context is restored.
      useCodesignStore.getState().setReferenceUrl('https://design-b.example/ref');
      await useCodesignStore.getState().switchDesign('a');
      expect(useCodesignStore.getState().inputFiles).toEqual([
        { path: 'references/spec-a.md', name: 'spec-a.md', size: 120 },
      ]);
      expect(useCodesignStore.getState().referenceUrl).toBe('https://design-a.example/ref');

      // Creating a new design starts with empty context while preserving A's saved context.
      await useCodesignStore.getState().createNewDesign();
      expect(useCodesignStore.getState().currentDesignId).toBe('c');
      expect(useCodesignStore.getState().inputFiles).toEqual([]);
      expect(useCodesignStore.getState().referenceUrl).toBe('');

      // Switching back to B restores B's saved referenceUrl.
      await useCodesignStore.getState().switchDesign('b');
      expect(useCodesignStore.getState().referenceUrl).toBe('https://design-b.example/ref');
    });

    it('guards async attachment imports to their originating design when switching mid-import', async () => {
      const designA = makeDesign('a');
      const designB = makeDesign('b');
      const pendingImport =
        deferred<
          Array<{
            path: string;
            absolutePath: string;
            name: string;
            size: number;
            mediaType: string;
            kind: 'reference';
            source: 'composer';
          }>
        >();

      vi.stubGlobal('window', {
        codesign: {
          files: {
            importToWorkspace: vi.fn(() => pendingImport.promise),
          },
          chat: mockChatApi(),
          comments: mockCommentsApi(),
          snapshots: {
            list: vi.fn(async () => []),
          },
        },
        setTimeout,
      });

      useCodesignStore.setState({
        designs: [designA, designB],
        currentDesignId: 'a',
      });

      const importPromise = useCodesignStore.getState().importFilesToWorkspace({
        source: 'composer',
        files: [{ path: '/external/a.png', name: 'a.png', size: 42 }],
        attach: true,
      });

      // User switches to Design B before import finishes.
      await useCodesignStore.getState().switchDesign('b');
      expect(useCodesignStore.getState().currentDesignId).toBe('b');

      pendingImport.resolve([
        {
          path: 'references/a.png',
          absolutePath: '/tmp/workspaces/a/references/a.png',
          name: 'a.png',
          size: 42,
          mediaType: 'image/png',
          kind: 'reference',
          source: 'composer',
        },
      ]);
      await importPromise;

      // Design B must not receive Design A's imported attachment.
      expect(useCodesignStore.getState().inputFiles).toEqual([]);

      // Switching back to Design A shows the attachment that belongs to A.
      await useCodesignStore.getState().switchDesign('a');
      expect(useCodesignStore.getState().inputFiles).toEqual([
        { path: 'references/a.png', name: 'a.png', size: 42 },
      ]);
    });

    it('clears originating design attachments after send even if the user switched away during history load', async () => {
      const designA = makeDesign('a');
      const designB = makeDesign('b');
      const historyA = deferred<unknown[]>();

      vi.stubGlobal('window', {
        codesign: {
          generate: vi.fn(async () => ({ artifacts: [], message: 'Done' })),
          chat: {
            ...mockChatApi(),
            list: vi.fn((designId: string) =>
              designId === 'a' ? historyA.promise : Promise.resolve([]),
            ),
          },
          comments: mockCommentsApi(),
          snapshots: {
            list: vi.fn(async () => []),
          },
        },
        setTimeout,
      });

      useCodesignStore.setState({
        designs: [designA, designB],
        currentDesignId: 'a',
        inputFiles: [{ path: 'references/sent.md', name: 'sent.md', size: 10 }],
      });

      const runA = useCodesignStore.getState().sendPrompt({ prompt: 'Use sent file' });
      await Promise.resolve();

      await useCodesignStore.getState().switchDesign('b');
      useCodesignStore.getState().attachImportedFiles([
        {
          path: 'references/keep-b.md',
          absolutePath: '/tmp/workspaces/b/references/keep-b.md',
          name: 'keep-b.md',
          size: 20,
          mediaType: 'text/markdown',
          kind: 'reference',
          source: 'composer',
        },
      ]);

      historyA.resolve([]);
      await runA;

      // B keeps its own file.
      expect(useCodesignStore.getState().inputFiles).toEqual([
        { path: 'references/keep-b.md', name: 'keep-b.md', size: 20 },
      ]);

      // Returning to A must not resurrect the already-submitted file.
      await useCodesignStore.getState().switchDesign('a');
      expect(useCodesignStore.getState().inputFiles).toEqual([]);
    });
  });

  describe('#39 cold and warm hydration freshness', () => {
    it('does not let delayed cold snapshot hydration overwrite live streamed preview or user-opened tabs', async () => {
      const designA = makeDesign('a');
      const designB = makeDesign('b');
      const snapshotsB = deferred<Array<{ id: string; artifactSource: string }>>();

      vi.stubGlobal('window', {
        codesign: {
          chat: mockChatApi(),
          comments: mockCommentsApi(),
          snapshots: {
            list: vi.fn((id: string) => (id === 'b' ? snapshotsB.promise : Promise.resolve([]))),
          },
        },
        setTimeout,
      });

      useCodesignStore.setState({
        designs: [designA, designB],
        currentDesignId: 'a',
        previewSource: '<html>A</html>',
        previewSourceByDesign: { a: '<html>A</html>' },
        recentDesignIds: ['a'],
        generationByDesign: { b: { generationId: 'gen-b', stage: 'streaming' } },
      });

      // Cold-select generating design B while snapshots.list is delayed.
      await useCodesignStore.getState().switchDesign('b');
      expect(useCodesignStore.getState().currentDesignId).toBe('b');
      expect(useCodesignStore.getState().previewSource).toBeNull();

      // Newer live content streams in and user opens a file tab.
      const liveSource =
        'function App(){ return <main>Live streamed B</main>; }\nReactDOM.createRoot(document.getElementById("root")).render(<App/>);';
      useCodesignStore.getState().setPreviewSourceFromAgent({ designId: 'b', content: liveSource });
      useCodesignStore.getState().openCanvasFileTab('styles.css');

      // Delayed older snapshot resolves — must NOT clobber live preview or user tabs.
      snapshotsB.resolve([{ id: 'snap-old', artifactSource: '<html>Stale old snapshot</html>' }]);
      await vi.waitFor(() => {
        expect(useCodesignStore.getState().previewSource).toBe(liveSource);
      });
      await new Promise((r) => setTimeout(r, 10));

      const state = useCodesignStore.getState();
      expect(state.previewSource).toBe(liveSource);
      expect(state.previewSourceByDesign['b']).toBe(liveSource);
      expect(state.canvasTabs).toEqual([{ kind: 'files' }, { kind: 'file', path: 'styles.css' }]);
      expect(state.activeCanvasTab).toBe(1);
    });

    it('preserves user-opened tabs when cold hydration loads preview without newer live source', async () => {
      const designA = makeDesign('a');
      const designB = makeDesign('b');
      const snapshotsB = deferred<Array<{ id: string; artifactSource: string }>>();

      vi.stubGlobal('window', {
        codesign: {
          chat: mockChatApi(),
          comments: mockCommentsApi(),
          snapshots: {
            list: vi.fn((id: string) => (id === 'b' ? snapshotsB.promise : Promise.resolve([]))),
          },
        },
        setTimeout,
      });

      useCodesignStore.setState({
        designs: [designA, designB],
        currentDesignId: 'a',
      });

      await useCodesignStore.getState().switchDesign('b');
      useCodesignStore.getState().openCanvasFileTab('DESIGN.md');

      snapshotsB.resolve([{ id: 'snap-b', artifactSource: '<html>Loaded B</html>' }]);
      await vi.waitFor(() => {
        expect(useCodesignStore.getState().previewSource).toBe('<html>Loaded B</html>');
      });

      expect(useCodesignStore.getState().canvasTabs).toEqual([
        { kind: 'files' },
        { kind: 'file', path: 'DESIGN.md' },
      ]);
      expect(useCodesignStore.getState().activeCanvasTab).toBe(1);
    });

    it('does not let delayed warm background refresh overwrite newer streamed preview or user tabs', async () => {
      const designA = makeDesign('a');
      const designB = makeDesign('b');
      const snapshotsB = deferred<Array<{ id: string; artifactSource: string }>>();

      vi.stubGlobal('window', {
        codesign: {
          chat: mockChatApi(),
          comments: mockCommentsApi(),
          snapshots: {
            list: vi.fn((id: string) => (id === 'b' ? snapshotsB.promise : Promise.resolve([]))),
          },
        },
        setTimeout,
      });

      useCodesignStore.setState({
        designs: [designA, designB],
        currentDesignId: 'a',
        previewSource: '<html>A</html>',
        previewSourceByDesign: { a: '<html>A</html>', b: '<html>Cached B</html>' },
        recentDesignIds: ['a', 'b'],
      });

      // Warm-select cached design B.
      await useCodesignStore.getState().switchDesign('b');
      expect(useCodesignStore.getState().previewSource).toBe('<html>Cached B</html>');

      // Live stream updates B and user opens another tab while background refresh is pending.
      useCodesignStore
        .getState()
        .setPreviewSourceFromAgent({ designId: 'b', content: '<html>Live B v2</html>' });
      useCodesignStore.getState().openCanvasFileTab('tokens.css');

      snapshotsB.resolve([{ id: 'snap-old-b', artifactSource: '<html>Older snapshot B</html>' }]);
      await new Promise((r) => setTimeout(r, 10));

      const state = useCodesignStore.getState();
      expect(state.previewSource).toBe('<html>Live B v2</html>');
      expect(state.previewSourceByDesign['b']).toBe('<html>Live B v2</html>');
      expect(state.canvasTabs).toEqual([
        { kind: 'files' },
        { kind: 'file', path: 'index.html' },
        { kind: 'file', path: 'tokens.css' },
      ]);
      expect(state.activeCanvasTab).toBe(2);
    });
  });

  describe('#41 softDeleteDesign skips hidden editors, evicts cache, and respects concurrent switch', () => {
    it('skips hidden design-system editors and evicts deleted design cache entries', async () => {
      const designA = makeDesign('a');
      const hiddenEditor = makeDesign('sys-editor', { designSystemId: 'brand-kit-1' });
      const designB = makeDesign('b');
      const listDesigns = vi.fn(async () => [hiddenEditor, designB]);

      vi.stubGlobal('window', {
        codesign: {
          chat: mockChatApi(),
          comments: mockCommentsApi(),
          snapshots: {
            softDeleteDesign: vi.fn(async () => {}),
            listDesigns,
            list: vi.fn(async () => []),
          },
        },
        setTimeout,
      });

      useCodesignStore.setState({
        designs: [designA, hiddenEditor, designB],
        currentDesignId: 'a',
        previewSource: '<html>A</html>',
        previewSourceByDesign: { a: '<html>A</html>', b: '<html>B</html>' },
        recentDesignIds: ['a', 'b'],
        inputFiles: [{ path: 'a.md', name: 'a.md', size: 1 }],
        referenceUrl: 'https://a.example',
        inputFilesByDesign: { a: [{ path: 'a.md', name: 'a.md', size: 1 }] },
        referenceUrlByDesign: { a: 'https://a.example' },
        composerDrafts: { a: 'draft a', b: 'draft b' },
      });

      await useCodesignStore.getState().softDeleteDesign('a');

      const state = useCodesignStore.getState();
      // Must skip hiddenEditor and pick visible design B.
      expect(state.currentDesignId).toBe('b');
      expect(state.previewSourceByDesign['a']).toBeUndefined();
      expect(state.recentDesignIds).not.toContain('a');
      expect(state.inputFilesByDesign['a']).toBeUndefined();
      expect(state.referenceUrlByDesign['a']).toBeUndefined();
      expect(state.composerDrafts['a']).toBeUndefined();
    });

    it('creates a new design when only hidden design-system editors remain after deletion', async () => {
      const designA = makeDesign('a');
      const hiddenEditor = makeDesign('sys-editor', { designSystemId: 'brand-kit-1' });
      const created = makeDesign('fresh-1', { name: 'Untitled design 1' });
      const createDesign = vi.fn(async () => created);

      vi.stubGlobal('window', {
        codesign: {
          chat: mockChatApi(),
          comments: mockCommentsApi(),
          snapshots: {
            softDeleteDesign: vi.fn(async () => {}),
            listDesigns: vi
              .fn()
              .mockResolvedValueOnce([hiddenEditor])
              .mockResolvedValueOnce([created, hiddenEditor]),
            createDesign,
            list: vi.fn(async () => []),
          },
        },
        setTimeout,
      });

      useCodesignStore.setState({
        designs: [designA, hiddenEditor],
        currentDesignId: 'a',
        previewSource: '<html>A</html>',
        previewSourceByDesign: { a: '<html>A</html>' },
        recentDesignIds: ['a'],
      });

      await useCodesignStore.getState().softDeleteDesign('a');

      expect(createDesign).toHaveBeenCalledTimes(1);
      expect(useCodesignStore.getState().currentDesignId).toBe('fresh-1');
      expect(useCodesignStore.getState().previewSourceByDesign['a']).toBeUndefined();
    });

    it('respects an active selection change made while awaiting loadDesigns during deletion', async () => {
      const designA = makeDesign('a');
      const designB = makeDesign('b');
      const designC = makeDesign('c');
      const pendingListDesigns = deferred<Design[]>();

      vi.stubGlobal('window', {
        codesign: {
          chat: mockChatApi(),
          comments: mockCommentsApi(),
          snapshots: {
            softDeleteDesign: vi.fn(async () => {}),
            listDesigns: vi.fn(() => pendingListDesigns.promise),
            list: vi.fn(async () => []),
          },
        },
        setTimeout,
      });

      useCodesignStore.setState({
        designs: [designA, designB, designC],
        currentDesignId: 'a',
        previewSource: '<html>A</html>',
        previewSourceByDesign: { a: '<html>A</html>', c: '<html>C</html>' },
        recentDesignIds: ['a', 'c'],
      });

      const deletePromise = useCodesignStore.getState().softDeleteDesign('a');
      // Wait for softDeleteDesign IPC to finish so loadDesigns() is in flight.
      await Promise.resolve();
      await Promise.resolve();

      // User explicitly switches to design C while loadDesigns() is pending.
      await useCodesignStore.getState().switchDesign('c');
      expect(useCodesignStore.getState().currentDesignId).toBe('c');

      // loadDesigns() resolves with B first, then C. Deletion must NOT override C!
      pendingListDesigns.resolve([designB, designC]);
      await deletePromise;

      const state = useCodesignStore.getState();
      expect(state.currentDesignId).toBe('c');
      expect(state.previewSource).toBe('<html>C</html>');
      expect(state.previewSourceByDesign['a']).toBeUndefined();
      expect(state.recentDesignIds).not.toContain('a');
    });
  });
});
