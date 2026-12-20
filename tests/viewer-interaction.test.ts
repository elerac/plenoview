// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { screenToImage } from '../src/interaction/image-geometry';
import { getPanoramaVerticalFovDeg, screenToPanoramaPixel } from '../src/interaction/panorama-geometry';
import { ViewerInteraction } from '../src/interaction/viewer-interaction';
import { createChannelRgbSelection, createViewerState } from './helpers/state-fixtures';
import type { ImagePixel, ViewerState, ViewportInfo } from '../src/types';
import type { ViewerPaneRenderInfo } from '../src/viewer-pane-layout';

const activeInteractions: ViewerInteraction[] = [];

afterEach(() => {
  for (const interaction of activeInteractions.splice(0)) {
    interaction.destroy();
  }
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('viewer interaction roi gestures', () => {
  it('keeps plain drag for panning', () => {
    const harness = createHarness();

    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 50, clientY: 50 });
    dispatchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 70, clientY: 50 });
    dispatchPointer(harness.element, 'pointerup', { pointerId: 1, clientX: 70, clientY: 50 });

    expect(harness.onViewChange).toHaveBeenCalled();
    expect(harness.onDraftRoi).not.toHaveBeenCalled();
    expect(harness.onCommitRoi).not.toHaveBeenCalled();
  });

  it('does not lock a pixel after a slow drag made of single-pixel moves', () => {
    const harness = createHarness();
    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 50, clientY: 50 });
    for (let x = 51; x <= 55; x++) {
      dispatchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: x, clientY: 50 });
    }
    dispatchPointer(harness.element, 'pointerup', { pointerId: 1, clientX: 55, clientY: 50 });
    expect(harness.onViewChange).toHaveBeenCalled();
    expect(harness.onToggleLockPixel).not.toHaveBeenCalled();
  });

  it('keeps plain click for probe lock toggling', () => {
    const harness = createHarness();

    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 50, clientY: 50 });
    dispatchPointer(harness.element, 'pointerup', { pointerId: 1, clientX: 50, clientY: 50 });

    expect(harness.onToggleLockPixel).toHaveBeenCalledWith({ ix: 5, iy: 5 });
    expect(harness.onDraftRoi).not.toHaveBeenCalled();
    expect(harness.onCommitRoi).not.toHaveBeenCalled();
  });

  it('cancels a stale mouse drag when the pointer returns with its button released', () => {
    const harness = createHarness();

    dispatchPointer(harness.element, 'pointerdown', {
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 50,
      clientY: 50
    });
    dispatchPointer(harness.element, 'pointermove', {
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 60,
      clientY: 50
    });
    expect(harness.onViewChange).toHaveBeenCalled();

    harness.onViewChange.mockClear();
    dispatchPointer(harness.element, 'pointermove', {
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 0,
      clientX: 80,
      clientY: 50
    });
    dispatchPointer(harness.element, 'pointermove', {
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 0,
      clientX: 90,
      clientY: 50
    });

    expect(harness.onViewChange).not.toHaveBeenCalled();
    expect(harness.onToggleLockPixel).not.toHaveBeenCalled();

    dispatchPointer(harness.element, 'pointerdown', {
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 50,
      clientY: 50
    });
    dispatchPointer(harness.element, 'pointerup', {
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 0,
      clientX: 50,
      clientY: 50
    });

    expect(harness.onToggleLockPixel).toHaveBeenCalledTimes(1);
  });

  it('cancels an unfinished ROI drag when the app window loses focus', () => {
    const harness = createHarness();

    dispatchPointer(harness.element, 'pointerdown', {
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 50,
      clientY: 50,
      shiftKey: true
    });
    expect(harness.onDraftRoi).toHaveBeenLastCalledWith({ x0: 5, y0: 5, x1: 5, y1: 5 });

    window.dispatchEvent(new Event('blur'));

    expect(harness.onDraftRoi).toHaveBeenLastCalledWith(null);
    dispatchPointer(harness.element, 'pointermove', {
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 0,
      clientX: 80,
      clientY: 70,
      shiftKey: true
    });
    expect(harness.onCommitRoi).not.toHaveBeenCalled();
  });

  it('skips probe hover, lock, and depth resolution when probes are disabled', () => {
    const resolveDepthProbePixel = vi.fn(() => ({ ix: 1, iy: 0 }));
    const harness = createHarness({
      viewerMode: '3d'
    }, {
      probeEnabled: false,
      resolveDepthProbePixel
    });

    dispatchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 50, clientY: 50 });
    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 50, clientY: 50 });
    dispatchPointer(harness.element, 'pointerup', { pointerId: 1, clientX: 50, clientY: 50 });
    dispatchWheel(harness.element, { clientX: 50, clientY: 50, deltaY: -100 });
    harness.interaction.handleViewerKeyboardNavigation('right');

    expect(harness.onViewChange).toHaveBeenCalled();
    expect(resolveDepthProbePixel).not.toHaveBeenCalled();
    expect(harness.onHoverPixel).not.toHaveBeenCalled();
    expect(harness.onToggleLockPixel).not.toHaveBeenCalled();
  });

  it('uses the first click to activate a pane and the next to lock a pane-local pixel', () => {
    const harness = createHarness({}, {
      viewport: { width: 50, height: 100 },
      panes: [
        {
          path: [0],
          rect: { x: 0, y: 0, width: 50, height: 100 }
        },
        {
          path: [1],
          rect: { x: 50, y: 0, width: 50, height: 100 }
        }
      ],
      activePanePath: [0]
    });

    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 75, clientY: 50 });
    dispatchPointer(harness.element, 'pointerup', { pointerId: 1, clientX: 75, clientY: 50 });

    expect(harness.onActivePaneChange).toHaveBeenCalledWith([1]);
    expect(harness.onToggleLockPixel).not.toHaveBeenCalled();
    expect(harness.onHoverPixel).toHaveBeenLastCalledWith({ ix: 5, iy: 5 });
    dispatchPointer(harness.element, 'pointerdown', { pointerId: 2, clientX: 75, clientY: 50 });
    dispatchPointer(harness.element, 'pointerup', { pointerId: 2, clientX: 75, clientY: 50 });
    expect(harness.onActivePaneChange).toHaveBeenCalledTimes(1);
    expect(harness.onToggleLockPixel).toHaveBeenCalledWith({ ix: 5, iy: 5 });
  });

  it('maps the first content point past a transformed client border to pane origin', () => {
    const resolveDepthProbePixel = vi.fn(() => ({ ix: 0, iy: 0 }));
    const harness = createHarness({
      viewerMode: '3d'
    }, {
      resolveDepthProbePixel
    });
    Object.defineProperties(harness.element, {
      getBoundingClientRect: {
        configurable: true,
        value: () => ({
          left: 0,
          top: 0,
          width: 204,
          height: 204,
          right: 204,
          bottom: 204,
          x: 0,
          y: 0,
          toJSON: () => ({})
        })
      },
      offsetWidth: { configurable: true, value: 102 },
      offsetHeight: { configurable: true, value: 102 },
      clientLeft: { configurable: true, value: 1 },
      clientTop: { configurable: true, value: 1 }
    });

    dispatchPointer(harness.element, 'pointermove', {
      pointerId: 1,
      clientX: 2,
      clientY: 2
    });

    expect(resolveDepthProbePixel).toHaveBeenCalledWith(
      { x: 0, y: 0 },
      expect.objectContaining({ viewerMode: '3d' }),
      { width: 100, height: 100 }
    );
  });

  it('keeps the active pane on hover and zooms the pane under the wheel', () => {
    const harness = createHarness({}, {
      viewport: { width: 50, height: 100 },
      panes: [
        {
          path: [0],
          rect: { x: 0, y: 0, width: 50, height: 100 }
        },
        {
          path: [1],
          rect: { x: 50, y: 0, width: 50, height: 100 }
        }
      ],
      activePanePath: [0]
    });

    dispatchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 75, clientY: 50 });
    expect(harness.onActivePaneChange).not.toHaveBeenCalled();
    expect(harness.onHoverPixel).toHaveBeenLastCalledWith(null);
    expect(harness.onViewChange).not.toHaveBeenCalled();

    dispatchWheel(harness.element, { clientX: 75, clientY: 50, deltaY: 100 });
    expect(harness.onActivePaneChange).toHaveBeenCalledTimes(1);
    expect(harness.onActivePaneChange).toHaveBeenCalledWith([1]);
    expect(harness.onViewChange).toHaveBeenCalledTimes(1);
    expect(harness.getState().zoom).toBeLessThan(10);
    expect(harness.getState().panX).toBe(5);
    expect(harness.onHoverPixel).toHaveBeenLastCalledWith({ ix: 5, iy: 5 });
    expect(harness.onToggleLockPixel).not.toHaveBeenCalled();
  });

  it('pans an inactive pane immediately and retains the drag when crossing the divider', () => {
    const harness = createHarness({}, {
      panes: [
        { path: [0], rect: { x: 0, y: 0, width: 50, height: 100 } },
        { path: [1], rect: { x: 50, y: 0, width: 50, height: 100 } }
      ]
    });
    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 75, clientY: 50 });
    dispatchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 35, clientY: 50 });
    dispatchPointer(harness.element, 'pointerup', { pointerId: 1, clientX: 35, clientY: 50 });
    expect(harness.onActivePaneChange).toHaveBeenCalledTimes(1);
    expect(harness.onActivePaneChange).toHaveBeenCalledWith([1]);
    expect(harness.getState().panX).toBe(9);
    expect(harness.onToggleLockPixel).not.toHaveBeenCalled();
  });

  it('ignores pointer and wheel input from pane controls and menus', () => {
    const harness = createHarness({}, {
      panes: [
        { path: [0], rect: { x: 0, y: 0, width: 50, height: 100 } },
        { path: [1], rect: { x: 50, y: 0, width: 50, height: 100 } }
      ]
    });
    for (const className of ['viewer-pane-overlay', 'viewer-actions', 'viewer-context-menu']) {
      const control = document.createElement('div');
      control.className = className;
      const button = document.createElement('button');
      control.append(button);
      harness.element.append(control);
      dispatchPointer(button, 'pointerdown', { pointerId: 1, clientX: 75, clientY: 50 });
      dispatchPointer(button, 'pointermove', { pointerId: 1, clientX: 80, clientY: 50 });
      dispatchPointer(button, 'pointerup', { pointerId: 1, clientX: 80, clientY: 50 });
      dispatchWheel(button, { clientX: 75, clientY: 50, deltaY: 100 });
    }
    expect(harness.onActivePaneChange).not.toHaveBeenCalled();
    expect(harness.onToggleLockPixel).not.toHaveBeenCalled();
    expect(harness.onViewChange).not.toHaveBeenCalled();
  });

  it('does not cancel scrolling or activate viewer gestures when no image is loaded', () => {
    const harness = createHarness({}, {
      imageSize: null,
      viewport: { width: 50, height: 100 },
      panes: [
        {
          path: [0],
          rect: { x: 0, y: 0, width: 50, height: 100 }
        },
        {
          path: [1],
          rect: { x: 50, y: 0, width: 50, height: 100 }
        }
      ],
      activePanePath: [0]
    });

    const wheelEvent = dispatchWheel(harness.element, { clientX: 75, clientY: 50, deltaY: 100 });
    expect(wheelEvent.defaultPrevented).toBe(false);
    expect(harness.onActivePaneChange).not.toHaveBeenCalled();
    expect(harness.onHoverPixel).not.toHaveBeenCalled();
    expect(harness.onViewChange).not.toHaveBeenCalled();

    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 75, clientY: 50 });
    dispatchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 95, clientY: 50 });
    dispatchPointer(harness.element, 'pointerup', { pointerId: 1, clientX: 95, clientY: 50 });

    expect(harness.onActivePaneChange).not.toHaveBeenCalled();
    expect(harness.onViewChange).not.toHaveBeenCalled();
    expect(harness.onToggleLockPixel).not.toHaveBeenCalled();
    expect(harness.onDraftRoi).not.toHaveBeenCalled();
    expect(harness.onCommitRoi).not.toHaveBeenCalled();
  });

  it('ignores secondary-button drags outside screenshot selection', () => {
    const harness = createHarness();

    dispatchPointer(harness.element, 'pointerdown', {
      pointerId: 1,
      button: 2,
      buttons: 2,
      clientX: 50,
      clientY: 50
    });
    dispatchPointer(harness.element, 'pointermove', {
      pointerId: 1,
      button: 2,
      buttons: 2,
      clientX: 70,
      clientY: 50
    });
    dispatchPointer(harness.element, 'pointerup', {
      pointerId: 1,
      button: 2,
      clientX: 70,
      clientY: 50
    });

    expect(harness.onViewChange).not.toHaveBeenCalled();
    expect(harness.onToggleLockPixel).not.toHaveBeenCalled();
    expect(harness.onDraftRoi).not.toHaveBeenCalled();
    expect(harness.onCommitRoi).not.toHaveBeenCalled();
  });

  it('creates and commits a rectangular ROI with shift-drag', () => {
    const harness = createHarness();

    dispatchPointer(harness.element, 'pointerdown', {
      pointerId: 1,
      clientX: 50,
      clientY: 50,
      shiftKey: true
    });
    dispatchPointer(harness.element, 'pointermove', {
      pointerId: 1,
      clientX: 79,
      clientY: 69,
      shiftKey: true
    });
    dispatchPointer(harness.element, 'pointerup', {
      pointerId: 1,
      clientX: 79,
      clientY: 69,
      shiftKey: true
    });

    expect(harness.onDraftRoi).toHaveBeenCalledWith({ x0: 5, y0: 5, x1: 5, y1: 5 });
    expect(harness.onCommitRoi).toHaveBeenCalledWith({ x0: 5, y0: 5, x1: 7, y1: 6 });
    expect(harness.onToggleLockPixel).not.toHaveBeenCalled();
  });

  it('clears ROI when shift-drag resolves to a single image pixel', () => {
    const harness = createHarness();

    dispatchPointer(harness.element, 'pointerdown', {
      pointerId: 1,
      clientX: 50,
      clientY: 50,
      shiftKey: true
    });
    dispatchPointer(harness.element, 'pointerup', {
      pointerId: 1,
      clientX: 50,
      clientY: 50,
      shiftKey: true
    });

    expect(harness.onDraftRoi).toHaveBeenCalledWith({ x0: 5, y0: 5, x1: 5, y1: 5 });
    expect(harness.onCommitRoi).toHaveBeenCalledWith(null);
    expect(harness.onToggleLockPixel).not.toHaveBeenCalled();
  });

  it('does not start ROI interaction in panorama mode', () => {
    const harness = createHarness({
      viewerMode: 'panorama'
    });

    dispatchPointer(harness.element, 'pointerdown', {
      pointerId: 1,
      clientX: 50,
      clientY: 50,
      shiftKey: true
    });
    dispatchPointer(harness.element, 'pointermove', {
      pointerId: 1,
      clientX: 70,
      clientY: 60,
      shiftKey: true
    });
    dispatchPointer(harness.element, 'pointerup', {
      pointerId: 1,
      clientX: 70,
      clientY: 60,
      shiftKey: true
    });

    expect(harness.onDraftRoi).not.toHaveBeenCalled();
    expect(harness.onCommitRoi).not.toHaveBeenCalled();
    expect(harness.onViewChange).toHaveBeenCalled();
  });

  it('moves an existing ROI with direct hit-edit drags', () => {
    const harness = createHarness({
      roi: { x0: 4, y0: 4, x1: 5, y1: 5 }
    });

    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 50, clientY: 50 });
    dispatchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 70, clientY: 70 });
    dispatchPointer(harness.element, 'pointerup', { pointerId: 1, clientX: 70, clientY: 70 });

    expect(harness.onCommitRoi).toHaveBeenCalledWith({ x0: 6, y0: 6, x1: 7, y1: 7 });
    expect(harness.onViewChange).not.toHaveBeenCalled();
  });

  it('keeps click-without-drag on an existing ROI as probe lock toggling', () => {
    const harness = createHarness({
      roi: { x0: 4, y0: 4, x1: 5, y1: 5 }
    });

    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 50, clientY: 50 });
    dispatchPointer(harness.element, 'pointerup', { pointerId: 1, clientX: 50, clientY: 50 });

    expect(harness.onToggleLockPixel).toHaveBeenCalledWith({ ix: 5, iy: 5 });
    expect(harness.onCommitRoi).not.toHaveBeenCalled();
  });

  it('keeps shift-drag outside an existing ROI as ROI creation', () => {
    const harness = createHarness({
      roi: { x0: 4, y0: 4, x1: 5, y1: 5 }
    });

    dispatchPointer(harness.element, 'pointerdown', {
      pointerId: 1,
      clientX: 20,
      clientY: 20,
      shiftKey: true
    });
    dispatchPointer(harness.element, 'pointermove', {
      pointerId: 1,
      clientX: 70,
      clientY: 70,
      shiftKey: true
    });
    dispatchPointer(harness.element, 'pointerup', {
      pointerId: 1,
      clientX: 70,
      clientY: 70,
      shiftKey: true
    });

    expect(harness.onCommitRoi).toHaveBeenCalledWith({ x0: 2, y0: 2, x1: 7, y1: 7 });
  });

  it('uses shift on an existing ROI handle for aspect-locked adjustment', () => {
    const harness = createHarness({
      roi: { x0: 2, y0: 2, x1: 5, y1: 3 }
    });

    dispatchPointer(harness.element, 'pointerdown', {
      pointerId: 1,
      clientX: 60,
      clientY: 40,
      shiftKey: true
    });
    dispatchPointer(harness.element, 'pointermove', {
      pointerId: 1,
      clientX: 80,
      clientY: 43,
      shiftKey: true
    });
    dispatchPointer(harness.element, 'pointerup', {
      pointerId: 1,
      clientX: 80,
      clientY: 43,
      shiftKey: true
    });

    expect(harness.onCommitRoi).toHaveBeenCalledWith({ x0: 2, y0: 2, x1: 7, y1: 4 });
  });

  it('reports active ROI handles while direct editing', () => {
    const harness = createHarness({
      roi: { x0: 2, y0: 2, x1: 3, y1: 3 }
    });

    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 30, clientY: 30 });
    dispatchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 49, clientY: 30 });

    expect(harness.onRoiInteractionState).toHaveBeenCalledWith({
      hoverHandle: 'move',
      activeHandle: 'move'
    });
  });

  it('edits screenshot selection instead of panning, probing, or drawing ROI', () => {
    const harness = createHarness({}, {
      screenshotRect: { x: 20, y: 20, width: 40, height: 30 }
    });

    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 40, clientY: 35 });
    dispatchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 50, clientY: 28 });
    dispatchPointer(harness.element, 'pointerup', { pointerId: 1, clientX: 50, clientY: 28 });

    expect(harness.onScreenshotSelectionRectChange).toHaveBeenCalledWith({
      rect: {
        x: 30,
        y: 13,
        width: 40,
        height: 30
      },
      squareSnapped: false,
      snapGuide: { x: 50, y: null }
    });
    expect(harness.onViewChange).not.toHaveBeenCalled();
    expect(harness.onToggleLockPixel).not.toHaveBeenCalled();
    expect(harness.onDraftRoi).not.toHaveBeenCalled();
    expect(harness.onCommitRoi).not.toHaveBeenCalled();
  });

  it('activates and edits the topmost screenshot region under the pointer', () => {
    const harness = createHarness({}, {
      screenshotRegions: [
        { id: 'region-1', rect: { x: 10, y: 10, width: 30, height: 30 } },
        { id: 'region-2', rect: { x: 50, y: 20, width: 30, height: 30 } }
      ],
      activeScreenshotRegionId: 'region-1',
      imageSize: null
    });

    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 60, clientY: 30 });
    dispatchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 70, clientY: 40 });

    expect(harness.onScreenshotSelectionActiveRegionChange).toHaveBeenCalledWith('region-2');
    expect(harness.onScreenshotSelectionRectChange).toHaveBeenCalledWith({
      rect: { x: 60, y: 30, width: 30, height: 30 },
      squareSnapped: false,
      snapGuide: { x: null, y: null }
    });
  });

  it('prefers the active screenshot region when overlapping regions are hit', () => {
    const harness = createHarness({}, {
      screenshotRegions: [
        { id: 'region-1', rect: { x: 10, y: 10, width: 30, height: 30 } },
        { id: 'region-2', rect: { x: 20, y: 20, width: 30, height: 30 } }
      ],
      activeScreenshotRegionId: 'region-1',
      imageSize: null
    });

    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 25, clientY: 25 });
    dispatchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 35, clientY: 25 });

    expect(harness.onScreenshotSelectionActiveRegionChange).toHaveBeenCalledWith('region-1');
    expect(harness.onScreenshotSelectionRectChange).toHaveBeenCalledWith({
      rect: { x: 20, y: 10, width: 30, height: 30 },
      squareSnapped: false,
      snapGuide: { x: null, y: null }
    });
  });

  it('edits screenshot selection in panorama mode instead of orbiting', () => {
    const harness = createHarness({
      viewerMode: 'panorama'
    }, {
      screenshotRect: { x: 20, y: 20, width: 40, height: 30 }
    });

    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 60, clientY: 35 });
    dispatchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 75, clientY: 35 });
    dispatchPointer(harness.element, 'pointerup', { pointerId: 1, clientX: 75, clientY: 35 });

    expect(harness.onScreenshotSelectionRectChange).toHaveBeenCalledWith({
      rect: {
        x: 20,
        y: 20,
        width: 60,
        height: 30
      },
      squareSnapped: false,
      snapGuide: { x: 50, y: null }
    });
    expect(harness.onViewChange).not.toHaveBeenCalled();
  });

  it('snaps screenshot moves to the rendered image center in image mode', () => {
    const harness = createHarness({
      panX: 4
    }, {
      screenshotRect: { x: 10, y: 20, width: 40, height: 20 }
    });

    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 20, clientY: 30 });
    dispatchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 48, clientY: 50 });

    expect(harness.onScreenshotSelectionRectChange).toHaveBeenCalledWith({
      rect: {
        x: 40,
        y: 40,
        width: 40,
        height: 20
      },
      squareSnapped: false,
      snapGuide: { x: 60, y: 50 }
    });
  });

  it('snaps panorama screenshot moves to the fisheye projection center', () => {
    const harness = createHarness({
      viewerMode: 'panorama',
      panoramaYawDeg: 90,
      panoramaPitchDeg: 20
    }, {
      screenshotRect: { x: 10, y: 20, width: 40, height: 20 },
      imageSize: { width: 360, height: 180 }
    });

    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 20, clientY: 30 });
    dispatchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 38, clientY: 50 });

    expect(harness.onScreenshotSelectionRectChange).toHaveBeenCalledWith({
      rect: {
        x: 30,
        y: 40,
        width: 40,
        height: 20
      },
      squareSnapped: false,
      snapGuide: { x: 50, y: 50 }
    });

    dispatchPointer(harness.element, 'pointerup', { pointerId: 1, clientX: 38, clientY: 50 });
    expect(harness.onScreenshotSelectionSnapGuideChange).toHaveBeenCalledWith({ x: null, y: null });
  });

  it('snaps screenshot moves to rendered image edges in image mode', () => {
    const harness = createHarness({}, {
      screenshotRect: { x: 20, y: 20, width: 40, height: 20 }
    });

    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 30, clientY: 30 });
    dispatchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 68, clientY: 30 });

    expect(harness.onScreenshotSelectionRectChange).toHaveBeenCalledWith({
      rect: {
        x: 60,
        y: 20,
        width: 40,
        height: 20
      },
      squareSnapped: false,
      snapGuide: { x: 100, y: null }
    });
  });

  it('snaps panorama screenshot moves to fisheye projection edges', () => {
    const harness = createHarness({
      viewerMode: 'panorama',
      panoramaHfovDeg: 180
    }, {
      screenshotRect: { x: 80, y: 20, width: 40, height: 20 },
      imageSize: { width: 360, height: 180 },
      viewport: { width: 160, height: 90 }
    });

    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 90, clientY: 30 });
    dispatchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 94, clientY: 30 });

    expect(harness.onScreenshotSelectionRectChange).toHaveBeenCalledWith({
      rect: {
        x: 85,
        y: 20,
        width: 40,
        height: 20
      },
      squareSnapped: false,
      snapGuide: { x: 125, y: null }
    });
  });

  it('snaps near-square screenshot resize drags and reports active snap feedback', () => {
    const harness = createHarness({}, {
      screenshotRect: { x: 20, y: 20, width: 40, height: 40 }
    });

    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 60, clientY: 60 });
    dispatchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 72, clientY: 70 });

    expect(harness.onScreenshotSelectionRectChange).toHaveBeenCalledWith({
      rect: {
        x: 20,
        y: 20,
        width: 51,
        height: 51
      },
      squareSnapped: true,
      snapGuide: { x: null, y: null }
    });
    expect(harness.onScreenshotSelectionSquareSnapChange).toHaveBeenCalledWith(true);
  });

  it('preserves screenshot selection aspect ratio while resizing with shift held', () => {
    const harness = createHarness({}, {
      screenshotRect: { x: 20, y: 20, width: 80, height: 40 },
      viewport: { width: 200, height: 160 }
    });

    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 100, clientY: 60 });
    dispatchPointer(harness.element, 'pointermove', {
      pointerId: 1,
      clientX: 140,
      clientY: 65,
      shiftKey: true
    });

    expect(harness.onScreenshotSelectionRectChange).toHaveBeenCalledWith({
      rect: {
        x: 20,
        y: 20,
        width: 120,
        height: 60
      },
      squareSnapped: false,
      snapGuide: { x: null, y: null }
    });
    expect(harness.onScreenshotSelectionSquareSnapChange).toHaveBeenLastCalledWith(false);
  });

  it('resizes screenshot selection from center while resizing with ctrl held', () => {
    const harness = createHarness({}, {
      imageSize: null,
      screenshotRect: { x: 40, y: 20, width: 80, height: 40 },
      viewport: { width: 200, height: 160 }
    });

    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 120, clientY: 40 });
    dispatchPointer(harness.element, 'pointermove', {
      pointerId: 1,
      clientX: 140,
      clientY: 40,
      ctrlKey: true
    });

    expect(harness.onScreenshotSelectionRectChange).toHaveBeenCalledWith({
      rect: {
        x: 20,
        y: 20,
        width: 120,
        height: 40
      },
      squareSnapped: false,
      snapGuide: { x: null, y: null }
    });
  });

  it('resizes screenshot selection from center with ctrl secondary-button drags', () => {
    const harness = createHarness({}, {
      imageSize: null,
      screenshotRect: { x: 40, y: 20, width: 80, height: 40 },
      viewport: { width: 200, height: 160 }
    });

    dispatchPointer(harness.element, 'pointerdown', {
      pointerId: 1,
      button: 2,
      buttons: 2,
      clientX: 120,
      clientY: 40,
      ctrlKey: true
    });
    dispatchPointer(harness.element, 'pointermove', {
      pointerId: 1,
      button: 2,
      buttons: 2,
      clientX: 140,
      clientY: 40,
      ctrlKey: true
    });

    expect(harness.onScreenshotSelectionRectChange).toHaveBeenCalledWith({
      rect: {
        x: 20,
        y: 20,
        width: 120,
        height: 40
      },
      squareSnapped: false,
      snapGuide: { x: null, y: null }
    });
    expect(harness.onScreenshotSelectionResizeActiveChange).toHaveBeenCalledWith(true);

    dispatchPointer(harness.element, 'pointerup', {
      pointerId: 1,
      button: 2,
      clientX: 140,
      clientY: 40
    });

    expect(harness.onScreenshotSelectionResizeActiveChange).toHaveBeenLastCalledWith(false);
  });

  it('suppresses viewer context menus during screenshot selection', () => {
    const harness = createHarness({}, {
      screenshotRect: { x: 20, y: 20, width: 40, height: 30 }
    });
    const surfaceEvent = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 40,
      clientY: 35
    });

    expect(harness.element.dispatchEvent(surfaceEvent)).toBe(false);
    expect(surfaceEvent.defaultPrevented).toBe(true);

    const controls = document.createElement('div');
    controls.className = 'screenshot-selection-controls';
    harness.element.append(controls);
    const controlsEvent = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true
    });

    expect(controls.dispatchEvent(controlsEvent)).toBe(true);
    expect(controlsEvent.defaultPrevented).toBe(false);
  });

  it('does not start viewer drags from viewer context menu controls', () => {
    const harness = createHarness();
    const menu = document.createElement('div');
    menu.className = 'viewer-context-menu';
    const button = document.createElement('button');
    menu.append(button);
    harness.element.append(menu);

    dispatchPointer(button, 'pointerdown', { pointerId: 1, clientX: 40, clientY: 35 });
    dispatchPointer(button, 'pointermove', { pointerId: 1, clientX: 80, clientY: 65 });

    expect(harness.onViewChange).not.toHaveBeenCalled();
  });

  it('keeps ctrl move drags as move drags', () => {
    const harness = createHarness({}, {
      imageSize: null,
      screenshotRect: { x: 20, y: 20, width: 40, height: 30 }
    });

    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 40, clientY: 35 });
    dispatchPointer(harness.element, 'pointermove', {
      pointerId: 1,
      clientX: 50,
      clientY: 45,
      ctrlKey: true
    });

    expect(harness.onScreenshotSelectionRectChange).toHaveBeenCalledWith({
      rect: {
        x: 30,
        y: 30,
        width: 40,
        height: 30
      },
      squareSnapped: false,
      snapGuide: { x: null, y: null }
    });
  });

  it('clears screenshot square snap feedback on pointer up', () => {
    const harness = createHarness({}, {
      screenshotRect: { x: 20, y: 20, width: 40, height: 40 }
    });

    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 60, clientY: 60 });
    dispatchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 72, clientY: 70 });
    dispatchPointer(harness.element, 'pointerup', { pointerId: 1, clientX: 72, clientY: 70 });

    expect(harness.onScreenshotSelectionSquareSnapChange).toHaveBeenLastCalledWith(false);
  });

  it('does not activate screenshot square snap feedback for move drags', () => {
    const harness = createHarness({}, {
      screenshotRect: { x: 20, y: 20, width: 40, height: 40 }
    });

    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 40, clientY: 40 });
    dispatchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 50, clientY: 50 });
    dispatchPointer(harness.element, 'pointerup', { pointerId: 1, clientX: 50, clientY: 50 });

    expect(harness.onScreenshotSelectionSquareSnapChange).not.toHaveBeenCalledWith(true);
  });

  it('reports active screenshot resize only for edge and corner drags', () => {
    const moveHarness = createHarness({}, {
      screenshotRect: { x: 20, y: 20, width: 40, height: 30 }
    });

    dispatchPointer(moveHarness.element, 'pointerdown', { pointerId: 1, clientX: 40, clientY: 35 });
    dispatchPointer(moveHarness.element, 'pointermove', { pointerId: 1, clientX: 50, clientY: 45 });
    dispatchPointer(moveHarness.element, 'pointerup', { pointerId: 1, clientX: 50, clientY: 45 });

    expect(moveHarness.onScreenshotSelectionResizeActiveChange).toHaveBeenCalledWith(false);

    const resizeHarness = createHarness({}, {
      screenshotRect: { x: 20, y: 20, width: 40, height: 30 }
    });

    dispatchPointer(resizeHarness.element, 'pointerdown', { pointerId: 1, clientX: 60, clientY: 35 });
    dispatchPointer(resizeHarness.element, 'pointermove', { pointerId: 1, clientX: 72, clientY: 35 });

    expect(resizeHarness.onScreenshotSelectionResizeActiveChange).toHaveBeenCalledWith(true);

    dispatchPointer(resizeHarness.element, 'pointerup', { pointerId: 1, clientX: 72, clientY: 35 });

    expect(resizeHarness.onScreenshotSelectionResizeActiveChange).toHaveBeenLastCalledWith(false);
  });
});

describe('viewer interaction touch gestures', () => {
  it('pinch-zooms image view around the touch midpoint without toggling the probe lock', () => {
    const harness = createHarness({
      zoom: 10,
      panX: 5,
      panY: 5
    });

    dispatchTouchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 40, clientY: 50 });
    dispatchTouchPointer(harness.element, 'pointerdown', { pointerId: 2, clientX: 60, clientY: 50 });
    dispatchTouchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 30, clientY: 50 });
    dispatchTouchPointer(harness.element, 'pointermove', { pointerId: 2, clientX: 70, clientY: 50 });
    dispatchTouchPointer(harness.element, 'pointerup', { pointerId: 1, clientX: 30, clientY: 50 });
    dispatchTouchPointer(harness.element, 'pointerup', { pointerId: 2, clientX: 70, clientY: 50 });

    expect(harness.getState().zoom).toBeGreaterThan(10);
    expect(harness.onToggleLockPixel).not.toHaveBeenCalled();
    expect(harness.onCommitRoi).not.toHaveBeenCalled();
  });

  it('pans image view with two-finger midpoint movement without committing ROI', () => {
    const harness = createHarness({
      zoom: 10,
      panX: 5,
      panY: 5
    });

    dispatchTouchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 40, clientY: 50 });
    dispatchTouchPointer(harness.element, 'pointerdown', { pointerId: 2, clientX: 60, clientY: 50 });
    dispatchTouchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 50, clientY: 50 });
    dispatchTouchPointer(harness.element, 'pointermove', { pointerId: 2, clientX: 70, clientY: 50 });
    dispatchTouchPointer(harness.element, 'pointerup', { pointerId: 1, clientX: 50, clientY: 50 });
    dispatchTouchPointer(harness.element, 'pointerup', { pointerId: 2, clientX: 70, clientY: 50 });

    expect(harness.getState().panX).toBeLessThan(5);
    expect(harness.onToggleLockPixel).not.toHaveBeenCalled();
    expect(harness.onCommitRoi).not.toHaveBeenCalled();
  });

  it('pinch-zooms and orbits panorama view with two fingers', () => {
    const harness = createHarness({
      viewerMode: 'panorama',
      panoramaYawDeg: 0,
      panoramaPitchDeg: 0,
      panoramaHfovDeg: 100
    }, {
      imageSize: { width: 360, height: 180 }
    });

    dispatchTouchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 40, clientY: 40 });
    dispatchTouchPointer(harness.element, 'pointerdown', { pointerId: 2, clientX: 60, clientY: 60 });
    dispatchTouchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 35, clientY: 45 });
    dispatchTouchPointer(harness.element, 'pointermove', { pointerId: 2, clientX: 75, clientY: 65 });
    dispatchTouchPointer(harness.element, 'pointerup', { pointerId: 1, clientX: 35, clientY: 45 });
    dispatchTouchPointer(harness.element, 'pointerup', { pointerId: 2, clientX: 75, clientY: 65 });

    const state = harness.getState();
    expect(state.panoramaHfovDeg).toBeLessThan(100);
    expect(Math.abs(state.panoramaYawDeg) + Math.abs(state.panoramaPitchDeg)).toBeGreaterThan(0);
    expect(harness.onToggleLockPixel).not.toHaveBeenCalled();
  });

  it('pinch-zooms and pans 3D view with two fingers', () => {
    const harness = createHarness({
      viewerMode: '3d',
      depthZoom: 1,
      depthTargetX: 0,
      depthTargetY: 0,
      depthTargetZ: 0
    });

    dispatchTouchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 40, clientY: 40 });
    dispatchTouchPointer(harness.element, 'pointerdown', { pointerId: 2, clientX: 60, clientY: 60 });
    dispatchTouchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 35, clientY: 45 });
    dispatchTouchPointer(harness.element, 'pointermove', { pointerId: 2, clientX: 75, clientY: 65 });
    dispatchTouchPointer(harness.element, 'pointerup', { pointerId: 1, clientX: 35, clientY: 45 });
    dispatchTouchPointer(harness.element, 'pointerup', { pointerId: 2, clientX: 75, clientY: 65 });

    const state = harness.getState();
    expect(state.depthZoom).toBeGreaterThan(1);
    expect(Math.abs(state.depthTargetX) + Math.abs(state.depthTargetY)).toBeGreaterThan(0);
    expect(harness.onToggleLockPixel).not.toHaveBeenCalled();
  });

  it('cancels a pending one-finger touch tap when a second touch starts', () => {
    const harness = createHarness();

    dispatchTouchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 50, clientY: 50 });
    dispatchTouchPointer(harness.element, 'pointerdown', { pointerId: 2, clientX: 70, clientY: 50 });
    dispatchTouchPointer(harness.element, 'pointerup', { pointerId: 1, clientX: 50, clientY: 50 });
    dispatchTouchPointer(harness.element, 'pointerup', { pointerId: 2, clientX: 70, clientY: 50 });

    expect(harness.onToggleLockPixel).not.toHaveBeenCalled();
    expect(harness.onCommitRoi).not.toHaveBeenCalled();
  });

  it('clears touch drags on pointercancel so auto camera motion can resume', () => {
    const panoramaHarness = createHarness({
      viewerMode: 'panorama'
    });

    panoramaHarness.interaction.setPanoramaAutoRotateConfig({
      autoRotate: true,
      rotationSpeedDegPerSecond: 10
    });
    expect(panoramaHarness.hasScheduledFrame()).toBe(true);

    dispatchTouchPointer(panoramaHarness.element, 'pointerdown', { pointerId: 1, clientX: 50, clientY: 50 });
    expect(panoramaHarness.hasScheduledFrame()).toBe(false);

    dispatchTouchPointer(panoramaHarness.element, 'pointercancel', { pointerId: 1, clientX: 50, clientY: 50 });
    expect(panoramaHarness.hasScheduledFrame()).toBe(true);

    const depthHarness = createHarness({
      viewerMode: '3d',
      depthChannel: 'Z'
    });

    depthHarness.interaction.setThreeDAutoOrbitConfig({
      autoOrbit: true,
      orbitSpeedDegPerSecond: 30,
      orbitYawAmplitudeDeg: 12,
      orbitPitchAmplitudeDeg: 2
    });
    expect(depthHarness.hasScheduledFrame()).toBe(true);

    dispatchTouchPointer(depthHarness.element, 'pointerdown', { pointerId: 1, clientX: 50, clientY: 50 });
    expect(depthHarness.hasScheduledFrame()).toBe(false);

    dispatchTouchPointer(depthHarness.element, 'pointercancel', { pointerId: 1, clientX: 50, clientY: 50 });
    expect(depthHarness.hasScheduledFrame()).toBe(true);
  });
});

describe('viewer interaction depth probe', () => {
  it('resolves depth hover pixels from the depth probe resolver', () => {
    const resolveDepthProbePixel = vi.fn(() => ({ ix: 1, iy: 0 }));
    const harness = createHarness({
      viewerMode: '3d'
    }, {
      resolveDepthProbePixel
    });

    dispatchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 50, clientY: 50 });

    expect(resolveDepthProbePixel).toHaveBeenCalledWith(
      { x: 50, y: 50 },
      expect.objectContaining({ viewerMode: '3d' }),
      { width: 100, height: 100 }
    );
    expect(harness.onHoverPixel).toHaveBeenCalledWith({ ix: 1, iy: 0 });
  });

  it('locks picked depth probe pixels on plain click', () => {
    const harness = createHarness({
      viewerMode: '3d'
    }, {
      resolveDepthProbePixel: () => ({ ix: 2, iy: 1 })
    });

    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 50, clientY: 50 });
    dispatchPointer(harness.element, 'pointerup', { pointerId: 1, clientX: 50, clientY: 50 });

    expect(harness.onToggleLockPixel).toHaveBeenCalledWith({ ix: 2, iy: 1 });
  });

  it('does not resolve depth probe pixels during mouse orbit drag', () => {
    const resolveDepthProbePixel = vi.fn(() => ({ ix: 1, iy: 1 }));
    const harness = createHarness({
      viewerMode: '3d'
    }, {
      resolveDepthProbePixel
    });

    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 50, clientY: 50 });
    dispatchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 60, clientY: 50 });

    expect(harness.onViewChange).toHaveBeenCalledWith(expect.objectContaining({
      depthYawDeg: 18,
      depthPitchDeg: 0
    }));
    expect(resolveDepthProbePixel).not.toHaveBeenCalled();
    expect(harness.onHoverPixel).not.toHaveBeenCalled();
  });

  it('resumes 3D auto-orbit immediately after mouse orbit drag releases', () => {
    const harness = createHarness({
      viewerMode: '3d',
      depthChannel: 'Z',
      depthYawDeg: 0,
      depthPitchDeg: 0
    });

    harness.interaction.setThreeDAutoOrbitConfig({
      autoOrbit: true,
      orbitSpeedDegPerSecond: 30,
      orbitYawAmplitudeDeg: 12,
      orbitPitchAmplitudeDeg: 2
    });
    expect(harness.hasScheduledFrame()).toBe(true);

    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 50, clientY: 50 });
    expect(harness.hasScheduledFrame()).toBe(false);

    dispatchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 60, clientY: 50 });
    harness.interaction.pauseThreeDAutoOrbitForUserInput();
    expect(harness.hasScheduledFrame()).toBe(false);

    dispatchPointer(harness.element, 'pointerup', { pointerId: 1, clientX: 60, clientY: 50 });
    expect(harness.hasScheduledFrame()).toBe(true);

    const releaseView = {
      depthYawDeg: harness.getState().depthYawDeg,
      depthPitchDeg: harness.getState().depthPitchDeg
    };
    harness.flushFrame(100000);
    expect(
      Math.abs(harness.getState().depthYawDeg - releaseView.depthYawDeg) +
      Math.abs(harness.getState().depthPitchDeg - releaseView.depthPitchDeg)
    ).toBeGreaterThan(0);
  });

  it('pans the 3D target with middle-button drag instead of orbiting', () => {
    const harness = createHarness({
      viewerMode: '3d',
      depthYawDeg: 0,
      depthPitchDeg: 0,
      depthTargetX: 0,
      depthTargetY: 0,
      depthTargetZ: 0
    });

    dispatchPointer(harness.element, 'pointerdown', {
      pointerId: 1,
      button: 1,
      buttons: 4,
      clientX: 50,
      clientY: 50
    });
    dispatchPointer(harness.element, 'pointermove', {
      pointerId: 1,
      button: 1,
      buttons: 4,
      clientX: 60,
      clientY: 45
    });
    dispatchPointer(harness.element, 'pointerup', {
      pointerId: 1,
      button: 1,
      clientX: 60,
      clientY: 45
    });

    expect(harness.onViewChange).toHaveBeenCalledWith(expect.objectContaining({
      depthYawDeg: 0,
      depthPitchDeg: 0,
      depthTargetX: -0.1,
      depthTargetY: -0.05,
      depthTargetZ: 0
    }));
    expect(harness.onToggleLockPixel).not.toHaveBeenCalled();
  });

  it('cancels stale middle-button camera panning when the pointer returns released', () => {
    const harness = createHarness({
      viewerMode: '3d',
      depthYawDeg: 0,
      depthPitchDeg: 0,
      depthTargetX: 0,
      depthTargetY: 0,
      depthTargetZ: 0
    });

    dispatchPointer(harness.element, 'pointerdown', {
      pointerId: 1,
      pointerType: 'mouse',
      button: 1,
      buttons: 4,
      clientX: 50,
      clientY: 50
    });
    dispatchPointer(harness.element, 'pointermove', {
      pointerId: 1,
      pointerType: 'mouse',
      button: 1,
      buttons: 4,
      clientX: 60,
      clientY: 45
    });
    expect(harness.onViewChange).toHaveBeenCalled();

    harness.onViewChange.mockClear();
    dispatchPointer(harness.element, 'pointermove', {
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 0,
      clientX: 80,
      clientY: 30
    });

    expect(harness.onViewChange).not.toHaveBeenCalled();
  });

  it('pans the 3D target with Ctrl-left and Meta-left drags', () => {
    for (const modifier of ['ctrlKey', 'metaKey'] as const) {
      const harness = createHarness({
        viewerMode: '3d',
        depthTargetX: 0,
        depthTargetY: 0,
        depthTargetZ: 0
      });

      dispatchPointer(harness.element, 'pointerdown', {
        pointerId: 1,
        clientX: 50,
        clientY: 50,
        [modifier]: true
      });
      dispatchPointer(harness.element, 'pointermove', {
        pointerId: 1,
        clientX: 60,
        clientY: 50,
        [modifier]: true
      });
      dispatchPointer(harness.element, 'pointerup', {
        pointerId: 1,
        clientX: 60,
        clientY: 50,
        [modifier]: true
      });

      expect(harness.onViewChange).toHaveBeenCalledWith(expect.objectContaining({
        depthYawDeg: 0,
        depthPitchDeg: 0,
        depthTargetX: -0.1
      }));
      expect(harness.onToggleLockPixel).not.toHaveBeenCalled();
    }
  });

  it('does not lock picked depth probe pixels on 3D pan clicks without movement', () => {
    const harness = createHarness({
      viewerMode: '3d'
    }, {
      resolveDepthProbePixel: () => ({ ix: 2, iy: 1 })
    });

    dispatchPointer(harness.element, 'pointerdown', {
      pointerId: 1,
      button: 1,
      buttons: 4,
      clientX: 50,
      clientY: 50
    });
    dispatchPointer(harness.element, 'pointerup', {
      pointerId: 1,
      button: 1,
      clientX: 50,
      clientY: 50
    });

    expect(harness.onToggleLockPixel).not.toHaveBeenCalled();
  });

  it('recomputes depth hover once after middle-button 3D pan ends', () => {
    const resolveDepthProbePixel = vi.fn((_point, state) => ({
      ix: Math.round(state.depthTargetX * 100),
      iy: Math.round(state.depthTargetY * 100)
    }));
    const harness = createHarness({
      viewerMode: '3d',
      depthTargetX: 0,
      depthTargetY: 0,
      depthTargetZ: 0
    }, {
      resolveDepthProbePixel
    });

    dispatchPointer(harness.element, 'pointerdown', {
      pointerId: 1,
      button: 1,
      buttons: 4,
      clientX: 50,
      clientY: 50
    });
    dispatchPointer(harness.element, 'pointermove', {
      pointerId: 1,
      button: 1,
      buttons: 4,
      clientX: 60,
      clientY: 45
    });
    expect(resolveDepthProbePixel).not.toHaveBeenCalled();

    dispatchPointer(harness.element, 'pointerup', {
      pointerId: 1,
      button: 1,
      clientX: 60,
      clientY: 45
    });

    expect(resolveDepthProbePixel).toHaveBeenCalledTimes(1);
    expect(harness.onHoverPixel).toHaveBeenLastCalledWith({ ix: -10, iy: -5 });
    expect(harness.onToggleLockPixel).not.toHaveBeenCalled();
  });

  it('does not route screenshot-selection middle drags to 3D pan', () => {
    const harness = createHarness({
      viewerMode: '3d'
    }, {
      screenshotRect: { x: 20, y: 20, width: 40, height: 40 }
    });

    dispatchPointer(harness.element, 'pointerdown', {
      pointerId: 1,
      button: 1,
      buttons: 4,
      clientX: 40,
      clientY: 40
    });
    dispatchPointer(harness.element, 'pointermove', {
      pointerId: 1,
      button: 1,
      buttons: 4,
      clientX: 50,
      clientY: 40
    });
    dispatchPointer(harness.element, 'pointerup', {
      pointerId: 1,
      button: 1,
      clientX: 50,
      clientY: 40
    });

    expect(harness.onViewChange).not.toHaveBeenCalled();
    expect(harness.onScreenshotSelectionRectChange).not.toHaveBeenCalled();
  });

  it('activates the clicked pane when starting a middle-button 3D pan', () => {
    const harness = createHarness({
      viewerMode: '3d'
    }, {
      viewport: { width: 50, height: 100 },
      panes: [
        {
          path: [0],
          rect: { x: 0, y: 0, width: 50, height: 100 }
        },
        {
          path: [1],
          rect: { x: 50, y: 0, width: 50, height: 100 }
        }
      ],
      activePanePath: [0]
    });

    dispatchPointer(harness.element, 'pointerdown', {
      pointerId: 1,
      button: 1,
      buttons: 4,
      clientX: 75,
      clientY: 50
    });
    dispatchPointer(harness.element, 'pointermove', {
      pointerId: 1,
      button: 1,
      buttons: 4,
      clientX: 85,
      clientY: 50
    });

    expect(harness.onActivePaneChange).toHaveBeenCalledWith([1]);
    expect(harness.onViewChange).toHaveBeenCalledWith(expect.objectContaining({
      depthTargetX: -0.1
    }));
  });

  it('recomputes depth hover once after mouse orbit drag ends', () => {
    const resolveDepthProbePixel = vi.fn((_point, state) => ({
      ix: Math.round(state.depthYawDeg),
      iy: Math.round(state.depthPitchDeg)
    }));
    const harness = createHarness({
      viewerMode: '3d'
    }, {
      resolveDepthProbePixel
    });

    dispatchPointer(harness.element, 'pointerdown', { pointerId: 1, clientX: 50, clientY: 50 });
    dispatchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 60, clientY: 45 });
    expect(resolveDepthProbePixel).not.toHaveBeenCalled();

    dispatchPointer(harness.element, 'pointerup', { pointerId: 1, clientX: 60, clientY: 45 });

    expect(resolveDepthProbePixel).toHaveBeenCalledTimes(1);
    expect(resolveDepthProbePixel).toHaveBeenCalledWith(
      { x: 60, y: 45 },
      expect.objectContaining({
        viewerMode: '3d',
        depthYawDeg: 18,
        depthPitchDeg: -9
      }),
      { width: 100, height: 100 }
    );
    expect(harness.onHoverPixel).toHaveBeenLastCalledWith({ ix: 18, iy: -9 });
    expect(harness.onToggleLockPixel).not.toHaveBeenCalled();
  });

  it('recomputes depth hover after 3D view changes', () => {
    const resolveDepthProbePixel = vi.fn(() => ({ ix: 3, iy: 1 }));
    const harness = createHarness({
      viewerMode: '3d'
    }, {
      resolveDepthProbePixel
    });

    dispatchPointer(harness.element, 'pointermove', { pointerId: 1, clientX: 50, clientY: 50 });
    harness.onHoverPixel.mockClear();
    resolveDepthProbePixel.mockClear();

    dispatchWheel(harness.element, { clientX: 50, clientY: 50, deltaY: -100 });
    expect(harness.onHoverPixel).toHaveBeenLastCalledWith({ ix: 3, iy: 1 });

    harness.onHoverPixel.mockClear();
    resolveDepthProbePixel.mockClear();
    harness.interaction.handleViewerKeyboardZoom('in');
    expect(harness.onHoverPixel).toHaveBeenLastCalledWith({ ix: 3, iy: 1 });

    harness.onHoverPixel.mockClear();
    resolveDepthProbePixel.mockClear();
    harness.interaction.handleViewerKeyboardNavigation('right');
    expect(harness.onHoverPixel).toHaveBeenLastCalledWith({ ix: 3, iy: 1 });
  });
});

describe('viewer interaction image keyboard panning', () => {
  it('pans image horizontally with left and right keyboard input', () => {
    const harness = createHarness();

    harness.interaction.handleViewerKeyboardNavigation('right');
    expect(harness.getState().panX).toBeCloseTo(5.25);

    harness.interaction.handleViewerKeyboardNavigation('left');
    expect(harness.getState().panX).toBeCloseTo(5);
  });

  it('pans image vertically with up and down keyboard input', () => {
    const harness = createHarness();

    harness.interaction.handleViewerKeyboardNavigation('up');
    expect(harness.getState().panY).toBeCloseTo(4.75);

    harness.interaction.handleViewerKeyboardNavigation('down');
    expect(harness.getState().panY).toBeCloseTo(5);
  });

  it('keeps tap nudge behavior and advances continuously while an image pan key is held', () => {
    const harness = createHarness();

    harness.interaction.setViewerKeyboardNavigationInput(createViewerKeyboardNavigationInput({ right: true }));
    expect(harness.getState().panX).toBeCloseTo(5.25);
    expect(harness.hasScheduledFrame()).toBe(true);

    harness.flushFrame(1000);
    expect(harness.getState().panX).toBeCloseTo(5.25);

    harness.flushFrame(1020);
    expect(harness.getState().panX).toBeCloseTo(5.55);
    expect(harness.hasScheduledFrame()).toBe(true);

    harness.interaction.setViewerKeyboardNavigationInput(createViewerKeyboardNavigationInput());
    expect(harness.hasScheduledFrame()).toBe(false);

    harness.flushFrame(1040);
    expect(harness.getState().panX).toBeCloseTo(5.55);
  });

  it('cancels opposite held image pan keys on each axis', () => {
    const harness = createHarness();

    harness.interaction.setViewerKeyboardNavigationInput(createViewerKeyboardNavigationInput({
      left: true,
      right: true,
      up: true,
      down: true
    }));

    expect(harness.getState().panX).toBe(5);
    expect(harness.getState().panY).toBe(5);

    harness.flushFrame(1000);
    harness.flushFrame(1020);

    expect(harness.getState().panX).toBe(5);
    expect(harness.getState().panY).toBe(5);
    expect(harness.onViewChange).not.toHaveBeenCalled();
  });

  it('is a no-op when image keyboard panning has no active image or no valid viewport', () => {
    const noImageHarness = createHarness({}, {
      imageSize: null
    });
    noImageHarness.interaction.handleViewerKeyboardNavigation('right');
    expect(noImageHarness.onViewChange).not.toHaveBeenCalled();
    expect(noImageHarness.onHoverPixel).not.toHaveBeenCalled();

    const invalidViewportHarness = createHarness({}, {
      viewport: { width: 0, height: 0 }
    });
    invalidViewportHarness.interaction.handleViewerKeyboardNavigation('right');
    expect(invalidViewportHarness.onViewChange).not.toHaveBeenCalled();
    expect(invalidViewportHarness.onHoverPixel).not.toHaveBeenCalled();
  });

  it('refreshes image hover from the last pointer position after keyboard panning', () => {
    const harness = createHarness({}, {
      imageSize: { width: 20, height: 20 },
      viewport: { width: 200, height: 100 }
    });

    dispatchPointer(harness.element, 'pointermove', {
      pointerId: 1,
      clientX: 50,
      clientY: 50
    });
    harness.onHoverPixel.mockClear();

    harness.interaction.handleViewerKeyboardNavigation('right');

    const expected = screenToImage(50, 50, harness.getState(), { width: 200, height: 100 }, 20, 20);
    expect(expected).not.toBeNull();
    expect(harness.onHoverPixel).toHaveBeenCalledWith(expected);
  });
});

describe('viewer interaction keyboard zoom', () => {
  it('zooms image in and out around the viewport center when no pointer is available', () => {
    const harness = createHarness();

    harness.interaction.handleViewerKeyboardZoom('in');
    expect(harness.getState().zoom).toBeCloseTo(12.5);
    expect(harness.getState().panX).toBeCloseTo(5);
    expect(harness.getState().panY).toBeCloseTo(5);

    harness.interaction.handleViewerKeyboardZoom('out');
    expect(harness.getState().zoom).toBeCloseTo(10);
    expect(harness.getState().panX).toBeCloseTo(5);
    expect(harness.getState().panY).toBeCloseTo(5);
  });

  it('zooms image around the last pointer position and refreshes hover', () => {
    const harness = createHarness({}, {
      imageSize: { width: 20, height: 20 },
      viewport: { width: 100, height: 100 }
    });

    dispatchPointer(harness.element, 'pointermove', {
      pointerId: 1,
      clientX: 75,
      clientY: 50
    });
    harness.onHoverPixel.mockClear();

    harness.interaction.handleViewerKeyboardZoom('in');

    expect(harness.getState().zoom).toBeCloseTo(12.5);
    expect(harness.getState().panX).toBeCloseTo(5.5);
    expect(harness.getState().panY).toBeCloseTo(5);

    const expected = screenToImage(75, 50, harness.getState(), { width: 100, height: 100 }, 20, 20);
    expect(expected).not.toBeNull();
    expect(harness.onHoverPixel).toHaveBeenCalledWith(expected);
  });

  it('keeps tap zoom behavior and advances smoothly while an image zoom key is held', () => {
    const harness = createHarness();

    harness.interaction.setViewerKeyboardZoomInput(createViewerKeyboardZoomInput({ zoomIn: true }));
    expect(harness.getState().zoom).toBeCloseTo(12.5);
    expect(harness.hasScheduledFrame()).toBe(true);

    harness.flushFrame(1000);
    expect(harness.getState().zoom).toBeCloseTo(12.5);

    harness.flushFrame(1020);
    expect(harness.getState().zoom).toBeGreaterThan(12.5);
    expect(harness.getState().zoom).toBeGreaterThan(12.65);
    expect(harness.getState().zoom).toBeLessThan(12.7);
    expect(harness.hasScheduledFrame()).toBe(true);

    const zoomAfterHeldFrame = harness.getState().zoom;
    harness.interaction.setViewerKeyboardZoomInput(createViewerKeyboardZoomInput());
    expect(harness.hasScheduledFrame()).toBe(false);

    harness.flushFrame(1040);
    expect(harness.getState().zoom).toBe(zoomAfterHeldFrame);
  });

  it('is a no-op for image zoom when there is no active image or no valid viewport', () => {
    const noImageHarness = createHarness({}, {
      imageSize: null
    });
    noImageHarness.interaction.handleViewerKeyboardZoom('in');
    expect(noImageHarness.onViewChange).not.toHaveBeenCalled();
    expect(noImageHarness.onHoverPixel).not.toHaveBeenCalled();

    const invalidViewportHarness = createHarness({}, {
      viewport: { width: 0, height: 0 }
    });
    invalidViewportHarness.interaction.handleViewerKeyboardZoom('out');
    expect(invalidViewportHarness.onViewChange).not.toHaveBeenCalled();
    expect(invalidViewportHarness.onHoverPixel).not.toHaveBeenCalled();
  });

  it('zooms panorama FOV in and out while respecting clamps', () => {
    const harness = createHarness({
      viewerMode: 'panorama',
      panoramaHfovDeg: 100
    }, {
      imageSize: { width: 360, height: 180 }
    });

    harness.interaction.handleViewerKeyboardZoom('in');
    expect(harness.getState().panoramaHfovDeg).toBeCloseTo(80);

    harness.interaction.handleViewerKeyboardZoom('out');
    expect(harness.getState().panoramaHfovDeg).toBeCloseTo(100);

    const minHarness = createHarness({
      viewerMode: 'panorama',
      panoramaHfovDeg: 1
    });
    minHarness.interaction.handleViewerKeyboardZoom('in');
    expect(minHarness.getState().panoramaHfovDeg).toBe(1);

    const maxHarness = createHarness({
      viewerMode: 'panorama',
      panoramaHfovDeg: 180
    });
    maxHarness.interaction.handleViewerKeyboardZoom('out');
    expect(maxHarness.getState().panoramaHfovDeg).toBe(180);
  });
});

describe('viewer interaction panorama keyboard orbit', () => {
  it('orbits panorama yaw with left and right keyboard input', () => {
    const harness = createHarness({
      viewerMode: 'panorama'
    }, {
      imageSize: { width: 360, height: 180 }
    });

    harness.interaction.handlePanoramaKeyboardOrbit('right');
    expect(harness.getState().panoramaYawDeg).toBeCloseTo(5);

    harness.interaction.handlePanoramaKeyboardOrbit('left');
    expect(harness.getState().panoramaYawDeg).toBeCloseTo(0);
  });

  it('orbits panorama pitch with up and down keyboard input while respecting clamps', () => {
    const harness = createHarness({
      viewerMode: 'panorama',
      panoramaPitchDeg: 88
    });

    harness.interaction.handlePanoramaKeyboardOrbit('up');
    expect(harness.getState().panoramaPitchDeg).toBe(90);

    harness.interaction.handlePanoramaKeyboardOrbit('up');
    expect(harness.getState().panoramaPitchDeg).toBe(90);

    harness.interaction.handlePanoramaKeyboardOrbit('down');
    expect(harness.getState().panoramaPitchDeg).toBe(85);
  });

  it('refreshes panorama hover from the last pointer position after keyboard orbiting', () => {
    const harness = createHarness({
      viewerMode: 'panorama'
    }, {
      imageSize: { width: 360, height: 180 }
    });

    dispatchPointer(harness.element, 'pointermove', {
      pointerId: 1,
      clientX: 50,
      clientY: 50
    });
    harness.onHoverPixel.mockClear();

    harness.interaction.handlePanoramaKeyboardOrbit('right');

    const expected = screenToPanoramaPixel(50, 50, harness.getState(), { width: 100, height: 100 }, 360, 180);
    expect(expected).not.toBeNull();
    expect(harness.onHoverPixel).toHaveBeenCalledWith(expected);
  });

  it('is a no-op when there is no active image or no valid viewport', () => {
    const noImageHarness = createHarness({
      viewerMode: 'panorama'
    }, {
      imageSize: null
    });
    noImageHarness.interaction.handlePanoramaKeyboardOrbit('right');
    expect(noImageHarness.onViewChange).not.toHaveBeenCalled();
    expect(noImageHarness.onHoverPixel).not.toHaveBeenCalled();

    const invalidViewportHarness = createHarness({
      viewerMode: 'panorama'
    }, {
      viewport: { width: 0, height: 0 }
    });
    invalidViewportHarness.interaction.handlePanoramaKeyboardOrbit('right');
    expect(invalidViewportHarness.onViewChange).not.toHaveBeenCalled();
    expect(invalidViewportHarness.onHoverPixel).not.toHaveBeenCalled();
  });

  it('keeps tap nudge behavior and advances continuously while a key is held', () => {
    const harness = createHarness({
      viewerMode: 'panorama'
    });

    harness.interaction.setPanoramaKeyboardOrbitInput(createPanoramaKeyboardOrbitInput({ right: true }));
    expect(harness.getState().panoramaYawDeg).toBeCloseTo(5);
    expect(harness.hasScheduledFrame()).toBe(true);

    harness.flushFrame(1000);
    expect(harness.getState().panoramaYawDeg).toBeCloseTo(5);

    harness.flushFrame(1020);
    expect(harness.getState().panoramaYawDeg).toBeCloseTo(8);
    expect(harness.hasScheduledFrame()).toBe(true);

    harness.interaction.setPanoramaKeyboardOrbitInput(createPanoramaKeyboardOrbitInput());
    expect(harness.hasScheduledFrame()).toBe(false);

    harness.flushFrame(1040);
    expect(harness.getState().panoramaYawDeg).toBeCloseTo(8);
  });

  it('matches the current vertical orbit feel for single-key nudges on a wide viewport', () => {
    const viewport = { width: 160, height: 90 };
    const rightHarness = createHarness({
      viewerMode: 'panorama'
    }, {
      viewport
    });
    const upHarness = createHarness({
      viewerMode: 'panorama'
    }, {
      viewport
    });
    const expectedDeltaDeg = getPanoramaVerticalFovDeg(rightHarness.getState().panoramaHfovDeg, viewport) * 0.05;

    rightHarness.interaction.handlePanoramaKeyboardOrbit('right');
    upHarness.interaction.handlePanoramaKeyboardOrbit('up');

    expect(rightHarness.getState().panoramaYawDeg).toBeCloseTo(expectedDeltaDeg);
    expect(upHarness.getState().panoramaPitchDeg).toBeCloseTo(expectedDeltaDeg);
  });

  it('combines diagonal held input into a single panorama update', () => {
    const harness = createHarness({
      viewerMode: 'panorama'
    });

    harness.interaction.setPanoramaKeyboardOrbitInput(createPanoramaKeyboardOrbitInput({
      up: true,
      right: true
    }));
    expect(harness.getState().panoramaYawDeg).toBeCloseTo(5);
    expect(harness.getState().panoramaPitchDeg).toBeCloseTo(5);

    harness.flushFrame(1000);
    harness.flushFrame(1020);

    expect(harness.getState().panoramaYawDeg).toBeCloseTo(8);
    expect(harness.getState().panoramaPitchDeg).toBeCloseTo(8);
  });

  it('keeps diagonal held input normalized on a wide viewport', () => {
    const viewport = { width: 160, height: 90 };
    const harness = createHarness({
      viewerMode: 'panorama'
    }, {
      viewport
    });
    const expectedTapDeltaDeg = getPanoramaVerticalFovDeg(harness.getState().panoramaHfovDeg, viewport) * 0.05;
    const expectedHeldDeltaDeg = getPanoramaVerticalFovDeg(harness.getState().panoramaHfovDeg, viewport) * 0.08;

    harness.interaction.setPanoramaKeyboardOrbitInput(createPanoramaKeyboardOrbitInput({
      up: true,
      right: true
    }));
    expect(harness.getState().panoramaYawDeg).toBeCloseTo(expectedTapDeltaDeg);
    expect(harness.getState().panoramaPitchDeg).toBeCloseTo(expectedTapDeltaDeg);

    harness.flushFrame(1000);
    harness.flushFrame(1020);

    expect(harness.getState().panoramaYawDeg).toBeCloseTo(expectedHeldDeltaDeg);
    expect(harness.getState().panoramaPitchDeg).toBeCloseTo(expectedHeldDeltaDeg);
  });

  it('cancels opposite held keys on each axis', () => {
    const harness = createHarness({
      viewerMode: 'panorama'
    });

    harness.interaction.setPanoramaKeyboardOrbitInput(createPanoramaKeyboardOrbitInput({
      left: true,
      right: true,
      up: true,
      down: true
    }));

    expect(harness.getState().panoramaYawDeg).toBe(0);
    expect(harness.getState().panoramaPitchDeg).toBe(0);

    harness.flushFrame(1000);
    harness.flushFrame(1020);

    expect(harness.getState().panoramaYawDeg).toBe(0);
    expect(harness.getState().panoramaPitchDeg).toBe(0);
    expect(harness.onViewChange).not.toHaveBeenCalled();
  });

  it('clamps large frame deltas while held to avoid jumpy camera motion', () => {
    const harness = createHarness({
      viewerMode: 'panorama'
    });

    harness.interaction.setPanoramaKeyboardOrbitInput(createPanoramaKeyboardOrbitInput({ right: true }));
    harness.flushFrame(1000);
    harness.flushFrame(1200);

    expect(harness.getState().panoramaYawDeg).toBeCloseTo(12.5);
  });

  it('refreshes panorama hover from the last pointer position during continuous keyboard orbiting', () => {
    const harness = createHarness({
      viewerMode: 'panorama'
    }, {
      imageSize: { width: 360, height: 180 }
    });

    dispatchPointer(harness.element, 'pointermove', {
      pointerId: 1,
      clientX: 50,
      clientY: 50
    });

    harness.interaction.setPanoramaKeyboardOrbitInput(createPanoramaKeyboardOrbitInput({ right: true }));
    harness.onHoverPixel.mockClear();

    harness.flushFrame(1000);
    harness.flushFrame(1020);

    const expected = screenToPanoramaPixel(50, 50, harness.getState(), { width: 100, height: 100 }, 360, 180);
    expect(expected).not.toBeNull();
    expect(harness.onHoverPixel).toHaveBeenCalledWith(expected);
  });
});

function createHarness(
  stateOverrides: Parameters<typeof createViewerState>[0] = {},
  options: {
    imageSize?: { width: number; height: number } | null;
    viewport?: { width: number; height: number };
    panes?: Array<{ path: number[]; rect: { x: number; y: number; width: number; height: number } }>;
    activePanePath?: number[];
    screenshotRect?: { x: number; y: number; width: number; height: number } | null;
    screenshotRegions?: Array<{ id: string; rect: { x: number; y: number; width: number; height: number } }>;
    activeScreenshotRegionId?: string;
    probeEnabled?: boolean;
    resolveDepthProbePixel?: (point: { x: number; y: number }, state: ViewerState, viewport: ViewportInfo) => ImagePixel | null;
  } = {}
) {
  const element = document.createElement('div');
  document.body.append(element);
  const viewport = options.viewport ?? { width: 100, height: 100 };
  const imageSize = options.imageSize === undefined ? { width: 10, height: 10 } : options.imageSize;
  let activePanePath = options.activePanePath ? [...options.activePanePath] : options.panes?.[0]?.path ?? [];
  const paneInfos = options.panes?.map((pane) => createPaneRenderInfo(pane.path, pane.rect, activePanePath)) ?? null;

  const capturedPointerIds = new Set<number>();
  Object.defineProperty(element, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      left: 0,
      top: 0,
      width: 100,
      height: 100,
      right: 100,
      bottom: 100,
      x: 0,
      y: 0,
      toJSON: () => ({})
    })
  });
  element.setPointerCapture = ((pointerId: number) => {
    capturedPointerIds.add(pointerId);
  }) as typeof element.setPointerCapture;
  element.releasePointerCapture = ((pointerId: number) => {
    capturedPointerIds.delete(pointerId);
  }) as typeof element.releasePointerCapture;
  element.hasPointerCapture = ((pointerId: number) => capturedPointerIds.has(pointerId)) as typeof element.hasPointerCapture;

  let state = createViewerState({
    zoom: 10,
    panX: 5,
    panY: 5,
    displaySelection: createChannelRgbSelection('R', 'G', 'B'),
    ...stateOverrides
  });

  const onViewChange = vi.fn((next) => {
    state = { ...state, ...next };
  });
  const onHoverPixel = vi.fn();
  const onToggleLockPixel = vi.fn();
  const onDraftRoi = vi.fn((draftRoi) => {
    state = { ...state, draftRoi };
  });
  const onCommitRoi = vi.fn((roi) => {
    state = { ...state, roi };
  });
  const onRoiInteractionState = vi.fn((roiInteraction) => {
    state = { ...state, roiInteraction };
  });
  let screenshotRegions = options.screenshotRegions
    ? options.screenshotRegions.map((region) => ({
      id: region.id,
      rect: { ...region.rect }
    }))
    : null;
  let activeScreenshotRegionId = options.activeScreenshotRegionId ?? screenshotRegions?.[0]?.id ?? null;
  let screenshotRect = options.screenshotRect ?? screenshotRegions?.find((region) => region.id === activeScreenshotRegionId)?.rect ?? null;
  const onScreenshotSelectionRectChange = vi.fn((update) => {
    screenshotRect = update.rect;
    if (screenshotRegions && activeScreenshotRegionId) {
      screenshotRegions = screenshotRegions.map((region) => region.id === activeScreenshotRegionId
        ? { ...region, rect: { ...update.rect } }
        : region);
    }
  });
  const onScreenshotSelectionActiveRegionChange = vi.fn((regionId) => {
    activeScreenshotRegionId = regionId;
    screenshotRect = screenshotRegions?.find((region) => region.id === regionId)?.rect ?? screenshotRect;
  });
  const onScreenshotSelectionHandleHover = vi.fn();
  const onScreenshotSelectionResizeActiveChange = vi.fn();
  const onScreenshotSelectionSquareSnapChange = vi.fn();
  const onScreenshotSelectionSnapGuideChange = vi.fn();
  const onActivePaneChange = vi.fn((path: number[]) => {
    activePanePath = [...path];
  });
  let frameCallback: FrameRequestCallback | null = null;
  let nextFrameId = 1;
  const cancelFrame = vi.fn((frameId: number) => {
    if (frameId >= 1) {
      frameCallback = null;
    }
  });

  const interaction = new ViewerInteraction(element, {
    getState: () => state,
    getViewport: () => viewport,
    getActivePane: paneInfos
      ? () => paneInfos.find((pane) => samePath(pane.path, activePanePath)) ?? paneInfos[0]!
      : undefined,
    resolvePaneAtPoint: paneInfos
      ? (point) => paneInfos.find((pane) => isPointInRect(point, pane.rect)) ?? paneInfos[0]!
      : undefined,
    onActivePaneChange: paneInfos ? onActivePaneChange : undefined,
    getImageSize: () => imageSize,
    resolveDepthProbePixel: options.resolveDepthProbePixel,
    onViewChange,
    onHoverPixel,
    onToggleLockPixel,
    isProbeEnabled: () => options.probeEnabled !== false,
    onDraftRoi,
    onCommitRoi,
    onRoiInteractionState,
    getScreenshotSelection: () => ({
      active: screenshotRect !== null,
      rect: screenshotRect,
      activeRegionId: activeScreenshotRegionId,
      regions: screenshotRegions?.map((region) => ({
        id: region.id,
        rect: { ...region.rect }
      }))
    }),
    onScreenshotSelectionRectChange,
    onScreenshotSelectionActiveRegionChange,
    onScreenshotSelectionHandleHover,
    onScreenshotSelectionResizeActiveChange,
    onScreenshotSelectionSquareSnapChange,
    onScreenshotSelectionSnapGuideChange
  }, {
    scheduleFrame: (callback) => {
      frameCallback = callback;
      return nextFrameId++;
    },
    cancelFrame
  });
  activeInteractions.push(interaction);

  return {
    interaction,
    element,
    getState: () => state,
    onViewChange,
    onHoverPixel,
    onToggleLockPixel,
    onDraftRoi,
    onCommitRoi,
    onRoiInteractionState,
    onActivePaneChange,
    onScreenshotSelectionRectChange,
    onScreenshotSelectionActiveRegionChange,
    onScreenshotSelectionHandleHover,
    onScreenshotSelectionResizeActiveChange,
    onScreenshotSelectionSquareSnapChange,
    onScreenshotSelectionSnapGuideChange,
    getScreenshotRect: () => screenshotRect,
    flushFrame: (timestamp: number) => {
      const callback = frameCallback;
      frameCallback = null;
      callback?.(timestamp);
    },
    hasScheduledFrame: () => frameCallback !== null,
    cancelFrame
  };
}

function createPanoramaKeyboardOrbitInput(overrides: Partial<{
  up: boolean;
  left: boolean;
  down: boolean;
  right: boolean;
}> = {}) {
  return {
    up: false,
    left: false,
    down: false,
    right: false,
    ...overrides
  };
}

function createViewerKeyboardNavigationInput(overrides: Partial<{
  up: boolean;
  left: boolean;
  down: boolean;
  right: boolean;
}> = {}) {
  return {
    up: false,
    left: false,
    down: false,
    right: false,
    ...overrides
  };
}

function createPaneRenderInfo(
  path: number[],
  rect: { x: number; y: number; width: number; height: number },
  activePath: number[]
): ViewerPaneRenderInfo {
  return {
    path: [...path],
    rect: { ...rect },
    viewport: {
      width: rect.width,
      height: rect.height
    },
    active: samePath(path, activePath)
  };
}

function isPointInRect(
  point: { x: number; y: number },
  rect: { x: number; y: number; width: number; height: number }
): boolean {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  );
}

function samePath(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((entry, index) => entry === b[index]);
}

function createViewerKeyboardZoomInput(overrides: Partial<{
  zoomIn: boolean;
  zoomOut: boolean;
}> = {}) {
  return {
    zoomIn: false,
    zoomOut: false,
    ...overrides
  };
}

function dispatchPointer(
  element: HTMLElement,
  type: string,
  init: Partial<PointerEventInit> & { pointerId: number; clientX: number; clientY: number }
): void {
  element.dispatchEvent(new PointerEvent(type, {
    bubbles: true,
    button: 0,
    ...init
  }));
}

function dispatchTouchPointer(
  element: HTMLElement,
  type: string,
  init: Partial<PointerEventInit> & { pointerId: number; clientX: number; clientY: number }
): void {
  dispatchPointer(element, type, {
    pointerType: 'touch',
    ...init
  });
}

function dispatchWheel(
  element: HTMLElement,
  init: Partial<WheelEventInit> & { clientX: number; clientY: number }
): WheelEvent {
  const event = new WheelEvent('wheel', {
    bubbles: true,
    cancelable: true,
    ...init
  });
  element.dispatchEvent(event);
  return event;
}
