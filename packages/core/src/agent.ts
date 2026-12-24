/**
 * Agent runtime wrapper — the live generate path in v0.2.
 *
 * Routes a `generate()`-shaped request through `@earendil-works/pi-agent-core`
 * with the v0.2 design tool set (set_title, set_todos,
 * str_replace_based_edit_tool, done, generate_image_asset, skill, scaffold,
 * preview, tweaks, ask — see `assembleAgentTools` in `./agent-tools.js`).
 * Streams `turn_start` / `message_update` / `turn_end` lifecycle events through
 * `onEvent` so the renderer can drive the chat/preview UI.
 *
 * pi-agent-core quirks worth remembering:
 *   - `Agent` does NOT accept `model` / `systemPrompt` / `tools` as top-level
 *     constructor args. They live in `options.initialState`.
 *   - There is no `agent.run()` returning `{finalText, usage}`. We call
 *     `agent.prompt(userMessage)` (Promise<void>) and read the final
 *     assistant message + usage from `agent.state.messages` after settlement.
 *   - The stream delta event is `message_update` with
 *     `assistantMessageEvent.type === 'text_delta'`, not a top-level
 *     `text_delta` event.
 */

import {
  Agent,
  type AgentEvent,
  type AgentMessage,
  type AgentTool,
} from '@earendil-works/pi-agent-core';
import {
  type AssistantMessage as PiAiAssistantMessage,
  type Message as PiAiMessage,
  type Model as PiAiModel,
  streamSimple,
} from '@earendil-works/pi-ai';
import {
  clampToThinkingLevelMap,
  createNativeSearchStream,
  type NativeSearchOptions,
  type RetryReason,
} from '@open-codesign/providers';
import {
  CodesignError,
  DEFAULT_SOURCE_ENTRY,
  ERROR_CODES,
  LEGACY_SOURCE_ENTRY,
  type ResearchHost,
} from '@open-codesign/shared';
import type { TSchema } from '@sinclair/typebox';
import type { ActiveRunMessages } from './active-messages.js';
import {
  aggregateAssistantUsage,
  buildPiModel,
  modelSupportsConfirmedVision,
  sanitizeOpenAIResponsesPayloadForStoreFalse,
} from './agent-model.js';
import {
  agenticToolGuidance,
  attachmentImagesForModel,
  autoTitleFromPrompt,
  buildTurnPrompt,
  emitPreflightSetTitle,
  isAutoDesignName,
  MAX_DONE_ERROR_ROUNDS,
  validateAndFormatProjectDesignContext,
} from './agent-prompt.js';
import {
  buildHistoryAgentMessages,
  findFinalAssistantMessage,
  messageForIncompleteStop,
  runInitialPromptWithRetry,
  runPostAgentRecoveryLoop,
} from './agent-recovery.js';
import {
  assembleAgentTools,
  formatToolLoopHalt,
  formatToolLoopIncomplete,
  formatToolLoopWarning,
  type ToolLoopHalt,
  trackFsMutations,
} from './agent-tools.js';
import { planTieredContextBudget } from './context-budget.js';
import { buildTransformContext } from './context-prune.js';
import { remapProviderError } from './errors.js';
import type { GenerateInput, GenerateOutput } from './index.js';
import { reasoningForModel } from './index.js';
import {
  type Collected,
  createDesignSourceArtifact,
  stripEmptyFences,
} from './lib/artifact-collect.js';
import { NOOP_LOGGER } from './logger.js';
import { composeSystemPrompt } from './prompts/index.js';
import { collectResourceManifest } from './resource-manifest.js';
import { assertFinalizationGate, cloneResourceState } from './resource-state.js';
import { createToolLoopGuard } from './tool-loop-guard.js';
import type { DoneDetails, DoneRuntimeVerifier } from './tools/done.js';
import type { ExploreContextUsage } from './tools/explore-context.js';
import type { GenerateImageAssetFn } from './tools/generate-image-asset.js';
import type { TextEditorFsCallbacks } from './tools/text-editor.js';
import type { JudgeVisualParityFn, RenderUiKitFn } from './tools/verify-ui-kit-visual-parity.js';
import { WEB_RESEARCH_GUIDANCE } from './tools/web-research.js';

export {
  aggregateAssistantUsage,
  modelSupportsConfirmedVision,
  sanitizeOpenAIResponsesPayloadForStoreFalse,
} from './agent-model.js';
export { stripTerminalAssistantFailure } from './agent-recovery.js';
export type { AgentEvent };

export interface GenerateViaAgentDeps {
  nativeSearch?: NativeSearchOptions;
  nativeSearchHistory?: Array<PiAiAssistantMessage>;
  research?: ResearchHost | undefined;
  activeMessages?: ActiveRunMessages | undefined;
  /** Optional subscriber for Agent lifecycle + streaming events. */
  onEvent?: ((event: AgentEvent) => void) | undefined;
  /** Transport retries report both consecutive and run-wide retry counts. */
  onRetry?: ((info: RetryReason) => void) | undefined;
  /** Tools the agent can call. When set, overrides the built-in default toolset.
   * Pass `[]` to explicitly run without tools in focused tests. */
  tools?: AgentTool<TSchema, unknown>[] | undefined;
  /**
   * Virtual filesystem callbacks for str_replace_based_edit_tool. When provided,
   * the default toolset includes `str_replace_based_edit_tool` wired to
   * these callbacks. When undefined, edit/done are hidden from the default
   * toolset.
   */
  fs?: TextEditorFsCallbacks | undefined;
  /**
   * When true, the agent system prompt is augmented with guidance to use
   * set_todos for plans and str_replace_based_edit_tool to write/edit
   * files. Default: true whenever at least one tool is active.
   */
  encourageToolUse?: boolean | undefined;
  /**
   * Optional host-injected runtime verifier for the `done` tool. When set,
   * `done` invokes this callback with the artifact source so the host can
   * mount it in a real runtime (e.g. hidden BrowserWindow) and surface
   * console / load errors back to the agent. Without it, `done` is limited to
   * static lint checks.
   */
  runtimeVerify?: DoneRuntimeVerifier | undefined;
  /**
   * Optional bitmap asset generator. When provided, the default toolset adds
   * `generate_image_asset`; the main design agent decides when a hero/product/
   * poster/background asset is worth generating.
   */
  generateImageAsset?: GenerateImageAssetFn | undefined;
  /**
   * Optional vision-LLM judge for ui_kit visual parity. When provided alongside
   * `renderUiKit`, the default toolset adds `verify_ui_kit_visual_parity`.
   * Without these, the agent has the deterministic verifier only.
   *
   * The judge is host-injected (mirrors `generateImageAsset`) so the core
   * package stays free of provider SDK imports.
   */
  judgeVisualParity?: JudgeVisualParityFn | undefined;
  /**
   * Optional headless renderer that loads ui_kit HTML in a hidden window and
   * returns a screenshot data URL. Paired with `judgeVisualParity` — both must
   * be present for the visual-parity tool to register.
   */
  renderUiKit?: RenderUiKitFn | undefined;
  /** Called when aggressive context pruning triggers (context > 200KB). */
  onAggressivePrune?: (() => void) | undefined;
  /** Called after the agent finishes with the full conversation messages. */
  onComplete?: ((messages: AgentMessage[]) => void) | undefined;
  /** Opt-out toggle for the read-only `explore_context` sub-context tool (useful for A/B evals). */
  disableExploreContext?: boolean | undefined;
}

/**
 * Route a generate request through pi-agent-core's Agent and the v0.2 design
 * tool surface. Events are emitted so the desktop shell can stream progress,
 * tool calls, and file updates while preserving the GenerateOutput boundary.
 */
export async function generateViaAgent(
  input: GenerateInput,
  deps: GenerateViaAgentDeps = {},
): Promise<GenerateOutput> {
  try {
    return await generateViaAgentInternal(input, deps);
  } finally {
    deps.activeMessages?.close();
  }
}

async function generateViaAgentInternal(
  input: GenerateInput,
  deps: GenerateViaAgentDeps = {},
): Promise<GenerateOutput> {
  const log = input.logger ?? NOOP_LOGGER;
  const ctx = {
    provider: input.model.provider,
    modelId: input.model.modelId,
  } as const;

  if (!input.prompt.trim()) {
    throw new CodesignError('Prompt cannot be empty', ERROR_CODES.INPUT_EMPTY_PROMPT);
  }
  const initialApiKey = input.apiKey.trim();
  if (initialApiKey.length === 0 && input.allowKeyless !== true) {
    throw new CodesignError('Missing API key', ERROR_CODES.PROVIDER_AUTH_MISSING);
  }
  if (!input.systemPrompt && input.mode && input.mode !== 'create') {
    throw new CodesignError(
      'generateViaAgent() built-in prompt only supports mode "create".',
      ERROR_CODES.INPUT_UNSUPPORTED_MODE,
    );
  }

  log.info('[generate] step=resolve_model', ctx);
  const resolveStart = Date.now();
  const piModel = buildPiModel(
    input.model,
    input.wire,
    input.baseUrl,
    input.contextWindow,
    input.httpHeaders,
    initialApiKey,
    input.thinkingLevelMap,
  );
  log.info('[generate] step=resolve_model.ok', { ...ctx, ms: Date.now() - resolveStart });

  log.info('[generate] step=build_request', ctx);
  const buildStart = Date.now();
  const resourceState = cloneResourceState(input.initialResourceState);
  const trackedFs = deps.fs ? trackFsMutations(deps.fs, resourceState, input.signal) : undefined;
  let lastDoneDetails: DoneDetails | undefined;
  const doneProgress = { errorRounds: 0 };
  const repairLimitReached = () => doneProgress.errorRounds >= MAX_DONE_ERROR_ROUNDS;
  const toolLoopGuard = createToolLoopGuard();
  const toolLoop: { halt: ToolLoopHalt | null } = { halt: null };
  const runHalted = () => repairLimitReached() || toolLoop.halt !== null;
  const assertNotCancelled = (signal?: AbortSignal): void => {
    if (input.signal?.aborted || signal?.aborted) {
      throw new CodesignError('Generation cancelled', ERROR_CODES.PROVIDER_ABORTED);
    }
  };
  const resourceResult = input.systemPrompt
    ? {
        sections: [] as string[],
        warnings: [] as string[],
        skillCount: 0,
        scaffoldCount: 0,
        brandCount: 0,
      }
    : await collectResourceManifest({
        log,
        providerId: input.model.provider,
        templatesRoot: input.templatesRoot,
      });
  const preflightTitle = isAutoDesignName(input.currentDesignName)
    ? autoTitleFromPrompt(input.prompt)
    : null;
  const promptInput =
    preflightTitle !== null ? { ...input, currentDesignName: preflightTitle } : input;
  const preparedProjectDesign = validateAndFormatProjectDesignContext(input.projectContext);
  const systemPrompt =
    input.systemPrompt ??
    composeSystemPrompt({
      mode: 'create',
      userPrompt: input.prompt,
    });
  const confirmedVision = modelSupportsConfirmedVision(piModel.provider, input.wire, piModel.id);
  const baseUserPrompt = buildTurnPrompt(promptInput, trackedFs, confirmedVision);

  const loadedSkills = new Set<string>();
  const viewedFullFileCounts = new Map<string, number>();
  const subagentUsage: ExploreContextUsage = {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    costUsd: 0,
  };
  let capturedGetApiKeyError: unknown = null;
  const resolveRuntimeApiKey = input.getApiKey
    ? async () => {
        try {
          assertNotCancelled();
          const key = await input.getApiKey?.();
          assertNotCancelled();
          const trimmedKey = key?.trim() ?? '';
          if (trimmedKey.length > 0) return trimmedKey;
          if (input.allowKeyless === true) return initialApiKey || 'open-codesign-keyless';
          throw new CodesignError(
            `No API key returned for provider "${input.model.provider}".`,
            ERROR_CODES.PROVIDER_AUTH_MISSING,
          );
        } catch (err) {
          capturedGetApiKeyError = err;
          throw err;
        }
      }
    : () => {
        assertNotCancelled();
        return initialApiKey || 'open-codesign-keyless';
      };
  const canExploreContext =
    deps.disableExploreContext !== true &&
    (trackedFs !== undefined ||
      input.inspectWorkspace !== undefined ||
      deps.research !== undefined);
  const { tools, researchTools } = assembleAgentTools({
    input,
    piModel,
    confirmedVision,
    trackedFs,
    resourceState,
    loadedSkills,
    viewedFullFileCounts,
    doneProgress,
    onDoneDetails: (details) => {
      lastDoneDetails = details;
    },
    runtimeVerify: deps.runtimeVerify,
    generateImageAsset: deps.generateImageAsset,
    renderUiKit: deps.renderUiKit,
    judgeVisualParity: deps.judgeVisualParity,
    research: deps.research,
    nativeSearch: deps.nativeSearch,
    ...(canExploreContext
      ? {
          exploreContext: {
            piModel,
            getApiKey: resolveRuntimeApiKey,
            fs: trackedFs,
            inspectWorkspace: input.inspectWorkspace,
            research: deps.research,
            confirmedVision,
            thinkingLevelMap: input.thinkingLevelMap,
            requestTimeoutMs: input.requestTimeoutMs,
            log,
            onUsage: (delta) => {
              subagentUsage.inputTokens += delta.inputTokens;
              subagentUsage.outputTokens += delta.outputTokens;
              subagentUsage.cacheReadTokens += delta.cacheReadTokens;
              subagentUsage.cacheWriteTokens += delta.cacheWriteTokens;
              subagentUsage.costUsd += delta.costUsd;
            },
          },
        }
      : {}),
    overrideTools: deps.tools,
    log,
    assertNotCancelled,
  });

  const encourageToolUse = deps.encourageToolUse ?? tools.length > 0;
  const researchGuidance =
    researchTools.length > 0 &&
    researchTools.every((researchTool) => tools.some((tool) => tool.name === researchTool.name))
      ? `${WEB_RESEARCH_GUIDANCE}\n\n${deps.nativeSearch ? 'Native web search is enabled on this model. Sources are archived automatically. Use research_records to obtain saved source IDs before recording evidence; use web_fetch for original text. Search request budget and actual search counts are separate.\n\n' : ''}`
      : '';
  const activeGuidance =
    researchGuidance +
    agenticToolGuidance({
      inspectWorkspace: input.inspectWorkspace !== undefined,
      exploreContext: tools.some((tool) => tool.name === 'explore_context'),
    });
  const promptImages = attachmentImagesForModel(input, piModel);
  const baseSystemPrompt = [
    encourageToolUse ? `${systemPrompt}\n\n${activeGuidance}` : systemPrompt,
    ...resourceResult.sections,
  ].join('\n\n');

  const historyAsAgentMessages = buildHistoryAgentMessages({
    history: input.history,
    piModel,
    nativeSearchEnabled: Boolean(deps.nativeSearch),
    nativeSearchHistory: deps.nativeSearchHistory,
  });
  const tieredBudget = planTieredContextBudget({
    contextWindow: piModel.contextWindow,
    maxOutputTokens: piModel.maxTokens,
    baseSystemPrompt,
    ...(input.projectContext?.agentsMd !== undefined
      ? { agentsMd: input.projectContext.agentsMd }
      : {}),
    ...(input.projectContext?.settingsJson !== undefined
      ? { settingsJson: input.projectContext.settingsJson }
      : {}),
    tools,
    baseUserPrompt,
    ...(preparedProjectDesign.formattedDesignMd !== undefined
      ? { formattedDesignMd: preparedProjectDesign.formattedDesignMd }
      : {}),
    ...(preparedProjectDesign.invalidDesignMd !== undefined
      ? { invalidDesignMd: preparedProjectDesign.invalidDesignMd }
      : {}),
    ...(input.sessionContext !== undefined ? { sessionContext: input.sessionContext } : {}),
    ...(input.workspaceChangesContext !== undefined
      ? { workspaceChangesContext: input.workspaceChangesContext }
      : {}),
    ...(input.memoryContext !== undefined ? { memoryContext: input.memoryContext } : {}),
    ...(input.attachments !== undefined ? { attachments: input.attachments } : {}),
    ...(input.referenceUrl !== undefined ? { referenceUrl: input.referenceUrl } : {}),
    ...(input.resolveVirtualRefPath !== undefined
      ? { resolveVirtualRefPath: input.resolveVirtualRefPath }
      : {}),
    promptImages: promptImages.length,
    history: historyAsAgentMessages,
    ...(trackedFs
      ? {
          canViewWorkspacePath: (filePath: string) => trackedFs.view(filePath) !== null,
          readWorkspaceFile: (filePath: string) => trackedFs.view(filePath)?.content ?? null,
        }
      : {}),
  });
  const augmentedSystemPrompt = tieredBudget.systemPrompt;
  const userContent = tieredBudget.userPrompt;
  const { history: budgetedHistory, ...budget } = tieredBudget.budget;
  log.info('[generate] step=build_request.ok', {
    ...ctx,
    ms: Date.now() - buildStart,
    messages: historyAsAgentMessages.length + 2,
    systemChars: augmentedSystemPrompt.length,
    userChars: userContent.length,
    promptImages: promptImages.length,
    historyCount: input.history.length,
    toolNames: tools.map((tool) => tool.name),
    skills: resourceResult.skillCount,
    scaffolds: resourceResult.scaffoldCount,
    brandRefs: resourceResult.brandCount,
    projectContext: {
      agentsMd: Boolean(input.projectContext?.agentsMd?.trim()),
      designMd: Boolean(input.projectContext?.designMd?.trim()),
      settingsJson: Boolean(input.projectContext?.settingsJson?.trim()),
    },
    memoryContextCount: input.memoryContext?.length ?? 0,
    sessionContextCount: input.sessionContext?.length ?? 0,
    resourceWarnings: resourceResult.warnings.length,
    resourceState: {
      mutationSeq: resourceState.mutationSeq,
      loadedSkills: resourceState.loadedSkills.length,
      loadedBrandRefs: resourceState.loadedBrandRefs.length,
      scaffoldedFiles: resourceState.scaffoldedFiles.length,
    },
  });
  log.info('[generate] step=context_budget', {
    ...ctx,
    ...budget,
    ...(tieredBudget.degradations.length > 0
      ? {
          degradations: tieredBudget.degradations.map((d) => ({
            tier: d.tier,
            kind: d.kind,
            savedTokens: d.savedTokens,
          })),
        }
      : {}),
  });
  // Request no more output than the budget reserves, so input and output fit the window.
  piModel.maxTokens = budget.outputReserve;

  // Resolve reasoning/thinking level: explicit per-call override (sourced
  // from ProviderEntry.reasoningLevel by the desktop main process) takes
  // precedence, then the model-family default from reasoningForModel. If
  // neither yields a value the agent runs with 'off', matching
  // pi-agent-core's default. A configured thinkingLevelMap is a whitelist, so
  // the resolved level is clamped onto it before pi-agent-core forwards it
  // raw; otherwise a stale/unlisted setting would reach the endpoint.
  const thinkingLevel = clampToThinkingLevelMap(
    input.reasoningLevel ?? reasoningForModel(input.model, input.baseUrl) ?? 'off',
    input.thinkingLevelMap,
  );

  // Build the Agent. convertToLlm narrows AgentMessage (may include custom
  // types) to the LLM-visible Message subset.
  //
  // `capturedGetApiKeyError` preserves structured errors thrown by the
  // per-turn async getter (e.g. `CodesignError(PROVIDER_AUTH_MISSING)` when
  // the user signs out mid-run). pi-agent-core flattens thrown errors into a
  // plain `errorMessage: string` on the failure AgentMessage, which would
  // otherwise cause us to re-wrap as `PROVIDER_ERROR` below. Stashing the
  // original lets the post-agent branch rethrow it as-is, so the renderer
  // sees the same code the initial IPC-level resolution would emit.
  let turnBoundaryHalt: CodesignError | null = null;
  const agentsWithEndEvent = new WeakSet<Agent>();
  const forwardAgentEvent = (event: AgentEvent): void => {
    deps.activeMessages?.handleEvent(event, () => {
      resourceState.lastDone = null;
      lastDoneDetails = undefined;
      doneProgress.errorRounds = 0;
      toolLoopGuard.reset();
    });
    deps.onEvent?.(event);
  };
  const requestTimeoutMs = input.requestTimeoutMs;

  // Factory for creating agents with a given message history. Used for both
  // the initial agent and retry agents that continue the interrupted transcript.
  const nativeStream = deps.nativeSearch ? createNativeSearchStream(deps.nativeSearch) : undefined;
  const availableConversationTokens = Math.max(
    0,
    piModel.contextWindow - budget.outputReserve - budget.systemTokens - budget.toolTokens,
  );
  // Share one segmented transformContext across retries in the same run so
  // frozen compaction boundaries and provider KV prefix caches survive retries.
  const transformContext = buildTransformContext(log, deps.onAggressivePrune, {
    contextWindowTokens: piModel.contextWindow,
    availableBudgetBytes: availableConversationTokens * 4,
    onSkillEvicted: (skillName) => {
      loadedSkills.delete(skillName);
    },
    onFileViewEvicted: (filePath) => {
      viewedFullFileCounts.delete(filePath);
    },
  });
  const createRetryAgent = (
    messages: AgentMessage[],
    retryThinkingLevel = thinkingLevel,
  ): Agent => {
    const onPayload =
      piModel.api === 'openai-responses' ? sanitizeOpenAIResponsesPayloadForStoreFalse : undefined;
    const retryAgent = new Agent({
      initialState: {
        systemPrompt: augmentedSystemPrompt,
        model: piModel as unknown as PiAiModel<'openai-completions'>,
        messages,
        tools,
        thinkingLevel: retryThinkingLevel,
      },
      convertToLlm: (msgs) =>
        msgs.filter(
          (m): m is PiAiMessage =>
            m.role === 'user' || m.role === 'assistant' || m.role === 'toolResult',
        ),
      transformContext,
      beforeToolCall: async (context, signal) => {
        if (input.signal?.aborted || signal?.aborted) {
          return { block: true, reason: 'Generation cancelled' };
        }
        if (repairLimitReached()) {
          return { block: true, reason: 'Done repair limit reached; no further tools may run.' };
        }
        if (toolLoop.halt !== null) {
          return { block: true, reason: 'Repeated tool call; no further tools may run.' };
        }
        // `done` has its own cap, which reports the remaining verifier errors.
        if (context.toolCall.name === 'done') return undefined;
        const verdict = toolLoopGuard.check({ name: context.toolCall.name, args: context.args });
        if (verdict.action === 'ok') return undefined;
        const loop = { cycle: verdict.cycle, repeats: verdict.repeats };
        if (verdict.action === 'warn') {
          log.warn('[generate] step=tool_loop.warn', { ...ctx, ...loop });
          return { block: true, reason: formatToolLoopWarning(loop) };
        }
        log.error('[generate] step=tool_loop.halt', { ...ctx, ...loop });
        toolLoop.halt = loop;
        return { block: true, reason: formatToolLoopHalt(loop) };
      },
      getApiKey: resolveRuntimeApiKey,
      ...(onPayload !== undefined ? { onPayload } : {}),
      ...(requestTimeoutMs !== undefined || nativeStream !== undefined
        ? {
            streamFn: (model, context, options) =>
              (nativeStream ?? streamSimple)(model, context, {
                ...options,
                ...(requestTimeoutMs !== undefined ? { timeoutMs: requestTimeoutMs } : {}),
              }),
          }
        : {}),
    });
    retryAgent.subscribe((event) => {
      if (event.type === 'agent_end') agentsWithEndEvent.add(retryAgent);
      forwardAgentEvent(event);
      if (event.type === 'turn_end') {
        assertNotCancelled();
        // Agent does not expose the low-level shouldStopAfterTurn hook. Fail the
        // settled batch at its native event boundary, before pi drains queues.
        if (repairLimitReached()) {
          turnBoundaryHalt = new CodesignError(
            'Done repair limit reached',
            ERROR_CODES.GENERATION_INCOMPLETE,
          );
          throw turnBoundaryHalt;
        }
        if (toolLoop.halt !== null) {
          turnBoundaryHalt = new CodesignError(
            formatToolLoopIncomplete(toolLoop.halt),
            ERROR_CODES.GENERATION_INCOMPLETE,
          );
          throw turnBoundaryHalt;
        }
      }
    });
    deps.activeMessages?.bind(retryAgent);
    return retryAgent;
  };

  let agent = createRetryAgent(budgetedHistory);
  const admitRun = async (target: Agent, run: () => Promise<void>): Promise<void> => {
    assertNotCancelled();
    const abort = () => target.abort();
    input.signal?.addEventListener('abort', abort, { once: true });
    let controlledHalt = false;
    try {
      assertNotCancelled();
      try {
        await run();
      } catch (err) {
        // pi now propagates listener exceptions. Our own turn-boundary halt
        // still needs transcript completion before the normal incomplete result.
        if (turnBoundaryHalt === null || err !== turnBoundaryHalt) throw err;
        controlledHalt = true;
      }
      await target.waitForIdle();
      if (controlledHalt && !agentsWithEndEvent.has(target)) {
        // The subscriber exception also bypasses pi's native agent_end event.
        agentsWithEndEvent.add(target);
        forwardAgentEvent({ type: 'agent_end', messages: target.state.messages });
      }
      assertNotCancelled();
    } finally {
      input.signal?.removeEventListener('abort', abort);
    }
  };

  log.info('[generate] step=send_request', ctx);
  const sendStart = Date.now();
  assertNotCancelled();
  if (preflightTitle !== null) {
    emitPreflightSetTitle(deps.onEvent, preflightTitle);
  }
  await runInitialPromptWithRetry({
    agent,
    userContent,
    promptImages,
    isFirstTurn: input.history.length === 0,
    admitRun: (run) => admitRun(agent, run),
    signal: input.signal,
    provider: input.model.provider,
    wire: input.wire,
    ctx,
    log,
    onRetry: deps.onRetry,
    sendStart,
  });

  agent = await runPostAgentRecoveryLoop({
    initialAgent: agent,
    thinkingLevel,
    createRetryAgent,
    admitRun,
    resetCapturedGetApiKeyError: () => {
      capturedGetApiKeyError = null;
    },
    assertNotCancelled,
    runHalted,
    signal: input.signal,
    provider: input.model.provider,
    wire: input.wire,
    ctx,
    log,
    onRetry: deps.onRetry,
  });

  const finalAssistant = findFinalAssistantMessage(agent.state.messages);
  if (!finalAssistant) {
    throw new CodesignError('Agent produced no assistant message', ERROR_CODES.PROVIDER_ERROR);
  }
  if (finalAssistant.stopReason !== 'stop' && !runHalted()) {
    // Prefer the original `getApiKey` throw (e.g. PROVIDER_AUTH_MISSING after
    // mid-run logout) over pi-agent-core's flattened plain-string failure,
    // so the renderer's error-code routing stays consistent with the path
    // that would have fired if the same error had been raised at IPC entry.
    if (
      capturedGetApiKeyError !== null &&
      (finalAssistant.stopReason === 'error' || finalAssistant.stopReason === 'aborted')
    ) {
      log.error('[generate] step=send_request.fail', {
        ...ctx,
        ms: Date.now() - sendStart,
        stopReason: finalAssistant.stopReason,
        reason: 'getApiKey_threw',
      });
      throw capturedGetApiKeyError;
    }
    const message =
      finalAssistant.errorMessage ?? messageForIncompleteStop(finalAssistant.stopReason);
    const code =
      finalAssistant.stopReason === 'aborted'
        ? ERROR_CODES.PROVIDER_ABORTED
        : ERROR_CODES.PROVIDER_ERROR;
    log.error('[generate] step=send_request.fail', {
      ...ctx,
      ms: Date.now() - sendStart,
      stopReason: finalAssistant.stopReason,
    });
    throw remapProviderError(new CodesignError(message, code), input.model.provider, input.wire);
  }
  log.info('[generate] step=send_request.ok', { ...ctx, ms: Date.now() - sendStart });

  deps.onComplete?.(agent.state.messages);

  if (toolLoop.halt !== null) {
    throw new CodesignError(
      formatToolLoopIncomplete(toolLoop.halt),
      ERROR_CODES.GENERATION_INCOMPLETE,
    );
  }

  if (lastDoneDetails?.status === 'has_errors') {
    const remaining = lastDoneDetails.errors
      .slice(0, 8)
      .map((error) => `${error.message}${error.lineno ? ` (line ${error.lineno})` : ''}`)
      .join('\n');
    const message = [
      `Design verification failed for ${lastDoneDetails.path}.`,
      ...(repairLimitReached()
        ? [`The repair limit was reached after ${MAX_DONE_ERROR_ROUNDS} done() error rounds.`]
        : []),
      'The workspace files have been kept, but the design is not ready. Fix the errors and retry.',
      remaining,
    ]
      .filter(Boolean)
      .join('\n');
    log.error('[generate] step=verify.fail', {
      ...ctx,
      path: lastDoneDetails.path,
      errorCount: lastDoneDetails.errors.length,
      repairLimitReached: repairLimitReached(),
    });
    throw new CodesignError(message, ERROR_CODES.GENERATION_INCOMPLETE);
  }

  log.info('[generate] step=parse_response', ctx);
  const parseStart = Date.now();
  const fullText = finalAssistant.content
    .filter(
      (c): c is { type: 'text'; text: string } =>
        c.type === 'text' && typeof (c as { text?: unknown }).text === 'string',
    )
    .map((c) => c.text)
    .join('');

  const collected: Collected = { text: fullText, artifacts: [] };

  // The agent writes design source through str_replace_based_edit_tool — final
  // assistant text is prose, not an `<artifact>` blob. Pull the primary source
  // out of the virtual FS to populate the artifact list while preserving source
  // metadata separately from the export/render artifact type.
  if (deps.fs) {
    const primary = deps.fs.view(DEFAULT_SOURCE_ENTRY);
    const legacy = primary === null ? deps.fs.view(LEGACY_SOURCE_ENTRY) : null;
    const entryPath = primary !== null ? DEFAULT_SOURCE_ENTRY : LEGACY_SOURCE_ENTRY;
    const file = primary ?? legacy;
    if (file !== null && file.content.trim().length > 0) {
      collected.artifacts.push(createDesignSourceArtifact(file.content, 0, entryPath));
    }
  }
  const finalizationWarnings =
    deps.tools === undefined && deps.fs !== undefined
      ? assertFinalizationGate({
          state: resourceState,
          fs: deps.fs,
          enforce: resourceState.mutationSeq > 0,
          allowUnresolvedDoneWithArtifact: collected.artifacts.length > 0,
        })
      : [];
  log.info('[generate] step=parse_response.ok', {
    ...ctx,
    ms: Date.now() - parseStart,
    artifacts: collected.artifacts.length,
    mutationSeq: resourceState.mutationSeq,
    doneStatus: resourceState.lastDone?.status ?? 'none',
  });

  const mainUsage = aggregateAssistantUsage(agent.state.messages, budgetedHistory.length);
  const usage = {
    inputTokens: mainUsage.inputTokens + subagentUsage.inputTokens,
    outputTokens: mainUsage.outputTokens + subagentUsage.outputTokens,
    cacheReadTokens: mainUsage.cacheReadTokens + subagentUsage.cacheReadTokens,
    cacheWriteTokens: mainUsage.cacheWriteTokens + subagentUsage.cacheWriteTokens,
    costUsd: mainUsage.costUsd + subagentUsage.costUsd,
  };
  const output: GenerateOutput = {
    message: stripEmptyFences(collected.text),
    artifacts: collected.artifacts,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    ...(usage.cacheReadTokens > 0 ? { cacheReadTokens: usage.cacheReadTokens } : {}),
    ...(usage.cacheWriteTokens > 0 ? { cacheWriteTokens: usage.cacheWriteTokens } : {}),
    costUsd: usage.costUsd,
    resourceState,
  };
  const warnings = [...finalizationWarnings, ...resourceResult.warnings, ...tieredBudget.warnings];
  return warnings.length > 0
    ? { ...output, warnings: [...(output.warnings ?? []), ...warnings] }
    : output;
}
