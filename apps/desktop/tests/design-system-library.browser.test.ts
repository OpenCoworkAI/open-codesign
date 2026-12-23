import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { findSystemChrome } from '@open-codesign/exporters';
import type { LibraryDesignSystemDetail } from '@open-codesign/shared';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DesignSystemLibrary } from '../src/main/design-system-library';
import { registerDesignSystemLibraryIpc } from '../src/main/design-system-library-ipc';
import { app } from '../src/main/electron-runtime';
import { shutdownHeadlessBrowserPool } from '../src/main/headless-browser-pool';
import { getDesign, initSnapshotsDb, listDesigns, listSnapshots } from '../src/main/snapshots-db';
import { registerSnapshotsIpc } from '../src/main/snapshots-ipc';
import { readWorkspaceFileAt } from '../src/main/workspace-reader';

type Handler = (event: unknown, raw: unknown) => unknown;
const handlers = vi.hoisted(() => new Map<string, Handler>());
vi.mock('../src/main/electron-runtime', () => ({
  app: { getPath: vi.fn() },
  dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  ipcMain: { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) },
}));
vi.mock('../src/main/logger', () => ({
  getLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));
const chrome = await findSystemChrome().catch(() => null);

describe.skipIf(!chrome)('design system library UI with production IPC', () => {
  let root: string;
  let server: ViteDevServer;
  let browser: Browser;
  let page: Page;
  let library: DesignSystemLibrary;
  let db: ReturnType<typeof initSnapshotsDb>;
  let pickedDirectory: string | null = null;
  const errors: string[] = [];
  const externalRequests: string[] = [];

  async function invokeHandler<T>(channel: string, data: Record<string, unknown> = {}): Promise<T> {
    const handler = handlers.get(channel);
    if (!handler) throw new Error(`Missing handler ${channel}`);
    return (await handler(null, { schemaVersion: 1, ...data })) as T;
  }

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'system-ui-'));
    vi.mocked(app.getPath).mockImplementation((name) =>
      name === 'documents' ? path.join(root, 'documents') : root,
    );
    const builtinRoot = path.resolve('resources/templates/brand-refs');
    library = new DesignSystemLibrary({ root: path.join(root, 'design-systems'), builtinRoot });
    db = initSnapshotsDb(path.join(root, 'design-store.json'));
    registerSnapshotsIpc(db);
    registerDesignSystemLibraryIpc(db, library, undefined, {
      pickDirectory: async () => pickedDirectory,
    });
    const bridge = (vite: ViteDevServer) => {
      vite.middlewares.use('/library-bridge', (req, res) => {
        let body = '';
        req.on('data', (chunk) => {
          body += String(chunk);
        });
        req.on('end', () => {
          void (async () => {
            try {
              const parsed = JSON.parse(body) as { channel: string; data: Record<string, unknown> };
              let result: unknown;
              if (parsed.channel === 'codesign:files:v1:read') {
                const design = getDesign(db, String(parsed.data['designId']));
                if (!design?.workspacePath) throw new Error('No workspace');
                try {
                  result = await readWorkspaceFileAt(
                    design.workspacePath,
                    String(parsed.data['path']),
                  );
                } catch {
                  result = null;
                }
              } else {
                const handler = handlers.get(parsed.channel);
                if (!handler) throw new Error(`Missing handler ${parsed.channel}`);
                result = await handler(null, parsed.data);
              }
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify(result ?? null));
            } catch (err) {
              res.statusCode = 500;
              res.end(String(err));
            }
          })();
        });
      });
    };
    server = await createServer({
      configFile: false,
      root: process.cwd(),
      esbuild: { jsx: 'automatic' },
      plugins: [{ name: 'design-system-real-ipc-bridge', configureServer: bridge }],
      server: { host: '127.0.0.1', port: 0 },
      logLevel: 'error',
    });
    await server.listen();
    const address = server.httpServer?.address();
    if (!address || typeof address === 'string') throw new Error('Missing server');
    browser = await puppeteer.launch({
      executablePath: chrome ?? '',
      headless: true,
      userDataDir: path.join(root, 'chrome'),
    });
    page = await browser.newPage();
    page.on('pageerror', (err) => errors.push(String(err)));
    page.on('request', (req) => {
      const url = req.url();
      if (/^https?:\/\//i.test(url) && !url.startsWith(`http://127.0.0.1:${address.port}/`)) {
        externalRequests.push(url);
      }
    });
    await page.setViewport({ width: 1440, height: 1000 });
    await page.goto(
      `http://127.0.0.1:${address.port}/src/renderer/src/views/hub/__fixtures__/library.html`,
      { waitUntil: 'networkidle0', timeout: 90000 },
    );
    await page.waitForSelector('.system-card', { timeout: 15000 }).catch(async () => {
      throw new Error(
        JSON.stringify({ errors, text: await page.$eval('body', (el) => el.innerText) }),
      );
    });
  }, 120000);
  afterAll(async () => {
    await browser?.close();
    await server?.close();
    await shutdownHeadlessBrowserPool();
    if (root) await rm(root, { recursive: true, force: true });
  });
  async function clickText(text: string, selector = 'button') {
    await page.waitForFunction(
      (text, selector) =>
        [...document.querySelectorAll(selector)].some((el) => el.textContent?.trim() === text),
      {},
      text,
      selector,
    );
    await page.evaluate(
      (text, selector) => {
        const element = [...document.querySelectorAll<HTMLElement>(selector)].find(
          (el) => el.textContent?.trim() === text,
        );
        if (!element) throw new Error(`Missing ${text}`);
        element.click();
      },
      text,
      selector,
    );
  }
  async function openSystemCard(name: string) {
    await page.waitForFunction(
      (targetName) =>
        [...document.querySelectorAll('.system-card strong')].some(
          (el) => el.textContent?.trim() === targetName,
        ),
      {},
      name,
    );
    await page.evaluate((targetName) => {
      const strong = [...document.querySelectorAll<HTMLElement>('.system-card strong')].find(
        (el) => el.textContent?.trim() === targetName,
      );
      const card = strong?.closest<HTMLButtonElement>('.system-card');
      if (!card) throw new Error(`Missing system card ${targetName}`);
      card.click();
    }, name);
    await page.waitForSelector('.system-detail');
  }
  afterEach(async () => {
    pickedDirectory = null;
    if (page) {
      await page.reload({ waitUntil: 'networkidle0' });
      await page.waitForSelector('.system-card');
    }
  });
  it('loads all 25 built-in brands offline with zero external requests, fitted detail layout, and centered dialogs', async () => {
    const initialCards = await page.$$eval('.system-card', (els) => els.length);
    expect(initialCards).toBeGreaterThanOrEqual(25);
    externalRequests.length = 0;
    for (const viewport of [
      { width: 1440, height: 1000 },
      { width: 1280, height: 720 },
    ]) {
      await page.setViewport(viewport);
      await openSystemCard('IBM');
      await page.waitForFunction(
        () =>
          Number(
            document
              .querySelector('.system-preview-stage iframe')
              ?.getAttribute('data-measured-height'),
          ) > 0,
      );
      const layout = await page.evaluate(() => {
        const bounds = (selector: string) => {
          const element = document.querySelector(selector);
          if (!element) throw new Error(selector);
          const rect = element.getBoundingClientRect();
          return {
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
            right: rect.right,
            bottom: rect.bottom,
          };
        };
        return {
          sidebar: bounds('.system-detail-sidebar'),
          preview: bounds('.system-detail-preview'),
          stage: bounds('.system-preview-stage'),
          frame: bounds('.system-preview-stage iframe'),
          spec: bounds('.system-spec'),
        };
      });
      expect(layout.sidebar.right).toBeLessThanOrEqual(layout.preview.x);
      expect(layout.frame.width).toBeGreaterThan(120);
      expect(layout.frame.height).toBeGreaterThan(200);
      expect(layout.frame.x).toBeGreaterThanOrEqual(layout.stage.x - 1);
      expect(layout.frame.bottom).toBeLessThanOrEqual(layout.stage.bottom + 1);
      expect(layout.spec.y).toBeGreaterThan(layout.preview.y);
      expect(layout.spec.bottom).toBeLessThanOrEqual(viewport.height + 1);
      const iframe = await page.$('.system-preview-stage iframe');
      const frame = await iframe?.contentFrame();
      expect(frame).toBeTruthy();
      const boardStats = await frame?.evaluate(() => {
        const canvas = document.querySelector('[data-design-system-canvas]');
        const rect = canvas?.getBoundingClientRect();
        return {
          hasCanvas: Boolean(canvas && rect && rect.width > 0 && rect.height > 0),
          scrollWidth: document.documentElement.scrollWidth,
          anchorCount: document.querySelectorAll('[data-design-system]').length,
        };
      });
      expect(boardStats?.hasCanvas).toBe(true);
      expect(boardStats?.scrollWidth).toBeLessThanOrEqual(1282);
      expect(boardStats?.anchorCount).toBeGreaterThan(20);
      const interacted = await frame?.evaluate(async () => {
        const rootEl = document.getElementById('root');
        if (!rootEl) return false;
        const buttons = [...rootEl.querySelectorAll<HTMLButtonElement>('button:not([disabled])')];
        for (const button of buttons.slice(0, 10)) {
          const before = rootEl.innerHTML;
          button.click();
          await new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          );
          if (rootEl.innerHTML !== before) return true;
        }
        return false;
      });
      expect(interacted).toBe(true);
      await clickText('100%', '.system-preview-zoom button');
      expect(await page.$('.system-preview-stage.is-actual-size')).toBeTruthy();
      const actualWidth = await page.$eval(
        '.system-preview-stage iframe',
        (el) => el.getBoundingClientRect().width,
      );
      expect(Math.round(actualWidth)).toBe(1280);
      await clickText('适应画布', '.system-preview-zoom button');
      await page.click('.system-spec > summary');
      await page.waitForSelector('.system-spec-document');
      expect(await page.$eval('.system-spec-document', (el) => el.textContent)).toContain(
        'fontWeight',
      );
      await clickText('原文', '.system-spec button');
      expect(await page.$eval('.system-spec pre', (el) => el.textContent)).toContain('---');
      await page.click('.system-spec > summary');
      await clickText('返回设计系统');
    }
    expect(externalRequests).toEqual([]);
    await page.setViewport({ width: 1440, height: 1000 });
    await clickText('新建设计系统');
    const dialog = await page.$eval('dialog[open]', (el) => {
      const rect = el.getBoundingClientRect();
      return { middleX: rect.x + rect.width / 2, middleY: rect.y + rect.height / 2 };
    });
    expect(Math.abs(dialog.middleX - 720)).toBeLessThan(2);
    expect(Math.abs(dialog.middleY - 500)).toBeLessThan(2);
    await page.keyboard.press('Escape');
  }, 60000);
  it('refits after an interaction adds content below the measured canvas', async () => {
    await openSystemCard('Vercel');
    await page.waitForFunction(
      () =>
        Number(
          document
            .querySelector('.system-preview-stage iframe')
            ?.getAttribute('data-measured-height'),
        ) > 0,
    );
    const initial = await page.$eval('.system-preview-stage iframe', (el) =>
      Number(el.getAttribute('data-measured-height')),
    );
    const frame = await (await page.$('.system-preview-stage iframe'))?.contentFrame();
    if (!frame) throw new Error('Missing sample frame');
    await frame.evaluate(() => {
      const root = document.getElementById('root');
      if (!root) throw new Error('Missing root');
      const content = root.querySelector('[data-design-system-canvas], .ds-inner') ?? root;
      const button = document.createElement('button');
      button.id = 'expand-examples';
      button.textContent = 'Expand examples';
      button.style.position = 'fixed';
      button.style.top = '0';
      button.style.left = '0';
      let expanded: HTMLElement | null = null;
      button.onclick = () => {
        if (expanded) {
          expanded.remove();
          expanded = null;
          return;
        }
        const section = document.createElement('section');
        section.style.height = '1600px';
        section.textContent = 'Additional component examples';
        content.append(section);
        expanded = section;
      };
      content.prepend(button);
      button.click();
    });
    await page.waitForFunction(
      (before) =>
        Number(
          document
            .querySelector('.system-preview-stage iframe')
            ?.getAttribute('data-measured-height'),
        ) >
        before + 1000,
      { timeout: 5000 },
      initial,
    );
    const fitted = await page.evaluate(() => {
      const canvas = document.querySelector('.system-preview-stage')?.getBoundingClientRect();
      const iframe = document
        .querySelector('.system-preview-stage iframe')
        ?.getBoundingClientRect();
      return canvas && iframe ? iframe.bottom <= canvas.bottom + 1 : false;
    });
    expect(fitted).toBe(true);
    await frame.$eval('#expand-examples', (el) => (el as HTMLButtonElement).click());
    await page.waitForFunction(
      (before) =>
        Number(
          document
            .querySelector('.system-preview-stage iframe')
            ?.getAttribute('data-measured-height'),
        ) <=
        before + 40,
      { timeout: 5000 },
      initial,
    );
  }, 30000);
  it('preselects from system details, copies the spec, and clears selection for the next design', async () => {
    await openSystemCard('IBM');
    await page.waitForSelector('.system-detail iframe');
    const iframe = await page.$('.system-detail iframe');
    const frame = await iframe?.contentFrame();
    if (!frame) throw new Error('Missing sample frame');
    await frame.waitForSelector('[data-design-system="typography.display"]');
    await page.evaluate(() => {
      window.addEventListener('message', (event) => {
        if (event.data?.type === 'ELEMENT_SELECTED')
          Reflect.set(window, 'systemSelection', event.data);
      });
      document
        .querySelector('iframe')
        ?.contentWindow?.postMessage({ __codesign: true, type: 'SET_MODE', mode: 'comment' }, '*');
    });
    await frame.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );
    await frame.evaluate(() => {
      const target = document.querySelector<HTMLElement>(
        '[data-design-system="typography.display"]',
      );
      if (!target) throw new Error('Missing typography.display anchor');
      const rect = target.getBoundingClientRect();
      target.dispatchEvent(
        new MouseEvent('click', {
          bubbles: true,
          cancelable: true,
          clientX: rect.left + rect.width / 2,
          clientY: rect.top + rect.height / 2,
        }),
      );
    });
    await page.waitForFunction(() => Boolean(Reflect.get(window, 'systemSelection')));
    const selection = await page.evaluate(
      () => Reflect.get(window, 'systemSelection') as { outerHTML: string },
    );
    expect(selection.outerHTML).toContain('<!-- DESIGN.md: typography.display -->');
    await clickText('使用此系统');
    await page.waitForSelector('[aria-label="新建设计"]');
    expect(
      await page.$eval('[aria-label="新建设计"] select', (el) => (el as HTMLSelectElement).value),
    ).toBe('builtin:ibm');
    await clickText('创建', '[role="dialog"] button');
    await page.waitForSelector('[aria-label="Editor"]', { timeout: 25000 }).catch(async () => {
      throw new Error(
        JSON.stringify({
          errors,
          text: await page.$eval('body', (el) => el.innerText),
          designs: listDesigns(db),
        }),
      );
    });
    const design = listDesigns(db).find((d) => !d.designSystemId);
    expect(design?.workspacePath).toBeTruthy();
    expect(await readFile(path.join(design?.workspacePath ?? '', 'DESIGN.md'), 'utf8')).toBe(
      (await library.get('builtin:ibm')).designMd,
    );
    await clickText('返回库');
    await clickText('新建设计');
    expect(
      await page.$eval('[aria-label="新建设计"] select', (el) => (el as HTMLSelectElement).value),
    ).toBe('');
    await page.keyboard.press('Escape');
  }, 90000);

  it('enforces relaxed boardProbe validation (custom JSX ready, console.log ready, missing anchors warning, null draft)', async () => {
    const created = await library.create({ name: 'Probe Validation System' });
    const appPath = path.join(created.system.workspacePath, 'App.jsx');

    await writeFile(
      appPath,
      [
        'function App() {',
        '  const [count, setCount] = React.useState(0);',
        '  return (',
        '    <main data-design-system-canvas style={{ padding: 32, background: "#ffffff", color: "#111111" }}>',
        '      <h1 data-design-system="typography.display">Custom Bespoke Board</h1>',
        '      <button type="button" data-design-system="colors.primary" onClick={() => setCount((c) => c + 1)}>Clicked {count}</button>',
        '    </main>',
        '  );',
        '}',
        "ReactDOM.createRoot(document.getElementById('root')).render(<App />);",
      ].join('\n'),
      'utf8',
    );
    const customResult = await invokeHandler<LibraryDesignSystemDetail>(
      'design-systems:v1:validate',
      { id: created.system.id },
    );
    expect(customResult.system.status).toBe('ready');
    expect(customResult.system.issues).toEqual([]);

    await writeFile(
      appPath,
      [
        'function App() {',
        '  console.log("non-fatal board info");',
        '  return (',
        '    <main data-design-system-canvas style={{ padding: 32, background: "#ffffff", color: "#111111" }}>',
        '      <p data-design-system="colors.text">Logging board</p>',
        '    </main>',
        '  );',
        '}',
        "ReactDOM.createRoot(document.getElementById('root')).render(<App />);",
      ].join('\n'),
      'utf8',
    );
    const logResult = await invokeHandler<LibraryDesignSystemDetail>('design-systems:v1:validate', {
      id: created.system.id,
    });
    expect(logResult.system.status).toBe('ready');
    expect(logResult.system.issues).toEqual([]);

    await writeFile(
      appPath,
      [
        'function App() {',
        '  return <div style={{ padding: 32, background: "#ffffff", color: "#111111" }}>Plain visible board without anchors</div>;',
        '}',
        "ReactDOM.createRoot(document.getElementById('root')).render(<App />);",
      ].join('\n'),
      'utf8',
    );
    const warnResult = await invokeHandler<LibraryDesignSystemDetail>(
      'design-systems:v1:validate',
      { id: created.system.id },
    );
    expect(warnResult.system.status).toBe('ready');
    expect(warnResult.system.issues).toEqual([]);
    expect(warnResult.system.warnings?.length).toBeGreaterThanOrEqual(2);

    await page.reload({ waitUntil: 'networkidle0' });
    await openSystemCard('Probe Validation System');
    await page.waitForSelector('[data-design-system-warnings]');
    const warningText = await page.$eval('[data-design-system-warnings]', (el) => el.textContent);
    expect(warningText).toContain('提示信息');

    await writeFile(
      appPath,
      [
        'function App() { return null; }',
        "ReactDOM.createRoot(document.getElementById('root')).render(<App />);",
      ].join('\n'),
      'utf8',
    );
    const blankResult = await invokeHandler<LibraryDesignSystemDetail>(
      'design-systems:v1:validate',
      { id: created.system.id },
    );
    expect(blankResult.system.status).toBe('draft');
    expect(blankResult.system.issues.join('\n')).toMatch(/no visible content/i);
  }, 90000);

  it('detects custom sampleMode and supports fingerprint-checked resetSample in the UI', async () => {
    const created = await library.create({ name: 'Custom Sample System' });
    expect(created.system.sampleMode).toBe('generated');

    await writeFile(
      path.join(created.system.workspacePath, 'App.jsx'),
      [
        'function App() {',
        '  return <div data-design-system-canvas style={{ padding: 24 }}>Handcrafted board</div>;',
        '}',
        "ReactDOM.createRoot(document.getElementById('root')).render(<App />);",
      ].join('\n'),
      'utf8',
    );

    const customDetail = await library.get(created.system.id);
    expect(customDetail.system.sampleMode).toBe('custom');

    await expect(
      invokeHandler('design-systems:v1:reset-sample', {
        id: created.system.id,
        expectedFingerprint: 'stale-fingerprint-mismatch',
      }),
    ).rejects.toThrow(/changed|mismatch|fingerprint/i);

    await page.reload({ waitUntil: 'networkidle0' });
    await openSystemCard('Custom Sample System');
    await page.waitForSelector('[data-design-system-sample-mode="custom"]');

    await clickText('按 DESIGN.md 重置样本');
    await page.waitForSelector('dialog[open]');
    await clickText('确认', 'dialog[open] button');

    await page.waitForFunction(
      () => !document.querySelector('[data-design-system-sample-mode="custom"]'),
      { timeout: 10000 },
    );
    const resetDetail = await library.get(created.system.id);
    expect(resetDetail.system.sampleMode).toBe('generated');
  }, 60000);

  it('imports a codebase with tokens into detail report and routes an empty codebase to AI analysis with filtered excerpts', async () => {
    const tokenRepo = path.join(root, 'acme-ui-tokens');
    await mkdir(path.join(tokenRepo, 'styles'), { recursive: true });
    await writeFile(
      path.join(tokenRepo, 'styles', 'theme.scss'),
      [
        '// Theme variables with bare HSL and hex tokens',
        ':root {',
        '  --primary: 222.2 47.4% 11.2%;',
        '  --background: #ffffff;',
        '  --surface: #f8fafc;',
        '  --foreground: #0f172a;',
        '  --border: #e2e8f0;',
        '  --radius-md: 8px;',
        '  --spacing-md: 16px;',
        '  --font-sans: Inter, system-ui, sans-serif;',
        '}',
      ].join('\n'),
      'utf8',
    );
    pickedDirectory = tokenRepo;

    await clickText('从代码库导入');
    await page.waitForSelector('.system-detail', { timeout: 15000 });
    await page.waitForSelector('[data-design-system-import-report]');
    await page.click('[data-design-system-import-report] > summary');
    const reportText = await page.$eval(
      '[data-design-system-import-report]',
      (el) => el.textContent ?? '',
    );
    expect(reportText).toContain('已扫描');
    expect(reportText).toContain('已提取');

    const importedSystem = (await library.list()).find(
      (s) => !s.builtin && s.importSummary?.sourceKind === 'codebase',
    );
    expect(importedSystem?.importSummary?.extractedCounts.colors).toBeGreaterThanOrEqual(3);

    await clickText('返回设计系统');

    const emptyRepo = path.join(root, 'empty-style-app');
    await mkdir(emptyRepo, { recursive: true });
    await writeFile(
      path.join(emptyRepo, 'layout.css'),
      '.shell { display: grid; grid-template-columns: 240px 1fr; }\n',
      'utf8',
    );
    await writeFile(
      path.join(emptyRepo, '.env'),
      'OPENAI_API_KEY=sk-secret-must-never-leak\n',
      'utf8',
    );
    pickedDirectory = emptyRepo;

    await clickText('从代码库导入');
    await page.waitForSelector('dialog[open]', { timeout: 15000 });
    const dialogText = await page.$eval('dialog[open]', (el) => el.textContent ?? '');
    expect(dialogText).toContain('未提取到静态 Token');

    await clickText('使用 AI 分析此代码库', 'dialog[open] button');
    await page.waitForSelector('[aria-label="Editor"]', { timeout: 15000 });

    const analyzedSystem = (await library.list()).find(
      (s) => !s.builtin && s.name.toLowerCase().includes('empty-style-app'),
    );
    expect(analyzedSystem?.workspacePath).toBeTruthy();
    const referenceDoc = await readFile(
      path.join(analyzedSystem?.workspacePath ?? '', 'codebase-reference.md'),
      'utf8',
    );
    expect(referenceDoc).toContain('layout.css');
    expect(referenceDoc).toContain('grid-template-columns');
    expect(referenceDoc).not.toContain('sk-secret-must-never-leak');
    expect(referenceDoc).not.toContain('.env');
  }, 60000);

  it('forks into a resumable editor and keeps that session out of ordinary recent designs', async () => {
    const beforeCards = await page.$$eval('.system-card', (els) => els.length);
    await openSystemCard('IBM');
    await clickText('基于此创建');
    await page.waitForSelector('[aria-label="Editor"]');
    const personal = (await library.list()).find((s) => !s.builtin && s.name.includes('IBM'));
    expect(personal?.sessionDesignId).toBeTruthy();
    const editor = getDesign(db, personal?.sessionDesignId ?? '');
    expect(editor?.designSystemId).toBe(personal?.id);
    expect(listSnapshots(db, editor?.id ?? '')).toHaveLength(1);
    await clickText('返回设计系统');
    await page.waitForFunction(
      (expected) => document.querySelectorAll('.system-card').length === expected,
      {},
      beforeCards + 1,
    );
    expect(errors).toEqual([]);
  }, 60000);
});
