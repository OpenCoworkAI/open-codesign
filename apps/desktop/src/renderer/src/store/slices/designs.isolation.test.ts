import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCodesignStore } from '../../store';

describe('designs slice isolation & warm-cache tab inference', () => {
  const htmlDoc = '<!DOCTYPE html><html><body><canvas id="stage"></canvas></body></html>';
  const jsxDoc = 'export default function App() { return <main>Poster</main>; }';

  beforeEach(() => {
    const mockCodesign = {
      snapshots: {
        listDesigns: vi.fn(async () => [
          {
            schemaVersion: 1 as const,
            id: 'design-jsx',
            name: 'Poster',
            createdAt: '2026-12-16T00:00:00Z',
            updatedAt: '2026-12-16T00:00:00Z',
            thumbnailText: null,
            deletedAt: null,
            workspacePath: '/tmp/poster',
          },
          {
            schemaVersion: 1 as const,
            id: 'design-html',
            name: 'Pinball Game',
            createdAt: '2026-12-16T00:01:00Z',
            updatedAt: '2026-12-16T00:01:00Z',
            thumbnailText: null,
            deletedAt: null,
            workspacePath: '/tmp/game',
          },
        ]),
        list: vi.fn(async (id: string) => [
          {
            id: `snap-${id}`,
            designId: id,
            artifactSource: id === 'design-html' ? htmlDoc : jsxDoc,
            createdAt: 10,
          },
        ]),
        createDesign: vi.fn(async (name: string) => ({
          schemaVersion: 1 as const,
          id: 'design-new',
          name,
          createdAt: '2026-12-16T00:02:00Z',
          updatedAt: '2026-12-16T00:02:00Z',
          thumbnailText: null,
          deletedAt: null,
          workspacePath: '/tmp/new',
        })),
      },
      files: {
        read: vi.fn(async (id: string, filePath: string) => {
          if (id === 'design-html' && filePath === 'index.html') {
            return { path: 'index.html', content: htmlDoc };
          }
          if (id === 'design-jsx' && filePath === 'App.jsx') {
            return { path: 'App.jsx', content: jsxDoc };
          }
          throw new Error('ENOENT');
        }),
      },
      chat: {
        list: vi.fn(async () => []),
        seedFromSnapshots: vi.fn(async () => undefined),
      },
      comments: {
        list: vi.fn(async () => []),
      },
    };
    Object.defineProperty(globalThis, 'window', {
      value: { codesign: mockCodesign },
      configurable: true,
      writable: true,
    });

    useCodesignStore.setState({
      designs: [
        {
          schemaVersion: 1 as const,
          id: 'design-jsx',
          name: 'Poster',
          createdAt: '2026-12-16T00:00:00Z',
          updatedAt: '2026-12-16T00:00:00Z',
          thumbnailText: null,
          deletedAt: null,
          workspacePath: '/tmp/poster',
        },
        {
          schemaVersion: 1 as const,
          id: 'design-html',
          name: 'Pinball Game',
          createdAt: '2026-12-16T00:01:00Z',
          updatedAt: '2026-12-16T00:01:00Z',
          thumbnailText: null,
          deletedAt: null,
          workspacePath: '/tmp/game',
        },
      ],
      currentDesignId: 'design-jsx',
      previewSource: jsxDoc,
      previewSourceByDesign: {
        'design-jsx': jsxDoc,
        'design-html': htmlDoc,
      },
      recentDesignIds: ['design-jsx', 'design-html'],
      lastUsage: { inputTokens: 12000, outputTokens: 4608, costUsd: 0 },
      canvasTabs: [{ kind: 'files' }, { kind: 'file', path: 'App.jsx' }],
      activeCanvasTab: 0,
      generationByDesign: {},
    });
  });

  it('infers index.html instead of phantom App.jsx tab on warm-cache switch and resets lastUsage', async () => {
    await useCodesignStore.getState().switchDesign('design-html');

    const state = useCodesignStore.getState();
    expect(state.currentDesignId).toBe('design-html');
    expect(state.lastUsage).toBeNull();
    expect(state.canvasTabs).toEqual([{ kind: 'files' }, { kind: 'file', path: 'index.html' }]);
  });

  it('clears lastUsage when creating a new design', async () => {
    useCodesignStore.setState({
      lastUsage: { inputTokens: 20000, outputTokens: 78, costUsd: 0 },
    });

    await useCodesignStore.getState().createNewDesign('Fresh Design');

    const state = useCodesignStore.getState();
    expect(state.currentDesignId).toBe('design-new');
    expect(state.lastUsage).toBeNull();
  });

  function createDeferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((res) => {
      resolve = res;
    });
    return { promise, resolve };
  }

  function makeSnapshot(id: string, designId: string, artifactSource: string) {
    return {
      schemaVersion: 1 as const,
      id,
      designId,
      parentId: null,
      type: 'initial' as const,
      prompt: null,
      artifactType: 'html' as const,
      artifactSource,
      createdAt: '2026-12-16T00:00:00Z',
    };
  }

  function makeFileRead(path: string, content: string) {
    return {
      kind: 'text' as const,
      path,
      content,
      size: content.length,
      updatedAt: '2026-12-16T00:00:00Z',
    };
  }

  it('drops a stale refresh response after an A -> B -> A round trip', async () => {
    const firstVisit = createDeferred<Array<ReturnType<typeof makeSnapshot>>>();

    const api = window.codesign;
    if (!api) throw new Error('Missing mock API');
    let jsxCalls = 0;
    api.snapshots.list = vi.fn(async (id: string) => {
      if (id === 'design-jsx') {
        jsxCalls += 1;
        if (jsxCalls === 1) return firstVisit.promise;
        return [makeSnapshot('snap-jsx-new', id, jsxDoc)];
      }
      return [makeSnapshot('snap-html', id, htmlDoc)];
    });

    // First visit triggers a slow refresh on design-jsx, then user switches A -> B -> A.
    await useCodesignStore.getState().switchDesign('design-jsx');
    await useCodesignStore.getState().switchDesign('design-html');
    await useCodesignStore.getState().switchDesign('design-jsx');
    await Promise.resolve();
    await Promise.resolve();

    // Now the stale first refresh resolves with outdated HTML content.
    firstVisit.resolve([makeSnapshot('snap-jsx-old', 'design-jsx', htmlDoc)]);
    await new Promise((resolve) => setTimeout(resolve, 0));

    const state = useCodesignStore.getState();
    expect(state.currentDesignId).toBe('design-jsx');
    expect(state.previewSource).toBe(jsxDoc);
    expect(state.canvasTabs).toEqual([{ kind: 'files' }, { kind: 'file', path: 'App.jsx' }]);
  });

  it('repairs inferred tab path on same-content background refresh only when no extra tabs exist', async () => {
    const api = window.codesign;
    if (!api) throw new Error('Missing mock API');

    api.snapshots.list = vi.fn(async () => []);
    api.files.read = vi.fn(async (_id: string, filePath: string) => {
      if (filePath === 'index.html') {
        return makeFileRead('custom-entry.html', htmlDoc);
      }
      throw new Error('ENOENT');
    });

    // Without extra tabs: inferred index.html tab is replaced by resolved custom-entry.html.
    await useCodesignStore.getState().switchDesign('design-html');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(useCodesignStore.getState().canvasTabs).toEqual([
      { kind: 'files' },
      { kind: 'file', path: 'custom-entry.html' },
    ]);

    // With an extra user tab opened before background refresh resolves: preserve user tabs.
    const deferredRead = createDeferred<ReturnType<typeof makeFileRead>>();
    api.files.read = vi.fn((_id: string, filePath: string) => {
      if (filePath === 'index.html') {
        return deferredRead.promise;
      }
      return Promise.reject(new Error('ENOENT'));
    });

    await useCodesignStore.getState().switchDesign('design-jsx');
    await useCodesignStore.getState().switchDesign('design-html');
    await new Promise((resolve) => setTimeout(resolve, 0));
    useCodesignStore.setState({
      canvasTabs: [
        { kind: 'files' },
        { kind: 'file', path: 'index.html' },
        { kind: 'file', path: 'styles.css' },
      ],
    });
    deferredRead.resolve(makeFileRead('custom-entry.html', htmlDoc));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(useCodesignStore.getState().canvasTabs).toEqual([
      { kind: 'files' },
      { kind: 'file', path: 'index.html' },
      { kind: 'file', path: 'styles.css' },
    ]);
  });

  it('does not overwrite viewed design lastUsage when a deferred background generate IPC resolves', async () => {
    type GenerateResult = {
      artifacts: Array<{ type?: string; content: string; entryPath?: string }>;
      message: string;
      inputTokens: number;
      outputTokens: number;
      costUsd: number;
    };
    const deferredGenerate = createDeferred<GenerateResult>();

    const api = window.codesign;
    if (!api) throw new Error('Missing mock API');
    Object.assign(api, {
      generate: vi.fn(() => deferredGenerate.promise),
      generationStatus: vi.fn(async () => ({ schemaVersion: 1, running: [] })),
      chat: {
        ...api.chat,
        append: vi.fn(async (input: { designId: string; kind: string; payload: unknown }) => ({
          id: `${input.kind}-1`,
          designId: input.designId,
          kind: input.kind,
          payload: input.payload,
          createdAt: '2026-12-16T00:00:00Z',
          seq: 1,
        })),
      },
      snapshots: {
        ...api.snapshots,
        create: vi.fn(async () => makeSnapshot('snap-created', 'design-jsx', jsxDoc)),
        setThumbnail: vi.fn(async () => undefined),
      },
    });

    useCodesignStore.setState({
      config: {
        hasKey: true,
        provider: 'anthropic',
        modelPrimary: 'claude-sonnet-4-6',
        baseUrl: null,
        designSystem: null,
      },
      configLoaded: true,
    });

    const pendingRun = useCodesignStore.getState().sendPrompt({ prompt: 'Refine poster' });
    await Promise.resolve();
    await Promise.resolve();

    // User switches away to design-html and sees design-html's own usage.
    await useCodesignStore.getState().switchDesign('design-html');
    const htmlUsage = { inputTokens: 321, outputTokens: 99, costUsd: 0.02 };
    useCodesignStore.setState({ lastUsage: htmlUsage });

    // Background design-jsx generation resolves via IPC.
    deferredGenerate.resolve({
      artifacts: [{ content: jsxDoc, entryPath: 'App.jsx' }],
      message: 'Updated poster',
      inputTokens: 9999,
      outputTokens: 1111,
      costUsd: 0.5,
    });
    await pendingRun;

    expect(useCodesignStore.getState().currentDesignId).toBe('design-html');
    expect(useCodesignStore.getState().lastUsage).toEqual(htmlUsage);
  });
});
