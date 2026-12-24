import type { Page } from 'puppeteer-core';

export interface SettledMotionStage {
  stageId: string;
  stageName?: string;
  mode: 'full' | 'embedded';
  fps: number;
  durationInFrames: number;
  posterFrame: number;
  loop: boolean;
}

export interface SettleMotionOptions {
  /** Wait up to this duration for stages to register when video runtime is present. */
  waitForStagesMs?: number | undefined;
}

/**
 * Settle all code-driven motion stages (`VIDEO_CONFIG` and `<MotionStage>`) on
 * a Puppeteer page to their deterministic `posterFrame`, pause playback, and
 * hide standalone playback controls (`[data-codesign-standalone-control="true"]`)
 * WITHOUT hiding the `#codesign-video-stage` wrapper around `#root`.
 *
 * Zero-overhead fast path: returns `[]` immediately when no video runtime is
 * mounted on the page.
 */
export async function settleMotionPosterFrames(
  page: Page,
  opts: SettleMotionOptions = {},
): Promise<SettledMotionStage[]> {
  const waitMs = Math.max(0, Math.min(5_000, opts.waitForStagesMs ?? 1_200));
  const stages = await page.evaluate(async (deadlineMs: number) => {
    const w = globalThis as unknown as {
      __codesign_video__?: {
        getStages?: () => unknown;
        pauseAll?: () => void;
        seekAllToPosterFrames?: () => Promise<Record<string, number>>;
      };
      requestAnimationFrame?: (cb: () => void) => number;
    };
    const ctrl = w.__codesign_video__;
    if (
      !ctrl ||
      typeof ctrl.getStages !== 'function' ||
      typeof ctrl.seekAllToPosterFrames !== 'function'
    ) {
      return [] as SettledMotionStage[];
    }

    // Wait briefly if stages mount asynchronously after load.
    const start = Date.now();
    let current = ctrl.getStages();
    while ((!Array.isArray(current) || current.length === 0) && Date.now() - start < deadlineMs) {
      await new Promise<void>((resolve) => setTimeout(resolve, 40));
      current = ctrl.getStages();
    }
    if (!Array.isArray(current) || current.length === 0) {
      return [] as SettledMotionStage[];
    }

    if (typeof ctrl.pauseAll === 'function') {
      ctrl.pauseAll();
    }
    const targets = await ctrl.seekAllToPosterFrames();

    // Hide ONLY standalone playback control overlays (never `#codesign-video-stage`!).
    const doc = (
      globalThis as unknown as {
        document?: {
          head?: { appendChild(el: unknown): void };
          createElement(tag: string): { id?: string; textContent?: string };
          getElementById(id: string): unknown;
          images?: Iterable<{ complete: boolean }>;
        };
      }
    ).document;
    if (doc && !doc.getElementById('codesign-export-hide-standalone-controls')) {
      const style = doc.createElement('style');
      style.id = 'codesign-export-hide-standalone-controls';
      style.textContent =
        '[data-codesign-standalone-control="true"], .cdv-hud { display: none !important; visibility: hidden !important; }';
      doc.head?.appendChild(style);
    }

    // Wait for any images revealed at posterFrame and flush two animation frames.
    if (doc?.images) {
      const imgDeadline = Date.now() + 1_500;
      while (Date.now() < imgDeadline) {
        const allComplete = Array.from(doc.images).every((img) => img.complete);
        if (allComplete) break;
        await new Promise<void>((resolve) => setTimeout(resolve, 30));
      }
    }
    const raf = w.requestAnimationFrame;
    if (typeof raf === 'function') {
      await new Promise<void>((resolve) => raf(() => raf(() => resolve())));
    }

    const updated = ctrl.getStages();
    if (!Array.isArray(updated)) return [] as SettledMotionStage[];
    const out: SettledMotionStage[] = [];
    for (let i = 0; i < updated.length && out.length < 32; i += 1) {
      const entry = updated[i] as {
        meta?: Record<string, unknown>;
        state?: Record<string, unknown>;
      };
      const meta = entry?.meta;
      if (!meta || typeof meta !== 'object') continue;
      const stageId = typeof meta['stageId'] === 'string' ? meta['stageId'] : '';
      if (!stageId) continue;
      const durationInFrames =
        typeof meta['durationInFrames'] === 'number' && Number.isFinite(meta['durationInFrames'])
          ? Math.max(1, Math.round(meta['durationInFrames']))
          : 300;
      const fps =
        typeof meta['fps'] === 'number' && Number.isFinite(meta['fps']) && meta['fps'] > 0
          ? meta['fps']
          : 30;
      const posterFrame =
        targets && typeof targets[stageId] === 'number' && Number.isFinite(targets[stageId])
          ? Math.min(durationInFrames - 1, Math.max(0, Math.round(targets[stageId])))
          : typeof entry?.state?.['frame'] === 'number' && Number.isFinite(entry.state['frame'])
            ? Math.min(durationInFrames - 1, Math.max(0, Math.round(entry.state['frame'])))
            : 0;
      out.push({
        stageId,
        ...(typeof meta['stageName'] === 'string' && meta['stageName'].trim().length > 0
          ? { stageName: meta['stageName'].trim() }
          : {}),
        mode: meta['mode'] === 'embedded' ? 'embedded' : 'full',
        fps,
        durationInFrames,
        posterFrame,
        loop: meta['loop'] !== false,
      });
    }
    return out;
  }, waitMs);

  return Array.isArray(stages) ? stages : [];
}

/**
 * Snapshot `<canvas>` elements inside deck/slide layouts into static `<img>`
 * replacements before `cloneNode(true)` deck expansion so canvas pixels are
 * never lost when PNG/PDF exporters clone slides (including non-motion decks
 * with Chart.js or custom 2D/WebGL charts).
 */
export async function snapshotCanvasesForClone(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const g = globalThis as unknown as {
      document?: {
        querySelectorAll(sel: string): Iterable<{
          id?: string;
          width: number;
          height: number;
          className: string;
          getAttribute(name: string): string | null;
          getBoundingClientRect?: () => { width: number; height: number };
          toDataURL(type?: string): string;
          parentNode?: { replaceChild(next: unknown, prev: unknown): void } | null;
        }>;
        createElement(tag: string): {
          id?: string;
          src?: string;
          className?: string;
          width?: number;
          height?: number;
          style?: { width?: string; height?: string; display?: string };
          decode?: () => Promise<void>;
          setAttribute(name: string, value: string): void;
        };
      };
      getComputedStyle?: (el: unknown) => {
        width?: string;
        height?: string;
        display?: string;
      };
    };
    const doc = g.document;
    if (!doc) return;
    const canvases = Array.from(doc.querySelectorAll('canvas'));
    if (canvases.length === 0) return;
    const replaced: Array<{ decode?: () => Promise<void> }> = [];
    for (const canvas of canvases) {
      if (canvas.width <= 0 || canvas.height <= 0 || !canvas.parentNode) continue;
      try {
        const dataUrl = canvas.toDataURL('image/png');
        if (!dataUrl.startsWith('data:image/png')) continue;
        const img = doc.createElement('img');
        img.src = dataUrl;
        if (canvas.id) img.id = canvas.id;
        if (canvas.className) img.className = canvas.className;
        const inlineStyle = canvas.getAttribute('style');
        if (inlineStyle) img.setAttribute('style', inlineStyle);
        const rect = canvas.getBoundingClientRect?.();
        const computed = g.getComputedStyle?.(canvas);
        if (img.style) {
          if (!img.style.width) {
            if (rect && rect.width > 0) img.style.width = `${rect.width}px`;
            else if (computed?.width && computed.width !== 'auto' && computed.width !== '0px') {
              img.style.width = computed.width;
            }
          }
          if (!img.style.height) {
            if (rect && rect.height > 0) img.style.height = `${rect.height}px`;
            else if (computed?.height && computed.height !== 'auto' && computed.height !== '0px') {
              img.style.height = computed.height;
            }
          }
          if (!img.style.display && computed?.display && computed.display !== 'none') {
            img.style.display = computed.display;
          }
        }
        img.setAttribute('width', String(canvas.width));
        img.setAttribute('height', String(canvas.height));
        img.setAttribute('data-codesign-canvas-snapshot', 'true');
        canvas.parentNode.replaceChild(img, canvas);
        replaced.push(img);
      } catch {
        /* ignore tainted canvas */
      }
    }
    if (replaced.length > 0) {
      await Promise.all(
        replaced.map((img) =>
          typeof img.decode === 'function' ? img.decode().catch(() => {}) : Promise.resolve(),
        ),
      );
    }
  });
}
