import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DECODE_HEAP_IDLE_TIMEOUT_MS,
  DECODE_MEMORY_PRESSURE_RETRY_DELAY_MS,
  disposeDecodeWorker,
  loadExrOffMainThread,
  retryDecodeMemoryAdmission,
  setDecodeMemoryReservationManager,
  setMaxDecodeWorkers
} from '../src/exr-worker-client';
import { getDefaultImageLoadWorkers } from '../src/image-load-workers';
import type { DecodeErrorPayload } from '../src/exr-decode-context';
import { readExrHeaders } from '../src/exr-metadata';
import { DecodeMemoryReservationManager } from '../src/memory/memory-manager';
import type { DecodedExrImage } from '../src/types';

type WorkerEventMap = {
  message: Array<(event: MessageEvent) => void>;
  error: Array<(event: ErrorEvent) => void>;
  messageerror: Array<() => void>;
};

class WorkerMock {
  readonly listeners: WorkerEventMap = {
    message: [],
    error: [],
    messageerror: []
  };
  readonly postMessage = vi.fn();
  readonly terminate = vi.fn();

  addEventListener(type: keyof WorkerEventMap, listener: WorkerEventMap[keyof WorkerEventMap][number]): void {
    this.listeners[type].push(listener as never);
  }

  removeEventListener(type: keyof WorkerEventMap, listener: WorkerEventMap[keyof WorkerEventMap][number]): void {
    this.listeners[type] = this.listeners[type].filter((entry) => entry !== listener) as never;
  }

  emitMessage(data: unknown): void {
    for (const listener of this.listeners.message) {
      listener({ data } as MessageEvent);
    }
  }

  emitError(message = 'Worker crashed.'): void {
    for (const listener of this.listeners.error) {
      listener({ message } as ErrorEvent);
    }
  }

  emitMessageError(): void {
    for (const listener of this.listeners.messageerror) {
      listener();
    }
  }
}

afterEach(() => {
  disposeDecodeWorker();
  vi.useRealTimers();
  setDecodeMemoryReservationManager(new DecodeMemoryReservationManager());
  setMaxDecodeWorkers(getDefaultImageLoadWorkers());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('exr worker client', () => {
  it('releases a large fallback heap after the last decode, including failed decodes', async () => {
    vi.stubGlobal('Worker', undefined);
    vi.useFakeTimers();
    const runtime = await import('../src/exr-runtime');
    const measured = runtime.getExrRuntimeHeapBytes;
    vi.spyOn(runtime, 'getExrRuntimeHeapBytes').mockReturnValue(256 * 1024 * 1024);
    const bytes = new Uint8Array(readFileSync(new URL('../public/cbox_rgb.exr', import.meta.url)));
    const image = await loadExrOffMainThread(bytes);
    expect(measured()).toBeGreaterThan(0);
    vi.advanceTimersByTime(DECODE_HEAP_IDLE_TIMEOUT_MS - 1);
    await expect(loadExrOffMainThread(new Uint8Array([1]))).rejects.toThrow();
    vi.advanceTimersByTime(1);
    expect(measured()).toBeGreaterThan(0);
    vi.advanceTimersByTime(DECODE_HEAP_IDLE_TIMEOUT_MS);
    expect(measured()).toBe(0);
    expect(image.layers[0].channelStorage.kind).toBe('planar-f32');
    expect((await loadExrOffMainThread(bytes)).width).toBe(image.width);
    disposeDecodeWorker();
    expect(measured()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps a large worker alive through reuse and retires it after a full idle interval', async () => {
    vi.useFakeTimers();
    const workers = installWorkerMock();
    const heapBytes = 256 * 1024 * 1024;
    const first = loadExrOffMainThread(new Uint8Array([1]));
    const worker = workers[0];
    const id = worker.postMessage.mock.calls[0][0].id;
    worker.emitMessage({ id, ok: true, image: createDecodedImage(), heapBytes });
    await first;
    vi.advanceTimersByTime(DECODE_HEAP_IDLE_TIMEOUT_MS - 1);
    expect(worker.terminate).not.toHaveBeenCalled();

    const retry = loadExrOffMainThread(new Uint8Array([2]));
    worker.emitMessage({ id, ok: false, error: 'stale', heapBytes });
    vi.advanceTimersByTime(DECODE_HEAP_IDLE_TIMEOUT_MS);
    expect(worker.terminate).not.toHaveBeenCalled();
    const retryId = worker.postMessage.mock.calls[1][0].id;
    worker.emitMessage({ id: retryId, ok: false, error: 'bad file', heapBytes });
    await expect(retry).rejects.toThrow('bad file');
    vi.advanceTimersByTime(DECODE_HEAP_IDLE_TIMEOUT_MS);
    expect(worker.terminate).toHaveBeenCalledTimes(1);

    const next = loadExrOffMainThread(new Uint8Array([3]));
    expect(workers).toHaveLength(2);
    const nextId = workers[1].postMessage.mock.calls[0][0].id;
    workers[1].emitMessage({ id: nextId, ok: true, image: createDecodedImage(), heapBytes: 24 * 1024 * 1024 });
    await next;
    vi.advanceTimersByTime(DECODE_HEAP_IDLE_TIMEOUT_MS * 2);
    expect(workers[1].terminate).not.toHaveBeenCalled();
  });

  it('clears idle timers on disposal and rearms them if worker posting fails', async () => {
    vi.useFakeTimers();
    const workers = installWorkerMock();
    const first = loadExrOffMainThread(new Uint8Array([1]));
    const worker = workers[0];
    const id = worker.postMessage.mock.calls[0][0].id;
    worker.emitMessage({ id, ok: true, image: createDecodedImage(), heapBytes: 128 * 1024 * 1024 });
    await first;
    expect(vi.getTimerCount()).toBe(1);
    worker.postMessage.mockImplementationOnce(() => { throw new Error('post failed'); });
    await expect(loadExrOffMainThread(new Uint8Array([2]))).rejects.toThrow('post failed');
    expect(vi.getTimerCount()).toBe(1);
    disposeDecodeWorker();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(DECODE_HEAP_IDLE_TIMEOUT_MS);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it('loads the main-thread decoder on demand when workers are unavailable', async () => {
    vi.stubGlobal('Worker', undefined);
    const bytes = new Uint8Array(readFileSync(new URL('../public/cbox_rgb.exr', import.meta.url)));
    const image = await loadExrOffMainThread(bytes);
    expect(image).toMatchObject({ width: 256, height: 256 });
    expect(image.layers[0].channelNames).toEqual(expect.arrayContaining(['R', 'G', 'B']));
  });

  it('honors cancellation before starting a deferred main-thread decode', async () => {
    vi.stubGlobal('Worker', undefined);
    const controller = new AbortController();
    const pending = loadExrOffMainThread(new Uint8Array([1, 2, 3]), { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('rejects pending decodes on dispose and recreates the worker lazily', async () => {
    const workers: WorkerMock[] = [];
    vi.stubGlobal(
      'Worker',
      class extends WorkerMock {
        constructor(..._args: unknown[]) {
          super();
          workers.push(this);
        }
      } as unknown as typeof Worker
    );

    const pending = loadExrOffMainThread(new Uint8Array([1, 2, 3]));
    expect(workers).toHaveLength(1);

    disposeDecodeWorker();

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(workers[0]?.terminate).toHaveBeenCalledTimes(1);

    const decoded: DecodedExrImage = {
      width: 1,
      height: 1,
      layers: []
    };
    const next = loadExrOffMainThread(new Uint8Array([4, 5, 6]));
    expect(workers).toHaveLength(2);

    const request = workers[1]?.postMessage.mock.calls[0]?.[0] as PostedDecodeRequest;
    expect(request.wasmUrl).toMatch(/tinyexr_wasm\.wasm$/u);
    expect(request.threadedWasmUrl).toMatch(/tinyexr_wasm_threaded\.wasm$/u);
    expect(request.threadedModuleUrl).toMatch(/tinyexr_wasm_threaded\.js$/u);
    expect(request.threadCount).toBeGreaterThanOrEqual(1);
    expect(request.threadCount).toBeLessThanOrEqual(16);
    expect(() => new URL(request.wasmUrl)).not.toThrow();
    expect(() => new URL(request.threadedWasmUrl)).not.toThrow();
    expect(() => new URL(request.threadedModuleUrl)).not.toThrow();
    workers[1]?.emitMessage({
      id: request.id,
      ok: true,
      image: decoded
    });

    await expect(next).resolves.toEqual(decoded);
  });

  it('runs worker decodes concurrently up to the configured limit', async () => {
    setMaxDecodeWorkers(2);
    const workers = installWorkerMock();
    const first = loadExrOffMainThread(new Uint8Array([1, 2, 3]), { filename: 'first.exr' });
    const second = loadExrOffMainThread(new Uint8Array([4, 5, 6]), { filename: 'second.exr' });

    expect(workers).toHaveLength(2);
    expect(workers[0]?.postMessage).toHaveBeenCalledTimes(1);
    expect(workers[1]?.postMessage).toHaveBeenCalledTimes(1);

    const firstDecoded = createDecodedImage(1);
    const secondDecoded = createDecodedImage(2);
    const firstRequest = workers[0]?.postMessage.mock.calls[0]?.[0] as { id: number };
    const secondRequest = workers[1]?.postMessage.mock.calls[0]?.[0] as { id: number };

    workers[1]?.emitMessage({
      id: secondRequest.id,
      ok: true,
      image: secondDecoded
    });
    await expect(second).resolves.toEqual(secondDecoded);

    workers[0]?.emitMessage({
      id: firstRequest.id,
      ok: true,
      image: firstDecoded
    });
    await expect(first).resolves.toEqual(firstDecoded);
  });

  it('reserves inner threads for interactive decodes but keeps folder decodes serial', async () => {
    vi.stubGlobal('navigator', { hardwareConcurrency: 12 });
    setMaxDecodeWorkers(1);
    const workers = installWorkerMock();

    const interactive = loadExrOffMainThread(new Uint8Array([1]), {
      filename: 'interactive.exr'
    });
    const interactiveRequest = workers[0]?.postMessage.mock.calls[0]?.[0] as PostedDecodeRequest;
    expect(interactiveRequest.threadCount).toBe(12);
    workers[0]?.emitMessage({
      id: interactiveRequest.id,
      ok: true,
      image: createDecodedImage()
    });
    await interactive;

    const folder = loadExrOffMainThread(new Uint8Array([2]), {
      filename: 'folder.exr',
      reservationReason: 'folder-load'
    });
    const folderRequest = workers[0]?.postMessage.mock.calls[1]?.[0] as PostedDecodeRequest;
    expect(folderRequest.threadCount).toBe(1);
    workers[0]?.emitMessage({
      id: folderRequest.id,
      ok: true,
      image: createDecodedImage()
    });
    await folder;
  });

  it('keeps overflow decodes queued until a worker slot is available', async () => {
    setMaxDecodeWorkers(2);
    const workers = installWorkerMock();
    const first = loadExrOffMainThread(new Uint8Array([1]), { filename: 'first.exr' });
    const second = loadExrOffMainThread(new Uint8Array([2]), { filename: 'second.exr' });
    const third = loadExrOffMainThread(new Uint8Array([3]), { filename: 'third.exr' });

    expect(workers).toHaveLength(2);
    expect(workers[0]?.postMessage).toHaveBeenCalledTimes(1);
    expect(workers[1]?.postMessage).toHaveBeenCalledTimes(1);

    const firstRequest = workers[0]?.postMessage.mock.calls[0]?.[0] as { id: number };
    const firstDecoded = createDecodedImage(1);
    workers[0]?.emitMessage({
      id: firstRequest.id,
      ok: true,
      image: firstDecoded
    });

    await expect(first).resolves.toEqual(firstDecoded);
    expect(workers[0]?.postMessage).toHaveBeenCalledTimes(2);
    const thirdRequest = workers[0]?.postMessage.mock.calls[1]?.[0] as { id: number };
    const thirdDecoded = createDecodedImage(3);
    workers[0]?.emitMessage({
      id: thirdRequest.id,
      ok: true,
      image: thirdDecoded
    });
    await expect(third).resolves.toEqual(thirdDecoded);

    const secondRequest = workers[1]?.postMessage.mock.calls[0]?.[0] as { id: number };
    const secondDecoded = createDecodedImage(2);
    workers[1]?.emitMessage({
      id: secondRequest.id,
      ok: true,
      image: secondDecoded
    });
    await expect(second).resolves.toEqual(secondDecoded);
  });

  it('removes queued decodes when their signal aborts before worker start', async () => {
    setMaxDecodeWorkers(1);
    const workers = installWorkerMock();
    const first = loadExrOffMainThread(new Uint8Array([1, 2, 3]), { filename: 'first.exr' });
    const abortController = new AbortController();
    const second = loadExrOffMainThread(new Uint8Array([4, 5, 6]), {
      signal: abortController.signal,
      filename: 'second.exr'
    });
    expect(workers).toHaveLength(1);
    expect(workers[0]?.postMessage).toHaveBeenCalledTimes(1);

    abortController.abort();

    await expect(second).rejects.toMatchObject({ name: 'AbortError' });
    expect(workers[0]?.postMessage).toHaveBeenCalledTimes(1);

    const decoded = createDecodedImage();
    const request = workers[0]?.postMessage.mock.calls[0]?.[0] as { id: number };
    workers[0]?.emitMessage({
      id: request.id,
      ok: true,
      image: decoded
    });
    await expect(first).resolves.toEqual(decoded);
  });

  it('terminates the active worker decode on abort and recreates it for the next request', async () => {
    setMaxDecodeWorkers(1);
    const workers = installWorkerMock();
    const abortController = new AbortController();
    const first = loadExrOffMainThread(new Uint8Array([1, 2, 3]), {
      signal: abortController.signal,
      filename: 'active.exr'
    });
    const second = loadExrOffMainThread(new Uint8Array([4, 5, 6]), { filename: 'next.exr' });
    expect(workers).toHaveLength(1);

    abortController.abort();

    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    expect(workers[0]?.terminate).toHaveBeenCalledTimes(1);
    expect(workers).toHaveLength(2);
    expect(workers[1]?.postMessage).toHaveBeenCalledTimes(1);

    const decoded = createDecodedImage();
    const request = workers[1]?.postMessage.mock.calls[0]?.[0] as { id: number };
    workers[1]?.emitMessage({
      id: request.id,
      ok: true,
      image: decoded
    });
    await expect(second).resolves.toEqual(decoded);
  });

  it('aborts only the active worker slot for the cancelled request', async () => {
    setMaxDecodeWorkers(2);
    const workers = installWorkerMock();
    const abortController = new AbortController();
    const first = loadExrOffMainThread(new Uint8Array([1]), {
      signal: abortController.signal,
      filename: 'first.exr'
    });
    const second = loadExrOffMainThread(new Uint8Array([2]), { filename: 'second.exr' });

    expect(workers).toHaveLength(2);
    abortController.abort();

    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    expect(workers[0]?.terminate).toHaveBeenCalledTimes(1);
    expect(workers[1]?.terminate).not.toHaveBeenCalled();

    const decoded = createDecodedImage(2);
    const request = workers[1]?.postMessage.mock.calls[0]?.[0] as { id: number };
    workers[1]?.emitMessage({
      id: request.id,
      ok: true,
      image: decoded
    });
    await expect(second).resolves.toEqual(decoded);
  });

  it('retires excess workers after the decode limit is lowered', async () => {
    setMaxDecodeWorkers(2);
    const workers = installWorkerMock();
    const first = loadExrOffMainThread(new Uint8Array([1]), { filename: 'first.exr' });
    const second = loadExrOffMainThread(new Uint8Array([2]), { filename: 'second.exr' });

    expect(workers).toHaveLength(2);
    setMaxDecodeWorkers(1);

    const firstRequest = workers[0]?.postMessage.mock.calls[0]?.[0] as { id: number };
    const secondRequest = workers[1]?.postMessage.mock.calls[0]?.[0] as { id: number };
    const firstDecoded = createDecodedImage(1);
    const secondDecoded = createDecodedImage(2);

    workers[1]?.emitMessage({
      id: secondRequest.id,
      ok: true,
      image: secondDecoded
    });
    await expect(second).resolves.toEqual(secondDecoded);
    expect(workers[1]?.terminate).toHaveBeenCalledTimes(1);

    workers[0]?.emitMessage({
      id: firstRequest.id,
      ok: true,
      image: firstDecoded
    });
    await expect(first).resolves.toEqual(firstDecoded);
    expect(workers[0]?.terminate).not.toHaveBeenCalled();
  });

  it('attaches structured context to worker decode failures', async () => {
    const workers = installWorkerMock();
    const bytes = new Uint8Array(readFileSync(new URL('../public/cbox_rgb.exr', import.meta.url)));
    const pending = loadExrOffMainThread(bytes, { filename: 'broken.exr' });
    const request = workers[0]?.postMessage.mock.calls[0]?.[0] as {
      id: number;
      context: DecodeErrorPayload['context'];
    };
    const error: DecodeErrorPayload = {
      message: 'unsupported tiled image',
      context: {
        ...request.context,
        unsupportedFeatureReason: 'unsupported tiled image'
      }
    };

    workers[0]?.emitMessage({
      id: request.id,
      ok: false,
      error
    });

    await expect(pending).rejects.toMatchObject({
      name: 'ExrDecodeError',
      message: 'unsupported tiled image',
      decodeContext: {
        filename: 'broken.exr',
        byteSize: bytes.byteLength,
        headerSummary: expect.objectContaining({
          partCount: 1,
          parts: [
            expect.objectContaining({
              compression: 'PIZ',
              channels: '3 (R, G, B)'
            })
          ]
        }),
        unsupportedFeatureReason: 'unsupported tiled image'
      }
    });
  });

  it('reserves decode memory before posting to a worker and releases on success', async () => {
    const manager = new DecodeMemoryReservationManager({ displayCacheBudgetBytes: 256 * 1024 * 1024 });
    setDecodeMemoryReservationManager(manager);
    const workers = installWorkerMock((worker) => {
      worker.postMessage.mockImplementation(() => {
        expect(manager.getActiveReservationBytes()).toBeGreaterThan(0);
      });
    });

    const bytes = new Uint8Array(readFileSync(new URL('../public/cbox_rgb.exr', import.meta.url)));
    const pending = loadExrOffMainThread(bytes, { filename: 'reserved.exr' });
    const request = workers[0]?.postMessage.mock.calls[0]?.[0] as { id: number };
    // This 256² RGB file is larger than the half-image scratch allowance.
    expect(manager.getActiveReservationBytes()).toBe(2 * bytes.byteLength + 5 * 256 * 256 * 4);

    const decoded = createDecodedImage();
    workers[0]?.emitMessage({
      id: request.id,
      ok: true,
      image: decoded
    });

    await expect(pending).resolves.toEqual(decoded);
    expect(manager.getActiveReservationBytes()).toBe(0);
  });

  it('releases decode reservations on worker response failure', async () => {
    const manager = new DecodeMemoryReservationManager({ displayCacheBudgetBytes: 256 * 1024 * 1024 });
    setDecodeMemoryReservationManager(manager);
    const workers = installWorkerMock();

    const pending = loadExrOffMainThread(new Uint8Array([1, 2, 3]), { filename: 'broken.exr' });
    const request = workers[0]?.postMessage.mock.calls[0]?.[0] as { id: number };
    expect(manager.getActiveReservationBytes()).toBeGreaterThan(0);

    workers[0]?.emitMessage({
      id: request.id,
      ok: false,
      error: 'decode failed'
    });

    await expect(pending).rejects.toThrow('decode failed');
    expect(manager.getActiveReservationBytes()).toBe(0);
  });

  it('releases decode reservations on queued and active cancellation', async () => {
    setMaxDecodeWorkers(1);
    const manager = new DecodeMemoryReservationManager({ displayCacheBudgetBytes: 256 * 1024 * 1024 });
    setDecodeMemoryReservationManager(manager);
    const workers = installWorkerMock();
    const activeAbort = new AbortController();
    const queuedAbort = new AbortController();

    const active = loadExrOffMainThread(new Uint8Array([1]), {
      signal: activeAbort.signal,
      filename: 'active.exr'
    });
    const queued = loadExrOffMainThread(new Uint8Array([2]), {
      signal: queuedAbort.signal,
      filename: 'queued.exr'
    });

    expect(manager.getActiveReservationBytes()).toBeGreaterThan(0);
    queuedAbort.abort();
    await expect(queued).rejects.toMatchObject({ name: 'AbortError' });
    expect(manager.getActiveReservationBytes()).toBeGreaterThan(0);

    activeAbort.abort();
    await expect(active).rejects.toMatchObject({ name: 'AbortError' });
    expect(workers[0]?.terminate).toHaveBeenCalledTimes(1);
    expect(manager.getActiveReservationBytes()).toBe(0);
  });

  it('releases decode reservations on worker error and messageerror', async () => {
    setMaxDecodeWorkers(1);
    const manager = new DecodeMemoryReservationManager({ displayCacheBudgetBytes: 256 * 1024 * 1024 });
    setDecodeMemoryReservationManager(manager);
    const workers = installWorkerMock();

    const crashed = loadExrOffMainThread(new Uint8Array([1]), { filename: 'crash.exr' });
    expect(manager.getActiveReservationBytes()).toBeGreaterThan(0);
    workers[0]?.emitError('worker exploded');
    await expect(crashed).rejects.toThrow('worker exploded');
    expect(manager.getActiveReservationBytes()).toBe(0);

    const unreadable = loadExrOffMainThread(new Uint8Array([2]), { filename: 'messageerror.exr' });
    expect(workers).toHaveLength(2);
    expect(manager.getActiveReservationBytes()).toBeGreaterThan(0);
    workers[1]?.emitMessageError();
    await expect(unreadable).rejects.toThrow('unreadable response');
    expect(manager.getActiveReservationBytes()).toBe(0);
  });

  it('charges only data beyond the display estimate and falls back to the available window', async () => {
    const manager = new DecodeMemoryReservationManager();
    setDecodeMemoryReservationManager(manager);
    const workers = installWorkerMock();
    const box = [0, 0, 255, 255];
    const plane = 256 * 256 * 4;
    // Three decoded channels, the existing half-image scratch allowance and two display planes.
    const baseline = 3 * plane + 1.5 * plane + 2 * plane;
    for (const bytes of [
      createWindowHeader(box),
      createWindowHeader([-64, 32, 191, 287]),
      createWindowHeader([32, 32, 63, 63]),
      createWindowHeader(null, box),
      createWindowHeader(box, null)
    ]) {
      const pending = loadExrOffMainThread(bytes);
      expect(manager.getActiveReservationBytes()).toBe(bytes.byteLength + baseline);
      const id = workers[0].postMessage.mock.lastCall![0].id;
      workers[0].emitMessage({ id, ok: true, image: createDecodedImage() });
      await pending;
    }

    const clipped = createWindowHeader([-2048, -1536, 2047, 1535]);
    const pending = loadExrOffMainThread(clipped);
    const excess = (4096 * 3072 - 256 * 256) * 3 * 4;
    expect(manager.getActiveReservationBytes()).toBe(clipped.byteLength + baseline + excess);
    const id = workers[0].postMessage.mock.lastCall![0].id;
    workers[0].emitMessage({ id, ok: true, image: createDecodedImage() });
    await pending;
  });

  it('sums multipart data windows while charging only one first display', async () => {
    const manager = new DecodeMemoryReservationManager();
    setDecodeMemoryReservationManager(manager);
    const workers = installWorkerMock();
    const first = createWindowHeader([0, 0, 127, 127]);
    const second = createWindowHeader([-512, -512, 511, 511]);
    const bytes = new Uint8Array(first.length + second.length - 8 + 1);
    bytes.set(first);
    bytes.set(second.subarray(8), first.length);
    new DataView(bytes.buffer).setUint32(4, 2 | 0x1000, true);
    const pending = loadExrOffMainThread(bytes);
    const displayPlane = 256 * 256 * 4;
    const data = (128 * 128 + 1024 * 1024) * 3 * 4;
    expect(manager.getActiveReservationBytes()).toBe(bytes.length + data + 3 * displayPlane + 2 * displayPlane);
    const id = workers[0].postMessage.mock.calls[0][0].id;
    workers[0].emitMessage({ id, ok: true, image: createDecodedImage() });
    await pending;
  });

  it('keeps extreme signed window bounds above the guard without overflowing reservation totals', async () => {
    const limits = [-2147483648, -2147483648, 2147483647, 2147483647];
    const manager = new DecodeMemoryReservationManager();
    setDecodeMemoryReservationManager(manager);
    const workers = installWorkerMock();
    const bytes = createWindowHeader(limits, limits);
    await expect(loadExrOffMainThread(bytes, { reservationReason: 'folder-load' }))
      .rejects.toThrow(/background decode limit/);
    const pending = loadExrOffMainThread(bytes, { reservationReason: 'active-open' });
    expect(Number.isSafeInteger(manager.getActiveReservationBytes())).toBe(true);
    expect(manager.getActiveReservationBytes()).toBeGreaterThan(manager.getHardGuardBytes());
    const id = workers[0].postMessage.mock.calls[0][0].id;
    workers[0].emitMessage({ id, ok: false, error: 'invalid layout' });
    await expect(pending).rejects.toThrow('invalid layout');
    expect(manager.getActiveReservationBytes()).toBe(0);
  });

  it.each([1, 2])('skips an impossible folder reservation and continues with %i worker(s)', async (limit) => {
    setMaxDecodeWorkers(limit);
    const workers = installWorkerMock();
    const first = loadExrOffMainThread(new Uint8Array([1]));
    const oversized = expect(loadExrOffMainThread(createWindowHeader([0, 0, 16383, 8191]), {
      reservationReason: 'folder-load', filename: 'oversized.exr'
    })).rejects.toMatchObject({
      name: 'ExrDecodeError',
      message: expect.stringMatching(/oversized\.exr.*background decode limit.*Open or reload it individually/),
      decodeContext: expect.objectContaining({ filename: 'oversized.exr' })
    });
    const next = loadExrOffMainThread(new Uint8Array([2]), {
      reservationReason: 'folder-load', filename: 'next.exr'
    });
    const worker = workers[0];
    if (limit === 2) {
      // Admission must fail even before the first worker frees its reservation.
      await oversized;
    }
    worker.emitMessage({ id: worker.postMessage.mock.calls[0][0].id, ok: true, image: createDecodedImage() });
    await first;
    await oversized;
    const nextWorker = workers[limit - 1];
    const request = nextWorker.postMessage.mock.lastCall![0];
    expect(request.filename).toBe('next.exr');
    nextWorker.emitMessage({ id: request.id, ok: true, image: createDecodedImage() });
    await expect(next).resolves.toEqual(createDecodedImage());
  });

  it('applies the same background limit on the main thread and allows individual opens and reloads', async () => {
    vi.stubGlobal('Worker', undefined);
    const runtime = await import('../src/exr');
    const load = vi.spyOn(runtime, 'loadExr').mockResolvedValue(createDecodedImage());
    const bytes = createWindowHeader([0, 0, 16383, 8191]);
    await expect(loadExrOffMainThread(bytes, { reservationReason: 'background-load' }))
      .rejects.toThrow(/background decode limit/);
    expect(load).not.toHaveBeenCalled();
    await loadExrOffMainThread(bytes, { reservationReason: 'active-open' });
    await loadExrOffMainThread(bytes, { reservationReason: 'reload-cold-session' });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('retries a temporarily blocked main-thread decode and clears its pause timer', async () => {
    vi.stubGlobal('Worker', undefined);
    vi.useFakeTimers();
    const runtime = await import('../src/exr');
    const load = vi.spyOn(runtime, 'loadExr').mockResolvedValue(createDecodedImage());
    const manager = new DecodeMemoryReservationManager();
    setDecodeMemoryReservationManager(manager);
    const busy = manager.reserveDecode({
      sourceBytes: 0, estimatedDecodedBytes: 512 * 1024 * 1024,
      estimatedScratchBytes: 0, estimatedFirstDisplayBytes: 0, reason: 'active-open'
    });
    const states: string[] = [];
    const pending = loadExrOffMainThread(createWindowHeader([0, 0, 8191, 8191]), {
      reservationReason: 'folder-load',
      onDecodeAdmissionState: (state) => states.push(state.phase)
    });
    await vi.advanceTimersByTimeAsync(200);
    expect(states).toEqual(['waitingForMemory']);
    expect(load).not.toHaveBeenCalled();
    manager.releaseReservation(busy?.id);
    await vi.advanceTimersByTimeAsync(200);
    await pending;
    expect(states).toEqual(['waitingForMemory', 'started', 'released']);
    expect(manager.getActiveReservationBytes()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('throttles oversized data windows under temporary pressure and resumes when memory is released', async () => {
    vi.useFakeTimers();
    setMaxDecodeWorkers(2);
    const manager = new DecodeMemoryReservationManager({ displayCacheBudgetBytes: 64 * 1024 * 1024 });
    setDecodeMemoryReservationManager(manager);
    const workers = installWorkerMock();
    const firstStates: string[] = [];
    const secondStates: string[] = [];
    const heavyBytes = createWindowHeader([0, 0, 8191, 8191]);

    const first = loadExrOffMainThread(heavyBytes, {
      filename: 'first.exr',
      reservationReason: 'folder-load',
      onDecodeAdmissionState: (state) => firstStates.push(state.phase)
    });
    const second = loadExrOffMainThread(heavyBytes.slice(), {
      filename: 'second.exr',
      reservationReason: 'folder-load',
      onDecodeAdmissionState: (state) => secondStates.push(state.phase)
    });

    expect(workers).toHaveLength(1);
    expect(workers[0]?.postMessage).toHaveBeenCalledTimes(1);
    expect(secondStates).toContain('waitingForMemory');
    vi.advanceTimersByTime(DECODE_MEMORY_PRESSURE_RETRY_DELAY_MS);
    expect(secondStates).toContain('pausedMemoryPressure');
    retryDecodeMemoryAdmission();
    expect(secondStates).toContain('retrying');
    expect(workers).toHaveLength(1);

    const firstRequest = workers[0]?.postMessage.mock.calls[0]?.[0] as { id: number };
    workers[0]?.emitMessage({
      id: firstRequest.id,
      ok: true,
      image: createDecodedImage(1)
    });
    await expect(first).resolves.toEqual(createDecodedImage(1));

    expect(workers[0]?.postMessage).toHaveBeenCalledTimes(2);
    const secondRequest = workers[0]?.postMessage.mock.calls[1]?.[0] as { id: number };
    workers[0]?.emitMessage({
      id: secondRequest.id,
      ok: true,
      image: createDecodedImage(2)
    });

    await expect(second).resolves.toEqual(createDecodedImage(2));
    expect(firstStates).toContain('started');
    expect(secondStates).toContain('started');
    expect(manager.getActiveReservationBytes()).toBe(0);
  });
});

// The worker is mocked. Keep just enough bytes to exercise the real header parser.
function createWindowHeader(dataWindow: number[] | null, displayWindow: number[] | null = [0, 0, 255, 255]) {
  const bytes = readFileSync(new URL('../public/cbox_rgb.exr', import.meta.url));
  const { headers, offsetTableStart } = readExrHeaders(bytes);
  for (const [name, bounds] of Object.entries({ dataWindow, displayWindow })) {
    if (!bounds) {
      bytes[bytes.indexOf(name)] = 'x'.charCodeAt(0);
      continue;
    }
    const value = headers[0].attributes.find((attribute) => attribute.name === name)!.value;
    const view = new DataView(value.buffer, value.byteOffset, value.byteLength);
    bounds.forEach((coordinate, index) => view.setInt32(index * 4, coordinate, true));
  }
  return new Uint8Array(bytes.subarray(0, offsetTableStart));
}

function installWorkerMock(onCreate?: (worker: WorkerMock) => void): WorkerMock[] {
  const workers: WorkerMock[] = [];
  vi.stubGlobal(
    'Worker',
    class extends WorkerMock {
      constructor(..._args: unknown[]) {
        super();
        onCreate?.(this);
        workers.push(this);
      }
    } as unknown as typeof Worker
  );
  return workers;
}

function createDecodedImage(width = 1): DecodedExrImage {
  return {
    width,
    height: 1,
    layers: []
  };
}

interface PostedDecodeRequest {
  id: number;
  wasmUrl: string;
  threadedWasmUrl: string;
  threadedModuleUrl: string;
  threadCount: number;
}
