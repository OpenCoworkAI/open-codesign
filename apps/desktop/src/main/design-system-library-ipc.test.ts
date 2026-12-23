import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Design, LibraryDesignSystemDetail } from '@open-codesign/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DesignSystemLibrary } from './design-system-library';
import {
  getDesignSystemLibrary,
  registerDesignSystemLibraryBusyCheck,
  registerDesignSystemLibraryIpc,
} from './design-system-library-ipc';
import { defaultDesignMd } from './design-system-sample';
import { app } from './electron-runtime';
import { resolveBundledTemplatesDir } from './ensure-user-templates';
import { getDesign, initInMemoryDb, listSnapshots } from './snapshots-db';

type Handler = (event: unknown, raw: unknown) => Promise<unknown>;
const handlers = vi.hoisted(() => new Map<string, Handler>());
vi.mock('./electron-runtime', () => ({
  app: { getPath: vi.fn() },
  dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  ipcMain: { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) },
}));
vi.mock('./logger', () => ({
  getLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));
vi.mock('./ensure-user-templates', async (importOriginal) => {
  const original = await importOriginal<typeof import('./ensure-user-templates')>();
  return { ...original, resolveBundledTemplatesDir: vi.fn(original.resolveBundledTemplatesDir) };
});

describe('design system IPC', () => {
  let root: string;
  let library: DesignSystemLibrary;
  const preview = vi.fn();
  const db = initInMemoryDb();
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'system-ipc-'));
    vi.mocked(app.getPath).mockReturnValue(root);
    vi.mocked(resolveBundledTemplatesDir).mockClear();
    for (const slug of ['ibm', 'vercel', 'stripe']) {
      await mkdir(path.join(root, 'brands', slug), { recursive: true });
      await writeFile(path.join(root, 'brands', slug, 'DESIGN.md'), defaultDesignMd(slug));
    }
    library = new DesignSystemLibrary({
      root: path.join(root, 'library'),
      builtinRoot: path.join(root, 'brands'),
    });
    preview.mockReset().mockResolvedValue({
      ok: true,
      screenshot: 'data:image/png;base64,eA==',
      consoleErrors: [],
      assetErrors: [],
      externalRequestsAttempted: 0,
      boardCheck: {
        visibleRootContent: true,
        rootVisibleElements: 12,
        rootHeight: 720,
        rootTextLength: 240,
        rootVisualElements: 4,
        hasCanvas: true,
        canvasWidth: 1200,
        canvasHeight: 700,
        anchorCount: 8,
        anchorKeys: ['colors.background', 'colors.accent'],
        interactiveAttempted: true,
        interactiveOk: true,
      },
      metrics: { nodes: 10, width: 1280, height: 800, loadMs: 1 },
    });
    handlers.clear();
    registerDesignSystemLibraryIpc(db, library, preview);
  });
  afterEach(async () => {
    vi.mocked(resolveBundledTemplatesDir).mockReset();
    await rm(root, { recursive: true, force: true });
  });
  async function call(action: string, payload: Record<string, unknown> = {}): Promise<unknown> {
    const handler = handlers.get(`design-systems:v1:${action}`);
    if (!handler) throw new Error(`Missing ${action}`);
    return handler(null, { schemaVersion: 1, ...payload });
  }
  it('opens a persistent editor session with an initial snapshot for element comments', async () => {
    const detail = (await call('create', { name: 'My system' })) as LibraryDesignSystemDetail;
    const editor = (await call('edit', { id: detail.system.id })) as Design;
    expect(editor.designSystemId).toBe(detail.system.id);
    expect(path.resolve(editor.workspacePath ?? '')).toBe(
      path.resolve(detail.system.workspacePath),
    );
    expect(listSnapshots(db, editor.id)).toHaveLength(1);
    expect(((await call('edit', { id: detail.system.id })) as Design).id).toBe(editor.id);
    expect(getDesign(db, editor.id)?.designSystemId).toBe(detail.system.id);
  });
  it('never edits built-in references', async () => {
    await expect(call('edit', { id: 'builtin:ibm' })).rejects.toThrow();
  });
  it('registers handlers without resolving optional template resources at startup', () => {
    handlers.clear();
    expect(() => registerDesignSystemLibraryIpc(db)).not.toThrow();
    expect(resolveBundledTemplatesDir).not.toHaveBeenCalled();
    expect(handlers.size).toBe(11);
    expect(handlers.has('design-systems:v1:list')).toBe(true);
    expect(handlers.has('design-systems:v1:reset-sample')).toBe(true);
  });
  it('limits missing-template failures to library requests and can recover on the next request', async () => {
    handlers.clear();
    vi.mocked(resolveBundledTemplatesDir).mockReturnValue(null);
    let continuedStartup = false;
    expect(() => {
      registerDesignSystemLibraryIpc(db);
      continuedStartup = true;
    }).not.toThrow();
    expect(continuedStartup).toBe(true);
    expect(resolveBundledTemplatesDir).not.toHaveBeenCalled();
    await expect(call('list')).rejects.toMatchObject({ code: 'IPC_NOT_FOUND' });
    expect(handlers.size).toBe(11);
    vi.mocked(resolveBundledTemplatesDir).mockReturnValue(path.resolve('resources/templates'));
    const manifest = JSON.parse(
      await readFile(path.resolve('resources/templates/brand-refs/manifest.json'), 'utf8'),
    ) as { brands: Array<{ slug: string }> };
    const systems = (await call('list')) as Array<{ id: string }>;
    expect(systems.map((system) => system.id)).toEqual(
      manifest.brands.map((brand) => `builtin:${brand.slug}`),
    );
    expect(systems).toHaveLength(25);
  });
  it('uses current bundled built-ins without replacing an existing user-owned reference', async () => {
    vi.mocked(app.getPath).mockReturnValue(root);
    const oldPath = path.join(root, 'templates', 'brand-refs', 'ibm', 'DESIGN.md');
    const legacy = '---\nname: Old IBM\ntypography:\n  display:\n    weight: 300\n---\n';
    await mkdir(path.dirname(oldPath), { recursive: true });
    await writeFile(oldPath, legacy);
    const current = getDesignSystemLibrary();
    expect(current.root).toBe(path.join(root, 'design-systems'));
    expect(current.builtinRoot).toBe(path.resolve('resources/templates/brand-refs'));
    const system = await current.get('builtin:ibm');
    expect(system.system.status).toBe('ready');
    expect(system.designMd).toContain('fontWeight: 300');
    expect(await readFile(oldPath, 'utf8')).toBe(legacy);
  });
  it('marks only successful fresh previews usable and retains failures as drafts', async () => {
    const detail = await library.create({ name: 'Preview' });
    const valid = (await call('validate', { id: detail.system.id })) as LibraryDesignSystemDetail;
    expect(valid.system.status).toBe('ready');
    expect(valid.system.thumbnail).toContain('data:image/png');
    preview.mockResolvedValueOnce({
      ok: false,
      reason: 'Broken preview',
      consoleErrors: [],
      assetErrors: [],
      metrics: { nodes: 0, width: 0, height: 0, loadMs: 0 },
    });
    const invalid = (await call('validate', { id: detail.system.id })) as LibraryDesignSystemDetail;
    expect(invalid.system.status).toBe('draft');
    expect(invalid.system.issues.join(' ')).toContain('Broken preview');
    expect(await readFile(path.join(detail.system.workspacePath, 'DESIGN.md'), 'utf8')).toContain(
      'Preview',
    );
  });
  it('rejects invalid payloads before filesystem actions', async () => {
    await expect(call('get', { id: '../escape' })).rejects.toThrow();
    await expect(call('create', { name: 42 })).rejects.toThrow();
  });

  it('validates with boardProbe and disableRemoteFonts, separating fatal issues from non-blocking warnings', async () => {
    const detail = await library.create({ name: 'Probed' });
    preview.mockResolvedValueOnce({
      ok: true,
      screenshot: 'data:image/png;base64,eA==',
      consoleErrors: [
        { level: 'log', message: 'debug trace' },
        { level: 'warn', message: 'minor warning' },
      ],
      assetErrors: [],
      externalRequestsAttempted: 0,
      warnings: ['layout probe note'],
      layoutIssues: [
        {
          check: 'low-contrast',
          viewportWidth: 1280,
          selector: '.badge',
          message: 'contrast below 4.5',
        },
      ],
      boardCheck: {
        visibleRootContent: true,
        rootVisibleElements: 6,
        rootHeight: 600,
        rootTextLength: 80,
        rootVisualElements: 2,
        hasCanvas: false,
        canvasWidth: 0,
        canvasHeight: 0,
        anchorCount: 0,
        anchorKeys: [],
        interactiveAttempted: false,
        interactiveOk: true,
      },
      metrics: { nodes: 8, width: 1280, height: 960, loadMs: 1 },
    });

    const validated = (await call('validate', {
      id: detail.system.id,
    })) as LibraryDesignSystemDetail;
    expect(preview).toHaveBeenCalledWith(
      expect.objectContaining({ boardProbe: true, disableRemoteFonts: true }),
    );
    expect(validated.system.status).toBe('ready');
    expect(validated.system.issues).toEqual([]);
    expect(validated.system.warnings?.join('\n')).toContain('minor warning');
    expect(validated.system.warnings?.join('\n')).toContain('data-design-system-canvas');
    expect(validated.system.warnings?.join('\n')).toContain('data-design-system');
    expect(validated.system.warnings?.join('\n')).toContain('low-contrast');

    preview.mockResolvedValueOnce({
      ok: false,
      reason: 'Design system board rendered no visible content inside #root',
      consoleErrors: [],
      assetErrors: [],
      externalRequestsAttempted: 2,
      boardCheck: {
        visibleRootContent: false,
        rootVisibleElements: 0,
        rootHeight: 0,
        rootTextLength: 0,
        rootVisualElements: 0,
        hasCanvas: false,
        canvasWidth: 0,
        canvasHeight: 0,
        anchorCount: 0,
        anchorKeys: [],
        interactiveAttempted: false,
        interactiveOk: true,
      },
      metrics: { nodes: 4, width: 1280, height: 960, loadMs: 1 },
    });
    const failed = (await call('validate', { id: detail.system.id })) as LibraryDesignSystemDetail;
    expect(failed.system.status).toBe('draft');
    expect(failed.system.issues.join('\n')).toContain('#root');
    expect(failed.system.issues.join('\n')).toContain('external network request');
  });

  it('resets custom samples via IPC, respects busy check, and updates editor snapshots', async () => {
    const detail = await library.create({ name: 'Editable' });
    const editor = (await call('edit', { id: detail.system.id })) as Design;
    await writeFile(
      path.join(detail.system.workspacePath, 'App.jsx'),
      'function App() { return <div data-design-system-canvas>Custom</div>; }',
    );
    const customized = await library.get(detail.system.id);
    expect(customized.system.sampleMode).toBe('custom');

    const unregBusy = registerDesignSystemLibraryBusyCheck((designId) => designId === editor.id);
    try {
      await expect(
        call('reset-sample', {
          id: detail.system.id,
          expectedFingerprint: customized.fingerprint,
        }),
      ).rejects.toMatchObject({ code: 'IPC_CONFLICT' });
    } finally {
      unregBusy();
    }

    const beforeCount = listSnapshots(db, editor.id).length;
    const reset = (await call('reset-sample', {
      id: detail.system.id,
      expectedFingerprint: customized.fingerprint,
    })) as LibraryDesignSystemDetail;
    expect(reset.system.sampleMode).toBe('generated');
    expect(listSnapshots(db, editor.id)).toHaveLength(beforeCount + 1);
  });
});
