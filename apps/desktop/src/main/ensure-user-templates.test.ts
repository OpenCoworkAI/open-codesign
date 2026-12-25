import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ensureUserTemplates, resolveBundledTemplatesDir } from './ensure-user-templates';

describe('ensureUserTemplates', () => {
  let root: string;

  beforeEach(() => {
    root = path.join(tmpdir(), `codesign-seed-${process.pid}-${Date.now()}`);
    mkdirSync(root, { recursive: true });
    root = realpathSync(root);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('seeds templates into userData when destination is missing', async () => {
    const source = path.join(root, 'bundle', 'templates');
    mkdirSync(path.join(source, 'scaffolds'), { recursive: true });
    mkdirSync(path.join(source, 'skills'), { recursive: true });
    writeFileSync(path.join(source, 'scaffolds', 'manifest.json'), '{"schemaVersion":1}');
    writeFileSync(path.join(source, 'skills', 'x.md'), 'body');

    const userData = path.join(root, 'user');
    mkdirSync(userData, { recursive: true });

    const result = await ensureUserTemplates(userData, source);
    expect(result.action).toBe('seeded');
    expect(
      readFileSync(path.join(userData, 'templates', 'scaffolds', 'manifest.json'), 'utf8'),
    ).toContain('schemaVersion');
    expect(readFileSync(path.join(userData, 'templates', 'skills', 'x.md'), 'utf8')).toBe('body');
  });

  it('second invocation preserves user edits and copies newly bundled files', async () => {
    const source = path.join(root, 'bundle', 'templates');
    mkdirSync(path.join(source, 'skills'), { recursive: true });
    writeFileSync(path.join(source, 'a.txt'), 'bundled');
    writeFileSync(path.join(source, 'skills', 'old.md'), 'old bundled');

    const userData = path.join(root, 'user');
    mkdirSync(userData, { recursive: true });

    const first = await ensureUserTemplates(userData, source);
    expect(first.action).toBe('seeded');

    // User edits the seeded copy. A second invocation must leave their edit
    // alone while still adding files introduced by a newer app bundle.
    writeFileSync(path.join(userData, 'templates', 'a.txt'), 'user-edited');
    writeFileSync(path.join(source, 'skills', 'new.md'), 'new bundled');
    const second = await ensureUserTemplates(userData, source);
    expect(second.action).toBe('merged');
    expect(second.copiedFiles).toBe(1);
    expect(readFileSync(path.join(userData, 'templates', 'a.txt'), 'utf8')).toBe('user-edited');
    expect(readFileSync(path.join(userData, 'templates', 'skills', 'old.md'), 'utf8')).toBe(
      'old bundled',
    );
    expect(readFileSync(path.join(userData, 'templates', 'skills', 'new.md'), 'utf8')).toBe(
      'new bundled',
    );
  });

  it('reports skipped when an existing template tree is already complete', async () => {
    const source = path.join(root, 'bundle', 'templates');
    mkdirSync(source, { recursive: true });
    writeFileSync(path.join(source, 'a.txt'), 'bundled');

    const userData = path.join(root, 'user');
    mkdirSync(userData, { recursive: true });

    await expect(ensureUserTemplates(userData, source)).resolves.toMatchObject({
      action: 'seeded',
    });
    await expect(ensureUserTemplates(userData, source)).resolves.toMatchObject({
      action: 'skipped',
      copiedFiles: 0,
      updatedFiles: 0,
    });
  });

  it('repairs stale scaffold manifest metadata without overwriting user edits', async () => {
    const source = path.join(root, 'bundle', 'templates');
    mkdirSync(path.join(source, 'scaffolds'), { recursive: true });
    writeFileSync(
      path.join(source, 'scaffolds', 'manifest.json'),
      JSON.stringify({
        schemaVersion: 1,
        scaffolds: {
          'iphone-frame': {
            description: 'Default iPhone frame.',
            path: '../frames/iphone.jsx',
            category: 'device-frame',
            license: 'MIT-internal',
            source: 'Open CoDesign built-in scaffold',
          },
          'ipad-frame': {
            description: 'iPad frame.',
            path: '../frames/ipad.jsx',
            category: 'device-frame',
            license: 'MIT-internal',
            source: 'Open CoDesign built-in scaffold',
          },
        },
      }),
    );

    const userData = path.join(root, 'user');
    const userScaffolds = path.join(userData, 'templates', 'scaffolds');
    mkdirSync(userScaffolds, { recursive: true });
    writeFileSync(
      path.join(userScaffolds, 'manifest.json'),
      JSON.stringify({
        schemaVersion: 1,
        scaffolds: {
          'iphone-frame': {
            description: 'User edited description.',
            path: '../frames/iphone.jsx',
            category: 'device-frame',
            license: 'MIT-internal',
            source: '',
          },
          'custom-frame': {
            description: 'User scaffold.',
            path: 'custom.jsx',
            license: 'MIT',
            source: 'User',
          },
        },
      }),
    );

    const result = await ensureUserTemplates(userData, source);
    expect(result).toMatchObject({ action: 'merged', copiedFiles: 0, updatedFiles: 1 });

    const repaired = JSON.parse(
      readFileSync(path.join(userScaffolds, 'manifest.json'), 'utf8'),
    ) as {
      scaffolds: Record<string, { description: string; source: string }>;
    };
    expect(repaired.scaffolds['iphone-frame']?.description).toBe('User edited description.');
    expect(repaired.scaffolds['iphone-frame']?.source).toBe('Open CoDesign built-in scaffold');
    expect(repaired.scaffolds['ipad-frame']?.source).toBe('Open CoDesign built-in scaffold');
    expect(repaired.scaffolds['custom-frame']?.source).toBe('User');
  });

  it('repairs legacy EDITMODE blocks in existing user template copies', async () => {
    const source = path.join(root, 'bundle', 'templates');
    mkdirSync(path.join(source, 'frames'), { recursive: true });
    writeFileSync(
      path.join(source, 'frames', 'iphone.jsx'),
      `const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{
  "accentColor": "#0a84ff",
  "scale": 1
}/*EDITMODE-END*/;
export const Frame = true;
`,
    );

    const userData = path.join(root, 'user');
    const userFrameDir = path.join(userData, 'templates', 'frames');
    mkdirSync(userFrameDir, { recursive: true });
    writeFileSync(
      path.join(userFrameDir, 'iphone.jsx'),
      `const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/ {
  accentColor: '#0a84ff',
  scale: 1,
} /*EDITMODE-END*/;
export const Frame = 'user-custom-body';
`,
    );

    const result = await ensureUserTemplates(userData, source);
    expect(result).toMatchObject({ action: 'merged', copiedFiles: 0, updatedFiles: 1 });
    const repaired = readFileSync(path.join(userFrameDir, 'iphone.jsx'), 'utf8');
    expect(repaired).toContain('"accentColor": "#0a84ff"');
    expect(repaired).toContain("export const Frame = 'user-custom-body';");
  });

  it('skips copying and repair-scanning brand-refs/*/App.jsx while keeping DESIGN.md', async () => {
    const source = path.join(root, 'bundle', 'templates');
    mkdirSync(path.join(source, 'brand-refs', 'ibm'), { recursive: true });
    writeFileSync(path.join(source, 'brand-refs', 'ibm', 'DESIGN.md'), '---\nname: IBM\n---\n');
    writeFileSync(
      path.join(source, 'brand-refs', 'ibm', 'App.jsx'),
      'const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{"accent":"#0f62fe"}/*EDITMODE-END*/;\nexport default function App(){return <div/>;}',
    );

    const userData = path.join(root, 'user');
    mkdirSync(userData, { recursive: true });

    const first = await ensureUserTemplates(userData, source);
    expect(first.action).toBe('seeded');
    expect(existsSync(path.join(userData, 'templates', 'brand-refs', 'ibm', 'DESIGN.md'))).toBe(
      true,
    );
    expect(existsSync(path.join(userData, 'templates', 'brand-refs', 'ibm', 'App.jsx'))).toBe(
      false,
    );

    // Even if a pre-existing user copy of brand-refs/*/App.jsx exists with a legacy
    // EDITMODE block, repair scanning must skip it.
    const legacyBoard =
      "const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/ { accent: '#0f62fe', } /*EDITMODE-END*/;\nfunction App(){return <div/>;}";
    writeFileSync(path.join(userData, 'templates', 'brand-refs', 'ibm', 'App.jsx'), legacyBoard);
    const second = await ensureUserTemplates(userData, source);
    expect(second).toMatchObject({ action: 'skipped', copiedFiles: 0, updatedFiles: 0 });
    expect(
      readFileSync(path.join(userData, 'templates', 'brand-refs', 'ibm', 'App.jsx'), 'utf8'),
    ).toBe(legacyBoard);
  });

  it('reports missing-source when the bundle dir does not exist', async () => {
    const userData = path.join(root, 'user');
    mkdirSync(userData, { recursive: true });
    const result = await ensureUserTemplates(userData, null);
    expect(result.action).toBe('missing-source');
  });

  it('upgrades an older v0.2.2-like template tree with new protocol and chart-export skills', async () => {
    const bundled = path.resolve(__dirname, '../../resources/templates');
    const userData = path.join(root, 'user-legacy');
    const legacySkills = path.join(userData, 'templates', 'skills');
    mkdirSync(legacySkills, { recursive: true });
    // Simulate v0.2.2 copies of chart-rendering.md and pitch-deck.md lacking data-pptx-chart.
    writeFileSync(
      path.join(legacySkills, 'chart-rendering.md'),
      '---\nschemaVersion: 1\nname: chart-rendering\ndescription: legacy chart skill\n---\nNo PPTX chart schema here.\n',
    );
    writeFileSync(
      path.join(legacySkills, 'pitch-deck.md'),
      '---\nschemaVersion: 1\nname: pitch-deck\ndescription: legacy deck skill\n---\nNo PPTX chart schema here.\n',
    );

    const result = await ensureUserTemplates(userData, bundled);
    expect(result.action).toBe('merged');
    // Existing non-allowlisted files stay untouched.
    expect(readFileSync(path.join(legacySkills, 'chart-rendering.md'), 'utf8')).toContain(
      'No PPTX chart schema here.',
    );
    // Newly shipped skills are installed so upgraded users have the full contracts.
    const pptxCharts = readFileSync(path.join(legacySkills, 'editable-pptx-charts.md'), 'utf8');
    expect(pptxCharts).toContain('data-pptx-chart');
    expect(pptxCharts).toContain('holeSize');
    expect(pptxCharts).toContain("barDirection: 'horizontal'");
    expect(readFileSync(path.join(legacySkills, 'editmode-protocol.md'), 'utf8')).toContain(
      '/*EDITMODE-BEGIN*/',
    );
    expect(readFileSync(path.join(legacySkills, 'slide-research.md'), 'utf8')).toContain(
      'data-slide-id',
    );
  });
});

describe('resolveBundledTemplatesDir', () => {
  let root: string;

  beforeEach(() => {
    root = path.join(tmpdir(), `codesign-resolve-${process.pid}-${Date.now()}`);
    mkdirSync(root, { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('prefers the production resourcesPath when it exists', () => {
    const prod = path.join(root, 'App.app', 'Contents', 'Resources');
    mkdirSync(path.join(prod, 'templates'), { recursive: true });
    const resolved = resolveBundledTemplatesDir(prod, path.join(root, 'irrelevant.js'));
    expect(resolved).toBe(path.join(prod, 'templates'));
  });

  it('walks up from startFile to find resources/templates in dev', () => {
    const repo = path.join(root, 'repo');
    mkdirSync(path.join(repo, 'resources', 'templates'), { recursive: true });
    const nested = path.join(repo, 'out', 'main', 'index.js');
    mkdirSync(path.dirname(nested), { recursive: true });
    const resolved = resolveBundledTemplatesDir(undefined, nested);
    expect(resolved).toBe(path.join(repo, 'resources', 'templates'));
  });

  it('returns null when neither location has templates', () => {
    const resolved = resolveBundledTemplatesDir(
      path.join(root, 'no-resources'),
      path.join(root, 'sub', 'file.js'),
    );
    expect(resolved).toBeNull();
  });
});
