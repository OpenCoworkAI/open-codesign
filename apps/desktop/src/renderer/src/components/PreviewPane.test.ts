import { describe, expect, it, vi } from 'vitest';
import { useCodesignStore } from '../store';
import {
  buildCommentVideoAnchor,
  computeFitPreviewZoom,
  findReusablePendingCommentForSelector,
  handlePreviewMessage,
  isCommentPinVisibleAtVideoFrame,
  isPreviewPaneWelcomeState,
  isTrustedPreviewMessageSource,
  postClearPinToPreviewWindow,
  postModeToPreviewWindow,
  postPinSelectorToPreviewWindow,
  postVideoCommandToPreviewWindow,
  previewArtboardFrameClass,
  previewArtboardStyle,
  previewPaneLayoutClasses,
  previewViewportDimensions,
  scaleRectForZoom,
  stablePreviewSourceKey,
} from './PreviewPane';

const COMMENT_BASE = {
  schemaVersion: 1 as const,
  designId: 'design-1',
  snapshotId: 'snapshot-1',
  kind: 'edit' as const,
  selector: '#hero',
  tag: 'section',
  outerHTML: '<section id="hero">Hero</section>',
  rect: { top: 0, left: 0, width: 100, height: 80 },
  text: 'Make it softer',
  status: 'pending' as const,
  createdAt: '2026-05-13T00:00:00.000Z',
  appliedInSnapshotId: null,
};

describe('isTrustedPreviewMessageSource', () => {
  it('accepts only messages from the active preview iframe window', () => {
    const previewWindow = {} as Window;
    const otherWindow = {} as Window;

    expect(isTrustedPreviewMessageSource(previewWindow, previewWindow)).toBe(true);
    expect(isTrustedPreviewMessageSource(otherWindow, previewWindow)).toBe(false);
    expect(isTrustedPreviewMessageSource(null, previewWindow)).toBe(false);
  });
});

describe('scaleRectForZoom', () => {
  const rect = { top: 100, left: 200, width: 300, height: 50 };

  it('returns identical coords at 100% zoom', () => {
    expect(scaleRectForZoom(rect, 100)).toEqual(rect);
  });

  it('halves coords and dimensions at 50% zoom', () => {
    expect(scaleRectForZoom(rect, 50)).toEqual({ top: 50, left: 100, width: 150, height: 25 });
  });

  it('doubles coords and dimensions at 200% zoom', () => {
    expect(scaleRectForZoom(rect, 200)).toEqual({ top: 200, left: 400, width: 600, height: 100 });
  });

  it('handles 75% zoom (the regression case)', () => {
    expect(scaleRectForZoom({ top: 80, left: 40, width: 100, height: 100 }, 75)).toEqual({
      top: 60,
      left: 30,
      width: 75,
      height: 75,
    });
  });
});

describe('preview artboard frame', () => {
  it('keeps the preview stage shrinkable inside the workspace shell', () => {
    const classes = previewPaneLayoutClasses();

    expect(classes.root).toContain('min-w-0');
    expect(classes.root).toContain('overflow-hidden');
    expect(classes.stage).toContain('min-w-0');
    expect(classes.stage).toContain('overflow-hidden');
    expect(classes.canvasHost).toContain('min-w-0');
    expect(classes.canvasHost).toContain('overflow-hidden');
  });

  it('uses fixed viewport dimensions for desktop and tablet frames', () => {
    expect(previewArtboardStyle('desktop')).toEqual({
      width: 'var(--size-preview-desktop-width)',
      height: 'var(--size-preview-desktop-height)',
    });
    expect(previewArtboardStyle('tablet')).toEqual({
      width: 'var(--size-preview-tablet-width)',
      height: 'var(--size-preview-tablet-height)',
    });
  });

  it('renders a visible boundary around framed preview artboards', () => {
    const className = previewArtboardFrameClass();

    expect(className).toContain('border');
    expect(className).toContain('shadow-[var(--shadow-elevated)]');
    expect(className).toContain('overflow-hidden');
  });

  it('computes fit zoom from the available preview viewport', () => {
    expect(previewViewportDimensions('desktop')).toEqual({ width: 1440, height: 900 });
    expect(
      computeFitPreviewZoom({
        containerWidth: 1000,
        containerHeight: 700,
        viewport: 'desktop',
      }),
    ).toBe(66);
    expect(
      computeFitPreviewZoom({
        containerWidth: 3000,
        containerHeight: 2000,
        viewport: 'desktop',
      }),
    ).toBe(100);
  });
});

describe('preview pane welcome state', () => {
  it('hides chrome only for the empty base files tab', () => {
    expect(
      isPreviewPaneWelcomeState({
        activeTab: { kind: 'files' },
        tabCount: 1,
        errorMessage: null,
        previewSource: null,
        designHasContent: false,
      }),
    ).toBe(true);
  });

  it('keeps tabs visible for opened file tabs without preview content', () => {
    expect(
      isPreviewPaneWelcomeState({
        activeTab: { kind: 'file', path: 'index.html' },
        tabCount: 2,
        errorMessage: null,
        previewSource: null,
        designHasContent: false,
      }),
    ).toBe(false);
  });
});

describe('findReusablePendingCommentForSelector', () => {
  it('reuses the pending comment already attached to the same selector', () => {
    const comment = { ...COMMENT_BASE, id: 'comment-1' };

    expect(
      findReusablePendingCommentForSelector({
        comments: [comment],
        currentSnapshotId: 'snapshot-1',
        selector: '#hero',
      }),
    ).toBe(comment);
  });

  it('ignores applied comments and comments from another selector', () => {
    expect(
      findReusablePendingCommentForSelector({
        comments: [
          { ...COMMENT_BASE, id: 'other-selector', selector: '#other' },
          { ...COMMENT_BASE, id: 'applied', status: 'applied' as const },
        ],
        currentSnapshotId: 'snapshot-1',
        selector: '#hero',
      }),
    ).toBeNull();
  });

  it('falls back to the latest pending comment for the same selector when snapshots drift', () => {
    const stale = { ...COMMENT_BASE, id: 'stale', snapshotId: 'snapshot-old' };

    expect(
      findReusablePendingCommentForSelector({
        comments: [stale],
        currentSnapshotId: 'snapshot-1',
        selector: '#hero',
      }),
    ).toBe(stale);
  });
});

describe('stablePreviewSourceKey', () => {
  it('masks EDITMODE and TWEAK_SCHEMA spans for JSX artifacts', () => {
    const source = `const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{"accent":"#000"}/*EDITMODE-END*/;
const TWEAK_SCHEMA = /*TWEAK-SCHEMA-BEGIN*/{"accent":{"kind":"color"}}/*TWEAK-SCHEMA-END*/;
function App(){ return <div />; }`;

    const key = stablePreviewSourceKey(source);

    expect(key).toContain('/*EDITMODE-BEGIN*/__STABLE__/*EDITMODE-END*/');
    expect(key).toContain('/*TWEAK-SCHEMA-BEGIN*/__STABLE__/*TWEAK-SCHEMA-END*/');
    expect(key).not.toContain('{"accent":"#000"}');
  });

  it('keeps full HTML documents unstable so token changes force a reload', () => {
    const source =
      '<!doctype html><html><body><script>const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{"accent":"#000"}/*EDITMODE-END*/;</script></body></html>';

    expect(stablePreviewSourceKey(source)).toBe(source);
  });
});

describe('handlePreviewMessage trust boundary', () => {
  function makeHandlers() {
    return {
      onElementSelected: vi.fn(),
      onIframeError: vi.fn(),
      onElementRects: vi.fn(),
    };
  }

  it('rejects SET_MODE forged from the iframe and never mutates interactionMode', () => {
    const handlers = makeHandlers();
    useCodesignStore.setState({ interactionMode: 'default' });

    const outcome = handlePreviewMessage(
      { __codesign: true, type: 'SET_MODE', mode: 'comment' },
      handlers,
    );

    expect(outcome).toEqual({
      status: 'rejected',
      reason: 'unknown-type',
      type: 'SET_MODE',
    });
    expect(useCodesignStore.getState().interactionMode).toBe('default');
    expect(handlers.onElementSelected).not.toHaveBeenCalled();
    expect(handlers.onIframeError).not.toHaveBeenCalled();
  });

  it('rejects messages without the __codesign envelope', () => {
    const handlers = makeHandlers();
    expect(handlePreviewMessage({ type: 'ELEMENT_SELECTED' }, handlers)).toEqual({
      status: 'rejected',
      reason: 'envelope',
    });
    expect(handlePreviewMessage(null, handlers)).toEqual({
      status: 'rejected',
      reason: 'envelope',
    });
  });

  it('accepts well-formed ELEMENT_SELECTED and IFRAME_ERROR payloads', () => {
    const handlers = makeHandlers();

    const elementOutcome = handlePreviewMessage(
      {
        __codesign: true,
        type: 'ELEMENT_SELECTED',
        selector: '#root',
        tag: 'div',
        outerHTML: '<div></div>',
        rect: { top: 0, left: 0, width: 1, height: 1 },
      },
      handlers,
    );
    expect(elementOutcome).toEqual({ status: 'handled', type: 'ELEMENT_SELECTED' });
    expect(handlers.onElementSelected).toHaveBeenCalledOnce();

    const errorOutcome = handlePreviewMessage(
      {
        __codesign: true,
        type: 'IFRAME_ERROR',
        kind: 'error',
        message: 'boom',
        timestamp: 1,
      },
      handlers,
    );
    expect(errorOutcome).toEqual({ status: 'handled', type: 'IFRAME_ERROR' });
    expect(handlers.onIframeError).toHaveBeenCalledOnce();
  });

  it('accepts well-formed ELEMENT_RECTS payloads and forwards entries', () => {
    const handlers = makeHandlers();
    const outcome = handlePreviewMessage(
      {
        __codesign: true,
        type: 'ELEMENT_RECTS',
        entries: [
          { selector: '#a', rect: { top: 10, left: 20, width: 30, height: 40 } },
          { selector: '[data-codesign-id="x"]', rect: { top: 1, left: 2, width: 3, height: 4 } },
        ],
      },
      handlers,
    );
    expect(outcome).toEqual({ status: 'handled', type: 'ELEMENT_RECTS' });
    expect(handlers.onElementRects).toHaveBeenCalledOnce();
    const payload = handlers.onElementRects.mock.calls[0]?.[0] as {
      entries: Array<{ selector: string }>;
    };
    expect(payload.entries).toHaveLength(2);
    expect(payload.entries[0]?.selector).toBe('#a');
  });

  it('rejects ELEMENT_RECTS with a malformed rect entry', () => {
    const handlers = makeHandlers();
    const outcome = handlePreviewMessage(
      {
        __codesign: true,
        type: 'ELEMENT_RECTS',
        entries: [{ selector: '#bad', rect: { top: 'NaN' } }],
      },
      handlers,
    );
    expect(outcome.status).toBe('rejected');
    expect(handlers.onElementRects).not.toHaveBeenCalled();
  });

  it('rejects ELEMENT_RECTS whose entries array exceeds the hard cap', () => {
    // An LLM-controlled iframe script could try to flood liveRects. Validator
    // should drop the message before it reaches the handler.
    const handlers = makeHandlers();
    const entries = Array.from({ length: 257 }, (_, i) => ({
      selector: `#a${i}`,
      rect: { top: 0, left: 0, width: 1, height: 1 },
    }));
    const outcome = handlePreviewMessage(
      { __codesign: true, type: 'ELEMENT_RECTS', entries },
      handlers,
    );
    expect(outcome.status).toBe('rejected');
    expect(handlers.onElementRects).not.toHaveBeenCalled();
  });
});

describe('postModeToPreviewWindow', () => {
  it('forwards postMessage failures to the error sink instead of swallowing them', () => {
    const onError = vi.fn();
    const win = {
      postMessage: vi.fn(() => {
        throw new Error('iframe gone');
      }),
    } as unknown as Window;

    const ok = postModeToPreviewWindow(win, 'comment', onError);

    expect(ok).toBe(false);
    expect(onError).toHaveBeenCalledOnce();
    expect(onError.mock.calls[0]?.[0]).toContain('iframe gone');
  });

  it('returns true and does not call onError on success', () => {
    const onError = vi.fn();
    const post = vi.fn();
    const win = { postMessage: post } as unknown as Window;

    expect(postModeToPreviewWindow(win, 'default', onError)).toBe(true);
    expect(post).toHaveBeenCalledWith({ __codesign: true, type: 'SET_MODE', mode: 'default' }, '*');
    expect(onError).not.toHaveBeenCalled();
  });

  it('returns false silently when the window handle is missing', () => {
    const onError = vi.fn();
    expect(postModeToPreviewWindow(null, 'comment', onError)).toBe(false);
    expect(onError).not.toHaveBeenCalled();
  });
});

describe('preview pin postMessage helpers', () => {
  it('posts PIN_SELECTOR for saved-comment selections', () => {
    const onError = vi.fn();
    const post = vi.fn();
    const win = { postMessage: post } as unknown as Window;

    expect(postPinSelectorToPreviewWindow(win, '#hero', onError)).toBe(true);

    expect(post).toHaveBeenCalledWith(
      { __codesign: true, type: 'PIN_SELECTOR', selector: '#hero' },
      '*',
    );
    expect(onError).not.toHaveBeenCalled();
  });

  it('posts CLEAR_PIN for closed comment bubbles', () => {
    const onError = vi.fn();
    const post = vi.fn();
    const win = { postMessage: post } as unknown as Window;

    expect(postClearPinToPreviewWindow(win, onError)).toBe(true);

    expect(post).toHaveBeenCalledWith({ __codesign: true, type: 'CLEAR_PIN' }, '*');
    expect(onError).not.toHaveBeenCalled();
  });
});

describe('video preview protocol & custom aspect-ratio fit', () => {
  it('computes fit zoom for 16:9 and 9:16 video dimensions', () => {
    expect(
      computeFitPreviewZoom({
        containerWidth: 1000,
        containerHeight: 700,
        viewport: 'desktop',
        frameDimensions: { width: 1280, height: 720 },
      }),
    ).toBe(74);
    expect(
      computeFitPreviewZoom({
        containerWidth: 1000,
        containerHeight: 700,
        viewport: 'desktop',
        frameDimensions: { width: 720, height: 1280 },
      }),
    ).toBe(50);
  });

  it('routes VIDEO_META and VIDEO_STATE messages and posts video commands', () => {
    const onVideoMeta = vi.fn();
    const onVideoState = vi.fn();
    const baseHandlers = {
      onElementSelected: vi.fn(),
      onIframeError: vi.fn(),
      onElementRects: vi.fn(),
      onVideoMeta,
      onVideoState,
    };

    const metaOutcome = handlePreviewMessage(
      {
        __codesign: true,
        type: 'VIDEO_META',
        meta: {
          width: 1280,
          height: 720,
          fps: 30,
          durationInFrames: 360,
          loop: true,
          scenes: [{ name: 'Intro', from: 0, durationInFrames: 120 }],
        },
      },
      baseHandlers,
    );
    expect(metaOutcome).toEqual({ status: 'handled', type: 'VIDEO_META' });
    expect(onVideoMeta).toHaveBeenCalledOnce();

    const stateOutcome = handlePreviewMessage(
      {
        __codesign: true,
        type: 'VIDEO_STATE',
        frame: 90,
        playing: false,
        rate: 1.5,
        loop: true,
      },
      baseHandlers,
    );
    expect(stateOutcome).toEqual({ status: 'handled', type: 'VIDEO_STATE' });
    expect(onVideoState).toHaveBeenCalledOnce();

    const post = vi.fn();
    const win = { postMessage: post } as unknown as Window;
    expect(postVideoCommandToPreviewWindow(win, { type: 'VIDEO_SEEK', frame: 120 })).toBe(true);
    expect(post).toHaveBeenCalledWith({ __codesign: true, type: 'VIDEO_SEEK', frame: 120 }, '*');
    expect(
      postVideoCommandToPreviewWindow(win, {
        type: 'VIDEO_SET_LOOP_RANGE',
        range: { from: 120, to: 239 },
      }),
    ).toBe(true);
    expect(post).toHaveBeenCalledWith(
      { __codesign: true, type: 'VIDEO_SET_LOOP_RANGE', range: { from: 120, to: 239 } },
      '*',
    );
  });

  it('builds frame-accurate CommentVideoAnchor and filters PinOverlay visibility across frames & scenes', () => {
    const meta = {
      width: 1920,
      height: 1080,
      fps: 30,
      durationInFrames: 300,
      loop: true,
      scenes: [
        { name: 'Intro', from: 0, durationInFrames: 90 },
        { name: 'System Metrics', from: 90, durationInFrames: 120 },
        { name: 'Outro', from: 210, durationInFrames: 90 },
      ],
    };

    // Resolves scene bounds from VIDEO_CONFIG.scenes when DOM sequence attributes are absent
    const inferredAnchor = buildCommentVideoAnchor({ meta, frame: 145 });
    expect(inferredAnchor).toEqual({
      frame: 145,
      fps: 30,
      durationInFrames: 300,
      sceneName: 'System Metrics',
      sceneFrom: 90,
      sceneDurationInFrames: 120,
    });

    // Prefers nested <Sequence> DOM bounds when present so local frame stays exact
    const nestedAnchor = buildCommentVideoAnchor({
      meta,
      frame: 145,
      sequenceName: 'Metric Counter Card',
      sequenceFrom: 110,
      sequenceDurationInFrames: 60,
    });
    expect(nestedAnchor).toEqual({
      frame: 145,
      fps: 30,
      durationInFrames: 300,
      sceneName: 'Metric Counter Card',
      sceneFrom: 110,
      sceneDurationInFrames: 60,
    });

    const scene1EndComment = {
      ...COMMENT_BASE,
      id: 'c-scene1-cut',
      selector: '/div[1]/h1[1]',
      videoAnchor: {
        frame: 88,
        fps: 30,
        durationInFrames: 300,
        sceneName: 'Intro',
        sceneFrom: 0,
        sceneDurationInFrames: 90,
      },
    };
    const scene2Comment = {
      ...COMMENT_BASE,
      id: 'c-scene2',
      selector: '/div[1]/h1[1]',
      videoAnchor: inferredAnchor,
    };

    // Do not reuse Scene 1's comment when clicking the same XPath selector in Scene 2
    expect(
      findReusablePendingCommentForSelector({
        comments: [scene1EndComment],
        currentSnapshotId: 'snapshot-1',
        selector: '/div[1]/h1[1]',
        videoAnchor: inferredAnchor,
      }),
    ).toBeNull();
    expect(
      findReusablePendingCommentForSelector({
        comments: [scene1EndComment, scene2Comment],
        currentSnapshotId: 'snapshot-1',
        selector: '/div[1]/h1[1]',
        videoAnchor: inferredAnchor,
      }),
    ).toBe(scene2Comment);

    const liveRectsWithSelector = {
      '/div[1]/h1[1]': { top: 20, left: 40, width: 400, height: 60 },
    };

    // Exact frame is always visible even before liveRects arrives
    expect(
      isCommentPinVisibleAtVideoFrame({
        comment: scene2Comment,
        currentFrame: 145,
        liveRects: {},
        hasLiveRectsMeasurement: false,
      }),
    ).toBe(true);

    // Stepping +4 frames inside the same scene while selector is mounted stays visible
    expect(
      isCommentPinVisibleAtVideoFrame({
        comment: scene2Comment,
        currentFrame: 149,
        liveRects: liveRectsWithSelector,
        hasLiveRectsMeasurement: true,
      }),
    ).toBe(true);

    // Hides when element unmounts mid-scene on another frame
    expect(
      isCommentPinVisibleAtVideoFrame({
        comment: scene2Comment,
        currentFrame: 149,
        liveRects: { '#other': { top: 0, left: 0, width: 10, height: 10 } },
        hasLiveRectsMeasurement: true,
      }),
    ).toBe(false);

    // Immediately hides across scene cut (F88 in [0..89] must not bleed into F90 even though |90-88|=2)
    expect(
      isCommentPinVisibleAtVideoFrame({
        comment: scene1EndComment,
        currentFrame: 90,
        liveRects: liveRectsWithSelector,
        hasLiveRectsMeasurement: true,
      }),
    ).toBe(false);

    // Hides far away within the same scene (|195 - 145| = 50 > 15 frames)
    expect(
      isCommentPinVisibleAtVideoFrame({
        comment: scene2Comment,
        currentFrame: 195,
        liveRects: liveRectsWithSelector,
        hasLiveRectsMeasurement: true,
      }),
    ).toBe(false);
  });

  it('handles VIDEO_STAGES messages and forwards stageId on video transport commands', () => {
    const onVideoStages = vi.fn();
    const outcome = handlePreviewMessage(
      {
        __codesign: true,
        type: 'VIDEO_STAGES',
        stages: [
          {
            meta: {
              stageId: 'hero-demo',
              stageName: 'Hero Demo',
              mode: 'embedded',
              width: 480,
              height: 320,
              fps: 30,
              durationInFrames: 180,
              posterFrame: 90,
              loop: true,
              scenes: [],
            },
            state: { frame: 30, playing: true, rate: 1, loop: true, loopRange: null },
          },
        ],
      },
      {
        onElementSelected: vi.fn(),
        onIframeError: vi.fn(),
        onElementRects: vi.fn(),
        onVideoStages,
      },
    );
    expect(outcome).toEqual({ status: 'handled', type: 'VIDEO_STAGES' });
    expect(onVideoStages).toHaveBeenCalledOnce();

    const postMessage = vi.fn();
    const fakeWin = { postMessage } as unknown as Window;
    expect(
      postVideoCommandToPreviewWindow(fakeWin, {
        type: 'VIDEO_SEEK',
        stageId: 'hero-demo',
        frame: 60,
      }),
    ).toBe(true);
    expect(postMessage).toHaveBeenCalledWith(
      { __codesign: true, type: 'VIDEO_SEEK', stageId: 'hero-demo', frame: 60 },
      '*',
    );
  });
});
