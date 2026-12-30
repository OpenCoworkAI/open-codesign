import { lookup } from 'node:dns/promises';
import { request as httpRequest, type RequestOptions } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';
import { gunzipSync, inflateSync } from 'node:zlib';
import type {
  ClaudeMemBatchResult,
  ClaudeMemConfig,
  ClaudeMemHealthResult,
  ClaudeMemObservationId,
  ClaudeMemObservationIdInput,
  ClaudeMemObservationSummary,
  ClaudeMemObservationsBatchParams,
  ClaudeMemRecallHost,
  ClaudeMemSearchParams,
  ClaudeMemSearchResult,
  ClaudeMemTimelineParams,
  ClaudeMemTimelineResult,
} from '@open-codesign/shared';

export const CLAUDE_MEM_ID_REGEX = /^[1-9]\d{0,19}$/;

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

export const CLAUDE_MEM_SCHEMA_VERSION = 'claude-mem@17.18.1' as const;
export const CLAUDE_MEM_USER_AGENT = 'claude-mem-open-codesign/0.1.0' as const;
export const CLAUDE_MEM_MAX_RESPONSE_BYTES = 1_048_576 as const; // 1 MiB
export const CLAUDE_MEM_MAX_JSON_DEPTH = 16 as const;
export const CLAUDE_MEM_MAX_JSON_INT_DIGITS = 4_300 as const;
export const CLAUDE_MEM_DEFAULT_BASE_URL = 'http://127.0.0.1:37777' as const;
export const CLAUDE_MEM_DEFAULT_TIMEOUT_MS = 5_000 as const;

type Address = { address: string; family: number };

export interface ClaudeMemNetworkDependencies {
  resolve?: ((hostname: string) => Promise<Address[]>) | undefined;
  request?: typeof httpRequest | undefined;
}

export interface ClaudeMemNetworkOptions {
  baseUrl?: string | undefined;
  allowRemote?: boolean | undefined;
  allowSave?: false | undefined;
  timeoutMs?: number | undefined;
  authToken?: string | undefined;
  deps?: ClaudeMemNetworkDependencies | undefined;
}

export interface RedactionResult {
  text: string;
  redacted: boolean;
}

export function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 32 || code === 127) {
      return true;
    }
  }
  return false;
}

export function validateClaudeMemProject(project: unknown): string {
  if (typeof project !== 'string') {
    throw new Error('Claude-Mem project must be a string.');
  }
  const trimmed = project.trim();
  if (trimmed.length === 0 || trimmed.length > 256) {
    throw new Error('Claude-Mem project must be a non-empty string up to 256 characters.');
  }
  if (hasControlChars(trimmed)) {
    throw new Error('Claude-Mem project must not contain control characters.');
  }
  return trimmed;
}

export function validateAuthToken(token: string): string {
  if (token.length === 0 || token.length > 4096) {
    throw new Error('Claude-Mem auth token length is invalid.');
  }
  for (let i = 0; i < token.length; i += 1) {
    const code = token.charCodeAt(i);
    if (code <= 32 || code >= 127) {
      throw new Error('Claude-Mem auth token must contain printable non-whitespace ASCII only.');
    }
  }
  return token;
}

export function isLoopbackIp(address: string): boolean {
  const normalized = address.toLowerCase().replace(/^\[|\]$/g, '');
  const family = isIP(normalized);
  if (family === 4) {
    return normalized.startsWith('127.');
  }
  if (family === 6) {
    if (normalized === '::1' || normalized === '0:0:0:0:0:0:0:1') {
      return true;
    }
    const dottedMapped = /^(?:::ffff:|0:0:0:0:0:ffff:)(\d+\.\d+\.\d+\.\d+)$/.exec(normalized);
    if (dottedMapped?.[1]) {
      return isIP(dottedMapped[1]) === 4 && dottedMapped[1].startsWith('127.');
    }
    const hexMapped = /^(?:::ffff:|0:0:0:0:0:ffff:)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(
      normalized,
    );
    if (hexMapped?.[1] && hexMapped[2]) {
      const highWord = Number.parseInt(hexMapped[1], 16);
      const firstOctet = (highWord >> 8) & 0xff;
      return firstOctet === 127;
    }
  }
  return false;
}

export function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (normalized === 'localhost') {
    return true;
  }
  return isLoopbackIp(normalized);
}

export function validateClaudeMemBaseUrl(rawUrl: string, allowRemote = false): URL {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0 || rawUrl.length > 2048) {
    throw new Error('Claude-Mem baseUrl must be a non-empty string up to 2048 characters.');
  }
  if (hasControlChars(rawUrl)) {
    throw new Error('Claude-Mem baseUrl must not contain control characters.');
  }
  const schemeIdx = rawUrl.indexOf('://');
  if (schemeIdx <= 0) {
    throw new Error('Claude-Mem baseUrl must include http:// or https://.');
  }
  const afterScheme = rawUrl.slice(schemeIdx + 3);
  const authorityEnd = afterScheme.search(/[/?#]/);
  const rawAuthority = authorityEnd === -1 ? afterScheme : afterScheme.slice(0, authorityEnd);
  if (rawAuthority.includes('%')) {
    throw new Error('Claude-Mem baseUrl must not contain percent-encoded hostnames.');
  }
  if (rawAuthority.includes('@')) {
    throw new Error('Claude-Mem baseUrl must not contain userinfo.');
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Claude-Mem baseUrl is not a valid URL.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Claude-Mem baseUrl protocol must be http: or https:.');
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new Error('Claude-Mem baseUrl must not contain userinfo.');
  }
  if (parsed.hostname.includes('%')) {
    throw new Error('Claude-Mem baseUrl hostname must not contain percent-encoding.');
  }
  if (parsed.pathname !== '' && parsed.pathname !== '/') {
    throw new Error('Claude-Mem baseUrl must not include a non-empty path.');
  }
  if (parsed.search !== '' || parsed.hash !== '') {
    throw new Error('Claude-Mem baseUrl must not include query or fragment parameters.');
  }

  const loopback = isLoopbackHostname(parsed.hostname);
  if (!loopback) {
    if (!allowRemote) {
      throw new Error('Claude-Mem baseUrl must target a loopback host unless allowRemote is true.');
    }
    if (parsed.protocol !== 'https:') {
      throw new Error('Remote Claude-Mem baseUrl requires https://.');
    }
  }

  parsed.pathname = '';
  return parsed;
}

export function stripPrivateTagsLinear(input: string): RedactionResult {
  const lower = input.toLowerCase();
  const firstOpen = lower.indexOf('<private');
  if (firstOpen === -1) {
    return { text: input, redacted: false };
  }

  const chunks: string[] = [];
  let cursor = 0;
  let pos = 0;
  let depth = 0;
  let redacted = false;

  while (pos < input.length) {
    const lt = input.indexOf('<', pos);
    if (lt === -1) {
      break;
    }

    const isClose =
      lower.startsWith('</private', lt) &&
      (lower.charCodeAt(lt + 9) === 62 || isTagWhitespace(lower.charCodeAt(lt + 9)));
    const isOpen =
      !isClose &&
      lower.startsWith('<private', lt) &&
      (lower.charCodeAt(lt + 8) === 62 || isTagWhitespace(lower.charCodeAt(lt + 8)));

    if (!isOpen && !isClose) {
      pos = lt + 1;
      continue;
    }

    const tagEnd = findTagEndQuoteAware(input, lt + (isClose ? 9 : 8));
    if (tagEnd === -1) {
      // Unclosed tag: fail closed from lt to EOF when opening or already inside.
      if (depth === 0) {
        chunks.push(input.slice(cursor, lt), '[REDACTED]');
        cursor = input.length;
      } else {
        cursor = input.length;
      }
      redacted = true;
      depth = 0;
      break;
    }

    if (isOpen) {
      if (depth === 0) {
        chunks.push(input.slice(cursor, lt));
      }
      depth += 1;
      redacted = true;
    } else if (depth > 0) {
      depth -= 1;
      if (depth === 0) {
        chunks.push('[REDACTED]');
        cursor = tagEnd + 1;
      }
    } else {
      // Stray closing tag outside any open block: strip it cleanly.
      chunks.push(input.slice(cursor, lt));
      cursor = tagEnd + 1;
      redacted = true;
    }
    pos = tagEnd + 1;
  }

  if (depth > 0) {
    // Unclosed <private> block: fail closed to EOF.
    chunks.push('[REDACTED]');
    cursor = input.length;
    redacted = true;
  } else if (cursor < input.length) {
    chunks.push(input.slice(cursor));
  }

  return { text: chunks.join(''), redacted };
}

function isTagWhitespace(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 13 || code === 47;
}

function findTagEndQuoteAware(input: string, start: number): number {
  let quote = 0;
  for (let i = start; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (quote !== 0) {
      if (code === 92) {
        i += 1;
        continue;
      }
      if (code === quote) {
        quote = 0;
      }
      continue;
    }
    if (code === 34 || code === 39) {
      quote = code;
      continue;
    }
    if (code === 62) {
      return i;
    }
  }
  return -1;
}

function redactPemBlocksLinear(input: string): RedactionResult {
  const beginMarker = '-----BEGIN ';
  const endMarker = '-----END ';
  let idx = input.indexOf(beginMarker);
  if (idx === -1) {
    return { text: input, redacted: false };
  }

  const out: string[] = [];
  let cursor = 0;
  let redacted = false;
  while (idx !== -1) {
    const headerEnd = input.indexOf('-----', idx + beginMarker.length);
    if (headerEnd === -1) {
      break;
    }
    const endStart = input.indexOf(endMarker, headerEnd + 5);
    if (endStart === -1) {
      out.push(input.slice(cursor, idx), '[REDACTED_PRIVATE_KEY]');
      cursor = input.length;
      redacted = true;
      break;
    }
    const endFinish = input.indexOf('-----', endStart + endMarker.length);
    if (endFinish === -1) {
      out.push(input.slice(cursor, idx), '[REDACTED_PRIVATE_KEY]');
      cursor = input.length;
      redacted = true;
      break;
    }
    out.push(input.slice(cursor, idx), '[REDACTED_PRIVATE_KEY]');
    cursor = endFinish + 5;
    redacted = true;
    idx = input.indexOf(beginMarker, cursor);
  }
  if (cursor < input.length) {
    out.push(input.slice(cursor));
  }
  return { text: out.join(''), redacted };
}

const SECRET_TOKEN_RE =
  /\b(?:sk-(?:ant-|proj-)?[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,})\b/g;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/gi;

export function redactClaudeMemText(input: string, authToken?: string): RedactionResult {
  const priv = stripPrivateTagsLinear(input);
  const pem = redactPemBlocksLinear(priv.text);
  let redacted = priv.redacted || pem.redacted;
  let text = pem.text;

  if (authToken && text.includes(authToken)) {
    text = text.split(authToken).join('[REDACTED_TOKEN]');
    redacted = true;
  }

  text = text.replace(SECRET_TOKEN_RE, () => {
    redacted = true;
    return '[REDACTED_SECRET]';
  });
  text = text.replace(BEARER_RE, () => {
    redacted = true;
    return 'Bearer [REDACTED_SECRET]';
  });

  return { text, redacted };
}

export function validateJsonStructure(rawText: string): void {
  let depth = 0;
  let inString = false;
  let escaped = false;
  let i = 0;

  while (i < rawText.length) {
    const code = rawText.charCodeAt(i);

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (code === 92) {
        escaped = true;
      } else if (code === 34) {
        inString = false;
      }
      i += 1;
      continue;
    }

    if (code === 34) {
      inString = true;
      i += 1;
      continue;
    }

    if (code === 123 || code === 91) {
      depth += 1;
      if (depth > CLAUDE_MEM_MAX_JSON_DEPTH) {
        throw new Error(`JSON nesting depth exceeds ${CLAUDE_MEM_MAX_JSON_DEPTH}.`);
      }
      i += 1;
      continue;
    }

    if (code === 125 || code === 93) {
      depth = Math.max(0, depth - 1);
      i += 1;
      continue;
    }

    // Reject non-standard NaN / Infinity literals outside strings.
    if (
      (code === 78 && rawText.startsWith('NaN', i)) ||
      (code === 73 && rawText.startsWith('Infinity', i)) ||
      (code === 45 && rawText.startsWith('-Infinity', i))
    ) {
      throw new Error('Non-finite JSON numeric literal (NaN/Infinity) is rejected.');
    }

    // Enforce <= 4,300 integer digits on numeric literals outside strings.
    if ((code >= 48 && code <= 57) || code === 45) {
      let j = code === 45 ? i + 1 : i;
      let intDigits = 0;
      while (j < rawText.length) {
        const c = rawText.charCodeAt(j);
        if (c >= 48 && c <= 57) {
          intDigits += 1;
          if (intDigits > CLAUDE_MEM_MAX_JSON_INT_DIGITS) {
            throw new Error(`JSON integer exceeds ${CLAUDE_MEM_MAX_JSON_INT_DIGITS} digits limit.`);
          }
          j += 1;
        } else {
          break;
        }
      }
      i = j > i ? j : i + 1;
      continue;
    }

    i += 1;
  }
}

type JsonReviverWithContext = (
  key: string,
  value: unknown,
  context?: { source?: unknown },
) => unknown;

const parseJsonWithContext = JSON.parse as (
  text: string,
  reviver: JsonReviverWithContext,
) => unknown;

export function parseSafeClaudeMemJson(rawText: string): unknown {
  validateJsonStructure(rawText);
  const parsed = parseJsonWithContext(
    rawText,
    (key: string, value: unknown, context?: { source?: unknown }) => {
      if (
        key === 'id' &&
        typeof value === 'number' &&
        !Number.isSafeInteger(value) &&
        context !== undefined &&
        typeof context.source === 'string' &&
        CLAUDE_MEM_ID_REGEX.test(context.source)
      ) {
        return context.source;
      }
      return value;
    },
  );
  assertAllNumbersFinite(parsed);
  return parsed;
}

function assertAllNumbersFinite(value: unknown): void {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error('Non-finite JSON number is rejected.');
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      assertAllNumbersFinite(item);
    }
    return;
  }
  if (typeof value === 'object' && value !== null) {
    for (const val of Object.values(value)) {
      assertAllNumbersFinite(val);
    }
  }
}

export function parseContentLengthHeader(
  headerValue: string | string[] | undefined,
): number | null {
  if (headerValue === undefined) {
    return null;
  }
  if (Array.isArray(headerValue)) {
    throw new Error('Duplicate Content-Length headers are rejected.');
  }
  if (!/^\d{1,20}$/.test(headerValue)) {
    throw new Error('Invalid Content-Length header.');
  }
  const len = BigInt(headerValue);
  if (len > BigInt(CLAUDE_MEM_MAX_RESPONSE_BYTES)) {
    throw new Error(`Content-Length exceeds ${CLAUDE_MEM_MAX_RESPONSE_BYTES} bytes.`);
  }
  return Number(len);
}

export function decodeClaudeMemBody(
  rawBuffer: Buffer,
  contentEncodingHeader: string | string[] | undefined,
): string {
  if (rawBuffer.length > CLAUDE_MEM_MAX_RESPONSE_BYTES) {
    throw new Error(`Wire response exceeded ${CLAUDE_MEM_MAX_RESPONSE_BYTES} bytes.`);
  }
  if (Array.isArray(contentEncodingHeader)) {
    throw new Error('Multiple Content-Encoding headers are rejected.');
  }
  const encoding = (contentEncodingHeader ?? '').trim().toLowerCase();
  if (encoding === '' || encoding === 'identity') {
    return rawBuffer.toString('utf8');
  }
  interface ZlibInfoResult {
    buffer: Buffer;
    engine: { bytesWritten: number };
  }

  if (encoding === 'gzip' || encoding === 'x-gzip') {
    const res = gunzipSync(rawBuffer, {
      info: true,
      maxOutputLength: CLAUDE_MEM_MAX_RESPONSE_BYTES,
    }) as unknown as ZlibInfoResult;
    if (res.engine.bytesWritten !== rawBuffer.length) {
      throw new Error('Trailing bytes detected after gzip EOS.');
    }
    if (res.buffer.length > CLAUDE_MEM_MAX_RESPONSE_BYTES) {
      throw new Error(`Decoded response exceeded ${CLAUDE_MEM_MAX_RESPONSE_BYTES} bytes.`);
    }
    return res.buffer.toString('utf8');
  }
  if (encoding === 'deflate') {
    const chunks: Buffer[] = [];
    let offset = 0;
    let totalDecoded = 0;
    while (offset < rawBuffer.length) {
      const remainingBudget = CLAUDE_MEM_MAX_RESPONSE_BYTES - totalDecoded;
      const slice = rawBuffer.subarray(offset);
      const res = inflateSync(slice, {
        info: true,
        maxOutputLength: remainingBudget > 0 ? remainingBudget : 1,
      }) as unknown as ZlibInfoResult;
      if (res.engine.bytesWritten <= 0) {
        throw new Error('Trailing bytes detected after deflate EOS.');
      }
      offset += res.engine.bytesWritten;
      totalDecoded += res.buffer.length;
      if (totalDecoded > CLAUDE_MEM_MAX_RESPONSE_BYTES) {
        throw new Error(`Decoded response exceeded ${CLAUDE_MEM_MAX_RESPONSE_BYTES} bytes.`);
      }
      chunks.push(res.buffer);
    }
    return Buffer.concat(chunks, totalDecoded).toString('utf8');
  }
  throw new Error(`Unsupported Content-Encoding: ${encoding}`);
}

/**
 * Extracts positive <=20-digit structural observation IDs from claude-mem's
 * `/api/timeline` markdown text.
 *
 * Enforces §1.2 invariants:
 * - Ignores preamble query echo (including optional `This search used keyword
 *   matching.` notice and multiline `Timeline for query:` / `No observations
 *   found matching` echoes) before structural tables.
 * - Ignores multiline `User Prompt #<n>` blocks until `**<file>**` + full table
 *   header + separator resumes.
 * - Accepts positive 1..20-digit structural IDs only (`^[1-9]\d{0,19}$`).
 */
export function extractTimelineIdTokens(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const ids: string[] = [];
  const seen = new Set<string>();

  let inSuppressedBlock = false;
  let sawBlankLine = true;
  let sawFileHeading = false;
  let pendingHeaderCols = 0;
  let inActiveTable = false;
  let activeTableCols = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (line === '') {
      sawBlankLine = true;
      inActiveTable = false;
      activeTableCols = 0;
      pendingHeaderCols = 0;
      continue;
    }

    // Detect preamble query echoes and User Prompt #<n> blocks.
    if (isUserPromptHeader(line) || isPreambleQueryEcho(line)) {
      inSuppressedBlock = true;
      sawFileHeading = false;
      pendingHeaderCols = 0;
      inActiveTable = false;
      activeTableCols = 0;
      sawBlankLine = false;
      continue;
    }

    // Detect file/section heading `**<file>**` (requires preceding blank line and
    // explicitly excludes **Anchor:**, **Window:**, and **User Prompt...**).
    if (isFileSectionHeading(line)) {
      sawFileHeading = sawBlankLine;
      pendingHeaderCols = 0;
      inActiveTable = false;
      activeTableCols = 0;
      sawBlankLine = false;
      continue;
    }

    sawBlankLine = false;

    // Inside a suppressed preamble or User Prompt block, require a blank-line-preceded
    // **<file>** immediately preceding a full worker table header + matching separator.
    if (inSuppressedBlock && !sawFileHeading) {
      continue;
    }

    // Full worker observation table header: `| ID | Time | T | Title | Tokens |`
    if (isMarkdownTableRow(line)) {
      const headerCols = parseWorkerTableHeaderCols(line);
      if (headerCols > 0) {
        pendingHeaderCols = headerCols;
        inActiveTable = false;
        activeTableCols = 0;
        continue;
      }
    }

    // Matching-column markdown table separator: `|----|------|---|-------|--------|`
    if (pendingHeaderCols > 0 && isMatchingTableSeparator(line, pendingHeaderCols)) {
      inSuppressedBlock = false;
      sawFileHeading = false;
      inActiveTable = true;
      activeTableCols = pendingHeaderCols;
      pendingHeaderCols = 0;
      continue;
    }

    if (pendingHeaderCols > 0) {
      pendingHeaderCols = 0;
    }

    if (inSuppressedBlock) {
      // Any non-table line after **<file>** resets sawFileHeading so stray bold text
      // inside a prompt/preamble cannot arm a subsequent fake table.
      sawFileHeading = false;
      continue;
    }

    if (!inActiveTable) {
      sawFileHeading = false;
      continue;
    }

    if (!isMarkdownTableRow(line)) {
      inActiveTable = false;
      activeTableCols = 0;
      sawFileHeading = false;
      continue;
    }

    const rowCells = splitTableCells(line);
    if (rowCells.length !== activeTableCols) {
      continue;
    }
    const firstCell = rowCells[0] ?? '';
    const normalizedId = firstCell.startsWith('#') ? firstCell.slice(1).trim() : firstCell;
    if (CLAUDE_MEM_ID_REGEX.test(normalizedId) && !seen.has(normalizedId)) {
      seen.add(normalizedId);
      ids.push(normalizedId);
    }
  }

  return ids;
}

function isUserPromptHeader(line: string): boolean {
  const unwrapped = line
    .replace(/^#{1,6}\s+/, '')
    .replace(/^\*{1,2}/, '')
    .replace(/\*{1,2}$/, '')
    .trim();
  return /^(?:[^\x20-\x7e]+\s*)?user prompt #\d+\b/i.test(unwrapped);
}

function isPreambleQueryEcho(line: string): boolean {
  const unheaded = line.replace(/^#{1,6}\s+/, '');
  return (
    /^Timeline for query:/i.test(unheaded) ||
    /^No observations found matching\b/i.test(unheaded) ||
    /^Found observations? matching\b/i.test(unheaded) ||
    /^This search used keyword matching\.?$/i.test(unheaded)
  );
}

function isFileSectionHeading(line: string): boolean {
  const match = /^\*\*([^*]+)\*\*$/.exec(line);
  if (!match?.[1]) {
    return false;
  }
  const inner = match[1].trim();
  if (inner.length === 0) {
    return false;
  }
  if (/^(?:anchor|window):/i.test(inner)) {
    return false;
  }
  if (/^(?:[^\x20-\x7e]+\s*)?user prompt\b/i.test(inner)) {
    return false;
  }
  return true;
}

function isMarkdownTableRow(line: string): boolean {
  return line.startsWith('|') && line.endsWith('|') && line.length >= 3;
}

function splitTableCells(line: string): string[] {
  return line
    .slice(1, -1)
    .split('|')
    .map((cell) => cell.trim());
}

function parseWorkerTableHeaderCols(line: string): number {
  const cells = splitTableCells(line).map((cell) => cell.toLowerCase());
  if (
    cells.length === 5 &&
    cells[0] === 'id' &&
    cells[1] === 'time' &&
    (cells[2] === 't' || cells[2] === 'type') &&
    cells[3] === 'title' &&
    cells[4] === 'tokens'
  ) {
    return 5;
  }
  if (
    cells.length === 6 &&
    cells[0] === 'id' &&
    cells[1] === 'time' &&
    (cells[2] === 't' || cells[2] === 'type') &&
    cells[3] === 'title' &&
    cells[4] === 'read' &&
    cells[5] === 'work'
  ) {
    return 6;
  }
  return 0;
}

function isMatchingTableSeparator(line: string, expectedCols: number): boolean {
  if (!isMarkdownTableRow(line)) {
    return false;
  }
  const cells = splitTableCells(line);
  return cells.length === expectedCols && cells.every((cell) => /^:?-{1,}:?$/.test(cell));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function maskErrorMessage(err: unknown, authToken?: string): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (!authToken) {
    return raw;
  }
  return raw.split(authToken).join('[REDACTED_TOKEN]');
}

function isOfflineNetworkError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) {
    return false;
  }
  const code = 'code' in err ? String((err as { code?: unknown }).code) : '';
  return (
    code === 'ECONNREFUSED' ||
    code === 'ECONNRESET' ||
    code === 'ENOTFOUND' ||
    code === 'EHOSTUNREACH' ||
    code === 'ENETUNREACH' ||
    code === 'ETIMEDOUT' ||
    code === 'UND_ERR_CONNECT_TIMEOUT' ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

function checkRefusalPayload(data: unknown): string | null {
  if (!isRecord(data)) {
    return 'Claude-Mem response must be a JSON object.';
  }
  if (data['isError'] === true || data['ok'] === false || data['success'] === false) {
    const errText =
      typeof data['error'] === 'string'
        ? data['error']
        : typeof data['message'] === 'string'
          ? data['message']
          : 'Worker returned an error refusal.';
    return errText;
  }
  return null;
}

function normalizeObservationList(
  rawList: unknown,
  expectedProject: string,
  authToken?: string,
): { observations: ClaudeMemObservationSummary[]; redactedCount: number } {
  if (!Array.isArray(rawList)) {
    return { observations: [], redactedCount: 0 };
  }
  const observations: ClaudeMemObservationSummary[] = [];
  let redactedCount = 0;

  for (const item of rawList) {
    if (!isRecord(item)) {
      continue;
    }
    // Fail-closed project isolation: drop any record missing or mismatching project.
    if (typeof item['project'] !== 'string' || item['project'] !== expectedProject) {
      continue;
    }
    const rawId = item['id'];
    if (typeof rawId !== 'number' && typeof rawId !== 'string') {
      continue;
    }
    let normalizedId: string;
    try {
      normalizedId = normalizeClaudeMemId(rawId);
    } catch {
      continue;
    }

    const redactOptString = (val: unknown): string | null => {
      if (typeof val !== 'string') {
        return null;
      }
      const res = redactClaudeMemText(val, authToken);
      if (res.redacted) {
        redactedCount += 1;
      }
      return res.text;
    };

    const rawFacts = Array.isArray(item['facts']) ? item['facts'] : [];
    const facts: string[] = [];
    for (const fact of rawFacts) {
      if (typeof fact === 'string') {
        const res = redactClaudeMemText(fact, authToken);
        if (res.redacted) {
          redactedCount += 1;
        }
        facts.push(res.text);
      }
    }

    observations.push({
      id: normalizedId,
      title: redactOptString(item['title']),
      type: typeof item['type'] === 'string' ? item['type'] : null,
      project: expectedProject,
      createdAt:
        typeof item['created_at'] === 'string'
          ? item['created_at']
          : typeof item['createdAt'] === 'string'
            ? item['createdAt']
            : null,
      facts,
      narrative: redactOptString(item['narrative']),
      text: redactOptString(item['text']),
    });
  }

  return { observations, redactedCount };
}

function extractMcpOrRawText(data: Record<string, unknown>): string {
  if (typeof data['text'] === 'string') {
    return data['text'];
  }
  if (typeof data['timeline'] === 'string') {
    return data['timeline'];
  }
  const content = data['content'];
  if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const block of content) {
      if (isRecord(block) && typeof block['text'] === 'string') {
        parts.push(block['text']);
      }
    }
    return parts.join('\n');
  }
  return '';
}

export function createClaudeMemRecallHost(
  options: ClaudeMemNetworkOptions = {},
): ClaudeMemRecallHost {
  if (options.allowSave !== undefined && options.allowSave !== false) {
    throw new Error('Claude-Mem write-back (allowSave) is disabled in PR #1.');
  }
  const allowRemote = options.allowRemote ?? false;
  const baseUrl = validateClaudeMemBaseUrl(
    options.baseUrl ?? CLAUDE_MEM_DEFAULT_BASE_URL,
    allowRemote,
  );
  const timeoutMs =
    typeof options.timeoutMs === 'number' &&
    Number.isInteger(options.timeoutMs) &&
    options.timeoutMs >= 500 &&
    options.timeoutMs <= 30_000
      ? options.timeoutMs
      : CLAUDE_MEM_DEFAULT_TIMEOUT_MS;
  const authToken =
    options.authToken !== undefined ? validateAuthToken(options.authToken) : undefined;
  const deps = options.deps ?? {};

  async function requestJson(
    pathAndQuery: string,
    init: { method: 'GET' | 'POST'; body?: string; includeAuth: boolean },
    signal?: AbortSignal,
  ): Promise<{ status: number; data: unknown }> {
    const targetUrl = new URL(pathAndQuery, baseUrl);
    const host = targetUrl.hostname.replace(/^\[|\]$/g, '');
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new Error('Claude-Mem request timed out.')),
      timeoutMs,
    );

    const onCallerAbort = () => {
      controller.abort(signal?.reason ?? new Error('Claude-Mem request aborted.'));
    };
    if (signal) {
      if (signal.aborted) {
        clearTimeout(timer);
        throw signal.reason ?? new Error('Claude-Mem request aborted.');
      }
      signal.addEventListener('abort', onCallerAbort, { once: true });
    }

    try {
      let pinnedAddress: Address | undefined;
      if (!allowRemote && isIP(host) === 0) {
        const resolveFn =
          deps.resolve ?? ((hostname: string) => lookup(hostname, { all: true, verbatim: true }));
        const addresses = await resolveFn(host);
        if (addresses.length === 0 || addresses.some((entry) => !isLoopbackIp(entry.address))) {
          throw new Error('Blocked non-loopback DNS resolution for Claude-Mem host.');
        }
        pinnedAddress = addresses[0];
      }

      return await new Promise<{ status: number; data: unknown }>(
        (resolvePromise, rejectPromise) => {
          const sendRequest =
            deps.request ?? (targetUrl.protocol === 'https:' ? httpsRequest : httpRequest);

          const headers: Record<string, string | number> = {
            Accept: 'application/json',
            'Accept-Encoding': 'gzip, deflate, identity',
            Connection: 'close',
            'User-Agent': CLAUDE_MEM_USER_AGENT,
          };
          if (init.body !== undefined) {
            headers['Content-Type'] = 'application/json';
            headers['Content-Length'] = Buffer.byteLength(init.body, 'utf8');
          }
          if (init.includeAuth && authToken !== undefined) {
            headers['Authorization'] = `Bearer ${authToken}`;
          }

          const pinned = pinnedAddress;
          const reqOptions: RequestOptions = {
            method: init.method,
            agent: false,
            signal: controller.signal,
            headers,
            ...(pinned
              ? {
                  lookup: (_hostname, lookupOpts, cb) => {
                    if (lookupOpts.all) {
                      cb(null, [{ address: pinned.address, family: pinned.family }]);
                    } else {
                      cb(null, pinned.address, pinned.family);
                    }
                  },
                }
              : {}),
          };

          const req = sendRequest(targetUrl, reqOptions, (response) => {
            const status = response.statusCode ?? 0;
            if (status >= 300 && status < 400) {
              response.destroy();
              req.destroy();
              rejectPromise(new Error(`Redirect responses (${status}) are refused.`));
              return;
            }

            let expectedContentLength: number | null = null;
            try {
              expectedContentLength = parseContentLengthHeader(response.headers['content-length']);
            } catch (err) {
              response.destroy();
              req.destroy();
              rejectPromise(err instanceof Error ? err : new Error(String(err)));
              return;
            }

            const chunks: Buffer[] = [];
            let wireTotal = 0;
            let settled = false;

            const fail = (err: Error) => {
              if (settled) {
                return;
              }
              settled = true;
              response.destroy();
              req.destroy();
              rejectPromise(err);
            };

            response.on('error', (err) => {
              fail(err instanceof Error ? err : new Error(String(err)));
            });
            response.on('data', (chunk: Buffer) => {
              wireTotal += chunk.length;
              if (wireTotal > CLAUDE_MEM_MAX_RESPONSE_BYTES) {
                fail(new Error(`Wire response exceeded ${CLAUDE_MEM_MAX_RESPONSE_BYTES} bytes.`));
                return;
              }
              chunks.push(chunk);
            });
            response.on('end', () => {
              if (settled) {
                return;
              }
              settled = true;
              try {
                if (expectedContentLength !== null && wireTotal !== expectedContentLength) {
                  throw new Error(
                    `Response length mismatch: expected ${expectedContentLength} bytes, got ${wireTotal}.`,
                  );
                }
                const rawBuffer = Buffer.concat(chunks, wireTotal);
                const contentEncoding = response.headers['content-encoding'];
                const decoded = decodeClaudeMemBody(rawBuffer, contentEncoding);
                const data = parseSafeClaudeMemJson(decoded);
                resolvePromise({ status, data });
              } catch (err) {
                rejectPromise(err instanceof Error ? err : new Error(String(err)));
              }
            });
          });

          req.on('error', (err) => rejectPromise(err));
          if (init.body !== undefined) {
            req.write(init.body, 'utf8');
          }
          req.end();
        },
      );
    } finally {
      clearTimeout(timer);
      if (signal) {
        signal.removeEventListener('abort', onCallerAbort);
      }
    }
  }

  return {
    schemaVersion: CLAUDE_MEM_SCHEMA_VERSION,

    async health(signal?: AbortSignal): Promise<ClaudeMemHealthResult> {
      try {
        // GET /api/health MUST send zero auth headers.
        const { status, data } = await requestJson(
          '/api/health',
          { method: 'GET', includeAuth: false },
          signal,
        );
        if (status < 200 || status >= 300) {
          return {
            schemaVersion: CLAUDE_MEM_SCHEMA_VERSION,
            ok: false,
            offline: false,
            error: `Health check returned HTTP ${status}.`,
          };
        }
        const refusal = checkRefusalPayload(data);
        if (refusal !== null) {
          return {
            schemaVersion: CLAUDE_MEM_SCHEMA_VERSION,
            ok: false,
            offline: false,
            error: refusal,
          };
        }
        const record = data as Record<string, unknown>;
        const statusStr = typeof record['status'] === 'string' ? record['status'] : undefined;
        const normalizedStatus = statusStr?.toLowerCase();
        const explicitPositive =
          record['ok'] === true ||
          record['healthy'] === true ||
          normalizedStatus === 'ok' ||
          normalizedStatus === 'healthy' ||
          normalizedStatus === 'ready';
        if (!explicitPositive || record['healthy'] === false) {
          return {
            schemaVersion: CLAUDE_MEM_SCHEMA_VERSION,
            ok: false,
            offline: false,
            error: 'Health check lacked positive confirmation.',
          };
        }
        return {
          schemaVersion: CLAUDE_MEM_SCHEMA_VERSION,
          ok: true,
          ...(statusStr !== undefined ? { status: statusStr } : {}),
        };
      } catch (err) {
        return {
          schemaVersion: CLAUDE_MEM_SCHEMA_VERSION,
          ok: false,
          offline: isOfflineNetworkError(err),
          error: maskErrorMessage(err, authToken),
        };
      }
    },

    async search(
      params: ClaudeMemSearchParams,
      signal?: AbortSignal,
    ): Promise<ClaudeMemSearchResult> {
      const project = validateClaudeMemProject(params.project);
      const query = params.query.trim();
      if (query.length === 0 || query.length > 2000) {
        throw new Error('Claude-Mem search query must be a non-empty string up to 2000 chars.');
      }
      const limit =
        typeof params.limit === 'number' && Number.isInteger(params.limit)
          ? Math.max(1, Math.min(50, params.limit))
          : 10;

      const qs = new URLSearchParams();
      qs.set('format', 'json');
      qs.set('query', query);
      qs.set('project', project);
      qs.set('limit', String(limit));
      if (typeof params.obsType === 'string' && params.obsType.trim().length > 0) {
        // Map obsType to params["obs_type"] without overwriting params["type"].
        qs.set('obs_type', params.obsType.trim());
      }

      try {
        const { status, data } = await requestJson(
          `/api/search?${qs.toString()}`,
          { method: 'GET', includeAuth: true },
          signal,
        );
        if (status < 200 || status >= 300) {
          return {
            schemaVersion: CLAUDE_MEM_SCHEMA_VERSION,
            ok: false,
            offline: false,
            error: `Search failed with HTTP ${status}.`,
            project,
            query,
            observations: [],
            total: 0,
            redactedCount: 0,
          };
        }
        const refusal = checkRefusalPayload(data);
        if (refusal !== null) {
          return {
            schemaVersion: CLAUDE_MEM_SCHEMA_VERSION,
            ok: false,
            offline: false,
            error: refusal,
            project,
            query,
            observations: [],
            total: 0,
            redactedCount: 0,
          };
        }
        const record = data as Record<string, unknown>;
        const rawObs = Array.isArray(record['observations'])
          ? record['observations']
          : Array.isArray(record['results'])
            ? record['results']
            : [];
        const { observations, redactedCount } = normalizeObservationList(
          rawObs,
          project,
          authToken,
        );
        return {
          schemaVersion: CLAUDE_MEM_SCHEMA_VERSION,
          ok: true,
          project,
          query,
          observations,
          total: observations.length,
          redactedCount,
        };
      } catch (err) {
        return {
          schemaVersion: CLAUDE_MEM_SCHEMA_VERSION,
          ok: false,
          offline: isOfflineNetworkError(err),
          error: maskErrorMessage(err, authToken),
          project,
          query,
          observations: [],
          total: 0,
          redactedCount: 0,
        };
      }
    },

    async timeline(
      params: ClaudeMemTimelineParams,
      signal?: AbortSignal,
    ): Promise<ClaudeMemTimelineResult> {
      const project = validateClaudeMemProject(params.project);
      const hasAnchor = params.anchor !== undefined;
      const trimmedQuery = typeof params.query === 'string' ? params.query.trim() : '';
      const hasQuery = trimmedQuery.length > 0;
      if (hasAnchor === hasQuery) {
        throw new Error('Claude-Mem timeline requires exactly one of anchor or query.');
      }
      const normalizedAnchor =
        hasAnchor && params.anchor !== undefined ? normalizeClaudeMemId(params.anchor) : null;

      const depthBefore =
        typeof params.depthBefore === 'number' && Number.isInteger(params.depthBefore)
          ? Math.max(0, Math.min(20, params.depthBefore))
          : 3;
      const depthAfter =
        typeof params.depthAfter === 'number' && Number.isInteger(params.depthAfter)
          ? Math.max(0, Math.min(20, params.depthAfter))
          : 3;

      const qs = new URLSearchParams();
      qs.set('project', project);
      if (normalizedAnchor !== null) {
        qs.set('anchor', normalizedAnchor);
      } else {
        qs.set('query', trimmedQuery);
      }
      qs.set('depth_before', String(depthBefore));
      qs.set('depth_after', String(depthAfter));

      try {
        const { status, data } = await requestJson(
          `/api/timeline?${qs.toString()}`,
          { method: 'GET', includeAuth: true },
          signal,
        );
        if (status < 200 || status >= 300) {
          return {
            schemaVersion: CLAUDE_MEM_SCHEMA_VERSION,
            ok: false,
            offline: false,
            error: `Timeline failed with HTTP ${status}.`,
            project,
            anchorId: normalizedAnchor,
            observationIds: [],
            rawSummary: '',
            redactedCount: 0,
          };
        }
        // Check isError / refusal BEFORE any ID extraction.
        const refusal = checkRefusalPayload(data);
        if (refusal !== null) {
          return {
            schemaVersion: CLAUDE_MEM_SCHEMA_VERSION,
            ok: false,
            offline: false,
            error: refusal,
            project,
            anchorId: normalizedAnchor,
            observationIds: [],
            rawSummary: '',
            redactedCount: 0,
          };
        }

        const record = data as Record<string, unknown>;
        const rawText = extractMcpOrRawText(record);
        const observationIds = extractTimelineIdTokens(rawText);
        const redactedSummary = redactClaudeMemText(rawText, authToken);

        return {
          schemaVersion: CLAUDE_MEM_SCHEMA_VERSION,
          ok: true,
          project,
          anchorId: normalizedAnchor ?? observationIds[0] ?? null,
          observationIds,
          rawSummary: redactedSummary.text.slice(0, 16_000),
          redactedCount: redactedSummary.redacted ? 1 : 0,
        };
      } catch (err) {
        return {
          schemaVersion: CLAUDE_MEM_SCHEMA_VERSION,
          ok: false,
          offline: isOfflineNetworkError(err),
          error: maskErrorMessage(err, authToken),
          project,
          anchorId: normalizedAnchor,
          observationIds: [],
          rawSummary: '',
          redactedCount: 0,
        };
      }
    },

    async observationsBatch(
      params: ClaudeMemObservationsBatchParams,
      signal?: AbortSignal,
    ): Promise<ClaudeMemBatchResult> {
      const project = validateClaudeMemProject(params.project);
      if (!Array.isArray(params.ids) || params.ids.length === 0 || params.ids.length > 100) {
        throw new Error('Claude-Mem observationsBatch requires 1 to 100 positive observation IDs.');
      }
      const uniqueIds: string[] = [];
      const seen = new Set<string>();
      for (const id of params.ids) {
        const normalizedId = normalizeClaudeMemId(id);
        if (!seen.has(normalizedId)) {
          seen.add(normalizedId);
          uniqueIds.push(normalizedId);
        }
      }
      const limit =
        typeof params.limit === 'number' && Number.isInteger(params.limit)
          ? Math.max(1, Math.min(100, params.limit))
          : uniqueIds.length;
      const slicedIds = uniqueIds.slice(0, limit);

      try {
        // Every element in slicedIds is validated against /^[1-9]\d{0,19}$/,
        // so serializing unquoted numeric JSON tokens preserves 17..20-digit IDs losslessly.
        const body = `{"ids":[${slicedIds.join(',')}],"project":${JSON.stringify(project)},"countAccess":false}`;
        const { status, data } = await requestJson(
          '/api/observations/batch',
          { method: 'POST', body, includeAuth: true },
          signal,
        );
        if (status < 200 || status >= 300) {
          return {
            schemaVersion: CLAUDE_MEM_SCHEMA_VERSION,
            ok: false,
            offline: false,
            error: `Observations batch failed with HTTP ${status}.`,
            project,
            observations: [],
            redactedCount: 0,
          };
        }
        const refusal = checkRefusalPayload(data);
        if (refusal !== null) {
          return {
            schemaVersion: CLAUDE_MEM_SCHEMA_VERSION,
            ok: false,
            offline: false,
            error: refusal,
            project,
            observations: [],
            redactedCount: 0,
          };
        }
        const record = data as Record<string, unknown>;
        const rawObs = Array.isArray(record['observations'])
          ? record['observations']
          : Array.isArray(record['items'])
            ? record['items']
            : [];
        const { observations, redactedCount } = normalizeObservationList(
          rawObs,
          project,
          authToken,
        );
        return {
          schemaVersion: CLAUDE_MEM_SCHEMA_VERSION,
          ok: true,
          project,
          observations,
          redactedCount,
        };
      } catch (err) {
        return {
          schemaVersion: CLAUDE_MEM_SCHEMA_VERSION,
          ok: false,
          offline: isOfflineNetworkError(err),
          error: maskErrorMessage(err, authToken),
          project,
          observations: [],
          redactedCount: 0,
        };
      }
    },
  };
}

export function createClaudeMemRun(
  config: { claudeMem?: ClaudeMemConfig | undefined } | null | undefined,
  deps?: ClaudeMemNetworkDependencies,
): { host: ClaudeMemRecallHost; project: string } | undefined {
  const cm = config?.claudeMem;
  if (!cm || cm.enabled !== true || cm.allowSave !== false) {
    return undefined;
  }
  let project: string;
  try {
    project = validateClaudeMemProject(cm.project);
    validateClaudeMemBaseUrl(cm.baseUrl, cm.allowRemote);
  } catch {
    return undefined;
  }
  const host = createClaudeMemRecallHost({
    baseUrl: cm.baseUrl,
    allowRemote: cm.allowRemote,
    allowSave: false,
    timeoutMs: cm.timeoutMs,
    ...(deps ? { deps } : {}),
  });
  return { host, project };
}
