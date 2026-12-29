import path_module from 'node:path';
import { serializeMessagesForMemory, type UpdateWorkspaceMemoryInput } from '@open-codesign/core';
import type { ModelRef, ReasoningLevel, ThinkingLevelMap, WireApi } from '@open-codesign/shared';
import type { AgentStreamEvent } from '../../preload/index';
import type { getLogger } from '../logger';
import {
  extractUserMessagesForMemory,
  type loadMemoryContext,
  triggerUserMemoryCandidateCapture,
  triggerUserMemoryConsolidation,
  triggerWorkspaceMemoryUpdate,
  workspaceNameFromPath,
} from '../memory-ipc';
import type { preparePromptContext } from '../prompt-context';
import { type Database, getDesign } from '../snapshots-db';
import { withTlsBypass } from '../tls-override';

export const WORKSPACE_MEMORY_UPDATE_TURN_INTERVAL = 3;

export type MemoryConversationMessages = UpdateWorkspaceMemoryInput['conversationMessages'];

export function shouldRunUserMemoryCandidateCapture(prefs: {
  memoryEnabled: boolean;
  userMemoryAutoUpdate: boolean;
}): boolean {
  return prefs.memoryEnabled === true && prefs.userMemoryAutoUpdate === true;
}

export interface TurnMemorySignals {
  designMdChanged: boolean;
  hasAskClarificationInTurn: boolean;
}

export function inspectTurnMemorySignals(
  messages: ReadonlyArray<{ role: string; toolName?: unknown; details?: unknown }>,
): TurnMemorySignals {
  let designMdChanged = false;
  let hasAskClarificationInTurn = false;
  for (const message of messages) {
    if (message.role !== 'toolResult') continue;
    const details =
      typeof message.details === 'object' && message.details !== null
        ? (message.details as Record<string, unknown>)
        : null;
    if (details === null) continue;
    if (message.toolName === 'ask' && details['status'] === 'answered') {
      hasAskClarificationInTurn = true;
      continue;
    }
    if (message.toolName !== 'str_replace_based_edit_tool') continue;
    const command = details['command'];
    if (command !== 'create' && command !== 'str_replace' && command !== 'insert') continue;
    const rawPath = details['path'];
    if (typeof rawPath !== 'string') continue;
    const normalized = rawPath.replace(/\\/g, '/').toLowerCase();
    if (normalized !== 'design.md' && !normalized.endsWith('/design.md')) continue;
    const result =
      typeof details['result'] === 'object' && details['result'] !== null
        ? (details['result'] as Record<string, unknown>)
        : null;
    if (
      result?.['failed'] === true ||
      result?.['blocked'] === true ||
      result?.['requiresView'] === true
    ) {
      continue;
    }
    designMdChanged = true;
  }
  return { designMdChanged, hasAskClarificationInTurn };
}

export interface ShouldUpdateWorkspaceMemoryInput {
  hasExistingWorkspaceMemory: boolean;
  aggressivePruneDetected: boolean;
  designMdChanged: boolean;
  hasAskClarificationInTurn: boolean;
  turnsSinceLastUpdate: number;
  interval?: number | undefined;
}

export interface WorkspaceMemoryUpdateDecision {
  shouldUpdate: boolean;
  reason:
    | 'initial_create'
    | 'aggressive_prune'
    | 'design_md_changed'
    | 'ask_clarification'
    | 'turn_interval'
    | 'throttled';
}

export function shouldUpdateWorkspaceMemory(
  input: ShouldUpdateWorkspaceMemoryInput,
): WorkspaceMemoryUpdateDecision {
  const interval = Math.max(1, input.interval ?? WORKSPACE_MEMORY_UPDATE_TURN_INTERVAL);
  if (!input.hasExistingWorkspaceMemory) {
    return { shouldUpdate: true, reason: 'initial_create' };
  }
  if (input.aggressivePruneDetected) {
    return { shouldUpdate: true, reason: 'aggressive_prune' };
  }
  if (input.designMdChanged) {
    return { shouldUpdate: true, reason: 'design_md_changed' };
  }
  if (input.hasAskClarificationInTurn) {
    return { shouldUpdate: true, reason: 'ask_clarification' };
  }
  if (input.turnsSinceLastUpdate >= interval) {
    return { shouldUpdate: true, reason: 'turn_interval' };
  }
  return { shouldUpdate: false, reason: 'throttled' };
}

function workspaceMemoryCounterKey(workspaceRoot: string): string {
  const resolved = path_module.resolve(workspaceRoot);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function designMdSummaryForMemory(
  projectContext: Awaited<ReturnType<typeof preparePromptContext>>['projectContext'],
): string | null {
  const raw = projectContext.designMd ?? projectContext.invalidDesignMd?.raw ?? null;
  if (raw === null || raw.trim().length === 0) return null;
  const headings = raw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^#{1,3}\s+\S/.test(line))
    .slice(0, 24);
  if (headings.length === 0) {
    return projectContext.invalidDesignMd
      ? 'DESIGN.md exists but currently fails validation.'
      : 'DESIGN.md exists and should remain the authoritative design-system source.';
  }
  return [
    projectContext.invalidDesignMd
      ? 'DESIGN.md exists but currently fails validation.'
      : 'DESIGN.md exists and should remain the authoritative design-system source.',
    'Headings:',
    ...headings.map((heading) => `- ${heading.replace(/^#+\s*/, '')}`),
  ].join('\n');
}

export interface RunPostGenerationMemoryOptions {
  db: Database | null;
  generationId: string;
  designId: string;
  workspaceRoot: string;
  resolveWorkspaceRoot: (designId: string) => { designId: string; workspaceRoot: string };
  prompt: string;
  messages: MemoryConversationMessages;
  aggressivePruneDetected: boolean;
  prefs: {
    memoryEnabled: boolean;
    workspaceMemoryAutoUpdate: boolean;
    userMemoryAutoUpdate: boolean;
  };
  memoryContext: Awaited<ReturnType<typeof loadMemoryContext>> | undefined;
  projectContext: Awaited<ReturnType<typeof preparePromptContext>>['projectContext'];
  workspaceMemoryTurnsSinceUpdate: Map<string, number>;
  tlsBypass: boolean;
  model: ModelRef;
  apiKey: string;
  baseUrl: string | undefined;
  wire: WireApi;
  httpHeaders: Record<string, string> | undefined;
  reasoningLevel: ReasoningLevel | undefined;
  thinkingLevelMap: ThinkingLevelMap | undefined;
  allowKeyless: boolean;
  sendHostActivity: (
    event: Omit<AgentStreamEvent, 'type'> & {
      type?: never;
      toolName: string;
      status: 'done' | 'error';
    },
  ) => void;
  logIpc: ReturnType<typeof getLogger>;
}

export async function runPostGenerationMemoryMaintenance(
  options: RunPostGenerationMemoryOptions,
): Promise<void> {
  const {
    db,
    generationId: id,
    designId,
    workspaceRoot,
    resolveWorkspaceRoot,
    prompt,
    messages: messagesForMemory,
    aggressivePruneDetected,
    prefs,
    memoryContext,
    projectContext,
    workspaceMemoryTurnsSinceUpdate,
    tlsBypass,
    model,
    apiKey,
    baseUrl,
    wire,
    httpHeaders,
    reasoningLevel,
    thinkingLevelMap,
    allowKeyless,
    sendHostActivity,
    logIpc,
  } = options;

  const design = db !== null ? getDesign(db, designId) : null;
  let memoryWorkspaceRoot = workspaceRoot;
  try {
    memoryWorkspaceRoot = resolveWorkspaceRoot(designId).workspaceRoot;
  } catch (err) {
    logIpc.warn('memory.workspace.resolve.fail', {
      generationId: id,
      message: err instanceof Error ? err.message : String(err),
    });
  }
  const designName = design?.name ?? 'Untitled';
  let workspaceMemoryUpdate: Promise<unknown> = Promise.resolve(null);
  if (!prefs.memoryEnabled) {
    logIpc.info('workspace-memory.update.skip', {
      generationId: id,
      designId,
      reason: 'disabled',
    });
  } else if (!prefs.workspaceMemoryAutoUpdate) {
    logIpc.info('workspace-memory.update.skip', {
      generationId: id,
      designId,
      reason: 'workspace_auto_update_off',
    });
  } else {
    const serializedConversation = serializeMessagesForMemory(messagesForMemory);
    if (serializedConversation.trim().length === 0) {
      logIpc.info('workspace-memory.update.skip', {
        generationId: id,
        designId,
        reason: 'empty_conversation',
      });
    } else {
      const memoryKey = workspaceMemoryCounterKey(memoryWorkspaceRoot);
      const turnsSinceLastUpdate = (workspaceMemoryTurnsSinceUpdate.get(memoryKey) ?? 0) + 1;
      const signals = inspectTurnMemorySignals(
        messagesForMemory as ReadonlyArray<{
          role: string;
          toolName?: unknown;
          details?: unknown;
        }>,
      );
      const memoryDecision = shouldUpdateWorkspaceMemory({
        hasExistingWorkspaceMemory: memoryContext?.workspaceMemory != null,
        aggressivePruneDetected,
        designMdChanged: signals.designMdChanged,
        hasAskClarificationInTurn: signals.hasAskClarificationInTurn,
        turnsSinceLastUpdate,
      });
      if (!memoryDecision.shouldUpdate) {
        workspaceMemoryTurnsSinceUpdate.set(memoryKey, turnsSinceLastUpdate);
        logIpc.info('workspace-memory.update.skip', {
          generationId: id,
          designId,
          reason: memoryDecision.reason,
          turnsSinceLastUpdate,
          interval: WORKSPACE_MEMORY_UPDATE_TURN_INTERVAL,
        });
      } else {
        const startedAt = Date.now();
        logIpc.info('workspace-memory.update.trigger', {
          generationId: id,
          designId,
          reason: memoryDecision.reason,
          turnsSinceLastUpdate,
        });
        workspaceMemoryUpdate = withTlsBypass(tlsBypass, () =>
          triggerWorkspaceMemoryUpdate({
            workspacePath: memoryWorkspaceRoot,
            workspaceName: workspaceNameFromPath(memoryWorkspaceRoot),
            designId,
            designName,
            conversationMessages: messagesForMemory,
            serializedConversation,
            userMemory: memoryContext?.userMemory?.content ?? null,
            designMdSummary: designMdSummaryForMemory(projectContext),
            model,
            apiKey,
            ...(baseUrl !== undefined ? { baseUrl } : {}),
            wire,
            ...(httpHeaders !== undefined ? { httpHeaders } : {}),
            ...(reasoningLevel !== undefined ? { reasoningLevel } : {}),
            ...(thinkingLevelMap !== undefined ? { thinkingLevelMap } : {}),
            ...(allowKeyless ? { allowKeyless: true } : {}),
          }),
        )
          .then((outcome) => {
            if (outcome.status === 'created' || outcome.status === 'updated') {
              workspaceMemoryTurnsSinceUpdate.set(memoryKey, 0);
              const command = outcome.status === 'created' ? 'create' : 'update';
              sendHostActivity({
                designId,
                generationId: id,
                toolName: 'workspace_memory',
                command,
                args: { path: 'MEMORY.md' },
                status: 'done',
                durationMs: Date.now() - startedAt,
                verbGroup: 'Memory',
                result: {
                  content: [
                    {
                      type: 'text',
                      text: `${command === 'create' ? 'Created' : 'Updated'} workspace memory at MEMORY.md.`,
                    },
                  ],
                  details: {
                    path: 'MEMORY.md',
                    bytes: outcome.memory.content.length,
                    source: outcome.memory.source,
                    status: outcome.status,
                  },
                },
              });
            } else {
              workspaceMemoryTurnsSinceUpdate.set(memoryKey, turnsSinceLastUpdate);
            }
            return outcome;
          })
          .catch((err) => {
            workspaceMemoryTurnsSinceUpdate.set(memoryKey, turnsSinceLastUpdate);
            const message = err instanceof Error ? err.message : String(err);
            sendHostActivity({
              designId,
              generationId: id,
              toolName: 'workspace_memory',
              command: 'update',
              args: { path: 'MEMORY.md' },
              status: 'error',
              durationMs: Date.now() - startedAt,
              verbGroup: 'Memory',
              message,
              result: {
                content: [{ type: 'text', text: message }],
                details: { path: 'MEMORY.md', status: 'error' },
              },
            });
            logIpc.warn('workspace-memory.update.fail', {
              generationId: id,
              message,
            });
            return null;
          });
      }
    }
  }

  const userMemoryMaintenance = shouldRunUserMemoryCandidateCapture(prefs)
    ? triggerUserMemoryCandidateCapture({
        designId,
        designName,
        userMessages: extractUserMessagesForMemory(messagesForMemory, prompt),
      })
        .then(() => {
          return withTlsBypass(tlsBypass, () =>
            triggerUserMemoryConsolidation({
              model,
              apiKey,
              ...(baseUrl !== undefined ? { baseUrl } : {}),
              wire,
              ...(httpHeaders !== undefined ? { httpHeaders } : {}),
              ...(reasoningLevel !== undefined ? { reasoningLevel } : {}),
              ...(thinkingLevelMap !== undefined ? { thinkingLevelMap } : {}),
              ...(allowKeyless ? { allowKeyless: true } : {}),
            }),
          );
        })
        .catch((err) => {
          logIpc.warn('user-memory.maintenance.fail', {
            generationId: id,
            message: err instanceof Error ? err.message : String(err),
          });
        })
    : Promise.resolve();
  if (aggressivePruneDetected) {
    await Promise.all([workspaceMemoryUpdate, userMemoryMaintenance]);
  }
}
