import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { type DesignSessionBriefV1, SessionManager } from '@open-codesign/core';
import { describe, expect, it, vi } from 'vitest';
import {
  appendSessionActiveMessage,
  appendSessionChatMessage,
  appendSessionComment,
  appendSessionDesignBrief,
  appendSessionNativeSearchMessage,
  appendSessionRunPreferences,
  appendSessionToolStatus,
  CHAT_TOOL_STATUS_CUSTOM_TYPE,
  CONTEXT_BRIEF_CUSTOM_TYPE,
  listSessionActiveMessages,
  listSessionChatMessages,
  listSessionComments,
  markSessionCommentsApplied,
  readSessionDesignBrief,
  readSessionNativeSearchMessages,
  readSessionRunPreferences,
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

function brief(goal: string): DesignSessionBriefV1 {
  return {
    schemaVersion: 1,
    designId: 'design-1',
    designName: 'Test design',
    updatedAt: '2026-05-05T00:00:00.000Z',
    goal,
    artifactType: 'dashboard',
    audience: 'Operators',
    visualDirection: 'Clean',
    stableDecisions: [],
    userPreferences: [],
    dislikes: [],
    openTasks: [],
    currentFiles: ['App.jsx'],
    lastVerification: { status: 'none' },
    lastUserIntent: '',
  };
}

describe('session design brief storage', () => {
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

  it('appends and reads the latest design session brief from JSONL', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'codesign-session-brief-'));
    try {
      const db = initSnapshotsDb(path.join(root, 'design-store.json'));
      const design = createDesign(db, 'Brief test');
      updateDesignWorkspace(db, design.id, root);
      const opts = { db, sessionDir: db.sessionDir };

      appendSessionDesignBrief(opts, design.id, brief('First goal'));
      appendSessionDesignBrief(opts, design.id, brief('Latest goal'));

      expect(readSessionDesignBrief(opts, design.id)?.goal).toBe('Latest goal');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('appends and reads the latest run preferences from JSONL', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'codesign-session-prefs-'));
    try {
      const db = initSnapshotsDb(path.join(root, 'design-store.json'));
      const design = createDesign(db, 'Run prefs test');
      updateDesignWorkspace(db, design.id, root);
      const opts = { db, sessionDir: db.sessionDir };

      appendSessionRunPreferences(opts, design.id, {
        schemaVersion: 1,
        tweaks: 'no',
        bitmapAssets: 'auto',
        reusableSystem: 'auto',
      });
      appendSessionRunPreferences(opts, design.id, {
        schemaVersion: 1,
        tweaks: 'yes',
        bitmapAssets: 'no',
        reusableSystem: 'auto',
        visualDirection: 'professional',
      });

      expect(readSessionRunPreferences(opts, design.id)).toEqual({
        schemaVersion: 1,
        tweaks: 'yes',
        bitmapAssets: 'no',
        reusableSystem: 'auto',
        visualDirection: 'professional',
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

  it('ignores malformed brief entries and falls back to the latest valid one', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'codesign-session-brief-'));
    try {
      const db = initSnapshotsDb(path.join(root, 'design-store.json'));
      const design = createDesign(db, 'Brief test');
      updateDesignWorkspace(db, design.id, root);
      const opts = { db, sessionDir: db.sessionDir };

      appendSessionDesignBrief(opts, design.id, brief('Valid goal'));

      const safeId = design.id.replace(/[^A-Za-z0-9_-]/g, '_');
      const file = path.join(db.sessionDir, `${safeId}.jsonl`);
      const manager = SessionManager.open(file, db.sessionDir, root);
      manager.appendCustomEntry(CONTEXT_BRIEF_CUSTOM_TYPE, {
        schemaVersion: 1,
        brief: { bad: true },
      });
      const header = manager.getHeader();
      if (header === null) throw new Error('missing session header');
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(
        file,
        `${[header, ...manager.getEntries()].map((e) => JSON.stringify(e)).join('\n')}\n`,
      );

      expect(readSessionDesignBrief(opts, design.id)?.goal).toBe('Valid goal');
      expect(readFileSync(file, 'utf8')).toContain(CONTEXT_BRIEF_CUSTOM_TYPE);

      appendFileSync(file, '');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
