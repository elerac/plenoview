export interface FloatMipLevel {
  width: number;
  height: number;
  pixels: Float32Array;
}

/**
 * By default, the returned pixels own their storage. With scratch supplied,
 * the result is a view into that buffer. It can start at the source's first
 * element because row-major downsampling writes behind the unread texels.
 */
export function buildNextFloatMipLevel(
  source: Float32Array,
  width: number,
  height: number,
  components: number,
  scratch?: Float32Array
): FloatMipLevel | null {
  validateFloatMipInput(source, width, height, components);
  if (width === 1 && height === 1) {
    return null;
  }

  const nextWidth = Math.max(1, Math.floor(width / 2));
  const nextHeight = Math.max(1, Math.floor(height / 2));
  const length = nextWidth * nextHeight * components;
  if (scratch && (
    scratch.length < length ||
    (scratch.buffer === source.buffer && scratch.byteOffset !== source.byteOffset)
  )) {
    throw new RangeError('Float mip scratch must fit the next level and start at the source offset if shared.');
  }
  const pixels = scratch ? scratch.subarray(0, length) : new Float32Array(length);

  if (width % 2 === 0 && height % 2 === 0) {
    const rowStride = width * components;
    let output = 0;
    for (let y = 0; y < height; y += 2) {
      for (let x = 0; x < width; x += 2) {
        const topLeft = y * rowStride + x * components;
        for (let component = 0; component < components; component += 1) {
          const top = topLeft + component;
          const bottom = top + rowStride;
          // Start at +0 so even an all-negative-zero block averages to +0.
          const sum = 0 + source[top] + source[top + components] + source[bottom] + source[bottom + components];
          pixels[output++] = sum / 4;
        }
      }
    }
  } else if ((width === 1 && height % 2 === 0) || (height === 1 && width % 2 === 0)) {
    for (let i = 0, output = 0; i < source.length; i += 2 * components) {
      for (let component = 0; component < components; component += 1) {
        const index = i + component;
        pixels[output++] = (0 + source[index] + source[index + components]) / 2;
      }
    }
  } else {
    downsampleAreaWeighted(source, width, height, components, pixels, nextWidth, nextHeight);
  }

  return { width: nextWidth, height: nextHeight, pixels };
}

function downsampleAreaWeighted(
  source: Float32Array,
  width: number,
  height: number,
  components: number,
  pixels: Float32Array,
  nextWidth: number,
  nextHeight: number
): void {
  for (let targetY = 0; targetY < nextHeight; targetY += 1) {
    const sourceYStart = targetY * height / nextHeight;
    const sourceYEnd = (targetY + 1) * height / nextHeight;
    const firstSourceY = Math.floor(sourceYStart);
    const lastSourceY = Math.min(height - 1, Math.ceil(sourceYEnd) - 1);

    for (let targetX = 0; targetX < nextWidth; targetX += 1) {
      const sourceXStart = targetX * width / nextWidth;
      const sourceXEnd = (targetX + 1) * width / nextWidth;
      // Reducing 2n + 1 columns to n spans three columns starting at 2x.
      // The middle column always has full weight. For 2n columns the
      // third has zero weight, so skip it entirely to avoid reading NaNs.
      const firstSourceX = 2 * targetX;
      const leftWeight = firstSourceX + 1 - sourceXStart;
      const rightWeight = sourceXEnd - (firstSourceX + 2);
      const targetIndex = (targetY * nextWidth + targetX) * components;
      const sourceArea = (sourceXEnd - sourceXStart) * (sourceYEnd - sourceYStart);

      for (let component = 0; component < components; component += 1) {
        let sum = 0;
        for (let sourceY = firstSourceY; sourceY <= lastSourceY; sourceY += 1) {
          const overlapY = Math.min(sourceY + 1, sourceYEnd) - Math.max(sourceY, sourceYStart);
          const index = (sourceY * width + firstSourceX) * components + component;
          sum += source[index] * (leftWeight * overlapY);
          if (width > 1) {
            sum += source[index + components] * overlapY;
          }
          if (rightWeight > 0) {
            sum += source[index + 2 * components] * (rightWeight * overlapY);
          }
        }
        pixels[targetIndex + component] = sum / sourceArea;
      }
    }
  }
}

function validateFloatMipInput(
  source: Float32Array,
  width: number,
  height: number,
  components: number
): void {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    !Number.isInteger(components) ||
    width <= 0 ||
    height <= 0 ||
    components <= 0 ||
    source.length !== width * height * components
  ) {
    throw new RangeError('Float mip input dimensions do not match the source data.');
  }
}
