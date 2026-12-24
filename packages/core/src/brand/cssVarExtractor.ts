import { readFile } from 'node:fs/promises';
import type { DesignToken } from '@open-codesign/shared';
import { looksLikeBareHsl } from './color.js';

type TokenType = DesignToken['type'];

export interface ExtractCssVarsOptions {
  /** Enable SCSS comment stripping (`//`) and skip `#{...}` interpolations. */
  scss?: boolean;
}

const SCHEME_PREFIX_RE = /[a-z][a-z0-9+.-]*:$/i;
const THEME_SELECTOR_RE = /(?:(:root)|(\[data-theme[^\]\n{}]*\]))\s*$/;
const DECLARATION_RE = /^--([\w-]+)\s*:\s*([\s\S]+)$/;

function inferType(prop: string, value: string): TokenType | null {
  const p = prop.toLowerCase();

  // Order matters: specific shape/dimension patterns must run before broad color keywords
  // so things like `--border-radius-md`, `--card-radius`, `--input-height`, and `--text-lg`
  // are not misclassified as colors.
  if (/font-size|text-size/.test(p)) return 'fontSize';
  if (/font-family|font-sans|font-mono|font-serif|typeface/.test(p)) return 'fontFamily';
  if (/line-height|leading/.test(p)) return 'lineHeight';
  if (/radius|rounded|border-radius/.test(p)) return 'radius';
  if (/shadow|elevation/.test(p)) return 'shadow';
  if (/spacing|space|gap|padding|margin|indent|offset/.test(p)) return 'spacing';
  if (/(?:^|-)(?:height|width)(?:-|$)/.test(p)) return null;

  // `--text-*` is ambiguous in Tailwind v4 (size vs color). Disambiguate by value.
  if (/^text-/.test(p)) {
    if (looksLikeColor(value) || looksLikeBareHsl(value)) return 'color';
    if (looksLikeLength(value)) return 'fontSize';
    if (/^text-(xs|sm|base|lg|xl|\d+xl)$/.test(p)) return 'fontSize';
    return 'color';
  }

  if (
    /color|palette|brand|accent|fg|bg|foreground|background|fill|stroke|ring|border-color/.test(p)
  ) {
    return 'color';
  }

  // Semantic UI surface/role names (e.g. shadcn/ui `--primary`, `--card`, `--input`, `--chart-1`).
  if (
    /(?:^|-)(?:primary|secondary|muted|destructive|card|popover|input|sidebar|chart|surface)(?:-|\d|$)/.test(
      p,
    ) &&
    !looksLikeLength(value)
  ) {
    return 'color';
  }

  // Value-based classifier (handles e.g. `--border-primary: #fff` and bare HSL channels).
  if (looksLikeColor(value) || looksLikeBareHsl(value)) return 'color';

  return null;
}

function looksLikeColor(value: string): boolean {
  return (
    /^#[0-9a-fA-F]{3,8}$/.test(value) ||
    /^rgba?\s*\(/.test(value) ||
    /^hsla?\s*\(/.test(value) ||
    /^oklch\s*\(/.test(value) ||
    /^color\s*\(/.test(value)
  );
}

function looksLikeLength(value: string): boolean {
  return /^-?\d*\.?\d+(px|rem|em|%|vh|vw|ch|ex|pt|cm|mm|in)\b/i.test(value.trim());
}

/**
 * Single-pass O(n) comment stripper that preserves quoted strings, `url(...)`,
 * and URL schemes like `http://` / `https://`.
 */
function stripComments(source: string, stripLineComments: boolean): string {
  const parts: string[] = [];
  let chunkStart = 0;
  let quote: '"' | "'" | null = null;
  let urlDepth = 0;

  for (let i = 0; i < source.length; i++) {
    const ch = source[i] as string;
    const next = source[i + 1];

    if (quote !== null) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }

    if (urlDepth > 0) {
      if (ch === '(') urlDepth += 1;
      else if (ch === ')') urlDepth -= 1;
      else if (ch === '\n' || ch === ';') urlDepth = 0;
      continue;
    }

    if (
      (ch === 'u' || ch === 'U') &&
      source.slice(i, i + 4).toLowerCase() === 'url(' &&
      (i === 0 || !/[\w-]/.test(source[i - 1] ?? ''))
    ) {
      urlDepth = 1;
      i += 3;
      continue;
    }

    if (ch === '/' && next === '*') {
      parts.push(source.slice(chunkStart, i), ' ');
      const close = source.indexOf('*/', i + 2);
      if (close === -1) {
        chunkStart = source.length;
        break;
      }
      i = close + 1;
      chunkStart = i + 1;
      continue;
    }

    if (stripLineComments && ch === '/' && next === '/') {
      const prefix = source.slice(Math.max(0, i - 16), i);
      if (SCHEME_PREFIX_RE.test(prefix)) {
        i += 1;
        continue;
      }
      parts.push(source.slice(chunkStart, i));
      const newline = source.indexOf('\n', i + 2);
      if (newline === -1) {
        chunkStart = source.length;
        break;
      }
      i = newline - 1;
      chunkStart = newline;
    }
  }

  if (chunkStart < source.length) parts.push(source.slice(chunkStart));
  return parts.join('');
}

/** O(n) pre-pass pairing every balanced `{` with its closing `}`, ignoring quoted strings. */
function buildBraceMap(source: string): Map<number, number> {
  const map = new Map<number, number>();
  const stack: number[] = [];
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < source.length; i++) {
    const ch = source[i] as string;
    if (quote !== null) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '{') {
      stack.push(i);
    } else if (ch === '}') {
      const open = stack.pop();
      if (open !== undefined) map.set(open, i);
    }
  }
  return map;
}

function parseBlockDeclarations(
  source: string,
  start: number,
  end: number,
  scss: boolean,
  closingBrace: Map<number, number>,
  block: string | undefined,
  results: Array<{ prop: string; value: string; block?: string }>,
): void {
  let stmtParts: string[] = [];
  let chunkStart = start;
  let hasInterpolation = false;
  let quote: '"' | "'" | null = null;

  const flush = (upto: number) => {
    if (upto > chunkStart) stmtParts.push(source.slice(chunkStart, upto));
    const statement = stmtParts.join('').trim();
    stmtParts = [];
    const skipInterpolation = hasInterpolation;
    hasInterpolation = false;
    if (!statement || skipInterpolation) return;
    if (scss && statement.includes('#{')) return;
    const match = DECLARATION_RE.exec(statement);
    if (match === null) return;
    const prop = match[1]?.trim();
    const value = match[2]?.trim();
    if (prop && value) {
      results.push({ prop, value, ...(block !== undefined ? { block } : {}) });
    }
  };

  for (let i = start; i < end; i++) {
    const ch = source[i] as string;
    if (quote !== null) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (scss && ch === '#' && source[i + 1] === '{') {
      hasInterpolation = true;
      const close = closingBrace.get(i + 1);
      if (close !== undefined && close < end) {
        i = close;
      }
      continue;
    }
    if (ch === '{') {
      // Nested selector or at-rule block (e.g. `.dark { ... }`, `@media ... { ... }`): skip it.
      stmtParts = [];
      hasInterpolation = false;
      const close = closingBrace.get(i);
      if (close === undefined || close >= end) {
        chunkStart = end;
        return;
      }
      i = close;
      chunkStart = close + 1;
      continue;
    }
    if (ch === ';') {
      flush(i);
      chunkStart = i + 1;
    }
  }

  // Tolerate a missing trailing semicolon before `}`.
  flush(end);
}

// Extract all top-level CSS custom-property declarations from `:root` or `[data-theme]`
// blocks in the given CSS/SCSS source text. `block` is the selector of a `[data-theme]`
// block and stays unset for `:root`, the default.
function extractDeclarations(
  source: string,
  scss: boolean,
): Array<{ prop: string; value: string; block?: string }> {
  const cleaned = stripComments(source, scss);
  const closingBrace = buildBraceMap(cleaned);
  const results: Array<{ prop: string; value: string; block?: string }> = [];

  let preludeStart = 0;
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i] as string;
    if (quote !== null) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (scss && ch === '#' && cleaned[i + 1] === '{') {
      const close = closingBrace.get(i + 1);
      if (close !== undefined) {
        i = close;
        continue;
      }
    }
    if (ch === ';' || ch === '}') {
      preludeStart = i + 1;
      continue;
    }
    if (ch === '{') {
      const close = closingBrace.get(i);
      const prelude = cleaned.slice(preludeStart, i).trim();
      const selectorMatch = THEME_SELECTOR_RE.exec(prelude);
      if (selectorMatch !== null) {
        if (close === undefined) {
          // Malformed unclosed `:root` / `[data-theme]` block: stop rather than reading partial tokens.
          break;
        }
        const selector = selectorMatch[1] ?? selectorMatch[2];
        const block = selector === ':root' ? undefined : selector;
        parseBlockDeclarations(cleaned, i + 1, close, scss, closingBrace, block, results);
        i = close;
        preludeStart = close + 1;
      } else {
        preludeStart = i + 1;
      }
    }
  }

  return results;
}

export function extractFromCssVarsText(
  source: string,
  opts?: ExtractCssVarsOptions,
): DesignToken[] {
  const declarations = extractDeclarations(source, Boolean(opts?.scss));
  const tokens: DesignToken[] = [];

  for (const { prop, value, block } of declarations) {
    const tokenType = inferType(prop, value);
    if (!tokenType) continue;

    tokens.push({
      schemaVersion: 1,
      type: tokenType,
      name: prop,
      value,
      origin: 'css-vars',
      group: prop.split('-').slice(0, 3).join('-'),
      ...(block !== undefined ? { block } : {}),
    });
  }

  return tokens;
}

export async function extractFromCssVars(
  filePath: string,
  opts?: ExtractCssVarsOptions,
): Promise<DesignToken[]> {
  const source = await readFile(filePath, 'utf-8');
  return extractFromCssVarsText(source, opts);
}
