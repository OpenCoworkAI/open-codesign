import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { collectResourceManifest } from './resource-manifest';
import { listScaffolds } from './tools/scaffold';

const logger = {
  info: () => {},
  warn: () => {},
  error: () => {},
};

describe('resource manifest', () => {
  let root: string;

  beforeEach(() => {
    root = path.join(tmpdir(), `codesign-resource-manifest-${process.pid}-${Date.now()}`);
    mkdirSync(path.join(root, 'skills'), { recursive: true });
    mkdirSync(path.join(root, 'scaffolds', 'device-frames'), { recursive: true });
    mkdirSync(path.join(root, 'brand-refs', 'acme'), { recursive: true });
    writeFileSync(
      path.join(root, 'skills', 'chart-rendering.md'),
      [
        '---',
        'schemaVersion: 1',
        'name: chart-rendering',
        'description: Render real charts.',
        'aliases: [charts]',
        'dependencies: [artifact-composition]',
        'validationHints: [real chart marks]',
        '---',
        '# Body must not enter prompt manifest',
      ].join('\n'),
      'utf8',
    );
    writeFileSync(
      path.join(root, 'scaffolds', 'manifest.json'),
      JSON.stringify({
        schemaVersion: 1,
        scaffolds: {
          'iphone-frame': {
            description: 'Device frame starter.',
            path: 'device-frames/iphone.jsx',
            category: 'device-frame',
            license: 'MIT-internal',
            source: 'test fixture',
            aliases: ['phone-frame'],
          },
          terminal: {
            description: 'HTML terminal mockup.',
            path: 'dev-mockups/terminal.html',
            category: 'dev-mockup',
            license: 'MIT-internal',
            source: 'test fixture',
          },
          vscode: {
            description: 'JSX VS Code mockup.',
            path: 'dev-mockups/vscode.jsx',
            category: 'dev-mockup',
            license: 'MIT-internal',
            source: 'test fixture',
          },
        },
      }),
      'utf8',
    );
    writeFileSync(path.join(root, 'scaffolds', 'device-frames', 'iphone.jsx'), 'frame', 'utf8');
    mkdirSync(path.join(root, 'scaffolds', 'dev-mockups'), { recursive: true });
    writeFileSync(path.join(root, 'scaffolds', 'dev-mockups', 'terminal.html'), '<main/>', 'utf8');
    writeFileSync(path.join(root, 'scaffolds', 'dev-mockups', 'vscode.jsx'), 'code', 'utf8');
    writeFileSync(
      path.join(root, 'brand-refs', 'manifest.json'),
      JSON.stringify({
        schemaVersion: 1,
        brands: [{ slug: 'acme', name: 'Acme', category: 'Test', path: 'acme/DESIGN.md' }],
      }),
      'utf8',
    );
    writeFileSync(path.join(root, 'brand-refs', 'acme', 'DESIGN.md'), '# Acme', 'utf8');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('builds a compact two-tier manifest across skills, scaffolds, and brand refs', async () => {
    const result = await collectResourceManifest({
      log: logger,
      providerId: 'anthropic',
      templatesRoot: root,
    });

    expect(result.manifest.entries.map((entry) => entry.name)).toEqual([
      'chart-rendering',
      'iphone-frame',
      'terminal',
      'vscode',
      'brand:acme',
    ]);
    expect(result.manifest.entries.find((entry) => entry.name === 'chart-rendering')).toMatchObject(
      {
        aliases: ['charts'],
        dependencies: ['artifact-composition'],
        license: 'MIT',
      },
    );
    const promptSection = result.sections.join('\n');
    expect(promptSection).toContain('deps: artifact-composition');
    expect(promptSection).toContain('scaffold({action: "list", category})');
    expect(promptSection).toContain('- device-frame (.jsx): iphone-frame');
    expect(promptSection).toContain('- dev-mockup: terminal (.html), vscode (.jsx)');
    expect(promptSection).not.toContain('Device frame starter.');
    expect(promptSection).not.toContain('Body must not enter prompt manifest');
  });

  it('surfaces load failures as warnings without dumping skill bodies', async () => {
    writeFileSync(path.join(root, 'skills', 'broken.md'), '# no frontmatter', 'utf8');
    const result = await collectResourceManifest({
      log: logger,
      providerId: 'anthropic',
      templatesRoot: root,
    });

    expect(result.warnings).toEqual([expect.stringContaining('Skill manifest unavailable')]);
    expect(result.sections.join('\n')).not.toContain('# no frontmatter');
  });

  it('aligns scaffold category grouping with listScaffolds for missing and multiword categories', async () => {
    mkdirSync(path.join(root, 'scaffolds', 'landing'), { recursive: true });
    writeFileSync(path.join(root, 'scaffolds', 'landing', 'intro.jsx'), 'intro', 'utf8');
    writeFileSync(
      path.join(root, 'scaffolds', 'manifest.json'),
      JSON.stringify({
        schemaVersion: 1,
        scaffolds: {
          'custom-hero': {
            description: 'Hero',
            path: 'landing/intro.jsx',
            license: 'MIT-internal',
            source: 'test fixture',
          },
          'multiword-frame': {
            description: 'Custom frame.',
            path: 'device-frames/iphone.jsx',
            category: 'device frames',
            license: 'MIT-internal',
            source: 'test fixture',
          },
        },
      }),
      'utf8',
    );

    const manifestResult = await collectResourceManifest({
      log: logger,
      providerId: 'anthropic',
      templatesRoot: root,
    });
    const promptSection = manifestResult.sections.join('\n');
    expect(promptSection).toContain('- landing (.jsx): custom-hero');
    expect(promptSection).toContain('- device frames (.jsx): multiword-frame');
    expect(promptSection).not.toContain('- Hero (.jsx):');

    const landingList = await listScaffolds({
      scaffoldsRoot: path.join(root, 'scaffolds'),
      category: 'landing',
    });
    expect(landingList.ok).toBe(true);
    expect(landingList.entries.map((entry) => entry.kind)).toEqual(['custom-hero']);

    const multiwordList = await listScaffolds({
      scaffoldsRoot: path.join(root, 'scaffolds'),
      category: 'device frames',
    });
    expect(multiwordList.ok).toBe(true);
    expect(multiwordList.entries.map((entry) => entry.kind)).toEqual(['multiword-frame']);
  });
});
