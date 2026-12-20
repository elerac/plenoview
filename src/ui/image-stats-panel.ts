import { buildStatsRows } from './stats-table';
import type { ImageStatsReadoutModel } from '../app/viewer-app-types';
import type { ImageStats, StatsChannelSummary } from '../types';
import type { ImageStatsPanelElements } from './elements';

export function hasInvalidImageValues(stats: ImageStats | null): boolean {
  return stats?.channels.some((channel) =>
    channel.nanPixelCount > 0 ||
    channel.negativeInfinityPixelCount > 0 ||
    channel.positiveInfinityPixelCount > 0
  ) ?? false;
}

export function setImageStats(
  elements: ImageStatsPanelElements,
  readout: ImageStatsReadoutModel
): void {
  elements.imageStatsEmptyState.classList.toggle('hidden', readout.hasActiveImage);
  elements.imageStatsLoadingState.classList.toggle('hidden', !readout.isLoading);

  if (!readout.hasActiveImage || readout.isLoading || !readout.stats || readout.stats.channels.length === 0) {
    elements.imageStatsTable.classList.add('hidden');
    elements.imageStatsTable.replaceChildren();
    if (readout.hasActiveImage && !readout.isLoading && (!readout.stats || readout.stats.channels.length === 0)) {
      elements.imageStatsEmptyState.classList.remove('hidden');
    }
    return;
  }

  elements.imageStatsEmptyState.classList.add('hidden');
  elements.imageStatsTable.classList.remove('hidden');
  renderImageStatsTable(elements, readout.stats);
}

function renderImageStatsTable(elements: ImageStatsPanelElements, stats: ImageStats): void {
  const table = elements.imageStatsTable;
  const details = document.createElement('details');
  details.open = table.querySelector('details')?.open ?? false;
  const summary = document.createElement('summary');
  const invalid = stats.channels.reduce((sum, channel) => sum + countInvalid(channel), 0);
  summary.textContent = `${stats.pixelCount} pixels · ${invalid} invalid values`;
  summary.classList.toggle('has-invalid-values', invalid > 0);
  details.append(summary);
  for (const channel of stats.channels) {
    const heading = document.createElement('strong');
    heading.textContent = channel.label;
    const breakdown = document.createElement('dl');
    for (const [name, value] of [
      ['Finite', channel.validPixelCount], ['NaN', channel.nanPixelCount],
      ['−Inf', channel.negativeInfinityPixelCount], ['+Inf', channel.positiveInfinityPixelCount],
      ['Invalid', formatInvalidPercent(channel, stats.pixelCount)]
    ] as const) {
      const label = document.createElement('dt');
      const count = document.createElement('dd');
      label.textContent = name;
      count.textContent = String(value);
      breakdown.append(label, count);
    }
    details.append(heading, breakdown);
  }
  table.replaceChildren(...buildStatsRows('image', stats.channels), details);
}

function countInvalid(channel: StatsChannelSummary): number {
  return channel.nanPixelCount + channel.negativeInfinityPixelCount + channel.positiveInfinityPixelCount;
}

function formatInvalidPercent(channel: StatsChannelSummary, pixelCount: number): string {
  if (pixelCount <= 0) {
    return '0%';
  }

  const invalidCount = countInvalid(channel);
  if (invalidCount === 0) {
    return '0%';
  }

  const percent = (invalidCount / pixelCount) * 100;
  if (percent < 0.01) return '<0.01%';
  if (percent < 0.1) {
    return `${percent.toFixed(2)}%`;
  }
  if (percent < 10) {
    return `${percent.toFixed(1)}%`;
  }
  return `${percent.toFixed(0)}%`;
}
