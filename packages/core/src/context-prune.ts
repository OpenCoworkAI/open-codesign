/**
 * Cache-friendly segmented context compaction for pi-agent-core's
 * `transformContext` hook. Runs before every LLM call, but it is not the
 * primary memory system.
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
 *     position. Safe, but over-aggressive — the model's own latest str_replace
 *     new_str got summarized, so picking the next old_str required guessing.
 *   - v3 (sliding window): capped assistant prose everywhere, and capped tool
 *     payloads outside a sliding `RECENT_WINDOW = 3`. Safe, but sliding the
 *     window on every turn mutated older messages in place, busting LLM KV
 *     prefix caches on almost every turn of a multi-turn run.
 *   - v4 (this file — segmented watermark compaction): keeps two frozen,
 *     monotonically advancing prefix boundaries (`compactedPrefixEnd` and
 *     `aggressivePrefixEnd`) plus checkpoint hysteresis (`lastCheckpointBytes`):
 *        · `assistant.content[*].text` (> 8 KB) and oversized `nativeSearch`
 *          metadata are still capped deterministically on first sight. Because
 *          a message is capped when first appended and never changes afterward,
 *          this guard is itself prefix-cache-stable.
 *        · Tool call payloads (`arguments` / legacy `input`) and tool results
 *          (text and old screenshots) are NOT touched while total wire-equivalent
 *          bytes stay below `softHighWaterBytes` (and raw inline image bytes
 *          stay below `maxInlineImageBytes`).
 *        · When the conversation crosses `softHighWaterBytes` (or raw image
 *          bytes exceed `maxInlineImageBytes`) and has grown by at least
 *          `checkpointGrowthBytes` since the previous checkpoint, a single
 *          segmented checkpoint advances `compactedPrefixEnd` to the start of
 *          `RECENT_WINDOW` (keeping the latest tool calls/results verbatim) and
 *          freezes that boundary. Subsequent turns append cleanly after the
 *          frozen prefix with 100% KV prefix stability until rearmed.
 *        · If total bytes still exceed `hardCapBytes` after a soft checkpoint,
 *          `aggressivePrefixEnd` advances at `AGGRESSIVE_BLOCK_LIMIT` (2 KB),
 *          preserving the single newest toolResult image when possible so the
 *          model can still inspect the screenshot it just requested, with a
 *          512 B fallback on older turns if many ~2 KB blocks still exceed cap.
 */

import type { AgentMessage } from '@earendil-works/pi-agent-core';
import { type CoreLogger, NOOP_LOGGER } from './logger.js';
import {
  estimateEquivBytes,
  estimateValueEquivBytes,
  IMAGE_EQUIV_BYTES,
  sliceCodePointsSafe,
  sliceToEquivBytes,
} from './token-estimate.js';

export const TEXT_BLOCK_LIMIT = 8 * 1024;
export const TOOL_INPUT_LIMIT = 24 * 1024;
export const TOOL_RESULT_LIMIT = 8 * 1024;
export const DEFAULT_SOFT_HIGH_WATER_BYTES = 120_000;
export const DEFAULT_RECLAIMABLE_TRIGGER_BYTES = 48_000;
export const DEFAULT_HARD_CAP_BYTES = 200_000;
/** Tiered ceilings for 128K–<400K context windows (40K soft / 80K hard, stays well under 200K pricing cliff). */
export const LARGE_WINDOW_SOFT_HIGH_WATER_BYTES = 160_000;
export const LARGE_WINDOW_HARD_CAP_BYTES = 320_000;
/** Tiered ceilings for >=400K / 1M context windows (60K soft / 16K reclaimable / 120K hard, stays under 200K cliff & context-rot zone). */
export const XL_WINDOW_SOFT_HIGH_WATER_BYTES = 240_000;
export const XL_WINDOW_RECLAIMABLE_TRIGGER_BYTES = 64_000;
export const XL_WINDOW_HARD_CAP_BYTES = 480_000;
export const AGGRESSIVE_BLOCK_LIMIT = 2 * 1024;
export const EXTREME_FALLBACK_BLOCK_LIMIT = 512;
export const DEFAULT_RECENT_WINDOW = 3;
export const DEFAULT_MAX_INLINE_IMAGE_BYTES = 4 * 1024 * 1024;

/**
 * Token-equivalent byte weight for inline image blocks (~1,200 tokens * 4 B/tok,
 * matching `token-estimate.ts` / `context-budget.ts`). Counting raw base64 PNG
 * strings (150–400 KB) as text bytes would falsely trip compaction after a
 * single vision `preview`. A separate `maxInlineImageBytes` guard bounds actual
 * serialized wire size.
 */
const IMAGE_BLOCK_EQUIV_BYTES = IMAGE_EQUIV_BYTES;
const MIN_HARD_CAP_BYTES = 8_000;
const MIN_SOFT_HIGH_WATER_BYTES = 4_000;
const MIN_CHECKPOINT_GROWTH_BYTES = 4_000;
const LARGE_WINDOW_TOKENS = 128_000;
const XL_WINDOW_TOKENS = 400_000;
const LARGE_AVAILABLE_BUDGET_BYTES = 384_000;
const XL_AVAILABLE_BUDGET_BYTES = 1_200_000;

export interface ContextPruneOptions {
  softHighWaterBytes?: number | undefined;
  hardCapBytes?: number | undefined;
  recentWindow?: number | undefined;
  /** Minimum growth in bytes after a checkpoint before rearming the next soft checkpoint. */
  checkpointGrowthBytes?: number | undefined;
  /** Minimum reclaimable bytes outside `recentWindow` that trigger a batched checkpoint even below `softHighWaterBytes`. */
  reclaimableTriggerBytes?: number | undefined;
  /** Maximum total raw serialized bytes of inline tool images before triggering a checkpoint. */
  maxInlineImageBytes?: number | undefined;
  /** Optional model context window (tokens) used when `availableBudgetBytes` is not provided. */
  contextWindowTokens?: number | undefined;
  /** Remaining conversation budget in bytes (after system prompt, tools, and output reserve). */
  availableBudgetBytes?: number | undefined;
  /** Called when a loaded `skill` toolResult has no remaining uncompacted copy in context, allowing future reload. */
  onSkillEvicted?: ((skillName: string) => void) | undefined;
  /** Called when a full-file `str_replace_based_edit_tool` `view` result has no remaining uncompacted copy in context, re-enabling a fresh full view. */
  onFileViewEvicted?: ((filePath: string) => void) | undefined;
}

export interface ResolvedPruneThresholds {
  hardCapBytes: number;
  softHighWaterBytes: number;
  reclaimableTriggerBytes: number;
  checkpointGrowthBytes: number;
  maxInlineImageBytes: number;
  recentWindow: number;
}

type CompactionReason =
  | 'assistant_text'
  | 'tool_call_input'
  | 'tool_result_text'
  | 'tool_result_image';

interface CompactionStats {
  compactedBlocks: number;
  compactedBytes: number;
  reasons: Set<CompactionReason>;
}

function createCompactionStats(): CompactionStats {
  return { compactedBlocks: 0, compactedBytes: 0, reasons: new Set() };
}

function recordCompaction(
  stats: CompactionStats,
  reason: CompactionReason,
  beforeBytes: number,
  afterBytes: number,
): void {
  stats.compactedBlocks += 1;
  stats.compactedBytes += Math.max(0, beforeBytes - afterBytes);
  stats.reasons.add(reason);
}

function statsForLog(stats: CompactionStats): Record<string, unknown> {
  return {
    compactedBlocks: stats.compactedBlocks,
    compactedBytes: stats.compactedBytes,
    reason: Array.from(stats.reasons).sort().join(','),
  };
}

function resolveWindowCeilings(options?: ContextPruneOptions): {
  hardCapCeiling: number;
  softCeiling: number;
  reclaimableCeiling: number;
} {
  const windowTokens = options?.contextWindowTokens;
  if (windowTokens !== undefined && windowTokens > 0) {
    if (windowTokens >= XL_WINDOW_TOKENS) {
      return {
        hardCapCeiling: XL_WINDOW_HARD_CAP_BYTES,
        softCeiling: XL_WINDOW_SOFT_HIGH_WATER_BYTES,
        reclaimableCeiling: XL_WINDOW_RECLAIMABLE_TRIGGER_BYTES,
      };
    }
    if (windowTokens >= LARGE_WINDOW_TOKENS) {
      return {
        hardCapCeiling: LARGE_WINDOW_HARD_CAP_BYTES,
        softCeiling: LARGE_WINDOW_SOFT_HIGH_WATER_BYTES,
        reclaimableCeiling: DEFAULT_RECLAIMABLE_TRIGGER_BYTES,
      };
    }
    return {
      hardCapCeiling: DEFAULT_HARD_CAP_BYTES,
      softCeiling: DEFAULT_SOFT_HIGH_WATER_BYTES,
      reclaimableCeiling: DEFAULT_RECLAIMABLE_TRIGGER_BYTES,
    };
  }

  const availBytes = options?.availableBudgetBytes;
  if (availBytes !== undefined && availBytes > 0) {
    if (availBytes >= XL_AVAILABLE_BUDGET_BYTES) {
      return {
        hardCapCeiling: XL_WINDOW_HARD_CAP_BYTES,
        softCeiling: XL_WINDOW_SOFT_HIGH_WATER_BYTES,
        reclaimableCeiling: XL_WINDOW_RECLAIMABLE_TRIGGER_BYTES,
      };
    }
    if (availBytes >= LARGE_AVAILABLE_BUDGET_BYTES) {
      return {
        hardCapCeiling: LARGE_WINDOW_HARD_CAP_BYTES,
        softCeiling: LARGE_WINDOW_SOFT_HIGH_WATER_BYTES,
        reclaimableCeiling: DEFAULT_RECLAIMABLE_TRIGGER_BYTES,
      };
    }
  }

  return {
    hardCapCeiling: DEFAULT_HARD_CAP_BYTES,
    softCeiling: DEFAULT_SOFT_HIGH_WATER_BYTES,
    reclaimableCeiling: DEFAULT_RECLAIMABLE_TRIGGER_BYTES,
  };
}

export function resolvePruneThresholds(options?: ContextPruneOptions): ResolvedPruneThresholds {
  const { hardCapCeiling, softCeiling, reclaimableCeiling } = resolveWindowCeilings(options);
  let derivedHardCap = hardCapCeiling;
  if (options?.availableBudgetBytes !== undefined && options.availableBudgetBytes > 0) {
    derivedHardCap = Math.min(
      hardCapCeiling,
      Math.max(MIN_HARD_CAP_BYTES, Math.floor(options.availableBudgetBytes * 0.85)),
    );
  } else if (options?.contextWindowTokens !== undefined && options.contextWindowTokens > 0) {
    // Without exact system/tool overhead, conservatively reserve 25% output + 20% overhead.
    const approxAvailableBytes = Math.floor(options.contextWindowTokens * 4 * 0.55);
    derivedHardCap = Math.min(hardCapCeiling, Math.max(MIN_HARD_CAP_BYTES, approxAvailableBytes));
  }

  const hardCapBytes =
    options?.hardCapBytes !== undefined ? Math.max(1, options.hardCapBytes) : derivedHardCap;

  const defaultSoft = Math.min(
    softCeiling,
    Math.max(MIN_SOFT_HIGH_WATER_BYTES, Math.floor(hardCapBytes * 0.6)),
  );
  const softHighWaterBytes =
    options?.softHighWaterBytes !== undefined
      ? Math.min(hardCapBytes, Math.max(1, options.softHighWaterBytes))
      : Math.min(hardCapBytes, defaultSoft);

  const defaultReclaimable = Math.min(
    reclaimableCeiling,
    Math.max(MIN_CHECKPOINT_GROWTH_BYTES, Math.floor(softHighWaterBytes * 0.4)),
  );
  const reclaimableTriggerBytes =
    options?.reclaimableTriggerBytes !== undefined
      ? Math.max(1, options.reclaimableTriggerBytes)
      : defaultReclaimable;

  const defaultGrowth = Math.max(
    MIN_CHECKPOINT_GROWTH_BYTES,
    Math.floor(softHighWaterBytes * 0.25),
  );
  const checkpointGrowthBytes =
    options?.checkpointGrowthBytes !== undefined
      ? Math.max(1, options.checkpointGrowthBytes)
      : Math.min(Math.max(1, hardCapBytes - softHighWaterBytes), defaultGrowth);

  const maxInlineImageBytes =
    options?.maxInlineImageBytes !== undefined
      ? Math.max(1, options.maxInlineImageBytes)
      : DEFAULT_MAX_INLINE_IMAGE_BYTES;

  const recentWindow = Math.max(0, options?.recentWindow ?? DEFAULT_RECENT_WINDOW);

  return {
    hardCapBytes,
    softHighWaterBytes,
    reclaimableTriggerBytes,
    checkpointGrowthBytes,
    maxInlineImageBytes,
    recentWindow,
  };
}

export function resolveSoftHighWaterBytes(options?: ContextPruneOptions): number {
  return resolvePruneThresholds(options).softHighWaterBytes;
}

function safeJsonLength(value: unknown, fallback = TEXT_BLOCK_LIMIT + 1): number {
  return estimateValueEquivBytes(value, fallback);
}

function imageBlockRawBytes(block: Record<string, unknown>): number {
  if (block['type'] === 'image' && typeof block['data'] === 'string') {
    return (block['data'] as string).length;
  }
  if (block['type'] === 'image_url') {
    const urlObj = block['image_url'];
    if (typeof urlObj === 'string') return urlObj.length;
    if (urlObj !== null && typeof urlObj === 'object') {
      const url = (urlObj as Record<string, unknown>)['url'];
      if (typeof url === 'string') return url.length;
    }
    return safeJsonLength(block, IMAGE_BLOCK_EQUIV_BYTES);
  }
  return 0;
}

function isImageBlock(block: unknown): block is Record<string, unknown> {
  if (block === null || typeof block !== 'object') return false;
  const type = (block as Record<string, unknown>)['type'];
  return type === 'image' || type === 'image_url';
}

interface ContextSizeMetrics {
  estimatedBytes: number;
  rawImageBytes: number;
}

function measureBlockArray(blocks: unknown[], countImagesForLimit: boolean): ContextSizeMetrics {
  let estimatedBytes = 2; // []
  let rawImageBytes = 0;
  for (const block of blocks) {
    if (isImageBlock(block)) {
      estimatedBytes += IMAGE_BLOCK_EQUIV_BYTES;
      if (countImagesForLimit) {
        rawImageBytes += imageBlockRawBytes(block);
      }
      continue;
    }
    estimatedBytes += safeJsonLength(block);
  }
  return { estimatedBytes, rawImageBytes };
}

function measureContext(messages: ReadonlyArray<AgentMessage>): ContextSizeMetrics {
  let estimatedBytes = 0;
  let rawImageBytes = 0;
  for (const m of messages) {
    if (m === null || typeof m !== 'object') continue;
    const rec = m as unknown as Record<string, unknown>;
    // `toolResult.details` is local UI/debug metadata (e.g. preview.ts keeps a
    // duplicate `details.screenshot` data URL) and is never sent on the wire by
    // pi-ai. Counting it inflates size by megabytes and falsely trips compaction.
    const hasDetails = m.role === 'toolResult' && 'details' in rec;
    const content = rec['content'];
    const hasImageBlock = Array.isArray(content) && content.some((b) => isImageBlock(b));

    if (hasDetails || hasImageBlock) {
      const { details: _details, content: _content, ...rest } = rec;
      estimatedBytes += safeJsonLength(rest);
      if (Array.isArray(content)) {
        const blockMetrics = measureBlockArray(content, m.role === 'toolResult');
        estimatedBytes += blockMetrics.estimatedBytes;
        rawImageBytes += blockMetrics.rawImageBytes;
      } else if (content !== undefined) {
        estimatedBytes += safeJsonLength(content);
      }
    } else {
      estimatedBytes += safeJsonLength(m);
    }
  }
  return { estimatedBytes, rawImageBytes };
}

export function estimateContextBytes(messages: ReadonlyArray<AgentMessage>): number {
  return measureContext(messages).estimatedBytes;
}

function preview(text: string): string {
  const firstLine = text.split('\n')[0] ?? '';
  return sliceCodePointsSafe(firstLine, 80);
}

function stubText(text: string, label: string): string {
  return `[${label} — ${text.length}B, head: "${preview(text)}"]`;
}

function compactAssistant(
  m: AgentMessage,
  textLimit: number,
  toolLimit: number | null,
  stats: CompactionStats,
): AgentMessage {
  const original = m as unknown as {
    role: 'assistant';
    content?: Array<unknown>;
    nativeSearch?: unknown;
  };
  if (!Array.isArray(original.content)) return m;
  let changed = false;
  const nextContent = original.content.map((rawBlock) => {
    if (rawBlock === null || typeof rawBlock !== 'object') return rawBlock;
    const block = rawBlock as Record<string, unknown>;
    const type = block['type'];
    if (type === 'text') {
      const text = typeof block['text'] === 'string' ? (block['text'] as string) : '';
      const origEquiv = estimateEquivBytes(text);
      if (origEquiv <= textLimit) return rawBlock;
      changed = true;
      const nextText = stubText(text, 'prior assistant output dropped');
      recordCompaction(stats, 'assistant_text', origEquiv, estimateEquivBytes(nextText));
      return { ...block, text: nextText };
    }
    if (type === 'toolCall' && toolLimit !== null) {
      // pi-ai's canonical ToolCall stores payload under `arguments`; keep
      // `input` fallback for legacy/Anthropic-shaped test fixtures.
      const payloadKey =
        'arguments' in block && block['arguments'] !== undefined ? 'arguments' : 'input';
      const input = block[payloadKey];
      let origBytes = 0;
      let head = '';
      try {
        const serialized = JSON.stringify(input ?? null);
        origBytes = estimateEquivBytes(serialized);
        head = sliceCodePointsSafe(serialized, 80);
      } catch {
        origBytes = toolLimit + 1;
        head = '[unserializable payload]';
      }
      if (origBytes <= toolLimit) return rawBlock;
      changed = true;
      const nextInput = { _summarized: true, _origBytes: origBytes, _preview: head };
      const nextBytes = safeJsonLength(nextInput, 64);
      recordCompaction(stats, 'tool_call_input', origBytes, nextBytes);
      return {
        ...block,
        [payloadKey]: nextInput,
      };
    }
    return rawBlock;
  });
  const dropNative =
    original.nativeSearch !== undefined &&
    (changed || safeJsonLength(original.nativeSearch, textLimit + 1) > textLimit);
  if (!changed && !dropNative) return m;
  const next = { ...original, content: nextContent };
  // Opaque provider blocks cannot be truncated. Fall back to the compact text/tool representation.
  if (dropNative) delete next.nativeSearch;
  return next as unknown as AgentMessage;
}

function loadedSkillNameOf(m: AgentMessage | undefined): string | null {
  if (m === undefined || m.role !== 'toolResult') return null;
  const rec = m as unknown as { toolName?: unknown; details?: unknown };
  if (rec.toolName !== 'skill') return null;
  const details = rec.details;
  if (details === null || typeof details !== 'object') return null;
  const name = (details as Record<string, unknown>)['name'];
  const status = (details as Record<string, unknown>)['status'];
  if (typeof name !== 'string' || name.length === 0) return null;
  if (status !== undefined && status !== 'loaded') return null;
  return name;
}

function viewedFullFilePathOf(m: AgentMessage | undefined): string | null {
  if (m === undefined || m.role !== 'toolResult') return null;
  const rec = m as unknown as { toolName?: unknown; details?: unknown };
  if (rec.toolName !== 'str_replace_based_edit_tool') return null;
  const details = rec.details;
  if (details === null || typeof details !== 'object') return null;
  const detailsRec = details as Record<string, unknown>;
  if (detailsRec['command'] !== 'view') return null;
  const filePath = detailsRec['path'];
  if (typeof filePath !== 'string' || filePath.length === 0) return null;
  const result = detailsRec['result'];
  if (result === null || typeof result !== 'object') return null;
  const resultRec = result as Record<string, unknown>;
  // On-demand visual image views participate in `onFileViewEvicted` so the model
  // can re-inspect a reference image after earlier copies are compacted out.
  if (resultRec['visualAttached'] === true) return filePath;
  if (typeof resultRec['numLines'] !== 'number') return null;
  if (resultRec['viewRange'] !== undefined) return null;
  if (resultRec['summarized'] === true) return null;
  if (resultRec['entries'] !== undefined) return null;
  if (resultRec['binaryImage'] === true) return null;
  return filePath;
}

function stripLeadingFrontmatter(text: string): string {
  const match = /^---\r?\n[\s\S]*?\r?\n---\r?\n*/.exec(text);
  return match ? text.slice(match[0].length) : text;
}

function compactTailSkillToBudget(
  m: AgentMessage,
  skillName: string,
  maxEquivBytes: number,
  stats: CompactionStats,
): AgentMessage {
  const original = m as unknown as {
    role: 'toolResult';
    content?: Array<unknown>;
  };
  if (!Array.isArray(original.content)) return m;
  let changed = false;
  const suffix = `\n...[skill "${skillName}" truncated to fit context budget — call skill("${skillName}") again to reload]`;
  const keepEquiv = Math.max(120, maxEquivBytes - estimateEquivBytes(suffix));
  const nextContent = original.content.map((rawBlock) => {
    if (rawBlock === null || typeof rawBlock !== 'object') return rawBlock;
    const block = rawBlock as Record<string, unknown>;
    if (block['type'] !== 'text') return rawBlock;
    const text = typeof block['text'] === 'string' ? (block['text'] as string) : '';
    const origEquiv = estimateEquivBytes(text);
    if (origEquiv <= maxEquivBytes) return rawBlock;
    changed = true;
    const body = stripLeadingFrontmatter(text).trimStart();
    const source = body.length > 0 ? body : text;
    const nextText =
      estimateEquivBytes(source) <= maxEquivBytes
        ? source
        : `${sliceToEquivBytes(source, keepEquiv).trimEnd()}${suffix}`;
    recordCompaction(stats, 'tool_result_text', origEquiv, estimateEquivBytes(nextText));
    return { ...block, text: nextText };
  });
  if (!changed) return m;
  return { ...(original as object), content: nextContent } as unknown as AgentMessage;
}

const DEFAULT_DROPPED_IMAGE_STUB =
  '[prior tool image dropped — use view() or text-only preview if needed]';
const MAX_IMAGE_EVICTION_STUB_EQUIV_BYTES = 320;

function viewportLabel(width: number): 'mobile' | 'tablet' | 'desktop' {
  if (width <= 480) return 'mobile';
  if (width <= 900) return 'tablet';
  return 'desktop';
}

function imageEvictionStubOf(m: AgentMessage): string {
  if (m.role !== 'toolResult') return DEFAULT_DROPPED_IMAGE_STUB;
  const rec = m as unknown as Record<string, unknown>;
  const toolName = rec['toolName'];
  const details = rec['details'];
  if (toolName === 'preview' && details !== null && typeof details === 'object') {
    const d = details as Record<string, unknown>;
    const path = typeof d['path'] === 'string' && d['path'].length > 0 ? d['path'] : null;
    const viewport =
      d['viewport'] !== null &&
      typeof d['viewport'] === 'object' &&
      typeof (d['viewport'] as Record<string, unknown>)['width'] === 'number' &&
      typeof (d['viewport'] as Record<string, unknown>)['height'] === 'number'
        ? (d['viewport'] as { width: number; height: number })
        : null;
    const ok = typeof d['ok'] === 'boolean' ? d['ok'] : null;
    const consoleCount = Array.isArray(d['consoleErrors']) ? d['consoleErrors'].length : null;
    const assetCount = Array.isArray(d['assetErrors']) ? d['assetErrors'].length : null;
    const layoutCount = Array.isArray(d['layoutIssues']) ? d['layoutIssues'].length : 0;
    const steps = Array.isArray(d['steps']) ? d['steps'] : null;
    const failedSteps =
      steps !== null
        ? steps.filter(
            (s) =>
              s !== null && typeof s === 'object' && (s as Record<string, unknown>)['ok'] === false,
          ).length
        : 0;
    if (ok !== null || path !== null || viewport !== null) {
      const targetParts = [
        ...(path ? [path] : []),
        ...(viewport
          ? [`${viewport.width}x${viewport.height} (${viewportLabel(viewport.width)})`]
          : []),
      ];
      const statusParts: string[] = [];
      if (ok !== null) statusParts.push(ok ? 'ok' : 'failed');
      if (consoleCount !== null) statusParts.push(`${consoleCount} console errors`);
      if (assetCount !== null) statusParts.push(`${assetCount} asset errors`);
      if (layoutCount > 0) {
        statusParts.push(`${layoutCount} layout ${layoutCount === 1 ? 'issue' : 'issues'}`);
      }
      if (failedSteps > 0) {
        statusParts.push(`${failedSteps} failed ${failedSteps === 1 ? 'step' : 'steps'}`);
      }
      const prefix =
        targetParts.length > 0
          ? `[prior preview image dropped — ${targetParts.join(' ')}: `
          : '[prior preview image dropped — ';
      const full = `${prefix}${statusParts.join(', ')}]`;
      return estimateEquivBytes(full) <= MAX_IMAGE_EVICTION_STUB_EQUIV_BYTES
        ? full
        : `${sliceToEquivBytes(full, MAX_IMAGE_EVICTION_STUB_EQUIV_BYTES - 4).trimEnd()}...]`;
    }
  }
  if (
    toolName === 'str_replace_based_edit_tool' &&
    details !== null &&
    typeof details === 'object'
  ) {
    const d = details as Record<string, unknown>;
    const filePath = typeof d['path'] === 'string' && d['path'].length > 0 ? d['path'] : null;
    const res =
      d['result'] !== null && typeof d['result'] === 'object'
        ? (d['result'] as Record<string, unknown>)
        : null;
    if (d['command'] === 'view' && filePath !== null && res?.['visualAttached'] === true) {
      const width = typeof res['width'] === 'number' ? res['width'] : null;
      const height = typeof res['height'] === 'number' ? res['height'] : null;
      const mimeType = typeof res['mimeType'] === 'string' ? res['mimeType'] : null;
      const metaParts = [
        ...(width !== null && height !== null ? [`${width}x${height}`] : []),
        ...(mimeType !== null ? [mimeType] : []),
      ];
      const metaSuffix = metaParts.length > 0 ? ` (${metaParts.join(', ')})` : '';
      const full = `[prior viewed image dropped — ${filePath}${metaSuffix}; call view("${filePath}") to re-inspect]`;
      return estimateEquivBytes(full) <= MAX_IMAGE_EVICTION_STUB_EQUIV_BYTES
        ? full
        : `${sliceToEquivBytes(full, MAX_IMAGE_EVICTION_STUB_EQUIV_BYTES - 4).trimEnd()}...]`;
    }
  }
  return DEFAULT_DROPPED_IMAGE_STUB;
}

function compactToolResult(
  m: AgentMessage,
  limit: number | null,
  dropImages: boolean,
  stats: CompactionStats,
): AgentMessage {
  if (limit === null && !dropImages) return m;
  const original = m as unknown as {
    role: 'toolResult';
    content?: Array<unknown>;
  };
  if (!Array.isArray(original.content)) return m;
  const skillName = loadedSkillNameOf(m);
  const viewedFilePath = skillName === null ? viewedFullFilePathOf(m) : null;
  const droppedImageStub = dropImages ? imageEvictionStubOf(m) : DEFAULT_DROPPED_IMAGE_STUB;
  let changed = false;
  const nextContent = original.content.map((rawBlock) => {
    if (rawBlock === null || typeof rawBlock !== 'object') return rawBlock;
    const block = rawBlock as Record<string, unknown>;
    const type = block['type'];
    if (type === 'text' && limit !== null) {
      const text = typeof block['text'] === 'string' ? (block['text'] as string) : '';
      const origEquiv = estimateEquivBytes(text);
      if (origEquiv <= limit) return rawBlock;
      changed = true;
      const nextText =
        skillName !== null
          ? `[skill "${skillName}" dropped (${text.length}B) — call skill("${skillName}") again if needed]`
          : viewedFilePath !== null
            ? `[file "${viewedFilePath}" view dropped (${text.length}B) — call view("${viewedFilePath}") or view("${viewedFilePath}", view_range: [start, end]) if needed]`
            : stubText(text, 'tool result dropped — use view() for current state');
      recordCompaction(stats, 'tool_result_text', origEquiv, estimateEquivBytes(nextText));
      return { ...block, text: nextText };
    }
    if (dropImages && isImageBlock(block)) {
      changed = true;
      const nextText = droppedImageStub;
      recordCompaction(
        stats,
        'tool_result_image',
        IMAGE_BLOCK_EQUIV_BYTES,
        estimateEquivBytes(nextText),
      );
      return { type: 'text', text: nextText };
    }
    return rawBlock;
  });
  if (!changed) return m;
  return { ...(original as object), content: nextContent } as unknown as AgentMessage;
}

function hasToolResultImage(m: AgentMessage | undefined): boolean {
  if (m === undefined || m.role !== 'toolResult') return false;
  const content = (m as unknown as { content?: unknown }).content;
  return Array.isArray(content) && content.some((b) => isImageBlock(b));
}

function toolResultRawImageBytes(m: AgentMessage | undefined): number {
  if (m === undefined || m.role !== 'toolResult') return 0;
  const content = (m as unknown as { content?: unknown }).content;
  if (!Array.isArray(content)) return 0;
  let bytes = 0;
  for (const block of content) {
    if (isImageBlock(block)) {
      bytes += imageBlockRawBytes(block);
    }
  }
  return bytes;
}

/**
 * Index threshold (inclusive) — messages at or after this index are "recent"
 * and their tool payloads stay verbatim when a soft checkpoint fires. Counts
 * assistant + toolResult roles from the tail; user messages are never a prune
 * target and do not consume window slots.
 */
function computeWindowStart(messages: ReadonlyArray<AgentMessage>, windowTurns: number): number {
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

interface FrozenBoundaries {
  compactedPrefixEnd: number;
  aggressivePrefixEnd: number;
  extremePrefixEnd: number;
}

function compactMessageAtIndex(
  m: AgentMessage,
  idx: number,
  boundaries: FrozenBoundaries,
  preserveImageAtIndex: number,
  stats: CompactionStats,
): AgentMessage {
  if (idx < boundaries.extremePrefixEnd) {
    if (m.role === 'assistant') {
      return compactAssistant(m, EXTREME_FALLBACK_BLOCK_LIMIT, EXTREME_FALLBACK_BLOCK_LIMIT, stats);
    }
    if (m.role === 'toolResult') {
      return compactToolResult(
        m,
        EXTREME_FALLBACK_BLOCK_LIMIT,
        idx !== preserveImageAtIndex,
        stats,
      );
    }
    return m;
  }

  if (idx < boundaries.aggressivePrefixEnd) {
    if (m.role === 'assistant') {
      return compactAssistant(m, AGGRESSIVE_BLOCK_LIMIT, AGGRESSIVE_BLOCK_LIMIT, stats);
    }
    if (m.role === 'toolResult') {
      return compactToolResult(m, AGGRESSIVE_BLOCK_LIMIT, idx !== preserveImageAtIndex, stats);
    }
    return m;
  }

  if (idx < boundaries.compactedPrefixEnd) {
    if (m.role === 'assistant') {
      return compactAssistant(m, TEXT_BLOCK_LIMIT, TOOL_INPUT_LIMIT, stats);
    }
    if (m.role === 'toolResult') {
      return compactToolResult(m, TOOL_RESULT_LIMIT, idx !== preserveImageAtIndex, stats);
    }
    return m;
  }

  // Outside frozen compacted prefixes: only guard runaway assistant prose / nativeSearch.
  if (m.role === 'assistant') {
    return compactAssistant(m, TEXT_BLOCK_LIMIT, null, stats);
  }
  return m;
}

function projectMessages(
  messages: AgentMessage[],
  boundaries: FrozenBoundaries,
  preserveImageAtIndex: number,
  recordStatsFromIndex: number,
): { messages: AgentMessage[]; stats: CompactionStats } {
  const stats = createCompactionStats();
  const ignoredStats = createCompactionStats();
  const out = messages.map((m, idx) =>
    compactMessageAtIndex(
      m,
      idx,
      boundaries,
      preserveImageAtIndex,
      idx >= recordStatsFromIndex ? stats : ignoredStats,
    ),
  );
  return { messages: out, stats };
}

function longestMatchingPrefix(
  prev: ReadonlyArray<AgentMessage>,
  next: ReadonlyArray<AgentMessage>,
): number {
  const max = Math.min(prev.length, next.length);
  let i = 0;
  while (i < max && prev[i] === next[i]) {
    i += 1;
  }
  return i;
}

export function buildTransformContext(
  log: CoreLogger = NOOP_LOGGER,
  onAggressivePrune?: () => void,
  options?: ContextPruneOptions,
): (messages: AgentMessage[], signal?: AbortSignal) => Promise<AgentMessage[]> {
  const {
    hardCapBytes,
    softHighWaterBytes,
    reclaimableTriggerBytes,
    checkpointGrowthBytes,
    maxInlineImageBytes,
    recentWindow,
  } = resolvePruneThresholds(options);

  // Frozen segment boundaries for prefix-cache stability across turns.
  let compactedPrefixEnd = 0;
  let aggressivePrefixEnd = 0;
  let extremePrefixEnd = 0;
  let lastCheckpointBytes = 0;
  let lastAggressiveMessageCount = 0;
  let trackedMessages: AgentMessage[] = [];

  return async (messages) => {
    if (messages.length === 0) {
      compactedPrefixEnd = 0;
      aggressivePrefixEnd = 0;
      extremePrefixEnd = 0;
      lastCheckpointBytes = 0;
      lastAggressiveMessageCount = 0;
      trackedMessages = [];
      return messages;
    }

    // Reconcile boundaries if history was replaced or truncated inside a frozen prefix.
    const commonPrefix = longestMatchingPrefix(trackedMessages, messages);
    if (commonPrefix < compactedPrefixEnd) {
      compactedPrefixEnd = commonPrefix;
      if (compactedPrefixEnd === 0) {
        lastCheckpointBytes = 0;
      }
    }
    if (commonPrefix < aggressivePrefixEnd) {
      aggressivePrefixEnd = commonPrefix;
    }
    if (commonPrefix < extremePrefixEnd) {
      extremePrefixEnd = commonPrefix;
    }
    if (commonPrefix < lastAggressiveMessageCount) {
      lastAggressiveMessageCount = commonPrefix;
    }

    // Pass 1: apply already-frozen boundaries + tail prose runaway guard (zero prefix mutation).
    const basePass = projectMessages(
      messages,
      { compactedPrefixEnd, aggressivePrefixEnd, extremePrefixEnd },
      -1,
      commonPrefix,
    );
    let currentView = basePass.messages;
    let currentMetrics = measureContext(currentView);

    if (basePass.stats.compactedBlocks > 0) {
      const beforeTail = estimateContextBytes(messages.slice(commonPrefix));
      const afterTail = estimateContextBytes(currentView.slice(commonPrefix));
      log.info('[context-prune] step=caps', {
        mode: 'segmented',
        messages: messages.length,
        before: currentMetrics.estimatedBytes + Math.max(0, beforeTail - afterTail),
        after: currentMetrics.estimatedBytes,
        boundary: compactedPrefixEnd,
        textLimit: TEXT_BLOCK_LIMIT,
        toolInputLimit: TOOL_INPUT_LIMIT,
        toolResultLimit: TOOL_RESULT_LIMIT,
        window: recentWindow,
        ...statsForLog(basePass.stats),
      });
    }

    // Pass 2: segmented checkpoint — fire when either (a) enough reclaimable stale tool payloads
    // have accumulated outside `recentWindow` (avoids paying cache-read storage fees for expired
    // blobs while still batching to preserve KV cache), (b) total context crosses the soft
    // watermark with growth hysteresis, or (c) raw inline image bytes exceed their wire cap.
    const nextBoundary = computeWindowStart(messages, recentWindow);
    if (nextBoundary > compactedPrefixEnd) {
      const rawImagesExceeded = currentMetrics.rawImageBytes > maxInlineImageBytes;
      const softRearmThreshold =
        lastCheckpointBytes === 0
          ? softHighWaterBytes
          : Math.min(
              hardCapBytes,
              Math.max(softHighWaterBytes, lastCheckpointBytes + checkpointGrowthBytes),
            );
      // Fast-path skip: if total bytes cannot satisfy either trigger and raw images are within cap,
      // skip trial projection of the candidate checkpoint.
      const canTriggerSoftCheckpoint =
        rawImagesExceeded ||
        currentMetrics.estimatedBytes >= reclaimableTriggerBytes ||
        currentMetrics.estimatedBytes > softRearmThreshold;

      if (canTriggerSoftCheckpoint) {
        const previousBoundary = compactedPrefixEnd;
        const checkpointPass = projectMessages(
          messages,
          {
            compactedPrefixEnd: nextBoundary,
            aggressivePrefixEnd,
            extremePrefixEnd,
          },
          -1,
          previousBoundary,
        );
        const checkpointMetrics = measureContext(checkpointPass.messages);
        const reclaimableBytes = Math.max(
          0,
          currentMetrics.estimatedBytes - checkpointMetrics.estimatedBytes,
        );
        const shouldSoftCheckpoint =
          rawImagesExceeded ||
          reclaimableBytes >= reclaimableTriggerBytes ||
          (currentMetrics.estimatedBytes > softRearmThreshold &&
            (reclaimableBytes > 0 ||
              checkpointMetrics.rawImageBytes < currentMetrics.rawImageBytes));

        if (shouldSoftCheckpoint) {
          compactedPrefixEnd = nextBoundary;
          lastCheckpointBytes = checkpointMetrics.estimatedBytes;
          if (
            checkpointMetrics.estimatedBytes < currentMetrics.estimatedBytes ||
            checkpointMetrics.rawImageBytes < currentMetrics.rawImageBytes
          ) {
            log.info('[context-prune] step=caps', {
              mode: 'segmented',
              messages: messages.length,
              before: currentMetrics.estimatedBytes,
              after: checkpointMetrics.estimatedBytes,
              boundary: compactedPrefixEnd,
              reclaimableBytes,
              reclaimableTriggerBytes,
              softHighWaterBytes,
              rearmThresholdBytes: softRearmThreshold,
              rawImageBytesBefore: currentMetrics.rawImageBytes,
              rawImageBytesAfter: checkpointMetrics.rawImageBytes,
              textLimit: TEXT_BLOCK_LIMIT,
              toolInputLimit: TOOL_INPUT_LIMIT,
              toolResultLimit: TOOL_RESULT_LIMIT,
              window: recentWindow,
              ...statsForLog(checkpointPass.stats),
            });
          }
          currentView = checkpointPass.messages;
          currentMetrics = checkpointMetrics;
        }
      }
    }

    // Pass 3: hard cap safety fuse — freeze aggressive compaction across current prefix.
    const hardExceeded =
      currentMetrics.estimatedBytes > hardCapBytes ||
      currentMetrics.rawImageBytes > maxInlineImageBytes;

    if (hardExceeded) {
      // Preserve the single newest preview image or freshly loaded skill at the tail when
      // possible, preventing starvation loops when a huge user prompt sits near `hardCapBytes`.
      const tailIdx = messages.length - 1;
      const preserveLatestImage =
        hasToolResultImage(messages[tailIdx]) &&
        toolResultRawImageBytes(messages[tailIdx]) <= maxInlineImageBytes;
      const tailSkillName = loadedSkillNameOf(messages[tailIdx]);
      const preserveTail = preserveLatestImage || tailSkillName !== null;
      const targetAggressiveEnd = preserveTail ? tailIdx : messages.length;

      const isNewAggressiveEpoch =
        targetAggressiveEnd > aggressivePrefixEnd ||
        (messages.length > lastAggressiveMessageCount && aggressivePrefixEnd === 0);

      if (isNewAggressiveEpoch || currentMetrics.estimatedBytes > hardCapBytes) {
        const beforeAggressive = currentMetrics.estimatedBytes;
        const previousAggressive = aggressivePrefixEnd;
        const nextAggressiveEnd = Math.max(aggressivePrefixEnd, targetAggressiveEnd);
        const nextCompactedEnd = Math.max(compactedPrefixEnd, targetAggressiveEnd);

        let aggressivePass = projectMessages(
          messages,
          {
            compactedPrefixEnd: nextCompactedEnd,
            aggressivePrefixEnd: nextAggressiveEnd,
            extremePrefixEnd,
          },
          preserveLatestImage ? tailIdx : -1,
          previousAggressive,
        );
        let aggressiveMetrics = measureContext(aggressivePass.messages);
        let nextExtremeEnd = extremePrefixEnd;
        let effectiveBlockLimit = AGGRESSIVE_BLOCK_LIMIT;

        // Fallback for pathological runs with many ~2 KB blocks: tighten older turns to 512 B.
        if (aggressiveMetrics.estimatedBytes > hardCapBytes) {
          const fallbackEnd = Math.max(
            extremePrefixEnd,
            computeWindowStart(messages, recentWindow),
          );
          if (fallbackEnd > extremePrefixEnd) {
            nextExtremeEnd = fallbackEnd;
            effectiveBlockLimit = EXTREME_FALLBACK_BLOCK_LIMIT;
            aggressivePass = projectMessages(
              messages,
              {
                compactedPrefixEnd: nextCompactedEnd,
                aggressivePrefixEnd: nextAggressiveEnd,
                extremePrefixEnd: nextExtremeEnd,
              },
              preserveLatestImage ? tailIdx : -1,
              Math.min(previousAggressive, extremePrefixEnd),
            );
            aggressiveMetrics = measureContext(aggressivePass.messages);
          }
        }

        // Tight-window safety net: if total conversation still exceeds the real remaining
        // `availableBudgetBytes` (e.g. a small 8K model on follow-up tool turns), extend
        // the 512 B extreme cap across recent non-preserved tool blocks as well.
        if (
          options?.availableBudgetBytes !== undefined &&
          options.availableBudgetBytes > 0 &&
          aggressiveMetrics.estimatedBytes > options.availableBudgetBytes &&
          targetAggressiveEnd > nextExtremeEnd
        ) {
          nextExtremeEnd = targetAggressiveEnd;
          effectiveBlockLimit = EXTREME_FALLBACK_BLOCK_LIMIT;
          aggressivePass = projectMessages(
            messages,
            {
              compactedPrefixEnd: nextCompactedEnd,
              aggressivePrefixEnd: nextAggressiveEnd,
              extremePrefixEnd: nextExtremeEnd,
            },
            preserveLatestImage ? tailIdx : -1,
            Math.min(previousAggressive, extremePrefixEnd),
          );
          aggressiveMetrics = measureContext(aggressivePass.messages);
        }

        // If a freshly loaded tail skill still pushes the conversation above `hardCapBytes`
        // after earlier turns are compacted, keep a frontmatter-stripped leading excerpt that
        // fits the remaining budget rather than dropping it to a frontmatter-only "---" stub.
        if (tailSkillName !== null && aggressiveMetrics.estimatedBytes > hardCapBytes) {
          const prefixBytes = estimateContextBytes(aggressivePass.messages.slice(0, tailIdx));
          const wrapperOverhead = 220;
          const tailBudget = Math.max(
            EXTREME_FALLBACK_BLOCK_LIMIT,
            Math.min(AGGRESSIVE_BLOCK_LIMIT, hardCapBytes - prefixBytes - wrapperOverhead),
          );
          const nextMsgs = aggressivePass.messages.slice();
          const tailMsg = nextMsgs[tailIdx];
          if (tailMsg !== undefined) {
            nextMsgs[tailIdx] = compactTailSkillToBudget(
              tailMsg,
              tailSkillName,
              tailBudget,
              aggressivePass.stats,
            );
            aggressivePass = { messages: nextMsgs, stats: aggressivePass.stats };
            aggressiveMetrics = measureContext(aggressivePass.messages);
          }
        }

        const advancedBoundary =
          nextAggressiveEnd > aggressivePrefixEnd || nextExtremeEnd > extremePrefixEnd;
        aggressivePrefixEnd = nextAggressiveEnd;
        compactedPrefixEnd = nextCompactedEnd;
        extremePrefixEnd = nextExtremeEnd;
        lastCheckpointBytes = aggressiveMetrics.estimatedBytes;

        const madeProgress =
          aggressivePass.stats.compactedBlocks > 0 ||
          (advancedBoundary && messages.length > lastAggressiveMessageCount);

        if (madeProgress && messages.length > lastAggressiveMessageCount) {
          lastAggressiveMessageCount = messages.length;
          onAggressivePrune?.();
          log.warn('[context-prune] step=aggressive', {
            mode: 'segmented',
            messages: messages.length,
            before: estimateContextBytes(messages),
            first: beforeAggressive,
            after: aggressiveMetrics.estimatedBytes,
            boundary: aggressivePrefixEnd,
            extremeBoundary: extremePrefixEnd,
            blockLimit: effectiveBlockLimit,
            ...statsForLog(aggressivePass.stats),
          });
        }
        currentView = aggressivePass.messages;
      }
    }

    // Notify caller when any previously loaded skill has no remaining uncompacted copy
    // in `currentView`, so session skill deduplication allows reloading it if needed.
    if (options?.onSkillEvicted) {
      const liveSkills = new Set<string>();
      const compactedSkills = new Set<string>();
      for (let i = 0; i < messages.length; i += 1) {
        const skillName = loadedSkillNameOf(messages[i]);
        if (skillName === null) continue;
        if (currentView[i] === messages[i]) {
          liveSkills.add(skillName);
        } else {
          compactedSkills.add(skillName);
        }
      }
      for (const skillName of compactedSkills) {
        if (!liveSkills.has(skillName)) {
          options.onSkillEvicted(skillName);
        }
      }
    }

    // Notify caller when a full-file `view()` has no remaining uncompacted copy
    // in `currentView`, so `text-editor` re-enables a fresh full-file read.
    if (options?.onFileViewEvicted) {
      const liveFullViews = new Set<string>();
      const compactedFullViews = new Set<string>();
      for (let i = 0; i < messages.length; i += 1) {
        const filePath = viewedFullFilePathOf(messages[i]);
        if (filePath === null) continue;
        const hadImage = hasToolResultImage(messages[i]);
        const isLive = hadImage
          ? hasToolResultImage(currentView[i])
          : currentView[i] === messages[i];
        if (isLive) {
          liveFullViews.add(filePath);
        } else {
          compactedFullViews.add(filePath);
        }
      }
      for (const filePath of compactedFullViews) {
        if (!liveFullViews.has(filePath)) {
          options.onFileViewEvicted(filePath);
        }
      }
    }

    trackedMessages = messages.slice();
    return currentView;
  };
}
