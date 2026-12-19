export interface InterleavedChannelStorage {
  kind: 'interleaved-f32';
  pixels: Float32Array;
  channelCount: number;
  channelIndexByName: Record<string, number>;
}

export interface PlanarChannelStorage {
  kind: 'planar-f32';
  channelCount: number;
  channelIndexByName: Record<string, number>;
  pixelsByChannel: Record<string, Float32Array>;
}

export interface FiniteValueRange {
  min: number;
  max: number;
}

export type ChannelStorage = InterleavedChannelStorage | PlanarChannelStorage;

export interface ChannelReadView {
  pixels: Float32Array;
  offset: number;
  stride: number;
}

export interface ChannelStorageBackedLayer {
  channelNames: string[];
  channelStorage: ChannelStorage;
}

interface MaterializedChannelEntry {
  pixels: Float32Array;
  finiteRange: FiniteValueRange | null;
}

const materializedChannels = new WeakMap<InterleavedChannelStorage, Map<string, MaterializedChannelEntry>>();

export function createInterleavedChannelStorage(
  pixels: Float32Array,
  channelNames: string[]
): InterleavedChannelStorage {
  const channelIndexByName = buildChannelIndexByName(channelNames);

  return {
    kind: 'interleaved-f32',
    pixels,
    channelCount: channelNames.length,
    channelIndexByName
  };
}

export function createPlanarChannelStorage(
  pixelsByChannel: Record<string, Float32Array>,
  channelNames: string[]
): PlanarChannelStorage {
  return {
    kind: 'planar-f32',
    channelCount: channelNames.length,
    channelIndexByName: buildChannelIndexByName(channelNames),
    pixelsByChannel
  };
}

function buildChannelIndexByName(channelNames: string[]): Record<string, number> {
  const channelIndexByName: Record<string, number> = {};
  for (let channelIndex = 0; channelIndex < channelNames.length; channelIndex += 1) {
    const channelName = channelNames[channelIndex];
    if (!channelName) {
      continue;
    }
    channelIndexByName[channelName] = channelIndex;
  }

  return channelIndexByName;
}

export function getChannelReadView(
  layer: ChannelStorageBackedLayer,
  channelName: string
): ChannelReadView | null {
  const channelIndex = layer.channelStorage.channelIndexByName[channelName];
  if (channelIndex === undefined) {
    return null;
  }

  if (layer.channelStorage.kind === 'planar-f32') {
    const pixels = layer.channelStorage.pixelsByChannel[channelName];
    if (!pixels) {
      return null;
    }

    return {
      pixels,
      offset: 0,
      stride: 1
    };
  }

  return {
    pixels: layer.channelStorage.pixels,
    offset: channelIndex,
    stride: layer.channelStorage.channelCount
  };
}

export function readChannelValue(view: ChannelReadView | null, pixelIndex: number): number {
  if (!view) {
    return 0;
  }

  return view.pixels[view.offset + pixelIndex * view.stride] ?? 0;
}

export function readPixelChannelValue(
  layer: ChannelStorageBackedLayer,
  pixelIndex: number,
  channelName: string
): number {
  const channelIndex = layer.channelStorage.channelIndexByName[channelName];
  if (channelIndex === undefined) {
    return 0;
  }

  if (layer.channelStorage.kind === 'planar-f32') {
    return layer.channelStorage.pixelsByChannel[channelName]?.[pixelIndex] ?? 0;
  }

  return layer.channelStorage.pixels[pixelIndex * layer.channelStorage.channelCount + channelIndex] ?? 0;
}

export function getChannelDenseArray(
  layer: ChannelStorageBackedLayer,
  channelName: string
): Float32Array | null {
  if (layer.channelStorage.kind === 'planar-f32') {
    return layer.channelStorage.pixelsByChannel[channelName] ?? null;
  }

  const storage = layer.channelStorage;
  let channels = materializedChannels.get(storage);
  const cached = channels?.get(channelName);
  if (cached) {
    return cached.pixels;
  }

  const view = getChannelReadView(layer, channelName);
  if (!view) {
    return null;
  }
  const pixels = new Float32Array(Math.floor(view.pixels.length / view.stride));
  const finiteRange = scanChannel(view, pixels);
  if (!channels) {
    channels = new Map();
    materializedChannels.set(storage, channels);
  }
  channels.set(channelName, { pixels, finiteRange });
  return pixels;
}

export function getFiniteChannelRange(
  layer: ChannelStorageBackedLayer,
  channelName: string
): FiniteValueRange | null {
  if (layer.channelStorage.kind === 'interleaved-f32') {
    const cached = materializedChannels.get(layer.channelStorage)?.get(channelName);
    if (cached) {
      return cached.finiteRange;
    }
  }
  const view = getChannelReadView(layer, channelName);
  return view ? scanChannel(view) : null;
}

// Collect extrema during an interleaved upload, or scan without allocating a dense copy.
function scanChannel({ pixels, offset, stride }: ChannelReadView, output?: Float32Array): FiniteValueRange | null {
  let min = Infinity;
  let max = -Infinity;
  const count = Math.floor(pixels.length / stride);
  for (let i = 0; i < count; i += 1) {
    const value = pixels[offset + i * stride];
    if (output) output[i] = value;
    if (!Number.isFinite(value)) continue;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return min <= max ? { min, max } : null;
}

export function discardMaterializedChannel(
  layer: ChannelStorageBackedLayer,
  channelName: string
): void {
  if (layer.channelStorage.kind !== 'interleaved-f32') {
    return;
  }

  const storageChannels = materializedChannels.get(layer.channelStorage);
  if (!storageChannels) {
    return;
  }

  storageChannels.delete(channelName);
  if (storageChannels.size === 0) {
    materializedChannels.delete(layer.channelStorage);
  }
}

export function __debugGetMaterializedChannelCount(layer: ChannelStorageBackedLayer): number {
  return layer.channelStorage.kind === 'interleaved-f32'
    ? materializedChannels.get(layer.channelStorage)?.size ?? 0
    : 0;
}
