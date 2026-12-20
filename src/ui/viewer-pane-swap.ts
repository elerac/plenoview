import type { ViewportRect } from '../types';
import type { DrawPaneSnapshot } from './viewer-pane-drag-preview';

interface SwapPane {
  id: string;
  label: string;
  active: boolean;
  rect: ViewportRect;
}

function capture(rect: ViewportRect, draw: DrawPaneSnapshot, phase: 'redraw' | 'current') {
  const canvas = document.createElement('canvas');
  const density = Math.min(window.devicePixelRatio || 1, 2, 1536 / Math.max(rect.width, rect.height));
  canvas.width = Math.max(1, Math.round(rect.width * density));
  canvas.height = Math.max(1, Math.round(rect.height * density));
  canvas.style.width = rect.width + 'px';
  canvas.style.height = rect.height + 'px';
  try {
    if (draw(canvas, rect, phase)) return canvas;
  } catch {
    // An unavailable WebGL context must never prevent a swap.
  }
}

// The grabbed image passes above its partner. Only the two moving panes are copied.
export function animatePaneSwap(
  overlay: HTMLElement,
  first: SwapPane,
  second: SwapPane,
  draw: DrawPaneSnapshot | undefined,
  commit: () => boolean,
  onFinish: () => void
): (() => void) | undefined {
  if (!draw || !overlay.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    commit();
    return;
  }
  // Keep the largest available crop for each image. For unequal slots, the
  // shrinking pane needs its old view before the swap clips the outer pixels.
  const a = first.rect;
  const b = second.rect;
  const larger = (x: ViewportRect, y: ViewportRect) =>
    x.width >= y.width - 1 && x.height >= y.height - 1 && (x.width > y.width + 1 || x.height > y.height + 1);
  const shrinking = larger(a, b) ? first : larger(b, a) ? second : null;
  const original = shrinking && capture(shrinking.rect, draw, 'redraw');
  if (!commit()) return;

  const layer = document.createElement('div');
  layer.className = 'pane-swap-transition';
  layer.setAttribute('aria-hidden', 'true');
  const animations: Animation[] = [];
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    onFinish();
    layer.remove();
    for (const animation of animations) animation.cancel();
  };

  try {
    for (const pane of [second, first]) {
      const to = pane === first ? second.rect : first.rect;
      if (!to.width || !to.height) return;
      const canvas = pane === shrinking ? original : capture(to, draw, 'current');
      if (!canvas) return;

      const slot = document.createElement('div');
      slot.className = 'pane-swap-slot';
      Object.assign(slot.style, {
        left: to.x + 'px', top: to.y + 'px', width: to.width + 'px', height: to.height + 'px'
      });
      const tile = document.createElement('div');
      tile.className = 'pane-swap-tile';
      tile.dataset.swapId = pane.id;
      tile.append(canvas);
      if (!overlay.classList.contains('hide-pane-headers')) {
        const caption = document.createElement('span');
        const letter = document.createElement('strong');
        letter.className = 'pane-letter';
        letter.textContent = pane.id;
        caption.classList.toggle('is-active', pane.active);
        caption.append(letter, pane.label);
        tile.append(caption);
      }
      slot.append(tile);
      layer.append(slot);
    }
    overlay.append(layer);

    for (const [index, tile] of layer.querySelectorAll<HTMLElement>('.pane-swap-tile').entries()) {
      const [from, to] = index === 0 ? [second.rect, first.rect] : [first.rect, second.rect];
      const dx = from.x - to.x;
      const dy = from.y - to.y;
      const distance = Math.hypot(dx, dy) || 1;
      // Keep the passing arc within the space freed by the slight mid-slide shrink.
      const arc = Math.min(20, (from.width + to.width) * 0.016, (from.height + to.height) * 0.016);
      const transform = (x: number, y: number, scale = 1) => 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')';
      animations.push(tile.animate([
        { transform: transform(dx, dy), width: from.width + 'px', height: from.height + 'px' },
        { transform: transform(dx / 2 - arc * dy / distance, dy / 2 + arc * dx / distance, index ? 0.93 : 0.88) },
        { transform: transform(0, 0), width: to.width + 'px', height: to.height + 'px' }
      ], { duration: 220, easing: 'cubic-bezier(.33, 0, .2, 1)', fill: 'both' }));
    }
    void Promise.all(animations.map(animation => animation.finished)).then(finish, finish);
    return finish;
  } catch {
    // Snapshot or animation unavailable: the actual swap is already complete.
    finish();
  }
}
