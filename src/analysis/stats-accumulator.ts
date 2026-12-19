import { readChannelValue } from '../channel-storage';
import { selectionUsesImageAlpha, type DisplaySelection } from '../display-model';
import {
  createDisplayPixelValues,
  readDisplaySelectionOverlayPixelValuesAtIndex,
  type DisplaySelectionEvaluator
} from '../display/evaluator';
import type { StatsChannelSummary } from '../types';

interface StatsAccumulator {
  label: string;
  min: number;
  max: number;
  sum: number;
  validPixelCount: number;
  nanPixelCount: number;
  negativeInfinityPixelCount: number;
  positiveInfinityPixelCount: number;
}

export function createDisplaySelectionStats(
  evaluator: DisplaySelectionEvaluator,
  selection: DisplaySelection | null
): {
  accumulate: (pixelIndex: number) => void;
  summarize: () => StatsChannelSummary[];
} {
  if (evaluator.kind === 'empty') {
    return { accumulate: () => undefined, summarize: () => [] };
  }

  const mono = evaluator.kind === 'channelMono'
    || evaluator.kind === 'stokesDirect'
    || evaluator.kind === 'stokesRgbLuminance'
    || evaluator.kind === 'stokesSpectralRgbLuminance'
    || (evaluator.kind === 'muellerMatrix' && !evaluator.rgb);
  const first = createStatsAccumulator(mono ? 'Mono' : 'R');
  const green = mono ? null : createStatsAccumulator('G');
  const blue = mono || (selection?.kind === 'channelRgb' && !selection.b) ? null : createStatsAccumulator('B');
  const alpha = selectionUsesImageAlpha(selection) && 'a' in evaluator && evaluator.a
    ? createStatsAccumulator('A')
    : null;
  const channels = [first, green, blue, alpha].filter((channel) => channel !== null);

  // Resolve all components together so spectral integration runs only once per pixel.
  const values = createDisplayPixelValues();
  return {
    accumulate(pixelIndex) {
      if (evaluator.kind === 'channelNormalMap') {
        // Stats use the source normals, before mapping them to display colors.
        values.r = readChannelValue(evaluator.r, pixelIndex);
        values.g = readChannelValue(evaluator.g, pixelIndex);
        values.b = readChannelValue(evaluator.b, pixelIndex);
        values.a = readChannelValue(evaluator.a, pixelIndex);
      } else {
        readDisplaySelectionOverlayPixelValuesAtIndex(evaluator, pixelIndex, values);
      }
      accumulateStatsValue(first, values.r);
      if (green) {
        accumulateStatsValue(green, values.g);
      }
      if (blue) {
        accumulateStatsValue(blue, values.b);
      }
      if (alpha) {
        accumulateStatsValue(alpha, values.a);
      }
    },
    summarize: () => channels.map(toStatsChannelSummary)
  };
}

function accumulateStatsValue(accumulator: StatsAccumulator, value: number): void {
  if (Number.isFinite(value)) {
    accumulator.validPixelCount += 1;
    accumulator.sum += value;
    if (value < accumulator.min) {
      accumulator.min = value;
    }
    if (value > accumulator.max) {
      accumulator.max = value;
    }
    return;
  }

  if (Number.isNaN(value)) {
    accumulator.nanPixelCount += 1;
    return;
  }

  if (value === Number.NEGATIVE_INFINITY) {
    accumulator.negativeInfinityPixelCount += 1;
    return;
  }

  if (value === Number.POSITIVE_INFINITY) {
    accumulator.positiveInfinityPixelCount += 1;
  }
}

function toStatsChannelSummary(accumulator: StatsAccumulator): StatsChannelSummary {
  const hasValues = accumulator.validPixelCount > 0;
  return {
    label: accumulator.label,
    min: hasValues ? accumulator.min : null,
    mean: hasValues ? accumulator.sum / accumulator.validPixelCount : null,
    max: hasValues ? accumulator.max : null,
    validPixelCount: accumulator.validPixelCount,
    nanPixelCount: accumulator.nanPixelCount,
    negativeInfinityPixelCount: accumulator.negativeInfinityPixelCount,
    positiveInfinityPixelCount: accumulator.positiveInfinityPixelCount
  };
}

function createStatsAccumulator(label: string): StatsAccumulator {
  return {
    label,
    min: Number.POSITIVE_INFINITY,
    max: Number.NEGATIVE_INFINITY,
    sum: 0,
    validPixelCount: 0,
    nanPixelCount: 0,
    negativeInfinityPixelCount: 0,
    positiveInfinityPixelCount: 0
  };
}
