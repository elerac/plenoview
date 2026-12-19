import { readChannelValue } from '../channel-storage';
import { clampExposureEv, DEFAULT_EXPOSURE_RANGE, type ExposureRange } from '../exposure-settings';
import { isNormalMapSelection, type DisplaySelection } from '../display-model';
import { resolveDisplayImageSize } from '../display-size';
import type { DecodedLayer, VisualizationMode } from '../types';
import {
  createDisplayPixelValues,
  readDisplaySelectionPixelValuesAtIndex,
  resolveDisplaySelectionEvaluator,
  sanitizeDisplayValue,
  type DisplayEvaluationOptions,
  type DisplayPixelValues,
  type DisplaySelectionEvaluator
} from '../display/evaluator';
import {
  runCooperativeCompute,
  runSynchronousCompute,
  selectKthFloat32Chunks,
  type CooperativeComputeOptions
} from './compute';

export const AUTO_EXPOSURE_PERCENTILE = 99.5;
export const AUTO_EXPOSURE_PERCENTILE_MIN = 1;
export const AUTO_EXPOSURE_PERCENTILE_MAX = 100;
export const AUTO_EXPOSURE_PERCENTILE_STEP = 0.1;
export const AUTO_EXPOSURE_SOURCE = 'rgbAbsMax' as const;
export const AUTO_EXPOSURE_PREVIEW_MAX_EDGE = 256;
const MIN_AUTO_EXPOSURE_BUFFER_SAMPLES = 32_768;

export interface AutoExposureResult {
  scalar: number;
  exposureEv: number;
  percentile: number;
  source: typeof AUTO_EXPOSURE_SOURCE;
}

export function createAutoExposureResult(
  scalar: number,
  percentile = AUTO_EXPOSURE_PERCENTILE,
  exposureRange: ExposureRange = DEFAULT_EXPOSURE_RANGE
): AutoExposureResult {
  const normalizedScalar = normalizeAutoExposureScalar(scalar);
  return {
    scalar: normalizedScalar,
    exposureEv: computeAutoExposureEvFromScalar(normalizedScalar, exposureRange),
    percentile,
    source: AUTO_EXPOSURE_SOURCE
  };
}

export function computeAutoExposureEvFromScalar(
  scalar: number,
  exposureRange: ExposureRange = DEFAULT_EXPOSURE_RANGE
): number {
  const normalizedScalar = normalizeAutoExposureScalar(scalar);
  if (normalizedScalar === 1) {
    return 0;
  }

  return clampAutoExposureEv(-Math.log2(normalizedScalar), exposureRange);
}

export function clampAutoExposureEv(
  exposureEv: number,
  exposureRange: ExposureRange = DEFAULT_EXPOSURE_RANGE
): number {
  return clampExposureEv(exposureEv, exposureRange);
}

export function normalizeAutoExposurePercentile(value: number): number {
  if (!Number.isFinite(value)) {
    return AUTO_EXPOSURE_PERCENTILE;
  }

  const steppedValue = Math.round(value / AUTO_EXPOSURE_PERCENTILE_STEP) * AUTO_EXPOSURE_PERCENTILE_STEP;
  const clampedValue = Math.min(
    AUTO_EXPOSURE_PERCENTILE_MAX,
    Math.max(AUTO_EXPOSURE_PERCENTILE_MIN, steppedValue)
  );
  return Number(clampedValue.toFixed(1));
}

export function parseAutoExposurePercentile(value: string | null): number {
  if (value === null || value.trim() === '') {
    return AUTO_EXPOSURE_PERCENTILE;
  }

  return normalizeAutoExposurePercentile(Number(value));
}

export function formatAutoExposurePercentile(value: number): string {
  return normalizeAutoExposurePercentile(value).toFixed(1);
}

export function computeDisplaySelectionAutoExposure(
  layer: DecodedLayer,
  width: number,
  height: number,
  selection: DisplaySelection | null,
  visualizationMode: VisualizationMode = 'rgb',
  percentile = AUTO_EXPOSURE_PERCENTILE,
  stokesOptions: DisplayEvaluationOptions = {}
): AutoExposureResult {
  const scalar = runSynchronousCompute((chunkSize) => computeAutoExposureScalarChunks(
    layer, width, height, selection, visualizationMode, percentile, stokesOptions, chunkSize
  ));
  return createAutoExposureResult(scalar, percentile);
}

export function computeDisplaySelectionAutoExposurePreview(
  layer: DecodedLayer,
  width: number,
  height: number,
  selection: DisplaySelection | null,
  visualizationMode: VisualizationMode = 'rgb',
  percentile = AUTO_EXPOSURE_PERCENTILE,
  stokesOptions: DisplayEvaluationOptions = {}
): AutoExposureResult {
  if (isNormalMapSelection(selection)) {
    return createAutoExposureResult(1, percentile);
  }

  const displaySize = resolveDisplayImageSize(width, height, selection);
  const sampleWidth = resolveAutoExposurePreviewSampleSize(displaySize.width);
  const sampleHeight = resolveAutoExposurePreviewSampleSize(displaySize.height);
  const sampleCount = sampleWidth * sampleHeight;
  if (sampleCount === 0) {
    return createAutoExposureResult(1, percentile);
  }

  const evaluator = resolveDisplaySelectionEvaluator(layer, selection, visualizationMode, {
    ...stokesOptions,
    sourceWidth: width,
    sourceHeight: height
  });
  if (evaluator.kind === 'empty') {
    return createAutoExposureResult(1, percentile);
  }
  const values = createDisplayPixelValues();
  const scalars = new Float32Array(sampleCount);
  let scalarCount = 0;

  for (let sampleY = 0; sampleY < sampleHeight; sampleY += 1) {
    const sourceY = resolveAutoExposurePreviewSourceCoordinate(sampleY, sampleHeight, displaySize.height);
    const sourceRowOffset = sourceY * displaySize.width;
    for (let sampleX = 0; sampleX < sampleWidth; sampleX += 1) {
      const sourceX = resolveAutoExposurePreviewSourceCoordinate(sampleX, sampleWidth, displaySize.width);
      const scalar = readAutoExposureScalar(evaluator, sourceRowOffset + sourceX, values);
      if (!Number.isFinite(scalar) || scalar <= 0) {
        continue;
      }

      scalars[scalarCount] = scalar;
      scalarCount += 1;
    }
  }

  if (scalarCount === 0) {
    return createAutoExposureResult(1, percentile);
  }

  const percentileIndex = resolveAutoExposurePercentileIndex(scalarCount, percentile);
  const scalar = runSynchronousCompute((chunkSize) =>
    selectKthFloat32Chunks(scalars, scalarCount, percentileIndex, chunkSize)
  );
  return createAutoExposureResult(scalar, percentile);
}

export async function computeDisplaySelectionAutoExposureAsync(
  layer: DecodedLayer,
  width: number,
  height: number,
  selection: DisplaySelection | null,
  visualizationMode: VisualizationMode = 'rgb',
  percentile = AUTO_EXPOSURE_PERCENTILE,
  options: CooperativeComputeOptions & DisplayEvaluationOptions = {}
): Promise<AutoExposureResult> {
  const scalar = await runCooperativeCompute((chunkSize) => computeAutoExposureScalarChunks(
    layer, width, height, selection, visualizationMode, percentile, options, chunkSize
  ), options);
  return createAutoExposureResult(scalar, percentile);
}

function* computeAutoExposureScalarChunks(
  layer: DecodedLayer,
  width: number,
  height: number,
  selection: DisplaySelection | null,
  visualizationMode: VisualizationMode,
  percentile: number,
  options: DisplayEvaluationOptions,
  chunkSize: number
): Generator<void, number> {
  if (isNormalMapSelection(selection)) {
    return 1;
  }

  const displaySize = resolveDisplayImageSize(width, height, selection);
  const pixelCount = Math.max(0, displaySize.width * displaySize.height);
  if (pixelCount === 0) {
    return 1;
  }

  const evaluator = resolveDisplaySelectionEvaluator(layer, selection, visualizationMode, {
    ...options,
    sourceWidth: width,
    sourceHeight: height
  });
  if (evaluator.kind === 'empty') {
    return 1;
  }
  const values = createDisplayPixelValues();

  // The required rank from either end can only shrink when zero or invalid pixels are skipped.
  // Negate high-percentile samples so both tails keep the smallest candidates in the same way.
  const upper = percentile > 50;
  const rankFromTail = (count: number) => {
    const index = resolveAutoExposurePercentileIndex(count, percentile);
    return upper ? count - 1 - index : index;
  };
  const keep = rankFromTail(pixelCount) + 1;
  // Leave room for another batch and avoid tiny partitions near the 100th percentile.
  const capacity = Math.min(pixelCount, Math.max(MIN_AUTO_EXPOSURE_BUFFER_SAMPLES, keep * 2));
  const scalars = new Float32Array(capacity);
  let validCount = 0;
  let stored = 0;
  let cutoff = Infinity;
  for (let start = 0; start < pixelCount; start += chunkSize) {
    if (start > 0) {
      yield;
    }
    const end = Math.min(start + chunkSize, pixelCount);
    for (let pixelIndex = start; pixelIndex < end; pixelIndex += 1) {
      const scalar = readAutoExposureScalar(evaluator, pixelIndex, values);
      if (!Number.isFinite(scalar) || scalar <= 0) {
        continue;
      }

      // Discarded samples still count toward the final percentile rank.
      validCount += 1;
      const candidate = upper ? -scalar : scalar;
      if (candidate >= cutoff) {
        continue;
      }
      scalars[stored] = candidate;
      stored += 1;
      if (stored === capacity && capacity < pixelCount) {
        // Partition in place, retaining the first 'keep' elements for the next batch.
        cutoff = yield* selectKthFloat32Chunks(scalars, stored, keep - 1, chunkSize);
        stored = keep;
      }
    }
  }
  if (validCount === 0) {
    return 1;
  }

  const selected = yield* selectKthFloat32Chunks(scalars, stored, rankFromTail(validCount), chunkSize);
  return upper ? -selected : selected;
}

function normalizeAutoExposureScalar(scalar: number): number {
  return Number.isFinite(scalar) && scalar > 0 ? scalar : 1;
}

function readAutoExposureScalar(
  evaluator: DisplaySelectionEvaluator,
  pixelIndex: number,
  values: DisplayPixelValues
): number {
  // Plain channels need neither alpha nor a temporary RGBA sample. Invalid RGB
  // components contribute zero, so other finite components still participate.
  if (evaluator.kind === 'channelMono') {
    return Math.abs(readChannelValue(evaluator.channel, pixelIndex));
  }
  if (evaluator.kind === 'channelRgb') {
    return Math.max(
      Math.abs(sanitizeDisplayValue(readChannelValue(evaluator.r, pixelIndex))),
      Math.abs(sanitizeDisplayValue(readChannelValue(evaluator.g, pixelIndex))),
      Math.abs(sanitizeDisplayValue(readChannelValue(evaluator.b, pixelIndex)))
    );
  }
  readDisplaySelectionPixelValuesAtIndex(evaluator, pixelIndex, values);
  return Math.max(Math.abs(values.r), Math.abs(values.g), Math.abs(values.b));
}

function resolveAutoExposurePercentileIndex(count: number, percentile: number): number {
  const percentile01 = Math.min(1, Math.max(0, percentile / 100));
  return Math.floor((Math.max(1, count) - 1) * percentile01);
}

function resolveAutoExposurePreviewSampleSize(size: number): number {
  if (!Number.isFinite(size) || size <= 0) {
    return 0;
  }

  return Math.min(AUTO_EXPOSURE_PREVIEW_MAX_EDGE, Math.floor(size));
}

function resolveAutoExposurePreviewSourceCoordinate(
  sampleIndex: number,
  sampleCount: number,
  sourceSize: number
): number {
  const maxIndex = Math.max(0, Math.floor(sourceSize) - 1);
  return Math.min(maxIndex, Math.floor(((sampleIndex + 0.5) * sourceSize) / sampleCount));
}
