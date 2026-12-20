import type {
  DisplaySelection as DisplaySelectionModel,
  StokesAolpDegreeModulationMode,
  StokesDegreeModulationState
} from './display-model';
import type { ChannelStorage, FiniteValueRange } from './channel-storage';
import type { ChannelRecognitionSettings } from './channel-recognition-settings';
import type { ChannelRecognitionNameRules } from './channel-recognition-name-rules';
import type { ViewerBackgroundId } from './viewer-background-settings';
import type { EnvironmentSphereMaterial } from './environment-sphere-material';

export type VisualizationMode = 'rgb' | 'colormap';
export type ColormapRangeMode = 'alwaysAuto' | 'oneTime';
export type ViewerMode = 'image' | 'panorama' | '3d';
export type PanoramaDisplayMode = 'image' | 'environmentLighting';
export type PanoramaLightingMethod = 'pathTracing';
export type OpenedImageDropPlacement = 'before' | 'after';
export type ViewerKeyboardNavigationDirection = 'up' | 'left' | 'down' | 'right';
export type ViewerKeyboardZoomDirection = 'in' | 'out';

export interface ViewerKeyboardNavigationInput {
  up: boolean;
  left: boolean;
  down: boolean;
  right: boolean;
}

export interface ViewerKeyboardZoomInput {
  zoomIn: boolean;
  zoomOut: boolean;
}

export type PanoramaKeyboardOrbitDirection = ViewerKeyboardNavigationDirection;
export type PanoramaKeyboardOrbitInput = ViewerKeyboardNavigationInput;
export type ThreeDKeyboardOrbitDirection = ViewerKeyboardNavigationDirection;
export type ThreeDKeyboardOrbitInput = ViewerKeyboardNavigationInput;

export type {
  ChannelMonoSelection,
  ChannelRgbSelection,
  ChannelSelection,
  DisplaySelection,
  MuellerMatrixSelection,
  StokesAngleParameter,
  StokesAngleSelection,
  StokesAolpDegreeModulationMode,
  StokesDegreeModulationParameter,
  StokesDegreeModulationState,
  StokesParameter,
  StokesScalarParameter,
  StokesScalarSelection,
  StokesSelection,
  SpectralRgbSelection,
  StokesSource
} from './display-model';

export interface DisplayLuminanceRange {
  min: number;
  max: number;
}

export interface ImagePixel {
  ix: number;
  iy: number;
}

export interface ImageRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ImageRoi {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export type RoiAdjustmentHandle =
  | 'move'
  | 'edge-n'
  | 'edge-e'
  | 'edge-s'
  | 'edge-w'
  | 'corner-nw'
  | 'corner-ne'
  | 'corner-se'
  | 'corner-sw';

export interface ViewerRoiInteractionState {
  hoverHandle: RoiAdjustmentHandle | null;
  activeHandle: RoiAdjustmentHandle | null;
}

export interface StatsChannelSummary {
  label: string;
  min: number | null;
  mean: number | null;
  max: number | null;
  validPixelCount: number;
  nanPixelCount: number;
  negativeInfinityPixelCount: number;
  positiveInfinityPixelCount: number;
}

export type RoiStatsChannelSummary = StatsChannelSummary;
export type ImageStatsChannelSummary = StatsChannelSummary;

export interface RoiStats {
  roi: ImageRoi;
  width: number;
  height: number;
  pixelCount: number;
  channels: RoiStatsChannelSummary[];
}

export interface ImageStats {
  width: number;
  height: number;
  pixelCount: number;
  channels: ImageStatsChannelSummary[];
}

export interface DecodedLayer {
  name: string | null;
  channelNames: string[];
  channelStorage: ChannelStorage;
  analysis: DecodedLayerAnalysis;
  metadata?: ExrMetadataEntry[];
}

export interface DecodedLayerAnalysis {
  displayLuminanceRangeBySelectionKey: Record<string, DisplayLuminanceRange | null>;
  finiteRangeByChannel: Record<string, FiniteValueRange | null>;
}

export interface DecodedExrImage {
  width: number;
  height: number;
  layers: DecodedLayer[];
}

export interface ExrMetadataEntry {
  key: string;
  label: string;
  value: string;
}

export interface ViewerViewState {
  zoom: number;
  panX: number;
  panY: number;
  panoramaYawDeg: number;
  panoramaPitchDeg: number;
  panoramaHfovDeg: number;
  depthYawDeg: number;
  depthPitchDeg: number;
  depthZoom: number;
  depthTargetX: number;
  depthTargetY: number;
  depthTargetZ: number;
}

export interface ViewerSessionState extends ViewerViewState {
  exposureEv: number;
  channelThumbnailExposureEv: number;
  displayGamma: number;
  channelThumbnailDisplayGamma: number;
  viewerMode: ViewerMode;
  panoramaDisplayMode?: PanoramaDisplayMode;
  panoramaLightingMethod?: PanoramaLightingMethod;
  pathTracingMaxSamples?: number;
  environmentSphereMaterial: EnvironmentSphereMaterial;
  visualizationMode: VisualizationMode;
  activeColormapId: string | null;
  colormapExposureEv: number;
  colormapGamma: number;
  colormapRange: DisplayLuminanceRange | null;
  colormapRangeMode: ColormapRangeMode;
  colormapZeroCentered: boolean;
  colormapReversed: boolean;
  stokesDegreeModulation: StokesDegreeModulationState;
  stokesAolpDegreeModulationMode: StokesAolpDegreeModulationMode;
  stokesAolpDegreeModulationGamma: number;
  activeLayer: number;
  displaySelection: DisplaySelectionModel | null;
  depthChannel: string | null;
  depthFocalLengthPx: number | null;
  depthPointSizePx: number;
  lockedPixel: ImagePixel | null;
  roi: ImageRoi | null;
}

export interface ViewerInteractionState {
  view: ViewerViewState;
  hoveredPixel: ImagePixel | null;
  draftRoi: ImageRoi | null;
  roiInteraction: ViewerRoiInteractionState;
}

export interface ViewerRenderState extends ViewerSessionState {
  viewerBackground?: ViewerBackgroundId;
  maskInvalidStokesVectors?: boolean;
  spectralRgbGroupingEnabled?: boolean;
  channelRecognitionSettings?: ChannelRecognitionSettings;
  channelRecognitionNameRules?: ChannelRecognitionNameRules;
  invalidValueWarningEnabled?: boolean;
  invalidValueWarningPhase?: number;
  hoveredPixel: ImagePixel | null;
  draftRoi: ImageRoi | null;
  roiInteraction: ViewerRoiInteractionState;
}

export type ViewerState = ViewerRenderState;

export interface DisplayChannelMapping {
  displayR: string;
  displayG: string;
  displayB: string | null;
  displayA?: string | null;
}

export interface PixelSample {
  x: number;
  y: number;
  values: Record<string, number>;
}

export type SessionSource =
  | {
      kind: 'url';
      url: string;
    }
  | {
      kind: 'file';
      file: File;
    }
  | {
      kind: 'path';
      grantId: string;
      path: string;
      filename: string;
      displayPath?: string;
      relativePath?: string;
      fileSizeBytes: number;
    };

export interface OpenedImageSession {
  id: string;
  filename: string;
  displayName: string;
  displayNameIsCustom?: boolean;
  fileSizeBytes: number | null;
  source: SessionSource;
  decoded: DecodedExrImage;
  state: ViewerSessionState;
}

export type PendingOpenedImageStatus = 'loading' | 'waitingForMemory' | 'pausedMemoryPressure';

export interface PendingOpenedImageReservation {
  id: string;
  filename: string;
  displayName: string;
  displayNameIsCustom?: boolean;
  fileSizeBytes: number | null;
  source: SessionSource;
  loadStatus?: PendingOpenedImageStatus;
  retryable?: boolean;
}

export interface ViewportInfo {
  width: number;
  height: number;
}

export interface ViewportInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface ViewportRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ExportImageFormat = 'png';
export type ExportColormapFormat = 'png';
export type ExportColormapOrientation = 'horizontal' | 'vertical';
export type CopyImageScale = 0.25 | 0.5 | 1 | 2 | 4;
export type PngCompressionLevel = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export const DEFAULT_PNG_COMPRESSION_LEVEL: PngCompressionLevel = 9;

export interface PngExportOptions {
  pngCompressionLevel?: PngCompressionLevel;
}

export interface ScreenshotReproductionMetadataExportOptions {
  includeReproductionMetadata?: boolean;
  includeSourceLocation?: boolean;
}

export interface ExportImageScreenshotRegion {
  coordinateSpace: 'image';
  imageRect: ImageRect;
  outputWidth: number;
  outputHeight: number;
}

export interface ExportViewportScreenshotRegion {
  coordinateSpace: 'viewport';
  rect: ViewportRect;
  sourceViewport: ViewportInfo;
  outputWidth: number;
  outputHeight: number;
}

export type ExportScreenshotRegion = ExportImageScreenshotRegion | ExportViewportScreenshotRegion;

export type ExportScreenshotRegionItem = ExportScreenshotRegion & {
  id: string;
  label: string;
  index: number;
  count: number;
};

export interface ExportFullImageRequest extends PngExportOptions {
  filename: string;
  format: ExportImageFormat;
  mode?: 'image';
}

export type ExportScreenshotRequest =
  ExportScreenshotRegion &
  PngExportOptions &
  ScreenshotReproductionMetadataExportOptions & {
  filename: string;
  format: ExportImageFormat;
  mode: 'screenshot';
};

export interface ExportComparisonOptions {
  mode: 'comparison';
  includePaneLabels: boolean;
}

export interface ExportComparisonRequest extends ExportComparisonOptions, PngExportOptions {
  filename: string;
  format: ExportImageFormat;
}

export type ExportImageRequest = ExportFullImageRequest | ExportScreenshotRequest | ExportComparisonRequest;

export interface ExportScreenshotRegionsRequest
  extends PngExportOptions,
    ScreenshotReproductionMetadataExportOptions {
  archiveFilename: string;
  baseFilename: string;
  format: 'png-zip';
  mode: 'screenshot-regions';
  outputScale: number;
  regions: ExportScreenshotRegionItem[];
}

export type ExportImagePreviewRequest =
  | ExportComparisonOptions
  | { mode?: 'image' }
  | ({ mode: 'screenshot' } & ExportScreenshotRegion);

export interface ExportImageBatchBaseRequest {
  sessionId: string;
  activeLayer: number;
  displaySelection: DisplaySelectionModel;
  channelLabel: string;
}

export type ExportImageBatchPreviewRequest =
  ExportImageBatchBaseRequest &
  (
    | { mode?: 'image' }
    | ({ mode: 'screenshot' } & ExportScreenshotRegion)
  );

export type ExportImageBatchEntryRequest = ExportImageBatchPreviewRequest & {
  outputFilename: string;
  screenshotRegionIndex?: number;
  screenshotRegionLabel?: string;
  screenshotRegionCount?: number;
};

export interface ExportImageBatchRequest extends PngExportOptions, ScreenshotReproductionMetadataExportOptions {
  archiveFilename: string;
  entries: ExportImageBatchEntryRequest[];
  format: 'png-zip';
}

export type ExportProgressStage = 'preparing' | 'rendering' | 'encoding' | 'packaging';

export interface ExportProgressUpdate {
  completed: number;
  total: number;
  stage: ExportProgressStage;
  currentFilename?: string;
  indeterminate?: boolean;
}

export interface ExportColormapRequest extends PngExportOptions {
  colormapId: string;
  width: number;
  height: number;
  orientation: ExportColormapOrientation;
  filename: string;
  format: ExportColormapFormat;
}

export interface ExportColormapPreviewRequest {
  colormapId: string;
  width: number;
  height: number;
  orientation: ExportColormapOrientation;
}

export type ExportImageTarget =
  | { filename: string; kind: 'comparison' }
  | {
      filename: string;
      kind?: 'image';
    }
  | ({
      filename: string;
      kind: 'screenshot';
    } & (
      | Pick<ExportImageScreenshotRegion, 'coordinateSpace' | 'imageRect'>
      | Pick<ExportViewportScreenshotRegion, 'coordinateSpace' | 'rect' | 'sourceViewport'>
    ) &
      Partial<Pick<ExportScreenshotRegion, 'outputWidth' | 'outputHeight'>>)
  | {
      filename: string;
      baseFilename: string;
      kind: 'screenshot-regions';
      regions: ExportScreenshotRegionItem[];
      outputScale?: number;
    };

export interface ExportImageBatchChannelTarget {
  value: string;
  label: string;
  selectionKey: string;
  selection: DisplaySelectionModel;
  swatches: string[];
  mergedOrder: number | null;
  splitOrder: number | null;
}

export interface ExportImageBatchFileTarget {
  sessionId: string;
  filename: string;
  label: string;
  sourcePath: string;
  thumbnailDataUrl: string | null;
  activeLayer: number;
  displaySelection: DisplaySelectionModel | null;
  channels: ExportImageBatchChannelTarget[];
}

export interface ExportImageBatchTarget {
  archiveFilename: string;
  activeSessionId: string | null;
  files: ExportImageBatchFileTarget[];
}
