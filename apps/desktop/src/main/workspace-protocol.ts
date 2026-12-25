import { open, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { CoreLogger } from '@open-codesign/core';
import { protocol } from './electron-runtime';
import { type Database, getDesign } from './snapshots-db';
import { normalizeWorkspacePath } from './workspace-path';
import { resolveSafeWorkspaceChildPath } from './workspace-reader';

export const WORKSPACE_SCHEME = 'workspace';

const VALID_DESIGN_ID = /^[a-zA-Z0-9_-]+$/;

const ALLOWED_MIME_BY_EXT = new Map<string, string>([
  ['.html', 'text/html; charset=utf-8'],
  ['.htm', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'application/javascript; charset=utf-8'],
  ['.mjs', 'application/javascript; charset=utf-8'],
  ['.cjs', 'application/javascript; charset=utf-8'],
  ['.jsx', 'application/javascript; charset=utf-8'],
  ['.ts', 'application/javascript; charset=utf-8'],
  ['.tsx', 'application/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'],
  ['.webp', 'image/webp'],
  ['.avif', 'image/avif'],
  ['.ico', 'image/x-icon'],
  ['.bmp', 'image/bmp'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.ttf', 'font/ttf'],
  ['.otf', 'font/otf'],
  ['.txt', 'text/plain; charset=utf-8'],
  ['.md', 'text/markdown; charset=utf-8'],
  ['.markdown', 'text/markdown; charset=utf-8'],
  ['.yaml', 'text/yaml; charset=utf-8'],
  ['.yml', 'text/yaml; charset=utf-8'],
  ['.toml', 'text/plain; charset=utf-8'],
  ['.csv', 'text/csv; charset=utf-8'],
  ['.log', 'text/plain; charset=utf-8'],
  ['.xml', 'application/xml; charset=utf-8'],
  ['.pdf', 'application/pdf'],
  ['.map', 'application/json; charset=utf-8'],
  ['.mp4', 'video/mp4'],
  ['.webm', 'video/webm'],
  ['.mp3', 'audio/mpeg'],
  ['.wav', 'audio/wav'],
  ['.ogg', 'audio/ogg'],
]);

export type WorkspaceProtocolError =
  | 'bad_url'
  | 'unknown_design'
  | 'bad_workspace'
  | 'traversal'
  | 'unsupported_mime';

export interface WorkspaceResolution {
  absPath: string;
  mime: string;
  designId: string;
  relPath: string;
  workspacePath: string;
}

export type WorkspaceResolveResult =
  | { ok: true; value: WorkspaceResolution }
  | { ok: false; error: WorkspaceProtocolError };

function isInside(root: string, child: string): boolean {
  return child === root || child.startsWith(`${root}${path.sep}`);
}

export function resolveWorkspaceUrl(
  rawUrl: string,
  resolveWorkspacePath: (designId: string) => string | null,
): WorkspaceResolveResult {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return { ok: false, error: 'bad_url' };
  }
  if (url.protocol !== `${WORKSPACE_SCHEME}:`) {
    return { ok: false, error: 'bad_url' };
  }

  const designId = url.hostname;
  if (!designId || !VALID_DESIGN_ID.test(designId)) {
    return { ok: false, error: 'bad_url' };
  }

  const storedWorkspacePath = resolveWorkspacePath(designId);
  if (storedWorkspacePath === null) {
    return { ok: false, error: 'unknown_design' };
  }

  let workspacePath: string;
  try {
    workspacePath = normalizeWorkspacePath(storedWorkspacePath);
  } catch {
    return { ok: false, error: 'bad_workspace' };
  }

  let relPath: string;
  try {
    relPath = decodeURIComponent(url.pathname).replace(/^\/+/, '');
  } catch {
    return { ok: false, error: 'bad_url' };
  }
  if (relPath === '' || relPath.endsWith('/')) {
    relPath = `${relPath}index.html`;
  }
  if (relPath.includes('\0')) {
    return { ok: false, error: 'bad_url' };
  }

  const absWorkspace = path.resolve(workspacePath);
  const absPath = path.resolve(absWorkspace, relPath);
  if (!isInside(absWorkspace, absPath)) {
    return { ok: false, error: 'traversal' };
  }

  const mime = ALLOWED_MIME_BY_EXT.get(path.extname(absPath).toLowerCase());
  if (mime === undefined) {
    return { ok: false, error: 'unsupported_mime' };
  }

  return {
    ok: true,
    value: { absPath, mime, designId, relPath, workspacePath: absWorkspace },
  };
}

export async function resolveWorkspaceSafePath(
  resolution: WorkspaceResolution,
): Promise<WorkspaceResolveResult> {
  try {
    const absPath = await resolveSafeWorkspaceChildPath(
      resolution.workspacePath,
      resolution.relPath,
    );
    return { ok: true, value: { ...resolution, absPath } };
  } catch {
    return { ok: false, error: 'traversal' };
  }
}

export function registerWorkspaceScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: WORKSPACE_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
      },
    },
  ]);
}

export interface RegisterWorkspaceProtocolOptions {
  db: Database;
  logger: Pick<CoreLogger, 'error' | 'warn'>;
}

function errorStatus(error: WorkspaceProtocolError): number {
  switch (error) {
    case 'bad_url':
    case 'bad_workspace':
      return 400;
    case 'unknown_design':
      return 404;
    case 'traversal':
      return 403;
    case 'unsupported_mime':
      return 415;
  }
}

function textResponse(body: string, status: number): Response {
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

export type ByteRangeParseResult =
  | { kind: 'full' }
  | { kind: 'range'; start: number; end: number }
  | { kind: 'unsatisfiable' };

export function parseSingleByteRange(
  rangeHeader: string | null,
  totalBytes: number,
): ByteRangeParseResult {
  if (!rangeHeader) return { kind: 'full' };
  const trimmed = rangeHeader.trim();
  if (!trimmed.toLowerCase().startsWith('bytes=')) return { kind: 'full' };
  const spec = trimmed.slice(6).trim();
  // Multi-range specs fall back to a full 200 response per RFC 9110 §14.2.
  if (spec.includes(',')) return { kind: 'full' };
  const match = /^(\d*)-(\d*)$/.exec(spec);
  if (!match) return { kind: 'unsatisfiable' };
  const [, rawStart = '', rawEnd = ''] = match;
  if (rawStart === '' && rawEnd === '') return { kind: 'unsatisfiable' };
  if (totalBytes <= 0) return { kind: 'unsatisfiable' };

  if (rawStart === '') {
    const suffixLength = Number(rawEnd);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
      return { kind: 'unsatisfiable' };
    }
    const start = Math.max(0, totalBytes - suffixLength);
    return { kind: 'range', start, end: totalBytes - 1 };
  }

  const start = Number(rawStart);
  if (!Number.isSafeInteger(start) || start < 0 || start >= totalBytes) {
    return { kind: 'unsatisfiable' };
  }
  if (rawEnd === '') {
    return { kind: 'range', start, end: totalBytes - 1 };
  }
  const parsedEnd = Number(rawEnd);
  if (!Number.isSafeInteger(parsedEnd) || parsedEnd < start) {
    return { kind: 'unsatisfiable' };
  }
  return { kind: 'range', start, end: Math.min(parsedEnd, totalBytes - 1) };
}

export async function readWorkspaceFileResponse(
  absPath: string,
  mime: string,
  rangeHeader: string | null,
): Promise<Response> {
  if (!rangeHeader) {
    const data = await readFile(absPath);
    return new Response(new Uint8Array(data), {
      status: 200,
      headers: {
        'Content-Type': mime,
        'Content-Length': String(data.byteLength),
        'Accept-Ranges': 'bytes',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      },
    });
  }

  const handle = await open(absPath, 'r');
  try {
    const info = await handle.stat();
    const totalBytes = info.size;
    const parsed = parseSingleByteRange(rangeHeader, totalBytes);
    if (parsed.kind === 'unsatisfiable') {
      return new Response(null, {
        status: 416,
        headers: {
          'Content-Range': `bytes */${totalBytes}`,
          'Accept-Ranges': 'bytes',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-store',
        },
      });
    }
    if (parsed.kind === 'full') {
      const data = await handle.readFile();
      return new Response(new Uint8Array(data), {
        status: 200,
        headers: {
          'Content-Type': mime,
          'Content-Length': String(data.byteLength),
          'Accept-Ranges': 'bytes',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-store',
        },
      });
    }
    const length = parsed.end - parsed.start + 1;
    const buffer = Buffer.allocUnsafe(length);
    let offset = 0;
    while (offset < length) {
      const { bytesRead } = await handle.read(
        buffer,
        offset,
        length - offset,
        parsed.start + offset,
      );
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    const slice = offset === length ? buffer : buffer.subarray(0, offset);
    return new Response(new Uint8Array(slice), {
      status: 206,
      headers: {
        'Content-Type': mime,
        'Content-Length': String(slice.byteLength),
        'Content-Range': `bytes ${parsed.start}-${parsed.start + slice.byteLength - 1}/${totalBytes}`,
        'Accept-Ranges': 'bytes',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      },
    });
  } finally {
    await handle.close();
  }
}

export function registerWorkspaceProtocolHandler(opts: RegisterWorkspaceProtocolOptions): void {
  const { db, logger } = opts;

  const resolveWorkspacePath = (designId: string): string | null => {
    try {
      const design = getDesign(db, designId);
      return design?.workspacePath ?? null;
    } catch (err) {
      logger.error('workspace.protocol.db.fail', {
        designId,
        message: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  };

  protocol.handle(WORKSPACE_SCHEME, async (request) => {
    const resolved = resolveWorkspaceUrl(request.url, resolveWorkspacePath);
    if (!resolved.ok) {
      logger.warn('workspace.protocol.reject', { url: request.url, error: resolved.error });
      return textResponse(resolved.error, errorStatus(resolved.error));
    }

    const safe = await resolveWorkspaceSafePath(resolved.value);
    if (!safe.ok) {
      logger.warn('workspace.protocol.reject', { url: request.url, error: safe.error });
      return textResponse(safe.error, errorStatus(safe.error));
    }

    try {
      return await readWorkspaceFileResponse(
        safe.value.absPath,
        safe.value.mime,
        request.headers.get('range'),
      );
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        return textResponse('Not found', 404);
      }
      logger.error('workspace.protocol.read.fail', {
        path: safe.value.absPath,
        message: err instanceof Error ? err.message : String(err),
      });
      return textResponse('Read failed', 500);
    }
  });
}
