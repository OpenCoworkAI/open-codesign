/**
 * Bounded visual image validation, dimension reading, and Electron nativeImage
 * resizing/JPEG encoding shared by `preview-runtime.ts` (Slice 5.1) and
 * on-demand workspace image viewing in `runtime-fs.ts` (Slice 5.4).
 *
 * Uses zero new dependencies: relies on pure Buffer header inspection and
 * Electron's built-in `nativeImage` when available.
 */

import { createRequire } from 'node:module';

export const DEFAULT_MAX_VISUAL_EDGE_PX = 1_280;
export const DEFAULT_PREVIEW_JPEG_QUALITY = 85;
export const MAX_WORKSPACE_IMAGE_EDGE_PX = 8_192;
export const MAX_WORKSPACE_IMAGE_PIXELS = 33_000_000;
export const MAX_ENCODED_VISUAL_IMAGE_BYTES = 600_000;

export interface ImageDimensions {
  width: number;
  height: number;
}

export interface EncodedVisualImage {
  mimeType: string;
  base64: string;
  bytes: number;
  width?: number;
  height?: number;
}

export interface NativeImageHandle {
  isEmpty(): boolean;
  getSize(): { width: number; height: number };
  resize(options: {
    width?: number;
    height?: number;
    quality?: 'good' | 'better' | 'best';
  }): NativeImageHandle;
  toJPEG(quality: number): Buffer;
  toPNG(): Buffer;
}

export interface NativeImageApi {
  createFromBuffer(buffer: Buffer): NativeImageHandle;
}

const requireFn = createRequire(import.meta.url);

function loadElectronNativeImage(): NativeImageApi | null {
  try {
    const electron = requireFn('electron') as { nativeImage?: NativeImageApi } | undefined;
    if (electron?.nativeImage && typeof electron.nativeImage.createFromBuffer === 'function') {
      return electron.nativeImage;
    }
    return null;
  } catch {
    return null;
  }
}

export function sniffVisualImageMimeType(buf: Buffer): string | null {
  if (buf.length < 4) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // GIF: GIF87a / GIF89a
  if (
    buf.length >= 6 &&
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38 &&
    (buf[4] === 0x37 || buf[4] === 0x39) &&
    buf[5] === 0x61
  ) {
    return 'image/gif';
  }
  // WebP: RIFF....WEBP
  if (
    buf.length >= 12 &&
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

export function readPngDimensions(buf: Buffer): ImageDimensions | null {
  if (buf.length < 24 || sniffVisualImageMimeType(buf) !== 'image/png') return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width <= 0 || height <= 0) return null;
  return { width, height };
}

export function readJpegDimensions(buf: Buffer): ImageDimensions | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 4 <= buf.length) {
    // Skip any 0xFF fill bytes before the marker byte.
    while (offset < buf.length && buf[offset] === 0xff) offset += 1;
    if (offset >= buf.length) return null;
    const marker = buf[offset] ?? 0;
    offset += 1;

    // Standalone markers without length payload.
    if (marker === 0xd9 || marker === 0xda) return null;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;

    if (offset + 2 > buf.length) return null;
    const segmentLength = buf.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > buf.length) return null;

    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof) {
      if (segmentLength < 7 || offset + 7 > buf.length) return null;
      const height = buf.readUInt16BE(offset + 3);
      const width = buf.readUInt16BE(offset + 5);
      if (width <= 0 || height <= 0) return null;
      return { width, height };
    }
    offset += segmentLength;
  }
  return null;
}

function readGifDimensions(buf: Buffer): ImageDimensions | null {
  if (buf.length < 10 || sniffVisualImageMimeType(buf) !== 'image/gif') return null;
  const width = buf.readUInt16LE(6);
  const height = buf.readUInt16LE(8);
  if (width <= 0 || height <= 0) return null;
  return { width, height };
}

function readWebpDimensions(buf: Buffer): ImageDimensions | null {
  if (buf.length < 30 || sniffVisualImageMimeType(buf) !== 'image/webp') return null;
  const chunk = buf.subarray(12, 16).toString('ascii');
  if (chunk === 'VP8X' && buf.length >= 30) {
    const width = 1 + ((buf[24] ?? 0) | ((buf[25] ?? 0) << 8) | ((buf[26] ?? 0) << 16));
    const height = 1 + ((buf[27] ?? 0) | ((buf[28] ?? 0) << 8) | ((buf[29] ?? 0) << 16));
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (chunk === 'VP8 ' && buf.length >= 30) {
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (chunk === 'VP8L' && buf.length >= 25) {
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  return null;
}

export function readImageDimensions(buf: Buffer): ImageDimensions | null {
  const mime = sniffVisualImageMimeType(buf);
  if (mime === 'image/png') return readPngDimensions(buf);
  if (mime === 'image/jpeg') return readJpegDimensions(buf);
  if (mime === 'image/gif') return readGifDimensions(buf);
  if (mime === 'image/webp') return readWebpDimensions(buf);
  return null;
}

export function computeScaledDimensions(
  width: number,
  height: number,
  maxEdgePx: number,
): ImageDimensions {
  if (width <= 0 || height <= 0 || Math.max(width, height) <= maxEdgePx) {
    return { width, height };
  }
  if (width >= height) {
    const targetWidth = maxEdgePx;
    const targetHeight = Math.max(1, Math.round((height * targetWidth) / width));
    return { width: targetWidth, height: targetHeight };
  }
  const targetHeight = maxEdgePx;
  const targetWidth = Math.max(1, Math.round((width * targetHeight) / height));
  return { width: targetWidth, height: targetHeight };
}

export interface EncodePreviewImageOptions {
  maxEdgePx?: number | undefined;
  jpegQuality?: number | undefined;
  fallbackMimeType?: string | undefined;
  nativeImageApi?: NativeImageApi | null | undefined;
}

/**
 * Downscales an already-captured preview screenshot when its longest edge
 * exceeds `maxEdgePx`. If Electron's `nativeImage` is unavailable, throws, or
 * returns an empty handle, falls back cleanly to the original Puppeteer buffer.
 */
export function encodeBoundedPreviewImage(
  buffer: Buffer,
  opts: EncodePreviewImageOptions = {},
): EncodedVisualImage {
  const maxEdgePx = opts.maxEdgePx ?? DEFAULT_MAX_VISUAL_EDGE_PX;
  const jpegQuality = opts.jpegQuality ?? DEFAULT_PREVIEW_JPEG_QUALITY;
  const fallbackMimeType =
    opts.fallbackMimeType ?? sniffVisualImageMimeType(buffer) ?? 'image/jpeg';
  const originalDims = readImageDimensions(buffer);

  const fallback = (): EncodedVisualImage => ({
    mimeType: fallbackMimeType,
    base64: buffer.toString('base64'),
    bytes: buffer.length,
    ...(originalDims ? { width: originalDims.width, height: originalDims.height } : {}),
  });

  // Skip nativeImage round-trip when already within maxEdgePx and already JPEG.
  if (
    originalDims !== null &&
    Math.max(originalDims.width, originalDims.height) <= maxEdgePx &&
    fallbackMimeType === 'image/jpeg'
  ) {
    return fallback();
  }

  const nativeImageApi =
    opts.nativeImageApi !== undefined ? opts.nativeImageApi : loadElectronNativeImage();
  if (!nativeImageApi) return fallback();

  try {
    const image = nativeImageApi.createFromBuffer(buffer);
    if (image.isEmpty()) return fallback();
    const size = image.getSize();
    if (size.width <= 0 || size.height <= 0) return fallback();

    const scaled = computeScaledDimensions(size.width, size.height, maxEdgePx);
    const resized =
      scaled.width !== size.width || scaled.height !== size.height
        ? image.resize({ width: scaled.width, height: scaled.height, quality: 'better' })
        : image;
    if (resized.isEmpty()) return fallback();

    const encoded = resized.toJPEG(jpegQuality);
    if (encoded.length === 0) return fallback();
    const outDims = readJpegDimensions(encoded) ?? scaled;
    return {
      mimeType: 'image/jpeg',
      base64: encoded.toString('base64'),
      bytes: encoded.length,
      width: outDims.width,
      height: outDims.height,
    };
  } catch {
    return fallback();
  }
}

export interface EncodeWorkspaceImageOptions {
  maxEdgePx?: number | undefined;
  jpegQuality?: number | undefined;
  maxSourceEdgePx?: number | undefined;
  maxSourcePixels?: number | undefined;
  maxEncodedBytes?: number | undefined;
  nativeImageApi?: NativeImageApi | null | undefined;
}

export type ValidatedWorkspaceImageResult =
  | { ok: true; image: EncodedVisualImage }
  | { ok: false; reason: string };

/**
 * Strictly validates and bounds a workspace image for on-demand multimodal
 * `view(path)` (Slice 5.4). Rejects corrupt/unrecognized bytes, excessive
 * pixel dimensions, or oversized output instead of mislabeling raw bytes.
 */
export function encodeValidatedWorkspaceImage(
  buffer: Buffer,
  opts: EncodeWorkspaceImageOptions = {},
): ValidatedWorkspaceImageResult {
  const maxEdgePx = opts.maxEdgePx ?? DEFAULT_MAX_VISUAL_EDGE_PX;
  const jpegQuality = opts.jpegQuality ?? DEFAULT_PREVIEW_JPEG_QUALITY;
  const maxSourceEdgePx = opts.maxSourceEdgePx ?? MAX_WORKSPACE_IMAGE_EDGE_PX;
  const maxSourcePixels = opts.maxSourcePixels ?? MAX_WORKSPACE_IMAGE_PIXELS;
  const maxEncodedBytes = opts.maxEncodedBytes ?? MAX_ENCODED_VISUAL_IMAGE_BYTES;

  const mimeType = sniffVisualImageMimeType(buffer);
  if (mimeType === null) {
    return { ok: false, reason: 'Unrecognized or unsupported image format' };
  }
  const dims = readImageDimensions(buffer);
  if (dims === null) {
    return { ok: false, reason: 'Could not read valid image dimensions' };
  }
  if (
    dims.width > maxSourceEdgePx ||
    dims.height > maxSourceEdgePx ||
    dims.width * dims.height > maxSourcePixels
  ) {
    return {
      ok: false,
      reason: `Image dimensions (${dims.width}x${dims.height}) exceed safe visual inspection limits`,
    };
  }

  const needsResize = Math.max(dims.width, dims.height) > maxEdgePx;
  const needsReencode = needsResize || buffer.length > maxEncodedBytes;

  if (!needsReencode) {
    return {
      ok: true,
      image: {
        mimeType,
        base64: buffer.toString('base64'),
        bytes: buffer.length,
        width: dims.width,
        height: dims.height,
      },
    };
  }

  const nativeImageApi =
    opts.nativeImageApi !== undefined ? opts.nativeImageApi : loadElectronNativeImage();
  if (!nativeImageApi) {
    return {
      ok: false,
      reason: 'Image exceeds inline visual bounds and image resizer is unavailable',
    };
  }

  try {
    const image = nativeImageApi.createFromBuffer(buffer);
    if (image.isEmpty()) {
      return { ok: false, reason: 'Image failed to decode' };
    }
    const size = image.getSize();
    if (size.width <= 0 || size.height <= 0) {
      return { ok: false, reason: 'Decoded image has invalid dimensions' };
    }
    const scaled = computeScaledDimensions(size.width, size.height, maxEdgePx);
    const resized =
      scaled.width !== size.width || scaled.height !== size.height
        ? image.resize({ width: scaled.width, height: scaled.height, quality: 'better' })
        : image;
    if (resized.isEmpty()) {
      return { ok: false, reason: 'Image resize produced an empty image' };
    }

    const encoded = resized.toJPEG(jpegQuality);
    if (encoded.length === 0 || sniffVisualImageMimeType(encoded) !== 'image/jpeg') {
      return { ok: false, reason: 'JPEG re-encoding failed' };
    }
    if (encoded.length > maxEncodedBytes) {
      return {
        ok: false,
        reason: `Encoded image (${encoded.length} bytes) exceeds ${maxEncodedBytes}-byte limit`,
      };
    }
    const outDims = readJpegDimensions(encoded) ?? scaled;
    return {
      ok: true,
      image: {
        mimeType: 'image/jpeg',
        base64: encoded.toString('base64'),
        bytes: encoded.length,
        width: outDims.width,
        height: outDims.height,
      },
    };
  } catch {
    return { ok: false, reason: 'Image decoding or resizing threw an error' };
  }
}
