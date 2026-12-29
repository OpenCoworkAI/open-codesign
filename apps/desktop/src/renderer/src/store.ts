import type {
  ActiveRunMessageV1,
  ChatAppendInput,
  ChatMessageRow,
  ChatToolCallPayload,
  CommentKind,
  CommentRect,
  CommentRow,
  CommentScope,
  CommentVideoAnchor,
  Design,
  DiagnosticEventRow,
  LocalInputFile,
  OnboardingState,
  ProviderFailureContext,
  ReportableError,
  ReportEventInput,
  ReportEventResult,
  SelectedElement,
  SourceEditAstHandoffContext,
} from '@open-codesign/shared';
import { create } from 'zustand';
import type {
  CodesignApi,
  ExportFormat,
  RenameDesignOptions,
  WorkspaceImportBlobInput,
  WorkspaceImportFileInput,
  WorkspaceImportResult,
  WorkspaceImportSource,
} from '../../preload/index';
import { recordAction } from './lib/action-timeline';
import { tr, uniqueFiles } from './store/lib/locale';
import { makeActiveMessagesSlice } from './store/slices/active-messages';
import { makeChatSlice } from './store/slices/chat';
import {
  commentAnchorAstKey,
  makeCommentsSlice,
  sameCommentVideoTarget,
} from './store/slices/comments';
import { makeDesignsSlice } from './store/slices/designs';
import { makeDiagnosticsSlice } from './store/slices/diagnostics';
import {
  type CreateReportableErrorInput,
  extractCodesignErrorCode,
  extractUpstreamContext,
  MAX_REPORTABLE,
  type ReportableErrorToastSpec,
  type Toast,
  type ToastVariant,
} from './store/slices/errors';
import {
  applyGenerateBaseUrlFix,
  buildEnrichedPrompt,
  type GenerationStage,
  makeGenerationSlice,
  type PendingEditEnrichment,
} from './store/slices/generation';
import { toSnapshotArtifactType } from './store/slices/snapshots';
import {
  type CanvasTab,
  closeTabAt,
  DEFAULT_CANVAS_TABS,
  FILES_TAB,
  openFileTab,
} from './store/slices/tabs';
import { applyThemeClass, persistTheme, readInitialTheme, type Theme } from './store/slices/theme';
import { coerceUsageSnapshot, type UsageSnapshot } from './store/slices/usage';

declare global {
  interface Window {
    codesign?: CodesignApi;
  }
}

export type {
  CanvasTab,
  CreateReportableErrorInput,
  GenerationStage,
  PendingEditEnrichment,
  ReportableErrorToastSpec,
  Theme,
  Toast,
  ToastVariant,
  UsageSnapshot,
};
// Re-exports so existing `import { ... } from './store'` call sites keep working
// without reaching into the slice modules directly.
export {
  applyGenerateBaseUrlFix,
  buildEnrichedPrompt,
  closeTabAt,
  coerceUsageSnapshot,
  commentAnchorAstKey,
  DEFAULT_CANVAS_TABS,
  extractCodesignErrorCode,
  extractUpstreamContext,
  FILES_TAB,
  MAX_REPORTABLE,
  openFileTab,
  sameCommentVideoTarget,
  toSnapshotArtifactType,
};

export type AppView = 'hub' | 'workspace' | 'settings';
export type SettingsTab =
  | 'models'
  | 'images'
  | 'webSearch'
  | 'memory'
  | 'appearance'
  | 'workspace'
  | 'storage'
  | 'diagnostics'
  | 'advanced';
export type HubTab = 'recent' | 'all' | 'examples' | 'resources';
export type InteractionMode = 'default' | 'comment';
export type PreviewViewport = 'desktop' | 'tablet' | 'mobile';
export type PreviewZoomMode = 'manual' | 'fit';

export interface CommentBubbleAnchor {
  sourcePath?: string | undefined;
  selector: string;
  tag: string;
  outerHTML: string;
  rect: CommentRect;
  /** v2 enrichment — parent element outerHTML, truncated. */
  parentOuterHTML?: string;
  /** Structured AST/computed-style context from element inspector Ask AI handoff. */
  astContext?: SourceEditAstHandoffContext;
  /** If set, the bubble is editing an existing saved comment. */
  existingCommentId?: string;
  initialText?: string;
  initialScope?: CommentScope;
  /** Video timeline coordinates when anchored to a specific frame. */
  videoAnchor?: CommentVideoAnchor;
}

export interface CodesignState {
  composerDrafts: Record<string, string>;
  activeMessagesByDesign: Record<string, ActiveRunMessageV1[]>;
  activeMessageSendingByDesign: Record<string, boolean>;
  setComposerDraft: (text: string, designId?: string | null) => void;
  sendActiveMessage: (text: string, mode: ActiveRunMessageV1['mode']) => Promise<void>;
  syncActiveMessages: (designId?: string) => Promise<void>;
  reconcileActiveMessage: (message: ActiveRunMessageV1) => void;
  recoverActiveMessage: (designId: string, messageId: string) => void;
  previewSource: string | null;
  /** LRU cache of `previewSource` per design id, capped to PREVIEW_POOL_LIMIT.
   *  PreviewPane renders one (display:none) iframe per entry so switching back
   *  to a recently visited design is instant — no IPC, no srcDoc reparse. */
  previewSourceByDesign: Record<string, string>;
  /** Monotonic per-design revision bumped whenever live preview source changes,
   *  so delayed cold/warm snapshot hydrations never overwrite newer content. */
  previewSourceRevisionByDesign: Record<string, number>;
  /** Most-recent-first list of design ids in the preview pool. */
  recentDesignIds: string[];
  generationByDesign: Record<
    string,
    {
      generationId: string;
      stage: GenerationStage;
      startedAt?: number;
      awaitingResponse?: boolean;
      providerFailure?: ProviderFailureContext;
      chatPersisted?: boolean;
      streamedAssistantText?: string;
      liveUsage?: UsageSnapshot;
      submittedContext?: { referenceUrl?: string; comments: Record<string, string> };
    }
  >;
  settledGenerationIds: Set<string>;
  isGenerating: boolean;
  activeGenerationId: string | null;
  /** Design id that owns the in-flight generation. Lets the user switch to
   *  another design while a generation runs (it stays bound to its origin
   *  design via designIdAtStart) — UI only shows "generating" affordances on
   *  the design that actually has the run. */
  generatingDesignId: string | null;
  generationStage: GenerationStage;
  /** Live assistant text buffered during the current agent turn. Rendered as
   *  an ephemeral chat bubble so the UI shows incremental output instead of
   *  waiting for the turn to settle. Cleared on turn_end (the persisted
   *  chat row takes over). */
  streamingAssistantText: { designId: string; text: string } | null;
  streamingAssistantTextByDesign: Record<string, string>;
  usageRefreshVersion: number;
  errorMessage: string | null;
  lastError: string | null;
  config: OnboardingState | null;
  configLoaded: boolean;
  toastMessage: string | null;

  designs: Design[];
  currentDesignId: string | null;
  designsLoaded: boolean;
  designsViewOpen: boolean;
  newDesignDialogOpen: boolean;
  selectedLibrarySystemId: string | null;
  designToDelete: Design | null;
  designToRename: Design | null;
  /** Workspace rebind confirmation state: { design, newPath } when user picks a different folder */
  workspaceRebindPending: { design: Design; newPath: string } | null;

  theme: Theme;
  view: AppView;
  previousView: AppView;
  /** When non-null, Settings reads this on mount to auto-select the tab
   *  then calls clearSettingsTab() so future opens are unbiased. */
  settingsTab: SettingsTab | null;
  hubTab: HubTab;
  previewViewport: PreviewViewport;
  toasts: Toast[];
  iframeErrors: string[];

  inputFiles: LocalInputFile[];
  referenceUrl: string;
  inputFilesByDesign: Record<string, LocalInputFile[]>;
  referenceUrlByDesign: Record<string, string>;
  lastPromptInput: {
    prompt: string;
    attachments: LocalInputFile[];
    referenceUrl?: string | undefined;
  } | null;
  selectedElement: SelectedElement | null;
  previewZoom: number;
  previewZoomMode: PreviewZoomMode;
  previewFullscreen: boolean;
  interactionMode: InteractionMode;
  // Sidebar v2 chat state
  chatMessages: ChatMessageRow[];
  chatViewEpoch: number;
  chatLoaded: boolean;
  /** In-flight tool calls that haven't completed yet. Purely in-memory —
   *  only persisted to session JSONL when the result arrives (done/error). */
  pendingToolCalls: ChatToolCallPayload[];
  sidebarCollapsed: boolean;

  // Workstream D — comments
  comments: CommentRow[];
  commentsLoaded: boolean;
  /** Renderer-only queue of saved pending comments that the user explicitly
   *  moved into the chat composer. Saved comments not in this queue stay in
   *  the Comments panel only and are not sent to the agent. */
  queuedCommentIds: string[];
  commentBubble: CommentBubbleAnchor | null;
  astContextByAnchorKey: Record<string, SourceEditAstHandoffContext>;
  /** Id of the snapshot currently visible in the preview — pins filter by it. */
  currentSnapshotId: string | null;
  /** Live, iframe-viewport-relative rects keyed by selector. Updated on
   *  every iframe scroll/resize so pins and bubbles track their anchor
   *  element even when the design scrolls inside the sandbox. Consumers
   *  prefer this over the stored rect when present. Unscaled — callers
   *  apply zoom themselves. */
  liveRects: Record<string, CommentRect>;

  // Workstream G — canvas file tabs
  canvasTabs: CanvasTab[];
  activeCanvasTab: number;
  canvasTabsRevision: number;

  // PR4 — diagnostics slice. Pull-based: Diagnostics panel + error UI call
  // `refreshDiagnosticEvents` on mount / when a failure surfaces. No polling.
  recentEvents: DiagnosticEventRow[];
  unreadErrorCount: number;
  /** Timestamp of the last time the user opened the Diagnostics panel.
   *  `unreadErrorCount` counts error-level events whose `ts > lastReadTs`. */
  lastReadTs: number;
  /** Guard so we only hydrate `lastReadTs` from persisted preferences once
   *  per session — first `refreshDiagnosticEvents` call does the read. */
  diagnosticsPrefsHydrated: boolean;
  refreshDiagnosticEvents: () => Promise<void>;
  markDiagnosticsRead: () => void;
  reportDiagnosticEvent: (
    input: Omit<ReportEventInput, 'schemaVersion' | 'timeline' | 'error'> & {
      error: ReportableError;
    },
  ) => Promise<ReportEventResult>;

  /**
   * Canonical in-memory registry of every error the renderer has surfaced to
   * the user. Capped at MAX_REPORTABLE; oldest entries drop first. The Report
   * dialog reads from here directly so it opens instantly, without an IPC
   * round-trip to the diagnostic event store.
   */
  reportableErrors: ReportableError[];
  /**
   * Register a ReportableError in-memory (synchronous) and kick off a fire-
   * and-forget `recordRendererError` IPC to persist it into the diagnostic event store.
   * Returns the newly minted `localId` so callers can stamp it on the toast
   * or dialog invocation.
   */
  createReportableError: (partial: CreateReportableErrorInput) => string;
  getReportableError: (localId: string) => ReportableError | undefined;

  /** localId of the ReportableError whose Report dialog is currently open, or
   *  null if no dialog is active. Hoisted to the store so only one dialog
   *  ever mounts — multiple error toasts can't stack overlapping modals. */
  activeReportLocalId: string | null;
  openReportDialog: (localId: string) => void;
  closeReportDialog: () => void;

  loadConfig: () => Promise<void>;
  completeOnboarding: (next: OnboardingState) => void;
  sendPrompt: (input: {
    prompt: string;
    attachments?: LocalInputFile[] | undefined;
    referenceUrl?: string | undefined;
    pendingEdits?: PendingEditEnrichment[] | undefined;
    /** When set, only these saved pending comments are injected/applied. */
    commentIds?: string[] | undefined;
    /** Silent prompts skip the user chat bubble and the auto-rename trigger.
     *  Used by the auto-polish flow so the injected "deepen" request isn't
     *  visible as a user message — the agent still receives it and responds
     *  normally, but the chat transcript reads as one continuous run. */
    silent?: boolean | undefined;
  }) => Promise<void>;
  syncGenerationStatus: () => Promise<void>;
  markGenerationRunning: (designId: string, generationId: string, stage?: GenerationStage) => void;
  /** Feature flag for the auto-polish second-loop injection. When true,
   *  `tryAutoPolish` fires a canned "deepen this design" follow-up after the
   *  first successful run of a design. Set to false for now because the
   *  second round doubles run time and the gain isn't worth the wait while
   *  context management is still settling. Flip back to true once polish
   *  runs are faster / cheaper. Can also be toggled at runtime via
   *  `useCodesignStore.setState({ autoPolishEnabled: true })` from devtools. */
  autoPolishEnabled: boolean;
  autoPolishFired: Set<string>;
  /** Fire the canned "deepen this design" follow-up prompt once per design,
   *  if the condition is met (first round succeeded, no prior polish). Call
   *  after a successful IPC response, or agent_end for rehydrated runs. */
  tryAutoPolish: (designId: string, locale: string) => void;
  /** Generation ids the user explicitly stopped. Late stream events for
   *  these ids are ignored so the renderer cannot flip back to "running". */
  cancelledGenerationIds: Set<string>;
  forgetCancelledGeneration: (generationId: string) => void;
  /** User-triggered decompose follow-up. Sends a structured prompt asking the
   *  agent to call `decompose_to_ui_kit` and emit a ui_kits/<slug>/ folder
   *  shaped for downstream coding-agent handoff. Unlike `tryAutoPolish` this
   *  is NOT auto-fired — the user explicitly clicks the menu item. No dedup
   *  since the user can decide to re-decompose with a different slug. */
  triggerDecompose: (designId: string, locale: string) => void;
  cancelGeneration: () => void;
  retryLastPrompt: () => Promise<void>;
  applyInlineComment: (comment: string) => Promise<void>;
  clearError: () => void;
  clearIframeErrors: () => void;
  pushIframeError: (message: string) => void;
  exportActive: (format: ExportFormat, renderMode?: 'image' | 'native') => Promise<void>;

  pickInputFiles: () => Promise<void>;
  importFilesToWorkspace: (input: {
    source: WorkspaceImportSource;
    files?: WorkspaceImportFileInput[];
    blobs?: WorkspaceImportBlobInput[];
    attach?: boolean;
    designId?: string;
  }) => Promise<WorkspaceImportResult[]>;
  attachImportedFiles: (files: WorkspaceImportResult[], targetDesignId?: string | null) => void;
  useImportedFileInPrompt: (path: string) => void;
  removeInputFile: (path: string) => void;
  clearInputFiles: () => void;
  setReferenceUrl: (value: string) => void;

  selectCanvasElement: (selection: SelectedElement) => void;
  clearCanvasElement: () => void;
  setPreviewZoom: (zoom: number) => void;
  setPreviewZoomFit: (zoom: number) => void;
  setPreviewZoomMode: (mode: PreviewZoomMode) => void;
  setPreviewFullscreen: (fullscreen: boolean) => void;
  setInteractionMode: (mode: InteractionMode) => void;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  setView: (view: AppView) => void;
  /** Open Settings and select a specific tab. Used by the topbar unread-error
   *  badge to jump straight to the Diagnostics panel. Setting to null clears
   *  the hint (Settings falls back to its own default tab). */
  openSettingsTab: (tab: SettingsTab) => void;
  clearSettingsTab: () => void;
  setHubTab: (tab: HubTab) => void;
  setPreviewViewport: (viewport: PreviewViewport) => void;

  loadDesigns: () => Promise<void>;
  ensureCurrentDesign: () => Promise<void>;
  openNewDesignDialog: (designSystemId?: string) => void;
  closeNewDesignDialog: () => void;
  createNewDesign: (
    workspacePath?: string | null,
    demoInputId?: string,
    designSystemId?: string,
  ) => Promise<Design | null>;
  switchDesign: (id: string) => Promise<void>;
  renameCurrentDesign: (name: string) => Promise<void>;
  renameDesign: (id: string, name: string, options?: RenameDesignOptions) => Promise<void>;
  duplicateDesign: (id: string) => Promise<Design | null>;
  softDeleteDesign: (id: string) => Promise<void>;
  openDesignsView: () => void;
  closeDesignsView: () => void;
  requestDeleteDesign: (design: Design | null) => void;
  requestRenameDesign: (design: Design | null) => void;

  requestWorkspaceRebind: (design: Design, newPath: string) => void;
  cancelWorkspaceRebind: () => void;
  confirmWorkspaceRebind: (migrateFiles: boolean) => Promise<void>;

  pushToast: (toast: Omit<Toast, 'id'>) => string;
  /**
   * Convenience wrapper that pairs `createReportableError` with `pushToast`
   * so callers don't have to stitch them together. Prefer this over raw
   * `pushToast({ variant: 'error', ... })` at any site where a meaningful
   * `code` + `scope` can be supplied — the Report dialog then gets real
   * triage fields instead of the generic RENDERER_ERROR / renderer pair
   * that `pushToast`'s auto-wrap falls back to.
   */
  reportableErrorToast: (spec: ReportableErrorToastSpec) => string;
  dismissToast: (id?: string) => void;

  // Sidebar v2 chat actions
  loadChatForCurrentDesign: () => Promise<void>;
  appendChatMessage: (input: ChatAppendInput) => Promise<ChatMessageRow | null>;
  clearChatLocal: () => void;
  setStreamingAssistantText: (value: { designId: string; text: string } | null) => void;
  pushPendingToolCall: (designId: string, call: ChatToolCallPayload) => void;
  resolvePendingToolCall: (
    designId: string,
    toolName: string,
    result?: string,
    durationMs?: number,
  ) => void;
  /** Patch a persisted tool_call row's status and merge into local state.
   *  Called when the agent's tool_call_result event lands after the row was
   *  already inserted as 'running' at tool_call_start time. */
  updateChatToolStatus: (input: {
    designId: string;
    seq: number;
    status: 'done' | 'error';
    result?: unknown;
    durationMs?: number;
    errorMessage?: string;
  }) => Promise<void>;
  /** Live preview update from the agent's virtual fs edit tool.
   *  Gated by designId match against the active or generating design so a
   *  background run cannot stomp the preview the user is currently viewing. */
  setPreviewSourceFromAgent: (input: { designId: string; content: string }) => void;
  /** Persist the current in-memory design source for a finished agentic run as
   *  a snapshot row. Without this, agentic runs never write to disk
   *  and reload boots back into the empty welcome state even when the agent
   *  produced a valid App.jsx. Fires-and-forgets — failures are toasted. */
  persistAgentRunSnapshot: (input: { designId: string; finalText?: string }) => Promise<void>;
  /** Replace the current preview source verbatim. Used by the host's tweak
   *  panel to write a re-serialized EDITMODE block back into the artifact. */
  setPreviewSource: (content: string) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;

  // Workstream D — comments
  loadCommentsForCurrentDesign: () => Promise<void>;
  openCommentBubble: (anchor: CommentBubbleAnchor) => void;
  closeCommentBubble: () => void;
  queueCommentForPrompt: (id: string) => void;
  unqueueCommentForPrompt: (id: string) => void;
  addComment: (input: {
    kind: CommentKind;
    selector: string;
    tag: string;
    outerHTML: string;
    rect: CommentRect;
    text: string;
    scope?: CommentScope;
    parentOuterHTML?: string;
    sourcePath?: string;
    astContext?: SourceEditAstHandoffContext;
    videoAnchor?: CommentVideoAnchor;
  }) => Promise<CommentRow | null>;
  updateComment: (id: string, patch: { text?: string }) => Promise<CommentRow | null>;
  /** Single entry point used by CommentBubble. If `existingCommentId` is set,
   *  routes to updateComment (editing a saved comment); otherwise addComment
   *  (creating a new one). Returns the resulting row on success, null on
   *  failure — callers must check before closing UI so drafts aren't lost. */
  submitComment: (input: {
    sourcePath?: string;
    existingCommentId?: string;
    kind: CommentKind;
    selector: string;
    tag: string;
    outerHTML: string;
    rect: CommentRect;
    text: string;
    scope?: CommentScope;
    parentOuterHTML?: string;
    astContext?: SourceEditAstHandoffContext;
    videoAnchor?: CommentVideoAnchor;
  }) => Promise<CommentRow | null>;
  removeComment: (id: string) => Promise<void>;
  /** Replace the live rects map — called from PreviewPane when the sandbox
   *  broadcasts an ELEMENT_RECTS message. Entries are iframe-viewport-relative
   *  and unscaled. */
  applyLiveRects: (entries: Array<{ selector: string; rect: CommentRect }>) => void;
  /** Reset live rects — call on design/snapshot switch to avoid stale
   *  overlays pointing at the previous iframe's layout. */
  clearLiveRects: () => void;

  // Workstream G — canvas file tabs
  openCanvasFileTab: (path: string) => void;
  closeCanvasTab: (index: number) => void;
  setActiveCanvasTab: (index: number) => void;
  resetCanvasTabs: () => void;
}

export const useCodesignStore = create<CodesignState>((set, get) => {
  const setWithPreviewRevision = (
    updater: ((state: CodesignState) => Partial<CodesignState> | object) | Partial<CodesignState>,
  ) => {
    set((state) => {
      const patch = typeof updater === 'function' ? updater(state) : updater;
      if (!patch || typeof patch !== 'object') return patch;
      const record = patch as Partial<CodesignState>;
      if (!('previewSource' in record) && !('previewSourceByDesign' in record)) {
        return patch;
      }
      const nextRevs = { ...state.previewSourceRevisionByDesign };
      let bumped = false;
      if (record.previewSourceByDesign) {
        for (const [designId, content] of Object.entries(record.previewSourceByDesign)) {
          if (state.previewSourceByDesign[designId] !== content) {
            nextRevs[designId] = (nextRevs[designId] ?? 0) + 1;
            bumped = true;
          }
        }
      }
      if (
        'previewSource' in record &&
        state.currentDesignId !== null &&
        record.previewSource !== state.previewSource &&
        !bumped
      ) {
        nextRevs[state.currentDesignId] = (nextRevs[state.currentDesignId] ?? 0) + 1;
        bumped = true;
      }
      return bumped ? { ...record, previewSourceRevisionByDesign: nextRevs } : patch;
    });
  };

  const chatSlice = makeChatSlice(setWithPreviewRevision, get);

  return {
    // ---- initial state ----
    composerDrafts: {},
    activeMessagesByDesign: {},
    activeMessageSendingByDesign: {},
    previewSource: null,
    previewSourceByDesign: {},
    previewSourceRevisionByDesign: {},
    recentDesignIds: [],
    generationByDesign: {},
    settledGenerationIds: new Set(),
    isGenerating: false,
    activeGenerationId: null,
    generatingDesignId: null,
    generationStage: 'idle' as GenerationStage,
    streamingAssistantText: null,
    streamingAssistantTextByDesign: {},
    pendingToolCalls: [],
    usageRefreshVersion: 0,
    errorMessage: null,
    lastError: null,
    config: null,
    configLoaded: false,
    toastMessage: null,
    autoPolishEnabled: false,
    autoPolishFired: new Set<string>(),
    cancelledGenerationIds: new Set<string>(),

    triggerDecompose: (designId, locale) => {
      const s = get();
      // Branch 1: a generation is in flight — block & tell the user
      if (s.isGenerating) {
        get().pushToast({
          variant: 'info',
          title: tr('sidebar.decomposeBusyTitle'),
          description: tr('sidebar.decomposeBusyDescription'),
        });
        return;
      }
      // Branch 2: no artifact yet — decompose has nothing to operate on
      const designMessages = s.chatMessages.filter((m) => m.designId === designId);
      if (!designMessages.some((m) => m.kind === 'assistant_text')) {
        get().pushToast({
          variant: 'info',
          title: tr('sidebar.decomposeUnavailableTitle'),
          description: tr('sidebar.decomposeToUiKitDisabled'),
        });
        return;
      }
      // Branch 3: fire the structured prompt + tell the user something is happening
      get().pushToast({
        variant: 'info',
        title: tr('sidebar.decomposeStartedTitle'),
        description: tr('sidebar.decomposeStartedDescription'),
      });
      void import('./hooks/decomposePrompt').then(({ pickDecomposePrompt }) => {
        const prompt = pickDecomposePrompt(locale);
        void get().sendPrompt({ prompt, silent: true });
      });
    },

    theme: readInitialTheme(),
    view: 'hub' as AppView,
    previousView: 'hub' as AppView,
    settingsTab: null as SettingsTab | null,
    hubTab: 'recent' as HubTab,
    previewViewport: 'desktop' as PreviewViewport,
    toasts: [],
    iframeErrors: [],

    designs: [],
    currentDesignId: null,
    designsLoaded: false,
    designsViewOpen: false,
    newDesignDialogOpen: false,
    selectedLibrarySystemId: null,
    designToDelete: null,
    designToRename: null,
    workspaceRebindPending: null,

    inputFiles: [],
    referenceUrl: '',
    inputFilesByDesign: {},
    referenceUrlByDesign: {},
    lastPromptInput: null,
    selectedElement: null,
    previewZoom: 100,
    previewZoomMode: 'fit' as PreviewZoomMode,
    previewFullscreen: false,
    interactionMode: 'default' as InteractionMode,
    chatMessages: [],
    chatViewEpoch: 0,
    chatLoaded: false,
    sidebarCollapsed: false,

    comments: [],
    commentsLoaded: false,
    queuedCommentIds: [],
    commentBubble: null,
    astContextByAnchorKey: {},
    currentSnapshotId: null,
    liveRects: {},

    canvasTabs: DEFAULT_CANVAS_TABS,
    activeCanvasTab: 0,
    canvasTabsRevision: 0,

    recentEvents: [],
    unreadErrorCount: 0,
    lastReadTs: 0,
    diagnosticsPrefsHydrated: false,
    reportableErrors: [],
    activeReportLocalId: null,

    // ---- slice-owned actions ----
    ...makeActiveMessagesSlice(set, get),
    ...makeDiagnosticsSlice(set, get),
    ...makeGenerationSlice(set, get),
    ...makeDesignsSlice(set, get),
    ...chatSlice,
    setPreviewSourceFromAgent(input) {
      chatSlice.setPreviewSourceFromAgent(input);
      set((s) => ({
        previewSourceRevisionByDesign: {
          ...s.previewSourceRevisionByDesign,
          [input.designId]: (s.previewSourceRevisionByDesign[input.designId] ?? 0) + 1,
        },
      }));
    },
    setPreviewSource(content) {
      chatSlice.setPreviewSource(content);
      const designId = get().currentDesignId;
      if (designId !== null) {
        set((s) => ({
          previewSourceRevisionByDesign: {
            ...s.previewSourceRevisionByDesign,
            [designId]: (s.previewSourceRevisionByDesign[designId] ?? 0) + 1,
          },
        }));
      }
    },
    ...makeCommentsSlice(set, get),

    // ---- inline simple actions ----
    clearIframeErrors() {
      set({ iframeErrors: [] });
    },

    pushIframeError(message) {
      set((s) => {
        const last = s.iframeErrors[s.iframeErrors.length - 1];
        if (last === message) return {};
        const next = [...s.iframeErrors, message];
        return { iframeErrors: next.length > 50 ? next.slice(1) : next };
      });
    },

    async loadConfig() {
      if (!window.codesign) {
        set({
          configLoaded: true,
          errorMessage: tr('errors.rendererDisconnected'),
        });
        return;
      }
      const state = await window.codesign.onboarding.getState();
      set({ config: state, configLoaded: true });
      if (state.hasKey) {
        await get().ensureCurrentDesign();
      }
    },

    completeOnboarding(next: OnboardingState) {
      recordAction({ type: 'onboarding.complete' });
      set({ config: next });
    },

    async pickInputFiles() {
      if (!window.codesign) return;
      const originDesignId = get().currentDesignId;
      if (!originDesignId) return;
      const files = await window.codesign.pickInputFiles();
      if (files.length === 0) return;
      await get().importFilesToWorkspace({
        source: 'composer',
        files,
        attach: true,
        designId: originDesignId,
      });
    },

    async importFilesToWorkspace(input) {
      if (!window.codesign?.files?.importToWorkspace) return [];
      const designId = input.designId ?? get().currentDesignId;
      if (!designId) return [];
      const imported = await window.codesign.files.importToWorkspace({
        designId,
        source: input.source,
        ...(input.files !== undefined ? { files: input.files } : {}),
        ...(input.blobs !== undefined ? { blobs: input.blobs } : {}),
        timestamp: new Date().toISOString(),
      });
      if (input.attach) get().attachImportedFiles(imported, designId);
      get().pushToast({
        variant: 'success',
        title: `Imported ${imported.length} file${imported.length === 1 ? '' : 's'} to workspace`,
      });
      return imported;
    },

    attachImportedFiles(files, targetDesignId) {
      const next = files.map((file) => ({
        path: file.path,
        name: file.name,
        size: file.size,
      }));
      set((s) => {
        const ownerId = targetDesignId !== undefined ? targetDesignId : s.currentDesignId;
        if (ownerId === null) {
          return { inputFiles: uniqueFiles([...s.inputFiles, ...next]) };
        }
        if (
          s.currentDesignId !== ownerId &&
          s.designs.length > 0 &&
          !s.designs.some((design) => design.id === ownerId)
        ) {
          return {};
        }
        const baseFiles =
          s.currentDesignId === ownerId ? s.inputFiles : (s.inputFilesByDesign[ownerId] ?? []);
        const merged = uniqueFiles([...baseFiles, ...next]);
        return {
          inputFilesByDesign: { ...s.inputFilesByDesign, [ownerId]: merged },
          ...(s.currentDesignId === ownerId ? { inputFiles: merged } : {}),
        };
      });
    },

    useImportedFileInPrompt(path) {
      const designId = get().currentDesignId;
      const design = designId === null ? null : get().designs.find((item) => item.id === designId);
      const workspacePath = design?.workspacePath;
      if (!workspacePath) return;
      const normalizedWorkspace = workspacePath.replace(/[\\/]+$/, '');
      const normalizedPath = path.replace(/^[/\\]+/, '');
      const absolutePath = `${normalizedWorkspace}/${normalizedPath}`;
      get().attachImportedFiles(
        [
          {
            path: normalizedPath,
            absolutePath,
            name: normalizedPath.split(/[\\/]/).pop() || normalizedPath,
            size: 0,
            mediaType: 'application/octet-stream',
            kind: 'reference',
            source: 'workspace',
          },
        ],
        designId,
      );
    },

    removeInputFile(path) {
      set((s) => {
        const remaining = s.inputFiles.filter((file) => file.path !== path);
        if (s.currentDesignId === null) return { inputFiles: remaining };
        const nextByDesign = { ...s.inputFilesByDesign };
        if (remaining.length > 0) {
          nextByDesign[s.currentDesignId] = remaining;
        } else {
          delete nextByDesign[s.currentDesignId];
        }
        return { inputFiles: remaining, inputFilesByDesign: nextByDesign };
      });
    },

    clearInputFiles() {
      set((s) => {
        if (s.currentDesignId === null) return { inputFiles: [] };
        const nextByDesign = { ...s.inputFilesByDesign };
        delete nextByDesign[s.currentDesignId];
        return { inputFiles: [], inputFilesByDesign: nextByDesign };
      });
    },

    setReferenceUrl(value) {
      set((s) => {
        if (s.currentDesignId === null) return { referenceUrl: value };
        const nextByDesign = { ...s.referenceUrlByDesign };
        if (value.length > 0) {
          nextByDesign[s.currentDesignId] = value;
        } else {
          delete nextByDesign[s.currentDesignId];
        }
        return { referenceUrl: value, referenceUrlByDesign: nextByDesign };
      });
    },

    clearError() {
      set({ errorMessage: null });
    },

    selectCanvasElement(selection) {
      set({ selectedElement: selection });
    },

    clearCanvasElement() {
      set({ selectedElement: null, commentBubble: null, liveRects: {} });
    },

    setPreviewZoom(zoom) {
      set({ previewZoom: zoom, previewZoomMode: 'manual' });
    },

    setPreviewZoomFit(zoom) {
      set({ previewZoom: zoom, previewZoomMode: 'fit' });
    },

    setPreviewZoomMode(mode) {
      set({ previewZoomMode: mode });
    },

    setPreviewFullscreen(previewFullscreen) {
      set({ previewFullscreen });
    },

    setInteractionMode(mode: InteractionMode) {
      if (mode === 'default') {
        set({ interactionMode: mode, selectedElement: null, commentBubble: null });
      } else {
        set({ interactionMode: mode });
      }
    },

    setTheme(theme) {
      applyThemeClass(theme);
      persistTheme(theme);
      set({ theme });
    },

    toggleTheme() {
      const next: Theme = get().theme === 'dark' ? 'light' : 'dark';
      get().setTheme(next);
    },

    setView(view: AppView) {
      const prev = get().view;
      set({
        view,
        previousView: prev === view ? get().previousView : prev,
        ...(view !== 'workspace'
          ? {
              previewFullscreen: false,
              interactionMode: 'default' as const,
              selectedElement: null,
              commentBubble: null,
            }
          : {}),
      });
    },

    openSettingsTab(tab: SettingsTab) {
      const prev = get().view;
      set({
        view: 'settings',
        previousView: prev === 'settings' ? get().previousView : prev,
        settingsTab: tab,
        previewFullscreen: false,
        interactionMode: 'default',
        selectedElement: null,
        commentBubble: null,
      });
    },

    clearSettingsTab() {
      set({ settingsTab: null });
    },

    setHubTab(tab: HubTab) {
      set({ hubTab: tab });
    },

    setPreviewViewport(viewport: PreviewViewport) {
      set({ previewViewport: viewport });
    },

    setSidebarCollapsed(collapsed: boolean) {
      set({ sidebarCollapsed: collapsed });
    },

    openCanvasFileTab(path: string) {
      set((s) => {
        const result = openFileTab(s.canvasTabs, path);
        return {
          canvasTabs: result.tabs,
          activeCanvasTab: result.index,
          canvasTabsRevision: s.canvasTabsRevision + 1,
          ...(result.index !== s.activeCanvasTab
            ? {
                previewFullscreen: false,
                selectedElement: null,
                commentBubble: null,
                liveRects: {},
              }
            : {}),
        };
      });
    },

    closeCanvasTab(index: number) {
      set((s) => {
        const result = closeTabAt(s.canvasTabs, s.activeCanvasTab, index);
        return {
          canvasTabs: result.tabs,
          activeCanvasTab: result.activeIndex,
          canvasTabsRevision: s.canvasTabsRevision + 1,
          ...(index === s.activeCanvasTab
            ? {
                previewFullscreen: false,
                selectedElement: null,
                commentBubble: null,
                liveRects: {},
              }
            : {}),
        };
      });
    },

    setActiveCanvasTab(index: number) {
      set((s) => {
        if (index < 0 || index >= s.canvasTabs.length) return {};
        return {
          activeCanvasTab: index,
          canvasTabsRevision: s.canvasTabsRevision + 1,
          ...(index !== s.activeCanvasTab
            ? {
                previewFullscreen: false,
                selectedElement: null,
                commentBubble: null,
                liveRects: {},
              }
            : {}),
        };
      });
    },

    resetCanvasTabs() {
      set((s) => ({
        previewFullscreen: false,
        canvasTabs: DEFAULT_CANVAS_TABS,
        activeCanvasTab: 0,
        canvasTabsRevision: s.canvasTabsRevision + 1,
        selectedElement: null,
        commentBubble: null,
        liveRects: {},
      }));
    },
  };
});
