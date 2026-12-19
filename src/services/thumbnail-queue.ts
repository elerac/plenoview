import { cloneDisplayLuminanceRange } from '../colormap-range';
import { cloneDisplaySelection } from '../display-model';
import { createAbortError, type Disposable } from '../lifecycle';
import type { DecodedLayer, OpenedImageSession, ViewerSessionState } from '../types';

const THUMBNAIL_IDLE_TIMEOUT_MS = 250;

interface IdleDeadlineLike {
  readonly didTimeout: boolean;
  timeRemaining(): number;
}

export interface ThumbnailWindowLike {
  requestAnimationFrame?: (callback: FrameRequestCallback) => number;
  cancelAnimationFrame?: (handle: number) => void;
  setTimeout: typeof window.setTimeout;
  clearTimeout?: typeof window.clearTimeout;
  requestIdleCallback?: (callback: (deadline: IdleDeadlineLike) => void, options?: { timeout?: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
}

interface ThumbnailQueueOptions<Job> {
  windowLike?: ThumbnailWindowLike | null;
  paintBefore: 'batch' | 'job';
  fallbackDelayMs: number;
  getSession: (sessionId: string) => OpenedImageSession | null;
  getKey: (job: Job) => string;
  cloneJob: (job: Job) => Job;
  render: (
    job: Job,
    session: OpenedImageSession,
    layer: DecodedLayer,
    signal: AbortSignal
  ) => string | null | Promise<string | null>;
  onReady: (job: Job, thumbnailDataUrl: string) => void;
}

// Pending jobs own their snapshots. Only the active render needs a separate
// reference, so completed requests never accumulate as settings change.
export class ThumbnailQueue<Job extends { sessionId: string; stateSnapshot: ViewerSessionState }> implements Disposable {
  private readonly windowLike: ThumbnailWindowLike | null;
  private readonly controller = new AbortController();
  private pending = new Map<string, Job>();
  private active: Job | null = null;
  private processing: Promise<void> | null = null;

  constructor(private readonly options: ThumbnailQueueOptions<Job>) {
    this.windowLike = options.windowLike ?? (typeof window === 'undefined' ? null : window);
  }

  enqueue(job: Job): Promise<void> {
    if (this.controller.signal.aborted) {
      return Promise.reject(this.controller.signal.reason);
    }
    if (!this.options.getSession(job.sessionId)) {
      return Promise.resolve();
    }

    const key = this.options.getKey(job);
    const snapshot = this.options.cloneJob(job);
    if (this.active && this.options.getKey(this.active) === key) {
      this.active = null;
    }
    // Keep the order of the latest requests, without an idle wait per obsolete job.
    this.pending.delete(key);
    this.pending.set(key, snapshot);
    return this.processing ??= this.processJobs();
  }

  promote(key: string): boolean {
    const job = this.pending.get(key);
    if (!job) {
      return false;
    }

    if (this.pending.keys().next().value !== key) {
      this.pending.delete(key);
      this.pending = new Map([[key, job], ...this.pending]);
    }
    return true;
  }

  discardSession(sessionId: string): void {
    if (this.active?.sessionId === sessionId) {
      this.active = null;
    }
    for (const [key, job] of this.pending) {
      if (job.sessionId === sessionId) {
        this.pending.delete(key);
      }
    }
  }

  clearPending(): void {
    this.pending.clear();
  }

  clear(): void {
    this.clearPending();
    this.active = null;
  }

  dispose(): void {
    this.clear();
    this.controller.abort(createAbortError('Thumbnail service has been disposed.'));
  }

  private takeNext(): Job | null {
    const next = this.pending.entries().next();
    if (next.done) {
      return null;
    }
    const [key, job] = next.value;
    this.pending.delete(key);
    return job;
  }

  private async processJobs(): Promise<void> {
    try {
      if (this.options.paintBefore === 'batch') {
        await this.waitForNextPaint();
      }
      while (this.pending.size > 0) {
        this.active = this.takeNext();
        if (this.options.paintBefore === 'job') {
          await this.waitForNextPaint();
        }
        if (!this.active && !this.pending.size) {
          break;
        }
        await this.waitForIdleSlot();
        // Reuse the idle slot if the original request was superseded while waiting.
        this.active ??= this.takeNext();
        if (this.active) {
          await this.render(this.active);
          this.active = null;
        }
      }
    } finally {
      this.active = null;
      this.processing = null;
      if (this.pending.size > 0) {
        this.processing = this.processJobs();
      }
    }
  }

  private async render(job: Job): Promise<void> {
    const session = this.options.getSession(job.sessionId);
    const layer = session?.decoded.layers[job.stateSnapshot.activeLayer];
    if (!session || !layer || session.decoded.width <= 0 || session.decoded.height <= 0) {
      return;
    }

    let dataUrl: string | null;
    try {
      dataUrl = await this.options.render(job, session, layer, this.controller.signal);
    } catch {
      return;
    }
    if (dataUrl !== null && this.active === job && this.options.getSession(job.sessionId)) {
      this.options.onReady(job, dataUrl);
    }
  }

  private waitForNextPaint(): Promise<void> {
    const target = this.windowLike;
    if (!target?.requestAnimationFrame) {
      return Promise.resolve();
    }

    const requestFrame = target.requestAnimationFrame.bind(target);
    return this.waitForCallback((done) => {
      let handle = 0;
      handle = requestFrame(() => {
        if (!this.controller.signal.aborted) {
          handle = requestFrame(done);
        }
      });
      return () => target.cancelAnimationFrame?.(handle);
    });
  }

  private waitForIdleSlot(): Promise<void> {
    const target = this.windowLike;
    if (!target) {
      return Promise.resolve();
    }

    return this.waitForCallback((done) => {
      if (target.requestIdleCallback) {
        const handle = target.requestIdleCallback(done, { timeout: THUMBNAIL_IDLE_TIMEOUT_MS });
        return () => target.cancelIdleCallback?.(handle);
      }
      const handle = target.setTimeout(done, this.options.fallbackDelayMs);
      return () => target.clearTimeout?.(handle);
    });
  }

  private waitForCallback(schedule: (done: () => void) => () => void): Promise<void> {
    const signal = this.controller.signal;
    return new Promise((resolve) => {
      const onAbort = () => {
        cancel();
        resolve();
      };
      signal.addEventListener('abort', onAbort, { once: true });
      const cancel = schedule(() => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      });
    });
  }
}

export function cloneThumbnailViewerState(state: ViewerSessionState): ViewerSessionState {
  return {
    ...state,
    displaySelection: cloneDisplaySelection(state.displaySelection),
    colormapRange: cloneDisplayLuminanceRange(state.colormapRange),
    stokesDegreeModulation: { ...state.stokesDegreeModulation },
    lockedPixel: state.lockedPixel ? { ...state.lockedPixel } : null
  };
}
