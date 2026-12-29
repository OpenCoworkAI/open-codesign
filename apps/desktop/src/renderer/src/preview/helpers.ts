import {
  type ElementRectsMessage,
  type IframeErrorMessage,
  isElementRectsMessage,
  isIframeErrorMessage,
  isOverlayMessage,
  isSourceEditHotSwappedMessage,
  isSourceEditInlineEditRequestMessage,
  isSourceEditSelection,
  isVideoMetaMessage,
  isVideoStagesMessage,
  isVideoStateMessage,
  type OverlayMessage,
  type SourceEditHotSwappedMessage,
  type SourceEditInlineEditRequestMessage,
  type SourceEditOverlayContext,
  type SourceEditSelection,
  type VideoCommandMessage,
  type VideoConfigMeta,
  type VideoLoopRange,
  type VideoMetaMessage,
  type VideoStageEntry,
  type VideoStagesMessage,
  type VideoStateMessage,
} from '@open-codesign/runtime';
import {
  type SourceEditOperation,
  type SourceEditPreviewDraft,
  type SourceEditTarget,
  sourceEditFieldKey,
} from '@open-codesign/shared';

export type SourceEditInlineEditRequest = SourceEditInlineEditRequestMessage;

export type {
  SourceEditHotSwappedMessage,
  SourceEditInlineEditRequestMessage,
  SourceEditOverlayContext,
  SourceEditPreviewDraft,
  VideoCommandMessage,
  VideoConfigMeta,
  VideoLoopRange,
  VideoMetaMessage,
  VideoStageEntry,
  VideoStagesMessage,
  VideoStateMessage,
};

export interface SourceEditAncestor {
  selector: string;
  tagName: string;
}
export interface SourceEditValidationRequest {
  targetId: string;
  sourceHash: string;
  previewRevision: string;
  fieldKey: string;
}

export interface SourceEditHotSwapPayload {
  instrumentedSource: string;
  sourceEditContext: SourceEditOverlayContext;
  kind: 'jsx' | 'tsx';
  restoreSelector?: string;
}

export function sourceEditFieldState(
  target: SourceEditTarget,
  operation: SourceEditOperation,
  states: SourceEditSelection['fieldStates'],
): NonNullable<SourceEditSelection['fieldStates']>[number] {
  const key = sourceEditFieldKey(operation);
  const matching = states?.filter((state) => state.key === key);
  if (matching?.length === 1 && matching[0]) return matching[0];
  return {
    key,
    status: states === undefined && target.textLayout === undefined ? 'ready' : 'unmapped',
  };
}

/** A live DOM check is a UI hint, not authorization for the main-process source write. */
export function requestSourceEditValidation(
  win: Window | null | undefined,
  request: SourceEditValidationRequest,
  options: { signal: AbortSignal; timeoutMs?: number },
): Promise<SourceEditSelection | null> {
  if (!win || options.signal.aborted) return Promise.resolve(null);
  return new Promise((resolve) => {
    const requestId = crypto.randomUUID();
    let settled = false;
    const finish = (selection: SourceEditSelection | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      options.signal.removeEventListener('abort', onAbort);
      resolve(selection);
    };
    const onAbort = () => finish(null);
    const onMessage = (event: MessageEvent) => {
      if (
        !isTrustedPreviewMessageSource(event.source, win) ||
        typeof event.data !== 'object' ||
        event.data === null
      )
        return;
      const data = event.data as Record<string, unknown>;
      if (
        data['__codesign'] !== true ||
        data['type'] !== 'SOURCE_EDIT_VALIDATED' ||
        data['requestId'] !== requestId
      )
        return;
      const selection: unknown = data['sourceEdit'];
      if (selection === null) {
        finish(null);
        return;
      }
      if (
        !isSourceEditSelection(selection) ||
        selection.targetId !== request.targetId ||
        selection.sourceHash !== request.sourceHash ||
        selection.previewRevision !== request.previewRevision
      )
        return;
      finish(selection);
    };
    const timer = setTimeout(() => finish(null), options.timeoutMs ?? 3000);
    window.addEventListener('message', onMessage);
    options.signal.addEventListener('abort', onAbort, { once: true });
    try {
      win.postMessage(
        { __codesign: true, type: 'SOURCE_EDIT_VALIDATE', requestId, ...request },
        '*',
      );
    } catch {
      finish(null);
    }
  });
}

export function postSourceEditAncestorToPreviewWindow(
  win: Window | null | undefined,
  selector: string,
  revision: Pick<SourceEditSelection, 'sourceHash' | 'previewRevision'>,
  onError: (message: string) => void,
): boolean {
  if (!win) return false;
  try {
    win.postMessage(
      {
        __codesign: true,
        type: 'SOURCE_EDIT_SELECT',
        selector,
        sourceHash: revision.sourceHash,
        previewRevision: revision.previewRevision,
      },
      '*',
    );
    return true;
  } catch (error) {
    onError(
      `SOURCE_EDIT_SELECT postMessage failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    return false;
  }
}

/** Shows unsaved inspector values on the pinned element; an empty draft reverts them. */
export function postSourceEditPreviewToPreviewWindow(
  win: Window | null | undefined,
  draft: SourceEditPreviewDraft,
  revision: Pick<SourceEditSelection, 'sourceHash' | 'previewRevision'>,
): boolean {
  if (!win) return false;
  try {
    win.postMessage(
      {
        __codesign: true,
        type: 'SOURCE_EDIT_PREVIEW',
        styles: draft.styles,
        ...(draft.removedStyles !== undefined ? { removedStyles: draft.removedStyles } : {}),
        attributes: draft.attributes,
        ...(draft.texts !== undefined ? { texts: draft.texts } : {}),
        ...(draft.className !== undefined ? { className: draft.className } : {}),
        ...(draft.hidden !== undefined ? { hidden: draft.hidden } : {}),
        sourceHash: revision.sourceHash,
        previewRevision: revision.previewRevision,
      },
      '*',
    );
    return true;
  } catch {
    return false;
  }
}

export function postSourceEditHudStateToPreviewWindow(
  win: Window | null | undefined,
  state: { highlightBoxModel?: boolean },
  revision: Pick<SourceEditSelection, 'sourceHash' | 'previewRevision'>,
  onError: (message: string) => void,
): boolean {
  if (!win) return false;
  try {
    win.postMessage(
      {
        __codesign: true,
        type: 'SOURCE_EDIT_HUD_STATE',
        ...(state.highlightBoxModel !== undefined
          ? { highlightBoxModel: state.highlightBoxModel }
          : {}),
        sourceHash: revision.sourceHash,
        previewRevision: revision.previewRevision,
      },
      '*',
    );
    return true;
  } catch (error) {
    onError(
      `SOURCE_EDIT_HUD_STATE postMessage failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    return false;
  }
}

/** Requests a Babel/React in-place re-render of updated source without reloading the iframe. */
export function requestSourceEditHotSwap(
  win: Window | null | undefined,
  payload: SourceEditHotSwapPayload,
  options: { signal: AbortSignal; timeoutMs?: number },
): Promise<boolean> {
  if (!win || options.signal.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const requestId = crypto.randomUUID();
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      options.signal.removeEventListener('abort', onAbort);
      resolve(ok);
    };
    const onAbort = () => finish(false);
    const onMessage = (event: MessageEvent) => {
      if (!isTrustedPreviewMessageSource(event.source, win)) return;
      if (!isSourceEditHotSwappedMessage(event.data)) return;
      if (event.data.requestId !== requestId) return;
      finish(event.data.ok);
    };
    const timer = setTimeout(() => finish(false), options.timeoutMs ?? 1500);
    window.addEventListener('message', onMessage);
    options.signal.addEventListener('abort', onAbort, { once: true });
    try {
      win.postMessage(
        {
          __codesign: true,
          type: 'SOURCE_EDIT_HOT_SWAP',
          requestId,
          instrumentedSource: payload.instrumentedSource,
          sourceEditContext: payload.sourceEditContext,
          kind: payload.kind,
          ...(payload.restoreSelector !== undefined
            ? { restoreSelector: payload.restoreSelector }
            : {}),
        },
        '*',
      );
    } catch {
      finish(false);
    }
  });
}

/** Re-pins the element that was selected before a save reloaded the preview. */
export function postSourceEditRestoreToPreviewWindow(
  win: Window | null | undefined,
  selector: string,
  revision: Pick<SourceEditSelection, 'sourceHash' | 'previewRevision'>,
): boolean {
  if (!win) return false;
  try {
    win.postMessage(
      {
        __codesign: true,
        type: 'SOURCE_EDIT_RESTORE',
        selector,
        sourceHash: revision.sourceHash,
        previewRevision: revision.previewRevision,
      },
      '*',
    );
    return true;
  } catch {
    return false;
  }
}

export function formatIframeError(
  kind: string,
  message: string,
  source?: string,
  lineno?: number,
): string {
  const location = source && lineno ? ` (${source}:${lineno})` : '';
  return `${kind}: ${message}${location}`;
}

export function isTrustedPreviewMessageSource(
  source: MessageEventSource | null,
  previewWindow: Window | null | undefined,
): boolean {
  return source !== null && source === previewWindow;
}

export function postModeToPreviewWindow(
  win: Window | null | undefined,
  mode: string,
  onError: (message: string) => void,
): boolean {
  if (!win) return false;
  try {
    win.postMessage({ __codesign: true, type: 'SET_MODE', mode }, '*');
    return true;
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    onError(`SET_MODE postMessage failed: ${reason}`);
    return false;
  }
}

export function postPinSelectorToPreviewWindow(
  win: Window | null | undefined,
  selector: string,
  onError: (message: string) => void,
): boolean {
  if (!win) return false;
  try {
    win.postMessage({ __codesign: true, type: 'PIN_SELECTOR', selector }, '*');
    return true;
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    onError(`PIN_SELECTOR postMessage failed: ${reason}`);
    return false;
  }
}

export function postClearPinToPreviewWindow(
  win: Window | null | undefined,
  onError: (message: string) => void,
): boolean {
  if (!win) return false;
  try {
    win.postMessage({ __codesign: true, type: 'CLEAR_PIN' }, '*');
    return true;
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    onError(`CLEAR_PIN postMessage failed: ${reason}`);
    return false;
  }
}

export type PreviewVideoCommand =
  | { type: 'VIDEO_PLAY'; stageId?: string | undefined }
  | { type: 'VIDEO_PAUSE'; stageId?: string | undefined }
  | { type: 'VIDEO_SEEK'; frame: number; stageId?: string | undefined }
  | { type: 'VIDEO_SET_RATE'; rate: number; stageId?: string | undefined }
  | { type: 'VIDEO_SET_LOOP'; loop: boolean; stageId?: string | undefined }
  | { type: 'VIDEO_SET_LOOP_RANGE'; range: VideoLoopRange | null; stageId?: string | undefined }
  | { type: 'VIDEO_QUERY'; stageId?: string | undefined };

export function postVideoCommandToPreviewWindow(
  win: Window | null | undefined,
  command: PreviewVideoCommand,
): boolean {
  if (!win) return false;
  try {
    win.postMessage({ __codesign: true, ...command }, '*');
    return true;
  } catch {
    return false;
  }
}

export function postScrollToStageToPreviewWindow(
  win: Window | null | undefined,
  stageId: string,
): boolean {
  if (!win || !stageId.trim()) return false;
  try {
    win.postMessage({ __codesign: true, type: 'SCROLL_TO_STAGE', stageId }, '*');
    return true;
  } catch {
    return false;
  }
}

export function scaleRectForZoom(
  rect: { top: number; left: number; width: number; height: number },
  zoomPercent: number,
): { top: number; left: number; width: number; height: number } {
  const scale = zoomPercent / 100;
  return {
    top: rect.top * scale,
    left: rect.left * scale,
    width: rect.width * scale,
    height: rect.height * scale,
  };
}

export function stablePreviewSourceKey(source: string): string {
  const head = source.trimStart().slice(0, 2048).toLowerCase();
  // Full HTML documents do not get the JSX tweaks bridge injected, so token
  // changes must invalidate srcdoc and force a reload to take effect.
  if (head.startsWith('<!doctype') || head.startsWith('<html')) return source;
  return source
    .replace(
      /\/\*\s*EDITMODE-BEGIN\s*\*\/[\s\S]*?\/\*\s*EDITMODE-END\s*\*\//g,
      '/*EDITMODE-BEGIN*/__STABLE__/*EDITMODE-END*/',
    )
    .replace(
      /\/\*\s*TWEAK-SCHEMA-BEGIN\s*\*\/[\s\S]*?\/\*\s*TWEAK-SCHEMA-END\s*\*\//g,
      '/*TWEAK-SCHEMA-BEGIN*/__STABLE__/*TWEAK-SCHEMA-END*/',
    );
}

export type AllowedPreviewMessageType =
  | 'ELEMENT_SELECTED'
  | 'ELEMENT_SELECTION_CLEARED'
  | 'IFRAME_ERROR'
  | 'ELEMENT_RECTS'
  | 'PREVIEW_ESCAPE'
  | 'SOURCE_EDIT_VALIDATED'
  | 'SOURCE_EDIT_INLINE_EDIT_REQUEST'
  | 'SOURCE_EDIT_HOT_SWAPPED'
  | 'VIDEO_META'
  | 'VIDEO_STATE'
  | 'VIDEO_STAGES';

export interface PreviewMessageHandlers {
  onPreviewEscape?: () => void;
  onSelectionCleared?: () => void;
  onElementSelected: (msg: OverlayMessage) => void;
  onIframeError: (msg: IframeErrorMessage) => void;
  onElementRects: (msg: ElementRectsMessage) => void;
  onInlineEditRequest?: (msg: SourceEditInlineEditRequest) => void;
  onVideoMeta?: (msg: VideoMetaMessage) => void;
  onVideoState?: (msg: VideoStateMessage) => void;
  onVideoStages?: (msg: VideoStagesMessage) => void;
}

export type PreviewMessageOutcome =
  | { status: 'handled'; type: AllowedPreviewMessageType }
  | {
      status: 'rejected';
      reason: 'envelope' | 'unknown-type' | 'shape' | 'stale-source-edit';
      type?: string;
    };

export type ExpectedSourceEditRevision =
  | Pick<SourceEditSelection, 'sourceHash' | 'previewRevision'>
  | readonly Pick<SourceEditSelection, 'sourceHash' | 'previewRevision'>[];

function matchesExpectedSourceEditRevision(
  revision: Pick<SourceEditSelection, 'sourceHash' | 'previewRevision'>,
  expected: ExpectedSourceEditRevision | undefined,
): boolean {
  if (!expected) return true;
  if (Array.isArray(expected)) {
    if (expected.length === 0) return true;
    return expected.some(
      (candidate) =>
        candidate.sourceHash === revision.sourceHash &&
        candidate.previewRevision === revision.previewRevision,
    );
  }
  const single = expected as Pick<SourceEditSelection, 'sourceHash' | 'previewRevision'>;
  return (
    single.sourceHash === revision.sourceHash && single.previewRevision === revision.previewRevision
  );
}

export function handlePreviewMessage(
  data: unknown,
  handlers: PreviewMessageHandlers,
  expectedSourceEditRevision?: ExpectedSourceEditRevision,
): PreviewMessageOutcome {
  if (typeof data !== 'object' || data === null) {
    return { status: 'rejected', reason: 'envelope' };
  }
  const envelope = data as { __codesign?: unknown; type?: unknown };
  if (envelope.__codesign !== true || typeof envelope.type !== 'string') {
    return { status: 'rejected', reason: 'envelope' };
  }

  switch (envelope.type) {
    case 'SOURCE_EDIT_VALIDATED':
      // A request-scoped listener validates these; never turn them into comments/errors.
      return { status: 'handled', type: envelope.type };
    case 'SOURCE_EDIT_HOT_SWAPPED':
      if (isSourceEditHotSwappedMessage(data)) {
        return { status: 'handled', type: envelope.type };
      }
      return { status: 'rejected', reason: 'shape', type: envelope.type };
    case 'SOURCE_EDIT_INLINE_EDIT_REQUEST':
      if (!isSourceEditInlineEditRequestMessage(data)) {
        return { status: 'rejected', reason: 'shape', type: envelope.type };
      }
      if (
        !matchesExpectedSourceEditRevision(
          { sourceHash: data.sourceHash, previewRevision: data.previewRevision },
          expectedSourceEditRevision,
        )
      ) {
        return { status: 'rejected', reason: 'stale-source-edit', type: envelope.type };
      }
      handlers.onInlineEditRequest?.(data);
      return { status: 'handled', type: 'SOURCE_EDIT_INLINE_EDIT_REQUEST' };
    case 'PREVIEW_ESCAPE':
      handlers.onPreviewEscape?.();
      return { status: 'handled', type: envelope.type };
    case 'ELEMENT_SELECTION_CLEARED':
      handlers.onSelectionCleared?.();
      return { status: 'handled', type: envelope.type };
    case 'ELEMENT_SELECTED':
      if (isOverlayMessage(data)) {
        // WindowProxy survives document navigation. Same-frame messages are still
        // candidate hints, and the main process must independently validate edits.
        if (
          expectedSourceEditRevision &&
          ((data.sourceEditAncestors !== undefined && !data.sourceEditRevision) ||
            (data.sourceEditRevision &&
              !matchesExpectedSourceEditRevision(
                data.sourceEditRevision,
                expectedSourceEditRevision,
              )) ||
            (data.sourceEdit &&
              !matchesExpectedSourceEditRevision(data.sourceEdit, expectedSourceEditRevision)))
        ) {
          return { status: 'rejected', reason: 'stale-source-edit', type: envelope.type };
        }
        handlers.onElementSelected(data);
        return { status: 'handled', type: 'ELEMENT_SELECTED' };
      }
      return { status: 'rejected', reason: 'shape', type: envelope.type };
    case 'IFRAME_ERROR':
      if (isIframeErrorMessage(data)) {
        handlers.onIframeError(data);
        return { status: 'handled', type: 'IFRAME_ERROR' };
      }
      return { status: 'rejected', reason: 'shape', type: envelope.type };
    case 'ELEMENT_RECTS':
      if (isElementRectsMessage(data)) {
        handlers.onElementRects(data);
        return { status: 'handled', type: 'ELEMENT_RECTS' };
      }
      return { status: 'rejected', reason: 'shape', type: envelope.type };
    case 'VIDEO_META':
      if (isVideoMetaMessage(data)) {
        handlers.onVideoMeta?.(data);
        return { status: 'handled', type: 'VIDEO_META' };
      }
      return { status: 'rejected', reason: 'shape', type: envelope.type };
    case 'VIDEO_STATE':
      if (isVideoStateMessage(data)) {
        handlers.onVideoState?.(data);
        return { status: 'handled', type: 'VIDEO_STATE' };
      }
      return { status: 'rejected', reason: 'shape', type: envelope.type };
    case 'VIDEO_STAGES':
      if (isVideoStagesMessage(data)) {
        handlers.onVideoStages?.(data);
        return { status: 'handled', type: 'VIDEO_STAGES' };
      }
      return { status: 'rejected', reason: 'shape', type: envelope.type };
    default:
      return { status: 'rejected', reason: 'unknown-type', type: envelope.type };
  }
}
