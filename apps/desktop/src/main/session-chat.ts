import path from 'node:path';
import type {
  ChatAppendInput,
  ChatMessageKind,
  ChatMessageRow,
  ChatToolCallPayload,
  CommentCreateInput,
  CommentRow,
  CommentUpdateInput,
  UsageTotals,
} from '@open-codesign/shared';
import {
  ActiveRunMessageV1,
  CodesignError,
  type CommentApplyResultV1,
  type CommentContentExpectations,
  CommentRowV1,
  commentContentFingerprint,
} from '@open-codesign/shared';
import { compactToolResultForHistory } from './ipc/tool-log';
import { type CachedSession, SessionFileCache } from './session-file-cache';
import { type Database, getDesign, listSnapshots, touchDesignActivity } from './snapshots-db';
import {
  type AgentWorkspaceBaselineV1,
  baselinesEqual,
  MAX_BASELINE_TWEAK_KEYS,
  MAX_TRACKED_BASELINE_FILES,
} from './workspace-baseline';
import { normalizeWorkspacePath } from './workspace-path';

export const CHAT_MESSAGE_CUSTOM_TYPE = 'open-codesign.chat.message';
export const CHAT_TOOL_STATUS_CUSTOM_TYPE = 'open-codesign.chat.tool_status';
export const CHAT_RUN_USAGE_CUSTOM_TYPE = 'open-codesign.chat.run_usage';
export const COMMENT_CUSTOM_TYPE = 'open-codesign.comment.v1';
export const ACTIVE_MESSAGE_CUSTOM_TYPE = 'open-codesign.active-message.v1';
export const AGENT_BASELINE_CUSTOM_TYPE = 'open-codesign.agent-baseline.v1';
const NATIVE_SEARCH_CUSTOM_TYPE = 'open-codesign.native-search.v1';
const MAX_BASELINE_RECORD_BYTES = 8 * 1024;

export function appendSessionNativeSearchMessage(
  opts: SessionChatStoreOptions,
  designId: string,
  message: import('@earendil-works/pi-ai').AssistantMessage,
): void {
  appendCustomEntry(opts, designId, NATIVE_SEARCH_CUSTOM_TYPE, { schemaVersion: 1, message });
}

export function readSessionNativeSearchMessages(
  opts: SessionChatStoreOptions,
  designId: string,
): import('@earendil-works/pi-ai').AssistantMessage[] {
  const session = openSession(opts, designId);
  if (!session) return [];
  const manager = session.manager;
  return manager
    .getEntries()
    .flatMap((entry) => {
      const custom = entry as CustomEntryLike;
      if (
        custom.type !== 'custom' ||
        custom.customType !== NATIVE_SEARCH_CUSTOM_TYPE ||
        !custom.data ||
        typeof custom.data !== 'object'
      )
        return [];
      const value = custom.data as {
        schemaVersion?: number;
        message?: import('@earendil-works/pi-ai').AssistantMessage;
      };
      const message = value.message;
      if (
        value.schemaVersion !== 1 ||
        message?.role !== 'assistant' ||
        !Array.isArray(message.content) ||
        !Array.isArray(message.nativeSearch?.output) ||
        !['openai', 'anthropic'].includes(message.nativeSearch.provider)
      )
        return [];
      return [message];
    })
    .slice(-100)
    .map((message) => structuredClone(message));
}

export interface SessionChatStoreOptions {
  db: Database;
  sessionDir: string;
}

export interface ChatToolStatusUpdate {
  designId: string;
  seq: number;
  status: 'done' | 'error';
  result?: unknown;
  durationMs?: number;
  errorMessage?: string;
  runResultEventKey?: string;
}

export interface ChatRunUsageUpdate {
  designId: string;
  runId: string;
  usage: UsageTotals;
  runEventKey?: string;
}

interface StoredChatMessage {
  schemaVersion: 1;
  id: number;
  seq: number;
  kind: ChatMessageKind;
  payload: unknown;
  snapshotId: string | null;
}

interface StoredToolStatusUpdate {
  schemaVersion: 1;
  seq: number;
  status: 'done' | 'error';
  result?: unknown;
  durationMs?: number;
  errorMessage?: string;
  runResultEventKey?: string;
}

interface StoredRunUsageUpdate {
  schemaVersion: 1;
  runId: string;
  usage: UsageTotals;
  runEventKey?: string;
}

type StoredCommentPatch = CommentUpdateInput & { appliedInSnapshotId?: null };
type StoredCommentEvent =
  | {
      schemaVersion: 1;
      action: 'add';
      row: CommentRow;
    }
  | {
      schemaVersion: 1;
      action: 'update';
      id: string;
      patch: StoredCommentPatch;
    }
  | {
      schemaVersion: 1;
      action: 'remove';
      id: string;
    }
  | {
      schemaVersion: 1;
      action: 'mark-applied';
      ids: string[];
      snapshotId: string;
    };

interface AppendSessionChatMessageOptions {
  touchActivity?: boolean;
}

interface CustomEntryLike {
  type?: string;
  customType?: string;
  data?: unknown;
  timestamp?: string;
}

function sessionFileForDesign(sessionDir: string, designId: string): string {
  const safeId = designId.replace(/[^A-Za-z0-9_-]/g, '_');
  return path.join(sessionDir, `${safeId}.jsonl`);
}

function resolveSessionCwd(opts: SessionChatStoreOptions, designId: string): string {
  const design = getDesign(opts.db, designId);
  if (design === null) {
    throw new CodesignError('Design not found', 'IPC_NOT_FOUND');
  }
  if (design.workspacePath === null) {
    throw new CodesignError('Design is not bound to a workspace', 'IPC_BAD_INPUT');
  }
  try {
    return normalizeWorkspacePath(design.workspacePath);
  } catch (cause) {
    throw new CodesignError('Stored workspace path is invalid', 'IPC_BAD_INPUT', { cause });
  }
}

const sessionCaches = new WeakMap<Database, SessionFileCache<SessionChatIndex>>();

function cacheFor(opts: SessionChatStoreOptions): SessionFileCache<SessionChatIndex> {
  let cache = sessionCaches.get(opts.db);
  if (!cache) {
    cache = new SessionFileCache((manager, designId) => {
      const index = emptyChatIndex(designId);
      for (const entry of manager.getEntries()) applyChatEntry(index, entry);
      return index;
    }, applyChatEntry);
    sessionCaches.set(opts.db, cache);
  }
  return cache;
}

function openSession(
  opts: SessionChatStoreOptions,
  designId: string,
  create = false,
): CachedSession<SessionChatIndex> | null {
  const session = cacheFor(opts).get(
    sessionFileForDesign(opts.sessionDir, designId),
    resolveSessionCwd(opts, designId),
    designId,
    create,
  );
  return session;
}

function appendCustomEntry(
  opts: SessionChatStoreOptions,
  designId: string,
  type: string,
  data: unknown,
) {
  const session = openSession(opts, designId, true);
  if (!session) throw new CodesignError('Session unavailable', 'IPC_DB_ERROR');
  return cacheFor(opts).append(session, type, data);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseStoredMessage(value: unknown): StoredChatMessage | null {
  if (!isRecord(value)) return null;
  if (value['schemaVersion'] !== 1) return null;
  if (typeof value['id'] !== 'number') return null;
  if (typeof value['seq'] !== 'number') return null;
  if (typeof value['kind'] !== 'string') return null;
  const snapshotId = value['snapshotId'];
  if (snapshotId !== null && typeof snapshotId !== 'string') return null;
  return {
    schemaVersion: 1,
    id: value['id'],
    seq: value['seq'],
    kind: value['kind'] as ChatMessageKind,
    payload: value['payload'] ?? {},
    snapshotId,
  };
}

function parseStatusUpdate(value: unknown): StoredToolStatusUpdate | null {
  if (!isRecord(value)) return null;
  if (value['schemaVersion'] !== 1) return null;
  if (typeof value['seq'] !== 'number') return null;
  if (value['status'] !== 'done' && value['status'] !== 'error') return null;
  const base: StoredToolStatusUpdate = {
    schemaVersion: 1,
    seq: value['seq'],
    status: value['status'],
  };
  return {
    ...base,
    ...(value['result'] !== undefined ? { result: value['result'] } : {}),
    ...(typeof value['durationMs'] === 'number' ? { durationMs: value['durationMs'] } : {}),
    ...(typeof value['errorMessage'] === 'string' ? { errorMessage: value['errorMessage'] } : {}),
    ...(typeof value['runResultEventKey'] === 'string'
      ? { runResultEventKey: value['runResultEventKey'] }
      : {}),
  };
}

function parseCommentEvent(value: unknown): StoredCommentEvent | null {
  if (!isRecord(value)) return null;
  if (value['schemaVersion'] !== 1) return null;
  const action = value['action'];
  if (action === 'add') {
    const parsed = CommentRowV1.safeParse(value['row']);
    if (!parsed.success) return null;
    return { schemaVersion: 1, action, row: parsed.data };
  }
  if (action === 'update') {
    if (typeof value['id'] !== 'string') return null;
    const patch = value['patch'];
    if (!isRecord(patch)) return null;
    const nextPatch: StoredCommentPatch = {};
    if (patch['appliedInSnapshotId'] === null) nextPatch.appliedInSnapshotId = null;
    if (typeof patch['text'] === 'string') nextPatch.text = patch['text'];
    if (
      patch['status'] === 'pending' ||
      patch['status'] === 'applied' ||
      patch['status'] === 'dismissed'
    ) {
      nextPatch.status = patch['status'];
    }
    if (Object.keys(nextPatch).length === 0) return null;
    return { schemaVersion: 1, action, id: value['id'], patch: nextPatch };
  }
  if (action === 'remove') {
    if (typeof value['id'] !== 'string') return null;
    return { schemaVersion: 1, action, id: value['id'] };
  }
  if (action === 'mark-applied') {
    if (!Array.isArray(value['ids']) || !value['ids'].every((id) => typeof id === 'string')) {
      return null;
    }
    if (typeof value['snapshotId'] !== 'string' || value['snapshotId'].length === 0) return null;
    return {
      schemaVersion: 1,
      action,
      ids: value['ids'],
      snapshotId: value['snapshotId'],
    };
  }
  return null;
}

function applyStatusUpdate(row: ChatMessageRow, update: StoredToolStatusUpdate): ChatMessageRow {
  if (row.kind !== 'tool_call') return row;
  const prev = { ...(isRecord(row.payload) ? row.payload : {}) };
  if (update.runResultEventKey !== undefined) {
    // A committed tool result replaces errors inferred by run settlement.
    delete prev['error'];
    delete prev['errorMessage'];
  }
  const nextPayload: ChatToolCallPayload = {
    ...(prev as unknown as ChatToolCallPayload),
    status: update.status,
    ...(update.runResultEventKey !== undefined
      ? { runResultEventKey: update.runResultEventKey }
      : {}),
    ...(update.result !== undefined ? { result: update.result } : {}),
    ...(update.durationMs !== undefined ? { durationMs: update.durationMs } : {}),
    ...(update.errorMessage !== undefined
      ? { error: { message: update.errorMessage }, errorMessage: update.errorMessage }
      : {}),
  };
  return { ...row, payload: nextPayload };
}

function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function parseUsageTotals(value: unknown): UsageTotals | null {
  if (!isRecord(value) || Array.isArray(value)) return null;
  if (
    !isFiniteNonNegative(value['inputTokens']) ||
    !isFiniteNonNegative(value['outputTokens']) ||
    !isFiniteNonNegative(value['costUsd'])
  ) {
    return null;
  }
  const cacheReadRaw = value['cacheReadTokens'];
  const cacheWriteRaw = value['cacheWriteTokens'];
  const cacheReadTokens =
    isFiniteNonNegative(cacheReadRaw) && cacheReadRaw > 0 ? cacheReadRaw : undefined;
  const cacheWriteTokens =
    isFiniteNonNegative(cacheWriteRaw) && cacheWriteRaw > 0 ? cacheWriteRaw : undefined;
  return {
    inputTokens: value['inputTokens'],
    outputTokens: value['outputTokens'],
    ...(cacheReadTokens !== undefined ? { cacheReadTokens } : {}),
    ...(cacheWriteTokens !== undefined ? { cacheWriteTokens } : {}),
    costUsd: value['costUsd'],
  };
}

function parseRunUsageUpdate(value: unknown): StoredRunUsageUpdate | null {
  if (!isRecord(value)) return null;
  if (value['schemaVersion'] !== 1) return null;
  if (typeof value['runId'] !== 'string' || value['runId'].length === 0) return null;
  const usage = parseUsageTotals(value['usage']);
  if (!usage) return null;
  return {
    schemaVersion: 1,
    runId: value['runId'],
    usage,
    ...(typeof value['runEventKey'] === 'string' ? { runEventKey: value['runEventKey'] } : {}),
  };
}

function mergeUsageTotals(previous: UsageTotals | undefined, next: UsageTotals): UsageTotals {
  if (!previous) return { ...next };
  const cacheReadTokens = Math.max(previous.cacheReadTokens ?? 0, next.cacheReadTokens ?? 0);
  const cacheWriteTokens = Math.max(previous.cacheWriteTokens ?? 0, next.cacheWriteTokens ?? 0);
  return {
    inputTokens: Math.max(previous.inputTokens, next.inputTokens),
    outputTokens: Math.max(previous.outputTokens, next.outputTokens),
    ...(cacheReadTokens > 0 ? { cacheReadTokens } : {}),
    ...(cacheWriteTokens > 0 ? { cacheWriteTokens } : {}),
    costUsd: Math.max(previous.costUsd, next.costUsd),
  };
}

function rowWithoutUsage(row: ChatMessageRow): ChatMessageRow {
  if (!isRecord(row.payload) || !Object.hasOwn(row.payload, 'usage')) return row;
  const { usage: _removed, ...rest } = row.payload;
  return { ...row, payload: rest };
}

function rowWithUsage(row: ChatMessageRow, usage: UsageTotals): ChatMessageRow {
  const prev = isRecord(row.payload) ? row.payload : {};
  return { ...row, payload: { ...prev, usage: { ...usage } } };
}

function applyRunUsageToLatestRow(index: SessionChatIndex, runId: string): void {
  const usage = index.runUsage.get(runId);
  if (!usage) return;
  const position = index.runLastRow.get(runId);
  if (position === undefined) return;
  const row = index.rows[position];
  if (!row) return;
  index.rows[position] = rowWithUsage(row, usage);
}

interface SessionChatIndex {
  designId: string;
  rows: ChatMessageRow[];
  rowIndexes: Map<number, number>;
  eventKeys: Set<string>;
  tools: Map<string, number>;
  assistantRuns: Set<string>;
  runningTools: Map<string, Set<number>>;
  runLastRow: Map<string, number>;
  runUsage: Map<string, UsageTotals>;
  activeMessages: Map<string, ActiveRunMessageV1>;
  deliveredIds: Set<string>;
  latestBaseline: AgentWorkspaceBaselineV1 | null;
}

function emptyChatIndex(designId: string): SessionChatIndex {
  return {
    designId,
    rows: [],
    rowIndexes: new Map(),
    eventKeys: new Set(),
    tools: new Map(),
    assistantRuns: new Set(),
    runningTools: new Map(),
    runLastRow: new Map(),
    runUsage: new Map(),
    activeMessages: new Map(),
    deliveredIds: new Set(),
    latestBaseline: null,
  };
}

function parseAgentBaseline(value: unknown): AgentWorkspaceBaselineV1 | null {
  if (!isRecord(value)) return null;
  if (value['schemaVersion'] !== 1) return null;
  if (typeof value['generationId'] !== 'string' || value['generationId'].length === 0) return null;
  if (typeof value['capturedAt'] !== 'string' || value['capturedAt'].length === 0) return null;
  const entryPath = value['entryPath'];
  if (entryPath !== null && typeof entryPath !== 'string') return null;
  const entrySha256 = value['entrySha256'];
  if (entrySha256 !== null && typeof entrySha256 !== 'string') return null;
  const designMdSha256 = value['designMdSha256'];
  if (designMdSha256 !== null && typeof designMdSha256 !== 'string') return null;

  let tweakTokens: AgentWorkspaceBaselineV1['tweakTokens'] = null;
  if (value['tweakTokens'] !== null && value['tweakTokens'] !== undefined) {
    if (!isRecord(value['tweakTokens']) || Array.isArray(value['tweakTokens'])) return null;
    const entries = Object.entries(value['tweakTokens']);
    if (entries.length > MAX_BASELINE_TWEAK_KEYS) return null;
    const parsedTokens: Record<string, string | number | boolean> = {};
    for (const [k, v] of entries) {
      if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') return null;
      parsedTokens[k] = v;
    }
    tweakTokens = parsedTokens;
  }

  let trackedFileHashes: Record<string, string> | undefined;
  if (value['trackedFileHashes'] !== undefined) {
    if (!isRecord(value['trackedFileHashes']) || Array.isArray(value['trackedFileHashes'])) {
      return null;
    }
    const entries = Object.entries(value['trackedFileHashes']);
    if (entries.length > MAX_TRACKED_BASELINE_FILES) return null;
    const parsedHashes: Record<string, string> = {};
    for (const [k, v] of entries) {
      if (typeof v !== 'string') return null;
      parsedHashes[k] = v;
    }
    trackedFileHashes = parsedHashes;
  }

  let skippedFiles: string[] | undefined;
  if (value['skippedFiles'] !== undefined) {
    if (
      !Array.isArray(value['skippedFiles']) ||
      !value['skippedFiles'].every((item) => typeof item === 'string')
    ) {
      return null;
    }
    skippedFiles = value['skippedFiles'].slice(0, 32);
  }

  return {
    schemaVersion: 1,
    generationId: value['generationId'],
    capturedAt: value['capturedAt'],
    entryPath,
    entrySha256,
    tweakTokens,
    designMdSha256,
    ...(trackedFileHashes !== undefined ? { trackedFileHashes } : {}),
    ...(skippedFiles !== undefined ? { skippedFiles } : {}),
  };
}

function toolKey(runId: string, toolId: unknown): string {
  return JSON.stringify([runId, typeof toolId, toolId]);
}

function indexRow(index: SessionChatIndex, row: ChatMessageRow): void {
  const position = index.rows.length;
  index.rows.push(row);
  if (!index.rowIndexes.has(row.seq)) index.rowIndexes.set(row.seq, position);
  const data = isRecord(row.payload) ? row.payload : {};
  if (typeof data['runEventKey'] === 'string') index.eventKeys.add(data['runEventKey']);
  const run = data['runId'];
  if (typeof run !== 'string') return;
  if (row.kind !== 'user') {
    const previousPos = index.runLastRow.get(run);
    if (previousPos !== undefined) {
      const previousRow = index.rows[previousPos];
      if (previousRow) index.rows[previousPos] = rowWithoutUsage(previousRow);
    }
    index.runLastRow.set(run, position);
    const inlineUsage = parseUsageTotals(data['usage']);
    if (inlineUsage) {
      index.runUsage.set(run, mergeUsageTotals(index.runUsage.get(run), inlineUsage));
    }
    applyRunUsageToLatestRow(index, run);
  }
  if (row.kind === 'assistant_text') index.assistantRuns.add(run);
  if (row.kind !== 'tool_call') return;
  const key = toolKey(run, data['toolCallId']);
  if (!index.tools.has(key)) index.tools.set(key, position);
  if (data['status'] === 'running') {
    let running = index.runningTools.get(run);
    if (!running) {
      running = new Set();
      index.runningTools.set(run, running);
    }
    running.add(position);
  }
}

function applyChatEntry(index: SessionChatIndex, raw: unknown): void {
  const entry = raw as CustomEntryLike;
  if (entry.type !== 'custom') return;
  if (entry.customType === ACTIVE_MESSAGE_CUSTOM_TYPE) {
    const message = ActiveRunMessageV1.parse(entry.data);
    if (index.designId && message.designId !== index.designId)
      throw new CodesignError('Stored message belongs to another design.', 'IPC_DB_ERROR');
    index.activeMessages.set(message.messageId, message);
    if (message.status !== 'delivered' || index.deliveredIds.has(message.messageId)) return;
    index.deliveredIds.add(message.messageId);
    indexRow(index, {
      schemaVersion: 1,
      id: index.rows.length,
      seq: index.rows.length,
      designId: message.designId,
      kind: 'user',
      payload: { text: message.text, activeMessageId: message.messageId, mode: message.mode },
      snapshotId: null,
      createdAt: entry.timestamp ?? message.createdAt,
    });
  } else if (entry.customType === CHAT_MESSAGE_CUSTOM_TYPE) {
    const stored = parseStoredMessage(entry.data);
    if (!stored) throw new CodesignError('Malformed stored chat message entry', 'IPC_DB_ERROR');
    indexRow(index, {
      schemaVersion: 1,
      id: stored.id,
      seq: stored.seq,
      designId: index.designId,
      kind: stored.kind,
      payload: stored.payload,
      snapshotId: stored.snapshotId,
      createdAt: entry.timestamp ?? new Date(0).toISOString(),
    });
  } else if (entry.customType === CHAT_TOOL_STATUS_CUSTOM_TYPE) {
    const update = parseStatusUpdate(entry.data);
    if (!update) throw new CodesignError('Malformed stored chat tool-status entry', 'IPC_DB_ERROR');
    const position = index.rowIndexes.get(update.seq);
    if (position === undefined) return;
    const previous = index.rows[position];
    if (!previous) return;
    const row = applyStatusUpdate(previous, update);
    index.rows[position] = row;
    const data = isRecord(row.payload) ? row.payload : {};
    if (typeof data['runId'] === 'string' && data['status'] !== 'running')
      index.runningTools.get(data['runId'])?.delete(position);
  } else if (entry.customType === CHAT_RUN_USAGE_CUSTOM_TYPE) {
    const update = parseRunUsageUpdate(entry.data);
    if (!update) throw new CodesignError('Malformed stored chat run-usage entry', 'IPC_DB_ERROR');
    if (update.runEventKey !== undefined) index.eventKeys.add(update.runEventKey);
    index.runUsage.set(
      update.runId,
      mergeUsageTotals(index.runUsage.get(update.runId), update.usage),
    );
    applyRunUsageToLatestRow(index, update.runId);
  } else if (entry.customType === AGENT_BASELINE_CUSTOM_TYPE) {
    const baseline = parseAgentBaseline(entry.data);
    if (baseline !== null) {
      index.latestBaseline = baseline;
    }
  }
}

export function getLatestAgentBaseline(
  opts: SessionChatStoreOptions,
  designId: string,
): AgentWorkspaceBaselineV1 | null {
  const baseline = openSession(opts, designId)?.state.latestBaseline ?? null;
  return baseline ? structuredClone(baseline) : null;
}

export type AgentBaselineRecordStatus = 'recorded' | 'unchanged' | 'oversize' | 'invalid';

function baselineByteSize(baseline: AgentWorkspaceBaselineV1): number {
  return Buffer.byteLength(JSON.stringify(baseline), 'utf8');
}

function trimBaselineToFit(baseline: AgentWorkspaceBaselineV1): AgentWorkspaceBaselineV1 {
  if (baselineByteSize(baseline) <= MAX_BASELINE_RECORD_BYTES) return baseline;
  // Step 1: cap long string tweak values to 160 chars.
  let candidate: AgentWorkspaceBaselineV1 = baseline;
  if (candidate.tweakTokens !== null) {
    const cappedTokens: Record<string, string | number | boolean> = {};
    for (const [k, v] of Object.entries(candidate.tweakTokens)) {
      cappedTokens[k] = typeof v === 'string' && v.length > 160 ? v.slice(0, 160) : v;
    }
    candidate = { ...candidate, tweakTokens: cappedTokens };
    if (baselineByteSize(candidate) <= MAX_BASELINE_RECORD_BYTES) return candidate;
  }
  // Step 2: drop tweakTokens if still over 8 KB.
  if (candidate.tweakTokens !== null) {
    candidate = { ...candidate, tweakTokens: null };
    if (baselineByteSize(candidate) <= MAX_BASELINE_RECORD_BYTES) return candidate;
  }
  // Step 3: trim trackedFileHashes while keeping entry/DESIGN.md hashes.
  if (candidate.trackedFileHashes !== undefined) {
    const entries = Object.entries(candidate.trackedFileHashes);
    const { trackedFileHashes: _droppedHashes, ...withoutTracked } = candidate;
    while (entries.length > 0) {
      entries.pop();
      const next: AgentWorkspaceBaselineV1 =
        entries.length > 0
          ? { ...withoutTracked, trackedFileHashes: Object.fromEntries(entries) }
          : withoutTracked;
      if (baselineByteSize(next) <= MAX_BASELINE_RECORD_BYTES) return next;
    }
    return withoutTracked;
  }
  return candidate;
}

export function recordAgentBaselineIfChanged(
  opts: SessionChatStoreOptions,
  designId: string,
  baseline: AgentWorkspaceBaselineV1,
): AgentBaselineRecordStatus {
  const validated = parseAgentBaseline(baseline);
  if (validated === null) return 'invalid';
  const fitted = trimBaselineToFit(validated);
  if (baselineByteSize(fitted) > MAX_BASELINE_RECORD_BYTES) {
    return 'oversize';
  }
  const existing = openSession(opts, designId)?.state.latestBaseline ?? null;
  if (baselinesEqual(existing, fitted)) return 'unchanged';
  appendCustomEntry(opts, designId, AGENT_BASELINE_CUSTOM_TYPE, fitted);
  return 'recorded';
}

export function sessionChatProjection(opts: SessionChatStoreOptions, designId: string) {
  const index = openSession(opts, designId)?.state;
  return {
    hasEvent: (key: string) => index?.eventKeys.has(key) ?? false,
    activeMessage: (id: string) => structuredClone(index?.activeMessages.get(id)),
    tool: (runId: string, id: unknown) => {
      const pos = index?.tools.get(toolKey(runId, id));
      return pos === undefined ? undefined : structuredClone(index?.rows[pos]);
    },
    hasAssistant: (runId: string) => index?.assistantRuns.has(runId) ?? false,
    runningTools: (runId: string) =>
      [...(index?.runningTools.get(runId) ?? [])].flatMap((pos) => {
        const row = index?.rows[pos];
        return row ? [structuredClone(row)] : [];
      }),
  };
}

export function listSessionChatMessages(
  opts: SessionChatStoreOptions,
  designId: string,
): ChatMessageRow[] {
  return structuredClone(openSession(opts, designId)?.state.rows ?? []);
}

export function appendSessionActiveMessage(
  opts: SessionChatStoreOptions,
  message: ActiveRunMessageV1,
): void {
  const checked = ActiveRunMessageV1.parse(message);
  appendCustomEntry(opts, checked.designId, ACTIVE_MESSAGE_CUSTOM_TYPE, checked);
}

export function listSessionActiveMessages(
  opts: SessionChatStoreOptions,
  designId: string,
): ActiveRunMessageV1[] {
  return structuredClone([...(openSession(opts, designId)?.state.activeMessages.values() ?? [])]);
}

function replayCommentEvents(designId: string, entries: unknown[]): CommentRow[] {
  const rows = new Map<string, CommentRow>();
  for (const raw of entries) {
    const entry = raw as CustomEntryLike;
    if (entry.type !== 'custom' || entry.customType !== COMMENT_CUSTOM_TYPE) continue;
    const event = parseCommentEvent(entry.data);
    if (event === null) {
      throw new CodesignError('Malformed stored comment entry', 'IPC_DB_ERROR');
    }
    if (event.action === 'add') {
      if (event.row.designId === designId) rows.set(event.row.id, event.row);
      continue;
    }
    if (event.action === 'update') {
      const row = rows.get(event.id);
      if (row !== undefined) rows.set(event.id, { ...row, ...event.patch });
      continue;
    }
    if (event.action === 'remove') {
      rows.delete(event.id);
      continue;
    }
    for (const id of event.ids) {
      const row = rows.get(id);
      if (row !== undefined) {
        rows.set(id, {
          ...row,
          status: 'applied',
          appliedInSnapshotId: event.snapshotId,
        });
      }
    }
  }
  return Array.from(rows.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function listSessionComments(
  opts: SessionChatStoreOptions,
  designId: string,
  snapshotId?: string,
): CommentRow[] {
  const session = openSession(opts, designId);
  if (!session) return [];
  const manager = session.manager;
  const rows = replayCommentEvents(designId, manager.getEntries());
  return snapshotId === undefined ? rows : rows.filter((row) => row.snapshotId === snapshotId);
}

export function listPendingSessionCommentEdits(
  opts: SessionChatStoreOptions,
  designId: string,
): CommentRow[] {
  return listSessionComments(opts, designId).filter(
    (row) => row.kind === 'edit' && row.status === 'pending',
  );
}

function appendCommentEvent(
  opts: SessionChatStoreOptions,
  designId: string,
  event: StoredCommentEvent,
): void {
  const entry = appendCustomEntry(opts, designId, COMMENT_CUSTOM_TYPE, event);
  const createdAt = entry?.timestamp ?? new Date().toISOString();
  touchDesignActivity(opts.db, designId, createdAt);
}

export function appendSessionComment(
  opts: SessionChatStoreOptions,
  input: CommentCreateInput,
): CommentRow {
  const createdAt = new Date().toISOString();
  const row = CommentRowV1.parse({
    schemaVersion: 1,
    id: crypto.randomUUID(),
    designId: input.designId,
    snapshotId: input.snapshotId,
    kind: input.kind,
    selector: input.selector,
    tag: input.tag,
    outerHTML: input.outerHTML,
    rect: input.rect,
    text: input.text,
    status: 'pending',
    createdAt,
    appliedInSnapshotId: null,
    ...(input.scope !== undefined ? { scope: input.scope } : {}),
    ...(input.parentOuterHTML !== undefined ? { parentOuterHTML: input.parentOuterHTML } : {}),
    ...(input.sourcePath !== undefined ? { sourcePath: input.sourcePath } : {}),
    ...(input.videoAnchor !== undefined ? { videoAnchor: input.videoAnchor } : {}),
  });
  appendCommentEvent(opts, input.designId, {
    schemaVersion: 1,
    action: 'add',
    row,
  });
  return row;
}

export function updateSessionComment(
  opts: SessionChatStoreOptions,
  designId: string,
  id: string,
  patch: CommentUpdateInput,
): CommentRow | null {
  const existing = listSessionComments(opts, designId).find((row) => row.id === id);
  if (existing === undefined) return null;
  const nextPatch: StoredCommentPatch =
    existing.kind === 'edit' && patch.text !== undefined && patch.text !== existing.text
      ? { ...patch, status: 'pending', appliedInSnapshotId: null }
      : patch;
  appendCommentEvent(opts, designId, { schemaVersion: 1, action: 'update', id, patch: nextPatch });
  return { ...existing, ...nextPatch };
}

export function removeSessionComment(
  opts: SessionChatStoreOptions,
  designId: string,
  id: string,
): boolean {
  const exists = listSessionComments(opts, designId).some((row) => row.id === id);
  if (!exists) return false;
  appendCommentEvent(opts, designId, { schemaVersion: 1, action: 'remove', id });
  return true;
}

export function markSessionCommentsApplied(
  opts: SessionChatStoreOptions,
  designId: string,
  ids: string[],
  snapshotId: string,
): CommentRow[] {
  const uniqueIds = Array.from(new Set(ids));
  if (uniqueIds.length === 0) return [];
  const rows = listSessionComments(opts, designId);
  const existingIds = new Set(rows.map((row) => row.id));
  const presentIds = uniqueIds.filter((id) => existingIds.has(id));
  if (presentIds.length === 0) return [];
  appendCommentEvent(opts, designId, {
    schemaVersion: 1,
    action: 'mark-applied',
    ids: presentIds,
    snapshotId,
  });
  return listSessionComments(opts, designId).filter((row) => presentIds.includes(row.id));
}

export function markSessionCommentsAppliedIfUnchanged(
  opts: SessionChatStoreOptions,
  designId: string,
  ids: string[],
  snapshotId: string,
  expectedContent: CommentContentExpectations,
): CommentApplyResultV1 {
  const rows = new Map(listSessionComments(opts, designId).map((row) => [row.id, row]));
  const matched: string[] = [];
  const conflictedIds: string[] = [];
  for (const id of new Set(ids)) {
    const row = rows.get(id);
    if (
      row?.kind === 'edit' &&
      row.status === 'pending' &&
      expectedContent[id] === commentContentFingerprint(row)
    ) {
      matched.push(id);
    } else {
      conflictedIds.push(id);
    }
  }
  // The comparison and append are synchronous on the main-process event loop.
  return {
    schemaVersion: 1,
    applied: markSessionCommentsApplied(opts, designId, matched, snapshotId),
    conflictedIds,
  };
}
export function appendSessionChatMessage(
  opts: SessionChatStoreOptions,
  input: ChatAppendInput,
  options: AppendSessionChatMessageOptions = {},
): ChatMessageRow {
  const session = openSession(opts, input.designId, true);
  if (!session) throw new CodesignError('Session unavailable', 'IPC_DB_ERROR');
  const seq = session.state.rows.length;
  const stored: StoredChatMessage = {
    schemaVersion: 1,
    id: seq,
    seq,
    kind: input.kind,
    payload: input.payload ?? {},
    snapshotId: input.snapshotId ?? null,
  };
  const entry = cacheFor(opts).append(session, CHAT_MESSAGE_CUSTOM_TYPE, stored);
  const createdAt = entry?.timestamp ?? new Date().toISOString();
  if (options.touchActivity !== false) {
    touchDesignActivity(opts.db, input.designId, createdAt);
  }
  return {
    schemaVersion: 1,
    id: stored.id,
    designId: input.designId,
    seq,
    kind: input.kind,
    payload: stored.payload,
    snapshotId: stored.snapshotId,
    createdAt,
  };
}

export function appendSessionToolStatus(
  opts: SessionChatStoreOptions,
  input: ChatToolStatusUpdate,
): void {
  const session = openSession(opts, input.designId);
  const position = session?.state.rowIndexes.get(input.seq);
  const row = position === undefined ? undefined : session?.state.rows[position];
  if (!session || row?.kind !== 'tool_call') return;
  const toolName =
    typeof (row.payload as { toolName?: unknown } | null)?.toolName === 'string'
      ? ((row.payload as { toolName: string }).toolName ?? 'unknown')
      : 'unknown';
  const stored: StoredToolStatusUpdate = {
    schemaVersion: 1,
    seq: input.seq,
    status: input.status,
    ...(input.result !== undefined
      ? { result: compactToolResultForHistory(toolName, input.result) }
      : {}),
    ...(input.durationMs !== undefined ? { durationMs: input.durationMs } : {}),
    ...(input.errorMessage !== undefined ? { errorMessage: input.errorMessage } : {}),
    ...(input.runResultEventKey !== undefined
      ? { runResultEventKey: input.runResultEventKey }
      : {}),
  };
  const entry = cacheFor(opts).append(session, CHAT_TOOL_STATUS_CUSTOM_TYPE, stored);
  touchDesignActivity(opts.db, input.designId, entry?.timestamp ?? new Date().toISOString());
}

export function appendSessionRunUsage(
  opts: SessionChatStoreOptions,
  input: ChatRunUsageUpdate,
): void {
  const usage = parseUsageTotals(input.usage);
  if (!usage || input.runId.length === 0) return;
  const session = openSession(opts, input.designId, true);
  if (!session) throw new CodesignError('Session unavailable', 'IPC_DB_ERROR');
  const stored: StoredRunUsageUpdate = {
    schemaVersion: 1,
    runId: input.runId,
    usage,
    ...(input.runEventKey !== undefined ? { runEventKey: input.runEventKey } : {}),
  };
  cacheFor(opts).append(session, CHAT_RUN_USAGE_CUSTOM_TYPE, stored);
}

export function seedSessionChatFromSnapshots(
  opts: SessionChatStoreOptions,
  designId: string,
): number {
  if (listSessionChatMessages(opts, designId).length > 0) return 0;

  const snapshots = listSnapshots(opts.db, designId).slice().reverse();
  let inserted = 0;
  for (const snapshot of snapshots) {
    if (typeof snapshot.prompt === 'string' && snapshot.prompt.trim().length > 0) {
      appendSessionChatMessage(
        opts,
        {
          designId,
          kind: 'user',
          payload: { text: snapshot.prompt },
        },
        { touchActivity: false },
      );
      inserted += 1;
    }
    appendSessionChatMessage(
      opts,
      {
        designId,
        kind: 'artifact_delivered',
        payload: { createdAt: snapshot.createdAt },
        snapshotId: snapshot.id,
      },
      { touchActivity: false },
    );
    inserted += 1;
  }
  return inserted;
}
