import { normalizeExposureRange } from '../exposure-settings';
import type { Disposable } from '../lifecycle';
import { cloneThumbnailViewerState, ThumbnailQueue, type ThumbnailWindowLike } from './thumbnail-queue';
import {
  createOpenedImageThumbnailDataUrl,
  type OpenedImageThumbnailOptions
} from '../thumbnail';
import { cloneChannelRecognitionSettings } from '../channel-recognition-settings';
import { cloneChannelRecognitionNameRules } from '../channel-recognition-name-rules';
import type { DecodedLayer, OpenedImageSession, ViewerSessionState } from '../types';

export type { ThumbnailWindowLike } from './thumbnail-queue';

const THUMBNAIL_IDLE_FALLBACK_DELAY_MS = 64;

interface ThumbnailJob {
  sessionId: string;
  token: number;
  stateSnapshot: ViewerSessionState;
  thumbnailOptions: OpenedImageThumbnailOptions;
}

export interface ThumbnailServiceDependencies {
  getSession: (sessionId: string) => OpenedImageSession | null;
  onThumbnailReady: (event: { sessionId: string; token: number; thumbnailDataUrl: string | null }) => void;
  windowLike?: ThumbnailWindowLike | null;
  createThumbnailDataUrl?: (args: {
    session: OpenedImageSession;
    layer: DecodedLayer;
    stateSnapshot: ViewerSessionState;
    thumbnailOptions: OpenedImageThumbnailOptions;
  }) => string | null;
}

export class ThumbnailService implements Disposable {
  private readonly queue: ThumbnailQueue<ThumbnailJob>;

  constructor(dependencies: ThumbnailServiceDependencies) {
    const createThumbnailDataUrl = dependencies.createThumbnailDataUrl;
    this.queue = new ThumbnailQueue<ThumbnailJob>({
      windowLike: dependencies.windowLike,
      paintBefore: 'job',
      fallbackDelayMs: THUMBNAIL_IDLE_FALLBACK_DELAY_MS,
      getSession: dependencies.getSession,
      getKey: (job) => job.sessionId,
      cloneJob: (job) => ({
        ...job,
        stateSnapshot: cloneThumbnailViewerState(job.stateSnapshot),
        thumbnailOptions: cloneThumbnailOptions(job.thumbnailOptions)
      }),
      render: ({ stateSnapshot, thumbnailOptions }, session, layer) => createThumbnailDataUrl
        ? createThumbnailDataUrl({ session, layer, stateSnapshot, thumbnailOptions })
        : createOpenedImageThumbnailDataUrl(session.decoded, stateSnapshot, thumbnailOptions),
      onReady: ({ sessionId, token }, thumbnailDataUrl) => {
        dependencies.onThumbnailReady({ sessionId, token, thumbnailDataUrl });
      }
    });
  }

  enqueue(
    sessionId: string,
    stateSnapshot: ViewerSessionState,
    token: number,
    thumbnailOptions: OpenedImageThumbnailOptions = {}
  ): Promise<void> {
    return this.queue.enqueue({ sessionId, stateSnapshot, token, thumbnailOptions });
  }

  discard(sessionId: string): void {
    this.queue.discardSession(sessionId);
  }

  clear(): void {
    this.queue.clearPending();
  }

  dispose(): void {
    this.queue.dispose();
  }
}

function cloneThumbnailOptions(options: OpenedImageThumbnailOptions): OpenedImageThumbnailOptions {
  const cloned: OpenedImageThumbnailOptions = {};
  if (options.autoExposureEnabled !== undefined) {
    cloned.autoExposureEnabled = options.autoExposureEnabled === true;
  }
  if (Number.isFinite(options.autoExposurePercentile)) {
    cloned.autoExposurePercentile = options.autoExposurePercentile;
  }
  if (options.exposureRange) {
    cloned.exposureRange = normalizeExposureRange(options.exposureRange);
  }
  if (options.maskInvalidStokesVectors !== undefined) {
    cloned.maskInvalidStokesVectors = options.maskInvalidStokesVectors === true;
  }
  if (options.spectralRgbGroupingEnabled !== undefined) {
    cloned.spectralRgbGroupingEnabled = options.spectralRgbGroupingEnabled !== false;
  }
  if (options.channelRecognitionSettings) {
    cloned.channelRecognitionSettings = cloneChannelRecognitionSettings(options.channelRecognitionSettings);
  }
  if (options.channelRecognitionNameRules) {
    cloned.channelRecognitionNameRules = cloneChannelRecognitionNameRules(options.channelRecognitionNameRules);
  }
  if (options.selectionAlreadyResolved !== undefined) {
    cloned.selectionAlreadyResolved = options.selectionAlreadyResolved === true;
  }
  return cloned;
}
