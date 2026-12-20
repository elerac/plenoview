import type { FiniteValueRange } from './channel-storage';
import type { ExrMetadataEntry } from './types';

interface Box2i {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

// Resolve the intersection once per part. A null result means a plain channel copy.
export function resolveExrWindow(
  metadata: ExrMetadataEntry[],
  layerIndex: number,
  dataWidth: number,
  dataHeight: number,
  width: number,
  height: number
) {
  const data = parseBox2iMetadata(metadata.find((entry) => entry.key === 'dataWindow')?.value);
  const display = parseBox2iMetadata(metadata.find((entry) => entry.key === 'displayWindow')?.value);
  if (!data && (dataWidth !== width || dataHeight !== height)) {
    throw new Error(`Decoded EXR layer ${layerIndex} has cropped pixels but no dataWindow metadata.`);
  }
  if (data && (getBoxWidth(data) !== dataWidth || getBoxHeight(data) !== dataHeight)) {
    throw new Error(`Decoded EXR layer ${layerIndex} data window does not match its pixel dimensions.`);
  }
  if (display && (getBoxWidth(display) !== width || getBoxHeight(display) !== height)) {
    throw new Error(
      `Decoded EXR layer ${layerIndex} uses a different display size; multipart display sizes must match.`
    );
  }
  if (!data) return null;

  const dx = data.minX - (display?.minX ?? 0);
  const dy = data.minY - (display?.minY ?? 0);
  if (dx === 0 && dy === 0 && dataWidth === width && dataHeight === height) return null;

  const x = Math.max(0, dx);
  const y = Math.max(0, dy);
  const columns = Math.max(0, Math.min(width, dx + dataWidth) - x);
  const rows = Math.max(0, Math.min(height, dy + dataHeight) - y);
  const clipped = columns !== dataWidth || rows !== dataHeight;
  const padded = columns !== width || rows !== height;

  return function copyChannel(source: Float32Array, range: FiniteValueRange | null) {
    const pixels = new Float32Array(width * height);
    // TinyEXR already computed the extrema. Only clipping can remove them.
    let min = padded ? 0 : Infinity;
    let max = padded ? 0 : -Infinity;
    if (!clipped && range) {
      min = Math.min(min, range.min);
      max = Math.max(max, range.max);
    }
    for (let row = 0; row < rows && columns > 0; row += 1) {
      const start = (y - dy + row) * dataWidth + x - dx;
      const values = source.subarray(start, start + columns);
      pixels.set(values, (y + row) * width + x);
      if (clipped) {
        for (let i = 0; i < columns; i += 1) {
          const value = values[i];
          if (!Number.isFinite(value)) continue;
          if (value < min) min = value;
          if (value > max) max = value;
        }
      }
    }
    return { pixels, range: min <= max ? { min, max } : null };
  };
}

export function parseBox2iMetadata(value: string | undefined): Box2i | null {
  if (!value) {
    return null;
  }

  const match = /^\[(-?\d+),(-?\d+)\]-\[(-?\d+),(-?\d+)\]$/u.exec(value.trim());
  if (!match) {
    return null;
  }

  const [, minX, minY, maxX, maxY] = match;
  return {
    minX: Number(minX),
    minY: Number(minY),
    maxX: Number(maxX),
    maxY: Number(maxY)
  };
}

function getBoxWidth(box: Box2i): number {
  return Math.max(0, box.maxX - box.minX + 1);
}

function getBoxHeight(box: Box2i): number {
  return Math.max(0, box.maxY - box.minY + 1);
}
