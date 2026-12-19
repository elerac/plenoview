import { throwIfAborted } from '../lifecycle';

export interface CooperativeComputeOptions {
  signal?: AbortSignal;
  chunkSize?: number;
  yieldControl?: () => Promise<void>;
}

const DEFAULT_COOPERATIVE_COMPUTE_CHUNK_SIZE = 32_768;

export function maybeYieldCooperativeCompute(
  processedCount: number,
  totalCount: number,
  options: CooperativeComputeOptions
): Promise<void> | null {
  throwIfCooperativeComputeAborted(options);

  const chunkSize = normalizeComputeChunkSize(options.chunkSize);
  if (processedCount >= totalCount || processedCount % chunkSize !== 0) {
    return null;
  }

  return (async () => {
    await (options.yieldControl ?? yieldToEventLoop)();
    throwIfCooperativeComputeAborted(options);
  })();
}

export function throwIfCooperativeComputeAborted(options: CooperativeComputeOptions): void {
  if (options.signal) {
    throwIfAborted(options.signal, 'Display computation was aborted.');
  }
}

export function selectKthFloat32(values: Float32Array, count: number, kth: number): number {
  // An unbounded chunk runs the entire selection without yielding.
  return selectFloat32Chunks(values, count, kth, Infinity).next().value ?? 1;
}

export async function selectKthFloat32Async(
  values: Float32Array,
  count: number,
  kth: number,
  options: CooperativeComputeOptions
): Promise<number> {
  const chunks = selectFloat32Chunks(values, count, kth, normalizeComputeChunkSize(options.chunkSize));
  while (true) {
    throwIfCooperativeComputeAborted(options);
    const step = chunks.next();
    if (step.done) {
      return step.value;
    }
    await (options.yieldControl ?? yieldToEventLoop)();
  }
}

function* selectFloat32Chunks(
  values: Float32Array,
  count: number,
  kth: number,
  chunkSize: number
): Generator<void, number> {
  if (count <= 0) {
    return 1;
  }

  let left = 0;
  let right = count - 1;
  const target = Math.min(right, Math.max(0, kth));

  while (left < right) {
    const pivot = values[Math.floor((left + right) / 2)];
    // Group equal values together so a flat image takes just one pass.
    // The ranges before, within and after [equalStart, equalEnd) are <, = and > pivot.
    let equalStart = left;
    let equalEnd = left;
    for (let start = left; start <= right; start += chunkSize) {
      if (start > left) {
        yield;
      }
      const end = Math.min(start + chunkSize, right + 1);
      for (let index = start; index < end; index += 1) {
        const value = values[index];
        if (value > pivot) {
          continue;
        }
        swapFloat32(values, index, equalEnd);
        if (value < pivot) {
          swapFloat32(values, equalEnd, equalStart);
          equalStart += 1;
        }
        equalEnd += 1;
      }
    }

    if (target < equalStart) {
      right = equalStart - 1;
    } else if (target >= equalEnd) {
      left = equalEnd;
    } else {
      return pivot;
    }
  }

  return values[left];
}

function normalizeComputeChunkSize(value: number | undefined): number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
    ? value
    : DEFAULT_COOPERATIVE_COMPUTE_CHUNK_SIZE;
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, 0);
  });
}

function swapFloat32(values: Float32Array, a: number, b: number): void {
  if (a === b) {
    return;
  }

  const tmp = values[a];
  values[a] = values[b];
  values[b] = tmp;
}
