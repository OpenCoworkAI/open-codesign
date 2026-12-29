/**
 * Shared CJK-aware token and ASCII-equivalent byte estimator.
 *
 * Single unit contract across budgeting (`context-budget.ts`), runtime
 * compaction (`context-prune.ts`), history selection (`design-context.ts`),
 * and memory serialization (`memory.ts`):
 *
 *   1 token === 4 ASCII-equivalent bytes (`EQUIV_BYTES_PER_TOKEN = 4`)
 *
 * Character weights in ASCII-equivalent bytes:
 *   - Pure ASCII (<= 0x7F): 1 equiv-byte  (0.25 tok/char, exact parity with chars/4)
 *   - CJK / Kana / Hangul (Syllables + Jamo) / fullwidth: 6 equiv-bytes (1.5 tok/char)
 *   - Supplementary-plane surrogate pair (emoji / rare CJK Ext B+): 8 equiv-bytes (2.0 tok/cp)
 *   - Other non-ASCII (Cyrillic, Arabic, accented Latin, etc.): 3 equiv-bytes (0.75 tok/char)
 */

import type { AgentMessage } from '@earendil-works/pi-agent-core';
import type { AssistantMessage } from '@earendil-works/pi-ai';
import { estimateTokens as estimatePiTokens } from '@earendil-works/pi-coding-agent';

export const EQUIV_BYTES_PER_TOKEN = 4;
/** pi's estimate for one image (`estimateTokens` counts images as 1,200 tokens). */
export const IMAGE_TOKENS = 1_200;
export const IMAGE_EQUIV_BYTES = IMAGE_TOKENS * EQUIV_BYTES_PER_TOKEN;

const ASCII_WEIGHT = 1;
const OTHER_NON_ASCII_WEIGHT = 3;
const CJK_WEIGHT = 6;
const SURROGATE_PAIR_WEIGHT = 8;
const DEFAULT_MAX_HEADINGS_SUMMARY_EQUIV_BYTES = 480;

function isCjkOrWideChar(code: number): boolean {
  return (
    (code >= 0x1100 && code <= 0x11ff) || // Hangul Jamo
    (code >= 0x2e80 && code <= 0x303f) || // CJK radicals, symbols & punctuation
    (code >= 0x3040 && code <= 0x30ff) || // Hiragana & Katakana
    (code >= 0x3100 && code <= 0x31ff) || // Bopomofo, Hangul compat Jamo, Kanbun
    (code >= 0x3200 && code <= 0x4dbf) || // Enclosed CJK & CJK Ext A
    (code >= 0x4e00 && code <= 0x9fff) || // CJK Unified Ideographs
    (code >= 0xa960 && code <= 0xa97f) || // Hangul Jamo Extended-A
    (code >= 0xac00 && code <= 0xd7af) || // Hangul Syllables
    (code >= 0xd7b0 && code <= 0xd7ff) || // Hangul Jamo Extended-B
    (code >= 0xf900 && code <= 0xfaff) || // CJK Compatibility Ideographs
    (code >= 0xfe10 && code <= 0xfe6f) || // Vertical & CJK Compatibility Forms
    (code >= 0xff00 && code <= 0xffef) // Halfwidth & Fullwidth Forms
  );
}

function charStepWeight(text: string, index: number): { weight: number; step: number } {
  const code = text.charCodeAt(index);
  if (code <= 0x7f) return { weight: ASCII_WEIGHT, step: 1 };
  if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
    const next = text.charCodeAt(index + 1);
    if (next >= 0xdc00 && next <= 0xdfff) {
      return { weight: SURROGATE_PAIR_WEIGHT, step: 2 };
    }
  }
  if (isCjkOrWideChar(code)) return { weight: CJK_WEIGHT, step: 1 };
  return { weight: OTHER_NON_ASCII_WEIGHT, step: 1 };
}

/**
 * Estimates ASCII-equivalent byte length of a string (pure ASCII === `text.length`).
 */
export function estimateEquivBytes(text: string): number {
  let total = 0;
  for (let i = 0; i < text.length; ) {
    const { weight, step } = charStepWeight(text, i);
    total += weight;
    i += step;
  }
  return total;
}

/**
 * Estimates token count for text using CJK-aware equivalent bytes.
 * For pure ASCII, returns exact `Math.ceil(text.length / 4)`.
 */
export function estimateTextTokens(text: string): number {
  return Math.ceil(estimateEquivBytes(text) / EQUIV_BYTES_PER_TOKEN);
}

/**
 * Safely estimates ASCII-equivalent bytes of an arbitrary JSON-serializable value.
 * Falls back conservatively if the value contains circular references or cannot serialize.
 */
export function estimateValueEquivBytes(value: unknown, fallback = 8 * 1024 + 1): number {
  try {
    const serialized = JSON.stringify(value);
    return serialized === undefined ? 0 : estimateEquivBytes(serialized);
  } catch {
    return fallback;
  }
}

function estimateContentBlocksEquivBytes(content: unknown): number {
  if (typeof content === 'string') return estimateEquivBytes(content);
  if (!Array.isArray(content)) return 0;
  let total = 0;
  for (const rawBlock of content) {
    if (rawBlock === null || typeof rawBlock !== 'object') continue;
    const block = rawBlock as Record<string, unknown>;
    const type = block['type'];
    if (type === 'text' && typeof block['text'] === 'string') {
      total += estimateEquivBytes(block['text']);
    } else if (type === 'thinking' && typeof block['thinking'] === 'string') {
      total += estimateEquivBytes(block['thinking']);
    } else if (type === 'image' || type === 'image_url') {
      total += IMAGE_EQUIV_BYTES;
    } else if (type === 'toolCall') {
      const name = typeof block['name'] === 'string' ? block['name'] : '';
      const payload =
        'arguments' in block && block['arguments'] !== undefined
          ? block['arguments']
          : block['input'];
      total += estimateEquivBytes(name) + estimateValueEquivBytes(payload ?? null);
    } else {
      total += estimateValueEquivBytes(block, 0);
    }
  }
  return total;
}

function safePiTokens(message: AgentMessage): number {
  try {
    return estimatePiTokens(message);
  } catch {
    return 0;
  }
}

/**
 * CJK-aware token estimate for a single AgentMessage, taking `Math.max` with
 * pi-coding-agent's baseline estimator and opaque `nativeSearch.output` replay bytes.
 */
export function estimateMessageTokens(message: AgentMessage): number {
  const rec = message as unknown as Record<string, unknown>;
  let equivBytes = 0;
  switch (message.role) {
    case 'user':
    case 'custom':
    case 'toolResult': {
      equivBytes = estimateContentBlocksEquivBytes(rec['content']);
      break;
    }
    case 'assistant': {
      equivBytes = estimateContentBlocksEquivBytes(rec['content']);
      break;
    }
    default: {
      if (typeof rec['summary'] === 'string') {
        equivBytes = estimateEquivBytes(rec['summary']);
      } else if (typeof rec['command'] === 'string' || typeof rec['output'] === 'string') {
        equivBytes =
          (typeof rec['command'] === 'string' ? estimateEquivBytes(rec['command']) : 0) +
          (typeof rec['output'] === 'string' ? estimateEquivBytes(rec['output']) : 0);
      }
      break;
    }
  }
  const weightedTokens = Math.ceil(equivBytes / EQUIV_BYTES_PER_TOKEN);
  const native =
    message.role === 'assistant' ? (message as AssistantMessage).nativeSearch : undefined;
  const nativeTokens = native
    ? Math.ceil(estimateValueEquivBytes(native.output) / EQUIV_BYTES_PER_TOKEN)
    : 0;
  return Math.max(weightedTokens, safePiTokens(message), nativeTokens);
}

/**
 * Slices a string to at most `maxCodeUnits` UTF-16 code units without splitting
 * a surrogate pair (never leaves a trailing unpaired high surrogate).
 */
export function sliceCodePointsSafe(text: string, maxCodeUnits: number): string {
  const limit = Math.max(0, Math.floor(maxCodeUnits));
  if (limit === 0 || text.length === 0) return '';
  if (text.length <= limit) return text;
  let end = limit;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) {
    end -= 1;
  }
  return text.slice(0, end);
}

/**
 * Slices a string so the returned prefix fits within `maxEquivBytes`,
 * never splitting a UTF-16 surrogate pair.
 */
export function sliceToEquivBytes(text: string, maxEquivBytes: number): string {
  const limit = Math.max(0, Math.floor(maxEquivBytes));
  if (limit === 0 || text.length === 0) return '';
  let used = 0;
  let end = 0;
  while (end < text.length) {
    const { weight, step } = charStepWeight(text, end);
    if (used + weight > limit) break;
    used += weight;
    end += step;
  }
  return text.slice(0, end);
}

export interface OmittedMarkdownHeading {
  heading: string;
  /** 1-indexed line number in the source document. */
  line: number;
}

export interface TruncatedByLinesResult {
  text: string;
  truncated: boolean;
  /** Complete lines preserved (0 if line 1 itself had to be sliced). */
  keptLines: number;
  /** Total lines in the source text (including `lineNumberOffset`). */
  totalLines: number;
  /** 1-indexed first omitted (or partially omitted) line number for `view_range`. */
  nextLine: number;
  /** True when line 1 alone exceeded budget and had to be partially sliced. */
  partialFirstLine: boolean;
  /** Markdown headings found in the omitted tail (each title CJK- and surrogate-bounded). */
  omittedHeadings: OmittedMarkdownHeading[];
}

export interface TruncateTextOptions {
  /** 0-indexed offset of line 0 in the underlying file (e.g. if leading blank lines were trimmed). */
  lineNumberOffset?: number | undefined;
  /** Explicit total line count of the underlying file when known (matches `split('\n').length`). */
  sourceTotalLines?: number | undefined;
  maxHeadings?: number | undefined;
  /** Custom size metric (e.g. post-XML-escape equiv-bytes). Defaults to `estimateEquivBytes`. */
  measureEquivBytes?: ((text: string) => number) | undefined;
  /** Custom single-line slicer matching `measureEquivBytes`. Defaults to `sliceToEquivBytes`. */
  sliceToBudget?: ((text: string, maxEquivBytes: number) => string) | undefined;
}

/**
 * Linear-time ATX heading parser (`#`–`###` followed by whitespace, trimming
 * optional trailing closing `#` sequence). Avoids polynomial regex backtracking
 * on untrusted Markdown input.
 */
function parseMarkdownHeadingLine(trimmed: string): { level: string; title: string } | null {
  let hashCount = 0;
  while (hashCount < trimmed.length && hashCount < 4 && trimmed.charCodeAt(hashCount) === 0x23) {
    hashCount += 1;
  }
  if (hashCount === 0 || hashCount > 3 || hashCount >= trimmed.length) return null;
  const afterHashes = trimmed.charCodeAt(hashCount);
  if (afterHashes !== 0x20 && afterHashes !== 0x09) return null;

  let end = trimmed.length;
  while (end > hashCount && trimmed.charCodeAt(end - 1) <= 0x20) end -= 1;
  let trailingHashes = end;
  while (trailingHashes > hashCount && trimmed.charCodeAt(trailingHashes - 1) === 0x23) {
    trailingHashes -= 1;
  }
  if (trailingHashes < end) {
    end = trailingHashes;
  }
  const title = trimmed.slice(hashCount, end).trim();
  if (title.length === 0) return null;
  return { level: trimmed.slice(0, hashCount), title };
}

function scanOmittedMarkdownHeadings(
  lines: readonly string[],
  startIndex: number,
  lineNumberOffset: number,
  maxHeadings: number,
): OmittedMarkdownHeading[] {
  const headings: OmittedMarkdownHeading[] = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  // Track fence state across the kept prefix so code blocks straddling the cut
  // do not emit fake headings from inside fenced code.
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = (lines[i] ?? '').trimStart();
    const fenceMatch = /^(`{3,}|~{3,})(.*)$/.exec(trimmed);
    if (fenceMatch) {
      const seq = fenceMatch[1] ?? '';
      const rest = (fenceMatch[2] ?? '').trim();
      const marker = seq[0] ?? '';
      if (!inFence) {
        inFence = true;
        fenceChar = marker;
        fenceLen = seq.length;
      } else if (marker === fenceChar && seq.length >= fenceLen && rest.length === 0) {
        inFence = false;
        fenceChar = '';
        fenceLen = 0;
      }
      continue;
    }
    if (i < startIndex || inFence) continue;
    const parsed = parseMarkdownHeadingLine(trimmed);
    if (parsed === null) continue;
    const { level, title } = parsed;
    const boundedTitle =
      estimateEquivBytes(title) > 60 ? `${sliceToEquivBytes(title, 56).trimEnd()}…` : title;
    headings.push({
      heading: `${level} ${boundedTitle}`,
      line: lineNumberOffset + i + 1,
    });
    if (headings.length >= maxHeadings) break;
  }
  return headings;
}

/**
 * Scans Markdown `#`–`###` headings with 1-indexed line numbers while ignoring
 * headings inside fenced code blocks (backticks or tildes). Shared between
 * truncation footers and `DESIGN.md` artifact maps.
 */
export function scanMarkdownHeadings(
  source: string,
  opts: { startLine?: number | undefined; maxHeadings?: number | undefined } = {},
): OmittedMarkdownHeading[] {
  const lines = source.split('\n');
  const startLine = Math.max(1, Math.floor(opts.startLine ?? 1));
  const maxHeadings = Math.max(1, Math.floor(opts.maxHeadings ?? 16));
  return scanOmittedMarkdownHeadings(lines, startLine - 1, 0, maxHeadings);
}

/**
 * Formats a concise truncation footer with bounded omitted Markdown headings and
 * (when readable inside the workspace) either an exact `view_range` hint (only
 * when disk line alignment is verified) or a conservative `view(path)` hint.
 */
export function formatLineTruncationFooter(
  info: Omit<TruncatedByLinesResult, 'text'>,
  options: {
    label: string;
    viewPath?: string | undefined;
    /** When true (default), cite exact 1-indexed line bounds and `view_range`. Set false for reformatted/normalized sources. */
    exactRange?: boolean | undefined;
    reason?: string | undefined;
    /** Cap equiv-bytes spent listing omitted headings so CJK headings cannot blow the footer budget. */
    maxHeadingsEquivBytes?: number | undefined;
    measureEquivBytes?: ((text: string) => number) | undefined;
  },
): string {
  const reason = options.reason ?? 'to fit prompt budget';
  const exactRange = options.exactRange ?? true;
  const measure = options.measureEquivBytes ?? estimateEquivBytes;
  const lastKeptLine = info.nextLine - 1;

  const position = !exactRange
    ? 'trimmed'
    : info.partialFirstLine
      ? `truncated inside line ${info.nextLine} of ${info.totalLines}`
      : info.keptLines > 0
        ? `truncated after line ${lastKeptLine} of ${info.totalLines}`
        : `truncated at line ${info.nextLine} of ${info.totalLines}`;

  const parts: string[] = [`${options.label} ${position} ${reason}.`];

  const headingsBudget = Math.max(
    0,
    options.maxHeadingsEquivBytes ?? DEFAULT_MAX_HEADINGS_SUMMARY_EQUIV_BYTES,
  );
  if (headingsBudget > 0 && info.omittedHeadings.length > 0) {
    const fitted: string[] = [];
    let used = 0;
    for (const h of info.omittedHeadings) {
      const entry = exactRange ? `${h.heading} (L${h.line})` : h.heading;
      const entryCost = measure(entry) + (fitted.length > 0 ? 2 : 0);
      if (used + entryCost > headingsBudget) break;
      fitted.push(entry);
      used += entryCost;
    }
    if (fitted.length > 0) {
      const more =
        fitted.length < info.omittedHeadings.length
          ? ` (+${info.omittedHeadings.length - fitted.length} more)`
          : '';
      parts.push(`Omitted headings: ${fitted.join(', ')}${more}.`);
    }
  }

  if (options.viewPath) {
    if (exactRange) {
      const readHint =
        info.keptLines > 0 && !info.partialFirstLine
          ? `Do NOT re-read lines 1-${lastKeptLine}; if needed, call view("${options.viewPath}", view_range: [${info.nextLine}, -1]).`
          : `If needed, call view("${options.viewPath}", view_range: [${info.nextLine}, -1]).`;
      parts.push(readHint);
    } else {
      parts.push(`If needed, call view("${options.viewPath}").`);
    }
  }
  return `[${parts.join(' ')}]`;
}

/**
 * Truncates text to fit within `maxEquivBytes` at line boundaries when possible,
 * returning exact 1-indexed line offsets and omitted Markdown headings so callers
 * can emit precise `view(path, view_range: [nextLine, -1])` continuation hints.
 */
export function truncateTextByLines(
  rawText: string,
  maxEquivBytes: number,
  options?: TruncateTextOptions,
): TruncatedByLinesResult {
  const normalized = rawText.replace(/\r\n/g, '\n');
  const lines = normalized.length === 0 ? [] : normalized.split('\n');
  const offset = Math.max(0, options?.lineNumberOffset ?? 0);
  const totalLines = Math.max(options?.sourceTotalLines ?? 0, offset + lines.length);
  const limit = Math.max(0, Math.floor(maxEquivBytes));
  const measure = options?.measureEquivBytes ?? estimateEquivBytes;
  const slice = options?.sliceToBudget ?? sliceToEquivBytes;

  if (measure(normalized) <= limit) {
    return {
      text: normalized,
      truncated: false,
      keptLines: lines.length,
      totalLines,
      nextLine: offset + lines.length + 1,
      partialFirstLine: false,
      omittedHeadings: [],
    };
  }

  let used = 0;
  let keptLines = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    const sepWeight = i > 0 ? 1 : 0;
    const lineWeight = measure(line);
    if (used + sepWeight + lineWeight > limit) break;
    used += sepWeight + lineWeight;
    keptLines = i + 1;
  }

  const maxHeadings = options?.maxHeadings ?? 8;
  if (keptLines > 0) {
    const omittedHeadings = scanOmittedMarkdownHeadings(lines, keptLines, offset, maxHeadings);
    return {
      text: lines.slice(0, keptLines).join('\n'),
      truncated: true,
      keptLines,
      totalLines,
      nextLine: offset + keptLines + 1,
      partialFirstLine: false,
      omittedHeadings,
    };
  }

  // Line 1 alone exceeded `limit` — slice inside line 1 cleanly.
  const sliced = slice(lines[0] ?? '', limit);
  const omittedHeadings = scanOmittedMarkdownHeadings(lines, 1, offset, maxHeadings);
  return {
    text: sliced,
    truncated: true,
    keptLines: 0,
    totalLines,
    nextLine: offset + 1,
    partialFirstLine: true,
    omittedHeadings,
  };
}

/**
 * Truncates text at line boundaries so `keptText + footer` strictly fits within
 * `maxEquivBytes` (under `options.measureEquivBytes`, defaulting to `estimateEquivBytes`).
 */
export function truncateTextWithFooter(
  rawText: string,
  maxEquivBytes: number,
  buildFooter: (
    info: Omit<TruncatedByLinesResult, 'text'>,
    maxHeadingsEquivBytes: number,
  ) => string,
  options?: TruncateTextOptions,
): TruncatedByLinesResult {
  const normalized = rawText.replace(/\r\n/g, '\n');
  const limit = Math.max(0, Math.floor(maxEquivBytes));
  const measure = options?.measureEquivBytes ?? estimateEquivBytes;
  const slice = options?.sliceToBudget ?? sliceToEquivBytes;

  if (measure(normalized) <= limit) {
    return truncateTextByLines(normalized, limit, options);
  }

  // Bound the omitted-headings summary inside the footer so it never crowds out
  // the body or blows past `limit`.
  let headingsBudget = Math.min(DEFAULT_MAX_HEADINGS_SUMMARY_EQUIV_BYTES, Math.floor(limit * 0.25));
  const infoOf = (pass: TruncatedByLinesResult): Omit<TruncatedByLinesResult, 'text'> => ({
    truncated: true,
    keptLines: pass.keptLines,
    totalLines: pass.totalLines,
    nextLine: pass.nextLine,
    partialFirstLine: pass.partialFirstLine,
    omittedHeadings: pass.omittedHeadings,
  });

  let pass = truncateTextByLines(normalized, limit, options);
  let footer = buildFooter(infoOf(pass), headingsBudget);
  let bodyBudget = Math.max(0, limit - measure(footer) - 2);

  for (let attempt = 0; attempt < 3; attempt += 1) {
    pass = truncateTextByLines(normalized, bodyBudget, options);
    footer = buildFooter(infoOf(pass), headingsBudget);
    const combined = pass.text.length > 0 ? `${pass.text}\n\n${footer}` : footer;
    const measured = measure(combined);
    if (measured <= limit) {
      return { ...pass, text: combined };
    }
    // First shed heading summary if the footer itself is eating too much budget.
    if (headingsBudget > 0 && measure(footer) > Math.floor(limit * 0.45)) {
      headingsBudget = 0;
      footer = buildFooter(infoOf(pass), 0);
    }
    const nextBudget = Math.max(0, limit - measure(footer) - 2);
    if (nextBudget === bodyBudget && bodyBudget === 0) break;
    bodyBudget = Math.min(nextBudget, Math.max(0, bodyBudget - (measured - limit)));
  }

  // Final strict guarantee: drop heading summary if still over, and if even the
  // bare footer exceeds a tiny cap, slice it safely to `limit`.
  let finalFooter = buildFooter(infoOf(pass), 0);
  if (pass.text.length > 0 && measure(`${pass.text}\n\n${finalFooter}`) <= limit) {
    return { ...pass, text: `${pass.text}\n\n${finalFooter}` };
  }
  if (measure(finalFooter) > limit) {
    finalFooter = slice(finalFooter, limit);
  }
  return {
    ...pass,
    keptLines: 0,
    partialFirstLine: false,
    nextLine: Math.max(0, options?.lineNumberOffset ?? 0) + 1,
    text: finalFooter,
  };
}
