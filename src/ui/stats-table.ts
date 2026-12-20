import type { StatsChannelSummary } from '../types';
import { formatOverlayValue } from '../value-format';

export function buildStatsRows(scope: 'image' | 'roi', channels: StatsChannelSummary[]): HTMLDivElement[] {
  function row(label: string, channel?: StatsChannelSummary): HTMLDivElement {
    const element = document.createElement('div');
    element.className = scope + '-stats-row' + (channel ? ' stats-values' : ' stats-header');
    const values = channel ? [channel.min, channel.mean, channel.max] : ['Min', 'Mean', 'Max'];
    for (const value of [label, ...values]) {
      const cell = document.createElement('span');
      cell.textContent = value === null ? 'n/a' : typeof value === 'number' ? formatOverlayValue(value) : value;
      cell.title = String(value ?? 'n/a');
      element.append(cell);
    }
    return element;
  }
  return [row('Channel'), ...channels.map(channel => row(channel.label, channel))];
}
