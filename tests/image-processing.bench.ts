import { readFileSync } from 'node:fs';
import { bench } from 'vitest';
import { computeDisplaySelectionAutoExposure } from '../src/analysis/auto-exposure';
import { computeDisplaySelectionImageStats } from '../src/analysis/image-stats';
import { createPngBytesFromPixels } from '../src/export-image';
import { loadExr } from '../src/exr';
import { readExrHeaders } from '../src/exr-metadata';
import {
  createChannelMonoSelection,
  createChannelRgbSelection,
  createLayerFromChannels,
  createSpectralRgbSelection
} from './helpers/state-fixtures';

// Change only the in-memory display window. The compressed 256×256 RGB data stays intact.
const cropped = readFileSync(new URL('../public/cbox_rgb.exr', import.meta.url));
const box = readExrHeaders(cropped).headers[0].attributes.find(({ name }) => name === 'displayWindow')!.value;
const bounds = new DataView(box.buffer, box.byteOffset, box.byteLength);
bounds.setInt32(8, 4095, true);
bounds.setInt32(12, 2159, true);

bench('Decode a 256×256 crop into a 4096×2160 display', async () => {
  await loadExr(cropped);
});

const mono = createChannelMonoSelection('Y');
const flat = createLayerFromChannels({ Y: new Float32Array(128 * 128).fill(2) });
const varied = createLayerFromChannels({
  Y: Float32Array.from({ length: 128 * 128 }, (_, index) => (index * 7919) % 16384 + 1)
});

bench('Auto exposure, uniform 128×128', () => {
  computeDisplaySelectionAutoExposure(flat, 128, 128, mono);
});

bench('Auto exposure, distinct values 128×128', () => {
  computeDisplaySelectionAutoExposure(varied, 128, 128, mono);
});

const bands: Record<string, Float32Array> = {};
for (let nm = 400; nm <= 700; nm += 10) {
  bands[`${nm}nm`] = new Float32Array(512 * 512).fill(nm / 700);
}
const spectral = createLayerFromChannels(bands);
const rgb = createSpectralRgbSelection();

bench('Image statistics, 512×512 with 31 spectral bands', () => {
  computeDisplaySelectionImageStats(spectral, 512, 512, rgb);
});

const width = 1920;
const height = 1080;

function createSeededChannel(seed: number): Float32Array {
  const pixels = new Float32Array(width * height);
  for (let i = 0; i < pixels.length; i += 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    pixels[i] = seed / 2 ** 30;
  }
  return pixels;
}

const planar = createLayerFromChannels({
  R: createSeededChannel(1),
  G: createSeededChannel(2),
  B: createSeededChannel(3)
});
const channelRgb = createChannelRgbSelection();

bench('Auto exposure, 1920×1080 planar RGB, 99.5th percentile', () => {
  computeDisplaySelectionAutoExposure(planar, width, height, channelRgb);
});

bench('Image statistics, 1920×1080 planar RGB', () => {
  computeDisplaySelectionImageStats(planar, width, height, channelRgb);
});

const data = new Uint8ClampedArray(width * height * 4);
for (let i = 0; i < width * height; i += 1) {
  data[4 * i] = 255 * (i % width) / (width - 1);
  data[4 * i + 1] = 255 * Math.floor(i / width) / (height - 1);
  data[4 * i + 3] = 255;
}

bench('PNG encoding, 1920×1080 RGBA gradient, level 9', () => {
  createPngBytesFromPixels({ width, height, data }, { compressionLevel: 9 });
});
