import { cloneDisplayLuminanceRange } from '../colormap-range';
import {
  findColormapIdByLabel,
  loadColormapLut,
  type ColormapLut,
  type ColormapRegistry
} from '../colormaps';
import { cloneDisplaySelection, type DisplaySelection } from '../display-model';
import {
  cloneChannelRecognitionSettings,
  type ChannelRecognitionSettings
} from '../channel-recognition-settings';
import {
  cloneChannelRecognitionNameRules,
  type ChannelRecognitionNameRules
} from '../channel-recognition-name-rules';
import type { Disposable } from '../lifecycle';
import {
  createChannelViewThumbnailDataUrl,
  type ThumbnailPreviewOptions
} from '../thumbnail';
import { getStokesDisplayColormapDefault } from '../stokes';
import type { DecodedLayer, OpenedImageSession, ViewerSessionState } from '../types';
import { cloneThumbnailViewerState, ThumbnailQueue, type ThumbnailWindowLike } from './thumbnail-queue';

const THUMBNAIL_IDLE_FALLBACK_DELAY_MS = 16;

interface ChannelThumbnailJob {
  sessionId: string;
  requestKey: string;
  contextKey: string;
  token: number;
  stateSnapshot: ViewerSessionState;
  selection: DisplaySelection;
  maskInvalidStokesVectors?: boolean;
  spectralRgbGroupingEnabled?: boolean;
  channelRecognitionSettings?: ChannelRecognitionSettings;
  channelRecognitionNameRules?: ChannelRecognitionNameRules;
}

interface ChannelThumbnailRenderArgs {
  session: OpenedImageSession;
  layer: DecodedLayer;
  stateSnapshot: ViewerSessionState;
  selection: DisplaySelection;
  maskInvalidStokesVectors?: boolean;
  spectralRgbGroupingEnabled?: boolean;
  channelRecognitionSettings?: ChannelRecognitionSettings;
  channelRecognitionNameRules?: ChannelRecognitionNameRules;
  colormapRegistry: ColormapRegistry | null;
  abortSignal: AbortSignal;
}

interface ChannelThumbnailPreviewArgs extends ChannelThumbnailRenderArgs {
  findColormapIdByLabel: typeof findColormapIdByLabel;
  loadColormapLut: typeof loadColormapLut;
}

export interface ChannelThumbnailServiceDependencies {
  getSession: (sessionId: string) => OpenedImageSession | null;
  getColormapRegistry?: () => ColormapRegistry | null;
  onThumbnailReady: (event: {
    sessionId: string;
    requestKey: string;
    contextKey: string;
    token: number;
    thumbnailDataUrl: string | null;
  }) => void;
  windowLike?: ThumbnailWindowLike | null;
  createThumbnailDataUrl?: (args: ChannelThumbnailRenderArgs) => string | null | Promise<string | null>;
  findColormapIdByLabel?: typeof findColormapIdByLabel;
  loadColormapLut?: typeof loadColormapLut;
}

export class ChannelThumbnailService implements Disposable {
  private readonly queue: ThumbnailQueue<ChannelThumbnailJob>;

  constructor(dependencies: ChannelThumbnailServiceDependencies) {
    const createThumbnailDataUrl = dependencies.createThumbnailDataUrl ?? ((args: ChannelThumbnailRenderArgs) =>
      createChannelViewThumbnailDataUrlWithPreview({
        ...args,
        findColormapIdByLabel: dependencies.findColormapIdByLabel ?? findColormapIdByLabel,
        loadColormapLut: dependencies.loadColormapLut ?? loadColormapLut
      }));
    this.queue = new ThumbnailQueue<ChannelThumbnailJob>({
      windowLike: dependencies.windowLike,
      paintBefore: 'batch',
      fallbackDelayMs: THUMBNAIL_IDLE_FALLBACK_DELAY_MS,
      getSession: dependencies.getSession,
      getKey: (job) => job.requestKey,
      cloneJob,
      render: (job, session, layer, abortSignal) => createThumbnailDataUrl({
        session,
        layer,
        stateSnapshot: job.stateSnapshot,
        selection: job.selection,
        maskInvalidStokesVectors: job.maskInvalidStokesVectors,
        spectralRgbGroupingEnabled: job.spectralRgbGroupingEnabled,
        channelRecognitionSettings: job.channelRecognitionSettings,
        channelRecognitionNameRules: job.channelRecognitionNameRules,
        colormapRegistry: dependencies.getColormapRegistry?.() ?? null,
        abortSignal
      }),
      onReady: ({ sessionId, requestKey, contextKey, token }, thumbnailDataUrl) => {
        dependencies.onThumbnailReady({ sessionId, requestKey, contextKey, token, thumbnailDataUrl });
      }
    });
  }

  enqueue(job: ChannelThumbnailJob): Promise<void> {
    return this.queue.enqueue(job);
  }

  promoteRequest(requestKey: string): boolean {
    return this.queue.promote(requestKey);
  }

  discardSession(sessionId: string): void {
    this.queue.discardSession(sessionId);
  }

  clear(): void {
    this.queue.clear();
  }

  dispose(): void {
    this.queue.dispose();
  }
}

async function createChannelViewThumbnailDataUrlWithPreview(args: ChannelThumbnailPreviewArgs): Promise<string | null> {
  const preview = await resolveChannelThumbnailPreview(args);
  if (args.abortSignal.aborted) {
    return null;
  }
  return createChannelViewThumbnailDataUrl(
    args.session.decoded,
    args.stateSnapshot,
    args.selection,
    preview,
    {
      maskInvalidStokesVectors: args.maskInvalidStokesVectors,
      spectralRgbGroupingEnabled: args.spectralRgbGroupingEnabled,
      channelRecognitionSettings: args.channelRecognitionSettings,
      channelRecognitionNameRules: args.channelRecognitionNameRules,
      selectionAlreadyResolved: true
    }
  );
}

function cloneJob(job: ChannelThumbnailJob): ChannelThumbnailJob {
  return {
    ...job,
    stateSnapshot: cloneThumbnailViewerState(job.stateSnapshot),
    selection: cloneDisplaySelection(job.selection) ?? job.selection,
    channelRecognitionSettings: job.channelRecognitionSettings
      ? cloneChannelRecognitionSettings(job.channelRecognitionSettings)
      : undefined,
    channelRecognitionNameRules: job.channelRecognitionNameRules
      ? cloneChannelRecognitionNameRules(job.channelRecognitionNameRules)
      : undefined
  };
}

async function resolveChannelThumbnailPreview(args: ChannelThumbnailPreviewArgs): Promise<ThumbnailPreviewOptions | null> {
  const stokesDefaults = getStokesDisplayColormapDefault(args.selection);
  if (!stokesDefaults || !args.colormapRegistry) {
    return null;
  }

  const colormapId = args.findColormapIdByLabel(args.colormapRegistry, stokesDefaults.colormapLabel);
  if (!colormapId) {
    return null;
  }

  let colormapLut: ColormapLut | null = null;
  try {
    colormapLut = await args.loadColormapLut(args.colormapRegistry, colormapId, args.abortSignal);
  } catch {
    return null;
  }

  return {
    visualizationMode: 'colormap',
    colormapRange: cloneDisplayLuminanceRange(stokesDefaults.range),
    colormapLut,
    colormapReversed: false,
    stokesDegreeModulation: { ...args.stateSnapshot.stokesDegreeModulation },
    stokesAolpDegreeModulationMode: args.stateSnapshot.stokesAolpDegreeModulationMode,
    stokesAolpDegreeModulationGamma: args.stateSnapshot.stokesAolpDegreeModulationGamma,
    maskInvalidStokesVectors: args.maskInvalidStokesVectors,
    spectralRgbGroupingEnabled: args.spectralRgbGroupingEnabled
  };
}
