import { mkdtemp, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { estimateEquivBytes } from '@open-codesign/core';
import { describe, expect, it } from 'vitest';
import {
  baselinesEqual,
  captureRawWorkspaceBaseline,
  computeWorkspaceChangesSummary,
  MAX_WORKSPACE_CHANGES_EQUIV_BYTES,
} from './workspace-baseline';

describe('workspace-baseline capture and edit delta', () => {
  it('detects tweak value changes, DESIGN.md edits, and added/deleted files while returning null when unchanged', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'codesign-baseline-'));
    try {
      await writeFile(
        join(dir, 'App.jsx'),
        'const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{"accent":"#2563eb","radius":8}/*EDITMODE-END*/;\nexport default function App(){return <div/>;}',
        'utf8',
      );
      await writeFile(join(dir, 'styles.css'), 'body { margin: 0; }', 'utf8');
      await writeFile(join(dir, 'DESIGN.md'), '---\nname: Brand\n---\n## Palette\n', 'utf8');

      const baseline = await captureRawWorkspaceBaseline(dir, 'gen-1');
      const unchanged = await captureRawWorkspaceBaseline(dir, 'gen-2');
      expect(baselinesEqual(baseline, unchanged)).toBe(true);
      expect(computeWorkspaceChangesSummary(baseline, unchanged)).toBeNull();

      // Simulate user dragging a tweak slider, editing DESIGN.md, adding a file, deleting styles.css
      await writeFile(
        join(dir, 'App.jsx'),
        'const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{"accent":"#0d9488","radius":16}/*EDITMODE-END*/;\nexport default function App(){return <div/>;}',
        'utf8',
      );
      await writeFile(join(dir, 'DESIGN.md'), '---\nname: Brand\n---\n## Palette\nTeal\n', 'utf8');
      await writeFile(join(dir, 'tokens.css'), ':root { --accent: #0d9488; }', 'utf8');
      await unlink(join(dir, 'styles.css'));

      const current = await captureRawWorkspaceBaseline(dir, 'gen-3');
      expect(baselinesEqual(baseline, current)).toBe(false);

      const summary = computeWorkspaceChangesSummary(baseline, current);
      expect(summary).not.toBeNull();
      expect(summary).toContain(
        '<untrusted_scanned_content type="workspace_changes_since_last_run">',
      );
      expect(summary).toContain('accent: "#2563eb" -&gt; "#0d9488"');
      expect(summary).toContain('radius: 8 -&gt; 16');
      expect(summary).toContain('Modified primary file: App.jsx');
      expect(summary).toContain('Modified DESIGN.md');
      expect(summary).toContain('Added files: tokens.css');
      expect(summary).toContain('Deleted files: styles.css');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('distinguishes skipped/displaced files from deletions and enforces post-XML-escape byte cap', () => {
    const baseline = {
      schemaVersion: 1 as const,
      generationId: 'g1',
      capturedAt: '2026-01-01T00:00:00.000Z',
      entryPath: 'App.jsx',
      entrySha256: 'hash-a',
      tweakTokens: Object.fromEntries(
        Array.from({ length: 25 }, (_, i) => [`token_<${i}>&key`, `value_<${i}>&text`.repeat(3)]),
      ),
      designMdSha256: 'dm-1',
      trackedFileHashes: {
        'huge.js': 'hash-huge',
        'deleted.js': 'hash-del',
      },
    };
    const current = {
      schemaVersion: 1 as const,
      generationId: 'g2',
      capturedAt: '2026-01-01T00:05:00.000Z',
      entryPath: 'App.jsx',
      entrySha256: 'hash-b',
      tweakTokens: Object.fromEntries(
        Array.from({ length: 25 }, (_, i) => [`token_<${i}>&key`, `next_<${i}>&text`.repeat(3)]),
      ),
      designMdSha256: 'dm-1',
      trackedFileHashes: {},
      skippedFiles: ['huge.js'],
    };

    const summary = computeWorkspaceChangesSummary(baseline, current);
    expect(summary).not.toBeNull();
    // Skipped/oversized file must NOT be reported as deleted.
    expect(summary).not.toContain('huge.js');
    expect(summary).toContain('</untrusted_scanned_content>');
    expect(estimateEquivBytes(summary ?? '')).toBeLessThanOrEqual(
      MAX_WORKSPACE_CHANGES_EQUIV_BYTES,
    );
  });

  it('does not emit false tweak removals when current entry is skipped or false additions for previously skipped files', () => {
    const baseline = {
      schemaVersion: 1 as const,
      generationId: 'g1',
      capturedAt: '2026-01-01T00:00:00.000Z',
      entryPath: 'App.jsx',
      entrySha256: 'hash-a',
      tweakTokens: { accent: '#2563eb', radius: 12 },
      designMdSha256: null,
      trackedFileHashes: {},
      skippedFiles: ['large-helper.js'],
    };
    const current = {
      schemaVersion: 1 as const,
      generationId: 'g2',
      capturedAt: '2026-01-01T00:05:00.000Z',
      entryPath: 'App.jsx',
      entrySha256: null,
      tweakTokens: null,
      designMdSha256: null,
      trackedFileHashes: { 'large-helper.js': 'hash-now-small' },
      skippedFiles: ['App.jsx'],
    };

    const summary = computeWorkspaceChangesSummary(baseline, current);
    expect(summary).toBeNull();
  });

  it('produces zero phantom diffs after capturing and fitting an oversized tweak baseline', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'codesign-baseline-oversize-'));
    try {
      const longTokens = Object.fromEntries(
        Array.from({ length: 20 }, (_, i) => [`longKey${i}`, 'v'.repeat(600)]),
      );
      await writeFile(
        join(dir, 'App.jsx'),
        `const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/${JSON.stringify(longTokens)}/*EDITMODE-END*/;\nexport default function App(){return <div/>;}`,
        'utf8',
      );
      const first = await captureRawWorkspaceBaseline(dir, 'gen-1');
      const second = await captureRawWorkspaceBaseline(dir, 'gen-2');
      expect(baselinesEqual(first, second)).toBe(true);
      expect(computeWorkspaceChangesSummary(first, second)).toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
