import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  estimateEquivBytes,
  MAX_ARTIFACT_MAP_SUMMARY_EQUIV_BYTES,
  summarizeWorkspaceInspection,
} from '@open-codesign/core';
import { describe, expect, it } from 'vitest';
import { buildWorkspaceArtifactMap, indexHtmlSource, indexJsxSource } from './artifact-map';
import { inspectWorkspaceAt } from './workspace-inspection';

describe('AST-backed Design Artifact Map', () => {
  it('indexes JSX components, arrow functions, data constants, and TWEAK_DEFAULTS accurately even with regex/apostrophes', async () => {
    const source = [
      'const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{',
      '  "accent": "#2563eb",',
      '  "dense": false',
      '}/*EDITMODE-END*/;',
      '',
      'const SCREENS = [',
      '  { id: "home", title: "User\'s Overview" },',
      '  { id: "billing", title: "Billing & Plan" },',
      '  { id: "settings", title: "Settings" },',
      '];',
      '',
      'const formatSlug = (s) => s.replace(/[^a-z0-9}]+/gi, "-");',
      '',
      'function SidebarNav() {',
      '  return <nav>It\'s a sidebar {"}"}</nav>;',
      '}',
      '',
      'export default function App() {',
      '  return <main><SidebarNav /></main>;',
      '}',
    ].join('\n');

    const outline = await indexJsxSource('App.jsx', source);
    expect(outline.totalLines).toBe(20);
    expect(outline.tweakTokens).toEqual({ accent: '#2563eb', dense: false });
    expect(outline.symbols).toEqual([
      { name: 'TWEAK_DEFAULTS', kind: 'tweaks', startLine: 1, endLine: 4 },
      { name: 'SCREENS', kind: 'data', startLine: 6, endLine: 10 },
      { name: 'formatSlug', kind: 'function', startLine: 12, endLine: 12 },
      { name: 'SidebarNav', kind: 'component', startLine: 14, endLine: 16 },
      { name: 'App', kind: 'component', startLine: 18, endLine: 20 },
    ]);
  });

  it('indexes HTML landmarks via parse5 and resolves local <script src> pointers safely', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'codesign-artifact-map-'));
    try {
      await mkdir(join(dir, 'src'), { recursive: true });
      await writeFile(
        join(dir, 'index.html'),
        [
          '<!doctype html>',
          '<html>',
          '  <body>',
          '    <header id="top-nav">Nav</header>',
          '    <main data-screen="dashboard">Content</main>',
          '    <script src="src/dashboard.jsx"></script>',
          '    <script src="https://cdn.example.com/ignored.js"></script>',
          '    <script src="../outside.js"></script>',
          '  </body>',
          '</html>',
        ].join('\n'),
        'utf8',
      );
      await writeFile(
        join(dir, 'src', 'dashboard.jsx'),
        'export function DashboardView() {\n  return <section>OK</section>;\n}\n',
        'utf8',
      );
      await writeFile(
        join(dir, 'DESIGN.md'),
        [
          '---',
          'name: Studio',
          '---',
          '## Color Tokens',
          '```md',
          '## Heading Inside Fence Must Be Ignored',
          '```',
          '### Typography Scale',
        ].join('\n'),
        'utf8',
      );

      const { outline, localScriptSrcs } = await indexHtmlSource(
        'index.html',
        '<header id="h">Hi</header><script src="src/dashboard.jsx"></script>',
      );
      expect(localScriptSrcs).toEqual(['src/dashboard.jsx']);
      expect(outline.symbols[0]?.name).toBe('header#h');

      const inspection = await inspectWorkspaceAt(dir);
      expect(inspection.artifactMap?.files.map((f) => f.path)).toEqual([
        'index.html',
        'src/dashboard.jsx',
      ]);
      expect(inspection.artifactMap?.designMdHeadings).toEqual([
        { heading: '## Color Tokens', line: 4 },
        { heading: '### Typography Scale', line: 8 },
      ]);

      const summary = summarizeWorkspaceInspection(inspection);
      expect(summary).toContain('DashboardView [L1-3]');
      expect(summary).toContain('## Color Tokens (L4)');
      expect(summary).not.toContain('Heading Inside Fence');
      expect(estimateEquivBytes(summary.split('artifact map')[1] ?? '')).toBeLessThanOrEqual(
        MAX_ARTIFACT_MAP_SUMMARY_EQUIV_BYTES + 32,
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('caps oversized artifact map summaries within MAX_ARTIFACT_MAP_SUMMARY_EQUIV_BYTES', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'codesign-artifact-map-cap-'));
    try {
      const manyComponents = Array.from(
        { length: 25 },
        (_, i) =>
          `function VeryDescriptiveDesignComponentSection${i}() {\n  return <div>${i}</div>;\n}`,
      ).join('\n');
      await writeFile(join(dir, 'App.jsx'), manyComponents, 'utf8');
      await writeFile(join(dir, 'AppExtra.jsx'), manyComponents, 'utf8');
      await writeFile(join(dir, 'Panel.jsx'), manyComponents, 'utf8');
      await writeFile(join(dir, 'Card.jsx'), manyComponents, 'utf8');

      const map = await buildWorkspaceArtifactMap(dir, [
        'App.jsx',
        'AppExtra.jsx',
        'Panel.jsx',
        'Card.jsx',
      ]);
      const summary = summarizeWorkspaceInspection({
        entryCandidates: ['App.jsx'],
        sourceFiles: ['App.jsx', 'AppExtra.jsx', 'Panel.jsx', 'Card.jsx'],
        styleFiles: [],
        designDocs: [],
        referenceDocs: [],
        assets: [],
        totalFiles: 4,
        truncated: false,
        ...(map ? { artifactMap: map } : {}),
      });
      const mapPart = `artifact map${summary.split('artifact map')[1] ?? ''}`;
      expect(estimateEquivBytes(mapPart)).toBeLessThanOrEqual(MAX_ARTIFACT_MAP_SUMMARY_EQUIV_BYTES);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
