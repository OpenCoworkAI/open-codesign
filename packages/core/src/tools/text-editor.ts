/**
 * str_replace_based_edit_tool wired to the workspace-backed virtual FS.
 *
 * Mirrors Anthropic's native `str_replace_based_edit_tool` shape so Claude
 * models recognize it without extra schema training. Other models that
 * support the OpenAI tool-call format see it as a regular custom tool.
 *
 * Tool implementation lives in `apps/desktop/src/main` (this file imports
 * the virtual-FS callbacks indirectly via dependency injection — the core
 * package must NOT depend on apps/desktop).
 */

import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core';
import type { ImageContent, TextContent } from '@earendil-works/pi-ai';
import { DEFAULT_SOURCE_ENTRY } from '@open-codesign/shared';
import { Type } from '@sinclair/typebox';

export interface TextEditorImageViewResult {
  mimeType: string;
  base64: string;
  bytes: number;
  width?: number | undefined;
  height?: number | undefined;
  /** Set when a workspace image exists on disk/memory but failed strict visual validation. */
  invalidReason?: string | undefined;
}

export interface TextEditorVirtualPageResult {
  text: string;
  numLines: number;
  shownRange: [number, number];
  truncated: boolean;
  sourceLabel: string;
}

export interface TextEditorFsCallbacks {
  view(path: string): { content: string; numLines: number } | null;
  /** Optional: load a validated, bounded workspace image for vision-capable models (Slice 5.4). */
  viewImage?:
    | ((
        path: string,
        opts?: { metadataOnly?: boolean },
      ) => Promise<TextEditorImageViewResult | null> | TextEditorImageViewResult | null)
    | undefined;
  /** Optional: list workspace image paths available for on-demand visual reference viewing. */
  listReferenceImages?: (() => string[]) | undefined;
  /** Optional: read a bounded page from the per-run read-only extracted reference overlay (Slice 5.3). */
  readVirtualPage?:
    | ((path: string, viewRange?: [number, number]) => TextEditorVirtualPageResult | null)
    | undefined;
  /** Optional: returns true for reserved read-only overlay paths that must reject all writes. */
  isReadOnlyPath?: ((path: string) => boolean) | undefined;
  /** Optional: list relative descendants from the read-only overlay for editor directory views only. */
  listVirtualDir?: ((dir: string) => string[]) | undefined;
  create(path: string, content: string): Promise<{ path: string }> | { path: string };
  strReplace(
    path: string,
    oldStr: string,
    newStr: string,
  ): Promise<{ path: string }> | { path: string };
  insert(path: string, line: number, text: string): Promise<{ path: string }> | { path: string };
  /** Optional: list files under `dir` for `view` on a directory. */
  listDir(dir: string): string[];
}

const TextEditorParams = Type.Object({
  command: Type.Union([
    Type.Literal('view'),
    Type.Literal('create'),
    Type.Literal('str_replace'),
    Type.Literal('insert'),
  ]),
  path: Type.String(),
  file_text: Type.Optional(Type.String()),
  old_str: Type.Optional(Type.String()),
  new_str: Type.Optional(Type.String()),
  insert_line: Type.Optional(Type.Number()),
  /** Optional `[startLine, endLine]` (1-indexed, inclusive) to narrow a view
   *  to a specific range instead of dumping the whole file. Either bound may
   *  be -1 to mean "end of file". Only valid with `command: 'view'`. Declared
   *  as a fixed-length number array (min/max = 2) because `Type.Tuple` emits
   *  legacy `items: [...]` which Anthropic's draft 2020-12 validator rejects. */
  view_range: Type.Optional(Type.Array(Type.Number(), { minItems: 2, maxItems: 2 })),
});

export interface TextEditorDetails {
  command: 'view' | 'create' | 'str_replace' | 'insert';
  path: string;
  result?: unknown;
}

export interface MakeTextEditorToolOptions {
  /**
   * Optional shared per-run full-file view counter map. Deleting a path entry
   * (e.g. from `context-prune`'s `onFileViewEvicted` callback) re-enables one
   * fresh full-file `view` after earlier copies are compacted out of context.
   */
  viewCountByPath?: Map<string, number> | undefined;
  /**
   * True only when the active model has confirmed vision capability
   * (`modelSupportsConfirmedVision`). Enables multimodal `ImageContent`
   * responses when `view(path)` targets a validated workspace image.
   */
  supportsVision?: boolean | undefined;
}

function imageDataUrlMetadata(dataUrl: string): { mimeType: string; bytes: number } | null {
  const match = /^data:(image\/[^;,]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  const mimeType = match[1] ?? 'image/unknown';
  const base64 = (match[2] ?? '').replace(/\s+/g, '');
  let len = base64.length;
  if (len >= 2 && base64[len - 1] === '=' && base64[len - 2] === '=') len -= 2;
  else if (len >= 1 && base64[len - 1] === '=') len -= 1;
  return { mimeType, bytes: Math.floor((len * 3) / 4) };
}

function formatBinaryImageViewNotice(
  path: string,
  meta: {
    mimeType: string;
    bytes: number;
    width?: number | undefined;
    height?: number | undefined;
  },
): string {
  const dims =
    meta.width !== undefined && meta.height !== undefined ? `, ${meta.width}x${meta.height}` : '';
  return [
    `${path} is a binary image (${meta.mimeType}${dims}, ~${meta.bytes} bytes).`,
    'Raw base64 data URLs are omitted from text view to protect the context budget.',
    `Reference "${path}" directly in source or inspect rendered visuals with preview().`,
  ].join('\n');
}

function formatVisualImageHeader(
  path: string,
  meta: {
    mimeType: string;
    bytes: number;
    width?: number | undefined;
    height?: number | undefined;
  },
): string {
  const dims =
    meta.width !== undefined && meta.height !== undefined ? `, ${meta.width}x${meta.height}` : '';
  return `${path} (${meta.mimeType}${dims}, ${meta.bytes} bytes) — attached as visual reference.`;
}

function okWithContent(
  content: Array<TextContent | ImageContent>,
  details: TextEditorDetails,
): AgentToolResult<TextEditorDetails> {
  return { content, details };
}

function ok(text: string, details: TextEditorDetails): AgentToolResult<TextEditorDetails> {
  return {
    content: [{ type: 'text', text }],
    details,
  };
}

function readOnlyReferenceBlocked(
  path: string,
  command: 'create' | 'str_replace' | 'insert',
): AgentToolResult<TextEditorDetails> {
  return ok(
    `Cannot ${command} "${path}": extracted reference files are read-only. Read them with view("${path}", view_range: [start, end]) and write your design files in the workspace root.`,
    {
      command,
      path,
      result: { blocked: true, reason: 'read_only_reference' },
    },
  );
}

function recoverableViewRequired(
  path: string,
  command: 'str_replace' | 'insert',
): AgentToolResult<TextEditorDetails> {
  return ok(
    `View ${path} before editing it in this run, then retry ${command}. This protects against editing stale workspace state.`,
    { command, path, result: { requiresView: true } },
  );
}

function exactEditFailuresExceeded(
  path: string,
  count: number,
): AgentToolResult<TextEditorDetails> {
  return ok(exactEditFailuresExceededText(path, count), {
    command: 'str_replace',
    path,
    result: { blocked: true, reason: 'too_many_failed_edits' },
  });
}

function exactEditFailuresExceededText(path: string, count: number): string {
  return `Too many failed exact edits for ${path} (${count}). Stop using str_replace/insert on this file in this run. Re-read the relevant range and use create to rewrite the complete corrected file, or ask the user to continue.`;
}

function isExactEditFailure(message: string, path: string): boolean {
  return (
    message === `old_str not found in ${path}` ||
    message === `old_str is ambiguous in ${path}; provide more context`
  );
}

function workspaceWriteFailureText(path: string, message: string): string | null {
  if (!message.startsWith(`Workspace write-through failed for ${path}:`)) return null;
  return `Edit failed because Open CoDesign could not write ${path} to the workspace. Stop retrying this edit; ask the user to resolve the workspace write problem. Details: ${message}`;
}

function requireString(
  value: unknown,
  field: string,
  command: TextEditorDetails['command'],
): string {
  if (typeof value !== 'string') {
    throw new Error(`${command} requires ${field}`);
  }
  return value;
}

function requireNumber(
  value: unknown,
  field: string,
  command: TextEditorDetails['command'],
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${command} requires numeric ${field}`);
  }
  return value;
}

function normalizeToolPath(rawPath: string): string {
  const normalized = rawPath.trim().replace(/\\/g, '/').replace(/\/+/g, '/');
  if (normalized.length === 0 || normalized === '.') return '.';
  if (normalized.startsWith('/') || /^[A-Za-z]:\//.test(normalized)) {
    throw new Error('Tool paths must be workspace-relative and use "/" separators.');
  }
  const parts: string[] = [];
  for (const part of normalized.split('/')) {
    if (part.length === 0 || part === '.') continue;
    if (part === '..') {
      throw new Error('Tool paths must be workspace-relative and cannot contain traversal.');
    }
    parts.push(part);
  }
  return parts.join('/') || '.';
}

export function makeTextEditorTool(
  fs: TextEditorFsCallbacks,
  opts: MakeTextEditorToolOptions = {},
): AgentTool<typeof TextEditorParams, TextEditorDetails> {
  // Per-run view budget: the full content of a file is returned on the FIRST
  // view of each path; subsequent views collapse to a short summary (line
  // count + head snippet + explicit reminder). Rationale: view accumulates in
  // the agent's context window — re-viewing a 2000-line App.jsx four times
  // has blown the 1M-token limit in production. AGENTIC_TOOL_GUIDANCE already
  // asks the agent to "view once, then work from memory"; this enforces it.
  // When `context-prune` evicts all uncompacted copies of a full-file view,
  // it removes the path from `viewCountByPath` so the agent can reload once.
  const viewCountByPath = opts.viewCountByPath ?? new Map<string, number>();
  const supportsVision = opts.supportsVision === true;
  const viewedFilePaths = new Set<string>();
  const changedThisRunPaths = new Set<string>();
  const failedExactEditCountByPath = new Map<string, number>();
  const FAILED_EXACT_EDIT_LIMIT = 3;

  function mutationRequiresView(path: string): boolean {
    if (viewedFilePaths.has(path) || changedThisRunPaths.has(path)) return false;
    return fs.view(path) !== null;
  }

  return {
    name: 'str_replace_based_edit_tool',
    label: 'Text editor',
    description:
      'Read and edit files in the current design via view/create/str_replace/insert commands. ' +
      `Paths are relative to the design root (e.g. "${DEFAULT_SOURCE_ENTRY}", "_starters/ios-frame.jsx"). ` +
      'Use create for new files; str_replace requires an exact match of old_str; ' +
      `the first ${DEFAULT_SOURCE_ENTRY} create may be a coherent full first pass when the source is ready; ` +
      'view returns file content or directory listing. ' +
      'IMPORTANT: pass `view_range: [startLine, endLine]` (1-indexed, inclusive; either bound may be -1 for EOF) ' +
      'to read only a slice of the file — strongly preferred over full-file views after the file has grown past ~100 lines. ' +
      'Without view_range, repeated `view` of the same path within a single run returns only a short summary to protect context.',
    parameters: TextEditorParams,
    async execute(_toolCallId, params): Promise<AgentToolResult<TextEditorDetails>> {
      const path = normalizeToolPath(params.path);
      switch (params.command) {
        case 'view': {
          // Check per-run read-only extracted reference overlay first (always bounded/paged).
          if (fs.readVirtualPage) {
            let parsedRange: [number, number] | undefined;
            if (params.view_range) {
              const [rawStart, rawEnd] = params.view_range;
              if (
                typeof rawStart !== 'number' ||
                typeof rawEnd !== 'number' ||
                !Number.isFinite(rawStart) ||
                !Number.isFinite(rawEnd)
              ) {
                throw new Error('view_range must be [startLine, endLine] as two finite numbers');
              }
              parsedRange = [rawStart, rawEnd];
            }
            const virtualPage = fs.readVirtualPage(path, parsedRange);
            if (virtualPage !== null) {
              return ok(virtualPage.text, {
                command: 'view',
                path,
                result: {
                  virtualReference: true,
                  numLines: virtualPage.numLines,
                  viewRange: virtualPage.shownRange,
                  truncated: virtualPage.truncated,
                  sourceLabel: virtualPage.sourceLabel,
                },
              });
            }
          }
          const file = fs.view(path);
          const inlineBinaryImage = file !== null ? imageDataUrlMetadata(file.content) : null;

          const tryViewWorkspaceImage =
            async (): Promise<AgentToolResult<TextEditorDetails> | null> => {
              if (!fs.viewImage) return null;

              // `view_range` on an image returns metadata only (never attaches full pixels).
              if (params.view_range) {
                const meta = await fs.viewImage(path, { metadataOnly: true });
                if (meta === null) return null;
                if (meta.invalidReason) {
                  return ok(`${path} could not be inspected visually: ${meta.invalidReason}.`, {
                    command: 'view',
                    path,
                    result: { binaryImage: true, invalidReason: meta.invalidReason },
                  });
                }
                return ok(formatBinaryImageViewNotice(path, meta), {
                  command: 'view',
                  path,
                  result: {
                    binaryImage: true,
                    mimeType: meta.mimeType,
                    bytes: meta.bytes,
                    ...(meta.width !== undefined ? { width: meta.width } : {}),
                    ...(meta.height !== undefined ? { height: meta.height } : {}),
                  },
                });
              }

              if (!supportsVision) {
                const meta = await fs.viewImage(path, { metadataOnly: true });
                if (meta === null) return null;
                if (meta.invalidReason) {
                  return ok(
                    `${path} is a binary image (${meta.invalidReason}). Active model is text-only; filename only.`,
                    {
                      command: 'view',
                      path,
                      result: { binaryImage: true, invalidReason: meta.invalidReason },
                    },
                  );
                }
                return ok(formatBinaryImageViewNotice(path, meta), {
                  command: 'view',
                  path,
                  result: {
                    binaryImage: true,
                    mimeType: meta.mimeType,
                    bytes: meta.bytes,
                    ...(meta.width !== undefined ? { width: meta.width } : {}),
                    ...(meta.height !== undefined ? { height: meta.height } : {}),
                  },
                });
              }

              // Deduplicate repeat visual image views while a live copy remains in context.
              const prevCount = viewCountByPath.get(path) ?? 0;
              if (prevCount >= 1) {
                const meta = await fs.viewImage(path, { metadataOnly: true });
                if (meta === null) return null;
                return ok(
                  `${path} image was already loaded visually in this run. Reuse the visual reference currently in context.`,
                  {
                    command: 'view',
                    path,
                    result: {
                      binaryImage: true,
                      summarized: true,
                      mimeType: meta.mimeType,
                      bytes: meta.bytes,
                    },
                  },
                );
              }

              // Reserve canonical path BEFORE awaiting async image decode so concurrent
              // calls cannot double-attach the same image; clear reservation on failure.
              viewCountByPath.set(path, prevCount + 1);
              let loaded: TextEditorImageViewResult | null;
              try {
                loaded = await fs.viewImage(path);
              } catch (err) {
                if (prevCount === 0) viewCountByPath.delete(path);
                else viewCountByPath.set(path, prevCount);
                throw err;
              }
              if (loaded === null) {
                if (prevCount === 0) viewCountByPath.delete(path);
                else viewCountByPath.set(path, prevCount);
                return null;
              }
              if (loaded.invalidReason || loaded.base64.length === 0) {
                if (prevCount === 0) viewCountByPath.delete(path);
                else viewCountByPath.set(path, prevCount);
                return ok(
                  `${path} could not be inspected visually: ${loaded.invalidReason ?? 'image data unavailable'}.`,
                  {
                    command: 'view',
                    path,
                    result: {
                      binaryImage: true,
                      invalidReason: loaded.invalidReason ?? 'image data unavailable',
                    },
                  },
                );
              }
              return okWithContent(
                [
                  { type: 'text', text: formatVisualImageHeader(path, loaded) },
                  { type: 'image', mimeType: loaded.mimeType, data: loaded.base64 },
                ],
                {
                  command: 'view',
                  path,
                  result: {
                    binaryImage: true,
                    visualAttached: true,
                    mimeType: loaded.mimeType,
                    bytes: loaded.bytes,
                    ...(loaded.width !== undefined ? { width: loaded.width } : {}),
                    ...(loaded.height !== undefined ? { height: loaded.height } : {}),
                  },
                },
              );
            };

          if (inlineBinaryImage !== null) {
            const visualResult = await tryViewWorkspaceImage();
            if (visualResult !== null) return visualResult;
            return ok(formatBinaryImageViewNotice(path, inlineBinaryImage), {
              command: 'view',
              path,
              result: { binaryImage: true, ...inlineBinaryImage },
            });
          }

          if (file === null) {
            // Check validated disk/reference images BEFORE falling through to directory listing.
            const visualResult = await tryViewWorkspaceImage();
            if (visualResult !== null) return visualResult;
          }

          if (file !== null) {
            // If `file` is an attachment text stub for an attached image and the model
            // supports vision, prefer returning the bounded visual image on full view.
            if (
              supportsVision &&
              !params.view_range &&
              file.content.startsWith('Reference image: ') &&
              fs.viewImage
            ) {
              const visualResult = await tryViewWorkspaceImage();
              if (visualResult !== null) return visualResult;
            }
            // Range view — narrow, always fresh, never capped. Agent should
            // prefer this after the first orientation read.
            if (params.view_range) {
              const [rawStart, rawEnd] = params.view_range;
              if (
                typeof rawStart !== 'number' ||
                typeof rawEnd !== 'number' ||
                !Number.isFinite(rawStart) ||
                !Number.isFinite(rawEnd)
              ) {
                throw new Error('view_range must be [startLine, endLine] as two finite numbers');
              }
              const lines = file.content.split('\n');
              const eof = lines.length;
              const normalizeBound = (value: number): number =>
                value === -1 ? eof : Math.max(1, Math.floor(value));
              const start = Math.min(normalizeBound(rawStart), eof);
              const end = rawEnd === -1 ? eof : Math.max(start, normalizeBound(rawEnd));
              const clampedEnd = Math.min(end, lines.length);
              const slice = lines
                .slice(start - 1, clampedEnd)
                .map((ln, i) => `${String(start + i).padStart(4, ' ')}  ${ln}`)
                .join('\n');
              const header = `${path} · lines ${start}-${clampedEnd} of ${lines.length}\n`;
              viewedFilePaths.add(path);
              return ok(header + slice, {
                command: 'view',
                path,
                result: { numLines: file.numLines, viewRange: [start, clampedEnd] },
              });
            }
            const count = (viewCountByPath.get(path) ?? 0) + 1;
            viewCountByPath.set(path, count);
            if (count === 1) {
              viewedFilePaths.add(path);
              return ok(file.content, {
                command: 'view',
                path,
                result: { numLines: file.numLines },
              });
            }
            // Second+ full-file view: return a tight summary. Agent should
            // switch to view_range for narrow inspections.
            const head = file.content.slice(0, 400);
            const ellipsis = file.content.length > 400 ? '…' : '';
            const summary = `${path} (already viewed ${count - 1} time(s) in this run — ${file.numLines} lines total)\n\nFirst 400 chars for orientation:\n${head}${ellipsis}\n\nTo see a specific region, re-issue view with \`view_range: [startLine, endLine]\` (1-indexed). Full-file re-views are disabled for the rest of this run to keep context from blowing up.`;
            viewedFilePaths.add(path);
            return ok(summary, {
              command: 'view',
              path,
              result: { numLines: file.numLines, summarized: true },
            });
          }
          // Treat as directory if no file matches (merge virtual reference descendants
          // ONLY in editor directory views — never inside fsMap/workspaceFiles/done).
          const realEntries = fs.listDir(path);
          const virtualEntries = fs.listVirtualDir?.(path) ?? [];
          const entries =
            virtualEntries.length > 0
              ? [...new Set([...realEntries, ...virtualEntries])].sort()
              : realEntries;
          if (entries.length === 0) {
            throw new Error(`Path not found: ${path}`);
          }
          return ok(entries.join('\n'), { command: 'view', path, result: { entries } });
        }
        case 'create': {
          const text = requireString(params.file_text, 'file_text', 'create');
          if (fs.isReadOnlyPath?.(path)) return readOnlyReferenceBlocked(path, 'create');
          const result = await fs.create(path, text);
          failedExactEditCountByPath.delete(path);
          changedThisRunPaths.add(path);
          return ok(`Created ${result.path}`, { command: 'create', path, result });
        }
        case 'str_replace': {
          const oldStr = requireString(params.old_str, 'old_str', 'str_replace');
          const newStr = requireString(params.new_str, 'new_str', 'str_replace');
          if (oldStr.length === 0) throw new Error('str_replace requires non-empty old_str');
          if (fs.isReadOnlyPath?.(path)) return readOnlyReferenceBlocked(path, 'str_replace');
          if (mutationRequiresView(path)) return recoverableViewRequired(path, 'str_replace');
          const failedCount = failedExactEditCountByPath.get(path) ?? 0;
          if (failedCount >= FAILED_EXACT_EDIT_LIMIT) {
            return exactEditFailuresExceeded(path, failedCount);
          }
          try {
            const result = await fs.strReplace(path, oldStr, newStr);
            failedExactEditCountByPath.delete(path);
            changedThisRunPaths.add(path);
            return ok(`Edited ${result.path}`, { command: 'str_replace', path, result });
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            const workspaceFailure = workspaceWriteFailureText(path, message);
            if (workspaceFailure !== null) {
              return ok(workspaceFailure, {
                command: 'str_replace',
                path,
                result: { failed: true, message, reason: 'workspace_write_failed' },
              });
            }
            const isExactFailure = isExactEditFailure(message, path);
            const nextFailedCount = isExactFailure ? failedCount + 1 : failedCount;
            if (isExactFailure) failedExactEditCountByPath.set(path, nextFailedCount);
            const prefix =
              nextFailedCount >= FAILED_EXACT_EDIT_LIMIT
                ? `Edit failed: ${message}\n${exactEditFailuresExceededText(path, nextFailedCount)}`
                : `Edit failed: ${message}. Re-read the smallest relevant range, then retry with a more exact old_str.`;
            return ok(prefix, {
              command: 'str_replace',
              path,
              result: { failed: true, failureCount: nextFailedCount, message },
            });
          }
        }
        case 'insert': {
          const line = requireNumber(params.insert_line, 'insert_line', 'insert');
          const text = requireString(params.new_str, 'new_str', 'insert');
          if (fs.isReadOnlyPath?.(path)) return readOnlyReferenceBlocked(path, 'insert');
          if (mutationRequiresView(path)) return recoverableViewRequired(path, 'insert');
          const failedCount = failedExactEditCountByPath.get(path) ?? 0;
          if (failedCount >= FAILED_EXACT_EDIT_LIMIT) {
            return exactEditFailuresExceeded(path, failedCount);
          }
          try {
            const result = await fs.insert(path, line, text);
            failedExactEditCountByPath.delete(path);
            changedThisRunPaths.add(path);
            return ok(`Inserted at ${result.path}:${line}`, { command: 'insert', path, result });
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            const workspaceFailure = workspaceWriteFailureText(path, message);
            if (workspaceFailure !== null) {
              return ok(workspaceFailure, {
                command: 'insert',
                path,
                result: { failed: true, message, reason: 'workspace_write_failed' },
              });
            }
            return ok(`Edit failed: ${message}. Re-read the target range before retrying.`, {
              command: 'insert',
              path,
              result: { failed: true, failureCount: failedCount, message },
            });
          }
        }
      }
    },
  };
}
