import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { findSystemChrome } from '@open-codesign/exporters';
import { buildPreviewDocument } from '@open-codesign/runtime';
import { parseDesignMd } from '@open-codesign/shared/design-md';
import type { ConsoleMessage, HTTPRequest, HTTPResponse } from 'puppeteer-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DesignSystemLibrary } from './design-system-library';
import { shutdownHeadlessBrowserPool, withHeadlessBrowserPage } from './headless-browser-pool';
import { isExternalRequestUrl, runPreview } from './preview-runtime';

vi.mock('./logger', () => ({
  getLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

const here = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(here, '../..');
const builtinRoot = path.join(desktopRoot, 'resources/templates/brand-refs');
const thumbnailsRoot = path.join(desktopRoot, 'src/renderer/src/assets/design-systems');
const updateThumbnails = process.env['UPDATE_BRAND_THUMBNAILS'] === '1';

const VIEWPORT = { width: 1280, height: 960, deviceScaleFactor: 1 } as const;
const TOKEN_SECTIONS = ['colors', 'typography', 'rounded', 'spacing', 'components'] as const;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

interface BrandManifest {
  schemaVersion: number;
  brands: Array<{ slug: string; name: string; category: string; path: string }>;
}

const manifest = JSON.parse(
  readFileSync(path.join(builtinRoot, 'manifest.json'), 'utf8'),
) as BrandManifest;
const brandSlugs = manifest.brands.map((brand) => brand.slug);

function expectedDesignSystemKeys(designMd: string): string[] {
  const { frontmatter } = parseDesignMd(designMd);
  const keys: string[] = [];
  for (const section of TOKEN_SECTIONS) {
    const value = frontmatter[section];
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    for (const key of Object.keys(value as Record<string, unknown>)) {
      keys.push(`${section}.${key}`);
    }
  }
  return keys;
}

const chromeAvailable = await findSystemChrome().then(
  () => true,
  () => false,
);

describe.skipIf(!chromeAvailable)('all 25 built-in design systems in headless Chromium', () => {
  let root: string;
  let library: DesignSystemLibrary;

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'systems-browser-'));
    library = new DesignSystemLibrary({
      root: path.join(root, 'library'),
      builtinRoot,
    });
  });

  afterAll(async () => {
    await shutdownHeadlessBrowserPool();
    await rm(root, { recursive: true, force: true });
  });

  it('manifest lists all 25 bundled brands', () => {
    expect(brandSlugs).toHaveLength(25);
  });

  it.each(
    brandSlugs,
  )('verifies %s offline in Chromium (0 external requests, 100%% anchors, >=2 interactions)', async (slug) => {
    const detail = await library.get(`builtin:${slug}`);
    const expectedKeys = expectedDesignSystemKeys(detail.designMd);
    expect(expectedKeys.length, `${slug} DESIGN.md token keys`).toBeGreaterThan(0);

    const html = buildPreviewDocument(detail.previewSource, {
      path: 'App.jsx',
      disableRemoteFonts: true,
    });

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const assetErrors: string[] = [];
    let externalRequestsAttempted = 0;

    const previewFilePath = path.join(root, `preview-${slug}-${randomUUID()}.html`);
    const previewUrl = pathToFileURL(previewFilePath).href;

    await withHeadlessBrowserPage({}, async (page) => {
      await page.setViewport(VIEWPORT);
      page.on('console', (msg: ConsoleMessage) => {
        if (msg.type() === 'error') {
          consoleErrors.push(msg.text());
        }
      });
      page.on('pageerror', (err: unknown) => {
        pageErrors.push(err instanceof Error ? err.message : String(err));
      });
      page.on('requestfailed', (req: HTTPRequest) => {
        assetErrors.push(`${req.resourceType()}:${req.url()}`);
      });
      page.on('response', (res: HTTPResponse) => {
        if (res.status() >= 400) {
          assetErrors.push(`${res.status()}:${res.url()}`);
        }
      });

      await page.setRequestInterception(true);
      page.on('request', (req: HTTPRequest) => {
        const url = req.url();
        if (url === previewUrl) {
          void req
            .respond({
              status: 200,
              contentType: 'text/html; charset=utf-8',
              body: html,
            })
            .catch(() => {});
          return;
        }
        if (isExternalRequestUrl(url)) {
          externalRequestsAttempted += 1;
          void req.abort('blockedbyclient').catch(() => {});
          return;
        }
        if (url.startsWith('data:') || url.startsWith('blob:')) {
          void req.continue().catch(() => {});
          return;
        }
        assetErrors.push(`blocked-local:${url}`);
        void req.abort('blockedbyclient').catch(() => {});
      });

      await page.goto(previewUrl, { waitUntil: 'domcontentloaded', timeout: 15_000 });
      await page.waitForFunction(
        () => {
          // @ts-expect-error browser context
          const doc = document as {
            getElementById(id: string): { childElementCount: number } | null;
          };
          const rootEl = doc.getElementById('root');
          return Boolean(rootEl && rootEl.childElementCount > 0);
        },
        { timeout: 10_000 },
      );
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            // @ts-expect-error browser context
            const raf = requestAnimationFrame as (cb: () => void) => number;
            raf(() => raf(() => resolve()));
          }),
      );
      await new Promise<void>((resolve) => setTimeout(resolve, 150));

      // 1. Measure initial state BEFORE any interactions.
      const initialCheck = await page.evaluate(() => {
        interface DomRect {
          top: number;
          bottom: number;
          width: number;
          height: number;
        }
        interface DomStyle {
          display: string;
          visibility: string;
          opacity: string;
        }
        interface DomEl {
          tagName: string;
          innerText?: string;
          parentElement: DomEl | null;
          getAttribute(name: string): string | null;
          getBoundingClientRect(): DomRect;
          getClientRects(): { length: number };
          querySelector(selector: string): DomEl | null;
          querySelectorAll(selector: string): ArrayLike<DomEl>;
        }
        // @ts-expect-error browser context
        const doc = document as {
          getElementById(id: string): DomEl | null;
          documentElement: { scrollWidth: number };
          body: { scrollWidth: number } | null;
          defaultView: { getComputedStyle(el: DomEl): DomStyle };
        };
        const rootEl = doc.getElementById('root');
        if (!rootEl) {
          return {
            visibleRootContent: false,
            hasCanvas: false,
            canvasWidth: 0,
            canvasHeight: 0,
            scrollWidth: 0,
            anchorKeys: [] as string[],
          };
        }
        const skipTags = new Set(['STYLE', 'SCRIPT', 'LINK', 'META', 'TITLE', 'NOSCRIPT']);
        const isVisible = (el: DomEl): boolean => {
          if (el.getClientRects().length === 0) return false;
          const rect = el.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return false;
          for (let cur: DomEl | null = el; cur; cur = cur.parentElement) {
            const style = doc.defaultView.getComputedStyle(cur);
            if (
              style.display === 'none' ||
              style.visibility === 'hidden' ||
              Number(style.opacity) === 0
            ) {
              return false;
            }
          }
          return true;
        };

        let visibleElements = 0;
        let minTop = Number.POSITIVE_INFINITY;
        let maxBottom = Number.NEGATIVE_INFINITY;
        for (const el of Array.from(rootEl.querySelectorAll('*'))) {
          if (skipTags.has(el.tagName)) continue;
          if (!isVisible(el)) continue;
          const rect = el.getBoundingClientRect();
          visibleElements += 1;
          if (rect.top < minTop) minTop = rect.top;
          if (rect.bottom > maxBottom) maxBottom = rect.bottom;
        }
        const rootHeight =
          visibleElements > 0 && Number.isFinite(minTop) && Number.isFinite(maxBottom)
            ? Math.max(0, Math.round(maxBottom - minTop))
            : 0;
        const rootTextLength = (rootEl.innerText ?? '').replace(/\s+/g, ' ').trim().length;
        const visibleRootContent = visibleElements > 0 && rootHeight > 0 && rootTextLength > 0;

        const canvas = rootEl.querySelector('[data-design-system-canvas]');
        const canvasVisible = Boolean(canvas && isVisible(canvas));
        const canvasRect = canvasVisible && canvas ? canvas.getBoundingClientRect() : null;

        const keys = new Set<string>();
        for (const node of Array.from(rootEl.querySelectorAll('[data-design-system]'))) {
          const key = node.getAttribute('data-design-system')?.trim();
          if (key) keys.add(key);
        }

        return {
          visibleRootContent,
          hasCanvas: canvasVisible,
          canvasWidth: canvasRect ? Math.round(canvasRect.width) : 0,
          canvasHeight: canvasRect ? Math.round(canvasRect.height) : 0,
          scrollWidth: Math.max(doc.documentElement.scrollWidth, doc.body?.scrollWidth ?? 0),
          anchorKeys: [...keys],
        };
      });

      expect(externalRequestsAttempted, `${slug} attempted external requests`).toBe(0);
      expect(consoleErrors, `${slug} console.error`).toEqual([]);
      expect(pageErrors, `${slug} pageerror`).toEqual([]);
      expect(assetErrors, `${slug} assetErrors`).toEqual([]);

      expect(initialCheck.visibleRootContent, `${slug} visible #root content`).toBe(true);
      expect(initialCheck.hasCanvas, `${slug} [data-design-system-canvas]`).toBe(true);
      expect(initialCheck.canvasWidth, `${slug} canvas width`).toBeGreaterThan(0);
      expect(initialCheck.canvasHeight, `${slug} canvas height`).toBeGreaterThan(0);
      expect(
        initialCheck.scrollWidth,
        `${slug} horizontal overflow at 1280px (scrollWidth=${initialCheck.scrollWidth})`,
      ).toBeLessThanOrEqual(VIEWPORT.width + 2);

      const renderedKeySet = new Set(initialCheck.anchorKeys);
      const missingKeys = expectedKeys.filter((key) => !renderedKeySet.has(key));
      expect(missingKeys, `${slug} missing rendered [data-design-system] keys`).toEqual([]);

      // 2. Opt-in 4:3 initial-state thumbnail refresh BEFORE clicking controls.
      if (updateThumbnails) {
        await page.evaluate(() => {
          // @ts-expect-error browser context
          (window as { scrollTo(x: number, y: number): void }).scrollTo(0, 0);
        });
        await page.evaluate(
          () =>
            new Promise<void>((resolve) => {
              // @ts-expect-error browser context
              (requestAnimationFrame as (cb: () => void) => number)(() => resolve());
            }),
        );
        const png = Buffer.from(await page.screenshot({ type: 'png' }));
        expect(png.subarray(0, 8).equals(PNG_SIGNATURE), `${slug}.png valid PNG header`).toBe(true);
        const pngWidth = png.readUInt32BE(16);
        const pngHeight = png.readUInt32BE(20);
        expect(pngWidth, `${slug}.png width`).toBe(VIEWPORT.width);
        expect(pngHeight, `${slug}.png height`).toBe(VIEWPORT.height);
        expect(png.length, `${slug}.png non-trivial size`).toBeGreaterThan(5_000);
        await mkdir(thumbnailsRoot, { recursive: true });
        await writeFile(path.join(thumbnailsRoot, `${slug}.png`), png);
      }

      // 3. Exercise >= 2 distinct real interactive controls and verify visible DOM mutations.
      const interactionSummary = await page.evaluate(async () => {
        interface DomStyle {
          display: string;
          visibility: string;
          opacity: string;
        }
        interface DomEl {
          tagName: string;
          innerText?: string;
          innerHTML: string;
          type?: string;
          value?: string;
          checked?: boolean;
          parentElement: DomEl | null;
          getAttribute(name: string): string | null;
          getBoundingClientRect(): { width: number; height: number };
          getClientRects(): { length: number };
          matches(selector: string): boolean;
          closest(selector: string): DomEl | null;
          querySelectorAll(selector: string): ArrayLike<DomEl>;
          scrollIntoView(options: { block: string; inline: string }): void;
          click(): void;
        }
        // @ts-expect-error browser context
        const doc = document as {
          getElementById(id: string): DomEl | null;
          defaultView: {
            getComputedStyle(el: DomEl): DomStyle;
            requestAnimationFrame(cb: () => void): number;
          };
        };
        const rootEl = doc.getElementById('root');
        if (!rootEl) return { mutated: 0, labels: [] as string[] };

        const isVisible = (el: DomEl): boolean => {
          if (el.getClientRects().length === 0) return false;
          const rect = el.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return false;
          for (let cur: DomEl | null = el; cur; cur = cur.parentElement) {
            const style = doc.defaultView.getComputedStyle(cur);
            if (
              style.display === 'none' ||
              style.visibility === 'hidden' ||
              Number(style.opacity) === 0
            ) {
              return false;
            }
          }
          return true;
        };

        const snapshotState = (): string => {
          const inputs = Array.from(rootEl.querySelectorAll('input, select, textarea'))
            .map((el) => `${el.tagName}:${el.type ?? ''}:${el.value ?? ''}:${Boolean(el.checked)}`)
            .join('|');
          return `${rootEl.innerHTML}::${inputs}`;
        };

        const nextFrame = () =>
          new Promise<void>((resolve) =>
            doc.defaultView.requestAnimationFrame(() =>
              doc.defaultView.requestAnimationFrame(() => resolve()),
            ),
          );

        const triedElements = new Set<DomEl>();
        const mutatedLabels: string[] = [];
        const mutatedSignatures = new Set<string>();
        const selector =
          'button, [role="tab"], [role="switch"], [role="radio"], [role="checkbox"], input[type="checkbox"], input[type="radio"]';

        const maxAttempts = 24;
        for (let attempt = 0; attempt < maxAttempts && mutatedLabels.length < 2; attempt += 1) {
          const candidates = Array.from(rootEl.querySelectorAll(selector)).filter((el) => {
            if (triedElements.has(el)) return false;
            if (!isVisible(el)) return false;
            if (el.matches(':disabled') || el.closest('[inert], [aria-disabled="true"]'))
              return false;
            const anchor = el.closest('a[href]');
            if (anchor) return false;
            const sig = `${el.tagName}:${(el.innerText || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim()}`;
            if (mutatedSignatures.has(sig)) return false;
            return true;
          });
          const target = candidates[0];
          if (!target) break;
          triedElements.add(target);

          const label =
            (target.innerText || target.getAttribute('aria-label') || target.tagName)
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 48) || target.tagName;
          const sig = `${target.tagName}:${(target.innerText || target.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim()}`;

          const before = snapshotState();
          target.scrollIntoView({ block: 'center', inline: 'center' });
          target.click();
          await nextFrame();
          const after = snapshotState();

          if (after !== before) {
            mutatedSignatures.add(sig);
            mutatedLabels.push(label);
          }
        }

        return { mutated: mutatedLabels.length, labels: mutatedLabels };
      });

      expect(
        interactionSummary.mutated,
        `${slug} expected >= 2 distinct interactive DOM mutations (got ${interactionSummary.mutated}: ${interactionSummary.labels.join(', ')})`,
      ).toBeGreaterThanOrEqual(2);
      expect(externalRequestsAttempted, `${slug} external requests after interaction`).toBe(0);
      expect(consoleErrors, `${slug} console.error after interaction`).toEqual([]);
      expect(pageErrors, `${slug} pageerror after interaction`).toEqual([]);
      expect(assetErrors, `${slug} assetErrors after interaction`).toEqual([]);
    });
  }, 30_000);

  it('runPreview boardProbe passes offline on representative built-in boards', async () => {
    for (const slug of ['ibm', 'vercel', 'stripe'] as const) {
      const detail = await library.get(`builtin:${slug}`);
      const workspace = path.join(root, `probe-${slug}`);
      await mkdir(workspace, { recursive: true });
      await writeFile(path.join(workspace, 'App.jsx'), detail.previewSource, 'utf8');

      const report = await runPreview({
        workspaceRoot: workspace,
        path: 'App.jsx',
        vision: false,
        boardProbe: true,
        disableRemoteFonts: true,
        viewport: { width: 1280, height: 960 },
      });

      expect(report.ok, `${slug}: ${JSON.stringify({ ...report, screenshot: undefined })}`).toBe(
        true,
      );
      expect(report.externalRequestsAttempted).toBe(0);
      expect(report.consoleErrors.filter((entry) => entry.level === 'error')).toEqual([]);
      expect(report.assetErrors).toEqual([]);
      expect(report.boardCheck?.visibleRootContent).toBe(true);
      expect(report.boardCheck?.hasCanvas).toBe(true);
      expect(report.boardCheck?.canvasWidth).toBeGreaterThan(0);
      expect(report.boardCheck?.canvasHeight).toBeGreaterThan(0);
      expect(await readFile(path.join(workspace, 'App.jsx'), 'utf8')).toBe(detail.previewSource);
    }
  }, 60_000);
});
