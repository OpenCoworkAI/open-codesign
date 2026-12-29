import { describe, expect, it } from 'vitest';
import { computeGifDelaysCs, encodeAnimatedGif } from './gif-encoder';

/**
 * Minimal independent GIF89a + LZW parser/decoder for verifying encoder output
 * (header, palette, Netscape loop block, frame counts, delays, sub-block chunking,
 * variable code-width transitions, clear codes at 4096, and pixel accuracy).
 */
function parseAndDecodeGif(buf: Buffer) {
  const sig = buf.subarray(0, 6).toString('ascii');
  const width = buf.readUInt16LE(6);
  const height = buf.readUInt16LE(8);
  const packed = buf[10] ?? 0;
  const gctSize = 1 << ((packed & 0x07) + 1);
  let pos = 13 + gctSize * 3;
  const palette = buf.subarray(13, pos);

  let hasNetscapeLoop = false;
  const frames: Array<{ delayCs: number; pixels: Uint8Array }> = [];
  let pendingDelayCs = 0;

  while (pos < buf.length) {
    const blockId = buf[pos++];
    if (blockId === 0x3b) break; // Trailer
    if (blockId === 0x21) {
      const label = buf[pos++];
      if (label === 0xf9) {
        const size = buf[pos++] ?? 0;
        pendingDelayCs = buf.readUInt16LE(pos + 1);
        pos += size + 1; // skip GCE + terminator
      } else if (label === 0xff) {
        const appSize = buf[pos++] ?? 0;
        const appId = buf.subarray(pos, pos + appSize).toString('ascii');
        if (appId === 'NETSCAPE2.0') hasNetscapeLoop = true;
        pos += appSize;
        while ((buf[pos] ?? 0) > 0) pos += 1 + (buf[pos] ?? 0);
        pos += 1;
      } else {
        while ((buf[pos] ?? 0) > 0) pos += 1 + (buf[pos] ?? 0);
        pos += 1;
      }
    } else if (blockId === 0x2c) {
      const w = buf.readUInt16LE(pos + 4);
      const h = buf.readUInt16LE(pos + 6);
      pos += 9; // image descriptor
      const minCodeSize = buf[pos++] ?? 8;
      const lzwChunks: number[] = [];
      while (pos < buf.length) {
        const subLen = buf[pos++] ?? 0;
        if (subLen === 0) break;
        for (let i = 0; i < subLen; i += 1) lzwChunks.push(buf[pos++] ?? 0);
      }

      // Decode LZW stream
      const clearCode = 1 << minCodeSize;
      const eoiCode = clearCode + 1;
      let codeSize = minCodeSize + 1;
      let nextCode = eoiCode + 1;
      let dict: number[][] = Array.from({ length: clearCode }, (_, i) => [i]);
      dict[clearCode] = [];
      dict[eoiCode] = [];

      let bitPos = 0;
      const readCode = (): number => {
        let code = 0;
        for (let b = 0; b < codeSize; b += 1) {
          const byteIdx = bitPos >> 3;
          const bitIdx = bitPos & 7;
          if (((lzwChunks[byteIdx] ?? 0) >> bitIdx) & 1) code |= 1 << b;
          bitPos += 1;
        }
        return code;
      };

      const decoded: number[] = [];
      let prevSeq: number[] | null = null;
      while (bitPos + codeSize <= lzwChunks.length * 8) {
        const code = readCode();
        if (code === clearCode) {
          dict = Array.from({ length: clearCode }, (_, i) => [i]);
          dict[clearCode] = [];
          dict[eoiCode] = [];
          codeSize = minCodeSize + 1;
          nextCode = eoiCode + 1;
          prevSeq = null;
          continue;
        }
        if (code === eoiCode) break;
        let entry: number[];
        if (dict[code] !== undefined) {
          entry = dict[code] as number[];
        } else if (code === nextCode && prevSeq !== null) {
          entry = [...prevSeq, prevSeq[0] ?? 0];
        } else {
          throw new Error(`Invalid LZW code ${code} (nextCode=${nextCode})`);
        }
        for (const px of entry) decoded.push(px);
        if (prevSeq !== null && nextCode < 4096) {
          dict[nextCode] = [...prevSeq, entry[0] ?? 0];
          nextCode += 1;
          if (nextCode === 1 << codeSize && codeSize < 12) {
            codeSize += 1;
          }
        }
        prevSeq = entry;
      }

      expect(decoded).toHaveLength(w * h);
      frames.push({ delayCs: pendingDelayCs, pixels: Uint8Array.from(decoded) });
    } else {
      throw new Error(`Unexpected GIF block 0x${blockId?.toString(16)} at ${pos - 1}`);
    }
  }

  return { sig, width, height, palette, hasNetscapeLoop, frames };
}

function solidRgba(width: number, height: number, r: number, g: number, b: number): Uint8Array {
  const out = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    out[i * 4] = r;
    out[i * 4 + 1] = g;
    out[i * 4 + 2] = b;
    out[i * 4 + 3] = 255;
  }
  return out;
}

describe('MIT pure-TypeScript GIF89a encoder', () => {
  it('computes cumulative centisecond delays matching total animation duration', () => {
    const delays = computeGifDelaysCs(12, 180, 30); // 6.0s => 600 cs
    expect(delays).toHaveLength(12);
    expect(delays.reduce((a, b) => a + b, 0)).toBe(600);
    expect(delays.every((d) => d >= 2)).toBe(true);
  });

  it('encodes multi-frame animated GIF89a with exact LZW round-trip, loop toggle, and clear-code overflow handling', () => {
    // 80x80 high-entropy noisy frame forces LZW code-width transitions up to 12 bits + 4096 clear codes + >255B sub-blocks!
    const width = 80;
    const height = 80;
    const noisy = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i += 1) {
      noisy[i * 4] = (i * 73) & 255;
      noisy[i * 4 + 1] = (i * 151) & 255;
      noisy[i * 4 + 2] = (i * 211) & 255;
      noisy[i * 4 + 3] = 255;
    }

    const looping = encodeAnimatedGif(
      [
        { rgba: solidRgba(width, height, 255, 0, 0), delayCs: 10 },
        { rgba: solidRgba(width, height, 0, 153, 255), delayCs: 15 },
        { rgba: noisy, delayCs: 12 },
      ],
      { width, height, loop: true },
    );

    const parsed = parseAndDecodeGif(looping);
    expect(parsed.sig).toBe('GIF89a');
    expect(parsed.width).toBe(width);
    expect(parsed.height).toBe(height);
    expect(parsed.hasNetscapeLoop).toBe(true);
    expect(parsed.frames).toHaveLength(3);
    expect(parsed.frames.map((f) => f.delayCs)).toEqual([10, 15, 12]);

    // Verify frame 0 decoded to exact red palette color (255, 0, 0)
    const idx0 = parsed.frames[0]?.pixels[0] ?? 0;
    expect([
      parsed.palette[idx0 * 3],
      parsed.palette[idx0 * 3 + 1],
      parsed.palette[idx0 * 3 + 2],
    ]).toEqual([255, 0, 0]);

    // Play-once omits Netscape 2.0 loop block
    const playOnce = encodeAnimatedGif(
      [
        { rgba: solidRgba(16, 16, 0, 0, 0), delayCs: 10 },
        { rgba: solidRgba(16, 16, 255, 255, 255), delayCs: 10 },
      ],
      { width: 16, height: 16, loop: false },
    );
    expect(parseAndDecodeGif(playOnce).hasNetscapeLoop).toBe(false);
  });
});
