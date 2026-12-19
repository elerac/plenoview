import type { ExportImagePixels } from './export-pixels';
import type { PngCompressionLevel } from '../types';

export type { ExportImagePixels } from './export-pixels';

export function renderPixelsToCanvas(canvas: HTMLCanvasElement, pixels: ExportImagePixels): void {
  canvas.width = pixels.width;
  canvas.height = pixels.height;

  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Unable to create a 2D canvas context for export.');
  }

  const { data, width, height } = pixels;
  // putImageData reads synchronously. Only shared buffers need a private copy.
  const rgba = data.buffer instanceof ArrayBuffer
    ? new Uint8ClampedArray(data.buffer, data.byteOffset, data.length)
    : new Uint8ClampedArray(data);
  context.putImageData(new ImageData(rgba, width, height), 0, 0);
}

export function createPngDataUrlFromPixels(pixels: ExportImagePixels): string {
  if (typeof document === 'undefined') {
    throw new Error('Image export previews are only available in a browser environment.');
  }

  const canvas = document.createElement('canvas');
  renderPixelsToCanvas(canvas, pixels);
  return canvas.toDataURL('image/png');
}

export function parsePngCompressionLevel(value: string): PngCompressionLevel | null {
  const trimmed = value.trim();
  if (!/^[0-9]$/.test(trimmed)) {
    return null;
  }

  return Number(trimmed) as PngCompressionLevel;
}
