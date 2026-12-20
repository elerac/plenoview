import {
  buildChannelViewStacks,
  findSelectedChannelViewItem,
  pruneExpandedChannelStackKeys,
  selectStackedChannelViewItems,
  type ChannelViewStackInfo,
  type ChannelViewStackedThumbnailItem,
  type ChannelViewThumbnailItem
} from '../channel-view-items';
import { cloneDisplaySelection, sameDisplaySelection } from '../display-model';
import { DownloadProgressView } from './download-progress';
import type { ImageDownloadProgress } from '../download-image';
import {
  createDefaultEnvironmentSphereMaterial,
  createEnvironmentSphereMaterialPresetPatch,
  normalizeEnvironmentSphereMaterial,
  resolveEnvironmentSphereMaterialPreset,
  type EnvironmentSphereMaterial,
  type EnvironmentSphereMaterialPatch
} from '../environment-sphere-material';
import {
  DEFAULT_PATH_TRACING_MAX_SAMPLES,
  normalizePathTracingMaxSamples
} from '../path-tracing-settings';
import { AppFullscreenController } from './app-fullscreen-controller';
import { ChannelThumbnailStrip } from './channel-thumbnail-strip';
import { CollapsibleSectionsController } from './collapsible-sections';
import { ColormapPanel } from './colormap-panel';
import { containTabFocus } from './dialog-backdrop';
import { DragDropController } from './drag-drop';
import type { ExportDialogs } from './export-dialogs';
import { FolderLoadDialogController } from './folder-load-dialog';
import { GlobalKeyboardController } from './global-keyboard-controller';
import {
  clampScreenshotSelectionImageRect,
  clampScreenshotSelectionRect,
  createEmptySnapGuide,
  createDefaultScreenshotSelectionRect,
  imageRectToScreenRect,
  panoramaProjectionRectToScreenRect,
  screenRectToImageRect,
  screenRectToPanoramaProjectionRect,
  unionScreenshotSelectionRects,
  type ScreenshotSelectionHandle,
  type ScreenshotSelectionSnapGuide
} from '../interaction/screenshot-selection';
import { ViewerStatus } from './viewer-status';
import { resolveElements, type Elements } from './elements';
import { hasInvalidImageValues, setImageStats } from './image-stats-panel';
import { setMetadata } from './metadata-panel';
import { type LayerOptionItem, type OpenedImageOptionItem } from './image-browser-types';
import { LayoutSplitController } from './layout-split-controller';
import { MetadataDialogController } from './metadata-dialog';
import {
  ProgressiveLoadingOverlayDisclosure,
  renderLoadingOverlayPhase,
  type LoadingOverlayPhase
} from './loading-overlay-disclosure';
import { OpenedImagesPanel } from './opened-images-panel';
import { DisposableBag, type Disposable } from '../lifecycle';
import type { DisplayCacheBudgetPreference } from '../display-cache';
import type { MemoryUsageSnapshot } from '../memory/memory-accounting';
import type { ColormapLut } from '../colormaps';
import type { ExportImagePixels } from '../export/export-pixels';
import {
  cloneScreenshotRegionCrop,
  getScreenshotRegionCropSize,
  type ScreenshotRegionCrop
} from '../export/screenshot-region';
import type { ImageStatsReadoutModel, SpectralPlotReadoutModel, ViewerStateReadoutModel } from '../app/viewer-app-types';
import type {
  CopyImageScale,
  DisplaySelection,
  DisplayLuminanceRange,
  ExrMetadataEntry,
  ExportColormapPreviewRequest,
  ExportColormapRequest,
  ExportImageBatchPreviewRequest,
  ExportImageBatchRequest,
  ExportImageBatchTarget,
  ExportImagePreviewRequest,
  ExportImageRequest,
  ExportImageTarget,
  ExportProgressUpdate,
  ExportScreenshotRegionItem,
  ExportScreenshotRegionsRequest,
  ImageRect,
  ImageRoi,
  OpenedImageDropPlacement,
  PixelSample,
  PanoramaDisplayMode,
  PanoramaLightingMethod,
  RoiStats,
  StokesAolpDegreeModulationMode,
  ViewerKeyboardNavigationInput,
  ViewerKeyboardZoomInput,
  ViewerMode,
  ViewerSessionState,
  ViewerViewState,
  ViewportInfo,
  ViewportRect,
  VisualizationMode
} from '../types';
import type { ProbeColorPreview } from '../probe';
import { ProbeReadoutController, type ProbeCoordinateImageSize } from './probe-readout';
import { setRoiReadout } from './roi-readout';
import type { SpectralPlotPanel } from './spectral-plot-panel';
import { ThemeController } from './theme-controller';
import { SettingsDialogController } from './settings-dialog';
import {
  DEFAULT_EXPOSURE_RANGE,
  normalizeExposureRange,
  readStoredExposureRange,
  saveStoredExposureRange,
  type ExposureRange
} from '../exposure-settings';
import {
  STOKES_COLORMAP_DEFAULT_GROUPS,
  DEFAULT_MASK_INVALID_STOKES_VECTORS,
  cloneStokesColormapDefaultSetting,
  cloneStokesColormapDefaultSettings,
  cloneStokesParameterVisibilitySettings,
  createDefaultStokesColormapDefaultSettings,
  createDefaultStokesParameterVisibilitySettings,
  type StokesColormapDefaultGroup,
  type StokesColormapDefaultSetting,
  type StokesColormapDefaultSettings,
  type StokesParameterVisibilitySettings
} from '../stokes';
import { TopBarTooltipController } from './top-bar-tooltip-controller';
import { TopMenuController } from './top-menu-controller';
import { ViewerBackgroundController } from './viewer-background-controller';
import type { DrawPaneSnapshot } from './viewer-pane-drag-preview';
import { ViewerPaneControls } from './viewer-pane-controls';
import { ViewerStatePanel } from './viewer-state-panel';
import { WindowPreviewController } from './window-preview-controller';
import { syncSelectOptions } from './render-helpers';
import { readElementClientRect, type ViewportClientRect } from '../interaction/image-geometry';
import type { ThemeId } from '../theme';
import {
  DEFAULT_VIEWER_BACKGROUND_ID,
  VIEWER_BACKGROUNDS,
  parseStoredViewerBackground,
  readStoredViewerBackground,
  saveStoredViewerBackground,
  type ViewerBackgroundId
} from '../viewer-background-settings';
import {
  DEFAULT_FOLDER_LOAD_LIMITS,
  createFolderLoadAdmission,
  getFolderLoadStats
} from '../folder-load-limits';
import {
  computeViewerPaneRects,
  createSinglePaneLayout,
  findViewerPaneAtPoint,
  getViewerPaneId,
  isSingleViewerPaneLayout,
  normalizeViewerPaneLayout,
  sameViewerPaneLayout,
  type ViewerPaneAction,
  type ViewerPaneDivider,
  type ViewerPaneLabels,
  type ViewerPaneLayoutState,
  type ViewerPanePath,
  type ViewerPaneRenderInfo,
  type ViewerPaneSplitOrientation
} from '../viewer-pane-layout';
import {
  AUTO_EXPOSURE_PERCENTILE,
  AUTO_EXPOSURE_PERCENTILE_MAX,
  AUTO_EXPOSURE_PERCENTILE_MIN,
  AUTO_EXPOSURE_PERCENTILE_STEP,
  formatAutoExposurePercentile,
  parseAutoExposurePercentile
} from '../analysis/auto-exposure';
import {
  MIN_IMAGE_LOAD_WORKERS,
  getDefaultImageLoadWorkers,
  getSystemMaxImageLoadWorkers,
  normalizeImageLoadWorkers,
  readStoredImageLoadWorkers,
  saveStoredImageLoadWorkers
} from '../image-load-workers';
import { DEFAULT_INVALID_VALUE_WARNING_ENABLED } from '../invalid-value-warning-settings';
import { DEFAULT_SPECTRAL_RGB_GROUPING_ENABLED, saveStoredSpectralRgbGroupingSetting } from '../spectral-default-settings';
import {
  CHANNEL_RECOGNITION_SETTING_DESCRIPTORS,
  cloneChannelRecognitionSettings,
  createDefaultChannelRecognitionSettings,
  withChannelRecognitionSetting,
  type ChannelRecognitionSettingId,
  type ChannelRecognitionSettings
} from '../channel-recognition-settings';
import {
  CHANNEL_RECOGNITION_NAME_RULE_DESCRIPTORS,
  cloneChannelRecognitionNameRules,
  createDefaultChannelRecognitionNameRules,
  validateChannelRecognitionNameRules,
  validateChannelRecognitionNameRule,
  type ChannelRecognitionNameRuleId,
  type ChannelRecognitionNameRules
} from '../channel-recognition-name-rules';
import type { AppFullscreenHost, DesktopCommandId, ExportSaveResult } from '../platform';

const AUTO_FIT_IMAGE_ON_SELECT_STORAGE_KEY = 'plenoview:auto-fit-image-on-select:v1';
const AUTO_EXPOSURE_STORAGE_KEY = 'plenoview:auto-exposure:v1';
const AUTO_EXPOSURE_PERCENTILE_STORAGE_KEY = 'plenoview:auto-exposure-percentile:v1';
const LEGACY_SPECTRUM_LATTICE_MOTION_STORAGE_KEY = 'plenoview:spectrum-lattice-motion:v1';
const RULERS_VISIBLE_STORAGE_KEY = 'plenoview:rulers-visible:v1';
const SCREENSHOT_SELECTION_DUPLICATE_OFFSET = 24;

function createDefaultAppFullscreenHost(target: HTMLElement): AppFullscreenHost {
  return {
    isSupported(): boolean {
      return typeof target.requestFullscreen === 'function' &&
        typeof document.exitFullscreen === 'function';
    },
    isActive(): boolean {
      return document.fullscreenElement === target;
    },
    async setActive(active: boolean): Promise<void> {
      if (active) {
        await target.requestFullscreen();
        return;
      }
      if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
        await document.exitFullscreen();
      }
    },
    async onChange(callback: () => void): Promise<Disposable> {
      document.addEventListener('fullscreenchange', callback);
      document.addEventListener('fullscreenerror', callback);
      return {
        dispose: () => {
          document.removeEventListener('fullscreenchange', callback);
          document.removeEventListener('fullscreenerror', callback);
        }
      };
    }
  };
}

const unsupportedAppFullscreenHost: AppFullscreenHost = {
  isSupported(): boolean {
    return false;
  },
  isActive(): boolean {
    return false;
  },
  async setActive(_active: boolean): Promise<void> {},
  async onChange(_callback: () => void): Promise<Disposable> {
    return { dispose: () => {} };
  }
};

interface ScreenshotSelectionRegion {
  id: string;
  coordinateSpace: 'image' | 'viewport';
}

interface ScreenshotSelectionImageRegion extends ScreenshotSelectionRegion {
  coordinateSpace: 'image';
  imageRect: ImageRect;
}

interface ScreenshotSelectionViewportRegion extends ScreenshotSelectionRegion {
  coordinateSpace: 'viewport';
  projectionRect: ViewportRect;
}

type StoredScreenshotSelectionRegion = ScreenshotSelectionImageRegion | ScreenshotSelectionViewportRegion;

interface RenderedScreenshotSelectionRegion {
  id: string;
  source: StoredScreenshotSelectionRegion;
  rect: ViewportRect;
}

interface ScreenshotSelectionState {
  regions: StoredScreenshotSelectionRegion[];
  activeRegionId: string;
  hoverHandle: ScreenshotSelectionHandle | null;
}

interface ScreenshotSelectionContext {
  viewerMode: ViewerMode;
  view: Pick<
    ViewerViewState,
    'zoom' | 'panX' | 'panY' | 'panoramaYawDeg' | 'panoramaPitchDeg' | 'panoramaHfovDeg'
  > & Partial<Pick<
    ViewerViewState,
    'depthYawDeg' | 'depthPitchDeg' | 'depthZoom' | 'depthTargetX' | 'depthTargetY' | 'depthTargetZ'
  >>;
  imageSize: ViewportInfo | null;
}

export interface UiCallbacks {
  onOpenFileClick: () => void;
  onOpenFolderClick: () => void;
  onExportImage: (request: ExportImageRequest, onProgress?: (update: ExportProgressUpdate) => void) => Promise<ExportSaveResult>;
  onCopyImageToClipboard: (scale: CopyImageScale) => Promise<void>;
  onExportScreenshotRegions: (
    request: ExportScreenshotRegionsRequest,
    onProgress?: (update: ExportProgressUpdate) => void
  ) => Promise<ExportSaveResult>;
  onResolveExportImagePreview: (
    request: ExportImagePreviewRequest,
    signal: AbortSignal
  ) => Promise<ExportImagePixels>;
  onExportImageBatch: (
    request: ExportImageBatchRequest,
    signal: AbortSignal,
    onProgress?: (update: ExportProgressUpdate) => void
  ) => Promise<ExportSaveResult>;
  onResolveExportImageBatchPreview: (
    request: ExportImageBatchPreviewRequest,
    signal: AbortSignal
  ) => Promise<ExportImagePixels>;
  onExportColormap: (request: ExportColormapRequest) => Promise<ExportSaveResult>;
  onResolveExportColormapPreview: (
    request: ExportColormapPreviewRequest,
    signal: AbortSignal
  ) => Promise<ExportImagePixels>;
  onFileSelected: (file: File) => void;
  onFolderSelected: (files: File[], options?: { overrideLimits?: boolean }) => void;
  onFilesDropped: (files: File[]) => void;
  onGalleryImageSelected: (galleryId: string) => void;
  onReloadAllOpenedImages: () => void;
  onReloadSelectedOpenedImage: (sessionId: string) => void;
  onRetryPendingOpenedImageLoad: (sessionId: string) => void;
  onCloseSelectedOpenedImage: (sessionId: string) => void;
  onCloseAllOpenedImages: () => void;
  onOpenedImageSelected: (
    sessionId: string,
    targetPane?: { path: ViewerPanePath; viewport: ViewportInfo }
  ) => void;
  onOpenedImageAssignedToViewerPane: (
    sessionId: string,
    targetPane: { path: ViewerPanePath; viewport: ViewportInfo }
  ) => void;
  onOpenedImageDisplayNameChange: (sessionId: string, displayName: string) => void;
  onReorderOpenedImage: (
    draggedSessionId: string,
    targetSessionId: string,
    placement: OpenedImageDropPlacement
  ) => void;
  onDisplayCacheBudgetPreferenceChange: (preference: DisplayCacheBudgetPreference) => void;
  onExposureChange: (value: number) => void;
  onExposureCommit: () => void;
  onDisplayGammaChange: (value: number) => void;
  onDisplayGammaCommit: () => void;
  onViewerKeyboardNavigationInputChange: (input: ViewerKeyboardNavigationInput) => void;
  onViewerKeyboardZoomInputChange: (input: ViewerKeyboardZoomInput) => void;
  onViewerViewStateChange: (patch: Partial<ViewerViewState>) => void;
  onDepthSettingsChange?: (
    patch: Partial<Pick<ViewerSessionState, 'depthChannel' | 'depthFocalLengthPx' | 'depthPointSizePx'>>
  ) => void;
  onAutoFitImageOnSelectChange: (enabled: boolean) => void;
  onAutoFitImage: () => void;
  onAutoExposureChange: (enabled: boolean) => void;
  onAutoExposurePercentileChange: (percentile: number) => void;
  onExposureRangeChange: (range: ExposureRange) => void;
  onImageLoadWorkersChange: (workerCount: number) => void;
  onRulersVisibleChange: (enabled: boolean) => void;
  onViewerBackgroundChange: (background: ViewerBackgroundId) => void;
  onViewerPaneSplit: (orientation: ViewerPaneSplitOrientation) => void;
  onViewerPaneAction: (action: ViewerPaneAction) => void;
  drawPaneSnapshot?: DrawPaneSnapshot;
  onViewerPaneActivated: (path: ViewerPanePath) => void;
  getScreenshotSelectionContext: () => ScreenshotSelectionContext;
  getScreenshotFitRect: () => ViewportRect | null;
  onViewerModeChange: (mode: ViewerMode) => void;
  onPanoramaDisplayModeChange?: (mode: PanoramaDisplayMode) => void;
  onPanoramaLightingMethodChange?: (method: PanoramaLightingMethod) => void;
  onEnvironmentSphereMaterialChange?: (patch: EnvironmentSphereMaterialPatch) => void;
  onPathTracingMaxSamplesChange?: (value: number) => void;
  onLayerChange: (layerIndex: number) => void;
  onRgbGroupChange: (mapping: DisplaySelection) => void;
  onColormapChange: (colormapId: string | null) => void;
  onColormapExposureChange: (value: number) => void;
  onColormapGammaChange: (value: number) => void;
  onColormapRangeChange: (range: DisplayLuminanceRange) => void;
  onColormapRangeReset: () => void;
  onColormapZeroCenterToggle: () => void;
  onColormapReverseToggle: () => void;
  onStokesDegreeModulationToggle: () => void;
  onStokesAolpDegreeModulationGammaChange: (gamma: number) => void;
  onStokesAolpDegreeModulationModeChange: (mode: StokesAolpDegreeModulationMode) => void;
  onStokesDefaultSettingChange: (group: StokesColormapDefaultGroup, setting: StokesColormapDefaultSetting) => void;
  onStokesParameterVisibilityChange: (group: StokesColormapDefaultGroup, enabled: boolean) => void;
  onMaskInvalidStokesVectorsChange: (enabled: boolean) => void;
  onChannelRecognitionSettingsChange: (settings: ChannelRecognitionSettings) => void;
  onChannelRecognitionNameRulesChange: (rules: ChannelRecognitionNameRules) => void;
  onSpectralRgbGroupingChange: (enabled: boolean) => void;
  onInvalidValueWarningChange: (enabled: boolean) => void;
  onClearRoi: () => void;
  onResetSettings: () => void;
  onResetView: () => void;
  onViewerStateReset: () => void;
}

export type ChannelThumbnailOptionItem = ChannelViewThumbnailItem;

interface StokesDefaultSettingRowElements {
  enabledCheckbox: HTMLInputElement;
  colormapSelect: HTMLSelectElement;
  vminInput: HTMLInputElement;
  vmaxInput: HTMLInputElement;
  zeroCenteredCheckbox: HTMLInputElement;
  modulationCheckbox: HTMLInputElement | null;
  aolpModeSelect: HTMLSelectElement | null;
  controls: Array<HTMLInputElement | HTMLSelectElement>;
}

interface ChannelRecognitionRuleRowElements {
  patternInput: HTMLInputElement;
  resetButton: HTMLButtonElement;
  hint: HTMLElement;
  error: HTMLElement;
}

type ExportDialogKind = 'image' | 'batch' | 'colormap';
let exportDialogModule: typeof import('./export-dialogs') | undefined;

export async function preloadExportDialogs(): Promise<typeof import('./export-dialogs')> {
  return exportDialogModule ??= await import('./export-dialogs');
}

export class ViewerUi implements Disposable {
  private readonly disposables = new DisposableBag();
  private readonly elements: Elements;
  private readonly loadingOverlayDisclosure: ProgressiveLoadingOverlayDisclosure;
  private readonly downloadProgressView: DownloadProgressView;
  private downloadProgress: ImageDownloadProgress | null = null;
  private readonly openedImagesPanel: OpenedImagesPanel;
  private readonly channelThumbnailStrip: ChannelThumbnailStrip;
  private readonly colormapPanel: ColormapPanel;
  private readonly layoutSplitController: LayoutSplitController;
  private readonly topBarTooltipController: TopBarTooltipController;
  private readonly topMenuController: TopMenuController;
  private readonly settingsDialog: SettingsDialogController;
  private readonly metadataDialog: MetadataDialogController;
  private readonly appFullscreenController: AppFullscreenController;
  private readonly globalKeyboardController: GlobalKeyboardController;
  private readonly windowPreviewController: WindowPreviewController;
  private exportDialogs: ExportDialogs | null = null;
  private pendingExportDialog: { kind: ExportDialogKind } | null = null;
  private exportBatchTarget: ExportImageBatchTarget | null = null;
  private exportColormaps: Array<{ id: string; label: string }> = [];
  private defaultExportColormapId = '';
  private activeExportColormapId = '';
  private readonly folderLoadDialog: FolderLoadDialogController;
  private readonly probeReadoutController: ProbeReadoutController;
  private spectralPlotPanel: SpectralPlotPanel | null = null;
  private pendingSpectralReadout: SpectralPlotReadoutModel | null = null;
  private readonly viewerStatePanel: ViewerStatePanel;
  private readonly dragDropController: DragDropController;
  private readonly collapsibleSectionsController: CollapsibleSectionsController;
  private readonly themeController: ThemeController;
  private readonly viewerBackgroundController: ViewerBackgroundController;
  private isLoading = false;
  private isViewerLoadBlocked = false;
  private isDisplayBusy = false;
  private isDisplayOverlayLoading = false;
  private openedImageCount = 0;
  private activeSessionId: string | null = null;
  private exportTarget: ExportImageTarget | null = null;
  private screenshotSelection: ScreenshotSelectionState | null = null;
  private screenshotReturnFocus: HTMLButtonElement | null = null;
  private lastScreenshotSelectionRegions: StoredScreenshotSelectionRegion[] | null = null;
  private lastScreenshotOutputSize: { width: number; height: number } | null = null;
  private lastScreenshotOutputScale = 1;
  private nextScreenshotSelectionRegionId = 1;
  private screenshotSelectionResizeActive = false;
  private screenshotSelectionSquareSnapped = false;
  private screenshotSelectionSnapGuide: ScreenshotSelectionSnapGuide = createEmptySnapGuide();
  private readonly expandedChannelStackKeysByScope = new Map<string, Set<string>>();
  private channelStackScopeKey = 'default';
  private channelThumbnailItems: ChannelThumbnailOptionItem[] = [];
  private channelDropErrorTimer: number | undefined;
  private rgbGroupChannelNames: string[] = [];
  private currentChannelSelection: DisplaySelection | null = null;
  private stokesColormapOptions: Array<{ id: string; label: string }> = [];
  private stokesColormapDefaults: StokesColormapDefaultSettings = createDefaultStokesColormapDefaultSettings();
  private stokesParameterVisibility: StokesParameterVisibilitySettings = createDefaultStokesParameterVisibilitySettings();
  private maskInvalidStokesVectors = DEFAULT_MASK_INVALID_STOKES_VECTORS;
  private channelRecognitionSettings: ChannelRecognitionSettings = createDefaultChannelRecognitionSettings();
  private channelRecognitionNameRules: ChannelRecognitionNameRules = createDefaultChannelRecognitionNameRules();
  private channelRecognitionNameRuleDraft: ChannelRecognitionNameRules | null = null;
  private readonly channelRecognitionRuleRows = new Map<ChannelRecognitionNameRuleId, ChannelRecognitionRuleRowElements>();
  private invalidValueWarningEnabled = DEFAULT_INVALID_VALUE_WARNING_ENABLED;
  private viewerMode: ViewerMode = 'image';
  private panoramaDisplayMode: PanoramaDisplayMode = 'image';
  private panoramaLightingMethod: PanoramaLightingMethod = 'pathTracing';
  private environmentSphereMaterial = createDefaultEnvironmentSphereMaterial();
  private pathTracingMaxSamples = DEFAULT_PATH_TRACING_MAX_SAMPLES;
  private threeDModeAvailable = false;
  private autoFitImageOnSelect = false;
  private autoExposureEnabled = false;
  private autoExposurePercentile = AUTO_EXPOSURE_PERCENTILE;
  private exposureRange: ExposureRange = { ...DEFAULT_EXPOSURE_RANGE };
  private imageLoadWorkers = getDefaultImageLoadWorkers();
  private rulersVisible = false;
  private viewerBackground: ViewerBackgroundId = DEFAULT_VIEWER_BACKGROUND_ID;
  private readonly paneControls: ViewerPaneControls;
  private paneSwapSource: HTMLButtonElement | null = null;
  private viewerPaneLayout: ViewerPaneLayoutState = createSinglePaneLayout();
  private viewerPaneRenderInfos: ViewerPaneRenderInfo[] = [];
  private readonly status: ViewerStatus;
  private hasActiveChannelImage = false;
  private disposed = false;

  constructor(
    private readonly callbacks: UiCallbacks,
    appFullscreenHost?: AppFullscreenHost
  ) {
    this.elements = resolveElements();
    this.paneControls = new ViewerPaneControls(
      this.elements,
      action => this.callbacks.onViewerPaneAction(action),
      path => this.callbacks.onViewerPaneActivated(path),
      this.callbacks.drawPaneSnapshot
    );
    this.disposables.addDisposable(this.paneControls);
    const resolvedAppFullscreenHost = appFullscreenHost ?? (
      typeof document === 'undefined'
        ? unsupportedAppFullscreenHost
        : createDefaultAppFullscreenHost(this.elements.appShell)
    );
    this.loadingOverlayDisclosure = new ProgressiveLoadingOverlayDisclosure((phase) => {
      this.renderLoadingOverlayPhase(phase);
    });
    this.downloadProgressView = new DownloadProgressView(this.elements.viewerContainer);
    this.disposables.addDisposable(this.downloadProgressView);
    const resolveDropFrame = (clientX: number, clientY: number): HTMLElement | null => {
      if (this.isSingleViewerPane()) return null;
      const pane = this.resolveViewerPaneAtClientPoint(clientX, clientY);
      return this.elements.viewerPaneOverlay.querySelector<HTMLElement>(
        `.viewer-pane-frame[data-pane-path="${pane.path.join('.')}"]`
      );
    };
    this.openedImagesPanel = new OpenedImagesPanel(this.elements, {
      resolveDropFrame,
      onOpenedImageSelected: (sessionId) => {
        this.callbacks.onOpenedImageSelected(sessionId);
      },
      onOpenedImageDroppedToViewer: (sessionId, clientX, clientY) => {
        const pane = this.resolveViewerPaneAtClientPoint(clientX, clientY);
        const targetPane = {
          path: pane.path,
          viewport: pane.viewport
        };
        if (pane.active) {
          this.callbacks.onOpenedImageSelected(sessionId, targetPane);
          return;
        }

        this.callbacks.onOpenedImageAssignedToViewerPane(sessionId, targetPane);
      },
      onOpenedImageRowClick: () => {
        this.globalKeyboardController.setVerticalNavigationTarget('openedFiles');
      },
      onOpenedImageDisplayNameChange: (sessionId, displayName) => {
        this.callbacks.onOpenedImageDisplayNameChange(sessionId, displayName);
      },
      onReorderOpenedImage: (draggedSessionId, targetSessionId, placement) => {
        this.callbacks.onReorderOpenedImage(draggedSessionId, targetSessionId, placement);
      },
      onDisplayCacheBudgetPreferenceChange: (preference) => {
        this.callbacks.onDisplayCacheBudgetPreferenceChange(preference);
      },
      onReloadSelectedOpenedImage: (sessionId) => {
        this.callbacks.onReloadSelectedOpenedImage(sessionId);
      },
      onRetryPendingOpenedImageLoad: (sessionId) => {
        this.callbacks.onRetryPendingOpenedImageLoad(sessionId);
      },
      onCloseSelectedOpenedImage: (sessionId) => {
        this.callbacks.onCloseSelectedOpenedImage(sessionId);
      }
    });
    this.channelThumbnailStrip = new ChannelThumbnailStrip(this.elements, {
      resolveDropFrame,
      onChannelDroppedToPane: (value, clientX, clientY) => {
        if (this.isSingleViewerPane()) return false;
        const pane = this.resolveViewerPaneAtClientPoint(clientX, clientY);
        if (pane.active) return false;

        const label = this.channelThumbnailItems.find((item) => item.value === value)?.label;
        // Activation synchronously switches the inspector to the target session.
        // Look up the new layer's mapping, even when its RGB stack is collapsed.
        this.callbacks.onViewerPaneActivated(pane.path);
        const item = this.channelThumbnailItems.find((entry) => entry.value === value);
        if (item) {
          this.revealChannelSelection(item.selection);
          this.handleChannelViewValueChange(item.value);
        } else {
          const message = `This image has no ${label ?? value} channel in its current layer.`;
          this.setError(message);
          this.channelDropErrorTimer = window.setTimeout(() => this.setError(null), 3500);
        }
        return true;
      },
      onChannelViewChange: (value) => {
        this.handleChannelViewValueChange(value);
      },
      onChannelStackToggle: (stackKey) => {
        this.handleChannelStackToggle(stackKey);
      },
      onCollapsedContentAvailabilityChange: (available) => {
        const bottomPanelCollapsed = this.elements.bottomPanelContent.classList.contains('is-collapsed');
        this.layoutSplitController.setBottomCollapsedContentAvailable(available);
        if (available && bottomPanelCollapsed && this.openedImageCount > 0) {
          window.requestAnimationFrame(() => {
            if (!this.disposed && this.elements.bottomPanelContent.classList.contains('is-collapsed')) {
              this.callbacks.onAutoFitImage();
            }
          });
        }
      }
    });
    this.colormapPanel = new ColormapPanel(this.elements, {
      onExposureChange: (value) => {
        this.callbacks.onExposureChange(value);
      },
      onExposureCommit: () => {
        this.callbacks.onExposureCommit();
      },
      onDisplayGammaChange: (value) => {
        this.callbacks.onDisplayGammaChange(value);
      },
      onDisplayGammaCommit: () => {
        this.callbacks.onDisplayGammaCommit();
      },
      onColormapChange: (colormapId) => {
        this.callbacks.onColormapChange(colormapId);
      },
      onColormapExposureChange: (value) => {
        this.callbacks.onColormapExposureChange(value);
      },
      onColormapGammaChange: (value) => {
        this.callbacks.onColormapGammaChange(value);
      },
      onColormapRangeChange: (range) => {
        this.callbacks.onColormapRangeChange(range);
      },
      onColormapRangeReset: () => {
        this.callbacks.onColormapRangeReset();
      },
      onColormapZeroCenterToggle: () => {
        this.callbacks.onColormapZeroCenterToggle();
      },
      onColormapReverseToggle: () => {
        this.callbacks.onColormapReverseToggle();
      },
      onStokesDegreeModulationToggle: () => {
        this.callbacks.onStokesDegreeModulationToggle();
      },
      onStokesAolpDegreeModulationGammaChange: (gamma) => {
        this.callbacks.onStokesAolpDegreeModulationGammaChange(gamma);
      },
      onStokesAolpDegreeModulationModeChange: (mode) => {
        this.callbacks.onStokesAolpDegreeModulationModeChange(mode);
      }
    });
    this.layoutSplitController = new LayoutSplitController(this.elements);
    this.topBarTooltipController = new TopBarTooltipController(this.elements);
    this.topMenuController = new TopMenuController(this.elements, {
      onBeforeOpenMenu: () => {
        this.clearViewerKeyboardNavigationInput();
      }
    });
    this.settingsDialog = new SettingsDialogController(this.elements, {
      onBeforeOpen: () => {
        this.clearViewerKeyboardNavigationInput();
        this.metadataDialog.close(false);
        this.topMenuController.closeAll(false);
      },
      onAfterClose: () => {
        this.setChannelRecognitionRuleEditorOpen(false);
      }
    });
    this.metadataDialog = new MetadataDialogController(this.elements, {
      onBeforeOpen: () => {
        this.clearViewerKeyboardNavigationInput();
        this.topMenuController.closeAll(false);
        this.settingsDialog.close(false);
      }
    });
    this.appFullscreenController = new AppFullscreenController(this.elements, {
      onBeforeToggle: () => {
        this.topMenuController.closeAll();
        this.settingsDialog.close(false);
        this.metadataDialog.close(false);
      }
    }, resolvedAppFullscreenHost);
    this.globalKeyboardController = new GlobalKeyboardController(this.elements, {
      isExportImageDialogOpen: () => this.pendingExportDialog?.kind === 'image' || Boolean(this.exportDialogs?.image.isOpen()),
      isExportImageDialogBusy: () => Boolean(this.exportDialogs?.image.isBusy()),
      closeExportImageDialog: (restoreFocus) => {
        this.pendingExportDialog = null;
        this.exportDialogs?.image.cancel(restoreFocus);
      },
      isExportImageBatchDialogOpen: () => this.pendingExportDialog?.kind === 'batch' || Boolean(this.exportDialogs?.batch.isOpen()),
      isExportImageBatchDialogBusy: () => Boolean(this.exportDialogs?.batch.isBusy()),
      closeExportImageBatchDialog: (restoreFocus) => {
        this.pendingExportDialog = null;
        this.exportDialogs?.batch.close(restoreFocus);
        if (restoreFocus && this.screenshotSelection) {
          this.elements.screenshotSelectionExportBatchButton.focus();
        }
      },
      isExportColormapDialogOpen: () => this.pendingExportDialog?.kind === 'colormap' || Boolean(this.exportDialogs?.colormap.isOpen()),
      isExportColormapDialogBusy: () => Boolean(this.exportDialogs?.colormap.isBusy()),
      closeExportColormapDialog: (restoreFocus) => {
        this.pendingExportDialog = null;
        this.exportDialogs?.colormap.close(restoreFocus);
      },
      isScreenshotSelectionActive: () => this.isScreenshotSelectionActive(),
      cancelScreenshotSelection: () => {
        this.cancelScreenshotSelection();
      },
      isFolderLoadDialogOpen: () => this.folderLoadDialog.isOpen(),
      closeFolderLoadDialog: (restoreFocus) => {
        this.folderLoadDialog.close(false, restoreFocus);
      },
      isSettingsDialogOpen: () => this.settingsDialog.isOpen(),
      closeSettingsDialog: (restoreFocus) => {
        this.settingsDialog.close(restoreFocus);
      },
      isMetadataDialogOpen: () => this.metadataDialog.isOpen(),
      closeMetadataDialog: (restoreFocus) => {
        this.metadataDialog.close(restoreFocus);
      },
      isWindowPreviewActive: () => this.windowPreviewController.isActive(),
      setWindowPreviewEnabled: (enabled) => {
        void this.windowPreviewController.setEnabled(enabled);
      },
      hasOpenMenu: () => this.topMenuController.hasOpenMenu() || this.isViewerContextMenuOpen(),
      openExportImageDialog: () => {
        this.openExportImageDialog();
      },
      getViewerMode: () => this.viewerMode,
      getOpenedImageCount: () => this.openedImageCount,
      restoreMaximizedPane: () => {
        const layout = this.viewerPaneLayout;
        if (!layout.maximized || this.isViewerLoadBlocked || this.status.measuring) return false;
        this.callbacks.onViewerPaneAction({ kind: 'maximize', id: getViewerPaneId(layout, layout.activePanePath) });
        return true;
      },
      onViewerPaneSplit: (orientation) => {
        this.paneControls.setPairDirection(orientation);
        this.callbacks.onViewerPaneSplit(orientation);
      },
      onViewerKeyboardNavigationInputChange: (input) => {
        this.callbacks.onViewerKeyboardNavigationInputChange(input);
      },
      onViewerKeyboardZoomInputChange: (input) => {
        this.callbacks.onViewerKeyboardZoomInputChange(input);
      },
      routeVerticalNavigation: (_target, delta) => {
        return this.openedImagesPanel.stepSelection(delta);
      },
      routeOpenedFilesReorder: (delta) => {
        return this.openedImagesPanel.reorderActiveItem(delta);
      },
      routeHorizontalNavigation: (delta) => {
        return this.channelThumbnailStrip.stepSelection(delta);
      }
    });
    this.windowPreviewController = new WindowPreviewController(this.elements);
    this.folderLoadDialog = new FolderLoadDialogController(this.elements);
    this.probeReadoutController = new ProbeReadoutController(this.elements);
    this.viewerStatePanel = new ViewerStatePanel(this.elements, {
      onViewerViewStateChange: (patch) => {
        this.callbacks.onViewerViewStateChange(patch);
      },
      onDepthSettingsChange: (patch) => {
        this.callbacks.onDepthSettingsChange?.(patch);
      }
    });
    this.dragDropController = new DragDropController(this.elements, {
      onFolderSelected: (files, options) => {
        void this.handleFolderSelected(files, options);
      },
      onFilesDropped: (files) => {
        this.callbacks.onFilesDropped(files);
      },
      confirmLargeFolderLoad: (admission) => {
        return this.folderLoadDialog.confirm(admission, DEFAULT_FOLDER_LOAD_LIMITS);
      }
    });
    this.collapsibleSectionsController = new CollapsibleSectionsController(this.elements);
    this.viewerBackgroundController = new ViewerBackgroundController({
      appShell: this.elements.appShell,
      mainLayout: this.elements.mainLayout,
      viewerContainer: this.elements.viewerContainer,
      spectrumLatticeCanvas: this.elements.spectrumLatticeCanvas
    });
    clearLegacySpectrumLatticeMotionPreference();
    this.themeController = new ThemeController(this.elements, {
      onThemeChange: (theme) => {
        this.viewerBackgroundController.setTheme(theme);
      }
    });
    this.disposables.addDisposable(this.loadingOverlayDisclosure);
    this.disposables.addDisposable(this.openedImagesPanel);
    this.disposables.addDisposable(this.channelThumbnailStrip);
    this.disposables.addDisposable(this.colormapPanel);
    this.disposables.addDisposable(this.layoutSplitController);
    this.disposables.addDisposable(this.topBarTooltipController);
    this.disposables.addDisposable(this.topMenuController);
    this.disposables.addDisposable(this.settingsDialog);
    this.disposables.addDisposable(this.metadataDialog);
    this.disposables.addDisposable(this.appFullscreenController);
    this.disposables.addDisposable(this.globalKeyboardController);
    this.disposables.addDisposable(this.windowPreviewController);
    this.disposables.addDisposable(this.folderLoadDialog);
    this.disposables.addDisposable(this.viewerStatePanel);
    this.disposables.addDisposable(this.dragDropController);
    this.disposables.addDisposable(this.collapsibleSectionsController);
    this.disposables.addDisposable(this.viewerBackgroundController);
    this.disposables.addDisposable(this.themeController);
    this.status = new ViewerStatus(this.elements, () => this.callbacks.onAutoFitImage());
    this.disposables.addDisposable(this.status);
    this.renderViewerBackgroundOptions();
    this.clearImageBrowserPanels();
    this.setStokesDefaultSettingsOptions([], this.stokesColormapDefaults, this.stokesParameterVisibility);
    this.setViewerMode('image');
    this.setAutoFitImageOnSelect(readStoredAutoFitImageOnSelect(), false);
    this.callbacks.onAutoFitImageOnSelectChange(this.autoFitImageOnSelect);
    this.setExposureRange(readStoredExposureRange());
    this.callbacks.onExposureRangeChange(this.exposureRange);
    this.setAutoExposureEnabled(readStoredAutoExposure(), false);
    this.callbacks.onAutoExposureChange(this.autoExposureEnabled);
    this.setAutoExposurePercentile(readStoredAutoExposurePercentile(), false);
    this.callbacks.onAutoExposurePercentileChange(this.autoExposurePercentile);
    this.setImageLoadWorkers(readStoredImageLoadWorkers(), false);
    this.callbacks.onImageLoadWorkersChange(this.imageLoadWorkers);
    this.setRulersVisible(readStoredRulersVisible(), false);
    this.callbacks.onRulersVisibleChange(this.rulersVisible);
    this.setViewerBackground(readStoredViewerBackground(), false);
    this.callbacks.onViewerBackgroundChange(this.viewerBackground);
    this.refreshViewerPaneLayout();
    this.updateViewerModeMenuItemsDisabled();
    this.updateWindowPaneMenuItemsDisabled();
    this.updateFileMenuItemsDisabled();
    this.renderChannelRecognitionRuleRows(true);
    this.setChannelRecognitionRuleEditorControlsEnabled(false);
    this.renderChannelRecognitionCustomizationSummary();
    this.bindEvents();
    this.updateImageActions();
  }

  get roiMeasurementActive(): boolean {
    return this.status.measuring;
  }

  finishRoiMeasurement(): void {
    this.status.finishMeasurement();
  }

  get viewerContainer(): HTMLElement {
    return this.elements.viewerContainer;
  }

  get glCanvas(): HTMLCanvasElement {
    return this.elements.glCanvas;
  }

  get overlayCanvas(): HTMLCanvasElement {
    return this.elements.overlayCanvas;
  }

  get probeOverlayCanvas(): HTMLCanvasElement {
    return this.elements.probeOverlayCanvas;
  }

  get rulerOverlaySvg(): SVGSVGElement {
    return this.elements.rulerOverlaySvg;
  }

  get rulerLabelOverlay(): HTMLDivElement {
    return this.elements.rulerLabelOverlay;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.clearViewerKeyboardNavigationInput();
    this.closeExportDialogs();
    this.pendingSpectralReadout = null;
    this.clearScreenshotSelectionMemory();
    this.hideScreenshotSelection();
    this.closeViewerContextMenu();
    this.folderLoadDialog.close(false, false);
    this.settingsDialog.close(false);
    this.metadataDialog.close(false);
    this.closePathTracingMaxSamplesDialog(false);
    this.topMenuController.closeAll(false);
    this.dragDropController.showOverlay(false);
    this.elements.appShell.classList.remove('is-window-preview');
    window.clearTimeout(this.channelDropErrorTimer);
    this.disposed = true;
    this.disposables.dispose();
  }

  setError(message: string | null): void {
    if (this.disposed) {
      return;
    }

    window.clearTimeout(this.channelDropErrorTimer);
    this.channelDropErrorTimer = undefined;
    if (!message) {
      this.elements.errorBanner.classList.add('hidden');
      this.elements.errorBanner.textContent = '';
      return;
    }

    this.elements.errorBanner.classList.remove('hidden');
    this.elements.errorBanner.textContent = message;
  }

  private getGalleryMenuItemButtons(): HTMLButtonElement[] {
    return Array.from(this.elements.galleryMenu.querySelectorAll<HTMLButtonElement>('button[data-gallery-id]'));
  }

  setLoading(loading: boolean, viewerBlocked = loading, downloadProgress: ImageDownloadProgress | null = null): void {
    if (this.disposed) {
      return;
    }
    if (this.downloadProgress !== downloadProgress) {
      this.downloadProgress = downloadProgress;
      this.downloadProgressView.setProgress(downloadProgress);
      this.updateLoadingOverlayVisibility();
    }
    if (this.isLoading === loading && this.isViewerLoadBlocked === viewerBlocked) {
      return;
    }

    const wasLoading = this.isLoading;
    this.isLoading = loading;
    this.isViewerLoadBlocked = viewerBlocked;
    this.paneControls.setBlocked(viewerBlocked || this.isScreenshotSelectionActive());
    if (viewerBlocked) {
      this.clearViewerKeyboardNavigationInput();
      this.hideScreenshotSelection();
    }
    this.closeViewerContextMenu();
    this.elements.openFileButton.disabled = loading;
    this.updateImageActions();
    this.elements.openFolderButton.disabled = loading;
    for (const galleryItem of this.getGalleryMenuItemButtons()) {
      galleryItem.disabled = loading;
    }
    this.elements.displayControlHeading.setAttribute('aria-disabled', viewerBlocked ? 'true' : 'false');
    this.elements.viewerStateHeading.setAttribute('aria-disabled', viewerBlocked ? 'true' : 'false');
    this.openedImagesPanel.setLoading(loading, viewerBlocked);
    this.channelThumbnailStrip.setLoading(viewerBlocked);
    this.colormapPanel.setLoading(viewerBlocked);
    this.updateFileMenuItemsDisabled();
    this.updateViewerModeMenuItemsDisabled();
    this.updateWindowPaneMenuItemsDisabled();
    this.updateLoadingOverlayVisibility();
    if (loading && !wasLoading) {
      this.closeExportDialogs();
      this.folderLoadDialog.close(false, false);
      this.settingsDialog.close(false);
      this.metadataDialog.close(false);
      this.closePathTracingMaxSamplesDialog(false);
    }
  }

  setAutoFitImageOnSelect(enabled: boolean, persist = false): void {
    if (this.disposed) {
      return;
    }

    this.autoFitImageOnSelect = enabled;
    this.elements.appAutoFitImageButton.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    if (persist) {
      saveStoredAutoFitImageOnSelect(enabled);
    }
  }

  setAutoExposureEnabled(enabled: boolean, persist = false): void {
    if (this.disposed) {
      return;
    }

    this.autoExposureEnabled = enabled;
    this.elements.appAutoExposureButton.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    if (persist) {
      saveStoredAutoExposure(enabled);
    }
  }

  setAutoExposurePercentile(percentile: number, persist = false): void {
    if (this.disposed) {
      return;
    }

    this.autoExposurePercentile = parseAutoExposurePercentile(String(percentile));
    this.elements.autoExposurePercentileInput.min = String(AUTO_EXPOSURE_PERCENTILE_MIN);
    this.elements.autoExposurePercentileInput.max = String(AUTO_EXPOSURE_PERCENTILE_MAX);
    this.elements.autoExposurePercentileInput.step = String(AUTO_EXPOSURE_PERCENTILE_STEP);
    this.elements.autoExposurePercentileInput.value = formatAutoExposurePercentile(this.autoExposurePercentile);
    if (persist) {
      saveStoredAutoExposurePercentile(this.autoExposurePercentile);
    }
  }

  setImageLoadWorkers(workerCount: number, persist = false): void {
    if (this.disposed) {
      return;
    }

    this.imageLoadWorkers = normalizeImageLoadWorkers(workerCount);
    this.elements.imageLoadWorkersInput.min = String(MIN_IMAGE_LOAD_WORKERS);
    this.elements.imageLoadWorkersInput.max = String(getSystemMaxImageLoadWorkers());
    this.elements.imageLoadWorkersInput.step = '1';
    this.elements.imageLoadWorkersInput.value = String(this.imageLoadWorkers);
    if (persist) {
      saveStoredImageLoadWorkers(this.imageLoadWorkers);
    }
  }

  setRulersVisible(enabled: boolean, persist = false): void {
    if (this.disposed) {
      return;
    }

    this.rulersVisible = enabled;
    this.elements.rulersMenuItem.setAttribute('aria-checked', enabled ? 'true' : 'false');
    if (persist) {
      saveStoredRulersVisible(enabled);
    }
  }

  private async handleFolderSelected(files: File[], options: { overrideLimits?: boolean } = {}): Promise<void> {
    if (this.disposed || files.length === 0) {
      return;
    }

    if (!options.overrideLimits) {
      const admission = createFolderLoadAdmission(getFolderLoadStats(files), DEFAULT_FOLDER_LOAD_LIMITS);
      if (admission.exceeded) {
        const confirmed = await this.folderLoadDialog.confirm(admission, DEFAULT_FOLDER_LOAD_LIMITS);
        if (!confirmed || this.disposed) {
          return;
        }
        this.callbacks.onFolderSelected(files, { overrideLimits: true });
        return;
      }
    }

    if (options.overrideLimits) {
      this.callbacks.onFolderSelected(files, { overrideLimits: true });
      return;
    }

    this.callbacks.onFolderSelected(files);
  }

  setRgbViewLoading(displayBusy: boolean, overlayLoading = displayBusy): void {
    if (this.disposed) {
      return;
    }

    this.isDisplayBusy = displayBusy;
    this.isDisplayOverlayLoading = overlayLoading;
    this.closeViewerContextMenu();
    if (displayBusy) {
      this.hideScreenshotSelection();
    }
    if (this.hasActiveChannelImage) {
      this.renderChannelViewControls();
    }
    this.updateFileMenuItemsDisabled();
    this.updateLoadingOverlayVisibility();
  }

  setDisplayCacheBudget(preference: DisplayCacheBudgetPreference, resolvedBudgetMb: number): void {
    if (this.disposed) {
      return;
    }

    this.openedImagesPanel.setDisplayCacheBudget(preference, resolvedBudgetMb);
  }

  setDisplayCacheUsage(snapshot: MemoryUsageSnapshot, budgetBytes: number): void {
    if (this.disposed) {
      return;
    }

    this.openedImagesPanel.setDisplayCacheUsage(snapshot, budgetBytes);
  }

  setTheme(theme: ThemeId, persist = true): void {
    if (this.disposed) {
      return;
    }

    this.themeController.setTheme(theme, { persist });
  }

  setViewerBackground(background: ViewerBackgroundId, persist = true): void {
    if (this.disposed) {
      return;
    }

    this.viewerBackground = background;
    this.elements.viewerBackgroundSelect.value = background;
    this.viewerBackgroundController.setViewerBackground(background);
    if (persist) {
      saveStoredViewerBackground(background);
    }
  }

  setViewerViewportRect(rect: ViewportClientRect): void {
    if (this.disposed) {
      return;
    }

    this.viewerBackgroundController.setViewportRect(rect);
    this.refreshViewerPaneLayout({
      width: Math.max(1, Math.floor(rect.width)),
      height: Math.max(1, Math.floor(rect.height))
    });
    if (this.screenshotSelection) {
      this.renderScreenshotSelectionOverlay();
    }
  }

  setViewerPaneLabels(labels: ViewerPaneLabels): void {
    if (!this.disposed) this.paneControls.setLabels(labels);
  }

  setViewerPaneLayout(layout: ViewerPaneLayoutState): void {
    if (this.disposed) {
      return;
    }

    const nextLayout = normalizeViewerPaneLayout(layout);
    if (sameViewerPaneLayout(this.viewerPaneLayout, nextLayout)) {
      this.refreshViewerPaneLayout();
      return;
    }

    if (this.paneSwapSource) this.closeViewerContextMenu();
    this.viewerPaneLayout = {
      ...nextLayout,
      activePanePath: [...nextLayout.activePanePath]
    };
    if (!this.hasOneVisiblePane()) {
      this.hideScreenshotSelection();
    }
    this.refreshViewerPaneLayout();
    this.updateWindowPaneMenuItemsDisabled();
    this.updateFileMenuItemsDisabled();
  }

  getViewerPaneRenderInfos(): ViewerPaneRenderInfo[] {
    return this.viewerPaneRenderInfos.map(cloneViewerPaneRenderInfo);
  }

  getActiveViewerPane(): ViewerPaneRenderInfo {
    const activePane = this.viewerPaneRenderInfos.find((pane) => pane.active) ?? this.viewerPaneRenderInfos[0];
    return cloneViewerPaneRenderInfo(activePane ?? createFallbackViewerPaneRenderInfo(this.readViewerViewport()));
  }

  resolveViewerPaneAtPoint(point: { x: number; y: number }): ViewerPaneRenderInfo | null {
    const pane = findViewerPaneAtPoint(this.viewerPaneRenderInfos, point)
      ?? this.viewerPaneRenderInfos[0]
      ?? createFallbackViewerPaneRenderInfo(this.readViewerViewport());
    return cloneViewerPaneRenderInfo(pane);
  }

  private resolveViewerPaneAtClientPoint(clientX: number, clientY: number): ViewerPaneRenderInfo {
    const rect = readElementClientRect(this.elements.viewerContainer);
    return this.resolveViewerPaneAtPoint({
      x: clientX - rect.left,
      y: clientY - rect.top
    }) ?? createFallbackViewerPaneRenderInfo(this.readViewerViewport());
  }

  setExposureRange(range: ExposureRange, persist = false): void {
    if (this.disposed) {
      return;
    }
    this.exposureRange = normalizeExposureRange(range);
    this.elements.exposureMinInput.value = String(this.exposureRange.minEv);
    this.elements.exposureMaxInput.value = String(this.exposureRange.maxEv);
    this.colormapPanel.setExposureRange(this.exposureRange);
    if (persist) {
      saveStoredExposureRange(this.exposureRange);
    }
  }

  setExposure(exposureEv: number): void {
    if (this.disposed) {
      return;
    }

    this.colormapPanel.setExposure(exposureEv);
  }

  setDisplayGamma(displayGamma: number): void {
    if (this.disposed) {
      return;
    }

    this.colormapPanel.setDisplayGamma(displayGamma);
  }

  setColormapExposure(exposureEv: number): void {
    if (this.disposed) {
      return;
    }

    this.colormapPanel.setColormapExposure(exposureEv);
  }

  setColormapGamma(gamma: number): void {
    if (this.disposed) {
      return;
    }

    this.colormapPanel.setColormapGamma(gamma);
  }

  setViewerMode(mode: ViewerMode): void {
    if (this.disposed) {
      return;
    }

    if (this.viewerMode !== mode) {
      this.hideScreenshotSelection();
      this.clearViewerKeyboardNavigationInput();
    }
    this.viewerMode = mode;
    this.status.updateActions(mode, !!this.activeSessionId && !this.isViewerLoadBlocked);
    this.elements.imageViewerMenuItem.setAttribute('aria-checked', mode === 'image' ? 'true' : 'false');
    this.elements.panoramaViewerMenuItem.classList.toggle('is-active', mode === 'panorama');
    this.elements.panoramaViewerMenuItem.setAttribute('aria-current', mode === 'panorama' ? 'true' : 'false');
    this.elements.threeDViewerMenuItem.setAttribute('aria-checked', mode === '3d' ? 'true' : 'false');
    this.updatePanoramaDisplayModeMenuItems();
    this.updateAutoFitImageButtonDisabled();
  }

  setPanoramaDisplayMode(mode: PanoramaDisplayMode): void {
    if (this.disposed) {
      return;
    }

    this.panoramaDisplayMode = mode;
    this.updatePanoramaDisplayModeMenuItems();
  }

  setPanoramaLightingMethod(method: PanoramaLightingMethod): void {
    if (this.disposed) {
      return;
    }

    this.panoramaLightingMethod = method;
    this.updatePanoramaDisplayModeMenuItems();
  }

  setThreeDModeAvailable(available: boolean): void {
    if (this.disposed) {
      return;
    }

    this.threeDModeAvailable = available;
    this.updateViewerModeMenuItemsDisabled();
  }

  setEnvironmentSphereMaterial(material: EnvironmentSphereMaterial): void {
    if (this.disposed) {
      return;
    }
    this.environmentSphereMaterial = normalizeEnvironmentSphereMaterial(material);
    this.updateEnvironmentMaterialControls();
  }

  setPathTracingMaxSamples(value: number): void {
    if (this.disposed) return;
    this.pathTracingMaxSamples = normalizePathTracingMaxSamples(value);
    this.elements.pathTracingMaxSamplesInput.value = String(this.pathTracingMaxSamples);
    this.elements.pathTracingMaxSamplesDialogInput.value = String(this.pathTracingMaxSamples);
  }

  setVisualizationMode(mode: VisualizationMode): void {
    if (this.disposed) {
      return;
    }

    this.colormapPanel.setVisualizationMode(mode);
  }

  setColormapOptions(items: Array<{ id: string; label: string }>, activeId: string | null): void {
    if (this.disposed) {
      return;
    }

    this.colormapPanel.setColormapOptions(items, activeId);
    this.exportColormaps = items;
    this.defaultExportColormapId = activeId ?? items[0]?.id ?? '';
    this.exportDialogs?.colormap.setOptions(items, this.defaultExportColormapId);
    this.updateFileMenuItemsDisabled();
  }

  setStokesDefaultSettingsOptions(
    items: Array<{ id: string; label: string }>,
    defaults: StokesColormapDefaultSettings,
    visibility: StokesParameterVisibilitySettings = createDefaultStokesParameterVisibilitySettings()
  ): void {
    if (this.disposed) {
      return;
    }

    this.stokesColormapOptions = items.map((item) => ({ ...item }));
    this.stokesColormapDefaults = cloneStokesColormapDefaultSettings(defaults);
    this.stokesParameterVisibility = cloneStokesParameterVisibilitySettings(visibility);
    const selectOptions = items.map((item) => ({
      value: item.id,
      label: item.label
    }));

    for (const group of STOKES_COLORMAP_DEFAULT_GROUPS) {
      const row = this.getStokesDefaultSettingRow(group);
      const setting = defaults[group];
      const focusedControl = row?.controls.find((control) => control === document.activeElement) ?? null;
      if (!row) {
        continue;
      }

      syncSelectOptions(row.colormapSelect, selectOptions);
      row.colormapSelect.value = findColormapOptionIdByLabel(items, setting.colormapLabel) ?? '';
      const enabled = visibility[group] !== false;
      const tableRow = row.enabledCheckbox.closest('tr');
      tableRow?.classList.toggle('is-stokes-disabled', !enabled);
      row.enabledCheckbox.checked = enabled;
      row.colormapSelect.disabled = items.length === 0 || !enabled;
      row.vminInput.value = formatStokesDefaultNumber(setting.range.min);
      row.vmaxInput.value = formatStokesDefaultNumber(setting.range.max);
      row.vminInput.disabled = !enabled;
      row.vmaxInput.disabled = !enabled;
      row.vminInput.removeAttribute('aria-invalid');
      row.vmaxInput.removeAttribute('aria-invalid');
      row.zeroCenteredCheckbox.checked = setting.zeroCentered;
      row.zeroCenteredCheckbox.disabled = !enabled;

      if (row.modulationCheckbox) {
        row.modulationCheckbox.checked = Boolean(setting.modulation?.enabled);
        row.modulationCheckbox.disabled = !enabled;
      }
      if (row.aolpModeSelect) {
        row.aolpModeSelect.value = setting.modulation?.aolpMode ?? 'value';
        row.aolpModeSelect.disabled = !enabled;
      }

      if (focusedControl && !focusedControl.disabled) {
        focusedControl.focus();
      }
    }
  }

  setMaskInvalidStokesVectors(enabled: boolean): void {
    if (this.disposed) {
      return;
    }

    this.maskInvalidStokesVectors = enabled;
    this.elements.stokesInvalidVectorMaskCheckbox.checked = enabled;
  }

  setChannelRecognitionSettings(settings: ChannelRecognitionSettings): void {
    if (this.disposed) {
      return;
    }

    this.channelRecognitionSettings = cloneChannelRecognitionSettings(settings);
    for (const descriptor of CHANNEL_RECOGNITION_SETTING_DESCRIPTORS) {
      const checkbox = this.getChannelRecognitionCheckbox(descriptor.id);
      if (!checkbox) {
        continue;
      }
      checkbox.checked = this.channelRecognitionSettings[descriptor.id] !== false;
      checkbox.disabled = !descriptor.mutable;
    }
  }

  setChannelRecognitionNameRules(rules: ChannelRecognitionNameRules): void {
    if (this.disposed) {
      return;
    }

    this.channelRecognitionNameRules = cloneChannelRecognitionNameRules(rules);
    this.channelRecognitionNameRuleDraft = this.isChannelRecognitionRuleEditorOpen()
      ? cloneChannelRecognitionNameRules(this.channelRecognitionNameRules)
      : null;
    this.renderChannelRecognitionCustomizationSummary();
    this.renderChannelRecognitionRuleRows(true);
    this.renderChannelViewControls();
  }

  setSpectralRgbGroupingEnabled(enabled: boolean, persist = false): void {
    if (this.disposed) {
      return;
    }

    this.setChannelRecognitionSettings({
      ...this.channelRecognitionSettings,
      'spectral.series': enabled,
      'stokes.spectral': enabled
    });
    if (persist) {
      saveStoredSpectralRgbGroupingSetting(enabled);
    }
  }

  setInvalidValueWarningEnabled(enabled: boolean): void {
    if (this.disposed) {
      return;
    }

    this.invalidValueWarningEnabled = enabled;
    this.elements.appInvalidValueWarningButton.setAttribute('aria-pressed', enabled ? 'true' : 'false');
  }

  setActiveColormap(activeId: string | null): void {
    if (this.disposed) {
      return;
    }

    this.colormapPanel.setActiveColormap(activeId);
    this.activeExportColormapId = activeId ?? '';
    this.exportDialogs?.colormap.setActiveColormap(this.activeExportColormapId);
  }

  setColormapGradient(lut: ColormapLut | null, reversed = false): void {
    if (this.disposed) {
      return;
    }

    this.colormapPanel.setColormapGradient(lut, reversed);
  }

  setColormapReversed(reversed: boolean): void {
    if (this.disposed) {
      return;
    }

    this.colormapPanel.setColormapReversed(reversed);
  }

  setColormapRange(
    range: DisplayLuminanceRange | null,
    autoRange: DisplayLuminanceRange | null,
    alwaysAuto = false,
    zeroCentered = false
  ): void {
    if (this.disposed) {
      return;
    }

    this.colormapPanel.setColormapRange(range, autoRange, alwaysAuto, zeroCentered);
  }

  setStokesDegreeModulationControl(
    label: string | null,
    enabled = false,
    showAolpMode = false,
    aolpMode: StokesAolpDegreeModulationMode = 'value',
    aolpGamma = 1
  ): void {
    if (this.disposed) {
      return;
    }

    this.colormapPanel.setStokesDegreeModulationControl(label, enabled, showAolpMode, aolpMode, aolpGamma);
  }

  setOpenedImageOptions(items: OpenedImageOptionItem[], activeId: string | null): void {
    if (this.disposed) {
      return;
    }

    if (items.length === 0) {
      this.clearViewerKeyboardNavigationInput();
      this.clearScreenshotSelectionMemory();
      this.hideScreenshotSelection();
    }
    this.closeViewerContextMenu();
    if (this.activeSessionId !== activeId) {
      this.pendingExportDialog = null;
    }
    this.activeSessionId = activeId;
    this.updateImageActions();
    const file = items.find(item => item.id === activeId)?.label ?? '';
    this.elements.statusFile.textContent = file;
    this.elements.statusFile.title = file;
    this.openedImageCount = items.length;
    this.openedImagesPanel.setOpenedImageOptions(items, activeId);
    this.colormapPanel.setOpenedImageCount(this.openedImagesPanel.getOpenedImageCount());
    this.windowPreviewController.setOpenedImageCount(items.length);
    this.viewerBackgroundController.setHasOpenImages(items.length > 0);
    this.updateViewerModeMenuItemsDisabled();
    this.updateWindowPaneMenuItemsDisabled();
    this.updateFileMenuItemsDisabled();
    if (items.length === 0 && this.windowPreviewController.isActive()) {
      void this.windowPreviewController.setEnabled(false);
    }
    if (items.length === 0) {
      this.setViewerMode('image');
    }
    if (this.screenshotSelection) {
      this.renderScreenshotSelectionOverlay();
    }
  }

  setExportTarget(target: ExportImageTarget | null): void {
    if (this.disposed) {
      return;
    }

    this.exportTarget = target ? { ...target } : null;
    this.exportDialogs?.image.setTarget(target);
    this.updateFileMenuItemsDisabled();
  }

  getScreenshotSelectionInteractionState(): {
    active: boolean;
    rect: ViewportRect | null;
    activeRegionId: string | null;
    regions: Array<{ id: string; rect: ViewportRect }>;
  } {
    const selection = this.screenshotSelection;
    const renderedRegions = selection ? this.resolveRenderedScreenshotSelectionRegions() : [];
    const activeRegion = renderedRegions.find((region) => region.id === selection?.activeRegionId) ?? null;
    return {
      active: selection !== null,
      rect: activeRegion ? { ...activeRegion.rect } : null,
      activeRegionId: selection?.activeRegionId ?? null,
      regions: renderedRegions.map((region) => ({
          id: region.id,
          rect: { ...region.rect }
        }))
    };
  }

  setScreenshotSelectionRect(
    rect: ViewportRect,
    options: {
      squareSnapped?: boolean;
      snapGuide?: ScreenshotSelectionSnapGuide;
    } = {}
  ): void {
    if (this.disposed || !this.screenshotSelection) {
      return;
    }

    const viewport = this.readViewerViewport();
    const activeRegion = this.getActiveScreenshotRegion();
    if (!activeRegion) {
      return;
    }

    const previousSize = this.resolveScreenshotSelectionRegionOutputBaseSize(activeRegion);
    const nextRect = clampScreenshotSelectionRect(rect, viewport);
    const nextRegion = this.createStoredScreenshotSelectionRegionFromScreenRect(activeRegion.id, nextRect);
    if (!nextRegion) {
      return;
    }
    const nextSize = this.resolveScreenshotSelectionRegionOutputBaseSize(nextRegion);
    if (!sameSize(previousSize, nextSize)) {
      this.lastScreenshotOutputSize = null;
    }
    this.screenshotSelection = {
      ...this.screenshotSelection,
      regions: this.screenshotSelection.regions.map((region) => region.id === activeRegion.id
        ? nextRegion
        : region)
    };
    if (options.squareSnapped !== undefined) {
      this.screenshotSelectionSquareSnapped = options.squareSnapped;
    }
    this.screenshotSelectionSnapGuide = options.snapGuide
      ? { ...options.snapGuide }
      : createEmptySnapGuide();
    this.rememberScreenshotSelectionRegions();
    this.renderScreenshotSelectionOverlay();
  }

  setScreenshotSelectionActiveRegion(regionId: string): void {
    if (this.disposed || !this.screenshotSelection || this.screenshotSelection.activeRegionId === regionId) {
      return;
    }

    if (!this.screenshotSelection.regions.some((region) => region.id === regionId)) {
      return;
    }

    this.screenshotSelection = {
      ...this.screenshotSelection,
      activeRegionId: regionId
    };
    this.screenshotSelectionSquareSnapped = false;
    this.screenshotSelectionSnapGuide = createEmptySnapGuide();
    this.renderScreenshotSelectionOverlay();
  }

  setScreenshotSelectionSnapGuide(guide: ScreenshotSelectionSnapGuide): void {
    if (this.disposed) {
      return;
    }

    this.screenshotSelectionSnapGuide = { ...guide };
    if (this.screenshotSelection) {
      this.renderScreenshotSelectionSnapGuide(this.readViewerViewport());
    }
  }

  setScreenshotSelectionHandle(handle: ScreenshotSelectionHandle | null): void {
    if (this.disposed || !this.screenshotSelection || this.screenshotSelection.hoverHandle === handle) {
      return;
    }

    this.screenshotSelection = {
      ...this.screenshotSelection,
      hoverHandle: handle
    };
    this.renderScreenshotSelectionCursor();
  }

  setScreenshotSelectionResizeActive(active: boolean): void {
    if (this.disposed || this.screenshotSelectionResizeActive === active) {
      return;
    }

    this.screenshotSelectionResizeActive = active;
    if (active && this.screenshotSelection) {
      this.renderScreenshotSelectionOverlay();
    } else {
      this.screenshotSelectionSquareSnapped = false;
      this.screenshotSelectionSnapGuide = createEmptySnapGuide();
      this.elements.screenshotSelectionSize.classList.add('hidden');
      this.renderScreenshotSelectionSquareSnapFeedback();
      this.renderScreenshotSelectionSnapGuide(this.readViewerViewport());
    }
  }

  setScreenshotSelectionSquareSnapActive(active: boolean): void {
    if (this.disposed || this.screenshotSelectionSquareSnapped === active) {
      return;
    }

    this.screenshotSelectionSquareSnapped = active;
    if (this.screenshotSelectionResizeActive && this.screenshotSelection) {
      this.renderScreenshotSelectionOverlay();
    } else {
      this.renderScreenshotSelectionSquareSnapFeedback();
    }
  }

  isScreenshotSelectionActive(): boolean {
    return this.screenshotSelection !== null;
  }

  cancelScreenshotSelection(): void {
    this.hideScreenshotSelection();
  }

  private clearScreenshotSelectionMemory(): void {
    this.lastScreenshotSelectionRegions = null;
    this.lastScreenshotOutputSize = null;
    this.lastScreenshotOutputScale = 1;
  }

  private hideScreenshotSelection(): void {
    this.elements.appShell.classList.remove('is-screenshot-selecting');
    if (!this.screenshotSelection) {
      return;
    }

    this.pendingExportDialog = null;
    this.screenshotSelection = null;
    this.paneControls.setBlocked(this.isViewerLoadBlocked);
    this.screenshotReturnFocus?.focus({ preventScroll: true });
    this.screenshotReturnFocus = null;
    this.screenshotSelectionResizeActive = false;
    this.screenshotSelectionSquareSnapped = false;
    this.screenshotSelectionSnapGuide = createEmptySnapGuide();
    this.elements.screenshotSelectionOverlay.classList.add('hidden');
    this.elements.screenshotSelectionSize.classList.add('hidden');
    this.elements.screenshotSelectionRegions.replaceChildren();
    this.elements.screenshotSelectionMaskPath.setAttribute('d', '');
    this.renderScreenshotSelectionSquareSnapFeedback();
    this.renderScreenshotSelectionSnapGuide(this.readViewerViewport());
    this.elements.viewerContainer.classList.remove(
      'is-screenshot-selecting',
      'is-screenshot-handle-move',
      'is-screenshot-handle-edge-n',
      'is-screenshot-handle-edge-e',
      'is-screenshot-handle-edge-s',
      'is-screenshot-handle-edge-w',
      'is-screenshot-handle-corner-nw',
      'is-screenshot-handle-corner-ne',
      'is-screenshot-handle-corner-se',
      'is-screenshot-handle-corner-sw'
    );
  }

  setExportBatchTarget(target: ExportImageBatchTarget | null): void {
    if (this.disposed) {
      return;
    }

    this.exportBatchTarget = target;
    this.exportDialogs?.batch.setTarget(target);
    this.updateFileMenuItemsDisabled();
  }

  clearImageBrowserPanels(): void {
    if (this.disposed) {
      return;
    }

    this.hasActiveChannelImage = false;
    this.rgbGroupChannelNames = [];
    this.channelThumbnailItems = [];
    this.currentChannelSelection = null;
    this.channelStackScopeKey = 'default';
    this.status.setSelection('', 0, null);
    this.channelThumbnailStrip.clearForNoImage();
    this.globalKeyboardController.normalizeVerticalNavigationTarget();
  }

  setLayerOptions(_items: LayerOptionItem[], _activeIndex: number): void {
    if (this.disposed) {
      return;
    }
  }

  setRgbGroupOptions(
    channelNames: string[],
    selected: DisplaySelection | null,
    channelThumbnailItems: ChannelThumbnailOptionItem[] = [],
    channelStackScopeKey: string = this.resolveDefaultChannelStackScopeKey()
  ): void {
    if (this.disposed) {
      return;
    }

    this.hasActiveChannelImage = true;
    this.rgbGroupChannelNames = [...channelNames];
    this.channelThumbnailItems = [...channelThumbnailItems];
    this.channelStackScopeKey = channelStackScopeKey;
    this.pruneExpandedChannelStackKeys();
    this.revealChannelSelection(selected);
    this.currentChannelSelection = cloneDisplaySelection(selected);
    this.renderChannelViewControls();
  }

  private handleChannelViewValueChange(value: string): void {
    const item = this.channelThumbnailItems.find((entry) => entry.value === value);
    if (!item) {
      return;
    }

    this.currentChannelSelection = cloneDisplaySelection(item.selection);
    this.renderChannelViewControls();
    this.callbacks.onRgbGroupChange(item.selection);
  }

  private handleChannelStackToggle(stackKey: string): void {
    const stack = this.getChannelViewStacks().find((entry) => entry.key === stackKey);
    if (!stack) {
      return;
    }

    const itemByValue = this.getChannelThumbnailItemsByValue();
    const parent = itemByValue.get(stack.parentValue) ?? null;
    const children = stack.childValues
      .map((value) => itemByValue.get(value) ?? null)
      .filter((item): item is ChannelThumbnailOptionItem => item !== null);
    if (!parent || children.length === 0) {
      return;
    }

    const expandedStackKeys = new Set(this.getExpandedChannelStackKeys());
    const expanded = expandedStackKeys.has(stack.key);
    let remappedSelection: DisplaySelection | null = null;

    if (expanded) {
      expandedStackKeys.delete(stack.key);
      if (children.some((child) => sameDisplaySelection(child.selection, this.currentChannelSelection))) {
        remappedSelection = parent.selection;
      }
    } else {
      expandedStackKeys.add(stack.key);
      if (sameDisplaySelection(parent.selection, this.currentChannelSelection)) {
        remappedSelection = children[0]?.selection ?? null;
      }
    }

    this.setExpandedChannelStackKeys(expandedStackKeys);
    if (remappedSelection) {
      this.currentChannelSelection = cloneDisplaySelection(remappedSelection);
    }
    this.renderChannelViewControls();

    if (remappedSelection) {
      this.callbacks.onRgbGroupChange(remappedSelection);
    }
  }

  private getVisibleChannelViewItems(): ChannelViewStackedThumbnailItem[] {
    return selectStackedChannelViewItems(
      this.rgbGroupChannelNames,
      this.channelThumbnailItems,
      this.getExpandedChannelStackKeys(),
      {
        channelRecognitionSettings: this.channelRecognitionSettings,
        channelRecognitionNameRules: this.channelRecognitionNameRules
      }
    );
  }

  private getChannelViewStacks(): ChannelViewStackInfo[] {
    return buildChannelViewStacks(
      this.rgbGroupChannelNames,
      this.channelThumbnailItems,
      {
        channelRecognitionSettings: this.channelRecognitionSettings,
        channelRecognitionNameRules: this.channelRecognitionNameRules
      }
    );
  }

  private getChannelThumbnailItemsByValue(): Map<string, ChannelThumbnailOptionItem> {
    return new Map(this.channelThumbnailItems.map((item) => [item.value, item]));
  }

  private getExpandedChannelStackKeys(): Set<string> {
    const existing = this.expandedChannelStackKeysByScope.get(this.channelStackScopeKey);
    if (existing) {
      return existing;
    }

    const created = new Set<string>();
    this.expandedChannelStackKeysByScope.set(this.channelStackScopeKey, created);
    return created;
  }

  private setExpandedChannelStackKeys(stackKeys: ReadonlySet<string>): void {
    this.expandedChannelStackKeysByScope.set(this.channelStackScopeKey, new Set(stackKeys));
  }

  private pruneExpandedChannelStackKeys(): void {
    const current = this.getExpandedChannelStackKeys();
    const pruned = pruneExpandedChannelStackKeys(
      this.rgbGroupChannelNames,
      this.channelThumbnailItems,
      current,
      {
        channelRecognitionSettings: this.channelRecognitionSettings,
        channelRecognitionNameRules: this.channelRecognitionNameRules
      }
    );
    if (!sameStringSet(current, pruned)) {
      this.setExpandedChannelStackKeys(pruned);
    }
  }

  private revealChannelSelection(selection: DisplaySelection | null): void {
    if (!selection) {
      return;
    }

    const itemByValue = this.getChannelThumbnailItemsByValue();
    const expandedStackKeys = new Set(this.getExpandedChannelStackKeys());
    for (const stack of this.getChannelViewStacks()) {
      const parent = itemByValue.get(stack.parentValue);
      if (parent && sameDisplaySelection(parent.selection, selection)) {
        expandedStackKeys.delete(stack.key);
        this.setExpandedChannelStackKeys(expandedStackKeys);
        return;
      }
      for (const childValue of stack.childValues) {
        const child = itemByValue.get(childValue);
        if (child && sameDisplaySelection(child.selection, selection)) {
          expandedStackKeys.add(stack.key);
          this.setExpandedChannelStackKeys(expandedStackKeys);
          return;
        }
      }
    }
  }

  private resolveDefaultChannelStackScopeKey(): string {
    return this.activeSessionId ? `${this.activeSessionId}:0` : 'default';
  }

  private renderChannelViewControls(): void {
    this.pruneExpandedChannelStackKeys();
    const visibleItems = this.getVisibleChannelViewItems();
    const selectedItem = findSelectedChannelViewItem(visibleItems, this.currentChannelSelection) ?? visibleItems[0] ?? null;
    const selectedValue = selectedItem?.value ?? '';
    if (!findSelectedChannelViewItem(visibleItems, this.currentChannelSelection) && selectedItem) {
      this.currentChannelSelection = cloneDisplaySelection(selectedItem.selection);
    }

    if (this.hasActiveChannelImage) {
      this.status.setSelection(
        selectedItem?.label ?? '',
        this.rgbGroupChannelNames.length,
        this.callbacks.getScreenshotSelectionContext().imageSize
      );
      this.channelThumbnailStrip.setChannelViewItems(visibleItems, selectedValue);
    } else {
      this.channelThumbnailStrip.clearForNoImage();
    }

    this.globalKeyboardController.normalizeVerticalNavigationTarget();
  }

  setProbeReadout(
    mode: 'Hover' | 'Locked',
    sample: PixelSample | null,
    colorPreview: ProbeColorPreview | null,
    imageSize: ProbeCoordinateImageSize | null = null
  ): void {
    if (this.disposed) {
      return;
    }

    this.probeReadoutController.setProbeReadout(mode, sample, colorPreview, imageSize);
  }

  setSpectralReadout(readout: SpectralPlotReadoutModel): void {
    if (this.disposed) {
      return;
    }

    if (this.spectralPlotPanel) {
      this.spectralPlotPanel.setReadout(readout);
    } else if (this.pendingSpectralReadout) {
      // A pointer move or a file switch can replace the sample during the import.
      this.pendingSpectralReadout = readout;
    } else if (readout.visible) {
      this.pendingSpectralReadout = readout;
      void this.loadSpectralPlot();
    }
  }

  private async loadSpectralPlot(): Promise<void> {
    try {
      const { SpectralPlotPanel } = await import('./spectral-plot-panel');
      if (!this.pendingSpectralReadout?.visible) return;
      this.spectralPlotPanel = new SpectralPlotPanel(this.elements);
      this.disposables.addDisposable(this.spectralPlotPanel);
      this.spectralPlotPanel.setReadout(this.pendingSpectralReadout);
    } catch {
      if (this.pendingSpectralReadout?.visible) {
        this.setError('Could not display the spectral plot. Reload the viewer to try again.');
      }
    } finally {
      this.pendingSpectralReadout = null;
    }
  }

  setMetadata(metadata: ExrMetadataEntry[] | null): void {
    if (this.disposed) {
      return;
    }

    setMetadata(this.elements, metadata);
    this.metadataDialog.setAvailable((metadata?.length ?? 0) > 0);
    this.notifyDesktopCommandStateChanged();
  }

  setRoiReadout(readout: { roi: ImageRoi | null; stats: RoiStats | null }): void {
    if (this.disposed) {
      return;
    }

    setRoiReadout(this.elements, readout);
  }

  setViewerStateReadout(readout: ViewerStateReadoutModel): void {
    if (this.disposed) {
      return;
    }

    this.status.setView(readout);
    this.viewerStatePanel.setReadout(readout);
  }

  setImageStats(readout: ImageStatsReadoutModel): void {
    if (this.disposed) {
      return;
    }

    this.elements.appInvalidValueWarningButton.classList.toggle(
      'has-invalid-values',
      readout.hasActiveImage && !readout.isLoading && hasInvalidImageValues(readout.stats)
    );
    setImageStats(this.elements, readout);
  }

  executeDesktopCommand(commandId: DesktopCommandId): void {
    if (this.disposed) {
      return;
    }

    switch (commandId) {
      case 'openFile':
        this.callbacks.onOpenFileClick();
        return;
      case 'openFolder':
        this.callbacks.onOpenFolderClick();
        return;
      case 'exportImage':
        this.openExportImageDialog();
        return;
      case 'exportScreenshot':
        this.startScreenshotSelectionFromAction();
        return;
      case 'exportBatch':
        this.openExportImageBatchDialogFromAction();
        return;
      case 'exportColormap':
        this.openExportColormapDialogFromAction();
        return;
      case 'copyImage':
        this.copyImageToClipboardFromContextMenu();
        return;
      case 'reloadAll':
        if (!this.elements.reloadAllOpenedImagesButton.disabled) {
          this.callbacks.onReloadAllOpenedImages();
        }
        return;
      case 'closeAll':
        if (!this.elements.closeAllOpenedImagesButton.disabled) {
          this.callbacks.onCloseAllOpenedImages();
        }
        return;
      case 'settings':
        this.settingsDialog.openDialog();
        return;
      case 'metadata':
        this.metadataDialog.openDialog();
        return;
      case 'viewerModeImage':
        if (!this.elements.imageViewerMenuItem.disabled) {
          this.callbacks.onViewerModeChange('image');
        }
        return;
      case 'viewerModePanorama':
        if (!this.elements.panoramaViewerMenuItem.disabled) {
          this.callbacks.onPanoramaDisplayModeChange?.('image');
          this.callbacks.onViewerModeChange('panorama');
        }
        return;
      case 'viewerModeEnvironmentPathTracing':
        if (!this.elements.environmentPathTracingMenuItem.disabled) {
          this.callbacks.onPanoramaLightingMethodChange?.('pathTracing');
          this.callbacks.onPanoramaDisplayModeChange?.('environmentLighting');
          this.callbacks.onViewerModeChange('panorama');
        }
        return;
      case 'viewerMode3d':
        if (!this.elements.threeDViewerMenuItem.disabled) {
          this.callbacks.onViewerModeChange('3d');
        }
        return;
      case 'pathTracingMaxSamples':
        this.openPathTracingMaxSamplesDialog();
        return;
      case 'toggleRulers': {
        const enabled = !this.rulersVisible;
        this.setRulersVisible(enabled, true);
        this.callbacks.onRulersVisibleChange(enabled);
        return;
      }
      case 'windowPreviewNormal':
        void this.windowPreviewController.setEnabled(false);
        return;
      case 'windowPreviewFullscreen':
        if (!this.elements.windowFullScreenPreviewMenuItem.disabled) {
          void this.windowPreviewController.setEnabled(true);
        }
        return;
      case 'paneReset':
        this.showSinglePaneFromAction();
        return;
      case 'paneSplitVertical':
        this.splitViewerPaneFromAction('vertical');
        return;
      case 'paneSplitHorizontal':
        this.splitViewerPaneFromAction('horizontal');
        return;
      case 'toggleAppFullscreen':
        this.elements.appFullscreenButton.click();
        return;
      case 'clearRecentFiles':
        return;
    }
  }

  getDesktopCommandState(): Partial<Record<DesktopCommandId, boolean>> {
    return {
      openFile: !this.isLoading,
      openFolder: !this.isLoading,
      exportImage: !this.elements.exportImageButton.disabled,
      exportScreenshot: !this.elements.exportScreenshotButton.disabled,
      exportBatch: !this.elements.exportImageBatchButton.disabled,
      exportColormap: !this.elements.exportColormapButton.disabled,
      copyImage: !this.elements.viewerContextCopyImageButton.disabled,
      reloadAll: !this.elements.reloadAllOpenedImagesButton.disabled,
      closeAll: !this.elements.closeAllOpenedImagesButton.disabled,
      settings: true,
      metadata: !this.elements.appMetadataButton.disabled,
      viewerModeImage: !this.elements.imageViewerMenuItem.disabled,
      viewerModePanorama: !this.elements.panoramaViewerMenuItem.disabled,
      viewerModeEnvironmentPathTracing: !this.elements.environmentPathTracingMenuItem.disabled,
      pathTracingMaxSamples: !this.elements.pathTracingMaxSamplesMenuItem.disabled,
      viewerMode3d: !this.elements.threeDViewerMenuItem.disabled,
      toggleRulers: this.openedImageCount > 0 && !this.isViewerLoadBlocked,
      windowPreviewNormal: true,
      windowPreviewFullscreen: !this.elements.windowFullScreenPreviewMenuItem.disabled,
      paneReset: !this.elements.windowSinglePaneMenuItem.disabled,
      paneSplitVertical: !this.elements.windowSplitVerticalMenuItem.disabled,
      paneSplitHorizontal: !this.elements.windowSplitHorizontalMenuItem.disabled,
      toggleAppFullscreen: !this.elements.appFullscreenButton.disabled,
      clearRecentFiles: true
    };
  }

  showDropOverlay(show: boolean): void {
    if (this.disposed) {
      return;
    }

    this.dragDropController.showOverlay(show);
  }

  private clearViewerKeyboardNavigationInput(): void {
    this.globalKeyboardController.clearViewerKeyboardNavigationInput();
  }

  private updateLoadingOverlayVisibility(): void {
    if (this.disposed) {
      return;
    }

    this.loadingOverlayDisclosure.setLoading(
      (this.isViewerLoadBlocked && !this.downloadProgress) || this.isDisplayOverlayLoading
    );
  }

  private renderLoadingOverlayPhase(phase: LoadingOverlayPhase): void {
    if (this.disposed) {
      return;
    }

    renderLoadingOverlayPhase(this.elements, phase);
  }

  private startScreenshotSelectionFromAction(returnFocus = this.elements.fileMenuButton): void {
    if (this.elements.exportScreenshotButton.disabled) {
      return;
    }

    this.clearViewerKeyboardNavigationInput();
    this.topMenuController.closeAll();
    if (!this.hasOneVisiblePane()) {
      this.closeViewerContextMenu();
      void this.showExportDialog('image', (dialogs) => dialogs.image.openDialog({
        kind: 'comparison',
        filename: 'comparison.png'
      }, returnFocus));
      return;
    }
    this.startScreenshotSelection();
    if (this.screenshotSelection) {
      this.screenshotReturnFocus = returnFocus;
      this.elements.screenshotSelectionFitButton.focus({ preventScroll: true });
    }
  }

  private startScreenshotSelection(): void {
    if (
      this.disposed ||
      this.openedImageCount === 0 ||
      this.isViewerLoadBlocked ||
      this.isDisplayBusy ||
      !this.hasOneVisiblePane()
    ) {
      return;
    }

    this.closeViewerContextMenu();
    const viewport = this.readViewerViewport();
    const coordinateSpace = this.getCurrentScreenshotSelectionCoordinateSpace();
    const previousRegions = this.lastScreenshotSelectionRegions?.filter((region) => (
      region.coordinateSpace === coordinateSpace
    ));
    const regions = previousRegions?.length
      ? previousRegions
          .map((region) => this.normalizeStoredScreenshotSelectionRegion({
            ...cloneStoredScreenshotSelectionRegion(region),
            id: this.allocateScreenshotSelectionRegionId()
          }))
          .filter((region): region is StoredScreenshotSelectionRegion => region !== null)
      : [];
    if (regions.length === 0) {
      const defaultRegion = this.createStoredScreenshotSelectionRegionFromScreenRect(
        this.allocateScreenshotSelectionRegionId(),
        createDefaultScreenshotSelectionRect(viewport)
      );
      if (!defaultRegion) {
        return;
      }
      regions.push(defaultRegion);
    }
    if (previousRegions && previousRegions.some((region, index) => {
      const nextRegion = regions[index];
      return nextRegion ? !sameSize(
        this.resolveScreenshotSelectionRegionOutputBaseSize(region),
        this.resolveScreenshotSelectionRegionOutputBaseSize(nextRegion)
      ) : false;
    })) {
      this.lastScreenshotOutputSize = null;
    }
    this.screenshotSelection = {
      regions,
      activeRegionId: regions[regions.length - 1]?.id ?? regions[0]!.id,
      hoverHandle: null
    };
    this.screenshotSelectionResizeActive = false;
    this.screenshotSelectionSquareSnapped = false;
    this.screenshotSelectionSnapGuide = createEmptySnapGuide();
    this.rememberScreenshotSelectionRegions();
    this.closeExportDialogs();
    this.topMenuController.closeAll(false);
    this.elements.screenshotSelectionOverlay.classList.remove('hidden');
    this.status.setSelecting(false);
    this.paneControls.setBlocked(true);
    this.elements.appShell.classList.add('is-screenshot-selecting');
    this.elements.viewerContainer.classList.add('is-screenshot-selecting');
    this.renderScreenshotSelectionOverlay();
  }

  private openScreenshotExportDialog(): void {
    if (!this.screenshotSelection || this.elements.exportScreenshotButton.disabled) {
      return;
    }

    const regions = this.resolveScreenshotExportRegions();
    if (regions.length === 0) {
      return;
    }
    const baseFilename = this.exportTarget?.filename ?? 'image.png';
    if (regions.length === 1) {
      const region = regions[0]!;
      void this.showExportDialog('image', (dialogs) => dialogs.image.openDialog({
        filename: buildScreenshotExportFilename(baseFilename),
        kind: 'screenshot',
        ...cloneScreenshotRegionCrop(region),
        outputWidth: region.outputWidth,
        outputHeight: region.outputHeight
      }));
      return;
    }

    void this.showExportDialog('image', (dialogs) => dialogs.image.openDialog({
      filename: buildScreenshotRegionsArchiveFilename(baseFilename),
      baseFilename,
      kind: 'screenshot-regions',
      regions,
      outputScale: this.lastScreenshotOutputScale
    }));
  }

  private fitScreenshotSelectionToCurrentImage(): void {
    if (this.disposed || !this.screenshotSelection) {
      return;
    }

    const rect = this.callbacks.getScreenshotFitRect();
    if (!rect) {
      return;
    }

    this.setScreenshotSelectionResizeActive(false);
    this.setScreenshotSelectionRect(rect, {
      squareSnapped: false,
      snapGuide: createEmptySnapGuide()
    });
  }

  private addScreenshotSelectionRegion(): void {
    if (this.disposed || !this.screenshotSelection) {
      return;
    }

    const activeRegion = this.getActiveScreenshotRegion();
    if (!activeRegion) {
      return;
    }

    const region = this.createOffsetStoredScreenshotSelectionRegion(
      activeRegion,
      this.allocateScreenshotSelectionRegionId()
    );
    if (!region) {
      return;
    }
    this.screenshotSelection = {
      ...this.screenshotSelection,
      regions: [...this.screenshotSelection.regions, region],
      activeRegionId: region.id,
      hoverHandle: null
    };
    this.lastScreenshotOutputSize = null;
    this.rememberScreenshotSelectionRegions();
    this.renderScreenshotSelectionOverlay();
  }

  private deleteActiveScreenshotSelectionRegion(options: { cancelWhenLast?: boolean } = { cancelWhenLast: true }): void {
    if (this.disposed || !this.screenshotSelection) {
      return;
    }

    const activeRegionId = this.screenshotSelection.activeRegionId;
    const activeIndex = this.screenshotSelection.regions.findIndex((region) => region.id === activeRegionId);
    if (activeIndex < 0) {
      return;
    }

    if (this.screenshotSelection.regions.length <= 1) {
      if (options.cancelWhenLast !== false) {
        this.hideScreenshotSelection();
      }
      return;
    }

    const regions = this.screenshotSelection.regions.filter((region) => region.id !== activeRegionId);
    const nextActiveRegion = regions[Math.min(activeIndex, regions.length - 1)] ?? regions[0]!;
    this.screenshotSelection = {
      ...this.screenshotSelection,
      regions,
      activeRegionId: nextActiveRegion.id,
      hoverHandle: null
    };
    this.lastScreenshotOutputSize = null;
    this.screenshotSelectionSquareSnapped = false;
    this.screenshotSelectionSnapGuide = createEmptySnapGuide();
    this.rememberScreenshotSelectionRegions();
    this.renderScreenshotSelectionOverlay();
  }

  private closeExportDialogs(): void {
    this.pendingExportDialog = null;
    this.exportDialogs?.image.close(false);
    this.exportDialogs?.batch.close(false);
    this.exportDialogs?.colormap.close(false);
  }

  private async showExportDialog(
    kind: ExportDialogKind,
    open: (dialogs: ExportDialogs) => void
  ): Promise<void> {
    if (!this.exportDialogs) {
      // Escape, a new image, or another command can supersede an in-flight import.
      const request = { kind };
      this.pendingExportDialog = request;
      try {
        const { ExportDialogs } = exportDialogModule ?? await preloadExportDialogs();
        if (this.disposed || this.pendingExportDialog !== request) return;
        const dialogs = new ExportDialogs(this.elements, this.callbacks, {
          hide: () => this.hideScreenshotSelection(),
          setScale: (scale) => { this.lastScreenshotOutputScale = scale; },
          setSize: (size) => { this.lastScreenshotOutputSize = { ...size }; }
        });
        this.disposables.addDisposable(dialogs);
        dialogs.image.setTarget(this.exportTarget);
        dialogs.batch.setTarget(this.exportBatchTarget);
        dialogs.colormap.setOptions(this.exportColormaps, this.defaultExportColormapId);
        dialogs.colormap.setActiveColormap(this.activeExportColormapId);
        this.exportDialogs = dialogs;
      } catch (error) {
        if (this.pendingExportDialog === request) {
          this.setError(error instanceof Error ? error.message : 'Failed to load export dialogs.');
        }
        return;
      } finally {
        if (this.pendingExportDialog === request) this.pendingExportDialog = null;
      }
    }

    if (kind !== 'image') this.exportDialogs.image.close(false);
    if (kind !== 'batch') this.exportDialogs.batch.close(false);
    if (kind !== 'colormap') this.exportDialogs.colormap.close(false);
    open(this.exportDialogs);
  }

  private openExportImageDialog(): void {
    if (this.elements.exportImageButton.disabled) {
      return;
    }

    this.clearViewerKeyboardNavigationInput();
    this.topMenuController.closeAll();
    void this.showExportDialog('image', (dialogs) => dialogs.image.openDialog());
  }

  private openExportImageBatchDialogFromAction(): void {
    if (this.elements.exportImageBatchButton.disabled) {
      return;
    }

    this.clearViewerKeyboardNavigationInput();
    this.topMenuController.closeAll();
    void this.showExportDialog('batch', (dialogs) => dialogs.batch.openDialog());
  }

  private openExportColormapDialogFromAction(): void {
    if (this.elements.exportColormapButton.disabled) {
      return;
    }

    this.clearViewerKeyboardNavigationInput();
    this.topMenuController.closeAll();
    void this.showExportDialog('colormap', (dialogs) => dialogs.colormap.openDialog());
  }

  private openScreenshotBatchExportDialog(): void {
    if (!this.screenshotSelection || this.elements.screenshotSelectionExportBatchButton.disabled) {
      return;
    }

    const regions = this.resolveScreenshotExportRegions();
    if (regions.length === 0) {
      return;
    }
    void this.showExportDialog('batch', (dialogs) => dialogs.batch.openDialog({
      mode: 'screenshot',
      screenshots: regions,
      outputScale: this.lastScreenshotOutputScale
    }));
  }

  private resolveScreenshotExportRegions(): ExportScreenshotRegionItem[] {
    if (!this.screenshotSelection) {
      return [];
    }

    let resetSingleOutputSize = false;
    const normalizedRegions = this.screenshotSelection.regions
      .map((region) => {
        const normalized = this.normalizeStoredScreenshotSelectionRegion(region);
        if (normalized && !sameSize(
          this.resolveScreenshotSelectionRegionOutputBaseSize(region),
          this.resolveScreenshotSelectionRegionOutputBaseSize(normalized)
        )) {
          resetSingleOutputSize = true;
        }
        return normalized;
      })
      .filter((region): region is StoredScreenshotSelectionRegion => region !== null);
    const exportRegions = normalizedRegions
      .map((region) => this.resolveExportScreenshotRegionCrop(region))
      .filter((region): region is ScreenshotRegionCrop => region !== null);
    if (exportRegions.some((region, index) => {
      const source = normalizedRegions[index];
      return source ? !sameSize(
        this.resolveScreenshotSelectionRegionOutputBaseSize(source),
        getScreenshotRegionCropSize(region)
      ) : false;
    })) {
      resetSingleOutputSize = true;
    }
    if (exportRegions.length === 0) {
      return [];
    }
    if (resetSingleOutputSize) {
      this.lastScreenshotOutputSize = null;
    }
    this.screenshotSelection = {
      ...this.screenshotSelection,
      regions: normalizedRegions
    };
    this.rememberScreenshotSelectionRegions();

    const count = exportRegions.length;
    return exportRegions.map((region, index) => {
      const cropSize = getScreenshotRegionCropSize(region);
      const singleOutputSize = count === 1 ? this.lastScreenshotOutputSize : null;
      const outputSize = singleOutputSize ?? {
        width: Math.max(1, Math.round(cropSize.width * (count > 1 ? this.lastScreenshotOutputScale : 1))),
        height: Math.max(1, Math.round(cropSize.height * (count > 1 ? this.lastScreenshotOutputScale : 1)))
      };
      return {
        id: normalizedRegions[index]?.id ?? `screenshot-region-${index + 1}`,
        label: `Region ${index + 1}`,
        index,
        count,
        ...region,
        outputWidth: outputSize.width,
        outputHeight: outputSize.height
      };
    });
  }

  private renderScreenshotSelectionOverlay(): void {
    const selection = this.screenshotSelection;
    if (!selection) {
      return;
    }

    let resetSingleOutputSize = false;
    const normalizedRegions = selection.regions
      .map((region) => {
        const normalized = this.normalizeStoredScreenshotSelectionRegion(region);
        if (normalized && !sameSize(
          this.resolveScreenshotSelectionRegionOutputBaseSize(region),
          this.resolveScreenshotSelectionRegionOutputBaseSize(normalized)
        )) {
          resetSingleOutputSize = true;
        }
        return normalized;
      })
      .filter((region): region is StoredScreenshotSelectionRegion => region !== null);
    if (resetSingleOutputSize) {
      this.lastScreenshotOutputSize = null;
    }
    const renderedRegions = this.resolveRenderedScreenshotSelectionRegions(normalizedRegions);
    const activeRegion = renderedRegions.find((region) => region.id === selection.activeRegionId) ?? renderedRegions[renderedRegions.length - 1] ?? null;
    if (!activeRegion) {
      this.hideScreenshotSelection();
      return;
    }

    this.screenshotSelection = {
      ...selection,
      regions: normalizedRegions,
      activeRegionId: activeRegion.id
    };
    this.rememberScreenshotSelectionRegions();
    const viewport = this.readViewerViewport();
    this.renderScreenshotSelectionMask(renderedRegions, viewport);
    this.renderInactiveScreenshotSelectionRegions(renderedRegions, activeRegion.id);
    setBoxStyle(this.elements.screenshotSelectionBox, activeRegion.rect.x, activeRegion.rect.y, activeRegion.rect.width, activeRegion.rect.height);
    this.elements.screenshotSelectionBox.classList.toggle('is-multi-region-active', renderedRegions.length > 1);
    this.renderScreenshotSelectionRegionBadge(
      this.elements.screenshotSelectionBox.querySelector<HTMLElement>('.screenshot-selection-region-badge'),
      renderedRegions.findIndex((region) => region.id === activeRegion.id) + 1
    );
    this.renderScreenshotSelectionSnapGuide(viewport);
    this.renderScreenshotSelectionSize(activeRegion.source, activeRegion.rect, viewport);
    this.renderScreenshotSelectionSquareSnapFeedback();

    const controlsWidth = this.elements.screenshotSelectionControls.offsetWidth || 244;
    const controlsHeight = this.elements.screenshotSelectionControls.offsetHeight || 34;
    const controlsX = Math.min(
      Math.max(8, activeRegion.rect.x + activeRegion.rect.width - controlsWidth),
      Math.max(8, viewport.width - controlsWidth - 8)
    );
    const belowY = activeRegion.rect.y + activeRegion.rect.height + 8;
    const controlsY = belowY + controlsHeight <= viewport.height
      ? belowY
      : Math.max(8, activeRegion.rect.y - controlsHeight - 8);
    setPositionStyle(this.elements.screenshotSelectionControls, controlsX, controlsY);
    if (renderedRegions.length <= 1 && document.activeElement === this.elements.screenshotSelectionDeleteButton) {
      this.elements.screenshotSelectionFitButton.focus({ preventScroll: true });
    }
    this.elements.screenshotSelectionDeleteButton.disabled = renderedRegions.length <= 1;
    this.renderScreenshotSelectionCursor();
  }

  private renderScreenshotSelectionMask(regions: RenderedScreenshotSelectionRegion[], viewport: ViewportInfo): void {
    for (const element of [
      this.elements.screenshotSelectionMaskTop,
      this.elements.screenshotSelectionMaskRight,
      this.elements.screenshotSelectionMaskBottom,
      this.elements.screenshotSelectionMaskLeft
    ]) {
      element.classList.add('hidden');
    }

    this.elements.screenshotSelectionMaskSvg.setAttribute('viewBox', `0 0 ${viewport.width} ${viewport.height}`);
    const maskRegions = unionScreenshotSelectionRects(regions.map((region) => region.rect));
    const path = [
      `M0 0 H${viewport.width} V${viewport.height} H0 Z`,
      ...maskRegions.map((region) => {
        const { x, y, width, height } = region;
        return `M${x} ${y} H${x + width} V${y + height} H${x} Z`;
      })
    ].join(' ');
    this.elements.screenshotSelectionMaskPath.setAttribute('d', path);
  }

  private renderInactiveScreenshotSelectionRegions(
    regions: RenderedScreenshotSelectionRegion[],
    activeRegionId: string
  ): void {
    const fragment = document.createDocumentFragment();
    regions.forEach((region, index) => {
      if (region.id === activeRegionId) {
        return;
      }

      const box = document.createElement('div');
      box.className = 'screenshot-selection-region-box';
      box.dataset.regionId = region.id;
      setBoxStyle(box, region.rect.x, region.rect.y, region.rect.width, region.rect.height);
      const badge = document.createElement('span');
      badge.className = 'screenshot-selection-region-badge';
      this.renderScreenshotSelectionRegionBadge(badge, index + 1);
      box.append(badge);
      fragment.append(box);
    });
    this.elements.screenshotSelectionRegions.replaceChildren(fragment);
  }

  private renderScreenshotSelectionRegionBadge(element: HTMLElement | null, index: number): void {
    if (!element) {
      return;
    }

    element.textContent = String(index);
    element.classList.toggle('hidden', index <= 0 || (this.screenshotSelection?.regions.length ?? 0) <= 1);
  }

  private renderScreenshotSelectionSize(
    region: StoredScreenshotSelectionRegion,
    rect: ViewportRect,
    viewport: ViewportInfo
  ): void {
    const sizeElement = this.elements.screenshotSelectionSize;
    if (!this.screenshotSelectionResizeActive) {
      sizeElement.classList.add('hidden');
      sizeElement.classList.remove('is-square-snapped');
      return;
    }

    const squareSnapped = this.shouldShowScreenshotSelectionSquareSnapFeedback();
    const prefix = squareSnapped ? '1:1 · ' : '';
    const baseSize = this.resolveScreenshotSelectionRegionOutputBaseSize(region);
    sizeElement.textContent =
      `${prefix}${Math.max(1, Math.round(baseSize.width))} x ${Math.max(1, Math.round(baseSize.height))}`;
    sizeElement.classList.toggle('is-square-snapped', squareSnapped);
    sizeElement.classList.remove('hidden');
    const labelWidth = sizeElement.offsetWidth || 72;
    const labelHeight = sizeElement.offsetHeight || 24;
    const x = clamp(
      rect.x + (rect.width - labelWidth) * 0.5,
      8,
      Math.max(8, viewport.width - labelWidth - 8)
    );
    const outsideTop = rect.y - labelHeight - 8;
    const y = outsideTop >= 8
      ? outsideTop
      : clamp(rect.y + 8, 8, Math.max(8, viewport.height - labelHeight - 8));
    setPositionStyle(sizeElement, x, y);
  }

  private renderScreenshotSelectionSquareSnapFeedback(): void {
    const active = this.shouldShowScreenshotSelectionSquareSnapFeedback();
    this.elements.screenshotSelectionBox.classList.toggle('is-square-snapped', active);
    this.elements.screenshotSelectionSize.classList.toggle('is-square-snapped', active);
  }

  private getCurrentScreenshotSelectionCoordinateSpace(): StoredScreenshotSelectionRegion['coordinateSpace'] {
    return this.callbacks.getScreenshotSelectionContext().viewerMode !== 'image'
      ? 'viewport'
      : 'image';
  }

  private createStoredScreenshotSelectionRegionFromScreenRect(
    id: string,
    rect: ViewportRect
  ): StoredScreenshotSelectionRegion | null {
    const viewport = this.readViewerViewport();
    const context = this.callbacks.getScreenshotSelectionContext();
    if (context.viewerMode === 'panorama') {
      return {
        id,
        coordinateSpace: 'viewport',
        projectionRect: screenRectToPanoramaProjectionRect(rect, viewport, context.view.panoramaHfovDeg)
      };
    }

    if (context.viewerMode === '3d') {
      return {
        id,
        coordinateSpace: 'viewport',
        projectionRect: clampScreenshotSelectionRect(rect, viewport)
      };
    }

    if (!context.imageSize) {
      return null;
    }

    const imageRect = screenRectToImageRect(rect, context.view, viewport, context.imageSize);
    return imageRect
      ? {
          id,
          coordinateSpace: 'image',
          imageRect
        }
      : null;
  }

  private normalizeStoredScreenshotSelectionRegion(
    region: StoredScreenshotSelectionRegion
  ): StoredScreenshotSelectionRegion | null {
    const context = this.callbacks.getScreenshotSelectionContext();
    if (region.coordinateSpace === 'image') {
      if (!context.imageSize) {
        return null;
      }

      return {
        ...region,
        imageRect: clampScreenshotSelectionImageRect(region.imageRect, context.imageSize)
      };
    }

    return cloneStoredScreenshotSelectionRegion(region);
  }

  private resolveRenderedScreenshotSelectionRegions(
    regions: StoredScreenshotSelectionRegion[] = this.screenshotSelection?.regions ?? []
  ): RenderedScreenshotSelectionRegion[] {
    const viewport = this.readViewerViewport();
    const context = this.callbacks.getScreenshotSelectionContext();
    const rendered: RenderedScreenshotSelectionRegion[] = [];
    for (const region of regions) {
      const rect = this.materializeStoredScreenshotSelectionRegion(region, viewport, context);
      if (!rect) {
        continue;
      }

      rendered.push({
        id: region.id,
        source: region,
        rect
      });
    }

    return rendered;
  }

  private materializeStoredScreenshotSelectionRegion(
    region: StoredScreenshotSelectionRegion,
    viewport: ViewportInfo,
    context: ScreenshotSelectionContext
  ): ViewportRect | null {
    if (region.coordinateSpace === 'image') {
      return imageRectToScreenRect(region.imageRect, context.view, viewport);
    }

    return context.viewerMode === 'panorama'
      ? panoramaProjectionRectToScreenRect(region.projectionRect, viewport, context.view.panoramaHfovDeg)
      : clampScreenshotSelectionRect(region.projectionRect, viewport);
  }

  private resolveExportScreenshotRegionCrop(region: StoredScreenshotSelectionRegion): ScreenshotRegionCrop | null {
    if (region.coordinateSpace === 'image') {
      return {
        coordinateSpace: 'image',
        imageRect: { ...region.imageRect }
      };
    }

    const viewport = this.readViewerViewport();
    const context = this.callbacks.getScreenshotSelectionContext();
    const rect = this.materializeStoredScreenshotSelectionRegion(region, viewport, context);
    if (!rect) {
      return null;
    }

    return {
      coordinateSpace: 'viewport',
      rect: clampScreenshotSelectionRect(rect, viewport),
      sourceViewport: viewport
    };
  }

  private resolveScreenshotSelectionRegionOutputBaseSize(
    region: StoredScreenshotSelectionRegion
  ): { width: number; height: number } {
    if (region.coordinateSpace === 'image') {
      return {
        width: region.imageRect.width,
        height: region.imageRect.height
      };
    }

    const viewport = this.readViewerViewport();
    const context = this.callbacks.getScreenshotSelectionContext();
    const rect = this.materializeStoredScreenshotSelectionRegion(region, viewport, context);
    const clamped = rect ? clampScreenshotSelectionRect(rect, viewport) : { width: 1, height: 1 };
    return {
      width: clamped.width,
      height: clamped.height
    };
  }

  private createOffsetStoredScreenshotSelectionRegion(
    region: StoredScreenshotSelectionRegion,
    id: string
  ): StoredScreenshotSelectionRegion | null {
    const context = this.callbacks.getScreenshotSelectionContext();
    if (region.coordinateSpace === 'image') {
      if (!context.imageSize) {
        return null;
      }

      const delta = Math.max(1, Math.round(SCREENSHOT_SELECTION_DUPLICATE_OFFSET / Math.max(context.view.zoom, Number.EPSILON)));
      return {
        id,
        coordinateSpace: 'image',
        imageRect: clampScreenshotSelectionImageRect({
          ...region.imageRect,
          x: region.imageRect.x + delta,
          y: region.imageRect.y + delta
        }, context.imageSize)
      };
    }

    const viewport = this.readViewerViewport();
    const rect = this.materializeStoredScreenshotSelectionRegion(region, viewport, context);
    if (!rect) {
      return null;
    }

    return this.createStoredScreenshotSelectionRegionFromScreenRect(
      id,
      createOffsetScreenshotSelectionRect(rect, viewport)
    );
  }

  private renderScreenshotSelectionSnapGuide(viewport: ViewportInfo): void {
    const { x, y } = this.screenshotSelectionSnapGuide;
    const vertical = this.elements.screenshotSelectionGuideVertical;
    const horizontal = this.elements.screenshotSelectionGuideHorizontal;

    if (this.screenshotSelection && x !== null) {
      setBoxStyle(vertical, x, 0, 1, viewport.height);
      vertical.classList.remove('hidden');
    } else {
      vertical.classList.add('hidden');
    }

    if (this.screenshotSelection && y !== null) {
      setBoxStyle(horizontal, 0, y, viewport.width, 1);
      horizontal.classList.remove('hidden');
    } else {
      horizontal.classList.add('hidden');
    }
  }

  private shouldShowScreenshotSelectionSquareSnapFeedback(): boolean {
    return this.screenshotSelectionResizeActive && this.screenshotSelectionSquareSnapped;
  }

  private getActiveScreenshotRegion(): StoredScreenshotSelectionRegion | null {
    const selection = this.screenshotSelection;
    if (!selection) {
      return null;
    }

    return selection.regions.find((region) => region.id === selection.activeRegionId) ?? null;
  }

  private rememberScreenshotSelectionRegions(): void {
    if (!this.screenshotSelection) {
      return;
    }

    this.lastScreenshotSelectionRegions = this.screenshotSelection.regions.map((region) => ({
      ...cloneStoredScreenshotSelectionRegion(region)
    }));
  }

  private allocateScreenshotSelectionRegionId(): string {
    const id = `screenshot-region-${this.nextScreenshotSelectionRegionId}`;
    this.nextScreenshotSelectionRegionId += 1;
    return id;
  }

  private renderScreenshotSelectionCursor(): void {
    const handle = this.screenshotSelection?.hoverHandle ?? null;
    const handleClassNames = [
      'is-screenshot-handle-move',
      'is-screenshot-handle-edge-n',
      'is-screenshot-handle-edge-e',
      'is-screenshot-handle-edge-s',
      'is-screenshot-handle-edge-w',
      'is-screenshot-handle-corner-nw',
      'is-screenshot-handle-corner-ne',
      'is-screenshot-handle-corner-se',
      'is-screenshot-handle-corner-sw'
    ];

    this.elements.viewerContainer.classList.toggle('is-screenshot-selecting', this.screenshotSelection !== null);
    this.elements.viewerContainer.classList.remove(...handleClassNames);
    if (handle) {
      this.elements.viewerContainer.classList.add(`is-screenshot-handle-${handle}`);
    }
  }

  private readViewerViewport(): ViewportInfo {
    const rect = readElementClientRect(this.elements.viewerContainer);
    return {
      width: Math.max(1, Math.floor(Number.isFinite(rect.width) ? rect.width : 1)),
      height: Math.max(1, Math.floor(Number.isFinite(rect.height) ? rect.height : 1))
    };
  }

  private refreshViewerPaneLayout(viewport: ViewportInfo = this.readViewerViewport()): void {
    const dividers: ViewerPaneDivider[] = [];
    this.viewerPaneRenderInfos = computeViewerPaneRects(this.viewerPaneLayout, viewport, dividers);
    this.paneControls.render(this.viewerPaneLayout, this.viewerPaneRenderInfos, dividers);
  }

  private isSingleViewerPane(): boolean {
    return isSingleViewerPaneLayout(this.viewerPaneLayout);
  }

  private hasOneVisiblePane(): boolean {
    return this.viewerPaneLayout.maximized || this.viewerPaneLayout.root.type === 'leaf';
  }

  private updateImageActions(): void {
    this.elements.viewerWelcome.hidden = this.activeSessionId !== null || this.isLoading || this.isViewerLoadBlocked;
    const resetDisabled = this.activeSessionId === null || this.isViewerLoadBlocked;
    this.status.updateActions(this.viewerMode, !resetDisabled);
    this.elements.displayResetButton.disabled = resetDisabled;
    this.elements.viewerStateResetButton.disabled = resetDisabled;
  }

  private updateFileMenuItemsDisabled(): void {
    if (this.disposed) {
      return;
    }

    const hasExportTarget = this.exportTarget !== null;
    const screenshotDisabledByDisplayBusy = !this.isLoading && this.isDisplayBusy && hasExportTarget;
    const screenshotTooltip = this.hasOneVisiblePane() ? 'Export screenshot' : 'Export all panes as one PNG';
    if (this.elements.appScreenshotButton.dataset.tooltip !== screenshotTooltip) {
      this.elements.appScreenshotButton.dataset.tooltip = screenshotTooltip;
      this.elements.appScreenshotButton.setAttribute('aria-label',
        this.hasOneVisiblePane() ? 'Export Screenshot...' : 'Export Comparison Screenshot...');
    }

    this.elements.exportImageButton.disabled = this.isLoading || this.isDisplayBusy || !hasExportTarget;
    this.elements.exportScreenshotButton.disabled =
      this.isLoading || this.isDisplayBusy || !hasExportTarget;
    this.elements.appScreenshotButton.disabled = this.elements.exportScreenshotButton.disabled;
    this.elements.appScreenshotButton.classList.toggle('is-display-busy-disabled', screenshotDisabledByDisplayBusy);
    if (screenshotDisabledByDisplayBusy) {
      this.elements.appScreenshotButton.setAttribute('aria-busy', 'true');
    } else {
      this.elements.appScreenshotButton.removeAttribute('aria-busy');
    }
    this.elements.exportImageBatchButton.disabled =
      this.isLoading || this.isDisplayBusy || !this.exportBatchTarget?.files.length;
    this.elements.screenshotSelectionExportBatchButton.disabled = this.elements.exportImageBatchButton.disabled;
    this.elements.exportColormapButton.disabled = this.isLoading || this.exportColormaps.length === 0;
    this.notifyDesktopCommandStateChanged();
  }

  private updateViewerModeMenuItemsDisabled(): void {
    if (this.disposed) {
      return;
    }

    const disabled = this.isViewerLoadBlocked || this.openedImageCount === 0;
    this.elements.imageViewerMenuItem.disabled = disabled;
    this.elements.panoramaViewerMenuItem.disabled = disabled;
    this.elements.panoramaImageMenuItem.disabled = disabled;
    this.elements.environmentPathTracingMenuItem.disabled = disabled;
    this.elements.threeDViewerMenuItem.disabled = disabled || !this.threeDModeAvailable;
    this.updateEnvironmentMaterialControls();
    this.notifyDesktopCommandStateChanged();
  }

  private updatePanoramaDisplayModeMenuItems(): void {
    this.updateEnvironmentMaterialControls();
    this.updateProbePanelVisibility();
    const panoramaActive = this.viewerMode === 'panorama';
    this.elements.panoramaImageMenuItem.setAttribute(
      'aria-checked',
      panoramaActive && this.panoramaDisplayMode === 'image' ? 'true' : 'false'
    );
    this.elements.environmentPathTracingMenuItem.setAttribute(
      'aria-checked',
      panoramaActive &&
        this.panoramaDisplayMode === 'environmentLighting' &&
        this.panoramaLightingMethod === 'pathTracing' ? 'true' : 'false'
    );
  }

  private updateEnvironmentMaterialControls(): void {
    const active = this.viewerMode === 'panorama' && this.panoramaDisplayMode === 'environmentLighting' &&
      this.panoramaLightingMethod === 'pathTracing';
    const disabled = !active || this.isViewerLoadBlocked || this.openedImageCount === 0;
    const material = this.environmentSphereMaterial;
    this.elements.environmentMaterialFields.classList.toggle('hidden', !active);
    this.elements.environmentMaterialSelect.disabled = disabled;
    this.elements.environmentMaterialSelect.value = resolveEnvironmentSphereMaterialPreset(material);
    this.elements.environmentRoughnessInput.disabled = disabled;
    this.elements.environmentRoughnessInput.value = String(material.alpha);
    this.elements.pathTracingMaxSamplesInput.disabled = disabled;
    this.elements.pathTracingMaxSamplesMenuItem.disabled = disabled;
    this.elements.pathTracingMaxSamplesDialogInput.disabled = disabled;
    this.elements.pathTracingMaxSamplesApplyButton.disabled = disabled;
    if (disabled) this.closePathTracingMaxSamplesDialog(false);
  }

  private openPathTracingMaxSamplesDialog(): void {
    if (this.elements.pathTracingMaxSamplesMenuItem.disabled) return;
    this.topMenuController.closeAll(false);
    this.clearViewerKeyboardNavigationInput();
    this.elements.pathTracingMaxSamplesDialogInput.value = String(this.pathTracingMaxSamples);
    if (!this.elements.pathTracingMaxSamplesDialog.open) this.elements.pathTracingMaxSamplesDialog.showModal();
    this.elements.pathTracingMaxSamplesDialogInput.focus();
    this.elements.pathTracingMaxSamplesDialogInput.select();
  }

  private closePathTracingMaxSamplesDialog(restoreFocus = true): void {
    if (!this.elements.pathTracingMaxSamplesDialog.open) return;
    this.elements.pathTracingMaxSamplesDialog.close();
    if (restoreFocus) this.elements.viewMenuButton.focus();
  }

  private applyPathTracingMaxSamples(value: number): void {
    const normalized = normalizePathTracingMaxSamples(value);
    this.setPathTracingMaxSamples(normalized);
    this.callbacks.onPathTracingMaxSamplesChange?.(normalized);
  }

  private updateProbePanelVisibility(): void {
    const pathTracing = this.viewerMode === 'panorama' && this.panoramaDisplayMode === 'environmentLighting' &&
      this.panoramaLightingMethod === 'pathTracing';
    this.elements.probePanel.classList.toggle('hidden', pathTracing);
  }

  private updateWindowPaneMenuItemsDisabled(): void {
    if (this.disposed) {
      return;
    }

    const splitDisabled = this.isViewerLoadBlocked || this.openedImageCount === 0;
    this.elements.windowSplitVerticalMenuItem.disabled = splitDisabled;
    this.elements.windowSplitHorizontalMenuItem.disabled = splitDisabled;
    this.elements.windowSinglePaneMenuItem.disabled = this.isViewerLoadBlocked || this.hasOneVisiblePane();
    this.elements.viewerCompareButton.classList.toggle('hidden', !this.isSingleViewerPane() || this.openedImageCount === 0);
    this.elements.viewerCompareButton.disabled = splitDisabled;
    this.notifyDesktopCommandStateChanged();
  }

  private notifyDesktopCommandStateChanged(): void {
    window.dispatchEvent(new Event('plenoview:desktop-command-state-changed'));
  }

  private updateAutoFitImageButtonDisabled(): void {
    if (this.disposed) {
      return;
    }

    this.elements.appAutoFitImageButton.disabled = this.viewerMode !== 'image';
  }

  private showSinglePaneFromAction(): void {
    if (this.elements.windowSinglePaneMenuItem.disabled) {
      return;
    }

    this.clearViewerKeyboardNavigationInput();
    this.topMenuController.closeAll();
    this.callbacks.onViewerPaneAction({ kind: 'preset', preset: 'single' });
  }

  private splitViewerPaneFromAction(orientation: ViewerPaneSplitOrientation): void {
    const button = orientation === 'vertical'
      ? this.elements.windowSplitVerticalMenuItem
      : this.elements.windowSplitHorizontalMenuItem;
    if (button.disabled) {
      return;
    }

    this.clearViewerKeyboardNavigationInput();
    this.topMenuController.closeAll();
    this.paneControls.setPairDirection(orientation);
    this.callbacks.onViewerPaneSplit(orientation);
  }

  private bindEvents(): void {
    this.disposables.addEventListener(document, 'pointerdown', this.onScreenshotSelectionPointerGuard, {
      capture: true
    });
    this.disposables.addEventListener(document, 'mousedown', this.onScreenshotSelectionPointerGuard, {
      capture: true
    });
    this.disposables.addEventListener(document, 'click', this.onScreenshotSelectionPointerGuard, {
      capture: true
    });
    this.disposables.addEventListener(document, 'dblclick', this.onScreenshotSelectionPointerGuard, {
      capture: true
    });
    this.disposables.addEventListener(document, 'contextmenu', this.onScreenshotSelectionPointerGuard, {
      capture: true
    });
    this.disposables.addEventListener(document, 'keydown', this.onScreenshotSelectionKeyboardGuard, {
      capture: true
    });
    this.disposables.addEventListener(document, 'click', this.onViewerContextMenuDocumentClick);
    this.disposables.addEventListener(document, 'pointerdown', this.onViewerContextMenuDocumentClick, true);
    this.disposables.addEventListener(window, 'blur', () => this.closeViewerContextMenu());
    this.disposables.addEventListener(window, 'resize', () => this.closeViewerContextMenu());
    this.disposables.addEventListener(document, 'keydown', this.onViewerContextMenuKeyDown, { capture: true });

    this.disposables.addEventListener(this.elements.viewerContainer, 'contextmenu', this.onViewerContextMenu);
    this.disposables.addEventListener(this.elements.viewerContextMenu, 'click', this.onViewerContextCopyImageClick);
    this.disposables.addEventListener(this.elements.viewerPaneOverlay, 'keydown', event => {
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) this.openPaneSwapMenu(event);
    });
    this.disposables.addEventListener(this.elements.viewerPaneSwapMenu, 'click', event => {
      const source = this.paneSwapSource;
      const firstId = source?.closest<HTMLElement>('.viewer-pane-frame')?.dataset.paneId;
      const secondId = event.target instanceof Element
        ? event.target.closest<HTMLButtonElement>('[data-swap-with]')?.dataset.swapWith : null;
      if (!source || !firstId || !secondId) return;
      this.closeViewerContextMenu();
      this.paneControls.swap(firstId, secondId);
      source.focus({ preventScroll: true });
    });

    this.disposables.addEventListener(this.elements.viewerOpenFile, 'click', () => {
      this.elements.openFileButton.click();
    });
    this.disposables.addEventListener(this.elements.viewerOpenSample, 'click', () => {
      this.callbacks.onGalleryImageSelected('cbox-rgb');
    });
    this.disposables.addEventListener(this.elements.openFileButton, 'click', () => {
      this.topMenuController.closeAll();
      this.callbacks.onOpenFileClick();
    });

    this.disposables.addEventListener(this.elements.openFolderButton, 'click', () => {
      this.topMenuController.closeAll();
      this.callbacks.onOpenFolderClick();
    });

    // Start the download on intent, without constructing hidden dialogs.
    for (const button of [
      this.elements.exportImageButton,
      this.elements.exportImageBatchButton,
      this.elements.exportColormapButton,
      this.elements.screenshotSelectionExportButton,
      this.elements.screenshotSelectionExportBatchButton
    ]) {
      const preload = () => {
        if (!button.disabled && !exportDialogModule) {
          // An actual open reports any import failure to the user.
          void preloadExportDialogs().catch(() => {});
        }
      };
      this.disposables.addEventListener(button, 'pointerenter', preload);
      this.disposables.addEventListener(button, 'focus', preload);
    }

    this.disposables.addEventListener(this.elements.exportImageButton, 'click', () => {
      this.openExportImageDialog();
    });

    this.disposables.addEventListener(this.elements.exportScreenshotButton, 'click', () => {
      this.startScreenshotSelectionFromAction();
    });

    this.disposables.addEventListener(this.elements.appScreenshotButton, 'click', () => {
      this.startScreenshotSelectionFromAction(this.elements.appScreenshotButton);
    });

    this.disposables.addEventListener(this.elements.appAutoFitImageButton, 'mousedown', (event) => {
      if (event.button !== 0) {
        return;
      }

      event.preventDefault();
    });

    this.disposables.addEventListener(this.elements.appAutoExposureButton, 'mousedown', (event) => {
      if (event.button !== 0) {
        return;
      }

      event.preventDefault();
    });

    this.disposables.addEventListener(this.elements.appInvalidValueWarningButton, 'mousedown', (event) => {
      if (event.button !== 0) {
        return;
      }

      event.preventDefault();
    });

    this.disposables.addEventListener(this.elements.appAutoFitImageButton, 'click', (event) => {
      if (this.elements.appAutoFitImageButton.disabled) {
        return;
      }

      const enabled = !this.autoFitImageOnSelect;
      this.setAutoFitImageOnSelect(enabled, true);
      this.callbacks.onAutoFitImageOnSelectChange(enabled);
      if (enabled) {
        this.callbacks.onAutoFitImage();
      }
      if (event.detail > 0) {
        this.elements.appAutoFitImageButton.blur();
      }
    });

    this.disposables.addEventListener(this.elements.appAutoExposureButton, 'click', (event) => {
      if (this.elements.appAutoExposureButton.disabled) {
        return;
      }

      const enabled = !this.autoExposureEnabled;
      this.setAutoExposureEnabled(enabled, true);
      this.callbacks.onAutoExposureChange(enabled);
      if (event.detail > 0) {
        this.elements.appAutoExposureButton.blur();
      }
    });

    this.disposables.addEventListener(this.elements.appInvalidValueWarningButton, 'click', (event) => {
      if (this.elements.appInvalidValueWarningButton.disabled) {
        return;
      }

      const enabled = !this.invalidValueWarningEnabled;
      this.setInvalidValueWarningEnabled(enabled);
      this.callbacks.onInvalidValueWarningChange(this.invalidValueWarningEnabled);
      if (event.detail > 0) {
        this.elements.appInvalidValueWarningButton.blur();
      }
    });

    this.disposables.addEventListener(this.elements.screenshotSelectionAddButton, 'click', () => {
      this.addScreenshotSelectionRegion();
    });

    this.disposables.addEventListener(this.elements.screenshotSelectionFitButton, 'click', () => {
      this.fitScreenshotSelectionToCurrentImage();
    });

    this.disposables.addEventListener(this.elements.screenshotSelectionDeleteButton, 'click', () => {
      this.deleteActiveScreenshotSelectionRegion({ cancelWhenLast: false });
    });

    this.disposables.addEventListener(this.elements.screenshotSelectionCancelButton, 'click', () => {
      this.cancelScreenshotSelection();
    });

    this.disposables.addEventListener(this.elements.screenshotSelectionExportButton, 'click', () => {
      this.openScreenshotExportDialog();
    });

    this.disposables.addEventListener(this.elements.screenshotSelectionExportBatchButton, 'click', () => {
      this.openScreenshotBatchExportDialog();
    });

    this.disposables.addEventListener(this.elements.exportImageBatchButton, 'click', () => {
      this.openExportImageBatchDialogFromAction();
    });

    this.disposables.addEventListener(this.elements.exportColormapButton, 'click', () => {
      this.openExportColormapDialogFromAction();
    });

    for (const galleryItem of this.getGalleryMenuItemButtons()) {
      this.disposables.addEventListener(galleryItem, 'click', () => {
        if (galleryItem.disabled) {
          return;
        }

        this.topMenuController.closeAll();
        this.callbacks.onGalleryImageSelected(galleryItem.dataset.galleryId ?? '');
      });
    }

    this.disposables.addEventListener(this.elements.reloadAllOpenedImagesButton, 'click', () => {
      if (this.elements.reloadAllOpenedImagesButton.disabled) {
        return;
      }

      this.topMenuController.closeAll();
      this.callbacks.onReloadAllOpenedImages();
    });

    this.disposables.addEventListener(this.elements.closeAllOpenedImagesButton, 'click', () => {
      if (this.elements.closeAllOpenedImagesButton.disabled) {
        return;
      }

      this.topMenuController.closeAll();
      this.callbacks.onCloseAllOpenedImages();
    });

    this.disposables.addEventListener(this.elements.imageViewerMenuItem, 'click', () => {
      if (this.elements.imageViewerMenuItem.disabled) {
        return;
      }

      this.topMenuController.closeAll();
      this.callbacks.onViewerModeChange('image');
    });

    this.disposables.addEventListener(this.elements.panoramaImageMenuItem, 'click', () => {
      if (this.elements.panoramaImageMenuItem.disabled) {
        return;
      }

      this.topMenuController.closeAll();
      this.callbacks.onPanoramaDisplayModeChange?.('image');
      this.callbacks.onViewerModeChange('panorama');
    });

    this.disposables.addEventListener(this.elements.environmentPathTracingMenuItem, 'click', () => {
      if (this.elements.environmentPathTracingMenuItem.disabled) {
        return;
      }

      this.topMenuController.closeAll();
      this.callbacks.onPanoramaLightingMethodChange?.('pathTracing');
      this.callbacks.onPanoramaDisplayModeChange?.('environmentLighting');
      this.callbacks.onViewerModeChange('panorama');
    });

    this.disposables.addEventListener(this.elements.environmentMaterialSelect, 'change', () => {
      const preset = this.elements.environmentMaterialSelect.value;
      if (!this.elements.environmentMaterialSelect.disabled &&
        (preset === 'roughConductor' || preset === 'roughPlasticWhite' || preset === 'roughPlasticBlack')) {
        this.callbacks.onEnvironmentSphereMaterialChange?.(createEnvironmentSphereMaterialPresetPatch(preset));
      }
    });
    this.disposables.addEventListener(this.elements.environmentRoughnessInput, 'change', () => {
      const alpha = this.elements.environmentRoughnessInput.valueAsNumber;
      if (!this.elements.environmentRoughnessInput.disabled && Number.isFinite(alpha)) {
        this.callbacks.onEnvironmentSphereMaterialChange?.({
          alpha: normalizeEnvironmentSphereMaterial({ alpha }, this.environmentSphereMaterial).alpha
        });
      } else {
        this.updateEnvironmentMaterialControls();
      }
    });

    this.disposables.addEventListener(this.elements.pathTracingMaxSamplesInput, 'change', () => {
      const value = this.elements.pathTracingMaxSamplesInput.valueAsNumber;
      if (!this.elements.pathTracingMaxSamplesInput.disabled && Number.isFinite(value)) {
        this.applyPathTracingMaxSamples(value);
      } else {
        this.setPathTracingMaxSamples(this.pathTracingMaxSamples);
      }
    });
    this.disposables.addEventListener(this.elements.pathTracingMaxSamplesMenuItem, 'click', () => {
      this.openPathTracingMaxSamplesDialog();
    });
    this.disposables.addEventListener(this.elements.pathTracingMaxSamplesCancelButton, 'click', () => {
      this.closePathTracingMaxSamplesDialog();
    });
    this.disposables.addEventListener(this.elements.pathTracingMaxSamplesDialog, 'cancel', (event) => {
      event.preventDefault();
      this.closePathTracingMaxSamplesDialog();
    });
    this.disposables.addEventListener(this.elements.pathTracingMaxSamplesDialog, 'keydown', (event) => {
      // Contain viewer shortcuts while the native modal owns keyboard focus.
      event.stopPropagation();
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') event.preventDefault();
    });
    this.disposables.addEventListener(this.elements.pathTracingMaxSamplesDialog, 'keyup', (event) => {
      event.stopPropagation();
    });
    this.disposables.addEventListener(this.elements.pathTracingMaxSamplesForm, 'submit', (event) => {
      event.preventDefault();
      const input = this.elements.pathTracingMaxSamplesDialogInput;
      if (input.disabled || !input.reportValidity()) return;
      this.applyPathTracingMaxSamples(input.valueAsNumber);
      this.closePathTracingMaxSamplesDialog();
    });

    this.disposables.addEventListener(this.elements.threeDViewerMenuItem, 'click', () => {
      if (this.elements.threeDViewerMenuItem.disabled) {
        return;
      }

      this.topMenuController.closeAll();
      this.callbacks.onViewerModeChange('3d');
    });

    this.disposables.addEventListener(this.elements.rulersMenuItem, 'click', () => {
      const enabled = !this.rulersVisible;
      this.setRulersVisible(enabled, true);
      this.topMenuController.closeAll();
      this.callbacks.onRulersVisibleChange(enabled);
    });

    this.disposables.addEventListener(this.elements.windowNormalMenuItem, 'click', () => {
      this.topMenuController.closeAll();
      void this.windowPreviewController.setEnabled(false);
    });

    this.disposables.addEventListener(this.elements.windowFullScreenPreviewMenuItem, 'click', () => {
      if (this.elements.windowFullScreenPreviewMenuItem.disabled) {
        return;
      }

      this.topMenuController.closeAll();
      void this.windowPreviewController.setEnabled(true);
    });

    this.disposables.addEventListener(this.elements.windowSinglePaneMenuItem, 'click', () => {
      this.showSinglePaneFromAction();
    });
    this.disposables.addEventListener(this.elements.viewerCompareButton, 'click', () => {
      if (!this.isSingleViewerPane() || this.elements.viewerCompareButton.disabled) return;
      this.clearViewerKeyboardNavigationInput();
      this.paneControls.setPairDirection(null);
      const { width, height } = this.readViewerViewport();
      this.callbacks.onViewerPaneAction({ kind: 'preset', preset: width >= height ? '2' : 'stacked' });
      this.elements.viewerContainer.focus({ preventScroll: true });
    });

    this.disposables.addEventListener(this.elements.windowSplitVerticalMenuItem, 'click', () => {
      this.splitViewerPaneFromAction('vertical');
    });

    this.disposables.addEventListener(this.elements.windowSplitHorizontalMenuItem, 'click', () => {
      this.splitViewerPaneFromAction('horizontal');
    });

    this.disposables.addEventListener(this.elements.fileInput, 'change', (event) => {
      const input = event.currentTarget as HTMLInputElement;
      const file = input.files?.[0] ?? null;
      if (!file) {
        return;
      }
      this.callbacks.onFileSelected(file);
      input.value = '';
    });

    this.disposables.addEventListener(this.elements.folderInput, 'change', (event) => {
      const input = event.currentTarget as HTMLInputElement;
      const files = toFiles(input.files);
      if (files.length === 0) {
        return;
      }
      void this.handleFolderSelected(files);
      input.value = '';
    });

    this.bindResetDisplayHeading(this.elements.displayControlHeading);
    this.bindResetViewerStateHeading(this.elements.viewerStateHeading);
    for (const group of STOKES_COLORMAP_DEFAULT_GROUPS) {
      this.bindStokesDefaultSettingRow(group);
    }

    this.disposables.addEventListener(this.elements.stokesInvalidVectorMaskCheckbox, 'change', () => {
      this.setMaskInvalidStokesVectors(this.elements.stokesInvalidVectorMaskCheckbox.checked);
      this.callbacks.onMaskInvalidStokesVectorsChange(this.maskInvalidStokesVectors);
    });

    for (const descriptor of CHANNEL_RECOGNITION_SETTING_DESCRIPTORS) {
      if (!descriptor.mutable) {
        continue;
      }
      const checkbox = this.getChannelRecognitionCheckbox(descriptor.id);
      if (!checkbox) {
        continue;
      }
      this.disposables.addEventListener(checkbox, 'change', () => {
        this.channelRecognitionSettings = withChannelRecognitionSetting(
          this.channelRecognitionSettings,
          descriptor.id,
          checkbox.checked
        );
        this.setChannelRecognitionSettings(this.channelRecognitionSettings);
        this.callbacks.onChannelRecognitionSettingsChange(this.channelRecognitionSettings);
      });
    }

    this.disposables.addEventListener(this.elements.channelRecognitionEditNameRulesButton, 'click', () => {
      this.setChannelRecognitionRuleEditorOpen(!this.isChannelRecognitionRuleEditorOpen());
    });
    this.disposables.addEventListener(this.elements.channelRecognitionApplyRulesButton, 'click', () => {
      this.applyChannelRecognitionRuleDraft();
    });
    this.disposables.addEventListener(this.elements.channelRecognitionCancelRulesButton, 'click', () => {
      this.cancelChannelRecognitionRuleDraft();
    });

    this.disposables.addEventListener(this.elements.viewerBackgroundSelect, 'change', () => {
      const background = parseStoredViewerBackground(this.elements.viewerBackgroundSelect.value);
      this.setViewerBackground(background);
      this.callbacks.onViewerBackgroundChange(this.viewerBackground);
    });

    for (const input of [this.elements.exposureMinInput, this.elements.exposureMaxInput]) {
      this.disposables.addEventListener(input, 'change', () => {
        const minEv = this.elements.exposureMinInput.valueAsNumber;
        const maxEv = this.elements.exposureMaxInput.valueAsNumber;
        if (!Number.isFinite(minEv) || !Number.isFinite(maxEv) || minEv > 0 || maxEv < 0 || minEv >= maxEv ||
            Number(minEv.toFixed(1)) >= Number(maxEv.toFixed(1))) {
          this.setExposureRange(this.exposureRange);
          return;
        }
        this.setExposureRange({ minEv, maxEv }, true);
        this.callbacks.onExposureRangeChange(this.exposureRange);
      });
    }

    this.disposables.addEventListener(this.elements.autoExposurePercentileInput, 'change', () => {
      const percentile = parseAutoExposurePercentile(this.elements.autoExposurePercentileInput.value);
      this.setAutoExposurePercentile(percentile, true);
      this.callbacks.onAutoExposurePercentileChange(percentile);
    });

    this.disposables.addEventListener(this.elements.imageLoadWorkersInput, 'change', () => {
      const workerCount = normalizeImageLoadWorkers(this.elements.imageLoadWorkersInput.value);
      this.setImageLoadWorkers(workerCount, true);
      this.callbacks.onImageLoadWorkersChange(this.imageLoadWorkers);
    });

    this.disposables.addEventListener(this.elements.resetSettingsButton, 'click', () => {
      this.layoutSplitController.resetToDefaults();
      this.themeController.reset();
      this.setViewerBackground(DEFAULT_VIEWER_BACKGROUND_ID);
      this.callbacks.onViewerBackgroundChange(this.viewerBackground);
      clearLegacySpectrumLatticeMotionPreference();
      this.setExposureRange({ ...DEFAULT_EXPOSURE_RANGE }, true);
      this.callbacks.onExposureRangeChange(this.exposureRange);
      this.setAutoExposurePercentile(AUTO_EXPOSURE_PERCENTILE, true);
      this.callbacks.onAutoExposurePercentileChange(this.autoExposurePercentile);
      this.setImageLoadWorkers(getDefaultImageLoadWorkers(), true);
      this.callbacks.onImageLoadWorkersChange(this.imageLoadWorkers);
      this.setStokesDefaultSettingsOptions(
        this.stokesColormapOptions,
        createDefaultStokesColormapDefaultSettings(),
        createDefaultStokesParameterVisibilitySettings()
      );
      this.setMaskInvalidStokesVectors(DEFAULT_MASK_INVALID_STOKES_VECTORS);
      this.callbacks.onMaskInvalidStokesVectorsChange(this.maskInvalidStokesVectors);
      this.setChannelRecognitionSettings(createDefaultChannelRecognitionSettings());
      this.setChannelRecognitionNameRules(createDefaultChannelRecognitionNameRules());
      saveStoredSpectralRgbGroupingSetting(DEFAULT_SPECTRAL_RGB_GROUPING_ENABLED);
      this.callbacks.onChannelRecognitionSettingsChange(this.channelRecognitionSettings);
      this.callbacks.onChannelRecognitionNameRulesChange(this.channelRecognitionNameRules);
      this.setInvalidValueWarningEnabled(DEFAULT_INVALID_VALUE_WARNING_ENABLED);
      this.callbacks.onInvalidValueWarningChange(this.invalidValueWarningEnabled);
      this.callbacks.onResetSettings();
    });

    this.disposables.addEventListener(this.elements.clearRoiButton, 'click', () => {
      if (this.elements.clearRoiButton.disabled) {
        return;
      }

      this.callbacks.onClearRoi();
    });
  }

  private renderViewerBackgroundOptions(): void {
    this.elements.viewerBackgroundSelect.replaceChildren(
      ...VIEWER_BACKGROUNDS.map((background) => {
        const option = document.createElement('option');
        option.value = background.id;
        option.textContent = background.label;
        return option;
      })
    );
  }

  private readonly onScreenshotSelectionPointerGuard = (event: Event): void => {
    if (!this.screenshotSelection || this.isAllowedScreenshotSelectionTarget(event.target)) {
      return;
    }

    this.blockScreenshotSelectionEvent(event);
  };

  private openPaneSwapMenu(event: MouseEvent | KeyboardEvent): void {
    const source = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('[data-action=activate]') : null;
    const id = source?.closest<HTMLElement>('.viewer-pane-frame')?.dataset.paneId;
    if (!source || !id || this.hasOneVisiblePane() || !this.canOpenViewerContextMenu()) return;
    event.preventDefault();
    this.closeViewerContextMenu();
    const menu = this.elements.viewerPaneSwapMenu;
    this.paneSwapSource = source;
    source.setAttribute('aria-expanded', 'true');
    menu.setAttribute('aria-label', 'Swap pane ' + id);
    // Follow the visible layout order, even after previous swaps have moved the frames.
    for (const pane of this.viewerPaneRenderInfos) {
      const other = getViewerPaneId(this.viewerPaneLayout, pane.path);
      if (other === id) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'app-menu-item';
      button.setAttribute('role', 'menuitem');
      button.dataset.swapWith = other;
      button.textContent = 'Swap ' + id + ' with ' + other;
      const label = document.createElement('span');
      label.textContent = this.paneControls.getPaneSummary(other);
      button.append(label);
      menu.append(button);
    }
    const anchor = source.getBoundingClientRect();
    this.showViewerContextMenu(menu, anchor.left, anchor.bottom + 4);
  }

  private readonly onViewerContextMenu = (event: MouseEvent): void => {
    if (event.target instanceof Element && event.target.closest('.viewer-pane-overlay')) {
      this.openPaneSwapMenu(event);
      return;
    }
    if (event.target instanceof Element && event.target.closest('.viewer-actions, .viewer-context-menu')) return;
    if (!this.canOpenViewerContextMenu()) {
      this.closeViewerContextMenu();
      return;
    }

    event.preventDefault();
    if (!this.isSingleViewerPane()) {
      const pane = this.resolveViewerPaneAtClientPoint(event.clientX, event.clientY);
      if (!pane.active) this.callbacks.onViewerPaneActivated(pane.path);
    }
    this.closeViewerContextMenu();
    this.updateViewerContextCopyImageLabels();
    this.showViewerContextMenu(this.elements.viewerContextMenu, event.clientX, event.clientY);
  };

  private get activeContextMenu(): HTMLDivElement {
    return this.paneSwapSource ? this.elements.viewerPaneSwapMenu : this.elements.viewerContextMenu;
  }

  private readonly onViewerContextMenuDocumentClick = (event: MouseEvent): void => {
    if (!this.isViewerContextMenuOpen()) {
      return;
    }

    const target = event.target;
    if (target instanceof Node && this.activeContextMenu.contains(target)) return;
    // A touch release may synthesize a click after a long press opened the menu.
    if (event.type === 'click' && target instanceof Node && this.paneSwapSource?.contains(target)) return;

    this.closeViewerContextMenu();
  };

  private readonly onViewerContextMenuKeyDown = (event: KeyboardEvent): void => {
    if (!this.isViewerContextMenuOpen()) return;
    if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') event.preventDefault();
      const returnFocus = this.paneSwapSource ?? this.elements.viewerContainer;
      this.closeViewerContextMenu();
      returnFocus.focus({ preventScroll: true });
      return;
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const items = Array.from(this.activeContextMenu.querySelectorAll<HTMLButtonElement>('button:enabled'));
    const current = items.findIndex((item) => item === document.activeElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
      : (current + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
    items[next]?.focus();
  };

  private readonly onViewerContextCopyImageClick = (event: MouseEvent): void => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }

    const button = target.closest<HTMLButtonElement>('[data-copy-image-scale]');
    if (!button || !this.elements.viewerContextMenu.contains(button)) {
      return;
    }

    const scale = parseCopyImageScale(button.dataset.copyImageScale);
    if (scale !== null) {
      this.copyImageToClipboardFromContextMenu(scale);
    }
  };

  private canOpenViewerContextMenu(): boolean {
    return (
      !this.disposed &&
      !this.screenshotSelection &&
      this.openedImageCount > 0 &&
      this.activeSessionId !== null &&
      !this.isViewerLoadBlocked &&
      !this.isDisplayBusy
    );
  }

  private showViewerContextMenu(menu: HTMLDivElement, clientX: number, clientY: number): void {
    this.clearViewerKeyboardNavigationInput();
    this.topMenuController.closeAll(false);

    const viewerRect = readElementClientRect(this.elements.viewerContainer);
    menu.classList.remove('hidden');
    if (menu === this.elements.viewerContextMenu) this.alignViewerContextCopyImageSizes();

    const menuRect = menu.getBoundingClientRect();
    const menuWidth = menuRect.width || menu.offsetWidth;
    const menuHeight = menuRect.height || menu.offsetHeight;
    const left = clamp(clientX - viewerRect.left, 0, Math.max(0, viewerRect.width - menuWidth));
    const top = clamp(clientY - viewerRect.top, 0, Math.max(0, viewerRect.height - menuHeight));
    setPositionStyle(menu, left, top);
    menu.querySelector<HTMLButtonElement>('button:enabled')?.focus({ preventScroll: true });
  }

  private updateViewerContextCopyImageLabels(): void {
    const imageSize = this.callbacks.getScreenshotSelectionContext().imageSize;
    const buttons = this.elements.viewerContextMenu.querySelectorAll<HTMLButtonElement>('[data-copy-image-scale]');
    for (const button of buttons) {
      const scale = parseCopyImageScale(button.dataset.copyImageScale);
      if (scale !== null) {
        const label = formatCopyImageMenuLabel(scale, imageSize);
        const action = document.createElement('span');
        action.className = 'viewer-context-copy-image-action';
        action.textContent = label.action;
        button.classList.add('viewer-context-copy-image-item');
        if (label.size) {
          const size = document.createElement('span');
          size.className = 'viewer-context-copy-image-size';
          size.textContent = label.size;
          button.replaceChildren(action, size);
          button.setAttribute('aria-label', `${label.action} ${label.size}`);
        } else {
          button.replaceChildren(action);
          button.setAttribute('aria-label', label.action);
        }
      }
    }
  }

  private alignViewerContextCopyImageSizes(): void {
    const menu = this.elements.viewerContextMenu;
    menu.style.removeProperty('--viewer-context-copy-image-action-width');
    const actionElements = menu.querySelectorAll<HTMLElement>('.viewer-context-copy-image-action');
    let maxWidth = 0;
    for (const action of actionElements) {
      maxWidth = Math.max(maxWidth, action.getBoundingClientRect().width || action.offsetWidth);
    }
    if (maxWidth > 0) {
      menu.style.setProperty('--viewer-context-copy-image-action-width', `${Math.ceil(maxWidth)}px`);
    }
  }

  private closeViewerContextMenu(): void {
    this.activeContextMenu.classList.add('hidden');
    if (this.paneSwapSource) {
      this.paneSwapSource.removeAttribute('aria-expanded');
      this.paneSwapSource = null;
      this.elements.viewerPaneSwapMenu.replaceChildren();
    }
  }

  private isViewerContextMenuOpen(): boolean {
    return !this.activeContextMenu.classList.contains('hidden');
  }

  private copyImageToClipboardFromContextMenu(scale: CopyImageScale = 1): void {
    if (this.elements.viewerContextCopyImageButton.disabled) {
      return;
    }

    this.closeViewerContextMenu();
    this.clearViewerKeyboardNavigationInput();
    void this.callbacks.onCopyImageToClipboard(scale).catch(() => {});
  }

  private readonly onScreenshotSelectionKeyboardGuard = (event: KeyboardEvent): void => {
    if (event.key === 'Tab') {
      const dialog = this.elements.appShell.querySelector<HTMLElement>('.app-dialog-backdrop:not(.hidden)');
      if (dialog) {
        containTabFocus(event, dialog);
        return;
      }
      if (this.screenshotSelection) {
        containTabFocus(event, this.elements.screenshotSelectionControls);
        return;
      }
    }

    if (!this.screenshotSelection || event.key === 'Escape' ||
        this.exportDialogs?.image.isOpen() || this.exportDialogs?.batch.isOpen()) {
      return;
    }

    if (!event.ctrlKey && !event.metaKey && !event.altKey && !isTextEntryTarget(event.target)) {
      const { regions, activeRegionId } = this.screenshotSelection;
      if (event.key === 'PageUp' || event.key === 'PageDown') {
        event.preventDefault();
        const current = regions.findIndex((region) => region.id === activeRegionId);
        const delta = event.key === 'PageDown' ? 1 : -1;
        this.setScreenshotSelectionActiveRegion(regions[(current + delta + regions.length) % regions.length].id);
        return;
      }
      const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft');
      const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp');
      if (dx || dy) {
        event.preventDefault();
        this.adjustScreenshotRegion(dx, dy, event.shiftKey);
        return;
      }
    }

    if ((event.key === 'Delete' || event.key === 'Backspace') && !isTextEntryTarget(event.target)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.deleteActiveScreenshotSelectionRegion();
      return;
    }

    if (this.isAllowedScreenshotSelectionTarget(event.target)) {
      return;
    }

    this.blockScreenshotSelectionEvent(event);
  };

  private adjustScreenshotRegion(dx: number, dy: number, resize: boolean): void {
    const region = this.getActiveScreenshotRegion();
    if (!region || !this.screenshotSelection) return;

    const context = this.callbacks.getScreenshotSelectionContext();
    const viewport = this.readViewerViewport();
    // Adjust image crops in source pixels to avoid rounding through a fractional zoom.
    const bounds = region.coordinateSpace === 'image' ? context.imageSize : viewport;
    const rect = region.coordinateSpace === 'image'
      ? region.imageRect
      : this.materializeStoredScreenshotSelectionRegion(region, viewport, context);
    if (!rect || !bounds) return;
    const next = resize
      ? { ...rect, width: Math.min(bounds.width - rect.x, rect.width + dx),
          height: Math.min(bounds.height - rect.y, rect.height + dy) }
      : { ...rect, x: rect.x + dx, y: rect.y + dy };
    if (region.coordinateSpace !== 'image') {
      this.setScreenshotSelectionRect(next);
      return;
    }
    const imageRect = clampScreenshotSelectionImageRect(next, bounds);
    if (!sameSize(imageRect, rect)) this.lastScreenshotOutputSize = null;
    this.screenshotSelection.regions = this.screenshotSelection.regions.map((item) =>
      item.id === region.id ? { ...region, imageRect } : item
    );
    this.rememberScreenshotSelectionRegions();
    this.renderScreenshotSelectionOverlay();
  }

  private isAllowedScreenshotSelectionTarget(target: EventTarget | null): boolean {
    if (!(target instanceof Node)) {
      return false;
    }

    if (target instanceof HTMLAnchorElement && target.hasAttribute('download')) {
      return true;
    }

    return (
      this.elements.viewerContainer.contains(target) ||
      (this.exportDialogs?.image.isOpen() === true && this.elements.exportDialogBackdrop.contains(target)) ||
      (this.exportDialogs?.batch.isOpen() === true && this.elements.exportBatchDialogBackdrop.contains(target))
    );
  }

  private blockScreenshotSelectionEvent(event: Event): void {
    event.preventDefault();
    event.stopImmediatePropagation();
    this.topMenuController.closeAll(false);
  }

  private bindResetDisplayHeading(heading: HTMLHeadingElement): void {
    this.bindResettableHeading(heading, this.elements.displayResetButton, 'Double-click to reset display', () => {
      this.callbacks.onResetView();
    });
  }

  private bindResetViewerStateHeading(heading: HTMLHeadingElement): void {
    this.bindResettableHeading(heading, this.elements.viewerStateResetButton, 'Double-click to reset view', () => {
      this.callbacks.onViewerStateReset();
    });
  }

  private bindResettableHeading(
    heading: HTMLHeadingElement,
    button: HTMLButtonElement,
    title: string,
    reset: () => void
  ): void {
    heading.classList.add('resettable-control-label');
    heading.title = title;
    heading.setAttribute('aria-disabled', 'false');
    this.disposables.addEventListener(button, 'click', reset);
    this.disposables.addEventListener(heading, 'dblclick', () => {
      if (heading.getAttribute('aria-disabled') === 'true') {
        return;
      }

      reset();
    });
  }

  private bindStokesDefaultSettingRow(group: StokesColormapDefaultGroup): void {
    const row = this.getStokesDefaultSettingRow(group);
    if (!row) {
      return;
    }

    this.disposables.addEventListener(row.enabledCheckbox, 'change', () => {
      this.stokesParameterVisibility = {
        ...this.stokesParameterVisibility,
        [group]: row.enabledCheckbox.checked
      };
      this.setStokesDefaultSettingsOptions(
        this.stokesColormapOptions,
        this.stokesColormapDefaults,
        this.stokesParameterVisibility
      );
      this.callbacks.onStokesParameterVisibilityChange(group, row.enabledCheckbox.checked);
    });

    this.disposables.addEventListener(row.colormapSelect, 'change', () => {
      if (row.colormapSelect.disabled || !row.colormapSelect.value) {
        return;
      }

      const colormapLabel = findColormapOptionLabelById(this.stokesColormapOptions, row.colormapSelect.value);
      if (!colormapLabel) {
        return;
      }

      this.commitStokesDefaultSetting(group, {
        ...this.stokesColormapDefaults[group],
        colormapLabel
      });
    });

    this.disposables.addEventListener(row.vminInput, 'change', () => {
      this.commitStokesDefaultRange(group, row);
    });
    this.disposables.addEventListener(row.vmaxInput, 'change', () => {
      this.commitStokesDefaultRange(group, row);
    });
    this.disposables.addEventListener(row.zeroCenteredCheckbox, 'change', () => {
      this.commitStokesDefaultSetting(group, {
        ...this.stokesColormapDefaults[group],
        zeroCentered: row.zeroCenteredCheckbox.checked
      });
    });

    const modulationCheckbox = row.modulationCheckbox;
    if (modulationCheckbox) {
      this.disposables.addEventListener(modulationCheckbox, 'change', () => {
        const current = this.stokesColormapDefaults[group];
        if (!current.modulation) {
          return;
        }

        this.commitStokesDefaultSetting(group, {
          ...current,
          modulation: {
            ...current.modulation,
            enabled: modulationCheckbox.checked
          }
        });
      });
    }

    const aolpModeSelect = row.aolpModeSelect;
    if (aolpModeSelect) {
      this.disposables.addEventListener(aolpModeSelect, 'change', () => {
        const current = this.stokesColormapDefaults[group];
        if (!current.modulation || (aolpModeSelect.value !== 'value' && aolpModeSelect.value !== 'saturation')) {
          return;
        }

        this.commitStokesDefaultSetting(group, {
          ...current,
          modulation: {
            ...current.modulation,
            aolpMode: aolpModeSelect.value
          }
        });
      });
    }
  }

  private commitStokesDefaultRange(
    group: StokesColormapDefaultGroup,
    row: StokesDefaultSettingRowElements
  ): void {
    const minText = row.vminInput.value.trim();
    const maxText = row.vmaxInput.value.trim();
    const min = Number(minText);
    const max = Number(maxText);
    const valid = (
      minText.length > 0 &&
      maxText.length > 0 &&
      Number.isFinite(min) &&
      Number.isFinite(max) &&
      min < max
    );
    row.vminInput.setAttribute('aria-invalid', valid ? 'false' : 'true');
    row.vmaxInput.setAttribute('aria-invalid', valid ? 'false' : 'true');

    if (!valid) {
      return;
    }

    this.commitStokesDefaultSetting(group, {
      ...this.stokesColormapDefaults[group],
      range: { min, max }
    });
  }

  private commitStokesDefaultSetting(
    group: StokesColormapDefaultGroup,
    setting: StokesColormapDefaultSetting
  ): void {
    const nextSetting = cloneStokesColormapDefaultSetting(setting);
    this.stokesColormapDefaults = {
      ...this.stokesColormapDefaults,
      [group]: nextSetting
    };
    this.callbacks.onStokesDefaultSettingChange(group, nextSetting);
  }

  private getStokesDefaultSettingRow(group: StokesColormapDefaultGroup): StokesDefaultSettingRowElements | null {
    const row = this.elements.stokesDefaultSettingsTable.querySelector<HTMLTableRowElement>(
      `tr[data-stokes-group="${group}"]`
    );
    if (!row) {
      return null;
    }

    const colormapSelect = row.querySelector<HTMLSelectElement>('[data-stokes-control="colormap"]');
    const enabledCheckbox = row.querySelector<HTMLInputElement>('[data-stokes-control="enabled"]');
    const vminInput = row.querySelector<HTMLInputElement>('[data-stokes-control="vmin"]');
    const vmaxInput = row.querySelector<HTMLInputElement>('[data-stokes-control="vmax"]');
    const zeroCenteredCheckbox = row.querySelector<HTMLInputElement>('[data-stokes-control="zeroCentered"]');
    if (!enabledCheckbox || !colormapSelect || !vminInput || !vmaxInput || !zeroCenteredCheckbox) {
      return null;
    }

    const modulationCheckbox = row.querySelector<HTMLInputElement>('[data-stokes-control="modulation"]');
    const aolpModeSelect = row.querySelector<HTMLSelectElement>('[data-stokes-control="aolpMode"]');
    const controls = [
      enabledCheckbox,
      colormapSelect,
      vminInput,
      vmaxInput,
      zeroCenteredCheckbox,
      ...(modulationCheckbox ? [modulationCheckbox] : []),
      ...(aolpModeSelect ? [aolpModeSelect] : [])
    ];
    return {
      enabledCheckbox,
      colormapSelect,
      vminInput,
      vmaxInput,
      zeroCenteredCheckbox,
      modulationCheckbox,
      aolpModeSelect,
      controls
    };
  }

  private renderChannelRecognitionCustomizationSummary(): void {
    const changed = CHANNEL_RECOGNITION_NAME_RULE_DESCRIPTORS.filter((descriptor) => (
      !sameChannelRecognitionNameRulesForId(
        descriptor.id,
        this.channelRecognitionNameRules,
        createDefaultChannelRecognitionNameRules()
      )
    ));
    this.elements.channelRecognitionSummary.textContent = changed.length === 0
      ? 'Default name rules'
      : `${changed.length} customized: ${changed.map((descriptor) => descriptor.label).join(', ')}`;
  }

  private renderChannelRecognitionRuleRows(forcePatternValues = false): void {
    if (this.channelRecognitionRuleRows.size === 0) {
      const fragment = document.createDocumentFragment();
      for (const descriptor of CHANNEL_RECOGNITION_NAME_RULE_DESCRIPTORS) {
        fragment.append(this.createChannelRecognitionRuleRow(descriptor));
      }
      this.elements.channelRecognitionRulesList.replaceChildren(fragment);
    }

    const draft = this.getChannelRecognitionRuleDraft();
    const defaults = createDefaultChannelRecognitionNameRules();
    for (const descriptor of CHANNEL_RECOGNITION_NAME_RULE_DESCRIPTORS) {
      const row = this.channelRecognitionRuleRows.get(descriptor.id);
      const rule = draft[descriptor.id];
      if (!row) {
        continue;
      }
      if (forcePatternValues || document.activeElement !== row.patternInput) {
        row.patternInput.value = rule.pattern;
      }
      row.resetButton.setAttribute(
        'aria-disabled',
        sameChannelRecognitionNameRulesForId(descriptor.id, draft, defaults) ? 'true' : 'false'
      );
      this.renderChannelRecognitionRuleRowValidation(descriptor.id);
    }
  }

  private createChannelRecognitionRuleRow(
    descriptor: (typeof CHANNEL_RECOGNITION_NAME_RULE_DESCRIPTORS)[number]
  ): HTMLElement {
    const row = document.createElement('section');
    row.className = 'channel-recognition-rule-row';
    row.dataset.ruleId = descriptor.id;

    const label = document.createElement('label');
    label.className = 'channel-recognition-rule-label';
    label.htmlFor = getChannelRecognitionRulePatternInputId(descriptor.id);
    label.textContent = descriptor.label;

    const hint = document.createElement('div');
    hint.id = getChannelRecognitionRuleHintId(descriptor.id);
    hint.className = 'channel-recognition-rule-hint';
    hint.textContent = descriptor.hint;

    const input = document.createElement('input');
    input.id = getChannelRecognitionRulePatternInputId(descriptor.id);
    input.className = 'channel-recognition-rule-pattern';
    input.type = 'text';
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.setAttribute('aria-describedby', `${hint.id} ${getChannelRecognitionRuleErrorId(descriptor.id)}`);

    const options = document.createElement('div');
    options.className = 'channel-recognition-rule-options';

    const resetButton = document.createElement('button');
    resetButton.className = 'channel-recognition-rule-reset';
    resetButton.type = 'button';
    resetButton.textContent = 'Reset';
    resetButton.setAttribute('aria-label', `Reset ${descriptor.label} name rule`);
    options.append(resetButton);

    const error = document.createElement('div');
    error.id = getChannelRecognitionRuleErrorId(descriptor.id);
    error.className = 'channel-recognition-rule-error';
    error.setAttribute('aria-live', 'polite');

    row.append(label, input, options, hint, error);

    this.channelRecognitionRuleRows.set(descriptor.id, {
      patternInput: input,
      resetButton,
      hint,
      error
    });

    this.disposables.addEventListener(input, 'input', () => {
      const draft = this.ensureChannelRecognitionRuleDraft();
      draft[descriptor.id] = {
        ...draft[descriptor.id],
        pattern: input.value
      };
      this.renderChannelRecognitionRuleRowResetVisualState(descriptor.id);
      this.renderChannelRecognitionRuleRowValidation(descriptor.id);
    });
    this.disposables.addEventListener(resetButton, 'click', () => {
      const draft = this.ensureChannelRecognitionRuleDraft();
      const defaults = createDefaultChannelRecognitionNameRules();
      draft[descriptor.id] = { ...defaults[descriptor.id] };
      this.renderChannelRecognitionRuleRows(true);
    });

    return row;
  }

  private renderChannelRecognitionRuleRowResetVisualState(id: ChannelRecognitionNameRuleId): void {
    const row = this.channelRecognitionRuleRows.get(id);
    if (!row) {
      return;
    }

    row.resetButton.setAttribute(
      'aria-disabled',
      sameChannelRecognitionNameRulesForId(
        id,
        this.getChannelRecognitionRuleDraft(),
        createDefaultChannelRecognitionNameRules()
      ) ? 'true' : 'false'
    );
  }

  private renderChannelRecognitionRuleRowValidation(id: ChannelRecognitionNameRuleId): void {
    const row = this.channelRecognitionRuleRows.get(id);
    if (!row) {
      return;
    }

    const issues = validateChannelRecognitionNameRule(id, this.getChannelRecognitionRuleDraft()[id]);
    const invalid = issues.length > 0;
    row.patternInput.setAttribute('aria-invalid', invalid ? 'true' : 'false');
    row.error.textContent = invalid ? issues.map((issue) => issue.message).join(' ') : '';
  }

  private setChannelRecognitionRuleEditorOpen(open: boolean): void {
    this.elements.channelRecognitionNameRuleEditor.classList.toggle('hidden', !open);
    this.elements.channelRecognitionEditNameRulesButton.setAttribute('aria-expanded', open ? 'true' : 'false');
    this.setChannelRecognitionRuleEditorControlsEnabled(open);
    if (open) {
      this.channelRecognitionNameRuleDraft = cloneChannelRecognitionNameRules(this.channelRecognitionNameRules);
      this.renderChannelRecognitionRuleRows(true);
      return;
    }

    this.channelRecognitionNameRuleDraft = null;
    this.clearChannelRecognitionRuleSummary();
  }

  private setChannelRecognitionRuleEditorControlsEnabled(enabled: boolean): void {
    this.elements.channelRecognitionNameRuleEditor
      .querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLTextAreaElement>('button, input, textarea')
      .forEach((element) => {
        element.disabled = !enabled;
      });
  }

  private isChannelRecognitionRuleEditorOpen(): boolean {
    return !this.elements.channelRecognitionNameRuleEditor.classList.contains('hidden');
  }

  private applyChannelRecognitionRuleDraft(): void {
    const draft = cloneChannelRecognitionNameRules(this.getChannelRecognitionRuleDraft());
    const validation = validateChannelRecognitionNameRules(draft);
    this.renderChannelRecognitionRuleRows();
    if (!validation.valid) {
      this.renderChannelRecognitionRuleSummary(validation.issues.map((issue) => issue.message));
      const firstInvalid = validation.issues[0]?.id;
      if (firstInvalid) {
        this.channelRecognitionRuleRows.get(firstInvalid)?.patternInput.focus();
      }
      return;
    }

    this.clearChannelRecognitionRuleSummary();
    this.channelRecognitionNameRuleDraft = cloneChannelRecognitionNameRules(draft);
    this.channelRecognitionNameRules = cloneChannelRecognitionNameRules(draft);
    this.renderChannelRecognitionCustomizationSummary();
    this.renderChannelViewControls();
    this.callbacks.onChannelRecognitionNameRulesChange(this.channelRecognitionNameRules);
  }

  private cancelChannelRecognitionRuleDraft(): void {
    this.channelRecognitionNameRuleDraft = cloneChannelRecognitionNameRules(this.channelRecognitionNameRules);
    this.clearChannelRecognitionRuleSummary();
    this.renderChannelRecognitionRuleRows(true);
  }

  private renderChannelRecognitionRuleSummary(messages: string[]): void {
    const uniqueMessages = [...new Set(messages)];
    this.elements.channelRecognitionRuleErrorSummary.classList.toggle('hidden', uniqueMessages.length === 0);
    this.elements.channelRecognitionRuleErrorSummary.textContent = uniqueMessages.length === 0
      ? ''
      : uniqueMessages.join(' ');
  }

  private clearChannelRecognitionRuleSummary(): void {
    this.renderChannelRecognitionRuleSummary([]);
  }

  private getChannelRecognitionRuleDraft(): ChannelRecognitionNameRules {
    return this.channelRecognitionNameRuleDraft ?? this.channelRecognitionNameRules;
  }

  private ensureChannelRecognitionRuleDraft(): ChannelRecognitionNameRules {
    if (!this.channelRecognitionNameRuleDraft) {
      this.channelRecognitionNameRuleDraft = cloneChannelRecognitionNameRules(this.channelRecognitionNameRules);
    }
    return this.channelRecognitionNameRuleDraft;
  }

  private getChannelRecognitionCheckbox(id: ChannelRecognitionSettingId): HTMLInputElement | null {
    return this.elements.channelRecognitionSettingsControl.querySelector<HTMLInputElement>(
      `input[data-channel-recognition-setting="${id}"]`
    );
  }
}

function sameChannelRecognitionNameRulesForId(
  id: ChannelRecognitionNameRuleId,
  rules: ChannelRecognitionNameRules,
  defaults: ChannelRecognitionNameRules
): boolean {
  return rules[id].pattern === defaults[id].pattern;
}

function getChannelRecognitionRulePatternInputId(id: ChannelRecognitionNameRuleId): string {
  return `channel-recognition-rule-${id.replaceAll('.', '-')}-pattern`;
}

function getChannelRecognitionRuleHintId(id: ChannelRecognitionNameRuleId): string {
  return `channel-recognition-rule-${id.replaceAll('.', '-')}-hint`;
}

function getChannelRecognitionRuleErrorId(id: ChannelRecognitionNameRuleId): string {
  return `channel-recognition-rule-${id.replaceAll('.', '-')}-error`;
}

function toFiles(files: FileList | null | undefined): File[] {
  if (!files) {
    return [];
  }
  return Array.from(files);
}

function setBoxStyle(element: HTMLElement, x: number, y: number, width: number, height: number): void {
  element.style.left = `${x}px`;
  element.style.top = `${y}px`;
  element.style.width = `${Math.max(0, width)}px`;
  element.style.height = `${Math.max(0, height)}px`;
}

function setPositionStyle(element: HTMLElement, x: number, y: number): void {
  element.style.left = `${x}px`;
  element.style.top = `${y}px`;
}

function cloneViewerPaneRenderInfo(pane: ViewerPaneRenderInfo): ViewerPaneRenderInfo {
  return {
    path: [...pane.path],
    rect: { ...pane.rect },
    viewport: { ...pane.viewport },
    active: pane.active
  };
}

function createFallbackViewerPaneRenderInfo(viewport: ViewportInfo): ViewerPaneRenderInfo {
  return {
    path: [],
    rect: {
      x: 0,
      y: 0,
      width: viewport.width,
      height: viewport.height
    },
    viewport: { ...viewport },
    active: true
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function parseCopyImageScale(value: string | undefined): CopyImageScale | null {
  switch (value) {
    case '0.25':
      return 0.25;
    case '0.5':
      return 0.5;
    case '1':
      return 1;
    case '2':
      return 2;
    case '4':
      return 4;
    default:
      return null;
  }
}

function formatCopyImageMenuLabel(
  scale: CopyImageScale,
  imageSize: ViewportInfo | null
): { action: string; size: string | null } {
  const action = `Copy Image ×${scale}`;
  if (
    !imageSize ||
    !Number.isFinite(imageSize.width) ||
    !Number.isFinite(imageSize.height) ||
    imageSize.width <= 0 ||
    imageSize.height <= 0
  ) {
    return { action, size: null };
  }

  const width = Math.max(1, Math.round(imageSize.width * scale));
  const height = Math.max(1, Math.round(imageSize.height * scale));
  return { action, size: `(${width} × ${height})` };
}

function findColormapOptionIdByLabel(
  items: Array<{ id: string; label: string }>,
  label: string
): string | null {
  const normalizedLabel = label.trim().toLocaleLowerCase();
  return items.find((item) => item.label.toLocaleLowerCase() === normalizedLabel)?.id ?? null;
}

function findColormapOptionLabelById(
  items: Array<{ id: string; label: string }>,
  id: string
): string | null {
  return items.find((item) => item.id === id)?.label ?? null;
}

function formatStokesDefaultNumber(value: number): string {
  return Number.isFinite(value) ? String(value) : '';
}

function sameSize(a: { width: number; height: number }, b: { width: number; height: number }): boolean {
  return a.width === b.width && a.height === b.height;
}

function cloneStoredScreenshotSelectionRegion(
  region: StoredScreenshotSelectionRegion
): StoredScreenshotSelectionRegion {
  return region.coordinateSpace === 'image'
    ? {
        id: region.id,
        coordinateSpace: 'image',
        imageRect: { ...region.imageRect }
      }
    : {
        id: region.id,
        coordinateSpace: 'viewport',
        projectionRect: { ...region.projectionRect }
      };
}

function createOffsetScreenshotSelectionRect(rect: ViewportRect, viewport: ViewportInfo): ViewportRect {
  const positive = clampScreenshotSelectionRect({
    ...rect,
    x: rect.x + SCREENSHOT_SELECTION_DUPLICATE_OFFSET,
    y: rect.y + SCREENSHOT_SELECTION_DUPLICATE_OFFSET
  }, viewport);
  if (positive.x !== rect.x || positive.y !== rect.y) {
    return positive;
  }

  return clampScreenshotSelectionRect({
    ...rect,
    x: rect.x - SCREENSHOT_SELECTION_DUPLICATE_OFFSET,
    y: rect.y - SCREENSHOT_SELECTION_DUPLICATE_OFFSET
  }, viewport);
}

function buildScreenshotExportFilename(filename: string): string {
  const normalized = filename.toLocaleLowerCase().endsWith('.png') ? filename : `${filename}.png`;
  return normalized.replace(/\.png$/i, '-screenshot.png');
}

function buildScreenshotRegionsArchiveFilename(filename: string): string {
  const screenshotFilename = buildScreenshotExportFilename(filename);
  return screenshotFilename.replace(/\.png$/i, '.zip');
}

function isTextEntryTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target.isContentEditable
  );
}

function sameStringSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) {
    return false;
  }

  for (const value of a) {
    if (!b.has(value)) {
      return false;
    }
  }

  return true;
}

function readStoredAutoFitImageOnSelect(): boolean {
  try {
    return window.localStorage.getItem(AUTO_FIT_IMAGE_ON_SELECT_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function saveStoredAutoFitImageOnSelect(enabled: boolean): void {
  try {
    window.localStorage.setItem(AUTO_FIT_IMAGE_ON_SELECT_STORAGE_KEY, String(enabled));
  } catch {
    // Storage can be unavailable in private contexts; keep the runtime state anyway.
  }
}

function readStoredAutoExposure(): boolean {
  try {
    return window.localStorage.getItem(AUTO_EXPOSURE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function saveStoredAutoExposure(enabled: boolean): void {
  try {
    window.localStorage.setItem(AUTO_EXPOSURE_STORAGE_KEY, String(enabled));
  } catch {
    // Storage can be unavailable in private contexts; keep the runtime state anyway.
  }
}

function readStoredAutoExposurePercentile(): number {
  try {
    return parseAutoExposurePercentile(window.localStorage.getItem(AUTO_EXPOSURE_PERCENTILE_STORAGE_KEY));
  } catch {
    return AUTO_EXPOSURE_PERCENTILE;
  }
}

function saveStoredAutoExposurePercentile(percentile: number): void {
  try {
    const value = parseAutoExposurePercentile(String(percentile));
    if (value === AUTO_EXPOSURE_PERCENTILE) {
      window.localStorage.removeItem(AUTO_EXPOSURE_PERCENTILE_STORAGE_KEY);
      return;
    }

    window.localStorage.setItem(AUTO_EXPOSURE_PERCENTILE_STORAGE_KEY, formatAutoExposurePercentile(value));
  } catch {
    // Storage can be unavailable in private contexts; keep the runtime state anyway.
  }
}

function clearLegacySpectrumLatticeMotionPreference(): void {
  try {
    window.localStorage.removeItem(LEGACY_SPECTRUM_LATTICE_MOTION_STORAGE_KEY);
  } catch {
    // Storage can be unavailable in private contexts; the setting is obsolete.
  }
}

function readStoredRulersVisible(): boolean {
  try {
    return window.localStorage.getItem(RULERS_VISIBLE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function saveStoredRulersVisible(enabled: boolean): void {
  try {
    window.localStorage.setItem(RULERS_VISIBLE_STORAGE_KEY, String(enabled));
  } catch {
    // Storage can be unavailable in private contexts; keep the runtime state anyway.
  }
}
