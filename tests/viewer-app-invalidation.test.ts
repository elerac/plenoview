import { describe, expect, it } from 'vitest';
import { pendingResource, successResource } from '../src/async-resource';
import { createInitialViewerAppState } from '../src/app/viewer-app-core';
import { buildExportBatchTarget } from '../src/app/viewer-app-selectors';
import { buildChannelViewItems } from '../src/channel-view-items';
import { createDefaultChannelRecognitionSettings } from '../src/channel-recognition-settings';
import {
  serializeChannelThumbnailContextKey,
  serializeChannelThumbnailRequestKey
} from '../src/channel-thumbnail-keys';
import {
  createViewerRenderSnapshotSelector,
  computeViewerRenderInvalidation,
  ViewerRenderInvalidationFlags
} from '../src/app/viewer-app-render';
import {
  createViewerUiSnapshotSelector,
  computeViewerUiInvalidation,
  ViewerUiInvalidationFlags
} from '../src/app/viewer-app-ui';
import type { ViewerAppState } from '../src/app/viewer-app-types';
import { createInteractionState } from '../src/view-state';
import { buildViewerStateForLayer, createInitialState } from '../src/viewer-store';
import { createSinglePaneLayout, splitActiveViewerPane } from '../src/viewer-pane-layout';
import {
  createChannelMonoSelection,
  createLayerFromChannels,
  createStokesSelection
} from './helpers/state-fixtures';
import type { DecodedExrImage, OpenedImageSession } from '../src/types';

function createDecodedImage(channelNames: string[] = ['R', 'G', 'B']): DecodedExrImage {
  const channelValues: Record<string, Float32Array> = {};
  for (const channelName of channelNames) {
    channelValues[channelName] = new Float32Array([1, 0]);
  }

  return {
    width: 2,
    height: 1,
    layers: [createLayerFromChannels(channelValues, 'beauty')]
  };
}

function createSession(id = 'session-1', decoded = createDecodedImage()): OpenedImageSession {
  const state = buildViewerStateForLayer(createInitialState(), decoded, 0);
  return {
    id,
    filename: `${id}.exr`,
    displayName: `${id}.exr`,
    fileSizeBytes: 16,
    source: { kind: 'url', url: `/${id}.exr` },
    decoded,
    state
  };
}

function createActiveState(): ViewerAppState {
  const session = createSession();
  const state = createInitialViewerAppState();
  return {
    ...state,
    sessions: [session],
    activeSessionId: session.id,
    sessionState: session.state,
    interactionState: createInteractionState(session.state)
  };
}

function createReloadedActiveState(
  previous: ViewerAppState,
  decoded: DecodedExrImage,
  sessionState: ViewerAppState['sessionState'] = previous.sessionState
): ViewerAppState {
  const activeSession = previous.sessions[0]!;
  const reloadedSession: OpenedImageSession = {
    ...activeSession,
    decoded,
    state: sessionState
  };

  return {
    ...previous,
    sessions: [reloadedSession],
    sessionState,
    interactionState: createInteractionState(sessionState)
  };
}

function createUiFlags(previous: ViewerAppState, next: ViewerAppState): number {
  const selectUiSnapshot = createViewerUiSnapshotSelector();
  return computeViewerUiInvalidation(selectUiSnapshot(previous), selectUiSnapshot(next));
}

function createRenderFlags(previous: ViewerAppState, next: ViewerAppState): number {
  const selectRenderSnapshot = createViewerRenderSnapshotSelector();
  return computeViewerRenderInvalidation(selectRenderSnapshot(previous), selectRenderSnapshot(next));
}

function hasUiFlag(flags: number, flag: ViewerUiInvalidationFlags): boolean {
  return (flags & flag) !== 0;
}

function hasRenderFlag(flags: number, flag: ViewerRenderInvalidationFlags): boolean {
  return (flags & flag) !== 0;
}

describe('viewer app lanes', () => {
  it('returns no flags for identical snapshots', () => {
    const state = createActiveState();

    expect(createUiFlags(state, state)).toBe(ViewerUiInvalidationFlags.None);
    expect(createRenderFlags(state, state)).toBe(ViewerRenderInvalidationFlags.None);
  });

  it('invalidates viewer-mode UI and panorama rendering when the panorama display choice changes', () => {
    const initialState = createActiveState();
    const state: ViewerAppState = {
      ...initialState,
      sessionState: {
        ...initialState.sessionState,
        viewerMode: 'panorama',
        panoramaDisplayMode: 'image'
      }
    };
    const nextState: ViewerAppState = {
      ...state,
      sessionState: {
        ...state.sessionState,
        panoramaDisplayMode: 'environmentLighting'
      }
    };
    const uiFlags = createUiFlags(state, nextState);
    const renderFlags = createRenderFlags(state, nextState);

    expect(hasUiFlag(uiFlags, ViewerUiInvalidationFlags.ViewerMode)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderImage)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderValueOverlay)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderProbeOverlay)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderRulerOverlay)).toBe(false);
  });

  it('refreshes the sample control and resumes rendering without rebaking resources when its limit changes', () => {
    const initialState = createActiveState();
    const state: ViewerAppState = {
      ...initialState,
      sessionState: {
        ...initialState.sessionState,
        viewerMode: 'panorama',
        panoramaDisplayMode: 'environmentLighting',
        panoramaLightingMethod: 'pathTracing',
        pathTracingMaxSamples: 4
      }
    };
    const nextState: ViewerAppState = {
      ...state, sessionState: { ...state.sessionState, pathTracingMaxSamples: 8 }
    };
    expect(hasUiFlag(createUiFlags(state, nextState), ViewerUiInvalidationFlags.ViewerMode)).toBe(true);
    const flags = createRenderFlags(state, nextState);
    expect(hasRenderFlag(flags, ViewerRenderInvalidationFlags.RenderImage)).toBe(true);
    expect(hasRenderFlag(flags, ViewerRenderInvalidationFlags.ViewerStateReadout)).toBe(true);
    expect(hasRenderFlag(flags, ViewerRenderInvalidationFlags.ResourcePrepare)).toBe(false);
  });

  it('rerenders the environment sphere material without preparing image resources', () => {
    const initialState = createActiveState();
    const state: ViewerAppState = {
      ...initialState,
      sessionState: {
        ...initialState.sessionState,
        viewerMode: 'panorama',
        panoramaDisplayMode: 'environmentLighting'
      }
    };
    const nextState: ViewerAppState = {
      ...state,
      sessionState: {
        ...state.sessionState,
        environmentSphereMaterial: {
          ...state.sessionState.environmentSphereMaterial,
          alpha: 0.35
        }
      }
    };
    const flags = createRenderFlags(state, nextState);

    expect(hasRenderFlag(flags, ViewerRenderInvalidationFlags.ViewerStateReadout)).toBe(true);
    expect(hasRenderFlag(flags, ViewerRenderInvalidationFlags.RenderImage)).toBe(true);
    expect(hasRenderFlag(flags, ViewerRenderInvalidationFlags.ResourcePrepare)).toBe(false);
    expect(hasRenderFlag(flags, ViewerRenderInvalidationFlags.RenderValueOverlay)).toBe(false);
    expect(hasRenderFlag(flags, ViewerRenderInvalidationFlags.RenderProbeOverlay)).toBe(false);
    expect(hasRenderFlag(flags, ViewerRenderInvalidationFlags.RenderRulerOverlay)).toBe(false);
  });

  it('updates exposure controls when only configured EV bounds change', () => {
    const state = createActiveState();
    const nextState = { ...state, exposureRange: { minEv: -20, maxEv: 20 } };
    const selectUiSnapshot = createViewerUiSnapshotSelector();
    expect(selectUiSnapshot(nextState).exposureRange).toEqual({ minEv: -20, maxEv: 20 });
    expect(hasUiFlag(createUiFlags(state, nextState), ViewerUiInvalidationFlags.Exposure)).toBe(true);
    expect(createRenderFlags(state, nextState)).toBe(ViewerRenderInvalidationFlags.None);
  });

  it('exposes auto-fit selection mode through the UI lane only', () => {
    const state = createActiveState();
    const nextState = {
      ...state,
      autoFitImageOnSelect: true
    };
    const selectUiSnapshot = createViewerUiSnapshotSelector();
    const snapshot = selectUiSnapshot(nextState);
    const uiFlags = createUiFlags(state, nextState);

    expect(snapshot.autoFitImageOnSelect).toBe(true);
    expect(hasUiFlag(uiFlags, ViewerUiInvalidationFlags.AutoFitImageOnSelect)).toBe(true);
    expect(createRenderFlags(state, nextState)).toBe(ViewerRenderInvalidationFlags.None);
  });

  it('exposes invalid value warning through UI and image render lanes', () => {
    const state = createActiveState();
    const nextState = {
      ...state,
      invalidValueWarningEnabled: true
    };
    const selectUiSnapshot = createViewerUiSnapshotSelector();
    const snapshot = selectUiSnapshot(nextState);
    const uiFlags = createUiFlags(state, nextState);
    const renderFlags = createRenderFlags(state, nextState);

    expect(snapshot.invalidValueWarningEnabled).toBe(true);
    expect(hasUiFlag(uiFlags, ViewerUiInvalidationFlags.InvalidValueWarning)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderImage)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.ResourcePrepare)).toBe(false);
  });

  it('exposes viewer background through UI and image render lanes only', () => {
    const state = createActiveState();
    const nextState = {
      ...state,
      viewerBackground: 'gray' as const
    };
    const selectUiSnapshot = createViewerUiSnapshotSelector();
    const snapshot = selectUiSnapshot(nextState);
    const uiFlags = createUiFlags(state, nextState);
    const renderFlags = createRenderFlags(state, nextState);

    expect(snapshot.viewerBackground).toBe('gray');
    expect(hasUiFlag(uiFlags, ViewerUiInvalidationFlags.ViewerBackground)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderImage)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.ResourcePrepare)).toBe(false);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderValueOverlay)).toBe(false);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderProbeOverlay)).toBe(false);
  });

  it('exposes ruler visibility through UI and ruler render lanes only', () => {
    const state = createActiveState();
    const nextState = {
      ...state,
      rulersVisible: true
    };
    const selectUiSnapshot = createViewerUiSnapshotSelector();
    const snapshot = selectUiSnapshot(nextState);
    const uiFlags = createUiFlags(state, nextState);
    const renderFlags = createRenderFlags(state, nextState);

    expect(snapshot.rulersVisible).toBe(true);
    expect(hasUiFlag(uiFlags, ViewerUiInvalidationFlags.RulersVisible)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderRulerOverlay)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderImage)).toBe(false);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderValueOverlay)).toBe(false);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderProbeOverlay)).toBe(false);
  });

  it('invalidates UI and all pane-local render passes when the pane layout changes', () => {
    const state = createActiveState();
    const nextState = {
      ...state,
      viewerPaneLayout: splitActiveViewerPane(createSinglePaneLayout(), 'vertical')
    };
    const uiFlags = createUiFlags(state, nextState);
    const renderFlags = createRenderFlags(state, nextState);

    expect(hasUiFlag(uiFlags, ViewerUiInvalidationFlags.ViewerPaneLayout)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.ViewerPaneLayout)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderImage)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderValueOverlay)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderProbeOverlay)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderRulerOverlay)).toBe(true);
  });

  it('exposes auto exposure through UI and render request lanes', () => {
    const state = createActiveState();
    const nextState = {
      ...state,
      autoExposureEnabled: true
    };
    const selectUiSnapshot = createViewerUiSnapshotSelector();
    const snapshot = selectUiSnapshot(nextState);
    const uiFlags = createUiFlags(state, nextState);
    const renderFlags = createRenderFlags(state, nextState);

    expect(snapshot.autoExposureEnabled).toBe(true);
    expect(hasUiFlag(uiFlags, ViewerUiInvalidationFlags.AutoExposure)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.ResourceRequestAutoExposure)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderImage)).toBe(false);
  });

  it('exposes display gamma through UI and image render lanes', () => {
    const state = createActiveState();
    const nextState = {
      ...state,
      sessionState: {
        ...state.sessionState,
        displayGamma: 1.8
      }
    };
    const selectUiSnapshot = createViewerUiSnapshotSelector();
    const snapshot = selectUiSnapshot(nextState);
    const uiFlags = createUiFlags(state, nextState);
    const renderFlags = createRenderFlags(state, nextState);

    expect(snapshot.displayGamma).toBe(1.8);
    expect(hasUiFlag(uiFlags, ViewerUiInvalidationFlags.DisplayGamma)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderImage)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderValueOverlay)).toBe(false);
  });

  it('uses the configured auto exposure percentile in render requests', () => {
    const state = {
      ...createActiveState(),
      autoExposureEnabled: true
    };
    const nextState = {
      ...state,
      autoExposurePercentile: 98.2
    };
    const selectRenderSnapshot = createViewerRenderSnapshotSelector();
    const previousSnapshot = selectRenderSnapshot(state);
    const nextSnapshot = selectRenderSnapshot(nextState);
    const renderFlags = computeViewerRenderInvalidation(previousSnapshot, nextSnapshot);

    expect(previousSnapshot.autoExposureRequest?.percentile).toBe(99.5);
    expect(nextSnapshot.autoExposureRequest?.percentile).toBe(98.2);
    expect(previousSnapshot.autoExposureRequest?.requestKey).toContain('p99.5');
    expect(nextSnapshot.autoExposureRequest?.requestKey).toContain('p98.2');
    expect(previousSnapshot.autoExposureRequest?.requestKey).not.toBe(nextSnapshot.autoExposureRequest?.requestKey);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.ResourceRequestAutoExposure)).toBe(true);
  });

  it('renders preview auto exposure changes without re-requesting auto exposure', () => {
    const state: ViewerAppState = {
      ...createActiveState(),
      autoExposureEnabled: true,
      autoExposureResource: pendingResource('session-1:auto', 3)
    };
    const nextState: ViewerAppState = {
      ...state,
      sessionState: {
        ...state.sessionState,
        exposureEv: -2
      }
    };
    const selectRenderSnapshot = createViewerRenderSnapshotSelector();
    const previousSnapshot = selectRenderSnapshot(state);
    const nextSnapshot = selectRenderSnapshot(nextState);
    const renderFlags = computeViewerRenderInvalidation(previousSnapshot, nextSnapshot);

    expect(previousSnapshot.autoExposureRequest).toEqual(nextSnapshot.autoExposureRequest);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderImage)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.ResourceRequestAutoExposure)).toBe(false);
  });

  it('keeps display selection transitions busy without requesting the full loading overlay', () => {
    const state = createActiveState();
    const selectUiSnapshot = createViewerUiSnapshotSelector();

    const pendingSelection = selectUiSnapshot({
      ...state,
      pendingSelectionTransitionRequestId: 1
    });
    expect(pendingSelection.isDisplayBusy).toBe(true);
    expect(pendingSelection.isDisplayOverlayLoading).toBe(false);

    const pendingColormap = selectUiSnapshot({
      ...state,
      colormapLutResource: pendingResource('2', 2)
    });
    expect(pendingColormap.isDisplayBusy).toBe(true);
    expect(pendingColormap.isDisplayOverlayLoading).toBe(true);

    const pendingAutoExposure = selectUiSnapshot({
      ...state,
      autoExposureResource: pendingResource('auto', 3)
    });
    expect(pendingAutoExposure.isDisplayBusy).toBe(true);
    expect(pendingAutoExposure.isDisplayOverlayLoading).toBe(false);
  });

  it('treats hover-only changes as render-lane probe work', () => {
    const previous = createActiveState();
    const next = {
      ...previous,
      interactionState: {
        ...previous.interactionState,
        hoveredPixel: { ix: 1, iy: 0 }
      }
    };

    const uiFlags = createUiFlags(previous, next);
    const renderFlags = createRenderFlags(previous, next);
    expect(uiFlags).toBe(ViewerUiInvalidationFlags.None);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.ProbeReadout)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderProbeOverlay)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderImage)).toBe(false);
  });

  it('treats view-only changes as render invalidation without rebuilding probe readout', () => {
    const previous = createActiveState();
    const next = {
      ...previous,
      interactionState: {
        ...previous.interactionState,
        view: {
          ...previous.interactionState.view,
          zoom: 2
        }
      }
    };

    const uiFlags = createUiFlags(previous, next);
    const renderFlags = createRenderFlags(previous, next);
    expect(uiFlags).toBe(ViewerUiInvalidationFlags.None);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderImage)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderValueOverlay)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderProbeOverlay)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.ViewerStateReadout)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.ProbeReadout)).toBe(false);
  });

  it('redraws rulers on view-only changes when rulers are enabled', () => {
    const previous = {
      ...createActiveState(),
      rulersVisible: true
    };
    const next = {
      ...previous,
      interactionState: {
        ...previous.interactionState,
        view: {
          ...previous.interactionState.view,
          panX: previous.interactionState.view.panX + 1
        }
      }
    };

    const renderFlags = createRenderFlags(previous, next);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderRulerOverlay)).toBe(true);
  });

  it('treats locked-pixel changes as render-lane probe invalidation', () => {
    const previous = createActiveState();
    const next = {
      ...previous,
      sessionState: {
        ...previous.sessionState,
        lockedPixel: { ix: 1, iy: 0 }
      }
    };

    const renderFlags = createRenderFlags(previous, next);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.ProbeReadout)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderProbeOverlay)).toBe(true);
  });

  it('treats committed ROI changes as readout and overlay invalidation without rerendering the image', () => {
    const previous = createActiveState();
    const next = {
      ...previous,
      sessionState: {
        ...previous.sessionState,
        roi: { x0: 0, y0: 0, x1: 1, y1: 0 }
      }
    };

    const renderFlags = createRenderFlags(previous, next);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RoiReadout)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderProbeOverlay)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderImage)).toBe(false);
  });

  it('keeps ROI readout stable on viewer mode switches', () => {
    const previous = createActiveState();
    previous.sessionState = {
      ...previous.sessionState,
      roi: { x0: 0, y0: 0, x1: 1, y1: 0 }
    };
    const next = {
      ...previous,
      sessionState: {
        ...previous.sessionState,
        viewerMode: 'panorama' as const
      },
      interactionState: createInteractionState({
        ...previous.sessionState,
        viewerMode: 'panorama' as const
      })
    };

    const renderFlags = createRenderFlags(previous, next);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RoiReadout)).toBe(false);
  });

  it('treats draft ROI changes as overlay-only invalidation', () => {
    const previous = createActiveState();
    const next = {
      ...previous,
      interactionState: {
        ...previous.interactionState,
        draftRoi: { x0: 0, y0: 0, x1: 1, y1: 1 }
      }
    };

    const renderFlags = createRenderFlags(previous, next);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RoiReadout)).toBe(false);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderProbeOverlay)).toBe(true);
  });

  it('marks session switches as UI and render invalidation', () => {
    const previous = createActiveState();
    const second = createSession('session-2');
    const next = {
      ...previous,
      sessions: [previous.sessions[0]!, second],
      activeSessionId: second.id,
      sessionState: second.state,
      interactionState: createInteractionState(second.state)
    };

    const uiFlags = createUiFlags(previous, next);
    const renderFlags = createRenderFlags(previous, next);
    expect(hasUiFlag(uiFlags, ViewerUiInvalidationFlags.OpenedImages)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.ResourcePrepare)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderImage)).toBe(true);
  });

  it('marks display-selection changes for RGB group UI and render invalidation', () => {
    const previous = createActiveState();
    const next = {
      ...previous,
      sessionState: {
        ...previous.sessionState,
        displaySelection: createChannelMonoSelection('R')
      }
    };

    const uiFlags = createUiFlags(previous, next);
    const renderFlags = createRenderFlags(previous, next);
    expect(hasUiFlag(uiFlags, ViewerUiInvalidationFlags.RgbGroupOptions)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.ResourcePrepare)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderImage)).toBe(true);
  });

  it('marks 3D mode availability when depth recognition settings change', () => {
    const session = createSession('session-1', createDecodedImage(['R', 'G', 'B', 'Z']));
    const previous = {
      ...createInitialViewerAppState(),
      sessions: [session],
      activeSessionId: session.id,
      sessionState: session.state,
      interactionState: createInteractionState(session.state)
    };
    const next = {
      ...previous,
      channelRecognitionSettings: {
        ...createDefaultChannelRecognitionSettings(),
        'depth.map': false
      }
    };
    const selectUiSnapshot = createViewerUiSnapshotSelector();

    expect(selectUiSnapshot(previous).threeDModeAvailable).toBe(true);
    expect(selectUiSnapshot(next).threeDModeAvailable).toBe(false);
    expect(hasUiFlag(createUiFlags(previous, next), ViewerUiInvalidationFlags.ThreeDModeAvailability)).toBe(true);
  });

  it('keeps channel thumbnails on the committed exposure while live exposure changes', () => {
    const previous = createActiveState();
    const activeSession = previous.sessions[0]!;
    const descriptor = buildChannelViewItems(activeSession.decoded.layers[0]!.channelNames)[0]!;
    const contextKey = serializeChannelThumbnailContextKey(activeSession.id, previous.sessionState.activeLayer, descriptor.selectionKey);
    const previousRequestKey = serializeChannelThumbnailRequestKey({
      sessionId: activeSession.id,
      activeLayer: previous.sessionState.activeLayer,
      selection: descriptor.selection,
      exposureEv: previous.sessionState.channelThumbnailExposureEv,
      displayGamma: previous.sessionState.channelThumbnailDisplayGamma,
      stokesDegreeModulation: previous.sessionState.stokesDegreeModulation,
      stokesAolpDegreeModulationMode: previous.sessionState.stokesAolpDegreeModulationMode
    });
    const uncommittedRequestKey = serializeChannelThumbnailRequestKey({
      sessionId: activeSession.id,
      activeLayer: previous.sessionState.activeLayer,
      selection: descriptor.selection,
      exposureEv: 1,
      displayGamma: previous.sessionState.channelThumbnailDisplayGamma,
      stokesDegreeModulation: previous.sessionState.stokesDegreeModulation,
      stokesAolpDegreeModulationMode: previous.sessionState.stokesAolpDegreeModulationMode
    });
    const pendingState = {
      ...previous,
      channelThumbnailsByRequestKey: {
        [previousRequestKey]: successResource(previousRequestKey, 'thumb-0'),
        [uncommittedRequestKey]: successResource(uncommittedRequestKey, 'thumb-1')
      },
      channelThumbnailLatestRequestKeyByContextKey: {
        [contextKey]: previousRequestKey
      },
      sessionState: {
        ...previous.sessionState,
        exposureEv: 1
      }
    };

    const snapshot = createViewerUiSnapshotSelector()(pendingState);
    const item = snapshot.channelThumbnailItems.find((entry) => entry.selectionKey === descriptor.selectionKey);
    expect(item?.thumbnailDataUrl).toBe('thumb-0');
  });

  it('keeps the previous channel thumbnail visible while a committed exposure thumbnail is pending', () => {
    const previous = createActiveState();
    const activeSession = previous.sessions[0]!;
    const descriptor = buildChannelViewItems(activeSession.decoded.layers[0]!.channelNames)[0]!;
    const contextKey = serializeChannelThumbnailContextKey(activeSession.id, previous.sessionState.activeLayer, descriptor.selectionKey);
    const previousRequestKey = serializeChannelThumbnailRequestKey({
      sessionId: activeSession.id,
      activeLayer: previous.sessionState.activeLayer,
      selection: descriptor.selection,
      exposureEv: previous.sessionState.channelThumbnailExposureEv,
      displayGamma: previous.sessionState.channelThumbnailDisplayGamma,
      stokesDegreeModulation: previous.sessionState.stokesDegreeModulation,
      stokesAolpDegreeModulationMode: previous.sessionState.stokesAolpDegreeModulationMode
    });
    const pendingRequestKey = serializeChannelThumbnailRequestKey({
      sessionId: activeSession.id,
      activeLayer: previous.sessionState.activeLayer,
      selection: descriptor.selection,
      exposureEv: 1,
      displayGamma: previous.sessionState.channelThumbnailDisplayGamma,
      stokesDegreeModulation: previous.sessionState.stokesDegreeModulation,
      stokesAolpDegreeModulationMode: previous.sessionState.stokesAolpDegreeModulationMode
    });
    const pendingState = {
      ...previous,
      channelThumbnailsByRequestKey: {
        [previousRequestKey]: successResource(previousRequestKey, 'thumb-0'),
        [pendingRequestKey]: pendingResource<string | null>(pendingRequestKey, 1)
      },
      channelThumbnailLatestRequestKeyByContextKey: {
        [contextKey]: previousRequestKey
      },
      sessionState: {
        ...previous.sessionState,
        exposureEv: 1,
        channelThumbnailExposureEv: 1
      }
    };

    const snapshot = createViewerUiSnapshotSelector()(pendingState);
    const item = snapshot.channelThumbnailItems.find((entry) => entry.selectionKey === descriptor.selectionKey);
    expect(item?.thumbnailDataUrl).toBe('thumb-0');
  });

  it('marks channel-thumbnail updates as RGB-group UI invalidation', () => {
    const previous = createActiveState();
    const activeSession = previous.sessions[0]!;
    const descriptor = buildChannelViewItems(activeSession.decoded.layers[0]!.channelNames)[0]!;
    const requestKey = serializeChannelThumbnailRequestKey({
      sessionId: activeSession.id,
      activeLayer: previous.sessionState.activeLayer,
      selection: descriptor.selection,
      exposureEv: previous.sessionState.channelThumbnailExposureEv,
      displayGamma: previous.sessionState.channelThumbnailDisplayGamma,
      stokesDegreeModulation: previous.sessionState.stokesDegreeModulation,
      stokesAolpDegreeModulationMode: previous.sessionState.stokesAolpDegreeModulationMode
    });
    const contextKey = serializeChannelThumbnailContextKey(activeSession.id, previous.sessionState.activeLayer, descriptor.selectionKey);
    const next = {
      ...previous,
      channelThumbnailsByRequestKey: {
        [requestKey]: successResource(requestKey, 'thumb-0')
      },
      channelThumbnailLatestRequestKeyByContextKey: {
        [contextKey]: requestKey
      }
    };

    const uiFlags = createUiFlags(previous, next);
    expect(hasUiFlag(uiFlags, ViewerUiInvalidationFlags.RgbGroupOptions)).toBe(true);
  });

  it('marks colormap-load completion as UI gradient and render texture invalidation', () => {
    const previous = {
      ...createActiveState(),
      sessionState: {
        ...createActiveState().sessionState,
        activeColormapId: '0'
      }
    };
    const next = {
      ...previous,
      colormapLutResource: successResource('0', {
        id: '0',
        label: 'Default',
        entryCount: 2,
        rgba8: new Uint8Array([0, 0, 0, 255, 255, 255, 255, 255])
      })
    };

    const uiFlags = createUiFlags(previous, next);
    const renderFlags = createRenderFlags(previous, next);
    expect(hasUiFlag(uiFlags, ViewerUiInvalidationFlags.ColormapGradient)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.ColormapTexture)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderImage)).toBe(false);
  });

  it('marks the stale active colormap texture and gradient dirty when the active lut is missing', () => {
    const previous: ViewerAppState = {
      ...createActiveState(),
      sessionState: {
        ...createActiveState().sessionState,
        activeColormapId: '1'
      },
      colormapLutResource: successResource('1', {
        id: '1',
        label: 'HSV',
        entryCount: 2,
        rgba8: new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255])
      })
    };
    const next: ViewerAppState = {
      ...previous,
      sessionState: {
        ...previous.sessionState,
        activeColormapId: '0'
      }
    };

    const uiFlags = createUiFlags(previous, next);
    const renderFlags = createRenderFlags(previous, next);
    expect(hasUiFlag(uiFlags, ViewerUiInvalidationFlags.ColormapGradient)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.ColormapTexture)).toBe(true);
  });

  it('marks auto-range resolution as colormap-range and image invalidation', () => {
    const previous = {
      ...createActiveState(),
      sessionState: {
        ...createActiveState().sessionState,
        visualizationMode: 'colormap' as const,
        colormapRangeMode: 'alwaysAuto' as const,
        colormapRange: null
      }
    };
    const next = {
      ...previous,
      sessionState: {
        ...previous.sessionState,
        colormapRange: { min: 0, max: 1 }
      },
      displayRangeResource: successResource('session-1:range', { min: 0, max: 1 })
    };

    const uiFlags = createUiFlags(previous, next);
    const renderFlags = createRenderFlags(previous, next);
    expect(hasUiFlag(uiFlags, ViewerUiInvalidationFlags.ColormapRange)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderImage)).toBe(true);
  });

  it('marks active-session reloads as resource and render invalidation even when view state is unchanged', () => {
    const previous = createActiveState();
    const next = createReloadedActiveState(previous, createDecodedImage());

    const renderFlags = createRenderFlags(previous, next);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.ResourcePrepare)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderImage)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderValueOverlay)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderProbeOverlay)).toBe(true);
  });

  it('marks auto-range requests dirty when the active session reloads in colormap mode', () => {
    const previous = {
      ...createActiveState(),
      sessionState: {
        ...createActiveState().sessionState,
        visualizationMode: 'colormap' as const,
        colormapRangeMode: 'alwaysAuto' as const,
        displaySelection: createChannelMonoSelection('R')
      }
    };
    const next = createReloadedActiveState(previous, createDecodedImage(), previous.sessionState);

    const renderFlags = createRenderFlags(previous, next);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.ResourcePrepare)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.ResourceRequestDisplayRange)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderImage)).toBe(true);
  });

  it('marks empty-session transitions as clear-panels and clear-image invalidation', () => {
    const previous = createActiveState();
    const next = {
      ...previous,
      sessions: [],
      activeSessionId: null,
      sessionState: createInitialState(),
      interactionState: createInteractionState(createInitialState())
    };

    const uiFlags = createUiFlags(previous, next);
    const renderFlags = createRenderFlags(previous, next);
    expect(hasUiFlag(uiFlags, ViewerUiInvalidationFlags.ClearPanels)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.ResourceClearImage)).toBe(true);
  });

  it('keeps panel models memoized across committed view-state persistence', () => {
    const state = createActiveState();
    const selectUiSnapshot = createViewerUiSnapshotSelector();
    const before = selectUiSnapshot(state);
    const nextSessionState = {
      ...state.sessionState,
      zoom: 3,
      panX: 4,
      panY: 5
    };
    const next = {
      ...state,
      sessionState: nextSessionState,
      sessions: [{
        ...state.sessions[0]!,
        state: nextSessionState
      }]
    };
    const after = selectUiSnapshot(next);

    expect(after).toBe(before);
    expect(after.openedImageOptions).toBe(before.openedImageOptions);
    expect(after.exportBatchTarget).toBe(before.exportBatchTarget);
    expect(after.layerOptions).toBe(before.layerOptions);
    expect(after.metadata).toBe(before.metadata);
  });

  it('reuses batch channels across selection and order changes and refreshes reloaded layers', () => {
    const select = createViewerUiSnapshotSelector();
    const state = createActiveState();
    const second = createSession('second', createDecodedImage(['R', 'G', 'B', 'Z']));
    state.sessions.push(second);
    const before = select(state);
    const changed = {
      ...state,
      sessionState: { ...state.sessionState, displaySelection: createChannelMonoSelection('R') }
    };
    const after = select(changed);
    expect(after.exportBatchTarget).toEqual(buildExportBatchTarget(changed));
    expect(after.exportBatchTarget?.files[0].channels).toBe(before.exportBatchTarget?.files[0].channels);
    expect(hasUiFlag(computeViewerUiInvalidation(before, after), ViewerUiInvalidationFlags.ExportBatchTarget)).toBe(true);

    const reordered = {
      ...changed,
      sessions: [
        { ...second, state: { ...second.state, displaySelection: createChannelMonoSelection('Z') } },
        state.sessions[0]
      ]
    };
    const moved = select(reordered);
    expect(moved.exportBatchTarget).toEqual(buildExportBatchTarget(reordered));
    expect(moved.exportBatchTarget?.files[0].channels).toBe(before.exportBatchTarget?.files[1].channels);
    const reloaded = {
      ...reordered,
      sessions: [{ ...second, decoded: createDecodedImage(['Y']) }, state.sessions[0]]
    };
    expect(select(reloaded).exportBatchTarget).toEqual(buildExportBatchTarget(reloaded));
    expect(select(createInitialViewerAppState()).exportBatchTarget).toBeNull();
  });

  it('invalidates batch channels for recognition settings, name rules and Stokes visibility', () => {
    const select = createViewerUiSnapshotSelector();
    const state = createActiveState();
    state.sessions.push(createSession('stokes', createDecodedImage(['S0', 'S1', 'S2', 'S3'])));
    const before = select(state);
    const disabled = {
      ...state,
      channelRecognitionSettings: { ...state.channelRecognitionSettings, 'component.rgb': false }
    };
    expect(select(disabled).exportBatchTarget).toEqual(buildExportBatchTarget(disabled));
    expect(select(disabled).exportBatchTarget).not.toBe(before.exportBatchTarget);

    select(state);
    const renamed = {
      ...state,
      channelRecognitionNameRules: {
        ...state.channelRecognitionNameRules,
        'component.rgb': { pattern: '^(?:(?<r>Red)|(?<g>Green)|(?<b>Blue)|(?<a>Alpha))$' }
      }
    };
    expect(select(renamed).exportBatchTarget).toEqual(buildExportBatchTarget(renamed));
    expect(select(renamed).exportBatchTarget).not.toEqual(before.exportBatchTarget);

    select(state);
    const hidden = {
      ...state,
      stokesParameterVisibility: { ...state.stokesParameterVisibility, aolp: false }
    };
    expect(select(hidden).exportBatchTarget).toEqual(buildExportBatchTarget(hidden));
    expect(select(hidden).exportBatchTarget).not.toEqual(before.exportBatchTarget);
  });

  it('updates shared labels and effective layers while ignoring thumbnail-only batch changes', () => {
    const select = createViewerUiSnapshotSelector();
    const state = createActiveState();
    const session = state.sessions[0];
    session.source = { kind: 'url', url: '/a/frame.exr' };
    session.decoded.layers.push(createLayerFromChannels({ Z: [1, 2] }, 'depth'));
    const before = select(state);
    const pending = {
      ...state,
      pendingOpenedImages: [{
        id: 'pending',
        filename: 'frame.exr',
        displayName: 'frame.exr',
        source: { kind: 'url' as const, url: '/b/frame.exr' },
        fileSizeBytes: 10
      }]
    };
    const reserved = select(pending);
    expect(reserved.exportBatchTarget?.files).toHaveLength(1);
    expect(reserved.exportBatchTarget?.files[0].label).toBe('a/frame.exr');
    expect(reserved.exportBatchTarget?.files[0].channels).toBe(before.exportBatchTarget?.files[0].channels);
    const thumbnail = select({
      ...pending,
      thumbnailsBySessionId: { [session.id]: successResource(session.id, 'new-thumbnail') }
    });
    expect(thumbnail.openedImageOptions[0].thumbnailDataUrl).toBe('new-thumbnail');
    expect(thumbnail.exportBatchTarget).toBe(reserved.exportBatchTarget);
    const depth = { ...state, sessionState: { ...state.sessionState, activeLayer: 1 } };
    expect(select(depth).exportBatchTarget).toEqual(buildExportBatchTarget(depth));
    expect(select(depth).exportBatchTarget?.files[0].activeLayer).toBe(1);
  });

  it('keeps probe readout memoized across pure view changes', () => {
    const state = createActiveState();
    const selectRenderSnapshot = createViewerRenderSnapshotSelector();
    const before = selectRenderSnapshot(state);
    const after = selectRenderSnapshot({
      ...state,
      interactionState: {
        ...state.interactionState,
        view: {
          ...state.interactionState.view,
          zoom: 2
        }
      }
    });

    expect(after.probeReadout).toBe(before.probeReadout);
    expect(after.renderState).not.toBe(before.renderState);
  });

  it('invalidates the spectral readout when switching into 3D mode changes the active spectral pixel', () => {
    const decoded: DecodedExrImage = {
      width: 2,
      height: 1,
      layers: [createLayerFromChannels({
        '400nm': [0.1, 0.2],
        '500nm': [1.1, 1.2],
        Z: [1, 0]
      }, 'spectral-depth')]
    };
    const sessionState = {
      ...buildViewerStateForLayer(createInitialState(), decoded, 0),
      displaySelection: createChannelMonoSelection('400nm')
    };
    const session = createSession('session-1', decoded);
    const state: ViewerAppState = {
      ...createInitialViewerAppState(),
      sessions: [{ ...session, state: sessionState }],
      activeSessionId: session.id,
      sessionState,
      interactionState: {
        ...createInteractionState(sessionState),
        hoveredPixel: { ix: 1, iy: 0 }
      }
    };
    const nextSessionState = {
      ...sessionState,
      viewerMode: '3d' as const,
      depthChannel: 'Z'
    };
    const next: ViewerAppState = {
      ...state,
      sessionState: nextSessionState,
      interactionState: {
        ...createInteractionState(nextSessionState),
        hoveredPixel: { ix: 1, iy: 0 }
      }
    };

    const renderFlags = createRenderFlags(state, next);

    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.SpectralReadout)).toBe(true);
  });

  it('invalidates the spectral readout when the depth channel changes', () => {
    const decoded: DecodedExrImage = {
      width: 2,
      height: 1,
      layers: [createLayerFromChannels({
        '400nm': [0.1, 0.2],
        '500nm': [1.1, 1.2],
        Z: [1, 0],
        'depth.Z': [1, 2]
      }, 'spectral-depth')]
    };
    const sessionState = {
      ...buildViewerStateForLayer(createInitialState(), decoded, 0),
      viewerMode: '3d' as const,
      displaySelection: createChannelMonoSelection('400nm'),
      depthChannel: 'depth.Z'
    };
    const session = createSession('session-1', decoded);
    const state: ViewerAppState = {
      ...createInitialViewerAppState(),
      sessions: [{ ...session, state: sessionState }],
      activeSessionId: session.id,
      sessionState,
      interactionState: {
        ...createInteractionState(sessionState),
        hoveredPixel: { ix: 1, iy: 0 }
      }
    };
    const next: ViewerAppState = {
      ...state,
      sessionState: {
        ...sessionState,
        depthChannel: 'Z'
      }
    };

    const renderFlags = createRenderFlags(state, next);

    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.SpectralReadout)).toBe(true);
  });

  it('invalidates the spectral readout when depth recognition settings change', () => {
    const decoded: DecodedExrImage = {
      width: 2,
      height: 1,
      layers: [createLayerFromChannels({
        '400nm': [0.1, 0.2],
        '500nm': [1.1, 1.2],
        Z: [1, 2]
      }, 'spectral-depth')]
    };
    const sessionState = {
      ...buildViewerStateForLayer(createInitialState(), decoded, 0),
      viewerMode: '3d' as const,
      displaySelection: createChannelMonoSelection('400nm'),
      depthChannel: 'Z'
    };
    const session = createSession('session-1', decoded);
    const channelRecognitionSettings = createDefaultChannelRecognitionSettings();
    const nextChannelRecognitionSettings = {
      ...channelRecognitionSettings,
      'depth.map': false
    };
    const state: ViewerAppState = {
      ...createInitialViewerAppState(),
      sessions: [{ ...session, state: sessionState }],
      activeSessionId: session.id,
      sessionState,
      channelRecognitionSettings,
      interactionState: {
        ...createInteractionState(sessionState),
        hoveredPixel: { ix: 1, iy: 0 }
      }
    };
    const next: ViewerAppState = {
      ...state,
      channelRecognitionSettings: nextChannelRecognitionSettings
    };

    const renderFlags = createRenderFlags(state, next);

    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.SpectralReadout)).toBe(true);
  });

  it('invalidates the spectral readout when saved Stokes plot defaults change', () => {
    const decoded: DecodedExrImage = {
      width: 2,
      height: 1,
      layers: [createLayerFromChannels({
        'S0.400nm': [2, 2],
        'S1.400nm': [-1, -1],
        'S2.400nm': [0, 0],
        'S3.400nm': [0, 0],
        'S0.500nm': [4, 4],
        'S1.500nm': [1, 1],
        'S2.500nm': [0, 0],
        'S3.500nm': [0, 0]
      }, 'spectral-stokes')]
    };
    const sessionState = {
      ...buildViewerStateForLayer(createInitialState(), decoded, 0),
      displaySelection: createStokesSelection('s1_over_s0', 'stokesScalar', null, '500nm')
    };
    const session = createSession('session-1', decoded);
    const state: ViewerAppState = {
      ...createInitialViewerAppState(),
      sessions: [{ ...session, state: sessionState }],
      activeSessionId: session.id,
      sessionState,
      interactionState: createInteractionState(sessionState)
    };
    const next: ViewerAppState = {
      ...state,
      stokesColormapDefaults: {
        ...state.stokesColormapDefaults,
        normalized: {
          ...state.stokesColormapDefaults.normalized,
          range: { min: -0.5, max: 0.5 },
          zeroCentered: false
        }
      }
    };

    const renderFlags = createRenderFlags(state, next);

    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.SpectralReadout)).toBe(true);
    expect(hasRenderFlag(renderFlags, ViewerRenderInvalidationFlags.RenderImage)).toBe(false);
  });
});
