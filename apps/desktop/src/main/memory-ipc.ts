/**
 * Main-process memory I/O.
 *
 * Global user memory lives under userData. Workspace MEMORY.md lives beside
 * App.jsx / DESIGN.md and is user-readable.
 */

import { createHash } from 'node:crypto';
import {
  appendFile,
  lstat,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import {
  formatMemoryContext,
  serializeMessagesForMemory,
  type UpdateUserMemoryInput,
  type UpdateWorkspaceMemoryInput,
  updateUserMemory,
  updateWorkspaceMemory,
} from '@open-codesign/core';
import { getCodexTokenStore } from './codex-oauth-ipc';
import { canonicalInvokeBaseUrl } from './effective-provider-contract';
import { app, ipcMain, shell } from './electron-runtime';
import { getLogger } from './logger';
import { getApiKeyForProvider, getCachedConfig, hasApiKeyForProvider } from './onboarding-ipc';
import { resolveActiveModel } from './provider-settings';
import { resolveCredentialForProvider } from './resolve-api-key';
import { normalizeWorkspacePath } from './workspace-path';

const log = getLogger('main:memory');
const PRIMARY_WORKSPACE_MEMORY = 'MEMORY.md';
const LEGACY_WORKSPACE_MEMORY = 'memory.md';
const USER_MEMORY_REL = ['memory', 'user.md'] as const;
const USER_CANDIDATES_REL = ['memory', 'user-candidates.jsonl'] as const;
const USER_MEMORY_CANDIDATE_THRESHOLD = 5;
const USER_MEMORY_CONSOLIDATION_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
/** Matches `workspace-reader.ts` MAX_SINGLE_FILE_BYTES so `view()` hints only fire for readable files. */
const MAX_WORKSPACE_READABLE_BYTES = 2 * 1024 * 1024;

export interface MemoryFileRead {
  content: string;
  path: string;
  hash: string;
  mtimeMs: number;
  updatedAt: string;
  source: 'primary' | 'legacy' | 'user';
  readableInWorkspace?: boolean | undefined;
}

export interface LoadedMemoryContext {
  sections: string[];
  userMemory: MemoryFileRead | null;
  workspaceMemory: MemoryFileRead | null;
}

interface TriggerWorkspaceMemoryUpdateOpts
  extends Omit<UpdateWorkspaceMemoryInput, 'existingMemory'> {
  workspacePath: string;
}

export interface UserMemoryCandidateCaptureInput {
  designId: string;
  designName: string;
  userMessages: string[];
}

export interface TriggerUserMemoryConsolidationOpts
  extends Omit<UpdateUserMemoryInput, 'existingMemory' | 'candidates'> {
  force?: boolean | undefined;
}

export interface UserMemoryConsolidationResult {
  updated: boolean;
  candidateCount: number;
}

export type WorkspaceMemoryUpdateOutcome =
  | { status: 'created' | 'updated'; memory: MemoryFileRead }
  | {
      status: 'skipped';
      reason: 'empty_conversation' | 'empty_model_output' | 'conflict';
      memory: MemoryFileRead | null;
    };

function hashContent(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

function userMemoryPath(): string {
  return join(app.getPath('userData'), ...USER_MEMORY_REL);
}

function userCandidatesPath(): string {
  return join(app.getPath('userData'), ...USER_CANDIDATES_REL);
}

function workspaceMemoryPath(workspacePath: string): string {
  return join(normalizeWorkspacePath(workspacePath), PRIMARY_WORKSPACE_MEMORY);
}

function legacyWorkspaceMemoryPath(workspacePath: string): string {
  return join(normalizeWorkspacePath(workspacePath), LEGACY_WORKSPACE_MEMORY);
}

async function readMemoryFile(
  file: string,
  source: MemoryFileRead['source'],
): Promise<MemoryFileRead | null> {
  try {
    if (!(await exactPathExists(file))) return null;
    const content = await readFile(file, 'utf-8');
    const [info, linkInfo] = await Promise.all([stat(file), lstat(file)]);
    const readableInWorkspace =
      source !== 'user' && linkInfo.isFile() && info.size <= MAX_WORKSPACE_READABLE_BYTES;
    return {
      content,
      path: file,
      hash: hashContent(content),
      mtimeMs: info.mtimeMs,
      updatedAt: info.mtime.toISOString(),
      source,
      readableInWorkspace,
    };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

async function exactPathExists(file: string): Promise<boolean> {
  try {
    const entries = await readdir(dirname(file));
    return entries.includes(basename(file));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw err;
  }
}

async function writeAtomic(file: string, content: string): Promise<void> {
  const tmp = `${file}.tmp.${process.pid}.${Date.now()}`;
  await mkdir(dirname(file), { recursive: true });
  await writeFile(tmp, content, 'utf-8');
  await rename(tmp, file);
}

export async function readUserMemoryFile(): Promise<MemoryFileRead | null> {
  return readMemoryFile(userMemoryPath(), 'user');
}

export async function writeUserMemoryFileAtomic(content: string): Promise<void> {
  await writeAtomic(userMemoryPath(), content);
}

export async function readWorkspaceMemoryFile(
  workspacePath: string,
): Promise<MemoryFileRead | null> {
  const primary = await readMemoryFile(workspaceMemoryPath(workspacePath), 'primary');
  if (primary !== null) return primary;
  return readMemoryFile(legacyWorkspaceMemoryPath(workspacePath), 'legacy');
}

export async function writeWorkspaceMemoryFileAtomic(
  workspacePath: string,
  content: string,
): Promise<void> {
  const primary = workspaceMemoryPath(workspacePath);
  const legacy = legacyWorkspaceMemoryPath(workspacePath);
  await mkdir(dirname(primary), { recursive: true });
  if (!(await exactPathExists(primary)) && (await exactPathExists(legacy))) {
    await rm(legacy, { force: true });
  }
  await writeAtomic(primary, content);
}

export async function loadMemoryContext(
  workspacePath: string | undefined,
): Promise<LoadedMemoryContext | undefined> {
  const [userMemory, workspaceMemory] = await Promise.all([
    readUserMemoryFile(),
    workspacePath ? readWorkspaceMemoryFile(workspacePath) : Promise.resolve(null),
  ]);
  const sections = formatMemoryContext(
    {
      userMemory: userMemory?.content ?? null,
      workspaceMemory: workspaceMemory?.content ?? null,
    },
    {
      workspaceMemoryPath:
        workspaceMemory?.source === 'legacy' ? LEGACY_WORKSPACE_MEMORY : PRIMARY_WORKSPACE_MEMORY,
      workspaceMemoryReadable: workspaceMemory?.readableInWorkspace ?? false,
    },
  );
  if (sections.length === 0 && userMemory === null && workspaceMemory === null) return undefined;
  return { sections, userMemory, workspaceMemory };
}

const workspaceUpdateLocks = new Map<string, Promise<WorkspaceMemoryUpdateOutcome>>();

async function runWorkspaceMemoryUpdateOnce(
  opts: TriggerWorkspaceMemoryUpdateOpts,
  existing: MemoryFileRead | null,
  serializedConversation: string,
  mergeDraft?: string,
): Promise<{
  result: Awaited<ReturnType<typeof updateWorkspaceMemory>>;
  before: MemoryFileRead | null;
}> {
  const result = await updateWorkspaceMemory({
    existingMemory: existing?.content ?? null,
    conversationMessages: opts.conversationMessages,
    serializedConversation,
    workspaceName: opts.workspaceName,
    designId: opts.designId,
    designName: opts.designName,
    userMemory: opts.userMemory,
    designMdSummary: opts.designMdSummary,
    ...(mergeDraft !== undefined ? { mergeDraft } : {}),
    model: opts.model,
    apiKey: opts.apiKey,
    ...(opts.baseUrl !== undefined ? { baseUrl: opts.baseUrl } : {}),
    ...(opts.wire !== undefined ? { wire: opts.wire } : {}),
    ...(opts.httpHeaders !== undefined ? { httpHeaders: opts.httpHeaders } : {}),
    ...(opts.allowKeyless === true ? { allowKeyless: true } : {}),
    ...(opts.reasoningLevel !== undefined ? { reasoningLevel: opts.reasoningLevel } : {}),
    ...(opts.thinkingLevelMap !== undefined ? { thinkingLevelMap: opts.thinkingLevelMap } : {}),
    logger: {
      info: (event, data) => log.info(event, data),
      warn: (event, data) => log.warn(event, data),
      error: (event, data) => log.error(event, data),
    },
  });
  return { result, before: existing };
}

async function doWorkspaceMemoryUpdate(
  opts: TriggerWorkspaceMemoryUpdateOpts,
): Promise<WorkspaceMemoryUpdateOutcome> {
  const serializedConversation =
    opts.serializedConversation ?? serializeMessagesForMemory(opts.conversationMessages);
  if (serializedConversation.trim().length === 0) {
    log.info('workspace-memory.update.skip', {
      designId: opts.designId,
      workspacePath: opts.workspacePath,
      reason: 'empty_conversation',
    });
    return {
      status: 'skipped',
      reason: 'empty_conversation',
      memory: await readWorkspaceMemoryFile(opts.workspacePath),
    };
  }
  const before = await readWorkspaceMemoryFile(opts.workspacePath);
  const first = await runWorkspaceMemoryUpdateOnce(opts, before, serializedConversation);
  if (first.result.content.trim().length === 0) {
    log.warn('workspace-memory.update.skip', {
      designId: opts.designId,
      workspacePath: opts.workspacePath,
      reason: 'empty_model_output',
      inputTokens: first.result.inputTokens,
      outputTokens: first.result.outputTokens,
      costUsd: first.result.costUsd,
      costKnown: first.result.costKnown ?? false,
      effectiveReasoning: first.result.effectiveReasoning ?? 'unknown',
    });
    return {
      status: 'skipped',
      reason: 'empty_model_output',
      memory: await readWorkspaceMemoryFile(opts.workspacePath),
    };
  }
  const current = await readWorkspaceMemoryFile(opts.workspacePath);
  if ((before?.hash ?? null) === (current?.hash ?? null)) {
    await writeWorkspaceMemoryFileAtomic(opts.workspacePath, first.result.content);
    const written = await readWorkspaceMemoryFile(opts.workspacePath);
    log.info('workspace-memory.update.ok', {
      designId: opts.designId,
      workspacePath: opts.workspacePath,
      outputLen: first.result.content.length,
      inputTokens: first.result.inputTokens,
      outputTokens: first.result.outputTokens,
      costUsd: first.result.costUsd,
      costKnown: first.result.costKnown ?? false,
      effectiveReasoning: first.result.effectiveReasoning ?? 'unknown',
    });
    if (written === null) {
      return { status: 'skipped', reason: 'conflict', memory: null };
    }
    return { status: before === null ? 'created' : 'updated', memory: written };
  }

  log.warn('workspace-memory.update.conflict.retry', {
    designId: opts.designId,
    workspacePath: opts.workspacePath,
  });
  const retryBase = current;
  const second = await runWorkspaceMemoryUpdateOnce(
    opts,
    retryBase,
    serializedConversation,
    first.result.content,
  );
  const combinedCostKnown = (first.result.costKnown ?? false) && (second.result.costKnown ?? false);
  const combinedEffectiveReasoning =
    second.result.effectiveReasoning ?? first.result.effectiveReasoning ?? 'unknown';
  if (second.result.content.trim().length === 0) {
    log.warn('workspace-memory.update.skip', {
      designId: opts.designId,
      workspacePath: opts.workspacePath,
      reason: 'empty_model_output',
      inputTokens: first.result.inputTokens + second.result.inputTokens,
      outputTokens: first.result.outputTokens + second.result.outputTokens,
      costUsd: first.result.costUsd + second.result.costUsd,
      costKnown: combinedCostKnown,
      effectiveReasoning: combinedEffectiveReasoning,
    });
    return {
      status: 'skipped',
      reason: 'empty_model_output',
      memory: await readWorkspaceMemoryFile(opts.workspacePath),
    };
  }
  const currentAfterRetry = await readWorkspaceMemoryFile(opts.workspacePath);
  if ((retryBase?.hash ?? null) !== (currentAfterRetry?.hash ?? null)) {
    log.warn('workspace-memory.update.conflict.skip', {
      designId: opts.designId,
      workspacePath: opts.workspacePath,
      inputTokens: first.result.inputTokens + second.result.inputTokens,
      outputTokens: first.result.outputTokens + second.result.outputTokens,
      costUsd: first.result.costUsd + second.result.costUsd,
      costKnown: combinedCostKnown,
      effectiveReasoning: combinedEffectiveReasoning,
    });
    return { status: 'skipped', reason: 'conflict', memory: currentAfterRetry };
  }
  await writeWorkspaceMemoryFileAtomic(opts.workspacePath, second.result.content);
  const written = await readWorkspaceMemoryFile(opts.workspacePath);
  log.info('workspace-memory.update.ok', {
    designId: opts.designId,
    workspacePath: opts.workspacePath,
    outputLen: second.result.content.length,
    retriedConflict: true,
    inputTokens: first.result.inputTokens + second.result.inputTokens,
    outputTokens: first.result.outputTokens + second.result.outputTokens,
    costUsd: first.result.costUsd + second.result.costUsd,
    costKnown: combinedCostKnown,
    effectiveReasoning: combinedEffectiveReasoning,
  });
  if (written === null) {
    return { status: 'skipped', reason: 'conflict', memory: null };
  }
  return { status: retryBase === null ? 'created' : 'updated', memory: written };
}

export function triggerWorkspaceMemoryUpdate(
  opts: TriggerWorkspaceMemoryUpdateOpts,
): Promise<WorkspaceMemoryUpdateOutcome> {
  const key = normalizeWorkspacePath(opts.workspacePath);
  const previous = workspaceUpdateLocks.get(key) ?? Promise.resolve(null);
  const next = previous.catch(() => null).then(() => doWorkspaceMemoryUpdate(opts));
  workspaceUpdateLocks.set(key, next);
  return next.finally(() => {
    if (workspaceUpdateLocks.get(key) === next) workspaceUpdateLocks.delete(key);
  });
}

export function extractUserMessagesForMemory(
  messages: ReadonlyArray<{ role: string; content?: unknown; codesignMessageId?: unknown }>,
  currentPrompt?: string,
): string[] {
  const out: string[] = [];
  const rawPrompt = currentPrompt?.trim() ?? '';
  if (rawPrompt.length > 0) out.push(rawPrompt);
  for (const msg of messages) {
    if (msg.role !== 'user') continue;
    const messageId = msg.codesignMessageId;
    if (typeof messageId !== 'string' || messageId.length === 0) continue;
    const content = msg.content;
    if (typeof content === 'string') {
      const trimmed = content.trim();
      if (trimmed.length > 0) out.push(trimmed);
      continue;
    }
    if (!Array.isArray(content)) continue;
    const text = content
      .map((part) => {
        if (typeof part !== 'object' || part === null) return '';
        const record = part as Record<string, unknown>;
        return record['type'] === 'text' && typeof record['text'] === 'string'
          ? record['text']
          : '';
      })
      .join('\n')
      .trim();
    if (text.length > 0) out.push(text);
  }
  return out;
}

function isUsefulUserMemoryCandidate(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 12) return false;
  return /\b(prefer|usually|always|never|hate|dislike|喜欢|偏好|不要|不喜欢|总是|通常)\b/i.test(
    trimmed,
  );
}

export async function triggerUserMemoryCandidateCapture(
  input: UserMemoryCandidateCaptureInput,
): Promise<void> {
  const candidates = input.userMessages
    .map((msg) => msg.trim())
    .filter(isUsefulUserMemoryCandidate);
  if (candidates.length === 0) return;
  const file = userCandidatesPath();
  await mkdir(dirname(file), { recursive: true });
  const now = new Date().toISOString();
  const lines = candidates.map((text) =>
    JSON.stringify({
      schemaVersion: 1,
      capturedAt: now,
      designId: input.designId,
      designName: input.designName,
      text,
    }),
  );
  await appendFile(file, `${lines.join('\n')}\n`, 'utf-8');
}

export async function clearUserMemoryCandidates(): Promise<void> {
  await rm(userCandidatesPath(), { force: true });
}

async function readUserMemoryCandidates(): Promise<string[]> {
  try {
    const raw = await readFile(userCandidatesPath(), 'utf-8');
    const out: string[] = [];
    for (const line of raw.split('\n')) {
      if (line.trim().length === 0) continue;
      try {
        const parsed = JSON.parse(line) as { text?: unknown; capturedAt?: unknown };
        if (typeof parsed.text === 'string') out.push(parsed.text);
      } catch {
        // Ignore one malformed candidate line rather than losing the whole queue.
      }
    }
    return out;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
}

const userUpdateLocks = new Map<string, Promise<UserMemoryConsolidationResult>>();

async function doUserMemoryConsolidation(
  opts: TriggerUserMemoryConsolidationOpts,
): Promise<UserMemoryConsolidationResult> {
  const candidates = await readUserMemoryCandidates();
  const existing = await readUserMemoryFile();
  const lastUpdated = existing?.mtimeMs ?? 0;
  const dueByAge =
    candidates.length > 0 && Date.now() - lastUpdated > USER_MEMORY_CONSOLIDATION_INTERVAL_MS;
  if (candidates.length === 0) {
    log.info('user-memory.consolidation.skip', { reason: 'no_candidates', candidateCount: 0 });
    return { updated: false, candidateCount: 0 };
  }
  if (opts.force !== true && candidates.length < USER_MEMORY_CANDIDATE_THRESHOLD && !dueByAge) {
    log.info('user-memory.consolidation.skip', {
      reason: 'below_threshold',
      candidateCount: candidates.length,
    });
    return { updated: false, candidateCount: candidates.length };
  }

  const result = await updateUserMemory({
    existingMemory: existing?.content ?? null,
    candidates,
    model: opts.model,
    apiKey: opts.apiKey,
    ...(opts.baseUrl !== undefined ? { baseUrl: opts.baseUrl } : {}),
    ...(opts.wire !== undefined ? { wire: opts.wire } : {}),
    ...(opts.httpHeaders !== undefined ? { httpHeaders: opts.httpHeaders } : {}),
    ...(opts.allowKeyless === true ? { allowKeyless: true } : {}),
    ...(opts.reasoningLevel !== undefined ? { reasoningLevel: opts.reasoningLevel } : {}),
    ...(opts.thinkingLevelMap !== undefined ? { thinkingLevelMap: opts.thinkingLevelMap } : {}),
    logger: {
      info: (event, data) => log.info(event, data),
      warn: (event, data) => log.warn(event, data),
      error: (event, data) => log.error(event, data),
    },
  });
  if (result.content.trim().length === 0) {
    log.warn('user-memory.consolidation.skip', {
      reason: 'empty_model_output',
      candidateCount: candidates.length,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      costUsd: result.costUsd,
      costKnown: result.costKnown ?? false,
      effectiveReasoning: result.effectiveReasoning ?? 'unknown',
    });
    return { updated: false, candidateCount: candidates.length };
  }
  await writeUserMemoryFileAtomic(result.content);
  await rm(userCandidatesPath(), { force: true });
  log.info('user-memory.consolidation.ok', {
    candidateCount: candidates.length,
    outputLen: result.content.length,
    inputTokens: result.inputTokens,
    outputTokens: result.outputTokens,
    costUsd: result.costUsd,
    costKnown: result.costKnown ?? false,
    effectiveReasoning: result.effectiveReasoning ?? 'unknown',
  });
  return { updated: true, candidateCount: candidates.length };
}

export function triggerUserMemoryConsolidation(
  opts: TriggerUserMemoryConsolidationOpts,
): Promise<UserMemoryConsolidationResult> {
  const key = 'user';
  const previous =
    userUpdateLocks.get(key) ?? Promise.resolve({ updated: false, candidateCount: 0 });
  const next = previous
    .catch(() => ({ updated: false, candidateCount: 0 }))
    .then(() => doUserMemoryConsolidation(opts));
  userUpdateLocks.set(key, next);
  return next.finally(() => {
    if (userUpdateLocks.get(key) === next) userUpdateLocks.delete(key);
  });
}

export function workspaceNameFromPath(workspacePath: string): string {
  return basename(resolve(workspacePath)) || 'Workspace';
}

export function userMemoryFilePath(): string {
  return userMemoryPath();
}

export async function openUserMemoryFile(): Promise<void> {
  await mkdir(dirname(userMemoryPath()), { recursive: true });
  const existing = await readUserMemoryFile();
  if (existing === null) await writeUserMemoryFileAtomic('');
  const result = await shell.openPath(userMemoryPath());
  if (result.length > 0) throw new Error(`Failed to open user memory file: ${result}`);
}

async function resolveUserMemoryConsolidationOptions(
  force: boolean,
): Promise<TriggerUserMemoryConsolidationOpts> {
  const cfg = getCachedConfig();
  if (cfg === null) throw new Error('No model provider is configured yet.');
  const active = resolveActiveModel(cfg, {
    provider: cfg.activeProvider,
    modelId: cfg.activeModel,
  });
  const apiKey = await resolveCredentialForProvider(active.model.provider, active.allowKeyless, {
    getCodexAccessToken: () => getCodexTokenStore().getValidAccessToken(),
    getApiKeyForProvider,
    hasApiKeyForProvider,
  });
  const baseUrl = canonicalInvokeBaseUrl(active.baseUrl, active.wire);
  return {
    force,
    model: active.model,
    apiKey,
    ...(baseUrl !== undefined ? { baseUrl } : {}),
    wire: active.wire,
    ...(active.httpHeaders !== undefined ? { httpHeaders: active.httpHeaders } : {}),
    ...(active.reasoningLevel !== undefined ? { reasoningLevel: active.reasoningLevel } : {}),
    ...(active.thinkingLevelMap !== undefined ? { thinkingLevelMap: active.thinkingLevelMap } : {}),
    ...(active.allowKeyless ? { allowKeyless: true } : {}),
  };
}

export function registerMemoryIpc(): void {
  ipcMain.handle('memory:v1:get-user', async () => {
    const existing = await readUserMemoryFile();
    return (
      existing ?? {
        content: '',
        path: userMemoryPath(),
        hash: hashContent(''),
        mtimeMs: 0,
        updatedAt: '',
        source: 'user' as const,
      }
    );
  });
  ipcMain.handle('memory:v1:update-user', async (_event, content: unknown) => {
    if (typeof content !== 'string') throw new Error('memory:v1:update-user expects string');
    await writeUserMemoryFileAtomic(content);
    return readUserMemoryFile();
  });
  ipcMain.handle('memory:v1:open-user', async () => openUserMemoryFile());
  ipcMain.handle('memory:v1:consolidate-user', async () =>
    triggerUserMemoryConsolidation(await resolveUserMemoryConsolidationOptions(true)),
  );
  ipcMain.handle('memory:v1:clear-user-candidates', async () => clearUserMemoryCandidates());
}
