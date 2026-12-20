import type { ViewportRect } from '../types';

export type DrawPaneSnapshot = (canvas: HTMLCanvasElement, rect: ViewportRect, phase: 'redraw' | 'current') => boolean;

function trackPointer(position: number, extent: number, previewSize: number): number {
  const progress = Math.max(0, Math.min(1, position / (extent || 1)));
  return Math.max(0, extent - previewSize) * progress;
}

/** A single snapshot travels with the pointer. No renderer work is needed during movement. */
export function createPaneDragPreview(
  overlay: HTMLElement,
  rect: ViewportRect,
  id: string,
  summary: string,
  touch: boolean,
  draw?: DrawPaneSnapshot
) {
  const preview = document.createElement('div');
  preview.className = 'pane-drag-preview';
  preview.setAttribute('aria-hidden', 'true');
  const caption = document.createElement('div');
  const source = document.createElement('strong');
  const label = document.createElement('span');
  const destination = document.createElement('b');
  source.textContent = id;
  label.textContent = summary;
  caption.append(source, label, destination);
  preview.append(caption);

  const maxWidth = Math.min(touch ? 138 : 188, overlay.clientWidth * 0.46);
  const maxHeight = Math.min(touch ? 96 : 132, overlay.clientHeight * 0.38);
  const scale = Math.min(maxWidth / Math.max(1, rect.width), maxHeight / Math.max(1, rect.height), 1);
  if (draw && scale > 0 && rect.width > 0 && rect.height > 0) {
    const canvas = document.createElement('canvas');
    const density = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(rect.width * scale));
    const height = Math.max(1, Math.round(rect.height * scale));
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    // A lost graphics context must not prevent an otherwise valid swap.
    try {
      if (draw(canvas, rect, 'redraw')) preview.append(canvas);
    } catch {
      // The source label and destination remain usable without a snapshot.
    }
  }
  preview.style.width = Math.max(110, Math.round(rect.width * scale)) + 'px';
  overlay.append(preview);
  const width = preview.offsetWidth;
  const height = preview.offsetHeight;
  let lastTarget: string | undefined;

  return {
    move(x: number, y: number, bounds: DOMRect, target?: string) {
      // Keep the card visible at both edges without flipping it across the pointer.
      const left = trackPointer(x, bounds.width, width);
      const trackedY = trackPointer(y, bounds.height, height);
      // Bias the preview above a finger while keeping it in motion near the top.
      const top = touch ? Math.max(trackedY * 0.35, Math.min(trackedY, y - height - 24)) : trackedY;
      preview.style.transform = 'translate3d(' + Math.round(left) + 'px,' + Math.round(top) + 'px,0)';
      if (target !== lastTarget) {
        destination.textContent = target ? '⇄ ' + target : '';
        lastTarget = target;
      }
    },
    remove() {
      preview.remove();
    }
  };
}
