import { useT } from '@open-codesign/i18n';
import {
  buildInteractivePreviewDocument,
  INTERACTIVE_PREVIEW_SANDBOX,
  needsVideoRuntime,
  type VideoStageEntry,
} from '@open-codesign/runtime';
import type { CommentRow, CommentVideoAnchor } from '@open-codesign/shared';
import {
  type CSSProperties,
  type DragEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { usePreviewErrorLifecycle } from '../hooks/usePreviewErrorLifecycle';
import {
  clipboardFilesToWorkspaceBlobs,
  dataTransferFilesToWorkspaceFiles,
} from '../lib/file-ingest';
import { EmptyState } from '../preview/EmptyState';
import { ErrorState } from '../preview/ErrorState';
import { handlePreviewFullscreenEscape } from '../preview/fullscreen';
import {
  formatIframeError,
  handlePreviewMessage,
  isTrustedPreviewMessageSource,
  postClearPinToPreviewWindow,
  postModeToPreviewWindow,
  postPinSelectorToPreviewWindow,
  postScrollToStageToPreviewWindow,
  postVideoCommandToPreviewWindow,
  stablePreviewSourceKey,
} from '../preview/helpers';
import { inferPreviewSourcePath, workspaceBaseHrefForFile } from '../preview/workspace-source';
import { sameCommentVideoTarget, useCodesignStore } from '../store';
import type { CanvasTab } from '../store/slices/tabs';
import { CanvasErrorBar } from './CanvasErrorBar';
import { CanvasTabBar } from './CanvasTabBar';
import { CommentBubble } from './comment/CommentBubble';
import { PinOverlay } from './comment/PinOverlay';
import { FilesTabView, WorkspaceFilePreview } from './FilesTabView';
import { PhoneFrame } from './PhoneFrame';
import { PreviewToolbar } from './PreviewToolbar';
import {
  applyVideoStageState,
  buildCommentVideoAnchor,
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

export type {
  AllowedPreviewMessageType,
  PreviewMessageHandlers,
  PreviewMessageOutcome,
} from '../preview/helpers';
// Re-export the helpers so App.test.ts / PreviewPane.test.ts keep working.
export {
  formatIframeError,
  handlePreviewMessage,
  isTrustedPreviewMessageSource,
  postClearPinToPreviewWindow,
  postModeToPreviewWindow,
  postPinSelectorToPreviewWindow,
  postVideoCommandToPreviewWindow,
  scaleRectForZoom,
  stablePreviewSourceKey,
} from '../preview/helpers';
export { buildCommentVideoAnchor, isCommentPinVisibleAtVideoFrame };

export interface PreviewPaneProps {
  onPickStarter: (prompt: string) => void;
}

const COMMENT_HINT_CLASS =
  'absolute left-[var(--space-5)] top-[var(--space-5)] z-10 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-[var(--space-3)] py-[var(--space-1)] text-[var(--text-xs)] text-[var(--color-text-secondary)] shadow-[var(--shadow-soft)] backdrop-blur';

interface PreviewSlotProps {
  designId: string;
  workspacePath?: string | null | undefined;
  source: string;
  active: boolean;
  disableRemoteFonts?: boolean;
  viewport: 'mobile' | 'tablet' | 'desktop';
  videoDimensions?: { width: number; height: number } | undefined;
  zoom: number;
  showCommentUi: boolean;
  commentHintLabel: string;
  pinOverlay: React.ReactNode;
  interactionMode: string;
  registerIframe: (designId: string, el: HTMLIFrameElement | null) => void;
  onIframeError: (message: string) => void;
  onIframeLoaded: (designId: string) => void;
}

type FramedPreviewViewport = Exclude<PreviewSlotProps['viewport'], 'mobile'>;

const ARTBOARD_FRAME_CLASS =
  'relative flex-shrink-0 overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-white shadow-[var(--shadow-elevated)] ring-1 ring-[color-mix(in_srgb,var(--color-border)_35%,transparent)]';

const PREVIEW_FRAME_PADDING_PX = 48;
const PREVIEW_DIMENSIONS = {
  desktop: { width: 1440, height: 900 },
  tablet: { width: 768, height: 1024 },
  mobile: { width: 381, height: 818 },
} as const satisfies Record<PreviewSlotProps['viewport'], { width: number; height: number }>;

const PREVIEW_PANE_LAYOUT_CLASSES = {
  root: 'flex min-h-0 min-w-0 flex-1 overflow-hidden',
  stage: 'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
  canvasHost: 'relative min-w-0 flex-1 overflow-hidden',
} as const;

export function previewPaneLayoutClasses(): typeof PREVIEW_PANE_LAYOUT_CLASSES {
  return PREVIEW_PANE_LAYOUT_CLASSES;
}

export function isPreviewPaneWelcomeState(input: {
  activeTab: CanvasTab | undefined;
  tabCount: number;
  errorMessage: string | null;
  previewSource: string | null;
  designHasContent: boolean;
}): boolean {
  const onlyBaseFilesTab = input.tabCount <= 1 && input.activeTab?.kind === 'files';
  return onlyBaseFilesTab && !input.errorMessage && !input.previewSource && !input.designHasContent;
}

export function previewViewportDimensions(viewport: PreviewSlotProps['viewport']): {
  width: number;
  height: number;
} {
  return PREVIEW_DIMENSIONS[viewport];
}

export function computeFitPreviewZoom(input: {
  containerWidth: number;
  containerHeight: number;
  viewport: PreviewSlotProps['viewport'];
  frameDimensions?: { width: number; height: number } | undefined;
}): number {
  if (input.containerWidth <= 0 || input.containerHeight <= 0) return 100;
  const frame = input.frameDimensions ?? previewViewportDimensions(input.viewport);
  const availableWidth = Math.max(1, input.containerWidth - PREVIEW_FRAME_PADDING_PX);
  const availableHeight = Math.max(1, input.containerHeight - PREVIEW_FRAME_PADDING_PX);
  const fit = Math.min(availableWidth / frame.width, availableHeight / frame.height) * 100;
  return Math.min(100, Math.max(25, Math.floor(fit)));
}

export function findReusablePendingCommentForSelector(input: {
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
      comment.sourcePath === undefined &&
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

export function previewArtboardStyle(viewport: FramedPreviewViewport): CSSProperties {
  return viewport === 'tablet'
    ? {
        width: 'var(--size-preview-tablet-width)',
        height: 'var(--size-preview-tablet-height)',
      }
    : {
        width: 'var(--size-preview-desktop-width)',
        height: 'var(--size-preview-desktop-height)',
      };
}

export function previewArtboardFrameClass(): string {
  return ARTBOARD_FRAME_CLASS;
}

function ScaledPreviewFrame({
  viewport,
  frameDimensions,
  zoom,
  children,
}: {
  viewport: PreviewSlotProps['viewport'];
  frameDimensions?: { width: number; height: number } | undefined;
  zoom: number;
  children: React.ReactNode;
}) {
  const frame = frameDimensions ?? previewViewportDimensions(viewport);
  const scale = zoom / 100;
  return (
    <div
      className="relative flex-shrink-0"
      style={{
        width: `${frame.width * scale}px`,
        height: `${frame.height * scale}px`,
      }}
    >
      <div
        className="origin-top-left"
        style={{
          width: `${frame.width}px`,
          height: `${frame.height}px`,
          transform: `scale(${scale})`,
        }}
      >
        {children}
      </div>
    </div>
  );
}

// One iframe per pool entry. Hidden (display:none) when not active, but kept
// in the DOM so its document — already parsed HTML, executed scripts, laid
// out — survives design switches. That's the whole point of the pool. The
// srcDocStableKey trick is per-slot so token-only tweaks via postMessage
// don't rebuild the document (~300-500ms blank on JSX cards).
function PreviewSlot({
  designId,
  workspacePath,
  source,
  active,
  disableRemoteFonts,
  viewport,
  videoDimensions,
  zoom,
  showCommentUi,
  commentHintLabel,
  pinOverlay,
  interactionMode,
  registerIframe,
  onIframeError,
  onIframeLoaded,
}: PreviewSlotProps) {
  const srcDocStableKey = useMemo(() => stablePreviewSourceKey(source), [source]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: srcDocStableKey is the intentional dependency. source flows through naturally because the factory closes over it and re-runs whenever the stable key flips, which is exactly when structural changes (anything outside EDITMODE / TWEAK_SCHEMA markers) are present.
  const srcDoc = useMemo(() => {
    const sourcePath = inferPreviewSourcePath(source);
    const baseHref = workspaceBaseHrefForFile({
      designId,
      workspacePath,
      filePath: sourcePath,
    });
    return buildInteractivePreviewDocument(source, {
      path: sourcePath,
      ...(baseHref ? { baseHref } : {}),
      ...(disableRemoteFonts ? { disableRemoteFonts: true } : {}),
    });
  }, [srcDocStableKey, designId, workspacePath, disableRemoteFonts]);
  const previousDocument = useRef(srcDoc);
  usePreviewErrorLifecycle(srcDoc, designId, active);
  useLayoutEffect(() => {
    if (active && previousDocument.current !== srcDoc) {
      useCodesignStore.getState().clearCanvasElement();
    }
    previousDocument.current = srcDoc;
  }, [active, srcDoc]);

  const setRef = useCallback(
    (el: HTMLIFrameElement | null) => registerIframe(designId, el),
    [designId, registerIframe],
  );

  const isMobile = viewport === 'mobile';
  const rawIframe = (
    <iframe
      key={srcDoc}
      ref={setRef}
      title={`design-preview-${designId}`}
      sandbox={INTERACTIVE_PREVIEW_SANDBOX}
      srcDoc={srcDoc}
      onLoad={(e) => {
        // Once the iframe's document has actually loaded, its in-page message
        // handler is ready — this is the reliable moment to (re)post SET_MODE.
        // The parent's currentDesignId useEffect can fire before the document
        // loads, so that post may be dropped. Only re-post for the active
        // slot so we don't redirect background iframes into comment mode.
        if (!active) return;
        const target = e.currentTarget as HTMLIFrameElement;
        postModeToPreviewWindow(target.contentWindow, interactionMode, onIframeError);
        if (needsVideoRuntime(source)) {
          postVideoCommandToPreviewWindow(target.contentWindow, { type: 'VIDEO_QUERY' });
        }
        // The parent's WATCH_SELECTORS post can race past a freshly-mounted
        // iframe before its message listener installs. Ping the parent so it
        // re-broadcasts after load has confirmed the overlay is live.
        onIframeLoaded(designId);
      }}
      className={
        isMobile
          ? 'block w-full h-full bg-transparent border-0'
          : 'w-full h-full bg-transparent border-0'
      }
    />
  );
  let body: React.ReactNode;
  if (videoDimensions) {
    body = (
      <div className="codesign-preview-scroll h-full p-6 flex items-center justify-center overflow-auto bg-[var(--color-background-secondary)]">
        <ScaledPreviewFrame viewport={viewport} frameDimensions={videoDimensions} zoom={zoom}>
          <div
            className={ARTBOARD_FRAME_CLASS}
            style={{ width: `${videoDimensions.width}px`, height: `${videoDimensions.height}px` }}
          >
            {showCommentUi && active ? (
              <div className={COMMENT_HINT_CLASS}>{commentHintLabel}</div>
            ) : null}
            {rawIframe}
            {active ? pinOverlay : null}
          </div>
        </ScaledPreviewFrame>
      </div>
    );
  } else if (isMobile) {
    body = (
      <div className="codesign-preview-scroll min-h-full p-6 flex flex-col items-center justify-center overflow-auto">
        <ScaledPreviewFrame viewport="mobile" zoom={zoom}>
          <div className="relative inline-flex">
            <PhoneFrame>{rawIframe}</PhoneFrame>
            {active ? pinOverlay : null}
          </div>
        </ScaledPreviewFrame>
      </div>
    );
  } else if (viewport === 'tablet') {
    body = (
      <div className="codesign-preview-scroll h-full p-6 flex flex-col items-center justify-start overflow-auto bg-[var(--color-background-secondary)]">
        <ScaledPreviewFrame viewport="tablet" zoom={zoom}>
          <div className={ARTBOARD_FRAME_CLASS} style={previewArtboardStyle('tablet')}>
            {showCommentUi && active ? (
              <div className={COMMENT_HINT_CLASS}>{commentHintLabel}</div>
            ) : null}
            {rawIframe}
            {active ? pinOverlay : null}
          </div>
        </ScaledPreviewFrame>
      </div>
    );
  } else {
    body = (
      <div className="codesign-preview-scroll h-full p-6 flex items-start justify-center overflow-auto bg-[var(--color-background-secondary)]">
        <ScaledPreviewFrame viewport="desktop" zoom={zoom}>
          <div className={ARTBOARD_FRAME_CLASS} style={previewArtboardStyle('desktop')}>
            {showCommentUi && active ? (
              <div className={COMMENT_HINT_CLASS}>{commentHintLabel}</div>
            ) : null}
            {rawIframe}
            {active ? pinOverlay : null}
          </div>
        </ScaledPreviewFrame>
      </div>
    );
  }

  return (
    <div hidden={!active} className="h-full w-full">
      {body}
    </div>
  );
}

export function PreviewPane({ onPickStarter }: PreviewPaneProps) {
  const t = useT();
  const previewSource = useCodesignStore((s) => s.previewSource);
  const previewSourceByDesign = useCodesignStore((s) => s.previewSourceByDesign);
  const recentDesignIds = useCodesignStore((s) => s.recentDesignIds);
  const view = useCodesignStore((s) => s.view);
  const currentDesignId = useCodesignStore((s) => s.currentDesignId);
  const designs = useCodesignStore((s) => s.designs);
  const chatMessages = useCodesignStore((s) => s.chatMessages);
  const canvasTabs = useCodesignStore((s) => s.canvasTabs);
  const previewFullscreen = useCodesignStore((s) => s.previewFullscreen);
  const setPreviewFullscreen = useCodesignStore((s) => s.setPreviewFullscreen);
  const [filePreviewAvailable, setFilePreviewAvailable] = useState(false);
  const activeCanvasTab = useCodesignStore((s) => s.activeCanvasTab);
  const errorMessage = useCodesignStore((s) => s.errorMessage);
  const retry = useCodesignStore((s) => s.retryLastPrompt);
  const importFilesToWorkspace = useCodesignStore((s) => s.importFilesToWorkspace);
  const clearError = useCodesignStore((s) => s.clearError);
  const pushIframeError = useCodesignStore((s) => s.pushIframeError);
  const selectCanvasElement = useCodesignStore((s) => s.selectCanvasElement);
  const previewViewport = useCodesignStore((s) => s.previewViewport);
  const previewZoom = useCodesignStore((s) => s.previewZoom);
  const previewZoomMode = useCodesignStore((s) => s.previewZoomMode);
  const setPreviewZoomFit = useCodesignStore((s) => s.setPreviewZoomFit);
  const interactionMode = useCodesignStore((s) => s.interactionMode);
  const comments = useCodesignStore((s) => s.comments);
  const currentSnapshotId = useCodesignStore((s) => s.currentSnapshotId);
  const commentBubble = useCodesignStore((s) => s.commentBubble);
  const openCommentBubble = useCodesignStore((s) => s.openCommentBubble);
  const closeCommentBubble = useCodesignStore((s) => s.closeCommentBubble);
  const submitComment = useCodesignStore((s) => s.submitComment);
  const queueCommentForPrompt = useCodesignStore((s) => s.queueCommentForPrompt);
  const applyLiveRects = useCodesignStore((s) => s.applyLiveRects);
  const clearLiveRects = useCodesignStore((s) => s.clearLiveRects);
  const liveRects = useCodesignStore((s) => s.liveRects);
  const exportActive = useCodesignStore((s) => s.exportActive);
  const [videoStagesByDesign, setVideoStagesByDesign] = useState<Record<string, VideoStageEntry[]>>(
    {},
  );
  const [activeVideoStageIdByDesign, setActiveVideoStageIdByDesign] = useState<
    Record<string, string>
  >({});

  const activeSource =
    currentDesignId !== null
      ? (previewSource ?? previewSourceByDesign[currentDesignId] ?? null)
      : null;
  const activeSourceKey =
    typeof activeSource === 'string' && activeSource.length > 0
      ? stablePreviewSourceKey(activeSource)
      : '';
  const activeIsVideoSource =
    typeof activeSource === 'string' && activeSource.length > 0 && needsVideoRuntime(activeSource);
  const activeVideoStages = useMemo(
    () =>
      currentDesignId !== null && activeIsVideoSource
        ? (videoStagesByDesign[currentDesignId] ?? [])
        : [],
    [currentDesignId, activeIsVideoSource, videoStagesByDesign],
  );
  const activeVideoStage = resolveActiveVideoStage(
    activeVideoStages,
    currentDesignId !== null ? activeVideoStageIdByDesign[currentDesignId] : undefined,
  );
  const activeVideoMeta = activeVideoStage?.meta;
  const activeVideoStageId = activeVideoMeta ? stageIdOf(activeVideoMeta) : null;
  const activeVideoState: VideoPlaybackSnapshot = activeVideoStage?.state ?? {
    frame: 0,
    playing: true,
    rate: 1,
    loop: activeVideoMeta?.loop ?? true,
  };
  const activeFullVideoStage = activeVideoStages.find((entry) => isFullVideoStage(entry.meta));
  const prevSourceKeyByDesignRef = useRef<Record<string, string>>({});

  useEffect(() => {
    if (currentDesignId === null) return;
    const prevKey = prevSourceKeyByDesignRef.current[currentDesignId];
    prevSourceKeyByDesignRef.current[currentDesignId] = activeSourceKey;
    if (!activeIsVideoSource || (prevKey !== undefined && prevKey !== activeSourceKey)) {
      setVideoStagesByDesign((prev) => {
        if (!(currentDesignId in prev)) return prev;
        const next = { ...prev };
        delete next[currentDesignId];
        return next;
      });
    }
  }, [currentDesignId, activeIsVideoSource, activeSourceKey]);

  // Active iframe ref consumed by TweakPanel (postMessage target) and by the
  // window.message guard. We re-point this whenever the active design changes
  // or the active iframe element re-mounts.
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  // Unsent drafts are keyed by comment id or design + source path + selector.
  // Lives across bubble remounts so switching to another chip / element and
  // coming back restores the text the user had typed. Cleared on successful
  // submit; explicit close (Esc / ×) deliberately preserves.
  const bubbleDraftsRef = useRef<Map<string, string>>(new Map());
  const iframesByDesign = useRef<Map<string, HTMLIFrameElement>>(new Map());
  // Bumped every time the active iframe fires onLoad — used to re-trigger
  // the WATCH_SELECTORS effect so we don't race past overlay installation
  // on first mount.
  const [iframeLoadTick, setIframeLoadTick] = useState(0);
  const [rectsMeasured, setRectsMeasured] = useState(false);
  const activeVideoWidth = activeFullVideoStage?.meta.width;
  const activeVideoHeight = activeFullVideoStage?.meta.height;
  const latestVideoStagesRef = useRef<VideoStageEntry[]>(activeVideoStages);
  latestVideoStagesRef.current = activeVideoStages;
  const lastNavigatedBubbleRef = useRef<string | null>(null);

  useEffect(() => {
    if (previewZoomMode !== 'fit') return;
    const host = canvasHostRef.current;
    if (!host) return;
    let scheduled: { kind: 'raf' | 'timeout'; id: number } | null = null;

    const updateFitZoom = () => {
      const next = computeFitPreviewZoom({
        containerWidth: host.clientWidth,
        containerHeight: host.clientHeight,
        viewport: previewViewport,
        ...(activeVideoWidth !== undefined && activeVideoHeight !== undefined
          ? { frameDimensions: { width: activeVideoWidth, height: activeVideoHeight } }
          : {}),
      });
      if (useCodesignStore.getState().previewZoom !== next) {
        setPreviewZoomFit(next);
      }
    };
    const scheduleFitZoom = () => {
      if (scheduled !== null) return;
      const flush = () => {
        scheduled = null;
        updateFitZoom();
      };
      if (typeof window.requestAnimationFrame === 'function') {
        scheduled = { kind: 'raf', id: window.requestAnimationFrame(flush) };
      } else {
        scheduled = { kind: 'timeout', id: window.setTimeout(flush, 0) };
      }
    };
    const cancelScheduledFitZoom = () => {
      if (scheduled === null) return;
      if (scheduled.kind === 'raf') window.cancelAnimationFrame(scheduled.id);
      else window.clearTimeout(scheduled.id);
      scheduled = null;
    };

    updateFitZoom();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateFitZoom);
      return () => window.removeEventListener('resize', updateFitZoom);
    }
    const observer = new ResizeObserver(scheduleFitZoom);
    observer.observe(host);
    return () => {
      observer.disconnect();
      cancelScheduledFitZoom();
    };
  }, [previewViewport, previewZoomMode, setPreviewZoomFit, activeVideoWidth, activeVideoHeight]);

  const registerIframe = useCallback((designId: string, el: HTMLIFrameElement | null) => {
    if (el) {
      iframesByDesign.current.set(designId, el);
    } else {
      iframesByDesign.current.delete(designId);
    }
    if (designId === useCodesignStore.getState().currentDesignId) iframeRef.current = el;
  }, []);

  const handleIframeLoaded = useCallback(
    (designId: string) => {
      if (designId === currentDesignId) setIframeLoadTick((t) => t + 1);
    },
    [currentDesignId],
  );

  // When the active design changes, retarget iframeRef and re-broadcast the
  // current interaction mode. Background iframes keep their last mode — fine,
  // they're inert until reactivated.
  useEffect(() => {
    void activeCanvasTab;
    if (currentDesignId === null) {
      iframeRef.current = null;
      return;
    }
    const el = iframesByDesign.current.get(currentDesignId) ?? null;
    iframeRef.current = el;
    if (el) {
      postModeToPreviewWindow(el.contentWindow, interactionMode, pushIframeError);
      if (activeIsVideoSource) {
        postVideoCommandToPreviewWindow(el.contentWindow, { type: 'VIDEO_QUERY' });
      }
    }
    // New iframe / new design → liveRects from the old one are stale.
    setRectsMeasured(false);
    clearLiveRects();
  }, [
    currentDesignId,
    interactionMode,
    pushIframeError,
    clearLiveRects,
    activeCanvasTab,
    activeIsVideoSource,
  ]);

  // Tell the sandbox which selectors to track. The sandbox re-measures each
  // on scroll/resize and broadcasts ELEMENT_RECTS; we merge into liveRects.
  // Selectors: all comments on the current snapshot + the active bubble's
  // selector (usually the freshly-pinned one, included for the moment
  // between click and save).
  // biome-ignore lint/correctness/useExhaustiveDependencies: currentDesignId and iframeLoadTick are deliberate triggers — iframeRef.current is a ref so biome can't see it swap when the active design changes, and we must wait for the iframe's onLoad before the overlay's message listener exists (otherwise the post is dropped).
  useEffect(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    const selectors = new Set<string>();
    if (currentSnapshotId) {
      for (const c of comments) {
        if (c.snapshotId === currentSnapshotId) selectors.add(c.selector);
      }
    }
    if (commentBubble) selectors.add(commentBubble.selector);
    try {
      win.postMessage(
        { __codesign: true, type: 'WATCH_SELECTORS', selectors: Array.from(selectors) },
        '*',
      );
    } catch {
      /* sandbox gone — retry happens next render */
    }
  }, [comments, currentSnapshotId, commentBubble, currentDesignId, iframeLoadTick]);

  useLayoutEffect(() => {
    function onMessage(event: MessageEvent): void {
      // Only accept messages from the ACTIVE iframe — background pool members
      // are inert from the user's POV and their messages would race with the
      // foreground design's state.
      if (!isTrustedPreviewMessageSource(event.source, iframeRef.current?.contentWindow)) return;

      const outcome = handlePreviewMessage(event.data, {
        onPreviewEscape: handlePreviewFullscreenEscape,
        onSelectionCleared: () => useCodesignStore.getState().clearCanvasElement(),
        onElementSelected: (msg) => {
          if (useCodesignStore.getState().interactionMode !== 'comment') return;
          const videoAnchor = buildCommentVideoAnchorFromSelection(latestVideoStagesRef.current, {
            stageId: msg.stageId,
            stageName: msg.stageName,
            videoFrame: msg.videoFrame,
            sequenceName: msg.sequenceName,
            sequenceFrom: msg.sequenceFrom,
            sequenceDurationInFrames: msg.sequenceDurationInFrames,
          });
          const activeId = useCodesignStore.getState().currentDesignId;
          if (videoAnchor?.stageId && activeId !== null) {
            setActiveVideoStageIdByDesign((prev) => ({
              ...prev,
              [activeId]: videoAnchor.stageId as string,
            }));
          }
          selectCanvasElement({
            selector: msg.selector,
            tag: msg.tag,
            outerHTML: msg.outerHTML,
            rect: msg.rect,
          });
          const existingComment = findReusablePendingCommentForSelector({
            comments,
            currentSnapshotId,
            selector: msg.selector,
            videoAnchor,
          });
          openCommentBubble({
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
        onIframeError: (msg) =>
          pushIframeError(formatIframeError(msg.kind, msg.message, msg.source, msg.lineno)),
        onElementRects: (msg) => {
          setRectsMeasured(true);
          applyLiveRects(msg.entries);
        },
        onVideoStages: (msg) => {
          const activeId = useCodesignStore.getState().currentDesignId;
          if (!activeId) return;
          latestVideoStagesRef.current = msg.stages;
          setVideoStagesByDesign((prev) => ({ ...prev, [activeId]: msg.stages }));
        },
        onVideoMeta: (msg) => {
          const activeId = useCodesignStore.getState().currentDesignId;
          if (!activeId) return;
          setVideoStagesByDesign((prev) => {
            const next = upsertVideoStageMeta(prev[activeId] ?? [], msg.meta);
            latestVideoStagesRef.current = next;
            return { ...prev, [activeId]: next };
          });
        },
        onVideoState: (msg) => {
          const activeId = useCodesignStore.getState().currentDesignId;
          if (!activeId) return;
          setVideoStagesByDesign((prev) => {
            const current = prev[activeId] ?? [];
            const next = applyVideoStageState(current, msg);
            latestVideoStagesRef.current = next;
            return { ...prev, [activeId]: next };
          });
        },
      });

      if (outcome.status === 'rejected' && outcome.reason === 'unknown-type') {
        console.warn('[PreviewPane] rejected iframe message type:', outcome.type);
      }
    }

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [
    pushIframeError,
    selectCanvasElement,
    openCommentBubble,
    comments,
    currentSnapshotId,
    applyLiveRects,
  ]);

  // Pool entries: active design first (using the freshest in-memory
  // previewSource), then any other recently-visited designs that still have a
  // cached preview. Store-side LRU bounds the size; we just render what's
  // handed to us.
  const poolEntries = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ id: string; source: string }> = [];
    if (currentDesignId !== null) {
      const source = previewSource ?? previewSourceByDesign[currentDesignId];
      if (typeof source === 'string' && source.length > 0) {
        out.push({ id: currentDesignId, source });
        seen.add(currentDesignId);
      }
    }
    for (const id of recentDesignIds) {
      if (seen.has(id)) continue;
      const source = previewSourceByDesign[id];
      if (typeof source === 'string' && source.length > 0) {
        out.push({ id, source });
        seen.add(id);
      }
    }
    return out;
  }, [currentDesignId, previewSource, previewSourceByDesign, recentDesignIds]);

  const activeTab = canvasTabs[activeCanvasTab];

  useEffect(() => {
    if (activeTab?.kind === 'files' || activeTab?.kind === 'file') return;
    if (commentBubble && interactionMode === 'comment') {
      const navKey = `${currentDesignId ?? ''}:${iframeLoadTick}:${commentBubble.existingCommentId ?? 'new'}:${commentBubble.selector}:${commentBubble.videoAnchor?.stageId ?? ''}:${commentBubble.videoAnchor?.frame ?? ''}`;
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
            if (currentDesignId !== null) {
              setActiveVideoStageIdByDesign((prev) =>
                prev[currentDesignId] === targetStageId
                  ? prev
                  : { ...prev, [currentDesignId]: targetStageId },
              );
            }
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
    activeTab?.kind,
    commentBubble,
    currentDesignId,
    iframeLoadTick,
    interactionMode,
    pushIframeError,
  ]);

  const showCommentUi = interactionMode === 'comment';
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

  const snapshotComments = currentSnapshotId
    ? comments.filter((c) => c.snapshotId === currentSnapshotId && c.sourcePath === undefined)
    : [];
  const hasLiveRectsMeasurement = rectsMeasured || Object.keys(liveRects).length > 0;
  const visiblePinComments =
    activeVideoStages.length > 0
      ? snapshotComments.filter((c) =>
          isCommentPinVisibleAtVideoFrame({
            comment: c,
            stages: activeVideoStages,
            liveRects,
            hasLiveRectsMeasurement,
          }),
        )
      : snapshotComments.filter(
          (c) =>
            c.videoAnchor === undefined && (!hasLiveRectsMeasurement || c.selector in liveRects),
        );
  const videoCommentMarkers: VideoTimelineCommentMarker[] = useMemo(() => {
    if (!activeVideoStageId || activeVideoStages.length === 0) return [];
    return snapshotComments
      .filter((c) => {
        if (c.videoAnchor === undefined) return false;
        const resolved = resolveCommentStage(activeVideoStages, c.videoAnchor);
        return resolved !== null && stageIdOf(resolved.meta) === activeVideoStageId;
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
  }, [activeVideoStageId, activeVideoStages, snapshotComments, panelCommentIndices]);

  const openSavedCommentOnStage = useCallback(
    (c: CommentRow) => {
      const live = liveRects[c.selector] ?? c.rect;
      selectCanvasElement({
        selector: c.selector,
        tag: c.tag,
        outerHTML: c.outerHTML,
        rect: live,
      });
      openCommentBubble({
        selector: c.selector,
        tag: c.tag,
        outerHTML: c.outerHTML,
        rect: live,
        ...(c.sourcePath ? { sourcePath: c.sourcePath } : {}),
        ...(c.parentOuterHTML ? { parentOuterHTML: c.parentOuterHTML } : {}),
        ...(c.videoAnchor ? { videoAnchor: c.videoAnchor } : {}),
        existingCommentId: c.id,
        initialText: c.text,
      });
    },
    [liveRects, openCommentBubble, selectCanvasElement],
  );

  const pinOverlay = (
    <PinOverlay
      comments={visiblePinComments}
      zoom={100}
      liveRects={liveRects}
      displayIndices={panelCommentIndices}
      onPinClick={openSavedCommentOnStage}
    />
  );

  const activeHasPreview =
    currentDesignId !== null && poolEntries.some((e) => e.id === currentDesignId);

  async function handleDrop(e: DragEvent<HTMLDivElement>): Promise<void> {
    const files = dataTransferFilesToWorkspaceFiles(e.dataTransfer);
    const blobs = files.length === 0 ? await clipboardFilesToWorkspaceBlobs(e.dataTransfer) : null;
    if (files.length === 0 && (!blobs || (blobs.files.length === 0 && blobs.blobs.length === 0)))
      return;
    e.preventDefault();
    const input = {
      source: 'canvas',
      attach: true,
      ...(files.length > 0 ? { files } : {}),
      ...(files.length === 0 && blobs?.files.length ? { files: blobs.files } : {}),
      ...(blobs?.blobs.length ? { blobs: blobs.blobs } : {}),
    } as const;
    await importFilesToWorkspace(input);
  }

  // When a design already has persisted content (thumbnail from a prior save,
  // or chat history), the preview IS coming — we're just waiting on the IPC
  // round-trip for the snapshot. Show a skeleton instead of the new-design
  // welcome screen so users don't read the transient state as "load failed".
  const currentDesign = currentDesignId ? designs.find((d) => d.id === currentDesignId) : undefined;
  const designHasContent =
    currentDesign !== undefined &&
    ((currentDesign.thumbnailText !== null && currentDesign.thumbnailText.length > 0) ||
      chatMessages.length > 0);

  let body: React.ReactNode;
  // Only take over the whole pane with ErrorState when there's nothing to
  // show yet. If the agent produced a preview before failing on the last
  // step (common with token-overflow / validation errors), keep the preview
  // visible — the user can still inspect and tweak what did generate.
  // A small dismissible error banner surfaces via CanvasErrorBar / toast.
  if (errorMessage && !previewSource) {
    body = (
      <ErrorState
        message={errorMessage}
        onRetry={() => {
          void retry();
        }}
        onDismiss={clearError}
      />
    );
  } else if (activeTab?.kind === 'files') {
    body = <FilesTabView onFullscreenAvailable={setFilePreviewAvailable} />;
  } else if (activeTab?.kind === 'file') {
    body = (
      <WorkspaceFilePreview path={activeTab.path} onFullscreenAvailable={setFilePreviewAvailable} />
    );
  } else {
    // Pool slots stay mounted even when the current design has no preview —
    // background iframes for recently-visited designs keep their documents
    // alive for instant switch-back. EmptyState is overlaid in the same
    // stacking context when the active design has no content yet.
    body = (
      <div className="relative h-full w-full">
        {poolEntries.map((entry) => {
          const entryDesign = designs.find((d) => d.id === entry.id);
          const entryFullStage = needsVideoRuntime(entry.source)
            ? (videoStagesByDesign[entry.id] ?? []).find((s) => isFullVideoStage(s.meta))
            : undefined;
          return (
            <PreviewSlot
              key={entry.id}
              designId={entry.id}
              workspacePath={entryDesign?.workspacePath}
              source={entry.source}
              active={entry.id === currentDesignId}
              disableRemoteFonts={Boolean(entryDesign?.designSystemId)}
              viewport={previewViewport}
              videoDimensions={
                entryFullStage
                  ? {
                      width: entryFullStage.meta.width,
                      height: entryFullStage.meta.height,
                    }
                  : undefined
              }
              zoom={previewZoom}
              showCommentUi={showCommentUi}
              commentHintLabel={t('preview.commentModeHint')}
              pinOverlay={pinOverlay}
              interactionMode={interactionMode}
              registerIframe={registerIframe}
              onIframeError={pushIframeError}
              onIframeLoaded={handleIframeLoaded}
            />
          );
        })}
        {!activeHasPreview ? (
          designHasContent ? (
            <div className="absolute inset-0 flex items-center justify-center bg-[var(--color-background)]">
              <div className="w-[60%] max-w-[720px] aspect-[4/3] rounded-[var(--radius-lg)] bg-[linear-gradient(110deg,var(--color-background-secondary)_0%,rgba(0,0,0,0.03)_40%,var(--color-background-secondary)_80%)] animate-pulse" />
            </div>
          ) : (
            <EmptyState onPickStarter={onPickStarter} />
          )
        ) : null}
      </div>
    );
  }

  const hasTabs = canvasTabs.length > 0;
  const canFullscreen =
    activeTab?.kind === 'files' || activeTab?.kind === 'file'
      ? filePreviewAvailable
      : activeHasPreview;
  useEffect(() => {
    if (!canFullscreen) setPreviewFullscreen(false);
  }, [canFullscreen, setPreviewFullscreen]);
  const isWelcome = isPreviewPaneWelcomeState({
    activeTab,
    tabCount: canvasTabs.length,
    errorMessage,
    previewSource,
    designHasContent,
  });

  return (
    <div className={PREVIEW_PANE_LAYOUT_CLASSES.root}>
      <div className={PREVIEW_PANE_LAYOUT_CLASSES.stage}>
        {isWelcome ? null : (
          <div
            data-preview-header
            className="flex flex-wrap items-stretch justify-between gap-[var(--space-2)] border-b border-[var(--color-border-muted)] bg-[var(--color-background-secondary)] pl-[var(--space-2)]"
          >
            <div hidden={previewFullscreen} className="min-w-0 flex">
              {hasTabs ? <CanvasTabBar /> : <div />}
            </div>
            <PreviewToolbar canFullscreen={canFullscreen} />
          </div>
        )}
        <CanvasErrorBar />
        <div
          ref={canvasHostRef}
          className={PREVIEW_PANE_LAYOUT_CLASSES.canvasHost}
          onDrop={(e) => void handleDrop(e)}
          onDragOver={(e) => e.preventDefault()}
        >
          {body}
        </div>
        {activeVideoMeta && activeTab?.kind !== 'files' && activeTab?.kind !== 'file' ? (
          <VideoTransportBar
            meta={activeVideoMeta}
            state={activeVideoState}
            stages={activeVideoStages}
            activeStageId={activeVideoStageId}
            onSelectStage={(stageId) => {
              if (currentDesignId === null) return;
              setActiveVideoStageIdByDesign((prev) => ({ ...prev, [currentDesignId]: stageId }));
              const selected = activeVideoStages.find((entry) => stageIdOf(entry.meta) === stageId);
              if (selected && !isFullVideoStage(selected.meta)) {
                postScrollToStageToPreviewWindow(iframeRef.current?.contentWindow, stageId);
              }
            }}
            commentMarkers={videoCommentMarkers}
            activeCommentId={commentBubble?.existingCommentId ?? null}
            keyboardShortcutsEnabled={view === 'workspace' && commentBubble === null}
            onTogglePlay={() => {
              postVideoCommandToPreviewWindow(iframeRef.current?.contentWindow, {
                type: activeVideoState.playing ? 'VIDEO_PAUSE' : 'VIDEO_PLAY',
                ...(activeVideoStageId ? { stageId: activeVideoStageId } : {}),
              });
            }}
            onSeek={(frame) => {
              postVideoCommandToPreviewWindow(iframeRef.current?.contentWindow, {
                type: 'VIDEO_SEEK',
                frame,
                ...(activeVideoStageId ? { stageId: activeVideoStageId } : {}),
              });
            }}
            onCycleRate={() => {
              postVideoCommandToPreviewWindow(iframeRef.current?.contentWindow, {
                type: 'VIDEO_SET_RATE',
                rate: nextPlaybackRate(activeVideoState.rate),
                ...(activeVideoStageId ? { stageId: activeVideoStageId } : {}),
              });
            }}
            onToggleLoop={() => {
              postVideoCommandToPreviewWindow(iframeRef.current?.contentWindow, {
                type: 'VIDEO_SET_LOOP',
                loop: !activeVideoState.loop,
                ...(activeVideoStageId ? { stageId: activeVideoStageId } : {}),
              });
            }}
            onSetLoopRange={(range) => {
              postVideoCommandToPreviewWindow(iframeRef.current?.contentWindow, {
                type: 'VIDEO_SET_LOOP_RANGE',
                range,
                ...(activeVideoStageId ? { stageId: activeVideoStageId } : {}),
              });
            }}
            onSelectCommentMarker={(commentId, frame) => {
              const target = snapshotComments.find((c) => c.id === commentId);
              if (target) {
                openSavedCommentOnStage(target);
              } else {
                postVideoCommandToPreviewWindow(iframeRef.current?.contentWindow, {
                  type: 'VIDEO_SEEK',
                  frame,
                  ...(activeVideoStageId ? { stageId: activeVideoStageId } : {}),
                });
              }
            }}
            onExportHtml={() => {
              void exportActive('html');
            }}
          />
        ) : null}
        {commentBubble && interactionMode === 'comment' && view === 'workspace'
          ? (() => {
              const liveForBubble = liveRects[commentBubble.selector];
              const bubbleFrame =
                iframeRef.current ?? canvasHostRef.current?.querySelector('iframe') ?? null;
              const existingId = commentBubble.existingCommentId;
              // Keying by comment id (when editing) or frame-qualified anchor
              // means two comments on the same element across different frames
              // each get their own draft state and don't stomp each other.
              const frameKeySuffix =
                commentBubble.videoAnchor !== undefined
                  ? `:s${commentBubble.videoAnchor.stageId ?? 'root'}:f${commentBubble.videoAnchor.frame}`
                  : '';
              const bubbleKey = existingId
                ? `edit:${existingId}`
                : `new:${currentDesignId}:${commentBubble.sourcePath ?? ''}:${commentBubble.selector}${frameKeySuffix}`;
              // Draft precedence: prior unsent draft for this anchor > DB text
              // on a reopened chip > empty. This preserves mid-typing context
              // when the user clicks another chip and comes back.
              const stashed = bubbleDraftsRef.current.get(bubbleKey);
              const initialText = stashed ?? commentBubble.initialText;
              const clearPinAndClose = () => {
                postClearPinToPreviewWindow(bubbleFrame?.contentWindow, pushIframeError);
                closeCommentBubble();
                if (bubbleFrame?.isConnected) bubbleFrame.focus();
              };
              const persistComment = async (text: string) => {
                const trimmed = text.trim();
                if (!trimmed && !existingId) {
                  bubbleDraftsRef.current.delete(bubbleKey);
                  return { row: null };
                }
                const row = await submitComment({
                  kind: 'edit',
                  selector: commentBubble.selector,
                  tag: commentBubble.tag,
                  outerHTML: commentBubble.outerHTML,
                  rect: commentBubble.rect,
                  text: trimmed,
                  scope: 'element',
                  ...(existingId ? { existingCommentId: existingId } : {}),
                  ...(commentBubble.parentOuterHTML
                    ? { parentOuterHTML: commentBubble.parentOuterHTML }
                    : {}),
                  ...(commentBubble.sourcePath ? { sourcePath: commentBubble.sourcePath } : {}),
                  ...(commentBubble.videoAnchor ? { videoAnchor: commentBubble.videoAnchor } : {}),
                });
                const current = useCodesignStore.getState();
                if (
                  current.currentDesignId !== currentDesignId ||
                  current.commentBubble !== commentBubble
                )
                  return null;
                if (!row) return null;
                bubbleDraftsRef.current.delete(bubbleKey);
                return { row };
              };
              return (
                <CommentBubble
                  key={bubbleKey}
                  anchorFrame={bubbleFrame}
                  selector={commentBubble.selector}
                  tag={commentBubble.tag}
                  outerHTML={commentBubble.outerHTML}
                  rect={liveForBubble ?? commentBubble.rect}
                  {...(initialText !== undefined ? { initialText } : {})}
                  {...(commentBubble.videoAnchor ? { videoAnchor: commentBubble.videoAnchor } : {})}
                  onDraftChange={(text) => {
                    if (text.length === 0) bubbleDraftsRef.current.delete(bubbleKey);
                    else bubbleDraftsRef.current.set(bubbleKey, text);
                  }}
                  onDismiss={clearPinAndClose}
                  onSaveAndClose={async (text: string) => {
                    const result = await persistComment(text);
                    if (result === null) return false;
                    clearPinAndClose();
                    return true;
                  }}
                  onSaveAndSend={async (text: string) => {
                    const result = await persistComment(text);
                    if (result === null) return false;
                    clearPinAndClose();
                    if (result.row) {
                      queueCommentForPrompt(result.row.id);
                    }
                    return true;
                  }}
                />
              );
            })()
          : null}
      </div>
    </div>
  );
}
