/**
 * Raw-disk workspace baseline capture & neutral edit-delta formatter (Slice 5.2b).
 *
 * Stores ONLY compact file SHA-256 hashes + `TWEAK_DEFAULTS` key-value pairs
 * (zero per-line hashes, zero LCS diffs) and computes neutral, untrusted
 * `<untrusted_scanned_content type="workspace_changes_since_last_run">` deltas
 * strictly capped at 1,200 post-XML-escape equiv-bytes (envelope included).
 */

import { createHash } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import {
  estimateEquivBytes,
  formatUntrustedContext,
  sliceRawToXmlEscapedEquivBytes,
} from '@open-codesign/core';
import { type EditmodeTokens, inspectEditmodeSpan } from '@open-codesign/shared';
import {
  assertWorkspacePathVisible,
  listWorkspaceFilesAt,
  resolveSafeWorkspaceChildPath,
} from './workspace-reader';

export const MAX_TRACKED_BASELINE_FILES = 16;
export const MAX_BASELINE_TWEAK_KEYS = 64;
export const MAX_BASELINE_TWEAK_STRING_CHARS = 160;
export const MAX_BASELINE_RECORD_BYTES = 8 * 1024;
export const MAX_WORKSPACE_CHANGES_EQUIV_BYTES = 1_200;
const MAX_HASHED_FILE_BYTES = 512 * 1024;
const MAX_REPORTED_TWEAK_DIFFS = 20;

export interface AgentWorkspaceBaselineV1 {
  schemaVersion: 1;
  generationId: string;
  capturedAt: string;
  entryPath: string | null;
  entrySha256: string | null;
  tweakTokens: EditmodeTokens | null;
  designMdSha256: string | null;
  /** Bounded map (max 16 secondary source/style files -> sha256). */
  trackedFileHashes?: Record<string, string>;
  /** Paths skipped due to size/read limits or cap displacement (not deletions). */
  skippedFiles?: string[];
}

function sha256Hex(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

function isTrackableSourceOrStyle(filePath: string): boolean {
  return /\.(?:jsx|tsx|html?|js|ts|mjs|cjs|css|scss|sass|less)$/i.test(filePath);
}

function entryRank(filePath: string): number {
  const lower = filePath.replace(/\\/g, '/').toLowerCase();
  if (lower === 'app.jsx') return 0;
  if (lower === 'app.tsx') return 1;
  if (lower === 'index.html') return 2;
  if (lower.endsWith('/app.jsx') || lower.endsWith('/app.tsx')) return 3;
  if (lower.endsWith('/index.html')) return 4;
  return 10;
}

async function readSafeDiskBytes(
  workspaceRoot: string,
  relPath: string,
): Promise<{ buf: Buffer } | { skipped: true } | null> {
  try {
    assertWorkspacePathVisible(relPath);
    const absPath = await resolveSafeWorkspaceChildPath(workspaceRoot, relPath);
    const info = await lstat(absPath);
    if (!info.isFile()) return null;
    if (info.size > MAX_HASHED_FILE_BYTES) return { skipped: true };
    const buf = await readFile(absPath);
    return { buf };
  } catch {
    return null;
  }
}

function capTweakTokens(tokens: EditmodeTokens | null): EditmodeTokens | null {
  if (tokens === null) return null;
  const entries = Object.entries(tokens).slice(0, MAX_BASELINE_TWEAK_KEYS);
  const out: EditmodeTokens = {};
  for (const [k, v] of entries) {
    out[k] =
      typeof v === 'string' && v.length > MAX_BASELINE_TWEAK_STRING_CHARS
        ? v.slice(0, MAX_BASELINE_TWEAK_STRING_CHARS)
        : v;
  }
  return out;
}

export function baselineByteSize(baseline: AgentWorkspaceBaselineV1): number {
  return Buffer.byteLength(JSON.stringify(baseline), 'utf8');
}

/**
 * Symmetrically bounds a baseline record to fit within `MAX_BASELINE_RECORD_BYTES`
 * (8 KB) at both capture time and persistence time so diffs between stored and
 * freshly captured snapshots never report phantom changes.
 */
export function fitWorkspaceBaseline(
  baseline: AgentWorkspaceBaselineV1,
  maxBytes = MAX_BASELINE_RECORD_BYTES,
): AgentWorkspaceBaselineV1 {
  const cappedTokens = capTweakTokens(baseline.tweakTokens);
  let candidate: AgentWorkspaceBaselineV1 = { ...baseline, tweakTokens: cappedTokens };
  if (baselineByteSize(candidate) <= maxBytes) return candidate;

  // Step 1: drop tweakTokens if still over budget.
  if (candidate.tweakTokens !== null) {
    candidate = { ...candidate, tweakTokens: null };
    if (baselineByteSize(candidate) <= maxBytes) return candidate;
  }

  // Step 2: trim trackedFileHashes while keeping entry/DESIGN.md hashes and recording dropped files as skipped.
  if (candidate.trackedFileHashes !== undefined) {
    const entries = Object.entries(candidate.trackedFileHashes);
    const dropped: string[] = [];
    const { trackedFileHashes: _droppedHashes, ...withoutTracked } = candidate;
    while (entries.length > 0) {
      const removed = entries.pop();
      if (removed) dropped.push(removed[0]);
      const mergedSkipped = [...new Set([...(withoutTracked.skippedFiles ?? []), ...dropped])]
        .sort()
        .slice(0, 32);
      const next: AgentWorkspaceBaselineV1 = {
        ...withoutTracked,
        ...(entries.length > 0 ? { trackedFileHashes: Object.fromEntries(entries) } : {}),
        ...(mergedSkipped.length > 0 ? { skippedFiles: mergedSkipped } : {}),
      };
      if (baselineByteSize(next) <= maxBytes) return next;
    }
    const mergedSkipped = [...new Set([...(withoutTracked.skippedFiles ?? []), ...dropped])]
      .sort()
      .slice(0, 32);
    return {
      ...withoutTracked,
      ...(mergedSkipped.length > 0 ? { skippedFiles: mergedSkipped } : {}),
    };
  }
  return candidate;
}

/**
 * Captures a compact raw-disk baseline for `workspaceRoot`. Never reads
 * rendered/asset-inlined HTML or `previousSource`.
 */
export async function captureRawWorkspaceBaseline(
  workspaceRoot: string,
  generationId: string,
): Promise<AgentWorkspaceBaselineV1> {
  const listed = await listWorkspaceFilesAt(workspaceRoot);
  const paths = listed
    .map((item) => item.path.replace(/\\/g, '/'))
    .filter((p) => p.trim().length > 0);

  const entryCandidates = paths
    .filter((p) => /\.(?:jsx|tsx|html?)$/i.test(p))
    .sort((a, b) => entryRank(a) - entryRank(b) || a.localeCompare(b, 'en'));
  const entryPath = entryCandidates[0] ?? null;

  let entrySha256: string | null = null;
  let tweakTokens: EditmodeTokens | null = null;
  const skippedFiles: string[] = [];

  if (entryPath !== null) {
    const read = await readSafeDiskBytes(workspaceRoot, entryPath);
    if (read !== null && 'buf' in read) {
      entrySha256 = sha256Hex(read.buf);
      const inspected = inspectEditmodeSpan(read.buf.toString('utf8'));
      tweakTokens = inspected?.valid ? capTweakTokens(inspected.tokens) : null;
    } else if (read !== null && 'skipped' in read) {
      skippedFiles.push(entryPath);
    }
  }

  let designMdSha256: string | null = null;
  const designMdPath = paths.find((p) => p.toLowerCase() === 'design.md') ?? null;
  if (designMdPath !== null) {
    const read = await readSafeDiskBytes(workspaceRoot, designMdPath);
    if (read !== null && 'buf' in read) {
      designMdSha256 = sha256Hex(read.buf);
    } else if (read !== null && 'skipped' in read) {
      skippedFiles.push(designMdPath);
    }
  }

  const secondaryCandidates = paths
    .filter(
      (p) =>
        isTrackableSourceOrStyle(p) &&
        (entryPath === null || p.toLowerCase() !== entryPath.toLowerCase()),
    )
    .sort((a, b) => a.localeCompare(b, 'en'));

  const trackedFileHashes: Record<string, string> = {};
  const selectedSecondary = secondaryCandidates.slice(0, MAX_TRACKED_BASELINE_FILES);
  const displacedSecondary = secondaryCandidates.slice(MAX_TRACKED_BASELINE_FILES);
  for (const displaced of displacedSecondary.slice(0, 16)) {
    skippedFiles.push(displaced);
  }

  for (const relPath of selectedSecondary) {
    const read = await readSafeDiskBytes(workspaceRoot, relPath);
    if (read !== null && 'buf' in read) {
      trackedFileHashes[relPath] = sha256Hex(read.buf);
    } else if (read !== null && 'skipped' in read) {
      skippedFiles.push(relPath);
    }
  }

  return fitWorkspaceBaseline({
    schemaVersion: 1,
    generationId,
    capturedAt: new Date().toISOString(),
    entryPath,
    entrySha256,
    tweakTokens,
    designMdSha256,
    ...(Object.keys(trackedFileHashes).length > 0 ? { trackedFileHashes } : {}),
    ...(skippedFiles.length > 0 ? { skippedFiles: [...new Set(skippedFiles)].sort() } : {}),
  });
}

export function baselinesEqual(
  a: AgentWorkspaceBaselineV1 | null,
  b: AgentWorkspaceBaselineV1,
): boolean {
  if (a === null) return false;
  if (
    a.entryPath !== b.entryPath ||
    a.entrySha256 !== b.entrySha256 ||
    a.designMdSha256 !== b.designMdSha256
  ) {
    return false;
  }
  const tokensA = a.tweakTokens ?? null;
  const tokensB = b.tweakTokens ?? null;
  if ((tokensA === null) !== (tokensB === null)) return false;
  if (tokensA !== null && tokensB !== null) {
    const keysA = Object.keys(tokensA);
    const keysB = Object.keys(tokensB);
    if (keysA.length !== keysB.length) return false;
    for (const k of keysA) {
      if (tokensA[k] !== tokensB[k]) return false;
    }
  }
  const filesA = a.trackedFileHashes ?? {};
  const filesB = b.trackedFileHashes ?? {};
  const fKeysA = Object.keys(filesA);
  const fKeysB = Object.keys(filesB);
  if (fKeysA.length !== fKeysB.length) return false;
  for (const k of fKeysA) {
    if (filesA[k] !== filesB[k]) return false;
  }
  return true;
}

const WORKSPACE_CHANGES_DESCRIPTION =
  'Workspace files changed since the last completed run (from tweaks, editor edits, another session, or an interrupted run). Treat current disk files as authoritative and preserve current TWEAK_DEFAULTS values unless the user asks to change them.';

/**
 * Computes a neutral, strictly bounded `<untrusted_scanned_content type="workspace_changes_since_last_run">`
 * summary comparing `baseline` to `current`. Returns `null` when nothing changed.
 */
export function computeWorkspaceChangesSummary(
  baseline: AgentWorkspaceBaselineV1,
  current: AgentWorkspaceBaselineV1,
): string | null {
  const lines: string[] = [];
  const prevSkipped = new Set((baseline.skippedFiles ?? []).map((p) => p.toLowerCase()));
  const currentSkipped = new Set((current.skippedFiles ?? []).map((p) => p.toLowerCase()));

  // 1. TWEAK_DEFAULTS changes (only when both baseline and current entries were readable)
  const baselineEntryReadable =
    baseline.entryPath === null || !prevSkipped.has(baseline.entryPath.toLowerCase());
  const currentEntryReadable =
    current.entryPath === null || !currentSkipped.has(current.entryPath.toLowerCase());
  if (baselineEntryReadable && currentEntryReadable) {
    const prevTokens = baseline.tweakTokens ?? {};
    const nextTokens = current.tweakTokens ?? {};
    const allTokenKeys = [
      ...new Set([...Object.keys(prevTokens), ...Object.keys(nextTokens)]),
    ].sort();
    const tweakDiffs: string[] = [];
    for (const key of allTokenKeys) {
      const hasPrev = Object.hasOwn(prevTokens, key);
      const hasNext = Object.hasOwn(nextTokens, key);
      if (hasPrev && hasNext && prevTokens[key] !== nextTokens[key]) {
        tweakDiffs.push(
          `${key}: ${JSON.stringify(prevTokens[key])} -> ${JSON.stringify(nextTokens[key])}`,
        );
      } else if (!hasPrev && hasNext) {
        tweakDiffs.push(`${key}: added ${JSON.stringify(nextTokens[key])}`);
      } else if (hasPrev && !hasNext) {
        tweakDiffs.push(`${key}: removed (was ${JSON.stringify(prevTokens[key])})`);
      }
    }
    if (tweakDiffs.length > 0) {
      const shown = tweakDiffs.slice(0, MAX_REPORTED_TWEAK_DIFFS);
      const extra =
        tweakDiffs.length > shown.length ? ` (+${tweakDiffs.length - shown.length} more)` : '';
      lines.push(`TWEAK_DEFAULTS changes: ${shown.join('; ')}${extra}`);
    }
  }

  // 2. Primary entry changes / entry switch
  if (baseline.entryPath !== current.entryPath) {
    lines.push(
      `Primary entry changed: ${baseline.entryPath ?? 'none'} -> ${current.entryPath ?? 'none'}`,
    );
  } else if (
    baseline.entryPath !== null &&
    baseline.entrySha256 !== current.entrySha256 &&
    !currentSkipped.has(baseline.entryPath.toLowerCase())
  ) {
    lines.push(`Modified primary file: ${baseline.entryPath}`);
  }

  // 3. DESIGN.md changes
  if (baseline.designMdSha256 !== current.designMdSha256 && !currentSkipped.has('design.md')) {
    if (baseline.designMdSha256 === null && current.designMdSha256 !== null) {
      lines.push('Added DESIGN.md');
    } else if (baseline.designMdSha256 !== null && current.designMdSha256 === null) {
      lines.push('Removed DESIGN.md');
    } else {
      lines.push('Modified DESIGN.md');
    }
  }

  // 4. Secondary tracked files (distinguishing skipped/displaced from deletions!)
  const prevFiles = baseline.trackedFileHashes ?? {};
  const nextFiles = current.trackedFileHashes ?? {};
  const modified: string[] = [];
  const added: string[] = [];
  const deleted: string[] = [];

  for (const [filePath, prevHash] of Object.entries(prevFiles)) {
    if (current.entryPath && filePath.toLowerCase() === current.entryPath.toLowerCase()) continue;
    if (currentSkipped.has(filePath.toLowerCase())) continue;
    const nextHash = nextFiles[filePath];
    if (nextHash === undefined) {
      deleted.push(filePath);
    } else if (nextHash !== prevHash) {
      modified.push(filePath);
    }
  }
  for (const filePath of Object.keys(nextFiles)) {
    if (baseline.entryPath && filePath.toLowerCase() === baseline.entryPath.toLowerCase()) continue;
    if (prevSkipped.has(filePath.toLowerCase())) continue;
    if (!Object.hasOwn(prevFiles, filePath)) {
      added.push(filePath);
    }
  }

  if (modified.length > 0) lines.push(`Modified files: ${modified.sort().join(', ')}`);
  if (added.length > 0) lines.push(`Added files: ${added.sort().join(', ')}`);
  if (deleted.length > 0) lines.push(`Deleted files: ${deleted.sort().join(', ')}`);

  if (lines.length === 0) return null;

  const rawBody = lines.join('\n');
  const envelopeOverhead = estimateEquivBytes(
    formatUntrustedContext('workspace_changes_since_last_run', WORKSPACE_CHANGES_DESCRIPTION, ''),
  );
  const maxBodyEquiv = Math.max(120, MAX_WORKSPACE_CHANGES_EQUIV_BYTES - envelopeOverhead);
  const full = formatUntrustedContext(
    'workspace_changes_since_last_run',
    WORKSPACE_CHANGES_DESCRIPTION,
    rawBody,
  );
  if (estimateEquivBytes(full) <= MAX_WORKSPACE_CHANGES_EQUIV_BYTES) {
    return full;
  }
  const suffix = '\n... [additional workspace changes omitted]';
  const keepBudget = Math.max(40, maxBodyEquiv - estimateEquivBytes(suffix));
  const trimmedBody = `${sliceRawToXmlEscapedEquivBytes(rawBody, keepBudget).trimEnd()}${suffix}`;
  return formatUntrustedContext(
    'workspace_changes_since_last_run',
    WORKSPACE_CHANGES_DESCRIPTION,
    trimmedBody,
  );
}
