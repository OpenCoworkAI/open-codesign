/**
 * `runPreview` — host executor for the core `preview` tool.
 *
 * Reads workspace artifacts, wraps JSX/TSX through the renderer's runtime
 * builder, and loads the result in an isolated puppeteer-core page. Optional
 * declarative interactions run before the final screenshot/DOM report.
 * Separate from `done-verify.ts` so this wire shape can evolve without changing
 * done's lint + console contract.
 *
 * Reuses `findSystemChrome` from `@open-codesign/exporters` so we match the
 * PDF exporter's discovery rules (no bundled Chromium — PRINCIPLES §1).
 */

import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';
import {
  type RunPreviewOptions as CorePreviewOptions,
  type PreviewResult,
  validatePreviewInput,
} from '@open-codesign/core';
import {
  buildPreviewDocument,
  findArtifactSourceReference,
  resolveArtifactSourceReferencePath,
} from '@open-codesign/runtime';
import { CodesignError, ERROR_CODES } from '@open-codesign/shared';
import type { ConsoleMessage, HTTPRequest, HTTPResponse } from 'puppeteer-core';
import { withHeadlessBrowserPage } from './headless-browser-pool';
import {
  DEFAULT_MAX_VISUAL_EDGE_PX,
  DEFAULT_PREVIEW_JPEG_QUALITY,
  encodeBoundedPreviewImage,
} from './image-resize';
import { inspectLayout, layoutFailureWarning } from './layout-probe';
import { getLogger } from './logger';
import { boundedPreview, collectVisibleEvidence, runPreviewSteps } from './preview-interactions';
import { resolveSafeWorkspaceChildPath } from './workspace-reader';

export interface RunPreviewOptions extends CorePreviewOptions {
  workspaceRoot: string;
}

export type BoardCheck = NonNullable<PreviewResult['boardCheck']>;

const LOAD_TIMEOUT_MS = 15_000;
const SETTLE_AFTER_LOAD_MS = 800;
const MAX_CONSOLE_ENTRIES = 50;
const MAX_ASSET_ERRORS = 20;
const DEFAULT_VIEWPORT = { width: 1280, height: 800 } as const;
const RUNTIME_FONT_FAMILY_PREFIXES = [
  'Fraunces:',
  'DM Serif Display:',
  'DM Sans:',
  'JetBrains Mono:',
] as const;
const RUNTIME_FONT_PATH_PREFIXES = [
  '/s/fraunces/',
  '/s/dmsans/',
  '/s/dmserifdisplay/',
  '/s/jetbrainsmono/',
] as const;

export async function runPreview(opts: RunPreviewOptions): Promise<PreviewResult> {
  try {
    validatePreviewInput(opts);
    if (opts.signal?.aborted) return emptyFail('Preview cancelled');
  } catch (err) {
    return emptyFail(err instanceof Error ? err.message : String(err));
  }
  const absWorkspace = resolve(opts.workspaceRoot);
  let source: string;
  let sourcePath = opts.path;
  try {
    source = await readPreviewSource(absWorkspace, opts.path);
    if (isHtmlPreviewPath(opts.path)) {
      const reference = findArtifactSourceReference(source);
      const referencedPath =
        reference === null ? null : resolveArtifactSourceReferencePath(opts.path, reference);
      if (referencedPath !== null) {
        source = await readPreviewSource(absWorkspace, referencedPath);
        sourcePath = referencedPath;
      }
    }
  } catch (err) {
    return emptyFail(err instanceof Error ? err.message : String(err));
  }

  const disableRemoteFonts = Boolean(opts.disableRemoteFonts || opts.boardProbe);
  const guardNavigation = (opts.steps?.length ?? 0) > 0 || Boolean(opts.boardProbe);

  let html: string;
  try {
    html = await buildWorkspacePreviewDocument(source, absWorkspace, sourcePath, {
      disableRemoteFonts,
    });
  } catch (err) {
    return emptyFail(err instanceof Error ? err.message : String(err));
  }

  const consoleErrors: PreviewResult['consoleErrors'] = [];
  const assetErrors: PreviewResult['assetErrors'] = [];
  const ignoreOptionalRuntimeFontFailures =
    !disableRemoteFonts && previewIncludesRuntimeFontLinks(html);
  const startTs = Date.now();
  let steps: PreviewResult['steps'];
  let boardCheck: BoardCheck | undefined;
  let navigationFailure: string | undefined;
  let externalRequestsAttempted = 0;
  let report: PreviewResult | undefined;
  const hasSteps = (opts.steps?.length ?? 0) > 0;
  try {
    await withHeadlessBrowserPage(
      {
        signal: opts.signal,
        onCleanupWarning: (message) => {
          getLogger('preview').warn('preview.cleanup.recovered', { message });
          if (report) {
            report.warnings = [...(report.warnings ?? []), message];
          }
        },
        onCleanupError: (error) => {
          const message = `Preview cleanup failed: ${error.message}`;
          getLogger('preview').error('preview.cleanup.failed', { message });
          if (consoleErrors.length < MAX_CONSOLE_ENTRIES) {
            consoleErrors.push({ level: 'error', message });
          }
        },
      },
      async (page) => {
        if (opts.signal?.aborted) throw new Error('Preview cancelled');
        const appliedViewport = opts.viewport ?? DEFAULT_VIEWPORT;
        await page.setViewport(appliedViewport);

        page.on('console', (msg: ConsoleMessage) => {
          if (consoleErrors.length >= MAX_CONSOLE_ENTRIES) return;
          const message = msg.text();
          if (
            isRuntimeConsoleNoise(message, {
              ignoreOptionalRuntimeFontFailures,
              locationUrl: msg.location().url,
            })
          ) {
            return;
          }
          const level = mapConsoleLevel(msg.type());
          if (level === null) return;
          consoleErrors.push({ level, message });
        });
        page.on('pageerror', (err: unknown) => {
          if (consoleErrors.length >= MAX_CONSOLE_ENTRIES) return;
          const message = err instanceof Error ? err.message : String(err);
          consoleErrors.push({ level: 'error', message });
        });
        page.on('requestfailed', (req: HTTPRequest) => {
          if (assetErrors.length >= MAX_ASSET_ERRORS) return;
          if (ignoreOptionalRuntimeFontFailures && isRuntimeOptionalFontUrl(req.url())) {
            return;
          }
          const type = req.resourceType();
          assetErrors.push({ url: req.url(), status: 0, ...(type ? { type } : {}) });
        });
        page.on('response', (res: HTTPResponse) => {
          const status = res.status();
          if (status < 400 || assetErrors.length >= MAX_ASSET_ERRORS) return;
          if (ignoreOptionalRuntimeFontFailures && isRuntimeOptionalFontUrl(res.url())) {
            return;
          }
          const type = res.request().resourceType();
          assetErrors.push({ url: res.url(), status, ...(type ? { type } : {}) });
        });

        const previewFilePath = join(tmpdir(), `codesign-preview-${randomUUID()}`, 'preview.html');
        const previewUrl = pathToFileURL(previewFilePath).href;
        let initialNavigation = true;
        if (guardNavigation) {
          await page.evaluateOnNewDocument(
            `Object.defineProperty(window, 'open', { value: () => { throw new Error('Preview interactions cannot open another document'); }, writable: false, configurable: false });`,
          );
        }
        await page.setRequestInterception(true);
        page.on('request', (req: HTTPRequest) => {
          if (guardNavigation && req.isNavigationRequest()) {
            if (!initialNavigation || req.url() !== previewUrl) {
              if (disableRemoteFonts && isExternalRequestUrl(req.url())) {
                externalRequestsAttempted += 1;
              }
              navigationFailure = 'Navigation outside the current preview document is not allowed';
              // ERR_ABORTED keeps the source document instead of displaying Chrome's error page.
              void req.abort('aborted').catch((error: unknown) => {
                navigationFailure = `Navigation blocked: ${String(error)}`;
              });
              return;
            }
            initialNavigation = false;
          }
          if (disableRemoteFonts && isExternalRequestUrl(req.url())) {
            externalRequestsAttempted += 1;
            void req.abort('blockedbyclient').catch(() => {});
            return;
          }
          void handlePreviewRequest(req, absWorkspace, previewFilePath, html);
        });
        await boundedPreview(
          page.goto(previewUrl, {
            waitUntil: 'domcontentloaded',
            timeout: LOAD_TIMEOUT_MS,
          }),
          LOAD_TIMEOUT_MS,
          opts.signal,
        );
        await boundedPreview(
          new Promise<void>((r) => setTimeout(r, SETTLE_AFTER_LOAD_MS)),
          SETTLE_AFTER_LOAD_MS + 100,
          opts.signal,
        );
        if (opts.steps !== undefined) {
          steps = await runPreviewSteps(page, opts.steps, opts.signal, () => navigationFailure);
        }
        // Capture board thumbnails before runBoardProbe clicks an interactive control
        // so validated design-system previews reflect the initial rendered state.
        let preBoardProbeCapture:
          | { screenshot: string; imageSize?: { width: number; height: number } }
          | undefined;
        const captureBoundedScreenshot = async (): Promise<{
          screenshot: string;
          imageSize?: { width: number; height: number };
        }> => {
          const rawJpeg = await boundedPreview(
            page.screenshot({
              type: 'jpeg',
              quality: DEFAULT_PREVIEW_JPEG_QUALITY,
              encoding: 'base64',
            }),
            2000,
            opts.signal,
          );
          const encoded = encodeBoundedPreviewImage(Buffer.from(rawJpeg, 'base64'), {
            maxEdgePx: DEFAULT_MAX_VISUAL_EDGE_PX,
            jpegQuality: DEFAULT_PREVIEW_JPEG_QUALITY,
            fallbackMimeType: 'image/jpeg',
          });
          return {
            screenshot: `data:${encoded.mimeType};base64,${encoded.base64}`,
            ...(encoded.width !== undefined && encoded.height !== undefined
              ? { imageSize: { width: encoded.width, height: encoded.height } }
              : {}),
          };
        };
        if (opts.boardProbe && opts.vision) {
          preBoardProbeCapture = await captureBoundedScreenshot();
        }
        if (opts.boardProbe) {
          boardCheck = await runBoardProbe(page, opts.signal, () => ({
            navigationFailure,
            errorCount: consoleErrors.filter((entry) => entry.level === 'error').length,
            assetCount: assetErrors.length,
          }));
        }

        const metrics = await boundedPreview(
          page.evaluate(() => {
            // Runs in the browser; DOM globals are defined at call time.
            // @ts-expect-error browser context
            const rect = document.documentElement.getBoundingClientRect();
            return {
              // @ts-expect-error browser context
              nodes: document.querySelectorAll('*').length,
              width: Math.round(rect.width),
              height: Math.round(rect.height),
            };
          }),
          2000,
          opts.signal,
        );
        const failedStep = steps?.find((step) => !step.ok);
        const boardFailure =
          opts.boardProbe && boardCheck
            ? !boardCheck.visibleRootContent
              ? 'Design system board rendered no visible content inside #root'
              : boardCheck.interactiveAttempted && !boardCheck.interactiveOk
                ? (boardCheck.interactiveReason ?? 'Board interaction failed')
                : undefined
            : undefined;
        const reason = failedStep
          ? `Step ${failedStep.index + 1} (${failedStep.action} ${failedStep.selector}): ${failedStep.reason}`
          : (navigationFailure ?? boardFailure);
        const blockingConsoleErrors = opts.boardProbe
          ? consoleErrors.filter((entry) => entry.level === 'error')
          : consoleErrors;

        const result: PreviewResult = {
          ok: !reason && blockingConsoleErrors.length === 0 && assetErrors.length === 0,
          path: opts.path,
          viewport: { width: appliedViewport.width, height: appliedViewport.height },
          consoleErrors,
          assetErrors,
          metrics: {
            nodes: metrics.nodes,
            width: metrics.width,
            height: metrics.height,
            loadMs: Date.now() - startTs,
          },
          ...(steps !== undefined ? { steps } : {}),
          ...(boardCheck !== undefined ? { boardCheck } : {}),
          ...(disableRemoteFonts ? { externalRequestsAttempted } : {}),
          ...(reason ? { reason } : {}),
        };

        // Layout findings are advice: a failed measurement is reported, never turned into a failed preview.
        try {
          const inspection = await inspectLayout(page, opts.signal);
          if (inspection.issues.length > 0) result.layoutIssues = inspection.issues;
          if (inspection.notes.length > 0) result.warnings = inspection.notes;
        } catch (err) {
          result.warnings = [layoutFailureWarning(err).message];
        }

        if (opts.vision) {
          const captured = preBoardProbeCapture ?? (await captureBoundedScreenshot());
          result.screenshot = captured.screenshot;
          if (captured.imageSize !== undefined) {
            result.imageSize = captured.imageSize;
          }
        }

        const outlineLimits = opts.vision
          ? { maxDepth: 3, maxChildren: 12, maxNodes: 120 }
          : { maxDepth: 4, maxChildren: 20, maxNodes: 250 };
        result.domOutline = await boundedPreview(
          page.evaluate((limits: { maxDepth: number; maxChildren: number; maxNodes: number }) => {
            // Runs in the browser. Re-declare the minimal DOM surface we need
            // locally instead of depending on the DOM lib in the main-process
            // tsconfig.
            interface El {
              tagName: string;
              id: string;
              classList: { length: number; item(index: number): string | null };
              children: { length: number; [index: number]: El | undefined };
            }
            let visited = 0;
            function outline(el: El, depth: number): string | null {
              if (visited >= limits.maxNodes) return null;
              visited += 1;
              const indent = '  '.repeat(depth);
              const tag = el.tagName.toLowerCase();
              const idPart = el.id ? `#${el.id}` : '';
              const classes: string[] = [];
              const clsCount = Math.min(el.classList.length, 2);
              for (let i = 0; i < clsCount; i += 1) {
                const cls = el.classList.item(i);
                if (cls) classes.push(cls);
              }
              const clsPart = classes.length > 0 ? `.${classes.join('.')}` : '';
              const self = `${indent}${tag}${idPart}${clsPart}`;
              if (depth >= limits.maxDepth) return self;
              const lines = [self];
              const childLimit = Math.min(el.children.length, limits.maxChildren);
              for (let i = 0; i < childLimit; i += 1) {
                if (visited >= limits.maxNodes) break;
                const child = el.children[i];
                if (!child) continue;
                const rendered = outline(child, depth + 1);
                if (rendered !== null) lines.push(rendered);
              }
              return lines.join('\n');
            }
            // @ts-expect-error browser context
            return outline(document.documentElement as unknown as El, 0) ?? '';
          }, outlineLimits),
          2000,
          opts.signal,
        );
        if (!opts.vision || hasSteps) {
          result.visibleText = await boundedPreview(
            page.evaluate(collectVisibleEvidence),
            2000,
            opts.signal,
          );
        }
        const finalBlockingConsole = opts.boardProbe
          ? consoleErrors.filter((entry) => entry.level === 'error')
          : consoleErrors;
        result.ok = result.ok && finalBlockingConsole.length === 0 && assetErrors.length === 0;
        if (disableRemoteFonts) {
          result.externalRequestsAttempted = externalRequestsAttempted;
        }
        report = result;
      },
    );
    return (
      report ?? {
        ok: false,
        consoleErrors,
        assetErrors,
        metrics: { nodes: 0, width: 0, height: 0, loadMs: Date.now() - startTs },
        reason: 'Preview produced no result',
      }
    );
  } catch (err) {
    if (report) {
      const message = `Preview cleanup failed: ${err instanceof Error ? err.message : String(err)}`;
      if (!consoleErrors.some((entry) => entry.message === message)) {
        getLogger('preview').error('preview.cleanup.failed', { message });
        if (consoleErrors.length < MAX_CONSOLE_ENTRIES) {
          consoleErrors.push({ level: 'error', message });
        }
      }
      report.ok = false;
      report.reason ??= message;
      return report;
    }
    if (err instanceof CodesignError && err.code === ERROR_CODES.EXPORTER_NO_CHROME) {
      return emptyFail(`system Chrome unavailable: ${err.message}`);
    }
    report = {
      ok: false,
      consoleErrors,
      assetErrors,
      metrics: { nodes: 0, width: 0, height: 0, loadMs: Date.now() - startTs },
      reason: opts.signal?.aborted
        ? 'Preview cancelled'
        : err instanceof Error
          ? err.message
          : String(err),
      ...(steps !== undefined ? { steps } : {}),
    };
    return report;
  }
}

function isHtmlPreviewPath(path: string): boolean {
  const lower = path.toLowerCase();
  return lower.endsWith('.html') || lower.endsWith('.htm');
}

async function readPreviewSource(absWorkspace: string, relPath: string): Promise<string> {
  let source: string;
  try {
    source = await readFile(await resolveSafeWorkspaceChildPath(absWorkspace, relPath), 'utf8');
  } catch (err) {
    throw new Error(`read failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (source.indexOf('\u0000') !== -1) {
    throw new Error(`binary file cannot be previewed: ${relPath}`);
  }
  return source;
}

export async function buildWorkspacePreviewDocument(
  source: string,
  workspaceRoot: string,
  sourcePath: string,
  opts?: { disableRemoteFonts?: boolean | undefined },
): Promise<string> {
  const absoluteSource = await resolveSafeWorkspaceChildPath(workspaceRoot, sourcePath);
  return buildPreviewDocument(source, {
    path: sourcePath,
    baseHref: pathToFileURL(`${dirname(absoluteSource)}${sep}`).href,
    ...(opts?.disableRemoteFonts !== undefined
      ? { disableRemoteFonts: opts.disableRemoteFonts }
      : {}),
  });
}

export function isExternalRequestUrl(rawUrl: string): boolean {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  return (
    url.protocol === 'http:' ||
    url.protocol === 'https:' ||
    url.protocol === 'ws:' ||
    url.protocol === 'wss:'
  );
}

interface BoardProbeErrorSnapshot {
  navigationFailure: string | undefined;
  errorCount: number;
  assetCount: number;
}

interface RawBoardDomProbe {
  visibleRootContent: boolean;
  rootVisibleElements: number;
  rootHeight: number;
  rootTextLength: number;
  rootVisualElements: number;
  hasCanvas: boolean;
  canvasWidth: number;
  canvasHeight: number;
  anchorCount: number;
  anchorKeys: string[];
  target?: { x: number; y: number; label: string };
}

async function runBoardProbe(
  page: {
    evaluate: <T>(fn: () => T) => Promise<T>;
    mouse: { click(x: number, y: number): Promise<void> };
  },
  signal: AbortSignal | undefined,
  getErrorState: () => BoardProbeErrorSnapshot,
): Promise<BoardCheck> {
  const probed = await boundedPreview(
    page.evaluate((): RawBoardDomProbe => {
      interface DomRect {
        x: number;
        y: number;
        top: number;
        bottom: number;
        width: number;
        height: number;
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
        matches(selector: string): boolean;
        closest(selector: string): DomEl | null;
        contains(el: DomEl | null): boolean;
        scrollIntoView(options: { block: string; inline: string }): void;
      }
      interface StyleLike {
        display: string;
        visibility: string;
        opacity: string;
        backgroundColor: string;
        backgroundImage: string;
        borderTopWidth: string;
        borderTopStyle: string;
        borderTopColor: string;
        borderLeftWidth: string;
        borderLeftStyle: string;
        borderLeftColor: string;
      }
      // @ts-expect-error browser context
      const doc = document as {
        getElementById(id: string): DomEl | null;
        documentElement: { clientWidth: number; clientHeight: number };
        elementFromPoint(x: number, y: number): DomEl | null;
        defaultView: {
          location: { href: string };
          getComputedStyle(el: DomEl): StyleLike;
        };
      };
      const root = doc.getElementById('root');
      if (!root) {
        return {
          visibleRootContent: false,
          rootVisibleElements: 0,
          rootHeight: 0,
          rootTextLength: 0,
          rootVisualElements: 0,
          hasCanvas: false,
          canvasWidth: 0,
          canvasHeight: 0,
          anchorCount: 0,
          anchorKeys: [],
        };
      }
      const skipTags = new Set(['STYLE', 'SCRIPT', 'LINK', 'META', 'TITLE', 'NOSCRIPT']);
      const isTransparent = (color: string) =>
        !color || color === 'transparent' || color === 'rgba(0, 0, 0, 0)';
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

      const descendants = Array.from(root.querySelectorAll('*'));
      let rootVisibleElements = 0;
      let rootVisualElements = 0;
      let minTop = Number.POSITIVE_INFINITY;
      let maxBottom = Number.NEGATIVE_INFINITY;
      for (const el of descendants) {
        if (skipTags.has(el.tagName)) continue;
        if (!isVisible(el)) continue;
        const rect = el.getBoundingClientRect();
        rootVisibleElements += 1;
        if (rect.top < minTop) minTop = rect.top;
        if (rect.bottom > maxBottom) maxBottom = rect.bottom;
        if (el.tagName === 'SVG' || el.tagName === 'IMG' || el.tagName === 'CANVAS') {
          rootVisualElements += 1;
        } else {
          const style = doc.defaultView.getComputedStyle(el);
          const hasBg = !isTransparent(style.backgroundColor) || style.backgroundImage !== 'none';
          const hasBorder =
            (Number.parseFloat(style.borderTopWidth) > 0 &&
              style.borderTopStyle !== 'none' &&
              !isTransparent(style.borderTopColor)) ||
            (Number.parseFloat(style.borderLeftWidth) > 0 &&
              style.borderLeftStyle !== 'none' &&
              !isTransparent(style.borderLeftColor));
          if (hasBg || hasBorder) rootVisualElements += 1;
        }
      }
      const rootHeight =
        rootVisibleElements > 0 && Number.isFinite(minTop) && Number.isFinite(maxBottom)
          ? Math.max(0, Math.round(maxBottom - minTop))
          : 0;
      const rootTextLength =
        rootVisibleElements > 0 ? (root.innerText ?? '').replace(/\s+/g, ' ').trim().length : 0;
      const visibleRootContent =
        rootVisibleElements > 0 && rootHeight > 0 && (rootTextLength > 0 || rootVisualElements > 0);

      const canvas = root.querySelector('[data-design-system-canvas]');
      const canvasVisible = Boolean(canvas && isVisible(canvas));
      const canvasRect = canvasVisible && canvas ? canvas.getBoundingClientRect() : null;

      const anchorNodes = Array.from(root.querySelectorAll('[data-design-system]'));
      const uniqueKeys = new Set<string>();
      for (const node of anchorNodes) {
        const key = node.getAttribute('data-design-system')?.trim();
        if (key && uniqueKeys.size < 200) uniqueKeys.add(key);
      }

      // Safely pick ONE visible, enabled, unobstructed interactive control inside #root.
      let target: { x: number; y: number; label: string } | undefined;
      const prioritySelectors = [
        '[data-design-system-role="primary-button"]',
        '[role="tab"]',
        'button',
      ];
      for (const selector of prioritySelectors) {
        if (target) break;
        const candidates = Array.from(root.querySelectorAll(selector));
        for (const el of candidates) {
          if (!isVisible(el)) continue;
          if (el.matches(':disabled') || el.closest('[inert], [aria-disabled="true"]')) continue;
          const anchor = el.closest('a[href]');
          if (anchor) {
            if (anchor.getAttribute('download') !== null) continue;
            if (anchor.getAttribute('target') === '_blank') continue;
            try {
              const targetUrl = new URL(
                anchor.getAttribute('href') ?? '',
                doc.defaultView.location.href,
              );
              const currentUrl = new URL(doc.defaultView.location.href);
              targetUrl.hash = '';
              currentUrl.hash = '';
              if (targetUrl.href !== currentUrl.href) continue;
            } catch {
              continue;
            }
          }
          const form = el.closest('form');
          const formTarget = el.getAttribute('formtarget') ?? form?.getAttribute('target');
          if (formTarget && formTarget !== '_self') continue;
          el.scrollIntoView({ block: 'center', inline: 'center' });
          const rect = el.getBoundingClientRect();
          const x =
            (Math.max(0, rect.x) + Math.min(doc.documentElement.clientWidth, rect.x + rect.width)) /
            2;
          const y =
            (Math.max(0, rect.y) +
              Math.min(doc.documentElement.clientHeight, rect.y + rect.height)) /
            2;
          const hit = doc.elementFromPoint(x, y);
          if (!hit || (!el.contains(hit) && hit !== el)) continue;
          const textSnippet = (el.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 48);
          target = {
            x,
            y,
            label: textSnippet ? `${selector} (${textSnippet})` : selector,
          };
          break;
        }
      }

      return {
        visibleRootContent,
        rootVisibleElements,
        rootHeight,
        rootTextLength,
        rootVisualElements,
        hasCanvas: canvasVisible,
        canvasWidth: canvasRect ? Math.round(canvasRect.width) : 0,
        canvasHeight: canvasRect ? Math.round(canvasRect.height) : 0,
        anchorCount: anchorNodes.length,
        anchorKeys: [...uniqueKeys],
        ...(target ? { target } : {}),
      };
    }),
    2500,
    signal,
  );

  let interactiveAttempted = false;
  let interactiveTarget: string | undefined;
  let interactiveOk = true;
  let interactiveReason: string | undefined;

  if (probed.target) {
    interactiveAttempted = true;
    interactiveTarget = probed.target.label;
    const before = getErrorState();
    try {
      await boundedPreview(page.mouse.click(probed.target.x, probed.target.y), 2000, signal);
      await boundedPreview(new Promise<void>((resolve) => setTimeout(resolve, 120)), 300, signal);
      const after = getErrorState();
      if (after.navigationFailure) {
        interactiveOk = false;
        interactiveReason = after.navigationFailure;
      } else if (after.errorCount > before.errorCount) {
        interactiveOk = false;
        interactiveReason = 'Board interaction triggered a runtime error';
      } else if (after.assetCount > before.assetCount) {
        interactiveOk = false;
        interactiveReason = 'Board interaction triggered a failing asset request';
      }
      await boundedPreview(
        page.evaluate(() => {
          // @ts-expect-error browser context
          window.scrollTo(0, 0);
        }),
        1000,
        signal,
      ).catch(() => {});
    } catch (error) {
      interactiveOk = false;
      interactiveReason = error instanceof Error ? error.message : String(error);
    }
  }

  return {
    visibleRootContent: probed.visibleRootContent,
    rootVisibleElements: probed.rootVisibleElements,
    rootHeight: probed.rootHeight,
    rootTextLength: probed.rootTextLength,
    rootVisualElements: probed.rootVisualElements,
    hasCanvas: probed.hasCanvas,
    canvasWidth: probed.canvasWidth,
    canvasHeight: probed.canvasHeight,
    anchorCount: probed.anchorCount,
    anchorKeys: probed.anchorKeys,
    interactiveAttempted,
    ...(interactiveTarget ? { interactiveTarget } : {}),
    interactiveOk,
    ...(interactiveReason ? { interactiveReason } : {}),
  };
}

export async function isPreviewFileUrlAllowed(
  rawUrl: string,
  absWorkspace: string,
  previewFilePath: string,
): Promise<boolean> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (url.protocol !== 'file:') return true;
  let filePath: string;
  try {
    filePath = fileURLToPath(url);
  } catch {
    return false;
  }
  if (filePath === previewFilePath) return true;

  const relPath = relative(absWorkspace, filePath);
  if (relPath.length === 0 || relPath.startsWith('..') || resolve(relPath) === relPath) {
    return false;
  }
  try {
    await resolveSafeWorkspaceChildPath(absWorkspace, relPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Sandboxed Chrome builds (Snap, Flatpak) get a private /tmp, so a harness file
 * written under os.tmpdir() is invisible to them (ERR_FILE_NOT_FOUND). The
 * harness document is therefore served from memory at its file:// URL, which
 * keeps relative workspace assets and the file-URL allowlist working.
 */
export function isHarnessDocumentRequest(rawUrl: string, documentPath: string): boolean {
  try {
    return fileURLToPath(new URL(rawUrl)) === documentPath;
  } catch {
    return false;
  }
}

export async function respondWithHarnessDocument(req: HTTPRequest, html: string): Promise<void> {
  await req.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
}

async function handlePreviewRequest(
  req: HTTPRequest,
  absWorkspace: string,
  previewFilePath: string,
  html: string,
): Promise<void> {
  try {
    if (isHarnessDocumentRequest(req.url(), previewFilePath)) {
      await respondWithHarnessDocument(req, html);
      return;
    }
    if (!(await isPreviewFileUrlAllowed(req.url(), absWorkspace, previewFilePath))) {
      await req.abort('blockedbyclient');
      return;
    }
    await req.continue();
  } catch {
    try {
      await req.abort('failed');
    } catch {
      /* noop */
    }
  }
}

function mapConsoleLevel(raw: string): PreviewResult['consoleErrors'][number]['level'] | null {
  switch (raw) {
    case 'error':
      return 'error';
    case 'warning':
    case 'warn':
      return 'warn';
    case 'info':
      return 'info';
    case 'log':
      return 'log';
    default:
      return null;
  }
}

interface RuntimeConsoleNoiseOptions {
  ignoreOptionalRuntimeFontFailures?: boolean | undefined;
  locationUrl?: string | undefined;
}

export function isRuntimeOptionalFontUrl(rawUrl: string): boolean {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  if (url.hostname === 'fonts.googleapis.com') {
    if (url.pathname !== '/css2') return false;
    return url.searchParams
      .getAll('family')
      .some((family) => RUNTIME_FONT_FAMILY_PREFIXES.some((prefix) => family.startsWith(prefix)));
  }
  if (url.hostname !== 'fonts.gstatic.com') return false;
  return RUNTIME_FONT_PATH_PREFIXES.some((prefix) => url.pathname.startsWith(prefix));
}

export function isRuntimeConsoleNoise(
  message: string,
  opts: RuntimeConsoleNoiseOptions = {},
): boolean {
  if (message.startsWith('You are using the in-browser Babel transformer.')) {
    return true;
  }
  if (!opts.ignoreOptionalRuntimeFontFailures) return false;
  if (!message.startsWith('Failed to load resource:')) return false;
  if (opts.locationUrl && isRuntimeOptionalFontUrl(opts.locationUrl)) return true;
  return /https:\/\/fonts\.(?:googleapis|gstatic)\.com\//.test(message);
}

export function previewIncludesRuntimeFontLinks(html: string): boolean {
  if (/<link\b[^>]*\bdata-codesign-runtime-fonts\b/.test(html)) return true;
  return (
    html.includes('<!-- AGENT_BODY_BEGIN -->') &&
    html.includes('https://fonts.googleapis.com/css2?family=Fraunces:')
  );
}

function emptyFail(reason: string): PreviewResult {
  return {
    ok: false,
    consoleErrors: [],
    assetErrors: [],
    metrics: { nodes: 0, width: 0, height: 0, loadMs: 0 },
    reason,
  };
}
