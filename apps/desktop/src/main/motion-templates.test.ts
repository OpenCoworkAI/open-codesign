import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DESIGN_SKILL_FILES, loadDesignSkills } from '@open-codesign/core';
import { buildPreviewDocument, needsVideoRuntime } from '@open-codesign/runtime';
import { inspectEditmodeSpan } from '@open-codesign/shared';
import { describe, expect, it } from 'vitest';

const templatesDir = fileURLToPath(new URL('../../resources/templates', import.meta.url));

describe('Phase 3 motion templates, skill, and design-skills invariants', () => {
  it('ships a concise English motion-design skill within the context budget', async () => {
    const skillPath = path.join(templatesDir, 'skills', 'motion-design.md');
    const raw = await readFile(skillPath, 'utf8');
    const bytes = Buffer.byteLength(raw, 'utf8');
    const lines = raw.split(/\r?\n/).length;

    expect(bytes).toBeLessThanOrEqual(4_500);
    expect(lines).toBeLessThanOrEqual(90);
    expect(raw).toContain('name: motion-design');
    expect(raw).toContain('L0 Static');
    expect(raw).toContain('L2 Localized `<MotionStage>`');
    expect(raw).toContain('posterFrame');
    expect(raw).toContain('child component rendered beneath `<MotionStage>`');
  });

  it('ships valid, offline, self-contained motion scaffolds with valid EDITMODE defaults', async () => {
    const manifestRaw = await readFile(
      path.join(templatesDir, 'scaffolds', 'manifest.json'),
      'utf8',
    );
    const manifest = JSON.parse(manifestRaw) as {
      scaffolds: Record<
        string,
        { description: string; path: string; category: string; license: string; source: string }
      >;
    };

    for (const id of ['motion-poster-3-4', 'motion-hero-page']) {
      const entry = manifest.scaffolds[id];
      expect(entry, `manifest entry ${id}`).toBeDefined();
      expect(entry?.license).toBe('MIT-internal');
      expect(entry?.source.length).toBeGreaterThan(0);

      const src = await readFile(path.join(templatesDir, 'scaffolds', entry?.path ?? ''), 'utf8');
      expect(needsVideoRuntime(src)).toBe(true);
      expect(src).toContain('<MotionStage');
      expect(src).toContain('posterFrame=');
      // Must not call useFrame inside App() directly (prevents accidental root stage activation).
      const appBody = src.slice(src.indexOf('function App('));
      expect(appBody).not.toMatch(/\buseFrame\s*\(/);
      // Zero external network URLs or useMemo/useCallback
      expect(src).not.toMatch(/https?:\/\//i);
      expect(src).not.toMatch(/\buseMemo\b|\buseCallback\b|\bReact\.memo\b/);

      const editmode = inspectEditmodeSpan(src);
      expect(editmode?.valid).toBe(true);
      expect(Object.keys(editmode?.tokens ?? {}).length).toBeGreaterThanOrEqual(5);

      const doc = buildPreviewDocument(src, { path: 'App.jsx' });
      expect(doc).toContain('CODESIGN_VIDEO_RUNTIME');
    }
  });

  it('loads motion-primitives.jsx through DESIGN_SKILL_FILES cleanly', async () => {
    expect(DESIGN_SKILL_FILES).toContain('motion-primitives.jsx');
    const loaded = await loadDesignSkills(path.join(templatesDir, 'design-skills'));
    const motionEntry = loaded.find(([name]) => name === 'motion-primitives.jsx');
    expect(motionEntry).toBeDefined();
    expect(motionEntry?.[1]).toContain('// when_to_use:');
    expect(motionEntry?.[1]).toContain('function KineticHeadline');
    expect(motionEntry?.[1]).not.toMatch(/\buseMemo\b|\buseCallback\b|\bReact\.memo\b/);
  });
});
