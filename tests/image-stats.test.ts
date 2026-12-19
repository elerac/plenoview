import { describe, expect, it } from 'vitest';
import {
  computeDisplaySelectionImageStats,
  computeDisplaySelectionImageStatsAsync,
  computeDisplaySelectionLuminanceRange,
  computeDisplaySelectionLuminanceRangeAsync
} from '../src/analysis/image-stats';
import {
  createChannelMonoSelection,
  createChannelRgbSelection,
  createMuellerMatrixSelection,
  createRgbMuellerMatrixSelection,
  createLayerFromChannels,
  createStokesSelection
} from './helpers/state-fixtures';
import { MUELLER_MATRIX_ELEMENTS } from '../src/mueller';

describe('display image stats', () => {
  it('includes a partial last chunk in channel statistics and luminance ranges', async () => {
    const layer = createLayerFromChannels({ Y: [2, Number.NaN, -4, 0, 8], A: [0, 0.5, 1, 1, 2] });
    const args = [layer, 5, 1, createChannelMonoSelection('Y', 'A'), 'rgb'] as const;
    let yields = 0;
    const options = { chunkSize: 2, yieldControl: async () => { yields += 1; } };

    const stats = await computeDisplaySelectionImageStatsAsync(...args, options);
    expect(stats).toEqual(computeDisplaySelectionImageStats(...args));
    expect(stats?.channels).toEqual([
      createExpectedStatsChannel('Mono', -4, 1.5, 8, 4, 1, 0, 0),
      createExpectedStatsChannel('A', 0, 0.9, 2, 5, 0, 0, 0)
    ]);
    expect(yields).toBe(2);
    const range = await computeDisplaySelectionLuminanceRangeAsync(...args, options);
    expect(range).toEqual({ min: -4, max: 8 });
    expect(yields).toBe(4);
  });

  it('tracks invalid spectral Stokes samples and signed values across chunks', async () => {
    const layer = createLayerFromChannels({
      'S0.450nm': [1, 1, 1],
      'S0.550nm': [1, 1, 1],
      'S0.650nm': [1, 1, 1],
      'S1.450nm': [-0.5, Number.NaN, 0.25],
      'S1.550nm': [-0.5, 0, 0.25],
      'S1.650nm': [-0.5, 0, 0.25],
      'S2.450nm': [0, 0, 0],
      'S2.550nm': [0, 0, 0],
      'S2.650nm': [0, 0, 0]
    });
    const selection = createStokesSelection('s1_over_s0', 'stokesSpectralRgb');
    const stats = await computeDisplaySelectionImageStatsAsync(layer, 3, 1, selection, 'rgb', {
      chunkSize: 1,
      yieldControl: async () => undefined
    });
    expect(stats?.channels).toEqual(['R', 'G', 'B'].map((label) =>
      createExpectedStatsChannel(label, -0.5, -0.125, 0.25, 2, 1, 0, 0)
    ));
  });

  it('computes display luminance ranges directly from decoded source channels', () => {
    const layer = createLayerFromChannels({
      R: [0.25, 0.75],
      G: [0.25, 0.75],
      B: [0.25, 0.75]
    });

    expect(computeDisplaySelectionLuminanceRange(
      layer,
      2,
      1,
      createChannelMonoSelection('R')
    )).toEqual({ min: 0.25, max: 0.75 });
  });

  it('computes whole-image stats for active display selections and counts invalid values', () => {
    const layer = createLayerFromChannels({
      R: [1, 2, Number.NaN, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY],
      G: [0, -2, 4, 6, 8],
      B: [Number.NaN, Number.NaN, Number.NaN, Number.NaN, Number.NaN],
      A: [0.5, Number.POSITIVE_INFINITY, 1, Number.NEGATIVE_INFINITY, Number.NaN]
    });

    const stats = computeDisplaySelectionImageStats(
      layer,
      5,
      1,
      createChannelRgbSelection('R', 'G', 'B', 'A')
    );

    expect(stats).toEqual({
      width: 5,
      height: 1,
      pixelCount: 5,
      channels: [
        createExpectedStatsChannel('R', 1, 1.5, 2, 2, 1, 1, 1),
        createExpectedStatsChannel('G', -2, 3.2, 8, 5, 0, 0, 0),
        createExpectedStatsChannel('B', null, null, null, 0, 5, 0, 0),
        createExpectedStatsChannel('A', 0.5, 0.75, 1, 2, 1, 1, 1)
      ]
    });
  });

  it('omits synthetic blue from grouped UV image stats', () => {
    const layer = createLayerFromChannels({
      U: [1, 2],
      V: [3, 5]
    });

    const stats = computeDisplaySelectionImageStats(
      layer,
      2,
      1,
      createChannelRgbSelection('U', 'V', null)
    );

    expect(stats?.channels).toEqual([
      createExpectedStatsChannel('R', 1, 1.5, 2, 2, 0, 0, 0),
      createExpectedStatsChannel('G', 3, 4, 5, 2, 0, 0, 0)
    ]);
  });

  it('keeps normal-map image stats on the raw source channel values', () => {
    const layer = createLayerFromChannels({
      'normal.X': [-1, 0, 1],
      'normal.Y': [0, 1, Number.NaN],
      'normal.Z': [1, Number.POSITIVE_INFINITY, -1]
    });

    const stats = computeDisplaySelectionImageStats(
      layer,
      3,
      1,
      createChannelRgbSelection('normal.X', 'normal.Y', 'normal.Z', null, 'normalMap')
    );

    expect(stats?.channels).toEqual([
      createExpectedStatsChannel('R', -1, 0, 1, 3, 0, 0, 0),
      createExpectedStatsChannel('G', 0, 0.5, 1, 2, 1, 0, 0),
      createExpectedStatsChannel('B', -1, 0, 1, 2, 0, 0, 1)
    ]);
  });

  it('computes Mueller matrix stats over the 4x display grid', () => {
    const layer = createLayerFromChannels(Object.fromEntries(
      MUELLER_MATRIX_ELEMENTS.map((element, index) => [element, [index + 1]])
    ));

    expect(computeDisplaySelectionLuminanceRange(
      layer,
      1,
      1,
      createMuellerMatrixSelection()
    )).toEqual({ min: 1, max: 16 });

    expect(computeDisplaySelectionImageStats(
      layer,
      1,
      1,
      createMuellerMatrixSelection()
    )).toEqual({
      width: 4,
      height: 4,
      pixelCount: 16,
      channels: [
        createExpectedStatsChannel('Mono', 1, 8.5, 16, 16, 0, 0, 0)
      ]
    });
  });

  it('computes RGB Mueller matrix stats over the 4x display grid', () => {
    const layer = createLayerFromChannels(Object.fromEntries(
      MUELLER_MATRIX_ELEMENTS.flatMap((element, index) => [
        [`${element}.R`, [index + 1]],
        [`${element}.G`, [index + 21]],
        [`${element}.B`, [index + 41]]
      ])
    ));

    expect(computeDisplaySelectionImageStats(
      layer,
      1,
      1,
      createRgbMuellerMatrixSelection()
    )).toEqual({
      width: 4,
      height: 4,
      pixelCount: 16,
      channels: [
        createExpectedStatsChannel('R', 1, 8.5, 16, 16, 0, 0, 0),
        createExpectedStatsChannel('G', 21, 28.5, 36, 16, 0, 0, 0),
        createExpectedStatsChannel('B', 41, 48.5, 56, 16, 0, 0, 0)
      ]
    });
  });

  it('aborts chunked luminance and image stats work before completion', async () => {
    const layer = createLayerFromChannels({
      R: [1, 2, 3, 4],
      G: [0, 0, 0, 0],
      B: [0, 0, 0, 0]
    }, 'beauty');
    const selection = createChannelRgbSelection('R', 'G', 'B');

    async function expectAbort(
      run: (options: {
        signal: AbortSignal;
        chunkSize: number;
        yieldControl: () => Promise<void>;
      }) => Promise<unknown>
    ) {
      const controller = new AbortController();
      await expect(run({
        signal: controller.signal,
        chunkSize: 1,
        yieldControl: async () => {
          controller.abort();
        }
      })).rejects.toMatchObject({ name: 'AbortError' });
    }

    await expectAbort((options) => computeDisplaySelectionLuminanceRangeAsync(
      layer,
      4,
      1,
      selection,
      'rgb',
      options
    ));
    await expectAbort((options) => computeDisplaySelectionImageStatsAsync(
      layer,
      4,
      1,
      selection,
      'rgb',
      options
    ));
  });
});

function createExpectedStatsChannel(
  label: string,
  min: number | null,
  mean: number | null,
  max: number | null,
  validPixelCount: number,
  nanPixelCount: number,
  negativeInfinityPixelCount: number,
  positiveInfinityPixelCount: number
) {
  return {
    label,
    min,
    mean,
    max,
    validPixelCount,
    nanPixelCount,
    negativeInfinityPixelCount,
    positiveInfinityPixelCount
  };
}
