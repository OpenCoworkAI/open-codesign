import { describe, expect, it, vi } from 'vitest';
import {
  computeScaledDimensions,
  encodeBoundedPreviewImage,
  encodeValidatedWorkspaceImage,
  type NativeImageApi,
  readImageDimensions,
  readJpegDimensions,
  readPngDimensions,
  sniffVisualImageMimeType,
} from './image-resize';

function makeMinimalPng(width: number, height: number): Buffer {
  const buf = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

function makeMinimalJpeg(width: number, height: number, sofMarker = 0xc0): Buffer {
  // SOI + APP0 (empty) + SOF0/SOF2 + EOI
  return Buffer.from([
    0xff,
    0xd8,
    0xff,
    0xe0,
    0x00,
    0x04,
    0x00,
    0x00,
    0xff,
    sofMarker,
    0x00,
    0x0b,
    0x08,
    (height >> 8) & 0xff,
    height & 0xff,
    (width >> 8) & 0xff,
    width & 0xff,
    0x01,
    0x01,
    0x11,
    0x00,
    0xff,
    0xd9,
  ]);
}

describe('image-resize helpers', () => {
  it('sniffs MIME types and reads PNG and JPEG SOF0/SOF2 dimensions', () => {
    const png = makeMinimalPng(1440, 900);
    const jpegSof0 = makeMinimalJpeg(1280, 800, 0xc0);
    const jpegSof2 = makeMinimalJpeg(400, 700, 0xc2);

    expect(sniffVisualImageMimeType(png)).toBe('image/png');
    expect(readPngDimensions(png)).toEqual({ width: 1440, height: 900 });
    expect(readImageDimensions(png)).toEqual({ width: 1440, height: 900 });

    expect(sniffVisualImageMimeType(jpegSof0)).toBe('image/jpeg');
    expect(readJpegDimensions(jpegSof0)).toEqual({ width: 1280, height: 800 });
    expect(readJpegDimensions(jpegSof2)).toEqual({ width: 400, height: 700 });
    expect(readImageDimensions(Buffer.from('not-an-image'))).toBeNull();
  });

  it('computes aspect-preserving scaled dimensions', () => {
    expect(computeScaledDimensions(1280, 800, 1280)).toEqual({ width: 1280, height: 800 });
    expect(computeScaledDimensions(2560, 1600, 1280)).toEqual({ width: 1280, height: 800 });
    expect(computeScaledDimensions(1200, 2400, 1280)).toEqual({ width: 640, height: 1280 });
  });

  it('resizes oversized preview screenshots and falls back cleanly on nativeImage errors', () => {
    const bigJpeg = makeMinimalJpeg(2560, 1600);
    const resizedJpeg = makeMinimalJpeg(1280, 800);
    const resizeMock = vi.fn().mockReturnValue({
      isEmpty: () => false,
      getSize: () => ({ width: 1280, height: 800 }),
      resize: vi.fn(),
      toJPEG: () => resizedJpeg,
      toPNG: () => Buffer.alloc(0),
    });
    const fakeNativeImage: NativeImageApi = {
      createFromBuffer: vi.fn().mockReturnValue({
        isEmpty: () => false,
        getSize: () => ({ width: 2560, height: 1600 }),
        resize: resizeMock,
        toJPEG: () => bigJpeg,
        toPNG: () => Buffer.alloc(0),
      }),
    };

    const res = encodeBoundedPreviewImage(bigJpeg, {
      maxEdgePx: 1280,
      jpegQuality: 85,
      nativeImageApi: fakeNativeImage,
    });
    expect(resizeMock).toHaveBeenCalledWith({ width: 1280, height: 800, quality: 'better' });
    expect(res).toMatchObject({
      mimeType: 'image/jpeg',
      width: 1280,
      height: 800,
      bytes: resizedJpeg.length,
    });

    // Throwing nativeImage falls back to original Puppeteer JPEG.
    const throwingNativeImage: NativeImageApi = {
      createFromBuffer: () => {
        throw new Error('decode crash');
      },
    };
    const fallback = encodeBoundedPreviewImage(bigJpeg, {
      maxEdgePx: 1280,
      nativeImageApi: throwingNativeImage,
    });
    expect(fallback.mimeType).toBe('image/jpeg');
    expect(fallback.bytes).toBe(bigJpeg.length);
    expect(fallback.width).toBe(2560);
  });

  it('strictly rejects corrupt, huge-dimension, or oversized workspace images instead of mislabeling', () => {
    expect(encodeValidatedWorkspaceImage(Buffer.from('plain text'))).toMatchObject({ ok: false });

    const huge = makeMinimalPng(10_000, 10_000);
    expect(encodeValidatedWorkspaceImage(huge)).toMatchObject({ ok: false });

    const smallPng = makeMinimalPng(640, 480);
    const ok = encodeValidatedWorkspaceImage(smallPng, { nativeImageApi: null });
    expect(ok).toMatchObject({
      ok: true,
      image: { mimeType: 'image/png', width: 640, height: 480 },
    });

    const largePng = makeMinimalPng(2000, 1000);
    const failedDecode: NativeImageApi = {
      createFromBuffer: () => ({
        isEmpty: () => true,
        getSize: () => ({ width: 0, height: 0 }),
        resize: vi.fn(),
        toJPEG: () => Buffer.alloc(0),
        toPNG: () => Buffer.alloc(0),
      }),
    };
    expect(encodeValidatedWorkspaceImage(largePng, { nativeImageApi: failedDecode })).toMatchObject(
      { ok: false },
    );
  });
});
