import { getViewerBackgroundColor, type ViewerBackgroundId } from '../viewer-background-settings';
import { getViewerPaneId, type ViewerPaneLabels, type ViewerPaneLayoutState, type ViewerPaneRenderInfo } from '../viewer-pane-layout';
import type { ViewportInfo } from '../types';
import type { ExportImagePixels } from './export-pixels';

interface ComparisonFrame {
  size: ViewportInfo;
  viewport: ViewportInfo;
  layout: ViewerPaneLayoutState;
  panes: ViewerPaneRenderInfo[];
  labels: ViewerPaneLabels | null;
  background: ViewerBackgroundId;
  drawFrame: (context: CanvasRenderingContext2D) => void;
}

/** Composite in viewport coordinates so labels and dividers scale with the device pixel ratio. */
export function captureComparisonFrame({
  size, viewport, layout, panes, labels, background, drawFrame
}: ComparisonFrame): ExportImagePixels {
  const canvas = document.createElement('canvas');
  const { width, height } = size;
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Unable to create a canvas for the comparison.');
  }

  try {
    context.scale(width / viewport.width, height / viewport.height);
    // Transparent areas in point clouds normally show the CSS background.
    drawBackground(context, viewport, background);
    drawFrame(context);
    for (const { rect, path } of panes) {
      context.fillStyle = '#77808c';
      if (rect.x > 0) context.fillRect(rect.x, rect.y, 1, rect.height);
      if (rect.y > 0) context.fillRect(rect.x, rect.y, rect.width, 1);
      if (!labels || rect.width < 34 || rect.height < 34) continue;
      const id = getViewerPaneId(layout, path);
      const label = labels[id];
      const text = [id, label?.file, label?.channel].filter(Boolean).join('   ');
      context.font = '600 12px system-ui, sans-serif';
      context.textBaseline = 'middle';
      const line = fitLabel(context, text, rect.width - 26);
      context.fillStyle = 'rgba(9, 14, 21, 0.84)';
      context.fillRect(rect.x + 6, rect.y + 6, context.measureText(line).width + 14, 22);
      context.fillStyle = '#f4f6f9';
      context.fillText(line, rect.x + 13, rect.y + 17);
    }
    return { width, height, data: context.getImageData(0, 0, width, height).data };
  } finally {
    canvas.width = canvas.height = 0;
  }
}

function fitLabel(context: CanvasRenderingContext2D, text: string, width: number): string {
  if (context.measureText(text).width <= width) return text;
  const chars = Array.from(text);
  // Keep the pane identifier and channel visible when a filename is long.
  const truncate = (n: number) =>
    chars.slice(0, Math.ceil(n / 2)).join('') + '…' + chars.slice(chars.length - Math.floor(n / 2)).join('');
  let left = 1;
  let right = chars.length - 1;
  while (left < right) {
    const middle = Math.ceil((left + right) / 2);
    if (context.measureText(truncate(middle)).width <= width) left = middle;
    else right = middle - 1;
  }
  return left === 1 ? chars[0] : truncate(left);
}

function drawBackground(context: CanvasRenderingContext2D, size: ViewportInfo, background: ViewerBackgroundId): void {
  if (background !== 'checker') {
    const rgb = getViewerBackgroundColor(background).map((v) => Math.round(v * 255));
    context.fillStyle = 'rgb(' + rgb.join(',') + ')';
    context.fillRect(0, 0, size.width, size.height);
    return;
  }
  context.fillStyle = '#171717';
  context.fillRect(0, 0, size.width, size.height);
  context.fillStyle = '#1f1f1f';
  for (let y = 0; y < size.height; y += 16) {
    for (let x = 16 - y % 32; x < size.width; x += 32) {
      context.fillRect(x, y, 16, 16);
    }
  }
}
