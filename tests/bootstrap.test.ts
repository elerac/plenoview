// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { unzipSync, zipSync } from 'fflate';

const mocks = vi.hoisted(() => {
  const createCoreState = () => ({
    activeSessionId: null,
    sessions: [],
    pendingOpenedImages: [],
    errorMessage: null,
    isLoading: false,
    colormapRegistry: null as
      | {
          defaultId: string;
          assets: Array<{ label: string; file: string; diverging: boolean }>;
          options: Array<{ id: string; label: string }>;
        }
      | null,
    defaultColormapId: '0',
    colormapLutResource: { status: 'idle' },
    colormapLutsById: {},
    displayRangeResource: { status: 'idle' },
    imageStatsResource: { status: 'idle' },
    autoExposureResource: { status: 'idle' },
    pendingColormapActivation: null,
    pendingSelectionTransitionRequestId: null,
    thumbnailsBySessionId: {},
    channelThumbnailsByRequestKey: {},
    channelThumbnailLatestRequestKeyByContextKey: {},
    stokesDisplayRestoreStates: {},
    stokesColormapDefaults: {
      degree: { colormapLabel: 'HSV', range: { min: 0, max: 1 }, zeroCentered: false },
      aolp: { colormapLabel: 'HSV', range: { min: 0, max: Math.PI }, zeroCentered: false, modulation: { enabled: false, aolpMode: 'value' } },
      cop: { colormapLabel: 'Yellow-Black-Blue', range: { min: -Math.PI / 4, max: Math.PI / 4 }, zeroCentered: true },
      top: { colormapLabel: 'Yellow-Cyan-Yellow', range: { min: -Math.PI / 4, max: Math.PI / 4 }, zeroCentered: true }
    },
    autoFitImageOnSelect: false,
    autoExposureEnabled: false,
    autoExposurePercentile: 99.5,
    rulersVisible: false,
    viewerBackground: 'checker',
    viewerPaneLayout: {
      root: { type: 'leaf', id: 'A', sessionId: null },
      sync: { view: true, cursor: true, roi: true, mode: 'pixel' },
      maximized: false,
      nextId: 1,
      activePanePath: []
    },
    sessionState: {
      exposureEv: 0,
      channelThumbnailExposureEv: 0,
      displayGamma: 2.2,
      channelThumbnailDisplayGamma: 2.2,
      viewerMode: 'image',
      visualizationMode: 'rgb',
      activeColormapId: null,
      colormapExposureEv: 0,
      colormapGamma: 1,
      colormapRange: null,
      colormapRangeMode: 'alwaysAuto',
      colormapZeroCentered: false,
      colormapReversed: false,
      stokesDegreeModulation: { aolp: false, cop: true, top: true },
      stokesAolpDegreeModulationMode: 'value',
      zoom: 1,
      panX: 0,
      panY: 0,
      panoramaYawDeg: 0,
      panoramaPitchDeg: 0,
      panoramaHfovDeg: 100,
      depthYawDeg: 0,
      depthPitchDeg: 0,
      depthZoom: 1,
      depthTargetX: 0,
      depthTargetY: 0,
      depthTargetZ: 0,
      activeLayer: 0,
      displaySelection: null,
      depthChannel: null,
      depthFocalLengthPx: null,
      depthPointSizePx: 2,
      lockedPixel: null,
      roi: null
    },
    interactionState: {
      view: {
        zoom: 1,
        panX: 0,
        panY: 0,
        panoramaYawDeg: 0,
        panoramaPitchDeg: 0,
        panoramaHfovDeg: 100,
        depthYawDeg: 0,
        depthPitchDeg: 0,
        depthZoom: 1,
        depthTargetX: 0,
        depthTargetY: 0,
        depthTargetZ: 0
      },
      hoveredPixel: null,
      draftRoi: null
    }
  });
  const unsubscribe = vi.fn();
  const coreDispatch = vi.fn();
  const uiDispose = vi.fn();
  const rendererDispose = vi.fn();
  const rendererResize = vi.fn();
  const uiSetViewerViewportRect = vi.fn();
  const interactionDestroy = vi.fn();
  const interactionSetViewerKeyboardNavigationInput = vi.fn();
  const interactionSetViewerKeyboardZoomInput = vi.fn();
  const interactionSetPanoramaAutoRotateConfig = vi.fn();
  const interactionRefreshPanoramaAutoRotate = vi.fn();
  const interactionPausePanoramaAutoRotateForUserInput = vi.fn();
  const interactionSetThreeDAutoOrbitConfig = vi.fn();
  const interactionRefreshThreeDAutoOrbit = vi.fn();
  const interactionPauseThreeDAutoOrbitForUserInput = vi.fn();
  const interactionCoordinatorDispose = vi.fn();
  const sessionDispose = vi.fn();
  const sessionResetActiveSessionViewState = vi.fn();
  const displayDispose = vi.fn();
  const thumbnailDispose = vi.fn();
  const renderCacheDispose = vi.fn();
  const loadQueueDispose = vi.fn();
  const loadQueueSetMaxWorkers = vi.fn();
  const workerDispose = vi.fn();
  const workerSetMaxWorkers = vi.fn();
  const rendererReadExportPixels = vi.fn(() => ({
    width: 1,
    height: 1,
    data: new Uint8ClampedArray([0, 0, 0, 255])
  }));
  const renderCachePrepareActiveSession = vi.fn(() => ({
    textureRevisionKey: '',
    textureDirty: false
  }));
  const displayGetActiveColormapLutForState = vi.fn(() => null);
  const displayResetActiveSessionDisplayState = vi.fn();
  const loadColormapLut = vi.fn();
  const findColormapIdByLabel = vi.fn((
    registry: { options?: Array<{ id: string; label: string }> },
    label: string
  ) => {
    return registry.options?.find((option) => option.label.toLowerCase() === label.toLowerCase())?.id ?? null;
  });
  const getColormapAsset = vi.fn((
    registry: { assets?: Array<{ label: string; file: string; diverging?: boolean }> },
    id: string
  ) => {
    const index = Number(id);
    return Number.isInteger(index) ? registry.assets?.[index] ?? null : null;
  });
  const encodePngOffMainThread = vi.fn();
  const zipFilesOffMainThread = vi.fn();
  const disposeExportWorker = vi.fn();
  const buildColormapExportPixels = vi.fn();
  const interactionCoordinatorGetState = vi.fn(() => ({
    view: {
      zoom: 4,
      panX: 10,
      panY: 20,
      panoramaYawDeg: 0,
      panoramaPitchDeg: 0,
      panoramaHfovDeg: 100
    },
    hoveredPixel: null,
    draftRoi: null
  }));
  const interactionCoordinatorEnqueueViewPatch = vi.fn();
  const viewerRect = {
    left: 0,
    top: 0,
    width: 320,
    height: 180
  };
  const viewerLayoutBox = {
    offsetWidth: 0,
    offsetHeight: 0,
    clientLeft: 0,
    clientTop: 0,
    clientWidth: 0,
    clientHeight: 0
  };
  const coreState = createCoreState();
  let uiCallbacks: Record<string, unknown> | null = null;
  let resizeObserverCallback: ResizeObserverCallback | null = null;
  let viewerContainer: HTMLElement | null = null;

  return {
    createCoreState,
    coreState,
    resetCoreState: () => {
      const nextState = createCoreState();
      Object.keys(coreState).forEach((key) => {
        delete (coreState as Record<string, unknown>)[key];
      });
      Object.assign(coreState, nextState);
    },
    unsubscribe,
    coreDispatch,
    uiDispose,
    rendererDispose,
    rendererResize,
    uiSetViewerViewportRect,
    interactionDestroy,
    interactionSetViewerKeyboardNavigationInput,
    interactionSetViewerKeyboardZoomInput,
    interactionSetPanoramaAutoRotateConfig,
    interactionRefreshPanoramaAutoRotate,
    interactionPausePanoramaAutoRotateForUserInput,
    interactionSetThreeDAutoOrbitConfig,
    interactionRefreshThreeDAutoOrbit,
    interactionPauseThreeDAutoOrbitForUserInput,
    interactionCoordinatorDispose,
    sessionDispose,
    displayDispose,
    thumbnailDispose,
    renderCacheDispose,
    loadQueueDispose,
    loadQueueSetMaxWorkers,
    workerDispose,
    workerSetMaxWorkers,
    rendererReadExportPixels,
    renderCachePrepareActiveSession,
    displayGetActiveColormapLutForState,
    displayResetActiveSessionDisplayState,
    loadColormapLut,
    findColormapIdByLabel,
    getColormapAsset,
    encodePngOffMainThread,
    zipFilesOffMainThread,
    disposeExportWorker,
    buildColormapExportPixels,
    interactionCoordinatorGetState,
    interactionCoordinatorEnqueueViewPatch,
    viewerRect,
    viewerLayoutBox,
    sessionResetActiveSessionViewState,
    getUiCallbacks: () => uiCallbacks,
    setUiCallbacks: (callbacks: Record<string, unknown> | null) => {
      uiCallbacks = callbacks;
    },
    getResizeObserverCallback: () => resizeObserverCallback,
    setResizeObserverCallback: (callback: ResizeObserverCallback | null) => {
      resizeObserverCallback = callback;
    },
    getViewerContainer: () => viewerContainer,
    setViewerContainer: (element: HTMLElement | null) => {
      viewerContainer = element;
    }
  };
});

vi.mock('../src/app/viewer-app-core', () => ({
  ViewerAppCore: class {
    getState(): object {
      return mocks.coreState;
    }

    subscribeState(): () => void {
      return mocks.unsubscribe;
    }

    subscribeUi(): () => void {
      return mocks.unsubscribe;
    }

    subscribeRender(): () => void {
      return mocks.unsubscribe;
    }

    dispatch(intent: object): void {
      mocks.coreDispatch(intent);
    }
    issueRequestId(): number {
      return 1;
    }

    issueSessionId(): string {
      return 'session-1';
    }
  }
}));

vi.mock('../src/ui/viewer-ui', () => ({
  ViewerUi: class {
    readonly viewerContainer: HTMLElement;

    constructor(callbacks: Record<string, unknown>) {
      this.viewerContainer = Object.assign(document.createElement('div'), {
        getBoundingClientRect: () => ({ ...mocks.viewerRect })
      });
      Object.defineProperties(this.viewerContainer, {
        offsetWidth: { configurable: true, get: () => mocks.viewerLayoutBox.offsetWidth },
        offsetHeight: { configurable: true, get: () => mocks.viewerLayoutBox.offsetHeight },
        clientLeft: { configurable: true, get: () => mocks.viewerLayoutBox.clientLeft },
        clientTop: { configurable: true, get: () => mocks.viewerLayoutBox.clientTop },
        clientWidth: { configurable: true, get: () => mocks.viewerLayoutBox.clientWidth },
        clientHeight: { configurable: true, get: () => mocks.viewerLayoutBox.clientHeight }
      });
      mocks.setViewerContainer(this.viewerContainer);
      mocks.setUiCallbacks(callbacks);
    }

    readonly glCanvas = document.createElement('canvas');
    readonly overlayCanvas = document.createElement('canvas');
    readonly probeOverlayCanvas = document.createElement('canvas');
    readonly rulerOverlaySvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    readonly rulerLabelOverlay = document.createElement('div');
    readonly dispose = mocks.uiDispose;
    readonly setViewerPaneLayout = vi.fn();
    readonly getActiveViewerPane = vi.fn(() => ({
      path: [],
      rect: {
        x: 0,
        y: 0,
        width: mocks.viewerRect.width,
        height: mocks.viewerRect.height
      },
      viewport: {
        width: mocks.viewerRect.width,
        height: mocks.viewerRect.height
      },
      active: true
    }));
    readonly getViewerPaneRenderInfos = vi.fn(() => [this.getActiveViewerPane()]);
    readonly resolveViewerPaneAtPoint = vi.fn(() => this.getActiveViewerPane());
    readonly setViewerViewportRect = vi.fn((rect: { left: number; top: number }) => {
      mocks.uiSetViewerViewportRect(rect);
      this.viewerContainer.style.setProperty('--viewer-checker-offset-x', `${-rect.left}px`);
      this.viewerContainer.style.setProperty('--viewer-checker-offset-y', `${-rect.top}px`);
    });
    readonly setError = vi.fn();
    readonly setLoading = vi.fn();
    readonly setRgbViewLoading = vi.fn();
    readonly setAutoFitImageOnSelect = vi.fn();
    readonly setAutoExposureEnabled = vi.fn();
    readonly setRulersVisible = vi.fn();
    readonly setViewerBackground = vi.fn();
    readonly setDisplayCacheBudget = vi.fn();
    readonly setDisplayCacheUsage = vi.fn();
    readonly setOpenedImageOptions = vi.fn();
    readonly setExportTarget = vi.fn();
    readonly setExportBatchTarget = vi.fn();
    readonly setExposure = vi.fn();
    readonly setDisplayGamma = vi.fn();
    readonly setViewerMode = vi.fn();
    readonly setVisualizationMode = vi.fn();
    readonly setStokesDegreeModulationControl = vi.fn();
    readonly setActiveColormap = vi.fn();
    readonly setColormapOptions = vi.fn();
    readonly setColormapGradient = vi.fn();
    readonly setColormapRange = vi.fn();
    readonly setLayerOptions = vi.fn();
    readonly setMetadata = vi.fn();
    readonly setRoiReadout = vi.fn();
    readonly setImageStats = vi.fn();
    readonly setRgbGroupOptions = vi.fn();
    readonly clearImageBrowserPanels = vi.fn();
    readonly setProbeReadout = vi.fn();
  }
}));

vi.mock('../src/renderer', () => ({
  WebGlExrRenderer: class {
    readonly dispose = mocks.rendererDispose;
    readonly resize = mocks.rendererResize;
    readonly render = vi.fn();
    readonly renderImage = vi.fn();
    readonly renderValueOverlay = vi.fn();
    readonly renderProbeOverlay = vi.fn();
    readonly renderRulerOverlay = vi.fn();
    readonly setViewerPanes = vi.fn();
    readonly setRulersVisible = vi.fn();
    readonly setProbeOverlayEnabled = vi.fn();
    readonly getViewport = vi.fn(() => ({ width: 320, height: 180 }));
    readonly clearImage = vi.fn();
    readonly setColormapTexture = vi.fn();
    readonly clearColormapTexture = vi.fn();
    readonly setInvalidValueWarningPhase = vi.fn();
    readonly readExportPixels = mocks.rendererReadExportPixels;
    readonly preparePanoramaPrograms = vi.fn(() => Promise.resolve());
  }
}));

vi.mock('../src/interaction/image-geometry', () => {
  function computeMockFitView(
    viewport: { width: number; height: number },
    width: number,
    height: number,
    fitInsets?: { top?: number; right?: number; bottom?: number; left?: number } | null
  ) {
    const left = sanitizeInset(fitInsets?.left);
    const right = sanitizeInset(fitInsets?.right);
    const top = sanitizeInset(fitInsets?.top);
    const bottom = sanitizeInset(fitInsets?.bottom);
    const fitWidth = Math.max(1, viewport.width - left - right);
    const fitHeight = Math.max(1, viewport.height - top - bottom);
    const centerX = left + fitWidth * 0.5;
    const centerY = top + fitHeight * 0.5;
    const zoom = Math.min(512, Math.max(0.03125, Math.min(fitWidth / width, fitHeight / height)));
    return {
      zoom,
      panX: width * 0.5 + (viewport.width * 0.5 - centerX) / zoom,
      panY: height * 0.5 + (viewport.height * 0.5 - centerY) / zoom
    };
  }

  function sanitizeInset(value: number | undefined): number {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
  }

  function readElementClientRect(element: HTMLElement) {
    const rect = element.getBoundingClientRect();
    const hasLayoutBox = element.offsetWidth > 0 && element.offsetHeight > 0;
    const scaleX = hasLayoutBox ? rect.width / element.offsetWidth : 1;
    const scaleY = hasLayoutBox ? rect.height / element.offsetHeight : 1;
    const left = hasLayoutBox ? rect.left + element.clientLeft * scaleX : rect.left;
    const top = hasLayoutBox ? rect.top + element.clientTop * scaleY : rect.top;
    const width = hasLayoutBox ? element.clientWidth * scaleX : rect.width;
    const height = hasLayoutBox ? element.clientHeight * scaleY : rect.height;
    return {
      left: Number.isFinite(left) ? left : 0,
      top: Number.isFinite(top) ? top : 0,
      width: Number.isFinite(width) ? width : 0,
      height: Number.isFinite(height) ? height : 0
    };
  }

  return {
    readElementClientRect: vi.fn(readElementClientRect),
    computeFitView: vi.fn(computeMockFitView),
    isFitViewForViewport: vi.fn((view, viewport, width, height, fitInsets) => {
      const fitView = computeMockFitView(viewport, width, height, fitInsets);
      const epsilon = 1e-6;
      return (
        Math.abs(view.zoom - fitView.zoom) <= epsilon &&
        Math.abs(view.panX - fitView.panX) <= epsilon &&
        Math.abs(view.panY - fitView.panY) <= epsilon
      );
    }),
    preserveImagePanOnViewportChange: vi.fn((state, previousViewport, nextViewport) => ({
      panX: state.panX + (
        (nextViewport.left + nextViewport.width * 0.5) -
        (previousViewport.left + previousViewport.width * 0.5)
      ) / state.zoom,
      panY: state.panY + (
        (nextViewport.top + nextViewport.height * 0.5) -
        (previousViewport.top + previousViewport.height * 0.5)
      ) / state.zoom
    }))
  };
});

vi.mock('../src/interaction/viewer-interaction', () => ({
  ViewerInteraction: class {
    readonly destroy = mocks.interactionDestroy;
    readonly setViewerKeyboardNavigationInput = mocks.interactionSetViewerKeyboardNavigationInput;
    readonly setViewerKeyboardZoomInput = mocks.interactionSetViewerKeyboardZoomInput;
    readonly setPanoramaAutoRotateConfig = mocks.interactionSetPanoramaAutoRotateConfig;
    readonly refreshPanoramaAutoRotate = mocks.interactionRefreshPanoramaAutoRotate;
    readonly pausePanoramaAutoRotateForUserInput = mocks.interactionPausePanoramaAutoRotateForUserInput;
    readonly setThreeDAutoOrbitConfig = mocks.interactionSetThreeDAutoOrbitConfig;
    readonly refreshThreeDAutoOrbit = mocks.interactionRefreshThreeDAutoOrbit;
    readonly pauseThreeDAutoOrbitForUserInput = mocks.interactionPauseThreeDAutoOrbitForUserInput;
  }
}));

vi.mock('../src/interaction-coordinator', () => ({
  ViewerInteractionCoordinator: class {
    readonly dispose = mocks.interactionCoordinatorDispose;
    readonly getState = mocks.interactionCoordinatorGetState;
    readonly enqueueViewPatch = mocks.interactionCoordinatorEnqueueViewPatch;
    readonly enqueueHoverPixel = vi.fn();
    readonly syncSessionState = vi.fn();
  }
}));

vi.mock('../src/controllers/session-controller', () => ({
  SessionController: class {
    readonly dispose = mocks.sessionDispose;
    readonly getActiveSession = vi.fn(() => null);
    readonly getActiveSessionId = vi.fn(() => null);
    readonly getSessions = vi.fn(() => []);
    readonly resetActiveSessionViewState = mocks.sessionResetActiveSessionViewState;
    readonly retryPendingMemoryLoad = vi.fn();
  }
}));

vi.mock('../src/controllers/display-controller', () => ({
  DisplayController: class {
    readonly dispose = mocks.displayDispose;
    readonly initialize = vi.fn(async () => undefined);
    readonly getActiveColormapLutForState = mocks.displayGetActiveColormapLutForState;
    readonly resetActiveSessionDisplayState = mocks.displayResetActiveSessionDisplayState;
  }
}));

vi.mock('../src/services/thumbnail-service', () => ({
  ThumbnailService: class {
    readonly dispose = mocks.thumbnailDispose;
    readonly enqueue = vi.fn(async () => undefined);
    readonly discard = vi.fn();
    readonly clear = vi.fn();
  }
}));

vi.mock('../src/services/render-cache-service', () => ({
  RenderCacheService: class {
    readonly dispose = mocks.renderCacheDispose;
    readonly prepareActiveSession = mocks.renderCachePrepareActiveSession;
    readonly requestDisplayLuminanceRange = vi.fn(() => ({
      displayLuminanceRange: null,
      pending: false
    }));
    readonly requestImageStats = vi.fn(() => ({
      imageStats: null,
      pending: false
    }));
    readonly requestAutoExposure = vi.fn(() => ({
      autoExposure: null,
      pending: false
    }));
    readonly getCachedLuminanceRange = vi.fn(() => null);
    readonly getCachedImageStats = vi.fn(() => null);
    readonly resolveDisplayLuminanceRange = vi.fn(() => null);
    readonly trackSession = vi.fn();
    readonly discard = vi.fn();
    readonly clear = vi.fn();
    readonly setBudgetMb = vi.fn();
    readonly setBudgetPreference = vi.fn();
  }
}));

vi.mock('../src/services/load-queue', () => ({
  LoadQueueService: class {
    readonly dispose = mocks.loadQueueDispose;
    readonly setMaxWorkers = mocks.loadQueueSetMaxWorkers;
  }
}));

vi.mock('../src/exr-worker-client', () => ({
  loadExrOffMainThread: vi.fn(),
  disposeDecodeWorker: mocks.workerDispose,
  setMaxDecodeWorkers: mocks.workerSetMaxWorkers,
  setDecodeMemoryReservationManager: vi.fn(),
  retryDecodeMemoryAdmission: vi.fn()
}));

vi.mock('../src/colormaps', () => ({
  findColormapIdByLabel: mocks.findColormapIdByLabel,
  getColormapAsset: mocks.getColormapAsset,
  loadColormapLut: mocks.loadColormapLut,
  mapValueToColormapRgbBytes: vi.fn(() => [0, 0, 0]),
  modulateRgbBytesHsv: vi.fn((rgb: [number, number, number]) => rgb)
}));

vi.mock('../src/export/export-worker-client', () => ({
  encodePngOffMainThread: mocks.encodePngOffMainThread,
  zipFilesOffMainThread: mocks.zipFilesOffMainThread,
  disposeExportWorker: mocks.disposeExportWorker
}));

vi.mock('../src/export/export-pixels', () => ({
  buildColormapExportPixels: mocks.buildColormapExportPixels
}));

mocks.encodePngOffMainThread.mockResolvedValue(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
mocks.zipFilesOffMainThread.mockImplementation(async (files: Record<string, Uint8Array>) => zipSync(files));

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.doUnmock('../src/platform');
  vi.doUnmock('../src/app/bootstrap/export-actions');
  document.body.innerHTML = '';
  Reflect.deleteProperty(navigator, 'clipboard');
  vi.resetModules();
  mocks.resetCoreState();
  mocks.setUiCallbacks(null);
  mocks.viewerRect.left = 0;
  mocks.viewerRect.top = 0;
  mocks.viewerRect.width = 320;
  mocks.viewerRect.height = 180;
  mocks.viewerLayoutBox.offsetWidth = 0;
  mocks.viewerLayoutBox.offsetHeight = 0;
  mocks.viewerLayoutBox.clientLeft = 0;
  mocks.viewerLayoutBox.clientTop = 0;
  mocks.viewerLayoutBox.clientWidth = 0;
  mocks.viewerLayoutBox.clientHeight = 0;
  mocks.setResizeObserverCallback(null);
  mocks.setViewerContainer(null);
  mocks.rendererReadExportPixels.mockImplementation(() => ({
    width: 1,
    height: 1,
    data: new Uint8ClampedArray([0, 0, 0, 255])
  }));
  mocks.renderCachePrepareActiveSession.mockImplementation(() => ({
    textureRevisionKey: '',
    textureDirty: false
  }));
  mocks.interactionCoordinatorGetState.mockImplementation(() => ({
    view: {
      zoom: 4,
      panX: 10,
      panY: 20,
      panoramaYawDeg: 0,
      panoramaPitchDeg: 0,
      panoramaHfovDeg: 100
    },
    hoveredPixel: null,
    draftRoi: null
  }));
  mocks.displayGetActiveColormapLutForState.mockImplementation(() => null);
  mocks.getColormapAsset.mockImplementation((
    registry: { assets?: Array<{ label: string; file: string; diverging?: boolean }> },
    id: string
  ) => {
    const index = Number(id);
    return Number.isInteger(index) ? registry.assets?.[index] ?? null : null;
  });
  mocks.encodePngOffMainThread.mockResolvedValue(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  mocks.zipFilesOffMainThread.mockImplementation(async (files: Record<string, Uint8Array>) => zipSync(files));
});

function installDesktopChromeFixture(): void {
  document.body.innerHTML = `
    <div id="app" class="app-shell">
      <header id="app-menu-bar" class="app-menu-bar">
        <div class="app-menu-title">Plenoview</div>
        <nav class="app-menu-nav" aria-label="Main menu"></nav>
        <div class="app-menu-actions" aria-label="Quick actions">
          <button id="app-screenshot-button" type="button"></button>
        </div>
        <div class="desktop-window-controls" aria-label="Window controls">
          <button id="desktop-window-minimize-button" type="button" aria-label="Minimize window"></button>
          <button id="desktop-window-maximize-button" type="button" aria-label="Maximize window"></button>
          <button id="desktop-window-close-button" type="button" aria-label="Close window"></button>
        </div>
      </header>
    </div>
  `;
}

function createMockChrome(overrides: Record<string, unknown> = {}) {
  return {
    getPlatform: vi.fn(async () => 'unknown'),
    startDragging: vi.fn(async () => undefined),
    minimize: vi.fn(async () => undefined),
    toggleMaximize: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    isMaximized: vi.fn(async () => false),
    onMaximizedChange: vi.fn(async () => ({ dispose: vi.fn() })),
    ...overrides
  };
}

function createMockHost(overrides: Record<string, unknown> = {}) {
  return {
    kind: 'web',
    pathFileProvider: null,
    appFullscreen: {
      isSupported: vi.fn(() => false),
      isActive: vi.fn(() => false),
      setActive: vi.fn(async () => undefined),
      onChange: vi.fn(async () => ({ dispose: vi.fn() }))
    },
    openFiles: vi.fn(),
    openFolder: vi.fn(),
    saveBlob: vi.fn(async () => ({ status: 'saved' })),
    copyPngBlob: vi.fn(async () => undefined),
    setupDesktopEvents: vi.fn(async () => ({ dispose: vi.fn() })),
    setupDesktopCommands: vi.fn(async () => ({ dispose: vi.fn() })),
    installRecentFilesMenu: vi.fn(() => ({ dispose: vi.fn() })),
    refreshRecentFiles: vi.fn(async () => []),
    clearRecentFiles: vi.fn(async () => undefined),
    recordRecentFile: vi.fn(),
    recordPathLoadFailure: vi.fn(),
    ...overrides
  };
}

function mockViewerHost(host: Record<string, unknown>): void {
  vi.doMock('../src/platform', () => ({
    createViewerHost: () => host,
    presentDesktopError: (_error: unknown, fallbackMessage = 'Desktop error.') => ({
      message: fallbackMessage,
      detail: fallbackMessage
    })
  }));
}

describe('bootstrap app lifecycle', () => {
  it('applies macOS titlebar overlay chrome before creating the UI', async () => {
    installDesktopChromeFixture();
    const chrome = createMockChrome({
      getPlatform: vi.fn(async () => 'macos')
    });
    mockViewerHost(createMockHost({
      kind: 'tauri',
      desktopWindowChrome: chrome
    }));

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const appShell = document.getElementById('app') as HTMLElement;

    expect(appShell.classList.contains('is-desktop-native-menu')).toBe(true);
    expect(appShell.classList.contains('is-desktop-titlebar-overlay')).toBe(true);
    expect(appShell.dataset.desktopPlatform).toBe('macos');

    (document.querySelector('.app-menu-title') as HTMLElement).dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0
    }));
    expect(chrome.startDragging).toHaveBeenCalledTimes(1);
    expect(chrome.toggleMaximize).not.toHaveBeenCalled();

    app.dispose();
  });

  it('applies Windows custom chrome and routes titlebar controls', async () => {
    installDesktopChromeFixture();
    const maximizedCallbacks: Array<(maximized: boolean) => void> = [];
    const subscriptionDispose = vi.fn();
    const chrome = createMockChrome({
      getPlatform: vi.fn(async () => 'windows'),
      onMaximizedChange: vi.fn(async (callback: (maximized: boolean) => void) => {
        maximizedCallbacks.push(callback);
        return { dispose: subscriptionDispose };
      })
    });
    mockViewerHost(createMockHost({
      kind: 'tauri',
      desktopWindowChrome: chrome
    }));

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    await Promise.resolve();
    const appShell = document.getElementById('app') as HTMLElement;
    const minimizeButton = document.getElementById('desktop-window-minimize-button') as HTMLButtonElement;
    const maximizeButton = document.getElementById('desktop-window-maximize-button') as HTMLButtonElement;
    const closeButton = document.getElementById('desktop-window-close-button') as HTMLButtonElement;

    expect(appShell.classList.contains('is-desktop-custom-chrome')).toBe(true);
    expect(appShell.classList.contains('is-desktop-native-menu')).toBe(false);
    expect(appShell.dataset.desktopPlatform).toBe('windows');

    minimizeButton.click();
    maximizeButton.click();
    closeButton.click();
    (document.querySelector('.app-menu-title') as HTMLElement).dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      button: 0
    }));
    (document.querySelector('.app-menu-title') as HTMLElement).dispatchEvent(new MouseEvent('dblclick', {
      bubbles: true,
      button: 0
    }));

    expect(chrome.minimize).toHaveBeenCalledTimes(1);
    expect(chrome.toggleMaximize).toHaveBeenCalledTimes(2);
    expect(chrome.close).toHaveBeenCalledTimes(1);
    expect(chrome.startDragging).toHaveBeenCalledTimes(1);

    expect(maximizedCallbacks).toHaveLength(1);
    maximizedCallbacks[0]!(true);
    expect(appShell.classList.contains('is-desktop-window-maximized')).toBe(true);
    expect(maximizeButton.getAttribute('aria-label')).toBe('Restore window');

    app.dispose();
    expect(subscriptionDispose).toHaveBeenCalledTimes(1);
  });

  it('leaves web chrome classes unchanged', async () => {
    installDesktopChromeFixture();
    mockViewerHost(createMockHost({ kind: 'web' }));

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const appShell = document.getElementById('app') as HTMLElement;

    expect(appShell.classList.contains('is-desktop-native-menu')).toBe(false);
    expect(appShell.classList.contains('is-desktop-titlebar-overlay')).toBe(false);
    expect(appShell.classList.contains('is-desktop-custom-chrome')).toBe(false);

    app.dispose();
  });

  it('leaves VS Code chrome classes unchanged', async () => {
    installDesktopChromeFixture();
    mockViewerHost(createMockHost({ kind: 'vscode' }));

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const appShell = document.getElementById('app') as HTMLElement;

    expect(appShell.classList.contains('is-desktop-native-menu')).toBe(false);
    expect(appShell.classList.contains('is-desktop-titlebar-overlay')).toBe(false);
    expect(appShell.classList.contains('is-desktop-custom-chrome')).toBe(false);

    app.dispose();
  });

  it('omits inferred session names when opening the full viewer', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    const mutableCoreState = mocks.coreState as unknown as {
      activeSessionId: string | null;
      sessions: unknown[];
    };
    mutableCoreState.activeSessionId = 'session-1';
    mutableCoreState.sessions = [{
      id: 'session-1',
      filename: 'image.exr',
      displayName: 'image.exr',
      fileSizeBytes: 4,
      source: { kind: 'url', url: 'https://example.com/image.exr' },
      decoded: { width: 1, height: 1, layers: [] },
      state: mocks.coreState.sessionState
    }];
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();

    app.openFullViewer();

    const url = new URL(openSpy.mock.calls[0]?.[0] as string);
    expect(url.pathname).toBe('/app/');
    expect(url.searchParams.get('src')).toBe('https://example.com/image.exr');
    expect(url.searchParams.get('name')).toBeNull();

    app.dispose();
  });

  it('includes explicit session names when opening the full viewer', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    const mutableCoreState = mocks.coreState as unknown as {
      activeSessionId: string | null;
      sessions: unknown[];
    };
    mutableCoreState.activeSessionId = 'session-1';
    mutableCoreState.sessions = [{
      id: 'session-1',
      filename: 'image.exr',
      displayName: 'Hero Plate',
      displayNameIsCustom: true,
      fileSizeBytes: 4,
      source: { kind: 'url', url: 'https://example.com/image.exr' },
      decoded: { width: 1, height: 1, layers: [] },
      state: mocks.coreState.sessionState
    }];
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();

    app.openFullViewer();

    const url = new URL(openSpy.mock.calls[0]?.[0] as string);
    expect(url.pathname).toBe('/app/');
    expect(url.searchParams.get('src')).toBe('https://example.com/image.exr');
    expect(url.searchParams.get('name')).toBe('Hero Plate');

    app.dispose();
  });

  it('returns an app handle whose unload path disposes every owned subsystem', async () => {
    const resizeDisconnect = vi.fn();
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect = resizeDisconnect;
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    const addEventListenerSpy = vi.spyOn(window, 'addEventListener');
    const removeEventListenerSpy = vi.spyOn(window, 'removeEventListener');

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const beforeUnload = addEventListenerSpy.mock.calls.find(([type]) => type === 'beforeunload')?.[1] as
      | EventListener
      | undefined;

    expect(beforeUnload).toBeTypeOf('function');

    beforeUnload?.(new Event('beforeunload'));

    expect(mocks.unsubscribe).toHaveBeenCalledTimes(4);
    expect(mocks.interactionCoordinatorDispose).toHaveBeenCalledTimes(1);
    expect(mocks.interactionDestroy).toHaveBeenCalledTimes(1);
    expect(resizeDisconnect).toHaveBeenCalledTimes(1);
    expect(mocks.displayDispose).toHaveBeenCalledTimes(1);
    expect(mocks.sessionDispose).toHaveBeenCalledTimes(1);
    expect(mocks.thumbnailDispose).toHaveBeenCalledTimes(1);
    expect(mocks.renderCacheDispose).toHaveBeenCalledTimes(1);
    expect(mocks.loadQueueDispose).toHaveBeenCalledTimes(1);
    expect(mocks.rendererDispose).toHaveBeenCalledTimes(1);
    expect(mocks.uiDispose).toHaveBeenCalledTimes(1);
    expect(mocks.workerDispose).toHaveBeenCalledTimes(1);
    expect(mocks.disposeExportWorker).toHaveBeenCalledTimes(1);
    expect(removeEventListenerSpy).toHaveBeenCalledWith('beforeunload', beforeUnload);

    app.dispose();
    expect(mocks.uiDispose).toHaveBeenCalledTimes(1);
  });

  it('resizes for output-scale changes even when the viewer CSS bounds are unchanged', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    vi.stubGlobal('devicePixelRatio', 1);
    const addEventListenerSpy = vi.spyOn(window, 'addEventListener');
    const removeEventListenerSpy = vi.spyOn(window, 'removeEventListener');

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const resizeListener = addEventListenerSpy.mock.calls
      .filter(([type]) => type === 'resize')
      .at(-1)?.[1];

    expect(resizeListener).toBeTypeOf('function');
    expect(mocks.rendererResize).toHaveBeenCalledTimes(1);
    expect(mocks.rendererResize).toHaveBeenLastCalledWith(320, 180, 0, 0);

    vi.stubGlobal('devicePixelRatio', 2);
    window.dispatchEvent(new Event('resize'));

    expect(mocks.rendererResize).toHaveBeenCalledTimes(2);
    expect(mocks.rendererResize).toHaveBeenLastCalledWith(320, 180, 0, 0);

    app.dispose();

    expect(removeEventListenerSpy).toHaveBeenCalledWith('resize', resizeListener);
    mocks.rendererResize.mockClear();
    window.dispatchEvent(new Event('resize'));
    expect(mocks.rendererResize).not.toHaveBeenCalled();
  });

  it('uses the transformed inner client box for bordered viewer viewport geometry', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    Object.assign(mocks.viewerRect, {
      left: 10,
      top: 20,
      width: 204,
      height: 104
    });
    Object.assign(mocks.viewerLayoutBox, {
      offsetWidth: 102,
      offsetHeight: 52,
      clientLeft: 1,
      clientTop: 1,
      clientWidth: 100,
      clientHeight: 50
    });

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();

    expect(mocks.uiSetViewerViewportRect).toHaveBeenLastCalledWith({
      left: 12,
      top: 22,
      width: 200,
      height: 100
    });
    expect(mocks.rendererResize).toHaveBeenLastCalledWith(200, 100, 12, 22);

    app.dispose();
  });

  it('preserves image alignment when the viewer container shifts during resize', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const viewerContainer = mocks.getViewerContainer();
    expect(viewerContainer?.style.getPropertyValue('--viewer-checker-offset-x')).toBe('0px');
    expect(viewerContainer?.style.getPropertyValue('--viewer-checker-offset-y')).toBe('0px');
    mocks.interactionCoordinatorEnqueueViewPatch.mockClear();

    mocks.viewerRect.left = 40;
    mocks.viewerRect.width = 260;
    mocks.viewerRect.top = 10;
    mocks.viewerRect.height = 200;
    mocks.getResizeObserverCallback()?.([], {} as ResizeObserver);

    expect(mocks.interactionCoordinatorEnqueueViewPatch).toHaveBeenCalledWith({
      panX: 12.5,
      panY: 25
    });
    expect(viewerContainer?.style.getPropertyValue('--viewer-checker-offset-x')).toBe('-40px');
    expect(viewerContainer?.style.getPropertyValue('--viewer-checker-offset-y')).toBe('-10px');

    app.dispose();
  });

  it('refits an auto-fitted image when the viewer container changes size', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    const mutableCoreState = mocks.coreState as unknown as {
      activeSessionId: string | null;
      sessions: unknown[];
    };
    mutableCoreState.activeSessionId = 'session-1';
    mutableCoreState.sessions = [{
      id: 'session-1',
      filename: 'image.exr',
      displayName: 'image.exr',
      fileSizeBytes: 4,
      source: { kind: 'url', url: '/image.exr' },
      decoded: { width: 640, height: 360, layers: [] },
      state: mocks.coreState.sessionState
    }];
    mocks.interactionCoordinatorGetState.mockImplementation(() => ({
      view: {
        zoom: 0.5,
        panX: 320,
        panY: 180,
        panoramaYawDeg: 0,
        panoramaPitchDeg: 0,
        panoramaHfovDeg: 100
      },
      hoveredPixel: null,
      draftRoi: null
    }));

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    mocks.interactionCoordinatorEnqueueViewPatch.mockClear();

    mocks.viewerRect.height = 146;
    mocks.getResizeObserverCallback()?.([], {} as ResizeObserver);

    expect(mocks.interactionCoordinatorEnqueueViewPatch).toHaveBeenCalledWith({
      zoom: 146 / 360,
      panX: 320,
      panY: 180
    });

    app.dispose();
  });

  it('refits an auto-fitted image against ruler insets during resize', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    const mutableCoreState = mocks.coreState as unknown as {
      activeSessionId: string | null;
      rulersVisible: boolean;
      sessions: unknown[];
    };
    mutableCoreState.activeSessionId = 'session-1';
    mutableCoreState.rulersVisible = true;
    mutableCoreState.sessions = [{
      id: 'session-1',
      filename: 'image.exr',
      displayName: 'image.exr',
      fileSizeBytes: 4,
      source: { kind: 'url', url: '/image.exr' },
      decoded: { width: 640, height: 360, layers: [] },
      state: mocks.coreState.sessionState
    }];
    const previousZoom = (mocks.viewerRect.height - 24) / 360;
    mocks.interactionCoordinatorGetState.mockImplementation(() => ({
      view: {
        zoom: previousZoom,
        panX: 320 - 12 / previousZoom,
        panY: 180 - 12 / previousZoom,
        panoramaYawDeg: 0,
        panoramaPitchDeg: 0,
        panoramaHfovDeg: 100
      },
      hoveredPixel: null,
      draftRoi: null
    }));

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    mocks.interactionCoordinatorEnqueueViewPatch.mockClear();

    mocks.viewerRect.height = 146;
    mocks.getResizeObserverCallback()?.([], {} as ResizeObserver);

    const patch = mocks.interactionCoordinatorEnqueueViewPatch.mock.calls.at(-1)?.[0] as
      | { zoom: number; panX: number; panY: number }
      | undefined;
    if (!patch) {
      throw new Error('Expected resize to enqueue a view patch.');
    }
    const expectedZoom = (146 - 24) / 360;
    expect(patch.zoom).toBeCloseTo(expectedZoom);
    expect(patch.panX).toBeCloseTo(320 - 12 / expectedZoom);
    expect(patch.panY).toBeCloseTo(180 - 12 / expectedZoom);

    app.dispose();
  });

  it('preserves manual image alignment instead of refitting during resize', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    const mutableCoreState = mocks.coreState as unknown as {
      activeSessionId: string | null;
      sessions: unknown[];
    };
    mutableCoreState.activeSessionId = 'session-1';
    mutableCoreState.sessions = [{
      id: 'session-1',
      filename: 'image.exr',
      displayName: 'image.exr',
      fileSizeBytes: 4,
      source: { kind: 'url', url: '/image.exr' },
      decoded: { width: 640, height: 360, layers: [] },
      state: mocks.coreState.sessionState
    }];
    mocks.interactionCoordinatorGetState.mockImplementation(() => ({
      view: {
        zoom: 1,
        panX: 123,
        panY: 77,
        panoramaYawDeg: 0,
        panoramaPitchDeg: 0,
        panoramaHfovDeg: 100
      },
      hoveredPixel: null,
      draftRoi: null
    }));

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    mocks.interactionCoordinatorEnqueueViewPatch.mockClear();

    mocks.viewerRect.height = 146;
    mocks.getResizeObserverCallback()?.([], {} as ResizeObserver);

    expect(mocks.interactionCoordinatorEnqueueViewPatch).toHaveBeenCalledWith({
      panX: 123,
      panY: 60
    });

    app.dispose();
  });

  it('routes viewer keyboard navigation callbacks to the live interaction instance', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as {
      onViewerKeyboardNavigationInputChange: (input: {
        up: boolean;
        left: boolean;
        down: boolean;
        right: boolean;
      }) => void;
    };

    callbacks.onViewerKeyboardNavigationInputChange({
      up: false,
      left: false,
      down: false,
      right: true
    });

    expect(mocks.interactionSetViewerKeyboardNavigationInput).toHaveBeenCalledWith({
      up: false,
      left: false,
      down: false,
      right: true
    });

    app.dispose();
  });

  it('routes viewer keyboard zoom input callbacks to the live interaction instance', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as {
      onViewerKeyboardZoomInputChange: (input: { zoomIn: boolean; zoomOut: boolean }) => void;
    };

    callbacks.onViewerKeyboardZoomInputChange({ zoomIn: true, zoomOut: false });

    expect(mocks.interactionSetViewerKeyboardZoomInput).toHaveBeenCalledWith({
      zoomIn: true,
      zoomOut: false
    });

    app.dispose();
  });

  it('routes manual viewer state edits through app state dispatch', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as {
      onViewerViewStateChange: (patch: { zoom: number }) => void;
    };

    callbacks.onViewerViewStateChange({ zoom: 3 });

    expect(mocks.coreDispatch).toHaveBeenCalledWith({
      type: 'viewerStateEdited',
      patch: { zoom: 3 }
    });

    app.dispose();
  });

  it('routes embed panorama animation config to viewer interaction', async () => {
    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp({
      mode: 'embed',
      embedPanoramaAnimation: {
        autoRotate: true,
        rotationSpeedDegPerSecond: 12
      }
    });

    expect(mocks.interactionSetPanoramaAutoRotateConfig).toHaveBeenCalledWith({
      autoRotate: true,
      rotationSpeedDegPerSecond: 12
    });

    app.setEmbedPanoramaAnimationConfig({
      autoRotate: true,
      rotationSpeedDegPerSecond: 100
    });

    expect(mocks.interactionSetPanoramaAutoRotateConfig).toHaveBeenLastCalledWith({
      autoRotate: true,
      rotationSpeedDegPerSecond: 60
    });

    app.dispose();
  });

  it('clears incoming locked probe pixels when embed bottom panel is not probe', async () => {
    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp({
      mode: 'embed',
      embedBottomPanel: 'none'
    });
    mocks.coreDispatch.mockClear();

    app.applyState({
      lockedPixel: { ix: 1, iy: 0 }
    });

    expect(mocks.coreDispatch).toHaveBeenCalledWith({
      type: 'lockedPixelSet',
      pixel: null
    });
    expect(mocks.coreDispatch).not.toHaveBeenCalledWith({
      type: 'lockedPixelSet',
      pixel: { ix: 1, iy: 0 }
    });

    app.dispose();
  });

  it('routes embed 3D animation config to viewer interaction', async () => {
    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp({
      mode: 'embed',
      embedThreeDAnimation: {
        autoOrbit: true,
        orbitSpeedDegPerSecond: 9,
        orbitYawAmplitudeDeg: 14,
        orbitPitchAmplitudeDeg: 3
      }
    });

    expect(mocks.interactionSetThreeDAutoOrbitConfig).toHaveBeenCalledWith({
      autoOrbit: true,
      orbitSpeedDegPerSecond: 9,
      orbitYawAmplitudeDeg: 14,
      orbitPitchAmplitudeDeg: 3
    });

    app.setEmbedThreeDAnimationConfig({
      autoOrbit: true,
      orbitSpeedDegPerSecond: 100,
      orbitYawAmplitudeDeg: 100,
      orbitPitchAmplitudeDeg: 100
    });

    expect(mocks.interactionSetThreeDAutoOrbitConfig).toHaveBeenLastCalledWith({
      autoOrbit: true,
      orbitSpeedDegPerSecond: 30,
      orbitYawAmplitudeDeg: 30,
      orbitPitchAmplitudeDeg: 8
    });

    app.dispose();
  });

  it('routes display reset callbacks through the display controller', async () => {
    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as {
      onResetView: () => void;
    };

    callbacks.onResetView();

    expect(mocks.displayResetActiveSessionDisplayState).toHaveBeenCalledTimes(1);

    app.dispose();
  });

  it('routes viewer state reset callbacks through the session controller', async () => {
    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as {
      onViewerStateReset: () => void;
    };

    callbacks.onViewerStateReset();

    expect(mocks.sessionResetActiveSessionViewState).toHaveBeenCalledTimes(1);

    app.dispose();
  });

  it('exports registered colormaps as PNG gradients and triggers a download', async () => {
    vi.useFakeTimers();

    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    const createObjectURL = vi.fn<(_: Blob) => string>(() => 'blob:colormap');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', {
      createObjectURL,
      revokeObjectURL
    });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const appendSpy = vi.spyOn(document.body, 'append');

    const registry = {
      defaultId: '0',
      assets: [{ label: 'Viridis', file: 'colormaps/viridis.npy', diverging: false }],
      options: [{ id: '0', label: 'Viridis' }]
    };
    const lut = {
      id: '0',
      label: 'Viridis',
      entryCount: 2,
      rgba8: new Uint8Array([
        0, 0, 0, 255,
        255, 255, 255, 255
      ])
    };
    const pixels = {
      width: 8,
      height: 2,
      data: new Uint8ClampedArray(8 * 2 * 4)
    };
    const bytes = new Uint8Array([0, 0x89, 0x50, 1]).subarray(1, 3);
    mocks.coreState.colormapRegistry = registry;
    mocks.loadColormapLut.mockResolvedValue(lut);
    mocks.buildColormapExportPixels.mockReturnValue(pixels);
    mocks.encodePngOffMainThread.mockResolvedValue(bytes);

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as {
      onExportColormap: (request: {
        colormapId: string;
        width: number;
        height: number;
        orientation: 'horizontal' | 'vertical';
        filename: string;
        format: 'png';
        pngCompressionLevel?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
      }) => Promise<void>;
    };

    await expect(callbacks.onExportColormap({
      colormapId: '0',
      width: 8,
      height: 2,
      orientation: 'horizontal',
      filename: 'viridis.png',
      format: 'png',
      pngCompressionLevel: 4
    })).resolves.toEqual({ status: 'saved' });

    expect(mocks.loadColormapLut).toHaveBeenCalledWith(registry, '0', undefined);
    expect(mocks.buildColormapExportPixels).toHaveBeenCalledWith({
      lut,
      width: 8,
      height: 2,
      orientation: 'horizontal'
    });
    expect(mocks.encodePngOffMainThread).toHaveBeenCalledWith(pixels, {
      compressionLevel: 4
    });
    const blob = createObjectURL.mock.calls[0][0];
    expect(blob.type).toBe('image/png');
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);
    expect(anchorClick).toHaveBeenCalledTimes(1);
    const anchor = appendSpy.mock.calls[0]?.[0] as HTMLAnchorElement | undefined;
    expect(anchor?.download).toBe('viridis.png');
    expect(anchor?.href).toBe('blob:colormap');

    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:colormap');

    app.dispose();
  });

  it('resolves colormap preview pixels without creating a blob or triggering a download', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const registry = {
      defaultId: '0',
      assets: [{ label: 'Viridis', file: 'colormaps/viridis.npy', diverging: false }],
      options: [{ id: '0', label: 'Viridis' }]
    };
    const lut = {
      id: '0',
      label: 'Viridis',
      entryCount: 2,
      rgba8: new Uint8Array([
        0, 0, 0, 255,
        255, 255, 255, 255
      ])
    };
    const pixels = {
      width: 256,
      height: 16,
      data: new Uint8ClampedArray(256 * 16 * 4)
    };
    mocks.coreState.colormapRegistry = registry;
    mocks.loadColormapLut.mockResolvedValue(lut);
    mocks.buildColormapExportPixels.mockReturnValue(pixels);

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as {
      onResolveExportColormapPreview: (request: {
        colormapId: string;
        width: number;
        height: number;
        orientation: 'horizontal' | 'vertical';
      }, signal: AbortSignal) => Promise<typeof pixels>;
    };
    const abortController = new AbortController();

    await expect(callbacks.onResolveExportColormapPreview({
      colormapId: '0',
      width: 1024,
      height: 64,
      orientation: 'horizontal'
    }, abortController.signal)).resolves.toEqual(pixels);

    expect(mocks.loadColormapLut).toHaveBeenCalledWith(registry, '0', abortController.signal);
    expect(mocks.buildColormapExportPixels).toHaveBeenCalledWith({
      lut,
      width: 256,
      height: 16,
      orientation: 'horizontal'
    });
    expect(mocks.encodePngOffMainThread).not.toHaveBeenCalled();
    expect(anchorClick).not.toHaveBeenCalled();

    app.dispose();
  });

  it('resolves full-image preview pixels as a bounded CPU thumbnail without GPU preparation', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const { createPlanarChannelStorage } = await import('../src/channel-storage');
    const pixelCount = 1024 * 512;
    const layer = {
      name: null,
      channelNames: ['R', 'G', 'B'],
      channelStorage: createPlanarChannelStorage({
        R: new Float32Array(pixelCount).fill(1),
        G: new Float32Array(pixelCount).fill(0.5),
        B: new Float32Array(pixelCount).fill(0.25)
      }, ['R', 'G', 'B']),
      analysis: {
        displayLuminanceRangeBySelectionKey: {},
        finiteRangeByChannel: {}
      }
    };
    const session = {
      id: 'session-1',
      filename: 'image.exr',
      displayName: 'image.exr',
      fileSizeBytes: 3,
      source: {
        kind: 'url',
        url: '/image.exr'
      },
      decoded: {
        width: 1024,
        height: 512,
        layers: [layer]
      },
      state: mocks.coreState.sessionState
    };
    const mutableCoreState = mocks.coreState as unknown as {
      activeSessionId: string | null;
      sessions: unknown[];
    };
    mutableCoreState.activeSessionId = 'session-1';
    mutableCoreState.sessions = [session];

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as {
      onResolveExportImagePreview: (
        request: unknown,
        signal: AbortSignal
      ) => Promise<{ width: number; height: number; data: Uint8ClampedArray }>;
    };
    const abortController = new AbortController();

    const pixels = await callbacks.onResolveExportImagePreview({ mode: 'image' }, abortController.signal);

    expect(pixels.width).toBe(256);
    expect(pixels.height).toBe(128);
    expect(pixels.data).toHaveLength(256 * 128 * 4);
    expect(mocks.renderCachePrepareActiveSession).not.toHaveBeenCalled();
    expect(mocks.rendererReadExportPixels).not.toHaveBeenCalled();
    expect(mocks.encodePngOffMainThread).not.toHaveBeenCalled();
    expect(anchorClick).not.toHaveBeenCalled();

    app.dispose();
  });

  it('keeps screenshot image previews on the renderer with bounded output', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const session = {
      id: 'session-1',
      filename: 'image.exr',
      displayName: 'image.exr',
      fileSizeBytes: 3,
      source: { kind: 'url', url: '/image.exr' },
      decoded: {
        width: 1024,
        height: 512,
        layers: []
      },
      state: mocks.coreState.sessionState
    };
    const pixels = {
      width: 256,
      height: 128,
      data: new Uint8ClampedArray(256 * 128 * 4)
    };
    const mutableCoreState = mocks.coreState as unknown as {
      activeSessionId: string | null;
      sessions: unknown[];
    };
    mutableCoreState.activeSessionId = 'session-1';
    mutableCoreState.sessions = [session];
    mocks.rendererReadExportPixels.mockReturnValue(pixels);

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as {
      onResolveExportImagePreview: (request: unknown, signal: AbortSignal) => Promise<typeof pixels>;
    };
    const abortController = new AbortController();

    await expect(callbacks.onResolveExportImagePreview({
      mode: 'screenshot',
      coordinateSpace: 'image',
      imageRect: { x: 0, y: 0, width: 512, height: 256 },
      outputWidth: 1024,
      outputHeight: 512
    }, abortController.signal)).resolves.toBe(pixels);

    expect(mocks.renderCachePrepareActiveSession).toHaveBeenCalledWith(
      session,
      expect.objectContaining({
        ...mocks.coreState.sessionState,
        maskInvalidStokesVectors: false
      })
    );
    expect(mocks.rendererReadExportPixels).toHaveBeenCalledWith(expect.objectContaining({
      sourceWidth: 1024,
      sourceHeight: 512,
      outputWidth: 256,
      outputHeight: 128
    }));
    expect(mocks.encodePngOffMainThread).not.toHaveBeenCalled();
    expect(anchorClick).not.toHaveBeenCalled();

    app.dispose();
  });

  it('emits coarse progress updates while exporting a single image', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    const createObjectURL = vi.fn<(_: Blob) => string>().mockReturnValueOnce('blob:image');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', {
      createObjectURL,
      revokeObjectURL
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const session = {
      id: 'session-1',
      filename: 'image.exr',
      displayName: 'image.exr',
      fileSizeBytes: 3,
      source: { kind: 'url', url: '/image.exr' },
      decoded: {
        width: 2,
        height: 1,
        layers: []
      },
      state: mocks.coreState.sessionState
    };
    const mutableCoreState = mocks.coreState as unknown as {
      activeSessionId: string | null;
      sessions: unknown[];
    };
    mutableCoreState.activeSessionId = 'session-1';
    mutableCoreState.sessions = [session];
    mocks.encodePngOffMainThread.mockResolvedValue(new Uint8Array([0x89, 0x50]));

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as {
      onExportImage: (request: {
        filename: string;
        format: 'png';
      }, onProgress?: (update: {
        completed: number;
        total: number;
        stage: 'preparing' | 'rendering' | 'encoding' | 'packaging';
        currentFilename?: string;
        indeterminate?: boolean;
      }) => void) => Promise<void>;
    };
    const progressUpdates: Array<{
      completed: number;
      total: number;
      stage: 'preparing' | 'rendering' | 'encoding' | 'packaging';
      currentFilename?: string;
      indeterminate?: boolean;
    }> = [];

    await expect(callbacks.onExportImage({
      filename: 'image.png',
      format: 'png'
    }, (update) => {
      progressUpdates.push({ ...update });
    })).resolves.toEqual({ status: 'saved' });

    expect(progressUpdates).toEqual([
      { completed: 0, total: 1, stage: 'preparing', currentFilename: 'image.png', indeterminate: true },
      { completed: 0, total: 1, stage: 'rendering', currentFilename: 'image.png', indeterminate: true },
      { completed: 0, total: 1, stage: 'encoding', currentFilename: 'image.png', indeterminate: true },
      { completed: 1, total: 1, stage: 'packaging', currentFilename: 'image.png', indeterminate: true }
    ]);
    expect(createObjectURL).toHaveBeenCalledTimes(1);

    app.dispose();
  });

  it.each(['switch', 'reload'])('cancels first copy on an image %s while export tools load', async (change) => {
    vi.stubGlobal('ResizeObserver', class {
      observe(): void {}
      disconnect(): void {}
    });
    const host = createMockHost();
    mockViewerHost(host);
    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as { onCopyImageToClipboard: (scale: 1) => Promise<void> };
    const first = { id: 'first', decoded: { width: 1, height: 1, layers: [] } };
    Object.assign(mocks.coreState, { activeSessionId: first.id, sessions: [first] });
    const copy = callbacks.onCopyImageToClipboard(1);
    const next = change === 'switch'
      ? { ...first, id: 'second' }
      : { ...first, decoded: { ...first.decoded } };
    Object.assign(mocks.coreState, { activeSessionId: next.id, sessions: [next] });

    await expect(copy).rejects.toMatchObject({ name: 'AbortError' });
    expect(mocks.rendererReadExportPixels).not.toHaveBeenCalled();
    expect(host.copyPngBlob).not.toHaveBeenCalled();
    app.dispose();
  });

  it('reports a failed export module download when copying from the context menu', async () => {
    vi.stubGlobal('ResizeObserver', class {
      observe(): void {}
      disconnect(): void {}
    });
    vi.doMock('../src/app/bootstrap/export-actions', () => {
      throw new Error('Chunk missing');
    });
    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as { onCopyImageToClipboard: (scale: 1) => Promise<void> };
    await expect(callbacks.onCopyImageToClipboard(1)).rejects.toThrow();
    expect(mocks.coreDispatch).toHaveBeenCalledWith({
      type: 'errorSet',
      message: 'Could not load export tools. Reload the page to try again.'
    });
    app.dispose();
  });

  it('copies the current image render to the clipboard at source, reduced, and enlarged resolutions', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    const pngBytes = new Uint8Array([0x89, 0x50]);
    const clipboardWrite = vi.fn(async (items: ClipboardItem[]) => {
      expect(items).toHaveLength(1);
      const item = items[0] as unknown as {
        items: Record<string, Blob | PromiseLike<Blob>>;
      };
      expect(Object.keys(item.items)).toEqual(['image/png']);
      const blob = await item.items['image/png'];
      expect(blob.type).toBe('image/png');
      expect(new Uint8Array(await blob.arrayBuffer())).toEqual(pngBytes);
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { write: clipboardWrite }
    });
    class ClipboardItemMock {
      static readonly supports = vi.fn((type: string) => type === 'image/png');
      readonly items: Record<string, Blob | PromiseLike<Blob>>;

      constructor(items: Record<string, Blob | PromiseLike<Blob>>) {
        this.items = items;
      }
    }
    vi.stubGlobal('ClipboardItem', ClipboardItemMock);

    const session = {
      id: 'session-1',
      filename: 'image.exr',
      displayName: 'image.exr',
      fileSizeBytes: 3,
      source: { kind: 'url', url: '/image.exr' },
      decoded: {
        width: 1024,
        height: 512,
        layers: []
      },
      state: mocks.coreState.sessionState
    };
    const pixels = {
      width: 1024,
      height: 512,
      data: new Uint8ClampedArray(1024 * 512 * 4)
    };
    const mutableCoreState = mocks.coreState as unknown as {
      activeSessionId: string | null;
      sessions: unknown[];
    };
    mutableCoreState.activeSessionId = 'session-1';
    mutableCoreState.sessions = [session];
    mocks.rendererReadExportPixels.mockReturnValue(pixels);
    mocks.encodePngOffMainThread.mockResolvedValue(pngBytes);

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as {
      onCopyImageToClipboard: (scale?: 0.25 | 0.5 | 1 | 2 | 4) => Promise<void>;
    };

    await expect(callbacks.onCopyImageToClipboard()).resolves.toBeUndefined();

    expect(ClipboardItemMock.supports).toHaveBeenCalledWith('image/png');
    expect(mocks.renderCachePrepareActiveSession).toHaveBeenCalledWith(
      session,
      expect.objectContaining({
        ...mocks.coreState.sessionState,
        maskInvalidStokesVectors: false
      })
    );
    expect(mocks.rendererReadExportPixels).toHaveBeenCalledWith(expect.objectContaining({
      sourceWidth: 1024,
      sourceHeight: 512
    }));
    const exportRequest = (mocks.rendererReadExportPixels.mock.calls as unknown as Array<[
      Record<string, unknown>
    ]>)[0]![0];
    expect(exportRequest).not.toHaveProperty('outputWidth');
    expect(exportRequest).not.toHaveProperty('outputHeight');
    expect(mocks.encodePngOffMainThread).toHaveBeenCalledWith(pixels);
    expect(clipboardWrite).toHaveBeenCalledTimes(1);

    const reducedPixels = {
      width: 512,
      height: 256,
      data: new Uint8ClampedArray(512 * 256 * 4)
    };
    mocks.rendererReadExportPixels.mockReturnValue(reducedPixels);

    await expect(callbacks.onCopyImageToClipboard(0.5)).resolves.toBeUndefined();

    expect(mocks.rendererReadExportPixels).toHaveBeenLastCalledWith(expect.objectContaining({
      sourceWidth: 1024,
      sourceHeight: 512,
      outputWidth: 512,
      outputHeight: 256
    }));
    expect(mocks.encodePngOffMainThread).toHaveBeenLastCalledWith(reducedPixels);

    const enlargedPixels = {
      width: 2048,
      height: 1024,
      data: new Uint8ClampedArray(2048 * 1024 * 4)
    };
    mocks.rendererReadExportPixels.mockReturnValue(enlargedPixels);

    await expect(callbacks.onCopyImageToClipboard(2)).resolves.toBeUndefined();

    expect(mocks.rendererReadExportPixels).toHaveBeenLastCalledWith(expect.objectContaining({
      sourceWidth: 1024,
      sourceHeight: 512,
      outputWidth: 2048,
      outputHeight: 1024
    }));
    expect(mocks.encodePngOffMainThread).toHaveBeenLastCalledWith(enlargedPixels);
    expect(clipboardWrite).toHaveBeenCalledTimes(3);

    app.dispose();
  });

  it('surfaces unsupported clipboard image writes as a global error', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    const clipboardWrite = vi.fn();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { write: clipboardWrite }
    });
    class ClipboardItemMock {
      static readonly supports = vi.fn(() => false);
    }
    vi.stubGlobal('ClipboardItem', ClipboardItemMock);

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as {
      onCopyImageToClipboard: () => Promise<void>;
    };

    await expect(callbacks.onCopyImageToClipboard()).rejects.toThrow(
      'Copying PNG images to the clipboard is not supported by this browser.'
    );

    expect(clipboardWrite).not.toHaveBeenCalled();
    expect(mocks.rendererReadExportPixels).not.toHaveBeenCalled();
    expect(mocks.encodePngOffMainThread).not.toHaveBeenCalled();
    expect(mocks.coreDispatch).toHaveBeenCalledWith({
      type: 'errorSet',
      message: 'Copying PNG images to the clipboard is not supported by this browser.'
    });

    app.dispose();
  });

  it('surfaces clipboard write rejections as a global error', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    const pngBytes = new Uint8Array([0x89, 0x50]);
    const clipboardWrite = vi.fn(async (items: ClipboardItem[]) => {
      const item = items[0] as unknown as {
        items: Record<string, Blob | PromiseLike<Blob>>;
      };
      await item.items['image/png'];
      throw new Error('Clipboard denied.');
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { write: clipboardWrite }
    });
    class ClipboardItemMock {
      static readonly supports = vi.fn((type: string) => type === 'image/png');
      readonly items: Record<string, Blob | PromiseLike<Blob>>;

      constructor(items: Record<string, Blob | PromiseLike<Blob>>) {
        this.items = items;
      }
    }
    vi.stubGlobal('ClipboardItem', ClipboardItemMock);

    const session = {
      id: 'session-1',
      filename: 'image.exr',
      displayName: 'image.exr',
      fileSizeBytes: 3,
      source: { kind: 'url', url: '/image.exr' },
      decoded: {
        width: 2,
        height: 1,
        layers: []
      },
      state: mocks.coreState.sessionState
    };
    const mutableCoreState = mocks.coreState as unknown as {
      activeSessionId: string | null;
      sessions: unknown[];
    };
    mutableCoreState.activeSessionId = 'session-1';
    mutableCoreState.sessions = [session];
    mocks.encodePngOffMainThread.mockResolvedValue(pngBytes);

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as {
      onCopyImageToClipboard: () => Promise<void>;
    };

    await expect(callbacks.onCopyImageToClipboard()).rejects.toThrow('Clipboard denied.');

    expect(mocks.encodePngOffMainThread).toHaveBeenCalledTimes(1);
    expect(clipboardWrite).toHaveBeenCalledTimes(1);
    expect(mocks.coreDispatch).toHaveBeenCalledWith({
      type: 'errorSet',
      message: 'Clipboard denied.'
    });

    app.dispose();
  });

  it('exports screenshot reproduction metadata in a ZIP bundle when requested', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    const createObjectURL = vi.fn<(_: Blob) => string>().mockReturnValueOnce('blob:screenshot-zip');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', {
      createObjectURL,
      revokeObjectURL
    });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const appendSpy = vi.spyOn(document.body, 'append');

    const rgbSelection = {
      kind: 'channelRgb',
      r: 'R',
      g: 'G',
      b: 'B',
      alpha: null
    };
    const session = {
      id: 'session-1',
      filename: 'image.exr',
      displayName: 'Hero Plate.exr',
      fileSizeBytes: 12,
      source: {
        kind: 'url',
        url: '/shots/image.exr?signature=temporary'
      },
      decoded: {
        width: 192,
        height: 48,
        layers: [{
          name: 'beauty',
          channelNames: ['R', 'G', 'B'],
          channelStorage: {},
          analysis: {
            displayLuminanceRangeBySelectionKey: {},
            finiteRangeByChannel: {}
          }
        }]
      },
      state: mocks.coreState.sessionState
    };
    const mutableCoreState = mocks.coreState as unknown as {
      activeSessionId: string | null;
      sessions: unknown[];
      sessionState: Record<string, unknown>;
      interactionState: { view: Record<string, unknown> };
    };
    mutableCoreState.activeSessionId = 'session-1';
    mutableCoreState.sessions = [session];
    Object.assign(mutableCoreState.sessionState, {
      activeLayer: 0,
      displaySelection: rgbSelection,
      exposureEv: 1.5,
      viewerMode: 'panorama',
      visualizationMode: 'rgb'
    });
    Object.assign(mutableCoreState.interactionState.view, {
      zoom: 3,
      panX: 12,
      panY: 6,
      panoramaYawDeg: 21,
      panoramaPitchDeg: -3,
      panoramaHfovDeg: 80
    });
    mocks.encodePngOffMainThread.mockResolvedValue(new Uint8Array([0x89, 0x50]));

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as {
      onExportImage: (request: {
        filename: string;
        format: 'png';
        mode: 'screenshot';
        coordinateSpace: 'viewport';
        rect: { x: number; y: number; width: number; height: number };
        sourceViewport: { width: number; height: number };
        outputWidth: number;
        outputHeight: number;
        pngCompressionLevel?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
        includeReproductionMetadata?: boolean;
      }) => Promise<void>;
    };

    await expect(callbacks.onExportImage({
      filename: 'image-screenshot.png',
      format: 'png',
      mode: 'screenshot',
      coordinateSpace: 'viewport',
      rect: { x: 8, y: 4, width: 120, height: 60 },
      sourceViewport: { width: 240, height: 120 },
      outputWidth: 240,
      outputHeight: 120,
      pngCompressionLevel: 6,
      includeReproductionMetadata: true
    })).resolves.toEqual({ status: 'saved' });

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);
    expect((appendSpy.mock.calls[0]?.[0] as HTMLAnchorElement | undefined)?.download).toBe('image-screenshot.zip');

    const zipBlob = createObjectURL.mock.calls[0]?.[0] as Blob;
    expect(zipBlob.type).toBe('application/zip');
    const zipEntries = unzipSync(new Uint8Array(await zipBlob.arrayBuffer()));
    expect(Object.keys(zipEntries).sort()).toEqual([
      'image-screenshot.json',
      'image-screenshot.png'
    ]);
    expect(Array.from(zipEntries['image-screenshot.png'] ?? [])).toEqual([0x89, 0x50]);

    const metadata = JSON.parse(new TextDecoder().decode(zipEntries['image-screenshot.json'])) as {
      schemaVersion: number;
      export: { pngFilename: string; jsonFilename: string; pngCompressionLevel: number };
      screenshot: {
        crop: {
          coordinateSpace: 'viewport';
          rect: { x: number; y: number; width: number; height: number };
          sourceViewport: { width: number; height: number };
        };
        outputWidth: number;
        outputHeight: number;
        outputScale: { x: number; y: number };
      };
      viewer: {
        viewerMode: string;
        environmentSphereMaterial: {
          diffuseReflectance: { r: number; g: number; b: number };
          alpha: number;
          intIor: number;
          extIor: number;
          distribution: string;
          nonlinear: boolean;
        };
        panX: number;
        panY: number;
        panoramaHfovDeg: number;
        depthTargetX: number;
        depthTargetY: number;
        depthTargetZ: number;
      };
      sourceImage: { filename: string; displayName: string; source: { detail: string | null }; width: number; height: number };
      display: { activeLayer: number; layerName: string; displaySelection: typeof rgbSelection; exposureEv: number };
    };

    expect(metadata.schemaVersion).toBe(4);
    expect(JSON.stringify(metadata)).not.toContain('signature=temporary');
    expect(metadata.export).toMatchObject({
      pngFilename: 'image-screenshot.png',
      jsonFilename: 'image-screenshot.json',
      pngCompressionLevel: 6
    });
    expect(metadata.screenshot).toMatchObject({
      crop: {
        coordinateSpace: 'viewport',
        rect: { x: 8, y: 4, width: 120, height: 60 },
        sourceViewport: { width: 240, height: 120 }
      },
      outputWidth: 240,
      outputHeight: 120,
      outputScale: { x: 2, y: 2 }
    });
    expect(metadata.viewer).toMatchObject({
      viewerMode: 'panorama',
      environmentSphereMaterial: {
        diffuseReflectance: { r: 0.5, g: 0.5, b: 0.5 },
        alpha: 0.01,
        intIor: 1.49,
        extIor: 1.000277,
        distribution: 'beckmann',
        nonlinear: false
      },
      panX: 12,
      panY: 6,
      panoramaHfovDeg: 80,
      depthTargetX: 0,
      depthTargetY: 0,
      depthTargetZ: 0
    });
    expect(metadata.sourceImage).toMatchObject({
      filename: 'image.exr',
      displayName: 'Hero Plate.exr',
      source: { kind: 'url', detail: null },
      width: 192,
      height: 48
    });
    expect(metadata.display).toMatchObject({
      activeLayer: 0,
      layerName: 'beauty',
      displaySelection: rgbSelection,
      exposureEv: 1.5
    });

    app.dispose();
  });

  it('aborts screenshot image previews when the active source closes during GPU preparation', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const session = {
      id: 'session-1',
      filename: 'image.exr',
      displayName: 'image.exr',
      fileSizeBytes: 3,
      source: {
        kind: 'url',
        url: '/image.exr'
      },
      decoded: {
        width: 1024,
        height: 512,
        layers: []
      },
      state: mocks.coreState.sessionState
    };
    const mutableCoreState = mocks.coreState as unknown as {
      activeSessionId: string | null;
      sessions: unknown[];
    };
    mutableCoreState.activeSessionId = 'session-1';
    mutableCoreState.sessions = [session];
    mocks.renderCachePrepareActiveSession.mockImplementationOnce(() => {
      mutableCoreState.activeSessionId = null;
      mutableCoreState.sessions = [];
      return {
        textureRevisionKey: '',
        textureDirty: false
      };
    });

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as {
      onResolveExportImagePreview: (request: unknown, signal: AbortSignal) => Promise<unknown>;
    };

    await expect(callbacks.onResolveExportImagePreview(
      {
        mode: 'screenshot',
        coordinateSpace: 'image',
        imageRect: { x: 0, y: 0, width: 128, height: 64 },
        outputWidth: 128,
        outputHeight: 64
      },
      new AbortController().signal
    )).rejects.toMatchObject({ name: 'AbortError' });

    expect(mocks.rendererReadExportPixels).not.toHaveBeenCalled();
    expect(mocks.encodePngOffMainThread).not.toHaveBeenCalled();
    expect(anchorClick).not.toHaveBeenCalled();
    expect(mocks.coreDispatch.mock.calls.filter(([intent]) => {
      return (intent as { type?: string }).type === 'errorSet';
    })).toHaveLength(0);

    app.dispose();
  });

  it('resolves batch export preview pixels as a bounded full-image thumbnail', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const rgbSelection = {
      kind: 'channelRgb',
      r: 'R',
      g: 'G',
      b: 'B',
      alpha: null
    };
    const { createPlanarChannelStorage } = await import('../src/channel-storage');
    const pixelCount = 192 * 48;
    const layer = {
      name: null,
      channelNames: ['R', 'G', 'B'],
      channelStorage: createPlanarChannelStorage({
        R: new Float32Array(pixelCount).fill(1),
        G: new Float32Array(pixelCount).fill(0.5),
        B: new Float32Array(pixelCount).fill(0.25)
      }, ['R', 'G', 'B']),
      analysis: {
        displayLuminanceRangeBySelectionKey: {},
        finiteRangeByChannel: {}
      }
    };
    const session = {
      id: 'session-1',
      filename: 'beauty.exr',
      displayName: 'beauty.exr',
      fileSizeBytes: 3,
      source: { kind: 'url', url: '/beauty.exr' },
      decoded: {
        width: 192,
        height: 48,
        layers: [layer]
      },
      state: mocks.coreState.sessionState
    };
    const mutableCoreState = mocks.coreState as unknown as {
      activeSessionId: string | null;
      sessions: unknown[];
      sessionState: { displaySelection: unknown };
    };
    mutableCoreState.activeSessionId = 'session-1';
    mutableCoreState.sessions = [session];
    mutableCoreState.sessionState.displaySelection = rgbSelection;

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as {
      onResolveExportImageBatchPreview: (request: {
        sessionId: string;
        activeLayer: number;
        displaySelection: typeof rgbSelection;
        channelLabel: string;
      }, signal: AbortSignal) => Promise<{ width: number; height: number; data: Uint8ClampedArray }>;
    };
    const abortController = new AbortController();

    const pixels = await callbacks.onResolveExportImageBatchPreview({
      sessionId: 'session-1',
      activeLayer: 0,
      displaySelection: rgbSelection,
      channelLabel: 'RGB'
    }, abortController.signal);

    expect(pixels.width).toBe(64);
    expect(pixels.height).toBe(16);
    expect(pixels.data).toHaveLength(64 * 16 * 4);

    expect(mocks.renderCachePrepareActiveSession).not.toHaveBeenCalled();
    expect(mocks.rendererReadExportPixels).not.toHaveBeenCalled();
    expect(mocks.encodePngOffMainThread).not.toHaveBeenCalled();
    expect(anchorClick).not.toHaveBeenCalled();

    app.dispose();
  });

  it('resolves screenshot batch previews through the renderer with bounded output', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const rgbSelection = {
      kind: 'channelRgb',
      r: 'R',
      g: 'G',
      b: 'B',
      alpha: null
    };
    const layer = {
      name: null,
      channelNames: ['R', 'G', 'B'],
      channelStorage: {},
      analysis: {
        displayLuminanceRangeBySelectionKey: {},
        finiteRangeByChannel: {}
      }
    };
    const session = {
      id: 'session-1',
      filename: 'beauty.exr',
      displayName: 'beauty.exr',
      fileSizeBytes: 3,
      source: { kind: 'url', url: '/beauty.exr' },
      decoded: {
        width: 192,
        height: 48,
        layers: [layer]
      },
      state: mocks.coreState.sessionState
    };
    const pixels = {
      width: 64,
      height: 32,
      data: new Uint8ClampedArray(64 * 32 * 4)
    };
    const mutableCoreState = mocks.coreState as unknown as {
      activeSessionId: string | null;
      sessions: unknown[];
      sessionState: Record<string, unknown>;
      interactionState: { view: Record<string, unknown> };
    };
    mutableCoreState.activeSessionId = 'session-1';
    mutableCoreState.sessions = [session];
    Object.assign(mutableCoreState.sessionState, {
      displaySelection: rgbSelection,
      viewerMode: 'image'
    });
    Object.assign(mutableCoreState.interactionState.view, {
      zoom: 3,
      panX: 12,
      panY: 6
    });
    mocks.rendererReadExportPixels.mockReturnValue(pixels);

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as {
      onResolveExportImageBatchPreview: (request: {
        sessionId: string;
        activeLayer: number;
        displaySelection: typeof rgbSelection;
        channelLabel: string;
        mode: 'screenshot';
        coordinateSpace: 'viewport';
        rect: { x: number; y: number; width: number; height: number };
        sourceViewport: { width: number; height: number };
        outputWidth: number;
        outputHeight: number;
      }, signal: AbortSignal) => Promise<typeof pixels>;
    };
    const abortController = new AbortController();

    await expect(callbacks.onResolveExportImageBatchPreview({
      sessionId: 'session-1',
      activeLayer: 0,
      displaySelection: rgbSelection,
      channelLabel: 'RGB',
      mode: 'screenshot',
      coordinateSpace: 'viewport',
      rect: { x: 8, y: 4, width: 120, height: 60 },
      sourceViewport: { width: 240, height: 120 },
      outputWidth: 240,
      outputHeight: 120
    }, abortController.signal)).resolves.toBe(pixels);

    expect(mocks.renderCachePrepareActiveSession).toHaveBeenCalledWith(
      session,
      expect.objectContaining({ activeLayer: 0, displaySelection: rgbSelection })
    );
    expect(mocks.rendererReadExportPixels).toHaveBeenCalledWith(expect.objectContaining({
      sourceWidth: 192,
      sourceHeight: 48,
      outputWidth: 64,
      outputHeight: 32,
      screenshot: {
        coordinateSpace: 'viewport',
        rect: { x: 8, y: 4, width: 120, height: 60 },
        sourceViewport: { width: 240, height: 120 }
      },
      state: expect.objectContaining({
        viewerMode: 'image',
        zoom: 3,
        panX: 12,
        panY: 6
      })
    }));
    expect(mocks.encodePngOffMainThread).not.toHaveBeenCalled();
    expect(anchorClick).not.toHaveBeenCalled();

    app.dispose();
  });

  it('resolves normal batch previews without inheriting the active Stokes colormap', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);

    const rgbSelection = {
      kind: 'channelRgb',
      r: 'R',
      g: 'G',
      b: 'B',
      alpha: null
    };
    const stokesSelection = {
      kind: 'stokesAngle',
      parameter: 'aolp',
      source: { kind: 'scalar' }
    };
    const { createPlanarChannelStorage } = await import('../src/channel-storage');
    const pixelCount = 16 * 8;
    const layer = {
      name: null,
      channelNames: ['R', 'G', 'B', 'S0', 'S1', 'S2', 'S3'],
      channelStorage: createPlanarChannelStorage({
        R: new Float32Array(pixelCount).fill(1),
        G: new Float32Array(pixelCount).fill(0.5),
        B: new Float32Array(pixelCount).fill(0.25),
        S0: new Float32Array(pixelCount).fill(1),
        S1: new Float32Array(pixelCount).fill(0.25),
        S2: new Float32Array(pixelCount).fill(0.5),
        S3: new Float32Array(pixelCount).fill(0)
      }, ['R', 'G', 'B', 'S0', 'S1', 'S2', 'S3']),
      analysis: {
        displayLuminanceRangeBySelectionKey: {},
        finiteRangeByChannel: {}
      }
    };
    const session = {
      id: 'session-1',
      filename: 'stokes.exr',
      displayName: 'stokes.exr',
      fileSizeBytes: 3,
      source: { kind: 'url', url: '/stokes.exr' },
      decoded: {
        width: 16,
        height: 8,
        layers: [layer]
      },
      state: mocks.coreState.sessionState
    };
    const mutableCoreState = mocks.coreState as unknown as {
      activeSessionId: string | null;
      sessions: unknown[];
      sessionState: Record<string, unknown>;
      stokesDisplayRestoreStates: Record<string, unknown>;
    };
    mutableCoreState.activeSessionId = 'session-1';
    mutableCoreState.sessions = [session];
    Object.assign(mutableCoreState.sessionState, {
      visualizationMode: 'colormap',
      activeColormapId: '1',
      colormapRange: { min: 0, max: Math.PI },
      colormapRangeMode: 'oneTime',
      displaySelection: stokesSelection
    });
    mutableCoreState.stokesDisplayRestoreStates = {
      'session-1': {
        visualizationMode: 'rgb',
        activeColormapId: null,
        colormapExposureEv: 0,
        colormapGamma: 1,
        colormapRange: null,
        colormapRangeMode: 'alwaysAuto',
        colormapZeroCentered: false,
        colormapReversed: false
      }
    };

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as {
      onResolveExportImageBatchPreview: (request: {
        sessionId: string;
        activeLayer: number;
        displaySelection: typeof rgbSelection;
        channelLabel: string;
      }, signal: AbortSignal) => Promise<{ width: number; height: number; data: Uint8ClampedArray }>;
    };
    const abortController = new AbortController();

    const pixels = await callbacks.onResolveExportImageBatchPreview({
      sessionId: 'session-1',
      activeLayer: 0,
      displaySelection: rgbSelection,
      channelLabel: 'RGB'
    }, abortController.signal);

    expect(pixels.width).toBeGreaterThan(0);
    expect(pixels.height).toBeGreaterThan(0);
    expect(mocks.loadColormapLut).not.toHaveBeenCalled();

    app.dispose();
  });

  it('exports selected image batch entries as one ZIP download', async () => {
    vi.useFakeTimers();

    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    const createObjectURL = vi.fn<(_: Blob) => string>(() => 'blob:batch');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', {
      createObjectURL,
      revokeObjectURL
    });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const appendSpy = vi.spyOn(document.body, 'append');

    const rgbSelection = {
      kind: 'channelRgb',
      r: 'R',
      g: 'G',
      b: 'B',
      alpha: null
    };
    const depthSelection = {
      kind: 'channelMono',
      channel: 'Z',
      alpha: null
    };
    const layer = {
      name: null,
      channelNames: ['R', 'G', 'B', 'Z'],
      channelStorage: {},
      analysis: {
        displayLuminanceRangeBySelectionKey: {},
        finiteRangeByChannel: {}
      }
    };
    const session1 = {
      id: 'session-1',
      filename: 'beauty.exr',
      displayName: 'beauty.exr',
      fileSizeBytes: 3,
      source: { kind: 'url', url: '/beauty.exr' },
      decoded: {
        width: 2,
        height: 1,
        layers: [layer]
      },
      state: mocks.coreState.sessionState
    };
    const session2 = {
      id: 'session-2',
      filename: 'depth.exr',
      displayName: 'depth.exr',
      fileSizeBytes: 3,
      source: { kind: 'url', url: '/depth.exr' },
      decoded: {
        width: 2,
        height: 1,
        layers: [layer]
      },
      state: {
        ...mocks.coreState.sessionState,
        displaySelection: depthSelection
      }
    };
    const mutableCoreState = mocks.coreState as unknown as {
      activeSessionId: string | null;
      sessions: unknown[];
      sessionState: { displaySelection: unknown };
    };
    mutableCoreState.activeSessionId = 'session-1';
    mutableCoreState.sessions = [session1, session2];
    mutableCoreState.sessionState.displaySelection = rgbSelection;

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    mocks.encodePngOffMainThread.mockResolvedValue(pngBytes);

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as {
      onExportImageBatch: (request: {
        archiveFilename: string;
        entries: Array<{
          sessionId: string;
          activeLayer: number;
          displaySelection: typeof rgbSelection | typeof depthSelection;
          channelLabel: string;
          outputFilename: string;
      }>;
      format: 'png-zip';
      pngCompressionLevel?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
      }, signal: AbortSignal, onProgress?: (update: {
        completed: number;
        total: number;
        stage: 'preparing' | 'rendering' | 'encoding' | 'packaging';
        currentFilename?: string;
      }) => void) => Promise<void>;
    };
    const progressUpdates: Array<{
      completed: number;
      total: number;
      stage: 'preparing' | 'rendering' | 'encoding' | 'packaging';
      currentFilename?: string;
    }> = [];

    await expect(callbacks.onExportImageBatch({
      archiveFilename: 'openexr-export.zip',
      format: 'png-zip',
      pngCompressionLevel: 7,
      entries: [
        {
          sessionId: 'session-1',
          activeLayer: 0,
          displaySelection: rgbSelection,
          channelLabel: 'RGB',
          outputFilename: 'beauty.RGB.png'
        },
        {
          sessionId: 'session-2',
          activeLayer: 0,
          displaySelection: depthSelection,
          channelLabel: 'Z',
          outputFilename: 'depth.Z.png'
        }
      ]
    }, new AbortController().signal, (update) => {
      progressUpdates.push({ ...update });
    })).resolves.toEqual({ status: 'saved' });

    expect(progressUpdates).toEqual([
      { completed: 0, total: 2, stage: 'preparing' },
      { completed: 0, total: 2, stage: 'rendering', currentFilename: 'beauty.RGB.png' },
      { completed: 0, total: 2, stage: 'encoding', currentFilename: 'beauty.RGB.png' },
      { completed: 0, total: 2, stage: 'rendering', currentFilename: 'depth.Z.png' },
      { completed: 0, total: 2, stage: 'encoding', currentFilename: 'depth.Z.png' },
      { completed: 1, total: 2, stage: 'encoding' },
      { completed: 2, total: 2, stage: 'encoding' },
      { completed: 2, total: 2, stage: 'packaging' }
    ]);

    expect(mocks.renderCachePrepareActiveSession).toHaveBeenCalledWith(
      session1,
      expect.objectContaining({ activeLayer: 0, displaySelection: rgbSelection })
    );
    expect(mocks.renderCachePrepareActiveSession).toHaveBeenCalledWith(
      session2,
      expect.objectContaining({ activeLayer: 0, displaySelection: depthSelection })
    );
    expect(mocks.rendererReadExportPixels).toHaveBeenCalledTimes(2);
    expect(mocks.encodePngOffMainThread).toHaveBeenCalledTimes(2);
    expect(mocks.encodePngOffMainThread).toHaveBeenNthCalledWith(1, expect.any(Object), {
      compressionLevel: 7,
      signal: expect.any(AbortSignal)
    });
    expect(mocks.encodePngOffMainThread).toHaveBeenNthCalledWith(2, expect.any(Object), {
      compressionLevel: 7,
      signal: expect.any(AbortSignal)
    });
    expect(mocks.zipFilesOffMainThread).toHaveBeenCalledTimes(1);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);
    const anchor = appendSpy.mock.calls[0]?.[0] as HTMLAnchorElement | undefined;
    expect(anchor?.download).toBe('openexr-export.zip');

    const zipBlob = createObjectURL.mock.calls[0]?.[0] as Blob;
    const entries = unzipSync(new Uint8Array(await zipBlob.arrayBuffer()));
    expect(Object.keys(entries).sort()).toEqual(['beauty.RGB.png', 'depth.Z.png']);
    expect(entries['beauty.RGB.png']?.subarray(0, 8)).toEqual(pngBytes);
    expect(entries['depth.Z.png']?.subarray(0, 8)).toEqual(pngBytes);

    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:batch');

    app.dispose();
  });

  it('aborts batch exports when a source session closes before PNG bytes are committed', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    const createObjectURL = vi.fn<(_: Blob) => string>(() => 'blob:batch');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', {
      createObjectURL,
      revokeObjectURL
    });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const rgbSelection = {
      kind: 'channelRgb',
      r: 'R',
      g: 'G',
      b: 'B',
      alpha: null
    };
    const layer = {
      name: null,
      channelNames: ['R', 'G', 'B'],
      channelStorage: {},
      analysis: {
        displayLuminanceRangeBySelectionKey: {},
        finiteRangeByChannel: {}
      }
    };
    const session = {
      id: 'session-1',
      filename: 'beauty.exr',
      displayName: 'beauty.exr',
      fileSizeBytes: 3,
      source: { kind: 'url', url: '/beauty.exr' },
      decoded: {
        width: 2,
        height: 1,
        layers: [layer]
      },
      state: mocks.coreState.sessionState
    };
    const mutableCoreState = mocks.coreState as unknown as {
      activeSessionId: string | null;
      sessions: unknown[];
      sessionState: { displaySelection: unknown };
    };
    mutableCoreState.activeSessionId = 'session-1';
    mutableCoreState.sessions = [session];
    mutableCoreState.sessionState.displaySelection = rgbSelection;
    mocks.encodePngOffMainThread.mockImplementation(async () => {
      mutableCoreState.activeSessionId = null;
      mutableCoreState.sessions = [];
      return new Uint8Array([0x89, 0x50]);
    });

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as {
      onExportImageBatch: (request: {
        archiveFilename: string;
        entries: Array<{
          sessionId: string;
          activeLayer: number;
          displaySelection: typeof rgbSelection;
          channelLabel: string;
          outputFilename: string;
        }>;
        format: 'png-zip';
      }, signal: AbortSignal) => Promise<void>;
    };

    await expect(callbacks.onExportImageBatch({
      archiveFilename: 'openexr-export.zip',
      format: 'png-zip',
      entries: [{
        sessionId: 'session-1',
        activeLayer: 0,
        displaySelection: rgbSelection,
        channelLabel: 'RGB',
        outputFilename: 'beauty.RGB.png'
      }]
    }, new AbortController().signal)).rejects.toMatchObject({ name: 'AbortError' });

    expect(mocks.encodePngOffMainThread).toHaveBeenCalledTimes(1);
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(anchorClick).not.toHaveBeenCalled();
    expect(mocks.coreDispatch.mock.calls.filter(([intent]) => {
      return (intent as { type?: string }).type === 'errorSet';
    })).toHaveLength(0);

    app.dispose();
  });

  it('exports screenshot batch entries with the active viewer crop and view state', async () => {
    vi.useFakeTimers();

    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    const createObjectURL = vi.fn<(_: Blob) => string>(() => 'blob:screenshot-batch');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', {
      createObjectURL,
      revokeObjectURL
    });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const appendSpy = vi.spyOn(document.body, 'append');

    const rgbSelection = {
      kind: 'channelRgb',
      r: 'R',
      g: 'G',
      b: 'B',
      alpha: null
    };
    const depthSelection = {
      kind: 'channelMono',
      channel: 'Z',
      alpha: null
    };
    const layer = {
      name: null,
      channelNames: ['R', 'G', 'B', 'Z'],
      channelStorage: {},
      analysis: {
        displayLuminanceRangeBySelectionKey: {},
        finiteRangeByChannel: {}
      }
    };
    const session1 = {
      id: 'session-1',
      filename: 'beauty.exr',
      displayName: 'beauty.exr',
      fileSizeBytes: 3,
      source: { kind: 'url', url: '/beauty.exr' },
      decoded: {
        width: 2,
        height: 1,
        layers: [layer]
      },
      state: mocks.coreState.sessionState
    };
    const session2 = {
      id: 'session-2',
      filename: 'depth.exr',
      displayName: 'depth.exr',
      fileSizeBytes: 3,
      source: { kind: 'url', url: '/depth.exr' },
      decoded: {
        width: 2,
        height: 1,
        layers: [layer]
      },
      state: {
        ...mocks.coreState.sessionState,
        displaySelection: depthSelection
      }
    };
    const mutableCoreState = mocks.coreState as unknown as {
      activeSessionId: string | null;
      sessions: unknown[];
      sessionState: Record<string, unknown>;
      interactionState: { view: Record<string, unknown> };
    };
    mutableCoreState.activeSessionId = 'session-1';
    mutableCoreState.sessions = [session1, session2];
    Object.assign(mutableCoreState.sessionState, {
      displaySelection: rgbSelection,
      viewerMode: 'panorama'
    });
    Object.assign(mutableCoreState.interactionState.view, {
      zoom: 5,
      panX: 7,
      panY: 9,
      panoramaYawDeg: 21,
      panoramaPitchDeg: -3,
      panoramaHfovDeg: 80
    });

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    mocks.encodePngOffMainThread.mockResolvedValue(pngBytes);

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as {
      onExportImageBatch: (request: {
        archiveFilename: string;
        entries: Array<{
          sessionId: string;
          activeLayer: number;
          displaySelection: typeof rgbSelection | typeof depthSelection;
          channelLabel: string;
          mode: 'screenshot';
          coordinateSpace: 'viewport';
          rect: { x: number; y: number; width: number; height: number };
          sourceViewport: { width: number; height: number };
          outputWidth: number;
          outputHeight: number;
          outputFilename: string;
        }>;
        format: 'png-zip';
      }, signal: AbortSignal) => Promise<void>;
    };

    await expect(callbacks.onExportImageBatch({
      archiveFilename: 'openexr-screenshot-export.zip',
      format: 'png-zip',
      entries: [
        {
          sessionId: 'session-1',
          activeLayer: 0,
          displaySelection: rgbSelection,
          channelLabel: 'RGB',
          mode: 'screenshot',
          coordinateSpace: 'viewport',
          rect: { x: 10, y: 5, width: 40, height: 20 },
          sourceViewport: { width: 100, height: 50 },
          outputWidth: 80,
          outputHeight: 40,
          outputFilename: 'beauty-screenshot.RGB.png'
        },
        {
          sessionId: 'session-2',
          activeLayer: 0,
          displaySelection: depthSelection,
          channelLabel: 'Z',
          mode: 'screenshot',
          coordinateSpace: 'viewport',
          rect: { x: 10, y: 5, width: 40, height: 20 },
          sourceViewport: { width: 100, height: 50 },
          outputWidth: 80,
          outputHeight: 40,
          outputFilename: 'depth-screenshot.Z.png'
        }
      ]
    }, new AbortController().signal)).resolves.toEqual({ status: 'saved' });

    expect(mocks.rendererReadExportPixels).toHaveBeenCalledTimes(2);
    expect(mocks.rendererReadExportPixels).toHaveBeenNthCalledWith(1, expect.objectContaining({
      sourceWidth: 2,
      sourceHeight: 1,
      outputWidth: 80,
      outputHeight: 40,
      screenshot: {
        coordinateSpace: 'viewport',
        rect: { x: 10, y: 5, width: 40, height: 20 },
        sourceViewport: { width: 100, height: 50 }
      },
      state: expect.objectContaining({
        displaySelection: rgbSelection,
        viewerMode: 'panorama',
        zoom: 5,
        panX: 7,
        panY: 9,
        panoramaYawDeg: 21,
        panoramaPitchDeg: -3,
        panoramaHfovDeg: 80
      })
    }));
    expect(mocks.rendererReadExportPixels).toHaveBeenNthCalledWith(2, expect.objectContaining({
      outputWidth: 80,
      outputHeight: 40,
      screenshot: {
        coordinateSpace: 'viewport',
        rect: { x: 10, y: 5, width: 40, height: 20 },
        sourceViewport: { width: 100, height: 50 }
      },
      state: expect.objectContaining({
        displaySelection: depthSelection,
        viewerMode: 'panorama',
        zoom: 5,
        panX: 7,
        panY: 9
      })
    }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);
    const anchor = appendSpy.mock.calls[0]?.[0] as HTMLAnchorElement | undefined;
    expect(anchor?.download).toBe('openexr-screenshot-export.zip');

    const zipBlob = createObjectURL.mock.calls[0]?.[0] as Blob;
    const entries = unzipSync(new Uint8Array(await zipBlob.arrayBuffer()));
    expect(Object.keys(entries).sort()).toEqual(['beauty-screenshot.RGB.png', 'depth-screenshot.Z.png']);
    expect(entries['beauty-screenshot.RGB.png']?.subarray(0, 4)).toEqual(pngBytes);
    expect(entries['depth-screenshot.Z.png']?.subarray(0, 4)).toEqual(pngBytes);

    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:screenshot-batch');

    app.dispose();
  });

  it('adds screenshot reproduction metadata sidecars to screenshot batch ZIPs when requested', async () => {
    vi.useFakeTimers();

    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    const createObjectURL = vi.fn<(_: Blob) => string>(() => 'blob:screenshot-batch-json');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', {
      createObjectURL,
      revokeObjectURL
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    vi.spyOn(document.body, 'append');

    const rgbSelection = {
      kind: 'channelRgb',
      r: 'R',
      g: 'G',
      b: 'B',
      alpha: null
    };
    const layer = {
      name: 'beauty',
      channelNames: ['R', 'G', 'B'],
      channelStorage: {},
      analysis: {
        displayLuminanceRangeBySelectionKey: {},
        finiteRangeByChannel: {}
      }
    };
    const session = {
      id: 'session-1',
      filename: 'beauty.exr',
      displayName: 'beauty.exr',
      fileSizeBytes: 3,
      source: { kind: 'url', url: '/beauty.exr' },
      decoded: {
        width: 2,
        height: 1,
        layers: [layer]
      },
      state: mocks.coreState.sessionState
    };
    const mutableCoreState = mocks.coreState as unknown as {
      activeSessionId: string | null;
      sessions: unknown[];
      sessionState: Record<string, unknown>;
      interactionState: { view: Record<string, unknown> };
    };
    mutableCoreState.activeSessionId = 'session-1';
    mutableCoreState.sessions = [session];
    Object.assign(mutableCoreState.sessionState, {
      displaySelection: rgbSelection,
      viewerMode: 'panorama'
    });
    Object.assign(mutableCoreState.interactionState.view, {
      zoom: 5,
      panX: 7,
      panY: 9,
      panoramaYawDeg: 21,
      panoramaPitchDeg: -3,
      panoramaHfovDeg: 80
    });

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    mocks.encodePngOffMainThread.mockResolvedValue(pngBytes);

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as {
      onExportImageBatch: (request: {
        archiveFilename: string;
        entries: Array<{
          sessionId: string;
          activeLayer: number;
          displaySelection: typeof rgbSelection;
          channelLabel: string;
          mode: 'screenshot';
          coordinateSpace: 'viewport';
          rect: { x: number; y: number; width: number; height: number };
          sourceViewport: { width: number; height: number };
          outputWidth: number;
          outputHeight: number;
          outputFilename: string;
        }>;
        format: 'png-zip';
        pngCompressionLevel?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
        includeReproductionMetadata?: boolean;
        includeSourceLocation?: boolean;
      }, signal: AbortSignal) => Promise<void>;
    };

    await expect(callbacks.onExportImageBatch({
      archiveFilename: 'openexr-screenshot-export.zip',
      format: 'png-zip',
      pngCompressionLevel: 7,
      includeReproductionMetadata: true,
      includeSourceLocation: true,
      entries: [{
        sessionId: 'session-1',
        activeLayer: 0,
        displaySelection: rgbSelection,
        channelLabel: 'RGB',
        mode: 'screenshot',
        coordinateSpace: 'viewport',
        rect: { x: 10, y: 5, width: 40, height: 20 },
        sourceViewport: { width: 100, height: 50 },
        outputWidth: 80,
        outputHeight: 40,
        outputFilename: 'beauty-screenshot.RGB.png'
      }]
    }, new AbortController().signal)).resolves.toEqual({ status: 'saved' });

    const zipBlob = createObjectURL.mock.calls[0]?.[0] as Blob;
    const entries = unzipSync(new Uint8Array(await zipBlob.arrayBuffer()));
    expect(Object.keys(entries).sort()).toEqual(['beauty-screenshot.RGB.json', 'beauty-screenshot.RGB.png']);
    expect(entries['beauty-screenshot.RGB.png']?.subarray(0, 4)).toEqual(pngBytes);
    const metadataBytes = entries['beauty-screenshot.RGB.json'];
    expect(metadataBytes).toBeDefined();
    const metadata = JSON.parse(new TextDecoder().decode(metadataBytes)) as {
      export: {
        pngFilename: string;
        jsonFilename: string;
        pngCompressionLevel: number;
        batch: { archiveFilename: string; sessionId: string; channelLabel: string; outputFilename: string };
      };
      screenshot: {
        crop: {
          coordinateSpace: 'viewport';
          rect: { x: number; y: number; width: number; height: number };
          sourceViewport: { width: number; height: number };
        };
        outputWidth: number;
        outputHeight: number;
        outputScale: { x: number; y: number };
      };
      viewer: { viewerMode: string; panX: number; panY: number; panoramaHfovDeg: number };
      display: { layerName: string; displaySelection: typeof rgbSelection };
    };
    expect(metadata).toMatchObject({ sourceImage: { source: { kind: 'url', detail: '/beauty.exr' } } });
    expect(metadata.export).toMatchObject({
      pngFilename: 'beauty-screenshot.RGB.png',
      jsonFilename: 'beauty-screenshot.RGB.json',
      pngCompressionLevel: 7,
      batch: {
        archiveFilename: 'openexr-screenshot-export.zip',
        sessionId: 'session-1',
        channelLabel: 'RGB',
        outputFilename: 'beauty-screenshot.RGB.png'
      }
    });
    expect(metadata.screenshot).toMatchObject({
      crop: {
        coordinateSpace: 'viewport',
        rect: { x: 10, y: 5, width: 40, height: 20 },
        sourceViewport: { width: 100, height: 50 }
      },
      outputWidth: 80,
      outputHeight: 40,
      outputScale: { x: 2, y: 2 }
    });
    expect(metadata.viewer).toMatchObject({
      viewerMode: 'panorama',
      panX: 7,
      panY: 9,
      panoramaHfovDeg: 80
    });
    expect(metadata.display).toMatchObject({
      layerName: 'beauty',
      displaySelection: rgbSelection
    });

    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:screenshot-batch-json');

    app.dispose();
  });

  it('isolates normal batch export entries from the active Stokes colormap', async () => {
    vi.useFakeTimers();

    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn<(_: Blob) => string>(() => 'blob:batch-stokes'),
      revokeObjectURL: vi.fn()
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    vi.spyOn(document.body, 'append');

    const registry = {
      defaultId: '0',
      assets: [
        { label: 'Viridis', file: 'viridis.npy', diverging: false },
        { label: 'HSV', file: 'hsv.npy', diverging: false },
        { label: 'Secondary', file: 'secondary.npy', diverging: false }
      ],
      options: [
        { id: '0', label: 'Viridis' },
        { id: '1', label: 'HSV' },
        { id: '2', label: 'Secondary' }
      ]
    };
    const luts = {
      '1': { id: '1', label: 'HSV', entryCount: 2, rgba8: new Uint8Array([1, 0, 0, 255, 0, 1, 0, 255]) },
      '2': { id: '2', label: 'Secondary', entryCount: 2, rgba8: new Uint8Array([0, 0, 1, 255, 1, 1, 0, 255]) }
    };
    mocks.loadColormapLut.mockImplementation(async (_registry: unknown, id: keyof typeof luts) => luts[id]);

    const rgbSelection = {
      kind: 'channelRgb',
      r: 'R',
      g: 'G',
      b: 'B',
      alpha: null
    };
    const stokesSelection = {
      kind: 'stokesAngle',
      parameter: 'aolp',
      source: { kind: 'scalar' }
    };
    const layer = {
      name: null,
      channelNames: ['R', 'G', 'B', 'S0', 'S1', 'S2', 'S3'],
      channelStorage: {},
      analysis: {
        displayLuminanceRangeBySelectionKey: {},
        finiteRangeByChannel: {}
      }
    };
    const session1 = {
      id: 'session-1',
      filename: 'active.exr',
      displayName: 'active.exr',
      fileSizeBytes: 3,
      source: { kind: 'url', url: '/active.exr' },
      decoded: {
        width: 2,
        height: 1,
        layers: [layer]
      },
      state: mocks.coreState.sessionState
    };
    const session2 = {
      id: 'session-2',
      filename: 'inactive.exr',
      displayName: 'inactive.exr',
      fileSizeBytes: 3,
      source: { kind: 'url', url: '/inactive.exr' },
      decoded: {
        width: 2,
        height: 1,
        layers: [layer]
      },
      state: {
        ...mocks.coreState.sessionState,
        visualizationMode: 'colormap',
        activeColormapId: '2',
        colormapRange: { min: 0.2, max: 0.8 },
        colormapRangeMode: 'oneTime',
        displaySelection: rgbSelection
      }
    };
    const mutableCoreState = mocks.coreState as unknown as {
      activeSessionId: string | null;
      sessions: unknown[];
      colormapRegistry: typeof registry;
      colormapLutResource: unknown;
      sessionState: Record<string, unknown>;
      stokesDisplayRestoreStates: Record<string, unknown>;
    };
    mutableCoreState.activeSessionId = 'session-1';
    mutableCoreState.sessions = [session1, session2];
    mutableCoreState.colormapRegistry = registry;
    mutableCoreState.colormapLutResource = { status: 'success', key: '1', value: luts['1'] };
    Object.assign(mutableCoreState.sessionState, {
      visualizationMode: 'colormap',
      activeColormapId: '1',
      colormapRange: { min: 0, max: Math.PI },
      colormapRangeMode: 'oneTime',
      colormapZeroCentered: false,
      colormapReversed: false,
      displaySelection: stokesSelection
    });
    mutableCoreState.stokesDisplayRestoreStates = {
      'session-1': {
        visualizationMode: 'rgb',
        activeColormapId: null,
        colormapExposureEv: 0,
        colormapGamma: 1,
        colormapRange: null,
        colormapRangeMode: 'alwaysAuto',
        colormapZeroCentered: false,
        colormapReversed: false
      }
    };

    mocks.encodePngOffMainThread.mockResolvedValue(new Uint8Array([0x89, 0x50]));

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as {
      onExportImageBatch: (request: {
        archiveFilename: string;
        entries: Array<{
          sessionId: string;
          activeLayer: number;
          displaySelection: typeof rgbSelection | typeof stokesSelection;
          channelLabel: string;
          outputFilename: string;
        }>;
        format: 'png-zip';
      }, signal: AbortSignal) => Promise<void>;
    };

    await expect(callbacks.onExportImageBatch({
      archiveFilename: 'openexr-export.zip',
      format: 'png-zip',
      entries: [
        {
          sessionId: 'session-1',
          activeLayer: 0,
          displaySelection: rgbSelection,
          channelLabel: 'RGB',
          outputFilename: 'active.RGB.png'
        },
        {
          sessionId: 'session-2',
          activeLayer: 0,
          displaySelection: rgbSelection,
          channelLabel: 'RGB',
          outputFilename: 'inactive.RGB.png'
        },
        {
          sessionId: 'session-1',
          activeLayer: 0,
          displaySelection: stokesSelection,
          channelLabel: 'Stokes AoLP',
          outputFilename: 'active.AoLP.png'
        }
      ]
    }, new AbortController().signal)).resolves.toEqual({ status: 'saved' });

    const preparedStates = mocks.renderCachePrepareActiveSession.mock.calls.map((call) => {
      return (call as unknown[])[1];
    });
    expect(preparedStates[0]).toMatchObject({
      displaySelection: rgbSelection,
      visualizationMode: 'rgb',
      activeColormapId: null,
      colormapRange: null,
      colormapRangeMode: 'alwaysAuto',
      colormapZeroCentered: false,
      colormapReversed: false
    });
    expect(preparedStates[1]).toMatchObject({
      displaySelection: rgbSelection,
      visualizationMode: 'colormap',
      activeColormapId: '2',
      colormapRange: { min: 0.2, max: 0.8 },
      colormapRangeMode: 'oneTime',
      colormapZeroCentered: false,
      colormapReversed: false
    });
    expect(preparedStates[2]).toMatchObject({
      displaySelection: stokesSelection,
      visualizationMode: 'colormap',
      activeColormapId: '1',
      colormapRange: { min: 0, max: Math.PI },
      colormapRangeMode: 'oneTime',
      colormapZeroCentered: false,
      colormapReversed: false
    });

    app.dispose();
    vi.useRealTimers();
  });

  it('surfaces colormap export failures when no registry is available', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as {
      onExportColormap: (request: {
        colormapId: string;
        width: number;
        height: number;
        orientation: 'horizontal' | 'vertical';
        filename: string;
        format: 'png';
      }) => Promise<void>;
    };

    await expect(callbacks.onExportColormap({
      colormapId: '0',
      width: 8,
      height: 2,
      orientation: 'horizontal',
      filename: 'viridis.png',
      format: 'png'
    })).rejects.toThrow('No colormaps are available.');

    expect(mocks.coreDispatch).toHaveBeenCalledWith({
      type: 'errorSet',
      message: 'No colormaps are available.'
    });

    app.dispose();
  });

  it('surfaces preview failures when no registry is available without setting a global error', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as {
      onResolveExportColormapPreview: (request: {
        colormapId: string;
        width: number;
        height: number;
        orientation: 'horizontal' | 'vertical';
      }, signal: AbortSignal) => Promise<unknown>;
    };

    await expect(callbacks.onResolveExportColormapPreview({
      colormapId: '0',
      width: 8,
      height: 2,
      orientation: 'horizontal'
    }, new AbortController().signal)).rejects.toThrow('No colormaps are available.');

    expect(mocks.coreDispatch).not.toHaveBeenCalledWith({
      type: 'errorSet',
      message: 'No colormaps are available.'
    });

    app.dispose();
  });

  it('surfaces image preview failures without setting a global error', async () => {
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        mocks.setResizeObserverCallback(callback);
      }

      observe(): void {}
      disconnect(): void {}
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);

    const { bootstrapApp } = await import('../src/app/bootstrap');
    const app = await bootstrapApp();
    const callbacks = mocks.getUiCallbacks() as {
      onResolveExportImagePreview: (request: unknown, signal: AbortSignal) => Promise<unknown>;
    };

    await expect(callbacks.onResolveExportImagePreview({ mode: 'image' }, new AbortController().signal)).rejects.toThrow('No image is active.');

    expect(mocks.coreDispatch).not.toHaveBeenCalledWith({
      type: 'errorSet',
      message: 'No image is active.'
    });

    app.dispose();
  });
});
