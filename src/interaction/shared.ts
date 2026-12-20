import type { ImagePixel, ViewerRoiInteractionState, ViewerState, ViewportInfo, ViewportRect } from '../types';
import type { ViewerPanePath, ViewerPaneRenderInfo } from '../viewer-pane-layout';
import type {
  ScreenshotSelectionDragUpdate,
  ScreenshotSelectionHandle,
  ScreenshotSelectionSnapGuide
} from './screenshot-selection';

export interface ImageSize {
  width: number;
  height: number;
}

export interface PointerPosition {
  x: number;
  y: number;
}

export type DepthProbePixelResolver = (
  point: PointerPosition,
  state: ViewerState,
  viewport: ViewportInfo
) => ImagePixel | null;

export interface ScreenshotSelectionInteractionRegion {
  id: string;
  rect: ViewportRect;
}

export interface ScreenshotSelectionInteractionState {
  active: boolean;
  rect: ViewportRect | null;
  activeRegionId?: string | null;
  regions?: ScreenshotSelectionInteractionRegion[];
}

export interface InteractionCallbacks {
  getState: () => ViewerState;
  getViewport: () => ViewportInfo;
  getActivePane?: () => ViewerPaneRenderInfo;
  resolvePaneAtPoint?: (point: PointerPosition) => ViewerPaneRenderInfo | null;
  onActivePaneChange?: (path: ViewerPanePath) => void;
  getImageSize: () => ImageSize | null;
  resolveDepthProbePixel?: DepthProbePixelResolver;
  onViewChange: (
    next: Partial<Pick<
      ViewerState,
      | 'zoom'
      | 'panX'
      | 'panY'
      | 'panoramaYawDeg'
      | 'panoramaPitchDeg'
      | 'panoramaHfovDeg'
      | 'depthYawDeg'
      | 'depthPitchDeg'
      | 'depthZoom'
      | 'depthTargetX'
      | 'depthTargetY'
      | 'depthTargetZ'
    >>
  ) => void;
  onHoverPixel: (pixel: ImagePixel | null) => void;
  onToggleLockPixel: (pixel: ImagePixel | null) => void;
  isProbeEnabled?: () => boolean;
  isRoiMeasurementActive?: () => boolean;
  onDraftRoi: (roi: ViewerState['draftRoi']) => void;
  onCommitRoi: (roi: ViewerState['roi']) => void;
  onRoiInteractionState?: (state: ViewerRoiInteractionState) => void;
  getScreenshotSelection?: () => ScreenshotSelectionInteractionState;
  onScreenshotSelectionRectChange?: (update: ScreenshotSelectionDragUpdate) => void;
  onScreenshotSelectionActiveRegionChange?: (regionId: string) => void;
  onScreenshotSelectionHandleHover?: (handle: ScreenshotSelectionHandle | null) => void;
  onScreenshotSelectionResizeActiveChange?: (active: boolean) => void;
  onScreenshotSelectionSquareSnapChange?: (active: boolean) => void;
  onScreenshotSelectionSnapGuideChange?: (guide: ScreenshotSelectionSnapGuide) => void;
}

export interface InteractionDependencies {
  scheduleFrame?: (callback: FrameRequestCallback) => number;
  cancelFrame?: (id: number) => void;
}
