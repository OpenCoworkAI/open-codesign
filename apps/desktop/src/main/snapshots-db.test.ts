import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  createDesign,
  createSnapshot,
  getDesign,
  initInMemoryDb,
  initSnapshotsDb,
  listDesigns,
  listDiagnosticEvents,
  listSnapshots,
  recordDiagnosticEvent,
  touchDesignActivity,
  updateDesignPreview,
  updateDesignWorkspace,
  upsertDesignFile,
} from './snapshots-db';
import { normalizeWorkspacePath } from './workspace-path';

describe('json design store', () => {
  it('persists designs and snapshots without a native database binding', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'codesign-json-store-'));
    try {
      const storePath = path.join(root, 'design-store.json');
      const db = initSnapshotsDb(storePath);
      const design = createDesign(db, 'Workspace-first design');
      updateDesignWorkspace(db, design.id, root);
      const snapshot = createSnapshot(db, {
        designId: design.id,
        parentId: null,
        type: 'initial',
        prompt: 'make a landing page',
        artifactType: 'html',
        artifactSource: '<main>Hello</main>',
      });

      const reopened = initSnapshotsDb(storePath);
      expect(getDesign(reopened, design.id)?.workspacePath).toBe(normalizeWorkspacePath(root));
      expect(listDesigns(reopened).map((row) => row.id)).toEqual([design.id]);
      expect(listSnapshots(reopened, design.id).map((row) => row.id)).toEqual([snapshot.id]);
      await expect(readFile(storePath, 'utf8')).resolves.toContain('Workspace-first design');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('deduplicates diagnostic events in the same short window', () => {
    const db = initInMemoryDb();
    const first = recordDiagnosticEvent(
      db,
      {
        level: 'error',
        code: 'TEST',
        scope: 'unit',
        runId: undefined,
        fingerprint: 'fp',
        message: 'boom',
        stack: undefined,
        transient: false,
      },
      () => 1_000,
    );
    const second = recordDiagnosticEvent(
      db,
      {
        level: 'error',
        code: 'TEST',
        scope: 'unit',
        runId: undefined,
        fingerprint: 'fp',
        message: 'boom again',
        stack: undefined,
        transient: true,
      },
      () => 1_100,
    );

    expect(second).toBe(first);
    expect(listDiagnosticEvents(db, { includeTransient: true })).toMatchObject([
      { id: first, count: 2, transient: true },
    ]);
  });

  it('sorts designs by explicit activity time without moving timestamps backward', () => {
    const db = initInMemoryDb();
    const first = createDesign(db, 'First');
    const second = createDesign(db, 'Second');

    touchDesignActivity(db, first.id, '2099-01-01T00:00:00.000Z');
    touchDesignActivity(db, first.id, '2000-01-01T00:00:00.000Z');

    expect(getDesign(db, first.id)?.updatedAt).toBe('2099-01-01T00:00:00.000Z');
    expect(listDesigns(db).map((design) => design.id)).toEqual([first.id, second.id]);
  });

  it('touches design activity when workspace files are upserted', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-05-01T00:00:00.000Z'));
      const db = initInMemoryDb();
      const design = createDesign(db, 'Workspace edits');

      vi.setSystemTime(new Date('2026-05-02T00:00:00.000Z'));
      upsertDesignFile(db, design.id, 'App.jsx', 'function App() { return <main />; }');

      expect(getDesign(db, design.id)?.updatedAt).toBe('2026-05-02T00:00:00.000Z');
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the saved preview URL when switching back to managed preview', () => {
    const db = initInMemoryDb();
    const design = createDesign(db, 'Preview settings');

    updateDesignPreview(db, design.id, 'connected-url', 'http://localhost:5173/');
    const managed = updateDesignPreview(db, design.id, 'managed-file', null);

    expect(managed?.previewMode).toBe('managed-file');
    expect(managed?.previewUrl).toBe('http://localhost:5173/');
    expect(getDesign(db, design.id)?.previewUrl).toBe('http://localhost:5173/');
  });

  it('caches repeated disk reads and invalidates on local or external writes', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'codesign-json-store-cache-'));
    try {
      const storePath = path.join(root, 'design-store.json');
      const dbA = initSnapshotsDb(storePath);
      const dbB = initSnapshotsDb(storePath);
      const design = createDesign(dbA, 'Cached design');

      expect(getDesign(dbB, design.id)?.name).toBe('Cached design');

      const parseSpy = vi.spyOn(JSON, 'parse');
      try {
        expect(getDesign(dbA, design.id)?.name).toBe('Cached design');
        expect(listDesigns(dbA).map((row) => row.id)).toEqual([design.id]);
        expect(getDesign(dbB, design.id)?.name).toBe('Cached design');
        expect(parseSpy).not.toHaveBeenCalled();

        // Caller mutations on returned copies must not corrupt the cached store.
        const copy = getDesign(dbA, design.id);
        if (copy) copy.name = 'Mutated locally';
        expect(getDesign(dbA, design.id)?.name).toBe('Cached design');

        // Mutations via one handle invalidate other handles pointing to the same file.
        updateDesignPreview(dbA, design.id, 'connected-url', 'http://localhost:3000/');
        expect(getDesign(dbB, design.id)?.previewUrl).toBe('http://localhost:3000/');

        // External file edits invalidate the cache via stat stamp.
        const raw = JSON.parse(await readFile(storePath, 'utf8')) as {
          schemaVersion: 1;
          designs: Array<{ id: string; name: string }>;
          snapshots: unknown[];
          diagnosticEvents: unknown[];
        };
        if (raw.designs[0]) raw.designs[0].name = 'Externally renamed';
        await writeFile(storePath, `${JSON.stringify(raw, null, 2)}\n`, 'utf8');
        expect(getDesign(dbA, design.id)?.name).toBe('Externally renamed');
      } finally {
        parseSpy.mockRestore();
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
