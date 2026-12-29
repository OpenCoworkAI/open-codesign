import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildHtmlDocument, buildInlineHtmlDocument, exportHtml } from './html';
import { buildExportHtmlDocument } from './rendered-html';

let tempDir = '';

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'codesign-html-test-'));
  mkdirSync(join(tempDir, 'assets'), { recursive: true });
  writeFileSync(join(tempDir, 'assets', 'logo.svg'), '<svg></svg>');
  mkdirSync(join(tempDir, 'screens'), { recursive: true });
});

afterAll(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

describe('buildHtmlDocument', () => {
  it('exports JSX source as browser-openable HTML with the standalone runtime', () => {
    const out = buildHtmlDocument(
      'function App() { return <div className="p-4">hi</div>; }\nReactDOM.createRoot(document.getElementById("root")).render(<App/>);',
      { prettify: false },
    );

    expect(out).toContain('CODESIGN_STANDALONE_RUNTIME');
    expect(out).toContain('window.Babel.transform');
    expect(out).not.toContain('https://cdn.tailwindcss.com');
    expect(out).not.toContain('CODESIGN_OVERLAY_SCRIPT');
  });

  it('can inject Tailwind CDN when explicitly requested', () => {
    const out = buildHtmlDocument('function App() { return <main />; }', {
      injectTailwind: true,
      prettify: false,
    });

    expect(out).toContain('https://cdn.tailwindcss.com');
  });

  it.each([
    'assets/app.js',
    'https://example.com/app.js',
  ])('does not duplicate Tailwind when followed by %s', (scriptSrc) => {
    const out = buildHtmlDocument(
      `<html><head><script src="https://cdn.tailwindcss.com"></script><script src="${scriptSrc}"></script></head><body>hi</body></html>`,
      { injectTailwind: true, prettify: false },
    );

    expect(out.match(/src="https:\/\/cdn\.tailwindcss\.com"/g)).toHaveLength(1);
  });

  it('uses sourcePath to preserve TSX transform options during export', () => {
    const out = buildHtmlDocument(
      'type Props = { title: string };\nfunction App({ title }: Props) { return <main>{title}</main>; }\nReactDOM.createRoot(document.getElementById("root")).render(<App title="hi" />);',
      { prettify: false, sourcePath: 'screens/App.tsx' },
    );

    expect(out).toContain('"typescript"');
    expect(out).toContain('"isTSX":true');
    expect(out).toContain('artifact.tsx');
  });

  it('keeps legacy HTML fragments as HTML when no sourcePath is provided', () => {
    const out = buildHtmlDocument('<main id="legacy-html">hi</main>', { prettify: false });

    expect(out).toContain('<main id="legacy-html">hi</main>');
    expect(out).not.toContain('CODESIGN_STANDALONE_RUNTIME');
  });

  it('does not mutate script string literals while prettifying standalone JSX exports', () => {
    const out = buildHtmlDocument(
      'const svg = "<svg><path d=\\"M0 0\\" /></svg>";\nfunction App() { return <main>{svg}</main>; }\nReactDOM.createRoot(document.getElementById("root")).render(<App/>);',
    );

    expect(out).toContain('const svg =');
    expect(out).toContain('M0 0');
    expect(out).not.toContain('<svg>\n<path');
  });

  it('preserves adjacent and minified raw blocks without leaking placeholders during prettify', () => {
    const compact =
      '<!doctype html><html><head><style>.a{color:red}</style><script>const x="$& $$";</script></head><body><pre>a<b>c</b></pre><textarea>__CODESIGN_RAW_BLOCK_0__</textarea><script>console.log(1)</script></body></html>';
    const out = buildHtmlDocument(compact, { prettify: true, sourcePath: 'index.html' });

    expect(out).not.toContain('__CODESIGN_RAW_BLOCK_1__');
    expect(out).toContain('<style>.a{color:red}</style>');
    expect(out).toContain('<script>const x="$& $$";</script>');
    expect(out).toContain('<pre>a<b>c</b></pre>');
    expect(out).toContain('<textarea>__CODESIGN_RAW_BLOCK_0__</textarea>');
    expect(out).toContain('<script>console.log(1)</script>');
  });

  it('writes a self-contained HTML file with local assets inlined', async () => {
    const dest = join(tempDir, 'out.html');
    await exportHtml('<img src="assets/logo.svg">', dest, {
      assetBasePath: tempDir,
      assetRootPath: tempDir,
      prettify: false,
    });

    const out = readFileSync(dest, 'utf8');
    expect(out).toContain('src="data:image/svg+xml;charset=utf-8,');
    expect(out).not.toContain('src="assets/logo.svg"');
  });

  it('does not embed files reached through a workspace symlink or junction escape', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'codesign-html-external-'));
    const link = join(tempDir, 'external-link');
    try {
      writeFileSync(join(outside, 'private.svg'), '<svg>EXTERNAL_SECRET</svg>');
      symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir');
      const out = await buildInlineHtmlDocument('<img src="external-link/private.svg">', {
        assetRootPath: tempDir,
        assetBasePath: tempDir,
      });
      expect(out).not.toContain('EXTERNAL_SECRET');
      expect(out).toContain('external-link/private.svg');
    } finally {
      rmSync(link, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it.each([
    'App.jsx',
    'App.tsx',
  ])('inlines quoted JSX attributes before encoding %s', async (name) => {
    const source = 'function App() { return <img src="../assets/logo.svg" />; }';
    const opts = {
      sourcePath: `screens/${name}`,
      assetBasePath: join(tempDir, 'screens'),
      assetRootPath: tempDir,
      injectTailwind: false,
      prettify: false,
    };
    const dest = join(tempDir, `${name}.html`);
    await exportHtml(source, dest, opts);
    const html = readFileSync(dest, 'utf8');
    const renderHtml = await buildExportHtmlDocument(source, opts);
    for (const document of [html, renderHtml]) {
      expect(document).toContain('src=\\"data:image/svg+xml;charset=utf-8,');
      expect(document).not.toContain('../assets/logo.svg');
    }
  }, 30_000);

  it('keeps explicit asset opt-out and nonlocal references unchanged', async () => {
    const source = 'function App() { return <img src="assets/logo.svg" />; }';
    const html = await buildInlineHtmlDocument(source, {
      assetBasePath: tempDir,
      inlineLocalAssets: false,
    });
    expect(html).toContain('src=\\"assets/logo.svg\\"');
    const remote = await buildInlineHtmlDocument(
      'function App() { return <img src="https://example.com/logo.svg" />; }',
      { assetBasePath: tempDir },
    );
    expect(remote).toContain('src=\\"https://example.com/logo.svg\\"');
  });

  it('exports video JSX artifacts as standalone playable HTML while keeping browser rasterizers chromeless', async () => {
    const videoSource = `
      const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{"headline":"Launch Reel"}/*EDITMODE-END*/;
      const VIDEO_CONFIG = {
        width: 1280,
        height: 720,
        fps: 30,
        durationInFrames: 180,
        scenes: [{ name: "Intro", from: 0, durationInFrames: 90 }]
      };
      function App() {
        const frame = useFrame();
        return <main><img src="assets/logo.svg" /><h1>{TWEAK_DEFAULTS.headline} #{frame}</h1></main>;
      }
    `;
    const dest = join(tempDir, 'video-playable.html');
    await exportHtml(videoSource, dest, {
      assetBasePath: tempDir,
      assetRootPath: tempDir,
      prettify: false,
    });
    const playableHtml = readFileSync(dest, 'utf8');
    expect(playableHtml).toContain('CODESIGN_VIDEO_RUNTIME');
    expect(playableHtml).toContain('CODESIGN_VIDEO_STANDALONE_PLAYER');
    expect(playableHtml).not.toContain('__CODESIGN_HEADLESS__=true');
    expect(playableHtml).toContain('data:image/svg+xml;charset=utf-8,');

    const rasterHtml = await buildExportHtmlDocument(videoSource, {
      assetBasePath: tempDir,
      assetRootPath: tempDir,
    });
    expect(rasterHtml).toContain('CODESIGN_VIDEO_RUNTIME');
    expect(rasterHtml).toContain('__CODESIGN_HEADLESS__=true');
    expect(rasterHtml).not.toContain('CODESIGN_VIDEO_STANDALONE_PLAYER');
  });

  it.runIf(process.env['CODESIGN_EXPORT_BROWSER_TESTS'] === '1')(
    'renders portable JSX images and CSS offline without changing interaction behavior',
    async () => {
      const { findSystemChrome } = await import('./chrome-discovery');
      const { default: puppeteer } = await import('puppeteer-core');
      writeFileSync(
        join(tempDir, 'assets', 'render.svg'),
        '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><title>It\'s (local)</title><rect width="16" height="16" fill="blue"/></svg>',
      );
      const source = `function App() {
        const [count, setCount] = React.useState(0);
        return <main>
          <img id="image" src='assets/render.svg' />
          <div id="background" style={{backgroundImage:"url(assets/render.svg)"}}>Background</div>
          <button onClick={() => setCount(count + 1)}>{count}</button>
        </main>;
      }`;
      const dest = join(tempDir, 'portable-browser.html');
      await exportHtml(source, dest, { assetBasePath: tempDir, assetRootPath: tempDir });
      const browser = await puppeteer.launch({
        executablePath: await findSystemChrome(),
        headless: true,
      });
      try {
        const page = await browser.newPage();
        const errors: string[] = [];
        const external: string[] = [];
        page.on('pageerror', (error) => errors.push(String(error)));
        page.on('request', (request) => {
          if (/^https?:/.test(request.url())) external.push(request.url());
        });
        await page.setOfflineMode(true);
        await page.goto(pathToFileURL(dest).href);
        await page.waitForFunction(() => {
          const image = document.getElementById('image');
          return image instanceof HTMLImageElement && image.naturalWidth === 16;
        });
        await page.click('button');
        expect(await page.$eval('button', (button) => button.textContent)).toBe('1');
        expect(
          await page.$eval('#background', (node) => getComputedStyle(node).backgroundImage),
        ).toContain('data:image/svg+xml');
        expect(errors).toEqual([]);
        expect(external).toEqual([]);
      } finally {
        await browser.close();
      }
    },
    30_000,
  );

  it.runIf(process.env['CODESIGN_EXPORT_BROWSER_TESTS'] === '1')(
    'plays, scrubs scenes, and deterministically seeks exported standalone video HTML offline',
    async () => {
      const { findSystemChrome } = await import('./chrome-discovery');
      const { default: puppeteer } = await import('puppeteer-core');
      const scaffoldPath = join(
        __dirname,
        '../../../apps/desktop/resources/templates/scaffolds/video/product-launch-16-9.jsx',
      );
      const videoSource = readFileSync(scaffoldPath, 'utf8');
      const dest = join(tempDir, 'standalone-video-scaffold.html');
      await exportHtml(videoSource, dest, { assetBasePath: tempDir, assetRootPath: tempDir });

      const browser = await puppeteer.launch({
        executablePath: await findSystemChrome(),
        headless: true,
      });
      try {
        const page = await browser.newPage();
        await page.setViewport({ width: 1280, height: 800 });
        const errors: string[] = [];
        const external: string[] = [];
        page.on('pageerror', (error) => errors.push(String(error)));
        page.on('request', (request) => {
          if (/^https?:/.test(request.url())) external.push(request.url());
        });
        await page.setOfflineMode(true);
        await page.goto(`${pathToFileURL(dest).href}?autoplay=0`);

        await page.waitForFunction(() => {
          return (
            Boolean(document.getElementById('codesign-video-stage')) &&
            document.querySelectorAll('.cdv-scene-btn').length === 3
          );
        });

        expect(await page.$eval('body', (b) => b.textContent ?? '')).toContain(
          'Ship interactive prototypes and launch videos from one workspace',
        );

        // Click Scene 2 button ("02 System Metrics") in the standalone HUD
        await page.click('.cdv-scene-btn:nth-child(2)');
        const frameAfterClick = await page.evaluate(() => {
          const w = window as unknown as {
            __codesign_video__: { getState: () => { frame: number } };
          };
          return w.__codesign_video__.getState().frame;
        });
        expect(frameAfterClick).toBe(120);
        expect(await page.$eval('#root', (r) => r.textContent ?? '')).toContain(
          'Every frame renders from pure state',
        );

        // Deterministically seekAndFlush to Scene 3 (frame 270)
        await page.evaluate(async () => {
          const w = window as unknown as {
            __codesign_video__: { seekAndFlush: (f: number) => Promise<number> };
          };
          await w.__codesign_video__.seekAndFlush(270);
        });
        expect(await page.$eval('#root', (r) => r.textContent ?? '')).toContain(
          'Design once. Preview and play anywhere.',
        );
        expect(errors).toEqual([]);
        expect(external).toEqual([]);
      } finally {
        await browser.close();
      }
    },
    30_000,
  );

  it.runIf(process.env['CODESIGN_EXPORT_BROWSER_TESTS'] === '1')(
    'exports embedded <MotionStage> pages offline without hijacking page layout or tripping live-tweak compatibility',
    async () => {
      const { findSystemChrome } = await import('./chrome-discovery');
      const { default: puppeteer } = await import('puppeteer-core');

      const embeddedJsx = `
const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{
  "accent": "#2563eb",
  "title": "Dynamic Poster Showcase"
}/*EDITMODE-END*/;

function HeroVisual() {
  const frame = useFrame();
  const { durationInFrames } = useVideoConfig();
  return (
    <div id="hero-readout" style={{ padding: 24, color: TWEAK_DEFAULTS.accent }}>
      Hero F{frame}/{durationInFrames}
    </div>
  );
}

function PulseCard() {
  const frame = useFrame();
  return <div id="pulse-readout">Pulse F{frame}</div>;
}

function App() {
  return (
    <main style={{ minHeight: '1400px', padding: 40, background: '#f8fafc', color: '#0f172a' }}>
      <h1>{TWEAK_DEFAULTS.title}</h1>
      <MotionStage id="hero-demo" name="Hero Demo" fps={30} durationInFrames={180} posterFrame={90} style={{ height: 240 }}>
        <HeroVisual />
      </MotionStage>
      <MotionStage id="pulse-card" name="Pulse Card" fps={30} durationInFrames={120} posterFrame={45} style={{ height: 160 }}>
        <PulseCard />
      </MotionStage>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
`;
      const dest = join(tempDir, 'embedded-motion-poster.html');
      await exportHtml(embeddedJsx, dest, { sourcePath: 'App.jsx' });

      const browser = await puppeteer.launch({
        executablePath: await findSystemChrome(),
        headless: true,
      });
      try {
        const page = await browser.newPage();
        await page.setViewport({ width: 1280, height: 800 });
        const errors: string[] = [];
        const external: string[] = [];
        page.on('pageerror', (error) => errors.push(String(error)));
        page.on('request', (request) => {
          if (/^https?:/.test(request.url())) external.push(request.url());
        });
        await page.evaluateOnNewDocument(() => {
          window.addEventListener('message', (ev) => {
            if (ev.data && ev.data.type === 'codesign:tweaks:compatibility') {
              (window as unknown as { __compat?: string[] }).__compat = [
                ...((window as unknown as { __compat?: string[] }).__compat ?? []),
                String(ev.data.message),
              ];
            }
          });
        });
        await page.setOfflineMode(true);
        await page.goto(`${pathToFileURL(dest).href}?autoplay=0`);

        await page.waitForFunction(() => {
          return (
            Boolean(document.getElementById('hero-readout')) &&
            Boolean(document.getElementById('pulse-readout'))
          );
        });

        // Native page layout preserved: no fullscreen cinema stage hijack
        const layoutState = await page.evaluate(() => ({
          hasFullStage: Boolean(document.getElementById('codesign-video-stage')),
          bodyOverflow: getComputedStyle(document.body).overflow,
          rootTransform: document.getElementById('root')?.style.transform ?? '',
          embeddedToggleCount: document.querySelectorAll('[data-codesign-standalone-ui]').length,
          stageIds: Array.from(document.querySelectorAll('[data-codesign-motion-stage]')).map(
            (el) => el.getAttribute('data-codesign-motion-stage'),
          ),
        }));
        expect(layoutState.hasFullStage).toBe(false);
        expect(layoutState.bodyOverflow).not.toBe('hidden');
        expect(layoutState.rootTransform).toBe('');
        expect(layoutState.embeddedToggleCount).toBe(2);
        expect(layoutState.stageIds).toEqual(['hero-demo', 'pulse-card']);

        // Seeking one stage updates only that stage
        await page.evaluate(async () => {
          const w = window as unknown as {
            __codesign_video__: {
              seekAndFlush: (f: number, stageId?: string) => Promise<number>;
            };
          };
          await w.__codesign_video__.seekAndFlush(60, 'hero-demo');
        });
        expect(await page.$eval('#hero-readout', (el) => el.textContent)).toContain('Hero F60/180');
        expect(await page.$eval('#pulse-readout', (el) => el.textContent)).toContain('Pulse F0');

        // seekAllToPosterFrames snaps each embedded stage to its own posterFrame
        const snapped = await page.evaluate(async () => {
          const w = window as unknown as {
            __codesign_video__: {
              seekAllToPosterFrames: () => Promise<Record<string, number>>;
            };
          };
          return await w.__codesign_video__.seekAllToPosterFrames();
        });
        expect(snapped).toEqual({ 'hero-demo': 90, 'pulse-card': 45 });
        expect(await page.$eval('#hero-readout', (el) => el.textContent)).toContain('Hero F90/180');
        expect(await page.$eval('#pulse-readout', (el) => el.textContent)).toContain('Pulse F45');

        const compatWarnings = await page.evaluate(
          () => (window as unknown as { __compat?: string[] }).__compat ?? [],
        );
        expect(errors).toEqual([]);
        expect(external).toEqual([]);
        expect(compatWarnings).toEqual([]);
      } finally {
        await browser.close();
      }
    },
    30_000,
  );
});
