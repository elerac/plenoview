import { DisposableBag } from '../lifecycle';
import { createPaneDragPreview, type DrawPaneSnapshot } from './viewer-pane-drag-preview';
import { animatePaneSwap } from './viewer-pane-swap';
import { ViewerPaneToolbar } from './viewer-pane-toolbar';
import {
  collectViewerPaneLeaves, findViewerPaneAtPoint, getViewerPaneId, isSingleViewerPaneLayout, MIN_PANE_RATIO, MAX_PANE_RATIO,
  type ViewerPaneAction, type ViewerPaneDivider, type ViewerPaneLabels, type ViewerPaneLayoutState,
  type ViewerPanePath, type ViewerPaneRenderInfo, type ViewerPaneSplitOrientation
} from '../viewer-pane-layout';
import type { Elements } from './elements';

type PaneElements = Pick<Elements, 'viewerPaneToolbar' | 'viewerPaneOverlay' | 'viewerContainer' | 'displayControlHeading'>;
type PaneDrag = { pointerId: number; target: HTMLElement } & (
  | { kind: 'divider'; divider: ViewerPaneDivider; origin: number }
  | { kind: 'header'; id: string; x: number; y: number; longPress?: number;
      preview?: ReturnType<typeof createPaneDragPreview> }
);

function reachedDragThreshold(start: { x: number; y: number }, event: PointerEvent): boolean {
  return Math.hypot(event.clientX - start.x, event.clientY - start.y) >= 5;
}

function labelButton(button: HTMLButtonElement, title: string): void {
  button.title = title;
  button.setAttribute('aria-label', title);
}

function createFrame(): HTMLDivElement {
  const frame = document.createElement('div');
  frame.className = 'viewer-pane-frame';
  frame.innerHTML = `
    <div class="viewer-pane-header" role="group">
      <button type="button" data-action="activate">
        <strong class="pane-letter"></strong>
        <span class="pane-channel"></span>
        <span class="pane-file"></span>
        <span class="pane-grip" aria-hidden="true"></span>
      </button>
      <button type="button" data-action="restore" title="Restore panes" hidden>Restore</button>
      <button type="button" data-action="close" hidden>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M3 13L13 3"/></svg>
      </button>
    </div>`;
  return frame;
}

export class ViewerPaneControls {
  private readonly disposables = new DisposableBag();
  private readonly toolbar: ViewerPaneToolbar;
  private readonly frames = new Map<string, HTMLDivElement>();
  private readonly separators = new Map<string, HTMLDivElement>();
  private dividers: ViewerPaneDivider[] = [];
  private panes: ViewerPaneRenderInfo[] = [];
  private labels: ViewerPaneLabels = {};
  private showFilenames = false;
  private drag: PaneDrag | null = null;
  private stopSwap?: () => void;
  private hoveredFrame: HTMLDivElement | undefined;
  private suppressHeaderClick = false;
  private blocked = false;

  constructor(
    private readonly elements: PaneElements,
    private readonly dispatch: (action: ViewerPaneAction) => void,
    private readonly activate: (path: ViewerPanePath) => void,
    private readonly drawSnapshot?: DrawPaneSnapshot
  ) {
    const { viewerPaneOverlay: overlay, viewerContainer } = elements;
    const interruptSwap = () => this.stopSwap?.();
    this.disposables.addEventListener(viewerContainer, 'pointerdown', interruptSwap, true);
    this.disposables.addEventListener(viewerContainer, 'wheel', interruptSwap, { capture: true, passive: true });
    this.disposables.addEventListener(document, 'keydown', interruptSwap, true);
    this.toolbar = new ViewerPaneToolbar(elements.viewerPaneToolbar, overlay, dispatch, this.disposables);
    this.disposables.addEventListener(overlay, 'click', event => {
      const button = event.target instanceof Element ? event.target.closest('button') : null;
      const id = button?.closest<HTMLElement>('.viewer-pane-frame')?.dataset.paneId;
      if (this.blocked || !button || button.hidden || !id) return;
      const action = button.dataset.action;
      if (action === 'activate') {
        if (this.suppressHeaderClick && event.detail > 0) return;
        const pane = this.panes.find(item => item.path.join('.') === this.frames.get(id)?.dataset.panePath);
        if (pane) this.activate(pane.path);
      } else if (action === 'close' || action === 'restore') {
        this.dispatch({ kind: action === 'restore' ? 'maximize' : action, id });
      }
    });
    // Frames pass pointer input through to the canvas. Only expose the close
    // button after the pointer enters a pane, never as an invisible hit target.
    this.disposables.addEventListener(viewerContainer, 'pointermove', event => {
      if (this.blocked || this.drag || this.panes.length < 2 || event.pointerType === 'touch' || event.buttons) return;
      this.setHoveredFrame(this.frameAtPointer(event));
    });
    this.disposables.addEventListener(viewerContainer, 'pointerleave', () => this.setHoveredFrame());
    this.disposables.addEventListener(overlay, 'pointerdown', event => {
      if (this.blocked || this.drag || event.button !== 0 || !(event.target instanceof HTMLElement)) return;
      this.suppressHeaderClick = false;
      const divider = this.resolveDivider(event.target);
      const pointerId = event.pointerId;
      if (divider) {
        event.preventDefault();
        this.drag = { kind: 'divider', target: event.target, pointerId, divider, origin: this.position(event, divider) };
      } else {
        const target = event.target.closest<HTMLButtonElement>('[data-action=activate]');
        const id = target?.closest<HTMLElement>('.viewer-pane-frame')?.dataset.paneId;
        if (!target || !id || this.panes.length < 2) return;
        const { clientX: x, clientY: y } = event;
        this.drag = { kind: 'header', target, pointerId, id, x, y };
        if (event.pointerType === 'touch') {
          this.drag.longPress = window.setTimeout(() => {
            this.endDrag();
            target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
          }, 500);
        }
      }
      this.drag.target.setPointerCapture?.(pointerId);
    });
    this.disposables.addEventListener(overlay, 'pointermove', event => {
      const drag = this.drag;
      if (drag?.pointerId !== event.pointerId) return;
      if (drag.kind === 'header') {
        if (!drag.preview) {
          if (!reachedDragThreshold(drag, event)) return;
          window.clearTimeout(drag.longPress);
          const source = this.frames.get(drag.id);
          const pane = this.panes.find(item => item.path.join('.') === source?.dataset.panePath);
          if (!source || !pane) return this.endDrag();
          this.setHoveredFrame();
          source.classList.add('is-swap-source');
          drag.preview = createPaneDragPreview(
            overlay, pane.rect, drag.id, this.getPaneSummary(drag.id), event.pointerType === 'touch', this.drawSnapshot
          );
        }
        const bounds = overlay.getBoundingClientRect();
        const target = this.frameAtPointer(event, bounds)?.dataset.paneId;
        const swapWith = target === drag.id ? undefined : target;
        drag.preview.move(event.clientX - bounds.left, event.clientY - bounds.top, bounds, swapWith);
        for (const [id, frame] of this.frames) frame.classList.toggle('is-swap-target', id === swapWith);
        return;
      }
      const { divider, origin } = drag;
      const extent = divider.orientation === 'vertical' ? divider.rect.width : divider.rect.height;
      this.resize(divider, divider.ratio + (this.position(event, divider) - origin) / extent);
    });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      this.disposables.addEventListener(overlay, name, event => {
        const drag = this.drag;
        if (drag?.pointerId !== event.pointerId) return;
        if (name === 'lostpointercapture' && event.target !== drag.target) return;
        if (name !== 'pointerup' || drag.kind !== 'header') return this.endDrag();
        // A fast release can be the first event beyond the click threshold.
        const moved = !!drag.preview || reachedDragThreshold(drag, event);
        this.endDrag(moved);
        if (!moved) return;
        const secondId = this.frameAtPointer(event)?.dataset.paneId;
        if (secondId && secondId !== drag.id) this.swap(drag.id, secondId);
      });
    }
    this.disposables.addEventListener(overlay, 'contextmenu', () => this.endDrag(), { capture: true });
    this.disposables.addEventListener(window, 'blur', () => {
      this.stopSwap?.();
      this.setHoveredFrame();
      this.endDrag();
    });
    this.disposables.addEventListener(window, 'keydown', event => {
      if (event.key !== 'Escape' || !this.drag) return;
      event.preventDefault();
      event.stopPropagation();
      const drag = this.drag;
      this.endDrag();
      if (drag.kind === 'divider') this.resize(drag.divider, drag.divider.ratio);
    }, { capture: true });
    this.disposables.addEventListener(overlay, 'dblclick', event => {
      if (this.blocked || !(event.target instanceof HTMLElement)) return;
      const divider = this.resolveDivider(event.target);
      if (divider) {
        this.resize(divider, 0.5);
        return;
      }
      const frame = event.target.closest('[data-action=activate]')?.closest<HTMLElement>('.viewer-pane-frame');
      if (!frame?.dataset.paneId || this.suppressHeaderClick) return;
      if (this.panes.length > 1 || frame.classList.contains('is-maximized')) {
        this.dispatch({ kind: 'maximize', id: frame.dataset.paneId });
      }
    });
    this.disposables.addEventListener(overlay, 'keydown', event => {
      const divider = this.resolveDivider(event.target);
      if (!divider) return;
      const vertical = divider.orientation === 'vertical';
      const step = event.shiftKey ? 0.1 : 0.02;
      let ratio = divider.ratio;
      if (event.key === (vertical ? 'ArrowLeft' : 'ArrowUp')) ratio -= step;
      else if (event.key === (vertical ? 'ArrowRight' : 'ArrowDown')) ratio += step;
      else if (event.key === 'Home') ratio = MIN_PANE_RATIO;
      else if (event.key === 'End') ratio = MAX_PANE_RATIO;
      else if (event.key === 'Enter') ratio = 0.5;
      else return;
      event.preventDefault();
      this.resize(divider, ratio);
    });
  }

  swap(firstId: string, secondId: string): void {
    if (this.blocked) return;
    this.stopSwap?.();
    const before = this.panes;
    const describe = (id: string) => {
      const path = this.frames.get(id)?.dataset.panePath;
      const pane = this.panes.find(item => item.path.join('.') === path);
      return pane && { id, rect: pane.rect, active: pane.active, label: this.getPaneSummary(id) };
    };
    const first = describe(firstId);
    const second = describe(secondId);
    if (!first || !second) return;
    this.stopSwap = animatePaneSwap(this.elements.viewerPaneOverlay, first, second, this.drawSnapshot, () => {
      this.dispatch({ kind: 'swap', firstId, secondId });
      return this.panes !== before && !this.blocked;
    }, () => { this.stopSwap = undefined; });
  }

  dispose(): void {
    this.stopSwap?.();
    this.endDrag();
    this.disposables.dispose();
    this.clear();
  }

  setBlocked(blocked: boolean): void {
    this.blocked = blocked;
    this.elements.viewerPaneOverlay.inert = blocked;
    this.toolbar.setBlocked(blocked);
    if (blocked) {
      this.stopSwap?.();
      this.endDrag();
    }
  }

  setPairDirection(orientation: ViewerPaneSplitOrientation | null): void {
    this.toolbar.setPairDirection(orientation);
  }

  setLabels(labels: ViewerPaneLabels): void {
    this.toolbar.setLabels(labels);
    this.labels = labels;
    for (const [id, frame] of this.frames) this.renderLabel(frame, id);
  }

  getPaneSummary(id: string): string {
    const { channel, file } = this.labels[id] ?? {};
    return [channel, this.showFilenames ? file : ''].filter(Boolean).join(' · ');
  }

  render(layout: ViewerPaneLayoutState, panes: ViewerPaneRenderInfo[], dividers: ViewerPaneDivider[]): void {
    this.stopSwap?.();
    this.panes = panes;
    this.dividers = dividers;
    if (isSingleViewerPaneLayout(layout)) {
      this.clear();
      return;
    }
    const { viewerPaneOverlay: overlay } = this.elements;
    this.toolbar.render(layout, dividers[0]?.rect ?? panes[0].rect);

    // Distinguish sessions even when their display names happen to match.
    const leaves = collectViewerPaneLeaves(layout);
    this.showFilenames = leaves.some(leaf => leaf.sessionId !== leaves[0].sessionId);

    // Keep the same DOM nodes while resizing or reassigning to preserve pointer capture and focus.
    const ids = panes.map(pane => getViewerPaneId(layout, pane.path));
    const activeId = getViewerPaneId(layout, layout.activePanePath);
    if (this.drag?.kind === 'header' && (panes.length < 2 || !ids.includes(this.drag.id))) this.endDrag();
    if (panes.length < 2) this.setHoveredFrame();
    this.showActiveId(activeId);
    const focused = document.activeElement;
    const restoreFocus = focused && overlay.contains(focused);
    for (const [id, frame] of this.frames) {
      if (ids.includes(id)) continue;
      if (this.hoveredFrame === frame) this.setHoveredFrame();
      frame.remove();
      this.frames.delete(id);
    }
    panes.forEach((pane, index) => {
      const id = ids[index];
      let frame = this.frames.get(id);
      if (!frame) {
        frame = createFrame();
        frame.dataset.paneId = id;
        this.frames.set(id, frame);
        overlay.append(frame);
      }
      const { x, y, width, height } = pane.rect;
      Object.assign(frame.style, { left: x + 'px', top: y + 'px', width: width + 'px', height: height + 'px' });
      frame.dataset.panePath = pane.path.join('.');
      frame.classList.toggle('is-active', pane.active);
      frame.classList.toggle('is-maximized', layout.maximized);
      frame.querySelector('.viewer-pane-header')!.setAttribute('aria-label', 'Pane ' + id);
      frame.querySelector('[data-action=activate]')!.setAttribute('aria-pressed', String(pane.active));
      frame.querySelector<HTMLButtonElement>('[data-action=restore]')!.hidden = !layout.maximized;
      const close = frame.querySelector<HTMLButtonElement>('[data-action=close]')!;
      close.hidden = panes.length < 2;
      labelButton(close, 'Close pane ' + id);
      this.renderLabel(frame, id);
    });
    this.renderDividers();
    if (restoreFocus && !layout.maximized && overlay.classList.contains('hide-pane-headers') && focused.closest('.viewer-pane-header')) {
      this.elements.viewerContainer.focus({ preventScroll: true });
    } else if (restoreFocus && (!focused.isConnected || focused.hasAttribute('hidden'))) {
      this.frames.get(activeId)?.querySelector<HTMLButtonElement>('[data-action=activate]')?.focus({ preventScroll: true });
    }
  }

  private renderLabel(frame: HTMLDivElement, id: string): void {
    const { file = '', channel = '' } = this.labels[id] ?? {};
    const button = frame.querySelector<HTMLButtonElement>('[data-action=activate]')!;
    labelButton(button, ['Activate pane ' + id, file, channel].filter(Boolean).join(' · '));
    if (this.panes.length > 1) {
      button.setAttribute('aria-haspopup', 'menu');
      button.setAttribute('aria-keyshortcuts', 'Shift+F10');
      button.title += '\nDrag to swap panes. Right-click to choose a pane to swap with. Double-click to maximize.';
    } else {
      button.removeAttribute('aria-haspopup');
      button.removeAttribute('aria-keyshortcuts');
      if (frame.classList.contains('is-maximized')) button.title += '\nDouble-click to restore panes.';
    }
    for (const [key, text] of [['letter', id], ['file', this.showFilenames ? file : ''], ['channel', channel]]) {
      const span = button.querySelector('.pane-' + key)!;
      if (span.textContent !== text) span.textContent = text;
    }
  }

  private renderDividers(): void {
    const { viewerPaneOverlay: overlay } = this.elements;
    for (const [key, separator] of this.separators) {
      if (this.dividers.some(item => item.path.join('.') === key)) continue;
      if (this.drag?.target === separator) this.endDrag();
      separator.remove();
      this.separators.delete(key);
    }
    this.dividers.forEach(({ path, rect, offset, orientation, ratio }, index) => {
      const key = path.join('.');
      let separator = this.separators.get(key);
      if (!separator) {
        separator = document.createElement('div');
        separator.className = 'viewer-pane-divider';
        separator.tabIndex = 0;
        separator.setAttribute('role', 'separator');
        separator.setAttribute('aria-valuemin', String(MIN_PANE_RATIO * 100));
        separator.setAttribute('aria-valuemax', String(MAX_PANE_RATIO * 100));
        separator.title = 'Drag to resize. Double-click or press Enter to center.';
        this.separators.set(key, separator);
        overlay.append(separator);
      }
      separator.dataset.index = String(index);
      separator.setAttribute('aria-label', 'Resize panes ' + (index + 1));
      separator.setAttribute('aria-orientation', orientation);
      separator.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
      const vertical = orientation === 'vertical';
      Object.assign(separator.style, {
        left: (rect.x + (vertical ? offset : 0)) + 'px',
        top: (rect.y + (vertical ? 0 : offset)) + 'px',
        width: vertical ? '' : rect.width + 'px',
        height: vertical ? rect.height + 'px' : ''
      });
    });
  }

  private resolveDivider(target: EventTarget | null): ViewerPaneDivider | undefined {
    if (this.blocked || !(target instanceof HTMLElement) || !target.classList.contains('viewer-pane-divider')) return;
    return this.dividers[Number(target.dataset.index)];
  }

  private position(event: PointerEvent, divider: ViewerPaneDivider): number {
    return divider.orientation === 'vertical' ? event.clientX : event.clientY;
  }

  private resize(divider: ViewerPaneDivider, ratio: number): void {
    if (Number.isFinite(ratio)) this.dispatch({ kind: 'resize', path: divider.path, ratio });
  }

  private setHoveredFrame(frame?: HTMLDivElement): void {
    if (this.hoveredFrame === frame) return;
    this.hoveredFrame?.classList.remove('is-hovered');
    frame?.classList.add('is-hovered');
    this.hoveredFrame = frame;
  }

  private frameAtPointer(
    event: PointerEvent,
    { left, top } = this.elements.viewerPaneOverlay.getBoundingClientRect()
  ): HTMLDivElement | undefined {
    const pane = findViewerPaneAtPoint(this.panes, { x: event.clientX - left, y: event.clientY - top });
    if (!pane) return;
    const path = pane.path.join('.');
    for (const frame of this.frames.values()) {
      if (frame.dataset.panePath === path) return frame;
    }
  }

  private endDrag(suppressClick = true): void {
    const drag = this.drag;
    if (!drag) return;
    this.drag = null;
    if (drag.target.hasPointerCapture?.(drag.pointerId)) drag.target.releasePointerCapture(drag.pointerId);
    if (drag.kind === 'header') {
      window.clearTimeout(drag.longPress);
      drag.preview?.remove();
      this.suppressHeaderClick = suppressClick;
      for (const frame of this.frames.values()) frame.classList.remove('is-swap-target', 'is-swap-source');
    }
  }

  private showActiveId(id: string): void {
    const label = this.elements.displayControlHeading.querySelector('#display-pane-id');
    if (label) label.textContent = id ? ' · Pane ' + id : '';
  }

  private clear(): void {
    this.showActiveId('');
    this.setHoveredFrame();
    this.endDrag();
    const { viewerPaneToolbar, viewerPaneOverlay, viewerContainer } = this.elements;
    if (viewerPaneOverlay.contains(document.activeElement) || viewerPaneToolbar.contains(document.activeElement)) {
      viewerContainer.focus({ preventScroll: true });
    }
    this.toolbar.clear();
    viewerPaneOverlay.replaceChildren();
    this.frames.clear();
    this.separators.clear();
  }
}
