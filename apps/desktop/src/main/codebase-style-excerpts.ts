import type { Dirent } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { IGNORED_DIRS } from './design-system-tokens';

export interface CodebaseStyleExcerptLimits {
  /** Maximum directory depth below `rootPath`. */
  maxDepth: number;
  /** Maximum regular files visited during the directory walk. */
  maxVisitedFiles: number;
  /** Maximum number of excerpt files returned. */
  maxFiles: number;
  /** Maximum UTF-8 bytes kept per file. */
  maxFileBytes: number;
  /** Maximum aggregate UTF-8 bytes across all excerpts. */
  maxTotalBytes: number;
}

export const DEFAULT_CODEBASE_STYLE_EXCERPT_LIMITS: CodebaseStyleExcerptLimits = {
  maxDepth: 6,
  maxVisitedFiles: 10_000,
  maxFiles: 8,
  maxFileBytes: 16_384,
  maxTotalBytes: 65_536,
};

export interface CodebaseStyleExcerpt {
  /** POSIX-style path relative to the scanned directory (never an absolute path). */
  relativePath: string;
  /** Bounded UTF-8 text excerpt. */
  content: string;
  /** Exact UTF-8 byte length of `content`. */
  bytes: number;
  /** True when the file content was truncated to fit per-file or aggregate byte caps. */
  truncated: boolean;
  /** Marker reminding callers that this excerpt is untrusted external repository content. */
  untrusted: true;
}

export interface CodebaseStyleExcerptsResult {
  /** Directory basename only (no absolute path). */
  directoryName: string;
  excerpts: CodebaseStyleExcerpt[];
  totalBytes: number;
  visitedFiles: number;
  /** True when the walk or excerpts hit any file-count or byte cap. */
  truncated: boolean;
}

const STYLE_EXTENSIONS = new Set(['.css', '.scss', '.less']);
const TEXT_THEME_EXTENSIONS = new Set([
  '.css',
  '.scss',
  '.less',
  '.js',
  '.jsx',
  '.ts',
  '.tsx',
  '.mjs',
  '.cjs',
  '.json',
  '.md',
  '.yaml',
  '.yml',
]);

const TAILWIND_CONFIG_RE = /^tailwind\.config\.(?:js|cjs|mjs|ts|mts|cts)$/i;
const THEME_OR_TOKEN_NAME_RE = /theme|token/i;
const PRIORITY_STYLE_NAME_RE =
  /^(?:globals?|variables?|tokens?|theme|index|app|main)\.(?:css|scss|less)$/i;
const EXCLUDED_ARTIFACT_RE =
  /(?:\.min\.(?:css|js)|\.map$|^package-lock\.json$|^yarn\.lock$|^pnpm-lock\.yaml$)/i;

const SECRET_SEGMENT_PATTERNS = [
  /^\.env(?:\.|$)/i,
  /\.(?:pem|key|p12|pfx|jks|keystore|crt|cer|der)$/i,
  /secret/i,
  /credential/i,
  /^id_(?:rsa|dsa|ecdsa|ed25519)/i,
  /^\.(?:npmrc|netrc|pypirc|aws|ssh|gnupg)$/i,
  /(?:^|[-_.])(?:private[-_]?key|api[-_]?key|auth[-_]?token|access[-_]?token|passwd|password)(?:[-_.]|$)/i,
];

function isSecretSegment(segment: string): boolean {
  return SECRET_SEGMENT_PATTERNS.some((pattern) => pattern.test(segment));
}

function isSecretRelativePath(relativePath: string): boolean {
  return relativePath.split('/').some((segment) => segment !== '' && isSecretSegment(segment));
}

function isWithinRoot(rootReal: string, candidateReal: string): boolean {
  const rel = relative(rootReal, candidateReal);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

/**
 * Re-verifies every path segment from `rootPath` down to `file` via `lstat`,
 * rejecting symlinks/junctions and any path whose canonical `realpath` escapes `rootReal`.
 */
async function verifySafeFile(rootPath: string, rootReal: string, file: string): Promise<boolean> {
  const rel = relative(rootPath, file);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return false;

  let current = rootPath;
  const segments = rel.split(sep).filter(Boolean);
  for (let i = 0; i < segments.length; i++) {
    current = join(current, segments[i] as string);
    let info: Awaited<ReturnType<typeof lstat>>;
    try {
      info = await lstat(current);
    } catch {
      return false;
    }
    if (info.isSymbolicLink()) return false;
    const isLast = i === segments.length - 1;
    if (isLast ? !info.isFile() : !info.isDirectory()) return false;
  }

  try {
    const realFile = await realpath(file);
    return isWithinRoot(rootReal, realFile);
  } catch {
    return false;
  }
}

function scoreStyleFile(relativePath: string, fileName: string, depth: number): number | null {
  if (isSecretRelativePath(relativePath) || EXCLUDED_ARTIFACT_RE.test(fileName)) return null;

  if (TAILWIND_CONFIG_RE.test(fileName)) return 100 - depth * 2;

  const ext = extname(fileName).toLowerCase();
  if (STYLE_EXTENSIONS.has(ext)) {
    let score = 50;
    if (THEME_OR_TOKEN_NAME_RE.test(fileName)) score += 30;
    else if (PRIORITY_STYLE_NAME_RE.test(fileName)) score += 20;
    return score - depth * 2;
  }

  if (fileName.toLowerCase() === 'package.json') {
    return depth === 0 ? 40 : 10 - depth;
  }

  if (THEME_OR_TOKEN_NAME_RE.test(fileName) && TEXT_THEME_EXTENSIONS.has(ext)) {
    return 75 - depth * 2;
  }

  return null;
}

interface CandidateExcerpt {
  fullPath: string;
  relativePath: string;
  fileName: string;
  score: number;
}

interface WalkState {
  candidates: CandidateExcerpt[];
  visited: number;
  truncated: boolean;
}

async function walkStyleFiles(
  rootPath: string,
  dir: string,
  depth: number,
  limits: CodebaseStyleExcerptLimits,
  state: WalkState,
): Promise<void> {
  let entries: Dirent<string>[];
  try {
    entries = await readdir(dir, { withFileTypes: true, encoding: 'utf8' });
  } catch {
    return;
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  for (const entry of entries) {
    if (state.truncated) return;
    if (entry.isSymbolicLink()) continue;

    if (entry.isDirectory()) {
      if (
        depth < limits.maxDepth &&
        !IGNORED_DIRS.has(entry.name) &&
        !isSecretSegment(entry.name)
      ) {
        await walkStyleFiles(rootPath, join(dir, entry.name), depth + 1, limits, state);
      }
      continue;
    }

    if (!entry.isFile()) continue;
    if (state.visited >= limits.maxVisitedFiles) {
      state.truncated = true;
      return;
    }
    state.visited += 1;

    const fullPath = join(dir, entry.name);
    const relativePath = relative(rootPath, fullPath).split(sep).join('/');
    const score = scoreStyleFile(relativePath, entry.name, depth);
    if (score !== null) {
      state.candidates.push({ fullPath, relativePath, fileName: entry.name, score });
    }
  }
}

function decodeUtf8Bounded(buf: Buffer, maxBytes: number): { text: string; bytes: number } {
  let end = Math.min(buf.length, maxBytes);
  if (end < buf.length) {
    let startOfLast = end;
    while (startOfLast > 0 && ((buf[startOfLast - 1] ?? 0) & 0xc0) === 0x80) {
      startOfLast -= 1;
    }
    if (startOfLast > 0) {
      const lead = buf[startOfLast - 1] ?? 0;
      const expectedLen =
        (lead & 0x80) === 0
          ? 1
          : (lead & 0xe0) === 0xc0
            ? 2
            : (lead & 0xf0) === 0xe0
              ? 3
              : (lead & 0xf8) === 0xf0
                ? 4
                : 1;
      if (startOfLast - 1 + expectedLen > end) {
        end = startOfLast - 1;
      }
    }
  }
  const slice = buf.subarray(0, end);
  return { text: slice.toString('utf8'), bytes: slice.byteLength };
}

function sanitizePackageJson(raw: string): string | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    const summary: Record<string, unknown> = {};
    if (typeof record['name'] === 'string') summary['name'] = record['name'];
    for (const key of ['dependencies', 'devDependencies', 'peerDependencies'] as const) {
      const value = record[key];
      if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
        summary[key] = value;
      }
    }
    return JSON.stringify(summary, null, 2);
  } catch {
    return null;
  }
}

async function readBoundedText(
  rootPath: string,
  rootReal: string,
  file: string,
  budget: number,
  isPackageJson: boolean,
): Promise<{ content: string; bytes: number; truncated: boolean } | null> {
  // For package.json, allow reading up to 64 KiB before sanitizing down to dependency metadata.
  const readCap = isPackageJson ? Math.max(budget, 65_536) : budget;
  let handle: Awaited<ReturnType<typeof open>> | null = null;
  try {
    handle = await open(file, 'r');
    const info = await handle.stat();
    if (!info.isFile()) return null;
    if (!(await verifySafeFile(rootPath, rootReal, file))) return null;

    if (isPackageJson && info.size > readCap) return null;

    const toRead = Math.min(info.size, readCap + 1);
    const buffer = Buffer.alloc(toRead);
    let offset = 0;
    while (offset < toRead) {
      const { bytesRead } = await handle.read(buffer, offset, toRead - offset, offset);
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    const readSlice = buffer.subarray(0, offset);
    // Skip binary files containing NUL bytes.
    if (readSlice.includes(0)) return null;

    if (isPackageJson) {
      if (readSlice.byteLength > readCap) return null;
      const sanitized = sanitizePackageJson(readSlice.toString('utf8'));
      if (sanitized === null) return null;
      const sanitizedBuf = Buffer.from(sanitized, 'utf8');
      const wasTruncated = sanitizedBuf.byteLength > budget;
      const bounded = decodeUtf8Bounded(sanitizedBuf, budget);
      return { content: bounded.text, bytes: bounded.bytes, truncated: wasTruncated };
    }

    const wasTruncated = info.size > budget || readSlice.byteLength > budget;
    const bounded = decodeUtf8Bounded(readSlice, budget);
    return { content: bounded.text, bytes: bounded.bytes, truncated: wasTruncated };
  } catch {
    return null;
  } finally {
    await handle?.close().catch(() => {});
  }
}

/**
 * Safely collects bounded, secret-filtered, relative-path style excerpts from a
 * user-approved directory for the main-process AI fallback flow.
 */
export async function collectCodebaseStyleExcerpts(
  rootPath: string,
  limits: Partial<CodebaseStyleExcerptLimits> = DEFAULT_CODEBASE_STYLE_EXCERPT_LIMITS,
): Promise<CodebaseStyleExcerptsResult> {
  const resolvedLimits: CodebaseStyleExcerptLimits = {
    ...DEFAULT_CODEBASE_STYLE_EXCERPT_LIMITS,
    ...limits,
  };

  const resolvedRoot = resolve(rootPath);
  const rootStat = await lstat(resolvedRoot);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new Error('Codebase directory must be a non-symlink directory');
  }
  const rootReal = await realpath(resolvedRoot);

  const state: WalkState = { candidates: [], visited: 0, truncated: false };
  await walkStyleFiles(resolvedRoot, resolvedRoot, 0, resolvedLimits, state);

  state.candidates.sort(
    (a, b) =>
      b.score - a.score ||
      (a.relativePath < b.relativePath ? -1 : a.relativePath > b.relativePath ? 1 : 0),
  );

  const excerpts: CodebaseStyleExcerpt[] = [];
  let totalBytes = 0;
  let truncated = state.truncated;

  for (const candidate of state.candidates) {
    if (excerpts.length >= resolvedLimits.maxFiles) {
      truncated = true;
      break;
    }
    const remainingTotal = resolvedLimits.maxTotalBytes - totalBytes;
    if (remainingTotal <= 0) {
      truncated = true;
      break;
    }

    if (!(await verifySafeFile(resolvedRoot, rootReal, candidate.fullPath))) {
      continue;
    }

    const perFileBudget = Math.min(resolvedLimits.maxFileBytes, remainingTotal);
    const read = await readBoundedText(
      resolvedRoot,
      rootReal,
      candidate.fullPath,
      perFileBudget,
      candidate.fileName.toLowerCase() === 'package.json',
    );
    if (read === null) continue;
    if (read.bytes === 0 && !read.truncated) continue;

    excerpts.push({
      relativePath: candidate.relativePath,
      content: read.content,
      bytes: read.bytes,
      truncated: read.truncated,
      untrusted: true,
    });
    totalBytes += read.bytes;
    if (read.truncated) truncated = true;
  }

  return {
    directoryName: basename(resolvedRoot) || 'workspace',
    excerpts,
    totalBytes,
    visitedFiles: state.visited,
    truncated,
  };
}
