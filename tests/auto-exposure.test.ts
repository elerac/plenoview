import { describe, expect, it } from 'vitest';
import {
  computeDisplaySelectionAutoExposure,
  computeDisplaySelectionAutoExposureAsync,
  computeDisplaySelectionAutoExposurePreview
} from '../src/analysis/auto-exposure';
import {
  createChannelMonoSelection,
  createChannelRgbSelection,
  createInterleavedLayerFromChannels,
  createLayerFromChannels
} from './helpers/state-fixtures';

describe('display auto exposure', () => {
  it('matches sorted ranks across repeated magnitudes in sync and chunked selection', async () => {
    const samples = [9, 2, 0, 4, -2, 9, 3, 4, 4, 1, 2, 7, -4, 4, 9, 1, 0, 2];
    const sorted = samples.map(Math.abs).filter(Boolean).sort((a, b) => a - b);
    const layer = createLayerFromChannels({ Y: samples });
    const selection = createChannelMonoSelection('Y');

    for (const percentile of [1, 10, 25, 40, 50, 75, 85, 99.5, 100]) {
      const expected = sorted[Math.floor((sorted.length - 1) * (percentile / 100))];
      const args = [layer, samples.length, 1, selection, 'rgb', percentile] as const;
      expect(computeDisplaySelectionAutoExposure(...args).scalar).toBe(expected);
      const result = await computeDisplaySelectionAutoExposureAsync(...args, {
        chunkSize: 3,
        yieldControl: async () => undefined
      });
      expect(result.scalar).toBe(expected);
    }
  });

  it('preserves both percentile tails across batches of repeated values and skipped pixels', async () => {
    const count = 128 * 1024;
    const selection = createChannelMonoSelection('Y');
    for (const percentile of [1, 25, 75, 99.5, 100]) {
      const samples = Float32Array.from({ length: count }, (_, i) => {
        if (i % 7 === 0) return 0;
        if (i % 13 === 0) return Number.NaN;
        if (i % 17 === 0) return Number.POSITIVE_INFINITY;
        const magnitude = Math.ceil((percentile > 50 ? i + 1 : count - i) / 3);
        return i % 2 === 0 ? magnitude : -magnitude;
      });
      const sorted = samples.map(Math.abs).filter((v) => Number.isFinite(v) && v > 0).sort();
      const expected = sorted[Math.floor((sorted.length - 1) * (percentile / 100))];
      const layer = createLayerFromChannels({ Y: samples });
      const args = [layer, 1024, 128, selection, 'rgb', percentile] as const;
      expect(computeDisplaySelectionAutoExposure(...args).scalar).toBe(expected);
      const result = await computeDisplaySelectionAutoExposureAsync(...args, {
        chunkSize: 4093,
        yieldControl: async () => undefined
      });
      expect(result.scalar).toBe(expected);
    }
  });

  it('avoids a full partition pass for every column in repeated gradient rows', async () => {
    const width = 128;
    const height = 144;
    const layer = createLayerFromChannels({
      Y: Float32Array.from({ length: width * height }, (_, index) => index % width + 1)
    });
    let yields = 0;
    const result = await computeDisplaySelectionAutoExposureAsync(
      layer, width, height, createChannelMonoSelection('Y'), 'rgb', 25,
      { chunkSize: 2048, yieldControl: async () => { yields += 1; } }
    );
    expect(result.scalar).toBe(32);
    expect(yields).toBeLessThan(200);
  });

  it('uses finite components of interleaved RGB pixels and ignores alpha', () => {
    const layer = createInterleavedLayerFromChannels({
      R: [Number.NaN, 0, -2],
      G: [-8, 0, Number.POSITIVE_INFINITY],
      B: [Number.NEGATIVE_INFINITY, 0, 0],
      A: [100, 200, 300]
    });
    const selection = createChannelRgbSelection('R', 'G', 'B', 'A');
    expect(computeDisplaySelectionAutoExposure(layer, 3, 1, selection, 'rgb', 100).scalar).toBe(8);
    expect(computeDisplaySelectionAutoExposurePreview(layer, 3, 1, selection).scalar).toBe(2);
  });

  it('selects the percentile of a constant image in a single partition pass', async () => {
    const layer = createLayerFromChannels({ Y: new Float32Array(256).fill(4) });
    let yields = 0;
    const result = await computeDisplaySelectionAutoExposureAsync(
      layer, 256, 1, createChannelMonoSelection('Y'), 'rgb', 99.5,
      { chunkSize: 64, yieldControl: async () => { yields += 1; } }
    );
    expect(result.scalar).toBe(4);
    // Four chunks each for collecting magnitudes and selecting the percentile.
    expect(yields).toBeLessThanOrEqual(6);
  });

  it('aborts while partitioning a large group of identical magnitudes', async () => {
    const layer = createLayerFromChannels({ Y: new Float32Array(8).fill(4) });
    const controller = new AbortController();
    let yields = 0;
    await expect(computeDisplaySelectionAutoExposureAsync(
      layer, 8, 1, createChannelMonoSelection('Y'), 'rgb', 99.5,
      {
        signal: controller.signal,
        chunkSize: 4,
        yieldControl: async () => {
          // The first yield collects magnitudes and the second partitions them.
          yields += 1;
          if (yields === 2) {
            controller.abort();
          }
        }
      }
    )).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('computes auto exposure from the lower-rank 99.5th percentile rgb absolute max scalar', () => {
    const layer = createLayerFromChannels({
      R: [-1, -2, -4, -8, -1000],
      G: [0, 0, 0, 0, 0],
      B: [0, 0, 0, 0, 0]
    }, 'beauty');

    const autoExposure = computeDisplaySelectionAutoExposure(
      layer,
      5,
      1,
      createChannelRgbSelection('R', 'G', 'B')
    );

    expect(autoExposure.scalar).toBe(8);
    expect(autoExposure.exposureEv).toBe(-3);
    expect(autoExposure.percentile).toBe(99.5);
    expect(autoExposure.source).toBe('rgbAbsMax');
  });

  it('computes preview auto exposure from a bounded low-resolution sample grid', () => {
    const width = 512;
    const values = Array.from({ length: width }, (_, index) => index % 2 === 0 ? 100 : 1);
    const layer = createLayerFromChannels({
      R: values,
      G: new Array(width).fill(0),
      B: new Array(width).fill(0)
    }, 'beauty');

    const preview = computeDisplaySelectionAutoExposurePreview(
      layer,
      width,
      1,
      createChannelRgbSelection('R', 'G', 'B'),
      'rgb',
      100
    );
    const exact = computeDisplaySelectionAutoExposure(
      layer,
      width,
      1,
      createChannelRgbSelection('R', 'G', 'B'),
      'rgb',
      100
    );

    expect(preview.scalar).toBe(1);
    expect(preview.exposureEv).toBe(0);
    expect(exact.scalar).toBe(100);
  });

  it('filters invalid and zero scalars in preview auto exposure', () => {
    const layer = createLayerFromChannels({
      R: [Number.NaN, -1, 0, 4],
      G: [0, 0, 0, 0],
      B: [0, 0, 0, 0]
    }, 'beauty');

    const preview = computeDisplaySelectionAutoExposurePreview(
      layer,
      4,
      1,
      createChannelRgbSelection('R', 'G', 'B'),
      'rgb',
      100
    );

    expect(preview.scalar).toBe(4);
    expect(preview.exposureEv).toBe(-2);
  });

  it('uses the active percentile for preview auto exposure', () => {
    const layer = createLayerFromChannels({
      R: [1, 2, 4, 8, 1000],
      G: [0, 0, 0, 0, 0],
      B: [0, 0, 0, 0, 0]
    }, 'beauty');

    const preview = computeDisplaySelectionAutoExposurePreview(
      layer,
      5,
      1,
      createChannelRgbSelection('R', 'G', 'B'),
      'rgb',
      50
    );

    expect(preview.scalar).toBe(4);
    expect(preview.exposureEv).toBe(-2);
    expect(preview.percentile).toBe(50);
  });

  it('falls back to neutral preview auto exposure when no non-zero magnitudes are available', () => {
    const layer = createLayerFromChannels({
      R: [0, 0],
      G: [0, 0],
      B: [0, 0]
    }, 'beauty');

    const preview = computeDisplaySelectionAutoExposurePreview(
      layer,
      2,
      1,
      createChannelRgbSelection('R', 'G', 'B')
    );

    expect(preview.scalar).toBe(1);
    expect(preview.exposureEv).toBe(0);
  });

  it('matches exact auto exposure on small images', () => {
    const layer = createLayerFromChannels({
      R: [1, 2, 4, 8, 16, 32, 64, 128],
      G: [0, 0, 0, 0, 0, 0, 0, 0],
      B: [0, 0, 0, 0, 0, 0, 0, 0]
    }, 'beauty');
    const selection = createChannelRgbSelection('R', 'G', 'B');

    const exact = computeDisplaySelectionAutoExposure(layer, 4, 2, selection, 'rgb', 75);
    const preview = computeDisplaySelectionAutoExposurePreview(layer, 4, 2, selection, 'rgb', 75);

    expect(preview).toEqual(exact);
  });

  it('computes auto exposure for mono selections from absolute magnitudes', () => {
    const layer = createLayerFromChannels({
      Y: [Number.NaN, -4, 0, 0.25, 2]
    }, 'gray');

    const autoExposure = computeDisplaySelectionAutoExposure(
      layer,
      5,
      1,
      createChannelMonoSelection('Y'),
      'rgb',
      100
    );

    expect(autoExposure.scalar).toBe(4);
    expect(autoExposure.exposureEv).toBe(-2);
  });

  it('falls back to neutral auto exposure when no non-zero magnitudes are available', () => {
    const layer = createLayerFromChannels({
      R: [0, 0],
      G: [0, 0],
      B: [0, 0]
    }, 'beauty');

    const autoExposure = computeDisplaySelectionAutoExposure(
      layer,
      2,
      1,
      createChannelRgbSelection('R', 'G', 'B')
    );

    expect(autoExposure.scalar).toBe(1);
    expect(autoExposure.exposureEv).toBe(0);
  });

  it('returns neutral auto exposure for normal-map selections', () => {
    const layer = createLayerFromChannels({
      'normal.X': [-32],
      'normal.Y': [0],
      'normal.Z': [32]
    }, 'normal');
    const selection = createChannelRgbSelection('normal.X', 'normal.Y', 'normal.Z', null, 'normalMap');

    expect(computeDisplaySelectionAutoExposure(layer, 1, 1, selection, 'rgb', 100)).toMatchObject({
      scalar: 1,
      exposureEv: 0,
      percentile: 100
    });
    expect(computeDisplaySelectionAutoExposurePreview(layer, 1, 1, selection, 'rgb', 100)).toMatchObject({
      scalar: 1,
      exposureEv: 0,
      percentile: 100
    });
  });

  it('aborts chunked auto exposure work before completion', async () => {
    const layer = createLayerFromChannels({
      R: [1, 2, 3, 4],
      G: [0, 0, 0, 0],
      B: [0, 0, 0, 0]
    }, 'beauty');
    const selection = createChannelRgbSelection('R', 'G', 'B');
    const controller = new AbortController();

    await expect(computeDisplaySelectionAutoExposureAsync(
      layer,
      4,
      1,
      selection,
      'rgb',
      99.5,
      {
        signal: controller.signal,
        chunkSize: 1,
        yieldControl: async () => {
          controller.abort();
        }
      }
    )).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('clamps computed auto exposure to the existing exposure range', () => {
    const bright = createLayerFromChannels({
      R: [-4096],
      G: [0],
      B: [0]
    }, 'bright');
    const dark = createLayerFromChannels({
      R: [1 / 2048],
      G: [0],
      B: [0]
    }, 'dark');

    expect(computeDisplaySelectionAutoExposure(bright, 1, 1, createChannelRgbSelection('R', 'G', 'B')).exposureEv)
      .toBe(-10);
    expect(computeDisplaySelectionAutoExposure(dark, 1, 1, createChannelRgbSelection('R', 'G', 'B')).exposureEv)
      .toBe(10);
  });
});
