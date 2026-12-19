import { readChannelValue, type ChannelReadView } from '../channel-storage';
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
  accumulateRange: (start: number, end: number) => void;
  summarize: () => StatsChannelSummary[];
} {
  if (evaluator.kind === 'empty') {
    return { accumulateRange: () => undefined, summarize: () => [] };
  }

  if (evaluator.kind === 'channelMono' || evaluator.kind === 'channelRgb' || evaluator.kind === 'channelNormalMap') {
    // Scan each source plane directly. Normal maps need the original values before display mapping.
    const channels: Array<{ view: ChannelReadView | null; stats: StatsAccumulator }> = [];
    if (evaluator.kind === 'channelMono') {
      channels.push({ view: evaluator.channel, stats: createStatsAccumulator('Mono') });
    } else {
      channels.push(
        { view: evaluator.r, stats: createStatsAccumulator('R') },
        { view: evaluator.g, stats: createStatsAccumulator('G') }
      );
      if (selection?.kind !== 'channelRgb' || selection.b) {
        channels.push({ view: evaluator.b, stats: createStatsAccumulator('B') });
      }
    }
    if (selectionUsesImageAlpha(selection) && evaluator.a) {
      channels.push({ view: evaluator.a, stats: createStatsAccumulator('A') });
    }

    return {
      accumulateRange(start, end) {
        for (const { view, stats } of channels) {
          for (let pixelIndex = start; pixelIndex < end; pixelIndex += 1) {
            accumulateStatsValue(stats, readChannelValue(view, pixelIndex));
          }
        }
      },
      summarize: () => channels.map(({ stats }) => toStatsChannelSummary(stats))
    };
  }

  // Resolve derived components together so spectral integration runs only once per pixel.
  const mono = evaluator.kind === 'stokesDirect'
    || evaluator.kind === 'stokesRgbLuminance'
    || evaluator.kind === 'stokesSpectralRgbLuminance'
    || (evaluator.kind === 'muellerMatrix' && !evaluator.rgb);
  const channels = (mono ? ['Mono'] : ['R', 'G', 'B']).map(createStatsAccumulator);
  const values = createDisplayPixelValues();
  return {
    accumulateRange(start, end) {
      for (let pixelIndex = start; pixelIndex < end; pixelIndex += 1) {
        readDisplaySelectionOverlayPixelValuesAtIndex(evaluator, pixelIndex, values);
        accumulateStatsValue(channels[0], values.r);
        if (!mono) {
          accumulateStatsValue(channels[1], values.g);
          accumulateStatsValue(channels[2], values.b);
        }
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
