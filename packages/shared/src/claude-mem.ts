import { z } from 'zod';

export const CLAUDE_MEM_HTTP_SCHEMA_VERSION = 'claude-mem@17.18.1' as const;
export const CLAUDE_MEM_DEFAULT_BASE_URL = 'http://127.0.0.1:37777' as const;
export const CLAUDE_MEM_DEFAULT_TIMEOUT_MS = 5_000 as const;
export const CLAUDE_MEM_ID_REGEX = /^[1-9]\d{0,19}$/;

export type ClaudeMemObservationId = string;
export type ClaudeMemObservationIdInput = number | string;

export function normalizeClaudeMemId(id: ClaudeMemObservationIdInput): ClaudeMemObservationId {
  if (typeof id === 'number') {
    if (!Number.isSafeInteger(id) || id <= 0) {
      throw new Error('Claude-Mem observation ID must be a positive safe integer.');
    }
    return String(id);
  }
  if (typeof id === 'string') {
    const trimmed = id.trim();
    if (!CLAUDE_MEM_ID_REGEX.test(trimmed)) {
      throw new Error('Claude-Mem observation ID must be 1 to 20 positive decimal digits.');
    }
    return trimmed;
  }
  throw new Error('Claude-Mem observation ID must be a positive integer or decimal digit string.');
}

export function hasControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 32 || code === 127) {
      return true;
    }
  }
  return false;
}

export const ClaudeMemConfigSchema = z
  .object({
    enabled: z.boolean().default(false),
    baseUrl: z.string().trim().min(1).max(2048).default(CLAUDE_MEM_DEFAULT_BASE_URL),
    project: z
      .string()
      .trim()
      .min(1)
      .max(256)
      .refine((value) => !hasControlCharacters(value), {
        message: 'claudeMem.project must not contain control characters',
      })
      .optional(),
    allowRemote: z.boolean().default(false),
    allowSave: z.literal(false).default(false),
    timeoutMs: z.number().int().min(500).max(30_000).default(CLAUDE_MEM_DEFAULT_TIMEOUT_MS),
  })
  .strict();

export type ClaudeMemConfig = z.infer<typeof ClaudeMemConfigSchema>;

export interface ClaudeMemObservationSummary {
  id: ClaudeMemObservationId;
  title: string | null;
  type: string | null;
  project: string;
  createdAt: string | null;
  facts: string[];
  narrative: string | null;
  text: string | null;
}

export interface ClaudeMemHealthResult {
  schemaVersion: typeof CLAUDE_MEM_HTTP_SCHEMA_VERSION;
  ok: boolean;
  offline?: boolean | undefined;
  status?: string | undefined;
  error?: string | undefined;
}

export interface ClaudeMemSearchParams {
  query: string;
  project: string;
  limit?: number | undefined;
  obsType?: string | undefined;
}

export interface ClaudeMemSearchResult {
  schemaVersion: typeof CLAUDE_MEM_HTTP_SCHEMA_VERSION;
  ok: boolean;
  offline?: boolean | undefined;
  error?: string | undefined;
  project: string;
  query: string;
  observations: ClaudeMemObservationSummary[];
  total: number;
  redactedCount: number;
}

export interface ClaudeMemTimelineParams {
  project: string;
  anchor?: ClaudeMemObservationIdInput | undefined;
  query?: string | undefined;
  depthBefore?: number | undefined;
  depthAfter?: number | undefined;
}

export interface ClaudeMemTimelineResult {
  schemaVersion: typeof CLAUDE_MEM_HTTP_SCHEMA_VERSION;
  ok: boolean;
  offline?: boolean | undefined;
  error?: string | undefined;
  project: string;
  anchorId: ClaudeMemObservationId | null;
  observationIds: ClaudeMemObservationId[];
  rawSummary: string;
  redactedCount: number;
}

export interface ClaudeMemObservationsBatchParams {
  project: string;
  ids: ClaudeMemObservationIdInput[];
  limit?: number | undefined;
}

export interface ClaudeMemBatchResult {
  schemaVersion: typeof CLAUDE_MEM_HTTP_SCHEMA_VERSION;
  ok: boolean;
  offline?: boolean | undefined;
  error?: string | undefined;
  project: string;
  observations: ClaudeMemObservationSummary[];
  redactedCount: number;
}

export interface ClaudeMemRecallHost {
  readonly schemaVersion: typeof CLAUDE_MEM_HTTP_SCHEMA_VERSION;
  health(signal?: AbortSignal): Promise<ClaudeMemHealthResult>;
  search(params: ClaudeMemSearchParams, signal?: AbortSignal): Promise<ClaudeMemSearchResult>;
  timeline(params: ClaudeMemTimelineParams, signal?: AbortSignal): Promise<ClaudeMemTimelineResult>;
  observationsBatch(
    params: ClaudeMemObservationsBatchParams,
    signal?: AbortSignal,
  ): Promise<ClaudeMemBatchResult>;
}
