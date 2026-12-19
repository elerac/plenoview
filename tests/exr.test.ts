import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getChannelReadView, readChannelValue } from '../src/channel-storage';
import { readExrHeaders } from '../src/exr-metadata';
import { loadExr } from '../src/exr';
import {
  CompressionMethod,
  ExrEncoder,
  SamplePrecision
} from './helpers/exr-fixture-encoder';

describe('exr decode', () => {
  it('decodes cbox_rgb.exr with RGB channels', async () => {
    const testDir = path.dirname(fileURLToPath(import.meta.url));
    const exrPath = path.resolve(testDir, '../public/cbox_rgb.exr');
    const bytes = new Uint8Array(readFileSync(exrPath));

    const image = await loadExr(bytes);

    expect(image.width).toBe(256);
    expect(image.height).toBe(256);

    const first = image.layers[0];
    expect(first.channelNames).toContain('R');
    expect(first.channelNames).toContain('G');
    expect(first.channelNames).toContain('B');
    expect(first.channelStorage.kind).toBe('planar-f32');
    expect(first.channelStorage.channelCount).toBe(first.channelNames.length);
    expect(first.channelStorage.kind === 'planar-f32' && first.channelStorage.pixelsByChannel.R?.length)
      .toBe(image.width * image.height);
    expect(first.analysis.displayLuminanceRangeBySelectionKey).toEqual({});
    expect(first.analysis.finiteRangeByChannel.R).toEqual(expect.objectContaining({
      min: expect.any(Number),
      max: expect.any(Number)
    }));
    const red = getChannelReadView(first, 'R');
    expect(readChannelValue(red, 0)).toBeTypeOf('number');
    expect(first.metadata?.some((entry) => entry.key === 'compression' && entry.value === 'PIZ')).toBe(true);
    expect(first.metadata?.some((entry) => entry.key === 'channels' && entry.value === '3 (R, G, B)')).toBe(true);
  }, 60000);

  it('keeps arbitrary channel names associated with their exact pixels', async () => {
    const encoder = new ExrEncoder(2, 1);
    encoder.addLayer(
      null,
      ['Z', 'R', 'odd.channel', 'B'],
      new Float32Array([
        10, 1, 100, 3,
        20, 2, 200, 4
      ]),
      SamplePrecision.F32,
      CompressionMethod.None
    );

    const image = await loadExr(encoder.encode());
    const layer = image.layers[0];
    expect(layer.channelNames).toEqual(['B', 'R', 'Z', 'odd.channel']);
    expect(Array.from(layer.channelStorage.kind === 'planar-f32'
      ? layer.channelStorage.pixelsByChannel.B ?? []
      : [])).toEqual([3, 4]);
    expect(Array.from(layer.channelStorage.kind === 'planar-f32'
      ? layer.channelStorage.pixelsByChannel.R ?? []
      : [])).toEqual([1, 2]);
    expect(Array.from(layer.channelStorage.kind === 'planar-f32'
      ? layer.channelStorage.pixelsByChannel.Z ?? []
      : [])).toEqual([10, 20]);
    expect(Array.from(layer.channelStorage.kind === 'planar-f32'
      ? layer.channelStorage.pixelsByChannel['odd.channel'] ?? []
      : [])).toEqual([100, 200]);
  });

  it('decodes multipart layers in header order', async () => {
    const encoder = new ExrEncoder(2, 1);
    encoder.addLayer(
      'beauty',
      ['R', 'G', 'B'],
      new Float32Array([1, 2, 3, 4, 5, 6]),
      SamplePrecision.F32,
      CompressionMethod.None
    );
    encoder.addLayer(
      'depth',
      ['Z'],
      new Float32Array([7, 8]),
      SamplePrecision.F32,
      CompressionMethod.None
    );

    const image = await loadExr(encoder.encode());
    expect(image.layers.map((layer) => layer.name)).toEqual(['beauty', 'depth']);
    expect(image.layers.map((layer) => layer.channelNames)).toEqual([
      ['B', 'G', 'R'],
      ['Z']
    ]);
    expect(Array.from(image.layers[1]?.channelStorage.kind === 'planar-f32'
      ? image.layers[1].channelStorage.pixelsByChannel.Z ?? []
      : [])).toEqual([7, 8]);
  });

  it('pads planar channels and includes the zero border in their ranges', async () => {
    const layer = await loadWindow([-1, -1, 2, 2]);
    const red = getChannelReadView(layer, 'R')!;
    const green = getChannelReadView(layer, 'G')!;
    expect(Array.from(red.pixels)).toEqual([
      0, 0, 0, 0,
      0, 1, 2, 0,
      0, 3, 4, 0,
      0, 0, 0, 0
    ]);
    expect(readChannelValue(green, 10)).toBe(-40);
    expect(layer.analysis.finiteRangeByChannel).toEqual({
      R: { min: 0, max: 4 },
      G: { min: -40, max: 0 },
      Z: { min: 0, max: 0 }
    });
  });

  it('excludes clipped extrema and non-finite samples from the displayed range', async () => {
    const layer = await loadWindow([1, 0, 1, 1]);
    expect(Array.from(getChannelReadView(layer, 'R')!.pixels)).toEqual([2, 4]);
    expect(layer.analysis.finiteRangeByChannel).toEqual({
      R: { min: 2, max: 4 },
      G: { min: -40, max: -20 },
      Z: null
    });
  });

  it('clips a shifted window even when its dimensions match the data', async () => {
    const layer = await loadWindow([1, -1, 2, 0]);
    expect(Array.from(getChannelReadView(layer, 'R')!.pixels)).toEqual([0, 0, 2, 0]);
    expect(layer.analysis.finiteRangeByChannel.R).toEqual({ min: 0, max: 2 });
  });

  it('returns only zero padding for disjoint windows', async () => {
    const layer = await loadWindow([-4, 0, -3, 1]);
    expect(Array.from(getChannelReadView(layer, 'R')!.pixels)).toEqual([0, 0, 0, 0]);
    expect(layer.analysis.finiteRangeByChannel.R).toEqual({ min: 0, max: 0 });
  });
});

async function loadWindow(bounds: [number, number, number, number]) {
  const encoder = new ExrEncoder(2, 2);
  encoder.addLayer(
    null,
    ['R', 'G', 'Z'],
    new Float32Array([1, -10, NaN, 2, -20, Infinity, 3, -30, NaN, 4, -40, -Infinity]),
    SamplePrecision.F32,
    CompressionMethod.None
  );
  const bytes = encoder.encode();
  const { headers } = readExrHeaders(bytes);
  const box = headers[0].attributes.find((attribute) => attribute.name === 'displayWindow')!.value;
  const view = new DataView(box.buffer, box.byteOffset, box.byteLength);
  bounds.forEach((value, index) => view.setInt32(index * 4, value, true));
  return (await loadExr(bytes)).layers[0];
}
