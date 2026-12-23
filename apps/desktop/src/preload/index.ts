import type {
  ActiveRunMessageInputV1,
  ActiveRunMessageV1,
  AnalyzeCodebaseResult,
  AskCancelledV1,
  CancelGenerationPayloadV1,
  ChatAppendInput,
  ChatMessage,
  ChatMessageRow,
  ClaudeCodeUserType,
  CommentApplyResultV1,
  CommentContentExpectations,
  CommentCreateInput,
  CommentRow,
  CommentStatus,
  Design,
  DesignSnapshot,
  ExternalConfigsDetection,
  GeneratePayloadV1,
  ImportDirectoryResult,
  LibraryDesignSystem,
  LibraryDesignSystemDetail,
  ListEventsInput,
  ListEventsResult,
  LocalInputFile,
  ModelRef,
  OnboardingState,
  PreviewMode,
  ProviderFailureContext,
  ProviderModelDiscoveryMode,
  ReasoningLevel,
  ReportEventInput,
  ReportEventResult,
  ResourceStateV1,
  SaveWebSearchSettingsInput,
  SaveWebSearchSettingsResult,
  SelectedElement,
  SnapshotCreateInput,
  SourceEditApplyBatchRequestV1,
  SourceEditApplyRequestV1,
  SourceEditApplyResultV1,
  SourceEditHistoryRequestV1,
  SourceEditInspectRequestV1,
  SourceEditInspectResultV1,
  SupportedOnboardingProvider,
  ThinkingLevelMap,
  WebSearchSettingsState,
  WebSearchTestResult,
  WireApi,
} from '@open-codesign/shared';
import { contextBridge, ipcRenderer } from 'electron';
import type { CodexModelOptions } from '../main/codex-models';
import type { CodexOAuthStatus } from '../main/codex-oauth-ipc';
import type {
  ConnectionTestError,
  ConnectionTestResult,
  ModelsListResponse,
  TestEndpointResponse,
} from '../main/connection-ipc';
import type { ImageGenerationSettingsView } from '../main/image-generation-settings';
import type { ImageGenerationTestResult } from '../main/image-generation-test';

export type {
  ClaudeCodeUserType,
  CodexOAuthStatus,
  ConnectionTestError,
  ConnectionTestResult,
  ExternalConfigsDetection,
  ImageGenerationSettingsView,
  ImageGenerationTestResult,
  ModelsListResponse,
  PreviewMode,
  TestEndpointResponse,
};

export interface ValidateKeyResult {
  ok: true;
  modelCount: number;
}
export interface ValidateKeyError {
  ok: false;
  code: '401' | '402' | '429' | 'network' | 'parse';
  message: string;
}

export type ExportFormat = 'html' | 'pdf' | 'png' | 'pptx' | 'zip' | 'markdown';
export type WorkspaceFileKind =
  | 'html'
  | 'jsx'
  | 'tsx'
  | 'css'
  | 'js'
  | 'markdown'
  | 'text'
  | 'image'
  | 'video'
  | 'audio'
  | 'pdf'
  | 'document'
  | 'design-system'
  | 'asset';
export interface WorkspaceFileEntry {
  path: string;
  kind: WorkspaceFileKind;
  size: number;
  updatedAt: string;
}
export interface WorkspaceDirectoryEntry {
  path: string;
  name: string;
  type: 'file' | 'directory';
  kind?: WorkspaceFileKind;
  size?: number;
  updatedAt?: string;
}
export interface WorkspaceFileReadResult extends WorkspaceFileEntry {
  content: string;
}
export type WorkspaceDocumentPreviewFormat =
  | 'doc'
  | 'docx'
  | 'ppt'
  | 'pptx'
  | 'rtf'
  | 'xls'
  | 'xlsx'
  | 'unknown';
export interface WorkspaceDocumentPreviewStat {
  label: string;
  value: string;
}
export interface WorkspaceDocumentPreviewSection {
  title: string;
  lines: string[];
}
export interface WorkspaceDocumentPreviewResult {
  schemaVersion: 1;
  path: string;
  fileName: string;
  format: WorkspaceDocumentPreviewFormat;
  title: string;
  size: number;
  updatedAt: string;
  stats: WorkspaceDocumentPreviewStat[];
  sections: WorkspaceDocumentPreviewSection[];
  thumbnailDataUrl?: string;
}
export interface WorkspaceDocumentThumbnailResult {
  schemaVersion: 1;
  path: string;
  thumbnailDataUrl: string | null;
}

export interface PreviewDetectCandidate {
  url: string;
  source: string;
  status: 'matched' | 'native-runtime-required' | 'not-preview' | 'unreachable';
  httpStatus?: number;
  contentType?: string;
  title?: string;
  error?: string;
}

export interface PreviewDetectResult {
  schemaVersion: 1;
  found: boolean;
  url: string | null;
  candidates: PreviewDetectCandidate[];
  message: string;
}

export type WorkspaceImportSource = 'composer' | 'workspace' | 'canvas' | 'clipboard';
export type WorkspaceImportKind = 'reference' | 'asset';
export interface WorkspaceImportFileInput {
  path: string;
  name?: string;
  size?: number;
}
export interface WorkspaceImportBlobInput {
  name?: string;
  mediaType: string;
  dataBase64: string;
}
export interface WorkspaceImportResult {
  path: string;
  absolutePath: string;
  name: string;
  size: number;
  mediaType: string;
  kind: WorkspaceImportKind;
  source: WorkspaceImportSource;
}

export interface RenameDesignOptions {
  renameWorkspace?: boolean;
}

export interface ExportInvokeResponse {
  sourcesPath?: string;
  researchWarnings?: string[];
  exportWarnings?: string[];
  status: 'saved' | 'cancelled';
  path?: string;
  bytes?: number;
}
export interface ExportInvokePayload {
  format: ExportFormat;
  renderMode?: 'image' | 'native';
  artifactSource: string;
  defaultFilename?: string;
  designId?: string;
  designName?: string;
  workspacePath?: string;
  sourcePath?: string;
}

export interface ProviderRow {
  provider: string;
  maskedKey: string;
  baseUrl: string | null;
  isActive: boolean;
  label: string;
  /** Stored entry name — differs from `label` for codex-imported rows
   *  where `label` is the localized alias "Codex (imported)". */
  name: string;
  builtin: boolean;
  wire: WireApi;
  defaultModel: string;
  hasKey: boolean;
  requiresApiKey?: boolean;
  reasoningLevel?: ReasoningLevel;
  /** Whitelist remap of thinking levels to the endpoint's wire vocabulary. */
  thinkingLevelMap?: ThinkingLevelMap;
  /** Configured context window in tokens; absent when the model catalog decides. */
  contextWindow?: number;
  /** Per-provider opt-in to skip TLS verification on outbound HTTPS.
   *  Built-in providers force-ignore this flag at runtime; only surfaced
   *  for custom/imported providers. See #229. */
  tlsRejectUnauthorized?: boolean;
  modelDiscoveryMode: ProviderModelDiscoveryMode;
  modelsHint?: string[];
  error?: 'decryption_failed' | string;
}

// `ClaudeCodeUserType` and `ExternalConfigsDetection` now live in
// `packages/shared/src/detection.ts` so main and preload stay in lockstep —
// see that file for the drift-risk background. The inline definitions that
// used to live here are gone; re-exports above keep downstream imports
// from breaking.

export interface AppPaths {
  config: string;
  configFolder: string;
  logs: string;
  logsFolder: string;
  data: string;
}

export type StorageKind = 'config' | 'logs' | 'data';

export type UpdateChannel = 'stable' | 'beta';

export interface GenerateArtifact {
  id: string;
  type: string;
  title: string;
  content: string;
  designParams: unknown[];
  sourceFormat?: 'jsx' | 'html' | 'svg' | 'markdown';
  renderRuntime?: 'react' | 'static-html' | 'svg' | 'none';
  entryPath?: string;
  createdAt: string;
}

export interface GenerateResponse {
  snapshotId?: string;
  chatPersisted?: boolean;
  message: string;
  artifacts: GenerateArtifact[];
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  costUsd: number;
  resourceState?: ResourceStateV1;
}

export interface Preferences {
  updateChannel: UpdateChannel;
  generationTimeoutSec: number;
  checkForUpdatesOnStartup: boolean;
  dismissedUpdateVersion: string;
  diagnosticsLastReadTs: number;
  memoryEnabled: boolean;
  workspaceMemoryAutoUpdate: boolean;
  userMemoryAutoUpdate: boolean;
  proxyUrl: string;
  systemNotifications: boolean;
}

export interface MemoryFileRead {
  content: string;
  path: string;
  hash: string;
  mtimeMs: number;
  updatedAt: string;
  source: 'primary' | 'legacy' | 'user';
}

export interface UserMemoryConsolidationResult {
  updated: boolean;
  candidateCount: number;
}

/**
 * Streaming events emitted by the live agent runtime. Kept deliberately loose
 * so the core event shape can evolve without a lockstep preload change —
 * useAgentStream in the renderer tolerates unknown event types by ignoring
 * them.
 */
export interface AgentStreamEvent {
  type:
    | 'turn_start'
    | 'text_delta'
    | 'turn_end'
    | 'tool_call_start'
    | 'tool_call_result'
    | 'fs_updated'
    | 'agent_end'
    | 'active_message'
    | 'run_settled'
    | 'error';
  designId: string;
  /** Trace ID linking this event to the main-process generation log entry.
   *  Matches the generationId from the codesign:v1:generate payload — always
   *  present because the main process supplies it from baseCtx. */
  generationId: string;
  runId?: string;
  seq?: number;
  schemaVersion?: 1;
  outcome?: 'completed' | 'failed' | 'cancelled' | 'interrupted';
  response?: GenerateResponse;
  activeMessage?: ActiveRunMessageV1;
  // turn_start
  turnId?: string;
  // text_delta
  delta?: string;
  // turn_end
  finalText?: string;
  chatPersisted?: boolean;
  /** Cumulative run token/cost usage reported at the end of each turn. */
  usage?: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
    costUsd: number;
  };
  // tool_call_start
  toolName?: string;
  command?: string;
  args?: Record<string, unknown>;
  verbGroup?: string;
  toolCallId?: string;
  // Completed host-side activity may arrive as a single tool_call_start event
  // after the agent run has ended.
  result?: unknown;
  durationMs?: number;
  status?: 'done' | 'error';
  // tool_call_result
  // fs_updated — emitted whenever the agent edit tool mutates a file in the
  // virtual fs. Renderer uses this to re-render the iframe live during
  // generation so the user can watch the design take shape.
  path?: string;
  content?: string;
  // error
  message?: string;
  code?: string;
  providerFailure?: ProviderFailureContext;
}

export interface GenerationStatusResult {
  schemaVersion: 1;
  running: Array<{ designId: string; generationId: string; startedAt: number }>;
}

/**
 * Ask-tool wire shape. Mirrors packages/core/src/tools/ask.ts — duplicated
 * here so the preload does not take a hard dep on `@open-codesign/core`.
 * Keep in lockstep with the TypeBox schema in that file.
 */
export type AskQuestionType = 'text-options' | 'svg-options' | 'slider' | 'file' | 'freeform';
export interface AskTextOptionsQuestion {
  id: string;
  type: 'text-options';
  prompt: string;
  options: string[];
  multi?: boolean;
}
export interface AskSvgOptionsQuestion {
  id: string;
  type: 'svg-options';
  prompt: string;
  options: Array<{ id: string; label: string; svg: string }>;
}
export interface AskSliderQuestion {
  id: string;
  type: 'slider';
  prompt: string;
  min: number;
  max: number;
  step: number;
  default?: number;
  unit?: string;
}
export interface AskFileQuestion {
  id: string;
  type: 'file';
  prompt: string;
  accept?: string[];
  multiple?: boolean;
}
export interface AskFreeformQuestion {
  id: string;
  type: 'freeform';
  prompt: string;
  placeholder?: string;
  multiline?: boolean;
}
export type AskQuestion =
  | AskTextOptionsQuestion
  | AskSvgOptionsQuestion
  | AskSliderQuestion
  | AskFileQuestion
  | AskFreeformQuestion;
export interface AskInput {
  questions: AskQuestion[];
  rationale?: string;
}
export interface AskAnswer {
  questionId: string;
  value: string | number | string[] | null;
}
export interface AskResult {
  status: 'answered' | 'cancelled';
  answers: AskAnswer[];
}
export interface AskRequest {
  runId?: string;
  designId?: string;
  requestId: string;
  sessionId: string;
  input: AskInput;
}

export interface AskHistoryEntry extends AskRequest {
  schemaVersion: 1;
  status: 'pending' | 'answered' | 'cancelled' | 'interrupted';
  createdAt: number;
  updatedAt: number;
  result?: AskResult;
}
export interface AskResolved {
  requestId: string;
  sessionId: string;
  runId?: string;
  designId?: string;
  status: 'answered' | 'cancelled' | 'interrupted';
}
export interface RunRecoveryResult {
  schemaVersion: 1;
  events: AgentStreamEvent[];
}

export interface UsageBudgetTotals {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  costUsd: number;
}

export interface UsageBudgetResult {
  schemaVersion: 1;
  design: UsageBudgetTotals;
  today: UsageBudgetTotals;
  week: UsageBudgetTotals;
}

export interface SourceEditsApi {
  inspect: (input: SourceEditInspectRequestV1) => Promise<SourceEditInspectResultV1>;
  apply: (input: SourceEditApplyRequestV1) => Promise<SourceEditApplyResultV1>;
  applyBatch: (input: SourceEditApplyBatchRequestV1) => Promise<SourceEditApplyResultV1>;
  undo?: (input: SourceEditHistoryRequestV1) => Promise<SourceEditApplyResultV1>;
  redo?: (input: SourceEditHistoryRequestV1) => Promise<SourceEditApplyResultV1>;
}

const api = {
  detectProvider: (key: string) =>
    ipcRenderer.invoke('codesign:detect-provider', key) as Promise<string | null>,
  doneVerify: (artifact: string) =>
    ipcRenderer.invoke('done:verify:v1', { artifact }) as Promise<{
      schemaVersion: 1;
      errors: Array<{ message: string; source?: string; lineno?: number }>;
      warnings: Array<{ message: string; source?: string; lineno?: number }>;
    }>,
  generate: (payload: {
    prompt: string;
    history: ChatMessage[];
    model: ModelRef;
    baseUrl?: string;
    referenceUrl?: string;
    attachments: LocalInputFile[];
    generationId: string;
    designId: string;
    previousSource?: string;
  }) =>
    ipcRenderer.invoke('codesign:v1:generate', {
      schemaVersion: 1,
      ...payload,
    } satisfies GeneratePayloadV1) as Promise<GenerateResponse>,
  cancelGeneration: (generationId: string) =>
    ipcRenderer.invoke('codesign:v1:cancel-generation', {
      schemaVersion: 1,
      generationId,
    } satisfies CancelGenerationPayloadV1),
  recoverRuns: (cursors: Record<string, number> = {}) =>
    ipcRenderer.invoke('codesign:v1:recover-runs', {
      schemaVersion: 1,
      cursors,
    }) as Promise<RunRecoveryResult>,
  usageBudget: (designId: string) =>
    ipcRenderer.invoke('codesign:v1:usage-budget', {
      schemaVersion: 1,
      designId,
    }) as Promise<UsageBudgetResult>,
  generationStatus: () =>
    ipcRenderer.invoke('codesign:v1:generation-status') as Promise<GenerationStatusResult>,
  sendActiveMessage: (payload: ActiveRunMessageInputV1) =>
    ipcRenderer.invoke('codesign:v1:active-message', payload) as Promise<ActiveRunMessageV1>,
  listActiveMessages: (designId: string) =>
    ipcRenderer.invoke('codesign:v1:active-messages', { schemaVersion: 1, designId }) as Promise<
      ActiveRunMessageV1[]
    >,
  generateTitle: (prompt: string) =>
    ipcRenderer.invoke('codesign:v1:generate-title', { prompt }) as Promise<string>,
  applyComment: (payload: {
    designId: string;
    generationId: string;
    artifactSource: string;
    comment: string;
    selection: SelectedElement;
    model?: ModelRef;
    referenceUrl?: string;
    attachments?: LocalInputFile[];
  }) => ipcRenderer.invoke('codesign:apply-comment', payload) as Promise<GenerateResponse>,
  pickInputFiles: () =>
    ipcRenderer.invoke('codesign:pick-input-files') as Promise<LocalInputFile[]>,
  pickDesignSystemDirectory: () =>
    ipcRenderer.invoke('codesign:pick-design-system-directory') as Promise<OnboardingState>,
  clearDesignSystem: () =>
    ipcRenderer.invoke('codesign:clear-design-system') as Promise<OnboardingState>,
  export: (payload: ExportInvokePayload) =>
    ipcRenderer.invoke('codesign:export', payload) as Promise<ExportInvokeResponse>,
  locale: {
    getSystem: () => ipcRenderer.invoke('locale:get-system') as Promise<string>,
    getCurrent: () => ipcRenderer.invoke('locale:get-current') as Promise<string>,
    set: (locale: string) => ipcRenderer.invoke('locale:set', locale) as Promise<string>,
  },
  checkForUpdates: () => ipcRenderer.invoke('codesign:check-for-updates'),
  downloadUpdate: () => ipcRenderer.invoke('codesign:download-update'),
  installUpdate: () => ipcRenderer.invoke('codesign:install-update'),
  onUpdateAvailable: (cb: (info: unknown) => void) => {
    const listener = (_e: unknown, info: unknown) => cb(info);
    ipcRenderer.on('codesign:update-available', listener);
    return () => ipcRenderer.removeListener('codesign:update-available', listener);
  },
  onboarding: {
    getState: () => ipcRenderer.invoke('onboarding:get-state') as Promise<OnboardingState>,
    validateKey: (input: {
      provider: SupportedOnboardingProvider;
      apiKey: string;
      baseUrl?: string;
    }) =>
      ipcRenderer.invoke('onboarding:validate-key', input) as Promise<
        ValidateKeyResult | ValidateKeyError
      >,
    saveKey: (input: {
      provider: SupportedOnboardingProvider;
      apiKey: string;
      modelPrimary: string;
      baseUrl?: string;
    }) => ipcRenderer.invoke('onboarding:save-key', input) as Promise<OnboardingState>,
    skip: () => ipcRenderer.invoke('onboarding:skip') as Promise<OnboardingState>,
  },
  settings: {
    listProviders: () => ipcRenderer.invoke('settings:v1:list-providers') as Promise<ProviderRow[]>,
    addProvider: (input: {
      provider: SupportedOnboardingProvider;
      apiKey: string;
      modelPrimary: string;
      baseUrl?: string;
    }) => ipcRenderer.invoke('settings:v1:add-provider', input) as Promise<ProviderRow[]>,
    deleteProvider: (provider: string) =>
      ipcRenderer.invoke('settings:v1:delete-provider', provider) as Promise<ProviderRow[]>,
    setActiveProvider: (input: { provider: string; modelPrimary: string }) =>
      ipcRenderer.invoke('settings:v1:set-active-provider', input) as Promise<OnboardingState>,
    getPaths: () => ipcRenderer.invoke('settings:v1:get-paths') as Promise<AppPaths>,
    chooseStorageFolder: (kind: StorageKind) =>
      ipcRenderer.invoke('settings:v1:choose-storage-folder', kind) as Promise<AppPaths>,
    openFolder: (path: string) =>
      ipcRenderer.invoke('settings:v1:open-folder', path) as Promise<void>,
    openTemplatesFolder: () =>
      ipcRenderer.invoke('codesign:v1:open-templates-folder') as Promise<void>,
    resetOnboarding: () => ipcRenderer.invoke('settings:v1:reset-onboarding') as Promise<void>,
    toggleDevtools: () => ipcRenderer.invoke('settings:v1:toggle-devtools') as Promise<void>,
    validateKey: (input: {
      provider: SupportedOnboardingProvider;
      apiKey: string;
      baseUrl?: string;
    }) =>
      ipcRenderer.invoke('onboarding:validate-key', input) as Promise<
        ValidateKeyResult | ValidateKeyError
      >,
  },
  config: {
    setProviderAndModels: (input: {
      provider: SupportedOnboardingProvider;
      apiKey: string;
      modelPrimary: string;
      baseUrl?: string;
      setAsActive: boolean;
    }) =>
      ipcRenderer.invoke('config:v1:set-provider-and-models', {
        schemaVersion: 1,
        ...input,
      }) as Promise<OnboardingState>,
    addProvider: (input: {
      id: string;
      name: string;
      wire: WireApi;
      baseUrl: string;
      apiKey: string;
      requiresApiKey?: boolean;
      defaultModel: string;
      httpHeaders?: Record<string, string>;
      queryParams?: Record<string, string>;
      envKey?: string;
      tlsRejectUnauthorized?: boolean;
      modelDiscoveryMode?: ProviderModelDiscoveryMode;
      setAsActive: boolean;
    }) => ipcRenderer.invoke('config:v1:add-provider', input) as Promise<OnboardingState>,
    updateProvider: (input: {
      id: string;
      requiresApiKey?: boolean;
      name?: string;
      baseUrl?: string;
      defaultModel?: string;
      wire?: WireApi;
      httpHeaders?: Record<string, string>;
      queryParams?: Record<string, string>;
      /** `null` explicitly clears the override and falls back to the model
       *  default; a level string sets it; omit to leave untouched. */
      reasoningLevel?: ReasoningLevel | null;
      /** Context window in tokens; `null` clears it so the model catalog
       *  decides; omit to leave untouched. */
      contextWindow?: number | null;
      /** Non-empty string rotates the stored secret; empty string clears it
       *  (keyless providers); omit to leave the existing secret untouched. */
      apiKey?: string;
      /** Per-provider TLS verification opt-out (#229). Omit to leave
       *  untouched; `false`/`true` writes the field through. */
      tlsRejectUnauthorized?: boolean;
      modelDiscoveryMode?: ProviderModelDiscoveryMode;
    }) => ipcRenderer.invoke('config:v1:update-provider', input) as Promise<OnboardingState>,
    removeProvider: (id: string) =>
      ipcRenderer.invoke('config:v1:remove-provider', id) as Promise<OnboardingState>,
    setActiveProviderAndModel: (input: { provider: string; modelPrimary: string }) =>
      ipcRenderer.invoke(
        'config:v1:set-active-provider-and-model',
        input,
      ) as Promise<OnboardingState>,
    testEndpoint: (input: {
      wire: WireApi;
      baseUrl: string;
      apiKey: string;
      requiresApiKey?: boolean;
      httpHeaders?: Record<string, string>;
      allowPrivateNetwork?: boolean;
      tlsRejectUnauthorized?: boolean;
      presetId?: 'litellm';
    }) => ipcRenderer.invoke('config:v1:test-endpoint', input) as Promise<TestEndpointResponse>,
    listEndpointModels: (input: { wire: WireApi; baseUrl: string; apiKey: string }) =>
      ipcRenderer.invoke('config:v1:list-endpoint-models', input) as Promise<
        { ok: true; models: string[] } | { ok: false; error: string }
      >,
    detectExternalConfigs: () =>
      ipcRenderer.invoke('config:v1:detect-external-configs') as Promise<ExternalConfigsDetection>,
    importCodexConfig: () =>
      ipcRenderer.invoke('config:v1:import-codex-config') as Promise<OnboardingState>,
    importClaudeCodeConfig: () =>
      ipcRenderer.invoke('config:v1:import-claude-code-config') as Promise<OnboardingState>,
    importGeminiConfig: () =>
      ipcRenderer.invoke('config:v1:import-gemini-config') as Promise<OnboardingState>,
    importOpencodeConfig: () =>
      ipcRenderer.invoke('config:v1:import-opencode-config') as Promise<OnboardingState>,
  },
  preferences: {
    get: () => ipcRenderer.invoke('preferences:v1:get') as Promise<Preferences>,
    update: (patch: Partial<Preferences>) =>
      ipcRenderer.invoke('preferences:v1:update', patch) as Promise<Preferences>,
  },
  webSearch: {
    get: () => ipcRenderer.invoke('settings:v1:get-web-search') as Promise<WebSearchSettingsState>,
    save: (input: SaveWebSearchSettingsInput) =>
      ipcRenderer.invoke(
        'settings:v1:save-web-search',
        input,
      ) as Promise<SaveWebSearchSettingsResult>,
    test: () => ipcRenderer.invoke('settings:v1:test-web-search') as Promise<WebSearchTestResult>,
  },
  memory: {
    getUser: () => ipcRenderer.invoke('memory:v1:get-user') as Promise<MemoryFileRead | null>,
    updateUser: (content: string) =>
      ipcRenderer.invoke('memory:v1:update-user', content) as Promise<MemoryFileRead | null>,
    openUserMemory: () => ipcRenderer.invoke('memory:v1:open-user') as Promise<void>,
    consolidateUserMemoryNow: () =>
      ipcRenderer.invoke('memory:v1:consolidate-user') as Promise<UserMemoryConsolidationResult>,
    clearUserMemoryCandidates: () =>
      ipcRenderer.invoke('memory:v1:clear-user-candidates') as Promise<void>,
  },
  imageGeneration: {
    test: () =>
      ipcRenderer.invoke('image-generation:v1:test') as Promise<ImageGenerationTestResult>,
    get: () =>
      ipcRenderer.invoke('image-generation:v1:get') as Promise<ImageGenerationSettingsView>,
    update: (patch: Partial<ImageGenerationSettingsView> & { apiKey?: string }) =>
      ipcRenderer.invoke(
        'image-generation:v1:update',
        patch,
      ) as Promise<ImageGenerationSettingsView>,
  },
  codexOAuth: {
    status: () => ipcRenderer.invoke('codex-oauth:v1:status') as Promise<CodexOAuthStatus>,
    models: () => ipcRenderer.invoke('codex-oauth:v1:models') as Promise<CodexModelOptions>,
    login: (model?: string) =>
      ipcRenderer.invoke('codex-oauth:v1:login', model) as Promise<CodexOAuthStatus>,
    cancelLogin: () => ipcRenderer.invoke('codex-oauth:v1:cancel-login') as Promise<boolean>,
    logout: () => ipcRenderer.invoke('codex-oauth:v1:logout') as Promise<CodexOAuthStatus>,
  },
  connection: {
    test: (input: { provider: SupportedOnboardingProvider; apiKey: string; baseUrl: string }) =>
      ipcRenderer.invoke('connection:v1:test', input) as Promise<
        ConnectionTestResult | ConnectionTestError
      >,
    testActive: () =>
      ipcRenderer.invoke('connection:v1:test-active') as Promise<
        ConnectionTestResult | ConnectionTestError
      >,
    testProvider: (providerId: string) =>
      ipcRenderer.invoke('connection:v1:test-provider', providerId) as Promise<
        ConnectionTestResult | ConnectionTestError
      >,
  },
  models: {
    list: (input: { provider: SupportedOnboardingProvider; apiKey: string; baseUrl: string }) =>
      ipcRenderer.invoke('models:v1:list', input) as Promise<ModelsListResponse>,
    listForProvider: (providerId: string) =>
      ipcRenderer.invoke('models:v1:list-for-provider', providerId) as Promise<ModelsListResponse>,
  },
  ollama: {
    probe: (baseUrl?: string) =>
      ipcRenderer.invoke('ollama:v1:probe', baseUrl) as Promise<
        { ok: true; models: string[] } | { ok: false; code: string; message: string }
      >,
  },
  sourceEdits: {
    inspect: (input: SourceEditInspectRequestV1) =>
      ipcRenderer.invoke(
        'codesign:source-edits:v1:inspect',
        input,
      ) as Promise<SourceEditInspectResultV1>,
    apply: (input: SourceEditApplyRequestV1) =>
      ipcRenderer.invoke(
        'codesign:source-edits:v1:apply',
        input,
      ) as Promise<SourceEditApplyResultV1>,
    applyBatch: (input: SourceEditApplyBatchRequestV1) =>
      ipcRenderer.invoke(
        'codesign:source-edits:v1:apply-batch',
        input,
      ) as Promise<SourceEditApplyResultV1>,
    undo: (input: SourceEditHistoryRequestV1) =>
      ipcRenderer.invoke(
        'codesign:source-edits:v1:undo',
        input,
      ) as Promise<SourceEditApplyResultV1>,
    redo: (input: SourceEditHistoryRequestV1) =>
      ipcRenderer.invoke(
        'codesign:source-edits:v1:redo',
        input,
      ) as Promise<SourceEditApplyResultV1>,
  } as SourceEditsApi,
  files: {
    list: (designId: string) =>
      ipcRenderer.invoke('codesign:files:v1:list', {
        schemaVersion: 1,
        designId,
      }) as Promise<WorkspaceFileEntry[]>,
    listDir: (designId: string, path = '.') =>
      ipcRenderer.invoke('codesign:files:v1:list-dir', {
        schemaVersion: 1,
        designId,
        path,
      }) as Promise<WorkspaceDirectoryEntry[]>,
    read: (designId: string, path: string) =>
      ipcRenderer.invoke('codesign:files:v1:read', {
        schemaVersion: 1,
        designId,
        path,
      }) as Promise<WorkspaceFileReadResult>,
    preview: (designId: string, path: string) =>
      ipcRenderer.invoke('codesign:files:v1:preview', {
        schemaVersion: 1,
        designId,
        path,
      }) as Promise<WorkspaceDocumentPreviewResult>,
    thumbnail: (designId: string, path: string) =>
      ipcRenderer.invoke('codesign:files:v1:thumbnail', {
        schemaVersion: 1,
        designId,
        path,
      }) as Promise<WorkspaceDocumentThumbnailResult>,
    write: (
      designId: string,
      path: string,
      content: string,
      options?: { expectedContent: string },
    ) =>
      ipcRenderer.invoke('codesign:files:v1:write', {
        schemaVersion: 1,
        designId,
        path,
        content,
        ...(options ? { expectedContent: options.expectedContent } : {}),
      }) as Promise<WorkspaceFileReadResult>,
    importToWorkspace: (input: {
      designId: string;
      source: WorkspaceImportSource;
      files?: WorkspaceImportFileInput[];
      blobs?: WorkspaceImportBlobInput[];
      timestamp?: string;
    }) =>
      ipcRenderer.invoke('codesign:files:v1:import-to-workspace', {
        schemaVersion: 1,
        ...input,
      }) as Promise<WorkspaceImportResult[]>,
    subscribe: (designId: string) =>
      ipcRenderer.invoke('codesign:files:v1:subscribe', {
        schemaVersion: 1,
        designId,
      }) as Promise<{ ok: true }>,
    unsubscribe: (designId: string) =>
      ipcRenderer.invoke('codesign:files:v1:unsubscribe', {
        schemaVersion: 1,
        designId,
      }) as Promise<{ ok: true }>,
    onChanged: (cb: (event: { schemaVersion: 1; designId: string }) => void) => {
      const listener = (_e: unknown, event: { schemaVersion: 1; designId: string }) => cb(event);
      ipcRenderer.on('codesign:files:v1:changed', listener);
      return () => ipcRenderer.removeListener('codesign:files:v1:changed', listener);
    },
  },
  designSystems: {
    list: () =>
      ipcRenderer.invoke('design-systems:v1:list', { schemaVersion: 1 }) as Promise<
        LibraryDesignSystem[]
      >,
    get: (id: string) =>
      ipcRenderer.invoke('design-systems:v1:get', {
        schemaVersion: 1,
        id,
      }) as Promise<LibraryDesignSystemDetail>,
    create: (name: string, description: string) =>
      ipcRenderer.invoke('design-systems:v1:create', {
        schemaVersion: 1,
        name,
        description,
      }) as Promise<LibraryDesignSystemDetail>,
    fork: (id: string, name?: string) =>
      ipcRenderer.invoke('design-systems:v1:fork', {
        schemaVersion: 1,
        id,
        name,
      }) as Promise<LibraryDesignSystemDetail>,
    edit: (id: string) =>
      ipcRenderer.invoke('design-systems:v1:edit', { schemaVersion: 1, id }) as Promise<Design>,
    validate: (id: string) =>
      ipcRenderer.invoke('design-systems:v1:validate', {
        schemaVersion: 1,
        id,
      }) as Promise<LibraryDesignSystemDetail>,
    update: (id: string, name: string, description: string) =>
      ipcRenderer.invoke('design-systems:v1:update', {
        schemaVersion: 1,
        id,
        name,
        description,
      }) as Promise<LibraryDesignSystemDetail>,
    import: (designId?: string) =>
      ipcRenderer.invoke('design-systems:v1:import', {
        schemaVersion: 1,
        designId,
      }) as Promise<LibraryDesignSystemDetail | null>,
    importDirectory: (name?: string) =>
      ipcRenderer.invoke('design-systems:v1:import-directory', {
        schemaVersion: 1,
        ...(name !== undefined ? { name } : {}),
      }) as Promise<ImportDirectoryResult>,
    analyzeCodebase: (analysisToken: string, name?: string) =>
      ipcRenderer.invoke('design-systems:v1:analyze-codebase', {
        schemaVersion: 1,
        analysisToken,
        ...(name !== undefined ? { name } : {}),
      }) as Promise<AnalyzeCodebaseResult>,
    resetSample: (id: string, expectedFingerprint: string) =>
      ipcRenderer.invoke('design-systems:v1:reset-sample', {
        schemaVersion: 1,
        id,
        expectedFingerprint,
      }) as Promise<LibraryDesignSystemDetail>,
    remove: (id: string) =>
      ipcRenderer.invoke('design-systems:v1:delete', { schemaVersion: 1, id }) as Promise<void>,
    export: (id: string) =>
      ipcRenderer.invoke('design-systems:v1:export', { schemaVersion: 1, id }) as Promise<
        string | null
      >,
  },
  snapshots: {
    listDesigns: () =>
      ipcRenderer.invoke('snapshots:v1:list-designs', { schemaVersion: 1 }) as Promise<Design[]>,
    createDesign: (
      name: string,
      workspacePath?: string | null,
      demoInputId?: string,
      designSystemId?: string,
    ) =>
      ipcRenderer.invoke('snapshots:v1:create-design', {
        schemaVersion: 1,
        name,
        ...(workspacePath !== undefined ? { workspacePath } : {}),
        ...(demoInputId !== undefined ? { demoInputId } : {}),
        ...(designSystemId !== undefined ? { designSystemId } : {}),
      }) as Promise<Design>,
    getDesign: (id: string) =>
      ipcRenderer.invoke('snapshots:v1:get-design', {
        schemaVersion: 1,
        id,
      }) as Promise<Design | null>,
    renameDesign: (id: string, name: string, options?: RenameDesignOptions) =>
      ipcRenderer.invoke('snapshots:v1:rename-design', {
        schemaVersion: 1,
        id,
        name,
        ...(options?.renameWorkspace !== undefined
          ? { renameWorkspace: options.renameWorkspace }
          : {}),
      }) as Promise<Design>,
    setThumbnail: (id: string, thumbnailText: string | null) =>
      ipcRenderer.invoke('snapshots:v1:set-thumbnail', {
        schemaVersion: 1,
        id,
        thumbnailText,
      }) as Promise<Design>,
    softDeleteDesign: (id: string) =>
      ipcRenderer.invoke('snapshots:v1:soft-delete-design', {
        schemaVersion: 1,
        id,
      }) as Promise<Design>,
    duplicateDesign: (id: string, name: string) =>
      ipcRenderer.invoke('snapshots:v1:duplicate-design', {
        schemaVersion: 1,
        id,
        name,
      }) as Promise<Design>,
    list: (designId: string) =>
      ipcRenderer.invoke('snapshots:v1:list', { schemaVersion: 1, designId }) as Promise<
        DesignSnapshot[]
      >,
    get: (id: string) =>
      ipcRenderer.invoke('snapshots:v1:get', {
        schemaVersion: 1,
        id,
      }) as Promise<DesignSnapshot | null>,
    create: (input: SnapshotCreateInput) =>
      ipcRenderer.invoke('snapshots:v1:create', {
        schemaVersion: 1,
        ...input,
      }) as Promise<DesignSnapshot>,
    delete: (id: string) =>
      ipcRenderer.invoke('snapshots:v1:delete', { schemaVersion: 1, id }) as Promise<void>,
    pickWorkspaceFolder: () =>
      ipcRenderer.invoke('snapshots:v1:workspace:pick', {
        schemaVersion: 1,
      }) as Promise<string | null>,
    updateWorkspace: (designId: string, workspacePath: string, migrateFiles: boolean) =>
      ipcRenderer.invoke('snapshots:v1:workspace:update', {
        schemaVersion: 1,
        designId,
        workspacePath,
        migrateFiles,
      }) as Promise<Design>,
    openWorkspaceFolder: (designId: string) =>
      ipcRenderer.invoke('snapshots:v1:workspace:open', {
        schemaVersion: 1,
        designId,
      }) as Promise<void>,
    checkWorkspaceFolder: (designId: string) =>
      ipcRenderer.invoke('snapshots:v1:workspace:check', {
        schemaVersion: 1,
        designId,
      }) as Promise<{ exists: boolean }>,
    updatePreview: (designId: string, previewMode: PreviewMode, previewUrl?: string | null) =>
      ipcRenderer.invoke('snapshots:v1:preview:update', {
        schemaVersion: 1,
        designId,
        previewMode,
        previewUrl: previewUrl ?? null,
      }) as Promise<Design>,
    detectPreview: (designId: string) =>
      ipcRenderer.invoke('snapshots:v1:preview:detect', {
        schemaVersion: 1,
        designId,
      }) as Promise<PreviewDetectResult>,
  },
  chat: {
    list: (designId: string) =>
      ipcRenderer.invoke('chat:v1:list', {
        schemaVersion: 1,
        designId,
      }) as Promise<ChatMessageRow[]>,
    append: (input: ChatAppendInput) =>
      ipcRenderer.invoke('chat:v1:append', {
        schemaVersion: 1,
        ...input,
      }) as Promise<ChatMessageRow>,
    seedFromSnapshots: (designId: string) =>
      ipcRenderer.invoke('chat:v1:seed-from-snapshots', {
        schemaVersion: 1,
        designId,
      }) as Promise<{ inserted: number }>,
    updateToolStatus: (_input: {
      designId: string;
      seq: number;
      status: 'done' | 'error';
      result?: unknown;
      durationMs?: number;
      errorMessage?: string;
    }) =>
      ipcRenderer.invoke('chat:v1:update-tool-status', {
        schemaVersion: 1,
        ..._input,
      }) as Promise<{ ok: true }>,
    onAgentEvent: (cb: (event: AgentStreamEvent) => void) => {
      const listener = (_e: unknown, event: AgentStreamEvent) => cb(event);
      ipcRenderer.on('agent:event:v1', listener);
      return () => ipcRenderer.removeListener('agent:event:v1', listener);
    },
  },
  comments: {
    add: (input: CommentCreateInput) =>
      ipcRenderer.invoke('comments:v1:add', {
        schemaVersion: 1,
        ...input,
      }) as Promise<CommentRow>,
    list: (designId: string, snapshotId?: string) =>
      ipcRenderer.invoke('comments:v1:list', {
        schemaVersion: 1,
        designId,
        ...(snapshotId !== undefined ? { snapshotId } : {}),
      }) as Promise<CommentRow[]>,
    listPendingEdits: (designId: string) =>
      ipcRenderer.invoke('comments:v1:list-pending-edits', {
        schemaVersion: 1,
        designId,
      }) as Promise<CommentRow[]>,
    update: (designId: string, id: string, patch: { text?: string; status?: CommentStatus }) =>
      ipcRenderer.invoke('comments:v1:update', {
        schemaVersion: 1,
        designId,
        id,
        patch,
      }) as Promise<CommentRow | null>,
    remove: (designId: string, id: string) =>
      ipcRenderer.invoke('comments:v1:remove', {
        schemaVersion: 1,
        designId,
        id,
      }) as Promise<{ removed: boolean }>,
    markApplied: (designId: string, ids: string[], snapshotId: string) =>
      ipcRenderer.invoke('comments:v1:mark-applied', {
        schemaVersion: 1,
        designId,
        ids,
        snapshotId,
      }) as Promise<CommentRow[]>,
    markAppliedIfUnchanged: (
      designId: string,
      ids: string[],
      snapshotId: string,
      expectedContent: CommentContentExpectations,
    ) =>
      ipcRenderer.invoke('comments:v1:mark-applied', {
        schemaVersion: 1,
        designId,
        ids,
        snapshotId,
        expectedContent,
      }) as Promise<CommentApplyResultV1>,
  },
  diagnostics: {
    log: (entry: {
      schemaVersion: 1;
      level: 'info' | 'warn' | 'error';
      scope: string;
      message: string;
      data?: Record<string, unknown>;
      stack?: string;
    }) => ipcRenderer.invoke('diagnostics:v1:log', entry) as Promise<void>,
    recordRendererError: (input: {
      schemaVersion: 1;
      code: string;
      scope: string;
      message: string;
      stack?: string;
      runId?: string;
      context?: Record<string, unknown>;
    }) =>
      ipcRenderer.invoke('diagnostics:v1:recordRendererError', input) as Promise<{
        schemaVersion: 1;
        eventId: number | null;
      }>,
    openLogFolder: () => ipcRenderer.invoke('diagnostics:v1:openLogFolder') as Promise<void>,
    exportDiagnostics: () =>
      ipcRenderer.invoke('diagnostics:v1:exportDiagnostics') as Promise<string>,
    showItemInFolder: (path: string) =>
      ipcRenderer.invoke('diagnostics:v1:showItemInFolder', path) as Promise<void>,
    listEvents: (input: ListEventsInput) =>
      ipcRenderer.invoke('diagnostics:v1:listEvents', input) as Promise<ListEventsResult>,
    reportEvent: (input: ReportEventInput) =>
      ipcRenderer.invoke('diagnostics:v1:reportEvent', input) as Promise<ReportEventResult>,
    isFingerprintRecentlyReported: (fingerprint: string) =>
      ipcRenderer.invoke('diagnostics:v1:isFingerprintRecentlyReported', {
        schemaVersion: 1,
        fingerprint,
      }) as Promise<{
        schemaVersion: 1;
        reported: boolean;
        ts?: number;
        issueUrl?: string;
      }>,
  },
  openExternal: (url: string) =>
    ipcRenderer.invoke('codesign:v1:open-external', url) as Promise<void>,
  focusWindow: () => ipcRenderer.invoke('codesign:v1:focus-window') as Promise<void>,
  ask: {
    history: (filter?: { runId?: string; designId?: string }) =>
      ipcRenderer.invoke('ask:history', filter) as Promise<AskHistoryEntry[]>,
    onResolved: (cb: (event: AskResolved) => void) => {
      const listener = (_e: unknown, event: AskResolved) => cb(event);
      ipcRenderer.on('ask:resolved', listener);
      return () => ipcRenderer.removeListener('ask:resolved', listener);
    },
    pending: () => ipcRenderer.invoke('ask:list-pending') as Promise<AskRequest[]>,
    onRequest: (cb: (req: AskRequest) => void) => {
      const listener = (_e: unknown, req: AskRequest) => cb(req);
      ipcRenderer.on('ask:request', listener);
      return () => ipcRenderer.removeListener('ask:request', listener);
    },
    onCancelled: (cb: (event: AskCancelledV1) => void) => {
      const listener = (_e: unknown, event: AskCancelledV1) => cb(event);
      ipcRenderer.on('ask:cancelled', listener);
      return () => ipcRenderer.removeListener('ask:cancelled', listener);
    },
    resolve: (requestId: string, result: AskResult) =>
      ipcRenderer.invoke('ask:resolve', { requestId, ...result }) as Promise<void>,
  },
};

contextBridge.exposeInMainWorld('codesign', api);

export type CodesignApi = typeof api;
