import { buildPreviewDocument } from '@open-codesign/runtime';
import { describe, expect, it, vi } from 'vitest';
import {
  buildThumbnailCsp,
  clearPreviewCardCachesForTest,
  hubScrollRootForCard,
  injectThumbnailStyle,
  needsJsxRuntime,
  needsThumbnailScripts,
  parseCachedPreview,
  readPreviewSourceForCard,
  THUMBNAIL_FREEZE_SHIM_BODY,
  workspaceBaseHrefForPreview,
} from './DesignCardPreview';

describe('needsJsxRuntime', () => {
  it('returns true for JSX that also contains <html> inside a return block', () => {
    // Regression for hub thumbnails rendering JSX source as plain text.
    // The `<html>` inside a `function App() { return <html>...</html> }` body
    // used to trigger the raw-HTML fast-path and bypass the babel runtime.
    const jsxWithHtmlTag = `const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{"a":1}/*EDITMODE-END*/;
function App() {
  return (
    <html>
      <body><h1>Hi</h1></body>
    </html>
  );
}
ReactDOM.createRoot(document.getElementById('root')).render(<App/>);`;
    expect(needsJsxRuntime(jsxWithHtmlTag)).toBe(true);
  });

  it('returns true for EDITMODE-marked JSX without <html>', () => {
    expect(
      needsJsxRuntime(
        `const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{"accent":"#000"}/*EDITMODE-END*/;\nfunction App(){ return <div/>; }`,
      ),
    ).toBe(true);
  });

  it('returns false for a real HTML document', () => {
    expect(
      needsJsxRuntime('<!doctype html>\n<html><head><title>x</title></head><body>hi</body></html>'),
    ).toBe(false);
  });

  it('returns false for plain body-only HTML with no JSX markers', () => {
    expect(needsJsxRuntime('<div>hello</div>')).toBe(false);
  });

  it('returns true for ReactDOM.createRoot even without EDITMODE marker', () => {
    expect(
      needsJsxRuntime(
        `function App(){return <p/>;}\nReactDOM.createRoot(document.getElementById('root')).render(<App/>);`,
      ),
    ).toBe(true);
  });
});

describe('needsThumbnailScripts', () => {
  it('enables scripts for executable inline, module, and local-src HTML scripts', () => {
    expect(
      needsThumbnailScripts(
        '<!doctype html><html><head></head><body><canvas></canvas><script>requestAnimationFrame(loop)</script></body></html>',
        'index.html',
      ),
    ).toBe(true);
    expect(
      needsThumbnailScripts(
        '<!doctype html><html><body><script type="module">draw()</script></body></html>',
        'index.html',
      ),
    ).toBe(true);
    expect(
      needsThumbnailScripts(
        '<!doctype html><html><body><script type="text/javascript; charset=utf-8">draw()</script></body></html>',
        'index.html',
      ),
    ).toBe(true);
    expect(
      needsThumbnailScripts(
        '<!doctype html><html><body><script src="./game.js"></script></body></html>',
        'index.html',
      ),
    ).toBe(true);
    expect(
      needsThumbnailScripts(
        '<!doctype html><html><body><script/src="./game.js"></script></body></html>',
        'index.html',
      ),
    ).toBe(true);
    // Unclosed `<!--` inside a JSON script block and abrupt HTML5 comments must not hide scripts.
    expect(
      needsThumbnailScripts(
        '<!doctype html><html><body><script type="application/json">{"comment":"<!--"}</script><script>draw()</script></body></html>',
        'index.html',
      ),
    ).toBe(true);
    expect(
      needsThumbnailScripts(
        '<!doctype html><html><body><!---><script>draw()</script></body></html>',
        'index.html',
      ),
    ).toBe(true);
    expect(
      needsThumbnailScripts(
        '<!doctype html><html><body><!--><script>draw()</script></body></html>',
        'index.html',
      ),
    ).toBe(true);
  });

  it('rejects non-executable script types, comments, raw-text elements, custom elements, empty scripts, and external-only scripts', () => {
    expect(
      needsThumbnailScripts('<!doctype html><html><body>static</body></html>', 'index.html'),
    ).toBe(false);
    expect(
      needsThumbnailScripts(
        '<!doctype html><html><head><script type="application/ld+json">{"@type":"WebPage"}</script></head><body>hi</body></html>',
        'index.html',
      ),
    ).toBe(false);
    expect(
      needsThumbnailScripts(
        '<!doctype html><html><head><script/type="application/ld+json">{"@type":"WebPage"}</script></head><body>hi</body></html>',
        'index.html',
      ),
    ).toBe(false);
    expect(
      needsThumbnailScripts(
        '<!doctype html><html><body><script type="application/json">{"x":1}</script><script type="text/template"><div>tpl</div></script><script type="importmap">{}</script></body></html>',
        'index.html',
      ),
    ).toBe(false);
    expect(
      needsThumbnailScripts(
        '<!doctype html><html><body><!-- <script>alert(1)</script> --><textarea><script>init()</script></textarea><style>/* <script>x()</script> */</style><noscript><script>x()</script></noscript><script-preview>hi</script-preview><script>   </script></body></html>',
        'index.html',
      ),
    ).toBe(false);
    expect(
      needsThumbnailScripts(
        '<!doctype html><html><body><script src="https://cdn.example.com/analytics.js"></script></body></html>',
        'index.html',
      ),
    ).toBe(false);
  });
});

describe('injectThumbnailStyle and thumbnail CSP', () => {
  it('prepends strict thumbnail CSP and freeze shim after <!doctype html> across malformed HTML edge cases', () => {
    // 1. Comment containing <head> and custom <head-nav> element must not swallow or corrupt shim.
    const commented =
      '<!-- layout with <head></head> --><head-nav>Nav</head-nav><script>loop()</script>';
    const outCommented = injectThumbnailStyle(commented, true, 'workspace://design-1/');
    expect(outCommented.startsWith('<!doctype html>\n')).toBe(true);
    expect(outCommented).toContain('data-codesign-thumbnail-csp');
    expect(outCommented).toContain('data-codesign-thumbnail-freeze');
    expect(outCommented).toContain('data-codesign-thumbnail-style');
    expect(outCommented).toContain('<head-nav>Nav</head-nav>');
    expect(outCommented.indexOf('data-codesign-thumbnail-csp')).toBeLessThan(
      outCommented.indexOf('data-codesign-thumbnail-freeze'),
    );
    expect(outCommented.indexOf('data-codesign-thumbnail-freeze')).toBeLessThan(
      outCommented.indexOf('<script>loop()</script>'),
    );

    // 2. <head> present without </head> must NOT silently drop THUMBNAIL_STYLE.
    const noCloseHead =
      '<!doctype html><head><title>x</title><script>draw()</script><body><canvas></canvas></body>';
    const outNoCloseHead = injectThumbnailStyle(noCloseHead, true);
    expect(outNoCloseHead.startsWith('<!doctype html>\n')).toBe(true);
    expect(outNoCloseHead).toContain('data-codesign-thumbnail-style');
    expect(outNoCloseHead.indexOf('data-codesign-thumbnail-style')).toBeLessThan(
      outNoCloseHead.indexOf('</body>'),
    );

    // 3. Early <script> before <head> and omitted <head> with </head> must still run shim first.
    const earlyScript =
      '<html lang="en"><script>window.early=true</script><head></head><body>ok</body></html>';
    const outEarly = injectThumbnailStyle(earlyScript, true);
    expect(outEarly.indexOf('data-codesign-thumbnail-freeze')).toBeLessThan(
      outEarly.indexOf('<script>window.early=true</script>'),
    );

    // 4. Body-only document with doctype stays in Standards Mode (<!doctype html> first).
    const bodyOnly = '<!DOCTYPE html><body><script>draw()</script></body>';
    const outBodyOnly = injectThumbnailStyle(bodyOnly, true);
    expect(outBodyOnly.startsWith('<!doctype html>\n')).toBe(true);
    expect(outBodyOnly).toContain('data-codesign-thumbnail-style');

    // 5. Strips slash-separated, semicolon-less/mixed entity-encoded, abrupt-comment, noscript,
    //    leading-`=` attr, tagname-`=`, and NBSP meta refresh variants; skips </head> in script/attrs.
    const refreshAndScriptStr =
      '<!doctype html><html><meta http-equiv="refresh" content="0;url=https://evil.example">' +
      '<meta/http-equiv="refresh" content="0">' +
      '<meta http-equiv="&#114;efresh" content="0">' +
      '<meta http-equiv="&#114efresh" content="0">' +
      '<meta http-equiv="&#x72&#x65&#x66&#x72&#x65&#x73&#x68" content="0">' +
      '<meta http-equiv="&#114&#101;fresh" content="0">' +
      '<meta x=a"b http-equiv="refresh" content="0">' +
      '<meta ="x http-equiv="refresh" content="0">' +
      '<div ="a><meta http-equiv="refresh" content="0">">' +
      '<div="a><meta http-equiv="refresh" content="0">">' +
      '<meta x=a\u00A0y="z http-equiv="refresh" content="0">' +
      '<!--><meta http-equiv="refresh" content="0">' +
      '<!-- comment --!><meta http-equiv="refresh" content="0">' +
      '</div foo="<!--"><meta http-equiv="refresh" content="0">' +
      '<?x <!-- ><meta http-equiv="refresh" content="0">' +
      '<noscript><meta http-equiv="refresh" content="0"></noscript>' +
      '<meta name="desc" content="put before </head>"><script>var s="</head>";</script><body>ok</body></html>';
    const outRefresh = injectThumbnailStyle(refreshAndScriptStr, false);
    expect(outRefresh).not.toContain('http-equiv="refresh"');
    expect(outRefresh).not.toContain('&#114');
    expect(outRefresh).not.toContain('&#x72');
    expect(outRefresh).toContain('<meta name="desc" content="put before </head>">');
    expect(outRefresh).toContain('var s="</head>";');
    expect(outRefresh.indexOf('data-codesign-thumbnail-style')).toBeLessThan(
      outRefresh.indexOf('</body>'),
    );

    // 6. BOM-prefixed HTML without doctype must not leave a stray \uFEFF inside <head>.
    const bomNoDoctype = '\uFEFF<html><head></head><body>ok</body></html>';
    const outBom = injectThumbnailStyle(bomNoDoctype, false);
    expect(outBom.startsWith('<!doctype html>\n')).toBe(true);
    expect(outBom).not.toContain('\uFEFF');
  });

  it('builds deny-by-default CSP blocking network exfiltration, media, workers, and frames while scoping workspace origin fail-closed', () => {
    const scriptedCsp = buildThumbnailCsp(true, 'workspace://design-42/screens/');
    expect(scriptedCsp).toContain("default-src 'none'");
    expect(scriptedCsp).toContain("connect-src 'none'");
    expect(scriptedCsp).toContain("media-src 'none'");
    expect(scriptedCsp).toContain("worker-src 'none'");
    expect(scriptedCsp).toContain("frame-src 'none'");
    expect(scriptedCsp).toContain("child-src 'none'");
    expect(scriptedCsp).toContain("object-src 'none'");
    expect(scriptedCsp).toContain("form-action 'none'");
    expect(scriptedCsp).toContain('base-uri workspace://design-42');
    expect(scriptedCsp).toContain(
      "script-src 'unsafe-inline' 'unsafe-eval' blob: data: workspace://design-42",
    );
    expect(scriptedCsp).toContain('img-src data: blob: workspace://design-42');
    expect(scriptedCsp).not.toMatch(/script-src[^;]*https:/);
    expect(scriptedCsp).not.toMatch(/img-src[^;]*https:/);

    // Underscore design IDs fall back to workspace: scheme; empty/invalid hostnames fail closed.
    expect(buildThumbnailCsp(true, 'workspace://design_1/')).toContain('base-uri workspace:');
    expect(buildThumbnailCsp(true, 'workspace:///missing-host')).toContain("base-uri 'none'");
    expect(buildThumbnailCsp(true, 'workspace:///missing-host')).not.toContain('workspace:');

    const staticCsp = buildThumbnailCsp(false);
    expect(staticCsp).toContain("script-src 'none'");
    expect(staticCsp).toContain("base-uri 'none'");
  });

  it('composes cleanly with buildPreviewDocument({ overlay: false }) without injecting OVERLAY_SCRIPT', () => {
    const baseHref = 'workspace://design-9/';
    const html = '<!doctype html><html><head></head><body><script>draw()</script></body></html>';
    const preview = buildPreviewDocument(html, { path: 'index.html', baseHref, overlay: false });
    const srcDoc = injectThumbnailStyle(preview, true, baseHref);
    expect(srcDoc).not.toContain('CODESIGN_OVERLAY_SCRIPT');
    expect(srcDoc).not.toContain("type: 'ELEMENT_SELECTED'");
    expect(srcDoc).toContain('<base href="workspace://design-9/" />');
    expect(srcDoc).toContain('data-codesign-thumbnail-csp');
    expect(srcDoc).toContain('data-codesign-thumbnail-freeze');
  });
});

describe('THUMBNAIL_FREEZE_SHIM_BODY behavioral execution', () => {
  function runShim(opts: { readyState?: 'loading' | 'complete'; numericTimers?: boolean } = {}) {
    vi.useFakeTimers();
    const rafQueue: Array<(ts: number) => void> = [];
    const origRaf = vi.fn((cb: (ts: number) => void) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    const pauseAnim = vi.fn();
    const pauseSvg = vi.fn();
    const mediaPlay = vi.fn(() => Promise.resolve());
    const speak = vi.fn();
    const docListeners = new Map<string, Array<() => void>>();

    class FakeMediaElement {
      play() {
        return mediaPlay();
      }
    }

    // Optional browser-like numeric timer table (IDs 1, 2, ...) where clearTimeout
    // and clearInterval share the same table and apply ToInt32 coercion like Chromium.
    const browserTimers = new Map<number, ReturnType<typeof setTimeout>>();
    let nextNumericId = 1;
    const browserSetTimeout = (fn: () => void, ms?: number) => {
      const id = nextNumericId++;
      const handle = globalThis.setTimeout(() => {
        browserTimers.delete(id);
        fn();
      }, ms);
      browserTimers.set(id, handle);
      return id;
    };
    const browserClearTimer = (rawId: unknown) => {
      const coerced = Number(rawId) | 0;
      const handle = browserTimers.get(coerced);
      if (handle !== undefined) {
        globalThis.clearTimeout(handle);
        browserTimers.delete(coerced);
      }
    };

    const cancelRafSpy = vi.fn();
    const fakeWindow: Record<string, unknown> = {
      requestAnimationFrame: origRaf,
      cancelAnimationFrame: cancelRafSpy,
      setInterval: vi.fn(() => 99),
      clearInterval: browserClearTimer,
      setTimeout: opts.numericTimers ? browserSetTimeout : globalThis.setTimeout.bind(globalThis),
      clearTimeout: opts.numericTimers
        ? browserClearTimer
        : globalThis.clearTimeout.bind(globalThis),
      HTMLMediaElement: FakeMediaElement,
      speechSynthesis: { speak },
    };
    const fakeDocument = {
      readyState: (opts.readyState ?? 'complete') as 'loading' | 'interactive' | 'complete',
      addEventListener: (event: string, cb: () => void) => {
        const list = docListeners.get(event) ?? [];
        list.push(cb);
        docListeners.set(event, list);
      },
      getAnimations: () => [{ pause: pauseAnim }],
      querySelectorAll: (sel: string) => (sel === 'svg' ? [{ pauseAnimations: pauseSvg }] : []),
    };

    new Function('window', 'document', THUMBNAIL_FREEZE_SHIM_BODY)(fakeWindow, fakeDocument);

    const flushNextFrame = (ts: number) => {
      const cb = rafQueue.shift();
      cb?.(ts);
    };
    const fireDomContentLoaded = () => {
      fakeDocument.readyState = 'interactive';
      for (const cb of docListeners.get('DOMContentLoaded') ?? []) cb();
    };

    return {
      fakeWindow,
      fakeDocument,
      origRaf,
      cancelRafSpy,
      rafQueue,
      flushNextFrame,
      fireDomContentLoaded,
      pauseAnim,
      pauseSvg,
      mediaPlay,
      speak,
    };
  }

  it('sets headless flag, mocks WebAudio/media/speech safely without throwing, and neutralizes setInterval', async () => {
    try {
      const { fakeWindow, mediaPlay, speak } = runShim();
      expect(fakeWindow['__CODESIGN_HEADLESS__']).toBe(true);
      expect(
        (fakeWindow['setInterval'] as (fn: () => void, ms: number) => number)(() => {}, 16),
      ).toBe(0);

      // WebAudio graph setup + Promise methods + instanceof/toString/valueOf/ConstantSourceNode must not throw.
      const AudioCtor = fakeWindow['AudioContext'] as new () => Record<string, unknown>;
      const OfflineCtor = fakeWindow['OfflineAudioContext'] as new (
        ch: number,
        len: number,
        rate: number,
      ) => Record<string, unknown>;
      const ac = new AudioCtor();
      expect(ac instanceof AudioCtor).toBe(true);
      expect(ac['state']).toBe('suspended');
      expect(ac['then']).toBeUndefined();
      expect(String(ac)).toBe('');
      expect((ac['toString'] as () => string)()).toBe('[object AudioContext]');
      const osc = (ac['createOscillator'] as () => Record<string, unknown>)();
      expect((osc['toString'] as () => string)()).toBe('[object AudioNode]');
      expect((osc['valueOf'] as () => number)()).toBe(0);
      const gain = (ac['createGain'] as () => Record<string, unknown>)();
      const freq = osc['frequency'] as Record<string, unknown>;
      freq['value'] = 440;
      expect(freq['value']).toBe(440);
      (freq['setValueAtTime'] as (v: number, t: number) => unknown)(440, 0);
      const constantSource = (ac['createConstantSource'] as () => Record<string, unknown>)();
      const offset = constantSource['offset'] as Record<string, unknown>;
      (offset['setValueAtTime'] as (v: number, t: number) => unknown)(1, 0);
      const chained = (osc['connect'] as (d: unknown) => Record<string, unknown>)(gain);
      (chained['connect'] as (d: unknown) => unknown)(ac['destination']);
      (osc['start'] as () => void)();
      await expect((ac['resume'] as () => Promise<void>)()).resolves.toBeUndefined();
      const decodedCb = vi.fn();
      const decoded = (await (
        ac['decodeAudioData'] as (b: ArrayBuffer, ok: (d: unknown) => void) => Promise<unknown>
      )(new ArrayBuffer(8), decodedCb)) as { duration: number; length: number };
      expect(decodedCb).toHaveBeenCalledWith(decoded);
      expect(decoded.duration).toBeGreaterThan(0);
      // Extreme sampleRate with invalid length must not throw RangeError or OOM.
      const hugeBuf = (
        ac['createBuffer'] as (
          ch: number,
          len: number,
          rate: number,
        ) => {
          length: number;
          duration: number;
        }
      )(1, 0, 1e10);
      expect(hugeBuf.length).toBeLessThanOrEqual(44100);
      expect(hugeBuf.duration).toBeGreaterThan(0);
      const offline = new OfflineCtor(2, 44100, 44100);
      await expect((offline['startRendering'] as () => Promise<unknown>)()).resolves.toBeDefined();

      // Media play on an actual instance and speechSynthesis are neutralized.
      const MediaEl = fakeWindow['HTMLMediaElement'] as new () => { play: () => Promise<void> };
      await expect(new MediaEl().play()).resolves.toBeUndefined();
      expect(mediaPlay).not.toHaveBeenCalled();
      (fakeWindow['speechSynthesis'] as { speak: (u: unknown) => void }).speak('hi');
      expect(speak).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('batches multi-widget rAF callbacks by frame (allowing 3 ticks) and pauses WAAPI/SVG animations', () => {
    try {
      const { fakeWindow, flushNextFrame, pauseAnim, pauseSvg } = runShim();
      const raf = fakeWindow['requestAnimationFrame'] as (cb: (ts: number) => void) => number;
      const cancelRaf = fakeWindow['cancelAnimationFrame'] as (id: number) => void;

      // 6 widgets all register rAF on Frame 1; 1 is cancelled before flush.
      const painted: string[] = [];
      for (let i = 1; i <= 5; i += 1) {
        raf(() => painted.push(`w${i}`));
      }
      const cancelledId = raf(() => painted.push('cancelled'));
      cancelRaf(cancelledId);

      // One widget also drives a continuous loop across frames.
      let loopTicks = 0;
      const loop = () => {
        loopTicks += 1;
        raf(loop);
      };
      raf(loop);

      flushNextFrame(16); // Frame 1: all 5 widgets + loop tick 1 run
      expect(painted).toEqual(['w1', 'w2', 'w3', 'w4', 'w5']);
      expect(loopTicks).toBe(1);
      expect(pauseAnim).not.toHaveBeenCalled();

      flushNextFrame(32); // Frame 2: loop tick 2 runs
      expect(loopTicks).toBe(2);

      flushNextFrame(48); // Frame 3: loop tick 3 runs, then freezes and pauses WAAPI/SVG
      expect(loopTicks).toBe(3);
      expect(pauseAnim).toHaveBeenCalledOnce();
      expect(pauseSvg).toHaveBeenCalledOnce();

      // Frame 4 is blocked completely.
      expect(raf(() => painted.push('late'))).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('runs the first 32 synchronous batched setTimeout calls, caps recursive loops, and blocks clearInterval/coerced clearTimeout bypasses', () => {
    try {
      const { fakeWindow, pauseAnim, pauseSvg } = runShim({ numericTimers: true });
      const setTimeoutFn = fakeWindow['setTimeout'] as (fn: () => void, ms?: number) => unknown;
      const clearTimeoutFn = fakeWindow['clearTimeout'] as (id: unknown) => void;
      const clearIntervalFn = fakeWindow['clearInterval'] as (id: unknown) => void;

      // Attempt Chromium-style timer-table bypasses (including stateful valueOf TOCTOU) against IDs 1 & 2.
      let valueOfCalls = 0;
      const toctouId = {
        valueOf() {
          valueOfCalls += 1;
          return valueOfCalls <= 2 ? 999 : 1;
        },
      };
      for (const candidate of [1, 2, '1', '2', 1.5, 2.9, true, toctouId]) {
        clearIntervalFn(candidate);
        clearTimeoutFn(candidate);
      }

      // Long-delayed timer beyond settle window is rejected immediately.
      expect(setTimeoutFn(() => {}, 5_000)).toBe(0);

      // Synchronous batch of 40 timers: first 32 must execute; 33..40 return 0 and never run.
      let ran = 0;
      const results: unknown[] = [];
      for (let i = 0; i < 40; i += 1) {
        results.push(
          setTimeoutFn(() => {
            ran += 1;
          }, 0),
        );
      }
      expect(results.slice(0, 32).every((id) => id !== 0)).toBe(true);
      expect(results.slice(32).every((id) => id === 0)).toBe(true);

      vi.advanceTimersByTime(100);
      expect(ran).toBe(32);

      // Internal settle deadline must still fire at 1200ms despite clearInterval/coerced clearTimeout attempts.
      vi.advanceTimersByTime(1_200);
      expect(pauseAnim).toHaveBeenCalledOnce();
      expect(pauseSvg).toHaveBeenCalledOnce();
      expect(setTimeoutFn(() => {}, 0)).toBe(0);
      expect((fakeWindow['requestAnimationFrame'] as (cb: () => void) => number)(() => {})).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('defers the 1200ms settle timer until DOMContentLoaded so heavy Babel parsing does not starve initial paint', () => {
    try {
      const { fakeWindow, fireDomContentLoaded, flushNextFrame, pauseAnim, cancelRafSpy } = runShim(
        {
          readyState: 'loading',
          numericTimers: true,
        },
      );
      const raf = fakeWindow['requestAnimationFrame'] as (cb: () => void) => number;

      // 2000ms elapses while React + Babel parse before DOMContentLoaded: rAF must still be open.
      vi.advanceTimersByTime(2_000);
      expect(pauseAnim).not.toHaveBeenCalled();
      let painted = false;
      expect(
        raf(() => {
          painted = true;
        }),
      ).toBeGreaterThan(0);
      flushNextFrame(2016);
      expect(painted).toBe(true);

      // Once DOMContentLoaded fires, the 1200ms settle window kicks in and freezes cleanly.
      fireDomContentLoaded();
      vi.advanceTimersByTime(1_199);
      expect(pauseAnim).not.toHaveBeenCalled();
      // Queue an in-flight rAF right before freezeAll() fires; it must NOT execute after freeze.
      let postFreezeRan = false;
      expect(
        raf(() => {
          postFreezeRan = true;
        }),
      ).toBeGreaterThan(0);
      vi.advanceTimersByTime(1);
      expect(pauseAnim).toHaveBeenCalledOnce();
      expect(cancelRafSpy).toHaveBeenCalled();
      flushNextFrame(3216);
      expect(postFreezeRan).toBe(false);
      expect(raf(() => {})).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('enforces the 5000ms hard cap when DOMContentLoaded never fires and keeps freezeAll idempotent', () => {
    try {
      const { fakeWindow, fireDomContentLoaded, pauseAnim } = runShim({
        readyState: 'loading',
        numericTimers: true,
      });
      const raf = fakeWindow['requestAnimationFrame'] as (cb: () => void) => number;

      // DOMContentLoaded fires late at 4500ms; 5000ms hard cap fires first at +500ms,
      // and the 1200ms settle timer must not double-fire freezeAll().
      vi.advanceTimersByTime(4_500);
      fireDomContentLoaded();
      vi.advanceTimersByTime(500);
      expect(pauseAnim).toHaveBeenCalledOnce();
      expect(raf(() => {})).toBe(0);
      vi.advanceTimersByTime(2_000);
      expect(pauseAnim).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('DesignCardPreview source helpers', () => {
  it('keeps the resolved source path when reading v3 cache entries', () => {
    expect(
      parseCachedPreview(
        JSON.stringify({
          schemaVersion: 1,
          path: 'screens/App.jsx',
          content: 'function App(){ return <main />; }',
        }),
      ),
    ).toEqual({
      path: 'screens/App.jsx',
      content: 'function App(){ return <main />; }',
    });
  });

  it('falls back for legacy raw cache entries', () => {
    expect(parseCachedPreview('<main>legacy</main>')).toEqual({
      path: 'index.html',
      content: '<main>legacy</main>',
    });
  });

  it('builds workspace base hrefs from resolved nested source paths', () => {
    expect(
      workspaceBaseHrefForPreview(
        { id: 'design-1', workspacePath: '/Users/alice/CoDesign/Nested' },
        'screens/App.jsx',
      ),
    ).toBe('workspace://design-1/screens/');
  });

  it('uses the hub scroll container as the thumbnail visibility root', () => {
    const root = { nodeType: 1 };
    const card = {
      closest: (selector: string) => (selector === '[data-codesign-hub-scroll-root]' ? root : null),
    } as unknown as HTMLElement;

    expect(hubScrollRootForCard(card)).toBe(root);
  });

  it('dedupes concurrent preview source reads for the same design version', async () => {
    clearPreviewCardCachesForTest();
    const globalWithWindow = globalThis as unknown as { window?: { codesign?: unknown } };
    const previousWindow = globalWithWindow.window;
    const list = vi.fn(
      async () =>
        new Promise<Array<{ artifactSource: string }>>((resolve) =>
          setTimeout(() => resolve([{ artifactSource: '<main>cached once</main>' }]), 0),
        ),
    );
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        codesign: {
          snapshots: { list },
        },
      },
    });

    try {
      const [first, second] = await Promise.all([
        readPreviewSourceForCard('design-1', '2026-05-05T00:00:00.000Z'),
        readPreviewSourceForCard('design-1', '2026-05-05T00:00:00.000Z'),
      ]);

      expect(list).toHaveBeenCalledTimes(1);
      expect(first).toEqual(second);
      expect(first?.content).toBe('<main>cached once</main>');
    } finally {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: previousWindow,
      });
      clearPreviewCardCachesForTest();
    }
  });

  it('uses the files API to resolve snapshot references to workspace source', async () => {
    clearPreviewCardCachesForTest();
    const globalWithWindow = globalThis as unknown as { window?: { codesign?: unknown } };
    const previousWindow = globalWithWindow.window;
    const list = vi.fn(async () => [
      {
        artifactSource: '<!doctype html><body><!-- artifact source lives in index.jsx --></body>',
      },
    ]);
    const read = vi.fn(async (_designId: string, path: string) => ({
      path,
      kind: 'jsx' as const,
      size: 53,
      updatedAt: '2026-05-05T00:00:00.000Z',
      content: 'function App(){ return <main id="workspace-source">Hi</main>; }',
    }));
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        codesign: {
          snapshots: { list },
          files: { read },
        },
      },
    });

    try {
      const result = await readPreviewSourceForCard('design-1', '2026-05-05T00:00:01.000Z');

      expect(result).toEqual({
        path: 'index.jsx',
        content: 'function App(){ return <main id="workspace-source">Hi</main>; }',
      });
      expect(read).toHaveBeenCalledWith('design-1', 'index.jsx');
    } finally {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: previousWindow,
      });
      clearPreviewCardCachesForTest();
    }
  });
});
