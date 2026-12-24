import { randomUUID } from 'node:crypto';
import { lookup as dnsLookup } from 'node:dns/promises';
import { open, readFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { extname, isAbsolute, relative as relativePath, sep } from 'node:path';
import type { AttachmentContext, ProjectContext, ReferenceUrlContext } from '@open-codesign/core';
import {
  CodesignError,
  ERROR_CODES,
  formatDesignMdForPrompt,
  type LocalInputFile,
  validateDesignMd,
} from '@open-codesign/shared';
import {
  collapseWhitespace,
  extractHtmlElementInner,
  getHtmlAttribute,
  removeHtmlElementBlocks,
  stripHtmlTags,
} from '@open-codesign/shared/html-utils';
import type { DocumentTextLimits, OoxmlFormat } from './document-text';
import type { MountedReferenceEntry } from './reference-overlay';
import { resolveSafeWorkspaceChildPath } from './workspace-reader';

const TEXT_EXTS = new Set([
  '.css',
  '.csv',
  '.html',
  '.js',
  '.json',
  '.jsx',
  '.less',
  '.md',
  '.mjs',
  '.scss',
  '.svg',
  '.ts',
  '.tsx',
  '.txt',
  '.xml',
  '.yaml',
  '.yml',
]);

const IMAGE_MIME_TYPES: Record<string, string> = {
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.gif': 'image/gif',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

function sniffImageMimeType(buffer: Buffer): string | null {
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (
    buffer.length >= 6 &&
    (buffer.toString('ascii', 0, 6) === 'GIF87a' || buffer.toString('ascii', 0, 6) === 'GIF89a')
  ) {
    return 'image/gif';
  }
  if (buffer.length >= 2 && buffer[0] === 0x42 && buffer[1] === 0x4d) {
    return 'image/bmp';
  }
  return null;
}

const MAX_ATTACHMENT_CHARS = 6_000;
const MAX_TEXT_ATTACHMENT_BYTES = 256_000;
const MAX_BINARY_ATTACHMENT_BYTES = 10_000_000; // 10MB - images get a full read for the data URL, Office documents a full read for their text; other binary files stay filename-only
const ATTACHMENT_READ_CHUNK_BYTES = 64 * 1024;
// Only MAX_ATTACHMENT_CHARS of a document reach the prompt, so these bound the work of reading it,
// not what the model sees. They are the attachment's own numbers: the Files tab preview keeps its own.
const DOCUMENT_ATTACHMENT_LIMITS: DocumentTextLimits = {
  maxSections: 30,
  maxParagraphs: 400,
  maxLinesPerSlide: 40,
  maxRowsPerSheet: 200,
  maxCellsPerRow: 20,
  maxLineChars: 500,
  maxUnpackedBytes: 32 * 1024 * 1024,
  markCuts: true,
};
const DOCUMENT_FORMATS: Record<string, OoxmlFormat> = {
  '.docx': 'docx',
  '.pptx': 'pptx',
  '.xlsx': 'xlsx',
};
const MAX_URL_EXCERPT_CHARS = 1_200;
const MAX_URL_TITLE_CHARS = 200;
const MAX_URL_DESCRIPTION_CHARS = 500;
const MIN_VIRTUAL_MOUNT_CHARS = 800;
const MAX_URL_RESPONSE_BYTES = 256_000;
const MAX_REFERENCE_URL_REDIRECTS = 3;
const MAX_PROJECT_CONTEXT_CHARS = 10_000;
const MAX_PROJECT_SETTINGS_CHARS = 4_000;
const REFERENCE_CONTENT_TYPES = ['text/html', 'application/xhtml+xml'];
const ALLOWED_PROJECT_SETTING_KEYS = new Set([
  'schemaVersion',
  'artifactType',
  'brandRef',
  'defaultBrandRef',
  'density',
  'designSystemPath',
  'fidelity',
  'language',
  'preferredSkills',
  'theme',
  'viewport',
]);

type ReferenceHostResolver = (hostname: string) => Promise<string[]>;
type ReferenceFetcher = (
  safeUrl: string,
  signal: AbortSignal,
  resolveReferenceHost: ReferenceHostResolver,
) => Promise<Response>;

async function defaultResolveReferenceHost(hostname: string): Promise<string[]> {
  const addresses = await dnsLookup(hostname, { all: true, verbatim: true });
  return addresses.map((entry) => entry.address);
}

function parseReferenceHttpUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch (error) {
    throw new CodesignError(
      'Reference URL is not a valid HTTP(S) URL',
      ERROR_CODES.REFERENCE_URL_UNSUPPORTED,
      { cause: error },
    );
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new CodesignError(
      `Unsupported reference URL protocol "${parsed.protocol || 'unknown'}"`,
      ERROR_CODES.REFERENCE_URL_UNSUPPORTED,
    );
  }
  if (parsed.username || parsed.password) {
    throw new CodesignError(
      'Reference URL must not include embedded credentials',
      ERROR_CODES.REFERENCE_URL_UNSUPPORTED,
    );
  }
  if (isPrivateReferenceHostname(parsed.hostname)) {
    throw new CodesignError(
      `Reference URL host "${parsed.hostname}" is not allowed`,
      ERROR_CODES.REFERENCE_URL_UNSUPPORTED,
    );
  }
  return parsed;
}

function isPrivateReferenceHostname(rawHostname: string): boolean {
  const hostname = rawHostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/g, '');
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local')) {
    return true;
  }

  const ipVersion = net.isIP(hostname);
  if (ipVersion === 4) return isPrivateIpv4(hostname);
  if (ipVersion === 6) return isPrivateIpv6(hostname);
  return false;
}

async function validateResolvedReferenceHost(
  parsedUrl: URL,
  resolveReferenceHost: ReferenceHostResolver,
  signal: AbortSignal,
): Promise<void> {
  const hostname = parsedUrl.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/g, '');
  if (net.isIP(hostname)) return;

  try {
    await resolvePublicReferenceAddresses(hostname, resolveReferenceHost, signal);
  } catch (cause) {
    if (cause instanceof CodesignError) throw cause;
    throw new CodesignError(
      `Reference URL host "${parsedUrl.hostname}" could not be resolved`,
      ERROR_CODES.REFERENCE_URL_FETCH_FAILED,
      { cause },
    );
  }
}

async function resolvePublicReferenceAddresses(
  hostname: string,
  resolveReferenceHost: ReferenceHostResolver,
  signal: AbortSignal,
): Promise<string[]> {
  if (signal.aborted) {
    throw new CodesignError(
      `Reference URL request timed out while resolving ${hostname}`,
      ERROR_CODES.REFERENCE_URL_FETCH_TIMEOUT,
    );
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      reject(
        new CodesignError(
          `Reference URL request timed out while resolving ${hostname}`,
          ERROR_CODES.REFERENCE_URL_FETCH_TIMEOUT,
        ),
      );
    };
    signal.addEventListener('abort', onAbort, { once: true });
    resolveReferenceHost(hostname)
      .then((addresses) => {
        if (addresses.length === 0) {
          reject(
            new CodesignError(
              `Reference URL host "${hostname}" resolved to no addresses`,
              ERROR_CODES.REFERENCE_URL_FETCH_FAILED,
            ),
          );
          return;
        }
        const blocked = addresses.find((address) => isPrivateReferenceHostname(address));
        if (blocked !== undefined) {
          reject(
            new CodesignError(
              `Reference URL host "${hostname}" resolved to a blocked address`,
              ERROR_CODES.REFERENCE_URL_UNSUPPORTED,
            ),
          );
          return;
        }
        resolve(addresses);
      }, reject)
      .finally(() => {
        signal.removeEventListener('abort', onAbort);
      });
  });
}

function isPrivateIpv4(hostname: string): boolean {
  const parts = hostname.split('.').map((part) => Number(part));
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === undefined || b === undefined || c === undefined) return true;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

function isPrivateIpv6(hostname: string): boolean {
  if (hostname === '::' || hostname === '::1') return true;
  if (hostname.startsWith('fc') || hostname.startsWith('fd')) return true;
  if (/^fe[89ab]/.test(hostname)) return true;
  if (hostname.startsWith('ff')) return true;
  if (hostname.startsWith('2001:db8')) return true;
  if (!hostname.startsWith('::ffff:')) return false;

  const suffix = hostname.slice('::ffff:'.length);
  if (suffix.includes('.')) return isPrivateIpv4(suffix);
  const hextets = suffix.split(':');
  if (hextets.length !== 2) return true;
  if (!hextets.every((part) => /^[0-9a-f]{1,4}$/i.test(part))) return true;
  const high = Number.parseInt(hextets[0] ?? '', 16);
  const low = Number.parseInt(hextets[1] ?? '', 16);
  if (!Number.isInteger(high) || !Number.isInteger(low)) return true;
  if (high < 0 || high > 0xffff || low < 0 || low > 0xffff) return true;
  return isPrivateIpv4(
    [high >> 8, high & 0xff, low >> 8, low & 0xff].map((part) => String(part)).join('.'),
  );
}

function cleanText(raw: string, maxChars: number): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxChars);
}

function stripHtml(raw: string): string {
  return collapseWhitespace(
    stripHtmlTags(removeHtmlElementBlocks(removeHtmlElementBlocks(raw, 'script'), 'style')),
  ).trim();
}

function metaDescription(html: string): string | undefined {
  let description: string | undefined;
  const lower = html.toLowerCase();
  let cursor = 0;
  while (cursor < html.length) {
    const start = lower.indexOf('<meta', cursor);
    if (start < 0) break;
    const next = lower[start + 5] ?? '';
    if (next !== '>' && next.trim().length !== 0) {
      cursor = start + 5;
      continue;
    }
    const end = html.indexOf('>', start);
    if (end < 0) break;
    const attrs = html.slice(start + 5, end);
    const name = getHtmlAttribute(attrs, 'name')?.toLowerCase();
    const property = getHtmlAttribute(attrs, 'property')?.toLowerCase();
    if (name === 'description' || property === 'og:description') {
      const content = getHtmlAttribute(attrs, 'content');
      if (content) description = content;
    }
    cursor = end + 1;
  }
  return description;
}

function isProbablyText(buffer: Buffer, extension: string): boolean {
  if (TEXT_EXTS.has(extension)) return true;
  const probe = buffer.subarray(0, 512);
  return !probe.includes(0);
}

function isMissingFile(err: unknown): boolean {
  return (err as NodeJS.ErrnoException).code === 'ENOENT';
}

async function readWorkspaceText(
  workspaceRoot: string,
  relativePath: string,
  maxChars: number,
): Promise<string | undefined> {
  let filePath: string;
  try {
    filePath = await resolveSafeWorkspaceChildPath(workspaceRoot, relativePath);
  } catch (cause) {
    throw new CodesignError(
      `Project context path is invalid: ${relativePath}`,
      ERROR_CODES.CONFIG_SCHEMA_INVALID,
      { cause },
    );
  }
  try {
    const text = await readFile(filePath, 'utf8');
    return cleanText(text, maxChars);
  } catch (err) {
    if (isMissingFile(err)) return undefined;
    throw new CodesignError(
      `Failed to read project context file "${relativePath}"`,
      ERROR_CODES.CONFIG_READ_FAILED,
      { cause: err },
    );
  }
}

async function readWorkspaceRawText(
  workspaceRoot: string,
  relativePath: string,
): Promise<string | undefined> {
  let filePath: string;
  try {
    filePath = await resolveSafeWorkspaceChildPath(workspaceRoot, relativePath);
  } catch (cause) {
    throw new CodesignError(
      `Project context path is invalid: ${relativePath}`,
      ERROR_CODES.CONFIG_SCHEMA_INVALID,
      { cause },
    );
  }
  try {
    return await readFile(filePath, 'utf8');
  } catch (err) {
    if (isMissingFile(err)) return undefined;
    throw new CodesignError(
      `Failed to read project context file "${relativePath}"`,
      ERROR_CODES.CONFIG_READ_FAILED,
      { cause: err },
    );
  }
}

function designMdContext(raw: string): Pick<ProjectContext, 'designMd' | 'invalidDesignMd'> {
  const findings = validateDesignMd(raw);
  const errors = findings.filter((finding) => finding.severity === 'error');
  if (errors.length > 0) {
    return {
      invalidDesignMd: {
        errors: errors.map((finding) => `${finding.path}: ${finding.message}`).slice(0, 10),
        raw: cleanText(raw, MAX_PROJECT_CONTEXT_CHARS),
      },
    };
  }
  try {
    return { designMd: formatDesignMdForPrompt(raw) };
  } catch (cause) {
    return {
      invalidDesignMd: {
        errors: [
          `DESIGN.md could not be prepared for prompt context: ${
            cause instanceof Error ? cause.message : String(cause)
          }`,
        ],
        raw: cleanText(raw, MAX_PROJECT_CONTEXT_CHARS),
      },
    };
  }
}

function safeProjectSettings(raw: string): string | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch (err) {
    throw new CodesignError(
      '.codesign/settings.json is not valid JSON',
      ERROR_CODES.CONFIG_PARSE_FAILED,
      { cause: err },
    );
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new CodesignError(
      '.codesign/settings.json must contain an object',
      ERROR_CODES.CONFIG_SCHEMA_INVALID,
    );
  }
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (!ALLOWED_PROJECT_SETTING_KEYS.has(key)) continue;
    if (/key|secret|token|password/i.test(key)) continue;
    if (
      value === null ||
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean' ||
      (Array.isArray(value) && value.every((item) => typeof item === 'string'))
    ) {
      safe[key] = value;
    }
  }
  const text = JSON.stringify(safe, null, 2);
  return text === '{}' ? undefined : cleanText(text, MAX_PROJECT_SETTINGS_CHARS);
}

async function readProjectContext(workspaceRoot: string | undefined): Promise<ProjectContext> {
  if (!workspaceRoot) return {};
  const [agentsMd, rawDesignMd, rawSettings] = await Promise.all([
    readWorkspaceText(workspaceRoot, 'AGENTS.md', MAX_PROJECT_CONTEXT_CHARS),
    readWorkspaceRawText(workspaceRoot, 'DESIGN.md'),
    readWorkspaceText(workspaceRoot, '.codesign/settings.json', MAX_PROJECT_SETTINGS_CHARS),
  ]);
  const settingsJson = rawSettings === undefined ? undefined : safeProjectSettings(rawSettings);
  const designMd = rawDesignMd === undefined ? {} : designMdContext(rawDesignMd);
  return {
    ...(agentsMd !== undefined ? { agentsMd } : {}),
    ...designMd,
    ...(settingsJson !== undefined ? { settingsJson } : {}),
  };
}

const WORKSPACE_ATTACHMENT_DIRS = ['references', 'assets'] as const;

function normalizePromptPath(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/^\/+/, '');
}

function workspaceAttachmentRelativePath(filePath: string): string | null {
  const normalized = filePath.replace(/\\/g, '/');
  const alreadyRelative = normalizePromptPath(normalized);
  if (WORKSPACE_ATTACHMENT_DIRS.some((dir) => alreadyRelative.startsWith(`${dir}/`))) {
    return alreadyRelative;
  }

  for (const dir of WORKSPACE_ATTACHMENT_DIRS) {
    const marker = `/${dir}/`;
    const index = normalized.lastIndexOf(marker);
    if (index !== -1) return normalized.slice(index + 1);
  }
  return null;
}

async function openAttachment(
  file: LocalInputFile,
  workspaceRoot: string | undefined,
): Promise<{
  handle: Awaited<ReturnType<typeof open>>;
  promptPath: string;
  inWorkspace: boolean;
}> {
  const candidates: Array<{ readPath: string; promptPath: string; inWorkspace: boolean }> = [];

  if (!isAbsolute(file.path)) {
    if (workspaceRoot !== undefined) {
      const promptPath = normalizePromptPath(file.path);
      candidates.push({
        readPath: await resolveSafeWorkspaceChildPath(workspaceRoot, promptPath),
        promptPath,
        inWorkspace: true,
      });
    } else {
      candidates.push({ readPath: file.path, promptPath: file.path, inWorkspace: false });
    }
  } else {
    const relative = workspaceRoot === undefined ? null : relativePath(workspaceRoot, file.path);
    const inWorkspace =
      relative !== null &&
      relative.length > 0 &&
      relative !== '..' &&
      !relative.startsWith(`..${sep}`) &&
      !isAbsolute(relative);
    const ownedPromptPath = inWorkspace ? normalizePromptPath(relative) : file.name;
    // An explicit existing attachment wins over a same-named workspace file.
    // Keep host paths out of prompt text without changing which bytes are read.
    candidates.push({ readPath: file.path, promptPath: ownedPromptPath, inWorkspace });
    if (workspaceRoot !== undefined) {
      const rebasedPath = workspaceAttachmentRelativePath(file.path);
      if (rebasedPath !== null) {
        candidates.push({
          readPath: await resolveSafeWorkspaceChildPath(workspaceRoot, rebasedPath),
          promptPath: rebasedPath,
          inWorkspace: true,
        });
      }
    }
  }

  let lastError: unknown;
  for (const candidate of candidates) {
    try {
      return {
        handle: await open(candidate.readPath, 'r'),
        promptPath: candidate.promptPath,
        inWorkspace: candidate.inWorkspace,
      };
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError;
}

/**
 * A DOCX, PPTX or XLSX attachment as text. A file that cannot be read as that format fails the
 * attachment, with a message that names the file, and so the send, before any model request:
 * the model is never left to plan around a file it did not read. Formats this does not read
 * (PDF, the legacy binary Office formats) keep the filename note.
 */
interface AttachmentReadResult {
  attachment: AttachmentContext;
  mounted?: MountedReferenceEntry | undefined;
}

interface ReadableFileHandle {
  read: Awaited<ReturnType<typeof open>>['read'];
}

interface BoundedHandleReadResult {
  buffer: Buffer;
  exceededLimit: boolean;
}

async function readHandlePrefix(handle: ReadableFileHandle, maxBytes: number): Promise<Buffer> {
  const buf = Buffer.allocUnsafe(maxBytes);
  let total = 0;
  while (total < maxBytes) {
    const { bytesRead } = await handle.read(buf, total, maxBytes - total, total);
    if (bytesRead === 0) break;
    total += bytesRead;
  }
  return buf.subarray(0, total);
}

/**
 * Read from an already-opened handle in bounded chunks up to EOF or `maxBytes + 1`
 * bytes so short reads never truncate content and files that grow past `maxBytes`
 * (including concurrently after `stat()`) are rejected cleanly without unbounded allocation.
 */
export async function readAttachmentHandleBounded(
  handle: ReadableFileHandle,
  maxBytes: number,
  startOffset = 0,
  prefix: Buffer = Buffer.alloc(0),
): Promise<BoundedHandleReadResult> {
  if (prefix.length > maxBytes) {
    return { buffer: Buffer.alloc(0), exceededLimit: true };
  }
  const chunks: Buffer[] = prefix.length > 0 ? [prefix] : [];
  let totalBytes = prefix.length;
  let position = startOffset;
  const targetBytes = maxBytes + 1;

  while (totalBytes < targetBytes) {
    const remaining = targetBytes - totalBytes;
    const chunkSize = Math.min(ATTACHMENT_READ_CHUNK_BYTES, remaining);
    const chunk = Buffer.allocUnsafe(chunkSize);
    const { bytesRead } = await handle.read(chunk, 0, chunkSize, position);
    if (bytesRead === 0) {
      break;
    }
    position += bytesRead;
    totalBytes += bytesRead;
    if (totalBytes > maxBytes) {
      return { buffer: Buffer.alloc(0), exceededLimit: true };
    }
    chunks.push(chunk.subarray(0, bytesRead));
  }

  const singleChunk = chunks.length === 1 ? chunks[0] : undefined;
  return {
    buffer: singleChunk !== undefined ? singleChunk : Buffer.concat(chunks, totalBytes),
    exceededLimit: false,
  };
}

function attachmentTooLargeError(name: string, sizeLabel: string, isText: boolean): CodesignError {
  return new CodesignError(
    isText
      ? `Text attachment "${name}" is too large (${sizeLabel}). Maximum is ${MAX_TEXT_ATTACHMENT_BYTES} bytes.`
      : `Binary attachment "${name}" is too large (${sizeLabel}). Maximum is ${MAX_BINARY_ATTACHMENT_BYTES / 1_000_000}MB.`,
    ERROR_CODES.ATTACHMENT_TOO_LARGE,
  );
}

async function readDocumentAttachment(
  file: LocalInputFile,
  workspaceRoot: string | undefined,
  format: OoxmlFormat,
): Promise<AttachmentReadResult> {
  const label = format.toUpperCase();
  let bytes: Buffer;
  let promptPath = file.path;
  let handle: Awaited<ReturnType<typeof open>> | null = null;
  try {
    const opened = await openAttachment(file, workspaceRoot);
    handle = opened.handle;
    promptPath = opened.promptPath;
    const { size } = await handle.stat();
    if (size > MAX_BINARY_ATTACHMENT_BYTES) {
      throw attachmentTooLargeError(file.name, `${size} bytes`, false);
    }
    const readResult = await readAttachmentHandleBounded(handle, MAX_BINARY_ATTACHMENT_BYTES);
    if (readResult.exceededLimit) {
      throw attachmentTooLargeError(file.name, `>${MAX_BINARY_ATTACHMENT_BYTES} bytes`, false);
    }
    bytes = readResult.buffer;
  } catch (error) {
    if (error instanceof CodesignError) throw error;
    if (handle === null && file.size > MAX_BINARY_ATTACHMENT_BYTES) {
      throw attachmentTooLargeError(file.name, `${file.size} bytes`, false);
    }
    throw new CodesignError(
      `Failed to read attachment "${file.path}"`,
      ERROR_CODES.ATTACHMENT_READ_FAILED,
      { cause: error },
    );
  } finally {
    await handle?.close();
  }

  // Loaded on first use: JSZip and the parsers are not needed until someone attaches a document.
  const { DocumentTooLargeError, formatDocumentText, readOoxmlText } = await import(
    './document-text'
  );
  let text: Awaited<ReturnType<typeof readOoxmlText>>;
  try {
    text = await readOoxmlText(bytes, format, DOCUMENT_ATTACHMENT_LIMITS);
  } catch (error) {
    if (error instanceof DocumentTooLargeError) {
      throw new CodesignError(
        `${label} attachment "${file.name}" holds more than ${DOCUMENT_ATTACHMENT_LIMITS.maxUnpackedBytes / (1024 * 1024)}MB of text once unpacked. Attach a smaller file.`,
        ERROR_CODES.ATTACHMENT_TOO_LARGE,
        { cause: error },
      );
    }
    throw new CodesignError(
      `Could not read "${file.name}" as a ${label} file.`,
      ERROR_CODES.ATTACHMENT_READ_FAILED,
      { cause: error },
    );
  }
  if (text.missingPart !== null) {
    throw new CodesignError(
      `Could not read "${file.name}" as a ${label} file: it has no ${text.missingPart}.`,
      ERROR_CODES.ATTACHMENT_READ_FAILED,
    );
  }

  const full = cleanText(formatDocumentText(text, format), Number.MAX_SAFE_INTEGER);
  if (full.length === 0) {
    return {
      attachment: { name: file.name, path: promptPath, note: `${label} file with no text in it.` },
    };
  }
  const truncated = full.length > MAX_ATTACHMENT_CHARS;
  const shouldMount = full.length > MIN_VIRTUAL_MOUNT_CHARS;
  const mountId = shouldMount ? `att-${randomUUID()}` : undefined;
  const mounted: MountedReferenceEntry | undefined =
    mountId !== undefined
      ? {
          mountId,
          suggestedFilename: file.name,
          sourceLabel: file.name,
          sourceKind: 'attachment',
          fullText: full,
          ...(truncated
            ? {
                extractionTruncatedNote: `Text extracted from ${label} under bounded document limits.`,
              }
            : {}),
        }
      : undefined;
  return {
    attachment: {
      name: file.name,
      path: promptPath,
      excerpt: full.slice(0, MAX_ATTACHMENT_CHARS),
      ...(mountId !== undefined ? { mountId } : {}),
      note: `Text extracted from a ${label} file; layout, images and charts are not included.${
        truncated ? ` Excerpt truncated to the first ${MAX_ATTACHMENT_CHARS} characters.` : ''
      }`,
    },
    ...(mounted !== undefined ? { mounted } : {}),
  };
}

async function readAttachment(
  file: LocalInputFile,
  workspaceRoot: string | undefined,
): Promise<AttachmentReadResult> {
  const extension = extname(file.name).toLowerCase();
  const imageMimeType = IMAGE_MIME_TYPES[extension];

  // Binary attachments (images, etc) - images need full content for data URL
  // So allow larger size limit than text
  const isKnownTextExtension = TEXT_EXTS.has(extension);
  const maxFileBytes = isKnownTextExtension
    ? MAX_TEXT_ATTACHMENT_BYTES
    : MAX_BINARY_ATTACHMENT_BYTES;

  const documentFormat = DOCUMENT_FORMATS[extension];
  if (documentFormat !== undefined) {
    return readDocumentAttachment(file, workspaceRoot, documentFormat);
  }

  let buffer: Buffer;
  let handle: Awaited<ReturnType<typeof open>> | null = null;
  let promptPath = file.path;
  let inWorkspace = false;
  try {
    const opened = await openAttachment(file, workspaceRoot);
    handle = opened.handle;
    promptPath = opened.promptPath;
    inWorkspace = opened.inWorkspace;

    const { size: actualSize } = await handle.stat();
    if (actualSize > maxFileBytes) {
      throw attachmentTooLargeError(file.name, `${actualSize} bytes`, isKnownTextExtension);
    }

    // Always read a small probe first to detect if it's actually text
    const probe = await readHandlePrefix(handle, 512);

    const looksText = isProbablyText(probe, extension);
    if (looksText && actualSize > MAX_TEXT_ATTACHMENT_BYTES) {
      // Any file that looks like text must obey the text size limit regardless of extension
      throw attachmentTooLargeError(file.name, `${actualSize} bytes`, true);
    }

    if (!looksText) {
      // Read the full binary when the extension is a known image OR the probe
      // looks like image bytes (clipboard pastes sometimes lack a useful name).
      if (imageMimeType || sniffImageMimeType(probe) !== null) {
        const readResult = await readAttachmentHandleBounded(
          handle,
          MAX_BINARY_ATTACHMENT_BYTES,
          probe.length,
          probe,
        );
        if (readResult.exceededLimit) {
          throw attachmentTooLargeError(file.name, `>${MAX_BINARY_ATTACHMENT_BYTES} bytes`, false);
        }
        buffer = readResult.buffer;
      } else {
        // Non-image binary files stay filename-only for now.
        buffer = probe;
      }
    } else {
      // It looks like text and fits within limit - read bounded chunks to EOF
      const readResult = await readAttachmentHandleBounded(
        handle,
        MAX_TEXT_ATTACHMENT_BYTES,
        probe.length,
        probe,
      );
      if (readResult.exceededLimit) {
        throw attachmentTooLargeError(file.name, `>${MAX_TEXT_ATTACHMENT_BYTES} bytes`, true);
      }
      buffer = readResult.buffer;
    }
  } catch (error) {
    if (error instanceof CodesignError) {
      // Already a properly coded error - rethrow directly
      throw error;
    }
    if (handle === null && file.size > maxFileBytes) {
      throw attachmentTooLargeError(file.name, `${file.size} bytes`, isKnownTextExtension);
    }
    throw new CodesignError(
      `Failed to read attachment "${file.path}"`,
      ERROR_CODES.ATTACHMENT_READ_FAILED,
      {
        cause: error,
      },
    );
  } finally {
    await handle?.close();
  }

  if (!isProbablyText(buffer, extension)) {
    const resolvedImageMime = sniffImageMimeType(buffer) ?? imageMimeType;
    if (resolvedImageMime) {
      return {
        attachment: {
          name: file.name,
          path: promptPath,
          note: 'Image bytes are embedded as multimodal content when the active model accepts image input; otherwise only the filename is available as a hint.',
          mediaType: resolvedImageMime,
          imageDataUrl: `data:${resolvedImageMime};base64,${buffer.toString('base64')}`,
        },
      };
    }
    return {
      attachment: {
        name: file.name,
        path: promptPath,
        note: `Binary or unsupported format (${extension || 'unknown'}). Use the filename as a hint, not quoted content.`,
      },
    };
  }

  const fullText = buffer.toString('utf8');
  const shouldMount = !inWorkspace && fullText.length > MIN_VIRTUAL_MOUNT_CHARS;
  const mountId = shouldMount ? `att-${randomUUID()}` : undefined;
  const mounted: MountedReferenceEntry | undefined =
    mountId !== undefined
      ? {
          mountId,
          suggestedFilename: file.name,
          sourceLabel: file.name,
          sourceKind: 'attachment',
          fullText,
        }
      : undefined;
  return {
    attachment: {
      name: file.name,
      path: promptPath,
      excerpt: cleanText(fullText, MAX_ATTACHMENT_CHARS),
      workspaceReadable: inWorkspace,
      ...(mountId !== undefined ? { mountId } : {}),
      note:
        Buffer.byteLength(fullText, 'utf8') > MAX_ATTACHMENT_CHARS
          ? 'Excerpt truncated to the most relevant leading content.'
          : undefined,
    },
    ...(mounted !== undefined ? { mounted } : {}),
  };
}

async function readResponseText(response: Response, url: string): Promise<string> {
  const contentLength = Number(response.headers.get('content-length') ?? 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_URL_RESPONSE_BYTES) {
    throw new CodesignError(
      `Reference URL response is too large (${contentLength} bytes) for ${url}`,
      ERROR_CODES.REFERENCE_URL_TOO_LARGE,
    );
  }

  if (!response.body) {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > MAX_URL_RESPONSE_BYTES) {
      throw new CodesignError(
        `Reference URL response is too large for ${url}`,
        ERROR_CODES.REFERENCE_URL_TOO_LARGE,
      );
    }
    return text;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let totalBytes = 0;
  let text = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      totalBytes += value.byteLength;
      if (totalBytes > MAX_URL_RESPONSE_BYTES) {
        throw new CodesignError(
          `Reference URL response is too large for ${url}`,
          ERROR_CODES.REFERENCE_URL_TOO_LARGE,
        );
      }

      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } finally {
    reader.releaseLock();
  }
}

async function defaultFetchReference(
  safeUrl: string,
  signal: AbortSignal,
  resolveReferenceHost: ReferenceHostResolver,
): Promise<Response> {
  const parsedUrl = new URL(safeUrl);
  const client = parsedUrl.protocol === 'https:' ? https : http;
  const hostname = parsedUrl.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/g, '');
  const lookup: http.RequestOptions['lookup'] | undefined = net.isIP(hostname)
    ? undefined
    : (lookupHostname, _options, callback) => {
        resolvePublicReferenceAddresses(lookupHostname, resolveReferenceHost, signal).then(
          (addresses) => {
            const address = addresses[0];
            const family = address ? net.isIP(address) : 0;
            if (!address || family === 0) {
              callback(
                new Error(`Reference URL host "${lookupHostname}" resolved to no IP address`),
                '',
                0,
              );
              return;
            }
            callback(null, address, family);
          },
          (error: unknown) => {
            callback(error instanceof Error ? error : new Error(String(error)), '', 0);
          },
        );
      };

  return new Promise((resolve, reject) => {
    let settled = false;
    const settleReject = (error: unknown) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    const settleResolve = (response: Response) => {
      if (settled) return;
      settled = true;
      resolve(response);
    };

    const req = client.request(
      parsedUrl,
      {
        method: 'GET',
        headers: { 'user-agent': 'open-codesign/0.0.0 (+local desktop app)' },
        lookup,
        signal,
      },
      (res) => {
        const headers = new Headers();
        for (const [key, value] of Object.entries(res.headers)) {
          if (Array.isArray(value)) {
            for (const item of value) headers.append(key, item);
          } else if (value !== undefined) {
            headers.set(key, String(value));
          }
        }

        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          settleResolve(new Response(null, { status, headers }));
          return;
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;
        res.on('data', (chunk: Buffer) => {
          totalBytes += chunk.byteLength;
          if (totalBytes > MAX_URL_RESPONSE_BYTES) {
            res.destroy(
              new CodesignError(
                `Reference URL response is too large for ${safeUrl}`,
                ERROR_CODES.REFERENCE_URL_TOO_LARGE,
              ),
            );
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          settleResolve(new Response(new Uint8Array(Buffer.concat(chunks)), { status, headers }));
        });
        res.on('error', settleReject);
      },
    );
    req.on('error', settleReject);
    req.end();
  });
}

async function fetchReferenceUrl(
  rawUrl: string,
  signal: AbortSignal,
  resolveReferenceHost: ReferenceHostResolver,
  fetchReference: ReferenceFetcher,
  redirectCount = 0,
): Promise<{ response: Response; url: string }> {
  const parsedUrl = parseReferenceHttpUrl(rawUrl);
  await validateResolvedReferenceHost(parsedUrl, resolveReferenceHost, signal);
  const safeUrl = parsedUrl.toString();
  const response = await fetchReference(safeUrl, signal, resolveReferenceHost);

  if (response.status >= 300 && response.status < 400) {
    if (redirectCount >= MAX_REFERENCE_URL_REDIRECTS) {
      throw new CodesignError(
        `Reference URL redirected too many times for ${safeUrl}`,
        ERROR_CODES.REFERENCE_URL_FETCH_FAILED,
      );
    }
    const location = response.headers.get('location');
    if (!location) {
      throw new CodesignError(
        `Reference URL redirect missing Location header for ${safeUrl}`,
        ERROR_CODES.REFERENCE_URL_FETCH_FAILED,
      );
    }
    const nextUrl = new URL(location, safeUrl).toString();
    return fetchReferenceUrl(
      nextUrl,
      signal,
      resolveReferenceHost,
      fetchReference,
      redirectCount + 1,
    );
  }

  return { response, url: safeUrl };
}

async function inspectReferenceUrl(
  url: string,
  resolveReferenceHost: ReferenceHostResolver,
  fetchReference: ReferenceFetcher,
  mountedReferences: MountedReferenceEntry[],
): Promise<ReferenceUrlContext> {
  const initialSafeUrl = parseReferenceHttpUrl(url).toString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4_000);
  try {
    const { response, url: fetchedUrl } = await fetchReferenceUrl(
      initialSafeUrl,
      controller.signal,
      resolveReferenceHost,
      fetchReference,
    );
    if (!response.ok) {
      throw new CodesignError(
        `Reference URL fetch failed (${response.status}) for ${fetchedUrl}`,
        ERROR_CODES.REFERENCE_URL_FETCH_FAILED,
      );
    }

    const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
    if (!REFERENCE_CONTENT_TYPES.some((type) => contentType.includes(type))) {
      throw new CodesignError(
        `Unsupported reference URL content type "${contentType || 'unknown'}" for ${fetchedUrl}`,
        ERROR_CODES.REFERENCE_URL_UNSUPPORTED,
      );
    }

    const html = await readResponseText(response, fetchedUrl);
    const rawTitle = extractHtmlElementInner(html, 'title')?.trim();
    const title = rawTitle ? cleanText(rawTitle, MAX_URL_TITLE_CHARS) : undefined;
    const rawDescription = metaDescription(html);
    const description = rawDescription
      ? cleanText(rawDescription, MAX_URL_DESCRIPTION_CHARS)
      : undefined;
    const fullStripped = stripHtml(html);
    const shouldMount = fullStripped.length > MIN_VIRTUAL_MOUNT_CHARS;
    const mountId = shouldMount ? `url-${randomUUID()}` : undefined;
    if (mountId !== undefined) {
      let hostSlug = 'reference-url';
      try {
        hostSlug = `url-${new URL(fetchedUrl).hostname}`;
      } catch {
        // fallback slug
      }
      mountedReferences.push({
        mountId,
        suggestedFilename: hostSlug,
        sourceLabel: fetchedUrl,
        sourceKind: 'reference_url',
        fullText: fullStripped,
      });
    }

    return {
      url: fetchedUrl,
      ...(title ? { title } : {}),
      ...(description ? { description } : {}),
      excerpt: cleanText(fullStripped, MAX_URL_EXCERPT_CHARS),
      ...(mountId !== undefined ? { mountId } : {}),
    };
  } catch (error) {
    if (error instanceof CodesignError) throw error;
    const code =
      error instanceof Error && error.name === 'AbortError'
        ? 'REFERENCE_URL_FETCH_TIMEOUT'
        : 'REFERENCE_URL_FETCH_FAILED';
    const message =
      code === 'REFERENCE_URL_FETCH_TIMEOUT'
        ? `Reference URL request timed out for ${initialSafeUrl}`
        : `Failed to fetch reference URL ${initialSafeUrl}`;
    throw new CodesignError(message, code, { cause: error });
  } finally {
    clearTimeout(timer);
  }
}

export interface PreparedPromptContext {
  attachments: AttachmentContext[];
  referenceUrl: ReferenceUrlContext | null;
  projectContext: ProjectContext;
  /** Per-run desktop-only sidecar holding full extracted text for large attachments and URLs. */
  mountedReferences?: MountedReferenceEntry[] | undefined;
}

export async function preparePromptContext(input: {
  attachments?: LocalInputFile[] | undefined;
  referenceUrl?: string | undefined;
  resolveReferenceHost?: ReferenceHostResolver | undefined;
  fetchReference?: ReferenceFetcher | undefined;
  workspaceRoot?: string | undefined;
}): Promise<PreparedPromptContext> {
  const attachmentResults = await Promise.all(
    (input.attachments ?? []).map((file) => readAttachment(file, input.workspaceRoot)),
  );
  const attachments = attachmentResults.map((result) => result.attachment);
  // Collect mounted references in deterministic input order rather than Promise resolution order.
  const mountedReferences: MountedReferenceEntry[] = attachmentResults.flatMap((result) =>
    result.mounted ? [result.mounted] : [],
  );
  const referenceUrl =
    typeof input.referenceUrl === 'string' && input.referenceUrl.trim().length > 0
      ? await inspectReferenceUrl(
          input.referenceUrl.trim(),
          input.resolveReferenceHost ?? defaultResolveReferenceHost,
          input.fetchReference ?? defaultFetchReference,
          mountedReferences,
        )
      : null;
  const projectContext = await readProjectContext(input.workspaceRoot);

  return {
    attachments,
    referenceUrl,
    projectContext,
    mountedReferences,
  };
}
