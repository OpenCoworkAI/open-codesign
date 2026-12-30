import { realpath } from 'node:fs/promises';
import path_module from 'node:path';
import {
  ActiveRunMessages,
  buildApplyCommentUserPrompt,
  buildDesignContextPack,
  type CoreLogger,
  generateTitle,
  generateViaAgent,
  loadDesignSkills,
  loadFrameTemplates,
  resolveContextWindow,
} from '@open-codesign/core';
import { detectProviderFromKey } from '@open-codesign/providers';
import {
  ActiveRunMessageInputV1,
  ApplyCommentPayload,
  CancelGenerationPayloadV1,
  CodesignError,
  deriveResourceStateFromChatRows,
  GeneratePayloadV1,
  ListActiveMessagesInputV1,
} from '@open-codesign/shared';
import type { BrowserWindow as ElectronBrowserWindow } from 'electron';
import type { AgentStreamEvent } from '../../preload/index';
import { requestAsk } from '../ask-ipc';
import { createClaudeMemRun } from '../claude-mem-network';
import { CHATGPT_CODEX_PROVIDER_ID } from '../codex-oauth-ipc';
import { designSystemEditingContext } from '../design-system-editing';
import { registerDesignSystemLibraryBusyCheck } from '../design-system-library-ipc';
import { makeRuntimeVerifier } from '../done-verify';
import { canonicalInvokeBaseUrl } from '../effective-provider-contract';
import { app, ipcMain } from '../electron-runtime';
import {
  acquireInFlightWorkspaceGeneration,
  armGenerationTimeout,
  cancelGenerationRequest,
  generationRequestTimeoutMs,
  listInFlightGenerations,
  withInFlightGenerationForDesign,
} from '../generation-ipc';
import { resolveGenerationWorkspaceRoot } from '../generation-workspace';
import { decryptSecret } from '../keychain';
import { getLogger } from '../logger';
import { getCachedConfig } from '../onboarding-ipc';
import { readPersisted as readPreferences } from '../preferences-ipc';
import { runPreview } from '../preview-runtime';
import { resolveActiveModel } from '../provider-settings';
import { createReferenceOverlay, type MountedReferenceEntry } from '../reference-overlay';
import { makeUiKitRenderer } from '../render-ui-kit';
import { withRun } from '../runContext';
import {
  appendSessionActiveMessage,
  listSessionActiveMessages,
  listSessionChatMessages,
  type SessionChatStoreOptions,
} from '../session-chat';
import { type Database, getDesign } from '../snapshots-db';
import { registerSourceEditBusyCheck } from '../source-edits-ipc';
import { withTlsBypass } from '../tls-override';
import { createResearchHost, createWebResearchAuthorization } from '../web-research';
import { createWebResearchRun } from '../web-research-run';
import { inspectWorkspaceAt } from '../workspace-inspection';
import { withStableWorkspacePath } from '../workspace-path-lock';
import { listWorkspaceFilesAt, readWorkspaceFilesAt } from '../workspace-reader';
import {
  APPLY_COMMENT_HISTORY_BUDGET_CHARS,
  createNativeSearchDeps,
  createVisualParityJudge,
  createWorkspaceImageAssetGenerator,
  dropCurrentPromptEchoFromChatRows,
  isAutoDesignTitle,
  prepareWorkspaceGenerationContext,
  resolveActiveApiKeyFromState,
  resolveApiKeyForActive,
  resolveTlsBypassFor,
} from './generate-context';
import { createGenerateEventRuntime, normalizeGenerationFailure } from './generate-events';
import {
  type MemoryConversationMessages,
  runPostGenerationMemoryMaintenance,
} from './generate-memory';
import { type AccumulatedRunUsage, reconcileRunUsage } from './run-usage';
import {
  createRuntimeTextEditorFs,
  resolveLocalAssetRefs,
  WORKSPACE_IMAGE_EXT_RE,
} from './runtime-fs';

export {
  APPLY_COMMENT_HISTORY_BUDGET_CHARS,
  dropCurrentPromptEchoFromChatRows,
} from './generate-context';
export { normalizeGenerationFailure } from './generate-events';
export {
  inspectTurnMemorySignals,
  type ShouldUpdateWorkspaceMemoryInput,
  shouldRunUserMemoryCandidateCapture,
  shouldUpdateWorkspaceMemory,
  type TurnMemorySignals,
  WORKSPACE_MEMORY_UPDATE_TURN_INTERVAL,
  type WorkspaceMemoryUpdateDecision,
} from './generate-memory';

export interface RegisterGenerateIpcDeps {
  db: Database | null;
  getMainWindow: () => ElectronBrowserWindow | null;
}

/**
 * Registers the agent-loop IPC handlers (generate / apply-comment / title /
 * cancel / detect-provider / done:verify). Returns a teardown closure that
 * aborts every in-flight generation — call from the app `before-quit` hook.
 */
export function registerGenerateIpc({ db, getMainWindow }: RegisterGenerateIpcDeps): () => void {
  const logIpc = getLogger('main:ipc');

  /** In-flight requests: generationId → AbortController */
  const inFlight = new Map<string, AbortController>();
  const inFlightByDesign = new Map<string, { generationId: string; startedAt: number }>();
  const inFlightByWorkspace = new Map<string, { generationId: string; startedAt: number }>();
  const workspaceMemoryTurnsSinceUpdate = new Map<string, number>();
  const activeMessageRuns = new Map<string, ActiveRunMessages>();

  const requireWorkspaceRootForDesign = (
    designId: string | undefined,
  ): { designId: string; workspaceRoot: string } => resolveGenerationWorkspaceRoot(db, designId);

  const chatStoreOptions = (): SessionChatStoreOptions | null => {
    if (db === null) return null;
    return {
      db,
      sessionDir: db.sessionDir,
    };
  };

  const requireChatStore = (): SessionChatStoreOptions => {
    const opts = chatStoreOptions();
    if (!opts) throw new CodesignError('Session storage is unavailable.', 'IPC_DB_ERROR');
    return opts;
  };

  const chatRowsForDesign = (designId: string): ReturnType<typeof listSessionChatMessages> => {
    const opts = chatStoreOptions();
    if (opts === null) return [];
    return listSessionChatMessages(opts, designId);
  };

  const {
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
  } = createGenerateEventRuntime({
    db,
    getMainWindow,
    inFlight,
    requireWorkspaceRootForDesign,
    requireChatStore,
    logIpc,
  });

  const withDurableGenerationForDesign = <T extends Awaited<ReturnType<typeof generateViaAgent>>>(
    id: string,
    designId: string,
    running: Map<string, AbortController>,
    byDesign: Map<string, { generationId: string; startedAt: number }>,
    controller: AbortController,
    run: () => Promise<T>,
  ) =>
    withInFlightGenerationForDesign(id, designId, running, byDesign, controller, () =>
      durableRun(id, designId, controller, run),
    );

  ipcMain.handle('codesign:v1:recover-runs', async (event, raw: unknown) =>
    recoverRuns(event?.sender, raw),
  );

  ipcMain.handle('codesign:v1:usage-budget', async (_event, raw: unknown) => getUsageBudget(raw));

  ipcMain.handle('codesign:v1:active-message', async (_event, raw: unknown) => {
    const payload = ActiveRunMessageInputV1.parse(raw);
    return withStableWorkspacePath(payload.designId, async () => {
      requireWorkspaceRootForDesign(payload.designId);
      await eventDelivery.settled();
      const previous = listSessionActiveMessages(requireChatStore(), payload.designId).find(
        (row) => row.messageId === payload.messageId,
      );
      if (previous) {
        if (
          previous.generationId !== payload.generationId ||
          previous.mode !== payload.mode ||
          previous.text !== payload.text
        ) {
          throw new CodesignError(
            'Message ID already belongs to a different request.',
            'IPC_BAD_INPUT',
          );
        }
        if (previous.status === 'pending' && !activeMessageRuns.has(previous.generationId)) {
          const recovered = {
            ...previous,
            status: 'not-delivered' as const,
            reason: 'The previous run ended. Recover this message to send it again.',
          };
          appendSessionActiveMessage(requireChatStore(), recovered);
          return recovered;
        }
        return previous;
      }
      const run = activeMessageRuns.get(payload.generationId);
      if (!run)
        throw new CodesignError(
          'This generation is not accepting messages. Keep the draft and send after it finishes.',
          'GENERATION_NOT_ACTIVE',
        );
      const accepted = run.submit(payload);
      await eventDelivery.settled();
      if (deliveryFailures.has(payload.generationId))
        throw deliveryFailures.get(payload.generationId);
      return accepted;
    });
  });

  ipcMain.handle('codesign:v1:active-messages', async (_event, raw: unknown) => {
    await eventDelivery.settled();
    const { designId } = ListActiveMessagesInputV1.parse(raw);
    const opts = requireChatStore();
    return listSessionActiveMessages(opts, designId).map((row) => {
      if (row.status !== 'pending' || activeMessageRuns.has(row.generationId)) return row;
      const recovered = {
        ...row,
        status: 'not-delivered' as const,
        reason: 'The previous run ended. Recover this message to send it again.',
      };
      appendSessionActiveMessage(opts, recovered);
      return recovered;
    });
  });

  /**
   * Dispatches a generate request through the agent runtime. Forwards
   * normalized `AgentEvent`s to the renderer via `agent:event:v1` so the
   * sidebar chat can render incremental output.
   */
  const runGenerate = async (
    input: Parameters<typeof generateViaAgent>[0],
    id: string,
    designId: string,
    previousSource: string | null,
    workspaceRoot: string,
    researchRun: ReturnType<typeof createWebResearchRun>,
    attachmentsForRuntimeFs?: Parameters<typeof createRuntimeTextEditorFs>[0]['attachments'],
    memoryCallbacks?: {
      onAggressivePrune?: () => void;
      onComplete?: (messages: MemoryConversationMessages) => void;
    },
    mountedReferences?: ReadonlyArray<MountedReferenceEntry>,
    claudeMem?: ReturnType<typeof createClaudeMemRun>,
  ): ReturnType<typeof generateViaAgent> => {
    const sendEvent = (event: AgentStreamEvent) => {
      publishEvent(event);
    };
    const baseCtx = { designId, generationId: id } as const;
    const cfg = getCachedConfig();
    const { settings: researchSettings, network } = researchRun;
    const templatesRoot = path_module.join(app.getPath('userData'), 'templates');
    const currentWorkspaceRoot = () => requireWorkspaceRootForDesign(designId).workspaceRoot;
    const requestTimeoutMs = generationRequestTimeoutMs(
      (await readPreferences()).generationTimeoutSec,
    );
    const [frames, designSkills, initialWorkspaceFiles, listedWorkspaceFiles] = await Promise.all([
      loadFrameTemplates(path_module.join(templatesRoot, 'frames')),
      loadDesignSkills(path_module.join(templatesRoot, 'design-skills')),
      withStableWorkspacePath(designId, () => readWorkspaceFilesAt(currentWorkspaceRoot())),
      withStableWorkspacePath(designId, () =>
        listWorkspaceFilesAt(currentWorkspaceRoot()).catch(() => []),
      ),
    ]);
    const workspaceImagePaths = listedWorkspaceFiles
      .map((item) => item.path)
      .filter((filePath) => WORKSPACE_IMAGE_EXT_RE.test(filePath));
    const referenceOverlay =
      mountedReferences && mountedReferences.length > 0
        ? await withStableWorkspacePath(designId, () =>
            createReferenceOverlay(mountedReferences, {
              workspaceRoot: currentWorkspaceRoot(),
              existingWorkspacePaths: listedWorkspaceFiles.map((item) => item.path),
            }),
          )
        : undefined;
    const { fs, fsMap, syncWorkspaceTextFile } = createRuntimeTextEditorFs({
      db,
      designId,
      generationId: id,
      logger: logIpc,
      ...(input.signal ? { signal: input.signal } : {}),
      previousSource,
      initialFiles: initialWorkspaceFiles,
      workspaceImagePaths,
      ...(referenceOverlay ? { referenceOverlay } : {}),
      attachments: attachmentsForRuntimeFs ?? input.attachments,
      sendEvent,
      frames,
      designSkills,
    });
    const isNativeSearch = researchSettings.enabled && researchRun.route.mode === 'native-tool';
    const authorizeResearch = createWebResearchAuthorization(
      {
        ...researchSettings,
        service: researchRun.route.service,
        ...(isNativeSearch ? { maxNativeRequests: researchRun.maxNativeRequests } : {}),
      },
      (questions, signal) =>
        requestAsk(id, questions, () => getMainWindow(), {
          designId,
          ...(signal ? { signal } : {}),
        }),
    );
    const research = createResearchHost({
      network,
      inWorkspace: (fn) => withStableWorkspacePath(designId, () => fn(currentWorkspaceRoot())),
      authorize: authorizeResearch,
    });
    const generateImageAsset = await createWorkspaceImageAssetGenerator({
      cfg,
      generationId: id,
      fsMap,
    });

    const runUsage: AccumulatedRunUsage = { inputTokens: 0, outputTokens: 0, costUsd: 0 };
    const renderUiKit = makeUiKitRenderer();
    const judgeVisualParity = createVisualParityJudge(input, requestTimeoutMs);

    const activeMessages = new ActiveRunMessages(
      designId,
      id,
      (message) => {
        if (!journal) appendSessionActiveMessage(requireChatStore(), message);
        try {
          sendEvent({ ...baseCtx, type: 'active_message', activeMessage: message });
        } catch (error) {
          logIpc.warn('active-message.event.delivery-failed', {
            ...baseCtx,
            messageId: message.messageId,
            message: error instanceof Error ? error.message : String(error),
          });
        }
      },
      input.signal,
    );
    activeMessageRuns.set(id, activeMessages);
    return generateViaAgent(
      {
        ...input,
        ...(referenceOverlay
          ? {
              resolveVirtualRefPath: (mountId: string) =>
                referenceOverlay.resolveVirtualPathByMountId(mountId),
            }
          : {}),
        requestTimeoutMs,
        templatesRoot,
        askBridge: (askInput, signal) =>
          requestAsk(id, askInput, () => getMainWindow(), {
            designId,
            ...(signal ? { signal } : {}),
          }),
        workspaceRoot,
        getWorkspaceRoot: currentWorkspaceRoot,
        onScaffolded: async (details) => {
          await syncWorkspaceTextFile(details.destPath, details.written);
        },
        inspectWorkspace: async () =>
          withStableWorkspacePath(designId, () => inspectWorkspaceAt(currentWorkspaceRoot())),
        readWorkspaceFiles: (patterns) =>
          withStableWorkspacePath(designId, () =>
            readWorkspaceFilesAt(currentWorkspaceRoot(), patterns),
          ),
        runPreview: (options) =>
          withStableWorkspacePath(designId, () =>
            runPreview({ ...options, workspaceRoot: currentWorkspaceRoot() }),
          ),
      },
      {
        fs,
        research,
        ...(claudeMem !== undefined ? { claudeMem } : {}),
        ...createNativeSearchDeps({
          generationId: id,
          designId,
          researchRun,
          authorizeResearch,
          research,
          signal: input.signal,
          chatStoreOptions,
          requireChatStore,
          sendEvent,
        }),
        activeMessages,
        runtimeVerify: (source, context) =>
          withStableWorkspacePath(designId, () =>
            makeRuntimeVerifier({ workspaceRoot: currentWorkspaceRoot() })(source, context),
          ),
        renderUiKit,
        judgeVisualParity,
        ...(generateImageAsset !== undefined ? { generateImageAsset } : {}),
        ...(memoryCallbacks?.onAggressivePrune !== undefined
          ? { onAggressivePrune: memoryCallbacks.onAggressivePrune }
          : {}),
        ...(memoryCallbacks?.onComplete !== undefined
          ? { onComplete: memoryCallbacks.onComplete }
          : {}),
        onEvent: createAgentEventForwarder({
          generationId: id,
          designId,
          runUsage,
          activeMessages,
          sendEvent,
        }),
      },
    )
      .finally(() => {
        try {
          activeMessages.close();
        } finally {
          activeMessageRuns.delete(id);
        }
      })
      .then((result) => {
        const finalUsage = reconcileRunUsage(runUsage, result);
        const {
          cacheReadTokens: _rawCacheRead,
          cacheWriteTokens: _rawCacheWrite,
          ...restResult
        } = result;
        return {
          ...restResult,
          inputTokens: finalUsage.inputTokens,
          outputTokens: finalUsage.outputTokens,
          ...(finalUsage.cacheReadTokens !== undefined
            ? { cacheReadTokens: finalUsage.cacheReadTokens }
            : {}),
          ...(finalUsage.cacheWriteTokens !== undefined
            ? { cacheWriteTokens: finalUsage.cacheWriteTokens }
            : {}),
          costUsd: finalUsage.costUsd,
          artifacts: result.artifacts.map((artifact) => ({
            ...artifact,
            content: resolveLocalAssetRefs(artifact.content, fsMap),
          })),
        };
      });
  };

  const unregisterDesignSystemBusyCheck = registerDesignSystemLibraryBusyCheck((id) =>
    inFlightByDesign.has(id),
  );
  const unregisterSourceEditBusyCheck = registerSourceEditBusyCheck(
    async (designId, workspacePath) => {
      if (inFlightByDesign.has(designId)) return true;
      const key = (value: string) => (process.platform === 'win32' ? value.toLowerCase() : value);
      const roots = new Set(inFlightByWorkspace.keys());
      // Design registration precedes workspace acquisition during setup. Include
      // those real runs too, including another design bound to this workspace.
      for (const activeDesignId of inFlightByDesign.keys()) {
        const root = db === null ? null : getDesign(db, activeDesignId)?.workspacePath;
        if (root) roots.add(root);
        else return true;
      }
      for (const root of roots) {
        try {
          if (key(await realpath(root)) === key(workspacePath)) return true;
        } catch {
          // An active run with an unresolved workspace must not permit a write.
          return true;
        }
      }
      return inFlightByDesign.has(designId);
    },
  );

  const armTimeout = (id: string, controller: AbortController) =>
    armGenerationTimeout(
      id,
      controller,
      async () => (await readPreferences()).generationTimeoutSec,
      logIpc,
    );

  ipcMain.handle('codesign:detect-provider', (_e, key: unknown) => {
    if (typeof key !== 'string') {
      throw new CodesignError('detect-provider expects a string key', 'IPC_BAD_INPUT');
    }
    return detectProviderFromKey(key);
  });

  // Standalone runtime-verify IPC. Renderer / debug callers can invoke this
  // directly to dry-run an artifact without going through the agent loop.
  const sharedRuntimeVerifier = makeRuntimeVerifier();
  ipcMain.handle('done:verify:v1', async (_e, raw: unknown) => {
    if (
      typeof raw !== 'object' ||
      raw === null ||
      typeof (raw as { artifact?: unknown }).artifact !== 'string'
    ) {
      throw new CodesignError('done:verify:v1 expects { artifact: string }', 'IPC_BAD_INPUT');
    }
    const { errors, warnings } = await sharedRuntimeVerifier(
      (raw as { artifact: string }).artifact,
    );
    return { schemaVersion: 1, errors, warnings };
  });

  ipcMain.handle('codesign:v1:generate', async (_e, raw: unknown) => {
    const payload = GeneratePayloadV1.parse(raw);
    const id = payload.generationId;
    return withRun(id, async () => {
      const controller = new AbortController();
      return withDurableGenerationForDesign(
        id,
        payload.designId,
        inFlight,
        inFlightByDesign,
        controller,
        async () => {
          const coreLogger = coreLoggerFor(id);

          coreLogger.info('[generate] step=load_config');
          const loadStart = Date.now();
          const cfg = getCachedConfig();
          if (cfg === null) {
            throw new CodesignError(
              'No configuration found. Complete onboarding first.',
              'CONFIG_MISSING',
            );
          }
          const researchRun = createWebResearchRun(cfg, decryptSecret);
          const claudeMem = createClaudeMemRun(cfg);
          const active = resolveActiveModel(cfg, payload.model);
          const allowKeyless = active.allowKeyless;
          const apiKey = await resolveApiKeyForActive(active.model.provider, allowKeyless);
          // Once we've snapped to the canonical active provider, the renderer-supplied
          // baseUrl can no longer be trusted — it may belong to a different (stale)
          // provider. Always use the per-provider baseUrl from cached config, then
          // canonicalize it the same way connection tests and the agent runtime do.
          const baseUrl = canonicalInvokeBaseUrl(active.baseUrl, active.wire);
          if (active.overridden) {
            payload.baseUrl = baseUrl;
          }
          coreLogger.info('[generate] step=load_config.ok', {
            ms: Date.now() - loadStart,
            hasApiKey: apiKey.length > 0,
            baseUrl: baseUrl ?? '<default>',
          });

          if (active.overridden) {
            coreLogger.info('[generate] step=resolve_active.override', {
              requested: payload.model.provider,
              requestedModelId: payload.model.modelId,
              active: active.model.provider,
              activeModelId: active.model.modelId,
            });
          }

          const stepCtx = {
            generationId: id,
            provider: active.model.provider,
            modelId: active.model.modelId,
          };
          coreLogger.info('[generate] step=validate_provider', stepCtx);
          if (apiKey.length === 0 && !allowKeyless) {
            coreLogger.error('[generate] step=validate_provider.fail', {
              provider: active.model.provider,
              reason: 'missing_api_key',
            });
            throw new CodesignError(
              `No API key configured for provider "${active.model.provider}". Open Settings to add one.`,
              'PROVIDER_AUTH_MISSING',
            );
          }
          coreLogger.info('[generate] step=validate_provider.ok', {
            provider: active.model.provider,
          });
          const tlsBypass = resolveTlsBypassFor(cfg, active.model.provider);

          const prefs = await readPreferences();
          const {
            designId,
            workspaceRoot,
            promptContext,
            memoryContext,
            memoryLoadWarning,
            workspaceChangesContext,
          } = await prepareWorkspaceGenerationContext({
            db,
            requireChatStore,
            requireWorkspaceRootForDesign,
            designId: payload.designId,
            generationId: id,
            attachments: payload.attachments,
            referenceUrl: payload.referenceUrl,
            memoryEnabled: prefs.memoryEnabled,
            logIpc,
          });
          const currentDesignName =
            db !== null ? (getDesign(db, designId)?.name ?? undefined) : undefined;

          logIpc.info('generate', {
            generationId: id,
            provider: active.model.provider,
            modelId: active.model.modelId,
            ...(active.overridden
              ? {
                  requestedProvider: payload.model.provider,
                  requestedModelId: payload.model.modelId,
                }
              : {}),
            promptLen: payload.prompt.length,
            historyLen: payload.history.length,
            attachmentCount: payload.attachments.length,
            hasReferenceUrl: payload.referenceUrl !== undefined,
            hasDesignSystem: Boolean(promptContext.projectContext.designMd?.trim()),
            baseUrl: baseUrl ?? '<default>',
          });

          const t0 = Date.now();
          let clearTimeoutGuard: () => void = () => {};
          let releaseWorkspaceGeneration: () => void = () => {};
          try {
            releaseWorkspaceGeneration = acquireInFlightWorkspaceGeneration(
              id,
              workspaceRoot,
              inFlightByWorkspace,
            );
            clearTimeoutGuard = await armTimeout(id, controller);
            const isCodex = active.model.provider === CHATGPT_CODEX_PROVIDER_ID;
            let capturedMessages: MemoryConversationMessages | null = null;
            let aggressivePruneDetected = false;
            const rawChatRows = chatRowsForDesign(designId);
            const chatRows = dropCurrentPromptEchoFromChatRows(rawChatRows, payload.prompt);
            if (chatRows.length !== rawChatRows.length) {
              logIpc.info('generate.current_prompt_echo.drop', {
                generationId: id,
                designId,
                rawRows: rawChatRows.length,
                planningRows: chatRows.length,
              });
            }
            const resourceState = deriveResourceStateFromChatRows(chatRows);
            const contextPack = buildDesignContextPack({
              chatRows,
              resourceState,
              modelContextWindow: resolveContextWindow(active.model, baseUrl, active.contextWindow),
            });
            logIpc.info('generate.context', {
              generationId: id,
              ...contextPack.trace,
            });
            const result = await withTlsBypass(tlsBypass, () =>
              runGenerate(
                {
                  prompt: payload.prompt,
                  history: contextPack.history,
                  model: active.model,
                  apiKey,
                  ...(isCodex
                    ? { getApiKey: () => resolveActiveApiKeyFromState(active.model.provider) }
                    : {}),
                  attachments: promptContext.attachments,
                  referenceUrl: promptContext.referenceUrl,
                  sessionContext: [
                    ...contextPack.contextSections,
                    ...designSystemEditingContext(
                      db ? getDesign(db, designId)?.designSystemId : undefined,
                    ),
                  ],
                  ...(workspaceChangesContext !== undefined ? { workspaceChangesContext } : {}),
                  ...(memoryContext !== undefined ? { memoryContext: memoryContext.sections } : {}),
                  projectContext: promptContext.projectContext,
                  currentDesignName,
                  initialResourceState: resourceState,
                  ...(baseUrl !== undefined ? { baseUrl } : {}),
                  wire: active.wire,
                  ...(active.httpHeaders !== undefined ? { httpHeaders: active.httpHeaders } : {}),
                  ...(active.reasoningLevel !== undefined
                    ? { reasoningLevel: active.reasoningLevel }
                    : {}),
                  ...(active.thinkingLevelMap !== undefined
                    ? { thinkingLevelMap: active.thinkingLevelMap }
                    : {}),
                  ...(active.contextWindow !== undefined
                    ? { contextWindow: active.contextWindow }
                    : {}),
                  ...(allowKeyless ? { allowKeyless: true } : {}),
                  signal: controller.signal,
                  logger: coreLogger,
                },
                id,
                designId,
                payload.previousSource ?? null,
                workspaceRoot,
                researchRun,
                promptContext.attachments,
                {
                  onAggressivePrune: () => {
                    aggressivePruneDetected = true;
                  },
                  onComplete: (messages) => {
                    capturedMessages = messages;
                  },
                },
                promptContext.mountedReferences,
                claudeMem,
              ),
            );
            logIpc.info('generate.ok', {
              generationId: id,
              ms: Date.now() - t0,
              artifacts: result.artifacts.length,
              cost: result.costUsd,
            });
            if (capturedMessages !== null) {
              await runPostGenerationMemoryMaintenance({
                db,
                generationId: id,
                designId,
                workspaceRoot,
                resolveWorkspaceRoot: requireWorkspaceRootForDesign,
                prompt: payload.prompt,
                messages: capturedMessages,
                aggressivePruneDetected,
                prefs,
                memoryContext,
                projectContext: promptContext.projectContext,
                workspaceMemoryTurnsSinceUpdate,
                tlsBypass,
                model: active.model,
                apiKey,
                baseUrl,
                wire: active.wire,
                httpHeaders: active.httpHeaders,
                reasoningLevel: active.reasoningLevel,
                thinkingLevelMap: active.thinkingLevelMap,
                allowKeyless,
                sendHostActivity,
                logIpc,
              });
            }
            if (memoryLoadWarning !== undefined) {
              return {
                ...result,
                warnings: [...(result.warnings ?? []), memoryLoadWarning],
              };
            }
            return result;
          } catch (err) {
            // Attach upstream metadata so the renderer's diagnostic pipeline can
            // map this failure to a hypothesis (status, baseUrl, wire, provider).
            const failure = normalizeGenerationFailure({
              err,
              signal: controller.signal,
              provider: active.model.provider,
              modelId: active.model.modelId,
              baseUrl,
              wire: active.wire,
            });
            const rethrow = failure.error;
            logIpc.error('generate.fail', {
              generationId: id,
              ms: Date.now() - t0,
              provider: active.model.provider,
              modelId: active.model.modelId,
              baseUrl: baseUrl ?? '<default>',
              status: failure.upstreamStatus,
              message: rethrow instanceof Error ? rethrow.message : String(rethrow),
              code: rethrow instanceof CodesignError ? rethrow.code : undefined,
            });
            recordFinalError('generate', id, rethrow, controller.signal, failure.context);
            throw rethrow;
          } finally {
            clearTimeoutGuard();
            releaseWorkspaceGeneration();
          }
        },
      );
    });
  });

  ipcMain.handle('codesign:v1:cancel-generation', (_e, raw: unknown) => {
    const { generationId } = CancelGenerationPayloadV1.parse(raw);
    cancelGenerationRequest(generationId, inFlight, logIpc, inFlightByDesign, inFlightByWorkspace);
  });

  ipcMain.handle('codesign:v1:generation-status', () => ({
    schemaVersion: 1 as const,
    running: listInFlightGenerations(inFlightByDesign),
  }));

  ipcMain.handle('codesign:apply-comment', async (_e, raw: unknown) => {
    const payload = ApplyCommentPayload.parse(raw);
    const id = payload.generationId;
    return withRun(id, async () => {
      const controller = new AbortController();
      return withDurableGenerationForDesign(
        id,
        payload.designId,
        inFlight,
        inFlightByDesign,
        controller,
        async () => {
          const coreLogger = coreLoggerFor(id);

          const cfg = getCachedConfig();
          if (cfg === null) {
            throw new CodesignError(
              'No configuration found. Complete onboarding first.',
              'CONFIG_MISSING',
            );
          }
          const researchRun = createWebResearchRun(cfg, decryptSecret);
          const claudeMem = createClaudeMemRun(cfg);
          // Inline-comment edits don't need to be tied to whatever provider was
          // pinned in the original generate; resolve fresh against the canonical
          // active provider so a switch in Settings takes effect immediately.
          const hint = payload.model ?? { provider: cfg.provider, modelId: cfg.modelPrimary };
          const active = resolveActiveModel(cfg, hint);
          const allowKeyless = active.allowKeyless;
          const apiKey = await resolveApiKeyForActive(active.model.provider, allowKeyless);
          const baseUrl = canonicalInvokeBaseUrl(active.baseUrl, active.wire);
          const tlsBypass = resolveTlsBypassFor(cfg, active.model.provider);

          const prefs = await readPreferences();
          const {
            workspaceRoot,
            promptContext,
            memoryContext,
            memoryLoadWarning,
            workspaceChangesContext,
          } = await prepareWorkspaceGenerationContext({
            db,
            requireChatStore,
            requireWorkspaceRootForDesign,
            designId: payload.designId,
            generationId: id,
            attachments: payload.attachments,
            referenceUrl: payload.referenceUrl,
            memoryEnabled: prefs.memoryEnabled,
            logIpc,
          });

          logIpc.info('applyComment', {
            generationId: id,
            designId: payload.designId,
            provider: active.model.provider,
            modelId: active.model.modelId,
            ...(active.overridden
              ? { requestedProvider: hint.provider, requestedModelId: hint.modelId }
              : {}),
            selector: payload.selection.selector,
            attachmentCount: payload.attachments.length,
            hasReferenceUrl: payload.referenceUrl !== undefined,
            hasDesignSystem: Boolean(promptContext.projectContext.designMd?.trim()),
            baseUrl: baseUrl ?? '<default>',
          });

          const userPrompt = buildApplyCommentUserPrompt({
            comment: payload.comment,
            selection: payload.selection,
          });
          const chatRows = chatRowsForDesign(payload.designId);
          const resourceState = deriveResourceStateFromChatRows(chatRows);
          const contextPack = buildDesignContextPack({
            chatRows,
            resourceState,
            historyBudgetChars: APPLY_COMMENT_HISTORY_BUDGET_CHARS,
            modelContextWindow: resolveContextWindow(active.model, baseUrl, active.contextWindow),
          });
          const rawDesignName =
            db !== null ? (getDesign(db, payload.designId)?.name ?? undefined) : undefined;
          // Omit auto-placeholder names so a targeted comment edit never emits a
          // spurious preflight `set_title` from the revise prompt text.
          const currentDesignName =
            rawDesignName !== undefined && !isAutoDesignTitle(rawDesignName)
              ? rawDesignName
              : undefined;
          logIpc.info('applyComment.context', {
            generationId: id,
            ...contextPack.trace,
            hasMemory: memoryContext !== undefined,
          });

          const t0 = Date.now();
          let clearTimeoutGuard: () => void = () => {};
          let releaseWorkspaceGeneration: () => void = () => {};
          try {
            releaseWorkspaceGeneration = acquireInFlightWorkspaceGeneration(
              id,
              workspaceRoot,
              inFlightByWorkspace,
            );
            clearTimeoutGuard = await armTimeout(id, controller);
            const isCodex = active.model.provider === CHATGPT_CODEX_PROVIDER_ID;
            const result = await withTlsBypass(tlsBypass, () =>
              runGenerate(
                {
                  prompt: userPrompt,
                  sessionContext: [
                    ...contextPack.contextSections,
                    ...designSystemEditingContext(
                      db ? getDesign(db, payload.designId)?.designSystemId : undefined,
                    ),
                  ],
                  history: contextPack.history,
                  ...(workspaceChangesContext !== undefined ? { workspaceChangesContext } : {}),
                  ...(memoryContext !== undefined ? { memoryContext: memoryContext.sections } : {}),
                  ...(currentDesignName !== undefined ? { currentDesignName } : {}),
                  model: active.model,
                  apiKey,
                  ...(isCodex
                    ? { getApiKey: () => resolveActiveApiKeyFromState(active.model.provider) }
                    : {}),
                  attachments: promptContext.attachments,
                  referenceUrl: promptContext.referenceUrl,
                  projectContext: promptContext.projectContext,
                  initialResourceState: resourceState,
                  ...(baseUrl !== undefined ? { baseUrl } : {}),
                  wire: active.wire,
                  ...(active.httpHeaders !== undefined ? { httpHeaders: active.httpHeaders } : {}),
                  ...(active.reasoningLevel !== undefined
                    ? { reasoningLevel: active.reasoningLevel }
                    : {}),
                  ...(active.thinkingLevelMap !== undefined
                    ? { thinkingLevelMap: active.thinkingLevelMap }
                    : {}),
                  ...(active.contextWindow !== undefined
                    ? { contextWindow: active.contextWindow }
                    : {}),
                  ...(allowKeyless ? { allowKeyless: true } : {}),
                  signal: controller.signal,
                  logger: coreLogger,
                },
                id,
                payload.designId,
                payload.artifactSource,
                workspaceRoot,
                researchRun,
                promptContext.attachments,
                undefined,
                promptContext.mountedReferences,
                claudeMem,
              ),
            );
            logIpc.info('applyComment.ok', {
              generationId: id,
              ms: Date.now() - t0,
              artifacts: result.artifacts.length,
              cost: result.costUsd,
            });
            if (memoryLoadWarning !== undefined) {
              return {
                ...result,
                warnings: [...(result.warnings ?? []), memoryLoadWarning],
              };
            }
            return result;
          } catch (err) {
            const failure = normalizeGenerationFailure({
              err,
              signal: controller.signal,
              provider: active.model.provider,
              modelId: active.model.modelId,
              baseUrl,
              wire: active.wire,
            });
            const rethrow = failure.error;
            logIpc.error('applyComment.fail', {
              generationId: id,
              ms: Date.now() - t0,
              provider: active.model.provider,
              modelId: active.model.modelId,
              baseUrl: baseUrl ?? '<default>',
              status: failure.upstreamStatus,
              selector: payload.selection.selector,
              message: rethrow instanceof Error ? rethrow.message : String(rethrow),
              code: rethrow instanceof CodesignError ? rethrow.code : undefined,
            });
            recordFinalError('apply-comment', id, rethrow, controller.signal, failure.context);
            throw rethrow;
          } finally {
            clearTimeoutGuard();
            releaseWorkspaceGeneration();
          }
        },
      );
    });
  });

  ipcMain.handle('codesign:v1:generate-title', async (_e, raw: unknown): Promise<string> => {
    const runId = crypto.randomUUID();
    return withRun(runId, async () => {
      if (typeof raw !== 'object' || raw === null) {
        throw new CodesignError('generate-title expects an object payload', 'IPC_BAD_INPUT');
      }
      const prompt = (raw as { prompt?: unknown }).prompt;
      if (typeof prompt !== 'string' || prompt.trim().length === 0) {
        throw new CodesignError('generate-title requires a non-empty prompt', 'IPC_BAD_INPUT');
      }
      const cfg = getCachedConfig();
      if (cfg === null) throw new CodesignError('No configuration', 'CONFIG_MISSING');
      const active = resolveActiveModel(cfg, {
        provider: cfg.activeProvider,
        modelId: cfg.activeModel,
      });
      const allowKeyless = active.allowKeyless;
      const apiKey = await resolveApiKeyForActive(active.model.provider, allowKeyless);
      const baseUrl = canonicalInvokeBaseUrl(active.baseUrl, active.wire);
      const tlsBypass = resolveTlsBypassFor(cfg, active.model.provider);
      const titleLogger: CoreLogger = {
        info: (event, data) => logIpc.info(event, data),
        warn: (event, data) => logIpc.warn(event, data),
        error: (event, data) => logIpc.error(event, data),
      };
      try {
        return await withTlsBypass(tlsBypass, () =>
          generateTitle({
            prompt,
            model: active.model,
            apiKey,
            ...(baseUrl !== undefined ? { baseUrl } : {}),
            wire: active.wire,
            ...(active.httpHeaders !== undefined ? { httpHeaders: active.httpHeaders } : {}),
            ...(active.reasoningLevel !== undefined
              ? { reasoningLevel: active.reasoningLevel }
              : {}),
            ...(active.thinkingLevelMap !== undefined
              ? { thinkingLevelMap: active.thinkingLevelMap }
              : {}),
            ...(allowKeyless ? { allowKeyless: true } : {}),
            logger: titleLogger,
          }),
        );
      } catch (err) {
        logIpc.error('[title] generate-title.fail', {
          provider: active.model.provider,
          modelId: active.model.modelId,
          baseUrl,
          message: err instanceof Error ? err.message : String(err),
          code: err instanceof CodesignError ? err.code : undefined,
        });
        recordFinalError('title', runId, err, undefined);
        throw err;
      }
    });
  });

  return () => {
    unregisterDesignSystemBusyCheck();
    unregisterSourceEditBusyCheck();
    for (const controller of inFlight.values()) {
      try {
        controller.abort();
      } catch {
        // controller may already be settled
      }
    }
    inFlight.clear();
    inFlightByDesign.clear();
    inFlightByWorkspace.clear();
  };
}
