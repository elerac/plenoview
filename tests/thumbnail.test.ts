import { describe, expect, it } from 'vitest';
import { __debugGetMaterializedChannelCount } from '../src/channel-storage';
import { createDefaultChannelRecognitionSettings } from '../src/channel-recognition-settings';
import { DEFAULT_DISPLAY_GAMMA, computeRec709Luminance, linearToDisplayGammaByte } from '../src/color';
import { createDefaultEnvironmentSphereMaterial } from '../src/environment-sphere-material';
import {
  mapValueToColormapRgbBytes,
  type ColormapLut
} from '../src/colormaps';
import { MUELLER_MATRIX_ELEMENTS } from '../src/mueller';
import { buildDisplaySelectionThumbnailPixels, buildOpenedImageThumbnailPixels } from '../src/thumbnail';
import { createDefaultStokesDegreeModulation } from '../src/stokes';
import {
  createChannelMonoSelection,
  createChannelRgbSelection,
  createInterleavedLayerFromChannels,
  createLayerFromChannels,
  createMuellerMatrixSelection,
  createStokesSelection
} from './helpers/state-fixtures';

function createThumbnailState(
  overrides: Partial<Parameters<typeof buildOpenedImageThumbnailPixels>[3]> = {}
): Parameters<typeof buildOpenedImageThumbnailPixels>[3] {
  return {
    exposureEv: 0,
    channelThumbnailExposureEv: 0,
    displayGamma: DEFAULT_DISPLAY_GAMMA,
    channelThumbnailDisplayGamma: DEFAULT_DISPLAY_GAMMA,
    viewerMode: 'image',
    environmentSphereMaterial: createDefaultEnvironmentSphereMaterial(),
    visualizationMode: 'rgb',
    activeColormapId: null,
    colormapExposureEv: 0,
    colormapGamma: 1,
    colormapRange: null,
    colormapRangeMode: 'alwaysAuto',
    colormapZeroCentered: false,
    colormapReversed: false,
    stokesDegreeModulation: createDefaultStokesDegreeModulation(),
    stokesAolpDegreeModulationMode: 'value',
    stokesAolpDegreeModulationGamma: 1,
    zoom: 1,
    panX: 0,
    panY: 0,
    panoramaYawDeg: 0,
    panoramaPitchDeg: 0,
    panoramaHfovDeg: 60,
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
    roi: null,
    ...overrides
  };
}

const redBlackGreenLut: ColormapLut = {
  id: 'preview',
  label: 'Red / Black / Green',
  entryCount: 3,
  rgba8: new Uint8Array([
    255, 0, 0, 255,
    0, 0, 0, 255,
    0, 255, 0, 255
  ])
};

describe('thumbnail rendering', () => {
  it.each([
    { values: [1, 2, 5], expected: 0.25 },
    { values: [0.25, 0.25, 0.25], expected: 0.25 }
  ])('preserves mono gamma and alpha independently of exposure for $values', ({ values, expected }) => {
    const layer = createLayerFromChannels({ Y: values, A: [1, 0.5, 0] }, 'beauty');
    const state = createThumbnailState({
      displaySelection: createChannelMonoSelection('Y', 'A'),
      exposureEv: 3,
      displayGamma: 2
    });
    const thumbnail = buildOpenedImageThumbnailPixels(layer, 3, 1, state);
    const gray = linearToDisplayGammaByte(expected, state.displayGamma);
    expect(readPixel(thumbnail.data, thumbnail.width, 20, 6)).toEqual([gray, gray, gray, 128]);
  });

  it('normalizes mono thumbnails from sampled min and max', () => {
    const layer = createLayerFromChannels({
      Y: [0, 2]
    }, 'beauty');

    const thumbnail = buildOpenedImageThumbnailPixels(
      layer,
      2,
      1,
      createThumbnailState({
        displaySelection: createChannelMonoSelection('Y')
      })
    );

    expect(thumbnail.width).toBe(40);
    expect(thumbnail.height).toBe(20);
    expect(readPixel(thumbnail.data, thumbnail.width, 5, 10)).toEqual([0, 0, 0, 255]);
    expect(readPixel(thumbnail.data, thumbnail.width, 35, 10)).toEqual([255, 255, 255, 255]);
  });

  it('applies current exposure without implicit rgb absolute max scaling before display gamma encoding', () => {
    const layer = createLayerFromChannels({
      R: [0.25],
      G: [0.5],
      B: [2]
    }, 'beauty');

    const thumbnail = buildOpenedImageThumbnailPixels(
      layer,
      1,
      1,
      createThumbnailState({
        exposureEv: 1,
        displaySelection: createChannelRgbSelection('R', 'G', 'B')
      }),
      {
        autoExposureEnabled: false,
        autoExposurePercentile: 99.5
      }
    );

    expect(readPixel(thumbnail.data, thumbnail.width, 20, 20)).toEqual([
      linearToDisplayGammaByte(0.5),
      linearToDisplayGammaByte(1),
      linearToDisplayGammaByte(4),
      255
    ]);
  });

  it('skips selection re-resolution for already-resolved channel thumbnails', () => {
    const layer = createLayerFromChannels({
      R: [1],
      G: [0],
      B: [0]
    }, 'beauty');
    const state = createThumbnailState();
    const disabledRgbRecognition = {
      ...createDefaultChannelRecognitionSettings(),
      'component.rgb': false
    };
    const selection = createChannelRgbSelection('R', 'G', 'B');

    const reResolved = buildDisplaySelectionThumbnailPixels(
      layer,
      1,
      1,
      state,
      selection,
      40,
      null,
      { channelRecognitionSettings: disabledRgbRecognition }
    );
    const alreadyResolved = buildDisplaySelectionThumbnailPixels(
      layer,
      1,
      1,
      state,
      selection,
      40,
      null,
      {
        channelRecognitionSettings: disabledRgbRecognition,
        selectionAlreadyResolved: true
      }
    );

    expect(readPixel(reResolved.data, reResolved.width, 20, 20)).toEqual([255, 255, 255, 255]);
    expect(readPixel(alreadyResolved.data, alreadyResolved.width, 20, 20)).toEqual([255, 0, 0, 255]);
  });

  it('renders normal-map thumbnails without exposure, gamma, auto-exposure, or colormap preview', () => {
    const layer = createLayerFromChannels({
      'normal.X': [0],
      'normal.Y': [0],
      'normal.Z': [1]
    }, 'normal');
    const state = createThumbnailState({
      exposureEv: 4,
      displayGamma: 4,
      displaySelection: createChannelRgbSelection('normal.X', 'normal.Y', 'normal.Z', null, 'normalMap')
    });

    const thumbnail = buildOpenedImageThumbnailPixels(layer, 1, 1, state, {
      autoExposureEnabled: true,
      autoExposurePercentile: 99.5
    });
    const colormapThumbnail = buildDisplaySelectionThumbnailPixels(
      layer,
      1,
      1,
      state,
      state.displaySelection,
      40,
      {
        visualizationMode: 'colormap',
        colormapRange: { min: 0, max: 1 },
        colormapLut: redBlackGreenLut,
        stokesDegreeModulation: state.stokesDegreeModulation
      }
    );

    expect(readPixel(thumbnail.data, thumbnail.width, 20, 20)).toEqual([128, 128, 255, 255]);
    expect(readPixel(colormapThumbnail.data, colormapThumbnail.width, 20, 20)).toEqual([128, 128, 255, 255]);
  });

  it('applies configured auto EV bounds to dark opened RGB thumbnails', () => {
    const layer = createLayerFromChannels({ R: [2 ** -15], G: [0], B: [0] }, 'beauty');
    const state = createThumbnailState({ displaySelection: createChannelRgbSelection('R', 'G', 'B') });
    const expanded = buildOpenedImageThumbnailPixels(layer, 1, 1, state, {
      autoExposureEnabled: true,
      exposureRange: { minEv: -20, maxEv: 20 }
    });
    const narrowed = buildOpenedImageThumbnailPixels(layer, 1, 1, state, {
      autoExposureEnabled: true,
      exposureRange: { minEv: -5, maxEv: 5 }
    });
    expect(readPixel(expanded.data, expanded.width, 20, 20)).toEqual([255, 0, 0, 255]);
    expect(readPixel(narrowed.data, narrowed.width, 20, 20)).toEqual([
      linearToDisplayGammaByte(2 ** -10), 0, 0, 255
    ]);
  });

  it('applies sampled auto exposure to opened rgb thumbnails without using the outlier max', () => {
    const layer = createLayerFromChannels({
      R: [1, 2, 4, 8, 1000],
      G: [0, 0, 0, 0, 0],
      B: [0, 0, 0, 0, 0]
    }, 'beauty');
    const state = createThumbnailState({
      displaySelection: createChannelRgbSelection('R', 'G', 'B')
    });

    const manualThumbnail = buildOpenedImageThumbnailPixels(layer, 5, 1, state);
    const autoThumbnail = buildOpenedImageThumbnailPixels(layer, 5, 1, state, {
      autoExposureEnabled: true,
      autoExposurePercentile: 99.5
    });

    expect(readPixel(manualThumbnail.data, manualThumbnail.width, 20, 4)).toEqual([255, 0, 0, 255]);
    expect(readPixel(autoThumbnail.data, autoThumbnail.width, 20, 4)).toEqual([
      linearToDisplayGammaByte(0.5),
      0,
      0,
      255
    ]);
    expect(readPixel(autoThumbnail.data, autoThumbnail.width, 28, 4)).toEqual([255, 0, 0, 255]);
  });

  it('applies sampled auto exposure to thumbnails from absolute rgb magnitudes', () => {
    const layer = createLayerFromChannels({
      R: [-1, -2, -4, -8, -1000],
      G: [0, 0.25, 0.5, 1, 1],
      B: [0, 0, 0, 0, 0]
    }, 'beauty');
    const state = createThumbnailState({
      displaySelection: createChannelRgbSelection('R', 'G', 'B')
    });

    const manualThumbnail = buildOpenedImageThumbnailPixels(layer, 5, 1, state);
    const autoThumbnail = buildOpenedImageThumbnailPixels(layer, 5, 1, state, {
      autoExposureEnabled: true,
      autoExposurePercentile: 99.5
    });

    expect(readPixel(manualThumbnail.data, manualThumbnail.width, 28, 4)).toEqual([0, 255, 0, 255]);
    expect(readPixel(autoThumbnail.data, autoThumbnail.width, 28, 4)).toEqual([
      0,
      linearToDisplayGammaByte(0.125),
      0,
      255
    ]);
  });

  it('preserves source alpha in rgb thumbnails', () => {
    const layer = createLayerFromChannels({
      R: [1],
      G: [0],
      B: [0],
      A: [0.25]
    }, 'beauty');

    const thumbnail = buildOpenedImageThumbnailPixels(
      layer,
      1,
      1,
      createThumbnailState({
        displaySelection: createChannelRgbSelection('R', 'G', 'B', 'A')
      })
    );

    expect(readPixel(thumbnail.data, thumbnail.width, 0, 0)).toEqual([255, 0, 0, 64]);
  });

  it('renders wide thumbnails without transparent padding', () => {
    const layer = createLayerFromChannels({
      R: [0, 1],
      G: [0, 1],
      B: [0, 1]
    }, 'beauty');

    const thumbnail = buildOpenedImageThumbnailPixels(
      layer,
      2,
      1,
      createThumbnailState({
        displaySelection: createChannelRgbSelection('R', 'G', 'B')
      })
    );

    expect(thumbnail.width).toBe(40);
    expect(thumbnail.height).toBe(20);
    expect(readPixel(thumbnail.data, thumbnail.width, 0, 5)).toEqual([0, 0, 0, 255]);
    expect(readPixel(thumbnail.data, thumbnail.width, 39, 15)).toEqual([255, 255, 255, 255]);
    expect(readPixel(thumbnail.data, thumbnail.width, 5, 0)).toEqual([0, 0, 0, 255]);
    expect(readPixel(thumbnail.data, thumbnail.width, 35, 19)).toEqual([255, 255, 255, 255]);
  });

  it('renders higher-resolution wide channel thumbnails without transparent padding', () => {
    const layer = createLayerFromChannels({
      R: [0, 1],
      G: [0, 1],
      B: [0, 1]
    }, 'beauty');

    const thumbnail = buildDisplaySelectionThumbnailPixels(
      layer,
      2,
      1,
      createThumbnailState(),
      createChannelRgbSelection('R', 'G', 'B'),
      128
    );

    expect(thumbnail.width).toBe(128);
    expect(thumbnail.height).toBe(64);
    expect(readPixel(thumbnail.data, thumbnail.width, 0, 16)).toEqual([0, 0, 0, 255]);
    expect(readPixel(thumbnail.data, thumbnail.width, 127, 48)).toEqual([255, 255, 255, 255]);
    expect(readPixel(thumbnail.data, thumbnail.width, 16, 0)).toEqual([0, 0, 0, 255]);
    expect(readPixel(thumbnail.data, thumbnail.width, 112, 63)).toEqual([255, 255, 255, 255]);
  });

  it('renders tall thumbnails using the max edge as the limiting dimension', () => {
    const layer = createLayerFromChannels({
      R: [0, 1],
      G: [0, 1],
      B: [0, 1]
    }, 'beauty');

    const thumbnail = buildOpenedImageThumbnailPixels(
      layer,
      1,
      2,
      createThumbnailState({
        displaySelection: createChannelRgbSelection('R', 'G', 'B')
      })
    );

    expect(thumbnail.width).toBe(20);
    expect(thumbnail.height).toBe(40);
    expect(readPixel(thumbnail.data, thumbnail.width, 0, 5)).toEqual([0, 0, 0, 255]);
    expect(readPixel(thumbnail.data, thumbnail.width, 19, 35)).toEqual([255, 255, 255, 255]);
  });

  it('renders higher-resolution tall channel thumbnails using the max edge as the limiting dimension', () => {
    const layer = createLayerFromChannels({
      R: [0, 1],
      G: [0, 1],
      B: [0, 1]
    }, 'beauty');

    const thumbnail = buildDisplaySelectionThumbnailPixels(
      layer,
      1,
      2,
      createThumbnailState(),
      createChannelRgbSelection('R', 'G', 'B'),
      128
    );

    expect(thumbnail.width).toBe(64);
    expect(thumbnail.height).toBe(128);
    expect(readPixel(thumbnail.data, thumbnail.width, 0, 16)).toEqual([0, 0, 0, 255]);
    expect(readPixel(thumbnail.data, thumbnail.width, 63, 112)).toEqual([255, 255, 255, 255]);
  });

  it('does not materialize interleaved channels while sampling the thumbnail', () => {
    const layer = createInterleavedLayerFromChannels({
      R: [0, 1],
      G: [0, 1],
      B: [0, 1]
    });

    expect(__debugGetMaterializedChannelCount(layer)).toBe(0);

    buildOpenedImageThumbnailPixels(
      layer,
      2,
      1,
      createThumbnailState({
        displaySelection: createChannelRgbSelection('R', 'G', 'B')
      })
    );

    expect(__debugGetMaterializedChannelCount(layer)).toBe(0);
  });

  it('renders stokes selections through the shared display-selection thumbnail path', () => {
    const layer = createLayerFromChannels({
      S0: [1, 1],
      S1: [0, 1],
      S2: [0, 0],
      S3: [0, 0]
    }, 'stokes');

    const thumbnail = buildDisplaySelectionThumbnailPixels(
      layer,
      2,
      1,
      createThumbnailState(),
      createStokesSelection('s1_over_s0')
    );

    expect(readPixel(thumbnail.data, thumbnail.width, 5, 10)).toEqual([0, 0, 0, 255]);
    expect(readPixel(thumbnail.data, thumbnail.width, 35, 10)).toEqual([255, 255, 255, 255]);
  });

  it('renders Mueller matrix thumbnails with 4x grid dimensions', () => {
    const layer = createLayerFromChannels(Object.fromEntries(
      MUELLER_MATRIX_ELEMENTS.map((element, index) => [element, [index + 1]])
    ), 'mueller');

    const thumbnail = buildDisplaySelectionThumbnailPixels(
      layer,
      1,
      1,
      createThumbnailState(),
      createMuellerMatrixSelection(),
      4
    );

    expect(thumbnail.width).toBe(4);
    expect(thumbnail.height).toBe(4);
    expect(readPixel(thumbnail.data, thumbnail.width, 0, 0)).toEqual([0, 0, 0, 255]);
    expect(readPixel(thumbnail.data, thumbnail.width, 3, 3)).toEqual([255, 255, 255, 255]);
  });

  it('renders registered scalar stokes previews through the supplied colormap', () => {
    const layer = createLayerFromChannels({
      S0: [1, 1],
      S1: [1, -1],
      S2: [0, 0],
      S3: [0, 0]
    }, 'stokes');

    const thumbnail = buildDisplaySelectionThumbnailPixels(
      layer,
      2,
      1,
      createThumbnailState(),
      createStokesSelection('s1_over_s0'),
      40,
      {
        visualizationMode: 'colormap',
        colormapRange: { min: -1, max: 1 },
        colormapLut: redBlackGreenLut,
        stokesDegreeModulation: createDefaultStokesDegreeModulation()
      }
    );

    expect(readPixel(thumbnail.data, thumbnail.width, 5, 10)).toEqual([0, 255, 0, 255]);
    expect(readPixel(thumbnail.data, thumbnail.width, 35, 10)).toEqual([255, 0, 0, 255]);
  });

  it('preserves source alpha in colormap thumbnail previews', () => {
    const layer = createLayerFromChannels({
      Y: [1],
      A: [0.25]
    }, 'beauty');

    const thumbnail = buildDisplaySelectionThumbnailPixels(
      layer,
      1,
      1,
      createThumbnailState(),
      createChannelMonoSelection('Y', 'A'),
      40,
      {
        visualizationMode: 'colormap',
        colormapRange: { min: 0, max: 1 },
        colormapLut: redBlackGreenLut,
        stokesDegreeModulation: createDefaultStokesDegreeModulation()
      }
    );

    expect(readPixel(thumbnail.data, thumbnail.width, 20, 20)).toEqual([
      ...mapValueToColormapRgbBytes(1, { min: 0, max: 1 }, redBlackGreenLut),
      64
    ]);
  });

  it('uses the grouped rgb stokes mono path for colormap thumbnail previews', () => {
    const layer = createLayerFromChannels({
      'S0.R': [1],
      'S0.G': [1],
      'S0.B': [1],
      'S1.R': [1],
      'S1.G': [0],
      'S1.B': [0],
      'S2.R': [0],
      'S2.G': [0],
      'S2.B': [0],
      'S3.R': [0],
      'S3.G': [0],
      'S3.B': [0]
    }, 'stokesRgb');

    const thumbnail = buildDisplaySelectionThumbnailPixels(
      layer,
      1,
      1,
      createThumbnailState(),
      createStokesSelection('s1_over_s0', 'stokesRgb'),
      40,
      {
        visualizationMode: 'colormap',
        colormapRange: { min: 0, max: 1 },
        colormapLut: redBlackGreenLut,
        stokesDegreeModulation: createDefaultStokesDegreeModulation()
      }
    );

    expect(readPixel(thumbnail.data, thumbnail.width, 20, 20)).toEqual([
      ...mapValueToColormapRgbBytes(computeRec709Luminance(1, 0, 0), { min: 0, max: 1 }, redBlackGreenLut),
      255
    ]);
  });

  it('modulates stokes angle thumbnail previews with the paired degree value', () => {
    const layer = createLayerFromChannels({
      S0: [2],
      S1: [1],
      S2: [0],
      S3: [0]
    }, 'stokes');

    const unmodulated = buildDisplaySelectionThumbnailPixels(
      layer,
      1,
      1,
      createThumbnailState(),
      createStokesSelection('aolp'),
      40,
      {
        visualizationMode: 'colormap',
        colormapRange: { min: 0, max: 1 },
        colormapLut: redBlackGreenLut,
        stokesDegreeModulation: { aolp: false, cop: true, top: true }
      }
    );
    const modulated = buildDisplaySelectionThumbnailPixels(
      layer,
      1,
      1,
      createThumbnailState(),
      createStokesSelection('aolp'),
      40,
      {
        visualizationMode: 'colormap',
        colormapRange: { min: 0, max: 1 },
        colormapLut: redBlackGreenLut,
        stokesDegreeModulation: { aolp: true, cop: true, top: true }
      }
    );

    expect(readPixel(unmodulated.data, unmodulated.width, 20, 20)).toEqual([255, 0, 0, 255]);
    expect(readPixel(modulated.data, modulated.width, 20, 20)).toEqual([128, 0, 0, 255]);
  });

  it('modulates AoLP thumbnail preview saturation when requested', () => {
    const layer = createLayerFromChannels({
      S0: [2],
      S1: [1],
      S2: [0],
      S3: [0]
    }, 'stokes');

    const thumbnail = buildDisplaySelectionThumbnailPixels(
      layer,
      1,
      1,
      createThumbnailState(),
      createStokesSelection('aolp'),
      40,
      {
        visualizationMode: 'colormap',
        colormapRange: { min: 0, max: 1 },
        colormapLut: redBlackGreenLut,
        stokesDegreeModulation: { aolp: true, cop: true, top: true },
        stokesAolpDegreeModulationMode: 'saturation'
      }
    );

    expect(readPixel(thumbnail.data, thumbnail.width, 20, 20)).toEqual([255, 128, 128, 255]);
  });
  it.each(['value', 'saturation'] as const)('applies DoLP gamma to thumbnail %s modulation', (mode) => {
    const layer = createLayerFromChannels({
      S0: [4],
      S1: [1],
      S2: [0],
      S3: [0]
    }, 'stokes');

    const thumbnail = buildDisplaySelectionThumbnailPixels(
      layer,
      1,
      1,
      createThumbnailState(),
      createStokesSelection('aolp'),
      40,
      {
        visualizationMode: 'colormap',
        colormapRange: { min: 0, max: 1 },
        colormapLut: redBlackGreenLut,
        stokesDegreeModulation: { aolp: true, cop: true, top: true },
        stokesAolpDegreeModulationMode: mode,
        stokesAolpDegreeModulationGamma: 2
      }
    );

    expect(readPixel(thumbnail.data, thumbnail.width, 20, 20)).toEqual(mode === 'value' ? [128, 0, 0, 255] : [255, 128, 128, 255]);
  });
});

function readPixel(data: Uint8ClampedArray, width: number, x: number, y: number): [number, number, number, number] {
  const offset = (y * width + x) * 4;
  return [
    data[offset + 0] ?? 0,
    data[offset + 1] ?? 0,
    data[offset + 2] ?? 0,
    data[offset + 3] ?? 0
  ];
}
