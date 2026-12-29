import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { exportPdf } from './pdf';
import { exportPptx } from './pptx';
import { renderNativeSlides } from './pptx-native';

const RUN_CHROME_TESTS = process.env['CODESIGN_EXPORT_BROWSER_TESTS'] === '1';
const SLIDE_16_9_PATH = resolve(
  import.meta.dirname,
  '../../../apps/desktop/resources/templates/scaffolds/decks/slide-16-9.html',
);

describe.runIf(RUN_CHROME_TESTS)('16:9 single-active slide deck exports (real Chrome)', () => {
  let tempDir = '';
  let deckHtml = '';

  beforeAll(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'codesign-slide-deck-export-'));
    deckHtml = readFileSync(SLIDE_16_9_PATH, 'utf8');
  });

  afterAll(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('exports both slides to PDF as two separate landscape pages', async () => {
    const dest = join(tempDir, 'deck-16-9.pdf');
    await exportPdf(deckHtml, dest, { sourcePath: 'index.html', injectTailwind: false });

    const pdfText = readFileSync(dest).toString('latin1');
    const pageMatches = pdfText.match(/\/Type\s*\/Page\b/g) ?? [];
    expect(pageMatches.length).toBe(2);
  }, 60_000);

  it('exports both slides to image-mode PPTX', async () => {
    const dest = join(tempDir, 'deck-16-9-image.pptx');
    await exportPptx(deckHtml, dest, {
      sourcePath: 'index.html',
      renderMode: 'image',
      injectTailwind: false,
    });

    const { Unzip } = await import('zip-lib');
    const extractDir = join(tempDir, 'pptx-image-extracted');
    await new Unzip().extract(dest, extractDir);

    const rels = readFileSync(join(extractDir, 'ppt', 'presentation.xml'), 'utf8');
    const slideIds = rels.match(/<p:sldId\b/g) ?? [];
    expect(slideIds.length).toBe(2);
  }, 60_000);

  it('preserves two-column Grid layout on slide 2 in native PPTX mode', async () => {
    const slides = await renderNativeSlides(deckHtml, {
      sourcePath: 'index.html',
      injectTailwind: false,
    });

    expect(slides).toHaveLength(2);
    const second = slides[1];
    expect(second).toBeDefined();
    if (!second) return;

    // On slide 2 (.content-slide), copy sits in the left column and the chart
    // legend ("New curve") sits in the right column. If display: block had been
    // forced instead of preserving display: grid via data-active="true", the
    // right-column chart would stack below at x ~ left margin instead of x > 40%.
    const allTexts = second.elements
      .filter((el) => el.type === 'text')
      .map((el) => ({
        x: el.x,
        y: el.y,
        text: el.runs
          .map((r) => r.text)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim(),
      }));
    const heading = allTexts.find((el) => el.text === 'Signals');
    const headingLine2 = allTexts.find((el) => el.text === 'crossed.');
    const legend = allTexts.find((el) => /New\s+curve/i.test(el.text));
    expect(heading, JSON.stringify(allTexts)).toBeDefined();
    expect(headingLine2, JSON.stringify(allTexts)).toBeDefined();
    expect(legend, JSON.stringify(allTexts)).toBeDefined();
    if (heading && legend) {
      expect(legend.x).toBeGreaterThan(heading.x + second.width * 0.3);
    }
  }, 60_000);
});
