import type { ChannelThumbnailOptionItem } from './viewer-ui';
import type { ImageDownloadProgress } from '../download-image';
import type { ColormapLut } from '../colormaps';
import type {
  DisplayLuminanceRange,
  DisplaySelection,
  ExrMetadataEntry,
  ExportImageBatchTarget,
  ExportImageTarget,
  ImageRoi,
  PixelSample,
  RoiStats,
  StokesAolpDegreeModulationMode,
  VisualizationMode,
  ViewerMode,
  PanoramaDisplayMode,
  PanoramaLightingMethod,
  ViewportRect
} from '../types';
import type { ProbeColorPreview } from '../probe';
import type {
  ImageStatsReadoutModel,
  SpectralPlotReadoutModel,
  ViewerLayerOption,
  ViewerOpenedImageOption,
  ViewerStateReadoutModel
} from '../app/viewer-app-types';
import type {
  StokesColormapDefaultSettings,
  StokesParameterVisibilitySettings
} from '../stokes';
import type { ChannelRecognitionSettings } from '../channel-recognition-settings';
import type { ChannelRecognitionNameRules } from '../channel-recognition-name-rules';
import type {
  ViewerPaneLabels,
  ViewerPaneLayoutState,
  ViewerPaneRenderInfo
} from '../viewer-pane-layout';
import type { ViewportClientRect } from '../interaction/image-geometry';
import type {
  ScreenshotSelectionHandle,
  ScreenshotSelectionSnapGuide
} from '../interaction/screenshot-selection';
import type { Disposable } from '../lifecycle';
import type { DesktopCommandId } from '../platform';
import type { ViewerBackgroundId } from '../viewer-background-settings';
import type { ExposureRange } from '../exposure-settings';
import type { DisplayCacheBudgetPreference } from '../display-cache';
import type { MemoryUsageSnapshot } from '../memory/memory-accounting';

export interface ScreenshotSelectionInteractionState {
  active: boolean;
  rect: ViewportRect | null;
  activeRegionId: string | null;
  regions: Array<{ id: string; rect: ViewportRect }>;
}

export interface ViewerRuntimeUi extends Disposable {
  readonly probeEnabled?: boolean;
  readonly roiMeasurementActive?: boolean;
  finishRoiMeasurement?(): void;
  readonly viewerContainer: HTMLElement;
  readonly glCanvas: HTMLCanvasElement;
  readonly overlayCanvas: HTMLCanvasElement;
  readonly probeOverlayCanvas: HTMLCanvasElement;
  readonly rulerOverlaySvg: SVGSVGElement;
  readonly rulerLabelOverlay: HTMLElement;

  setError(message: string | null): void;
  setLoading(loading: boolean, viewerBlocked?: boolean, downloadProgress?: ImageDownloadProgress | null): void;
  setRgbViewLoading(displayBusy: boolean, overlayLoading?: boolean): void;
  setDeferredLoad?(handler: (() => void | Promise<void>) | null): void;
  setDisplayCacheBudget(preference: DisplayCacheBudgetPreference, resolvedBudgetMb: number): void;
  setDisplayCacheUsage(snapshot: MemoryUsageSnapshot, budgetBytes: number): void;

  setViewerViewportRect(rect: ViewportClientRect): void;
  setViewerPaneLabels?(labels: ViewerPaneLabels): void;
  setViewerPaneLayout(layout: ViewerPaneLayoutState): void;
  getViewerPaneRenderInfos(): ViewerPaneRenderInfo[];
  getActiveViewerPane(): ViewerPaneRenderInfo;
  resolveViewerPaneAtPoint(point: { x: number; y: number }): ViewerPaneRenderInfo | null;

  getScreenshotSelectionInteractionState(): ScreenshotSelectionInteractionState;
  setScreenshotSelectionRect(
    rect: ViewportRect,
    options?: { squareSnapped?: boolean; snapGuide?: ScreenshotSelectionSnapGuide }
  ): void;
  setScreenshotSelectionActiveRegion(regionId: string): void;
  setScreenshotSelectionSnapGuide(guide: ScreenshotSelectionSnapGuide): void;
  setScreenshotSelectionHandle(handle: ScreenshotSelectionHandle | null): void;
  setScreenshotSelectionResizeActive(active: boolean): void;
  setScreenshotSelectionSquareSnapActive(active: boolean): void;

  setAutoFitImageOnSelect(enabled: boolean, persist?: boolean): void;
  setAutoExposureEnabled(enabled: boolean, persist?: boolean): void;
  setRulersVisible(enabled: boolean, persist?: boolean): void;
  setViewerBackground(background: ViewerBackgroundId, persist?: boolean): void;
  setOpenedImageOptions(items: ViewerOpenedImageOption[], activeId: string | null): void;
  setExportTarget(target: ExportImageTarget | null): void;
  setExportBatchTarget(target: ExportImageBatchTarget | null): void;
  setExposure(exposureEv: number): void;
  setExposureRange?(range: ExposureRange): void;
  setDisplayGamma(displayGamma: number): void;
  setColormapExposure(exposureEv: number): void;
  setColormapGamma(gamma: number): void;
  setViewerMode(mode: ViewerMode): void;
  setPanoramaDisplayMode(mode: PanoramaDisplayMode): void;
  setPanoramaLightingMethod?(method: PanoramaLightingMethod): void;
  setEnvironmentSphereMaterial?(material: EnvironmentSphereMaterial): void;
  setPathTracingMaxSamples?(value: number): void;
  setThreeDModeAvailable(available: boolean): void;
  setVisualizationMode(mode: VisualizationMode): void;
  setStokesDegreeModulationControl(
    label: string | null,
    enabled?: boolean,
    showAolpMode?: boolean,
    aolpMode?: StokesAolpDegreeModulationMode,
    aolpGamma?: number
  ): void;
  setActiveColormap(activeId: string | null): void;
  setColormapOptions(items: Array<{ id: string; label: string }>, activeId: string | null): void;
  setStokesDefaultSettingsOptions(
    items: Array<{ id: string; label: string }>,
    defaults: StokesColormapDefaultSettings,
    visibility?: StokesParameterVisibilitySettings
  ): void;
  setMaskInvalidStokesVectors(enabled: boolean): void;
  setChannelRecognitionSettings(settings: ChannelRecognitionSettings): void;
  setChannelRecognitionNameRules(rules: ChannelRecognitionNameRules): void;
  setSpectralRgbGroupingEnabled(enabled: boolean, persist?: boolean): void;
  setInvalidValueWarningEnabled(enabled: boolean): void;
  setColormapGradient(lut: ColormapLut | null, reversed?: boolean): void;
  setColormapReversed(reversed: boolean): void;
  setColormapRange(
    range: DisplayLuminanceRange | null,
    autoRange: DisplayLuminanceRange | null,
    alwaysAuto?: boolean,
    zeroCentered?: boolean
  ): void;
  setLayerOptions(items: ViewerLayerOption[], activeIndex: number): void;
  setMetadata(metadata: ExrMetadataEntry[] | null): void;
  setRgbGroupOptions(
    channelNames: string[],
    selected: DisplaySelection | null,
    channelThumbnailItems?: ChannelThumbnailOptionItem[],
    channelStackScopeKey?: string
  ): void;
  clearImageBrowserPanels(): void;
  executeDesktopCommand?(commandId: DesktopCommandId): void;
  getDesktopCommandState?(): Partial<Record<DesktopCommandId, boolean>>;
  showDropOverlay?(show: boolean): void;

  setProbeReadout(
    mode: 'Hover' | 'Locked',
    sample: PixelSample | null,
    colorPreview: ProbeColorPreview | null,
    imageSize?: { width: number; height: number } | null
  ): void;
  setSpectralReadout(readout: SpectralPlotReadoutModel): void;
  setRoiReadout(readout: { roi: ImageRoi | null; stats: RoiStats | null }): void;
  setViewerStateReadout(readout: ViewerStateReadoutModel): void;
  setImageStats(readout: ImageStatsReadoutModel): void;
}
import type { EnvironmentSphereMaterial } from '../environment-sphere-material';
