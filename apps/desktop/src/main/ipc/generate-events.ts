import path_module from 'node:path';
import type {
  ActiveRunMessages,
  AgentEvent,
  CoreLogger,
  generateViaAgent,
} from '@open-codesign/core';
import { normalizeProviderError } from '@open-codesign/providers';
import {
  CodesignError,
  readProviderFailureContext,
  summarizeUsageBudget,
  type UsageTotals,
  usageCacheHitRate,
} from '@open-codesign/shared';
import { computeFingerprint } from '@open-codesign/shared/fingerprint';
import type { BrowserWindow as ElectronBrowserWindow, WebContents } from 'electron';
import type { AgentStreamEvent, GenerateResponse } from '../../preload/index';
import { extractGenerationTimeoutError, shouldRecordDiagnosticError } from '../generation-ipc';
import type { getLogger } from '../logger';
import { createProviderContextStore, mergeFinalProviderContext } from '../provider-context';
import {
  PROJECTABLE_RUN_EVENT_TYPES,
  projectRunEventHistory,
  projectRunEventToChat,
} from '../run-event-chat';
import { RunEventDelivery } from '../run-event-delivery';
import { RunJournal } from '../run-journal';
import {
  appendSessionChatMessage,
  listSessionChatMessages,
  recordAgentBaselineIfChanged,
  type SessionChatStoreOptions,
} from '../session-chat';
import {
  createSnapshot,
  type Database,
  getDesign,
  listSnapshots,
  recordDiagnosticEvent,
} from '../snapshots-db';
import { captureRawWorkspaceBaseline } from '../workspace-baseline';
import { withStableWorkspacePath } from '../workspace-path-lock';
import { finalAssistantTextForTurn } from './assistant-text';
import {
  type AccumulatedRunUsage,
  accumulateTurnUsage,
  extractTurnStepUsage,
  type RawTurnUsage,
} from './run-usage';
import { summarizeToolResultForStream, toolExecutionStatusForStream } from './tool-log';

/**
 * Pull an HTTP status code out of a caught provider error. Mirrors
 * `packages/providers/src/retry.ts::extractStatus` intentionally — we don't
 * import from retry.ts to avoid coupling main to a retry-internal helper
 * that might get reshaped. Used by the generate catch block to tag the
 * thrown err with `upstream_status` so the renderer's diagnose pipeline
 * can pick up a hypothesis.
 */
function extractUpstreamHttpStatus(err: unknown): number | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const candidates: unknown[] = [
    (err as { status?: unknown }).status,
    (err as { statusCode?: unknown }).statusCode,
    (err as { upstream_status?: unknown }).upstream_status,
    (err as { response?: { status?: unknown } }).response?.status,
  ];
  for (const c of candidates) {
    if (typeof c === 'number' && Number.isFinite(c) && c >= 100 && c < 600) return c;
  }
  if (err instanceof Error) {
    const m = /\b(\d{3})\b/.exec(err.message);
    if (m?.[1]) {
      const n = Number(m[1]);
      if (n >= 400 && n < 600) return n;
    }
  }
  return undefined;
}

export function normalizeGenerationFailure(opts: {
  err: unknown;
  signal: AbortSignal;
  provider: string;
  modelId: string;
  baseUrl: string | undefined;
  wire: string | undefined;
}): { error: unknown; upstreamStatus: number | undefined; context: Record<string, unknown> } {
  const normalized = normalizeProviderError(opts.err, opts.provider, 0, opts.wire);
  const upstreamStatus = normalized.upstream_status ?? extractUpstreamHttpStatus(opts.err);
  const upstreamCode = normalized.upstream_code;
  const recoveryCategory = normalized.recovery_category;
  if (opts.err !== null && typeof opts.err === 'object') {
    const errAsRec = opts.err as Record<string, unknown>;
    if (upstreamStatus !== undefined && errAsRec['upstream_status'] === undefined) {
      errAsRec['upstream_status'] = upstreamStatus;
    }
    if (errAsRec['upstream_provider'] === undefined) {
      errAsRec['upstream_provider'] = opts.provider;
    }
    if (errAsRec['upstream_model_id'] === undefined) {
      errAsRec['upstream_model_id'] = opts.modelId;
    }
    if (errAsRec['upstream_baseurl'] === undefined && opts.baseUrl !== undefined) {
      errAsRec['upstream_baseurl'] = opts.baseUrl;
    }
    if (errAsRec['upstream_wire'] === undefined && opts.wire !== undefined) {
      errAsRec['upstream_wire'] = opts.wire;
    }
    if (upstreamCode !== undefined && errAsRec['upstream_code'] === undefined) {
      errAsRec['upstream_code'] = upstreamCode;
    }
    if (errAsRec['upstream_recovery_category'] === undefined) {
      errAsRec['upstream_recovery_category'] = recoveryCategory;
    }
  }
  return {
    error: extractGenerationTimeoutError(opts.signal) ?? opts.err,
    upstreamStatus,
    context: { ...normalized },
  };
}

export interface CreateGenerateEventRuntimeOptions {
  db: Database | null;
  getMainWindow: () => ElectronBrowserWindow | null;
  inFlight: Map<string, AbortController>;
  requireWorkspaceRootForDesign: (designId: string | undefined) => {
    designId: string;
    workspaceRoot: string;
  };
  requireChatStore: () => SessionChatStoreOptions;
  logIpc: ReturnType<typeof getLogger>;
}

export function createGenerateEventRuntime(options: CreateGenerateEventRuntimeOptions) {
  const { db, getMainWindow, inFlight, requireWorkspaceRootForDesign, requireChatStore, logIpc } =
    options;

  // Cache of the last NormalizedProviderError seen per run, so recordFinalError
  // can attach it to the final (non-transient) row. Without this, the row the
  // user actually reports lacks upstream_request_id / status — those fields
  // lived only on the hidden transient sibling row emitted by retry.ts.
  // Implementation + LRU eviction lives in ../provider-context.ts.
  const providerContext = createProviderContextStore(50);
  const journal = db ? new RunJournal(path_module.join(db.sessionDir, 'runs')) : null;
  const eventDelivery = new RunEventDelivery();
  const subscribers = new Set<WebContents>();
  const deliveryFailures = new Map<string, unknown>();
  const projectionFailures = new Map<string, number>();
  const settledRuns = new Set<string>();
  const closingRuns = new Set<string>();

  const publishEvent = (event: AgentStreamEvent): void => {
    if (
      settledRuns.has(event.generationId) ||
      (closingRuns.has(event.generationId) && event.type !== 'run_settled')
    )
      return;
    if (event.type === 'run_settled') closingRuns.add(event.generationId);
    event = structuredClone(event);
    void eventDelivery
      .enqueue(async () => {
        const durable = journal ? await journal.append({ ...event, chatPersisted: true }) : event;
        if (event.type === 'run_settled') settledRuns.add(event.generationId);
        if (journal && db) {
          try {
            projectRunEventToChat({ db, sessionDir: db.sessionDir }, durable);
          } catch (error) {
            if (durable.seq !== undefined && !projectionFailures.has(durable.generationId))
              projectionFailures.set(durable.generationId, durable.seq - 1);
            logIpc.error('run.chat.projection-failed', {
              generationId: event.generationId,
              message: String(error),
            });
          }
        }
        const win = getMainWindow();
        // A renderer is a subscriber, never the owner of a running generation.
        const targets = new Set(subscribers);
        if (win && !win.isDestroyed()) targets.add(win.webContents);
        for (const target of targets) {
          try {
            if (target.isDestroyed()) {
              subscribers.delete(target);
              continue;
            }
            target.send('agent:event:v1', durable);
          } catch (error) {
            logIpc.warn('run.event.delivery-failed', { message: String(error) });
          }
        }
      })
      .catch((error: unknown) => {
        deliveryFailures.set(event.generationId, error);
        inFlight.get(event.generationId)?.abort(error);
        logIpc.error('run.event.persist-failed', {
          generationId: event.generationId,
          message: String(error),
        });
      });
  };

  const sendHostActivity = (
    event: Omit<AgentStreamEvent, 'type'> & {
      type?: never;
      toolName: string;
      status: 'done' | 'error';
    },
  ): void => {
    publishEvent({
      ...event,
      type: 'tool_call_start',
    } satisfies AgentStreamEvent);
  };

  const durableRun = async <T extends Awaited<ReturnType<typeof generateViaAgent>>>(
    id: string,
    designId: string,
    controller: AbortController,
    run: () => Promise<T>,
  ): Promise<T & { chatPersisted?: boolean; snapshotId?: string }> => {
    if (journal) await journal.start({ runId: id, designId, startedAt: Date.now() });
    try {
      const result = await run();
      await eventDelivery.settled();
      if (deliveryFailures.has(id)) throw deliveryFailures.get(id);
      // Freeze settlement outcome once so late aborts cannot diverge between
      // snapshot creation, baseline promotion, and run_settled publication.
      const outcome: 'completed' | 'cancelled' = controller.signal.aborted
        ? 'cancelled'
        : 'completed';
      let snapshotId: string | undefined;
      const artifact = result.artifacts[0];
      if (journal && db && artifact && outcome === 'completed') {
        const parent = listSnapshots(db, designId)[0];
        const rows = listSessionChatMessages({ db, sessionDir: db.sessionDir }, designId);
        const lastUser = rows.filter((row) => row.kind === 'user').at(-1);
        const text = (lastUser?.payload as { text?: unknown } | undefined)?.text;
        snapshotId =
          parent?.artifactSource === artifact.content
            ? parent.id
            : createSnapshot(db, {
                designId,
                parentId: parent?.id ?? null,
                type: parent ? 'edit' : 'initial',
                prompt: typeof text === 'string' ? text : null,
                artifactType: artifact.type === 'svg' ? 'svg' : 'html',
                artifactSource: artifact.content,
                message: result.message,
              }).id;
      }
      // Stage and promote raw disk baseline BEFORE notifying the renderer with
      // `run_settled` so subsequent user edits cannot race into the baseline.
      if (journal && db && outcome === 'completed') {
        try {
          await withStableWorkspacePath(designId, async () => {
            const boundDesign = getDesign(db, designId);
            if (!boundDesign?.workspacePath) return;
            const currentRoot = requireWorkspaceRootForDesign(designId).workspaceRoot;
            const baseline = await captureRawWorkspaceBaseline(currentRoot, id);
            const recordStatus = recordAgentBaselineIfChanged(
              requireChatStore(),
              designId,
              baseline,
            );
            if (recordStatus === 'oversize' || recordStatus === 'invalid') {
              logIpc.warn('workspace.baseline.record.skip', {
                generationId: id,
                designId,
                reason: recordStatus,
              });
            }
          });
        } catch (err) {
          logIpc.warn('workspace.baseline.record.fail', {
            generationId: id,
            designId,
            message: err instanceof Error ? err.message : String(err),
          });
        }
      }
      const response = { ...result, ...(snapshotId ? { snapshotId } : {}) };
      publishEvent({
        designId,
        generationId: id,
        type: 'run_settled',
        outcome,
        response: response as GenerateResponse,
      });
      await eventDelivery.settled();
      if (deliveryFailures.has(id)) throw deliveryFailures.get(id);
      return { ...response, ...(journal ? { chatPersisted: true } : {}) };
    } catch (error) {
      const record =
        error !== null && typeof error === 'object' ? (error as Record<string, unknown>) : {};
      const providerFailure = readProviderFailureContext({
        recoveryCategory: record['upstream_recovery_category'],
        status: record['upstream_status'],
      });
      publishEvent({
        designId,
        generationId: id,
        type: 'run_settled',
        outcome:
          controller.signal.aborted &&
          !extractGenerationTimeoutError(controller.signal) &&
          !deliveryFailures.has(id)
            ? 'cancelled'
            : 'failed',
        message: error instanceof Error ? error.message : String(error),
        ...(error instanceof CodesignError ? { code: error.code } : {}),
        ...(providerFailure ? { providerFailure } : {}),
      });
      await eventDelivery.settled();
      throw error;
    } finally {
      settledRuns.add(id);
      closingRuns.delete(id);
      deliveryFailures.delete(id);
    }
  };

  const canRecoverDesign = (designId: string): boolean => {
    const design = db ? getDesign(db, designId) : null;
    return design !== null && design.deletedAt === null && design.workspacePath !== null;
  };

  let repairedHistory: Promise<void> | undefined;
  const recoverRuns = async (sender: WebContents | undefined, raw: unknown) => {
    const input = raw as { schemaVersion?: unknown; cursors?: unknown } | null;
    if (
      !input ||
      input.schemaVersion !== 1 ||
      !input.cursors ||
      typeof input.cursors !== 'object' ||
      Array.isArray(input.cursors)
    )
      throw new CodesignError('Invalid recovery cursors', 'IPC_BAD_INPUT');
    const cursors: Record<string, number> = {};
    for (const [id, seq] of Object.entries(input.cursors)) {
      if (
        !/^[A-Za-z0-9_-]{1,200}$/.test(id) ||
        typeof seq !== 'number' ||
        !Number.isSafeInteger(seq) ||
        seq < 0
      )
        throw new CodesignError('Invalid recovery cursor', 'IPC_BAD_INPUT');
      cursors[id] = seq;
    }
    if (sender) subscribers.add(sender);
    if (!journal || !db) return { schemaVersion: 1, events: [] };
    return eventDelivery.enqueue(async () => {
      const recoverableCache = new Map<string, boolean>();
      const canRecoverForPass = (designId: string): boolean => {
        const cached = recoverableCache.get(designId);
        if (cached !== undefined) return cached;
        const allowed = canRecoverDesign(designId);
        recoverableCache.set(designId, allowed);
        return allowed;
      };
      repairedHistory ??= journal
        .allEvents({
          shouldIncludeDesign: canRecoverForPass,
          eventTypes: PROJECTABLE_RUN_EVENT_TYPES,
        })
        .then((events) =>
          projectRunEventHistory({ db, sessionDir: db.sessionDir }, events, canRecoverForPass),
        )
        .catch((error: unknown) => {
          repairedHistory = undefined;
          throw error;
        });
      await repairedHistory;
      const repairCursors = { ...cursors };
      for (const [id, beforeFailure] of projectionFailures)
        repairCursors[id] = Math.min(repairCursors[id] ?? 0, beforeFailure);
      const recovered = await journal.recover(repairCursors, {
        shouldIncludeDesign: canRecoverForPass,
      });
      recovered.events = recovered.events
        .filter((event) => canRecoverForPass(event.designId))
        .map((event) => ({ ...event, chatPersisted: true }));
      for (const event of recovered.events)
        projectRunEventToChat({ db, sessionDir: db.sessionDir }, event);
      for (const event of recovered.events) projectionFailures.delete(event.generationId);
      return recovered;
    });
  };

  const emptyUsage = (): UsageTotals => ({ inputTokens: 0, outputTokens: 0, costUsd: 0 });
  const getUsageBudget = async (raw: unknown) => {
    const input = raw as { schemaVersion?: unknown; designId?: unknown } | null;
    if (
      !input ||
      input.schemaVersion !== 1 ||
      typeof input.designId !== 'string' ||
      input.designId.length === 0 ||
      input.designId.length > 512
    ) {
      throw new CodesignError('Invalid usage budget request', 'IPC_BAD_INPUT');
    }
    const empty = {
      schemaVersion: 1 as const,
      design: emptyUsage(),
      today: emptyUsage(),
      week: emptyUsage(),
    };
    if (!journal) return empty;
    const records = await journal.usageRecords();
    return {
      schemaVersion: 1 as const,
      ...summarizeUsageBudget(records, input.designId, Date.now()),
    };
  };

  const recordFinalError = (
    scope: string,
    runId: string,
    err: unknown,
    signal: AbortSignal | undefined,
    normalized?: Record<string, unknown>,
  ): void => {
    const remembered = providerContext.consume(runId);
    if (db === null || !shouldRecordDiagnosticError(err, signal)) return;
    const code = err instanceof CodesignError ? (err.code as string) : 'PROVIDER_UPSTREAM_ERROR';
    const stack = err instanceof Error ? err.stack : undefined;
    const message = err instanceof Error ? err.message : String(err);
    const context = mergeFinalProviderContext(normalized, remembered);
    recordDiagnosticEvent(db, {
      level: 'error',
      code,
      scope,
      runId,
      fingerprint: computeFingerprint({ errorCode: code, stack, message }),
      message,
      stack,
      transient: false,
      ...(context !== undefined ? { context } : {}),
    });
  };

  /** Adapter so `core` can log step events through the same scoped electron-log
   * sink the IPC handler uses. Keeps a single timeline per generation in the
   * log file without forcing `core` to depend on electron-log.
   *
   * Only `provider.error` (retry in flight, transient=true) is persisted from
   * this adapter; the `provider.error.final` event is NOT recorded because the
   * outer handler's catch block calls `recordFinalError` — recording both
   * would double-count the same failure with two distinct fingerprints. */
  const coreLoggerFor = (id: string): CoreLogger => ({
    info: (event, data) => logIpc.info(event, { generationId: id, ...(data ?? {}) }),
    warn: (event, data) => {
      logIpc.warn(event, { generationId: id, ...(data ?? {}) });
      if ((event === 'provider.error' || event === 'provider.error.final') && data !== undefined) {
        providerContext.remember(id, data);
      }
      if (event === 'provider.error' && db !== null) {
        const code = 'PROVIDER_UPSTREAM_ERROR';
        const upstream =
          data !== undefined && typeof data['upstream_message'] === 'string'
            ? (data['upstream_message'] as string)
            : event;
        // Fingerprint basis: errorCode + synthetic frame containing the two
        // fields that truly differentiate provider errors — upstream_status
        // and upstream_code. JSON-stringifying `data` and passing it as
        // `stack` would produce an identical 8-hex for every provider error
        // because `extractTopFrames` requires lines starting with "at ".
        const status =
          typeof data?.['upstream_status'] === 'number' ? data['upstream_status'] : '?';
        const upstreamCode =
          typeof data?.['upstream_code'] === 'string' ? data['upstream_code'] : 'unknown';
        const syntheticFrame = `    at provider (${status}:${upstreamCode})`;
        recordDiagnosticEvent(db, {
          level: 'warn',
          code,
          scope: 'provider',
          runId: id,
          fingerprint: computeFingerprint({
            errorCode: code,
            stack: syntheticFrame,
            message: upstream,
          }),
          message: upstream,
          stack: undefined,
          transient: true,
          ...(data !== undefined ? { context: data } : {}),
        });
      }
    },
    error: (event, data) => logIpc.error(event, { generationId: id, ...(data ?? {}) }),
  });

  const createAgentEventForwarder = (params: {
    generationId: string;
    designId: string;
    runUsage: AccumulatedRunUsage;
    activeMessages: ActiveRunMessages;
    sendEvent: (event: AgentStreamEvent) => void;
  }): ((event: AgentEvent) => void) => {
    const { generationId: id, designId, runUsage, activeMessages, sendEvent } = params;
    const baseCtx = { designId, generationId: id } as const;
    const toolStartedAt = new Map<string, number>();
    let deltaCount = 0;
    let turnTextBuffer = '';
    let toolCount = 0;
    let turnIndex = 0;
    let turnStartedAt: number | null = null;
    let firstDeltaAt: number | null = null;

    return (event: AgentEvent) => {
      if (event.type === 'turn_start') {
        turnIndex += 1;
        turnStartedAt = Date.now();
        firstDeltaAt = null;
        deltaCount = 0;
        turnTextBuffer = '';
        toolCount = 0;
        logIpc.info('agent.turn_start', { generationId: id, turn: turnIndex });
      } else if (event.type === 'message_update') {
        const ame = event.assistantMessageEvent;
        if (
          firstDeltaAt === null &&
          (ame.type === 'text_delta' ||
            ame.type === 'thinking_delta' ||
            ame.type === 'toolcall_delta')
        ) {
          firstDeltaAt = Date.now();
        }
        if (ame.type === 'text_delta') {
          deltaCount += 1;
          if (typeof ame.delta === 'string') turnTextBuffer += ame.delta;
        }
      } else if (event.type === 'tool_execution_start') {
        toolCount += 1;
        toolStartedAt.set(event.toolCallId, Date.now());
        logIpc.info('agent.tool_start', {
          generationId: id,
          turn: turnIndex,
          tool: event.toolName,
        });
      } else if (event.type === 'tool_execution_end') {
        const now = Date.now();
        const startedAt = toolStartedAt.get(event.toolCallId) ?? now;
        const durationMs = Math.max(0, now - startedAt);
        const streamedResult = summarizeToolResultForStream(event.toolName, event.result);
        const streamStatus = toolExecutionStatusForStream({
          ...event,
          result: streamedResult,
        });
        logIpc.info('agent.tool_end', {
          generationId: id,
          turn: turnIndex,
          tool: event.toolName,
          ms: durationMs,
          isError: streamStatus.status === 'error',
          status: streamStatus.status,
        });
      } else if (event.type === 'turn_end') {
        const now = Date.now();
        const msg = event.message as { usage?: RawTurnUsage };
        const stepUsage = extractTurnStepUsage(msg.usage);
        const cacheHitRate = usageCacheHitRate(stepUsage);
        logIpc.info('agent.turn_end', {
          generationId: id,
          turn: turnIndex,
          ms: turnStartedAt !== null ? Math.max(0, now - turnStartedAt) : 0,
          ...(turnStartedAt !== null && firstDeltaAt !== null
            ? { ttftMs: Math.max(0, firstDeltaAt - turnStartedAt) }
            : {}),
          deltas: deltaCount,
          tools: toolCount,
          inputTokens: stepUsage.inputTokens,
          outputTokens: stepUsage.outputTokens,
          cacheReadTokens: stepUsage.cacheReadTokens,
          cacheWriteTokens: stepUsage.cacheWriteTokens,
          ...(cacheHitRate !== null
            ? { cacheHitRate: Math.round(cacheHitRate * 1000) / 1000 }
            : {}),
          costUsd: stepUsage.costUsd,
        });
      } else if (event.type === 'agent_end') {
        logIpc.info('agent.end', { generationId: id, turns: turnIndex });
      }
      if (designId === null) return;
      if (event.type === 'turn_start') {
        sendEvent({ ...baseCtx, type: 'turn_start' });
        return;
      }
      if (event.type === 'message_update') {
        const ame = event.assistantMessageEvent;
        if (ame.type === 'text_delta' && typeof ame.delta === 'string') {
          sendEvent({ ...baseCtx, type: 'text_delta', delta: ame.delta });
        }
        return;
      }
      if (event.type === 'tool_execution_start') {
        const argsObj =
          typeof event.args === 'object' && event.args !== null
            ? (event.args as Record<string, unknown>)
            : {};
        const command =
          typeof argsObj['command'] === 'string' ? (argsObj['command'] as string) : undefined;
        sendEvent({
          ...baseCtx,
          type: 'tool_call_start',
          toolName: event.toolName,
          toolCallId: event.toolCallId,
          args: argsObj,
          ...(command ? { command } : {}),
        });
        return;
      }
      if (event.type === 'tool_execution_end') {
        const startedAt = toolStartedAt.get(event.toolCallId) ?? Date.now();
        toolStartedAt.delete(event.toolCallId);
        const streamedResult = summarizeToolResultForStream(event.toolName, event.result);
        const streamStatus = toolExecutionStatusForStream({
          ...event,
          result: streamedResult,
        });
        sendEvent({
          ...baseCtx,
          type: 'tool_call_result',
          toolName: event.toolName,
          toolCallId: event.toolCallId,
          result: streamedResult,
          durationMs: Date.now() - startedAt,
          status: streamStatus.status,
          ...(streamStatus.errorMessage !== undefined
            ? { message: streamStatus.errorMessage }
            : {}),
        });
        return;
      }
      if (event.type === 'turn_end') {
        const msg = event.message as {
          content?: Array<{ type: string; text?: string }>;
          usage?: RawTurnUsage;
        };
        const hasUsage = accumulateTurnUsage(runUsage, msg.usage);
        const rawText = (msg.content ?? [])
          .filter(
            (c): c is { type: 'text'; text: string } =>
              c.type === 'text' && typeof c.text === 'string',
          )
          .map((c) => c.text)
          .join('');
        // Strip <artifact ...>...</artifact> blocks — artifact content is
        // delivered via fs_updated / artifact_delivered, not the chat text.
        // The second pattern catches the cancel-mid-stream case where only
        // the opening tag has landed.
        const finalText = finalAssistantTextForTurn(rawText, turnTextBuffer);
        const chatPersisted = journal !== null || activeMessages.hasAcceptedMessages;
        if (!journal && chatPersisted && finalText.trim()) {
          appendSessionChatMessage(requireChatStore(), {
            designId,
            kind: 'assistant_text',
            payload: { text: finalText },
          });
        }
        sendEvent({
          ...baseCtx,
          type: 'turn_end',
          finalText,
          chatPersisted,
          ...(hasUsage ? { usage: { ...runUsage } } : {}),
        });
        return;
      }
      if (event.type === 'agent_end') {
        sendEvent({ ...baseCtx, type: 'agent_end' });
        return;
      }
    };
  };

  return {
    journal,
    eventDelivery,
    deliveryFailures,
    publishEvent,
    sendHostActivity,
    durableRun,
    recoverRuns,
    getUsageBudget,
    recordFinalError,
    coreLoggerFor,
    createAgentEventForwarder,
  };
}
