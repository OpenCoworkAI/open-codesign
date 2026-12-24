import { useT } from '@open-codesign/i18n';
import {
  buildInteractivePreviewDocument,
  INTERACTIVE_PREVIEW_SANDBOX,
  isRenderablePath,
  needsVideoRuntime,
  prepareInteractivePreviewHotSwap,
  type SourceEditSelection,
  type VideoConfigMeta,
  type VideoMetaMessage,
  type VideoStageEntry,
  type VideoStagesMessage,
  type VideoStateMessage,
} from '@open-codesign/runtime';
import {
  type CommentRow,
  type CommentVideoAnchor,
  DEFAULT_SOURCE_ENTRY,
  type DesignMdBodySection,
  type DesignMdFrontmatter,
  inspectTweakSource,
  LEGACY_SOURCE_ENTRY,
  type PreviewMode,
  parseDesignMd,
  type SourceEditAstHandoffContext,
  type SourceEditElementSnapshot,
  type SourceEditOperation,
  type SourceEditTarget,
  serializeDesignMd,
} from '@open-codesign/shared';
import {
  ChevronRight,
  ExternalLink,
  FileCode2,
  FileText,
  Folder,
  FolderOpen,
  Globe2,
  RefreshCw,
} from 'lucide-react';
import {
  type AnchorHTMLAttributes,
  type ChangeEvent,
  type KeyboardEvent,
  lazy,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { PreviewDetectResult, WorkspaceDocumentPreviewResult } from '../../../preload';
import {
  type DesignFileEntry,
  type DesignFileKind,
  type DesignFileSource,
  useDesignFiles,
  useLazyDesignFileTree,
} from '../hooks/useDesignFiles';
import { usePreviewErrorLifecycle } from '../hooks/usePreviewErrorLifecycle';
import type { FileTreeNode } from '../lib/file-tree';
import { classifyMarkdownHref } from '../lib/markdown-links';
import { workspacePathComparisonKey } from '../lib/workspace-path';
import { handlePreviewFullscreenEscape } from '../preview/fullscreen';
import {
  formatIframeError,
  handlePreviewMessage,
  isTrustedPreviewMessageSource,
  type PreviewMessageHandlers,
  postClearPinToPreviewWindow,
  postModeToPreviewWindow,
  postPinSelectorToPreviewWindow,
  postScrollToStageToPreviewWindow,
  postSourceEditAncestorToPreviewWindow,
  postSourceEditHudStateToPreviewWindow,
  postSourceEditPreviewToPreviewWindow,
  postSourceEditRestoreToPreviewWindow,
  postVideoCommandToPreviewWindow,
  requestSourceEditHotSwap,
  requestSourceEditValidation,
  type SourceEditAncestor,
  type SourceEditInlineEditRequestMessage,
  stablePreviewSourceKey,
} from '../preview/helpers';
import {
  type SourceEditPickedElement,
  useWorkspaceSourceEdit,
} from '../preview/useWorkspaceSourceEdit';
import {
  readWorkspacePreviewSource,
  resolveDesignPreviewSource,
} from '../preview/workspace-source';
import { sameCommentVideoTarget, useCodesignStore } from '../store';
import { PinOverlay } from './comment/PinOverlay';
import { CanvasFloatingToolbar } from './inspector/CanvasFloatingToolbar';
import { ElementInspector } from './inspector/ElementInspector';
import type { PreviewDraft } from './inspector/element-model';
import { InlineTextOverlay, type InlineTextRequest } from './inspector/InlineTextOverlay';
import { InspectorRail, PageColorsSection } from './inspector/InspectorPanel';
import { buildPalette, colorKey, designMdColors, tweakColorTokens } from './inspector/palette';
import { toNativeColorInputValue } from './TweakPanel.inputs';
import {
  applyVideoStageState,
  buildCommentVideoAnchorFromSelection,
  isCommentPinVisibleAtVideoFrame,
  isFullVideoStage,
  nextPlaybackRate,
  resolveActiveVideoStage,
  resolveCommentStage,
  stageIdOf,
  upsertVideoStageMeta,
  type VideoPlaybackSnapshot,
  type VideoTimelineCommentMarker,
  VideoTransportBar,
} from './VideoTransportBar';

export { resolveReferencedWorkspacePreviewPath } from '../preview/workspace-source';

const TweakPanel = lazy(() => import('./TweakPanel').then((m) => ({ default: m.TweakPanel })));

const FILE_BROWSER_WIDTH_STORAGE_KEY = 'open-codesign:file-browser-width';
const FILE_BROWSER_DEFAULT_WIDTH = 360;
const FILE_BROWSER_MIN_WIDTH = 260;
const FILE_BROWSER_MAX_WIDTH = 720;

export function clampFileBrowserWidth(width: number, viewportWidth = 1280): number {
  const maxWidth = Math.max(
    FILE_BROWSER_MIN_WIDTH,
    Math.min(FILE_BROWSER_MAX_WIDTH, Math.round(viewportWidth * 0.55)),
  );
  return Math.min(Math.max(Math.round(width), FILE_BROWSER_MIN_WIDTH), maxWidth);
}

function initialFileBrowserWidth(): number {
  if (typeof window === 'undefined') return FILE_BROWSER_DEFAULT_WIDTH;
  try {
    const raw = window.localStorage.getItem(FILE_BROWSER_WIDTH_STORAGE_KEY);
    const parsed = raw === null ? Number.NaN : Number.parseInt(raw, 10);
    return clampFileBrowserWidth(
      Number.isFinite(parsed) ? parsed : FILE_BROWSER_DEFAULT_WIDTH,
      window.innerWidth,
    );
  } catch {
    return clampFileBrowserWidth(FILE_BROWSER_DEFAULT_WIDTH, window.innerWidth);
  }
}

function truncatePath(path: string, maxLength = 40): string {
  if (path.length <= maxLength) return path;
  const start = path.substring(0, maxLength / 2 - 2);
  const end = path.substring(path.length - maxLength / 2 + 2);
  return `${start}…${end}`;
}

const APP_WORKSPACE_ROOT_FILES = new Set([
  'angular.json',
  'astro.config.cjs',
  'astro.config.js',
  'astro.config.mjs',
  'astro.config.ts',
  'next.config.cjs',
  'next.config.js',
  'next.config.mjs',
  'next.config.ts',
  'nuxt.config.js',
  'nuxt.config.mjs',
  'nuxt.config.ts',
  'parcel.config.js',
  'remix.config.js',
  'remix.config.ts',
  'svelte.config.js',
  'svelte.config.ts',
  'vite.config.js',
  'vite.config.mjs',
  'vite.config.ts',
  'webpack.config.js',
  'webpack.config.ts',
]);

export function normalizeConnectedPreviewUrlInput(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  const withScheme = /^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(trimmed) ? trimmed : `http://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function looksLikeApplicationWorkspace(files: DesignFileEntry[]): boolean {
  return files.some((file) => {
    const normalized = file.path.replaceAll('\\', '/').toLowerCase();
    if (normalized.includes('/')) return false;
    return APP_WORKSPACE_ROOT_FILES.has(normalized);
  });
}

export function effectivePreviewModeForDesign(input: {
  previewMode?: PreviewMode | null | undefined;
  previewUrl?: string | null | undefined;
  files: DesignFileEntry[];
}): PreviewMode {
  const integratedBlocked = looksLikeApplicationWorkspace(input.files);
  if (integratedBlocked && input.previewMode === 'managed-file') return 'none';
  if (input.previewMode) return input.previewMode;
  if (input.previewUrl && input.previewUrl.trim().length > 0) return 'connected-url';
  if (integratedBlocked) return 'none';
  return 'managed-file';
}

const WORKSPACE_MODULE_SCRIPT_RE = /<script\b([^>]*)>/gi;
const MODULE_SCRIPT_TYPE_RE = /\btype\s*=\s*["']module["']/i;
const SCRIPT_SRC_RE = /\bsrc\s*=\s*["']([^"']+)["']/i;

export function htmlRequiresWorkspaceDevServer(source: string): boolean {
  for (const match of source.matchAll(WORKSPACE_MODULE_SCRIPT_RE)) {
    const attributes = match[1] ?? '';
    if (!MODULE_SCRIPT_TYPE_RE.test(attributes)) continue;
    const src = SCRIPT_SRC_RE.exec(attributes)?.[1]?.trim();
    if (!src) continue;
    const normalized = src.replaceAll('\\', '/').replace(/^\.\//, '').toLowerCase();
    if (normalized.startsWith('/src/') || normalized.startsWith('src/')) return true;
  }
  return false;
}

function previewModeLabelKey(mode: PreviewMode): string {
  if (mode === 'connected-url') return 'canvas.workspace.preview.mode.connectedUrlShort';
  if (mode === 'external-app') return 'canvas.workspace.preview.mode.externalAppShort';
  if (mode === 'none') return 'canvas.workspace.preview.mode.offShort';
  return 'canvas.workspace.preview.mode.integratedShort';
}

export function previewModeSummary(input: {
  mode: PreviewMode;
  previewUrl?: string | null | undefined;
  integratedPreviewBlocked?: boolean;
}): { key: string; options?: Record<string, string> } {
  if (input.mode === 'connected-url') {
    const url = input.previewUrl?.trim();
    return url
      ? { key: 'canvas.workspace.preview.summary.connected', options: { url } }
      : { key: 'canvas.workspace.preview.summary.waitingUrl' };
  }
  if (input.mode === 'external-app') {
    const url = input.previewUrl?.trim();
    return url
      ? { key: 'canvas.workspace.preview.summary.externalWithUrl', options: { url } }
      : { key: 'canvas.workspace.preview.summary.external' };
  }
  if (input.mode === 'none') {
    return input.integratedPreviewBlocked
      ? { key: 'canvas.workspace.preview.summary.integratedBlocked' }
      : { key: 'canvas.workspace.preview.summary.off' };
  }
  return { key: 'canvas.workspace.preview.summary.integrated' };
}

export function detectedPreviewTarget(
  result: PreviewDetectResult,
): { mode: 'connected-url' | 'external-app'; url: string } | null {
  const nativeCandidate = result.candidates.find(
    (candidate) => candidate.status === 'native-runtime-required',
  );
  if (nativeCandidate) return { mode: 'external-app', url: nativeCandidate.url };
  if (result.found && result.url) return { mode: 'connected-url', url: result.url };
  return null;
}

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function MarkdownLink({
  href,
  children,
  node: _node,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { node?: unknown }) {
  const action = classifyMarkdownHref(href);

  if (action.kind === 'anchor') {
    return (
      <a {...props} href={action.href}>
        {children}
      </a>
    );
  }

  if (action.kind === 'external') {
    const handleClick = (event: ReactMouseEvent<HTMLAnchorElement>) => {
      event.preventDefault();
      void window.codesign?.openExternal?.(action.url).catch(() => undefined);
    };

    return (
      <a {...props} href={action.url} rel={props.rel ?? 'noreferrer'} onClick={handleClick}>
        {children}
      </a>
    );
  }

  return <span>{children}</span>;
}

function WorkspaceSection({ files }: { files: DesignFileEntry[] }) {
  const t = useT();
  const currentDesignId = useCodesignStore((s) => s.currentDesignId);
  const designs = useCodesignStore((s) => s.designs);
  const isGenerating = useCodesignStore((s) => s.isGenerating);
  const generatingDesignId = useCodesignStore((s) => s.generatingDesignId);
  const requestWorkspaceRebind = useCodesignStore((s) => s.requestWorkspaceRebind);
  const [picking, setPicking] = useState(false);
  const [folderExists, setFolderExists] = useState<boolean | null>(null);
  const [previewModeInput, setPreviewModeInput] = useState<PreviewMode>('managed-file');
  const [previewUrlInput, setPreviewUrlInput] = useState('');
  const [savingPreview, setSavingPreview] = useState(false);
  const [detectingPreview, setDetectingPreview] = useState(false);
  const [detectResult, setDetectResult] = useState<PreviewDetectResult | null>(null);
  const [previewOptionsOpen, setPreviewOptionsOpen] = useState(false);
  const previewOptionsId = useId();
  const autoDetectDesignRef = useRef<string | null>(null);

  const currentDesign = designs.find((d) => d.id === currentDesignId);
  const workspacePath = currentDesign?.workspacePath ?? null;
  const isCurrentDesignGenerating = isGenerating && generatingDesignId === currentDesignId;
  const disabled = picking || isCurrentDesignGenerating;
  const integratedPreviewBlocked = looksLikeApplicationWorkspace(files);
  const savedPreviewMode = currentDesign?.previewMode ?? null;
  const savedPreviewUrl = currentDesign?.previewUrl ?? '';
  const effectivePreviewMode = effectivePreviewModeForDesign({
    previewMode: savedPreviewMode,
    previewUrl: savedPreviewUrl,
    files,
  });
  const previewSummary = previewModeSummary({
    mode: effectivePreviewMode,
    previewUrl: savedPreviewUrl,
    integratedPreviewBlocked,
  });
  const previewSummaryText = t(previewSummary.key, previewSummary.options);
  const previewConfigured = Boolean(savedPreviewMode || savedPreviewUrl);
  const previewNeedsUrl =
    previewModeInput === 'connected-url' || previewModeInput === 'external-app';
  const normalizedPreviewUrl = normalizeConnectedPreviewUrlInput(previewUrlInput);
  const previewUrlInvalid =
    previewNeedsUrl && previewUrlInput.trim().length > 0 && !normalizedPreviewUrl;

  useEffect(() => {
    if (!workspacePath || !currentDesignId) {
      setFolderExists(null);
      return;
    }
    window.codesign?.snapshots
      .checkWorkspaceFolder?.(currentDesignId)
      .then((r) => setFolderExists(r.exists))
      .catch((err) => {
        setFolderExists(null);
        useCodesignStore.getState().pushToast({
          variant: 'error',
          title: t('canvas.workspace.updateFailed'),
          description: err instanceof Error ? err.message : t('errors.unknown'),
        });
      });
  }, [currentDesignId, workspacePath, t]);

  useEffect(() => {
    setPreviewModeInput(effectivePreviewMode);
    setPreviewUrlInput(savedPreviewUrl);
    setDetectResult(null);
  }, [effectivePreviewMode, savedPreviewUrl]);

  const refreshDesigns = useCallback(async () => {
    const updated = await window.codesign?.snapshots.listDesigns?.();
    if (updated) useCodesignStore.setState({ designs: updated });
  }, []);

  const savePreviewMode = useCallback(
    async (mode: PreviewMode, rawUrl = previewUrlInput, options: { quiet?: boolean } = {}) => {
      if (!currentDesignId || !window.codesign?.snapshots.updatePreview) return;
      const trimmedUrl = rawUrl.trim();
      const normalizedUrl =
        mode === 'connected-url' || mode === 'external-app'
          ? normalizeConnectedPreviewUrlInput(trimmedUrl)
          : null;
      if (mode === 'connected-url' && normalizedUrl === null) {
        if (!options.quiet) {
          useCodesignStore.getState().pushToast({
            variant: 'error',
            title: t('canvas.workspace.preview.saveFailed'),
            description: t('canvas.workspace.preview.urlRequired'),
          });
        }
        return;
      }
      if (mode === 'external-app' && trimmedUrl.length > 0 && normalizedUrl === null) {
        if (!options.quiet) {
          useCodesignStore.getState().pushToast({
            variant: 'error',
            title: t('canvas.workspace.preview.saveFailed'),
            description: t('canvas.workspace.preview.urlInvalid'),
          });
        }
        return;
      }
      try {
        setSavingPreview(true);
        await window.codesign.snapshots.updatePreview(currentDesignId, mode, normalizedUrl);
        await refreshDesigns();
      } catch (err) {
        if (!options.quiet) {
          useCodesignStore.getState().pushToast({
            variant: 'error',
            title: t('canvas.workspace.preview.saveFailed'),
            description: err instanceof Error ? err.message : t('errors.unknown'),
          });
        }
      } finally {
        setSavingPreview(false);
      }
    },
    [currentDesignId, previewUrlInput, refreshDesigns, t],
  );

  async function handlePreviewModeChange(event: ChangeEvent<HTMLSelectElement>) {
    const nextMode = event.currentTarget.value as PreviewMode;
    const safeMode = nextMode === 'managed-file' && integratedPreviewBlocked ? 'none' : nextMode;
    setPreviewModeInput(safeMode);
    setDetectResult(null);
    if (safeMode === 'connected-url' && !normalizeConnectedPreviewUrlInput(previewUrlInput)) return;
    await savePreviewMode(safeMode, previewUrlInput);
  }

  async function handlePreviewUrlApply() {
    await savePreviewMode(previewModeInput, previewUrlInput);
  }

  async function handlePreviewUrlKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return;
    event.currentTarget.blur();
    await handlePreviewUrlApply();
  }

  const handleDetectPreview = useCallback(
    async (options: { quiet?: boolean } = {}) => {
      if (!currentDesignId || !window.codesign?.snapshots.detectPreview) return;
      try {
        setDetectingPreview(true);
        if (!options.quiet) setDetectResult(null);
        const result = await window.codesign.snapshots.detectPreview(currentDesignId);
        if (!options.quiet) setDetectResult(result);
        const target = detectedPreviewTarget(result);
        if (target) {
          setPreviewModeInput(target.mode);
          setPreviewUrlInput(target.url);
          await savePreviewMode(target.mode, target.url, { quiet: options.quiet === true });
          return;
        }
        if (!options.quiet) {
          useCodesignStore.getState().pushToast({
            variant: 'info',
            title: t('canvas.workspace.preview.detectNone'),
            description: result.message,
          });
        }
      } catch (err) {
        if (!options.quiet) {
          useCodesignStore.getState().pushToast({
            variant: 'error',
            title: t('canvas.workspace.preview.detectFailed'),
            description: err instanceof Error ? err.message : t('errors.unknown'),
          });
        }
      } finally {
        setDetectingPreview(false);
      }
    },
    [currentDesignId, savePreviewMode, t],
  );

  useEffect(() => {
    if (!currentDesignId) return;
    if (!integratedPreviewBlocked) return;
    if (savedPreviewMode || savedPreviewUrl) return;
    if (autoDetectDesignRef.current === currentDesignId) return;
    autoDetectDesignRef.current = currentDesignId;
    void handleDetectPreview({ quiet: true });
  }, [
    currentDesignId,
    handleDetectPreview,
    integratedPreviewBlocked,
    savedPreviewMode,
    savedPreviewUrl,
  ]);

  async function handlePickWorkspace() {
    if (!window.codesign?.snapshots.pickWorkspaceFolder) return;
    if (isCurrentDesignGenerating) {
      useCodesignStore
        .getState()
        .pushToast({ variant: 'info', title: t('canvas.workspace.busyGenerating') });
      return;
    }
    try {
      setPicking(true);
      const path = await window.codesign.snapshots.pickWorkspaceFolder();
      if (path && currentDesign && currentDesignId) {
        if (
          currentDesign.workspacePath &&
          workspacePathComparisonKey(currentDesign.workspacePath) !==
            workspacePathComparisonKey(path)
        ) {
          requestWorkspaceRebind(currentDesign, path);
        } else if (!currentDesign.workspacePath) {
          try {
            await window.codesign.snapshots.updateWorkspace(currentDesignId, path, false);
            const updated = await window.codesign.snapshots.listDesigns();
            useCodesignStore.setState({ designs: updated });
          } catch (err) {
            useCodesignStore.getState().pushToast({
              variant: 'error',
              title: t('canvas.workspace.updateFailed'),
              description: err instanceof Error ? err.message : t('errors.unknown'),
            });
          }
        }
      }
    } finally {
      setPicking(false);
    }
  }

  async function handleOpenWorkspace() {
    if (!currentDesignId || !window.codesign?.snapshots.openWorkspaceFolder) return;
    try {
      await window.codesign.snapshots.openWorkspaceFolder(currentDesignId);
    } catch (err) {
      useCodesignStore.getState().pushToast({
        variant: 'error',
        title: t('canvas.workspace.updateFailed'),
        description: err instanceof Error ? err.message : t('errors.unknown'),
      });
    }
  }

  return (
    <div className="codesign-workspace-section border-b border-[var(--color-border-muted)] px-[var(--space-4)] py-[var(--space-2)]">
      <div className="codesign-workspace-summary flex min-w-0 flex-wrap items-center gap-[var(--space-2)]">
        <div className="flex min-w-0 flex-[1_1_14rem] items-center gap-[var(--space-2)]">
          <span className="shrink-0 text-[var(--text-sm)] font-medium text-[var(--color-text-muted)]">
            {t('canvas.workspace.sectionTitle')}
          </span>
          <span
            className="min-w-0 flex-1 truncate text-[var(--text-sm)] text-[var(--color-text-secondary)]"
            title={workspacePath ?? undefined}
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            {workspacePath ? (
              <>
                {truncatePath(workspacePath)}
                {folderExists === false && (
                  <span className="ml-1 text-[var(--color-text-warning,_theme(colors.amber.500))]">
                    !
                  </span>
                )}
              </>
            ) : (
              <span className="text-[var(--color-text-muted)] not-italic">
                {t('canvas.workspace.default')}
              </span>
            )}
          </span>
          <div className="flex shrink-0 items-center gap-[var(--space-1)]">
            <button
              type="button"
              onClick={handlePickWorkspace}
              disabled={disabled}
              className="inline-flex h-[var(--size-control-sm)] items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--color-border)] px-2 text-[var(--text-sm)] text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-surface-hover)] disabled:cursor-not-allowed disabled:opacity-50"
              title={
                isCurrentDesignGenerating
                  ? t('canvas.workspace.busyGenerating')
                  : workspacePath
                    ? t('canvas.workspace.change')
                    : t('canvas.workspace.choose')
              }
            >
              <Folder className="h-3 w-3" aria-hidden />
              {workspacePath ? t('canvas.workspace.change') : t('canvas.workspace.choose')}
            </button>
            {workspacePath && (
              <button
                type="button"
                onClick={handleOpenWorkspace}
                disabled={picking}
                className="inline-flex h-[var(--size-control-sm)] w-[var(--size-control-sm)] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-border)] text-[var(--text-sm)] text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-surface-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                title={t('canvas.workspace.open')}
                aria-label={t('canvas.workspace.open')}
              >
                <FolderOpen className="h-3 w-3" aria-hidden />
              </button>
            )}
          </div>
        </div>

        <div className="flex max-w-full min-w-0 flex-[0_1_auto] items-center gap-[var(--space-1)]">
          <button
            type="button"
            onClick={() => setPreviewOptionsOpen((open) => !open)}
            aria-expanded={previewOptionsOpen}
            aria-controls={previewOptionsId}
            aria-busy={detectingPreview || savingPreview}
            className="inline-flex min-h-[var(--size-control-sm)] min-w-0 items-center gap-[var(--space-2)] rounded-[var(--radius-sm)] border border-[var(--color-border-muted)] bg-[var(--color-surface-raised)] px-[var(--space-2)] py-[var(--space-1)] text-left text-[var(--text-sm)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)]"
            title={
              detectingPreview
                ? t('canvas.workspace.preview.summary.detecting')
                : `${previewSummaryText} · ${previewOptionsOpen ? t('canvas.workspace.preview.actions.hideOptions') : t('canvas.workspace.preview.actions.showOptions')}`
            }
          >
            <span className="shrink-0 text-[var(--color-text-muted)]">
              <Globe2 className="h-3.5 w-3.5" aria-hidden />
            </span>
            <span className="min-w-0 break-words">
              {t('canvas.workspace.preview.label')}
              {' · '}
              {detectingPreview ? (
                t('canvas.workspace.preview.summary.detecting')
              ) : (
                <>
                  {previewConfigured
                    ? t('canvas.workspace.preview.status.saved')
                    : t('canvas.workspace.preview.status.auto')}
                  : {t(previewModeLabelKey(effectivePreviewMode))}
                </>
              )}
            </span>
            <ChevronRight
              className={`h-3.5 w-3.5 shrink-0 transition-transform ${previewOptionsOpen ? 'rotate-90' : ''}`}
              aria-hidden
            />
          </button>
          <button
            type="button"
            onClick={() => handleDetectPreview()}
            disabled={disabled || savingPreview || detectingPreview || !workspacePath}
            className="inline-flex h-[var(--size-control-sm)] shrink-0 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--color-border)] px-2 text-[var(--text-sm)] text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-surface-hover)] disabled:cursor-not-allowed disabled:opacity-50"
            title={
              isCurrentDesignGenerating
                ? t('canvas.workspace.busyGenerating')
                : detectingPreview
                  ? t('canvas.workspace.preview.summary.detecting')
                  : t('canvas.workspace.preview.detect')
            }
          >
            <RefreshCw
              className={`h-3 w-3 ${detectingPreview ? 'animate-spin' : ''}`}
              aria-hidden
            />
            {t('canvas.workspace.preview.detect')}
          </button>
        </div>
      </div>
      {previewOptionsOpen ? (
        <div
          id={previewOptionsId}
          className="mt-[var(--space-2)] rounded-[var(--radius-md)] border border-[var(--color-border-muted)] p-[var(--space-2)]"
        >
          <div className="grid gap-[var(--space-2)]">
            <p
              className="m-0 text-[var(--text-sm)] leading-[var(--leading-body)] text-[var(--color-text-muted)]"
              title={detectResult?.message ?? previewSummaryText}
            >
              {detectingPreview
                ? t('canvas.workspace.preview.summary.detecting')
                : (detectResult?.message ?? previewSummaryText)}
            </p>
            <label className="grid gap-1 text-[var(--text-sm)] text-[var(--color-text-muted)]">
              {t('canvas.workspace.preview.mode.label')}
              <select
                value={previewModeInput}
                onChange={handlePreviewModeChange}
                disabled={disabled || savingPreview}
                className="h-8 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-background)] px-2 text-[var(--text-sm)] text-[var(--color-text-secondary)] outline-none transition-colors focus:border-[var(--color-accent)] disabled:cursor-not-allowed disabled:opacity-50"
                title={t(previewModeLabelKey(effectivePreviewMode))}
              >
                <option value="managed-file" disabled={integratedPreviewBlocked}>
                  {t('canvas.workspace.preview.mode.integrated')}
                </option>
                <option value="connected-url">
                  {t('canvas.workspace.preview.mode.connectedUrl')}
                </option>
                <option value="external-app">
                  {t('canvas.workspace.preview.mode.externalApp')}
                </option>
                <option value="none">{t('canvas.workspace.preview.mode.off')}</option>
              </select>
            </label>
            {previewNeedsUrl ? (
              <label className="grid gap-1 text-[var(--text-sm)] text-[var(--color-text-muted)]">
                {t('canvas.workspace.preview.urlLabel')}
                <div className="flex min-w-0 items-center gap-[var(--space-1)]">
                  <input
                    value={previewUrlInput}
                    onChange={(event) => setPreviewUrlInput(event.currentTarget.value)}
                    onBlur={() => {
                      if (previewModeInput === 'external-app' || normalizedPreviewUrl) {
                        void handlePreviewUrlApply();
                      }
                    }}
                    onKeyDown={handlePreviewUrlKeyDown}
                    placeholder={t('canvas.workspace.preview.urlPlaceholder')}
                    disabled={disabled || savingPreview}
                    className={`h-8 min-w-0 flex-1 rounded-[var(--radius-sm)] border bg-[var(--color-background)] px-2 text-[var(--text-sm)] text-[var(--color-text-secondary)] outline-none transition-colors focus:border-[var(--color-accent)] disabled:cursor-not-allowed disabled:opacity-50 ${
                      previewUrlInvalid
                        ? 'border-[var(--color-danger)]'
                        : 'border-[var(--color-border)]'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={handlePreviewUrlApply}
                    disabled={disabled || savingPreview || previewUrlInvalid}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-border)] text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-surface-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                    title={t('canvas.workspace.preview.apply')}
                  >
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </div>
              </label>
            ) : null}
            <p className="m-0 text-[var(--text-sm)] leading-[var(--leading-body)] text-[var(--color-text-muted)]">
              {integratedPreviewBlocked
                ? t('canvas.workspace.preview.hint.appWorkspace')
                : t('canvas.workspace.preview.hint.simpleWorkspace')}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function formatBytes(n: number | undefined): string {
  if (n === undefined) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function isRenderableDesignFileKind(kind: DesignFileKind | undefined): boolean {
  return kind === 'html' || kind === 'jsx' || kind === 'tsx';
}

export type FilePreviewKind =
  | 'runtime'
  | 'markdown'
  | 'text'
  | 'image'
  | 'video'
  | 'audio'
  | 'pdf'
  | 'document'
  | 'unsupported';

const DOCUMENT_PREVIEW_EXTENSIONS = new Set([
  '.doc',
  '.docx',
  '.key',
  '.numbers',
  '.pages',
  '.ppt',
  '.pptx',
  '.rtf',
  '.xls',
  '.xlsx',
]);

const TEXT_PREVIEW_EXTENSIONS = new Set([
  '.cjs',
  '.css',
  '.csv',
  '.html',
  '.htm',
  '.js',
  '.json',
  '.jsx',
  '.log',
  '.md',
  '.markdown',
  '.mjs',
  '.svg',
  '.toml',
  '.ts',
  '.tsx',
  '.txt',
  '.xml',
  '.yaml',
  '.yml',
]);

const TEXT_PREVIEW_BASENAMES = new Set([
  '.env',
  '.gitattributes',
  '.gitignore',
  '.npmrc',
  '.nvmrc',
  'dockerfile',
  'license',
  'makefile',
  'notice',
  'readme',
]);

const UNSUPPORTED_PREVIEW_EXTENSIONS = new Set([
  '.zip',
  '.tar',
  '.gz',
  '.tgz',
  '.rar',
  '.7z',
  '.dmg',
  '.pkg',
  '.app',
  '.exe',
  '.bin',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
]);

function extensionOf(path: string): string {
  const name = path.split('/').pop() ?? path;
  const index = name.lastIndexOf('.');
  return index <= 0 ? '' : name.slice(index).toLowerCase();
}

function basenameOf(path: string): string {
  return (path.split('/').pop() ?? path).toLowerCase();
}

export function isMainDesignSourcePath(path: string): boolean {
  const normalized = path.replaceAll('\\', '/');
  return normalized === DEFAULT_SOURCE_ENTRY || normalized === LEGACY_SOURCE_ENTRY;
}

export function isMarkdownPreviewFile(path: string, kind: DesignFileKind | undefined): boolean {
  const lower = path.toLowerCase();
  return (
    kind === 'markdown' ||
    kind === 'design-system' ||
    lower.endsWith('.md') ||
    lower.endsWith('.markdown')
  );
}

export function previewKindForFile(
  path: string,
  kind: DesignFileKind | undefined,
): FilePreviewKind {
  const ext = extensionOf(path);
  if (kind === 'document' || DOCUMENT_PREVIEW_EXTENSIONS.has(ext)) return 'document';
  if (isRenderableDesignFileKind(kind) || (kind === undefined && isRenderablePath(path))) {
    return 'runtime';
  }
  if (isMarkdownPreviewFile(path, kind)) return 'markdown';
  if (kind === 'image') return 'image';
  if (kind === 'video') return 'video';
  if (kind === 'audio') return 'audio';
  if (kind === 'pdf') return 'pdf';
  if (
    kind === 'text' ||
    kind === 'css' ||
    kind === 'js' ||
    TEXT_PREVIEW_EXTENSIONS.has(ext) ||
    TEXT_PREVIEW_BASENAMES.has(basenameOf(path))
  ) {
    return 'text';
  }
  if (UNSUPPORTED_PREVIEW_EXTENSIONS.has(ext)) return 'unsupported';
  return 'unsupported';
}

export function shouldShowTweakPanelForFile(input: {
  path: string;
  previewKind: FilePreviewKind;
  hasPreviewSource: boolean;
}): boolean {
  return input.hasPreviewSource && input.previewKind === 'runtime';
}

export function shouldEnableWorkspaceFilePreviewInteractions(input: {
  previewKind: FilePreviewKind | null;
}): boolean {
  return input.previewKind === 'runtime';
}

export function shouldUseDesignPreviewResolverForFile(input: {
  path: string;
  previewKind: FilePreviewKind;
  source?: DesignFileSource | undefined;
}): boolean {
  return (
    input.previewKind === 'runtime' &&
    isMainDesignSourcePath(input.path) &&
    input.source === 'preview-html'
  );
}

export function defaultWorkspacePreviewPath(files: DesignFileEntry[]): string | null {
  return (
    files.find((f) => f.path === DEFAULT_SOURCE_ENTRY)?.path ??
    files.find((f) => f.path === LEGACY_SOURCE_ENTRY)?.path ??
    files.find((f) => f.path === 'index.jsx')?.path ??
    files.find((f) => f.path === 'index.tsx')?.path ??
    files.find((f) => isRenderableDesignFileKind(f.kind))?.path ??
    files.find((f) => isMarkdownPreviewFile(f.path, f.kind))?.path ??
    files.find((f) => f.kind === 'document')?.path ??
    files.find((f) => f.kind === 'pdf')?.path ??
    files.find((f) => f.kind === 'image')?.path ??
    files.find((f) => f.kind === 'video')?.path ??
    files.find((f) => f.kind === 'audio')?.path ??
    files.find((f) => previewKindForFile(f.path, f.kind) === 'text')?.path ??
    files[0]?.path ??
    null
  );
}

type WorkspaceFileSelection = { designId: string | null; path: string };

export function workspacePreviewPathForSelection(
  files: DesignFileEntry[],
  designId: string | null,
  selection: WorkspaceFileSelection | null,
): string | null {
  if (selection?.designId === designId && files.some((file) => file.path === selection.path)) {
    return selection.path;
  }
  return defaultWorkspacePreviewPath(files);
}

export function externalAppManagedFallbackPath(input: {
  selectedPath: string | null;
  defaultPath: string | null;
  hasPersistedPreview: boolean;
}): string | null {
  return (
    input.selectedPath ??
    input.defaultPath ??
    (input.hasPersistedPreview ? DEFAULT_SOURCE_ENTRY : null)
  );
}

export function workspaceBaseHrefForFile(input: {
  designId: string | null | undefined;
  workspacePath: string | null | undefined;
  filePath: string | null | undefined;
}): string | undefined {
  if (!input.designId || !input.workspacePath) return undefined;
  const normalizedPath = (input.filePath ?? '').replaceAll('\\', '/');
  const slashIndex = normalizedPath.lastIndexOf('/');
  const dir = slashIndex >= 0 ? normalizedPath.slice(0, slashIndex + 1) : '';
  const encodedDir = dir
    .split('/')
    .filter((segment) => segment.length > 0)
    .map(encodeURIComponent)
    .join('/');
  return `workspace://${input.designId}/${encodedDir}${encodedDir.length > 0 ? '/' : ''}`;
}

function workspaceUrlForFile(input: {
  designId: string | null | undefined;
  filePath: string | null | undefined;
}): string | undefined {
  if (!input.designId || !input.filePath) return undefined;
  const encodedPath = input.filePath
    .replaceAll('\\', '/')
    .split('/')
    .filter((segment) => segment.length > 0)
    .map(encodeURIComponent)
    .join('/');
  if (!encodedPath) return undefined;
  return `workspace://${input.designId}/${encodedPath}`;
}

export type WorkspacePreviewSourceMode =
  | 'read-workspace'
  | 'preview-source-fallback'
  | 'unavailable';

export function chooseWorkspacePreviewSourceMode(input: {
  path: string;
  hasReadApi: boolean;
  hasPreviewSource: boolean;
  preferPreviewSource?: boolean;
}): WorkspacePreviewSourceMode {
  if (
    input.preferPreviewSource === true &&
    input.path === DEFAULT_SOURCE_ENTRY &&
    input.hasPreviewSource
  ) {
    return 'preview-source-fallback';
  }
  if (input.hasReadApi) return 'read-workspace';
  if (input.path === DEFAULT_SOURCE_ENTRY && input.hasPreviewSource)
    return 'preview-source-fallback';
  return 'unavailable';
}

function designFileRevisionKey(file: DesignFileEntry | null | undefined): string | null {
  if (!file) return null;
  return `${file.path}:${file.updatedAt}:${file.size ?? ''}`;
}

export function workspacePreviewDependencyKey(
  files: DesignFileEntry[],
  selectedPath: string,
  sourcePath: string | null | undefined,
): string | null {
  const selected = designFileRevisionKey(files.find((f) => f.path === selectedPath));
  const source =
    sourcePath && sourcePath !== selectedPath
      ? designFileRevisionKey(files.find((f) => f.path === sourcePath))
      : null;
  return [selected, source].filter((part): part is string => part !== null).join('|') || null;
}

interface WorkspacePreviewRequest {
  path: string;
  designId: string | null;
  workspacePath: string | null | undefined;
}

export function isPreviewSourceUsableForSelectedPath(input: {
  request: WorkspacePreviewRequest;
  loadedRequest: WorkspacePreviewRequest | null | undefined;
}): boolean {
  return (
    input.loadedRequest != null &&
    input.loadedRequest.path === input.request.path &&
    input.loadedRequest.designId === input.request.designId &&
    input.loadedRequest.workspacePath === input.request.workspacePath
  );
}

interface WorkspaceFilePreviewProps {
  onFullscreenAvailable?: ((available: boolean) => void) | undefined;
  path: string;
  file?: DesignFileEntry | null | undefined;
  files?: DesignFileEntry[] | null | undefined;
  interactive?: boolean | undefined;
}

interface WorkspaceFilePreviewMessageHandlerInput {
  sourceEditMode?: boolean;
  onSourceEditExit?: () => void;
  onSourceEditSelected?: (
    selection?: SourceEditSelection,
    ancestors?: SourceEditAncestor[],
    element?: SourceEditPickedElement,
  ) => void;
  onInlineEditRequest?: ((msg: SourceEditInlineEditRequestMessage) => void) | undefined;
  onSelectionCleared?: (() => void) | undefined;
  sourcePath?: string | undefined;
  comments?: CommentRow[] | undefined;
  currentSnapshotId?: string | null | undefined;
  getVideoContext?: (() => { meta: VideoConfigMeta | null; frame: number }) | undefined;
  getVideoStages?: (() => readonly VideoStageEntry[]) | undefined;
  onVideoStages?: ((msg: VideoStagesMessage) => void) | undefined;
  onVideoMeta?: ((msg: VideoMetaMessage) => void) | undefined;
  onVideoState?: ((msg: VideoStateMessage) => void) | undefined;
  selectCanvasElement: ReturnType<typeof useCodesignStore.getState>['selectCanvasElement'];
  openCommentBubble: ReturnType<typeof useCodesignStore.getState>['openCommentBubble'];
  applyLiveRects: ReturnType<typeof useCodesignStore.getState>['applyLiveRects'];
  pushIframeError: ReturnType<typeof useCodesignStore.getState>['pushIframeError'];
}

export function findReusableWorkspaceFileCommentForSelector(input: {
  sourcePath?: string | undefined;
  comments: CommentRow[];
  currentSnapshotId: string | null;
  selector: string;
  videoAnchor?: CommentVideoAnchor | undefined;
}): CommentRow | null {
  let fallback: CommentRow | null = null;
  for (let index = input.comments.length - 1; index >= 0; index--) {
    const comment = input.comments[index];
    if (
      comment?.kind === 'edit' &&
      comment.status === 'pending' &&
      comment.selector === input.selector &&
      comment.sourcePath === input.sourcePath &&
      sameCommentVideoTarget(comment.videoAnchor, input.videoAnchor)
    ) {
      if (input.currentSnapshotId !== null && comment.snapshotId === input.currentSnapshotId) {
        return comment;
      }
      fallback ??= comment;
    }
  }
  return fallback;
}

export function createWorkspaceFilePreviewMessageHandlers({
  sourceEditMode = false,
  onSourceEditExit,
  onSourceEditSelected,
  onInlineEditRequest,
  onSelectionCleared,
  sourcePath,
  comments = [],
  currentSnapshotId = null,
  getVideoContext,
  getVideoStages,
  onVideoStages,
  onVideoMeta,
  onVideoState,
  selectCanvasElement,
  openCommentBubble,
  applyLiveRects,
  pushIframeError,
}: WorkspaceFilePreviewMessageHandlerInput): PreviewMessageHandlers {
  return {
    onPreviewEscape: sourceEditMode ? () => onSourceEditExit?.() : handlePreviewFullscreenEscape,
    onSelectionCleared: () => onSelectionCleared?.(),
    ...(onInlineEditRequest ? { onInlineEditRequest } : {}),
    ...(onVideoStages ? { onVideoStages } : {}),
    ...(onVideoMeta ? { onVideoMeta } : {}),
    ...(onVideoState ? { onVideoState } : {}),
    onElementSelected: (msg) => {
      if (sourceEditMode) {
        onSourceEditSelected?.(msg.sourceEdit, msg.sourceEditAncestors ?? [], {
          selector: msg.selector,
          tag: msg.tag,
          outerHTML: msg.outerHTML,
          rect: msg.rect,
          ...(typeof msg.parentOuterHTML === 'string' && msg.parentOuterHTML.length > 0
            ? { parentOuterHTML: msg.parentOuterHTML }
            : {}),
          ...(msg.elementSnapshot !== undefined ? { elementSnapshot: msg.elementSnapshot } : {}),
          ...(msg.stageId !== undefined ? { stageId: msg.stageId } : {}),
          ...(msg.stageName !== undefined ? { stageName: msg.stageName } : {}),
          ...(msg.videoFrame !== undefined ? { videoFrame: msg.videoFrame } : {}),
          ...(msg.sequenceName !== undefined ? { sequenceName: msg.sequenceName } : {}),
          ...(msg.sequenceFrom !== undefined ? { sequenceFrom: msg.sequenceFrom } : {}),
          ...(msg.sequenceDurationInFrames !== undefined
            ? { sequenceDurationInFrames: msg.sequenceDurationInFrames }
            : {}),
        });
        return;
      }
      const stagesFromRef = getVideoStages?.();
      const legacyCtx = !stagesFromRef ? getVideoContext?.() : undefined;
      const effectiveStages: readonly VideoStageEntry[] =
        stagesFromRef ??
        (legacyCtx?.meta
          ? [
              {
                meta: legacyCtx.meta,
                state: {
                  frame: legacyCtx.frame,
                  playing: false,
                  rate: 1,
                  loop: legacyCtx.meta.loop,
                },
              },
            ]
          : []);
      const videoAnchor = buildCommentVideoAnchorFromSelection(effectiveStages, {
        stageId: msg.stageId,
        stageName: msg.stageName,
        videoFrame: msg.videoFrame,
        sequenceName: msg.sequenceName,
        sequenceFrom: msg.sequenceFrom,
        sequenceDurationInFrames: msg.sequenceDurationInFrames,
      });
      selectCanvasElement({
        ...(sourcePath ? { sourcePath } : {}),
        selector: msg.selector,
        tag: msg.tag,
        outerHTML: msg.outerHTML,
        rect: msg.rect,
      });
      const existingComment = findReusableWorkspaceFileCommentForSelector({
        comments,
        currentSnapshotId,
        selector: msg.selector,
        sourcePath,
        videoAnchor,
      });
      openCommentBubble({
        ...(sourcePath ? { sourcePath } : {}),
        selector: msg.selector,
        tag: msg.tag,
        outerHTML: msg.outerHTML,
        rect: msg.rect,
        ...(existingComment
          ? { existingCommentId: existingComment.id, initialText: existingComment.text }
          : {}),
        ...(typeof msg.parentOuterHTML === 'string' && msg.parentOuterHTML.length > 0
          ? { parentOuterHTML: msg.parentOuterHTML }
          : {}),
        ...(videoAnchor ? { videoAnchor } : {}),
      });
    },
    onElementRects: (msg) => applyLiveRects(msg.entries),
    onIframeError: (msg) =>
      pushIframeError(formatIframeError(msg.kind, msg.message, msg.source, msg.lineno)),
  };
}

interface WorkspacePreviewSource {
  workspaceDesignId?: string;
  content: string;
  path: string;
}

export function workspacePreviewSourceStableKey(source: WorkspacePreviewSource | null): string {
  if (!source) return '';
  return `${source.path}:${stablePreviewSourceKey(source.content)}`;
}

const HANDOFF_EXCERPT_MAX_CHARS = 500;
const HANDOFF_COMPUTED_STYLE_KEYS = [
  'color',
  'backgroundColor',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'lineHeight',
  'padding',
  'margin',
  'gap',
  'display',
  'flexDirection',
  'borderRadius',
] as const;

function lineColAtOffset(source: string, offset: number): { line: number; col: number } {
  const bounded = Math.max(0, Math.min(offset, source.length));
  let line = 1;
  let lastBreak = -1;
  for (let i = 0; i < bounded; i++) {
    if (source.charCodeAt(i) === 10) {
      line++;
      lastBreak = i;
    }
  }
  return { line, col: bounded - lastBreak };
}

export function buildSourceEditAstHandoffContext(input: {
  source: string;
  selection: SourceEditTarget | null;
  elementSnapshot?: SourceEditElementSnapshot | null;
  ancestors?: readonly SourceEditAncestor[];
}): SourceEditAstHandoffContext | undefined {
  const { source, selection, elementSnapshot } = input;
  if (!selection || source.length === 0) return undefined;

  const loc = selection.sourceLocation;
  const startPos = loc
    ? { line: loc.startLine, col: loc.startCol }
    : lineColAtOffset(source, selection.start);
  const endPos = loc
    ? { line: loc.endLine, col: loc.endCol }
    : lineColAtOffset(source, selection.end);

  const rawExcerpt = source.slice(
    Math.max(0, selection.start),
    Math.min(source.length, selection.end),
  );
  const sourceExcerpt =
    rawExcerpt.length > HANDOFF_EXCERPT_MAX_CHARS
      ? `${rawExcerpt.slice(0, HANDOFF_EXCERPT_MAX_CHARS - 1)}…`
      : rawExcerpt;

  const enclosingComponent = selection.capabilities?.enclosingComponent;
  const mapContext = selection.mapSource
    ? `${selection.mapSource.arrayName}.map(...) (${selection.mapSource.itemCount} items${
        elementSnapshot?.itemIndex !== undefined ? `, item #${elementSnapshot.itemIndex + 1}` : ''
      })`
    : undefined;

  const unsupportedReasons =
    selection.unsupported.length > 0
      ? selection.unsupported.map((item) => item.message || item.reason)
      : undefined;

  const textProvenance =
    selection.textSources && selection.textSources.length > 0
      ? selection.textSources.map((src) =>
          src.textId ? `${src.textId}:${src.origin}` : src.origin,
        )
      : selection.textLayout && selection.textLayout.length > 0
        ? selection.textLayout.map((seg) =>
            seg.kind === 'text'
              ? `literal:${JSON.stringify(seg.value.slice(0, 60))}`
              : seg.kind === 'dynamic'
                ? 'dynamic-expression'
                : `child:${seg.targetId}`,
          )
        : undefined;

  const computedStyles: Partial<Record<string, string>> = {};
  if (elementSnapshot?.computedStyle) {
    for (const key of HANDOFF_COMPUTED_STYLE_KEYS) {
      const val = elementSnapshot.computedStyle[key];
      if (typeof val === 'string' && val.length > 0) {
        computedStyles[key] = val;
      }
    }
  }

  return {
    startLine: startPos.line,
    startCol: startPos.col,
    endLine: endPos.line,
    endCol: endPos.col,
    sourceExcerpt,
    ...(enclosingComponent ? { enclosingComponent } : {}),
    ...(mapContext ? { mapContext } : {}),
    ...(unsupportedReasons ? { unsupportedReasons } : {}),
    ...(textProvenance ? { textProvenance } : {}),
    ...(Object.keys(computedStyles).length > 0 ? { computedStyles } : {}),
  };
}

export function syncPaletteToDesignMdContent(
  existingRaw: string | null,
  palette: readonly { value: string; name: string; source: 'token' | 'design' | 'used' }[],
  designName?: string | null,
): string {
  const fallbackName = designName?.trim() || 'Design System';
  let frontmatter: DesignMdFrontmatter = { name: fallbackName };
  let sections: DesignMdBodySection[] = [];

  if (existingRaw && existingRaw.trim().length > 0) {
    try {
      const parsed = parseDesignMd(existingRaw);
      const fm = parsed.frontmatter;
      frontmatter = {
        name:
          typeof fm['name'] === 'string' && fm['name'].trim().length > 0
            ? fm['name']
            : fallbackName,
      };
      if (typeof fm['version'] === 'string') frontmatter.version = fm['version'];
      if (typeof fm['description'] === 'string') frontmatter.description = fm['description'];
      if (fm['colors'] && typeof fm['colors'] === 'object' && !Array.isArray(fm['colors'])) {
        frontmatter.colors = { ...(fm['colors'] as Record<string, string>) };
      }
      if (
        fm['typography'] &&
        typeof fm['typography'] === 'object' &&
        !Array.isArray(fm['typography'])
      ) {
        frontmatter.typography = fm['typography'] as NonNullable<DesignMdFrontmatter['typography']>;
      }
      if (fm['rounded'] && typeof fm['rounded'] === 'object' && !Array.isArray(fm['rounded'])) {
        frontmatter.rounded = fm['rounded'] as Record<string, string>;
      }
      if (fm['spacing'] && typeof fm['spacing'] === 'object' && !Array.isArray(fm['spacing'])) {
        frontmatter.spacing = fm['spacing'] as Record<string, string | number>;
      }
      if (
        fm['components'] &&
        typeof fm['components'] === 'object' &&
        !Array.isArray(fm['components'])
      ) {
        frontmatter.components = fm['components'] as Record<string, Record<string, string>>;
      }
      sections =
        parsed.bodySections.length > 0
          ? parsed.bodySections
          : parsed.body.trim().length > 0
            ? [{ heading: 'Overview', content: parsed.body.trim() }]
            : [];
    } catch {
      sections = [{ heading: 'Overview', content: existingRaw.trim() }];
    }
  }

  const nextColors: Record<string, string> = { ...(frontmatter.colors ?? {}) };
  const knownKeys = new Set(
    Object.values(nextColors)
      .map((val) => colorKey(val))
      .filter((key): key is string => Boolean(key)),
  );
  let nextIndex = 1;
  const nextUnnamedKey = () => {
    while (`color${nextIndex}` in nextColors) nextIndex++;
    const key = `color${nextIndex}`;
    nextIndex++;
    return key;
  };

  for (const swatch of palette) {
    const hex = toNativeColorInputValue(swatch.value) ?? colorKey(swatch.value);
    if (!hex || knownKeys.has(hex)) continue;
    const trimmedName = swatch.name.trim();
    const desiredName =
      trimmedName.length > 0 && !(trimmedName in nextColors) ? trimmedName : nextUnnamedKey();
    nextColors[desiredName] = hex;
    knownKeys.add(hex);
  }

  frontmatter.colors = nextColors;
  return serializeDesignMd({ frontmatter, sections });
}

export function splitMarkdownFrontmatter(content: string): {
  frontmatter: string | null;
  body: string;
} {
  const normalized = content.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) return { frontmatter: null, body: content };
  const end = normalized.indexOf('\n---', 4);
  if (end < 0) return { frontmatter: null, body: content };
  const afterDelimiter = normalized.slice(end + 4);
  if (afterDelimiter.length > 0 && !afterDelimiter.startsWith('\n')) {
    return { frontmatter: null, body: content };
  }
  return {
    frontmatter: normalized.slice(4, end).trimEnd(),
    body: afterDelimiter.replace(/^\n/, ''),
  };
}

function TextFilePreview({
  content,
  previewKind,
  path,
}: {
  content: string;
  previewKind: FilePreviewKind;
  path: string;
}) {
  const markdown = previewKind === 'markdown' ? splitMarkdownFrontmatter(content) : null;
  return (
    <div className="h-full overflow-auto bg-[var(--color-background)]">
      <div className="mx-auto w-full max-w-[860px] px-[var(--space-8)] py-[var(--space-7)]">
        {markdown ? (
          <article className="codesign-prose rounded-[var(--radius-md)] border border-[var(--color-border-muted)] bg-[var(--color-surface)] px-[var(--space-6)] py-[var(--space-5)] text-[13px] leading-[var(--leading-body)] text-[var(--color-text-primary)] shadow-[var(--shadow-soft)]">
            {markdown.frontmatter ? (
              <details className="codesign-frontmatter">
                <summary>YAML frontmatter</summary>
                <pre>
                  <code>{markdown.frontmatter}</code>
                </pre>
              </details>
            ) : null}
            <ReactMarkdown components={{ a: MarkdownLink }} remarkPlugins={[remarkGfm]}>
              {markdown.body}
            </ReactMarkdown>
          </article>
        ) : (
          <pre
            className="min-h-full overflow-auto whitespace-pre-wrap break-words rounded-[var(--radius-md)] border border-[var(--color-border-muted)] bg-[var(--color-surface)] px-[var(--space-5)] py-[var(--space-4)] text-[12px] leading-[1.65] text-[var(--color-text-primary)] shadow-[var(--shadow-soft)]"
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            {content}
          </pre>
        )}
      </div>
    </div>
  );
}

function documentStatLabel(label: string, t: (key: string) => string): string {
  switch (label) {
    case 'Author':
      return t('canvas.documentPreview.stats.author');
    case 'Pages':
      return t('canvas.documentPreview.stats.pages');
    case 'Slides':
      return t('canvas.documentPreview.stats.slides');
    case 'Words':
      return t('canvas.documentPreview.stats.words');
    case 'Worksheets':
      return t('canvas.documentPreview.stats.worksheets');
    default:
      return label;
  }
}

function documentSectionTitle(title: string, t: (key: string) => string): string {
  if (title === 'Document') return t('canvas.documentPreview.section.document');
  if (title === 'Workbook') return t('canvas.documentPreview.section.workbook');
  return title;
}

function DocumentFilePreview({
  path,
  designId,
}: {
  path: string;
  designId: string | null | undefined;
}) {
  const t = useT();
  const [preview, setPreview] = useState<WorkspaceDocumentPreviewResult | null>(null);
  const [thumbnailDataUrl, setThumbnailDataUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!designId) {
      setPreview(null);
      setThumbnailDataUrl(null);
      setError(t('canvas.documentPreview.unavailable'));
      return;
    }
    const previewApi = window.codesign?.files?.preview;
    if (!previewApi) {
      setPreview(null);
      setThumbnailDataUrl(null);
      setError(t('canvas.documentPreview.unavailable'));
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPreview(null);
    setThumbnailDataUrl(null);
    void previewApi(designId, path)
      .then((result) => {
        if (cancelled) return;
        setPreview(result);
        setThumbnailDataUrl(result.thumbnailDataUrl ?? null);
        setLoading(false);
        const thumbnailApi = window.codesign?.files?.thumbnail;
        if (!thumbnailApi) return;
        void thumbnailApi(designId, path)
          .then((thumbnail) => {
            if (cancelled) return;
            if (thumbnail.thumbnailDataUrl !== null) {
              setThumbnailDataUrl(thumbnail.thumbnailDataUrl);
            }
          })
          .catch(() => {
            // Text extraction is the cross-platform preview. Thumbnail failure
            // should not turn the whole document preview into an error state.
          });
      })
      .catch((err) => {
        if (cancelled) return;
        setPreview(null);
        setThumbnailDataUrl(null);
        setError(err instanceof Error ? err.message : t('canvas.documentPreview.unavailable'));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [designId, path, t]);

  if (loading && preview === null) {
    return (
      <div className="h-full flex items-center justify-center text-[var(--text-sm)] text-[var(--color-text-muted)]">
        {t('canvas.documentPreview.loading')}
      </div>
    );
  }

  if (preview === null) {
    return (
      <div className="h-full flex items-center justify-center text-[var(--text-sm)] text-[var(--color-text-muted)]">
        {error ?? t('canvas.documentPreview.unavailable')}
      </div>
    );
  }

  const hasText = preview.sections.some((section) => section.lines.length > 0);

  return (
    <div className="h-full overflow-hidden bg-[var(--color-background-secondary)]">
      <div className="grid h-full min-h-0 grid-cols-[minmax(320px,42%)_minmax(0,1fr)] max-[980px]:grid-cols-1">
        <aside className="min-h-0 overflow-auto border-r border-[var(--color-border-muted)] bg-[color-mix(in_srgb,var(--color-background)_92%,var(--color-surface))] max-[980px]:border-r-0 max-[980px]:border-b">
          <div className="flex min-h-full flex-col px-[var(--space-7)] py-[var(--space-6)]">
            <div className="mb-[var(--space-4)] flex items-center justify-between gap-[var(--space-3)]">
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-[var(--tracking-label)] text-[var(--color-text-muted)]">
                  {preview.format.toUpperCase()}
                </div>
                <div
                  className="mt-1 truncate text-[12px] text-[var(--color-text-secondary)]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                  title={preview.fileName}
                >
                  {preview.fileName}
                </div>
              </div>
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-border-muted)] bg-[var(--color-surface)] text-[var(--color-accent)] shadow-[var(--shadow-soft)]">
                <FileText className="h-5 w-5" aria-hidden />
              </div>
            </div>

            <div className="flex flex-1 items-start justify-center">
              <div className="w-full max-w-[560px]">
                <div className="relative mx-auto overflow-hidden rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[0_18px_55px_color-mix(in_srgb,var(--color-text-primary)_15%,transparent)]">
                  <div className="aspect-[4/5] max-h-[calc(100vh-230px)] min-h-[360px] w-full max-[980px]:max-h-none max-[980px]:min-h-[300px]">
                    {thumbnailDataUrl ? (
                      <img
                        src={thumbnailDataUrl}
                        alt={t('canvas.documentPreview.thumbnailAlt', { name: preview.fileName })}
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <div className="flex h-full flex-col items-center justify-center gap-[var(--space-4)] px-[var(--space-6)] text-center">
                        <div className="flex h-16 w-16 items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-border-muted)] bg-[var(--color-background-secondary)] text-[var(--color-accent)]">
                          <FileText className="h-8 w-8" aria-hidden />
                        </div>
                        <div className="text-[var(--text-sm)] font-medium text-[var(--color-text-primary)]">
                          {preview.fileName}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
                {preview.stats.length > 0 ? (
                  <div className="mt-[var(--space-4)] grid grid-cols-3 gap-[var(--space-2)] max-[1180px]:grid-cols-2">
                    {preview.stats.slice(0, 6).map((stat) => (
                      <div
                        key={`${stat.label}:${stat.value}`}
                        className="min-w-0 rounded-[var(--radius-sm)] border border-[var(--color-border-muted)] bg-[var(--color-surface)] px-[var(--space-3)] py-[var(--space-2)]"
                      >
                        <div className="truncate text-[10px] uppercase tracking-[var(--tracking-label)] text-[var(--color-text-muted)]">
                          {documentStatLabel(stat.label, t)}
                        </div>
                        <div
                          className="mt-[2px] truncate text-[12px] text-[var(--color-text-primary)]"
                          style={{ fontFamily: 'var(--font-mono)' }}
                          title={stat.value}
                        >
                          {stat.value}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </aside>

        <main className="min-h-0 overflow-auto bg-[var(--color-background)]">
          <article className="mx-auto w-full max-w-[860px] px-[var(--space-8)] py-[var(--space-7)]">
            <header className="mb-[var(--space-6)] border-b border-[var(--color-border-muted)] pb-[var(--space-5)]">
              <div className="mb-[var(--space-2)] text-[10px] uppercase tracking-[var(--tracking-label)] text-[var(--color-text-muted)]">
                {t('canvas.documentPreview.previewLabel')}
              </div>
              <h3 className="m-0 text-[28px] leading-[1.16] text-[var(--color-text-primary)]">
                {preview.title}
              </h3>
            </header>

            {hasText ? (
              <div className="space-y-[var(--space-7)]">
                {preview.sections.map((section) => (
                  <section key={section.title} className="min-w-0">
                    <h4 className="m-0 mb-[var(--space-4)] text-[11px] uppercase tracking-[var(--tracking-label)] text-[var(--color-text-muted)]">
                      {documentSectionTitle(section.title, t)}
                    </h4>
                    <div className="space-y-[var(--space-3)] text-[14px] leading-[1.82] text-[var(--color-text-primary)]">
                      {section.lines.map((line, index) => (
                        <p key={`${section.title}:${index}`} className="m-0 break-words">
                          {line}
                        </p>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            ) : (
              <div className="rounded-[var(--radius-md)] border border-[var(--color-border-muted)] bg-[var(--color-surface)] px-[var(--space-5)] py-[var(--space-4)] text-[13px] text-[var(--color-text-muted)] shadow-[var(--shadow-soft)]">
                {t('canvas.documentPreview.empty')}
              </div>
            )}
          </article>
        </main>
      </div>
    </div>
  );
}

function NativeFilePreview({
  kind,
  path,
  url,
}: {
  kind: FilePreviewKind;
  path: string;
  url: string;
}) {
  if (kind === 'image') {
    return (
      <div className="h-full overflow-auto bg-[var(--color-background-secondary)] p-[var(--space-6)]">
        <div className="flex min-h-full items-center justify-center">
          <img
            src={url}
            alt={path}
            className="max-h-full max-w-full rounded-[var(--radius-md)] border border-[var(--color-border-muted)] bg-[var(--color-surface)] object-contain shadow-[var(--shadow-soft)]"
          />
        </div>
      </div>
    );
  }
  if (kind === 'video') {
    return (
      <div className="h-full overflow-auto bg-[var(--color-background-secondary)] p-[var(--space-6)]">
        <div className="flex min-h-full items-center justify-center">
          {/* biome-ignore lint/a11y/useMediaCaption: workspace file previews cannot assume a caption track exists. */}
          <video
            src={url}
            controls
            className="max-h-full max-w-full rounded-[var(--radius-md)] border border-[var(--color-border-muted)] bg-black shadow-[var(--shadow-soft)]"
          />
        </div>
      </div>
    );
  }
  if (kind === 'audio') {
    return (
      <div className="h-full bg-[var(--color-background-secondary)] p-[var(--space-6)]">
        <div className="flex min-h-full items-center justify-center">
          <div className="w-full max-w-[680px] rounded-[var(--radius-md)] border border-[var(--color-border-muted)] bg-[var(--color-surface)] px-[var(--space-5)] py-[var(--space-4)] shadow-[var(--shadow-soft)]">
            <div
              className="mb-[var(--space-3)] truncate text-[12px] text-[var(--color-text-secondary)]"
              style={{ fontFamily: 'var(--font-mono)' }}
              title={path}
            >
              {path}
            </div>
            {/* biome-ignore lint/a11y/useMediaCaption: workspace file previews cannot assume a caption track exists. */}
            <audio src={url} controls className="w-full" />
          </div>
        </div>
      </div>
    );
  }
  return (
    <iframe
      title={`file-preview-${path}`}
      src={url}
      className="h-full w-full border-0 bg-[var(--color-surface)]"
    />
  );
}

function ConnectedUrlPreview({ url }: { url: string }) {
  const t = useT();
  const [reloadKey, setReloadKey] = useState(0);

  const handleOpenExternal = useCallback(async () => {
    try {
      await window.codesign?.openExternal(url);
    } catch (err) {
      useCodesignStore.getState().pushToast({
        variant: 'error',
        title: t('canvas.workspace.preview.openFailed'),
        description: err instanceof Error ? err.message : t('errors.unknown'),
      });
    }
  }, [t, url]);

  return (
    <div className="relative h-full min-h-0 bg-[var(--color-background-secondary)]">
      <iframe
        key={`${url}:${reloadKey}`}
        title={`connected-preview-${url}`}
        src={url}
        sandbox="allow-forms allow-modals allow-popups allow-same-origin allow-scripts"
        className="block h-full w-full border-0 bg-white"
      />
      <div className="absolute right-[var(--space-3)] top-[var(--space-3)] flex items-center gap-[var(--space-1)]">
        <button
          type="button"
          onClick={() => setReloadKey((value) => value + 1)}
          className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)] shadow-[var(--shadow-soft)] transition-colors hover:bg-[var(--color-surface-hover)]"
          title={t('canvas.workspace.preview.reload')}
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden />
        </button>
        <button
          type="button"
          onClick={handleOpenExternal}
          className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)] shadow-[var(--shadow-soft)] transition-colors hover:bg-[var(--color-surface-hover)]"
          title={t('canvas.workspace.preview.openConnected')}
        >
          <ExternalLink className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
    </div>
  );
}

function NoPreviewPlaceholder() {
  const t = useT();
  return (
    <div className="flex h-full items-center justify-center bg-[var(--color-background-secondary)] px-[var(--space-8)] text-center">
      <div className="max-w-[360px] text-[13px] leading-[var(--leading-body)] text-[var(--color-text-muted)]">
        <Globe2 className="mx-auto mb-[var(--space-3)] h-6 w-6 text-[var(--color-text-muted)]" />
        {t('canvas.workspace.preview.placeholder.off')}
      </div>
    </div>
  );
}

function DevServerRequiredPlaceholder() {
  const t = useT();
  return (
    <div className="flex h-full items-center justify-center bg-[var(--color-background-secondary)] px-[var(--space-8)] text-center">
      <div className="max-w-[420px] text-[13px] leading-[var(--leading-body)] text-[var(--color-text-muted)]">
        <Globe2 className="mx-auto mb-[var(--space-3)] h-6 w-6 text-[var(--color-text-muted)]" />
        {t('canvas.workspace.preview.placeholder.devServerRequired')}
      </div>
    </div>
  );
}

function ExternalAppPreviewPlaceholder({ url }: { url: string | null }) {
  const t = useT();

  const handleOpenExternal = useCallback(async () => {
    if (!url) return;
    try {
      await window.codesign?.openExternal(url);
    } catch (err) {
      useCodesignStore.getState().pushToast({
        variant: 'error',
        title: t('canvas.workspace.preview.openFailed'),
        description: err instanceof Error ? err.message : t('errors.unknown'),
      });
    }
  }, [t, url]);

  return (
    <div className="flex h-full items-center justify-center bg-[var(--color-background-secondary)] px-[var(--space-8)] text-center">
      <div className="max-w-[420px] text-[13px] leading-[var(--leading-body)] text-[var(--color-text-muted)]">
        <ExternalLink className="mx-auto mb-[var(--space-3)] h-6 w-6 text-[var(--color-text-muted)]" />
        <p className="m-0">{t('canvas.workspace.preview.placeholder.external')}</p>
        {url ? (
          <button
            type="button"
            onClick={handleOpenExternal}
            className="mt-[var(--space-4)] inline-flex h-8 items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-[11px] uppercase tracking-[var(--tracking-label)] text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-surface-hover)]"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            {t('canvas.workspace.preview.openConnected')}
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function WorkspaceFilePreview({
  path,
  file,
  files,
  interactive = true,
  onFullscreenAvailable,
}: WorkspaceFilePreviewProps) {
  const t = useT();
  const view = useCodesignStore((s) => s.view);
  const currentDesignId = useCodesignStore((s) => s.currentDesignId);
  const designs = useCodesignStore((s) => s.designs);
  const currentPreviewSource = useCodesignStore((s) => s.previewSource);
  const interactionMode = useCodesignStore((s) => s.interactionMode);
  const pushIframeError = useCodesignStore((s) => s.pushIframeError);
  const selectCanvasElement = useCodesignStore((s) => s.selectCanvasElement);
  const openCommentBubble = useCodesignStore((s) => s.openCommentBubble);
  const applyLiveRects = useCodesignStore((s) => s.applyLiveRects);
  const liveRects = useCodesignStore((s) => s.liveRects);
  const exportActive = useCodesignStore((s) => s.exportActive);
  const comments = useCodesignStore((s) => s.comments);
  const currentSnapshotId = useCodesignStore((s) => s.currentSnapshotId);
  const commentBubble = useCodesignStore((s) => s.commentBubble);
  const previewFullscreen = useCodesignStore((s) => s.previewFullscreen);
  const isGenerating = useCodesignStore((s) => s.isGenerating);
  const generatingDesignId = useCodesignStore((s) => s.generatingDesignId);
  const { files: observedFiles } = useDesignFiles(files ? null : currentDesignId);
  const workspaceFiles = files ?? observedFiles;
  const currentDesign = designs.find((d) => d.id === currentDesignId);
  const currentDesignUpdatedAt = currentDesign?.updatedAt;
  const effectiveFile = file ?? workspaceFiles.find((f) => f.path === path) ?? null;
  const prefersPreviewSource = effectiveFile?.source === 'preview-html';
  const previewKind = previewKindForFile(path, effectiveFile?.kind);
  const renderable = previewKind === 'runtime';
  const useDesignPreviewResolver = shouldUseDesignPreviewResolverForFile({
    path,
    previewKind,
    source: effectiveFile?.source,
  });
  const textPreview = previewKind === 'markdown' || previewKind === 'text';
  const documentPreview = previewKind === 'document';
  const nativePreview =
    previewKind === 'image' ||
    previewKind === 'video' ||
    previewKind === 'audio' ||
    previewKind === 'pdf';
  const previewRequest = useMemo(
    () => ({ path, designId: currentDesignId, workspacePath: currentDesign?.workspacePath }),
    [path, currentDesignId, currentDesign?.workspacePath],
  );
  const [loadedPreview, setLoadedPreview] = useState<{
    source: WorkspacePreviewSource;
    request: WorkspacePreviewRequest;
  } | null>(null);
  const setPreviewSource = useCallback(
    (source: WorkspacePreviewSource | null) =>
      setLoadedPreview(source ? { source, request: previewRequest } : null),
    [previewRequest],
  );
  const previewSource = loadedPreview?.source ?? null;
  const [sourceReadEpoch, setSourceReadEpoch] = useState(0);
  const showTweakPanel =
    interactive &&
    shouldShowTweakPanelForFile({
      path,
      previewKind,
      hasPreviewSource: previewSource !== null,
    });
  const previewDependencyKey = workspacePreviewDependencyKey(
    workspaceFiles,
    path,
    previewSource?.path,
  );
  const [readError, setReadError] = useState<string | null>(null);
  const [sourceReadPending, setSourceReadPending] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const [previewBounds, setPreviewBounds] = useState({ width: 0, height: 0 });
  const previousPreview = useRef<{
    designId: string | null;
    path: string;
    srcDoc: string | null;
  } | null>(null);
  const activePreviewSource = isPreviewSourceUsableForSelectedPath({
    request: previewRequest,
    loadedRequest: loadedPreview?.request,
  })
    ? previewSource
    : null;
  const workspaceDevServerRequired =
    Boolean(activePreviewSource?.path.toLowerCase().endsWith('.html')) &&
    htmlRequiresWorkspaceDevServer(activePreviewSource?.content ?? '');
  const isVideoSource = Boolean(
    activePreviewSource && renderable && needsVideoRuntime(activePreviewSource.content),
  );
  const activePreviewKey = workspacePreviewSourceStableKey(activePreviewSource);
  const [videoStages, setVideoStages] = useState<VideoStageEntry[]>([]);
  const [activeVideoStageId, setActiveVideoStageId] = useState<string | null>(null);
  const [iframeLoadTick, setIframeLoadTick] = useState(0);
  const activeVideoStages = useMemo(
    () => (isVideoSource ? videoStages : []),
    [isVideoSource, videoStages],
  );
  const activeVideoStage = resolveActiveVideoStage(activeVideoStages, activeVideoStageId);
  const activeVideoMeta = activeVideoStage?.meta ?? null;
  const resolvedActiveStageId = activeVideoMeta ? stageIdOf(activeVideoMeta) : null;
  const videoState: VideoPlaybackSnapshot = activeVideoStage?.state ?? {
    frame: 0,
    playing: true,
    rate: 1,
    loop: activeVideoMeta?.loop ?? true,
  };
  const fullVideoStage = activeVideoStages.find((entry) => isFullVideoStage(entry.meta));
  const latestVideoContextRef = useRef<{ meta: VideoConfigMeta | null; frame: number }>({
    meta: fullVideoStage?.meta ?? null,
    frame: fullVideoStage?.state.frame ?? 0,
  });
  latestVideoContextRef.current = {
    meta: fullVideoStage?.meta ?? null,
    frame: fullVideoStage?.state.frame ?? 0,
  };
  const latestVideoStagesRef = useRef<VideoStageEntry[]>(activeVideoStages);
  latestVideoStagesRef.current = activeVideoStages;
  const [rectsMeasured, setRectsMeasured] = useState(false);
  const lastNavigatedBubbleRef = useRef<string | null>(null);
  const pendingRestoreStageFramesRef = useRef<{
    swapKey: string;
    framesByStageId: Record<string, number>;
    expiresAt: number;
  } | null>(null);
  const prevPreviewKeyRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    const prevKey = prevPreviewKeyRef.current;
    prevPreviewKeyRef.current = activePreviewKey;
    setRectsMeasured(false);
    if (!isVideoSource || (prevKey !== undefined && prevKey !== activePreviewKey)) {
      setVideoStages([]);
      setActiveVideoStageId(null);
      pendingRestoreStageFramesRef.current = null;
    }
  }, [isVideoSource, activePreviewKey]);
  useEffect(() => {
    if (
      interactive &&
      renderable &&
      activePreviewSource &&
      isMainDesignSourcePath(activePreviewSource.path) &&
      currentPreviewSource === null
    ) {
      useCodesignStore.getState().setPreviewSource(activePreviewSource.content);
    }
  }, [interactive, renderable, activePreviewSource, currentPreviewSource]);
  const swappedPreviewRef = useRef<{
    swapKey: string;
    baseSrcDoc: string;
    liveHash: string;
  } | null>(null);
  const lastBaseSrcDocRef = useRef<{ swapKey: string; srcDoc: string } | null>(null);
  const unlistedSourcePath =
    activePreviewSource?.workspaceDesignId === currentDesignId &&
    activePreviewSource &&
    !workspaceFiles.some((entry) => entry.path === activePreviewSource.path)
      ? activePreviewSource.path
      : null;

  useEffect(() => {
    const el = previewContainerRef.current;
    if (!el || typeof ResizeObserver !== 'function') return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      setPreviewBounds((prev) =>
        prev.width === rect.width && prev.height === rect.height
          ? prev
          : { width: rect.width, height: rect.height },
      );
    };
    measure();
    const observer = new ResizeObserver(() => measure());
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!currentDesignId || !unlistedSourcePath) return;
    // The lazy tree owns the watcher, but unopened directories have no metadata
    // dependency to refresh a resolved preview source.
    const off = window.codesign?.files?.onChanged?.((event) => {
      if (event.designId !== currentDesignId) return;
      setSourceReadPending(true);
      setSourceReadEpoch((epoch) => epoch + 1);
    });
    return () => {
      off?.();
    };
  }, [currentDesignId, unlistedSourcePath]);

  const previewSwapKeyRef = useRef('');
  const sourceEdit = useWorkspaceSourceEdit({
    designId: currentDesignId,
    selectedPath: path,
    source: activePreviewSource,
    available: interactive && renderable,
    loading: sourceReadPending,
    generating: isGenerating && generatingDesignId === currentDesignId,
    validate: async (request, signal) => {
      const win = iframeRef.current?.contentWindow;
      const result = await requestSourceEditValidation(win, request, { signal });
      return iframeRef.current?.contentWindow === win ? result : null;
    },
    onAfterCommit: async (nextInspect, restoreTargetSelector, signal) => {
      const swapKey = previewSwapKeyRef.current;
      // Snapshot current per-stage frames before attempting hot-swap or fallback reload
      // so failed swaps or full-iframe reloads still return each stage to its exact frame.
      if (latestVideoStagesRef.current.length > 0) {
        const framesByStageId: Record<string, number> = {};
        for (const entry of latestVideoStagesRef.current) {
          framesByStageId[stageIdOf(entry.meta)] = entry.state.frame;
        }
        pendingRestoreStageFramesRef.current = {
          swapKey,
          framesByStageId,
          expiresAt: Date.now() + 2_500,
        };
      }
      if (!/\.(jsx|tsx)$/i.test(nextInspect.path)) return false;
      const win = iframeRef.current?.contentWindow;
      if (!win) return false;
      const baseDoc = lastBaseSrcDocRef.current;
      if (!baseDoc || baseDoc.swapKey !== swapKey) return false;
      const prepared = prepareInteractivePreviewHotSwap(nextInspect.source, {
        source: nextInspect.source,
        sourceHash: nextInspect.sourceHash,
        previewRevision: nextInspect.previewRevision,
        targets: nextInspect.targets,
        mapItemBindings: nextInspect.mapItemBindings,
      });
      const swapped = await requestSourceEditHotSwap(
        win,
        {
          instrumentedSource: prepared.instrumentedSource,
          sourceEditContext: prepared.context,
          kind: nextInspect.path.toLowerCase().endsWith('.tsx') ? 'tsx' : 'jsx',
          ...(restoreTargetSelector ? { restoreSelector: restoreTargetSelector } : {}),
        },
        { signal },
      );
      if (
        !swapped ||
        iframeRef.current?.contentWindow !== win ||
        previewSwapKeyRef.current !== swapKey
      ) {
        return false;
      }
      pendingRestoreStageFramesRef.current = null;
      swappedPreviewRef.current = {
        swapKey,
        baseSrcDoc: baseDoc.srcDoc,
        liveHash: nextInspect.sourceHash,
      };
      return true;
    },
    onPersist: setPreviewSource,
    onSaved: (warnings) =>
      useCodesignStore.getState().pushToast({
        variant: 'success',
        title: t('canvas.sourceEdit.saved'),
        ...(warnings.length > 0 ? { description: warnings.join('\n') } : {}),
      }),
  });
  const previewSwapKey = `${currentDesignId ?? ''}\0${currentDesign?.workspacePath ?? ''}\0${activePreviewSource?.path ?? ''}\0${sourceEdit.active ? '1' : '0'}\0${renderable ? '1' : '0'}\0${workspaceDevServerRequired ? '1' : '0'}`;
  previewSwapKeyRef.current = previewSwapKey;
  const previewInteractionMode = sourceEdit.active
    ? 'source-edit'
    : interactive
      ? interactionMode
      : 'default';
  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);
  const [designMd, setDesignMd] = useState<string | null>(null);
  const [syncingDesignMd, setSyncingDesignMd] = useState(false);
  useEffect(() => {
    void currentDesignUpdatedAt;
    const read = window.codesign?.files?.read;
    if (!interactive || !renderable || !currentDesignId || !read) {
      setDesignMd(null);
      return;
    }
    let cancelled = false;
    void read(currentDesignId, 'DESIGN.md')
      .then((result) => {
        if (!cancelled) setDesignMd(result.content);
      })
      .catch(() => {
        if (!cancelled) setDesignMd(null);
      });
    return () => {
      cancelled = true;
    };
  }, [currentDesignId, currentDesignUpdatedAt, interactive, renderable]);
  const palette = useMemo(() => {
    const source = activePreviewSource?.content ?? '';
    const tweaks = inspectTweakSource(source);
    return buildPalette({
      tokens: tweakColorTokens(tweaks.block?.tokens, tweaks.schema),
      designColors: designMdColors(designMd),
      source,
    });
  }, [activePreviewSource?.content, designMd]);
  const previewDraft = useCallback(
    (draft: PreviewDraft) => {
      if (!sourceEdit.inspection) return;
      postSourceEditPreviewToPreviewWindow(
        iframeRef.current?.contentWindow,
        draft,
        sourceEdit.inspection,
      );
    },
    [sourceEdit.inspection],
  );

  const { getExpectedRevisions } = sourceEdit;
  useLayoutEffect(() => {
    function onMessage(event: MessageEvent): void {
      if (!isTrustedPreviewMessageSource(event.source, iframeRef.current?.contentWindow)) return;
      handlePreviewMessage(
        event.data,
        createWorkspaceFilePreviewMessageHandlers({
          sourceEditMode: sourceEdit.active,
          onSourceEditExit: sourceEdit.exit,
          onSourceEditSelected: sourceEdit.select,
          onInlineEditRequest: sourceEdit.openInlineEdit,
          onSelectionCleared: () => {
            sourceEdit.clearSelection();
            if (interactive) useCodesignStore.getState().clearCanvasElement();
          },
          sourcePath: activePreviewSource?.path,
          comments,
          currentSnapshotId,
          getVideoContext: () => latestVideoContextRef.current,
          getVideoStages: () => latestVideoStagesRef.current,
          onVideoStages: (msg) => {
            latestVideoStagesRef.current = msg.stages;
            const fullStage = msg.stages.find((entry) => isFullVideoStage(entry.meta));
            latestVideoContextRef.current = {
              meta: fullStage?.meta ?? null,
              frame: fullStage?.state.frame ?? 0,
            };
            const pendingRestore = pendingRestoreStageFramesRef.current;
            if (pendingRestore) {
              if (
                pendingRestore.swapKey !== previewSwapKeyRef.current ||
                Date.now() > pendingRestore.expiresAt
              ) {
                pendingRestoreStageFramesRef.current = null;
              } else {
                const win = iframeRef.current?.contentWindow;
                for (const entry of msg.stages) {
                  const sid = stageIdOf(entry.meta);
                  const savedFrame = pendingRestore.framesByStageId[sid];
                  if (savedFrame !== undefined) {
                    const clamped = Math.min(
                      Math.max(0, Math.floor(entry.meta.durationInFrames) - 1),
                      Math.max(0, Math.floor(savedFrame)),
                    );
                    delete pendingRestore.framesByStageId[sid];
                    postVideoCommandToPreviewWindow(win, {
                      type: 'VIDEO_SEEK',
                      stageId: sid,
                      frame: clamped,
                    });
                  }
                }
                if (Object.keys(pendingRestore.framesByStageId).length === 0) {
                  pendingRestoreStageFramesRef.current = null;
                }
              }
            }
            setVideoStages(msg.stages);
          },
          onVideoMeta: (msg) => {
            if (isFullVideoStage(msg.meta)) {
              latestVideoContextRef.current = {
                ...latestVideoContextRef.current,
                meta: msg.meta,
              };
            }
            setVideoStages((prev) => {
              const next = upsertVideoStageMeta(prev, msg.meta);
              latestVideoStagesRef.current = next;
              return next;
            });
          },
          onVideoState: (msg) => {
            setVideoStages((prev) => {
              const next = applyVideoStageState(prev, msg);
              latestVideoStagesRef.current = next;
              const fullStage = next.find((entry) => isFullVideoStage(entry.meta));
              if (fullStage) {
                latestVideoContextRef.current = {
                  meta: fullStage.meta,
                  frame: fullStage.state.frame,
                };
              }
              return next;
            });
          },
          selectCanvasElement: (selection) => {
            if (interactive && useCodesignStore.getState().interactionMode === 'comment')
              selectCanvasElement(selection);
          },
          openCommentBubble: (bubble) => {
            if (interactive && useCodesignStore.getState().interactionMode === 'comment') {
              if (bubble.videoAnchor?.stageId) {
                setActiveVideoStageId(bubble.videoAnchor.stageId);
              }
              openCommentBubble(bubble);
            }
          },
          applyLiveRects: (entries) => {
            if (interactive) {
              setRectsMeasured(true);
              applyLiveRects(entries);
            }
          },
          pushIframeError,
        }),
        getExpectedRevisions(),
      );
    }

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [
    sourceEdit.active,
    sourceEdit.exit,
    sourceEdit.select,
    sourceEdit.openInlineEdit,
    sourceEdit.clearSelection,
    getExpectedRevisions,
    pushIframeError,
    activePreviewSource?.path,
    comments,
    currentSnapshotId,
    selectCanvasElement,
    openCommentBubble,
    applyLiveRects,
    interactive,
  ]);

  const {
    canUndo: sourceEditCanUndo,
    canRedo: sourceEditCanRedo,
    undo: sourceEditUndo,
    redo: sourceEditRedo,
    inlineEditRequest: activeInlineEdit,
  } = sourceEdit;
  useEffect(() => {
    if (!interactive || !sourceEdit.active) return;
    function isEditableTarget(node: EventTarget | null): boolean {
      if (!(node instanceof Element)) return false;
      const tag = node.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      return (node as HTMLElement).isContentEditable;
    }
    function onWindowKeyDown(event: globalThis.KeyboardEvent): void {
      if (event.isComposing || event.keyCode === 229) return;
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      if (event.key.toLowerCase() !== 'z') return;
      if (activeInlineEdit) return;
      if (isEditableTarget(event.target) || isEditableTarget(document.activeElement)) return;
      if (event.shiftKey) {
        if (!sourceEditCanRedo) return;
        event.preventDefault();
        void sourceEditRedo();
      } else {
        if (!sourceEditCanUndo) return;
        event.preventDefault();
        void sourceEditUndo();
      }
    }
    window.addEventListener('keydown', onWindowKeyDown);
    return () => window.removeEventListener('keydown', onWindowKeyDown);
  }, [
    interactive,
    sourceEdit.active,
    activeInlineEdit,
    sourceEditCanUndo,
    sourceEditCanRedo,
    sourceEditUndo,
    sourceEditRedo,
  ]);

  useEffect(() => {
    postModeToPreviewWindow(
      iframeRef.current?.contentWindow,
      previewInteractionMode,
      pushIframeError,
    );
  }, [previewInteractionMode, pushIframeError]);

  const commentTargetsActivePreviewPath = useCallback(
    (targetPath: string | undefined) => {
      const activePath = activePreviewSource?.path;
      if (!activePath) return false;
      if (targetPath === activePath) return true;
      return targetPath === undefined && isMainDesignSourcePath(activePath);
    },
    [activePreviewSource?.path],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: iframeLoadTick re-runs selector registration after the iframe mounts its overlay listener.
  useEffect(() => {
    if (!interactive || sourceEdit.active) return;
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    const selectors = new Set<string>();
    if (currentSnapshotId) {
      for (const c of comments) {
        if (c.snapshotId === currentSnapshotId && commentTargetsActivePreviewPath(c.sourcePath)) {
          selectors.add(c.selector);
        }
      }
    }
    if (commentBubble && commentTargetsActivePreviewPath(commentBubble.sourcePath)) {
      selectors.add(commentBubble.selector);
    }
    try {
      win.postMessage(
        { __codesign: true, type: 'WATCH_SELECTORS', selectors: Array.from(selectors) },
        '*',
      );
    } catch {
      /* sandbox gone — retry happens next render */
    }
  }, [
    interactive,
    sourceEdit.active,
    comments,
    currentSnapshotId,
    commentBubble,
    commentTargetsActivePreviewPath,
    iframeLoadTick,
  ]);

  useEffect(() => {
    if (!interactive) return;
    if (
      !sourceEdit.active &&
      commentBubble &&
      commentTargetsActivePreviewPath(commentBubble.sourcePath) &&
      interactionMode === 'comment'
    ) {
      const navKey = `${iframeLoadTick}:${commentBubble.existingCommentId ?? 'new'}:${commentBubble.selector}:${commentBubble.videoAnchor?.stageId ?? ''}:${commentBubble.videoAnchor?.frame ?? ''}`;
      if (lastNavigatedBubbleRef.current !== navKey) {
        lastNavigatedBubbleRef.current = navKey;
        const win = iframeRef.current?.contentWindow;
        if (commentBubble.videoAnchor !== undefined) {
          const targetStage = resolveCommentStage(
            latestVideoStagesRef.current,
            commentBubble.videoAnchor,
          );
          const targetStageId = targetStage
            ? stageIdOf(targetStage.meta)
            : commentBubble.videoAnchor.stageId;
          if (targetStageId) {
            setActiveVideoStageId(targetStageId);
            postVideoCommandToPreviewWindow(win, {
              type: 'VIDEO_SEEK',
              stageId: targetStageId,
              frame: commentBubble.videoAnchor.frame,
            });
            if (targetStage && !isFullVideoStage(targetStage.meta)) {
              postScrollToStageToPreviewWindow(win, targetStageId);
            }
          }
        }
        postPinSelectorToPreviewWindow(win, commentBubble.selector, pushIframeError);
      }
      return;
    }
    lastNavigatedBubbleRef.current = null;
    postClearPinToPreviewWindow(iframeRef.current?.contentWindow, pushIframeError);
  }, [
    commentBubble,
    commentTargetsActivePreviewPath,
    iframeLoadTick,
    interactionMode,
    interactive,
    pushIframeError,
    sourceEdit.active,
  ]);

  useEffect(() => {
    // Re-read when the file watcher reports changed metadata for either the
    // selected file or an HTML placeholder's resolved JSX/TSX source.
    void currentDesignUpdatedAt;
    void currentDesign?.workspacePath;
    void previewDependencyKey;
    void sourceReadEpoch;
    if ((!renderable && !textPreview) || !currentDesignId) {
      setPreviewSource(null);
      setReadError(null);
      return;
    }
    setSourceReadPending(false);
    const read = window.codesign?.files?.read;
    if (useDesignPreviewResolver) {
      let cancelled = false;
      setPreviewSource(null);
      setReadError(null);
      void resolveDesignPreviewSource({
        designId: currentDesignId,
        read,
        snapshotSource: currentPreviewSource,
        listSnapshots: window.codesign?.snapshots.list,
        preferSnapshotSource: true,
      })
        .then((result) => {
          if (cancelled) return;
          setPreviewSource(result);
          if (result === null) setReadError(t('canvas.filesTabEmpty'));
        })
        .catch((err) => {
          if (cancelled) return;
          setPreviewSource(null);
          setReadError(err instanceof Error ? err.message : t('errors.unknown'));
        });
      return () => {
        cancelled = true;
      };
    }
    const previewSourceMode = chooseWorkspacePreviewSourceMode({
      path,
      hasReadApi: typeof read === 'function',
      hasPreviewSource: Boolean(currentPreviewSource),
      preferPreviewSource: prefersPreviewSource,
    });
    if (previewSourceMode === 'preview-source-fallback' && currentPreviewSource) {
      setPreviewSource({ content: currentPreviewSource, path });
      setReadError(null);
      return;
    }
    if (previewSourceMode === 'unavailable' || !read) {
      setPreviewSource(null);
      setReadError(t('canvas.filesTabEmpty'));
      return;
    }
    let cancelled = false;
    setReadError(null);
    setSourceReadPending(true);
    void readWorkspacePreviewSource({ designId: currentDesignId, path, read })
      .then((result) => {
        if (cancelled) return;
        setPreviewSource({ ...result, workspaceDesignId: currentDesignId });
        setSourceReadPending(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setPreviewSource(null);
        setReadError(err instanceof Error ? err.message : t('errors.unknown'));
        setSourceReadPending(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    currentDesignId,
    currentDesignUpdatedAt,
    currentDesign?.workspacePath,
    previewDependencyKey,
    sourceReadEpoch,
    setPreviewSource,
    path,
    currentPreviewSource,
    renderable,
    textPreview,
    t,
    prefersPreviewSource,
    useDesignPreviewResolver,
  ]);

  const previewSourceStableKey = useMemo(
    () => workspacePreviewSourceStableKey(activePreviewSource),
    [activePreviewSource],
  );

  const disableRemoteFonts = Boolean(currentDesign?.designSystemId);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Only the default preview masks tweak changes; source editing always uses exact bytes and a new inspected revision.
  const srcDoc = useMemo(() => {
    if (!activePreviewSource || !renderable || workspaceDevServerRequired) return null;
    const activeSwap = swappedPreviewRef.current;
    if (
      activeSwap &&
      activeSwap.swapKey === previewSwapKey &&
      sourceEdit.inspection?.sourceHash === activeSwap.liveHash
    ) {
      return activeSwap.baseSrcDoc;
    }
    swappedPreviewRef.current = null;
    try {
      const baseHref = workspaceBaseHrefForFile({
        designId: currentDesignId,
        workspacePath: currentDesign?.workspacePath,
        filePath: activePreviewSource.path,
      });
      const built = buildInteractivePreviewDocument(activePreviewSource.content, {
        path: activePreviewSource.path,
        baseHref,
        ...(disableRemoteFonts ? { disableRemoteFonts: true } : {}),
        ...(sourceEdit.inspection ? { sourceEdit: sourceEdit.inspection } : {}),
      });
      lastBaseSrcDocRef.current = { swapKey: previewSwapKey, srcDoc: built };
      return built;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const errDoc = `<!doctype html><html><body style="font: 13px system-ui; color: #71717a; display: grid; place-items: center; min-height: 100vh; margin: 0;">${escapeHtmlText(message)}</body></html>`;
      lastBaseSrcDocRef.current = { swapKey: previewSwapKey, srcDoc: errDoc };
      return errDoc;
    }
  }, [
    previewSwapKey,
    currentDesign?.workspacePath,
    currentDesignId,
    disableRemoteFonts,
    activePreviewSource?.path,
    previewSourceStableKey,
    sourceEdit.active ? activePreviewSource?.content : null,
    sourceEdit.inspection,
    renderable,
    workspaceDevServerRequired,
  ]);
  usePreviewErrorLifecycle(srcDoc, `${currentDesignId}:${path}`);

  // A WindowProxy survives srcdoc navigation. Discard anchors before the new
  // document can reuse a selector for a different element.
  useLayoutEffect(() => {
    if (!interactive) return;
    const previous = previousPreview.current;
    previousPreview.current = { designId: currentDesignId, path, srcDoc };
    const state = useCodesignStore.getState();
    const anchor = state.commentBubble;
    const openingSavedComment =
      (!previous ||
        previous.path !== path ||
        previous.designId !== currentDesignId ||
        previous.srcDoc === null) &&
      anchor?.sourcePath === path &&
      state.comments.some(
        (c) => c.id === anchor.existingCommentId && c.designId === currentDesignId,
      );
    if (!openingSavedComment) state.clearCanvasElement();
  }, [currentDesignId, path, srcDoc, interactive]);

  useEffect(() => {
    onFullscreenAvailable?.(renderable && Boolean(srcDoc) && !workspaceDevServerRequired);
    return () => onFullscreenAvailable?.(false);
  }, [renderable, srcDoc, workspaceDevServerRequired, onFullscreenAvailable]);

  const handleSyncToDesignMd = useCallback(async () => {
    const filesApi = window.codesign?.files;
    if (!currentDesignId || !filesApi?.write || syncingDesignMd) return;
    setSyncingDesignMd(true);
    try {
      let latestRaw: string | null = designMd;
      if (filesApi.read) {
        try {
          const readResult = await filesApi.read(currentDesignId, 'DESIGN.md');
          latestRaw = readResult.content;
        } catch {
          latestRaw = null;
        }
      }
      const nextContent = syncPaletteToDesignMdContent(
        latestRaw,
        palette,
        currentDesign?.name ?? null,
      );
      await filesApi.write(
        currentDesignId,
        'DESIGN.md',
        nextContent,
        latestRaw !== null ? { expectedContent: latestRaw } : undefined,
      );
      setDesignMd(nextContent);
      useCodesignStore.getState().pushToast({
        variant: 'success',
        title: t('canvas.sourceEdit.saved'),
      });
    } catch (err) {
      useCodesignStore.getState().pushToast({
        variant: 'error',
        title: t('canvas.workspace.updateFailed'),
        description: err instanceof Error ? err.message : t('errors.unknown'),
      });
    } finally {
      setSyncingDesignMd(false);
    }
  }, [currentDesignId, currentDesign?.name, designMd, palette, syncingDesignMd, t]);

  const panelCommentIndices = useMemo(() => {
    const map = new Map<string, number>();
    let displayIndex = 0;
    for (const c of comments) {
      const visibleInPanel =
        c.kind === 'edit' && c.status === 'pending' ? c.snapshotId === currentSnapshotId : true;
      if (visibleInPanel) {
        displayIndex += 1;
        map.set(c.id, displayIndex);
      }
    }
    return map;
  }, [comments, currentSnapshotId]);

  const fileSnapshotComments = useMemo(
    () =>
      currentSnapshotId
        ? comments.filter(
            (c) =>
              c.snapshotId === currentSnapshotId && commentTargetsActivePreviewPath(c.sourcePath),
          )
        : [],
    [comments, currentSnapshotId, commentTargetsActivePreviewPath],
  );
  const hasLiveRectsMeasurement = rectsMeasured || Object.keys(liveRects).length > 0;
  const visibleFilePinComments =
    activeVideoStages.length > 0
      ? fileSnapshotComments.filter((c) =>
          isCommentPinVisibleAtVideoFrame({
            comment: c,
            stages: activeVideoStages,
            liveRects,
            hasLiveRectsMeasurement,
          }),
        )
      : fileSnapshotComments.filter(
          (c) =>
            c.videoAnchor === undefined && (!hasLiveRectsMeasurement || c.selector in liveRects),
        );
  const videoCommentMarkers: VideoTimelineCommentMarker[] = useMemo(() => {
    if (!resolvedActiveStageId || activeVideoStages.length === 0) return [];
    return fileSnapshotComments
      .filter((c) => {
        if (c.videoAnchor === undefined) return false;
        const resolved = resolveCommentStage(activeVideoStages, c.videoAnchor);
        return resolved !== null && stageIdOf(resolved.meta) === resolvedActiveStageId;
      })
      .map((c, idx) => ({
        id: c.id,
        index: panelCommentIndices.get(c.id) ?? idx + 1,
        frame: c.videoAnchor?.frame ?? 0,
        text: c.text,
        tag: c.tag,
        sceneName: c.videoAnchor?.sceneName,
        kind: c.kind,
        status: c.status,
      }));
  }, [resolvedActiveStageId, activeVideoStages, fileSnapshotComments, panelCommentIndices]);

  const openSavedFileComment = useCallback(
    (c: CommentRow) => {
      const live = liveRects[c.selector] ?? c.rect;
      selectCanvasElement({
        ...(c.sourcePath ? { sourcePath: c.sourcePath } : {}),
        selector: c.selector,
        tag: c.tag,
        outerHTML: c.outerHTML,
        rect: live,
      });
      openCommentBubble({
        ...(c.sourcePath ? { sourcePath: c.sourcePath } : {}),
        selector: c.selector,
        tag: c.tag,
        outerHTML: c.outerHTML,
        rect: live,
        ...(c.parentOuterHTML ? { parentOuterHTML: c.parentOuterHTML } : {}),
        ...(c.videoAnchor ? { videoAnchor: c.videoAnchor } : {}),
        existingCommentId: c.id,
        initialText: c.text,
      });
    },
    [liveRects, openCommentBubble, selectCanvasElement],
  );

  const inlineTextRequest: InlineTextRequest | null = useMemo(
    () =>
      sourceEdit.active && sourceEdit.inlineEditRequest
        ? {
            targetId: sourceEdit.inlineEditRequest.targetId,
            textId: sourceEdit.inlineEditRequest.textKey,
            initialText: sourceEdit.inlineEditRequest.text,
            rect: sourceEdit.inlineEditRequest.rect,
            multiline:
              sourceEdit.inlineEditRequest.text.includes('\n') ||
              sourceEdit.inlineEditRequest.rect.height > 44,
            typography: sourceEdit.inlineEditRequest.typography,
          }
        : null,
    [sourceEdit.active, sourceEdit.inlineEditRequest],
  );

  if (nativePreview) {
    const url = workspaceUrlForFile({ designId: currentDesignId, filePath: path });
    if (url) return <NativeFilePreview kind={previewKind} path={path} url={url} />;
  }

  if (documentPreview) {
    return <DocumentFilePreview path={path} designId={currentDesignId} />;
  }

  if (previewKind === 'unsupported') {
    return (
      <div className="h-full flex items-center justify-center text-[var(--text-sm)] text-[var(--color-text-muted)]">
        {t('canvas.filesTabEmpty')}
      </div>
    );
  }

  if (workspaceDevServerRequired) {
    return <DevServerRequiredPlaceholder />;
  }

  if (!srcDoc) {
    if (activePreviewSource && textPreview) {
      return (
        <TextFilePreview
          content={activePreviewSource.content}
          previewKind={previewKind}
          path={path}
        />
      );
    }
    return (
      <div className="h-full flex items-center justify-center text-[var(--text-sm)] text-[var(--color-text-muted)]">
        {readError ?? t('canvas.filesTabEmpty')}
      </div>
    );
  }

  const showInspector = interactive && !previewFullscreen && Boolean(activePreviewSource);
  const askAi = sourceEdit.picked
    ? () => {
        const picked = sourceEdit.picked;
        if (!picked) return;
        const sourcePath = activePreviewSource?.path;
        const astContext = activePreviewSource
          ? buildSourceEditAstHandoffContext({
              source: activePreviewSource.content,
              selection: sourceEdit.selection,
              elementSnapshot: sourceEdit.elementSnapshot,
              ancestors: sourceEdit.ancestors,
            })
          : undefined;
        const videoAnchor = buildCommentVideoAnchorFromSelection(latestVideoStagesRef.current, {
          stageId: picked.stageId,
          stageName: picked.stageName,
          videoFrame: picked.videoFrame,
          sequenceName: picked.sequenceName,
          sequenceFrom: picked.sequenceFrom,
          sequenceDurationInFrames: picked.sequenceDurationInFrames,
        });
        sourceEdit.exit();
        openCommentBubble({
          ...(sourcePath ? { sourcePath } : {}),
          selector: picked.selector,
          tag: picked.tag,
          outerHTML: picked.outerHTML,
          rect: picked.rect,
          ...(picked.parentOuterHTML ? { parentOuterHTML: picked.parentOuterHTML } : {}),
          ...(astContext ? { astContext } : {}),
          ...(videoAnchor ? { videoAnchor } : {}),
        });
      }
    : undefined;

  const selectedCapabilities = sourceEdit.selection?.capabilities;
  const selectedItemIndex = sourceEdit.elementSnapshot?.itemIndex;
  const selectedMapSource = sourceEdit.selection?.mapSource;
  const isSelectedHidden = Boolean(
    sourceEdit.elementSnapshot?.computedStyle?.display === 'none' ||
      sourceEdit.selection?.editableFields.some(
        (field) =>
          field.kind === 'set-style' && field.property === 'display' && field.value === 'none',
      ),
  );

  return (
    <div
      className="relative flex h-full min-h-0 flex-col"
      onKeyDown={(event) => {
        // Preview hit-testing preserves parent focus, which may still be on the toolbar.
        if (
          !sourceEdit.active ||
          event.key !== 'Escape' ||
          event.nativeEvent.isComposing ||
          event.nativeEvent.keyCode === 229
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        sourceEdit.exit();
      }}
    >
      <div className="relative flex min-h-0 flex-1">
        <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
          <div ref={previewContainerRef} className="relative min-h-0 min-w-0 flex-1">
            <iframe
              key={srcDoc}
              ref={iframeRef}
              title={`design-preview-${path}`}
              sandbox={INTERACTIVE_PREVIEW_SANDBOX}
              srcDoc={srcDoc}
              onLoad={() => {
                const win = iframeRef.current?.contentWindow;
                postModeToPreviewWindow(win, previewInteractionMode, pushIframeError);
                if (isVideoSource) {
                  postVideoCommandToPreviewWindow(win, { type: 'VIDEO_QUERY' });
                }
                setIframeLoadTick((tick) => tick + 1);
                if (sourceEdit.active && sourceEdit.inspection) {
                  const selector = sourceEdit.takeRestoreSelector();
                  if (selector)
                    postSourceEditRestoreToPreviewWindow(win, selector, sourceEdit.inspection);
                }
                if (
                  interactive &&
                  !sourceEdit.active &&
                  commentBubble &&
                  commentTargetsActivePreviewPath(commentBubble.sourcePath)
                ) {
                  if (commentBubble.videoAnchor !== undefined) {
                    const targetStage = resolveCommentStage(
                      latestVideoStagesRef.current,
                      commentBubble.videoAnchor,
                    );
                    const targetStageId = targetStage
                      ? stageIdOf(targetStage.meta)
                      : commentBubble.videoAnchor.stageId;
                    if (targetStageId) {
                      postVideoCommandToPreviewWindow(win, {
                        type: 'VIDEO_SEEK',
                        stageId: targetStageId,
                        frame: commentBubble.videoAnchor.frame,
                      });
                      if (targetStage && !isFullVideoStage(targetStage.meta)) {
                        postScrollToStageToPreviewWindow(win, targetStageId);
                      }
                    }
                  }
                  postPinSelectorToPreviewWindow(win, commentBubble.selector, pushIframeError);
                }
              }}
              className={`block h-full w-full border-0 ${fullVideoStage ? 'bg-[#0b0d12]' : 'bg-white'}`}
            />
            {interactive && !sourceEdit.active ? (
              <PinOverlay
                comments={visibleFilePinComments}
                zoom={100}
                liveRects={liveRects}
                displayIndices={panelCommentIndices}
                onPinClick={openSavedFileComment}
              />
            ) : null}
            {sourceEdit.active && sourceEdit.picked && !inlineTextRequest ? (
              <CanvasFloatingToolbar
                rect={sourceEdit.picked.rect}
                containerWidth={previewBounds.width > 0 ? previewBounds.width : 800}
                containerHeight={previewBounds.height > 0 ? previewBounds.height : 600}
                hidden={isSelectedHidden}
                busy={sourceEdit.busy || sourceReadPending}
                canSelectParent={sourceEdit.ancestors.length > 0}
                canReorderUp={Boolean(
                  selectedCapabilities?.canReorderUp &&
                    (!selectedMapSource || (selectedItemIndex ?? 0) > 0),
                )}
                canReorderDown={Boolean(
                  selectedCapabilities?.canReorderDown &&
                    (!selectedMapSource ||
                      (selectedItemIndex ?? selectedMapSource.itemCount) + 1 <
                        selectedMapSource.itemCount),
                )}
                canDuplicate={Boolean(selectedCapabilities?.canDuplicate)}
                canToggleVisibility={Boolean(
                  selectedCapabilities &&
                    (selectedCapabilities.canUpsertStyle ||
                      selectedCapabilities.canEditClassName ||
                      selectedCapabilities.canUpsertAttribute),
                )}
                canDelete={Boolean(selectedCapabilities?.canDelete)}
                horizontalFlow={Boolean(
                  sourceEdit.elementSnapshot?.parentLayout?.display.includes('flex') &&
                    sourceEdit.elementSnapshot.parentLayout.flexDirection?.startsWith('row'),
                )}
                onSelectParent={() => {
                  const parent = sourceEdit.ancestors[0];
                  if (!parent || !sourceEdit.inspection || sourceEdit.busy) return;
                  postSourceEditAncestorToPreviewWindow(
                    iframeRef.current?.contentWindow,
                    parent.selector,
                    sourceEdit.inspection,
                    pushIframeError,
                  );
                }}
                onReorderUp={() =>
                  void sourceEdit.applyQuickAction({
                    kind: 'reorder-sibling',
                    direction: 'up',
                    ...(selectedItemIndex !== undefined ? { itemIndex: selectedItemIndex } : {}),
                  })
                }
                onReorderDown={() =>
                  void sourceEdit.applyQuickAction({
                    kind: 'reorder-sibling',
                    direction: 'down',
                    ...(selectedItemIndex !== undefined ? { itemIndex: selectedItemIndex } : {}),
                  })
                }
                onDuplicate={() =>
                  void sourceEdit.applyQuickAction({
                    kind: 'duplicate-element',
                    ...(selectedItemIndex !== undefined ? { itemIndex: selectedItemIndex } : {}),
                  })
                }
                onToggleVisibility={() =>
                  void sourceEdit.applyQuickAction({
                    kind: 'toggle-visibility',
                    hidden: !isSelectedHidden,
                  })
                }
                onDelete={() =>
                  void sourceEdit.applyQuickAction({
                    kind: 'delete-element',
                    ...(selectedItemIndex !== undefined ? { itemIndex: selectedItemIndex } : {}),
                  })
                }
                onAskAi={askAi}
              />
            ) : null}
            <InlineTextOverlay
              request={inlineTextRequest}
              busy={sourceEdit.busy || sourceReadPending}
              onDraftChange={(value) => {
                const req = sourceEdit.inlineEditRequest;
                if (!req) return;
                previewDraft({ styles: {}, attributes: {}, texts: { [req.textKey]: value } });
              }}
              onCommit={async (value) => {
                const req = sourceEdit.inlineEditRequest;
                if (!req) return;
                const mapMatch = /^map-text:(\d+):(.+)$/.exec(req.textKey);
                const op: SourceEditOperation = mapMatch
                  ? {
                      kind: 'set-map-item-text',
                      itemIndex: req.itemIndex ?? Number(mapMatch[1]),
                      fieldKey: mapMatch[2] ?? '',
                      value,
                    }
                  : {
                      kind: 'set-text',
                      value,
                      ...(req.textKey.startsWith('text:') && req.textKey !== 'text:only'
                        ? { textId: req.textKey.slice('text:'.length) }
                        : {}),
                    };
                await sourceEdit.applyQuickAction(op);
              }}
              onCancel={() => {
                previewDraft({ styles: {}, attributes: {} });
                sourceEdit.clearInlineEdit();
              }}
            />
          </div>
          {interactive && activeVideoMeta ? (
            <VideoTransportBar
              meta={activeVideoMeta}
              state={videoState}
              stages={activeVideoStages}
              activeStageId={resolvedActiveStageId}
              onSelectStage={(stageId) => {
                setActiveVideoStageId(stageId);
                const selected = activeVideoStages.find(
                  (entry) => stageIdOf(entry.meta) === stageId,
                );
                if (selected && !isFullVideoStage(selected.meta)) {
                  postScrollToStageToPreviewWindow(iframeRef.current?.contentWindow, stageId);
                }
              }}
              commentMarkers={videoCommentMarkers}
              activeCommentId={commentBubble?.existingCommentId ?? null}
              keyboardShortcutsEnabled={
                view === 'workspace' && commentBubble === null && !sourceEdit.active
              }
              onTogglePlay={() => {
                postVideoCommandToPreviewWindow(iframeRef.current?.contentWindow, {
                  type: videoState.playing ? 'VIDEO_PAUSE' : 'VIDEO_PLAY',
                  ...(resolvedActiveStageId ? { stageId: resolvedActiveStageId } : {}),
                });
              }}
              onSeek={(frame) => {
                postVideoCommandToPreviewWindow(iframeRef.current?.contentWindow, {
                  type: 'VIDEO_SEEK',
                  frame,
                  ...(resolvedActiveStageId ? { stageId: resolvedActiveStageId } : {}),
                });
              }}
              onCycleRate={() => {
                postVideoCommandToPreviewWindow(iframeRef.current?.contentWindow, {
                  type: 'VIDEO_SET_RATE',
                  rate: nextPlaybackRate(videoState.rate),
                  ...(resolvedActiveStageId ? { stageId: resolvedActiveStageId } : {}),
                });
              }}
              onToggleLoop={() => {
                postVideoCommandToPreviewWindow(iframeRef.current?.contentWindow, {
                  type: 'VIDEO_SET_LOOP',
                  loop: !videoState.loop,
                  ...(resolvedActiveStageId ? { stageId: resolvedActiveStageId } : {}),
                });
              }}
              onSetLoopRange={(range) => {
                postVideoCommandToPreviewWindow(iframeRef.current?.contentWindow, {
                  type: 'VIDEO_SET_LOOP_RANGE',
                  range,
                  ...(resolvedActiveStageId ? { stageId: resolvedActiveStageId } : {}),
                });
              }}
              onSelectCommentMarker={(commentId, frame) => {
                const target = fileSnapshotComments.find((c) => c.id === commentId);
                if (target) {
                  openSavedFileComment(target);
                } else {
                  postVideoCommandToPreviewWindow(iframeRef.current?.contentWindow, {
                    type: 'VIDEO_SEEK',
                    frame,
                    ...(resolvedActiveStageId ? { stageId: resolvedActiveStageId } : {}),
                  });
                }
              }}
              onExportHtml={() => {
                void exportActive('html');
              }}
            />
          ) : null}
        </div>
        {showInspector && activePreviewSource ? (
          <InspectorRail
            mode={sourceEdit.active ? 'element' : 'page'}
            onModeChange={(mode) => {
              if (mode === 'element') {
                if (!sourceEdit.eligible) return;
                useCodesignStore.getState().clearCanvasElement();
                sourceEdit.enable();
              } else {
                sourceEdit.exit();
              }
            }}
            elementAvailable={sourceEdit.eligible}
            elementUnavailableReason={t('canvas.sourceEdit.unavailable')}
            collapsed={inspectorCollapsed}
            onCollapsedChange={(collapsed) => {
              if (collapsed) sourceEdit.exit();
              setInspectorCollapsed(collapsed);
            }}
            page={
              <>
                {showTweakPanel ? (
                  <Suspense fallback={null}>
                    <TweakPanel
                      key={`${currentDesignId}:${activePreviewSource.path}`}
                      iframeRef={iframeRef}
                      presentation="inspector"
                      source={activePreviewSource}
                      onPersist={(source) =>
                        setPreviewSource({
                          ...source,
                          ...(activePreviewSource.workspaceDesignId
                            ? { workspaceDesignId: activePreviewSource.workspaceDesignId }
                            : {}),
                        })
                      }
                    />
                  </Suspense>
                ) : null}
                <PageColorsSection
                  palette={palette}
                  onSyncToDesignMd={
                    interactive && currentDesignId && window.codesign?.files?.write
                      ? handleSyncToDesignMd
                      : undefined
                  }
                  syncingDesignMd={syncingDesignMd}
                />
              </>
            }
            element={
              <ElementInspector
                key={`${sourceEdit.inspection?.previewRevision}:${sourceEdit.selection?.id ?? sourceEdit.picked?.selector ?? ''}`}
                pickedTag={sourceEdit.selection?.tagName ?? sourceEdit.picked?.tag ?? null}
                target={sourceEdit.selection}
                fieldStates={sourceEdit.fieldStates}
                ancestors={sourceEdit.ancestors}
                elementSnapshot={sourceEdit.elementSnapshot}
                busy={sourceEdit.busy || sourceReadPending}
                message={sourceEdit.message}
                palette={palette}
                canUndo={sourceEdit.canUndo}
                canRedo={sourceEdit.canRedo}
                onUndo={sourceEdit.undo}
                onRedo={sourceEdit.redo}
                onApply={sourceEdit.apply}
                onPreview={previewDraft}
                onHighlightBoxModel={(active) => {
                  if (!sourceEdit.inspection) return;
                  postSourceEditHudStateToPreviewWindow(
                    iframeRef.current?.contentWindow,
                    { highlightBoxModel: active },
                    sourceEdit.inspection,
                    pushIframeError,
                  );
                }}
                onAskAi={askAi}
                onSelectAncestor={(selector) => {
                  if (!sourceEdit.inspection || sourceEdit.busy) return;
                  const isAllowedAncestor = sourceEdit.ancestors.some(
                    (item) => item.selector === selector,
                  );
                  const isAllowedChild =
                    sourceEdit.elementSnapshot?.children?.some(
                      (child) => child.selector === selector && Boolean(child.targetId),
                    ) ?? false;
                  if (!isAllowedAncestor && !isAllowedChild) return;
                  postSourceEditAncestorToPreviewWindow(
                    iframeRef.current?.contentWindow,
                    selector,
                    sourceEdit.inspection,
                    pushIframeError,
                  );
                }}
              />
            }
          />
        ) : null}
      </div>
    </div>
  );
}

export function EmptyWorkspacePreview({ loading }: { loading: boolean }) {
  const t = useT();
  return (
    <div className="flex h-full min-h-0 flex-col items-center justify-center gap-[var(--space-3)] overflow-y-auto px-[var(--space-6)] py-[var(--space-4)] text-center">
      <FileCode2
        className="shrink-0 size-[var(--space-8)] text-[var(--color-text-muted)]"
        aria-hidden
      />
      <p className="m-0 text-[var(--text-base)] text-[var(--color-text-secondary)]">
        {loading ? t('common.loading') : t('canvas.filesTabEmpty')}
      </p>
      {!loading ? (
        <p className="m-0 max-w-prose text-[var(--text-sm)] leading-[var(--leading-body)] text-[var(--color-text-muted)]">
          {t('canvas.filesTabEmptyHint')}
        </p>
      ) : null}
    </div>
  );
}

export function FilesTabView({
  onFullscreenAvailable,
}: {
  onFullscreenAvailable?: ((available: boolean) => void) | undefined;
}) {
  const t = useT();
  const currentDesignId = useCodesignStore((s) => s.currentDesignId);
  const designs = useCodesignStore((s) => s.designs);
  const openFileTab = useCodesignStore((s) => s.openCanvasFileTab);
  const currentPreviewSource = useCodesignStore((s) => s.previewSource);
  const previewFullscreen = useCodesignStore((s) => s.previewFullscreen);
  const { files, tree: fileTree, loading, loadDirectory } = useLazyDesignFileTree(currentDesignId);

  const defaultPath = useMemo(() => defaultWorkspacePreviewPath(files), [files]);

  const [fileSelection, setFileSelection] = useState<WorkspaceFileSelection | null>(null);
  const selectedPath = workspacePreviewPathForSelection(files, currentDesignId, fileSelection);
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set());
  const [fileBrowserWidth, setFileBrowserWidth] = useState(initialFileBrowserWidth);
  const [isFileBrowserResizing, setIsFileBrowserResizing] = useState(false);
  const expandedDesignRef = useRef<string | null>(currentDesignId);
  const currentDesign = designs.find((d) => d.id === currentDesignId);
  const effectivePreviewMode = useMemo(
    () =>
      effectivePreviewModeForDesign({
        previewMode: currentDesign?.previewMode,
        previewUrl: currentDesign?.previewUrl,
        files,
      }),
    [currentDesign?.previewMode, currentDesign?.previewUrl, files],
  );
  const selectedFile = selectedPath ? (files.find((f) => f.path === selectedPath) ?? null) : null;
  const connectedPreviewUrl = normalizeConnectedPreviewUrlInput(currentDesign?.previewUrl ?? '');
  const externalFallbackPath = externalAppManagedFallbackPath({
    selectedPath,
    defaultPath,
    hasPersistedPreview:
      Boolean(currentPreviewSource?.trim()) ||
      Boolean(currentDesign?.thumbnailText && currentDesign.thumbnailText.length > 0),
  });
  const externalFallbackFile = externalFallbackPath
    ? (files.find((f) => f.path === externalFallbackPath) ?? null)
    : null;
  const externalFallbackPreviewKind = externalFallbackPath
    ? previewKindForFile(externalFallbackPath, externalFallbackFile?.kind)
    : null;
  const usesExternalPreview =
    effectivePreviewMode === 'connected-url' || effectivePreviewMode === 'external-app';
  const showPreviewHeaderAction =
    (effectivePreviewMode === 'managed-file' && selectedPath !== null) ||
    (usesExternalPreview && connectedPreviewUrl !== null);

  const handleOpenPreviewTarget = useCallback(async () => {
    if (usesExternalPreview && connectedPreviewUrl) {
      try {
        await window.codesign?.openExternal(connectedPreviewUrl);
      } catch (err) {
        useCodesignStore.getState().pushToast({
          variant: 'error',
          title: t('canvas.workspace.preview.openFailed'),
          description: err instanceof Error ? err.message : t('errors.unknown'),
        });
      }
      return;
    }
    if (selectedPath) openFileTab(selectedPath);
  }, [connectedPreviewUrl, openFileTab, selectedPath, t, usesExternalPreview]);

  const handleFileBrowserResizeStart = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = fileBrowserWidth;
      setIsFileBrowserResizing(true);

      const onMove = (moveEvent: MouseEvent) => {
        const nextWidth = clampFileBrowserWidth(
          startWidth + moveEvent.clientX - startX,
          window.innerWidth,
        );
        setFileBrowserWidth(nextWidth);
      };

      const onUp = () => {
        setIsFileBrowserResizing(false);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
      };

      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    },
    [fileBrowserWidth],
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(FILE_BROWSER_WIDTH_STORAGE_KEY, String(fileBrowserWidth));
    } catch {
      // Layout preference persistence is best-effort.
    }
  }, [fileBrowserWidth]);

  function renderPreviewPane() {
    if (effectivePreviewMode === 'connected-url') {
      return connectedPreviewUrl ? (
        <ConnectedUrlPreview url={connectedPreviewUrl} />
      ) : (
        <NoPreviewPlaceholder />
      );
    }
    if (effectivePreviewMode === 'external-app') {
      if (externalFallbackPath) {
        return (
          <WorkspaceFilePreview
            onFullscreenAvailable={onFullscreenAvailable}
            path={externalFallbackPath}
            file={externalFallbackFile}
            files={files}
            interactive={shouldEnableWorkspaceFilePreviewInteractions({
              previewKind: externalFallbackPreviewKind,
            })}
          />
        );
      }
      return <ExternalAppPreviewPlaceholder url={connectedPreviewUrl} />;
    }
    if (effectivePreviewMode === 'none') {
      if (
        selectedPath &&
        selectedFile &&
        previewKindForFile(selectedPath, selectedFile.kind) === 'runtime'
      ) {
        return (
          <WorkspaceFilePreview
            onFullscreenAvailable={onFullscreenAvailable}
            path={selectedPath}
            file={selectedFile}
            files={files}
            interactive={shouldEnableWorkspaceFilePreviewInteractions({
              previewKind: previewKindForFile(selectedPath, selectedFile.kind),
            })}
          />
        );
      }
      return <NoPreviewPlaceholder />;
    }
    if (selectedPath) {
      return (
        <WorkspaceFilePreview
          onFullscreenAvailable={onFullscreenAvailable}
          path={selectedPath}
          file={selectedFile}
          files={files}
          interactive={shouldEnableWorkspaceFilePreviewInteractions({
            previewKind: previewKindForFile(selectedPath, selectedFile?.kind),
          })}
        />
      );
    }
    return <EmptyWorkspacePreview loading={loading} />;
  }

  useEffect(() => {
    if (
      fileSelection &&
      (fileSelection.designId !== currentDesignId ||
        !files.some((file) => file.path === fileSelection.path))
    ) {
      setFileSelection(null);
    }
  }, [currentDesignId, files, fileSelection]);

  useEffect(() => {
    if (expandedDesignRef.current === currentDesignId) return;
    expandedDesignRef.current = currentDesignId;
    setExpandedDirs(new Set());
  }, [currentDesignId]);

  function toggleDirectory(node: FileTreeNode) {
    if (node.type !== 'directory') return;
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(node.path)) {
        next.delete(node.path);
      } else {
        next.add(node.path);
        if (!node.loaded && !node.loading) void loadDirectory(node.path);
      }
      return next;
    });
  }

  function renderFileTreeNode(node: FileTreeNode, depth: number): ReactNode {
    if (node.type === 'directory') {
      const isExpanded = expandedDirs.has(node.path);
      return (
        <li key={node.path}>
          <button
            type="button"
            onClick={() => toggleDirectory(node)}
            aria-expanded={isExpanded}
            className="group flex h-9 w-full min-w-0 items-center gap-[var(--space-2)] rounded-[var(--radius-sm)] px-[var(--space-2)] text-left text-[var(--text-sm)] text-[var(--color-text-secondary)] transition-colors duration-[var(--duration-faster)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)]"
            style={{ paddingLeft: `calc(var(--space-2) + ${depth * 16}px)` }}
          >
            <ChevronRight
              className={`size-3.5 shrink-0 transition-transform ${isExpanded ? 'rotate-90' : ''}`}
              aria-hidden
            />
            {isExpanded ? (
              <FolderOpen className="size-4 shrink-0" aria-hidden />
            ) : (
              <Folder className="size-4 shrink-0" aria-hidden />
            )}
            <span className="min-w-0 flex-1 truncate font-medium" title={node.path}>
              {node.name}
            </span>
            <span
              className="shrink-0 text-[10px] text-[var(--color-text-muted)]"
              style={{ fontFamily: 'var(--font-mono)', fontFeatureSettings: "'tnum'" }}
            >
              {node.fileCount ?? ''}
            </span>
          </button>
          {isExpanded && node.loading ? (
            <div
              className="flex h-8 items-center px-[var(--space-2)] text-[var(--text-xs)] text-[var(--color-text-muted)]"
              style={{ paddingLeft: `calc(var(--space-2) + ${(depth + 1) * 16 + 20}px)` }}
            >
              {t('common.loading')}
            </div>
          ) : null}
          {isExpanded && node.children.length > 0 ? (
            <ul className="list-none p-0 m-0">
              {node.children.map((child) => renderFileTreeNode(child, depth + 1))}
            </ul>
          ) : null}
        </li>
      );
    }

    const f = node.file;
    const isActive = f.path === selectedPath;
    return (
      <li key={node.path} className="relative">
        {isActive ? (
          <span
            aria-hidden
            className="absolute left-0 top-[6px] bottom-[6px] w-[2px] bg-[var(--color-accent)] rounded-r-full"
          />
        ) : null}
        <button
          type="button"
          onClick={() => setFileSelection({ designId: currentDesignId, path: f.path })}
          onDoubleClick={() => openFileTab(f.path)}
          title={f.path}
          aria-current={isActive ? 'page' : undefined}
          className={`group flex h-9 w-full items-center gap-[var(--space-2)] rounded-[var(--radius-sm)] pr-[var(--space-2)] text-left transition-colors duration-[var(--duration-faster)] ${
            isActive
              ? 'bg-[var(--color-surface-active)] text-[var(--color-text-primary)]'
              : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)]'
          }`}
          style={{ paddingLeft: `calc(var(--space-2) + ${depth * 16 + 20}px)` }}
        >
          <FileCode2
            className={`size-4 shrink-0 ${
              isActive ? 'text-[var(--color-accent)]' : 'text-[var(--color-text-muted)]'
            }`}
            aria-hidden
          />
          <span className="flex min-w-0 flex-1 flex-col gap-[1px]">
            <span
              className="truncate text-[var(--text-sm)] leading-[var(--leading-ui)]"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              {node.name}
            </span>
            <span
              className="text-[10px] uppercase tracking-[var(--tracking-label)] text-[var(--color-text-muted)]"
              style={{ fontFamily: 'var(--font-mono)', fontFeatureSettings: "'tnum'" }}
            >
              {formatBytes(f.size)}
            </span>
          </span>
        </button>
      </li>
    );
  }

  if (files.length === 0 && fileTree.length === 0) {
    return (
      <div className="codesign-empty-workspace flex h-full min-h-0 min-w-0 flex-col">
        <div hidden={previewFullscreen} className="shrink-0 bg-[var(--color-background)]">
          <WorkspaceSection files={files} />
        </div>
        <div className="flex-1 min-h-0 min-w-0 bg-[var(--color-background-secondary)]">
          {renderPreviewPane()}
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex h-full min-h-0">
      {isFileBrowserResizing ? <div className="absolute inset-0 z-20 cursor-col-resize" /> : null}
      <aside
        hidden={previewFullscreen}
        className="shrink-0 border-r border-[var(--color-border-muted)] bg-[var(--color-background)] overflow-y-auto flex flex-col"
        style={{ width: fileBrowserWidth }}
      >
        <WorkspaceSection files={files} />
        <div className="px-[var(--space-6)] py-[var(--space-6)]">
          <div className="mb-[var(--space-4)] flex items-center gap-[var(--space-2)]">
            <h2 className="text-[11px] uppercase tracking-[var(--tracking-label)] text-[var(--color-text-muted)] font-medium m-0">
              {t('canvas.files.sectionTitle')}
            </h2>
            <span
              className="inline-flex items-center justify-center min-w-[18px] h-[16px] px-[5px] rounded-[var(--radius-sm)] bg-[var(--color-background-secondary)] text-[10px] text-[var(--color-text-muted)]"
              style={{ fontFamily: 'var(--font-mono)', fontFeatureSettings: "'tnum'" }}
            >
              {files.length}
            </span>
          </div>

          <ul className="list-none p-0 m-0 flex flex-col gap-[var(--space-1)]">
            {fileTree.map((node) => renderFileTreeNode(node, 0))}
          </ul>

          <p className="mt-[var(--space-6)] text-[11px] text-[var(--color-text-muted)] leading-[var(--leading-body)]">
            {t('canvas.previewHint')}
          </p>
        </div>
      </aside>
      <div
        role="separator"
        hidden={previewFullscreen}
        aria-orientation="vertical"
        onMouseDown={handleFileBrowserResizeStart}
        className="relative z-10 w-[5px] shrink-0 cursor-col-resize bg-[var(--color-background)] transition-colors duration-100 hover:bg-[var(--color-accent)]/15 active:bg-[var(--color-accent)]/25"
        title="Resize files"
      />
      <div className="flex-1 min-w-0 h-full bg-[var(--color-background-secondary)] flex flex-col min-h-0">
        {showPreviewHeaderAction ? (
          <div
            hidden={previewFullscreen}
            className="flex h-[36px] shrink-0 items-center justify-end border-b border-[var(--color-border-muted)] bg-[var(--color-background)] px-[var(--space-4)]"
          >
            <button
              type="button"
              onClick={handleOpenPreviewTarget}
              className="text-[11px] uppercase tracking-[var(--tracking-label)] text-[var(--color-text-muted)] transition-colors hover:text-[var(--color-accent)]"
            >
              {usesExternalPreview
                ? t('canvas.workspace.preview.openConnected')
                : t('canvas.openInTab')}
            </button>
          </div>
        ) : null}
        <div className="flex-1 min-h-0 bg-[var(--color-background-secondary)]">
          {renderPreviewPane()}
        </div>
      </div>
    </div>
  );
}
