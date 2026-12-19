import type { DecodeWorkerRequest, DecodeWorkerResponse } from './exr-worker';
import {
  resolveExrRuntimeWasmUrl,
  resolveThreadedExrRuntimeModuleUrl,
  resolveThreadedExrRuntimeWasmUrl
} from './exr-runtime-urls';
import threadedWasmModuleAssetUrl from './vendor/tinyexr_wasm_threaded.js?url';
import ExrDecodeWorker from './exr-worker.ts?worker';
import {
  createAbortError,
  isAbortError,
  throwIfAborted
} from './lifecycle';
import {
  createDecodeErrorContext,
  type DecodeAdmissionState,
  createDecodeErrorFromPayload,
  createDecodeErrorPayload,
  type DecodeBytesOptions,
  type DecodeErrorContext,
  type DecodeErrorPayload
} from './exr-decode-context';
import {
  DecodeMemoryReservationManager,
  type DecodeMemoryReservation,
  type DecodeMemoryReservationEstimate,
  type DecodeMemoryReservationReason
} from './memory/memory-manager';
import {
  errorResource,
  isPendingMatch,
  pendingResource,
  successResource,
  type AsyncResource
} from './async-resource';
import {
  getDefaultImageLoadWorkers,
  normalizeImageLoadWorkers
} from './image-load-workers';
import type { DecodedExrImage } from './types';

type DecodeWorkerErrorPayload = Extract<DecodeWorkerResponse, { ok: false }>['error'];

interface DecodeRequest {
  id: number;
  key: string;
  resource: AsyncResource<DecodedExrImage>;
  bytes: Uint8Array;
  filename: string | null;
  context: DecodeErrorContext;
  estimate: DecodeMemoryReservationEstimate;
  reservation: DecodeMemoryReservation | null;
  admissionState: 'ready' | 'waiting' | 'paused' | 'started';
  pauseTimer: ReturnType<typeof setTimeout> | null;
  onDecodeAdmissionState?: (state: DecodeAdmissionState) => void;
  resolve: (image: DecodedExrImage) => void;
  reject: (error: Error) => void;
  signal?: AbortSignal;
  abortListener?: () => void;
}

interface DecodeWorkerSlot {
  id: number;
  worker: Worker;
  active: DecodeRequest | null;
  retireWhenIdle: boolean;
  heapBytes: number;
  idleTimer: ReturnType<typeof setTimeout> | null;
  onMessage: (event: MessageEvent<DecodeWorkerResponse>) => void;
  onError: (event: ErrorEvent) => void;
  onMessageError: () => void;
}

let nextRequestId = 1;
let nextWorkerSlotId = 1;
let maxDecodeWorkers = getDefaultImageLoadWorkers();
let decodeWorkersUnavailable = false;
let mainThreadRuntime: typeof import('./exr') | null = null;
let mainThreadIdleTimer: ReturnType<typeof setTimeout> | null = null;
let activeMainThreadDecodes = 0;
let decodeMemoryReservationManager = new DecodeMemoryReservationManager();
const decodeWorkersSupported = import.meta.env.MODE !== 'vscode';
const queuedDecodes: DecodeRequest[] = [];
const workerSlots: DecodeWorkerSlot[] = [];
const exrWasmUrl = resolveExrRuntimeWasmUrl();
const exrThreadedWasmUrl = resolveThreadedExrRuntimeWasmUrl();
const exrThreadedModuleUrl = resolveThreadedExrRuntimeModuleUrl(
  threadedWasmModuleAssetUrl
);
export const DECODE_MEMORY_PRESSURE_RETRY_DELAY_MS = 5000;
// Keep small runtimes warm. Large ones can still serve consecutive folder loads.
const LARGE_DECODE_HEAP_BYTES = 128 * 1024 * 1024;
export const DECODE_HEAP_IDLE_TIMEOUT_MS = 5000;

export function setDecodeMemoryReservationManager(manager: DecodeMemoryReservationManager): void {
  decodeMemoryReservationManager = manager;
  pumpDecodeQueue();
}

export function retryDecodeMemoryAdmission(): void {
  for (const request of queuedDecodes) {
    if (request.admissionState === 'paused') {
      emitDecodeAdmissionState(request, 'retrying');
      request.admissionState = 'waiting';
      scheduleDecodeMemoryPressurePause(request);
    }
  }
  pumpDecodeQueue();
}

export async function loadExrOffMainThread(
  bytes: Uint8Array,
  options: DecodeBytesOptions = {}
): Promise<DecodedExrImage> {
  const context = createDecodeErrorContext(bytes, options.filename);
  if (options.signal) {
    throwIfAborted(options.signal, 'EXR decode was aborted.');
  }

  if (!decodeWorkersSupported || typeof Worker === 'undefined' || decodeWorkersUnavailable) {
    return await decodeOnMainThread(bytes, options, context);
  }

  try {
    ensureInitialDecodeWorkerSlot();
  } catch {
    decodeWorkersUnavailable = true;
    return await decodeOnMainThread(bytes, options, context);
  }

  const id = nextRequestId++;

  return await new Promise<DecodedExrImage>((resolve, reject) => {
    const request: DecodeRequest = {
      id,
      key: buildDecodeResourceKey(id),
      resource: pendingResource(buildDecodeResourceKey(id), id),
      bytes,
      filename: context.filename,
      context,
      estimate: estimateDecodeMemoryReservation(context, options.reservationReason ?? 'active-open'),
      reservation: null,
      admissionState: 'ready',
      pauseTimer: null,
      onDecodeAdmissionState: options.onDecodeAdmissionState,
      resolve,
      reject,
      signal: options.signal
    };

    attachAbortListener(request);
    queuedDecodes.push(request);
    pumpDecodeQueue();
  });
}

export function setMaxDecodeWorkers(workerCount: number): void {
  const normalized = normalizeImageLoadWorkers(workerCount);
  if (maxDecodeWorkers === normalized) {
    return;
  }

  maxDecodeWorkers = normalized;
  enforceDecodeWorkerLimit();
  pumpDecodeQueue();
}

export function disposeDecodeWorker(error: Error = createAbortError('EXR decode worker was terminated.')): void {
  for (const request of queuedDecodes.splice(0)) {
    rejectDecodeRequest(request, error);
  }

  for (const slot of [...workerSlots]) {
    if (slot.active) {
      const request = slot.active;
      slot.active = null;
      rejectDecodeRequest(request, error);
    }
    terminateDecodeWorkerSlot(slot);
  }

  releaseMainThreadRuntime();
  decodeWorkersUnavailable = false;
}

function clearMainThreadIdleTimer(): void {
  if (mainThreadIdleTimer !== null) {
    clearTimeout(mainThreadIdleTimer);
    mainThreadIdleTimer = null;
  }
}

function releaseMainThreadRuntime(): void {
  clearMainThreadIdleTimer();
  mainThreadRuntime?.releaseSerialExrRuntime();
  mainThreadRuntime = null;
}

async function loadWithMainThreadRuntime(
  runtime: typeof import('./exr'),
  bytes: Uint8Array
): Promise<DecodedExrImage> {
  clearMainThreadIdleTimer();
  mainThreadRuntime = runtime;
  activeMainThreadDecodes += 1;
  try {
    return await runtime.loadExr(bytes);
  } finally {
    activeMainThreadDecodes -= 1;
    if (activeMainThreadDecodes === 0) {
      if (!mainThreadRuntime) {
        // Disposal can occur while the module is still initializing.
        runtime.releaseSerialExrRuntime();
      } else if (runtime.getExrRuntimeHeapBytes() >= LARGE_DECODE_HEAP_BYTES) {
        mainThreadIdleTimer = setTimeout(releaseMainThreadRuntime, DECODE_HEAP_IDLE_TIMEOUT_MS);
      }
    }
  }
}

async function decodeOnMainThread(
  bytes: Uint8Array,
  options: DecodeBytesOptions,
  context: DecodeErrorContext
): Promise<DecodedExrImage> {
  const signal = options.signal;
  const request = createMainThreadDecodeRequest(bytes, options, context);
  try {
    if (signal) {
      throwIfAborted(signal, 'EXR decode was aborted.');
    }
    await reserveMainThreadDecode(request);
    const runtime = await import('./exr');
    if (signal) {
      throwIfAborted(signal, 'EXR decode was aborted.');
    }
    const image = await loadWithMainThreadRuntime(runtime, bytes);
    if (signal) {
      throwIfAborted(signal, 'EXR decode was aborted.');
    }
    return image;
  } catch (error) {
    emitDecodeAdmissionState(
      request,
      'failed',
      error instanceof Error ? error : new Error('Failed to decode EXR.')
    );
    if (isAbortError(error)) {
      throw error;
    }
    throw createDecodeErrorFromPayload(createDecodeErrorPayload(error, context));
  } finally {
    cleanupDecodeRequest(request);
    pumpDecodeQueue();
  }
}

function ensureInitialDecodeWorkerSlot(): void {
  if (workerSlots.length > 0) {
    return;
  }

  workerSlots.push(createDecodeWorkerSlot());
}

function createDecodeWorkerSlot(): DecodeWorkerSlot {
  const worker = new ExrDecodeWorker();
  const slot: DecodeWorkerSlot = {
    id: nextWorkerSlotId++,
    worker,
    active: null,
    retireWhenIdle: false,
    heapBytes: 0,
    idleTimer: null,
    onMessage: (event) => {
      handleWorkerMessage(slot, event.data);
    },
    onError: (event) => {
      handleWorkerFailure(
        slot,
        createDecodeErrorPayload(
          new Error(event.message || 'EXR decode worker failed.'),
          slot.active?.context ?? createEmptyDecodeContext()
        )
      );
    },
    onMessageError: () => {
      handleWorkerFailure(
        slot,
        createDecodeErrorPayload(
          new Error('EXR decode worker returned an unreadable response.'),
          slot.active?.context ?? createEmptyDecodeContext()
        )
      );
    }
  };

  worker.addEventListener('message', slot.onMessage);
  worker.addEventListener('error', slot.onError);
  worker.addEventListener('messageerror', slot.onMessageError);
  return slot;
}

function createMainThreadDecodeRequest(
  bytes: Uint8Array,
  options: DecodeBytesOptions,
  context: DecodeErrorContext
): DecodeRequest {
  const id = nextRequestId++;
  const key = buildDecodeResourceKey(id);
  return {
    id,
    key,
    resource: pendingResource(key, id),
    bytes,
    filename: context.filename,
    context,
    estimate: estimateDecodeMemoryReservation(context, options.reservationReason ?? 'active-open'),
    reservation: null,
    admissionState: 'ready',
    pauseTimer: null,
    onDecodeAdmissionState: options.onDecodeAdmissionState,
    resolve: () => {},
    reject: () => {},
    signal: options.signal
  };
}

function tryReserveDecode(request: DecodeRequest): DecodeMemoryReservation | Error | null {
  const reservation = decodeMemoryReservationManager.reserveDecode(request.estimate);
  if (reservation || decodeMemoryReservationManager.canAdmitDecodeAlone(request.estimate)) {
    return reservation;
  }

  // Waiting for other jobs cannot help. Fail just this file, so later results
  // in an ordered folder load do not accumulate behind it.
  const limitMiB = Math.floor(decodeMemoryReservationManager.getHardGuardBytes() / (1024 * 1024));
  return createDecodeErrorFromPayload({
    message: `Estimated memory for ${request.filename ?? 'this image'} exceeds the ${limitMiB} MiB background decode limit. ` +
      'Open or reload it individually, or increase the display cache budget.',
    context: request.context
  });
}

async function reserveMainThreadDecode(request: DecodeRequest): Promise<void> {
  while (true) {
    const reservation = tryReserveDecode(request);
    if (reservation instanceof Error) {
      throw reservation;
    }
    if (reservation) {
      request.reservation = reservation;
      clearDecodeMemoryPressurePause(request);
      request.admissionState = 'started';
      emitDecodeAdmissionState(request, 'started');
      return;
    }

    markDecodeRequestWaitingForMemory(request);
    await waitForDecodeAdmissionRetryInterval(request.signal);
  }
}

function waitForDecodeAdmissionRetryInterval(signal: AbortSignal | undefined): Promise<void> {
  if (signal) {
    throwIfAborted(signal, 'EXR decode was aborted.');
  }

  let onAbort: (() => void) | null = null;
  return new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(resolve, 100);
    onAbort = (): void => {
      clearTimeout(timeout);
      reject(getAbortReason(signal));
    };

    signal?.addEventListener('abort', onAbort, { once: true });
  }).finally(() => {
    if (onAbort) {
      signal?.removeEventListener('abort', onAbort);
    }
    if (signal) {
      throwIfAborted(signal, 'EXR decode was aborted.');
    }
  });
}

function handleWorkerMessage(slot: DecodeWorkerSlot, response: DecodeWorkerResponse): void {
  const request = slot.active;
  if (!request || request.id !== response.id) {
    return;
  }

  slot.active = null;
  slot.heapBytes = response.heapBytes;
  if (response.ok) {
    request.resource = successResource(request.key, response.image);
    cleanupDecodeRequest(request);
    request.resolve(response.image);
  } else {
    rejectDecodeRequest(
      request,
      createDecodeErrorFromPayload(normalizeWorkerErrorPayload(response.error, request.context))
    );
  }

  releaseDecodeWorkerSlot(slot);
  pumpDecodeQueue();
}

function handleWorkerFailure(slot: DecodeWorkerSlot, payload: DecodeErrorPayload): void {
  const request = slot.active;
  if (request) {
    slot.active = null;
    rejectDecodeRequest(request, createDecodeErrorFromPayload(payload));
  }

  terminateDecodeWorkerSlot(slot);
  pumpDecodeQueue();
}

function clearWorkerIdleTimer(slot: DecodeWorkerSlot): void {
  if (slot.idleTimer !== null) {
    clearTimeout(slot.idleTimer);
    slot.idleTimer = null;
  }
}

function terminateDecodeWorkerSlot(slot: DecodeWorkerSlot): void {
  clearWorkerIdleTimer(slot);
  const index = workerSlots.indexOf(slot);
  if (index >= 0) {
    workerSlots.splice(index, 1);
  }

  slot.worker.removeEventListener('message', slot.onMessage);
  slot.worker.removeEventListener('error', slot.onError);
  slot.worker.removeEventListener('messageerror', slot.onMessageError);
  slot.worker.terminate();
}

function releaseDecodeWorkerSlot(slot: DecodeWorkerSlot): void {
  if (slot.active || !workerSlots.includes(slot)) {
    return;
  }
  if (slot.retireWhenIdle || workerSlots.length > maxDecodeWorkers) {
    terminateDecodeWorkerSlot(slot);
  } else if (slot.heapBytes >= LARGE_DECODE_HEAP_BYTES) {
    slot.idleTimer = setTimeout(() => {
      if (!slot.active) {
        terminateDecodeWorkerSlot(slot);
      }
    }, DECODE_HEAP_IDLE_TIMEOUT_MS);
  }
}

function enforceDecodeWorkerLimit(): void {
  for (const slot of [...workerSlots]) {
    if (workerSlots.length <= maxDecodeWorkers) {
      break;
    }
    if (!slot.active) {
      terminateDecodeWorkerSlot(slot);
    }
  }

  let excessActiveWorkers = Math.max(0, workerSlots.length - maxDecodeWorkers);
  for (let index = workerSlots.length - 1; index >= 0 && excessActiveWorkers > 0; index -= 1) {
    const slot = workerSlots[index];
    if (!slot || !slot.active) {
      continue;
    }

    slot.retireWhenIdle = true;
    excessActiveWorkers -= 1;
  }
}

function pumpDecodeQueue(): void {
  if (queuedDecodes.length === 0) {
    return;
  }

  while (queuedDecodes.length > 0 && getActiveDecodeCount() < maxDecodeWorkers) {
    markMemoryBlockedDecodeRequests();
    const reservation = reserveNextAdmissibleDecode();
    if (!reservation) {
      return;
    }
    const { request, reservation: decodeReservation } = reservation;

    if (request.signal?.aborted) {
      rejectDecodeRequest(request, getAbortReason(request.signal));
      continue;
    }

    const slot = takeDecodeWorkerSlot();
    if (!slot) {
      decodeMemoryReservationManager.releaseReservation(decodeReservation.id);
      request.reservation = null;
      queuedDecodes.unshift(request);
      return;
    }

    startDecodeRequest(slot, request);
  }
}

function reserveNextAdmissibleDecode(): { request: DecodeRequest; reservation: DecodeMemoryReservation } | null {
  for (let index = 0; index < queuedDecodes.length; index += 1) {
    const request = queuedDecodes[index];
    if (!request) {
      continue;
    }

    if (request.signal?.aborted) {
      queuedDecodes.splice(index, 1);
      rejectDecodeRequest(request, getAbortReason(request.signal));
      index -= 1;
      continue;
    }

    const reservation = tryReserveDecode(request);
    if (reservation instanceof Error) {
      queuedDecodes.splice(index, 1);
      rejectDecodeRequest(request, reservation);
      index -= 1;
      continue;
    }
    if (!reservation) {
      markDecodeRequestWaitingForMemory(request);
      continue;
    }

    queuedDecodes.splice(index, 1);
    request.reservation = reservation;
    clearDecodeMemoryPressurePause(request);
    return { request, reservation };
  }

  return null;
}

function markMemoryBlockedDecodeRequests(): void {
  if (decodeMemoryReservationManager.getActiveReservationBytes() === 0) {
    return;
  }
  for (const request of queuedDecodes) {
    if (request.signal?.aborted) {
      continue;
    }
    if (
      !decodeMemoryReservationManager.canAdmitDecode(request.estimate) &&
      decodeMemoryReservationManager.canAdmitDecodeAlone(request.estimate)
    ) {
      markDecodeRequestWaitingForMemory(request);
    }
  }
}

function takeDecodeWorkerSlot(): DecodeWorkerSlot | null {
  const idleSlot = workerSlots.find((slot) => !slot.active && !slot.retireWhenIdle);
  if (idleSlot) {
    return idleSlot;
  }

  if (workerSlots.length >= maxDecodeWorkers) {
    return null;
  }

  try {
    const slot = createDecodeWorkerSlot();
    workerSlots.push(slot);
    return slot;
  } catch {
    return null;
  }
}

function getActiveDecodeCount(): number {
  return workerSlots.reduce((count, slot) => count + (slot.active ? 1 : 0), 0);
}

function startDecodeRequest(slot: DecodeWorkerSlot, request: DecodeRequest): void {
  clearWorkerIdleTimer(slot);
  slot.active = request;
  try {
    request.admissionState = 'started';
    emitDecodeAdmissionState(request, 'started');
    const transferableBytes = prepareTransferableBytes(request.bytes);
    slot.worker.postMessage(
      {
        id: request.id,
        bytes: transferableBytes.bytes,
        filename: request.filename,
        context: request.context,
        wasmUrl: exrWasmUrl,
        threadedWasmUrl: exrThreadedWasmUrl,
        threadedModuleUrl: exrThreadedModuleUrl,
        threadCount: getRequestDecodeThreadCount(request)
      } satisfies DecodeWorkerRequest,
      transferableBytes.transferables
    );
  } catch (error) {
    slot.active = null;
    rejectDecodeRequest(
      request,
      createDecodeErrorFromPayload(createDecodeErrorPayload(
        error instanceof Error ? error : new Error('Failed to start EXR decode worker.'),
        request.context
      ))
    );
    releaseDecodeWorkerSlot(slot);
    pumpDecodeQueue();
  }
}

function getRequestDecodeThreadCount(request: DecodeRequest): number {
  if (request.estimate.reason === 'folder-load' ||
      request.estimate.reason === 'background-load') {
    return 1;
  }
  const hardwareConcurrency = typeof navigator !== 'undefined' &&
    typeof navigator.hardwareConcurrency === 'number' &&
    Number.isFinite(navigator.hardwareConcurrency)
    ? Math.max(1, Math.floor(navigator.hardwareConcurrency))
    : 1;
  return Math.min(16, Math.max(
    1,
    Math.floor(hardwareConcurrency / Math.max(1, getActiveDecodeCount()))
  ));
}

function attachAbortListener(request: DecodeRequest): void {
  const signal = request.signal;
  if (!signal) {
    return;
  }

  request.abortListener = () => {
    abortDecodeRequest(request);
  };
  signal.addEventListener('abort', request.abortListener, { once: true });
}

function abortDecodeRequest(request: DecodeRequest): void {
  const error = getAbortReason(request.signal);
  const activeSlot = workerSlots.find((slot) => slot.active === request);
  if (activeSlot) {
    activeSlot.active = null;
    rejectDecodeRequest(request, error);
    terminateDecodeWorkerSlot(activeSlot);
    pumpDecodeQueue();
    return;
  }

  const queuedIndex = queuedDecodes.indexOf(request);
  if (queuedIndex < 0) {
    return;
  }
  queuedDecodes.splice(queuedIndex, 1);
  rejectDecodeRequest(request, error);
}

function rejectDecodeRequest(request: DecodeRequest, error: Error): void {
  if (isPendingMatch(request.resource, request.key, request.id)) {
    request.resource = errorResource(request.key, error);
  }
  emitDecodeAdmissionState(request, 'failed', error);
  cleanupDecodeRequest(request);
  request.reject(error);
}

function cleanupDecodeRequest(request: DecodeRequest): void {
  releaseDecodeReservation(request);
  clearDecodeMemoryPressurePause(request);
  if (request.signal && request.abortListener) {
    request.signal.removeEventListener('abort', request.abortListener);
    request.abortListener = undefined;
  }
}

function normalizeWorkerErrorPayload(
  error: DecodeWorkerErrorPayload,
  context: DecodeErrorContext
): DecodeErrorPayload {
  return typeof error === 'string'
    ? createDecodeErrorPayload(new Error(error), context)
    : error;
}

function getAbortReason(signal: AbortSignal | undefined): Error {
  return signal?.reason instanceof Error ? signal.reason : createAbortError('EXR decode was aborted.');
}

function createEmptyDecodeContext(): DecodeErrorContext {
  return {
    filename: null,
    byteSize: 0,
    headerSummary: null,
    unsupportedFeatureReason: null
  };
}

function buildDecodeResourceKey(id: number): string {
  return `decode:${id}`;
}

function estimateDecodeMemoryReservation(
  context: DecodeErrorContext,
  reason: DecodeMemoryReservationReason
): DecodeMemoryReservationEstimate {
  const sourceBytes = context.byteSize;
  const planes = estimateDecodePlanes(context, sourceBytes);
  const estimatedDecodedBytes = planes?.decodedBytes ?? sourceBytes * 12;
  // TinyEXR expands all data windows before JS clips them to display windows.
  // Charge only the excess over the existing estimate, keeping the usual
  // scratch allowance for equal-sized windows and padded crops.
  const excessDataBytes = Math.max(0, (planes?.dataBytes ?? 0) - estimatedDecodedBytes);
  const estimatedScratchBytes = Math.max(sourceBytes, Math.ceil(estimatedDecodedBytes * 0.5)) + excessDataBytes;
  const estimatedFirstDisplayBytes = planes
    ? planes.displayPlaneBytes * 2
    : Math.max(sourceBytes * 2, Math.ceil(estimatedDecodedBytes * 0.25));

  // Extreme int32 window coordinates can describe more than 2^53 samples.
  // Keep the sum of all four fields representable without wrapping or rounding.
  const maxFieldBytes = Math.floor(Number.MAX_SAFE_INTEGER / 4);
  return {
    sourceBytes,
    estimatedDecodedBytes: Math.min(maxFieldBytes, estimatedDecodedBytes),
    estimatedScratchBytes: Math.min(maxFieldBytes, estimatedScratchBytes),
    estimatedFirstDisplayBytes: Math.min(maxFieldBytes, estimatedFirstDisplayBytes),
    reason
  };
}

function estimateDecodePlanes(
  context: DecodeErrorContext,
  sourceBytes: number
): { decodedBytes: number; dataBytes: number; displayPlaneBytes: number } | null {
  const parts = context.headerSummary?.parts ?? [];
  let displayBytes = 0;
  let dataBytes = 0;
  let displayPlaneBytes = 0;

  for (const part of parts) {
    const dataPixels = parseWindowPixelCount(part.dataWindow);
    const displayPixels = parseWindowPixelCount(part.displayWindow) || dataPixels;
    const channelCount = parseChannelCount(part.channels);
    if (!displayPixels || channelCount <= 0) {
      continue;
    }

    const planeBytes = displayPixels * Float32Array.BYTES_PER_ELEMENT;
    displayPlaneBytes = Math.max(displayPlaneBytes, planeBytes);
    displayBytes += planeBytes * channelCount;
    dataBytes += (dataPixels || displayPixels) * channelCount * Float32Array.BYTES_PER_ELEMENT;
  }

  if (!displayPlaneBytes) {
    return null;
  }

  const count = Math.ceil(Math.max(displayBytes, sourceBytes) / displayPlaneBytes);
  return { decodedBytes: count * displayPlaneBytes, dataBytes, displayPlaneBytes };
}

function parseWindowPixelCount(value: string | null | undefined): number {
  const match = /^\[(-?\d+),(-?\d+)\]-\[(-?\d+),(-?\d+)\]$/u.exec(value?.trim() ?? '');
  if (!match) {
    return 0;
  }

  const minX = Number(match[1]);
  const minY = Number(match[2]);
  const maxX = Number(match[3]);
  const maxY = Number(match[4]);
  return Math.max(0, maxX - minX + 1) * Math.max(0, maxY - minY + 1);
}

function parseChannelCount(value: string | null | undefined): number {
  const match = /^(\d+)/u.exec(value?.trim() ?? '');
  if (!match) {
    return 0;
  }

  const channelCount = Number(match[1]);
  return Number.isFinite(channelCount) ? Math.max(0, Math.floor(channelCount)) : 0;
}

function markDecodeRequestWaitingForMemory(request: DecodeRequest): void {
  if (request.admissionState === 'waiting' || request.admissionState === 'paused') {
    return;
  }

  request.admissionState = 'waiting';
  emitDecodeAdmissionState(request, 'waitingForMemory');
  scheduleDecodeMemoryPressurePause(request);
}

function scheduleDecodeMemoryPressurePause(request: DecodeRequest): void {
  clearDecodeMemoryPressurePause(request);
  request.pauseTimer = setTimeout(() => {
    if (queuedDecodes.includes(request) && request.admissionState === 'waiting') {
      request.admissionState = 'paused';
      emitDecodeAdmissionState(request, 'pausedMemoryPressure');
    }
  }, DECODE_MEMORY_PRESSURE_RETRY_DELAY_MS);
}

function clearDecodeMemoryPressurePause(request: DecodeRequest): void {
  if (!request.pauseTimer) {
    return;
  }

  clearTimeout(request.pauseTimer);
  request.pauseTimer = null;
}

function releaseDecodeReservation(request: DecodeRequest): void {
  const reservationId = request.reservation?.id ?? null;
  if (!reservationId) {
    return;
  }

  request.reservation = null;
  decodeMemoryReservationManager.releaseReservation(reservationId);
  emitDecodeAdmissionState(request, 'released');
}

function emitDecodeAdmissionState(
  request: DecodeRequest,
  phase: DecodeAdmissionState['phase'],
  error?: Error
): void {
  if (!request.onDecodeAdmissionState) {
    return;
  }

  if (phase === 'failed') {
    request.onDecodeAdmissionState({
      phase,
      filename: request.filename,
      error: error ?? new Error('EXR decode failed.')
    });
    return;
  }

  request.onDecodeAdmissionState({
    phase,
    filename: request.filename
  });
}

function prepareTransferableBytes(bytes: Uint8Array): { bytes: Uint8Array; transferables: Transferable[] } {
  if (bytes.buffer instanceof ArrayBuffer && bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength) {
    return {
      bytes,
      transferables: [bytes.buffer]
    };
  }

  const copy = new Uint8Array(bytes);
  return {
    bytes: copy,
    transferables: [copy.buffer]
  };
}
