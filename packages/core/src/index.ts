import {
  CompletionLengthError,
  completeWithRetry,
  type GenerateResult,
  inferReasoning,
  type RetryReason,
  requiredReasoningDefault,
} from '@open-codesign/providers';
import type {
  Artifact,
  ChatMessage,
  ModelRef,
  ReasoningLevel,
  ResourceStateV1,
  SelectedElement,
  ThinkingLevelMap,
  WireApi,
} from '@open-codesign/shared';
import { CodesignError, ERROR_CODES } from '@open-codesign/shared';
import { type GenerateViaAgentDeps, generateViaAgent as runAgent } from './agent.js';
import { remapProviderError } from './errors.js';
import { formatUntrustedContext } from './lib/context-format.js';
import { type CoreLogger, NOOP_LOGGER } from './logger.js';
import { composeSystemPrompt, type PromptComposeOptions } from './prompts/index.js';

export { ActiveRunMessages } from './active-messages.js';
export type { AgentEvent, GenerateViaAgentDeps } from './agent.js';
export {
  aggregateAssistantUsage,
  generateViaAgent,
  modelSupportsConfirmedVision,
} from './agent.js';
export type {
  CreateSessionOptions,
  PermissionDecision,
  PermissionHook,
  SessionHandle,
} from './agent-session.js';
export {
  AuthStorage,
  createCodesignSession,
  ModelRegistry,
  SessionManager,
} from './agent-session.js';
export type {
  DesignFields,
  ExtractCssVarsOptions,
  ImportOrigin,
  TokenFile,
  TokenImport,
  TokenImportReport,
  UnresolvedReason,
  UnsupportedReason,
} from './brand/index.js';
export {
  extractFromCssVars,
  extractFromCssVarsText,
  extractFromTailwindConfig,
  importDtcgJson,
  mapTokensToDesignFields,
} from './brand/index.js';
export {
  type ContextBudget,
  type ContextBudgetInput,
  type ContextDegradationAction,
  type ContextDegradationKind,
  type ContextDegradationTier,
  planContextBudget,
  planTieredContextBudget,
  resolveGentleHeadroomTokens,
  type TieredContextBudgetInput,
  type TieredContextBudgetResult,
} from './context-budget.js';
export { DEFAULT_CONTEXT_WINDOW, resolveContextWindow } from './context-window.js';
export {
  type BuildDesignContextPackInput,
  buildDesignContextPack,
  type ContextBudgetTrace,
  type DesignContextPackV1,
} from './design-context.js';
export {
  DESIGN_SKILL_FILES,
  type DesignSkillName,
  loadDesignSkills,
} from './design-skills/index.js';
export {
  PROVIDER_KEY_HELP_URL,
  remapProviderError,
  rewriteUpstreamMessage,
} from './errors.js';
export { FRAME_FILES, type FrameName, loadFrameTemplates } from './frames/index.js';
export {
  formatUntrustedContext,
  sliceRawToXmlEscapedEquivBytes,
} from './lib/context-format.js';
export type { CoreLogger } from './logger.js';
export {
  type FormatMemoryContextOptions,
  formatMemoryContext,
  formatMemoryForDebug,
  serializeMessagesForMemory,
  type UpdateMemoryResult,
  type UpdateUserMemoryInput,
  type UpdateWorkspaceMemoryInput,
  USER_MEMORY_INJECT_MAX_EQUIV_BYTES,
  USER_MEMORY_SYSTEM_PROMPT,
  updateUserMemory,
  updateWorkspaceMemory,
  WORKSPACE_MEMORY_INJECT_MAX_EQUIV_BYTES,
  WORKSPACE_MEMORY_SYSTEM_PROMPT,
} from './memory.js';
export { type ModelCost, resolveModelCost, ZERO_MODEL_COST } from './model-cost.js';
export type { ResourceManifestResult } from './resource-manifest.js';
export { collectResourceManifest, formatResourceManifestForPrompt } from './resource-manifest.js';
export {
  assertFinalizationGate,
  cloneResourceState,
  recordDone,
  recordLoadedResource,
  recordMutation,
  recordScaffold,
} from './resource-state.js';
export {
  buildRunProtocolPreflight,
  formatRunProtocolPreflightAnswers,
  type RunProtocolPreflightInput,
  type RunProtocolPreflightResult,
  type RunProtocolState,
  type RunProtocolWorkspaceState,
} from './run-protocol.js';
export {
  EQUIV_BYTES_PER_TOKEN,
  estimateEquivBytes,
  estimateMessageTokens,
  estimateTextTokens,
  estimateValueEquivBytes,
  formatLineTruncationFooter,
  IMAGE_EQUIV_BYTES,
  IMAGE_TOKENS,
  type OmittedMarkdownHeading,
  scanMarkdownHeadings,
  sliceCodePointsSafe,
  sliceToEquivBytes,
  type TruncatedByLinesResult,
  truncateTextByLines,
  truncateTextWithFooter,
} from './token-estimate.js';
export {
  type AskAnswer,
  type AskBridge,
  type AskInput,
  type AskQuestion,
  type AskResult,
  makeAskTool,
  validateAskInput,
} from './tools/ask.js';
export {
  CLAUDE_MEM_RECALL_GUIDANCE,
  type ClaudeMemRecallToolParams,
  type MakeClaudeMemRecallToolOptions,
  makeClaudeMemRecallTool,
} from './tools/claude-mem-recall.js';
export {
  type DoneDetails,
  type DoneError,
  type DoneRuntimeResult,
  type DoneRuntimeVerifier,
  LAYOUT_WARNING_SOURCE,
  makeDoneTool,
} from './tools/done.js';
export {
  EXPLORE_CONTEXT_MAX_OUTPUT_CHARS,
  EXPLORE_CONTEXT_MAX_TURNS_BY_SCOPE,
  type ExploreContextDetails,
  type ExploreContextOutputFormat,
  type ExploreContextScope,
  type ExploreContextUsage,
  type MakeExploreContextToolOptions,
  makeExploreContextTool,
} from './tools/explore-context.js';
export {
  type GenerateImageAssetDetails,
  type GenerateImageAssetFn,
  type GenerateImageAssetRequest,
  type GenerateImageAssetResult,
  makeGenerateImageAssetTool,
} from './tools/generate-image-asset.js';
export {
  type InspectWorkspaceFileInput,
  type InspectWorkspaceFn,
  inspectWorkspaceFiles,
  MAX_ARTIFACT_MAP_SUMMARY_EQUIV_BYTES,
  makeInspectWorkspaceTool,
  summarizeWorkspaceInspection,
  type WorkspaceArtifactMap,
  type WorkspaceFileOutline,
  type WorkspaceInspection,
  type WorkspaceSymbolEntry,
} from './tools/inspect-workspace.js';
export {
  type LayoutIssue,
  MAX_LAYOUT_ISSUES,
  MAX_PREVIEW_DIAGNOSTICS_EQUIV_BYTES,
  type MotionStageReport,
  makePreviewTool,
  type PreviewInput,
  type PreviewResult,
  type PreviewStep,
  type RunPreviewFn,
  type RunPreviewOptions,
  trimPreviewResult,
  validatePreviewInput,
} from './tools/preview.js';
export {
  makeScaffoldTool,
  type ScaffoldCopySuccessDetails,
  type ScaffoldDetails,
} from './tools/scaffold.js';
export { makeSetTitleTool, normalizeTitle, type SetTitleDetails } from './tools/set-title.js';
export { makeSetTodosTool, type SetTodosDetails } from './tools/set-todos.js';
export { makeSkillTool, type SkillDetails } from './tools/skill.js';
export {
  type MakeTextEditorToolOptions,
  makeTextEditorTool,
  type TextEditorDetails,
  type TextEditorFsCallbacks,
  type TextEditorImageViewResult,
  type TextEditorVirtualPageResult,
} from './tools/text-editor.js';
export {
  aggregateTweaks,
  makeTweaksTool,
  parseTweakBlocks,
  type TweakBlock,
  type TweakEntry,
  type TweakFileInput,
  type TweaksDetails,
} from './tools/tweaks.js';
export {
  type JudgeVisualParityFn,
  makeVerifyUiKitVisualParityTool,
  type RenderUiKitFn,
  STANDARD_VISUAL_PARITY_CHECKS,
  type VisualParityCheck,
  type VisualParityGap,
  type VisualParityImageRef,
  type VisualParityReport,
  type VisualParityStatus,
  visualParityStatusFromChecks,
} from './tools/verify-ui-kit-visual-parity.js';
export type { PromptComposeOptions };

export interface AttachmentContext {
  name: string;
  path: string;
  excerpt?: string | undefined;
  note?: string | undefined;
  mediaType?: string | undefined;
  imageDataUrl?: string | undefined;
  /** True only when `path` resolved to a readable text file inside the current workspace sandbox. */
  workspaceReadable?: boolean | undefined;
  /** Host-verified mount identifier pointing to a per-run read-only virtual reference page. */
  mountId?: string | undefined;
}

export interface ReferenceUrlContext {
  url: string;
  title?: string | undefined;
  description?: string | undefined;
  excerpt?: string | undefined;
  /** Host-verified mount identifier pointing to a per-run read-only virtual reference page. */
  mountId?: string | undefined;
}

export interface ProjectContext {
  agentsMd?: string | undefined;
  designMd?: string | undefined;
  invalidDesignMd?:
    | {
        errors: string[];
        raw: string;
      }
    | undefined;
  settingsJson?: string | undefined;
}

export interface GenerateInput {
  prompt: string;
  history: ChatMessage[];
  model: ModelRef;
  apiKey: string;
  /**
   * Optional async getter invoked once per agent turn so OAuth tokens can be
   * refreshed over a long tool-using run. Returns the current bearer token.
   * When omitted, the agent reuses the static `apiKey` captured at request
   * start — fine for providers with long-lived API keys.
   */
  getApiKey?: (() => Promise<string>) | undefined;
  baseUrl?: string | undefined;
  /** v3 wire — when set, pi-ai synthesizes a model for the wire protocol so
   * custom endpoints route correctly even if the provider id is unknown. */
  wire?: WireApi | undefined;
  /** v3 extra HTTP headers merged into the outbound request (gateway auth). */
  httpHeaders?: Record<string, string> | undefined;
  allowKeyless?: boolean | undefined;
  /**
   * Per-call reasoning level override. Typically sourced from
   * `ProviderEntry.reasoningLevel`. When absent, core computes a default
   * via `reasoningForModel`.
   */
  reasoningLevel?: ReasoningLevel | undefined;
  /**
   * Whitelist remap of thinking levels to the provider's wire vocabulary
   * (`ProviderEntry.thinkingLevelMap`). When present, unlisted levels are
   * treated as unsupported and `reasoning` is forced on.
   */
  thinkingLevelMap?: ThinkingLevelMap | undefined;
  /**
   * Context window, in tokens, configured for the provider
   * (`ProviderEntry.contextWindow`). When absent, core resolves it from pi-ai's
   * catalog via `resolveContextWindow`.
   */
  contextWindow?: number | undefined;
  attachments?: AttachmentContext[] | undefined;
  referenceUrl?: ReferenceUrlContext | null | undefined;
  /** Pre-formatted memory context sections loaded by the host before generation. */
  memoryContext?: string[] | undefined;
  /** Host-computed design-session context sections for this turn. */
  sessionContext?: string[] | undefined;
  /** Optional host-computed workspace file/tweak delta since last completed run (budget-degradable). */
  workspaceChangesContext?: string | undefined;
  /** Optional host-verified resolver turning a reference `mountId` into a read-only virtual path. */
  resolveVirtualRefPath?: ((mountId: string) => string | null) | undefined;
  /** Optional host-injected workspace inspector for bounded design-oriented inventory. */
  inspectWorkspace?: import('./tools/inspect-workspace.js').InspectWorkspaceFn | undefined;
  /** Absolute path to the current design's workspace on disk. When set, tools
   * that need to write files (e.g. `scaffold`) use this as the sandbox root. */
  workspaceRoot?: string | undefined;
  /** Optional host callback for workspace roots that can change mid-run, for
   * example when `set_title` renames an auto-managed workspace folder. */
  getWorkspaceRoot?: (() => string | null | undefined) | undefined;
  /** Stable workspace context loaded by the host before generation. */
  projectContext?: ProjectContext | undefined;
  /** User-visible design title at the start of this run. */
  currentDesignName?: string | undefined;
  /** Resource state reconstructed from previous tool-call rows for this design. */
  initialResourceState?: ResourceStateV1 | undefined;
  /**
   * Absolute path to the user-visible templates tree (typically
   * `<userData>/templates`). The agent reads scaffolds, skills, brand
   * references, frames, and design-skill starters from this directory.
   * When omitted, the scaffold / skill tools degrade to "not configured"
   * errors and builtin skill loading is skipped.
   */
  templatesRoot?: string | undefined;
  /** Optional host callback invoked after scaffold writes a file into the workspace. */
  onScaffolded?:
    | ((details: import('./tools/scaffold.js').ScaffoldCopySuccessDetails) => Promise<void> | void)
    | undefined;
  /** Override the system prompt entirely. When set, `mode` is ignored. */
  systemPrompt?: string | undefined;
  /**
   * Generation mode for this call. Only `'create'` is supported here.
   * Use `applyComment()` for `'revise'`; `'tweak'` has no public entry point yet.
   */
  mode?: Extract<PromptComposeOptions['mode'], 'create'> | undefined;
  signal?: AbortSignal | undefined;
  /**
   * Per-HTTP-request timeout forwarded to pi-ai's `timeoutMs`. Without it the
   * OpenAI / Anthropic SDKs cut every request at their 10-minute default,
   * regardless of the run-level generation timeout.
   */
  requestTimeoutMs?: number | undefined;
  onRetry?: ((info: RetryReason) => void) | undefined;
  logger?: CoreLogger | undefined;
  /**
   * Optional workspace-glob reader. When provided, the agent wires up the
   * `tweaks` tool so the model can aggregate EDITMODE blocks across multiple
   * files. Main-process implementations pass a real glob-backed reader; unit
   * tests can stub with an in-memory map. When omitted, the `tweaks` tool
   * simply is not registered.
   */
  readWorkspaceFiles?:
    | ((patterns?: string[]) => Promise<Array<{ file: string; contents: string }>>)
    | undefined;
  /**
   * Optional host-injected preview executor. When provided, the agent gets
   * a `preview` tool it can call before `done` to render the artifact and
   * read back console / asset errors + a DOM outline (or screenshot on
   * vision-capable models).
   */
  runPreview?: import('./tools/preview.js').RunPreviewFn | undefined;
  /**
   * Optional async bridge for the `ask` tool. When provided, the agent gains
   * an `ask` tool that pauses the turn, renders the questionnaire to the
   * user, and resumes with the collected answers.
   */
  askBridge?: import('./tools/ask.js').AskBridge | undefined;
}

export interface ApplyCommentInput {
  artifactSource: string;
  comment: string;
  selection: SelectedElement;
  model: ModelRef;
  apiKey: string;
  /** Absolute path to the design's workspace root. The agent edits
   *  `<workspaceRoot>/App.jsx` through `str_replace_based_edit_tool`. */
  workspaceRoot: string;
  /** @see GenerateInput.templatesRoot */
  templatesRoot?: string | undefined;
  baseUrl?: string | undefined;
  wire?: WireApi | undefined;
  httpHeaders?: Record<string, string> | undefined;
  allowKeyless?: boolean | undefined;
  /** @see GenerateInput.reasoningLevel */
  reasoningLevel?: ReasoningLevel | undefined;
  /** @see GenerateInput.thinkingLevelMap */
  thinkingLevelMap?: ThinkingLevelMap | undefined;
  attachments?: AttachmentContext[] | undefined;
  referenceUrl?: ReferenceUrlContext | null | undefined;
  signal?: AbortSignal | undefined;
  onRetry?: ((info: RetryReason) => void) | undefined;
  logger?: CoreLogger | undefined;
}

export interface GenerateOutput {
  message: string;
  artifacts: Artifact[];
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number | undefined;
  cacheWriteTokens?: number | undefined;
  costUsd: number;
  /** Resource state after this agent run, maintained by the harness. */
  resourceState?: ResourceStateV1 | undefined;
  /**
   * Non-fatal issues surfaced during this generate call (e.g. builtin skill
   * loader failed). Callers MUST forward these to the UI — this is the
   * "no silent failure" escape hatch for best-effort substeps.
   */
  warnings?: string[];
}

export interface BuildApplyCommentPromptInput {
  comment: string;
  selection: SelectedElement;
}

export function buildApplyCommentUserPrompt(input: BuildApplyCommentPromptInput): string {
  const selectedElementContext = formatUntrustedContext(
    'selected_element',
    'The following DOM metadata and HTML snippet identify the selected element for the requested edit.',
    [
      `Selected element tag: <${input.selection.tag}>`,
      `Selected element selector: ${input.selection.selector}`,
      `Selected element snippet:\n${input.selection.outerHTML || '(empty)'}`,
    ].join('\n'),
  );
  const parts = [
    'Revise the design source that is already in the workspace at `App.jsx`.',
    'Keep the overall structure, copy, and layout intact unless the user request requires a broader change.',
    'Prioritize the selected element first and avoid unrelated edits.',
    `User request: ${input.comment.trim()}`,
    selectedElementContext,
  ];
  parts.push(
    'Edit the file with `str_replace_based_edit_tool` using `command: "view"` and `command: "str_replace"` — do NOT paste HTML in chat. When done, call the `done` tool. Keep the reply short; no narration beyond the required ≤15-word tool-call intros.',
  );
  return parts.join('\n\n');
}

export { composeSystemPrompt } from './prompts/index.js';

function _extractStatus(err: unknown): number | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const candidates = [
    (err as { status?: unknown }).status,
    (err as { statusCode?: unknown }).statusCode,
    (err as { response?: { status?: unknown } }).response?.status,
  ];
  for (const c of candidates) {
    if (typeof c === 'number' && Number.isFinite(c)) return c;
  }
  return undefined;
}

/** Detect upstream-error messages that indicate a reasoning-knob mismatch.
 *  Phrases vary across upstreams (OpenRouter, Anthropic, OpenAI, Vertex, etc.),
 *  so use broad patterns over a long alternation rather than chasing exact
 *  strings — false positives only cost one extra request, false negatives
 *  surface to the user as an opaque 400. */
const REASONING_REQUIRED_PATTERNS = [
  /reasoning is mandatory/i,
  /reasoning is required/i,
  /requires reasoning/i,
  /thinking is mandatory/i,
  /thinking is required/i,
  /must (?:enable|provide|include) (?:reasoning|thinking)/i,
];
const REASONING_UNSUPPORTED_PATTERNS = [
  /does(?:n't| not) support (?:reasoning|thinking)/i,
  /(?:reasoning|thinking)(?: is)? not supported/i,
  /(?:reasoning|thinking)(?: is)? unsupported/i,
  /unknown (?:parameter|field).*reasoning/i,
  /unexpected (?:parameter|field).*reasoning/i,
  /(?:reasoning|thinking).*not allowed/i,
];

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  return '';
}

function _reasoningMismatch(
  err: unknown,
  sentReasoning: ReasoningLevel | undefined,
): 'add' | 'drop' | null {
  // Don't gate on extractStatus(err) === 400: pi-ai (and several upstream
  // SDKs) surface the HTTP code as a leading "400 ..." substring in the
  // message rather than as an `err.status` property. The reasoning patterns
  // below are specific enough that a false positive is highly unlikely; the
  // cost of one is a single extra request, while a false negative bubbles up
  // as an opaque PROVIDER_ERROR the user has no path to recover from.
  const msg = errorMessage(err);
  if (sentReasoning === undefined && REASONING_REQUIRED_PATTERNS.some((p) => p.test(msg))) {
    return 'add';
  }
  if (sentReasoning !== undefined && REASONING_UNSUPPORTED_PATTERNS.some((p) => p.test(msg))) {
    return 'drop';
  }
  return null;
}

/**
 * Output-token budget for every generation. Tripled from pi-ai's default
 * (~1/3 of context window, ~10k for Opus 4) to give Claude room for both
 * extended-thinking traces and a full design source artifact.
 */
const _MAX_OUTPUT_TOKENS = 32000;

/** Match Anthropic's Claude 4.x family, which supports extended thinking. */
const CLAUDE_4_MODEL_RE = /claude-(?:opus|sonnet)-4/i;
/** OpenAI reasoning families (o-series and gpt-5/6). Anchored to the start of
 *  the modelId so a tenant prefix or pass-through path can't sneak through. */
const OPENAI_REASONING_MODEL_RE = /^(?:o1|o3|o4|gpt-[56])(?:[-.].*)?$/i;
/** OpenRouter reasoning-mandatory model ids. These endpoints reject requests
 *  that do not declare a reasoning level (HTTP 400), so we MUST send one.
 *  Patterns are anchored to the org-prefix slugs OpenRouter uses; the explicit
 *  `:thinking` suffix covers Anthropic's thinking variants exposed via OR. */
const OPENROUTER_REASONING_MODEL_RE = new RegExp(
  [
    ':thinking$',
    '^anthropic/claude-(?:opus|sonnet)-4',
    '^openai/(?:o1|o3|o4|gpt-[56])(?:[-.].*)?$',
    '^minimax/minimax-m\\d',
    '^deepseek/deepseek-r\\d',
    '^qwen/qwq',
  ].join('|'),
  'i',
);

export function reasoningForModel(
  model: ModelRef,
  baseUrl?: string | undefined,
): ReasoningLevel | undefined {
  const requiredDefault = requiredReasoningDefault(model.modelId);
  if (requiredDefault !== undefined) return requiredDefault;
  // Proxy detection: when the provider id is 'anthropic' but baseUrl points
  // somewhere other than api.anthropic.com, we're talking to a Claude Code-
  // style proxy. Those commonly gate reasoning by plan and consumer-tier
  // accepts only 'medium'. Cap defaults at 'medium' so requests don't 400
  // out of the gate; users on higher-tier proxies override via Settings →
  // Reasoning depth.
  const looksLikeAnthropicProxy =
    model.provider === 'anthropic' &&
    baseUrl !== undefined &&
    baseUrl.length > 0 &&
    !/(^|\/\/)api\.anthropic\.com($|[/:])/i.test(baseUrl);

  switch (model.provider) {
    case 'anthropic':
      if (!CLAUDE_4_MODEL_RE.test(model.modelId)) return undefined;
      return looksLikeAnthropicProxy ? 'medium' : 'high';
    case 'openai':
      return OPENAI_REASONING_MODEL_RE.test(model.modelId) ? 'high' : undefined;
    case 'openrouter':
      // OpenRouter rejects reasoning-mandatory endpoints with 400 when no
      // reasoning level is declared. Use 'medium' (not 'high') as the default
      // — pi-ai may translate the knob differently across upstreams, and
      // 'medium' is a safer landing zone for unknown reasoning back-ends.
      // Respect explicit non-reasoning baseUrl overrides so defaults stay aligned
      // with what the target openai-chat endpoint can actually transmit.
      if (baseUrl !== undefined && !inferReasoning('openai-chat', model.modelId, baseUrl)) {
        return undefined;
      }
      return OPENROUTER_REASONING_MODEL_RE.test(model.modelId) ? 'medium' : undefined;
    case 'claude-code-imported':
      // Claude Code proxy endpoints gate reasoning tiers by plan — the
      // consumer-tier endpoint only accepts "medium". Sending "high" (or
      // letting pi-agent-core default up) yields a 400.
      return CLAUDE_4_MODEL_RE.test(model.modelId) ? 'medium' : undefined;
    default:
      return undefined;
  }
}

export async function applyComment(
  input: ApplyCommentInput,
  deps: GenerateViaAgentDeps = {},
): Promise<GenerateOutput> {
  const log = input.logger ?? NOOP_LOGGER;
  const ctx = {
    provider: input.model.provider,
    modelId: input.model.modelId,
  } as const;

  if (!input.comment.trim()) {
    throw new CodesignError('Comment cannot be empty', ERROR_CODES.INPUT_EMPTY_COMMENT);
  }
  if (!input.artifactSource.trim()) {
    throw new CodesignError('Existing design source cannot be empty', ERROR_CODES.INPUT_EMPTY_HTML);
  }

  log.info('[apply_comment] step=build_request', ctx);
  const buildStart = Date.now();
  const systemPrompt = composeSystemPrompt({ mode: 'revise' });
  const userPrompt = buildApplyCommentUserPrompt({
    comment: input.comment,
    selection: input.selection,
  });
  log.info('[apply_comment] step=build_request.ok', {
    ...ctx,
    ms: Date.now() - buildStart,
  });

  const agentInput: GenerateInput = {
    prompt: userPrompt,
    systemPrompt,
    history: [],
    model: input.model,
    apiKey: input.apiKey,
    workspaceRoot: input.workspaceRoot,
    ...(input.baseUrl !== undefined ? { baseUrl: input.baseUrl } : {}),
    ...(input.wire !== undefined ? { wire: input.wire } : {}),
    ...(input.httpHeaders !== undefined ? { httpHeaders: input.httpHeaders } : {}),
    ...(input.allowKeyless !== undefined ? { allowKeyless: input.allowKeyless } : {}),
    ...(input.reasoningLevel !== undefined ? { reasoningLevel: input.reasoningLevel } : {}),
    ...(input.thinkingLevelMap !== undefined ? { thinkingLevelMap: input.thinkingLevelMap } : {}),
    ...(input.attachments !== undefined ? { attachments: input.attachments } : {}),
    ...(input.referenceUrl !== undefined ? { referenceUrl: input.referenceUrl } : {}),
    ...(input.templatesRoot !== undefined ? { templatesRoot: input.templatesRoot } : {}),
    ...(input.signal !== undefined ? { signal: input.signal } : {}),
    ...(input.onRetry !== undefined ? { onRetry: input.onRetry } : {}),
    ...(input.logger !== undefined ? { logger: input.logger } : {}),
  };
  return runAgent(agentInput, deps);
}

// ---------------------------------------------------------------------------
// Title generation — small synchronous completion used after the first prompt
// to replace "Untitled design" with a 2-5 word summary. Uses the same provider
// the user already configured so no extra key is needed. Failures bubble as
// CodesignError so the caller can choose a simple truncation recovery.
// ---------------------------------------------------------------------------

export interface GenerateTitleInput {
  prompt: string;
  model: ModelRef;
  apiKey: string;
  baseUrl?: string | undefined;
  wire?: WireApi | undefined;
  httpHeaders?: Record<string, string> | undefined;
  allowKeyless?: boolean | undefined;
  /** @see GenerateInput.reasoningLevel */
  reasoningLevel?: ReasoningLevel | undefined;
  /** @see GenerateInput.thinkingLevelMap */
  thinkingLevelMap?: ThinkingLevelMap | undefined;
  signal?: AbortSignal | undefined;
  logger?: CoreLogger | undefined;
}

const TITLE_SYSTEM_PROMPT = [
  'You write short titles for UI design projects.',
  'Output ONLY the title — 2 to 5 words, no quotes, no trailing punctuation, no emoji.',
  'Match the language the user wrote in (Chinese prompt → Chinese title).',
  'Describe WHAT is being designed, not the action verb.',
  'Good: "金融科技演讲稿", "Calm Spaces 冥想 App", "移动端引导流程".',
  'Bad: "A presentation for a fintech startup", "Design a slide deck for...".',
].join('\n');

function sanitizeTitle(raw: string): string {
  const cleaned = raw
    .replace(/```[a-zA-Z0-9]*\n?|```/g, '')
    .replace(/^[\s'"“”‘’`*#\-•]+|[\s'"“”‘’`*#\-•。、，,.!?！？:：;；]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length === 0) return '';
  // Guard against models that ignore the length hint and emit a paragraph.
  if (cleaned.length > 40) return `${cleaned.slice(0, 40).trimEnd()}…`;
  return cleaned;
}

const TITLE_INITIAL_MAX_TOKENS = 200;
const TITLE_RETRY_MAX_TOKENS = 1_024;

export async function generateTitle(input: GenerateTitleInput): Promise<string> {
  const log = input.logger ?? NOOP_LOGGER;
  const trimmed = input.prompt.trim();
  if (trimmed.length === 0) {
    throw new CodesignError(
      'generateTitle requires a non-empty prompt',
      ERROR_CODES.INPUT_EMPTY_PROMPT,
    );
  }
  const messages: ChatMessage[] = [
    { role: 'system', content: TITLE_SYSTEM_PROMPT },
    {
      role: 'user',
      content: `Summarize this design prompt as a short title:\n\n${trimmed}`,
    },
  ];
  const started = Date.now();
  log.info('[title] step=send_request', {
    provider: input.model.provider,
    modelId: input.model.modelId,
  });

  let attempts = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalCostUsd = 0;
  let effectiveReasoning: ReasoningLevel | undefined;
  let costKnown: boolean | undefined;

  const accumulateUsage = (usage: Omit<GenerateResult, 'content'>): void => {
    totalInputTokens += usage.inputTokens;
    totalOutputTokens += usage.outputTokens;
    totalCostUsd += usage.costUsd;
    if (usage.effectiveReasoning !== undefined) effectiveReasoning = usage.effectiveReasoning;
    const attemptCostKnown = usage.costKnown ?? false;
    costKnown = costKnown === undefined ? attemptCostKnown : costKnown && attemptCostKnown;
  };

  const requestTitle = (maxTokens: number): Promise<GenerateResult> => {
    attempts += 1;
    return completeWithRetry(
      input.model,
      messages,
      {
        apiKey: input.apiKey,
        ...(input.baseUrl !== undefined ? { baseUrl: input.baseUrl } : {}),
        ...(input.wire !== undefined ? { wire: input.wire } : {}),
        ...(input.httpHeaders !== undefined ? { httpHeaders: input.httpHeaders } : {}),
        ...(input.allowKeyless === true ? { allowKeyless: true } : {}),
        ...(input.reasoningLevel !== undefined ? { reasoning: input.reasoningLevel } : {}),
        ...(input.thinkingLevelMap !== undefined
          ? { thinkingLevelMap: input.thinkingLevelMap }
          : {}),
        ...(input.signal !== undefined ? { signal: input.signal } : {}),
        maxTokens,
        auxiliary: true,
      },
      {
        logger: log,
        provider: input.model.provider,
        ...(input.wire !== undefined ? { wire: input.wire } : {}),
      },
    );
  };

  try {
    let result: GenerateResult;
    try {
      result = await requestTitle(TITLE_INITIAL_MAX_TOKENS);
    } catch (err) {
      if (!(err instanceof CompletionLengthError)) throw err;
      accumulateUsage(err.usage);
      // Codex Responses ignores max_output_tokens, so a larger local cap cannot help.
      if (input.wire === 'openai-codex-responses' || err.usage.api === 'openai-codex-responses') {
        throw err;
      }
      log.info('[title] step=send_request.retry-length', {
        attempts,
        maxTokens: TITLE_RETRY_MAX_TOKENS,
        effectiveReasoning: effectiveReasoning ?? 'unknown',
      });
      try {
        result = await requestTitle(TITLE_RETRY_MAX_TOKENS);
      } catch (retryErr) {
        if (retryErr instanceof CompletionLengthError) accumulateUsage(retryErr.usage);
        throw retryErr;
      }
    }
    accumulateUsage(result);
    const title = sanitizeTitle(result.content);
    if (title.length === 0) {
      throw new CodesignError('Model returned empty title', ERROR_CODES.PROVIDER_ERROR);
    }
    log.info('[title] step=send_request.ok', {
      ms: Date.now() - started,
      attempts,
      inputTokens: totalInputTokens,
      outputTokens: totalOutputTokens,
      costUsd: totalCostUsd,
      costKnown: costKnown ?? false,
      effectiveReasoning: effectiveReasoning ?? 'unknown',
    });
    return title;
  } catch (err) {
    log.error('[title] step=send_request.fail', {
      ms: Date.now() - started,
      attempts,
      errorClass: err instanceof Error ? err.constructor.name : typeof err,
      inputTokens: totalInputTokens,
      outputTokens: totalOutputTokens,
      costUsd: totalCostUsd,
      costKnown: costKnown ?? false,
      effectiveReasoning: effectiveReasoning ?? 'unknown',
    });
    throw remapProviderError(err, input.model.provider, input.wire);
  }
}

export { makeWebResearchTools, WEB_RESEARCH_GUIDANCE } from './tools/web-research.js';
