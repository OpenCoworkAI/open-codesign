import { lstat, mkdir, open, readFile, writeFile } from 'node:fs/promises';
import path_module from 'node:path';
import type {
  AttachmentContext,
  CoreLogger,
  GenerateImageAssetRequest,
  TextEditorImageViewResult,
} from '@open-codesign/core';
import { CodesignError, DEFAULT_SOURCE_ENTRY, LEGACY_SOURCE_ENTRY } from '@open-codesign/shared';
import { withWorkspaceFileWriter } from '@open-codesign/shared/workspace-file-lock';
import type { AgentStreamEvent } from '../../preload/index';
import {
  encodeValidatedWorkspaceImage,
  readImageDimensions,
  sniffVisualImageMimeType,
} from '../image-resize';
import type { ReferenceOverlay } from '../reference-overlay';
import {
  type Database,
  getDesign,
  normalizeDesignFilePath,
  upsertDesignFile,
} from '../snapshots-db';
import { prepareWorkspaceWriteContent } from '../workspace-file-content';
import { normalizeWorkspacePath } from '../workspace-path';
import { withStableWorkspacePath } from '../workspace-path-lock';
import {
  assertWorkspacePathVisible,
  isIgnoredWorkspacePath,
  resolveSafeWorkspaceChildPath,
} from '../workspace-reader';

function canonicalFilePath(raw: string): string {
  const normalized = normalizeDesignFilePath(raw);
  const parts = normalized.split('/');
  if (!parts.includes('.')) return normalized;
  // Removing a leading dot can expose a drive path such as ./C:/file.
  return normalizeDesignFilePath(parts.filter((part) => part !== '.').join('/'));
}

function workspaceConflict(): CodesignError {
  return new CodesignError(
    'Workspace file changed before the edit could be saved. View its current source and retry.',
    'IPC_CONFLICT',
  );
}

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function resolveLocalAssetRefs(source: string, files: Map<string, string>): string {
  let resolved = source;
  for (const [path, content] of files.entries()) {
    if (!path.startsWith('assets/') || !content.startsWith('data:')) continue;
    resolved = resolved.replace(new RegExp(escapeRegExp(path), 'g'), content);
  }
  return resolved;
}

function extensionFromMimeType(mimeType: string): string {
  if (mimeType === 'image/jpeg') return 'jpg';
  if (mimeType === 'image/webp') return 'webp';
  return 'png';
}

function sanitizeAssetStem(input: string | undefined, defaultStem: string): string {
  const raw = input?.trim() || defaultStem;
  const stem = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return stem.length > 0 ? stem : 'image-asset';
}

export function allocateAssetPath(
  files: Map<string, string>,
  request: GenerateImageAssetRequest,
  mimeType: string,
): string {
  const stem = sanitizeAssetStem(request.filenameHint, request.purpose);
  const ext = extensionFromMimeType(mimeType);
  let path = `assets/${stem}.${ext}`;
  for (let i = 2; files.has(path); i++) {
    path = `assets/${stem}-${i}.${ext}`;
  }
  return path;
}

interface CreateRuntimeTextEditorFsOptions {
  db: Database | null;
  generationId: string;
  designId: string | null;
  previousSource: string | null;
  initialFiles?: ReadonlyArray<{ file: string; contents: string }>;
  /** Safe workspace-relative image paths discovered on disk (e.g. `references/*.png`, `assets/*.png`). */
  workspaceImagePaths?: ReadonlyArray<string> | undefined;
  /** Isolated per-run read-only overlay for paged extracted references (never enters `fsMap`). */
  referenceOverlay?: ReferenceOverlay | undefined;
  attachments?: ReadonlyArray<AttachmentContext> | undefined;
  sendEvent: (event: AgentStreamEvent) => void;
  logger: Pick<CoreLogger, 'error'>;
  frames?: ReadonlyArray<readonly [string, string]>;
  designSkills?: ReadonlyArray<readonly [string, string]>;
  signal?: AbortSignal;
}

const MAX_WORKSPACE_IMAGE_READ_BYTES = 10_000_000;
const METADATA_HEADER_READ_BYTES = 64 * 1024;
export const WORKSPACE_IMAGE_EXT_RE = /\.(?:png|jpe?g|webp|gif)$/i;

function decodeImageDataUrl(dataUrl: string, maxDecodedBytes?: number): Buffer | null {
  const match = /^data:image\/[^;,]+;base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
  if (!match?.[1]) return null;
  try {
    const rawBase64 = match[1].replace(/\s+/g, '');
    if (maxDecodedBytes !== undefined) {
      const maxChars = Math.ceil((maxDecodedBytes * 4) / 3);
      const prefix = rawBase64.slice(0, maxChars - (maxChars % 4));
      return Buffer.from(prefix, 'base64');
    }
    return Buffer.from(rawBase64, 'base64');
  } catch {
    return null;
  }
}

function dataUrlByteLength(dataUrl: string): number {
  const base64 = dataUrl.split(',', 2)[1] ?? '';
  let length = base64.length;
  if (length >= 2 && base64[length - 1] === '=' && base64[length - 2] === '=') {
    length -= 2;
  } else if (length >= 1 && base64[length - 1] === '=') {
    length -= 1;
  }
  return Math.floor((length * 3) / 4);
}

function attachmentViewContent(attachment: AttachmentContext): string | null {
  if (!attachment.mediaType?.startsWith('image/') || !attachment.imageDataUrl) return null;
  return [
    `Reference image: ${attachment.name}`,
    `Path: ${attachment.path}`,
    `Media type: ${attachment.mediaType}`,
    `Size: ${dataUrlByteLength(attachment.imageDataUrl)} bytes`,
    '',
    'This is a user-provided reference image. Use it only as visual reference material.',
    'Image bytes are omitted from text view to protect the context budget; inspect the visual attachment directly when supported or reference this path as needed.',
  ].join('\n');
}

function firstImageAttachmentDataUrl(attachments: ReadonlyArray<AttachmentContext>): string | null {
  return (
    attachments.find((attachment) => attachment.mediaType?.startsWith('image/') === true)
      ?.imageDataUrl ?? null
  );
}

export function createRuntimeTextEditorFs({
  db,
  generationId,
  designId,
  previousSource,
  initialFiles = [],
  workspaceImagePaths = [],
  referenceOverlay,
  attachments = [],
  sendEvent,
  logger,
  frames = [],
  designSkills = [],
  signal,
}: CreateRuntimeTextEditorFsOptions) {
  const baseCtx = { designId: designId ?? '', generationId } as const;
  const fsMap = new Map<string, string>();
  const externalRevisions = new Map<string, number>();
  const attachmentImageDataUrls = new Map<string, string>();
  const syntheticSourcePng = { active: false };
  const knownDiskImagePaths = [
    ...new Set(
      workspaceImagePaths
        .map((p) => canonicalFilePath(p))
        .filter((p) => WORKSPACE_IMAGE_EXT_RE.test(p) && !isIgnoredWorkspacePath(p)),
    ),
  ].sort();
  for (const [name, content] of frames) {
    fsMap.set(canonicalFilePath(`frames/${name}`), content);
  }
  for (const [name, content] of designSkills) {
    fsMap.set(canonicalFilePath(`skills/${name}`), content);
  }
  for (const file of initialFiles) {
    fsMap.set(canonicalFilePath(file.file), file.contents);
  }
  for (const attachment of attachments) {
    const content = attachmentViewContent(attachment);
    if (content === null) continue;
    const normalizedPath = canonicalFilePath(attachment.path);
    fsMap.set(normalizedPath, content);
    if (attachment.imageDataUrl) {
      attachmentImageDataUrls.set(normalizedPath, attachment.imageDataUrl);
    }
  }
  const sourceImageDataUrl = firstImageAttachmentDataUrl(attachments);
  const currentSourcePng = fsMap.get('source.png');
  if (sourceImageDataUrl !== null && currentSourcePng?.startsWith('data:') !== true) {
    fsMap.set('source.png', sourceImageDataUrl);
    syntheticSourcePng.active = true;
  }
  if (
    previousSource &&
    previousSource.trim().length > 0 &&
    !fsMap.has(DEFAULT_SOURCE_ENTRY) &&
    !fsMap.has(LEGACY_SOURCE_ENTRY)
  ) {
    fsMap.set(DEFAULT_SOURCE_ENTRY, previousSource);
  }

  function emitFsUpdated(filePath: string, content: string): void {
    if (designId === null) return;
    const resolved =
      filePath === DEFAULT_SOURCE_ENTRY || filePath === LEGACY_SOURCE_ENTRY
        ? resolveLocalAssetRefs(content, fsMap)
        : content;
    sendEvent({ ...baseCtx, type: 'fs_updated', path: filePath, content: resolved });
  }

  function emitSourceIfAssetChanged(filePath: string): void {
    if (!filePath.startsWith('assets/')) return;
    const sourcePath = fsMap.has(DEFAULT_SOURCE_ENTRY) ? DEFAULT_SOURCE_ENTRY : LEGACY_SOURCE_ENTRY;
    const source = fsMap.get(sourcePath);
    if (source !== undefined) emitFsUpdated(sourcePath, source);
  }

  async function withResolvedWorkspace<T>(
    normalizedPath: string,
    operation: (workspacePath: string, absolutePath: string) => Promise<T>,
  ): Promise<T> {
    if (designId === null || db === null) {
      throw new Error(`Workspace path unavailable for ${normalizedPath}`);
    }
    return withStableWorkspacePath(designId, async () => {
      const design = getDesign(db, designId);
      if (design === null) {
        throw new Error(`Design not found: ${designId}`);
      }
      if (design.workspacePath === null) {
        throw new Error(`Design is not bound to a workspace: ${designId}`);
      }
      const workspacePath = normalizeWorkspacePath(design.workspacePath);
      const absolutePath = await resolveSafeWorkspaceChildPath(workspacePath, normalizedPath);
      return operation(workspacePath, absolutePath);
    });
  }

  async function persistMutation(
    filePath: string,
    content: string,
    expectedContent?: string,
  ): Promise<string> {
    signal?.throwIfAborted();
    assertWorkspacePathVisible(filePath);
    const writeContent = prepareWorkspaceWriteContent(filePath, content);
    if (designId === null || db === null) return writeContent.storedContent;
    try {
      await withResolvedWorkspace(filePath, async (_workspacePath, destinationPath) => {
        try {
          await withWorkspaceFileWriter(destinationPath, async () => {
            signal?.throwIfAborted();
            if (expectedContent !== undefined) {
              const currentContent = await readFile(destinationPath, 'utf8');
              if (currentContent !== expectedContent) {
                fsMap.set(filePath, currentContent);
                externalRevisions.set(filePath, (externalRevisions.get(filePath) ?? 0) + 1);
                throw workspaceConflict();
              }
            }
            await mkdir(path_module.dirname(destinationPath), { recursive: true });
            signal?.throwIfAborted();
            if (typeof writeContent.diskContent === 'string') {
              await writeFile(destinationPath, writeContent.diskContent, 'utf8');
            } else {
              await writeFile(destinationPath, writeContent.diskContent);
            }
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          logger.error('runtime.fs.writeThrough.fail', {
            designId,
            filePath,
            message,
          });
          if (err instanceof CodesignError && err.code === 'IPC_CONFLICT') throw err;
          throw new Error(`Workspace write-through failed for ${filePath}: ${message}`);
        }
      });
    } catch (err) {
      if (err instanceof CodesignError && err.code === 'IPC_CONFLICT') throw err;
      const message = err instanceof Error ? err.message : String(err);
      if (message.startsWith('Workspace write-through failed for ')) throw err;
      if (
        !message.startsWith('Design is not bound to a workspace:') &&
        !message.startsWith('Design not found:') &&
        !message.startsWith('Workspace path unavailable for ') &&
        message !== 'Workspace path must not be empty'
      ) {
        logger.error('runtime.fs.writeThrough.fail', {
          designId,
          filePath,
          message,
        });
      }
      throw new Error(`Workspace write-through failed for ${filePath}: ${message}`);
    }

    upsertDesignFile(db, designId, filePath, writeContent.storedContent);
    return writeContent.storedContent;
  }

  async function syncWorkspaceTextFile(
    filePath: string,
    absolutePath?: string,
  ): Promise<{ path: string; content: string }> {
    const normalizedPath = canonicalFilePath(filePath);
    assertWorkspacePathVisible(normalizedPath);
    const sourcePath = absolutePath;
    let content: string;
    if (!sourcePath) {
      if (designId === null || db === null) {
        throw new Error(`Workspace path unavailable for ${normalizedPath}`);
      }
      content = await withResolvedWorkspace(normalizedPath, async (_workspacePath, path) =>
        readFile(path, 'utf8'),
      );
    } else {
      content = await readFile(sourcePath, 'utf8');
    }
    fsMap.set(normalizedPath, content);
    emitFsUpdated(normalizedPath, content);
    emitSourceIfAssetChanged(normalizedPath);
    return { path: normalizedPath, content };
  }

  const mutationQueues = new Map<string, Promise<void>>();

  function withFileMutation<T>(key: string, operation: () => Promise<T>): Promise<T> {
    const previous = mutationQueues.get(key) ?? Promise.resolve();
    const result = previous.then(operation, operation);
    const tail = result.then(
      () => undefined,
      () => undefined,
    );
    mutationQueues.set(key, tail);
    void tail.finally(() => {
      if (mutationQueues.get(key) === tail) mutationQueues.delete(key);
    });
    return result;
  }

  async function saveFile(path: string, content: string, expectedContent?: string) {
    const persisted = await persistMutation(path, content, expectedContent);
    fsMap.set(path, persisted);
    emitFsUpdated(path, persisted);
    emitSourceIfAssetChanged(path);
    return { path };
  }

  async function editFile(filePath: string, edit: (current: string, path: string) => string) {
    const path = canonicalFilePath(filePath);
    // Queued edits can build on earlier local edits, but not on a conflict refresh.
    const revision = externalRevisions.get(path);
    return withFileMutation(path, async () => {
      if (externalRevisions.get(path) !== revision) throw workspaceConflict();
      const current = fsMap.get(path);
      if (current === undefined) throw new Error(`File not found: ${path}`);
      return saveFile(path, edit(current, path), current);
    });
  }

  async function loadValidatedImage(
    rawPath: string,
    opts?: { metadataOnly?: boolean },
  ): Promise<TextEditorImageViewResult | null> {
    const trimmed = rawPath.trim();
    if (trimmed === '.' || trimmed === '') return null;
    const normalizedPath = canonicalFilePath(trimmed);
    if (isIgnoredWorkspacePath(normalizedPath)) return null;

    // Keep synthetic `source.png` parity sentinel isolated from general visual viewing
    // unless an actual `source.png` exists on disk.
    if (
      normalizedPath === 'source.png' &&
      syntheticSourcePng.active &&
      !knownDiskImagePaths.includes('source.png')
    ) {
      return null;
    }

    const encodeBuffer = (
      buffer: Buffer,
      exactBytes = buffer.length,
    ): TextEditorImageViewResult => {
      if (opts?.metadataOnly) {
        const mimeType = sniffVisualImageMimeType(buffer);
        if (mimeType === null) {
          return {
            mimeType: 'application/octet-stream',
            base64: '',
            bytes: exactBytes,
            invalidReason: 'Unrecognized or unsupported image format',
          };
        }
        const dims = readImageDimensions(buffer);
        return {
          mimeType,
          base64: '',
          bytes: exactBytes,
          ...(dims ? { width: dims.width, height: dims.height } : {}),
        };
      }
      const validated = encodeValidatedWorkspaceImage(buffer);
      if (!validated.ok) {
        return {
          mimeType: sniffVisualImageMimeType(buffer) ?? 'application/octet-stream',
          base64: '',
          bytes: exactBytes,
          invalidReason: validated.reason,
        };
      }
      return validated.image;
    };

    // 1) In-memory generated/stored image asset (`assets/*.png`) or current-turn attachment image.
    const inMemoryDataUrl =
      attachmentImageDataUrls.get(normalizedPath) ??
      (fsMap.get(normalizedPath)?.startsWith('data:image/')
        ? fsMap.get(normalizedPath)
        : undefined);
    if (inMemoryDataUrl !== undefined) {
      const exactBytes = dataUrlByteLength(inMemoryDataUrl);
      if (opts?.metadataOnly) {
        const headerBuf = decodeImageDataUrl(inMemoryDataUrl, METADATA_HEADER_READ_BYTES);
        if (headerBuf === null) {
          return {
            mimeType: 'application/octet-stream',
            base64: '',
            bytes: 0,
            invalidReason: 'Invalid in-memory image data URL',
          };
        }
        const meta = encodeBuffer(headerBuf, exactBytes);
        if (
          meta.invalidReason !== undefined ||
          (meta.width !== undefined && meta.height !== undefined) ||
          exactBytes <= METADATA_HEADER_READ_BYTES
        ) {
          return meta;
        }
      }
      const buf = decodeImageDataUrl(inMemoryDataUrl);
      if (buf === null) {
        return {
          mimeType: 'application/octet-stream',
          base64: '',
          bytes: 0,
          invalidReason: 'Invalid in-memory image data URL',
        };
      }
      return encodeBuffer(buf, exactBytes);
    }

    // 2) Real workspace image file on disk (`references/*`, `assets/*`, etc.).
    if (designId === null || db === null) return null;
    if (!WORKSPACE_IMAGE_EXT_RE.test(normalizedPath)) return null;

    try {
      assertWorkspacePathVisible(normalizedPath);
    } catch {
      return null;
    }

    try {
      const diskResult = await withResolvedWorkspace(normalizedPath, async (_root, absPath) => {
        const info = await lstat(absPath);
        if (!info.isFile()) {
          return {
            invalidReason: 'Path is not a regular file (symlinks and directories are not allowed)',
          } as const;
        }
        if (info.size > MAX_WORKSPACE_IMAGE_READ_BYTES) {
          return {
            invalidReason: `Image exceeds ${Math.round(MAX_WORKSPACE_IMAGE_READ_BYTES / 1_000_000)}MB inspection limit`,
          } as const;
        }
        if (opts?.metadataOnly && info.size > METADATA_HEADER_READ_BYTES) {
          const handle = await open(absPath, 'r');
          try {
            const probe = Buffer.allocUnsafe(METADATA_HEADER_READ_BYTES);
            const { bytesRead } = await handle.read(probe, 0, METADATA_HEADER_READ_BYTES, 0);
            const headerSlice = probe.subarray(0, bytesRead);
            const sniffed = sniffVisualImageMimeType(headerSlice);
            if (sniffed === null || readImageDimensions(headerSlice) !== null) {
              return { buf: headerSlice, exactBytes: info.size } as const;
            }
          } finally {
            await handle.close();
          }
        }
        const buf = await readFile(absPath);
        return { buf, exactBytes: info.size } as const;
      });
      if ('invalidReason' in diskResult) {
        return {
          mimeType: 'application/octet-stream',
          base64: '',
          bytes: 0,
          invalidReason: diskResult.invalidReason,
        };
      }
      return encodeBuffer(diskResult.buf, diskResult.exactBytes);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (code === 'ENOENT' || code === 'ENOTDIR') return null;
      return {
        mimeType: 'application/octet-stream',
        base64: '',
        bytes: 0,
        invalidReason: 'Failed to read workspace image',
      };
    }
  }

  const fs = {
    view(path: string) {
      const trimmed = path.trim();
      if (trimmed === '.' || trimmed === '') return null;
      const content = fsMap.get(canonicalFilePath(trimmed));
      if (content === undefined) return null;
      return { content, numLines: content.split('\n').length };
    },
    viewImage(path: string, opts?: { metadataOnly?: boolean }) {
      return loadValidatedImage(path, opts);
    },
    listReferenceImages() {
      const refs = new Set<string>();
      for (const p of knownDiskImagePaths) {
        if (p.startsWith('references/') || p.startsWith('assets/')) refs.add(p);
      }
      for (const p of fsMap.keys()) {
        if (
          (p.startsWith('assets/') || p.startsWith('references/')) &&
          WORKSPACE_IMAGE_EXT_RE.test(p) &&
          !isIgnoredWorkspacePath(p)
        ) {
          refs.add(p);
        }
      }
      return [...refs].sort();
    },
    ...(referenceOverlay
      ? {
          readVirtualPage: (path: string, viewRange?: [number, number]) =>
            referenceOverlay.readVirtualPage(path, viewRange),
          isReadOnlyPath: (path: string) => referenceOverlay.isReadOnlyPath(path),
          listVirtualDir: (dir: string) => referenceOverlay.listEditorDir(dir),
        }
      : {}),
    async create(filePath: string, content: string) {
      const path = canonicalFilePath(filePath);
      return withFileMutation(path, () => saveFile(path, content));
    },
    strReplace(filePath: string, oldStr: string, newStr: string) {
      return editFile(filePath, (current, path) => {
        const idx = current.indexOf(oldStr);
        if (idx === -1) throw new Error(`old_str not found in ${path}`);
        if (current.indexOf(oldStr, idx + oldStr.length) !== -1) {
          throw new Error(`old_str is ambiguous in ${path}; provide more context`);
        }
        return current.slice(0, idx) + newStr + current.slice(idx + oldStr.length);
      });
    },
    insert(path: string, line: number, text: string) {
      return editFile(path, (current) => {
        const lines = current.split('\n');
        const clamped = Math.max(0, Math.min(line, lines.length));
        lines.splice(clamped, 0, text);
        return lines.join('\n');
      });
    },
    listDir(dir: string) {
      const trimmed = dir.trim();
      if (path_module.win32.isAbsolute(trimmed)) throw new Error(`path must be relative: ${dir}`);
      const directory = trimmed.replace(/[\\/]+$/, '');
      const prefix =
        directory === '' || directory === '.' ? '' : `${canonicalFilePath(directory)}/`;
      const entries: string[] = [];
      for (const p of fsMap.keys()) {
        if (isIgnoredWorkspacePath(p)) continue;
        if (!p.startsWith(prefix)) continue;
        const rest = p.slice(prefix.length);
        if (rest.length > 0) entries.push(rest);
      }
      return entries.sort();
    },
  };

  return { fs, fsMap, syncWorkspaceTextFile };
}
