import { zlibSync } from 'fflate';
import type { ExportImagePixels } from './export/export-pixels';
import {
  DEFAULT_PNG_COMPRESSION_LEVEL,
  type PngCompressionLevel
} from './types';

export {
  buildColormapExportPixels,
  buildExportImagePixels,
  type BuildColormapExportPixelsArgs,
  type BuildExportImagePixelsArgs,
  type ExportImagePixels
} from './export/export-pixels';

const PNG_SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const PNG_CHUNK_OVERHEAD = 12; // Length, type, and CRC32
const PNG_BYTES_PER_PIXEL = 4;
const PNG_COLOR_TYPE_RGBA = 6;
const PNG_BIT_DEPTH_8 = 8;
const PNG_COMPRESSION_METHOD_DEFLATE = 0;
const PNG_FILTER_METHOD_ADAPTIVE = 0;
const PNG_INTERLACE_NONE = 0;

export interface CreatePngBlobFromPixelsOptions {
  compressionLevel?: PngCompressionLevel;
}

export function renderPixelsToCanvas(canvas: HTMLCanvasElement, pixels: ExportImagePixels): void {
  canvas.width = pixels.width;
  canvas.height = pixels.height;

  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Unable to create a 2D canvas context for export.');
  }

  context.putImageData(new ImageData(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height), 0, 0);
}

export function createPngDataUrlFromPixels(pixels: ExportImagePixels): string {
  if (typeof document === 'undefined') {
    throw new Error('Image export previews are only available in a browser environment.');
  }

  const canvas = document.createElement('canvas');
  renderPixelsToCanvas(canvas, pixels);
  return canvas.toDataURL('image/png');
}

export async function createPngBlobFromPixels(
  pixels: ExportImagePixels,
  options: CreatePngBlobFromPixelsOptions = {}
): Promise<Blob> {
  const pngBytes = createPngBytesFromPixels(pixels, options);
  return new Blob([pngBytes], { type: 'image/png' });
}

export function createPngBytesFromPixels(
  pixels: ExportImagePixels,
  options: CreatePngBlobFromPixelsOptions = {}
): Uint8Array<ArrayBuffer> {
  assertValidPngPixels(pixels);

  const compressionLevel = options.compressionLevel ?? DEFAULT_PNG_COMPRESSION_LEVEL;
  const imageData = createFilteredPngScanlines(pixels);
  const compressedImageData = zlibSync(imageData, { level: compressionLevel });
  const chunks = [
    ['IHDR', createPngIhdrData(pixels.width, pixels.height)],
    ['IDAT', compressedImageData],
    ['IEND', new Uint8Array()]
  ] as const;
  const totalByteLength = chunks.reduce(
    (total, [, data]) => total + PNG_CHUNK_OVERHEAD + data.byteLength,
    PNG_SIGNATURE.byteLength
  );
  const pngBytes = new Uint8Array(totalByteLength);
  const view = new DataView(pngBytes.buffer);
  pngBytes.set(PNG_SIGNATURE);

  // Write directly into the final buffer to avoid a second copy of IDAT.
  let offset = PNG_SIGNATURE.byteLength;
  for (const [type, data] of chunks) {
    view.setUint32(offset, data.byteLength);
    for (let i = 0; i < 4; i += 1) {
      pngBytes[offset + 4 + i] = type.charCodeAt(i);
    }
    pngBytes.set(data, offset + 8);
    view.setUint32(offset + 8 + data.byteLength, computeCrc32(pngBytes, offset + 4, 4 + data.byteLength));
    offset += PNG_CHUNK_OVERHEAD + data.byteLength;
  }

  return pngBytes;
}

export function parsePngCompressionLevel(value: string): PngCompressionLevel | null {
  const trimmed = value.trim();
  if (!/^[0-9]$/.test(trimmed)) {
    return null;
  }

  return Number(trimmed) as PngCompressionLevel;
}

function assertValidPngPixels(pixels: ExportImagePixels): void {
  if (!Number.isInteger(pixels.width) || pixels.width <= 0) {
    throw new Error('PNG export width must be a positive integer.');
  }

  if (!Number.isInteger(pixels.height) || pixels.height <= 0) {
    throw new Error('PNG export height must be a positive integer.');
  }

  const expectedLength = pixels.width * pixels.height * PNG_BYTES_PER_PIXEL;
  if (pixels.data.length !== expectedLength) {
    throw new Error('PNG export pixel data does not match the image dimensions.');
  }
}

function createPngIhdrData(width: number, height: number): Uint8Array {
  const data = new Uint8Array(13);
  const view = new DataView(data.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  data[8] = PNG_BIT_DEPTH_8;
  data[9] = PNG_COLOR_TYPE_RGBA;
  data[10] = PNG_COMPRESSION_METHOD_DEFLATE;
  data[11] = PNG_FILTER_METHOD_ADAPTIVE;
  data[12] = PNG_INTERLACE_NONE;
  return data;
}

function createFilteredPngScanlines(pixels: ExportImagePixels): Uint8Array {
  const rowByteLength = pixels.width * PNG_BYTES_PER_PIXEL;
  const output = new Uint8Array(pixels.height * (rowByteLength + 1));
  // Signed views wrap each difference to a byte for PNG's absolute-error score.
  // Copying the chosen row to Uint8Array preserves those same bits.
  const sub = new Int8Array(rowByteLength);
  const up = new Int8Array(rowByteLength);
  const average = new Int8Array(rowByteLength);
  const paeth = new Int8Array(rowByteLength);
  const data = pixels.data;
  const signedData = new Int8Array(data.buffer, data.byteOffset, data.byteLength);

  for (let y = 0; y < pixels.height; y += 1) {
    const rowStart = y * rowByteLength;
    let noneScore = 0;
    let subScore = 0;
    let upScore = 0;
    let averageScore = 0;
    let paethScore = 0;

    for (let x = 0; x < rowByteLength; x += 1) {
      const index = rowStart + x;
      const raw = data[index];
      const left = x >= PNG_BYTES_PER_PIXEL ? data[index - PNG_BYTES_PER_PIXEL] : 0;
      const above = y > 0 ? data[index - rowByteLength] : 0;
      const aboveLeft = y > 0 && x >= PNG_BYTES_PER_PIXEL ? data[index - rowByteLength - PNG_BYTES_PER_PIXEL] : 0;
      sub[x] = raw - left;
      up[x] = raw - above;
      average[x] = raw - Math.floor((left + above) / 2);
      paeth[x] = raw - paethPredictor(left, above, aboveLeft);

      noneScore += Math.abs(signedData[index]);
      subScore += Math.abs(sub[x]);
      upScore += Math.abs(up[x]);
      averageScore += Math.abs(average[x]);
      paethScore += Math.abs(paeth[x]);
    }

    const scores = [noneScore, subScore, upScore, averageScore, paethScore];
    const bestFilterType = scores.indexOf(Math.min(...scores));
    const candidates = [data.subarray(rowStart, rowStart + rowByteLength), sub, up, average, paeth];
    const outputRowStart = y * (rowByteLength + 1);
    output[outputRowStart] = bestFilterType;
    output.set(candidates[bestFilterType], outputRowStart + 1);
  }

  return output;
}

function paethPredictor(left: number, up: number, upLeft: number): number {
  const estimate = left + up - upLeft;
  const leftDistance = Math.abs(estimate - left);
  const upDistance = Math.abs(estimate - up);
  const upLeftDistance = Math.abs(estimate - upLeft);

  if (leftDistance <= upDistance && leftDistance <= upLeftDistance) {
    return left;
  }

  if (upDistance <= upLeftDistance) {
    return up;
  }

  return upLeft;
}

const CRC32_TABLE = createCrc32Table();

function createCrc32Table(): Uint32Array {
  const table = new Uint32Array(256);
  for (let index = 0; index < table.length; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }

  return table;
}

function computeCrc32(bytes: Uint8Array, offset = 0, length = bytes.byteLength): number {
  let crc = 0xffffffff;
  for (let index = offset; index < offset + length; index += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
  }

  return (crc ^ 0xffffffff) >>> 0;
}
