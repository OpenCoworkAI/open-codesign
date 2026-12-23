import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { SessionManager } from '@open-codesign/core';
import { describe, expect, it, vi } from 'vitest';
import {
  appendSessionActiveMessage,
  appendSessionChatMessage,
  appendSessionComment,
  appendSessionNativeSearchMessage,
  appendSessionToolStatus,
  CHAT_TOOL_STATUS_CUSTOM_TYPE,
  getLatestAgentBaseline,
  listSessionActiveMessages,
  listSessionChatMessages,
  listSessionComments,
  markSessionCommentsApplied,
  readSessionNativeSearchMessages,
  recordAgentBaselineIfChanged,
  removeSessionComment,
  seedSessionChatFromSnapshots,
  updateSessionComment,
} from './session-chat';
import {
  createDesign,
  createSnapshot,
  getDesign,
  initSnapshotsDb,
  updateDesignWorkspace,
} from './snapshots-db';

const LEGACY_BRIEF_CUSTOM_TYPE = 'open-codesign.context.brief.v1';
const LEGACY_RUN_PREFERENCES_CUSTOM_TYPE = 'open-codesign.context.run_preferences.v1';

describe('session chat JSONL storage', () => {
  it('preserves native provider tool output across session reopen', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'codesign-native-search-'));
    try {
      const db = initSnapshotsDb(path.join(root, 'design-store.json'));
      const design = createDesign(db, 'Native sources');
      updateDesignWorkspace(db, design.id, root);
      const message: import('@earendil-works/pi-ai').AssistantMessage = {
        role: 'assistant',
        api: 'anthropic-messages',
        provider: 'anthropic',
        model: 'claude-sonnet-4-6',
        content: [{ type: 'text', text: 'Answer' }],
        nativeSearch: {
          provider: 'anthropic',
          model: 'claude-sonnet-4-6',
          output: [
            {
              type: 'web_search_tool_result',
              tool_use_id: 'search1',
              content: [{ type: 'web_search_result', encrypted_content: 'opaque-provider-data' }],
            },
          ],
        },
        stopReason: 'stop',
        timestamp: 1,
        usage: {
          input: 1,
          output: 1,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 2,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
      };
      appendSessionNativeSearchMessage({ db, sessionDir: db.sessionDir }, design.id, message);
      const reopened = initSnapshotsDb(path.join(root, 'design-store.json'));
      expect(
        readSessionNativeSearchMessages(
          { db: reopened, sessionDir: reopened.sessionDir },
          design.id,
        ),
      ).toEqual([message]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it('persists pending receipts without sending them as context and replays delivered chat exactly once', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'codesign-active-message-'));
    try {
      const db = initSnapshotsDb(path.join(root, 'design-store.json'));
      const design = createDesign(db, 'Messages');
      updateDesignWorkspace(db, design.id, root);
      const opts = { db, sessionDir: db.sessionDir };
      const pending = {
        schemaVersion: 1 as const,
        designId: design.id,
        generationId: 'run',
        messageId: 'one',
        mode: 'follow-up' as const,
        text: 'Keep this request',
        status: 'pending' as const,
        createdAt: new Date().toISOString(),
      };
      appendSessionActiveMessage(opts, pending);
      expect(listSessionChatMessages(opts, design.id)).toEqual([]);
      expect(listSessionActiveMessages(opts, design.id)).toEqual([pending]);
      appendSessionChatMessage(opts, {
        designId: design.id,
        kind: 'assistant_text',
        payload: { text: 'Current turn' },
      });
      appendSessionActiveMessage(opts, { ...pending, status: 'delivered' });
      appendSessionActiveMessage(opts, { ...pending, status: 'delivered' });
      appendSessionActiveMessage(opts, {
        ...pending,
        messageId: 'two',
        text: 'Unsent',
        status: 'not-delivered',
      });
      const reopened = initSnapshotsDb(path.join(root, 'design-store.json'));
      const rows = listSessionChatMessages(
        { db: reopened, sessionDir: reopened.sessionDir },
        design.id,
      );
      expect(rows.map((row) => row.kind)).toEqual(['assistant_text', 'user']);
      expect(rows[1]?.payload).toMatchObject({ text: 'Keep this request', activeMessageId: 'one' });
      expect(rows.map((row) => row.seq)).toEqual([0, 1]);
      expect(listSessionActiveMessages(opts, design.id).map((row) => row.status)).toEqual([
        'delivered',
        'not-delivered',
      ]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it('touches design activity when appending chat and tool events', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'codesign-session-chat-'));
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-05-01T00:00:00.000Z'));
      const db = initSnapshotsDb(path.join(root, 'design-store.json'));
      const design = createDesign(db, 'Chat activity');
      updateDesignWorkspace(db, design.id, root);
      const opts = { db, sessionDir: db.sessionDir };

      vi.setSystemTime(new Date('2026-05-02T00:00:00.000Z'));
      const message = appendSessionChatMessage(opts, {
        designId: design.id,
        kind: 'user',
        payload: { text: 'iterate the dashboard' },
      });

      expect(message.createdAt).toBe('2026-05-02T00:00:00.000Z');
      expect(getDesign(db, design.id)?.updatedAt).toBe('2026-05-02T00:00:00.000Z');

      vi.setSystemTime(new Date('2026-05-03T00:00:00.000Z'));
      const toolMessage = appendSessionChatMessage(opts, {
        designId: design.id,
        kind: 'tool_call',
        payload: { toolName: 'preview', args: {}, status: 'running' },
      });
      appendSessionToolStatus(opts, {
        designId: design.id,
        seq: toolMessage.seq,
        status: 'done',
      });

      expect(getDesign(db, design.id)?.updatedAt).toBe('2026-05-03T00:00:00.000Z');
    } finally {
      vi.useRealTimers();
      await rm(root, { recursive: true, force: true });
    }
  });

  it('keeps shared-workspace conversations isolated by design id', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'codesign-session-shared-'));
    try {
      const db = initSnapshotsDb(path.join(root, 'design-store.json'));
      const source = createDesign(db, 'Existing conversation');
      const fresh = createDesign(db, 'Fresh conversation');
      updateDesignWorkspace(db, source.id, root);
      updateDesignWorkspace(db, fresh.id, root);
      const opts = { db, sessionDir: db.sessionDir };

      appendSessionChatMessage(opts, {
        designId: source.id,
        kind: 'user',
        payload: { text: 'keep this in the original session' },
      });

      expect(listSessionChatMessages(opts, source.id)).toHaveLength(1);
      expect(listSessionChatMessages(opts, fresh.id)).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('does not make seeded legacy snapshot history look like fresh activity', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'codesign-session-seed-'));
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-05-01T00:00:00.000Z'));
      const db = initSnapshotsDb(path.join(root, 'design-store.json'));
      const design = createDesign(db, 'Seeded history');
      updateDesignWorkspace(db, design.id, root);
      createSnapshot(db, {
        designId: design.id,
        parentId: null,
        type: 'initial',
        prompt: 'make a homepage',
        artifactType: 'html',
        artifactSource: '<main>Hello</main>',
      });
      const beforeSeed = getDesign(db, design.id)?.updatedAt;

      vi.setSystemTime(new Date('2026-05-05T00:00:00.000Z'));
      const inserted = seedSessionChatFromSnapshots({ db, sessionDir: db.sessionDir }, design.id);

      expect(inserted).toBe(2);
      expect(getDesign(db, design.id)?.updatedAt).toBe(beforeSeed);
    } finally {
      vi.useRealTimers();
      await rm(root, { recursive: true, force: true });
    }
  });

  it('ignores orphan tool-status entries when replaying chat history', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'codesign-session-orphan-status-'));
    try {
      const db = initSnapshotsDb(path.join(root, 'design-store.json'));
      const design = createDesign(db, 'Orphan status');
      updateDesignWorkspace(db, design.id, root);
      const opts = { db, sessionDir: db.sessionDir };

      appendSessionChatMessage(opts, {
        designId: design.id,
        kind: 'user',
        payload: { text: 'make a stats strip' },
      });

      const safeId = design.id.replace(/[^A-Za-z0-9_-]/g, '_');
      const file = path.join(db.sessionDir, `${safeId}.jsonl`);
      const manager = SessionManager.open(file, db.sessionDir, root);
      manager.appendCustomEntry(CHAT_TOOL_STATUS_CUSTOM_TYPE, {
        schemaVersion: 1,
        seq: 99,
        status: 'done',
      });
      const header = manager.getHeader();
      if (header === null) throw new Error('missing session header');
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(
        file,
        `${[header, ...manager.getEntries()].map((e) => JSON.stringify(e)).join('\n')}\n`,
      );

      const rows = listSessionChatMessages(opts, design.id);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.kind).toBe('user');
      expect(seedSessionChatFromSnapshots(opts, design.id)).toBe(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('ignores orphan tool-status entries even when mixed around valid tool rows', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'codesign-session-mixed-status-'));
    try {
      const db = initSnapshotsDb(path.join(root, 'design-store.json'));
      const design = createDesign(db, 'Mixed orphan status');
      updateDesignWorkspace(db, design.id, root);
      const opts = { db, sessionDir: db.sessionDir };

      appendSessionChatMessage(opts, {
        designId: design.id,
        kind: 'user',
        payload: { text: 'build a deck' },
      });
      const toolRow = appendSessionChatMessage(opts, {
        designId: design.id,
        kind: 'tool_call',
        payload: { toolName: 'preview', args: {}, status: 'running' },
      });

      const safeId = design.id.replace(/[^A-Za-z0-9_-]/g, '_');
      const file = path.join(db.sessionDir, `${safeId}.jsonl`);
      const manager = SessionManager.open(file, db.sessionDir, root);
      manager.appendCustomEntry(CHAT_TOOL_STATUS_CUSTOM_TYPE, {
        schemaVersion: 1,
        seq: 999,
        status: 'error',
        errorMessage: 'orphaned',
      });
      manager.appendCustomEntry(CHAT_TOOL_STATUS_CUSTOM_TYPE, {
        schemaVersion: 1,
        seq: toolRow.seq,
        status: 'done',
      });
      manager.appendCustomEntry(CHAT_TOOL_STATUS_CUSTOM_TYPE, {
        schemaVersion: 1,
        seq: 1000,
        status: 'done',
      });
      const header = manager.getHeader();
      if (header === null) throw new Error('missing session header');
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(
        file,
        `${[header, ...manager.getEntries()].map((e) => JSON.stringify(e)).join('\n')}\n`,
      );

      const rows = listSessionChatMessages(opts, design.id);
      expect(rows).toHaveLength(2);
      expect(rows[1]?.kind).toBe('tool_call');
      expect((rows[1]?.payload as { status?: string } | undefined)?.status).toBe('done');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('does not append tool status updates for missing messages', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'codesign-session-missing-status-'));
    try {
      const db = initSnapshotsDb(path.join(root, 'design-store.json'));
      const design = createDesign(db, 'Missing status target');
      updateDesignWorkspace(db, design.id, root);
      const opts = { db, sessionDir: db.sessionDir };

      appendSessionChatMessage(opts, {
        designId: design.id,
        kind: 'user',
        payload: { text: 'hello' },
      });
      appendSessionToolStatus(opts, { designId: design.id, seq: 99, status: 'done' });

      const safeId = design.id.replace(/[^A-Za-z0-9_-]/g, '_');
      const file = path.join(db.sessionDir, `${safeId}.jsonl`);
      expect(readFileSync(file, 'utf8')).not.toContain(CHAT_TOOL_STATUS_CUSTOM_TYPE);
      expect(listSessionChatMessages(opts, design.id)).toHaveLength(1);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('compacts oversized tool results before writing tool-status entries', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'codesign-session-compact-status-'));
    try {
      const db = initSnapshotsDb(path.join(root, 'design-store.json'));
      const design = createDesign(db, 'Compact status');
      updateDesignWorkspace(db, design.id, root);
      const opts = { db, sessionDir: db.sessionDir };

      const toolRow = appendSessionChatMessage(opts, {
        designId: design.id,
        kind: 'tool_call',
        payload: { toolName: 'preview', args: {}, status: 'running' },
      });

      appendSessionToolStatus(opts, {
        designId: design.id,
        seq: toolRow.seq,
        status: 'done',
        result: {
          content: [{ type: 'text', text: 'preview ok' }],
          details: {
            ok: true,
            screenshot: `data:image/png;base64,${'x'.repeat(50_000)}`,
            domOutline: 'd'.repeat(8_000),
            consoleErrors: Array.from({ length: 25 }, (_, index) => ({
              level: 'error',
              message: `console ${index}`,
            })),
            assetErrors: Array.from({ length: 25 }, (_, index) => ({
              url: `https://cdn.example/${index}`,
              status: 404,
            })),
          },
        },
      });

      const rows = listSessionChatMessages(opts, design.id);
      const replayed = rows.find((row) => row.seq === toolRow.seq);
      const payload = replayed?.payload as
        | { result?: { details?: Record<string, unknown> } }
        | undefined;
      expect(payload?.result?.details?.['screenshot']).toBe('[stripped for chat history]');
      expect((payload?.result?.details?.['consoleErrors'] as unknown[])?.length).toBe(10);

      const safeId = design.id.replace(/[^A-Za-z0-9_-]/g, '_');
      const file = path.join(db.sessionDir, `${safeId}.jsonl`);
      expect(readFileSync(file, 'utf8')).not.toContain('data:image/png;base64');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('replays legacy JSONL sessions containing retired brief and run_preferences entries cleanly across cold reopens', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'codesign-session-legacy-'));
    try {
      const dbPath = path.join(root, 'design-store.json');
      const db = initSnapshotsDb(dbPath);
      const design = createDesign(db, 'Legacy compat test');
      updateDesignWorkspace(db, design.id, root);
      const opts = { db, sessionDir: db.sessionDir };

      appendSessionChatMessage(opts, {
        designId: design.id,
        kind: 'user',
        payload: { text: 'Create a billing workspace', runId: 'run-1' },
        snapshotId: null,
      });
      const toolRow = appendSessionChatMessage(opts, {
        designId: design.id,
        kind: 'tool_call',
        payload: {
          toolName: 'str_replace_based_edit_tool',
          toolCallId: 'tool-1',
          status: 'running',
          runId: 'run-1',
          args: { command: 'create', path: 'App.jsx' },
        },
        snapshotId: null,
      });

      const safeId = design.id.replace(/[^A-Za-z0-9_-]/g, '_');
      const file = path.join(db.sessionDir, `${safeId}.jsonl`);
      const appendRetiredEntry = (customType: string, data: unknown) => {
        const manager = SessionManager.open(file, db.sessionDir, root);
        manager.appendCustomEntry(customType, data);
        const header = manager.getHeader();
        if (header === null) throw new Error('missing session header');
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(
          file,
          `${[header, ...manager.getEntries()].map((e) => JSON.stringify(e)).join('\n')}\n`,
        );
      };

      // Interleave all 4 retired custom entries (valid + malformed brief & run_preferences)
      // around tool start, tool status completion, and assistant run usage.
      appendRetiredEntry(LEGACY_RUN_PREFERENCES_CUSTOM_TYPE, {
        schemaVersion: 1,
        preferences: {
          schemaVersion: 1,
          tweaks: 'no',
          bitmapAssets: 'auto',
          reusableSystem: 'yes',
        },
      });
      appendSessionToolStatus(opts, {
        designId: design.id,
        seq: toolRow.seq,
        status: 'done',
        durationMs: 42,
        result: { content: [{ type: 'text', text: 'Created App.jsx' }] },
      });
      appendRetiredEntry(LEGACY_RUN_PREFERENCES_CUSTOM_TYPE, {
        schemaVersion: 1,
        preferences: { invalid: 123 },
      });
      appendSessionChatMessage(opts, {
        designId: design.id,
        kind: 'assistant_text',
        payload: {
          text: 'Created initial layout.',
          runId: 'run-1',
          usage: { inputTokens: 120, outputTokens: 80, costUsd: 0.002 },
        },
        snapshotId: null,
      });
      appendRetiredEntry(LEGACY_BRIEF_CUSTOM_TYPE, {
        schemaVersion: 1,
        brief: {
          schemaVersion: 1,
          designId: design.id,
          designName: 'Legacy compat test',
          goal: 'Preserve calm fintech direction',
        },
      });
      appendRetiredEntry(LEGACY_BRIEF_CUSTOM_TYPE, {
        schemaVersion: 1,
        brief: { bad: true },
      });

      const extractRetiredLines = (raw: string): string[] =>
        raw
          .trim()
          .split('\n')
          .filter(
            (line) =>
              line.includes(LEGACY_BRIEF_CUSTOM_TYPE) ||
              line.includes(LEGACY_RUN_PREFERENCES_CUSTOM_TYPE),
          );
      const retiredBefore = extractRetiredLines(readFileSync(file, 'utf8'));
      expect(retiredBefore).toHaveLength(4);

      // Cold reopen: verify chat rows, tool status, seq, usage, and that legacy entries are ignored without leaking.
      const coldDb1 = initSnapshotsDb(dbPath);
      const coldOpts1 = { db: coldDb1, sessionDir: coldDb1.sessionDir };
      const rows1 = listSessionChatMessages(coldOpts1, design.id);
      expect(rows1).toHaveLength(3);
      expect(rows1.map((r) => ({ seq: r.seq, kind: r.kind }))).toEqual([
        { seq: 0, kind: 'user' },
        { seq: 1, kind: 'tool_call' },
        { seq: 2, kind: 'assistant_text' },
      ]);
      expect(rows1[1]?.payload).toMatchObject({ status: 'done', durationMs: 42 });
      expect(rows1[2]?.payload).toMatchObject({
        text: 'Created initial layout.',
        usage: { inputTokens: 120, outputTokens: 80, costUsd: 0.002 },
      });
      expect(JSON.stringify(rows1)).not.toContain('Preserve calm fintech direction');
      expect(JSON.stringify(rows1)).not.toContain(LEGACY_BRIEF_CUSTOM_TYPE);
      expect(JSON.stringify(rows1)).not.toContain(LEGACY_RUN_PREFERENCES_CUSTOM_TYPE);

      // Append a new message and reopen cold a second time.
      appendSessionChatMessage(coldOpts1, {
        designId: design.id,
        kind: 'user',
        payload: { text: 'Tighten card spacing', runId: 'run-2' },
        snapshotId: null,
      });
      const coldDb2 = initSnapshotsDb(dbPath);
      const rows2 = listSessionChatMessages(
        { db: coldDb2, sessionDir: coldDb2.sessionDir },
        design.id,
      );
      expect(rows2).toHaveLength(4);
      expect(rows2[3]).toMatchObject({
        seq: 3,
        kind: 'user',
        payload: { text: 'Tighten card spacing', runId: 'run-2' },
      });

      // All 4 retired records remain byte-identical on disk (append-only, no destructive rewrite).
      expect(extractRetiredLines(readFileSync(file, 'utf8'))).toEqual(retiredBefore);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('allows snapshot chat seeding when a legacy JSONL file contains only retired metadata entries', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'codesign-session-meta-only-'));
    try {
      const dbPath = path.join(root, 'design-store.json');
      const db = initSnapshotsDb(dbPath);
      const design = createDesign(db, 'Metadata only');
      updateDesignWorkspace(db, design.id, root);
      createSnapshot(db, {
        designId: design.id,
        parentId: null,
        type: 'initial',
        prompt: 'Build landing hero',
        artifactType: 'html',
        artifactSource: '<main>Hero</main>',
      });

      const safeId = design.id.replace(/[^A-Za-z0-9_-]/g, '_');
      const file = path.join(db.sessionDir, `${safeId}.jsonl`);
      const manager = SessionManager.create(root, db.sessionDir);
      manager.appendCustomEntry(LEGACY_BRIEF_CUSTOM_TYPE, {
        schemaVersion: 1,
        brief: { goal: 'Legacy goal' },
      });
      manager.appendCustomEntry(LEGACY_RUN_PREFERENCES_CUSTOM_TYPE, {
        schemaVersion: 1,
        preferences: {
          schemaVersion: 1,
          tweaks: 'auto',
          bitmapAssets: 'auto',
          reusableSystem: 'auto',
        },
      });
      const header = manager.getHeader();
      if (header === null) throw new Error('missing session header');
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(
        file,
        `${[header, ...manager.getEntries()].map((e) => JSON.stringify(e)).join('\n')}\n`,
      );

      const coldDb = initSnapshotsDb(dbPath);
      const coldOpts = { db: coldDb, sessionDir: coldDb.sessionDir };
      expect(listSessionChatMessages(coldOpts, design.id)).toEqual([]);
      expect(seedSessionChatFromSnapshots(coldOpts, design.id)).toBeGreaterThan(0);
      expect(listSessionChatMessages(coldOpts, design.id)[0]).toMatchObject({
        kind: 'user',
        payload: { text: 'Build landing hero' },
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('replays comment add/update/remove/apply events from JSONL', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'codesign-session-comments-'));
    try {
      const db = initSnapshotsDb(path.join(root, 'design-store.json'));
      const design = createDesign(db, 'Comment test');
      updateDesignWorkspace(db, design.id, root);
      const opts = { db, sessionDir: db.sessionDir };

      const row = appendSessionComment(opts, {
        designId: design.id,
        snapshotId: 'snapshot-a',
        kind: 'edit',
        selector: '#hero',
        tag: 'section',
        outerHTML: '<section id="hero">Hello</section>',
        rect: { top: 1, left: 2, width: 3, height: 4 },
        text: 'Make it bolder',
        sourcePath: 'screens/tablet.html',
      });

      expect(listSessionComments(opts, design.id)).toMatchObject([
        {
          id: row.id,
          status: 'pending',
          text: 'Make it bolder',
          sourcePath: 'screens/tablet.html',
        },
      ]);

      expect(
        updateSessionComment(opts, design.id, row.id, { text: 'Make it calmer' }),
      ).toMatchObject({ id: row.id, text: 'Make it calmer' });
      expect(markSessionCommentsApplied(opts, design.id, [row.id], 'snapshot-b')).toMatchObject([
        { id: row.id, status: 'applied', appliedInSnapshotId: 'snapshot-b' },
      ]);
      expect(removeSessionComment(opts, design.id, row.id)).toBe(true);
      expect(listSessionComments(opts, design.id)).toEqual([]);

      const videoRow = appendSessionComment(opts, {
        designId: design.id,
        snapshotId: 'snapshot-video-1',
        kind: 'edit',
        selector: '/div[1]/div[2]/h2[1]',
        tag: 'h2',
        outerHTML: '<h2>99.98%</h2>',
        rect: { top: 40, left: 80, width: 240, height: 56 },
        text: 'Increase metric number weight',
        videoAnchor: {
          frame: 145,
          fps: 30,
          durationInFrames: 300,
          sceneName: 'System Metrics',
          sceneFrom: 90,
          sceneDurationInFrames: 120,
        },
      });
      const reopenedDb = initSnapshotsDb(path.join(root, 'design-store.json'));
      expect(
        listSessionComments({ db: reopenedDb, sessionDir: reopenedDb.sessionDir }, design.id),
      ).toMatchObject([
        {
          id: videoRow.id,
          videoAnchor: {
            frame: 145,
            fps: 30,
            durationInFrames: 300,
            sceneName: 'System Metrics',
            sceneFrom: 90,
            sceneDurationInFrames: 120,
          },
        },
      ]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('persists latest agent workspace baseline incrementally and skips unchanged entries', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'codesign-session-baseline-'));
    try {
      const dbPath = path.join(root, 'design-store.json');
      const db = initSnapshotsDb(dbPath);
      const design = createDesign(db, 'Baseline test');
      updateDesignWorkspace(db, design.id, root);
      const opts = { db, sessionDir: db.sessionDir };

      expect(getLatestAgentBaseline(opts, design.id)).toBeNull();

      const first = {
        schemaVersion: 1 as const,
        generationId: 'run-1',
        capturedAt: '2026-01-01T00:00:00.000Z',
        entryPath: 'App.jsx',
        entrySha256: 'abc123',
        tweakTokens: { accent: '#2563eb' },
        designMdSha256: 'def456',
        trackedFileHashes: { 'styles.css': 'ghi789' },
      };
      expect(recordAgentBaselineIfChanged(opts, design.id, first)).toBe('recorded');
      expect(getLatestAgentBaseline(opts, design.id)).toEqual(first);

      // Identical content under a new generationId is skipped to avoid JSONL bloat.
      expect(
        recordAgentBaselineIfChanged(opts, design.id, {
          ...first,
          generationId: 'run-2',
          capturedAt: '2026-01-01T00:01:00.000Z',
        }),
      ).toBe('unchanged');

      // Changed token persists and survives cold reopen.
      const updated = {
        ...first,
        generationId: 'run-3',
        tweakTokens: { accent: '#0d9488' },
      };
      expect(recordAgentBaselineIfChanged(opts, design.id, updated)).toBe('recorded');

      // Oversized tweak string values are trimmed cleanly to fit within 8 KB instead of dropping silently.
      const oversized = {
        ...updated,
        generationId: 'run-4',
        tweakTokens: Object.fromEntries(
          Array.from({ length: 20 }, (_, i) => [`longKey${i}`, 'v'.repeat(600)]),
        ),
      };
      expect(recordAgentBaselineIfChanged(opts, design.id, oversized)).toBe('recorded');
      expect(getLatestAgentBaseline(opts, design.id)?.generationId).toBe('run-4');

      const coldDb = initSnapshotsDb(dbPath);
      expect(
        getLatestAgentBaseline({ db: coldDb, sessionDir: coldDb.sessionDir }, design.id)
          ?.generationId,
      ).toBe('run-4');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
