import { describe, expect, it } from 'vitest';
import {
  buildLoadedSession,
  buildReloadedSession,
  buildReloadedSessionState,
  buildResetSessionBaseState,
  buildSwitchedSessionState
} from '../src/app/session-resource';
import { MUELLER_MATRIX_ELEMENTS } from '../src/mueller';
import { createInitialState } from '../src/viewer-store';
import { createImage, createLayerFromChannels, createMuellerMatrixSelection } from './helpers/state-fixtures';
import type { DecodedExrImage, OpenedImageSession } from '../src/types';

describe('session resource ROI handling', () => {
  it('clamps ROIs to the reloaded image bounds', () => {
    const previousImage = createImage([
      createLayerFromChannels({
        R: [1, 2, 3, 4],
        G: [1, 2, 3, 4],
        B: [1, 2, 3, 4]
      })
    ]);
    const decoded = {
      width: 1,
      height: 2,
      layers: [createLayerFromChannels({ R: [1, 2], G: [1, 2], B: [1, 2] })]
    };

    const nextState = buildReloadedSessionState(
      {
        ...createInitialState(),
        roi: { x0: 0, y0: 0, x1: 1, y1: 1 }
      },
      previousImage,
      decoded
    );

    expect(nextState.roi).toEqual({ x0: 0, y0: 0, x1: 0, y1: 1 });
  });

  it('clears ROIs that no longer intersect the reloaded image', () => {
    const previousImage = createImage([
      createLayerFromChannels({
        R: [1, 2, 3, 4],
        G: [1, 2, 3, 4],
        B: [1, 2, 3, 4]
      })
    ]);
    const decoded = {
      width: 1,
      height: 1,
      layers: [createLayerFromChannels({ R: [1], G: [1], B: [1] })]
    };

    const nextState = buildReloadedSessionState(
      {
        ...createInitialState(),
        roi: { x0: 3, y0: 3, x1: 4, y1: 4 }
      },
      previousImage,
      decoded
    );

    expect(nextState.roi).toBeNull();
  });

  it('clamps Mueller display coordinates after a reload falls back to source-sized display', () => {
    const nextState = buildReloadedSessionState(
      {
        ...createInitialState(),
        displaySelection: createMuellerMatrixSelection(),
        lockedPixel: { ix: 3, iy: 3 },
        roi: { x0: 0, y0: 0, x1: 3, y1: 3 }
      },
      createMuellerImage(1, 1),
      createSizedImage(1, 1)
    );

    expect(nextState.displaySelection).toMatchObject({ kind: 'channelRgb' });
    expect(nextState.lockedPixel).toBeNull();
    expect(nextState.roi).toEqual({ x0: 0, y0: 0, x1: 0, y1: 0 });
  });
});

describe('session resource display names', () => {
  it('preserves custom display names when reloading a session', () => {
    const decoded = createSizedImage(2, 2);
    const session: OpenedImageSession = {
      id: 'session-1',
      filename: 'image.exr',
      displayName: 'Hero Plate.exr',
      displayNameIsCustom: true,
      fileSizeBytes: 16,
      source: { kind: 'url', url: '/image.exr' },
      decoded,
      state: createInitialState()
    };

    const reloaded = buildReloadedSession(session, createSizedImage(4, 4), session.state);

    expect(reloaded).toMatchObject({
      filename: 'image.exr',
      displayName: 'Hero Plate.exr',
      displayNameIsCustom: true,
      source: { kind: 'url', url: '/image.exr' }
    });
  });

  it('normalizes explicit display names when loading and falls back for blank names', () => {
    const sharedArgs = {
      sessionId: 'session-1',
      decoded: createSizedImage(2, 2),
      filename: 'image.exr',
      fileSizeBytes: 16,
      source: { kind: 'url' as const, url: '/image.exr' },
      existingSessions: [],
      defaultColormapId: '0',
      viewport: { width: 200, height: 100 },
      currentSessionState: createInitialState(),
      hasActiveSession: false,
      previousImage: null,
      autoFitImageOnSelect: false
    };

    expect(buildLoadedSession({
      ...sharedArgs,
      displayName: '  Hero Plate.exr  '
    })).toMatchObject({
      displayName: 'Hero Plate.exr',
      displayNameIsCustom: true
    });
    const blankDisplayNameSession = buildLoadedSession({
      ...sharedArgs,
      displayName: '   '
    });
    expect(blankDisplayNameSession.displayName).toBe('image.exr');
    expect(blankDisplayNameSession.displayNameIsCustom).toBeUndefined();
  });
});

describe('session resource auto-fit handling', () => {
  it('fits and clamps overlays to the carried Mueller display when loading another image', () => {
    const currentSessionState = {
      ...createInitialState(),
      displaySelection: createMuellerMatrixSelection(),
      lockedPixel: { ix: 7, iy: 3 },
      roi: { x0: 1, y0: 1, x1: 11, y1: 11 }
    };
    const session = buildLoadedSession({
      sessionId: 'session-2',
      decoded: createMuellerImage(2, 1),
      filename: 'second.exr',
      fileSizeBytes: 16,
      source: { kind: 'url', url: '/second.exr' },
      existingSessions: [],
      defaultColormapId: '0',
      viewport: { width: 80, height: 40 },
      currentSessionState,
      hasActiveSession: true,
      previousImage: createMuellerImage(3, 3),
      autoFitImageOnSelect: true
    });

    expect(session.state).toMatchObject({
      displaySelection: currentSessionState.displaySelection,
      lockedPixel: { ix: 7, iy: 3 },
      roi: { x0: 1, y0: 1, x1: 7, y1: 3 },
      zoom: 10,
      panX: 4,
      panY: 2
    });
    expect(session.state.displaySelection).not.toBe(currentSessionState.displaySelection);
    expect(currentSessionState.roi).toEqual({ x0: 1, y0: 1, x1: 11, y1: 11 });
  });

  it.each(['panorama', '3d'] as const)('prepares a fitted image view when loading from %s mode', (viewerMode) => {
    const session = buildLoadedSession({
      sessionId: 'session-2',
      decoded: createSizedImage(8, 8),
      filename: 'second.exr',
      fileSizeBytes: 16,
      source: { kind: 'url', url: '/second.exr' },
      existingSessions: [],
      defaultColormapId: '0',
      viewport: { width: 200, height: 100 },
      currentSessionState: { ...createInitialState(), viewerMode, zoom: 3, panX: 4, panY: 5 },
      hasActiveSession: true,
      previousImage: createSizedImage(6, 6),
      autoFitImageOnSelect: false
    });

    expect(session.state).toMatchObject({
      viewerMode: viewerMode === '3d' ? 'image' : 'panorama',
      zoom: 12.5,
      panX: 4,
      panY: 4
    });
  });

  it('carries environment sphere material and sample ceiling across session switches and resets', () => {
    const decoded = createSizedImage(2, 2);
    const storedState = createInitialState();
    const session: OpenedImageSession = {
      id: 'session-2',
      filename: 'second.exr',
      displayName: 'second.exr',
      fileSizeBytes: 16,
      source: { kind: 'url', url: '/second.exr' },
      decoded,
      state: storedState
    };
    const currentState = {
      ...createInitialState(),
      pathTracingMaxSamples: 262_144,
      environmentSphereMaterial: {
        ...createInitialState().environmentSphereMaterial,
        diffuseReflectance: { r: 0.2, g: 0.3, b: 0.4 },
        alpha: 0.35,
        distribution: 'ggx' as const,
        nonlinear: true
      }
    };

    const switched = buildSwitchedSessionState(session, currentState, decoded);
    const reset = buildResetSessionBaseState(session, currentState, '0');

    expect(switched.pathTracingMaxSamples).toBe(262_144);
    expect(reset.pathTracingMaxSamples).toBe(262_144);
    expect(switched.environmentSphereMaterial).toEqual(currentState.environmentSphereMaterial);
    expect(switched.environmentSphereMaterial).not.toBe(currentState.environmentSphereMaterial);
    expect(reset.environmentSphereMaterial).toEqual(currentState.environmentSphereMaterial);
    expect(reset.environmentSphereMaterial).not.toBe(currentState.environmentSphereMaterial);
  });

  it('preserves the carried image view when loading with auto-fit disabled', () => {
    const session = buildLoadedSession({
      sessionId: 'session-2',
      decoded: createSizedImage(8, 8),
      filename: 'second.exr',
      fileSizeBytes: 16,
      source: { kind: 'url', url: '/second.exr' },
      existingSessions: [],
      defaultColormapId: '0',
      viewport: { width: 200, height: 100 },
      currentSessionState: {
        ...createInitialState(),
        zoom: 3,
        panX: 4,
        panY: 5
      },
      hasActiveSession: true,
      previousImage: createSizedImage(6, 6),
      autoFitImageOnSelect: false
    });

    expect(session.state).toMatchObject({
      zoom: 3,
      panX: 5,
      panY: 6
    });
  });

  it('fits the newly active image when loading with auto-fit enabled', () => {
    const session = buildLoadedSession({
      sessionId: 'session-2',
      decoded: createSizedImage(8, 8),
      filename: 'second.exr',
      fileSizeBytes: 16,
      source: { kind: 'url', url: '/second.exr' },
      existingSessions: [],
      defaultColormapId: '0',
      viewport: { width: 200, height: 100 },
      currentSessionState: {
        ...createInitialState(),
        zoom: 3,
        panX: 4,
        panY: 5
      },
      hasActiveSession: true,
      previousImage: createSizedImage(6, 6),
      autoFitImageOnSelect: true
    });

    expect(session.state).toMatchObject({
      zoom: 12.5,
      panX: 4,
      panY: 4
    });
  });

  it('fits loaded images inside supplied insets', () => {
    const session = buildLoadedSession({
      sessionId: 'session-1',
      decoded: createSizedImage(100, 50),
      filename: 'first.exr',
      fileSizeBytes: 16,
      source: { kind: 'url', url: '/first.exr' },
      existingSessions: [],
      defaultColormapId: '0',
      viewport: { width: 224, height: 124 },
      fitInsets: {
        top: 24,
        right: 0,
        bottom: 0,
        left: 24
      },
      currentSessionState: createInitialState(),
      hasActiveSession: false,
      previousImage: null,
      autoFitImageOnSelect: false
    });

    expect(session.state).toMatchObject({
      zoom: 2,
      panX: 44,
      panY: 19
    });
  });
});

function createSizedImage(width: number, height: number): DecodedExrImage {
  const pixelCount = width * height;
  return {
    width,
    height,
    layers: [
      createLayerFromChannels({
        R: new Float32Array(pixelCount).fill(1),
        G: new Float32Array(pixelCount).fill(1),
        B: new Float32Array(pixelCount).fill(1)
      })
    ]
  };
}

function createMuellerImage(width: number, height: number): DecodedExrImage {
  const pixelCount = width * height;
  return {
    width,
    height,
    layers: [
      createLayerFromChannels(Object.fromEntries(
        MUELLER_MATRIX_ELEMENTS.map((element, index) => [
          element,
          new Float32Array(pixelCount).fill(index + 1)
        ])
      ))
    ]
  };
}
