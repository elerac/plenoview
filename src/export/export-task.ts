import { zipSync } from 'fflate';
import { createPngBytesFromPixels } from '../export-image';
import type { PngCompressionLevel } from '../types';
import type { ExportImagePixels } from './export-pixels';

export type ExportTask =
  | { type: 'encodePng'; pixels: ExportImagePixels; compressionLevel?: PngCompressionLevel }
  | { type: 'zipFiles'; files: Record<string, Uint8Array> };

export type ExportWorkerRequest = ExportTask & { id: number };
export type ExportWorkerResponse =
  | { id: number; ok: true; bytes: Uint8Array }
  | { id: number; ok: false; error: string };

export function runExportTask(task: ExportTask): Uint8Array {
  return task.type === 'encodePng'
    ? createPngBytesFromPixels(task.pixels, { compressionLevel: task.compressionLevel })
    : zipSync(task.files);
}
