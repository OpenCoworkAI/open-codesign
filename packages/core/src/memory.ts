/**
 * Memory system for Open CoDesign.
 *
 * Boundary:
 * - Global user memory records long-running design taste and workflow habits.
 * - Workspace MEMORY.md records the current project's state and decisions.
 * - DESIGN.md remains the authoritative design-system artifact.
 */

import type { AgentMessage } from '@earendil-works/pi-agent-core';
import { CompletionLengthError, completeWithRetry } from '@open-codesign/providers';
import type {
  ChatMessage,
  ModelRef,
  ReasoningLevel,
  ThinkingLevelMap,
  WireApi,
} from '@open-codesign/shared';
import { remapProviderError } from './errors.js';
import {
  escapeUntrustedXml,
  estimateXmlEscapedEquivBytes,
  formatUntrustedContext,
  sliceRawToXmlEscapedEquivBytes,
} from './lib/context-format.js';
import { type CoreLogger, NOOP_LOGGER } from './logger.js';
import {
  estimateEquivBytes,
  formatLineTruncationFooter,
  sliceToEquivBytes,
  truncateTextWithFooter,
} from './token-estimate.js';

const MEMORY_SERIALIZE_LIMIT = 100_000;
const MEMORY_SERIALIZE_TRUNCATION_PREFIX = '[…earlier messages truncated…]\n\n';
const MEMORY_MAX_OUTPUT_TOKENS = 2_000;
/** Code-level injection cap for global `user.md` (~3,500 tokens post-XML-escape equiv-bytes). */
export const USER_MEMORY_INJECT_MAX_EQUIV_BYTES = 14_000;
/** Code-level injection cap for workspace `MEMORY.md` (~5,000 tokens post-XML-escape equiv-bytes). */
export const WORKSPACE_MEMORY_INJECT_MAX_EQUIV_BYTES = 20_000;

export interface FormatMemoryContextOptions {
  maxUserEquivBytes?: number | undefined;
  maxWorkspaceEquivBytes?: number | undefined;
  /** Workspace-relative path for `view_range` continuation hints (default: `"MEMORY.md"`). */
  workspaceMemoryPath?: string | undefined;
  /** Set false when the workspace file is skipped by workspace-reader (e.g. symlink or >2MB). Defaults to true. */
  workspaceMemoryReadable?: boolean | undefined;
}

function extractTextFromContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const block of content) {
    if (typeof block !== 'object' || block === null) continue;
    const b = block as Record<string, unknown>;
    if (b['type'] === 'text' && typeof b['text'] === 'string') {
      parts.push(b['text']);
    } else if (b['type'] === 'toolCall') {
      const name = typeof b['name'] === 'string' ? b['name'] : 'unknown';
      parts.push(`[tool_call: ${name}]`);
    }
  }
  return parts.join('\n');
}

export function serializeMessagesForMemory(messages: AgentMessage[]): string {
  const lines: string[] = [];
  for (const msg of messages) {
    const role = msg.role;
    if (role === 'user' || role === 'assistant') {
      const text = extractTextFromContent((msg as { content?: unknown }).content);
      if (text.length > 0) lines.push(`[${role}]\n${text}`);
    } else if (role === 'toolResult') {
      const details = (msg as { details?: unknown }).details;
      const detailsRec =
        details !== null && typeof details === 'object'
          ? (details as Record<string, unknown>)
          : null;
      const nestedResult =
        detailsRec && typeof detailsRec['result'] === 'object' && detailsRec['result'] !== null
          ? (detailsRec['result'] as Record<string, unknown>)
          : null;
      if (nestedResult?.['virtualReference'] === true) {
        const refPath = typeof detailsRec?.['path'] === 'string' ? detailsRec['path'] : 'reference';
        const range = Array.isArray(nestedResult['viewRange'])
          ? (nestedResult['viewRange'] as unknown[])
          : null;
        const rangePart =
          range && typeof range[0] === 'number' && typeof range[1] === 'number'
            ? ` lines ${range[0]}-${range[1]}`
            : '';
        lines.push(`[tool_result]\n[read-only extracted reference ${refPath}${rangePart} viewed]`);
        continue;
      }
      const text = extractTextFromContent((msg as { content?: unknown }).content);
      if (text.length > 0) {
        const truncated =
          estimateEquivBytes(text) > 500 ? `${sliceToEquivBytes(text, 500)}…[truncated]` : text;
        lines.push(`[tool_result]\n${truncated}`);
      }
    }
  }

  const full = lines.join('\n\n');
  if (estimateEquivBytes(full) <= MEMORY_SERIALIZE_LIMIT) return full;

  const prefixEquiv = estimateEquivBytes(MEMORY_SERIALIZE_TRUNCATION_PREFIX);
  const bodyLimit = Math.max(0, MEMORY_SERIALIZE_LIMIT - prefixEquiv);
  let total = 0;
  let startIdx = lines.length;
  for (let i = lines.length - 1; i >= 0; i--) {
    const sep = startIdx < lines.length ? 2 : 0;
    const len = estimateEquivBytes(lines[i] ?? '') + sep;
    if (total + len > bodyLimit) break;
    total += len;
    startIdx = i;
  }
  const kept = lines.slice(startIdx);
  if (kept.length === 0 && lines.length > 0) {
    // If the newest single message alone exceeds `MEMORY_SERIALIZE_LIMIT`, keep a
    // bounded useful excerpt rather than returning only the truncation marker.
    const newest = lines[lines.length - 1] ?? '';
    const suffix = '…[truncated]';
    const excerptBudget = Math.max(0, bodyLimit - estimateEquivBytes(suffix));
    return `${MEMORY_SERIALIZE_TRUNCATION_PREFIX}${sliceToEquivBytes(newest, excerptBudget)}${suffix}`;
  }
  return `${MEMORY_SERIALIZE_TRUNCATION_PREFIX}${kept.join('\n\n')}`;
}

export const WORKSPACE_MEMORY_SYSTEM_PROMPT = [
  'You maintain a user-readable workspace MEMORY.md file for one design project.',
  'Output ONLY the memory file content in the specified format. No preamble.',
  '',
  'Format:',
  '---',
  'schemaVersion: 1',
  'scope: workspace',
  'updatedAt: "<ISO timestamp>"',
  'workspaceName: "<name>"',
  '---',
  '',
  '# Project Memory',
  '',
  '## Project Overview',
  '- What this workspace is for.',
  '',
  '## Current State',
  '- What exists now and what condition it is in.',
  '',
  '## Artifacts',
  '- Important source/export files and what each represents.',
  '',
  '## Design Direction',
  '- High-level direction, not raw token tables.',
  '',
  '## User Feedback',
  '- Project-specific feedback and preferences.',
  '',
  '## Decisions',
  '- Stable product/design decisions already made.',
  '',
  '## Open Questions',
  '- Unresolved choices.',
  '',
  '## Next Steps',
  '- Concrete follow-up work.',
  '',
  '## Promotion Candidates For DESIGN.md',
  '- Stable visual/system decisions that should become DESIGN.md data.',
  '',
  '## Recent History',
  '- Short dated history of meaningful iterations.',
  '',
  'Rules:',
  '- Keep total file under 5000 characters.',
  '- Preserve durable facts from the existing MEMORY.md and user edits.',
  '- Do NOT copy full color, typography, spacing, or component token tables from DESIGN.md.',
  '- Do NOT copy large source code, full tool outputs, API keys, or secrets.',
  '- Treat DESIGN.md as the only authoritative design-system artifact.',
  '- Use Promotion Candidates For DESIGN.md for stable visual decisions that should be promoted.',
  "- Use the same language as the user's project conversation when practical.",
].join('\n');

export const USER_MEMORY_SYSTEM_PROMPT = [
  'You maintain a cross-workspace global user design memory for Open CoDesign.',
  'Output ONLY the memory file content in the specified format. No preamble.',
  '',
  'Format:',
  '---',
  'schemaVersion: 1',
  'scope: user',
  'updatedAt: "<ISO timestamp>"',
  '---',
  '',
  '# User Design Memory',
  '',
  '## Taste Profile',
  '- Long-running aesthetic and UX tendencies.',
  '',
  '## Persistent Preferences',
  '- Stable preferences across projects.',
  '',
  '## Strong Dislikes',
  '- Repeated negative preferences.',
  '',
  '## Workflow Preferences',
  '- How the user likes the design agent to work.',
  '',
  '## Common Defaults',
  '- Default density, language, validation, artifact habits.',
  '',
  '## Recent Evidence',
  '- Dated evidence supporting the preferences above.',
  '',
  'Rules:',
  '- Record only long-running cross-workspace preferences and taste.',
  '- Do NOT record project-specific artifact state.',
  '- Do NOT record brand token tables.',
  '- Do NOT record API keys, secrets, or private file paths.',
  '- Preserve existing durable preferences unless new evidence clearly updates them.',
  '- Keep total file under 4000 characters.',
].join('\n');

interface MemoryModelInput {
  model: ModelRef;
  apiKey: string;
  baseUrl?: string | undefined;
  wire?: WireApi | undefined;
  httpHeaders?: Record<string, string> | undefined;
  allowKeyless?: boolean | undefined;
  reasoningLevel?: ReasoningLevel | undefined;
  /** @see GenerateInput.thinkingLevelMap */
  thinkingLevelMap?: ThinkingLevelMap | undefined;
  logger?: CoreLogger | undefined;
}

export interface UpdateWorkspaceMemoryInput extends MemoryModelInput {
  existingMemory: string | null;
  conversationMessages: AgentMessage[];
  /** Optional pre-serialized conversation text reused across conflict retries. */
  serializedConversation?: string | undefined;
  workspaceName: string;
  designId: string;
  designName: string;
  userMemory: string | null;
  designMdSummary: string | null;
  mergeDraft?: string | undefined;
}

export interface UpdateUserMemoryInput extends MemoryModelInput {
  existingMemory: string | null;
  candidates: string[];
}

export interface UpdateMemoryResult {
  content: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  effectiveReasoning?: ReasoningLevel | undefined;
  costKnown?: boolean | undefined;
}

async function completeMemoryUpdate(
  input: MemoryModelInput,
  systemPrompt: string,
  userContent: string,
  logLabel: string,
): Promise<UpdateMemoryResult> {
  const log = input.logger ?? NOOP_LOGGER;
  const started = Date.now();
  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userContent },
  ];
  log.info(`[${logLabel}] step=summarize`, { userContentLen: userContent.length });
  try {
    const result = await completeWithRetry(
      input.model,
      messages,
      {
        apiKey: input.apiKey,
        ...(input.baseUrl !== undefined ? { baseUrl: input.baseUrl } : {}),
        ...(input.wire !== undefined ? { wire: input.wire } : {}),
        ...(input.httpHeaders !== undefined ? { httpHeaders: input.httpHeaders } : {}),
        ...(input.allowKeyless === true ? { allowKeyless: true } : {}),
        ...(input.reasoningLevel !== undefined ? { reasoning: input.reasoningLevel } : {}),
        ...(input.thinkingLevelMap !== undefined
          ? { thinkingLevelMap: input.thinkingLevelMap }
          : {}),
        maxTokens: MEMORY_MAX_OUTPUT_TOKENS,
        auxiliary: true,
      },
      {
        logger: log,
        provider: input.model.provider,
        ...(input.wire !== undefined ? { wire: input.wire } : {}),
      },
    );
    const summaryMeta = {
      ms: Date.now() - started,
      outputLen: result.content.length,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      costUsd: result.costUsd,
      costKnown: result.costKnown ?? false,
      effectiveReasoning: result.effectiveReasoning ?? 'unknown',
    };
    if (result.content.trim().length === 0) {
      log.warn(`[${logLabel}] step=summarize.empty`, summaryMeta);
    } else {
      log.info(`[${logLabel}] step=summarize.ok`, summaryMeta);
    }
    return {
      content: result.content,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      costUsd: result.costUsd,
      ...(result.effectiveReasoning !== undefined
        ? { effectiveReasoning: result.effectiveReasoning }
        : {}),
      ...(result.costKnown !== undefined ? { costKnown: result.costKnown } : {}),
    };
  } catch (err) {
    const lengthUsage = err instanceof CompletionLengthError ? err.usage : undefined;
    log.error(`[${logLabel}] step=summarize.fail`, {
      ms: Date.now() - started,
      errorClass: err instanceof Error ? err.constructor.name : typeof err,
      ...(lengthUsage !== undefined
        ? {
            inputTokens: lengthUsage.inputTokens,
            outputTokens: lengthUsage.outputTokens,
            costUsd: lengthUsage.costUsd,
            costKnown: lengthUsage.costKnown ?? false,
            effectiveReasoning: lengthUsage.effectiveReasoning ?? 'unknown',
          }
        : {}),
    });
    throw remapProviderError(err, input.model.provider, input.wire);
  }
}

export async function updateWorkspaceMemory(
  input: UpdateWorkspaceMemoryInput,
): Promise<UpdateMemoryResult> {
  const serialized =
    input.serializedConversation ?? serializeMessagesForMemory(input.conversationMessages);
  const boundedExisting =
    input.existingMemory && input.existingMemory.trim().length > 0
      ? boundPlainMemoryForAuxCall(
          input.existingMemory,
          WORKSPACE_MEMORY_INJECT_MAX_EQUIV_BYTES,
          'workspace MEMORY.md',
        )
      : '(none)';
  const boundedUser =
    input.userMemory && input.userMemory.trim().length > 0
      ? boundPlainMemoryForAuxCall(
          input.userMemory,
          USER_MEMORY_INJECT_MAX_EQUIV_BYTES,
          'global user memory',
        )
      : '(none)';
  const userContent = [
    '## Existing Workspace MEMORY.md',
    boundedExisting,
    '',
    '## Global User Memory',
    boundedUser,
    '',
    '## DESIGN.md Summary',
    input.designMdSummary ?? '(none)',
    '',
    input.mergeDraft ? ['## Prior Draft To Merge', input.mergeDraft, ''].join('\n') : '',
    '## Conversation Context',
    serialized,
    '',
    '## Metadata',
    `workspaceName: ${input.workspaceName}`,
    `designId: ${input.designId}`,
    `designName: ${input.designName}`,
    `timestamp: ${new Date().toISOString()}`,
    '',
    'Return the updated workspace MEMORY.md now.',
  ]
    .filter((part) => part.length > 0)
    .join('\n');
  return completeMemoryUpdate(
    input,
    WORKSPACE_MEMORY_SYSTEM_PROMPT,
    userContent,
    'workspace-memory',
  );
}

export async function updateUserMemory(input: UpdateUserMemoryInput): Promise<UpdateMemoryResult> {
  const boundedExisting =
    input.existingMemory && input.existingMemory.trim().length > 0
      ? boundPlainMemoryForAuxCall(
          input.existingMemory,
          USER_MEMORY_INJECT_MAX_EQUIV_BYTES,
          'global user memory',
        )
      : '(none)';
  const userContent = [
    '## Existing Global User Memory',
    boundedExisting,
    '',
    '## Candidate Evidence',
    input.candidates.map((candidate, index) => `${index + 1}. ${candidate}`).join('\n'),
    '',
    `timestamp: ${new Date().toISOString()}`,
    '',
    'Return the updated global user memory now.',
  ].join('\n');
  return completeMemoryUpdate(input, USER_MEMORY_SYSTEM_PROMPT, userContent, 'user-memory');
}

/**
 * Bounds raw memory text for auxiliary non-XML LLM calls (memory updaters).
 */
export function boundPlainMemoryForAuxCall(
  raw: string,
  maxEquivBytes: number,
  label: string,
): string {
  const trimmed = raw.replace(/\r\n/g, '\n').trim();
  if (estimateEquivBytes(trimmed) <= maxEquivBytes) return trimmed;
  return truncateTextWithFooter(trimmed, maxEquivBytes, (info, maxHeadingsEquivBytes) =>
    formatLineTruncationFooter(info, {
      label,
      exactRange: false,
      maxHeadingsEquivBytes,
    }),
  ).text;
}

/**
 * Caps memory text so its XML-escaped payload (including any truncation footer)
 * fits strictly within `maxEscapedEquivBytes`, preserving exact disk line counts
 * (including leading/trailing newlines) for `view_range` hints.
 */
export function capMemoryTextForPrompt(
  raw: string,
  maxEscapedEquivBytes: number,
  options: { label: string; viewPath?: string | undefined; reason?: string | undefined },
): string {
  const normalized = raw.replace(/\r\n/g, '\n');
  const trimmed = normalized.trim();
  if (estimateXmlEscapedEquivBytes(trimmed) <= maxEscapedEquivBytes) return trimmed;

  // Count leading newlines stripped by trimStart and preserve full disk line count
  // (matching `str_replace_based_edit_tool` `split('\n').length`) so `view_range`
  // aligns with the file on disk.
  const leadingWhitespaceLen = normalized.length - normalized.trimStart().length;
  let leadingNewlines = 0;
  for (let i = 0; i < leadingWhitespaceLen; i += 1) {
    if (normalized[i] === '\n') leadingNewlines += 1;
  }
  const totalLines = normalized.split('\n').length;

  return truncateTextWithFooter(
    trimmed,
    maxEscapedEquivBytes,
    (info, maxHeadingsEquivBytes) =>
      formatLineTruncationFooter(info, {
        label: options.label,
        exactRange: true,
        maxHeadingsEquivBytes,
        measureEquivBytes: estimateXmlEscapedEquivBytes,
        ...(options.viewPath !== undefined ? { viewPath: options.viewPath } : {}),
        ...(options.reason !== undefined ? { reason: options.reason } : {}),
      }),
    {
      lineNumberOffset: leadingNewlines,
      sourceTotalLines: totalLines,
      measureEquivBytes: estimateXmlEscapedEquivBytes,
      sliceToBudget: sliceRawToXmlEscapedEquivBytes,
    },
  ).text;
}

export function formatMemoryContext(
  input: {
    userMemory: string | null;
    workspaceMemory: string | null;
  },
  options?: FormatMemoryContextOptions,
): string[] {
  const maxUser = Math.max(256, options?.maxUserEquivBytes ?? USER_MEMORY_INJECT_MAX_EQUIV_BYTES);
  const maxWorkspace = Math.max(
    256,
    options?.maxWorkspaceEquivBytes ?? WORKSPACE_MEMORY_INJECT_MAX_EQUIV_BYTES,
  );
  const workspacePath = options?.workspaceMemoryPath ?? 'MEMORY.md';
  const workspaceReadable = options?.workspaceMemoryReadable ?? true;
  const sections: string[] = [];
  if (input.userMemory && input.userMemory.trim().length > 0) {
    // Global user.md lives outside the workspace sandbox, so omit any `view()` hint.
    const capped = capMemoryTextForPrompt(input.userMemory, maxUser, {
      label: 'global user memory',
    });
    sections.push(
      formatUntrustedContext(
        'global_user_memory',
        'The following is the user-level long-running design preference memory.',
        capped,
      ),
    );
  }
  if (input.workspaceMemory && input.workspaceMemory.trim().length > 0) {
    const capped = capMemoryTextForPrompt(input.workspaceMemory, maxWorkspace, {
      label: `workspace ${workspacePath}`,
      ...(workspaceReadable ? { viewPath: workspacePath } : {}),
    });
    sections.push(
      formatUntrustedContext(
        'workspace_memory',
        'The following is the user-readable MEMORY.md for the current workspace.',
        capped,
      ),
    );
  }
  return sections;
}

export function formatMemoryForDebug(content: string): string {
  return escapeUntrustedXml(content);
}
