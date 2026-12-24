import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  parseSingleByteRange,
  readWorkspaceFileResponse,
  resolveWorkspaceSafePath,
  resolveWorkspaceUrl,
} from './workspace-protocol';

vi.mock('./electron-runtime', () => ({
  protocol: {
    registerSchemesAsPrivileged: vi.fn(),
    handle: vi.fn(),
  },
}));

describe('resolveWorkspaceUrl', () => {
  let workspaceDir: string;
  const designId = 'abc123';
  const resolveWorkspace = (id: string): string | null => (id === designId ? workspaceDir : null);

  beforeEach(async () => {
    workspaceDir = await mkdtemp(path.join(os.tmpdir(), 'oc-wsproto-'));
    await writeFile(path.join(workspaceDir, 'index.html'), '<html></html>');
  });

  afterEach(async () => {
    await rm(workspaceDir, { recursive: true, force: true });
  });

  it('resolves a workspace URL to a file inside the design workspace', () => {
    const result = resolveWorkspaceUrl(`workspace://${designId}/index.html`, resolveWorkspace);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.absPath).toBe(path.resolve(workspaceDir, 'index.html'));
    expect(result.value.mime).toMatch(/^text\/html/);
    expect(result.value.designId).toBe(designId);
    expect(result.value.relPath).toBe('index.html');
  });

  it('defaults empty and directory paths to index.html', () => {
    const root = resolveWorkspaceUrl(`workspace://${designId}/`, resolveWorkspace);
    const nested = resolveWorkspaceUrl(`workspace://${designId}/screens/`, resolveWorkspace);

    expect(root.ok && root.value.relPath).toBe('index.html');
    expect(nested.ok && nested.value.relPath).toBe('screens/index.html');
  });

  it('resolves browser-native preview file types', () => {
    const image = resolveWorkspaceUrl(`workspace://${designId}/assets/logo.png`, resolveWorkspace);
    const pdf = resolveWorkspaceUrl(`workspace://${designId}/brief.pdf`, resolveWorkspace);
    const mp4 = resolveWorkspaceUrl(
      `workspace://${designId}/references/showcase.mp4`,
      resolveWorkspace,
    );
    const webm = resolveWorkspaceUrl(`workspace://${designId}/assets/clip.webm`, resolveWorkspace);

    expect(image.ok && image.value.mime).toBe('image/png');
    expect(pdf.ok && pdf.value.mime).toBe('application/pdf');
    expect(mp4.ok && mp4.value.mime).toBe('video/mp4');
    expect(webm.ok && webm.value.mime).toBe('video/webm');
  });

  it('rejects unknown designs and unsupported file extensions', () => {
    const unknown = resolveWorkspaceUrl('workspace://unknown/index.html', resolveWorkspace);
    const unsupported = resolveWorkspaceUrl(`workspace://${designId}/Makefile`, resolveWorkspace);

    expect(unknown).toEqual({ ok: false, error: 'unknown_design' });
    expect(unsupported).toEqual({ ok: false, error: 'unsupported_mime' });
  });

  it('handles encoded spaces without allowing traversal outside the workspace', () => {
    const spaced = resolveWorkspaceUrl(`workspace://${designId}/My%20File.html`, resolveWorkspace);
    const traversal = resolveWorkspaceUrl(
      `workspace://${designId}/sub/%2e%2e/%2e%2e/etc/passwd.html`,
      resolveWorkspace,
    );

    expect(spaced.ok && spaced.value.relPath).toBe('My File.html');
    expect(traversal.ok).toBe(true);
    if (traversal.ok) {
      expect(traversal.value.relPath).toBe('etc/passwd.html');
      expect(traversal.value.absPath.startsWith(workspaceDir)).toBe(true);
    }
  });

  it('rejects symlinked workspace paths during safe resolution', async () => {
    const outsideDir = await mkdtemp(path.join(os.tmpdir(), 'oc-wsproto-outside-'));
    try {
      await writeFile(path.join(outsideDir, 'secret.html'), '<html>secret</html>');
      try {
        await symlink(outsideDir, path.join(workspaceDir, 'linked'), 'dir');
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'EPERM') return;
        throw err;
      }

      const resolved = resolveWorkspaceUrl(
        `workspace://${designId}/linked/secret.html`,
        resolveWorkspace,
      );
      expect(resolved.ok).toBe(true);
      if (!resolved.ok) return;

      await expect(resolveWorkspaceSafePath(resolved.value)).resolves.toEqual({
        ok: false,
        error: 'traversal',
      });
    } finally {
      await rm(outsideDir, { recursive: true, force: true });
    }
  });

  it('serves full files and single-range 206 slices for media playback and looping', async () => {
    const videoPath = path.join(workspaceDir, 'clip.mp4');
    await writeFile(videoPath, Buffer.from('0123456789'));

    expect(parseSingleByteRange(null, 10)).toEqual({ kind: 'full' });
    expect(parseSingleByteRange('bytes=0-', 10)).toEqual({ kind: 'range', start: 0, end: 9 });
    expect(parseSingleByteRange('bytes=2-5', 10)).toEqual({ kind: 'range', start: 2, end: 5 });
    expect(parseSingleByteRange('bytes=-4', 10)).toEqual({ kind: 'range', start: 6, end: 9 });
    expect(parseSingleByteRange('bytes=0-1, 4-5', 10)).toEqual({ kind: 'full' });
    expect(parseSingleByteRange('bytes=10-12', 10)).toEqual({ kind: 'unsatisfiable' });

    const fullRes = await readWorkspaceFileResponse(videoPath, 'video/mp4', null);
    expect(fullRes.status).toBe(200);
    expect(fullRes.headers.get('Accept-Ranges')).toBe('bytes');
    expect(fullRes.headers.get('Content-Length')).toBe('10');
    expect(Buffer.from(await fullRes.arrayBuffer()).toString('utf8')).toBe('0123456789');

    const partialRes = await readWorkspaceFileResponse(videoPath, 'video/mp4', 'bytes=2-5');
    expect(partialRes.status).toBe(206);
    expect(partialRes.headers.get('Content-Range')).toBe('bytes 2-5/10');
    expect(partialRes.headers.get('Content-Length')).toBe('4');
    expect(Buffer.from(await partialRes.arrayBuffer()).toString('utf8')).toBe('2345');

    const invalidRes = await readWorkspaceFileResponse(videoPath, 'video/mp4', 'bytes=20-30');
    expect(invalidRes.status).toBe(416);
    expect(invalidRes.headers.get('Content-Range')).toBe('bytes */10');
  });
});
