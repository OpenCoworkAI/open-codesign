/**
 * Zero-dependency MIT-licensed pure-TypeScript GIF89a animated encoder.
 *
 * Designed for opt-in localized `<MotionStage>` embedding in native PPTX export
 * (`embedMotionAsGif: true`) without shipping `ffmpeg` or external binaries.
 *
 * Palette layout (256 colors, 8-bit global color table):
 *   - Indices 0..215: uniform 6×6×6 RGB color cube (levels 0, 51, 102, 153, 204, 255)
 *   - Indices 216..255: 40-step fine neutral grayscale ramp (smooth dark/light UI gradients)
 */

export interface GifRgbaFrame {
  /** RGBA pixel buffer of length `width * height * 4`. */
  rgba: Uint8Array;
  /** Frame delay in centiseconds (1 cs = 10ms, minimum 2 cs). */
  delayCs: number;
}

export interface EncodeAnimatedGifOptions {
  width: number;
  height: number;
  /** When true, emit Netscape 2.0 infinite-loop extension. When false, play once. */
  loop?: boolean | undefined;
}

const CUBE_LEVELS = [0, 51, 102, 153, 204, 255] as const;

function buildGlobalPalette(): Uint8Array {
  const palette = new Uint8Array(256 * 3);
  let idx = 0;
  for (let r = 0; r < 6; r += 1) {
    for (let g = 0; g < 6; g += 1) {
      for (let b = 0; b < 6; b += 1) {
        palette[idx++] = CUBE_LEVELS[r] ?? 0;
        palette[idx++] = CUBE_LEVELS[g] ?? 0;
        palette[idx++] = CUBE_LEVELS[b] ?? 0;
      }
    }
  }
  // 40 fine grayscale steps from 6..249 so dark/light UI chrome avoids color banding.
  for (let i = 0; i < 40; i += 1) {
    const v = Math.round(6 + (i * 243) / 39);
    palette[idx++] = v;
    palette[idx++] = v;
    palette[idx++] = v;
  }
  return palette;
}

const GLOBAL_PALETTE = buildGlobalPalette();

function nearestPaletteIndex(r: number, g: number, b: number): number {
  const ri = Math.round((r * 5) / 255);
  const gi = Math.round((g * 5) / 255);
  const bi = Math.round((b * 5) / 255);
  const cubeIdx = ri * 36 + gi * 6 + bi;
  const cr = CUBE_LEVELS[ri] ?? 0;
  const cg = CUBE_LEVELS[gi] ?? 0;
  const cb = CUBE_LEVELS[bi] ?? 0;
  const cubeDist = (r - cr) * (r - cr) + (g - cg) * (g - cg) + (b - cb) * (b - cb);

  // Check grayscale ramp when pixel is near-neutral.
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  if (maxC - minC <= 24) {
    const luma = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    const giRamp = Math.max(0, Math.min(39, Math.round(((luma - 6) * 39) / 243)));
    const gv = Math.round(6 + (giRamp * 243) / 39);
    const grayDist = (r - gv) * (r - gv) + (g - gv) * (g - gv) + (b - gv) * (b - gv);
    if (grayDist < cubeDist) {
      return 216 + giRamp;
    }
  }
  return cubeIdx;
}

function quantizeRgbaToIndices(rgba: Uint8Array, pixelCount: number): Uint8Array {
  const indices = new Uint8Array(pixelCount);
  for (let i = 0; i < pixelCount; i += 1) {
    const offset = i * 4;
    const r = rgba[offset] ?? 0;
    const g = rgba[offset + 1] ?? 0;
    const b = rgba[offset + 2] ?? 0;
    indices[i] = nearestPaletteIndex(r, g, b);
  }
  return indices;
}

/**
 * Standard GIF LZW compression for 8-bit color indices (`minCodeSize = 8`).
 * Emits clear codes at table overflow (4096) and writes 255-byte sub-blocks.
 */
function encodeLzw(indices: Uint8Array): Uint8Array {
  const minCodeSize = 8;
  const clearCode = 1 << minCodeSize; // 256
  const eoiCode = clearCode + 1; // 257
  const maxTableSize = 4096;

  // Flat hash table: keys are `(prefix << 8) | suffix`, values are 12-bit codes.
  const HASH_SIZE = 8192;
  const HASH_MASK = HASH_SIZE - 1;
  const hashKeys = new Int32Array(HASH_SIZE).fill(-1);
  const hashVals = new Uint16Array(HASH_SIZE);

  const resetTable = (): void => {
    hashKeys.fill(-1);
  };

  let codeSize = minCodeSize + 1; // 9
  let nextCode = eoiCode + 1; // 258
  let bitBuf = 0;
  let bitCount = 0;

  const outBytes: number[] = [minCodeSize];
  const blockBuf = new Uint8Array(255);
  let blockLen = 0;

  const flushBlock = (): void => {
    if (blockLen === 0) return;
    outBytes.push(blockLen);
    for (let i = 0; i < blockLen; i += 1) {
      outBytes.push(blockBuf[i] ?? 0);
    }
    blockLen = 0;
  };

  const writeCode = (code: number): void => {
    bitBuf |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      blockBuf[blockLen++] = bitBuf & 0xff;
      if (blockLen === 255) flushBlock();
      bitBuf >>= 8;
      bitCount -= 8;
    }
  };

  writeCode(clearCode);

  if (indices.length > 0) {
    let prefix = indices[0] ?? 0;
    for (let i = 1; i < indices.length; i += 1) {
      const suffix = indices[i] ?? 0;
      const key = (prefix << 8) | suffix;
      let slot = ((prefix << 5) ^ suffix) & HASH_MASK;
      let found = -1;
      while (hashKeys[slot] !== -1) {
        if (hashKeys[slot] === key) {
          found = hashVals[slot] ?? -1;
          break;
        }
        slot = (slot + 1) & HASH_MASK;
      }

      if (found !== -1) {
        prefix = found;
      } else {
        writeCode(prefix);
        if (nextCode < maxTableSize) {
          hashKeys[slot] = key;
          hashVals[slot] = nextCode;
          nextCode += 1;
          if (nextCode > 1 << codeSize && codeSize < 12) {
            codeSize += 1;
          }
        } else {
          writeCode(clearCode);
          resetTable();
          codeSize = minCodeSize + 1;
          nextCode = eoiCode + 1;
        }
        prefix = suffix;
      }
    }
    writeCode(prefix);
  }

  writeCode(eoiCode);
  if (bitCount > 0) {
    blockBuf[blockLen++] = bitBuf & 0xff;
    if (blockLen === 255) flushBlock();
  }
  flushBlock();
  outBytes.push(0); // Block terminator
  return Uint8Array.from(outBytes);
}

/**
 * Computes per-frame centisecond delays via cumulative rounding so total
 * animated GIF duration stays faithful to `(durationInFrames / fps)`.
 */
export function computeGifDelaysCs(
  frameCount: number,
  durationInFrames: number,
  fps: number,
): number[] {
  const safeCount = Math.max(1, Math.floor(frameCount));
  const safeDurationSec = Math.max(0.1, Math.max(1, durationInFrames) / Math.max(1, fps));
  const totalCs = Math.max(safeCount * 2, Math.round(safeDurationSec * 100));
  const delays: number[] = [];
  let prevBoundary = 0;
  for (let i = 1; i <= safeCount; i += 1) {
    const nextBoundary = Math.round((totalCs * i) / safeCount);
    const delta = Math.max(2, nextBoundary - prevBoundary);
    delays.push(delta);
    prevBoundary = nextBoundary;
  }
  return delays;
}

function writeU16LE(out: number[], value: number): void {
  out.push(value & 0xff, (value >> 8) & 0xff);
}

/**
 * Encodes one or more RGBA frames into a standards-compliant `GIF89a` Buffer.
 */
export function encodeAnimatedGif(
  frames: readonly GifRgbaFrame[],
  opts: EncodeAnimatedGifOptions,
): Buffer {
  const width = Math.floor(opts.width);
  const height = Math.floor(opts.height);
  if (!Number.isInteger(width) || width < 1 || width > 4096) {
    throw new Error(`GIF width must be an integer between 1 and 4096; received ${opts.width}`);
  }
  if (!Number.isInteger(height) || height < 1 || height > 4096) {
    throw new Error(`GIF height must be an integer between 1 and 4096; received ${opts.height}`);
  }
  if (frames.length === 0) {
    throw new Error('encodeAnimatedGif requires at least one frame');
  }

  const pixelCount = width * height;
  const expectedBytes = pixelCount * 4;
  const header: number[] = [
    // GIF89a signature
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61,
  ];
  // Logical Screen Descriptor
  writeU16LE(header, width);
  writeU16LE(header, height);
  // Packed field: Global Color Table Flag (1) | Color Res (7) | Sort (0) | Size of GCT (7 => 256)
  header.push(0xf7, 0x00, 0x00);

  const chunks: Uint8Array[] = [Uint8Array.from(header), GLOBAL_PALETTE];

  // Netscape 2.0 Application Extension (infinite loop) only when loop === true
  if (opts.loop === true && frames.length > 1) {
    chunks.push(
      Uint8Array.from([
        0x21, 0xff, 0x0b,
        // "NETSCAPE2.0"
        0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30, 0x03, 0x01, 0x00, 0x00,
        0x00,
      ]),
    );
  }

  for (const frame of frames) {
    if (frame.rgba.length !== expectedBytes) {
      throw new Error(
        `GIF frame RGBA length mismatch: expected ${expectedBytes} bytes, received ${frame.rgba.length}`,
      );
    }
    const delayCs = Math.max(2, Math.min(65535, Math.round(frame.delayCs)));
    const gce: number[] = [
      0x21, 0xf9, 0x04,
      // Disposal method = 1 (do not dispose), no user input, no transparency
      0x04,
    ];
    writeU16LE(gce, delayCs);
    gce.push(0x00, 0x00);

    const imgDesc: number[] = [0x2c];
    writeU16LE(imgDesc, 0);
    writeU16LE(imgDesc, 0);
    writeU16LE(imgDesc, width);
    writeU16LE(imgDesc, height);
    imgDesc.push(0x00); // No local color table, not interlaced

    const indices = quantizeRgbaToIndices(frame.rgba, pixelCount);
    const lzw = encodeLzw(indices);
    chunks.push(Uint8Array.from(gce), Uint8Array.from(imgDesc), lzw);
  }

  // GIF Trailer
  chunks.push(Uint8Array.from([0x3b]));
  return Buffer.concat(chunks);
}
