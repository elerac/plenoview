import { buildStatsRows } from './stats-table';
import type { ImageRoi, RoiStats } from '../types';
import type { RoiReadoutElements } from './elements';

export function setRoiReadout(
  elements: RoiReadoutElements,
  readout: { roi: ImageRoi | null; stats: RoiStats | null }
): void {
  if (!readout.roi || !readout.stats) {
    elements.roiEmptyState.classList.remove('hidden');
    elements.roiDetails.classList.add('hidden');
    elements.clearRoiButton.disabled = true;
    elements.roiBounds.textContent = '';
    elements.roiSize.textContent = '';
    elements.roiPixelCount.textContent = '';
    elements.roiValidCount.textContent = '';
    elements.roiStats.replaceChildren();
    return;
  }

  elements.roiEmptyState.classList.add('hidden');
  elements.roiDetails.classList.remove('hidden');
  elements.clearRoiButton.disabled = false;
  elements.roiBounds.textContent = formatRoiBounds(readout.roi);
  elements.roiSize.textContent = `${readout.stats.width} × ${readout.stats.height} px`;
  elements.roiPixelCount.textContent = String(readout.stats.pixelCount);
  elements.roiValidCount.textContent = formatRoiValidCounts(readout.stats);
  elements.roiStats.replaceChildren(...buildStatsRows('roi', readout.stats.channels));
}

export function formatRoiBounds(roi: ImageRoi): string {
  return `x ${roi.x0}..${roi.x1}  y ${roi.y0}..${roi.y1}`;
}

export function formatRoiValidCounts(stats: RoiStats): string {
  return stats.channels
    .map((channel) => `${channel.label} ${channel.validPixelCount}/${stats.pixelCount}`)
    .join(', ');
}
