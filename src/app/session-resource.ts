import { computeFitView } from '../interaction/image-geometry';
import { normalizePathTracingMaxSamples } from '../path-tracing-settings';
import { cloneEnvironmentSphereMaterial } from '../environment-sphere-material';
import { resolveDepthChannelForLayer } from '../depth';
import { cloneDisplayLuminanceRange } from '../colormap-range';
import {
  cloneDisplaySelection,
  sameDisplaySelection,
  type DisplaySelection
} from '../display-model';
import type { DisplaySelectionAvailabilityConfig } from '../display-selection';
import { resolveDisplayImageSize } from '../display-size';
import { clampImageRoiToBounds } from '../roi';
import {
  buildSessionDisplayName,
  collectSessionDisplayNames,
  cloneViewerSessionState,
  normalizeSessionDisplayName
} from '../session-state';
import type { StokesParameterVisibilitySettings } from '../stokes';
import type { ChannelRecognitionSettings } from '../channel-recognition-settings';
import type { ChannelRecognitionNameRules } from '../channel-recognition-name-rules';
import type {
  DecodedExrImage,
  ImagePixel,
  OpenedImageSession,
  SessionSource,
  ViewportInsets,
  ViewerSessionState,
  ViewportInfo
} from '../types';
import { buildViewerStateForLayer, createInitialState } from '../viewer-store';

export interface BuildLoadedSessionArgs extends DisplaySelectionAvailabilityConfig {
  sessionId: string;
  decoded: DecodedExrImage;
  filename: string;
  displayName?: string;
  fileSizeBytes: number | null;
  source: SessionSource;
  existingSessions: ReadonlyArray<Pick<OpenedImageSession, 'id' | 'displayName'>>;
  defaultColormapId: string;
  viewport: ViewportInfo;
  fitInsets?: ViewportInsets;
  currentSessionState: ViewerSessionState;
  hasActiveSession: boolean;
  previousImage: DecodedExrImage | null;
  autoFitImageOnSelect: boolean;
}

export interface BuildSwitchedSessionStateOptions extends DisplaySelectionAvailabilityConfig {
  autoFitViewport?: ViewportInfo | null;
  autoFitInsets?: ViewportInsets | null;
}

export function buildLoadedSession(args: BuildLoadedSessionArgs): OpenedImageSession {
  const customDisplayName = normalizeSessionDisplayName(args.displayName);
  const baseSession: OpenedImageSession = {
    id: args.sessionId,
    filename: args.filename,
    displayName: buildSessionDisplayName(
      customDisplayName ?? args.filename,
      collectSessionDisplayNames(args.existingSessions, args.sessionId)
    ),
    ...(customDisplayName ? { displayNameIsCustom: true } : {}),
    fileSizeBytes: args.fileSizeBytes,
    source: args.source,
    decoded: args.decoded,
    state: createClearedViewerState(args.defaultColormapId)
  };

  // An image-to-image switch computes its own fit or carries the old view.
  // Other modes still need a fitted image camera for switching back to 2D.
  if (!args.hasActiveSession || args.currentSessionState.viewerMode !== 'image') {
    const initial = buildViewerStateForLayer(baseSession.state, args.decoded, 0, args);
    const size = resolveDisplayImageSize(args.decoded.width, args.decoded.height, initial.displaySelection);
    const fit = computeFitView(args.viewport, size.width, size.height, args.fitInsets);
    baseSession.state = { ...initial, ...fit };
  }
  if (!args.hasActiveSession) {
    return baseSession;
  }

  return {
    ...baseSession,
    state: buildSwitchedSessionState(baseSession, args.currentSessionState, args.previousImage, {
      autoFitViewport: args.autoFitImageOnSelect ? args.viewport : null,
      autoFitInsets: args.autoFitImageOnSelect ? args.fitInsets ?? null : null,
      stokesParameterVisibility: args.stokesParameterVisibility,
      spectralRgbGroupingEnabled: args.spectralRgbGroupingEnabled,
      channelRecognitionSettings: args.channelRecognitionSettings,
      channelRecognitionNameRules: args.channelRecognitionNameRules
    })
  };
}

export function buildReloadedSession(
  session: OpenedImageSession,
  decoded: DecodedExrImage,
  baseState: ViewerSessionState,
  stokesParameterVisibility?: StokesParameterVisibilitySettings,
  spectralRgbGroupingEnabled?: boolean,
  channelRecognitionSettings?: ChannelRecognitionSettings,
  channelRecognitionNameRules?: ChannelRecognitionNameRules
): OpenedImageSession {
  return {
    ...session,
    decoded,
    state: buildReloadedSessionState(
      baseState,
      session.decoded,
      decoded,
      stokesParameterVisibility,
      spectralRgbGroupingEnabled,
      channelRecognitionSettings,
      channelRecognitionNameRules
    )
  };
}

export function createClearedViewerState(_defaultColormapId: string): ViewerSessionState {
  return createInitialState();
}

export function buildReloadedSessionState(
  currentState: ViewerSessionState,
  previousImage: DecodedExrImage,
  decoded: DecodedExrImage,
  stokesParameterVisibility?: StokesParameterVisibilitySettings,
  spectralRgbGroupingEnabled?: boolean,
  channelRecognitionSettings?: ChannelRecognitionSettings,
  channelRecognitionNameRules?: ChannelRecognitionNameRules
): ViewerSessionState {
  const nextState = resolveSessionLayer(currentState, decoded, {
    stokesParameterVisibility,
    spectralRgbGroupingEnabled,
    channelRecognitionSettings,
    channelRecognitionNameRules
  });
  if (currentState.viewerMode === 'image') {
    Object.assign(nextState, remapPanToImageCenterAnchor(
      currentState.panX,
      currentState.panY,
      previousImage,
      decoded,
      currentState.displaySelection,
      nextState.displaySelection
    ));
  }

  return nextState;
}

function resolveSessionLayer(
  state: ViewerSessionState,
  decoded: DecodedExrImage,
  config: DisplaySelectionAvailabilityConfig
): ViewerSessionState {
  const nextState = buildViewerStateForLayer(state, decoded, state.activeLayer, config);
  nextState.displaySelection = cloneDisplaySelection(nextState.displaySelection);
  const size = resolveDisplayImageSize(decoded.width, decoded.height, nextState.displaySelection);
  nextState.lockedPixel = state.lockedPixel
    ? clampPixelToImageBounds(state.lockedPixel, size.width, size.height)
    : null;
  nextState.roi = state.roi
    ? clampImageRoiToBounds(state.roi, size.width, size.height)
    : null;
  if (state.viewerMode === '3d') {
    const nextLayer = decoded.layers[nextState.activeLayer];
    nextState.depthChannel = nextLayer
      ? resolveDepthChannelForLayer(nextLayer.channelNames, state.depthChannel, {
          allowArbitraryZSuffix: true,
          channelRecognitionSettings: config.channelRecognitionSettings,
          channelRecognitionNameRules: config.channelRecognitionNameRules
        })
      : null;
    if (!nextState.depthChannel) {
      nextState.viewerMode = 'image';
    }
  }

  return nextState;
}

export function buildSwitchedSessionState(
  nextSession: OpenedImageSession,
  currentState: ViewerSessionState,
  previousImage: DecodedExrImage | null,
  options: BuildSwitchedSessionStateOptions = {}
): ViewerSessionState {
  const nextPanoramaCamera = currentState.viewerMode === 'panorama'
    ? {
        panoramaYawDeg: currentState.panoramaYawDeg,
        panoramaPitchDeg: currentState.panoramaPitchDeg,
        panoramaHfovDeg: currentState.panoramaHfovDeg
      }
    : {
        panoramaYawDeg: nextSession.state.panoramaYawDeg,
        panoramaPitchDeg: nextSession.state.panoramaPitchDeg,
        panoramaHfovDeg: nextSession.state.panoramaHfovDeg
      };
  const nextDepthCamera = currentState.viewerMode === '3d'
    ? {
        depthYawDeg: currentState.depthYawDeg,
        depthPitchDeg: currentState.depthPitchDeg,
        depthZoom: currentState.depthZoom,
        depthTargetX: currentState.depthTargetX,
        depthTargetY: currentState.depthTargetY,
        depthTargetZ: currentState.depthTargetZ
      }
    : {
        depthYawDeg: nextSession.state.depthYawDeg,
        depthPitchDeg: nextSession.state.depthPitchDeg,
        depthZoom: nextSession.state.depthZoom,
        depthTargetX: nextSession.state.depthTargetX,
        depthTargetY: nextSession.state.depthTargetY,
        depthTargetZ: nextSession.state.depthTargetZ
      };

  const nextState = resolveSessionLayer(
    {
      ...cloneViewerSessionState(nextSession.state),
      viewerMode: currentState.viewerMode,
      panoramaDisplayMode: currentState.panoramaDisplayMode ?? 'image',
      panoramaLightingMethod: currentState.panoramaLightingMethod ?? 'pathTracing',
      pathTracingMaxSamples: normalizePathTracingMaxSamples(currentState.pathTracingMaxSamples),
      environmentSphereMaterial: cloneEnvironmentSphereMaterial(currentState.environmentSphereMaterial),
      ...nextPanoramaCamera,
      ...nextDepthCamera,
      exposureEv: currentState.exposureEv,
      channelThumbnailExposureEv: currentState.channelThumbnailExposureEv,
      displayGamma: currentState.displayGamma,
      channelThumbnailDisplayGamma: currentState.channelThumbnailDisplayGamma,
      displaySelection: currentState.displaySelection,
      depthChannel: currentState.depthChannel,
      depthFocalLengthPx: currentState.depthFocalLengthPx,
      depthPointSizePx: currentState.depthPointSizePx,
      stokesDegreeModulation: { ...currentState.stokesDegreeModulation },
      stokesAolpDegreeModulationMode: currentState.stokesAolpDegreeModulationMode,
      stokesAolpDegreeModulationGamma: currentState.stokesAolpDegreeModulationGamma,
      lockedPixel: currentState.lockedPixel,
      roi: currentState.roi
    },
    nextSession.decoded,
    options
  );
  Object.assign(nextState, buildSwitchedImageCamera(
    nextSession,
    currentState,
    previousImage,
    nextState.displaySelection,
    options
  ));

  if (!shouldCarryColormapState(currentState.displaySelection, nextState.displaySelection)) {
    return nextState;
  }

  return {
    ...nextState,
    visualizationMode: currentState.visualizationMode,
    activeColormapId: currentState.activeColormapId,
    colormapExposureEv: currentState.colormapExposureEv,
    colormapGamma: currentState.colormapGamma,
    colormapRange: cloneDisplayLuminanceRange(currentState.colormapRange),
    colormapRangeMode: currentState.colormapRangeMode,
    colormapZeroCentered: currentState.colormapZeroCentered,
    colormapReversed: currentState.colormapReversed
  };
}

function buildSwitchedImageCamera(
  nextSession: OpenedImageSession,
  currentState: ViewerSessionState,
  previousImage: DecodedExrImage | null,
  nextDisplaySelection: DisplaySelection | null,
  options: BuildSwitchedSessionStateOptions
): Pick<ViewerSessionState, 'zoom' | 'panX' | 'panY'> {
  if (currentState.viewerMode !== 'image') {
    return {
      zoom: nextSession.state.zoom,
      panX: nextSession.state.panX,
      panY: nextSession.state.panY
    };
  }

  if (options.autoFitViewport) {
    const displaySize = resolveDisplayImageSize(
      nextSession.decoded.width,
      nextSession.decoded.height,
      nextDisplaySelection
    );
    return computeFitView(
      options.autoFitViewport,
      displaySize.width,
      displaySize.height,
      options.autoFitInsets
    );
  }

  return {
    zoom: currentState.zoom,
    ...remapPanToImageCenterAnchor(
      currentState.panX,
      currentState.panY,
      previousImage,
      nextSession.decoded,
      currentState.displaySelection,
      nextDisplaySelection
    )
  };
}

export function buildResetSessionState(
  activeSession: OpenedImageSession | null,
  currentState: ViewerSessionState,
  defaultColormapId: string,
  viewport: ViewportInfo,
  fitInsets?: ViewportInsets,
  options: DisplaySelectionAvailabilityConfig = {}
): ViewerSessionState {
  const resetBaseState = buildResetSessionBaseState(
    activeSession,
    currentState,
    defaultColormapId,
    options
  );
  if (!activeSession) {
    return resetBaseState;
  }

  const displaySize = resolveDisplayImageSize(
    activeSession.decoded.width,
    activeSession.decoded.height,
    resetBaseState.displaySelection
  );
  const fitView = computeFitView(viewport, displaySize.width, displaySize.height, fitInsets);
  return {
    ...resetBaseState,
    zoom: fitView.zoom,
    panX: fitView.panX,
    panY: fitView.panY
  };
}

export function buildResetSessionBaseState(
  activeSession: OpenedImageSession | null,
  currentState: ViewerSessionState,
  defaultColormapId: string,
  options: DisplaySelectionAvailabilityConfig = {}
): ViewerSessionState {
  if (!activeSession) {
    return createClearedViewerState(defaultColormapId);
  }

  const resetBaseState = buildViewerStateForLayer(
    {
      ...createClearedViewerState(defaultColormapId),
      viewerMode: currentState.viewerMode,
      panoramaDisplayMode: currentState.panoramaDisplayMode ?? 'image',
      panoramaLightingMethod: currentState.panoramaLightingMethod ?? 'pathTracing',
      pathTracingMaxSamples: normalizePathTracingMaxSamples(currentState.pathTracingMaxSamples),
      environmentSphereMaterial: cloneEnvironmentSphereMaterial(currentState.environmentSphereMaterial)
    },
    activeSession.decoded,
    0,
    {
      stokesParameterVisibility: options.stokesParameterVisibility,
      spectralRgbGroupingEnabled: options.spectralRgbGroupingEnabled,
      channelRecognitionSettings: options.channelRecognitionSettings,
      channelRecognitionNameRules: options.channelRecognitionNameRules
    }
  );
  return resetBaseState;
}

function remapPanToImageCenterAnchor(
  panX: number,
  panY: number,
  previousImage: DecodedExrImage | null,
  nextImage: DecodedExrImage,
  previousSelection: DisplaySelection | null,
  nextSelection: DisplaySelection | null
): { panX: number; panY: number } {
  if (!previousImage) {
    return { panX, panY };
  }

  const previousSize = resolveDisplayImageSize(previousImage.width, previousImage.height, previousSelection);
  const nextSize = resolveDisplayImageSize(nextImage.width, nextImage.height, nextSelection);
  const previousCenterX = previousSize.width * 0.5;
  const previousCenterY = previousSize.height * 0.5;
  const nextCenterX = nextSize.width * 0.5;
  const nextCenterY = nextSize.height * 0.5;

  return {
    panX: nextCenterX + (panX - previousCenterX),
    panY: nextCenterY + (panY - previousCenterY)
  };
}

function clampPixelToImageBounds(pixel: ImagePixel, width: number, height: number): ImagePixel | null {
  if (pixel.ix < 0 || pixel.iy < 0 || pixel.ix >= width || pixel.iy >= height) {
    return null;
  }

  return {
    ix: pixel.ix,
    iy: pixel.iy
  };
}

function shouldCarryColormapState(previous: DisplaySelection | null, next: DisplaySelection | null): boolean {
  if (!previous || !next || previous.kind !== next.kind) {
    return false;
  }

  if (previous.kind === 'channelMono') {
    return next.kind === 'channelMono' && previous.channel === next.channel;
  }

  if (previous.kind === 'channelRgb') {
    return next.kind === 'channelRgb' &&
      previous.r === next.r &&
      previous.g === next.g &&
      previous.b === next.b &&
      (previous.colorMapping ?? null) === (next.colorMapping ?? null);
  }

  return sameDisplaySelection(previous, next);
}
