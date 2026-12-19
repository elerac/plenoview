import { createPlanarChannelStorage } from './channel-storage';
import { parseExrMetadata } from './exr-metadata';
import { decodeRawExr } from './exr-runtime';
import type { DecodedExrImage } from './types';

export { getExrRuntimeHeapBytes, releaseSerialExrRuntime } from './exr-runtime';

export async function loadExr(bytes: Uint8Array): Promise<DecodedExrImage> {
  const metadata = parseExrMetadata(bytes);
  const { width, height, layers } = await decodeRawExr(bytes, metadata);
  return {
    width,
    height,
    layers: layers.map((layer, index) => ({
      name: layer.name,
      channelNames: layer.channelNames,
      channelStorage: createPlanarChannelStorage(layer.pixelsByChannel, layer.channelNames),
      analysis: {
        displayLuminanceRangeBySelectionKey: {},
        finiteRangeByChannel: layer.finiteRangeByChannel
      },
      metadata: metadata[index] ?? []
    }))
  };
}
