import { deflateSync, inflateSync } from "node:zlib";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Precompute IEEE 802.3 CRC-32 lookup table.
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

/**
 * @param {Buffer} buf
 * @returns {number}
 */
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * @param {number} a
 * @param {number} b
 * @param {number} c
 * @returns {number}
 */
function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Decode an 8-bit PNG buffer (grayscale, RGB, palette, GA, RGBA) into RGBA pixels.
 *
 * @param {Buffer} buffer
 * @returns {{ width: number; height: number; rgba: Uint8Array }}
 */
export function decodePng(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 33 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error("Invalid PNG signature");
  }

  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  /** @type {Buffer[]} */
  const idatChunks = [];
  /** @type {Buffer | null} */
  let palette = null;
  /** @type {Buffer | null} */
  let transparency = null;

  let offset = 8;
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString("ascii");
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buffer.length) {
      throw new Error(`Truncated PNG chunk ${type}`);
    }
    const chunkData = buffer.subarray(dataStart, dataEnd);
    if (type === "IHDR") {
      width = chunkData.readUInt32BE(0);
      height = chunkData.readUInt32BE(4);
      bitDepth = chunkData[8];
      colorType = chunkData[9];
      const interlace = chunkData[12];
      if (bitDepth !== 8) {
        throw new Error(`Unsupported PNG bit depth ${bitDepth}; expected 8`);
      }
      if (interlace !== 0) {
        throw new Error("Interlaced PNG images are not supported");
      }
    } else if (type === "PLTE") {
      palette = chunkData;
    } else if (type === "tRNS") {
      transparency = chunkData;
    } else if (type === "IDAT") {
      idatChunks.push(chunkData);
    } else if (type === "IEND") {
      break;
    }
    offset = dataEnd + 4;
  }

  if (width <= 0 || height <= 0 || idatChunks.length === 0) {
    throw new Error("PNG missing IHDR or IDAT payload");
  }

  const channelsByColorType = /** @type {Record<number, number>} */ ({
    0: 1, // Grayscale
    2: 3, // RGB
    3: 1, // Indexed palette
    4: 2, // Grayscale + Alpha
    6: 4, // RGBA
  });
  const bpp = channelsByColorType[colorType];
  if (!bpp) {
    throw new Error(`Unsupported PNG color type ${colorType}`);
  }

  const raw = inflateSync(Buffer.concat(idatChunks));
  const stride = width * bpp;
  const expectedRawSize = height * (stride + 1);
  if (raw.length < expectedRawSize) {
    throw new Error(`Decompressed PNG payload too small (${raw.length} < ${expectedRawSize})`);
  }

  const scanlines = new Uint8Array(height * stride);
  for (let y = 0; y < height; y += 1) {
    const filterType = raw[y * (stride + 1)];
    const srcRow = y * (stride + 1) + 1;
    const dstRow = y * stride;
    const prevRow = (y - 1) * stride;

    for (let x = 0; x < stride; x += 1) {
      const filt = raw[srcRow + x];
      const left = x >= bpp ? scanlines[dstRow + x - bpp] : 0;
      const up = y > 0 ? scanlines[prevRow + x] : 0;
      const upLeft = x >= bpp && y > 0 ? scanlines[prevRow + x - bpp] : 0;

      let recon;
      if (filterType === 0) {
        recon = filt;
      } else if (filterType === 1) {
        recon = (filt + left) & 0xff;
      } else if (filterType === 2) {
        recon = (filt + up) & 0xff;
      } else if (filterType === 3) {
        recon = (filt + ((left + up) >> 1)) & 0xff;
      } else if (filterType === 4) {
        recon = (filt + paethPredictor(left, up, upLeft)) & 0xff;
      } else {
        throw new Error(`Unsupported PNG scanline filter type ${filterType}`);
      }
      scanlines[dstRow + x] = recon;
    }
  }

  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const dst = i * 4;
    if (colorType === 6) {
      const src = i * 4;
      rgba[dst] = scanlines[src];
      rgba[dst + 1] = scanlines[src + 1];
      rgba[dst + 2] = scanlines[src + 2];
      rgba[dst + 3] = scanlines[src + 3];
    } else if (colorType === 2) {
      const src = i * 3;
      rgba[dst] = scanlines[src];
      rgba[dst + 1] = scanlines[src + 1];
      rgba[dst + 2] = scanlines[src + 2];
      rgba[dst + 3] = 255;
    } else if (colorType === 0) {
      const g = scanlines[i];
      rgba[dst] = g;
      rgba[dst + 1] = g;
      rgba[dst + 2] = g;
      rgba[dst + 3] = 255;
    } else if (colorType === 4) {
      const src = i * 2;
      const g = scanlines[src];
      rgba[dst] = g;
      rgba[dst + 1] = g;
      rgba[dst + 2] = g;
      rgba[dst + 3] = scanlines[src + 1];
    } else if (colorType === 3) {
      if (!palette) {
        throw new Error("Indexed PNG missing PLTE chunk");
      }
      const idx = scanlines[i];
      rgba[dst] = palette[idx * 3] ?? 0;
      rgba[dst + 1] = palette[idx * 3 + 1] ?? 0;
      rgba[dst + 2] = palette[idx * 3 + 2] ?? 0;
      rgba[dst + 3] = transparency && idx < transparency.length ? transparency[idx] : 255;
    }
  }

  return { width, height, rgba };
}

/**
 * @param {string} type
 * @param {Buffer} data
 * @returns {Buffer}
 */
function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/**
 * Encode an RGBA image into a deterministic PNG buffer.
 *
 * @param {{ width: number; height: number; rgba: Uint8Array }} image
 * @returns {Buffer}
 */
export function encodePng(image) {
  const { width, height, rgba } = image;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // deflate
  ihdr[11] = 0; // adaptive filtering
  ihdr[12] = 0; // no interlace

  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y += 1) {
    const dst = y * (stride + 1);
    raw[dst] = 0; // None filter for fast deterministic encoding
    const srcStart = y * stride;
    raw.set(rgba.subarray(srcStart, srcStart + stride), dst + 1);
  }

  const compressed = deflateSync(raw, { level: 6 });
  return Buffer.concat([
    PNG_SIGNATURE,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", compressed),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
}

/**
 * Compare two PNG images pixel-by-pixel and produce an actionable visual diff PNG
 * highlighting changed pixels in magenta over a dimmed baseline.
 *
 * @param {Buffer} expectedBuffer
 * @param {Buffer} actualBuffer
 * @param {{ maxChannelDelta?: number; maxPixelDiffRatio?: number }} [options]
 * @returns {{
 *   match: boolean;
 *   width: number;
 *   height: number;
 *   dimensionMismatch: boolean;
 *   totalPixels: number;
 *   diffPixels: number;
 *   diffRatio: number;
 *   maxObservedDelta: number;
 *   boundingBox: { x: number; y: number; width: number; height: number } | null;
 *   diffPngBuffer: Buffer | null;
 * }}
 */
export function diffPng(expectedBuffer, actualBuffer, options = {}) {
  const maxChannelDelta = options.maxChannelDelta ?? 0;
  const maxPixelDiffRatio = options.maxPixelDiffRatio ?? 0;

  // Fast byte-exact short-circuit when PNG buffers are identical.
  if (expectedBuffer.equals(actualBuffer)) {
    const decoded = decodePng(expectedBuffer);
    return {
      match: true,
      width: decoded.width,
      height: decoded.height,
      dimensionMismatch: false,
      totalPixels: decoded.width * decoded.height,
      diffPixels: 0,
      diffRatio: 0,
      maxObservedDelta: 0,
      boundingBox: null,
      diffPngBuffer: null,
    };
  }

  const expected = decodePng(expectedBuffer);
  const actual = decodePng(actualBuffer);
  const dimensionMismatch = expected.width !== actual.width || expected.height !== actual.height;
  const width = Math.max(expected.width, actual.width);
  const height = Math.max(expected.height, actual.height);
  const totalPixels = width * height;
  const diffRgba = new Uint8Array(totalPixels * 4);

  let diffPixels = 0;
  let maxObservedDelta = 0;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dst = (y * width + x) * 4;
      const inExpected = x < expected.width && y < expected.height;
      const inActual = x < actual.width && y < actual.height;

      if (!inExpected || !inActual) {
        diffPixels += 1;
        maxObservedDelta = 255;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        diffRgba[dst] = 255;
        diffRgba[dst + 1] = 40;
        diffRgba[dst + 2] = 140;
        diffRgba[dst + 3] = 255;
        continue;
      }

      const ei = (y * expected.width + x) * 4;
      const ai = (y * actual.width + x) * 4;
      const dr = Math.abs(expected.rgba[ei] - actual.rgba[ai]);
      const dg = Math.abs(expected.rgba[ei + 1] - actual.rgba[ai + 1]);
      const db = Math.abs(expected.rgba[ei + 2] - actual.rgba[ai + 2]);
      const da = Math.abs(expected.rgba[ei + 3] - actual.rgba[ai + 3]);
      const delta = Math.max(dr, dg, db, da);
      if (delta > maxObservedDelta) maxObservedDelta = delta;

      if (delta > maxChannelDelta) {
        diffPixels += 1;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        diffRgba[dst] = 255;
        diffRgba[dst + 1] = 0;
        diffRgba[dst + 2] = 136;
        diffRgba[dst + 3] = 255;
      } else {
        const gray = Math.round(
          (expected.rgba[ei] * 0.299 + expected.rgba[ei + 1] * 0.587 + expected.rgba[ei + 2] * 0.114) * 0.35 + 160,
        );
        diffRgba[dst] = gray;
        diffRgba[dst + 1] = gray;
        diffRgba[dst + 2] = gray;
        diffRgba[dst + 3] = 255;
      }
    }
  }

  const diffRatio = totalPixels > 0 ? diffPixels / totalPixels : 0;
  const match = !dimensionMismatch && diffRatio <= maxPixelDiffRatio;

  return {
    match,
    width,
    height,
    dimensionMismatch,
    totalPixels,
    diffPixels,
    diffRatio,
    maxObservedDelta,
    boundingBox:
      maxX >= minX && maxY >= minY ? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 } : null,
    diffPngBuffer: match ? null : encodePng({ width, height, rgba: diffRgba }),
  };
}
