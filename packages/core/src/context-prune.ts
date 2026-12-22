/**
 * Safety-fuse context compaction for pi-agent-core's `transformContext` hook.
 * Runs before every LLM call, but it is not the primary memory system.
 *
 * Harness ownership:
 * - workspace files are the source of truth for artifact state;
 * - `buildDesignContextPack` chooses the compact history/brief sent to models;
 * - this file is only a last-mile fuse for runaway assistant/tool payloads.
 *
 * Evolution:
 *   - v1 (window): kept last N turns verbatim, stubbed older. Missed the
 *     dominant failure mode — a 9 MB `<artifact>` text dump sat inside the
 *     keep-verbatim window and shipped 3.97 M tokens.
 *   - v2 (windowless): stubbed every block over its cap regardless of
 *     position. Safe, but over-aggressive after the prompt OVERRIDE block
 *     eliminated the text-dump vector — the model's own latest str_replace
 *     new_str got summarized, so picking the next old_str required guessing.
 *   - v3: split behavior by block type (`assistant` prose capped everywhere,
 *     tool inputs/results capped outside `RECENT_WINDOW`).
 *   - v4 (this file):
 *        · Image-aware budgeting & compaction: `estimateBytes` counts each
 *          `type: 'image'` block at `IMAGE_ESTIMATED_BYTES` (matching
 *          `context-budget.ts`'s 1,200-token image estimate) rather than raw
 *          base64 byte length so a real PNG screenshot or user attachment does
 *          not falsely trigger `step=aggressive`. Aged-out `toolResult` images
 *          are dropped unconditionally, and recent `toolResult` images are
 *          capped (`MAX_RECENT_TOOL_IMAGES` in normal pass; latest 1 trailing
 *          image in aggressive pass).
 *        · Schema-preserving, container-bounded `toolCall` compaction:
 *          truncates oversized strings, arrays, and key-heavy objects in place
 *          while preserving core keys (`command`, `path`, etc.) instead of
 *          replacing arguments with `{ _summarized: true }` which can poison
 *          long-context models into emitting invalid tool arguments.
 *        · Total-byte-bounded trailing `toolResult` protection during
 *          `step=aggressive`: skips trailing `user` steer messages and shares
 *          `AGGRESSIVE_LATEST_TOOL_RESULT_BUDGET` newest-to-oldest within the
 *          first-pass recent window so fresh `view_range` slices survive
 *          without resurrecting older results or exceeding `firstSize`.
 */

import type { AgentMessage } from '@earendil-works/pi-agent-core';
import { type CoreLogger, NOOP_LOGGER } from './logger.js';

const TEXT_BLOCK_LIMIT = 8 * 1024;
const TOOL_INPUT_LIMIT = 24 * 1024;
const TOOL_RESULT_LIMIT = 8 * 1024;
const HARD_CAP_BYTES = 200_000;
const AGGRESSIVE_BLOCK_LIMIT = 2 * 1024;

/** Matches `context-budget.ts` (`IMAGE_TOKENS = 1_200` at 4 chars/token). */
const IMAGE_ESTIMATED_BYTES = 4_800;
const MAX_RECENT_TOOL_IMAGES = 2;
const MAX_AGGRESSIVE_TOOL_IMAGES = 1;

const COMPACT_TOOL_ARG_STRING_LIMIT = 256;
const COMPACT_TOOL_ARG_MAX_DEPTH = 6;
const COMPACT_TOOL_ARG_MAX_ARRAY_ITEMS = 6;
const COMPACT_TOOL_ARG_MAX_OBJECT_KEYS = 16;

const CORE_TOOL_ARG_KEYS = new Set([
  'command',
  'path',
  'insert_line',
  'view_range',
  'name',
  'slug',
  'mode',
  'title',
  'url',
  'id',
  'kind',
  'type',
]);

/**
 * Shared total text-byte budget preserved across the trailing `toolResult`
 * batch during `step=aggressive` (newest-to-oldest within `RECENT_WINDOW`).
 * Keeps brand-new `view_range` results readable without allowing parallel reads
 * to resurrect older results or blow past the aggressive cap.
 */
const AGGRESSIVE_LATEST_TOOL_RESULT_BUDGET = 24 * 1024;

interface CompactionStats {
  compactedBlocks: number;
  compactedBytes: number;
  droppedImageBytes: number;
  reasons: Set<string>;
}

function createCompactionStats(): CompactionStats {
  return { compactedBlocks: 0, compactedBytes: 0, droppedImageBytes: 0, reasons: new Set() };
}

function recordCompaction(
  stats: CompactionStats,
  reason: 'assistant_text' | 'tool_call_input' | 'tool_result_text' | 'tool_result_image',
  beforeBytes: number,
  afterBytes: number,
  rawImageBytes = 0,
): void {
  stats.compactedBlocks += 1;
  stats.compactedBytes += Math.max(0, beforeBytes - afterBytes);
  stats.droppedImageBytes += Math.max(0, rawImageBytes);
  stats.reasons.add(reason);
}

function statsForLog(stats: CompactionStats): Record<string, unknown> {
  return {
    compactedBlocks: stats.compactedBlocks,
    compactedBytes: stats.compactedBytes,
    ...(stats.droppedImageBytes > 0 ? { droppedImageBytes: stats.droppedImageBytes } : {}),
    reason: Array.from(stats.reasons).sort().join(','),
  };
}

/**
 * Count backwards from the end of the history. Each assistant or toolResult
 * message takes one slot, so a call and its result take two. User messages
 * take none. The first pass preserves tool payloads in these slots (up to
 * `MAX_RECENT_TOOL_IMAGES` images) while still capping assistant prose.
 */
const RECENT_WINDOW = 3;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isImageBlock(block: unknown): block is { type: 'image'; data?: unknown } {
  return isRecord(block) && block['type'] === 'image';
}

function safeJsonLength(value: unknown): number {
  try {
    return JSON.stringify(value ?? null).length;
  } catch {
    return 0;
  }
}

function estimateMessageBytes(m: AgentMessage): number {
  try {
    const raw = m as unknown as Record<string, unknown>;
    let wire: Record<string, unknown> = raw;
    // `toolResult.details` is local UI/debug metadata (e.g. preview.ts keeps a
    // duplicate `details.screenshot` data URL) and is never sent on the wire by
    // pi-ai. Counting it inflates `before` by megabytes and falsely trips
    // `step=aggressive` on every turn after a preview call.
    if (m.role === 'toolResult' && 'details' in raw) {
      const { details: _details, ...rest } = raw;
      wire = rest;
    }
    const content = wire['content'];
    if (Array.isArray(content) && content.some((b) => isImageBlock(b))) {
      let imageCount = 0;
      const strippedContent = content.map((block) => {
        if (!isImageBlock(block)) return block;
        imageCount += 1;
        return { type: 'image' };
      });
      return (
        JSON.stringify({ ...wire, content: strippedContent }).length +
        imageCount * IMAGE_ESTIMATED_BYTES
      );
    }
    return JSON.stringify(wire).length;
  } catch {
    /* circular or unserializable — ignore */
    return 0;
  }
}

function estimateBytes(messages: AgentMessage[]): number {
  let total = 0;
  for (const m of messages) {
    total += estimateMessageBytes(m);
  }
  return total;
}

function preview(text: string, maxChars = 80): string {
  const firstLine = text.split('\n')[0] ?? '';
  return firstLine.slice(0, maxChars);
}

function stubText(text: string, label: string, previewLimit = 80): string {
  return `[${label} — ${text.length}B, head: "${preview(text, previewLimit)}"]`;
}

function compactStringValue(text: string, stringLimit: number): string {
  if (text.length <= stringLimit) return text;
  const previewLimit = Math.min(80, Math.max(16, stringLimit - 45));
  const stub = stubText(text, 'prior argument truncated', previewLimit);
  // Never inflate short values (e.g. 65-120B paths or CSS selectors) with a longer stub.
  return stub.length < text.length ? stub : text;
}

function setOwnProperty(target: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    configurable: true,
    writable: true,
  });
}

function orderedObjectEntries(obj: Record<string, unknown>): Array<[string, unknown]> {
  const priority: Array<[string, unknown]> = [];
  const rest: Array<[string, unknown]> = [];
  for (const entry of Object.entries(obj)) {
    if (CORE_TOOL_ARG_KEYS.has(entry[0])) priority.push(entry);
    else rest.push(entry);
  }
  return [...priority, ...rest];
}

function compactToolCallValue(
  input: unknown,
  stringLimit: number,
  maxArrayItems: number,
  maxObjectKeys: number,
  maxDepth: number,
  depth: number,
  seen: WeakSet<object>,
): unknown {
  if (typeof input === 'string') {
    return compactStringValue(input, stringLimit);
  }
  if (input === null || typeof input !== 'object') {
    return input;
  }
  if (seen.has(input)) {
    return '[circular reference omitted]';
  }
  if (depth >= maxDepth) {
    return '[nested payload truncated]';
  }
  seen.add(input);
  try {
    if (Array.isArray(input)) {
      const limit = Math.min(input.length, maxArrayItems);
      const out: unknown[] = [];
      for (let i = 0; i < limit; i += 1) {
        out.push(
          compactToolCallValue(
            input[i],
            stringLimit,
            maxArrayItems,
            maxObjectKeys,
            maxDepth,
            depth + 1,
            seen,
          ),
        );
      }
      return out;
    }
    const ordered = orderedObjectEntries(input as Record<string, unknown>);
    const out: Record<string, unknown> = {};
    let kept = 0;
    for (const [key, value] of ordered) {
      if (!CORE_TOOL_ARG_KEYS.has(key) && kept >= maxObjectKeys) continue;
      setOwnProperty(
        out,
        key,
        compactToolCallValue(
          value,
          stringLimit,
          maxArrayItems,
          maxObjectKeys,
          maxDepth,
          depth + 1,
          seen,
        ),
      );
      kept += 1;
    }
    return out;
  } finally {
    seen.delete(input);
  }
}

function compactToByteBudget(input: unknown, toolLimit: number): unknown {
  if (typeof input === 'string') {
    const budget = Math.max(16, toolLimit - 80);
    return compactStringValue(input, budget);
  }
  if (Array.isArray(input)) {
    const out: unknown[] = [];
    let used = 2; // "[]"
    for (const item of input) {
      const sep = out.length > 0 ? 1 : 0;
      if (used + sep + 2 > toolLimit) break;
      const compacted = compactToolCallValue(item, 128, 2, 4, 3, 0, new WeakSet<object>([input]));
      const itemBytes = safeJsonLength(compacted) + sep;
      if (used + itemBytes > toolLimit) break;
      out.push(compacted);
      used += itemBytes;
    }
    return out;
  }
  if (isRecord(input)) {
    const out: Record<string, unknown> = {};
    let used = 2; // "{}"
    let keptCount = 0;
    for (const [key, value] of orderedObjectEntries(input)) {
      const sep = keptCount > 0 ? 1 : 0;
      // Minimum JSON entry `"a":0` is 5 bytes.
      if (used + sep + 5 > toolLimit) break;
      const compacted = compactToolCallValue(value, 128, 2, 4, 3, 0, new WeakSet<object>([input]));
      const entryBytes = safeJsonLength(key) + 1 + safeJsonLength(compacted) + sep;
      if (used + entryBytes > toolLimit) continue;
      setOwnProperty(out, key, compacted);
      used += entryBytes;
      keptCount += 1;
    }
    return out;
  }
  return input;
}

/**
 * Compact an oversized historical toolCall argument payload IN PLACE while
 * preserving the object's schema shape and core scalar fields (`command`,
 * `path`, `insert_line`, etc.) instead of replacing it with `{ _summarized: true }`.
 * Bounds strings, arrays, and key-heavy objects so the compacted output always
 * shrinks under `toolLimit`.
 */
function compactToolCallPayload(input: unknown, toolLimit: number): unknown {
  const firstPass = compactToolCallValue(
    input,
    COMPACT_TOOL_ARG_STRING_LIMIT,
    COMPACT_TOOL_ARG_MAX_ARRAY_ITEMS,
    COMPACT_TOOL_ARG_MAX_OBJECT_KEYS,
    COMPACT_TOOL_ARG_MAX_DEPTH,
    0,
    new WeakSet(),
  );
  if (safeJsonLength(firstPass) <= toolLimit) return firstPass;

  const tightPass = compactToolCallValue(input, 128, 2, 6, 3, 0, new WeakSet());
  if (safeJsonLength(tightPass) <= toolLimit) return tightPass;

  return compactToByteBudget(input, toolLimit);
}

function compactAssistant(
  m: AgentMessage,
  textLimit: number,
  toolLimit: number | null,
  stats: CompactionStats,
): AgentMessage {
  const original = m as unknown as {
    role: 'assistant';
    content?: Array<Record<string, unknown>>;
    nativeSearch?: unknown;
  };
  if (!Array.isArray(original.content)) return m;
  let changed = false;
  const nextContent = original.content.map((block) => {
    const type = block?.['type'];
    if (type === 'text') {
      const text = typeof block['text'] === 'string' ? (block['text'] as string) : '';
      if (text.length <= textLimit) return block;
      changed = true;
      const nextText = stubText(text, 'prior assistant output dropped');
      recordCompaction(stats, 'assistant_text', text.length, nextText.length);
      return { ...block, text: nextText };
    }
    if (type === 'toolCall' && toolLimit !== null) {
      // pi-ai's canonical ToolCall stores payload under `arguments`; keep
      // `input` fallback for legacy/Anthropic-shaped test fixtures.
      const payloadKey =
        'arguments' in block && block['arguments'] !== undefined ? 'arguments' : 'input';
      const input = block[payloadKey];
      const origBytes = safeJsonLength(input);
      if (origBytes <= toolLimit) return block;
      const nextInput = compactToolCallPayload(input, toolLimit);
      const nextBytes = safeJsonLength(nextInput);
      if (nextBytes >= origBytes) return block;
      changed = true;
      recordCompaction(stats, 'tool_call_input', origBytes, nextBytes);
      return {
        ...block,
        [payloadKey]: nextInput,
      };
    }
    return block;
  });
  const dropNative =
    original.nativeSearch !== undefined &&
    (changed || safeJsonLength(original.nativeSearch) > textLimit);
  if (!changed && !dropNative) return m;
  const next = { ...original, content: nextContent };
  // Opaque provider blocks cannot be truncated. Fall back to the compact text/tool representation.
  if (dropNative) delete next.nativeSearch;
  return next as unknown as AgentMessage;
}

function compactToolResult(
  m: AgentMessage,
  msgIdx: number,
  textLimit: number | null,
  keptImageKeys: ReadonlySet<string>,
  stats: CompactionStats,
): AgentMessage {
  const original = m as unknown as {
    role: 'toolResult';
    toolName?: unknown;
    content?: Array<{ type: string; text?: string; data?: unknown; mimeType?: string }>;
  };
  if (!Array.isArray(original.content)) return m;
  const toolName = typeof original.toolName === 'string' ? original.toolName : '';
  let changed = false;
  const nextContent = original.content.map((block, blockIdx) => {
    if (isImageBlock(block)) {
      if (keptImageKeys.has(`${msgIdx}:${blockIdx}`)) return block;
      changed = true;
      const dataLen = typeof block.data === 'string' ? block.data.length : 0;
      const nextText =
        toolName === 'preview'
          ? `[prior preview image dropped — ${dataLen}B, call preview() for current render]`
          : `[prior tool image dropped — ${dataLen}B]`;
      recordCompaction(stats, 'tool_result_image', IMAGE_ESTIMATED_BYTES, nextText.length, dataLen);
      return { type: 'text', text: nextText };
    }
    if (textLimit === null || block?.type !== 'text') return block;
    const text = typeof block.text === 'string' ? block.text : '';
    if (text.length <= textLimit) return block;
    changed = true;
    const nextText = stubText(text, 'tool result dropped — use view() for current state');
    recordCompaction(stats, 'tool_result_text', text.length, nextText.length);
    return { ...block, text: nextText };
  });
  if (!changed) return m;
  return { ...(original as object), content: nextContent } as unknown as AgentMessage;
}

/**
 * Index threshold (inclusive) — messages at or after this index are "recent"
 * and their tool payloads stay verbatim (subject to image count caps). Counts
 * assistant + toolResult roles from the tail; user messages are never a prune
 * target and do not consume window slots.
 */
function computeWindowStart(messages: AgentMessage[], windowTurns: number): number {
  if (windowTurns <= 0) return messages.length;
  let seen = 0;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const role = messages[i]?.role;
    if (role === 'assistant' || role === 'toolResult') {
      seen += 1;
      if (seen >= windowTurns) return i;
    }
  }
  return 0;
}

function selectKeptToolImageKeys(
  messages: AgentMessage[],
  minMessageIndex: number,
  maxImages: number,
  allowedMessageIndices?: ReadonlySet<number>,
): Set<string> {
  const kept = new Set<string>();
  if (maxImages <= 0) return kept;
  for (let i = messages.length - 1; i >= minMessageIndex; i -= 1) {
    if (allowedMessageIndices && !allowedMessageIndices.has(i)) continue;
    const m = messages[i];
    if (!m || m.role !== 'toolResult') continue;
    const content = (m as unknown as { content?: unknown }).content;
    if (!Array.isArray(content)) continue;
    for (let b = content.length - 1; b >= 0; b -= 1) {
      if (!isImageBlock(content[b])) continue;
      kept.add(`${i}:${b}`);
      if (kept.size >= maxImages) return kept;
    }
  }
  return kept;
}

function sumToolResultTextBytes(m: AgentMessage | undefined): number {
  if (!m || m.role !== 'toolResult') return 0;
  const content = (m as unknown as { content?: unknown }).content;
  if (!Array.isArray(content)) return 0;
  let total = 0;
  for (const block of content) {
    if (isRecord(block) && block['type'] === 'text' && typeof block['text'] === 'string') {
      total += block['text'].length;
    }
  }
  return total;
}

/**
 * Locate the trailing contiguous `toolResult` batch (skipping any trailing
 * `user` steer messages) within `[minIndex, messages.length)` from newest to
 * oldest, and allocate `AGGRESSIVE_LATEST_TOOL_RESULT_BUDGET` across them.
 */
function planAggressiveTrailingProtection(
  messages: AgentMessage[],
  minIndex: number,
): {
  trailingIndices: number[];
  textLimits: Map<number, number>;
  allowedImageIndices: Set<number>;
} {
  let cursor = messages.length - 1;
  while (cursor >= 0 && messages[cursor]?.role === 'user') {
    cursor -= 1;
  }
  const trailingIndices: number[] = [];
  while (cursor >= minIndex && messages[cursor]?.role === 'toolResult') {
    trailingIndices.push(cursor);
    cursor -= 1;
  }
  let remainingBudget = AGGRESSIVE_LATEST_TOOL_RESULT_BUDGET;
  const textLimits = new Map<number, number>();
  const allowedImageIndices = new Set<number>();
  for (const idx of trailingIndices) {
    allowedImageIndices.add(idx);
    const textBytes = sumToolResultTextBytes(messages[idx]);
    if (textBytes <= remainingBudget) {
      textLimits.set(idx, Math.max(AGGRESSIVE_BLOCK_LIMIT, textBytes));
      remainingBudget -= textBytes;
    } else {
      textLimits.set(idx, AGGRESSIVE_BLOCK_LIMIT);
    }
  }
  return { trailingIndices, textLimits, allowedImageIndices };
}

interface CapConfig {
  textLimit: number;
  toolInputLimitOld: number;
  toolResultLimitOld: number;
  toolInputLimitRecent: number | null;
  toolResultLimitRecent: number | null;
  windowStart: number;
  keptImageKeys: ReadonlySet<string>;
  perMessageToolResultLimits?: ReadonlyMap<number, number>;
}

function applyCaps(
  messages: AgentMessage[],
  cfg: CapConfig,
  stats: CompactionStats,
): AgentMessage[] {
  return messages.map((m, idx) => {
    const isRecent = idx >= cfg.windowStart;
    if (m.role === 'assistant') {
      return compactAssistant(
        m,
        cfg.textLimit,
        isRecent ? cfg.toolInputLimitRecent : cfg.toolInputLimitOld,
        stats,
      );
    }
    if (m.role === 'toolResult') {
      const overrideLimit = cfg.perMessageToolResultLimits?.get(idx);
      const limit =
        overrideLimit !== undefined
          ? overrideLimit
          : isRecent
            ? cfg.toolResultLimitRecent
            : cfg.toolResultLimitOld;
      return compactToolResult(m, idx, limit, cfg.keptImageKeys, stats);
    }
    return m;
  });
}

export function buildTransformContext(
  log: CoreLogger = NOOP_LOGGER,
  onAggressivePrune?: () => void,
): (messages: AgentMessage[], signal?: AbortSignal) => Promise<AgentMessage[]> {
  return async (messages, signal) => {
    if (signal?.aborted || messages.length === 0) return messages;

    const before = estimateBytes(messages);
    const firstWindowStart = computeWindowStart(messages, RECENT_WINDOW);
    const firstKeptImages = selectKeptToolImageKeys(
      messages,
      firstWindowStart,
      MAX_RECENT_TOOL_IMAGES,
    );
    const firstStats = createCompactionStats();
    const first = applyCaps(
      messages,
      {
        textLimit: TEXT_BLOCK_LIMIT,
        toolInputLimitOld: TOOL_INPUT_LIMIT,
        toolResultLimitOld: TOOL_RESULT_LIMIT,
        toolInputLimitRecent: null,
        toolResultLimitRecent: null,
        windowStart: firstWindowStart,
        keptImageKeys: firstKeptImages,
      },
      firstStats,
    );
    const firstSize = estimateBytes(first);

    if (firstStats.compactedBlocks > 0 || firstSize < before) {
      log.info('[context-prune] step=caps', {
        messages: messages.length,
        before,
        after: firstSize,
        textLimit: TEXT_BLOCK_LIMIT,
        toolInputLimit: TOOL_INPUT_LIMIT,
        toolResultLimit: TOOL_RESULT_LIMIT,
        window: RECENT_WINDOW,
        keptToolImages: firstKeptImages.size,
        ...statsForLog(firstStats),
      });
    }

    if (firstSize <= HARD_CAP_BYTES) return first;

    onAggressivePrune?.();

    const trailing = planAggressiveTrailingProtection(messages, firstWindowStart);
    const aggressiveKeptImages = selectKeptToolImageKeys(
      messages,
      firstWindowStart,
      MAX_AGGRESSIVE_TOOL_IMAGES,
      trailing.allowedImageIndices,
    );
    const aggressiveStats = createCompactionStats();
    const aggressive = applyCaps(
      messages,
      {
        textLimit: AGGRESSIVE_BLOCK_LIMIT,
        toolInputLimitOld: AGGRESSIVE_BLOCK_LIMIT,
        toolResultLimitOld: AGGRESSIVE_BLOCK_LIMIT,
        toolInputLimitRecent: AGGRESSIVE_BLOCK_LIMIT,
        toolResultLimitRecent: AGGRESSIVE_BLOCK_LIMIT,
        windowStart: messages.length,
        keptImageKeys: aggressiveKeptImages,
        perMessageToolResultLimits: trailing.textLimits,
      },
      aggressiveStats,
    );
    const aggressiveSize = estimateBytes(aggressive);
    log.warn('[context-prune] step=aggressive', {
      messages: messages.length,
      before,
      first: firstSize,
      after: aggressiveSize,
      blockLimit: AGGRESSIVE_BLOCK_LIMIT,
      trailingToolResults: trailing.trailingIndices.length,
      latestToolResultBudget: AGGRESSIVE_LATEST_TOOL_RESULT_BUDGET,
      keptToolImages: aggressiveKeptImages.size,
      ...statsForLog(aggressiveStats),
    });
    return aggressive;
  };
}
