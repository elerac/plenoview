import type { ExposureRange } from '../exposure-settings';
import type { ChannelViewThumbnailItem } from '../channel-view-items';
import type { ImageDownloadProgress } from '../download-image';
import type { AsyncResource, ViewerError } from '../async-resource';
import type { AutoExposureResult } from '../analysis/auto-exposure';
import type { ColormapLut, ColormapRegistry } from '../colormaps';
import type { ChannelRecognitionSettingId, ChannelRecognitionSettings } from '../channel-recognition-settings';
import type { ChannelRecognitionNameRules } from '../channel-recognition-name-rules';
import type { ViewerBackgroundId } from '../viewer-background-settings';
import type { ProbeColorPreview } from '../probe';
import type {
  EnvironmentSphereMaterial,
  EnvironmentSphereMaterialPatch
} from '../environment-sphere-material';
import type { SpectralChannel, SpectralPlotPoint } from '../spectral';
import type {
  DecodedLayer,
  DisplayLuminanceRange,
  ExportImageBatchTarget,
  ExrMetadataEntry,
  ImageStats,
  ImageRoi,
  OpenedImageDropPlacement,
  OpenedImageSession,
  PendingOpenedImageReservation,
  PendingOpenedImageStatus,
  PixelSample,
  RoiStats,
  StokesAolpDegreeModulationMode,
  ViewportInsets,
  ViewportInfo,
  ViewerInteractionState,
  ViewerRenderState,
  ViewerSessionState,
  ViewerViewState
} from '../types';
import type {
  StokesColormapDefaultGroup,
  StokesColormapDefaultSetting,
  StokesColormapDefaultSettings,
  StokesParameterVisibilitySettings
} from '../stokes';
import type {
  ViewerPaneAction,
  ViewerPaneLayoutState,
  ViewerPanePath,
  ViewerPaneSplitOrientation
} from '../viewer-pane-layout';

export interface RestorableVisualizationState {
  visualizationMode: ViewerSessionState['visualizationMode'];
  activeColormapId: ViewerSessionState['activeColormapId'];
  colormapExposureEv: number;
  colormapGamma: number;
  colormapRange: DisplayLuminanceRange | null;
  colormapRangeMode: ViewerSessionState['colormapRangeMode'];
  colormapZeroCentered: boolean;
  colormapReversed: boolean;
}

export interface PendingColormapActivation {
  sessionId: string;
  activeLayer: number;
  displaySelection: ViewerSessionState['displaySelection'];
}

export interface ProbeReadoutModel {
  mode: 'Hover' | 'Locked';
  sample: PixelSample | null;
  colorPreview: ProbeColorPreview | null;
  imageSize: { width: number; height: number } | null;
}

export interface SpectralPlotReadoutModel {
  visible: boolean;
  mode: 'Hover' | 'Locked';
  pixel: { x: number; y: number } | null;
  imageSize: { width: number; height: number } | null;
  channels: SpectralChannel[];
  points: SpectralPlotPoint[];
  yAxis: {
    range: DisplayLuminanceRange;
    zeroCentered: boolean;
  } | null;
}

export interface RoiReadoutModel {
  roi: ImageRoi | null;
  stats: RoiStats | null;
}

export interface ImageStatsReadoutModel {
  hasActiveImage: boolean;
  isLoading: boolean;
  stats: ImageStats | null;
}

export interface ViewerStateReadoutModel {
  hasActiveImage: boolean;
  viewerMode: ViewerSessionState['viewerMode'];
  panoramaDisplayMode?: NonNullable<ViewerSessionState['panoramaDisplayMode']>;
  panoramaLightingMethod?: NonNullable<ViewerSessionState['panoramaLightingMethod']>;
  pathTracingMaxSamples?: number;
  environmentSphereMaterial?: EnvironmentSphereMaterial;
  view: Pick<
    ViewerViewState,
    'zoom' | 'panX' | 'panY' | 'panoramaYawDeg' | 'panoramaPitchDeg' | 'panoramaHfovDeg'
  > & Partial<Pick<
    ViewerViewState,
    'depthYawDeg' | 'depthPitchDeg' | 'depthZoom' | 'depthTargetX' | 'depthTargetY' | 'depthTargetZ'
  >>;
  depth?: {
    channel: string | null;
    sourceKind?: 'scalarDepth' | 'xyzPosition' | null;
    channelOptions: Array<{ value: string; label: string }>;
    focalLengthPx: number | null;
    resolvedFocalLengthPx: number | null;
    pointSizePx: number;
  };
}

export interface ViewerOpenedImageOption {
  id: string;
  label: string;
  displayNameIsCustom?: boolean;
  sizeBytes: number | null;
  sourceDetail: string;
  metadata: ExrMetadataEntry[] | null;
  thumbnailDataUrl: string | null;
  thumbnailAspectRatio: number | null;
  thumbnailLoading: boolean;
  selectable: boolean;
  loadStatus?: PendingOpenedImageStatus;
  statusText?: string;
  retryable?: boolean;
}

export type ViewerChannelThumbnailItem = ChannelViewThumbnailItem;

export interface ViewerLayerOption {
  index: number;
  label: string;
  channelCount: number;
}

export interface StokesDegreeModulationControlModel {
  label: string;
  enabled: boolean;
  showAolpMode: boolean;
  aolpMode: StokesAolpDegreeModulationMode;
  aolpGamma: number;
}

export interface ViewerResourceTarget {
  sessionId: string;
  activeLayer: number;
  visualizationMode: ViewerSessionState['visualizationMode'];
  displaySelection: ViewerSessionState['displaySelection'];
  maskInvalidStokesVectors: boolean;
  spectralRgbGroupingEnabled: boolean;
  channelRecognitionSettings: ChannelRecognitionSettings;
  channelRecognitionNameRules: ChannelRecognitionNameRules;
  decodedRef: OpenedImageSession['decoded'];
}

export interface ViewerDisplayRangeRequest extends ViewerResourceTarget {
  requestKey: string;
}

export interface ViewerAutoExposureRequest extends ViewerResourceTarget {
  requestKey: string;
  percentile: number;
  source: 'rgbAbsMax';
}

export interface ViewerImageStatsRequest extends ViewerResourceTarget {
  requestKey: string;
}

export interface ViewerPaneRenderSource {
  path: ViewerPanePath;
  active: boolean;
  session: OpenedImageSession;
  activeLayer: number;
  layer: DecodedLayer;
  renderState: ViewerRenderState;
  colormapLut: ColormapLut | null;
}

export interface ViewerAppState {
  sessionState: ViewerSessionState;
  interactionState: ViewerInteractionState;
  sessions: OpenedImageSession[];
  pendingOpenedImages: PendingOpenedImageReservation[];
  activeSessionId: string | null;
  errorMessage: string | null;
  isLoading: boolean;
  downloadProgress: ImageDownloadProgress | null;
  colormapRegistry: ColormapRegistry | null;
  defaultColormapId: string;
  colormapLutResource: AsyncResource<ColormapLut>;
  colormapLutsById: Record<string, AsyncResource<ColormapLut>>;
  displayRangeResource: AsyncResource<DisplayLuminanceRange | null>;
  imageStatsResource: AsyncResource<ImageStats | null>;
  autoExposureResource: AsyncResource<AutoExposureResult | null>;
  pendingColormapActivation: PendingColormapActivation | null;
  pendingSelectionTransitionRequestId: number | null;
  thumbnailsBySessionId: Record<string, AsyncResource<string | null>>;
  channelThumbnailsByRequestKey: Record<string, AsyncResource<string | null>>;
  channelThumbnailLatestRequestKeyByContextKey: Record<string, string>;
  stokesDisplayRestoreStates: Record<string, RestorableVisualizationState>;
  stokesColormapDefaults: StokesColormapDefaultSettings;
  stokesParameterVisibility: StokesParameterVisibilitySettings;
  channelRecognitionSettings: ChannelRecognitionSettings;
  channelRecognitionNameRules: ChannelRecognitionNameRules;
  viewerBackground: ViewerBackgroundId;
  maskInvalidStokesVectors: boolean;
  spectralRgbGroupingEnabled: boolean;
  invalidValueWarningEnabled: boolean;
  autoFitImageOnSelect: boolean;
  autoExposureEnabled: boolean;
  autoExposurePercentile: number;
  exposureRange: ExposureRange;
  rulersVisible: boolean;
  viewerPaneLayout: ViewerPaneLayoutState;
  paneViews: Record<string, ViewerSessionState>;
  paneStokesRestores: Record<string, RestorableVisualizationState>;
}

export type ViewerIntent =
  | { type: 'errorSet'; message: string | null }
  | { type: 'loadingSet'; loading: boolean }
  | { type: 'downloadProgressSet'; progress: ImageDownloadProgress | null }
  | { type: 'autoFitImageOnSelectSet'; enabled: boolean }
  | { type: 'autoExposureSet'; enabled: boolean }
  | { type: 'autoExposurePercentileSet'; percentile: number }
  | { type: 'exposureRangeSet'; range: ExposureRange }
  | { type: 'rulersVisibleSet'; enabled: boolean }
  | { type: 'viewerPaneReset' }
  | { type: 'viewerPaneAction'; action: ViewerPaneAction }
  | { type: 'viewerPaneActivated'; path: ViewerPanePath }
  | { type: 'viewerPaneSplit'; orientation: ViewerPaneSplitOrientation }
  | { type: 'colormapRegistryResolved'; registry: ColormapRegistry }
  | { type: 'colormapLoadStarted'; requestId: number; colormapId: string }
  | { type: 'colormapLoadResolved'; requestId: number | null; colormapId: string; lut: ColormapLut }
  | { type: 'colormapLoadFailed'; requestId: number; colormapId: string; error: ViewerError | Error | string }
  | { type: 'displaySelectionTransitionStarted'; requestId: number }
  | { type: 'displaySelectionTransitionFinished'; requestId: number }
  | { type: 'exposureSet'; exposureEv: number }
  | { type: 'exposureCommitted' }
  | { type: 'displayGammaSet'; displayGamma: number }
  | { type: 'displayGammaCommitted' }
  | { type: 'colormapExposureSet'; exposureEv: number }
  | { type: 'colormapGammaSet'; gamma: number }
  | { type: 'viewerModeSet'; viewerMode: ViewerSessionState['viewerMode'] }
  | { type: 'panoramaDisplayModeSet'; panoramaDisplayMode: NonNullable<ViewerSessionState['panoramaDisplayMode']> }
  | { type: 'panoramaLightingMethodSet'; panoramaLightingMethod: NonNullable<ViewerSessionState['panoramaLightingMethod']> }
  | { type: 'pathTracingMaxSamplesSet'; pathTracingMaxSamples: number }
  | { type: 'environmentSphereMaterialEdited'; patch: EnvironmentSphereMaterialPatch }
  | { type: 'activeLayerSet'; activeLayer: number }
  | {
      type: 'displaySelectionSet';
      displaySelection: ViewerSessionState['displaySelection'];
      restoreState?: RestorableVisualizationState | null;
    }
  | { type: 'visualizationModeRequested'; visualizationMode: ViewerSessionState['visualizationMode'] }
  | { type: 'activeColormapSet'; colormapId: ViewerSessionState['activeColormapId']; applyDivergingDefault?: boolean }
  | { type: 'colormapRangeSet'; range: DisplayLuminanceRange }
  | { type: 'colormapAutoRangeToggled' }
  | { type: 'colormapRangeReset' }
  | { type: 'colormapZeroCenteredToggled' }
  | { type: 'colormapReverseToggled' }
  | { type: 'stokesDegreeModulationToggled' }
  | { type: 'stokesAolpDegreeModulationModeSet'; mode: StokesAolpDegreeModulationMode }
  | { type: 'stokesAolpDegreeModulationGammaSet'; gamma: number }
  | { type: 'stokesColormapDefaultsSet'; settings: StokesColormapDefaultSettings }
  | { type: 'stokesColormapDefaultSettingSet'; group: StokesColormapDefaultGroup; setting: StokesColormapDefaultSetting }
  | { type: 'stokesActiveColormapDefaultApplied'; setting: StokesColormapDefaultSetting }
  | { type: 'stokesColormapDefaultsReset' }
  | { type: 'stokesParameterVisibilitySet'; settings: StokesParameterVisibilitySettings }
  | { type: 'stokesParameterVisibilityGroupSet'; group: StokesColormapDefaultGroup; enabled: boolean }
  | { type: 'stokesParameterVisibilityReset' }
  | { type: 'channelRecognitionSettingsSet'; settings: ChannelRecognitionSettings }
  | { type: 'channelRecognitionSettingsGroupSet'; id: ChannelRecognitionSettingId; enabled: boolean }
  | { type: 'channelRecognitionSettingsReset' }
  | { type: 'channelRecognitionNameRulesSet'; rules: ChannelRecognitionNameRules }
  | { type: 'channelRecognitionNameRulesReset' }
  | { type: 'viewerBackgroundSet'; background: ViewerBackgroundId }
  | { type: 'maskInvalidStokesVectorsSet'; enabled: boolean }
  | { type: 'spectralRgbGroupingSet'; enabled: boolean }
  | { type: 'invalidValueWarningSet'; enabled: boolean }
  | { type: 'lockedPixelSet'; pixel: ViewerSessionState['lockedPixel'] }
  | { type: 'lockedPixelToggled'; pixel: ViewerSessionState['lockedPixel'] }
  | { type: 'roiSet'; roi: ViewerSessionState['roi'] }
  | { type: 'viewerStateEdited'; patch: Partial<ViewerViewState> }
  | {
      type: 'depthSettingsEdited';
      patch: Partial<Pick<ViewerSessionState, 'depthChannel' | 'depthFocalLengthPx' | 'depthPointSizePx'>>;
    }
  | { type: 'interactionStatePublished'; interactionState: ViewerInteractionState }
  | { type: 'viewStateCommitted'; view: Partial<ViewerViewState> }
  | { type: 'pendingOpenedImagesReserved'; reservations: PendingOpenedImageReservation[] }
  | {
      type: 'pendingOpenedImageStatusChanged';
      sessionId: string;
      loadStatus: PendingOpenedImageStatus;
      retryable?: boolean;
    }
  | { type: 'pendingOpenedImagesCleared'; sessionIds?: string[] }
  | { type: 'sessionLoaded'; session: OpenedImageSession; activate?: boolean }
  | { type: 'sessionReloaded'; sessionId: string; session: OpenedImageSession }
  | { type: 'sessionDisplayNameChanged'; sessionId: string; displayName: string }
  | {
      type: 'activeSessionSwitched';
      sessionId: string;
      panePath?: ViewerPanePath;
      viewport?: ViewportInfo;
      fitInsets?: ViewportInsets;
    }
  | {
      type: 'viewerPaneSessionAssigned';
      sessionId: string;
      panePath: ViewerPanePath;
    }
  | {
      type: 'sessionsReordered';
      draggedSessionId: string;
      targetSessionId: string;
      placement: OpenedImageDropPlacement;
    }
  | { type: 'sessionClosed'; sessionId: string }
  | { type: 'allSessionsClosed' }
  | { type: 'activeSessionReset'; viewport: ViewportInfo; fitInsets?: ViewportInsets }
  | { type: 'activeSessionViewReset'; viewport: ViewportInfo; fitInsets?: ViewportInsets }
  | { type: 'activeSessionDisplayReset' }
  | { type: 'activeSessionFitToViewport'; viewport: ViewportInfo; fitInsets?: ViewportInsets }
  | { type: 'thumbnailRequested'; sessionId: string; token: number }
  | { type: 'thumbnailReady'; sessionId: string; token: number; thumbnailDataUrl: string | null }
  | {
      type: 'channelThumbnailsRequested';
      requests: Array<{ requestKey: string; token: number }>;
    }
  | {
      type: 'channelThumbnailReady';
      sessionId: string;
      requestKey: string;
      contextKey: string;
      token: number;
      thumbnailDataUrl: string | null;
    }
  | { type: 'displayRangeRequestStarted'; requestId: number; requestKey: string }
  | { type: 'imageStatsRequestStarted'; requestId: number; requestKey: string }
  | { type: 'autoExposureRequestStarted'; requestId: number; requestKey: string }
  | {
      type: 'displayLuminanceRangeResolved';
      requestId: number | null;
      requestKey: string;
      sessionId: string;
      activeLayer: number;
      displaySelection: ViewerSessionState['displaySelection'];
      displayLuminanceRange: DisplayLuminanceRange | null;
    }
  | {
      type: 'imageStatsResolved';
      requestId: number | null;
      requestKey: string;
      sessionId: string;
      activeLayer: number;
      visualizationMode: ViewerSessionState['visualizationMode'];
      displaySelection: ViewerSessionState['displaySelection'];
      imageStats: ImageStats | null;
    }
  | {
      type: 'autoExposurePreviewResolved';
      requestId: number;
      requestKey: string;
      sessionId: string;
      activeLayer: number;
      visualizationMode: ViewerSessionState['visualizationMode'];
      displaySelection: ViewerSessionState['displaySelection'];
      autoExposure: AutoExposureResult | null;
    }
  | {
      type: 'autoExposureResolved';
      requestId: number | null;
      requestKey: string;
      sessionId: string;
      activeLayer: number;
      visualizationMode: ViewerSessionState['visualizationMode'];
      displaySelection: ViewerSessionState['displaySelection'];
      autoExposure: AutoExposureResult | null;
    };

export interface ViewerStateTransition {
  previousState: ViewerAppState;
  state: ViewerAppState;
  intent: ViewerIntent;
}

export interface ViewerUiSnapshot {
  errorMessage: string | null;
  isLoading: boolean;
  downloadProgress: ImageDownloadProgress | null;
  isViewerLoadBlocked: boolean;
  isDisplayBusy: boolean;
  isDisplayOverlayLoading: boolean;
  autoFitImageOnSelect: boolean;
  autoExposureEnabled: boolean;
  exposureRange: ExposureRange;
  rulersVisible: boolean;
  activeSessionId: string | null;
  openedImageOptions: ViewerOpenedImageOption[];
  exportTarget: { filename: string } | null;
  exportBatchTarget: ExportImageBatchTarget | null;
  exposureEv: number;
  displayGamma: number;
  colormapExposureEv: number;
  colormapGamma: number;
  viewerMode: ViewerSessionState['viewerMode'];
  panoramaDisplayMode: NonNullable<ViewerSessionState['panoramaDisplayMode']>;
  panoramaLightingMethod: NonNullable<ViewerSessionState['panoramaLightingMethod']>;
  pathTracingMaxSamples: number;
  environmentSphereMaterial?: EnvironmentSphereMaterial;
  threeDModeAvailable?: boolean;
  visualizationMode: ViewerSessionState['visualizationMode'];
  stokesDegreeModulationControl: StokesDegreeModulationControlModel | null;
  stokesColormapDefaults: StokesColormapDefaultSettings;
  stokesParameterVisibility: StokesParameterVisibilitySettings;
  channelRecognitionSettings: ChannelRecognitionSettings;
  channelRecognitionNameRules: ChannelRecognitionNameRules;
  viewerBackground: ViewerBackgroundId;
  maskInvalidStokesVectors: boolean;
  spectralRgbGroupingEnabled: boolean;
  invalidValueWarningEnabled: boolean;
  activeColormapId: ViewerSessionState['activeColormapId'];
  defaultColormapId: string;
  activeColormapLut: ColormapLut | null;
  colormapOptions: Array<{ id: string; label: string }>;
  colormapRange: DisplayLuminanceRange | null;
  activeDisplayLuminanceRange: DisplayLuminanceRange | null;
  isColormapAutoRange: boolean;
  colormapZeroCentered: boolean;
  colormapReversed: boolean;
  layerOptions: ViewerLayerOption[];
  activeLayer: number;
  metadata: ExrMetadataEntry[] | null;
  displaySelection: ViewerSessionState['displaySelection'];
  rgbGroupChannelNames: string[];
  channelThumbnailItems: ViewerChannelThumbnailItem[];
  shouldClearImageBrowserPanels: boolean;
  viewerPaneLayout: ViewerPaneLayoutState;
}

export interface ViewerUiTransition extends ViewerStateTransition {
  previousSnapshot: ViewerUiSnapshot;
  snapshot: ViewerUiSnapshot;
  invalidation: number;
}

export interface ViewerRenderSnapshot {
  activeSession: OpenedImageSession | null;
  activeLayer: DecodedLayer | null;
  renderState: ViewerRenderState;
  paneRenderSources: ViewerPaneRenderSource[];
  activeColormapLut: ColormapLut | null;
  probeReadout: ProbeReadoutModel;
  spectralPlotReadout: SpectralPlotReadoutModel;
  roiReadout: RoiReadoutModel;
  viewerStateReadout: ViewerStateReadoutModel;
  imageStatsReadout: ImageStatsReadoutModel;
  resourceTarget: ViewerResourceTarget | null;
  displayRangeRequest: ViewerDisplayRangeRequest | null;
  imageStatsRequest: ViewerImageStatsRequest | null;
  autoExposureRequest: ViewerAutoExposureRequest | null;
  rulersVisible: boolean;
  viewerPaneLayout: ViewerPaneLayoutState;
}

export interface ViewerRenderTransition extends ViewerStateTransition {
  previousSnapshot: ViewerRenderSnapshot;
  snapshot: ViewerRenderSnapshot;
  invalidation: number;
}
