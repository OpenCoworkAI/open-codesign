import { access, readdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateDesignMd } from '@open-codesign/shared/design-md';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../../..');
const brandRefsRoot = join(repoRoot, 'apps/desktop/resources/templates/brand-refs');
const thumbnailsRoot = join(repoRoot, 'apps/desktop/src/renderer/src/assets/design-systems');

describe('built-in brand DESIGN.md references', () => {
  it('all bundled brand references are Google DESIGN.md compatible', async () => {
    const entries = await readdir(brandRefsRoot, { withFileTypes: true });
    const brandDirs = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    expect(brandDirs.length).toBeGreaterThan(0);

    for (const brand of brandDirs) {
      const raw = await readFile(join(brandRefsRoot, brand, 'DESIGN.md'), 'utf8');
      const errors = validateDesignMd(raw).filter((finding) => finding.severity === 'error');
      expect(errors, `${brand}/DESIGN.md`).toEqual([]);
    }
  });

  it('manifest covers every bundled brand reference with a matching preview thumbnail', async () => {
    const entries = await readdir(brandRefsRoot, { withFileTypes: true });
    const brandDirs = entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    const manifest = JSON.parse(await readFile(join(brandRefsRoot, 'manifest.json'), 'utf8')) as {
      schemaVersion: number;
      brands: Array<{ slug: string; name: string; category: string; path: string }>;
    };
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.brands.map((brand) => brand.slug).sort()).toEqual(brandDirs);

    for (const brand of manifest.brands) {
      await expect(access(join(brandRefsRoot, brand.path))).resolves.toBeUndefined();
      await expect(access(join(thumbnailsRoot, `${brand.slug}.png`))).resolves.toBeUndefined();
    }
  });
});
