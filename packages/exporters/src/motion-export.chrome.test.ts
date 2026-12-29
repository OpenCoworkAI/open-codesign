import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildStandaloneDocument } from '@open-codesign/runtime';
import puppeteer from 'puppeteer-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findSystemChrome } from './chrome-discovery';
import { settleMotionPosterFrames } from './motion-settle';
import { exportPdf } from './pdf';
import { exportPng } from './png';
import { exportPptx } from './pptx';

let tempDir = '';

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'codesign-motion-export-chrome-'));
});

afterAll(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

const EMBEDDED_POSTER_JSX = `
function PosterStage() {
  const frame = useFrame();
  const settled = frame >= 60;
  return (
    <div
      id="poster-stage-body"
      style={{
        width: '100%',
        height: '100%',
        backgroundColor: settled ? '#d94e2a' : '#000000',
        color: '#ffffff',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: 32,
        fontWeight: 700,
      }}
    >
      {settled ? 'POSTER_FRAME_60_VISIBLE' : 'FRAME_ZERO_BLANK'}
    </div>
  );
}

function App() {
  return (
    <main style={{ width: 768, height: 600, background: '#f6f3ec', padding: 24, boxSizing: 'border-box' }}>
      <h1>Autumn Exhibition</h1>
      <MotionStage id="hero-visual" name="Hero Visual" width={720} height={420} fps={30} durationInFrames={120} posterFrame={60} loop>
        <PosterStage />
      </MotionStage>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
`;

describe.runIf(process.env['CODESIGN_EXPORT_BROWSER_TESTS'] === '1')(
  'Motion poster-frame settling across PNG, PDF, PPTX, and re-exported standalone HTML',
  () => {
    it('settles embedded <MotionStage> to posterFrame=60 and hides standalone controls without blanking artwork', async () => {
      const standaloneHtml = buildStandaloneDocument(EMBEDDED_POSTER_JSX, {
        path: 'App.jsx',
        videoPlayer: true,
      });
      const browser = await puppeteer.launch({
        executablePath: await findSystemChrome(),
        headless: true,
        args: ['--disable-dev-shm-usage', '--disable-gpu'],
      });
      try {
        const page = await browser.newPage();
        await page.setViewport({ width: 960, height: 720 });
        await page.setContent(standaloneHtml, { waitUntil: 'load' });
        const settled = await settleMotionPosterFrames(page);
        expect(settled).toHaveLength(1);
        expect(settled[0]).toMatchObject({
          stageId: 'hero-visual',
          mode: 'embedded',
          posterFrame: 60,
        });
        const inspection = await page.evaluate(() => {
          const stageBody = document.getElementById('poster-stage-body');
          const control = document.querySelector('[data-codesign-standalone-control="true"]');
          const rect = stageBody?.getBoundingClientRect();
          return {
            text: stageBody?.textContent ?? '',
            width: rect?.width ?? 0,
            height: rect?.height ?? 0,
            controlDisplay: control ? getComputedStyle(control).display : 'missing',
          };
        });
        expect(inspection.text).toBe('POSTER_FRAME_60_VISIBLE');
        expect(inspection.width).toBeGreaterThan(200);
        expect(inspection.height).toBeGreaterThan(200);
        expect(inspection.controlDisplay).toBe('none');
      } finally {
        await browser.close();
      }
    }, 30_000);

    it('exports settled PNG, PDF, and native PPTX for embedded MotionStage poster JSX', async () => {
      const pngPath = join(tempDir, 'poster.png');
      const pdfPath = join(tempDir, 'poster.pdf');
      const pptxPath = join(tempDir, 'poster.pptx');

      const pngRes = await exportPng(EMBEDDED_POSTER_JSX, pngPath, { sourcePath: 'App.jsx' });
      expect(pngRes.bytes).toBeGreaterThan(5_000);
      expect(readFileSync(pngPath).subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));

      const pdfRes = await exportPdf(EMBEDDED_POSTER_JSX, pdfPath, { sourcePath: 'App.jsx' });
      expect(pdfRes.bytes).toBeGreaterThan(5_000);
      expect(readFileSync(pdfPath).subarray(0, 4).toString('ascii')).toBe('%PDF');

      const pptxRes = await exportPptx(EMBEDDED_POSTER_JSX, pptxPath, {
        sourcePath: 'App.jsx',
        renderMode: 'native',
      });
      expect(pptxRes.bytes).toBeGreaterThan(5_000);
      expect(readFileSync(pptxPath).subarray(0, 2).toString('ascii')).toBe('PK');
    }, 45_000);
  },
);
