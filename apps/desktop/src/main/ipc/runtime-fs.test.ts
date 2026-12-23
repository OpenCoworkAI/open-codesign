import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createDesign, initSnapshotsDb, updateDesignWorkspace } from '../snapshots-db';
import { createRuntimeTextEditorFs } from './runtime-fs';

function makeMinimalPng(width: number, height: number): Buffer {
  const buf = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

describe('runtime-fs on-demand visual reference viewing (Slice 5.4)', () => {
  it('loads validated workspace disk images, rejects corrupt/hidden files, and isolates synthetic source.png', async () => {
    const root = await mkdtemp(join(tmpdir(), 'codesign-runtime-fs-img-'));
    try {
      const workspaceDir = join(root, 'workspace');
      await mkdir(join(workspaceDir, 'references'), { recursive: true });
      await mkdir(join(workspaceDir, '.hidden'), { recursive: true });
      const validPng = makeMinimalPng(640, 480);
      await writeFile(join(workspaceDir, 'references', 'figma.png'), validPng);
      await writeFile(join(workspaceDir, 'references', 'corrupt.png'), 'not-a-real-png');
      await writeFile(join(workspaceDir, '.hidden', 'secret.png'), validPng);

      const db = initSnapshotsDb(join(root, 'design-store.json'));
      const design = createDesign(db, 'Visual Ref Test');
      updateDesignWorkspace(db, design.id, workspaceDir);

      const attachmentDataUrl = `data:image/png;base64,${validPng.toString('base64')}`;
      const { fs } = createRuntimeTextEditorFs({
        db,
        designId: design.id,
        generationId: 'gen-1',
        previousSource: null,
        workspaceImagePaths: ['references/figma.png', 'references/corrupt.png'],
        attachments: [
          {
            name: 'shot.png',
            path: 'references/shot.png',
            mediaType: 'image/png',
            imageDataUrl: attachmentDataUrl,
          },
        ],
        sendEvent: vi.fn(),
        logger: { error: vi.fn() },
      });

      expect(fs.listReferenceImages()).toContain('references/figma.png');

      // Real disk image under references/ loads with validated dimensions.
      const diskImg = await fs.viewImage('references/figma.png');
      expect(diskImg).toMatchObject({
        mimeType: 'image/png',
        width: 640,
        height: 480,
      });
      expect(diskImg?.base64.length).toBeGreaterThan(0);

      // Corrupt image returns invalidReason instead of mislabeling raw bytes.
      const corrupt = await fs.viewImage('references/corrupt.png');
      expect(corrupt?.invalidReason).toBeDefined();
      expect(corrupt?.base64).toBe('');

      // Hidden directory image is rejected.
      expect(await fs.viewImage('.hidden/secret.png')).toBeNull();

      // Synthetic source.png parity sentinel is isolated from viewImage while fs.view retains data URL.
      expect(await fs.viewImage('source.png')).toBeNull();
      expect(fs.view('source.png')?.content).toBe(attachmentDataUrl);

      // Metadata-only read on a large (> 64KB) disk PNG reads header bounds without base64 payload.
      const paddedPng = Buffer.concat([validPng, Buffer.alloc(128 * 1024)]);
      await writeFile(join(workspaceDir, 'references', 'large.png'), paddedPng);
      const metaOnly = await fs.viewImage('references/large.png', { metadataOnly: true });
      expect(metaOnly).toEqual({
        mimeType: 'image/png',
        base64: '',
        bytes: paddedPng.length,
        width: 640,
        height: 480,
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
