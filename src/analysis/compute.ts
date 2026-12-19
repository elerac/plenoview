import { throwIfAborted } from '../lifecycle';

export interface CooperativeComputeOptions {
  signal?: AbortSignal;
  chunkSize?: number;
  yieldControl?: () => Promise<void>;
}

const DEFAULT_COOPERATIVE_COMPUTE_CHUNK_SIZE = 32_768;

type ChunkedCompute<T> = (chunkSize: number) => Generator<void, T>;

export function runSynchronousCompute<T>(compute: ChunkedCompute<T>): T {
  const chunks = compute(Infinity);
  while (true) {
    const step = chunks.next();
    if (step.done) {
      return step.value;
    }
  }
}

export async function runCooperativeCompute<T>(
  compute: ChunkedCompute<T>,
  options: CooperativeComputeOptions
): Promise<T> {
  const chunks = compute(normalizeComputeChunkSize(options.chunkSize));
  while (true) {
    if (options.signal) {
      throwIfAborted(options.signal, 'Display computation was aborted.');
    }
    const step = chunks.next();
    if (step.done) {
      return step.value;
    }
    await (options.yieldControl ?? yieldToEventLoop)();
  }
}

/** Partition the first count entries in place, leaving the kth smallest at its sorted index. */
export function* selectKthFloat32Chunks(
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
  const goldenSection = (Math.sqrt(5) - 1) / 2;

  while (left < right) {
    // A fixed pivot position can land in the last column of repeating rows on every
    // pass. Use the golden ratio to vary the two other sample positions with the span.
    const span = right - left + 1;
    const fraction = (span * goldenSection) % 1;
    const offset = Math.floor(span * fraction);
    const a = values[left + offset];
    const b = values[Math.floor((left + right) / 2)];
    const c = values[right - offset];
    const pivot = Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));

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
