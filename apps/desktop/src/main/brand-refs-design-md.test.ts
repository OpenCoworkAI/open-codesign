import { access, readdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { parseDesignMd, validateDesignMd } from '@open-codesign/shared/design-md';
import React, { type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../../..');
const brandRefsRoot = join(repoRoot, 'apps/desktop/resources/templates/brand-refs');
const thumbnailsRoot = join(repoRoot, 'apps/desktop/src/renderer/src/assets/design-systems');

const EXPECTED_MOUNT_SUFFIX =
  "ReactDOM.createRoot(document.getElementById('root')).render(<App />);";
const TOKEN_SECTIONS = ['colors', 'typography', 'rounded', 'spacing', 'components'] as const;
const FORBIDDEN_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: 'http://', regex: /http:\/\//i },
  { label: 'https://', regex: /https:\/\//i },
  { label: '@import', regex: /@import/i },
  { label: 'eval(', regex: /\beval\s*\(/ },
  { label: 'Function(', regex: /\bFunction\s*\(/ },
  { label: 'dangerouslySetInnerHTML', regex: /dangerouslySetInnerHTML/ },
];

interface BrandManifest {
  schemaVersion: number;
  brands: Array<{ slug: string; name: string; category: string; path: string }>;
}

function expectedDesignSystemKeys(designMd: string): string[] {
  const { frontmatter } = parseDesignMd(designMd);
  const keys: string[] = [];
  for (const section of TOKEN_SECTIONS) {
    const value = frontmatter[section];
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    for (const key of Object.keys(value as Record<string, unknown>)) {
      keys.push(`${section}.${key}`);
    }
  }
  return keys;
}

function renderBrandBoardMarkup(slug: string, source: string): string {
  const transpiled = ts.transpileModule(source, {
    fileName: `${slug}/App.jsx`,
    reportDiagnostics: true,
    compilerOptions: {
      jsx: ts.JsxEmit.React,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const syntaxErrors = (transpiled.diagnostics ?? []).filter(
    (diag) => diag.category === ts.DiagnosticCategory.Error,
  );
  expect(syntaxErrors, `${slug}/App.jsx transpile errors`).toEqual([]);

  let captured: ReactElement | null = null;
  const sandbox = {
    React,
    ReactDOM: {
      createRoot: () => ({
        render: (element: ReactElement) => {
          captured = element;
        },
      }),
    },
    document: {
      getElementById: (id: string) => (id === 'root' ? {} : null),
    },
  };
  runInNewContext(transpiled.outputText, sandbox, { filename: `${slug}/App.jsx`, timeout: 5_000 });
  expect(captured, `${slug}/App.jsx did not mount via ReactDOM.createRoot`).not.toBeNull();
  return renderToStaticMarkup(captured as unknown as ReactElement);
}

function extractRenderedAnchors(markup: string): Set<string> {
  const anchors = new Set<string>();
  for (const match of markup.matchAll(/data-design-system="([^"]+)"/g)) {
    const key = match[1]?.trim();
    if (key) anchors.add(key);
  }
  return anchors;
}

describe('built-in brand DESIGN.md references', () => {
  it('all bundled brand references are Google DESIGN.md compatible', async () => {
    const entries = await readdir(brandRefsRoot, { withFileTypes: true });
    const brandDirs = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    expect(brandDirs.length).toBe(25);

    for (const brand of brandDirs) {
      const raw = await readFile(join(brandRefsRoot, brand, 'DESIGN.md'), 'utf8');
      const errors = validateDesignMd(raw).filter((finding) => finding.severity === 'error');
      expect(errors, `${brand}/DESIGN.md`).toEqual([]);
    }
  });

  it('manifest covers every bundled brand reference with colocated App.jsx and PNG thumbnail', async () => {
    const entries = await readdir(brandRefsRoot, { withFileTypes: true });
    const brandDirs = entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    const manifest = JSON.parse(
      await readFile(join(brandRefsRoot, 'manifest.json'), 'utf8'),
    ) as BrandManifest;
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.brands).toHaveLength(25);
    expect(manifest.brands.map((brand) => brand.slug).sort()).toEqual(brandDirs);

    for (const brand of manifest.brands) {
      await expect(access(join(brandRefsRoot, brand.path))).resolves.toBeUndefined();
      await expect(access(join(brandRefsRoot, brand.slug, 'App.jsx'))).resolves.toBeUndefined();
      await expect(access(join(thumbnailsRoot, `${brand.slug}.png`))).resolves.toBeUndefined();
    }
  });

  it('every bundled brand App.jsx is offline, safe, well-mounted, and covers 100% of DESIGN.md keys', async () => {
    const manifest = JSON.parse(
      await readFile(join(brandRefsRoot, 'manifest.json'), 'utf8'),
    ) as BrandManifest;

    for (const brand of manifest.brands) {
      const [designMd, appSource] = await Promise.all([
        readFile(join(brandRefsRoot, brand.path), 'utf8'),
        readFile(join(brandRefsRoot, brand.slug, 'App.jsx'), 'utf8'),
      ]);

      expect(appSource, `${brand.slug}/App.jsx missing data-design-system-canvas`).toContain(
        'data-design-system-canvas',
      );
      expect(
        appSource.trim().endsWith(EXPECTED_MOUNT_SUFFIX),
        `${brand.slug}/App.jsx must end with ${EXPECTED_MOUNT_SUFFIX}`,
      ).toBe(true);

      for (const forbidden of FORBIDDEN_PATTERNS) {
        expect(
          forbidden.regex.test(appSource),
          `${brand.slug}/App.jsx must not contain ${forbidden.label}`,
        ).toBe(false);
      }

      const markup = renderBrandBoardMarkup(brand.slug, appSource);
      expect(markup, `${brand.slug} rendered markup missing canvas`).toContain(
        'data-design-system-canvas',
      );

      const expectedKeys = expectedDesignSystemKeys(designMd);
      expect(expectedKeys.length, `${brand.slug} expected keys`).toBeGreaterThan(0);

      const renderedAnchors = extractRenderedAnchors(markup);
      const missingKeys = expectedKeys.filter((key) => !renderedAnchors.has(key));
      expect(missingKeys, `${brand.slug} missing data-design-system anchors`).toEqual([]);
    }
  });
});
