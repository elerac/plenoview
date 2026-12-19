import { zipSync, type Zippable } from 'fflate';
import { createPngBytesFromPixels } from '../export-image';
import type { PngCompressionLevel } from '../types';
import type { ExportImagePixels } from './export-pixels';

export type ExportTask =
  | { type: 'encodePng'; pixels: ExportImagePixels; compressionLevel?: PngCompressionLevel }
  | { type: 'zipFiles'; files: Record<string, Uint8Array>; pngCompressionLevel?: PngCompressionLevel };

export type ExportWorkerRequest = ExportTask & { id: number };
export type ExportWorkerResponse =
  | { id: number; ok: true; bytes: Uint8Array }
  | { id: number; ok: false; error: string };

// Deflating a large, already compressed PNG needs another full-sized buffer.
// Small images (including flat renders) can still compress well a second time.
const PNG_STORE_THRESHOLD = 64 * 1024;

export function runExportTask(task: ExportTask): Uint8Array {
  if (task.type === 'encodePng') {
    return createPngBytesFromPixels(task.pixels, { compressionLevel: task.compressionLevel });
  }

  const entries: Zippable = {};
  for (const [name, bytes] of Object.entries(task.files)) {
    const compressedPng = task.pngCompressionLevel !== 0 && bytes.length >= PNG_STORE_THRESHOLD && /[.]png$/iu.test(name);
    entries[name] = compressedPng ? [bytes, { level: 0 }] : bytes;
  }
  return zipSync(entries);
}
