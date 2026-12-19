import { createAbortError, isAbortError, throwIfAborted } from '../lifecycle';
import ExportWorker from './export-worker.ts?worker&inline';
import type { ExportImagePixels } from './export-pixels';
import type { PngCompressionLevel } from '../types';
import { runExportTask, type ExportTask, type ExportWorkerRequest, type ExportWorkerResponse } from './export-task';

interface ExportWorkerJob {
  request: ExportWorkerRequest;
  transferables: Transferable[];
  signal?: AbortSignal;
  abortListener?: () => void;
  resolve: (bytes: Uint8Array) => void;
  reject: (error: Error) => void;
}

interface ExportWorkerSlot {
  worker: Worker;
  active: ExportWorkerJob | null;
  onMessage: (event: MessageEvent<ExportWorkerResponse>) => void;
  onError: (event: ErrorEvent) => void;
  onMessageError: () => void;
}

export interface EncodePngOffMainThreadOptions {
  compressionLevel?: PngCompressionLevel;
  signal?: AbortSignal;
}

export interface ZipFilesOffMainThreadOptions {
  signal?: AbortSignal;
}

let nextRequestId = 1;
let workerSlot: ExportWorkerSlot | null = null;
let exportWorkerUnavailable = false;
const queuedJobs: ExportWorkerJob[] = [];

export function encodePngOffMainThread(
  pixels: ExportImagePixels,
  options: EncodePngOffMainThreadOptions = {}
): Promise<Uint8Array> {
  return submitExportTask({ type: 'encodePng', pixels, compressionLevel: options.compressionLevel }, options.signal);
}

export function zipFilesOffMainThread(
  files: Record<string, Uint8Array>,
  options: ZipFilesOffMainThreadOptions = {}
): Promise<Uint8Array> {
  return submitExportTask({ type: 'zipFiles', files }, options.signal);
}

export function disposeExportWorker(error: Error = createAbortError('Export worker was terminated.')): void {
  for (const job of queuedJobs.splice(0)) {
    rejectExportWorkerJob(job, error);
  }

  if (workerSlot) {
    if (workerSlot.active) {
      const job = workerSlot.active;
      workerSlot.active = null;
      rejectExportWorkerJob(job, error);
    }
    terminateExportWorkerSlot(workerSlot);
  }

  exportWorkerUnavailable = false;
}

async function submitExportTask(task: ExportTask, signal?: AbortSignal): Promise<Uint8Array> {
  const operation = task.type === 'encodePng' ? 'PNG encoding' : 'ZIP packaging';
  throwIfSignalAborted(signal, `${operation} was aborted.`);
  if (!getExportWorkerSlot()) {
    return runExportTaskOnMainThread(task, signal);
  }

  const { request, transferables } = prepareTransferableRequest(task);
  throwIfSignalAborted(signal, `${operation} was aborted.`);
  return new Promise<Uint8Array>((resolve, reject) => {
    const job: ExportWorkerJob = { request, transferables, signal, resolve, reject };
    attachAbortListener(job);
    queuedJobs.push(job);
    pumpExportWorkerQueue();
  });
}

function getExportWorkerSlot(): ExportWorkerSlot | null {
  if (typeof Worker === 'undefined' || exportWorkerUnavailable) {
    return null;
  }
  if (!workerSlot) {
    try {
      workerSlot = createExportWorkerSlot();
    } catch {
      exportWorkerUnavailable = true;
    }
  }
  return workerSlot;
}

function createExportWorkerSlot(): ExportWorkerSlot {
  const worker = new ExportWorker();
  const slot: ExportWorkerSlot = {
    worker,
    active: null,
    onMessage: (event) => {
      handleWorkerMessage(slot, event.data);
    },
    onError: (event) => {
      handleWorkerFailure(slot, new Error(event.message || 'Export worker failed.'));
    },
    onMessageError: () => {
      handleWorkerFailure(slot, new Error('Export worker returned an unreadable response.'));
    }
  };

  worker.addEventListener('message', slot.onMessage);
  worker.addEventListener('error', slot.onError);
  worker.addEventListener('messageerror', slot.onMessageError);
  return slot;
}

function pumpExportWorkerQueue(): void {
  if (queuedJobs.length === 0) {
    return;
  }

  const slot = getExportWorkerSlot();
  if (!slot) {
    drainQueuedJobsOnMainThread();
    return;
  }

  if (slot.active) {
    return;
  }

  const job = queuedJobs.shift();
  if (!job) {
    return;
  }

  if (job.signal?.aborted) {
    rejectExportWorkerJob(job, getAbortReason(job.signal, 'Export worker task was aborted.'));
    pumpExportWorkerQueue();
    return;
  }

  slot.active = job;
  try {
    slot.worker.postMessage(job.request, job.transferables);
  } catch (error) {
    slot.active = null;
    rejectExportWorkerJob(job, error instanceof Error ? error : new Error('Failed to start export worker task.'));
    pumpExportWorkerQueue();
  }
}

function handleWorkerMessage(slot: ExportWorkerSlot, response: ExportWorkerResponse): void {
  const job = slot.active;
  if (!job || job.request.id !== response.id) {
    return;
  }

  slot.active = null;
  cleanupExportWorkerJob(job);
  if (response.ok) {
    job.resolve(response.bytes);
  } else {
    job.reject(new Error(response.error || 'Export worker failed.'));
  }
  pumpExportWorkerQueue();
}

function handleWorkerFailure(slot: ExportWorkerSlot, error: Error): void {
  const job = slot.active;
  if (job) {
    slot.active = null;
    rejectExportWorkerJob(job, error);
  }

  terminateExportWorkerSlot(slot);
  pumpExportWorkerQueue();
}

function terminateExportWorkerSlot(slot: ExportWorkerSlot): void {
  if (workerSlot === slot) {
    workerSlot = null;
  }

  slot.worker.removeEventListener('message', slot.onMessage);
  slot.worker.removeEventListener('error', slot.onError);
  slot.worker.removeEventListener('messageerror', slot.onMessageError);
  slot.worker.terminate();
}

function attachAbortListener(job: ExportWorkerJob): void {
  const signal = job.signal;
  if (!signal) {
    return;
  }

  job.abortListener = () => {
    abortExportWorkerJob(job);
  };
  signal.addEventListener('abort', job.abortListener, { once: true });
}

function abortExportWorkerJob(job: ExportWorkerJob): void {
  const error = getAbortReason(job.signal, 'Export worker task was aborted.');
  if (workerSlot?.active === job) {
    workerSlot.active = null;
    rejectExportWorkerJob(job, error);
    terminateExportWorkerSlot(workerSlot);
    pumpExportWorkerQueue();
    return;
  }

  const queuedIndex = queuedJobs.indexOf(job);
  if (queuedIndex < 0) {
    return;
  }
  queuedJobs.splice(queuedIndex, 1);
  rejectExportWorkerJob(job, error);
}

function rejectExportWorkerJob(job: ExportWorkerJob, error: Error): void {
  cleanupExportWorkerJob(job);
  job.reject(error);
}

function cleanupExportWorkerJob(job: ExportWorkerJob): void {
  if (!job.signal || !job.abortListener) {
    return;
  }

  job.signal.removeEventListener('abort', job.abortListener);
  job.abortListener = undefined;
}

function drainQueuedJobsOnMainThread(): void {
  while (queuedJobs.length > 0) {
    const job = queuedJobs.shift();
    if (!job) {
      return;
    }

    try {
      const bytes = runExportTaskOnMainThread(job.request, job.signal);
      cleanupExportWorkerJob(job);
      job.resolve(bytes);
    } catch (error) {
      rejectExportWorkerJob(job, error instanceof Error ? error : new Error('Export worker task failed.'));
    }
  }
}

function runExportTaskOnMainThread(task: ExportTask, signal?: AbortSignal): Uint8Array {
  const operation = task.type === 'encodePng' ? 'PNG encoding' : 'ZIP packaging';
  try {
    throwIfSignalAborted(signal, `${operation} was aborted.`);
    const bytes = runExportTask(task);
    throwIfSignalAborted(signal, `${operation} was aborted.`);
    return bytes;
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    throw error instanceof Error ? error : new Error(`${operation} failed.`);
  }
}

function prepareTransferableRequest(task: ExportTask): {
  request: ExportWorkerRequest;
  transferables: Transferable[];
} {
  const id = nextRequestId++;
  if (task.type === 'encodePng') {
    const { width, height, data } = task.pixels;
    const pixels = { width, height, data: ownsWholeBuffer(data) ? data : new Uint8ClampedArray(data) };
    return {
      request: { ...task, id, pixels },
      transferables: [pixels.data.buffer]
    };
  }

  // Multiple ZIP entries may reference one buffer. Transfer it once and
  // preserve all views, copying only partial or non-transferable inputs.
  const files: Record<string, Uint8Array> = {};
  const buffers = new Set<ArrayBuffer>();
  for (const [filename, bytes] of Object.entries(task.files)) {
    const prepared = ownsWholeBuffer(bytes) ? bytes : new Uint8Array(bytes);
    files[filename] = prepared;
    buffers.add(prepared.buffer);
  }

  return {
    request: { type: 'zipFiles', id, files },
    transferables: [...buffers]
  };
}

function ownsWholeBuffer<T extends Uint8Array | Uint8ClampedArray>(bytes: T): bytes is T & { buffer: ArrayBuffer } {
  return bytes.buffer instanceof ArrayBuffer && bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength;
}

function getAbortReason(signal: AbortSignal | undefined, fallbackMessage: string): Error {
  return signal?.reason instanceof Error ? signal.reason : createAbortError(fallbackMessage);
}

function throwIfSignalAborted(signal: AbortSignal | undefined, message: string): void {
  if (!signal) {
    return;
  }

  throwIfAborted(signal, message);
}
