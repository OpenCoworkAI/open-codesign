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
});
