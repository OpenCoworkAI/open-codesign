import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignSystemLibrary } from './design-system-library';

const VALID = `---
version: alpha
name: Studio
colors:
  background: "#ffffff"
  text: "#161616"
  accent: "#0055aa"
typography:
  body:
    fontFamily: system-ui
    fontSize: 16px
rounded:
  control: 8px
spacing:
  unit: 8px
---
## Overview
A compact studio interface.
`;

describe('design system library', () => {
  let dir: string;
  let library: DesignSystemLibrary;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'codesign-systems-'));
    const builtinRoot = path.join(dir, 'brands');
    for (const slug of ['ibm', 'vercel', 'stripe']) {
      await mkdir(path.join(builtinRoot, slug), { recursive: true });
      await writeFile(path.join(builtinRoot, slug, 'DESIGN.md'), VALID);
    }
    library = new DesignSystemLibrary({ root: path.join(dir, 'library'), builtinRoot });
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('loads three read-only builtins lazily with runnable component previews', async () => {
    const systems = await library.list();
    expect(systems.filter((s) => s.builtin).map((s) => s.id)).toEqual([
      'builtin:ibm',
      'builtin:vercel',
      'builtin:stripe',
    ]);
    const detail = await library.get('builtin:ibm');
    expect(detail.previewSource).toContain('ReactDOM.createRoot');
    expect(detail.previewSource).toContain('data-design-system');
    await expect(library.update('builtin:ibm', { name: 'Changed' })).rejects.toThrow();
    await expect(library.remove('builtin:ibm')).rejects.toThrow();
  });

  it('creates a resumable draft and preserves state across restarts', async () => {
    const created = await library.create({ name: 'My studio', description: 'Calm UI' });
    expect(created.system.status).toBe('draft');
    expect(created.designMd).toContain('My studio');
    await library.update(created.system.id, { sessionDesignId: 'session-one' });
    const restarted = new DesignSystemLibrary({
      root: path.join(dir, 'library'),
      builtinRoot: path.join(dir, 'brands'),
    });
    expect((await restarted.get(created.system.id)).system.sessionDesignId).toBe('session-one');
  });

  it('forks independently, retaining provenance but not session history', async () => {
    const fork = await library.fork('builtin:stripe', 'My stripe');
    expect(fork.system.builtin).toBe(false);
    expect(fork.system.source.systemId).toBe('builtin:stripe');
    expect(fork.system.sessionDesignId).toBeNull();
    await writeFile(
      path.join(fork.system.workspacePath, 'DESIGN.md'),
      VALID.replace('#0055aa', '#ff0000'),
    );
    expect((await library.get('builtin:stripe')).designMd).toContain('#0055aa');
  });

  it('imports invalid markdown as a repairable draft without modifying the source', async () => {
    const source = path.join(dir, 'source');
    await mkdir(source);
    await writeFile(path.join(source, 'DESIGN.md'), '# incomplete');
    const imported = await library.importFile(path.join(source, 'DESIGN.md'), 'Imported');
    expect(imported.system.status).toBe('draft');
    expect(imported.system.issues.length).toBeGreaterThan(0);
    expect(await readFile(path.join(source, 'DESIGN.md'), 'utf8')).toBe('# incomplete');
  });

  it('copies referenced assets but never sample source or session metadata into a design', async () => {
    const source = path.join(dir, 'source');
    await mkdir(path.join(source, 'assets'), { recursive: true });
    await writeFile(path.join(source, 'assets', 'logo.svg'), '<svg/>');
    await writeFile(path.join(source, 'DESIGN.md'), `${VALID}\n![Logo](assets/logo.svg)`);
    const imported = await library.importFile(path.join(source, 'DESIGN.md'), 'Assets');
    await library.recordValidation(
      imported.system.id,
      imported.fingerprint,
      [],
      'data:image/png;base64,eA==',
    );
    const destination = path.join(dir, 'design');
    await mkdir(destination);
    await library.apply(imported.system.id, destination);
    expect(await readFile(path.join(destination, 'assets', 'logo.svg'), 'utf8')).toBe('<svg/>');
    await expect(readFile(path.join(destination, 'App.jsx'))).rejects.toThrow();
    await library.remove(imported.system.id);
    expect(await readFile(path.join(destination, 'DESIGN.md'), 'utf8')).toContain(
      'assets/logo.svg',
    );
  });

  it('never overwrites existing destination files and leaves no partial copies on conflicts', async () => {
    const personal = await library.fork('builtin:vercel', 'Local');
    await library.recordValidation(personal.system.id, personal.fingerprint, []);
    const destination = path.join(dir, 'design');
    await mkdir(destination);
    await writeFile(path.join(destination, 'DESIGN.md'), 'Keep me');
    await expect(library.apply(personal.system.id, destination)).rejects.toThrow();
    expect(await readFile(path.join(destination, 'DESIGN.md'), 'utf8')).toBe('Keep me');
  });

  it('invalidates readiness when the specification or preview changes', async () => {
    const personal = await library.fork('builtin:ibm', 'Local');
    await library.recordValidation(personal.system.id, personal.fingerprint, []);
    expect((await library.get(personal.system.id)).system.status).toBe('ready');
    await writeFile(path.join(personal.system.workspacePath, 'App.jsx'), 'broken');
    expect((await library.get(personal.system.id)).system.status).toBe('draft');
    await expect(library.apply(personal.system.id, path.join(dir, 'target'))).rejects.toThrow();
    await expect(
      library.recordValidation(personal.system.id, personal.fingerprint, []),
    ).rejects.toThrow();
  });

  it('keeps failed validation unavailable and never copies unrelated workspace files', async () => {
    const personal = await library.fork('builtin:ibm', 'Local');
    await library.recordValidation(personal.system.id, personal.fingerprint, ['Runtime failed']);
    expect((await library.get(personal.system.id)).system.status).toBe('draft');
    const destination = path.join(dir, 'design');
    await mkdir(destination);
    await expect(library.apply(personal.system.id, destination)).rejects.toThrow();
    await library.recordValidation(personal.system.id, personal.fingerprint, []);
    await writeFile(path.join(personal.system.workspacePath, 'MEMORY.md'), 'private');
    await library.apply(personal.system.id, destination);
    await expect(readFile(path.join(destination, 'MEMORY.md'))).rejects.toThrow();
  });

  it('rejects managed directory junctions without touching external files', async () => {
    const personal = await library.create({ name: 'Local' });
    const outside = path.join(dir, 'outside');
    await mkdir(outside);
    await writeFile(path.join(outside, 'system.json'), '{}');
    await rm(personal.system.workspacePath, { recursive: true });
    await symlink(outside, personal.system.workspacePath, 'junction');
    await expect(library.get(personal.system.id)).rejects.toThrow();
    await expect(library.remove(personal.system.id)).rejects.toThrow();
    expect(await readFile(path.join(outside, 'system.json'), 'utf8')).toBe('{}');
  });

  it('rejects traversal ids and external asset references', async () => {
    await expect(library.get('../escape')).rejects.toThrow();
    const source = path.join(dir, 'source');
    await mkdir(source);
    await writeFile(path.join(dir, 'secret.svg'), '<svg/>');
    await writeFile(path.join(source, 'DESIGN.md'), `${VALID}\n![Secret](../secret.svg)`);
    await expect(library.importFile(path.join(source, 'DESIGN.md'), 'Unsafe')).rejects.toThrow();
  });

  it('handles literal percent signs in external, data, blob, anchor, and local asset references without throwing URIError', async () => {
    const source = path.join(dir, 'source-percent');
    await mkdir(path.join(source, 'assets'), { recursive: true });
    await writeFile(path.join(source, 'assets', '50%off.svg'), '<svg data-promo="50%"/>');
    await writeFile(path.join(source, 'assets', 'logo.svg'), '<svg data-logo="1"/>');
    await writeFile(
      path.join(source, 'DESIGN.md'),
      [
        VALID,
        '[Offer](https://example.org/50%off)',
        '[Plain HTTP](http://example.org/100%deal)',
        "<img src=\"data:image/svg+xml,<svg width='100%' height='100%'/>\" />",
        '<img src="blob:https://example.org/50%off" />',
        '[Jump](#section-50%)',
        '[Promo note](docs/50%off-guide)',
        '![Badge](assets/50%off.svg)',
        '![Logo](assets/logo.svg?scale=100%#top)',
      ].join('\n'),
    );

    const imported = await library.importFile(path.join(source, 'DESIGN.md'), 'Percent Safe');
    expect(imported.system.issues).toEqual([]);
    expect(
      await readFile(path.join(imported.system.workspacePath, 'assets', '50%off.svg'), 'utf8'),
    ).toBe('<svg data-promo="50%"/>');
    expect(
      await readFile(path.join(imported.system.workspacePath, 'assets', 'logo.svg'), 'utf8'),
    ).toBe('<svg data-logo="1"/>');

    const forked = await library.fork(imported.system.id, 'Percent Fork');
    expect(
      await readFile(path.join(forked.system.workspacePath, 'assets', '50%off.svg'), 'utf8'),
    ).toBe('<svg data-promo="50%"/>');

    await library.recordValidation(imported.system.id, imported.fingerprint, []);
    const destination = path.join(dir, 'design-percent');
    await mkdir(destination);
    await library.apply(imported.system.id, destination);
    expect(await readFile(path.join(destination, 'assets', '50%off.svg'), 'utf8')).toBe(
      '<svg data-promo="50%"/>',
    );
  });

  it.each([
    '![Encoded traversal](%2e%2e/secret.svg)',
    '![Nested encoded traversal](assets/%2e%2e/secret.svg)',
    '![Mixed malformed percent and traversal](%2e%2e%2f50%off.svg)',
    '![Invalid UTF-8 followed by traversal](%ff%2f%2e%2e%2fsecret.svg)',
    '![Encoded file scheme](file%3A///etc/passwd.svg)',
    '![Encoded https scheme](https%3A//example.org/logo.svg)',
    '![Encoded root path](%2fetc/passwd.svg)',
    '![Encoded null byte](assets/logo%00.svg)',
  ])('still rejects decoded unsafe paths and schemes: %s', async (referenceLine) => {
    const source = path.join(dir, 'source-unsafe-decoded');
    await mkdir(source, { recursive: true });
    await writeFile(path.join(source, 'DESIGN.md'), `${VALID}\n${referenceLine}`);
    await expect(library.importFile(path.join(source, 'DESIGN.md'), 'Unsafe')).rejects.toThrow(
      /External local asset path|Unsafe resource path/,
    );
  });

  it('keeps a system with missing resources visible and repairable', async () => {
    const created = await library.create({ name: 'Interrupted' });
    await writeFile(
      path.join(created.system.workspacePath, 'DESIGN.md'),
      `${VALID}\n![Logo](assets/missing.svg)`,
    );
    const broken = await library.get(created.system.id);
    expect(broken.system.status).toBe('draft');
    expect(broken.system.issues.join(' ')).toContain('missing.svg');
    expect((await library.list()).some((s) => s.id === created.system.id)).toBe(true);
    await library.remove(created.system.id);
    expect((await library.list()).some((s) => s.id === created.system.id)).toBe(false);
  });

  it('forks local sample resources without copying them into unrelated new designs', async () => {
    const created = await library.create({ name: 'Sample assets' });
    await mkdir(path.join(created.system.workspacePath, 'assets'));
    await writeFile(path.join(created.system.workspacePath, 'assets', 'sample.svg'), '<svg/>');
    await writeFile(
      path.join(created.system.workspacePath, 'App.jsx'),
      `${created.previewSource}\n// sample: <img src="assets/sample.svg"/>`,
    );
    const forked = await library.fork(created.system.id);
    expect(
      await readFile(path.join(forked.system.workspacePath, 'assets', 'sample.svg'), 'utf8'),
    ).toBe('<svg/>');
    await library.recordValidation(forked.system.id, forked.fingerprint, []);
    const destination = path.join(dir, 'design');
    await mkdir(destination);
    await library.apply(forked.system.id, destination);
    await expect(readFile(path.join(destination, 'assets', 'sample.svg'))).rejects.toThrow();
  });

  it('rejects symlinked resource directories and reports missing resources', async () => {
    const source = path.join(dir, 'source');
    const outside = path.join(dir, 'outside');
    await mkdir(source);
    await mkdir(outside);
    await writeFile(path.join(outside, 'logo.svg'), '<svg/>');
    await symlink(outside, path.join(source, 'assets'), 'junction');
    await writeFile(path.join(source, 'DESIGN.md'), `${VALID}\n![Logo](assets/logo.svg)`);
    await expect(library.importFile(path.join(source, 'DESIGN.md'), 'Linked')).rejects.toThrow();
    await writeFile(path.join(source, 'DESIGN.md'), `${VALID}\n![Logo](missing.svg)`);
    await expect(library.importFile(path.join(source, 'DESIGN.md'), 'Missing')).rejects.toThrow();
  });

  it('loads all 25 bundled manifest brands as ready read-only systems with metadata', async () => {
    const bundledRoot = path.resolve('resources/templates/brand-refs');
    const manifest = JSON.parse(
      await readFile(path.join(bundledRoot, 'manifest.json'), 'utf8'),
    ) as {
      brands: Array<{ slug: string; name: string; category: string }>;
    };
    const bundledLibrary = new DesignSystemLibrary({
      root: path.join(dir, 'bundled-library'),
      builtinRoot: bundledRoot,
    });
    const builtins = (await bundledLibrary.list()).filter((s) => s.builtin);
    expect(builtins).toHaveLength(25);
    expect(builtins.map((s) => s.id)).toEqual(manifest.brands.map((b) => `builtin:${b.slug}`));
    for (const system of builtins) {
      expect(system.status, system.id).toBe('ready');
      expect(system.issues, system.id).toEqual([]);
      expect(system.category, system.id).toBeTruthy();
      expect(system.source.url, system.id).toMatch(/^https:\/\//);
      expect(system.source.license, system.id).toContain('MIT');
    }
    const linear = await bundledLibrary.get('builtin:linear');
    expect(linear.system.name).toBe('Linear');
    expect(linear.system.category).toBe('Productivity');
    expect(linear.previewSource).toContain('ReactDOM.createRoot');
  });

  it('ignores unsafe manifest entries while loading valid manifest brands', async () => {
    const manifestRoot = path.join(dir, 'manifest-brands');
    await mkdir(path.join(manifestRoot, 'acme'), { recursive: true });
    await writeFile(path.join(manifestRoot, 'acme', 'DESIGN.md'), VALID);
    await writeFile(
      path.join(manifestRoot, 'manifest.json'),
      JSON.stringify({
        schemaVersion: 1,
        brands: [
          { slug: 'acme', name: 'Acme', category: 'SaaS', path: 'acme/DESIGN.md' },
          { slug: '../escape', name: 'Escape', category: 'Bad', path: '../escape/DESIGN.md' },
          { slug: 'sneaky', name: 'Sneaky', category: 'Bad', path: '../outside/DESIGN.md' },
        ],
      }),
    );
    const customLibrary = new DesignSystemLibrary({
      root: path.join(dir, 'manifest-library'),
      builtinRoot: manifestRoot,
    });
    const systems = await customLibrary.list();
    expect(systems.map((s) => s.id)).toEqual(['builtin:acme']);
    expect(systems[0]?.name).toBe('Acme');
    expect(systems[0]?.category).toBe('SaaS');
    await expect(customLibrary.get('builtin:sneaky')).rejects.toThrow();
  });

  it('prefers colocated built-in App.jsx with custom sampleMode and falls back on ENOENT', async () => {
    const customApp = `function App() { return <div data-design-system-canvas>Custom IBM</div>; }
ReactDOM.createRoot(document.getElementById('root')).render(<App />);`;
    await writeFile(path.join(dir, 'brands', 'ibm', 'App.jsx'), customApp);

    const listed = await library.list();
    expect(listed.find((s) => s.id === 'builtin:ibm')?.sampleMode).toBe('custom');
    expect(listed.find((s) => s.id === 'builtin:vercel')?.sampleMode).toBe('generated');

    const ibmDetail = await library.get('builtin:ibm');
    expect(ibmDetail.previewSource).toBe(customApp);
    expect(ibmDetail.system.sampleMode).toBe('custom');

    const forked = await library.fork('builtin:ibm', 'My IBM');
    expect(forked.previewSource).toBe(customApp);
    expect(forked.system.sampleMode).toBe('custom');

    const destination = path.join(dir, 'apply-target');
    await mkdir(destination);
    await library.apply('builtin:ibm', destination);
    expect(await readFile(path.join(destination, 'DESIGN.md'), 'utf8')).toContain('Studio');
    await expect(readFile(path.join(destination, 'App.jsx'))).rejects.toThrow();
  });

  it('requires validationVersion === 2, persists non-blocking warnings, and preserves fresh fileIssues', async () => {
    const personal = await library.create({ name: 'Versioned' });
    // Simulate a legacy v1 validation cache lacking validationVersion.
    const metaPath = path.join(personal.system.workspacePath, 'system.json');
    const legacyMeta = JSON.parse(await readFile(metaPath, 'utf8')) as Record<string, unknown>;
    legacyMeta['validation'] = {
      fingerprint: personal.fingerprint,
      issues: [],
      thumbnail: 'data:image/png;base64,old',
    };
    await writeFile(metaPath, JSON.stringify(legacyMeta, null, 2));

    const fromLegacy = await library.get(personal.system.id);
    expect(fromLegacy.system.status).toBe('draft');
    expect(fromLegacy.system.thumbnail).toBeNull();

    const validated = await library.recordValidation(
      personal.system.id,
      personal.fingerprint,
      [],
      'data:image/png;base64,v2',
      ['Console warning: deprecated prop'],
    );
    expect(validated.status).toBe('ready');
    expect(validated.thumbnail).toBe('data:image/png;base64,v2');
    expect(validated.warnings).toEqual(['Console warning: deprecated prop']);

    const reloaded = await library.get(personal.system.id);
    expect(reloaded.system.status).toBe('ready');
    expect(reloaded.system.warnings).toEqual(['Console warning: deprecated prop']);
  });

  it('resets custom sample boards back to generated mode with fingerprint verification', async () => {
    const personal = await library.create({ name: 'Resettable' });
    expect(personal.system.sampleMode).toBe('generated');

    const customJsx =
      'function App() { return <main data-design-system-canvas>Handwritten</main>; }';
    await writeFile(path.join(personal.system.workspacePath, 'App.jsx'), customJsx);
    const customized = await library.get(personal.system.id);
    expect(customized.system.sampleMode).toBe('custom');
    await library.recordValidation(
      customized.system.id,
      customized.fingerprint,
      [],
      'data:image/png;base64,eA==',
    );

    await expect(library.resetSample('builtin:ibm', 'any')).rejects.toThrow();
    await expect(library.resetSample(personal.system.id, 'wrong-fingerprint')).rejects.toThrow();

    const reset = await library.resetSample(personal.system.id, customized.fingerprint);
    expect(reset.system.sampleMode).toBe('generated');
    expect(reset.system.status).toBe('draft');
    expect(reset.system.thumbnail).toBeNull();
    expect(reset.previewSource).toContain('DESIGN-SYSTEM-DATA-BEGIN');
  });

  it('imports tokens from a codebase directory with completeness warnings and bounded summary', async () => {
    const codebase = path.join(dir, 'sample-app');
    await mkdir(path.join(codebase, 'src'), { recursive: true });
    await writeFile(
      path.join(codebase, 'src', 'theme.scss'),
      `// Brand tokens\n:root {\n  --primary: 222.2 47.4% 11.2%;\n  --radius-md: 8px;\n  --space-sm: 4px;\n}\n`,
    );

    const result = await library.importDirectory(codebase);
    expect(result.status).toBe('imported');
    if (result.status !== 'imported') return;
    expect(result.summary.sourceKind).toBe('codebase');
    expect(result.summary.visitedFiles).toBe(1);
    expect(result.summary.matchedFiles).toBe(1);
    expect(result.summary.extractedCounts.colors).toBeGreaterThanOrEqual(1);
    expect(result.summary.extractedCounts.typography).toBe(0);
    expect(result.summary.completenessWarnings.join(' ')).toContain('typography');
    expect(result.detail.system.source.name).toBe('Codebase: sample-app');
    expect(result.detail.system.source.name).not.toContain(codebase);
    expect(result.detail.system.importSummary).toEqual(result.summary);
    expect(result.detail.designMd).toContain('primary:');
    expect(result.detail.designMd).not.toContain('typography:');

    // Body-only mapped values (font-size / shadow only) still import cleanly.
    const bodyOnly = path.join(dir, 'body-only-app');
    await mkdir(bodyOnly, { recursive: true });
    await writeFile(
      path.join(bodyOnly, 'tokens.css'),
      `:root {\n  --font-size-lg: 20px;\n  --shadow-card: 0 2px 8px rgba(0, 0, 0, 0.1);\n}\n`,
    );
    const bodyOnlyResult = await library.importDirectory(bodyOnly);
    expect(bodyOnlyResult.status).toBe('imported');
    if (bodyOnlyResult.status === 'imported') {
      expect(bodyOnlyResult.summary.extractedCounts.bodySections).toBeGreaterThanOrEqual(1);
      expect(bodyOnlyResult.summary.completenessWarnings).toHaveLength(2);
    }
  });

  it('returns empty without creating a library directory when no tokens are found', async () => {
    const emptyCodebase = path.join(dir, 'empty-app');
    await mkdir(emptyCodebase, { recursive: true });
    await writeFile(path.join(emptyCodebase, 'README.md'), '# No tokens here\n');

    const before = await library.list();
    const result = await library.importDirectory(emptyCodebase);
    expect(result.status).toBe('empty');
    if (result.status !== 'empty') return;
    expect(result.directoryName).toBe('empty-app');
    expect(result.summary.visitedFiles).toBe(1);
    expect(result.summary.matchedFiles).toBe(0);
    expect(await library.list()).toHaveLength(before.length);
  });
});
