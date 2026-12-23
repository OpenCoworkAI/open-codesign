import type { Stats } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  extractFromCssVarsText,
  extractFromTailwindConfig,
  importDtcgJson,
} from '@open-codesign/core';
import type { DesignToken } from '@open-codesign/shared';

export const IGNORED_DIRS = new Set([
  '.git',
  '.idea',
  '.next',
  '.turbo',
  '.vscode',
  'build',
  'coverage',
  'dist',
  'node_modules',
  'out',
]);

export interface TokenScanLimits {
  /** Directories below the picked folder that are entered. */
  maxDepth: number;
  /** Files looked at before the walk stops. */
  maxFiles: number;
  /** Largest source file that is read. */
  maxFileBytes: number;
  /** Maximum aggregate bytes read across all candidate files. */
  maxTotalBytes: number;
  /** Maximum aggregate tokens extracted across all candidate files. */
  maxTokens: number;
}

export const DEFAULT_TOKEN_SCAN_LIMITS: TokenScanLimits = {
  maxDepth: 6,
  maxFiles: 10_000,
  maxFileBytes: 256_000,
  maxTotalBytes: 4_000_000,
  maxTokens: 2_000,
};

export type TokenSourceKind = 'tailwind-config' | 'css' | 'scss' | 'dtcg-json';

export interface TokenSource {
  kind: TokenSourceKind;
  /** Path relative to the picked folder, with `/` separators. */
  path: string;
  tokens: DesignToken[];
}

export interface SkippedTokenSource {
  path: string;
  reason: 'too-large' | 'invalid-json' | 'unsafe-path' | 'budget-exceeded';
}

export interface TokenScan {
  sources: TokenSource[];
  skipped: SkippedTokenSource[];
  /** Number of regular files inspected during the directory walk. */
  visitedFiles: number;
  /** Number of candidate token files discovered during the walk. */
  candidateFiles: number;
  /** True when the scan stopped at `maxFiles`, `maxTotalBytes`, or `maxTokens`. */
  truncated: boolean;
}

const TAILWIND_CONFIG = /^tailwind\.config\.(?:js|cjs|mjs|ts)$/;
const DTCG_FILE = /(?:^|\.)tokens\.json$/;
const CSS_ROOT_BLOCK = /:root|\[data-theme/;
const CSS_THEME_BLOCK = /@theme\b/;

function sourceKind(fileName: string): TokenSourceKind | null {
  if (TAILWIND_CONFIG.test(fileName)) return 'tailwind-config';
  if (DTCG_FILE.test(fileName)) return 'dtcg-json';
  if (fileName.endsWith('.scss')) return 'scss';
  if (fileName.endsWith('.css')) return 'css';
  return null;
}

interface Candidate {
  file: string;
  kind: TokenSourceKind;
}

interface Walk {
  candidates: Candidate[];
  visited: number;
  truncated: boolean;
}

function isWithinRoot(rootReal: string, candidateReal: string): boolean {
  const rel = relative(rootReal, candidateReal);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

/**
 * Re-verifies every segment from `rootPath` down to `file` via `lstat` immediately
 * before reading to guard against TOCTOU symlink/junction swaps.
 */
async function verifySafeFile(
  rootPath: string,
  rootReal: string,
  file: string,
): Promise<Stats | null> {
  const rel = relative(rootPath, file);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null;

  let current = rootPath;
  const segments = rel.split(sep).filter(Boolean);
  let leafStat: Stats | null = null;
  for (let i = 0; i < segments.length; i++) {
    current = join(current, segments[i] as string);
    let info: Stats;
    try {
      info = await lstat(current);
    } catch {
      return null;
    }
    if (info.isSymbolicLink()) return null;
    const isLast = i === segments.length - 1;
    if (isLast) {
      if (!info.isFile()) return null;
      leafStat = info;
    } else if (!info.isDirectory()) {
      return null;
    }
  }

  try {
    const fileReal = await realpath(file);
    if (!isWithinRoot(rootReal, fileReal)) return null;
  } catch {
    return null;
  }
  return leafStat;
}

async function readSafeText(
  rootPath: string,
  rootReal: string,
  file: string,
  maxFileBytes: number,
  remainingTotalBytes: number,
): Promise<
  | { ok: true; text: string; bytes: number }
  | { ok: false; reason: 'too-large' | 'budget-exceeded' | 'unsafe-path' }
> {
  const preStat = await verifySafeFile(rootPath, rootReal, file);
  if (preStat === null) return { ok: false, reason: 'unsafe-path' };
  if (preStat.size > maxFileBytes) return { ok: false, reason: 'too-large' };
  if (preStat.size > remainingTotalBytes) return { ok: false, reason: 'budget-exceeded' };

  let handle: Awaited<ReturnType<typeof open>> | null = null;
  try {
    handle = await open(file, 'r');
    const fdStat = await handle.stat();
    if (!fdStat.isFile()) return { ok: false, reason: 'unsafe-path' };
    if (fdStat.size > maxFileBytes) return { ok: false, reason: 'too-large' };
    if (fdStat.size > remainingTotalBytes) return { ok: false, reason: 'budget-exceeded' };

    const postStat = await verifySafeFile(rootPath, rootReal, file);
    if (postStat === null) return { ok: false, reason: 'unsafe-path' };

    const buffer = await handle.readFile();
    if (buffer.byteLength > maxFileBytes) return { ok: false, reason: 'too-large' };
    if (buffer.byteLength > remainingTotalBytes) return { ok: false, reason: 'budget-exceeded' };

    return { ok: true, text: buffer.toString('utf8'), bytes: buffer.byteLength };
  } finally {
    await handle?.close().catch(() => {});
  }
}

// Directory entries from readdir are not followed through symlinks: a link is
// neither isDirectory() nor isFile(), so the scan stays inside the picked folder.
async function walk(
  dir: string,
  depth: number,
  limits: TokenScanLimits,
  state: Walk,
): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true, encoding: 'utf8' });
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    if (state.truncated) return;
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      if (depth < limits.maxDepth && !IGNORED_DIRS.has(entry.name)) {
        await walk(join(dir, entry.name), depth + 1, limits, state);
      }
    } else if (entry.isFile()) {
      if (state.visited >= limits.maxFiles) {
        state.truncated = true;
        return;
      }
      state.visited += 1;
      const kind = sourceKind(entry.name);
      if (kind !== null) state.candidates.push({ file: join(dir, entry.name), kind });
    }
  }
}

async function readTokens(
  rootPath: string,
  rootReal: string,
  file: string,
  kind: TokenSourceKind,
  maxFileBytes: number,
  remainingTotalBytes: number,
): Promise<
  | { ok: true; tokens: DesignToken[]; bytes: number }
  | { ok: false; reason: SkippedTokenSource['reason'] }
> {
  if (kind === 'tailwind-config') {
    const fileStat = await verifySafeFile(rootPath, rootReal, file);
    if (fileStat === null) return { ok: false, reason: 'unsafe-path' };
    if (fileStat.size > maxFileBytes) return { ok: false, reason: 'too-large' };
    if (fileStat.size > remainingTotalBytes) return { ok: false, reason: 'budget-exceeded' };
    const tokens = await extractFromTailwindConfig(file);
    return { ok: true, tokens, bytes: fileStat.size };
  }

  const read = await readSafeText(rootPath, rootReal, file, maxFileBytes, remainingTotalBytes);
  if (!read.ok) return read;

  if (kind === 'dtcg-json') {
    // importDtcgJson accepts any parsed value, so only malformed JSON marks a bad file.
    try {
      return { ok: true, tokens: importDtcgJson(JSON.parse(read.text)), bytes: read.bytes };
    } catch (error) {
      if (error instanceof SyntaxError) return { ok: false, reason: 'invalid-json' };
      throw error;
    }
  }

  if (kind === 'scss') {
    // `.scss` files route ONLY through SCSS-aware `:root`/`[data-theme]` extraction,
    // never through Tailwind v4 `@theme`.
    const tokens = CSS_ROOT_BLOCK.test(read.text)
      ? extractFromCssVarsText(read.text, { scss: true })
      : [];
    return { ok: true, tokens, bytes: read.bytes };
  }

  const tokens: DesignToken[] = [];
  if (CSS_THEME_BLOCK.test(read.text)) {
    const verified = await verifySafeFile(rootPath, rootReal, file);
    if (verified === null) return { ok: false, reason: 'unsafe-path' };
    tokens.push(...(await extractFromTailwindConfig(file)));
  }
  if (CSS_ROOT_BLOCK.test(read.text)) {
    tokens.push(...extractFromCssVarsText(read.text));
  }
  return { ok: true, tokens, bytes: read.bytes };
}

/**
 * Finds the files under `rootPath` that carry design tokens (a Tailwind config,
 * CSS with `:root`, `[data-theme]` or `@theme` blocks, SCSS with `:root` or
 * `[data-theme]` blocks, DTCG JSON) and extracts them. Files are read as text
 * and never executed.
 */
export async function scanTokenSources(
  rootPath: string,
  limits: Partial<TokenScanLimits> = DEFAULT_TOKEN_SCAN_LIMITS,
): Promise<TokenScan> {
  const resolvedLimits: TokenScanLimits = { ...DEFAULT_TOKEN_SCAN_LIMITS, ...limits };
  const resolvedRoot = resolve(rootPath);
  const rootStat = await lstat(resolvedRoot);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new Error('Token scan root must be a non-symlink directory');
  }
  const rootReal = await realpath(resolvedRoot);

  const state: Walk = { candidates: [], visited: 0, truncated: false };
  await walk(resolvedRoot, 0, resolvedLimits, state);

  const sources: TokenSource[] = [];
  const skipped: SkippedTokenSource[] = [];
  let totalBytes = 0;
  let totalTokens = 0;
  let truncated = state.truncated;

  for (const { file, kind } of state.candidates) {
    if (totalTokens >= resolvedLimits.maxTokens) {
      truncated = true;
      break;
    }

    const path = relative(resolvedRoot, file).split(sep).join('/');
    const remainingBytes = Math.max(0, resolvedLimits.maxTotalBytes - totalBytes);
    const result = await readTokens(
      resolvedRoot,
      rootReal,
      file,
      kind,
      resolvedLimits.maxFileBytes,
      remainingBytes,
    );

    if (!result.ok) {
      skipped.push({ path, reason: result.reason });
      if (result.reason === 'budget-exceeded') {
        truncated = true;
        break;
      }
      continue;
    }

    totalBytes += result.bytes;
    if (result.tokens.length === 0) continue;

    const remainingTokens = resolvedLimits.maxTokens - totalTokens;
    if (result.tokens.length > remainingTokens) {
      sources.push({ kind, path, tokens: result.tokens.slice(0, remainingTokens) });
      totalTokens += remainingTokens;
      truncated = true;
      break;
    }

    sources.push({ kind, path, tokens: result.tokens });
    totalTokens += result.tokens.length;
  }

  return {
    sources,
    skipped,
    visitedFiles: state.visited,
    candidateFiles: state.candidates.length,
    truncated,
  };
}
