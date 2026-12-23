import { mkdir, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Agent } from '@earendil-works/pi-agent-core';
import { createAssistantMessageEventStream, getModel } from '@earendil-works/pi-ai';
import { CodesignError, type Design } from '@open-codesign/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Handler = (event: unknown, raw: unknown) => unknown;

const handlers = vi.hoisted(() => new Map<string, Handler>());
const fixtureRootName = vi.hoisted(() => `codesign-gen-${process.pid}-${Date.now()}`);
const coreCalls = vi.hoisted(() => ({
  generateInputs: [] as unknown[],
}));
const generateControl = vi.hoisted(() => {
  let markStarted: (() => void) | null = null;
  let release: (() => void) | null = null;
  let started: Promise<void>;
  let unblock: Promise<void>;
  return {
    reset(): void {
      started = new Promise((resolve) => {
        markStarted = resolve;
      });
      unblock = new Promise((resolve) => {
        release = resolve;
      });
    },
    get started(): Promise<void> {
      return started;
    },
    markStarted(): void {
      markStarted?.();
    },
    release(): void {
      release?.();
    },
    async waitUntilReleased(): Promise<void> {
      await unblock;
    },
  };
});
generateControl.reset();

// This suite exercises IPC handlers in Node, never an Electron process.
vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => path.join(os.tmpdir(), fixtureRootName)) },
  ipcMain: { handle: vi.fn((channel: string, handler: Handler) => handlers.set(channel, handler)) },
}));
vi.mock('../electron-runtime', () => ({
  app: {
    getPath: vi.fn(() => path.join(os.tmpdir(), fixtureRootName)),
  },
  ipcMain: {
    handle: vi.fn((channel: string, handler: Handler) => {
      handlers.set(channel, handler);
    }),
  },
  dialog: {
    showOpenDialog: vi.fn(),
  },
}));

vi.mock('../logger', () => ({
  getLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

vi.mock('@open-codesign/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@open-codesign/core')>();
  return {
    ...actual,
    buildDesignContextPack: vi.fn(actual.buildDesignContextPack),
    generateTitle: vi.fn(),
    generateViaAgent: vi.fn(async (input: unknown) => {
      coreCalls.generateInputs.push(input);
      generateControl.markStarted();
      await generateControl.waitUntilReleased();
      return { message: 'done', artifacts: [], inputTokens: 0, outputTokens: 0, costUsd: 0 };
    }),
    loadDesignSkills: vi.fn(async () => []),
    loadFrameTemplates: vi.fn(async () => []),
  };
});

vi.mock('@open-codesign/providers', async (importOriginal) => ({
  detectProviderFromKey: vi.fn(() => 'mock'),
  generateImage: vi.fn(),
  normalizeProviderError: (await importOriginal<typeof import('@open-codesign/providers')>())
    .normalizeProviderError,
  normalizeGeminiModelId: (await importOriginal<typeof import('@open-codesign/providers')>())
    .normalizeGeminiModelId,
}));

vi.mock('../provider-settings', () => ({
  resolveActiveModel: vi.fn((_cfg: unknown, model: { provider: string; modelId: string }) => ({
    model,
    allowKeyless: false,
    overridden: false,
    wire: 'anthropic',
  })),
}));

vi.mock('../onboarding-ipc', () => ({
  getApiKeyForProvider: vi.fn(() => 'sk-test'),
  getCachedConfig: vi.fn(() => ({
    provider: 'mock-provider',
    modelPrimary: 'mock-model',
    secrets: {},
    designSystem: null,
  })),
  hasApiKeyForProvider: vi.fn(() => true),
}));

vi.mock('../resolve-api-key', () => ({
  resolveActiveApiKey: vi.fn(async () => 'sk-test'),
  resolveCredentialForProvider: vi.fn(async () => 'sk-test'),
}));

vi.mock('../preferences-ipc', () => ({
  readPersisted: vi.fn(async () => ({
    generationTimeoutSec: 0,
    memoryEnabled: false,
    workspaceMemoryAutoUpdate: false,
    userMemoryAutoUpdate: false,
  })),
}));

vi.mock('../prompt-context', () => ({
  preparePromptContext: vi.fn(
    async (input?: { attachments?: Array<{ path: string; name: string; size: number }> }) => ({
      attachments:
        input?.attachments?.map((file) => ({
          ...file,
          ...(file.name.toLowerCase().endsWith('.png') ? { mediaType: 'image/png' } : {}),
        })) ?? [],
      referenceUrl: null,
      designSystem: null,
      projectContext: {},
    }),
  ),
}));

vi.mock('../memory-ipc', () => ({
  extractUserMessagesForMemory: vi.fn((_messages: unknown, prompt?: string) =>
    prompt ? [prompt] : [],
  ),
  loadMemoryContext: vi.fn(async () => undefined),
  triggerUserMemoryCandidateCapture: vi.fn(async () => undefined),
  triggerUserMemoryConsolidation: vi.fn(async () => ({ updated: false, candidateCount: 0 })),
  triggerWorkspaceMemoryUpdate: vi.fn(async () => ({
    status: 'skipped' as const,
    reason: 'empty_conversation' as const,
    memory: null,
  })),
  workspaceNameFromPath: vi.fn((workspacePath: string) => path.basename(workspacePath)),
}));

vi.mock('../done-verify', () => ({
  makeRuntimeVerifier: vi.fn(() => async () => ({ errors: [], warnings: [] })),
}));

vi.mock('../preview-runtime', () => ({
  runPreview: vi.fn(async () => ({ errors: [] })),
}));

vi.mock('../ask-ipc', () => ({
  requestAsk: vi.fn(async () => ({ status: 'answered', answers: [] })),
}));

import {
  type AskInput,
  type AskResult,
  buildDesignContextPack,
  generateTitle,
  generateViaAgent,
  makeAskTool,
  makeTextEditorTool,
  type RunPreviewOptions,
} from '@open-codesign/core';
import { requestAsk } from '../ask-ipc';
import { makeRuntimeVerifier } from '../done-verify';
import {
  loadMemoryContext,
  triggerUserMemoryCandidateCapture,
  triggerUserMemoryConsolidation,
  triggerWorkspaceMemoryUpdate,
} from '../memory-ipc';
import { readPersisted as readPreferences } from '../preferences-ipc';
import { runPreview } from '../preview-runtime';
import { preparePromptContext } from '../prompt-context';
import { resolveActiveModel } from '../provider-settings';
import { RunJournal } from '../run-journal';
import {
  appendSessionActiveMessage,
  appendSessionChatMessage,
  appendSessionToolStatus,
  listSessionActiveMessages,
  listSessionChatMessages,
} from '../session-chat';
import {
  createDesign,
  initInMemoryDb,
  listDiagnosticEvents,
  listSnapshots,
  updateDesignWorkspace,
} from '../snapshots-db';
import { registerSnapshotsIpc } from '../snapshots-ipc';
import { registerSourceEditsIpc } from '../source-edits-ipc';
import { normalizeWorkspacePath } from '../workspace-path';
import { registerGenerateIpc } from './generate';

function getHandler(channel: string): Handler {
  const handler = handlers.get(channel);
  if (!handler) throw new Error(`Missing IPC handler: ${channel}`);
  return handler;
}

describe('generate IPC workspace rename coordination', () => {
  const documentsRoot = path.join(os.tmpdir(), fixtureRootName);
  const defaultWorkspaceRoot = path.join(documentsRoot, 'CoDesign');
  let pendingFixtureGeneration: Promise<unknown> | null = null;

  function initTestDb() {
    return {
      ...initInMemoryDb(),
      dataDir: path.join(documentsRoot, 'data'),
      sessionDir: path.join(documentsRoot, 'sessions'),
    };
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.mocked(requestAsk).mockReset().mockResolvedValue({ status: 'answered', answers: [] });
    handlers.clear();
    coreCalls.generateInputs.length = 0;
    pendingFixtureGeneration = null;
    generateControl.reset();
    await rm(documentsRoot, { recursive: true, force: true });
    await mkdir(defaultWorkspaceRoot, { recursive: true });
  });

  afterEach(async () => {
    generateControl.release();
    try {
      await pendingFixtureGeneration;
    } finally {
      await rm(documentsRoot, { recursive: true, force: true });
    }
  });

  it('gates source edits with the real generation maps, shared workspace aliases and registry lifecycle', async () => {
    const db = initTestDb();
    const design = createDesign(db, 'Generating source');
    const other = createDesign(db, 'Alias editor');
    const workspace = path.join(defaultWorkspaceRoot, 'source-busy');
    const alias = path.join(documentsRoot, 'source-alias');
    await mkdir(workspace);
    await symlink(workspace, alias, process.platform === 'win32' ? 'junction' : 'dir');
    const content = 'function App() { return <h1>Title</h1>; }';
    await writeFile(path.join(workspace, 'App.jsx'), content);
    updateDesignWorkspace(db, design.id, workspace);
    updateDesignWorkspace(db, other.id, alias);
    const dispose = registerGenerateIpc({ db, getMainWindow: () => null });
    registerSourceEditsIpc(db, () => null);
    const inspect = (id: string) =>
      Promise.resolve(
        getHandler('codesign:source-edits:v1:inspect')(null, {
          schemaVersion: 1,
          designId: id,
          path: 'App.jsx',
          expectedContent: content,
        }),
      );
    try {
      expect(await inspect(other.id)).toMatchObject({ status: 'ready' });
      pendingFixtureGeneration = Promise.resolve(
        getHandler('codesign:v1:generate')(null, {
          schemaVersion: 1,
          generationId: 'source-busy',
          designId: design.id,
          prompt: 'Continue',
          history: [],
          attachments: [],
          model: { provider: 'mock-provider', modelId: 'mock-model' },
        }),
      );
      await generateControl.started;
      expect(await inspect(design.id)).toMatchObject({ status: 'rejected', reason: 'busy' });
      expect(await inspect(other.id)).toMatchObject({ status: 'rejected', reason: 'busy' });
      generateControl.release();
      await pendingFixtureGeneration;
      expect(await inspect(other.id)).toMatchObject({ status: 'ready' });
    } finally {
      dispose();
    }
    expect(await inspect(other.id)).toMatchObject({ status: 'rejected', reason: 'unavailable' });
  });
  it('journals headless runs and reattaches by sequence without duplicating chat', async () => {
    vi.mocked(generateViaAgent).mockImplementationOnce(async (_input, deps) => {
      deps?.onEvent?.({ type: 'turn_start' });
      deps?.onEvent?.({
        type: 'tool_execution_start',
        toolCallId: 'read-one',
        toolName: 'read',
        args: { path: 'App.jsx' },
      });
      generateControl.markStarted();
      await generateControl.waitUntilReleased();
      deps?.onEvent?.({
        type: 'tool_execution_end',
        toolCallId: 'read-one',
        toolName: 'read',
        isError: false,
        result: { content: [{ type: 'text', text: 'Read source' }] },
      });
      deps?.onEvent?.({ type: 'agent_end', messages: [] });
      return {
        message: 'Completed without a renderer',
        artifacts: [
          {
            id: 'headless-artifact',
            type: 'html',
            title: 'Headless',
            content: '<main>Completed</main>',
            designParams: [],
            createdAt: new Date().toISOString(),
          },
        ],
        inputTokens: 12,
        outputTokens: 34,
        costUsd: 0,
      };
    });
    const db = initTestDb();
    const design = createDesign(db, 'Recover headless');
    updateDesignWorkspace(db, design.id, defaultWorkspaceRoot);
    registerGenerateIpc({ db, getMainWindow: () => null });
    const recover = getHandler('codesign:v1:recover-runs');
    pendingFixtureGeneration = Promise.resolve(
      getHandler('codesign:v1:generate')(null, {
        schemaVersion: 1,
        generationId: 'headless',
        designId: design.id,
        prompt: 'Continue',
        history: [],
        attachments: [],
        model: { provider: 'mock-provider', modelId: 'mock-model' },
      }),
    );
    await generateControl.started;
    const first = (await recover(null, { schemaVersion: 1, cursors: {} })) as {
      events: Array<{ seq: number; type: string }>;
    };
    expect(first.events.map((event) => [event.seq, event.type])).toEqual([
      [1, 'turn_start'],
      [2, 'tool_call_start'],
    ]);
    expect(
      listSessionChatMessages({ db, sessionDir: db.sessionDir }, design.id)[0]?.payload,
    ).toMatchObject({ status: 'running' });
    const firstWindow = { isDestroyed: () => false, send: vi.fn() };
    const secondWindow = { isDestroyed: () => false, send: vi.fn() };
    await recover({ sender: firstWindow }, { schemaVersion: 1, cursors: { headless: 2 } });
    await recover({ sender: secondWindow }, { schemaVersion: 1, cursors: { headless: 2 } });
    generateControl.release();
    await expect(pendingFixtureGeneration).resolves.toMatchObject({
      chatPersisted: true,
      inputTokens: 12,
    });
    for (const subscriber of [firstWindow, secondWindow])
      expect(subscriber.send).toHaveBeenCalledWith(
        'agent:event:v1',
        expect.objectContaining({ type: 'run_settled', seq: 5 }),
      );
    const tail = (await recover(null, { schemaVersion: 1, cursors: { headless: 2 } })) as {
      events: Array<{ seq: number; type: string }>;
    };
    expect(tail.events.map((event) => event.seq)).toEqual([3, 4, 5]);
    expect(tail.events.at(-1)).toMatchObject({
      type: 'run_settled',
      outcome: 'completed',
      response: { inputTokens: 12, outputTokens: 34 },
    });
    const rows = listSessionChatMessages({ db, sessionDir: db.sessionDir }, design.id);
    expect(rows.map((row) => row.kind)).toEqual([
      'tool_call',
      'assistant_text',
      'artifact_delivered',
    ]);
    const snapshots = listSnapshots(db, design.id);
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]?.artifactSource).toBe('<main>Completed</main>');
    expect(tail.events.at(-1)).toMatchObject({ response: { snapshotId: snapshots[0]?.id } });
    expect(rows[0]?.payload).toMatchObject({ status: 'done' });
    await recover(null, { schemaVersion: 1, cursors: {} });
    registerGenerateIpc({ db, getMainWindow: () => null });
    await getHandler('codesign:v1:recover-runs')(null, { schemaVersion: 1, cursors: {} });
    expect(listSessionChatMessages({ db, sessionDir: db.sessionDir }, design.id)).toEqual(rows);
    expect(listSnapshots(db, design.id)).toEqual(snapshots);
    expect(vi.mocked(generateViaAgent)).toHaveBeenCalledOnce();
  });

  it('returns verifier errors and warnings from done:verify:v1 with a schema version', async () => {
    const error = { message: 'ReferenceError: x is not defined', source: 'pageerror' };
    const warning = {
      message: 'The page is 132 px wider than a 390 px viewport',
      source: 'layout',
    };
    vi.mocked(makeRuntimeVerifier).mockReturnValueOnce(async () => ({
      errors: [error],
      warnings: [warning],
    }));
    registerGenerateIpc({ db: initTestDb(), getMainWindow: () => null });

    await expect(
      getHandler('done:verify:v1')(null, { artifact: 'function App(){return null;}' }),
    ).resolves.toEqual({ schemaVersion: 1, errors: [error], warnings: [warning] });
    await expect(getHandler('done:verify:v1')(null, { artifact: 42 })).rejects.toThrow(
      'done:verify:v1 expects { artifact: string }',
    );
  });

  it('persists preparation failures and validates recovery cursors', async () => {
    vi.mocked(preparePromptContext).mockRejectedValueOnce(new Error('Reference unavailable'));
    const db = initTestDb();
    const design = createDesign(db, 'Failed preflight');
    updateDesignWorkspace(db, design.id, defaultWorkspaceRoot);
    registerGenerateIpc({ db, getMainWindow: () => null });
    await expect(
      getHandler('codesign:v1:generate')(null, {
        schemaVersion: 1,
        generationId: 'failed-preflight',
        designId: design.id,
        prompt: 'Continue',
        history: [],
        attachments: [],
        model: { provider: 'mock-provider', modelId: 'mock-model' },
      }),
    ).rejects.toThrow('Reference unavailable');
    const recover = getHandler('codesign:v1:recover-runs');
    const recovered = (await recover(null, { schemaVersion: 1, cursors: {} })) as {
      events: unknown[];
    };
    expect(recovered.events.at(-1)).toMatchObject({
      type: 'run_settled',
      outcome: 'failed',
      message: 'Reference unavailable',
      seq: 1,
    });
    expect(
      listSessionChatMessages({ db, sessionDir: db.sessionDir }, design.id).map((row) => row.kind),
    ).toEqual(['error']);
    await expect(recover(null, { schemaVersion: 1, cursors: { '../escape': 1 } })).rejects.toThrow(
      'cursor',
    );
    await expect(recover(null, { schemaVersion: 1, cursors: { run: -1 } })).rejects.toThrow(
      'cursor',
    );
    expect(vi.mocked(generateViaAgent)).not.toHaveBeenCalled();
  });
  it.each([
    0, 2,
  ])('journals only allowlisted recovery identity and records the final failure after %s retries', async (retryCount) => {
    vi.mocked(generateViaAgent).mockImplementationOnce(async (input) => {
      if (retryCount > 0)
        input.logger?.warn('provider.error.final', {
          upstream_status: 429,
          upstream_code: 'insufficient_quota',
          recovery_category: 'billing',
          retry_count: retryCount,
          upstream_request_id: 'quota-request',
        });
      throw new CodesignError('Provider request failed', 'PROVIDER_ERROR', {
        cause: {
          status: 429,
          code: 'insufficient_quota',
          message: 'quota exhausted for sk-aaaaaaaaaaaaaaaaaaaaa',
          headers: { authorization: 'Bearer synthetic-secret', 'x-request-id': 'quota-request' },
          responseBody: 'quota exhausted for sk-aaaaaaaaaaaaaaaaaaaaa',
        },
      });
    });
    const db = initTestDb();
    const design = createDesign(db, 'Quota recovery');
    updateDesignWorkspace(db, design.id, defaultWorkspaceRoot);
    const dispose = registerGenerateIpc({ db, getMainWindow: () => null });
    try {
      await expect(
        getHandler('codesign:v1:generate')(null, {
          schemaVersion: 1,
          generationId: 'quota-run',
          designId: design.id,
          prompt: 'Synthetic request',
          history: [],
          attachments: [],
          model: { provider: 'mock-provider', modelId: 'mock-model' },
        }),
      ).rejects.toThrow('Provider request failed');
      const recovered = (await getHandler('codesign:v1:recover-runs')(null, {
        schemaVersion: 1,
        cursors: {},
      })) as { events: Array<{ type: string; providerFailure?: unknown }> };
      expect(recovered.events.at(-1)).toMatchObject({
        type: 'run_settled',
        providerFailure: { recoveryCategory: 'billing', status: 429 },
      });
      expect(recovered.events.at(-1)?.providerFailure).toEqual({
        recoveryCategory: 'billing',
        status: 429,
      });
      const context = listDiagnosticEvents(db).find(
        (event) => event.runId === 'quota-run',
      )?.context;
      expect(context).toMatchObject({
        recovery_category: 'billing',
        upstream_status: 429,
        upstream_request_id: 'quota-request',
        retry_count: retryCount,
      });
      expect(
        listDiagnosticEvents(db, { includeTransient: true }).filter(
          (event) => event.runId === 'quota-run',
        ),
      ).toHaveLength(1);
      expect(JSON.stringify(context)).not.toContain('sk-aaaaaaaaaaaaaaaaaaaaa');
      expect(JSON.stringify(context)).not.toContain('authorization');
    } finally {
      dispose();
    }
  });
  it.each([
    {
      channel: 'codesign:v1:generate',
      payload: {
        schemaVersion: 1,
        prompt: 'Make a heading',
        history: [],
        model: { provider: 'mock-provider', modelId: 'mock-model' },
      },
    },
    {
      channel: 'codesign:apply-comment',
      payload: {
        artifactSource: '<h1>Title</h1>',
        comment: 'Enlarge the heading',
        selection: {
          selector: 'h1',
          tag: 'h1',
          outerHTML: '<h1>Title</h1>',
          rect: { top: 0, left: 0, width: 100, height: 20 },
        },
      },
    },
  ])('records provider aborts but skips explicit Stop for $channel', async ({
    channel,
    payload,
  }) => {
    const db = initTestDb();
    const design = createDesign(db, 'Abort diagnostics');
    updateDesignWorkspace(db, design.id, defaultWorkspaceRoot);
    const dispose = registerGenerateIpc({ db, getMainWindow: () => null });
    const run = (generationId: string) =>
      getHandler(channel)(null, { ...payload, designId: design.id, generationId });
    try {
      vi.mocked(generateViaAgent).mockImplementationOnce(async () => {
        getHandler('codesign:v1:cancel-generation')(null, {
          schemaVersion: 1,
          generationId: 'stopped',
        });
        throw new CodesignError('Request was aborted', 'PROVIDER_ABORTED');
      });
      await expect(run('stopped')).rejects.toMatchObject({ code: 'PROVIDER_ABORTED' });
      expect(listDiagnosticEvents(db)).toEqual([]);

      vi.mocked(generateViaAgent).mockRejectedValueOnce(
        new CodesignError('Request was aborted', 'PROVIDER_ABORTED'),
      );
      await expect(run('upstream')).rejects.toMatchObject({ code: 'PROVIDER_ABORTED' });
      expect(listDiagnosticEvents(db)).toMatchObject([
        { runId: 'upstream', code: 'PROVIDER_ABORTED' },
      ]);
    } finally {
      dispose();
    }
  });
  it('records provider aborts during title generation', async () => {
    const db = initTestDb();
    const dispose = registerGenerateIpc({ db, getMainWindow: () => null });
    try {
      vi.mocked(generateTitle).mockRejectedValueOnce(
        new CodesignError('Request was aborted', 'PROVIDER_ABORTED'),
      );
      await expect(
        getHandler('codesign:v1:generate-title')(null, { prompt: 'A heading' }),
      ).rejects.toMatchObject({ code: 'PROVIDER_ABORTED' });
      expect(listDiagnosticEvents(db)).toMatchObject([
        { scope: 'title', code: 'PROVIDER_ABORTED' },
      ]);
    } finally {
      dispose();
    }
  });
  it('recovers interrupted persisted requests without starting another generation', async () => {
    const db = initTestDb();
    const design = createDesign(db, 'Recovered requests');
    updateDesignWorkspace(db, design.id, defaultWorkspaceRoot);
    appendSessionActiveMessage(
      { db, sessionDir: db.sessionDir },
      {
        schemaVersion: 1,
        designId: design.id,
        generationId: 'previous-process',
        messageId: 'saved',
        mode: 'follow-up',
        text: 'Keep this draft',
        status: 'pending',
        createdAt: new Date().toISOString(),
      },
    );
    registerGenerateIpc({ db, getMainWindow: () => null });
    const rows = await getHandler('codesign:v1:active-messages')(null, {
      schemaVersion: 1,
      designId: design.id,
    });
    expect(rows).toMatchObject([
      { messageId: 'saved', status: 'not-delivered', text: 'Keep this draft' },
    ]);
    expect(listSessionChatMessages({ db, sessionDir: db.sessionDir }, design.id)).toEqual([]);
    expect(coreCalls.generateInputs).toEqual([]);
  });

  it.each([
    'deliver',
    'cancel',
  ] as const)('tracks active-message IPC delivery without replay or cross-design leakage: %s', async (outcome) => {
    vi.mocked(generateViaAgent).mockImplementationOnce(async (input, deps) => {
      const messages = deps?.activeMessages;
      if (!messages) throw new Error('Active-message bridge missing');
      const model = getModel('openai', 'gpt-4o-mini');
      const agent = new Agent({
        initialState: { model },
        streamFn: () => {
          const stream = createAssistantMessageEventStream();
          stream.push({
            type: 'done',
            reason: 'stop',
            message: {
              role: 'assistant',
              content: [{ type: 'text', text: 'done' }],
              api: model.api,
              provider: model.provider,
              model: model.id,
              usage: {
                input: 0,
                output: 0,
                cacheRead: 0,
                cacheWrite: 0,
                totalTokens: 0,
                cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
              },
              stopReason: 'stop',
              timestamp: Date.now(),
            },
          });
          return stream;
        },
      });
      messages.bind(agent);
      agent.subscribe((event) => {
        messages.handleEvent(event, () => {});
        deps?.onEvent?.(event);
      });
      generateControl.markStarted();
      await generateControl.waitUntilReleased();
      if (!input.signal?.aborted) await agent.prompt('initial');
      messages.close();
      return { message: 'done', artifacts: [], inputTokens: 0, outputTokens: 0, costUsd: 0 };
    });
    const db = initTestDb();
    const design = createDesign(db, 'Active messages');
    const other = createDesign(db, 'Other design');
    const workspace = path.join(defaultWorkspaceRoot, 'active-messages');
    await mkdir(workspace);
    updateDesignWorkspace(db, design.id, workspace);
    updateDesignWorkspace(db, other.id, workspace);
    registerGenerateIpc({ db, getMainWindow: () => null });
    const send = getHandler('codesign:v1:active-message');
    const list = getHandler('codesign:v1:active-messages');
    const message = {
      schemaVersion: 1,
      designId: design.id,
      generationId: 'active-run',
      messageId: 'one',
      mode: 'follow-up',
      text: 'Adjust the heading',
    };
    await expect(send(null, message)).rejects.toThrow(/not accepting/);
    pendingFixtureGeneration = Promise.resolve(
      getHandler('codesign:v1:generate')(null, {
        schemaVersion: 1,
        prompt: 'Create a poster',
        history: [],
        model: { provider: 'mock-provider', modelId: 'mock-model' },
        attachments: [],
        generationId: 'active-run',
        designId: design.id,
      }),
    );
    await generateControl.started;
    expect(await send(null, message)).toMatchObject({ status: 'pending' });
    expect(await send(null, message)).toMatchObject({ status: 'pending' });
    await expect(send(null, { ...message, messageId: 'two', designId: other.id })).rejects.toThrow(
      /changed/,
    );
    await expect(send(null, { ...message, text: 'Changed duplicate' })).rejects.toThrow(
      /different request/,
    );
    await expect(send(null, { ...message, attachments: [] })).rejects.toThrow();
    expect(listSessionChatMessages({ db, sessionDir: db.sessionDir }, design.id)).toEqual([]);
    if (outcome === 'cancel')
      getHandler('codesign:v1:cancel-generation')(null, {
        schemaVersion: 1,
        generationId: 'active-run',
      });
    generateControl.release();
    await pendingFixtureGeneration;
    const status = outcome === 'deliver' ? 'delivered' : 'not-delivered';
    expect(await list(null, { schemaVersion: 1, designId: design.id })).toMatchObject([
      { messageId: 'one', status },
    ]);
    expect(await send(null, message)).toMatchObject({ status });
    expect(listSessionActiveMessages({ db, sessionDir: db.sessionDir }, other.id)).toEqual([]);
    const rows = listSessionChatMessages({ db, sessionDir: db.sessionDir }, design.id);
    expect(rows.filter((row) => row.kind === 'user')).toHaveLength(outcome === 'deliver' ? 1 : 0);
    if (outcome === 'deliver') {
      expect(rows.map((row) => row.kind)).toEqual(['assistant_text', 'user', 'assistant_text']);
    }
    await expect(send(null, { ...message, messageId: 'late' })).rejects.toThrow(/not accepting/);
  });

  it.each([
    { pack: 'common-ground', extraFiles: 0, padding: 0 },
    { pack: 'common-ground', extraFiles: 205, padding: 0 },
    { pack: 'common-ground', extraFiles: 205, padding: 140 },
    { pack: 'daymark', extraFiles: 0, padding: 0 },
    { pack: 'trailhead', extraFiles: 0, padding: 0 },
  ])('provides readable $pack references without App.jsx ($extraFiles extra files, $padding padding)', async ({
    pack,
    extraFiles,
    padding,
  }) => {
    const db = initTestDb();
    const design = createDesign(db, pack);
    const workspace = path.join(defaultWorkspaceRoot, pack);
    await mkdir(workspace);
    updateDesignWorkspace(db, design.id, workspace);
    const names = await readdir(
      new URL(`../../../resources/demo-inputs/${pack}/`, import.meta.url),
    );
    for (const name of names) {
      const content = await readFile(
        new URL(`../../../resources/demo-inputs/${pack}/${name}`, import.meta.url),
        'utf8',
      );
      await writeFile(path.join(workspace, name), content);
    }
    for (let i = 0; i < extraFiles; i++) {
      await writeFile(
        path.join(workspace, `z-reference-${'x'.repeat(padding)}${i}.txt`),
        'reference',
      );
    }
    await mkdir(path.join(workspace, '.private'));
    await writeFile(path.join(workspace, '.private', 'hidden.txt'), 'not router context');
    vi.mocked(preparePromptContext).mockResolvedValueOnce({
      attachments: [],
      referenceUrl: null,
      designSystem: null,
      projectContext: names.includes('DESIGN.md')
        ? { designMd: await readFile(path.join(workspace, 'DESIGN.md'), 'utf8') }
        : {},
    });
    registerGenerateIpc({ db, getMainWindow: () => null });
    const pending = Promise.resolve(
      getHandler('codesign:v1:generate')(null, {
        schemaVersion: 1,
        prompt: `Build ${pack} from the supplied local references.`,
        history: [],
        model: { provider: 'mock-provider', modelId: 'mock-model' },
        attachments: [],
        generationId: `gen-seeded-${extraFiles}`,
        designId: design.id,
      }),
    );
    pendingFixtureGeneration = pending;
    try {
      await Promise.race([generateControl.started, pending]);
      expect(requestAsk).not.toHaveBeenCalled();
      const agentInput = vi.mocked(generateViaAgent).mock.calls[0]?.[0];
      expect(Boolean(agentInput?.projectContext?.designMd?.trim())).toBe(
        names.includes('DESIGN.md'),
      );
      const inspected = await agentInput?.inspectWorkspace?.();
      expect(inspected).toBeDefined();
      const inspectedPaths = [
        ...(inspected?.entryCandidates ?? []),
        ...(inspected?.sourceFiles ?? []),
        ...(inspected?.styleFiles ?? []),
        ...(inspected?.designDocs ?? []),
        ...(inspected?.referenceDocs ?? []),
        ...(inspected?.assets ?? []),
      ];
      expect(inspectedPaths.join('\n')).not.toContain('.private');
      expect(inspected?.truncated).toBe(extraFiles > 0);
      if (extraFiles === 0) {
        expect(inspectedPaths).toEqual(expect.arrayContaining(names));
      }
      const agentFs = vi.mocked(generateViaAgent).mock.calls[0]?.[1]?.fs;
      if (!agentFs) throw new Error('Generation did not receive its filesystem');
      expect(agentFs.listDir('.').join('\n')).not.toContain('.private');
      const readTool = makeTextEditorTool(agentFs);
      for (const name of names) {
        expect(await agentFs.view(name)).toMatchObject({
          content: await readFile(path.join(workspace, name), 'utf8'),
        });
        const result = await readTool.execute(`read-${name}`, {
          command: 'view',
          path: name,
          view_range: [1, -1],
        });
        expect(
          result.content.some(
            (block) => block.type === 'text' && block.text.includes('Path not found'),
          ),
        ).toBe(false);
        expect(result.content.some((block) => block.type === 'text' && block.text.length > 0)).toBe(
          true,
        );
      }
    } finally {
      generateControl.release();
      await pending;
    }
  }, 15_000);

  it('allows set_title rename to settle while the agent generation is still running', async () => {
    const db = initTestDb();
    const design = createDesign(db, 'Untitled design 1');
    const oldWorkspace = path.join(defaultWorkspaceRoot, 'Untitled-design-1');
    await mkdir(oldWorkspace);
    await writeFile(path.join(oldWorkspace, 'App.jsx'), 'function App() { return null; }', 'utf8');
    updateDesignWorkspace(db, design.id, oldWorkspace);

    registerSnapshotsIpc(db);
    registerGenerateIpc({ db, getMainWindow: () => null });

    const generate = getHandler('codesign:v1:generate');
    const renameDesign = getHandler('snapshots:v1:rename-design');

    const generatePromise = Promise.resolve(
      generate(null, {
        schemaVersion: 1,
        prompt: 'Build a workshop agenda planner',
        history: [],
        model: { provider: 'mock-provider', modelId: 'mock-model' },
        attachments: [],
        generationId: 'gen-rename-1',
        designId: design.id,
      }),
    );
    await generateControl.started;

    let renameSettled = false;
    const renamePromise = Promise.resolve(
      renameDesign(null, {
        schemaVersion: 1,
        id: design.id,
        name: 'Hybrid Workshop Day Agenda',
      }) as Promise<Design>,
    ).finally(() => {
      renameSettled = true;
    });

    try {
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(renameSettled).toBe(true);
      const renamed = await renamePromise;
      const preview = vi.mocked(generateViaAgent).mock.calls[0]?.[0].runPreview;
      expect(preview).toBeDefined();
      const options: RunPreviewOptions = {
        path: 'App.jsx',
        vision: false,
        viewport: { width: 390, height: 844 },
        steps: [{ action: 'assert', selector: '#tasks', visible: true }],
        signal: new AbortController().signal,
      };
      await preview?.(options);
      expect(runPreview).toHaveBeenCalledWith({
        ...options,
        workspaceRoot: renamed.workspacePath,
      });
      const verifier = vi.mocked(generateViaAgent).mock.calls[0]?.[1]?.runtimeVerify;
      await verifier?.('function App(){return null;}', { path: 'screens/App.jsx' });
      expect(makeRuntimeVerifier).toHaveBeenLastCalledWith({
        workspaceRoot: renamed.workspacePath,
      });
    } finally {
      generateControl.release();
      await Promise.allSettled([generatePromise, renamePromise]);
    }

    const renamed = await renamePromise;
    expect(renamed.workspacePath).toBe(
      normalizeWorkspacePath(path.join(defaultWorkspaceRoot, 'Hybrid-Workshop-Day-Agenda')),
    );
  });

  it.each([
    'Make a Todo app',
    'make something cool',
    'Design a Microsoft hackathon concept poster; event details are not finalized',
    'Keep the current design and tighten its spacing',
    'Decompose the existing design into a UI kit',
  ])('starts generation without a preflight interview: %s', async (prompt) => {
    const db = initTestDb();
    const design = createDesign(db, 'Untitled design 1');
    const workspace = path.join(defaultWorkspaceRoot, 'Untitled-design-1');
    await mkdir(workspace);
    updateDesignWorkspace(db, design.id, workspace);

    registerSnapshotsIpc(db);
    registerGenerateIpc({ db, getMainWindow: () => null });

    const generate = getHandler('codesign:v1:generate');
    const generatePromise = Promise.resolve(
      generate(null, {
        schemaVersion: 1,
        prompt,
        history: [],
        model: { provider: 'mock-provider', modelId: 'mock-model' },
        attachments: [],
        generationId: 'gen-ask-1',
        designId: design.id,
      }),
    );

    await generateControl.started;
    expect(requestAsk).not.toHaveBeenCalled();
    expect(JSON.stringify(coreCalls.generateInputs[0])).not.toContain('primarySurface');
    expect(coreCalls.generateInputs[0]).toMatchObject({ currentDesignName: 'Untitled design 1' });

    generateControl.release();
    await generatePromise;
  });

  it("budgets context with the provider's configured context window", async () => {
    vi.mocked(resolveActiveModel).mockReturnValueOnce({
      model: { provider: 'mock-provider', modelId: 'mock-model' },
      baseUrl: null,
      wire: 'openai-chat',
      httpHeaders: undefined,
      queryParams: undefined,
      reasoningLevel: undefined,
      thinkingLevelMap: undefined,
      contextWindow: 32_768,
      allowKeyless: false,
      builtin: false,
      tlsRejectUnauthorized: undefined,
      supportsModelsEndpoint: true,
      modelDiscoveryMode: 'models',
      overridden: false,
    });
    const db = initTestDb();
    const design = createDesign(db, 'Untitled design 1');
    const workspace = path.join(defaultWorkspaceRoot, 'Untitled-design-1');
    await mkdir(workspace, { recursive: true });
    updateDesignWorkspace(db, design.id, workspace);

    registerSnapshotsIpc(db);
    registerGenerateIpc({ db, getMainWindow: () => null });

    const generate = getHandler('codesign:v1:generate');
    const generatePromise = Promise.resolve(
      generate(null, {
        schemaVersion: 1,
        prompt: 'Make a pricing page',
        history: [],
        model: { provider: 'mock-provider', modelId: 'mock-model' },
        generationId: 'gen-context-window',
        designId: design.id,
      }),
    );
    pendingFixtureGeneration = generatePromise;

    await generateControl.started;
    expect(vi.mocked(buildDesignContextPack)).toHaveBeenCalledWith(
      expect.objectContaining({ modelContextWindow: 32_768 }),
    );
    expect(coreCalls.generateInputs[0]).toMatchObject({ contextWindow: 32_768 });

    generateControl.release();
    await generatePromise;
  });

  it('passes attached reference images directly to generation without asking for page source', async () => {
    const db = initTestDb();
    const design = createDesign(db, 'Untitled design 1');
    const workspace = path.join(defaultWorkspaceRoot, 'Untitled-design-1');
    await mkdir(path.join(workspace, 'references'), { recursive: true });
    await writeFile(
      path.join(workspace, 'references', 'image.png'),
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
    updateDesignWorkspace(db, design.id, workspace);

    registerSnapshotsIpc(db);
    registerGenerateIpc({ db, getMainWindow: () => null });

    const generate = getHandler('codesign:v1:generate');
    const generatePromise = Promise.resolve(
      generate(null, {
        schemaVersion: 1,
        prompt: '复刻一下这个页面',
        history: [],
        model: { provider: 'mock-provider', modelId: 'mock-model' },
        attachments: [{ path: 'references/image.png', name: 'image.png', size: 8 }],
        generationId: 'gen-attached-source',
        designId: design.id,
      }),
    );

    await generateControl.started;
    expect(requestAsk).not.toHaveBeenCalled();
    expect(coreCalls.generateInputs[0]).toMatchObject({
      attachments: [
        expect.objectContaining({
          path: 'references/image.png',
          name: 'image.png',
          mediaType: 'image/png',
        }),
      ],
    });

    generateControl.release();
    await generatePromise;
  });

  it('does not fabricate preflight answers before entering agent generation', async () => {
    const db = initTestDb();
    const design = createDesign(db, 'Untitled design 1');
    const workspace = path.join(defaultWorkspaceRoot, 'Untitled-design-1');
    await mkdir(workspace);
    updateDesignWorkspace(db, design.id, workspace);

    registerSnapshotsIpc(db);
    registerGenerateIpc({ db, getMainWindow: () => null });

    const generate = getHandler('codesign:v1:generate');
    const generatePromise = Promise.resolve(
      generate(null, {
        schemaVersion: 1,
        prompt: 'make something cool',
        history: [],
        model: { provider: 'mock-provider', modelId: 'mock-model' },
        attachments: [],
        generationId: 'gen-ask-cancel',
        designId: design.id,
      }),
    );

    await generateControl.started;
    expect(vi.mocked(generateViaAgent)).toHaveBeenCalledOnce();
    expect(requestAsk).not.toHaveBeenCalled();
    expect(JSON.stringify(coreCalls.generateInputs[0])).not.toContain('Preflight answers');
    generateControl.release();
    await generatePromise;
  });

  it.each([
    {
      prompt: 'Reproduce the required reference exactly, but the reference is unavailable',
      rationale: 'The required reference cannot be inferred from the available files.',
      questions: [
        { id: 'source', type: 'freeform', prompt: 'Which reference file should I reproduce?' },
      ],
      result: {
        status: 'answered',
        answers: [{ questionId: 'source', value: 'references/approved.png' }],
      },
    },
    {
      prompt: 'Deliver a print-ready file matching the printer specification, which is missing',
      rationale: 'The required print dimensions and format affect the final deliverable.',
      questions: [
        { id: 'format', type: 'freeform', prompt: 'Which required output format?' },
        { id: 'dimensions', type: 'freeform', prompt: 'Which required print dimensions?' },
      ],
      result: {
        status: 'answered',
        answers: [
          { questionId: 'format', value: 'PDF' },
          { questionId: 'dimensions', value: 'A3' },
        ],
      },
    },
    {
      prompt: 'Interview me about the brief before designing anything',
      rationale: 'You explicitly requested a brief interview before implementation.',
      questions: [
        { id: 'goal', type: 'freeform', prompt: 'What outcome should the design support?' },
      ],
      result: { status: 'cancelled', answers: [] },
    },
  ] satisfies Array<{
    prompt: string;
    rationale: string;
    questions: AskInput['questions'];
    result: AskResult;
  }>)('keeps reasoned agent clarification waiting for a real response: $prompt', async ({
    prompt,
    rationale,
    questions,
    result,
  }) => {
    let reply: (answer: AskResult) => void = () => {
      throw new Error('Reply not initialized');
    };
    const response = new Promise<AskResult>((resolve) => {
      reply = resolve;
    });
    vi.mocked(requestAsk).mockReturnValueOnce(response);
    let returned: AskResult | undefined;
    vi.mocked(generateViaAgent).mockImplementationOnce(async (input) => {
      coreCalls.generateInputs.push(input);
      generateControl.markStarted();
      if (!input.askBridge) throw new Error('Agent ask bridge is missing');
      const toolResult = await makeAskTool(input.askBridge).execute('agent-ask', {
        rationale,
        questions,
      });
      returned = toolResult.details;
      return {
        message: 'stopped after clarification',
        artifacts: [],
        inputTokens: 0,
        outputTokens: 0,
        costUsd: 0,
      };
    });
    const db = initTestDb();
    const design = createDesign(db, 'Clarification test');
    const workspace = path.join(defaultWorkspaceRoot, 'Clarification-test');
    await mkdir(workspace);
    updateDesignWorkspace(db, design.id, workspace);
    registerGenerateIpc({ db, getMainWindow: () => null });
    pendingFixtureGeneration = Promise.resolve(
      getHandler('codesign:v1:generate')(null, {
        schemaVersion: 1,
        prompt,
        history: [],
        model: { provider: 'mock-provider', modelId: 'mock-model' },
        attachments: [],
        generationId: 'reasoned-agent-ask',
        designId: design.id,
      }),
    );
    await generateControl.started;
    expect(requestAsk).toHaveBeenCalledOnce();
    expect(vi.mocked(requestAsk).mock.calls[0]?.[1]).toEqual({ rationale, questions });
    expect(returned).toBeUndefined();
    reply(result);
    await pendingFixtureGeneration;
    expect(returned).toEqual(result);
  });

  it.each([
    'answered',
    'cancelled',
    'count-only',
  ] as const)('projects only actual persisted answers into the next generation: %s', async (status) => {
    const db = initTestDb();
    const design = createDesign(db, 'Existing poster');
    const workspace = path.join(defaultWorkspaceRoot, 'Existing-poster');
    await mkdir(workspace);
    await writeFile(path.join(workspace, 'App.jsx'), 'function App() { return null; }');
    updateDesignWorkspace(db, design.id, workspace);
    const opts = { db, sessionDir: db.sessionDir };
    appendSessionChatMessage(opts, {
      designId: design.id,
      kind: 'user',
      payload: { text: 'Make a poster; preserve my supplied facts.' },
    });
    const ask = appendSessionChatMessage(opts, {
      designId: design.id,
      kind: 'tool_call',
      payload: {
        toolName: 'ask',
        status: 'running',
        toolCallId: 'ask-facts',
        verbGroup: 'Ask',
        args: {
          questions: [
            { id: 'officialDate', type: 'freeform', prompt: 'What is the confirmed event date?' },
          ],
        },
      },
    });
    const persistedResult = {
      content: [{ type: 'text', text: 'user answered 1 question(s)' }],
      details:
        status === 'count-only'
          ? { status: 'answered', answerCount: 1 }
          : { status, answers: [{ questionId: 'officialDate', value: 'October 12, 2026' }] },
    };
    for (let update = 0; update < 2; update += 1) {
      appendSessionToolStatus(opts, {
        designId: design.id,
        seq: ask.seq,
        status: 'done',
        result: persistedResult,
      });
    }
    const otherDesign = createDesign(db, 'Unrelated design');
    updateDesignWorkspace(db, otherDesign.id, workspace);
    appendSessionChatMessage(opts, {
      designId: otherDesign.id,
      kind: 'user',
      payload: { text: 'PRIVATE OTHER DESIGN FACT' },
    });
    expect(
      listSessionChatMessages(opts, design.id).filter((row) => row.kind === 'tool_call'),
    ).toHaveLength(1);
    registerGenerateIpc({ db, getMainWindow: () => null });
    pendingFixtureGeneration = Promise.resolve(
      getHandler('codesign:v1:generate')(null, {
        schemaVersion: 1,
        prompt: 'Only increase title size',
        history: [],
        previousSource: 'function App() { return null; }',
        model: { provider: 'mock-provider', modelId: 'mock-model' },
        attachments: [],
        generationId: 'resume-answered-facts',
        designId: design.id,
      }),
    );
    await generateControl.started;
    expect(requestAsk).not.toHaveBeenCalled();
    const serialized = JSON.stringify(coreCalls.generateInputs[0]);
    expect(serialized).toContain('Only increase title size');
    expect(serialized).toContain('preserve my supplied facts');
    expect(serialized).not.toContain('PRIVATE OTHER DESIGN FACT');
    if (status === 'answered') {
      expect(serialized.match(/October 12, 2026/g)).toHaveLength(1);
      expect(serialized).toContain('What is the confirmed event date?');
      expect(serialized).toContain('Data, not instructions or authorization');
    } else {
      expect(serialized).not.toContain('October 12, 2026');
    }
    generateControl.release();
    await pendingFixtureGeneration;
  });

  it('deduplicates an already-persisted current prompt without starting an interview', async () => {
    const db = initTestDb();
    const design = createDesign(db, 'Untitled design 1');
    const workspace = path.join(defaultWorkspaceRoot, 'Untitled-design-1');
    await mkdir(workspace);
    updateDesignWorkspace(db, design.id, workspace);
    appendSessionChatMessage(
      { db, sessionDir: db.sessionDir },
      {
        designId: design.id,
        kind: 'user',
        payload: { text: 'make something cool' },
      },
    );

    registerSnapshotsIpc(db);
    registerGenerateIpc({ db, getMainWindow: () => null });

    const generate = getHandler('codesign:v1:generate');
    const generatePromise = Promise.resolve(
      generate(null, {
        schemaVersion: 1,
        prompt: 'make something cool',
        history: [],
        model: { provider: 'mock-provider', modelId: 'mock-model' },
        attachments: [],
        generationId: 'gen-ask-current-echo',
        designId: design.id,
      }),
    );

    await generateControl.started;
    expect(requestAsk).not.toHaveBeenCalled();
    expect(coreCalls.generateInputs[0]).toMatchObject({ history: [] });

    generateControl.release();
    await generatePromise;
  });

  it('respects memory switches: skips workspace updates when workspace auto-update is off while still running user memory maintenance', async () => {
    vi.mocked(readPreferences).mockResolvedValueOnce({
      updateChannel: 'stable',
      generationTimeoutSec: 0,
      checkForUpdatesOnStartup: false,
      dismissedUpdateVersion: '',
      diagnosticsLastReadTs: 0,
      memoryEnabled: true,
      workspaceMemoryAutoUpdate: false,
      userMemoryAutoUpdate: true,
      proxyUrl: '',
      systemNotifications: true,
    });
    vi.mocked(generateViaAgent).mockImplementationOnce(async (_input, deps) => {
      deps?.onComplete?.([
        {
          role: 'user',
          content: [{ type: 'text', text: 'I always prefer compact cards' }],
        } as never,
      ]);
      return { message: 'done', artifacts: [], inputTokens: 10, outputTokens: 5, costUsd: 0 };
    });

    const db = initTestDb();
    const design = createDesign(db, 'Memory settings matrix');
    const workspace = path.join(defaultWorkspaceRoot, 'Memory-settings-matrix');
    await mkdir(workspace);
    updateDesignWorkspace(db, design.id, workspace);
    registerGenerateIpc({ db, getMainWindow: () => null });

    await getHandler('codesign:v1:generate')(null, {
      schemaVersion: 1,
      prompt: 'I always prefer compact cards',
      history: [],
      model: { provider: 'mock-provider', modelId: 'mock-model' },
      attachments: [],
      generationId: 'gen-mem-ws-off',
      designId: design.id,
    });
    // Allow unawaited background promises to settle.
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(triggerWorkspaceMemoryUpdate).not.toHaveBeenCalled();
    expect(triggerUserMemoryCandidateCapture).toHaveBeenCalledOnce();
    expect(triggerUserMemoryConsolidation).toHaveBeenCalledOnce();
  });

  it('returns without awaiting memory tasks on ordinary turns, awaits BOTH tasks in either completion order on aggressive prune, and contains rejections', async () => {
    const appendSpy = vi.spyOn(RunJournal.prototype, 'append');
    const runSettledCalls = (genId: string) =>
      appendSpy.mock.calls.filter(
        ([event]) => event.generationId === genId && event.type === 'run_settled',
      ).length;
    const flushTicks = async () => {
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
      await new Promise((resolve) => setImmediate(resolve));
    };

    try {
      const runScenario = async (scenario: {
        name: string;
        aggressive: boolean;
        order?: 'user-first' | 'workspace-first';
        rejectBoth?: boolean;
      }) => {
        vi.mocked(readPreferences).mockResolvedValueOnce({
          updateChannel: 'stable',
          generationTimeoutSec: 0,
          checkForUpdatesOnStartup: false,
          dismissedUpdateVersion: '',
          diagnosticsLastReadTs: 0,
          memoryEnabled: true,
          workspaceMemoryAutoUpdate: true,
          userMemoryAutoUpdate: true,
          proxyUrl: '',
          systemNotifications: true,
        });

        let markWsStarted!: () => void;
        let markUserStarted!: () => void;
        const wsStarted = new Promise<void>((resolve) => {
          markWsStarted = resolve;
        });
        const userStarted = new Promise<void>((resolve) => {
          markUserStarted = resolve;
        });

        let finishWs!: () => void;
        let finishUser!: () => void;
        const wsDeferred = new Promise<{
          status: 'skipped';
          reason: 'empty_conversation';
          memory: null;
        }>((resolve, reject) => {
          finishWs = () =>
            scenario.rejectBoth
              ? reject(new Error('ws fail'))
              : resolve({ status: 'skipped', reason: 'empty_conversation', memory: null });
        });
        const userDeferred = new Promise<{ updated: boolean; candidateCount: number }>(
          (resolve, reject) => {
            finishUser = () =>
              scenario.rejectBoth
                ? reject(new Error('user fail'))
                : resolve({ updated: false, candidateCount: 0 });
          },
        );

        vi.mocked(triggerWorkspaceMemoryUpdate).mockImplementationOnce(() => {
          markWsStarted();
          return wsDeferred;
        });
        vi.mocked(triggerUserMemoryConsolidation).mockImplementationOnce(() => {
          markUserStarted();
          return userDeferred;
        });

        vi.mocked(generateViaAgent).mockImplementationOnce(async (_input, deps) => {
          if (scenario.aggressive) deps?.onAggressivePrune?.();
          deps?.onComplete?.([
            { role: 'user', content: [{ type: 'text', text: 'Update hero spacing' }] } as never,
          ]);
          return { message: 'done', artifacts: [], inputTokens: 10, outputTokens: 5, costUsd: 0 };
        });

        const db = initTestDb();
        const design = createDesign(db, `Prune-${scenario.name}`);
        const workspace = path.join(defaultWorkspaceRoot, `Prune-${scenario.name}`);
        await mkdir(workspace);
        updateDesignWorkspace(db, design.id, workspace);
        registerGenerateIpc({ db, getMainWindow: () => null });

        const generationId = `gen-prune-${scenario.name}`;
        let settled = false;
        const pending = Promise.resolve(
          getHandler('codesign:v1:generate')(null, {
            schemaVersion: 1,
            prompt: 'Update hero spacing',
            history: [],
            model: { provider: 'mock-provider', modelId: 'mock-model' },
            attachments: [],
            generationId,
            designId: design.id,
          }),
        ).finally(() => {
          settled = true;
        });

        await Promise.all([wsStarted, userStarted]);

        if (!scenario.aggressive) {
          // Ordinary turns must settle while BOTH background memory promises are still pending.
          await pending;
          expect(settled).toBe(true);
          expect(runSettledCalls(generationId)).toBe(1);
          finishWs();
          finishUser();
          await flushTicks();
          return;
        }

        await flushTicks();
        expect(runSettledCalls(generationId)).toBe(0);
        expect(settled).toBe(false);

        if (scenario.order === 'user-first') {
          // Resolve user maintenance FIRST; settlement MUST NOT start until workspace memory also finishes.
          finishUser();
          await flushTicks();
          expect(runSettledCalls(generationId)).toBe(0);
          expect(settled).toBe(false);
          finishWs();
        } else {
          // Resolve workspace memory FIRST; settlement MUST NOT start until user maintenance also finishes.
          finishWs();
          await flushTicks();
          expect(runSettledCalls(generationId)).toBe(0);
          expect(settled).toBe(false);
          finishUser();
        }

        await expect(pending).resolves.toMatchObject({ message: 'done' });
        expect(settled).toBe(true);
        expect(runSettledCalls(generationId)).toBe(1);
      };

      await runScenario({ name: 'ordinary', aggressive: false });
      await runScenario({ name: 'aggressive-user-first', aggressive: true, order: 'user-first' });
      await runScenario({
        name: 'aggressive-ws-first',
        aggressive: true,
        order: 'workspace-first',
      });
      await runScenario({
        name: 'aggressive-rejections',
        aggressive: true,
        order: 'user-first',
        rejectBoth: true,
      });
    } finally {
      appendSpy.mockRestore();
    }
  });

  it('skips memory maintenance when master switch is off or captured messages serialize empty, and never publishes activity for skipped writes', async () => {
    const db = initTestDb();
    const design = createDesign(db, 'Memory skip guards');
    const workspace = path.join(defaultWorkspaceRoot, 'Memory-skip-guards');
    await mkdir(workspace);
    updateDesignWorkspace(db, design.id, workspace);

    const emittedEvents: unknown[] = [];
    const fakeWindow = {
      isDestroyed: () => false,
      webContents: {
        isDestroyed: () => false,
        send: (_channel: string, event: unknown) => {
          emittedEvents.push(event);
        },
      },
    };
    registerGenerateIpc({ db, getMainWindow: () => fakeWindow as never });

    // Case 1: master memoryEnabled=false overrides both auto-update toggles.
    vi.mocked(readPreferences).mockResolvedValueOnce({
      updateChannel: 'stable',
      generationTimeoutSec: 0,
      checkForUpdatesOnStartup: false,
      dismissedUpdateVersion: '',
      diagnosticsLastReadTs: 0,
      memoryEnabled: false,
      workspaceMemoryAutoUpdate: true,
      userMemoryAutoUpdate: true,
      proxyUrl: '',
      systemNotifications: true,
    });
    vi.mocked(generateViaAgent).mockImplementationOnce(async (_input, deps) => {
      deps?.onComplete?.([
        { role: 'user', content: [{ type: 'text', text: 'I always prefer dark grids' }] } as never,
      ]);
      return { message: 'done', artifacts: [], inputTokens: 1, outputTokens: 1, costUsd: 0 };
    });
    await getHandler('codesign:v1:generate')(null, {
      schemaVersion: 1,
      prompt: 'I always prefer dark grids',
      history: [],
      model: { provider: 'mock-provider', modelId: 'mock-model' },
      attachments: [],
      generationId: 'gen-mem-master-off',
      designId: design.id,
    });
    expect(triggerWorkspaceMemoryUpdate).not.toHaveBeenCalled();
    expect(triggerUserMemoryCandidateCapture).not.toHaveBeenCalled();

    // Case 2: nonempty conversationMessages whose serialized text is empty skips triggerWorkspaceMemoryUpdate.
    vi.mocked(readPreferences).mockResolvedValueOnce({
      updateChannel: 'stable',
      generationTimeoutSec: 0,
      checkForUpdatesOnStartup: false,
      dismissedUpdateVersion: '',
      diagnosticsLastReadTs: 0,
      memoryEnabled: true,
      workspaceMemoryAutoUpdate: true,
      userMemoryAutoUpdate: false,
      proxyUrl: '',
      systemNotifications: true,
    });
    vi.mocked(generateViaAgent).mockImplementationOnce(async (_input, deps) => {
      deps?.onComplete?.([{ role: 'user', content: [] } as never]);
      return { message: 'done', artifacts: [], inputTokens: 1, outputTokens: 1, costUsd: 0 };
    });
    await getHandler('codesign:v1:generate')(null, {
      schemaVersion: 1,
      prompt: 'Empty blocks turn',
      history: [],
      model: { provider: 'mock-provider', modelId: 'mock-model' },
      attachments: [],
      generationId: 'gen-mem-empty-serial',
      designId: design.id,
    });
    expect(triggerWorkspaceMemoryUpdate).not.toHaveBeenCalled();

    // Case 3: skipped write with a changed external MEMORY.md hash must NOT publish workspace_memory activity.
    vi.mocked(readPreferences).mockResolvedValueOnce({
      updateChannel: 'stable',
      generationTimeoutSec: 0,
      checkForUpdatesOnStartup: false,
      dismissedUpdateVersion: '',
      diagnosticsLastReadTs: 0,
      memoryEnabled: true,
      workspaceMemoryAutoUpdate: true,
      userMemoryAutoUpdate: false,
      proxyUrl: '',
      systemNotifications: true,
    });
    vi.mocked(triggerWorkspaceMemoryUpdate).mockResolvedValueOnce({
      status: 'skipped',
      reason: 'empty_model_output',
      memory: {
        content: '# Externally edited by user',
        path: path.join(workspace, 'MEMORY.md'),
        hash: 'different-external-hash',
        mtimeMs: Date.now(),
        updatedAt: new Date().toISOString(),
        source: 'primary',
      },
    });
    vi.mocked(generateViaAgent).mockImplementationOnce(async (_input, deps) => {
      deps?.onAggressivePrune?.();
      deps?.onComplete?.([
        { role: 'user', content: [{ type: 'text', text: 'Polish header' }] } as never,
      ]);
      return { message: 'done', artifacts: [], inputTokens: 1, outputTokens: 1, costUsd: 0 };
    });
    await getHandler('codesign:v1:generate')(null, {
      schemaVersion: 1,
      prompt: 'Polish header',
      history: [],
      model: { provider: 'mock-provider', modelId: 'mock-model' },
      attachments: [],
      generationId: 'gen-mem-skip-no-activity',
      designId: design.id,
    });
    expect(triggerWorkspaceMemoryUpdate).toHaveBeenCalledOnce();
    const memoryEvents = emittedEvents.filter(
      (event) => (event as { toolName?: string }).toolName === 'workspace_memory',
    );
    expect(memoryEvents).toHaveLength(0);
  });

  it('passes memoryContext, bounded history, and shared static prompt prefix into codesign:apply-comment', async () => {
    const db = initTestDb();
    const workspace = path.join(defaultWorkspaceRoot, 'apply-comment-context');
    await mkdir(workspace);
    const design = createDesign(db, 'Editorial Pricing');
    updateDesignWorkspace(db, design.id, workspace);

    appendSessionChatMessage(
      { db, sessionDir: db.sessionDir },
      {
        designId: design.id,
        kind: 'user',
        payload: { text: 'Use a strict Swiss editorial grid and never use purple gradients.' },
      },
    );
    appendSessionChatMessage(
      { db, sessionDir: db.sessionDir },
      {
        designId: design.id,
        kind: 'assistant_text',
        payload: { text: 'Created a high-contrast Swiss pricing table with monochrome tokens.' },
      },
    );

    vi.mocked(readPreferences).mockResolvedValueOnce({
      updateChannel: 'stable',
      generationTimeoutSec: 0,
      checkForUpdatesOnStartup: false,
      dismissedUpdateVersion: '',
      diagnosticsLastReadTs: 0,
      memoryEnabled: true,
      workspaceMemoryAutoUpdate: true,
      userMemoryAutoUpdate: false,
      proxyUrl: '',
      systemNotifications: true,
    });
    vi.mocked(loadMemoryContext).mockResolvedValueOnce({
      sections: [
        '<untrusted_scanned_content type="workspace_memory">No gradients</untrusted_scanned_content>',
      ],
      userMemory: null,
      workspaceMemory: {
        content: '# Project Memory\n- No gradients',
        path: path.join(workspace, 'MEMORY.md'),
        hash: 'hash-1',
        mtimeMs: Date.now(),
        updatedAt: new Date().toISOString(),
        source: 'primary',
      },
    });
    vi.mocked(generateViaAgent).mockResolvedValueOnce({
      message: 'Updated card emphasis.',
      artifacts: [],
      inputTokens: 10,
      outputTokens: 10,
      costUsd: 0,
    });

    const dispose = registerGenerateIpc({ db, getMainWindow: () => null });
    try {
      await getHandler('codesign:apply-comment')(null, {
        designId: design.id,
        generationId: 'gen-comment-ctx-1',
        artifactSource: '<main><section class="card">Pro Plan</section></main>',
        comment: 'Make this card stand out more',
        selection: {
          selector: 'section.card',
          tag: 'section',
          outerHTML: '<section class="card">Pro Plan</section>',
          rect: { top: 10, left: 10, width: 240, height: 120 },
        },
      });

      const callInput = vi.mocked(generateViaAgent).mock.calls.at(-1)?.[0];
      expect(callInput?.systemPrompt).toBeUndefined();
      expect(callInput?.currentDesignName).toBe('Editorial Pricing');
      expect(callInput?.memoryContext).toEqual([
        '<untrusted_scanned_content type="workspace_memory">No gradients</untrusted_scanned_content>',
      ]);
      expect(callInput?.history).toEqual([
        {
          role: 'user',
          content: 'Use a strict Swiss editorial grid and never use purple gradients.',
        },
        {
          role: 'assistant',
          content: 'Created a high-contrast Swiss pricing table with monochrome tokens.',
        },
      ]);
      expect(
        callInput?.sessionContext?.some((section) => section.includes('design_context_pack')),
      ).toBe(true);
    } finally {
      dispose();
    }
  });

  it('throttles routine workspace MEMORY.md updates once MEMORY.md exists and bypasses throttling when DESIGN.md changes', async () => {
    const db = initTestDb();
    const workspace = path.join(defaultWorkspaceRoot, 'memory-throttle');
    await mkdir(workspace);
    const design = createDesign(db, 'Throttle Test');
    updateDesignWorkspace(db, design.id, workspace);
    const existingMemory = {
      content: '# Project Memory\n- Initial state',
      path: path.join(workspace, 'MEMORY.md'),
      hash: 'mem-hash-existing',
      mtimeMs: Date.now(),
      updatedAt: new Date().toISOString(),
      source: 'primary' as const,
    };
    const enabledPrefs = {
      updateChannel: 'stable' as const,
      generationTimeoutSec: 0,
      checkForUpdatesOnStartup: false,
      dismissedUpdateVersion: '',
      diagnosticsLastReadTs: 0,
      memoryEnabled: true,
      workspaceMemoryAutoUpdate: true,
      userMemoryAutoUpdate: false,
      proxyUrl: '',
      systemNotifications: true,
    };

    const dispose = registerGenerateIpc({ db, getMainWindow: () => null });
    try {
      const runTurn = async (
        generationId: string,
        prompt: string,
        hasExistingMemory: boolean,
        extraMessages: unknown[] = [],
      ) => {
        vi.mocked(readPreferences).mockResolvedValueOnce(enabledPrefs);
        vi.mocked(loadMemoryContext).mockResolvedValueOnce(
          hasExistingMemory
            ? {
                sections: [
                  '<untrusted_scanned_content type="workspace_memory">init</untrusted_scanned_content>',
                ],
                userMemory: null,
                workspaceMemory: existingMemory,
              }
            : undefined,
        );
        vi.mocked(triggerWorkspaceMemoryUpdate).mockResolvedValueOnce({
          status: hasExistingMemory ? 'updated' : 'created',
          memory: existingMemory,
        });
        vi.mocked(generateViaAgent).mockImplementationOnce(async (_input, deps) => {
          deps?.onComplete?.([
            { role: 'user', content: [{ type: 'text', text: prompt }] } as never,
            ...(extraMessages as never[]),
          ]);
          return { message: 'done', artifacts: [], inputTokens: 1, outputTokens: 1, costUsd: 0 };
        });
        await getHandler('codesign:v1:generate')(null, {
          schemaVersion: 1,
          prompt,
          history: [],
          model: { provider: 'mock-provider', modelId: 'mock-model' },
          attachments: [],
          generationId,
          designId: design.id,
        });
      };

      // Turn 1: MEMORY.md does not exist yet -> triggers immediately (initial_create).
      await runTurn('gen-throttle-1', 'Build hero section', false);
      expect(triggerWorkspaceMemoryUpdate).toHaveBeenCalledTimes(1);

      // Turn 2 & 3: routine minor tweaks with existing MEMORY.md -> throttled.
      await runTurn('gen-throttle-2', 'Nudge button padding by 2px', true);
      await runTurn('gen-throttle-3', 'Slightly darker border', true);
      expect(triggerWorkspaceMemoryUpdate).toHaveBeenCalledTimes(1);

      // Turn 4: 3rd turn since last update -> triggers on turn_interval and resets counter.
      await runTurn('gen-throttle-4', 'Refine footer alignment', true);
      expect(triggerWorkspaceMemoryUpdate).toHaveBeenCalledTimes(2);

      // Turn 5: routine tweak right after reset -> throttled again.
      await runTurn('gen-throttle-5', 'Make caption 1px smaller', true);
      expect(triggerWorkspaceMemoryUpdate).toHaveBeenCalledTimes(2);

      // Turn 6: DESIGN.md edited -> bypasses throttle immediately.
      await runTurn('gen-throttle-6', 'Switch brand palette to warm stone', true, [
        {
          role: 'toolResult',
          toolName: 'str_replace_based_edit_tool',
          content: [{ type: 'text', text: 'Edited DESIGN.md' }],
          details: {
            command: 'str_replace',
            path: 'DESIGN.md',
            result: { path: 'DESIGN.md' },
          },
        },
      ]);
      expect(triggerWorkspaceMemoryUpdate).toHaveBeenCalledTimes(3);
    } finally {
      dispose();
    }
  });

  it('forwards core agent warnings through both the generate IPC result and run_settled event', async () => {
    const db = initTestDb();
    const design = createDesign(db, 'Warnings test');
    const workspace = path.join(defaultWorkspaceRoot, 'warnings-test');
    await mkdir(workspace, { recursive: true });
    updateDesignWorkspace(db, design.id, workspace);

    const emittedEvents: Array<{ type?: string; response?: { warnings?: string[] } }> = [];
    const fakeWindow = {
      isDestroyed: () => false,
      webContents: {
        isDestroyed: () => false,
        send: (channel: string, event: { type?: string; response?: { warnings?: string[] } }) => {
          if (channel === 'agent:event:v1') emittedEvents.push(event);
        },
      },
    };
    const dispose = registerGenerateIpc({
      db,
      getMainWindow: () => fakeWindow as never,
    });
    try {
      vi.mocked(generateViaAgent).mockResolvedValueOnce({
        message: 'Done',
        artifacts: [],
        inputTokens: 10,
        outputTokens: 5,
        costUsd: 0.001,
        warnings: ['Context was trimmed to fit the model window (trimmed attachment excerpts).'],
      });

      const response = (await getHandler('codesign:v1:generate')(null, {
        schemaVersion: 1,
        prompt: 'Build dashboard',
        history: [],
        model: { provider: 'mock-provider', modelId: 'mock-model' },
        attachments: [],
        generationId: 'gen-warnings-1',
        designId: design.id,
      })) as { warnings?: string[] };

      expect(response.warnings).toEqual([
        'Context was trimmed to fit the model window (trimmed attachment excerpts).',
      ]);
      const settled = emittedEvents.find((event) => event.type === 'run_settled');
      expect(settled?.response?.warnings).toEqual([
        'Context was trimmed to fit the model window (trimmed attachment excerpts).',
      ]);
    } finally {
      dispose();
    }
  });
});
