import {
  DepthProbeProjectionCache,
  resolveDepthSourceForLayer
} from '../../depth';
import {
  createAdaptiveDepthPointBudgetResolver,
  type DepthPointBudgetResolver
} from '../../depth-point-budget';
import {
  computeFitView,
  isFitViewForViewport,
  preserveImagePanOnViewportChange,
  readElementClientRect,
  type ViewportClientRect
} from '../../interaction/image-geometry';
import { resolveDisplayImageSize } from '../../display-size';
import { ViewerInteraction } from '../../interaction/viewer-interaction';
import { computeViewerPaneRects, isSingleViewerPaneLayout } from '../../viewer-pane-layout';
import { mergeRenderState } from '../../view-state';
import { resolveRulerFitInsets } from '../../ruler-layout';
import { createViewerRenderSnapshotSelector } from '../viewer-app-render';
import { renderPaneSources } from '../viewer-app-render-effects';
import type { RenderCacheService } from '../../services/render-cache-service';
import { selectActiveSession } from '../viewer-app-selectors';
import { ViewerAppCore } from '../viewer-app-core';
import type { ViewerInteractionCoordinator } from '../../interaction-coordinator';
import type { ViewerViewState, ViewportInfo } from '../../types';
import type { ViewerRuntimeUi } from '../../ui/viewer-runtime-ui';
import type { WebGlExrRenderer } from '../../renderer';

interface CreateViewerInteractionArgs {
  core: ViewerAppCore;
  ui: ViewerRuntimeUi;
  interactionCoordinator: ViewerInteractionCoordinator;
  depthPointBudgetResolver?: DepthPointBudgetResolver;
}

interface InitializeViewportLifecycleArgs {
  core: ViewerAppCore;
  ui: ViewerRuntimeUi;
  renderer: WebGlExrRenderer;
  renderCache: RenderCacheService;
  interactionCoordinator: ViewerInteractionCoordinator;
  onRenderCurrentView?: () => void;
  isDisposed: () => boolean;
}

export function createViewerInteraction({
  core,
  ui,
  interactionCoordinator,
  depthPointBudgetResolver = createAdaptiveDepthPointBudgetResolver()
}: CreateViewerInteractionArgs): ViewerInteraction {
  const depthProbeProjectionCache = new DepthProbeProjectionCache();
  return new ViewerInteraction(ui.viewerContainer, {
    getState: () => {
      const state = core.getState();
      return mergeRenderState(state.sessionState, interactionCoordinator.getState(), {
        viewerBackground: state.viewerBackground,
        maskInvalidStokesVectors: state.maskInvalidStokesVectors,
        spectralRgbGroupingEnabled: state.spectralRgbGroupingEnabled,
        channelRecognitionSettings: state.channelRecognitionSettings,
        channelRecognitionNameRules: state.channelRecognitionNameRules,
        invalidValueWarningEnabled: state.invalidValueWarningEnabled
      });
    },
    getViewport: () => ui.getActiveViewerPane().viewport,
    getActivePane: () => ui.getActiveViewerPane(),
    resolvePaneAtPoint: (point) => ui.resolveViewerPaneAtPoint(point),
    onActivePaneChange: (path) => {
      core.dispatch({
        type: 'viewerPaneActivated',
        path
      });
    },
    getImageSize: () => {
      const appState = core.getState();
      const activeSession = selectActiveSession(appState);
      if (!activeSession) {
        return null;
      }

      return resolveDisplayImageSize(
        activeSession.decoded.width,
        activeSession.decoded.height,
        appState.sessionState.displaySelection
      );
    },
    resolveDepthProbePixel: (point, state, viewport) => {
      if (ui.probeEnabled === false) {
        return null;
      }
      if (state.viewerMode !== '3d') {
        return null;
      }

      const appState = core.getState();
      const activeSession = selectActiveSession(appState);
      const activeLayer = activeSession?.decoded.layers[state.activeLayer] ?? null;
      if (!activeSession || !activeLayer) {
        return null;
      }

      const depthSource = resolveDepthSourceForLayer(
        activeLayer.channelNames,
        state.depthChannel,
        {
          allowArbitraryZSuffix: true,
          channelRecognitionSettings: appState.channelRecognitionSettings,
          channelRecognitionNameRules: appState.channelRecognitionNameRules
        }
      );
      return depthProbeProjectionCache.pick(point, {
        layer: activeLayer,
        width: activeSession.decoded.width,
        height: activeSession.decoded.height,
        source: depthSource,
        viewport,
        depthFocalLengthPx: state.depthFocalLengthPx,
        depthYawDeg: state.depthYawDeg,
        depthPitchDeg: state.depthPitchDeg,
        depthZoom: state.depthZoom,
        depthTargetX: state.depthTargetX,
        depthTargetY: state.depthTargetY,
        depthTargetZ: state.depthTargetZ,
        depthPointSizePx: state.depthPointSizePx,
        maxPoints: depthPointBudgetResolver({
          ...viewport,
          pointSizePx: state.depthPointSizePx
        })
      });
    },
    onViewChange: (next) => {
      interactionCoordinator.enqueueViewPatch(next);
    },
    onHoverPixel: (pixel) => {
      interactionCoordinator.enqueueHoverPixel(pixel);
    },
    onToggleLockPixel: (pixel) => {
      core.dispatch({
        type: 'lockedPixelToggled',
        pixel
      });
    },
    isProbeEnabled: () => ui.probeEnabled !== false,
    isRoiMeasurementActive: () => ui.roiMeasurementActive === true,
    onDraftRoi: (roi) => {
      interactionCoordinator.enqueueDraftRoi(roi);
    },
    onCommitRoi: (roi) => {
      core.dispatch({
        type: 'roiSet',
        roi
      });
      ui.finishRoiMeasurement?.();
    },
    onRoiInteractionState: (state) => {
      interactionCoordinator.enqueueRoiInteractionState(state);
    },
    getScreenshotSelection: () => ui.getScreenshotSelectionInteractionState(),
    onScreenshotSelectionRectChange: (update) => {
      ui.setScreenshotSelectionRect(update.rect, {
        squareSnapped: update.squareSnapped,
        snapGuide: update.snapGuide
      });
    },
    onScreenshotSelectionActiveRegionChange: (regionId) => {
      ui.setScreenshotSelectionActiveRegion(regionId);
    },
    onScreenshotSelectionHandleHover: (handle) => {
      ui.setScreenshotSelectionHandle(handle);
    },
    onScreenshotSelectionResizeActiveChange: (active) => {
      ui.setScreenshotSelectionResizeActive(active);
    },
    onScreenshotSelectionSquareSnapChange: (active) => {
      ui.setScreenshotSelectionSquareSnapActive(active);
    },
    onScreenshotSelectionSnapGuideChange: (guide) => {
      ui.setScreenshotSelectionSnapGuide(guide);
    }
  });
}

export function initializeViewportLifecycle({
  core,
  ui,
  renderer,
  renderCache,
  interactionCoordinator,
  onRenderCurrentView,
  isDisposed
}: InitializeViewportLifecycleArgs): { disconnect(): void } {
  let previousViewport: ViewportClientRect | null = null;
  let renderedPixelRatio = readDevicePixelRatio();

  const renderCurrentView = (): void => {
    const state = core.getState();
    if (!isSingleViewerPaneLayout(state.viewerPaneLayout) && state.activeSessionId) {
      // A resize clears all GL surfaces, including panes with their own source.
      const snapshot = createViewerRenderSnapshotSelector()(state);
      renderPaneSources(renderer, renderCache, ui.getViewerPaneRenderInfos(), snapshot.paneRenderSources);
    } else if (selectActiveSession(state)) {
      renderer.render(mergeRenderState(state.sessionState, interactionCoordinator.getState(), {
        viewerBackground: state.viewerBackground,
        maskInvalidStokesVectors: state.maskInvalidStokesVectors,
        spectralRgbGroupingEnabled: state.spectralRgbGroupingEnabled,
        channelRecognitionSettings: state.channelRecognitionSettings,
        channelRecognitionNameRules: state.channelRecognitionNameRules,
        invalidValueWarningEnabled: state.invalidValueWarningEnabled
      }));
    } else {
      renderer.clearImage();
    }
    onRenderCurrentView?.();
  };

  const resizeViewport = (): void => {
    if (isDisposed()) {
      return;
    }

    const rect = readViewportClientRect(ui.viewerContainer);
    const interactionState = interactionCoordinator.getState();
    const state = core.getState();
    const activeSession = selectActiveSession(state);
    const fitInsets = resolveRulerFitInsets(state.rulersVisible);
    ui.setViewerViewportRect(rect);
    const activePaneClientRect = resolveActivePaneClientRect(ui, rect);
    if (previousViewport && state.sessionState.viewerMode === 'image') {
      // The layout may have changed since the last ResizeObserver delivery.
      const oldPane = computeViewerPaneRects(state.viewerPaneLayout, previousViewport).find(pane => pane.active)!;
      const previousActivePaneClientRect = {
        left: previousViewport.left + oldPane.rect.x,
        top: previousViewport.top + oldPane.rect.y,
        width: oldPane.rect.width,
        height: oldPane.rect.height
      };
      const displaySize = activeSession
        ? resolveDisplayImageSize(
            activeSession.decoded.width,
            activeSession.decoded.height,
            state.sessionState.displaySelection
          )
        : null;
      const nextViewPatch = activeSession && displaySize && isFitViewForViewport(
        interactionState.view,
        viewportInfoFromClientRect(previousActivePaneClientRect),
        displaySize.width,
        displaySize.height,
        fitInsets
      )
        ? computeFitView(
            viewportInfoFromClientRect(activePaneClientRect),
            displaySize.width,
            displaySize.height,
            fitInsets
          )
        : !isSingleViewerPaneLayout(state.viewerPaneLayout)
          ? {}
          : preserveImagePanOnViewportChange(interactionState.view, previousActivePaneClientRect, activePaneClientRect);
      if (hasImageViewPatchChanged(interactionState.view, nextViewPatch)) {
        interactionCoordinator.enqueueViewPatch(nextViewPatch);
      }
    }
    previousViewport = rect;
    renderer.resize(rect.width, rect.height, rect.left, rect.top);
    renderer.setViewerPanes(ui.getViewerPaneRenderInfos());
    renderCurrentView();
    renderedPixelRatio = readDevicePixelRatio();
  };

  const resizeObserver = new ResizeObserver(resizeViewport);
  const handleOutputScaleChange = (): void => {
    if (readDevicePixelRatio() !== renderedPixelRatio) {
      resizeViewport();
    }
  };

  resizeObserver.observe(ui.viewerContainer);
  window.addEventListener('resize', handleOutputScaleChange);

  const rect = readViewportClientRect(ui.viewerContainer);
  ui.setViewerViewportRect(rect);
  previousViewport = rect;
  renderer.resize(rect.width, rect.height, rect.left, rect.top);
  renderer.setViewerPanes(ui.getViewerPaneRenderInfos());
  renderCurrentView();

  return {
    disconnect: () => {
      window.removeEventListener('resize', handleOutputScaleChange);
      resizeObserver.disconnect();
    }
  };
}

function readDevicePixelRatio(): number {
  return Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0
    ? window.devicePixelRatio
    : 1;
}

function resolveActivePaneClientRect(ui: ViewerRuntimeUi, containerRect: ViewportClientRect): ViewportClientRect {
  const activePane = ui.getActiveViewerPane();
  return {
    left: containerRect.left + activePane.rect.x,
    top: containerRect.top + activePane.rect.y,
    width: activePane.rect.width,
    height: activePane.rect.height
  };
}

export function readViewportClientRect(element: HTMLElement): ViewportClientRect {
  return readElementClientRect(element);
}

function viewportInfoFromClientRect(rect: ViewportClientRect): ViewportInfo {
  return {
    width: Math.max(1, Math.floor(rect.width)),
    height: Math.max(1, Math.floor(rect.height))
  };
}

function hasImageViewPatchChanged(
  current: Pick<ViewerViewState, 'zoom' | 'panX' | 'panY'>,
  patch: Partial<Pick<ViewerViewState, 'zoom' | 'panX' | 'panY'>>
): boolean {
  return (
    (patch.zoom !== undefined && patch.zoom !== current.zoom) ||
    (patch.panX !== undefined && patch.panX !== current.panX) ||
    (patch.panY !== undefined && patch.panY !== current.panY)
  );
}
