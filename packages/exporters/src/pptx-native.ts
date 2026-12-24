import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, Page } from 'puppeteer-core';
import { findSystemChrome } from './chrome-discovery';
import { settleMotionPosterFrames } from './motion-settle';
import type { ExportPptxOptions } from './pptx';
import type {
  BrowserConstructor,
  BrowserDocument,
  BrowserElement,
  BrowserHtmlElement,
  BrowserStyle,
  BrowserStyledElement,
  BrowserWindow,
} from './pptx-browser-types';
import { extractNativeSlide } from './pptx-dom';
import type { NativeSlideModel } from './pptx-model';
import { buildExportHtmlDocument, shouldRenderForStaticDom } from './rendered-html';

type Element = BrowserElement;
type HTMLElement = BrowserHtmlElement;
type SVGElement = BrowserStyledElement;
declare const document: BrowserDocument;
declare const window: BrowserWindow;
declare const Element: BrowserConstructor<Element>;
declare const HTMLElement: BrowserConstructor<HTMLElement>;
declare const getComputedStyle: (element: Element, pseudo?: string | null) => BrowserStyle;
declare const requestAnimationFrame: (callback: (time: number) => void) => number;

const SLIDE_SELECTOR =
  '[data-pptx-slide], [data-slide], [data-slide-container], [data-slide-id], .slide';

async function waitForSlideAssets(page: Page, timeout: number): Promise<void> {
  await page.waitForFunction(() => Array.from(document.images).every((image) => image.complete), {
    timeout,
  });
  await page.waitForFunction(() => document.fonts.status === 'loaded', { timeout });
  await page.evaluate(async () => {
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
}

async function resolvePlatformFonts(page: Page): Promise<Record<string, string>> {
  const session = await page.createCDPSession();
  try {
    await session.send('DOM.enable');
    await session.send('CSS.enable');
    const doc = await session.send('DOM.getDocument', { depth: -1 });
    const nodes: { nodeId: number; id: string }[] = [];
    const visit = (node: typeof doc.root) => {
      const attributes = node.attributes ?? [];
      const index = attributes.indexOf('data-codesign-pptx-node');
      const id = attributes[index + 1];
      if (
        index >= 0 &&
        id &&
        node.children?.some((child) => child.nodeType === 3 && child.nodeValue.trim())
      )
        nodes.push({ nodeId: node.nodeId, id });
      for (const child of node.children ?? []) visit(child);
    };
    visit(doc.root);
    const result: Record<string, string> = {};
    for (let index = 0; index < nodes.length; index += 16) {
      await Promise.all(
        nodes.slice(index, index + 16).map(async (node) => {
          const { fonts } = await session.send('CSS.getPlatformFontsForNode', {
            nodeId: node.nodeId,
          });
          const font = fonts.sort((a, b) => b.glyphCount - a.glyphCount)[0];
          if (font) result[node.id] = font.familyName;
        }),
      );
    }
    return result;
  } finally {
    await session.detach();
  }
}

/** Visibility changes preserve layout while ensuring local captures contain no sibling/native text. */
async function isolateCapture(
  page: Page,
  selector: string,
  mode: 'subtree' | 'decoration' | 'before' | 'after',
) {
  await page.evaluate(
    (input) => {
      const target = document.querySelector(input.selector);
      if (!(target instanceof Element)) throw new Error('PPTX capture source disappeared.');
      const all = Array.from(document.querySelectorAll<HTMLElement | SVGElement>('*'));
      const original = all.map((el) => ({
        el,
        style: el.getAttribute('style'),
        visible: getComputedStyle(el).visibility === 'visible',
        pseudos: ['before', 'after'].filter(
          (name) => getComputedStyle(el, `::${name}`).visibility === 'visible',
        ),
      }));
      const stylesheet = document.createElement('style');
      const state = window as unknown as { __pptxRestoreCapture?: () => void };
      state.__pptxRestoreCapture = () => {
        stylesheet.remove();
        for (const { el, style } of original) {
          if (style === null) el.removeAttribute('style');
          else el.setAttribute('style', style);
        }
        delete state.__pptxRestoreCapture;
      };
      for (const { el } of original) el.style.setProperty('visibility', 'hidden', 'important');
      // The HTML/body canvas background can paint even when visibility is hidden.
      for (const el of [document.documentElement, document.body]) {
        if (el !== target && !target.contains(el))
          el.style.setProperty('background', 'transparent', 'important');
      }
      const current = target as HTMLElement | SVGElement;
      stylesheet.textContent = '*::before,*::after{visibility:hidden!important}';
      if (input.mode === 'subtree') {
        for (const { el, visible, pseudos } of original)
          if (visible && (el === target || target.contains(el))) {
            el.style.setProperty('visibility', 'visible', 'important');
            const id = el.getAttribute('data-codesign-pptx-node');
            if (id)
              for (const name of pseudos)
                stylesheet.textContent += `[data-codesign-pptx-node="${id}"]::${name}{visibility:visible!important}`;
          }
      } else if (input.mode === 'decoration') {
        current.style.setProperty('visibility', 'visible', 'important');
        current.style.setProperty('-webkit-text-fill-color', 'transparent', 'important');
        current.style.setProperty('text-shadow', 'none', 'important');
        current.style.setProperty('text-decoration-color', 'transparent', 'important');
        stylesheet.textContent += `${input.selector}::before,${input.selector}::after{visibility:hidden!important}`;
      } else {
        stylesheet.textContent += `${input.selector}::${input.mode}{visibility:visible!important}`;
      }
      document.head.appendChild(stylesheet);
    },
    { selector, mode },
  );
}

export async function renderNativeSlides(
  artifactSource: string,
  opts: ExportPptxOptions,
): Promise<NativeSlideModel[]> {
  const puppeteer = (await import('puppeteer-core')).default;
  const executablePath = opts.chromePath ?? (await findSystemChrome());
  const html = await buildExportHtmlDocument(artifactSource, opts);
  const timeout = opts.renderTimeoutMs ?? 45_000;
  const viewport = opts.viewport ?? { width: 1280, height: 720 };
  if (![viewport.width, viewport.height].every((value) => Number.isInteger(value) && value > 0))
    throw new Error('PPTX viewport dimensions must be positive integers.');
  const userDataDir = await mkdtemp(join(tmpdir(), 'codesign-pptx-native-'));
  let browser: Browser | undefined;
  try {
    browser = await puppeteer.launch({
      executablePath,
      headless: true,
      userDataDir,
      args: [
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
      ],
    });
    const page = await browser.newPage();
    page.setDefaultTimeout(timeout);
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(String(error)));
    await page.setViewport({ ...viewport, deviceScaleFactor: 2 });
    await page.setContent(html, { waitUntil: 'load', timeout });
    if (shouldRenderForStaticDom(artifactSource, opts))
      await page.waitForFunction(
        () => (document.getElementById('root')?.childElementCount ?? 0) > 0,
      );
    await page.addStyleTag({
      content: `
      *, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }
      [data-pptx-ignore] { display: none !important; }
      html, body { margin: 0 !important; scroll-behavior: auto !important; }
    `,
    });
    await page.evaluate(() => {
      for (const image of document.images) image.loading = 'eager';
    });
    await waitForSlideAssets(page, timeout);
    await settleMotionPosterFrames(page);
    if (pageErrors.length) throw new Error(`Slide runtime error: ${pageErrors[0]}`);
    const discoverSlides = () =>
      page.evaluate(
        (input) => {
          for (const el of document.querySelectorAll(
            '[data-codesign-pptx-page], [data-codesign-pptx-node]',
          )) {
            el.removeAttribute('data-codesign-pptx-page');
            el.removeAttribute('data-codesign-pptx-node');
          }
          let candidates = Array.from(document.querySelectorAll(input.selector));
          let poster = false;
          if (!candidates.length && !input.custom) {
            const posters = Array.from(
              document.querySelectorAll('[data-pptx-poster], [class]'),
            ).filter((el) => {
              const style = getComputedStyle(el);
              const rect = el.getBoundingClientRect();
              if (
                style.display === 'none' ||
                style.visibility !== 'visible' ||
                rect.width <= 0 ||
                rect.height <= 0 ||
                el.closest('[data-pptx-ignore]')
              )
                return false;
              return (
                el.hasAttribute('data-pptx-poster') ||
                (Array.from(el.classList).some((name) => /(^|[-_])poster$/i.test(name)) &&
                  style.aspectRatio !== 'auto' &&
                  rect.height > rect.width)
              );
            });
            const outerPosters = posters.filter(
              (el) => !posters.some((other) => other !== el && other.contains(el)),
            );
            // A unique, explicitly proportioned poster is safer than guessing among arbitrary cards/articles.
            if (outerPosters.length === 1) {
              candidates = outerPosters;
              poster = true;
            }
          }
          if (!candidates.length && !input.custom)
            candidates = Array.from(document.querySelectorAll('section'));
          let fallback = false;
          if (!candidates.length && !input.custom) {
            candidates = [document.getElementById('root') ?? document.body];
            fallback = true;
          }
          const slides = candidates.filter(
            (el) => !candidates.some((other) => other !== el && other.contains(el)),
          );
          const ancestors = new Set<HTMLElement>();
          for (const [index, el] of slides.entries()) {
            el.setAttribute('data-codesign-pptx-page', String(index));
            let parent = el.parentElement;
            while (parent) {
              ancestors.add(parent);
              parent = parent.parentElement;
            }
          }
          const state = window as unknown as {
            __pptxRestorePage?: () => void;
            __pptxSlideActivation?: {
              display: string;
              activeClasses: string[];
              otherClasses: string[];
              marks: Array<{ name: string; shown: string | null; other: string | null }>;
            } | null;
          };
          const original = [...ancestors, ...slides].map((el) => ({
            el,
            attrs: el
              .getAttributeNames()
              .map((name) => [name, el.getAttribute(name)] as [string, string | null]),
          }));
          const visibleSlides = slides.filter((el) => getComputedStyle(el).display !== 'none');
          let activation: {
            display: string;
            activeClasses: string[];
            otherClasses: string[];
            marks: Array<{ name: string; shown: string | null; other: string | null }>;
          } | null = null;
          if (slides.length >= 2 && visibleSlides.length === 1) {
            const active = visibleSlides[0] as HTMLElement;
            const others = slides.filter((el) => el !== active);
            const hidesActive = (change: () => void): boolean => {
              const saved = active
                .getAttributeNames()
                .map((name) => [name, active.getAttribute(name)] as [string, string | null]);
              active.style.transition = 'none';
              change();
              const style = getComputedStyle(active);
              const hidden =
                style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0';
              for (const name of active.getAttributeNames()) active.removeAttribute(name);
              for (const [name, value] of saved) {
                if (value !== null) active.setAttribute(name, value);
              }
              return hidden;
            };
            const setMark = (el: Element, name: string, value: string | null): void => {
              if (value === null) el.removeAttribute(name);
              else el.setAttribute(name, value);
            };
            const firstOther = others[0] as HTMLElement;
            const activeClasses = Array.from(active.classList).filter(
              (name) =>
                others.every((el) => !el.classList.contains(name)) &&
                hidesActive(() => active.classList.remove(name)),
            );
            const otherClasses = Array.from(firstOther.classList).filter(
              (name) =>
                !active.classList.contains(name) &&
                others.every((el) => el.classList.contains(name)) &&
                hidesActive(() => active.classList.add(name)),
            );
            const marks = Array.from(new Set(slides.flatMap((el) => el.getAttributeNames())))
              .filter(
                (name) =>
                  name !== 'class' && name !== 'style' && !name.startsWith('data-codesign-pptx-'),
              )
              .map((name) => ({
                name,
                shown: active.getAttribute(name),
                other: firstOther.getAttribute(name),
              }))
              .filter(
                (mark) =>
                  mark.shown !== mark.other &&
                  others.every((el) => el.getAttribute(mark.name) === mark.other) &&
                  hidesActive(() => setMark(active, mark.name, mark.other)),
              );
            activation = {
              display: getComputedStyle(active).display,
              activeClasses,
              otherClasses,
              marks,
            };
          }
          state.__pptxSlideActivation = activation;
          state.__pptxRestorePage = () => {
            for (const { el, attrs } of original) {
              for (const name of el.getAttributeNames()) el.removeAttribute(name);
              for (const [name, value] of attrs) {
                if (value !== null) el.setAttribute(name, value);
              }
            }
          };
          return { count: slides.length, fallback, poster };
        },
        { selector: opts.slideSelector ?? SLIDE_SELECTOR, custom: !!opts.slideSelector },
      );
    let metadata = await discoverSlides();
    if (!metadata.count) throw new Error('No slides matched the supplied PPTX slideSelector.');
    // Some React decks mount one page at a time. Only follow explicit, contiguous
    // numbered slide navigation outside the artboard, never arbitrary next buttons.
    const navigation =
      metadata.count === 1 && !metadata.fallback && !opts.slideSelector
        ? await page.evaluate(() => {
            const groups = Array.from(document.querySelectorAll('nav,[role="navigation"]'))
              .filter((nav) => !nav.closest('[data-codesign-pptx-page]'))
              .map((nav) =>
                Array.from(nav.querySelectorAll('button[aria-label]'))
                  .map((button) => {
                    const label = button.getAttribute('aria-label') ?? '';
                    const match = label.match(/^(?:第\s*(\d+)\s*页|(?:slide|page)\s+(\d+)\b)/i);
                    return { label, page: Number(match?.[1] ?? match?.[2] ?? 0) };
                  })
                  .filter((entry) => entry.page > 0),
              )
              .filter(
                (entries) =>
                  entries.length > 1 &&
                  entries.length <= 100 &&
                  entries.every((entry, index) => entry.page === index + 1),
              );
            return groups.length === 1 ? (groups[0]?.map((entry) => entry.label) ?? []) : [];
          })
        : [];
    const models: NativeSlideModel[] = [];
    const pageCount = navigation.length || metadata.count;
    const signatures = new Set<string>();
    for (let index = 0; index < pageCount; index++) {
      if (navigation.length) {
        await page.evaluate((label) => {
          (window as unknown as { __pptxRestorePage?: () => void }).__pptxRestorePage?.();
          const buttons = Array.from(
            document.querySelectorAll<HTMLElement>('nav button,[role="navigation"] button'),
          ).filter(
            (button) =>
              button.getAttribute('aria-label') === label &&
              !button.closest('[data-codesign-pptx-page]'),
          );
          if (buttons.length !== 1) throw new Error('PPTX numbered slide navigation changed.');
          buttons[0]?.click();
        }, navigation[index]);
        await waitForSlideAssets(page, timeout);
        await settleMotionPosterFrames(page, { waitForStagesMs: 600 });
        metadata = await discoverSlides();
        if (metadata.count !== 1) throw new Error('PPTX dynamic slide container changed.');
        const signature = await page.$eval('[data-codesign-pptx-page="0"]', (el) => {
          const copy = (el as unknown as Element).cloneNode(true);
          for (const node of [copy, ...Array.from(copy.querySelectorAll('*'))])
            for (const attribute of Array.from(node.attributes))
              if (attribute.name.startsWith('data-codesign-pptx-'))
                node.removeAttribute(attribute.name);
          return copy.outerHTML;
        });
        if (signatures.has(signature))
          throw new Error(
            `PPTX page ${index + 1} did not change after numbered navigation; export stopped to avoid missing pages.`,
          );
        signatures.add(signature);
      }
      const pageIndex = navigation.length ? 0 : index;
      await page.evaluate(
        (input) => {
          const state = window as unknown as {
            __pptxRestorePage?: () => void;
            __pptxSlideActivation?: {
              display: string;
              activeClasses: string[];
              otherClasses: string[];
              marks: Array<{ name: string; shown: string | null; other: string | null }>;
            } | null;
          };
          state.__pptxRestorePage?.();
          const el = document.querySelector<HTMLElement>(
            `[data-codesign-pptx-page="${input.index}"]`,
          );
          if (!(el instanceof HTMLElement))
            throw new Error('PPTX slide container changed or is not an HTML element.');
          const activation = state.__pptxSlideActivation ?? null;
          for (const other of document.querySelectorAll<HTMLElement>('[data-codesign-pptx-page]')) {
            if (other === el) continue;
            if (activation !== null) {
              other.classList.remove(...activation.activeClasses);
              other.classList.add(...activation.otherClasses);
              for (const mark of activation.marks) {
                if (mark.other === null) other.removeAttribute(mark.name);
                else other.setAttribute(mark.name, mark.other);
              }
            }
            other.style.setProperty('display', 'none', 'important');
          }
          // The export document is private. Remove preview-only ancestor transforms, not design transforms inside a slide.
          for (let parent = el.parentElement; parent; parent = parent.parentElement) {
            for (const property of [
              'transform',
              'rotate',
              'scale',
              'translate',
              'perspective',
              'filter',
              'backdrop-filter',
              'contain',
              'clip-path',
              'mask-image',
            ])
              parent.style.setProperty(property, 'none', 'important');
            parent.style.setProperty('zoom', '1', 'important');
            parent.style.setProperty('overflow', 'visible', 'important');
            parent.style.setProperty('clip', 'auto', 'important');
            parent.style.setProperty('opacity', '1', 'important');
            if (getComputedStyle(parent).display === 'none')
              parent.style.setProperty('display', 'block', 'important');
          }
          if (activation !== null) {
            el.classList.remove(...activation.otherClasses);
            el.classList.add(...activation.activeClasses);
            for (const mark of activation.marks) {
              if (mark.shown === null) el.removeAttribute(mark.name);
              else el.setAttribute(mark.name, mark.shown);
            }
          }
          if (getComputedStyle(el).display === 'none') el.classList.add('active');
          if (getComputedStyle(el).display === 'none')
            el.style.setProperty(
              'display',
              activation?.display && activation.display !== 'none' ? activation.display : 'block',
              'important',
            );
          const s = getComputedStyle(el);
          const px = (value: string) => Number.parseFloat(value) || 0;
          const contentBox = s.boxSizing !== 'border-box';
          let width =
            px(s.width) +
            (contentBox
              ? px(s.paddingLeft) +
                px(s.paddingRight) +
                px(s.borderLeftWidth) +
                px(s.borderRightWidth)
              : 0);
          let height =
            px(s.height) +
            (contentBox
              ? px(s.paddingTop) +
                px(s.paddingBottom) +
                px(s.borderTopWidth) +
                px(s.borderBottomWidth)
              : 0);
          if (input.fallback) {
            width = Math.max(width, el.scrollWidth);
            height = Math.max(height, el.scrollHeight);
          }
          el.style.setProperty('position', 'fixed', 'important');
          el.style.setProperty('left', '0', 'important');
          el.style.setProperty('top', '0', 'important');
          el.style.setProperty('right', 'auto', 'important');
          el.style.setProperty('bottom', 'auto', 'important');
          el.style.setProperty('margin', '0', 'important');
          el.style.setProperty('visibility', 'visible', 'important');
          el.style.setProperty('width', `${width || input.viewport.width}px`, 'important');
          el.style.setProperty('height', `${height || input.viewport.height}px`, 'important');
          el.style.setProperty('box-sizing', 'border-box', 'important');
          window.scrollTo(0, 0);
          for (const [nodeIndex, node] of [el, ...el.querySelectorAll('*')].entries())
            node.setAttribute('data-codesign-pptx-node', `${input.index}-${nodeIndex}`);
        },
        { index: pageIndex, viewport, fallback: metadata.fallback },
      );
      await waitForSlideAssets(page, timeout);
      if (pageErrors.length) throw new Error(`Slide runtime error: ${pageErrors[0]}`);
      const fonts = await resolvePlatformFonts(page);
      const handle = await page.$(`[data-codesign-pptx-page="${pageIndex}"]`);
      if (!handle) throw new Error('Slide container disappeared during export.');
      const embedMotionAsGif = opts.embedMotionAsGif === true;
      const model = await handle.evaluate(extractNativeSlide, fonts, { embedMotionAsGif });
      if (model.width <= 0 || model.height <= 0)
        throw new Error(`Slide ${index + 1} has no visible dimensions.`);
      if (metadata.fallback)
        model.warnings.push(
          'No explicit slide containers; exported the complete document as one fitted slide. Add slide markers to paginate long pages.',
        );
      if (metadata.poster) {
        model.pageLayout = 'source';
        model.warnings.push(
          'Single poster artboard detected; exported at its source aspect ratio without the preview stage.',
        );
      } else if (Math.abs(model.width / model.height - 16 / 9) > 0.01)
        model.warnings.push('Non-16:9 slide fitted with whitespace; content was not stretched.');
      let deckGifBytesRemaining = 4 * 1024 * 1024;
      for (const [nodeIndex, node] of model.elements.entries()) {
        if (node.type !== 'raster') continue;
        // Always capture the static posterFrame PNG first as a guaranteed fallback (H14).
        let staticPngBase64 = '';
        try {
          if (node.selector) await isolateCapture(page, node.selector, node.capture ?? 'subtree');
          const image = await page.screenshot({
            type: 'png',
            clip: node.clip,
            omitBackground: true,
          });
          staticPngBase64 = Buffer.from(image).toString('base64');
        } finally {
          await page.evaluate(() => {
            (window as unknown as { __pptxRestoreCapture?: () => void }).__pptxRestoreCapture?.();
          });
        }

        let imageData = `data:image/png;base64,${staticPngBase64}`;
        if (embedMotionAsGif && node.motionStageId && deckGifBytesRemaining > 0) {
          const gifResult = await captureMotionStageGif(page, {
            stageId: node.motionStageId,
            selector: node.selector,
            clip: node.clip,
            maxFrames: opts.maxGifFrames,
            maxBytes: Math.min(2 * 1024 * 1024, deckGifBytesRemaining),
          });
          if (gifResult.dataUrl) {
            imageData = gifResult.dataUrl;
            deckGifBytesRemaining = Math.max(0, deckGifBytesRemaining - gifResult.bytes);
          } else if (gifResult.warning) {
            model.warnings.push(gifResult.warning);
          }
        }

        model.elements[nodeIndex] = {
          type: 'image',
          x: node.x,
          y: node.y,
          width: node.width,
          height: node.height,
          data: imageData,
        };
      }
      models.push(model);
      await handle.dispose();
    }
    return models;
  } finally {
    try {
      await browser?.close();
    } finally {
      await rm(userDataDir, { recursive: true, force: true });
    }
  }
}

const GIF_MAX_DIM = 360;
const GIF_MAX_PIXELS_PER_FRAME = 130_000;
const GIF_DEFAULT_MAX_FRAMES = 16;
const GIF_HARD_MAX_FRAMES = 20;
const GIF_STAGE_DEADLINE_MS = 10_000;

async function captureMotionStageGif(
  page: Page,
  opts: {
    stageId: string;
    selector?: string | undefined;
    clip: { x: number; y: number; width: number; height: number };
    maxFrames?: number | undefined;
    maxBytes: number;
  },
): Promise<{ dataUrl?: string; bytes: number; warning?: string }> {
  if (!opts.selector || opts.clip.width < 8 || opts.clip.height < 8) {
    return {
      bytes: 0,
      warning: `MotionStage "${opts.stageId}" exported as static poster (invalid capture bounds).`,
    };
  }

  const stageMeta = await page.evaluate((stageId: string) => {
    const w = globalThis as unknown as {
      __codesign_video__?: {
        getStageEntry?: (id: string) => {
          meta?: { fps?: number; durationInFrames?: number; loop?: boolean };
        } | null;
        seekAndFlush?: (frame: number, id?: string) => Promise<number>;
      };
    };
    const ctrl = w.__codesign_video__;
    if (
      !ctrl ||
      typeof ctrl.getStageEntry !== 'function' ||
      typeof ctrl.seekAndFlush !== 'function'
    ) {
      return null;
    }
    const entry = ctrl.getStageEntry(stageId);
    if (!entry?.meta) return null;
    const durationInFrames =
      typeof entry.meta.durationInFrames === 'number' &&
      Number.isFinite(entry.meta.durationInFrames)
        ? Math.max(1, Math.round(entry.meta.durationInFrames))
        : 0;
    const fps =
      typeof entry.meta.fps === 'number' && Number.isFinite(entry.meta.fps) && entry.meta.fps > 0
        ? entry.meta.fps
        : 30;
    if (durationInFrames < 2) return null;
    return { durationInFrames, fps, loop: entry.meta.loop !== false };
  }, opts.stageId);

  if (!stageMeta) {
    return { bytes: 0 };
  }

  // Enforce strict upfront pixel & frame caps before capturing any frames (H14).
  const aspect = opts.clip.width / Math.max(1, opts.clip.height);
  let targetW = Math.min(GIF_MAX_DIM, Math.max(16, Math.round(opts.clip.width)));
  let targetH = Math.min(GIF_MAX_DIM, Math.max(16, Math.round(targetW / Math.max(0.1, aspect))));
  if (targetW * targetH > GIF_MAX_PIXELS_PER_FRAME) {
    const down = Math.sqrt(GIF_MAX_PIXELS_PER_FRAME / (targetW * targetH));
    targetW = Math.max(16, Math.floor(targetW * down));
    targetH = Math.max(16, Math.floor(targetH * down));
  }

  const requestedFrames = Math.min(
    GIF_HARD_MAX_FRAMES,
    Math.max(4, Math.floor(opts.maxFrames ?? GIF_DEFAULT_MAX_FRAMES)),
  );
  const frameCount = Math.min(requestedFrames, stageMeta.durationInFrames);
  const sampleFrames: number[] = [];
  for (let i = 0; i < frameCount; i += 1) {
    const f =
      frameCount === 1 ? 0 : Math.round((i * (stageMeta.durationInFrames - 1)) / (frameCount - 1));
    if (!sampleFrames.includes(f)) sampleFrames.push(f);
  }

  const deadline = Date.now() + GIF_STAGE_DEADLINE_MS;
  const capturedPngs: string[] = [];
  try {
    // Capture all frames while `page` remains the active tab so Chromium never
    // throttles requestAnimationFrame inside `seekAndFlush`.
    for (let i = 0; i < sampleFrames.length; i += 1) {
      if (Date.now() > deadline) {
        return {
          bytes: 0,
          warning: `MotionStage "${opts.stageId}" GIF capture exceeded time budget; kept static poster frame.`,
        };
      }
      const frameIndex = sampleFrames[i] ?? 0;
      const boundsOk = await page.evaluate(
        async (input: { stageId: string; frame: number }) => {
          const w = globalThis as unknown as {
            __codesign_video__?: { seekAndFlush?: (frame: number, id?: string) => Promise<number> };
          };
          await w.__codesign_video__?.seekAndFlush?.(input.frame, input.stageId);
          const nodes = Array.from(document.querySelectorAll('[data-codesign-motion-stage]'));
          const stageEl = nodes.find(
            (el) => el.getAttribute('data-codesign-motion-stage') === input.stageId,
          );
          if (!stageEl) return false;
          const r = stageEl.getBoundingClientRect();
          return r.width >= 8 && r.height >= 8;
        },
        { stageId: opts.stageId, frame: frameIndex },
      );
      if (!boundsOk) {
        return {
          bytes: 0,
          warning: `MotionStage "${opts.stageId}" became unavailable at frame ${frameIndex}; kept static poster frame.`,
        };
      }

      try {
        await isolateCapture(page, opts.selector, 'subtree');
        const shot = await page.screenshot({
          type: 'png',
          clip: opts.clip,
          omitBackground: false,
        });
        capturedPngs.push(Buffer.from(shot).toString('base64'));
      } finally {
        await page.evaluate(() => {
          (window as unknown as { __pptxRestoreCapture?: () => void }).__pptxRestoreCapture?.();
        });
      }
    }

    const { computeGifDelaysCs, encodeAnimatedGif } = await import('./gif-encoder');
    const delays = computeGifDelaysCs(
      capturedPngs.length,
      stageMeta.durationInFrames,
      stageMeta.fps,
    );

    // Decode all captured PNG frames to matted RGBA on a clean isolated `about:blank` page.
    const decoderPage = await page.browser().newPage();
    let decodedFramesBase64: string[] | null = null;
    try {
      await decoderPage.setContent('<!doctype html><html><body></body></html>');
      decodedFramesBase64 = await decoderPage.evaluate(
        async (input: { pngs: string[]; w: number; h: number }) => {
          const canvas = document.createElement('canvas');
          canvas.width = input.w;
          canvas.height = input.h;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) return null;
          const Ctor = Reflect.get(globalThis, 'Image') as new () => {
            onload: (() => void) | null;
            onerror: (() => void) | null;
            src: string;
          };
          const btoaFn = Reflect.get(globalThis, 'btoa') as (str: string) => string;
          const out: string[] = [];
          for (const b64 of input.pngs) {
            const img = await new Promise<unknown>((resolveImg, rejectImg) => {
              const el = new Ctor();
              el.onload = () => resolveImg(el);
              el.onerror = () => rejectImg(new Error('PNG frame decode failed'));
              el.src = `data:image/png;base64,${b64}`;
            });
            ctx.fillStyle = '#0b0d12';
            ctx.fillRect(0, 0, input.w, input.h);
            (
              ctx as unknown as {
                drawImage: (i: unknown, x: number, y: number, w: number, h: number) => void;
              }
            ).drawImage(img, 0, 0, input.w, input.h);
            const rgba = ctx.getImageData(0, 0, input.w, input.h).data;
            let binary = '';
            const chunk = 0x8000;
            for (let offset = 0; offset < rgba.length; offset += chunk) {
              binary += String.fromCharCode(
                ...Array.from(rgba.subarray(offset, Math.min(rgba.length, offset + chunk))),
              );
            }
            out.push(btoaFn(binary));
          }
          return out;
        },
        { pngs: capturedPngs, w: targetW, h: targetH },
      );
    } finally {
      await decoderPage.close().catch(() => {});
    }

    if (!decodedFramesBase64 || decodedFramesBase64.length !== capturedPngs.length) {
      return {
        bytes: 0,
        warning: `MotionStage "${opts.stageId}" frame decode failed; kept static poster frame.`,
      };
    }

    const expectedBytes = targetW * targetH * 4;
    const rgbaFrames: Array<{ rgba: Uint8Array; delayCs: number }> = [];
    for (let i = 0; i < decodedFramesBase64.length; i += 1) {
      const buf = Buffer.from(decodedFramesBase64[i] ?? '', 'base64');
      if (buf.length !== expectedBytes) {
        return {
          bytes: 0,
          warning: `MotionStage "${opts.stageId}" decoded RGBA size mismatch; kept static poster frame.`,
        };
      }
      rgbaFrames.push({
        rgba: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
        delayCs: delays[i] ?? 10,
      });
    }

    const gifBuf = encodeAnimatedGif(rgbaFrames, {
      width: targetW,
      height: targetH,
      loop: stageMeta.loop,
    });
    if (gifBuf.length > opts.maxBytes) {
      return {
        bytes: 0,
        warning: `MotionStage "${opts.stageId}" animated GIF (${Math.round(gifBuf.length / 1024)} KB) exceeded size budget; kept static poster frame.`,
      };
    }
    return {
      dataUrl: `data:image/gif;base64,${gifBuf.toString('base64')}`,
      bytes: gifBuf.length,
    };
  } catch (err) {
    return {
      bytes: 0,
      warning: `MotionStage "${opts.stageId}" GIF export fell back to static poster: ${err instanceof Error ? err.message : String(err)}`,
    };
  } finally {
    // Restore posterFrame in outer finally so remaining slide elements stay settled.
    await page
      .evaluate(async () => {
        const w = globalThis as unknown as {
          __codesign_video__?: { seekAllToPosterFrames?: () => Promise<unknown> };
        };
        await w.__codesign_video__?.seekAllToPosterFrames?.();
      })
      .catch(() => {});
  }
}
