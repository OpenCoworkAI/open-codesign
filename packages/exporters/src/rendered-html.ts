import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classifyRenderableSource } from '@open-codesign/runtime';
import type { Page } from 'puppeteer-core';
import type { LocalAssetOptions } from './assets';
import { buildInlineHtmlDocument } from './html';

export type BrowserWaitUntil = 'load' | 'domcontentloaded' | 'networkidle0' | 'networkidle2';

export interface BrowserRenderOptions extends LocalAssetOptions {
  chromePath?: string;
  waitUntil?: BrowserWaitUntil;
  renderTimeoutMs?: number;
  settleMs?: number;
  viewport?: { width: number; height: number };
  inlineLocalAssets?: boolean;
  injectTailwind?: boolean;
}

const DEFAULT_VIEWPORT = { width: 1280, height: 800 } as const;
const TRANSIENT_RM_CODES = new Set(['EBUSY', 'EPERM', 'ENOTEMPTY']);

export interface TempCleanupOptions {
  /** Maximum retries after the initial attempt for transient Windows lock errors. Defaults to 3. */
  rmRetries?: number;
  /** Base delay in ms between retries (multiplied by attempt index). Defaults to 50. */
  retryDelayMs?: number;
}

/**
 * Best-effort recursive removal of a temporary export directory with bounded
 * retries for transient Windows file locks (`EBUSY` / `EPERM` / `ENOTEMPTY`).
 * Never throws so cleanup failures cannot turn a succeeded export into an error
 * or mask an earlier export failure.
 */
export async function removeTempDirBestEffort(
  dirPath: string,
  opts: TempCleanupOptions = {},
): Promise<void> {
  const maxAttempts = Math.max(1, (opts.rmRetries ?? 3) + 1);
  const baseDelayMs = Math.max(0, opts.retryDelayMs ?? 50);
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      await rm(dirPath, { recursive: true, force: true });
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | null)?.code;
      const retryable = typeof code === 'string' && TRANSIENT_RM_CODES.has(code);
      if (!retryable || attempt + 1 >= maxAttempts) {
        return;
      }
      if (baseDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, baseDelayMs * (attempt + 1)));
      }
    }
  }
}

/**
 * Independently close a temporary export browser and remove its profile dir.
 * Neither failure can prevent the other step from running, replace a succeeded
 * export result, or mask an earlier error.
 */
export async function cleanupExportBrowser(
  browser: { close: () => Promise<void> } | null | undefined,
  userDataDir: string,
  opts: TempCleanupOptions = {},
): Promise<void> {
  if (browser) {
    try {
      await browser.close();
    } catch {
      /* noop — do not mask primary result or error */
    }
  }
  await removeTempDirBestEffort(userDataDir, opts);
}

export async function setExportPageContent(
  page: Pick<Page, 'setContent' | 'waitForNetworkIdle'>,
  html: string,
  opts: Pick<BrowserRenderOptions, 'waitUntil' | 'renderTimeoutMs'> = {},
): Promise<void> {
  const waitUntil = opts.waitUntil ?? 'load';
  const timeout = opts.renderTimeoutMs ?? 45_000;
  const started = Date.now();
  const networkIdle = waitUntil === 'networkidle0' || waitUntil === 'networkidle2';
  await page.setContent(html, {
    waitUntil: networkIdle ? 'domcontentloaded' : waitUntil,
    timeout,
  });
  if (networkIdle) {
    // Puppeteer 24.43 removed network-idle modes from setContent. Keep the
    // existing export option and one timeout budget across both waits.
    await page.waitForNetworkIdle({
      concurrency: waitUntil === 'networkidle0' ? 0 : 2,
      idleTime: 500,
      timeout: timeout === 0 ? 0 : Math.max(1, timeout - (Date.now() - started)),
    });
  }
}

export async function buildExportHtmlDocument(
  artifactSource: string,
  opts: BrowserRenderOptions = {},
): Promise<string> {
  return buildInlineHtmlDocument(artifactSource, {
    ...opts,
    prettify: false,
    injectTailwind: opts.injectTailwind ?? true,
    videoPlayer: false,
  });
}

export function shouldRenderForStaticDom(
  artifactSource: string,
  opts: LocalAssetOptions = {},
): boolean {
  const kind = classifyRenderableSource(artifactSource, opts.sourcePath);
  if (kind === 'jsx' || kind === 'tsx') return true;
  if (kind !== 'html') return false;
  return (
    artifactSource.includes('type="text/babel"') ||
    artifactSource.includes("type='text/babel'") ||
    artifactSource.includes('ReactDOM.createRoot') ||
    artifactSource.includes('React.createElement') ||
    artifactSource.includes('IOSDevice') ||
    artifactSource.includes('DesignCanvas')
  );
}

export async function renderArtifactBodyHtml(
  artifactSource: string,
  opts: BrowserRenderOptions = {},
  evaluation = 'document.body ? document.body.innerHTML : ""',
): Promise<string> {
  const { findSystemChrome } = await import('./chrome-discovery');
  const puppeteer = (await import('puppeteer-core')).default;
  const executablePath = opts.chromePath ?? (await findSystemChrome());
  const userDataDir = await mkdtemp(join(tmpdir(), 'codesign-render-'));
  let browser: Awaited<ReturnType<typeof puppeteer.launch>> | null = null;

  try {
    browser = await puppeteer.launch({
      executablePath,
      headless: true,
      userDataDir,
      args: [
        '--headless=new',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
      ],
    });
    const page = await browser.newPage();
    await page.setViewport(opts.viewport ?? DEFAULT_VIEWPORT);
    await setExportPageContent(page, await buildExportHtmlDocument(artifactSource, opts), opts);
    await page.evaluate('document.fonts?.ready ?? Promise.resolve()');
    if (opts.settleMs && opts.settleMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, opts.settleMs));
    }
    return String(await page.evaluate(evaluation));
  } finally {
    await cleanupExportBrowser(browser, userDataDir);
  }
}
