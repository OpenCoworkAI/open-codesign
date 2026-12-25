import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { extractFromCssVars, extractFromCssVarsText } from './cssVarExtractor.js';

const __dir = dirname(fileURLToPath(import.meta.url));
const FIXTURE = resolve(__dir, '__fixtures__/tokens.css');

describe('extractFromCssVars()', () => {
  it('extracts color tokens from --color-* variables', async () => {
    const tokens = await extractFromCssVars(FIXTURE);
    const colorTokens = tokens.filter((t) => t.type === 'color');

    expect(colorTokens.length).toBeGreaterThan(0);
    const names = colorTokens.map((t) => t.name);
    expect(names).toContain('color-primary');
    expect(names).toContain('color-secondary');
    expect(names).toContain('color-background');
    expect(names).toContain('color-foreground');
  });

  it('extracts fontFamily tokens from --font-family-* variables', async () => {
    const tokens = await extractFromCssVars(FIXTURE);
    const fontFamilyTokens = tokens.filter((t) => t.type === 'fontFamily');

    expect(fontFamilyTokens.length).toBeGreaterThan(0);
    const names = fontFamilyTokens.map((t) => t.name);
    expect(names).toContain('font-family-sans');
    expect(names).toContain('font-family-mono');
  });

  it('extracts fontSize tokens from --font-size-* variables', async () => {
    const tokens = await extractFromCssVars(FIXTURE);
    const fontSizeTokens = tokens.filter((t) => t.type === 'fontSize');

    expect(fontSizeTokens.length).toBeGreaterThan(0);
    const names = fontSizeTokens.map((t) => t.name);
    expect(names).toContain('font-size-sm');
    expect(names).toContain('font-size-base');
  });

  it('extracts spacing tokens from --space-* variables', async () => {
    const tokens = await extractFromCssVars(FIXTURE);
    const spacingTokens = tokens.filter((t) => t.type === 'spacing');

    expect(spacingTokens.length).toBeGreaterThan(0);
    const names = spacingTokens.map((t) => t.name);
    expect(names).toContain('space-1');
    expect(names).toContain('space-2');
    expect(names).toContain('space-4');
  });

  it('extracts radius tokens from --radius-* variables', async () => {
    const tokens = await extractFromCssVars(FIXTURE);
    const radiusTokens = tokens.filter((t) => t.type === 'radius');

    expect(radiusTokens.length).toBeGreaterThan(0);
    const names = radiusTokens.map((t) => t.name);
    expect(names).toContain('radius-sm');
    expect(names).toContain('radius-md');
    expect(names).toContain('radius-lg');
  });

  it('extracts shadow tokens from --shadow-* variables', async () => {
    const tokens = await extractFromCssVars(FIXTURE);
    const shadowTokens = tokens.filter((t) => t.type === 'shadow');

    expect(shadowTokens.length).toBeGreaterThan(0);
    const names = shadowTokens.map((t) => t.name);
    expect(names).toContain('shadow-sm');
  });

  it('sets origin to css-vars on every token', async () => {
    const tokens = await extractFromCssVars(FIXTURE);
    for (const token of tokens) {
      expect(token.origin).toBe('css-vars');
    }
  });

  it('also picks up [data-theme] overrides', async () => {
    const tokens = await extractFromCssVars(FIXTURE);
    const names = tokens.map((t) => t.name);
    // [data-theme="dark"] re-declares --color-background and --color-foreground
    const backgroundCount = names.filter((n) => n === 'color-background').length;
    expect(backgroundCount).toBeGreaterThanOrEqual(2);
  });

  it('classifies --text-* size tokens as fontSize and color variants as color', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'css-vars-'));
    const file = join(dir, 'tokens.css');
    await writeFile(
      file,
      [
        ':root {',
        '  --text-lg: 1.125rem;',
        '  --text-base: 1rem;',
        '  --text-primary: oklch(0.7 0.1 30);',
        '  --text-muted: #888888;',
        '}',
        '',
      ].join('\n'),
    );
    const tokens = await extractFromCssVars(file);
    const byName = new Map(tokens.map((t) => [t.name, t]));

    expect(byName.get('text-lg')?.type).toBe('fontSize');
    expect(byName.get('text-base')?.type).toBe('fontSize');
    expect(byName.get('text-primary')?.type).toBe('color');
    expect(byName.get('text-muted')?.type).toBe('color');
  });

  it('classifies --border-radius-* as radius rather than color', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'css-vars-'));
    const file = join(dir, 'tokens.css');
    await writeFile(
      file,
      [':root {', '  --border-radius-md: 8px;', '  --border-color-muted: #ddd;', '}', ''].join(
        '\n',
      ),
    );
    const tokens = await extractFromCssVars(file);
    const byName = new Map(tokens.map((t) => [t.name, t]));

    expect(byName.get('border-radius-md')?.type).toBe('radius');
    expect(byName.get('border-color-muted')?.type).toBe('color');
  });
  it('records the selector of a [data-theme] block and leaves :root tokens unchanged', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'css-vars-'));
    const file = join(dir, 'tokens.css');
    await writeFile(
      file,
      [
        ':root {',
        '  --color-bg: #ffffff;',
        '}',
        '[data-theme="dark"] {',
        '  --color-bg: #000000;',
        '}',
        ':root[data-theme=contrast] {',
        '  --color-bg: #111111;',
        '}',
        '',
      ].join('\n'),
    );
    const tokens = await extractFromCssVars(file);

    expect(tokens.map((t) => [t.value, t.block])).toEqual([
      ['#ffffff', undefined],
      ['#000000', '[data-theme="dark"]'],
      ['#111111', '[data-theme=contrast]'],
    ]);
    expect('block' in (tokens[0] ?? {})).toBe(false);
  });

  describe('extractFromCssVarsText() semantic names, bare HSL, and SCSS', () => {
    it('classifies shadcn/ui semantic color names and bare HSL values without misclassifying dimensions', () => {
      const tokens = extractFromCssVarsText(
        [
          ':root {',
          '  --background: 0 0% 100%;',
          '  --primary: 222.2 47.4% 11.2%;',
          '  --secondary: 210 40% 96.1%;',
          '  --muted: var(--secondary);',
          '  --destructive: 0 84.2% 60.2%;',
          '  --card: 0 0% 100%;',
          '  --popover: 0 0% 100%;',
          '  --input: 214.3 31.8% 91.4%;',
          '  --sidebar-background: 0 0% 98%;',
          '  --chart-1: 12 76% 61%;',
          '  --surface: 210 40% 98% / 0.5;',
          '  --border: 214.3 31.8% 91.4%;',
          '  --input-height: 2.5rem;',
          '  --sidebar-width: 16rem;',
          '  --card-radius: 0.5rem;',
          '  --card-shadow: 0 1px 2px #000;',
          '  --popover-spacing: 0.75rem;',
          '  --primary-font-size: 1rem;',
          '  --plain-number: 42;',
          '}',
        ].join('\n'),
      );

      const byName = new Map(tokens.map((t) => [t.name, t]));
      for (const colorName of [
        'background',
        'primary',
        'secondary',
        'muted',
        'destructive',
        'card',
        'popover',
        'input',
        'sidebar-background',
        'chart-1',
        'surface',
        'border',
      ]) {
        expect(byName.get(colorName)?.type).toBe('color');
      }
      expect(byName.get('card-radius')?.type).toBe('radius');
      expect(byName.get('card-shadow')?.type).toBe('shadow');
      expect(byName.get('popover-spacing')?.type).toBe('spacing');
      expect(byName.get('primary-font-size')?.type).toBe('fontSize');
      expect(byName.has('input-height')).toBe(false);
      expect(byName.has('sidebar-width')).toBe(false);
      expect(byName.has('plain-number')).toBe(false);
    });

    it('extracts :root inside @layer base', () => {
      const tokens = extractFromCssVarsText(
        ['@layer base {', '  :root {', '    --primary: 222.2 47.4% 11.2%;', '  }', '}'].join('\n'),
      );
      expect(tokens.map((t) => [t.name, t.value, t.type])).toEqual([
        ['primary', '222.2 47.4% 11.2%', 'color'],
      ]);
    });

    it('strips SCSS comments without breaking URLs or strings, skips nested blocks & interpolation, and tolerates missing trailing semicolons', () => {
      const scss = [
        '// Top-level SCSS comment',
        '/* Block comment with :root { --fake: #000; } */',
        ':root {',
        '  // Commented out var: --ignored: #000000;',
        '  --primary: 222.2 47.4% 11.2%; // inline comment',
        '  --font-sans: "Inter // Pro", sans-serif; // keep // inside string',
        '  --bg-url: url(https://example.com/bg.png); // keep https://',
        '  --interp-val: #{$brand-color};',
        '  --#{$prefix}-color: #ff0000;',
        '  .dark {',
        '    --primary: 210 40% 98%;',
        '  }',
        '  &[data-theme="dark"] {',
        '    --secondary: #000000;',
        '  }',
        '  @media (prefers-color-scheme: dark) {',
        '    --muted: #111111;',
        '  }',
        '  --accent: #123456',
        '}',
        '[data-theme="dark"] {',
        '  --primary: 210 40% 98%',
        '}',
      ].join('\n');

      const tokens = extractFromCssVarsText(scss, { scss: true });

      expect(tokens.map((t) => [t.name, t.value, t.block])).toEqual([
        ['primary', '222.2 47.4% 11.2%', undefined],
        ['font-sans', '"Inter // Pro", sans-serif', undefined],
        ['bg-url', 'url(https://example.com/bg.png)', undefined],
        ['accent', '#123456', undefined],
        ['primary', '210 40% 98%', '[data-theme="dark"]'],
      ]);
    });

    it('preserves http:// in SCSS values when stripping line comments', () => {
      const scss = [
        ':root {',
        '  --font-sans: "Inter", url(http://example.com/font.woff2); // trailing comment',
        '}',
      ].join('\n');
      const tokens = extractFromCssVarsText(scss, { scss: true });
      expect(tokens[0]?.value).toBe('"Inter", url(http://example.com/font.woff2)');
    });

    it('handles long malformed SCSS input in linear time without ReDoS', () => {
      const longMalformed =
        `:root { /* ${'a'.repeat(100_000)}\n` +
        ':root { '.repeat(5_000) +
        `--primary: #112233; // ${'b'.repeat(100_000)}`;
      const start = performance.now();
      const tokens = extractFromCssVarsText(longMalformed, { scss: true });
      expect(performance.now() - start).toBeLessThan(250);
      expect(tokens).toEqual([]);
    });
  });
});
