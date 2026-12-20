import type { DisposableBag } from '../lifecycle';
import type { ViewportInfo } from '../types';
import {
  applyViewerPaneAction, collectAllViewerPaneLeaves, collectViewerPaneLeaves, getViewerPaneId,
  type ViewerPaneAction, type ViewerPaneLabels, type ViewerPaneLayoutState, type ViewerPaneNode,
  type ViewerPanePreset, type ViewerPaneSplitOrientation, type ViewerPaneSync
} from '../viewer-pane-layout';

const syncKeys = ['view', 'cursor', 'roi'] as const;
const syncNames = { view: 'View', cursor: 'Cursor', roi: 'ROI' };

function layoutPreset(node: ViewerPaneNode): ViewerPanePreset | null {
  if (node.type === 'leaf') return 'single';
  const [a, b] = node.children;
  if (node.orientation === 'horizontal') {
    if (a.type === 'leaf' && b.type === 'leaf') return 'stacked';
    return layoutPreset(a) === '2' && layoutPreset(b) === '2' ? '2x2' : null;
  }
  if (a.type !== 'leaf') return null;
  if (b.type === 'leaf') return '2';
  if (b.children.some(child => child.type !== 'leaf')) return null;
  return b.orientation === 'vertical' ? '3' : '1+2';
}

export class ViewerPaneToolbar {
  private layout: ViewerPaneLayoutState | null = null;
  private labels: ViewerPaneLabels = {};
  private direction: ViewerPaneSplitOrientation | null = null;
  private autoDirection: ViewerPaneSplitOrientation = 'vertical';
  private pendingFrame: number | null = null;
  private savedSync = { view: true, cursor: true, roi: true };
  private openButton: HTMLButtonElement | null = null;

  constructor(
    private readonly toolbar: HTMLElement,
    private readonly overlay: HTMLElement,
    private readonly dispatch: (action: ViewerPaneAction) => void,
    disposables: DisposableBag
  ) {
    disposables.addEventListener(toolbar, 'click', event => {
      const button = event.target instanceof Element ? event.target.closest('button') : null;
      if (button && this.layout && !toolbar.inert) this.click(button, this.layout);
    });
    disposables.addEventListener(toolbar, 'change', ({ target }) => {
      if (toolbar.inert || !this.layout) return;
      if (target instanceof HTMLSelectElement) {
        this.dispatch({ kind: 'sync', patch: { mode: target.value === 'normalized' ? 'normalized' : 'pixel' } });
      } else if (target instanceof HTMLInputElement) {
        if (target.dataset.sync) this.dispatch({ kind: 'sync', patch: { [target.dataset.sync]: target.checked } });
        if (target.dataset.action === 'headers') overlay.classList.toggle('hide-pane-headers', !target.checked);
      }
    });
    disposables.addEventListener(document, 'keydown', event => {
      if (event.key === 'Escape' && this.openButton) {
        event.preventDefault();
        event.stopPropagation();
        this.closePanel(true);
      }
    }, true);
    const dismiss = ({ target }: Event) => {
      if (!this.openButton || !(target instanceof Node) || this.openButton.contains(target)) return;
      if (!this.find('#' + this.openButton.getAttribute('aria-controls')).contains(target)) this.closePanel();
    };
    disposables.addEventListener(document, 'pointerdown', dismiss, true);
    disposables.addEventListener(document, 'focusin', dismiss);
    disposables.addEventListener(window, 'blur', () => this.closePanel());
  }

  private find<T extends HTMLElement = HTMLElement>(selector: string): T {
    return this.toolbar.querySelector<T>(selector)!;
  }

  private closePanel(restoreFocus = false): void {
    const button = this.openButton;
    if (!button) return;
    this.openButton = null;
    button.setAttribute('aria-expanded', 'false');
    this.find('#' + button.getAttribute('aria-controls')).hidden = true;
    if (restoreFocus) button.focus({ preventScroll: true });
  }

  private click(button: HTMLButtonElement, layout: ViewerPaneLayoutState): void {
    const { action, preset, showPane } = button.dataset;
    const wasOpen = button === this.openButton;
    this.closePanel(!!button.closest('.pane-options'));
    if (button.hasAttribute('aria-controls')) {
      if (wasOpen) return;
      this.openButton = button;
      button.setAttribute('aria-expanded', 'true');
      const panel = this.find('#' + button.getAttribute('aria-controls'));
      panel.hidden = false;
      this.renderChoices(layout);
      panel.querySelector<HTMLElement>('button, input')?.focus({ preventScroll: true });
    } else if (action === 'single') {
      this.dispatch(layout.maximized
        ? { kind: 'maximize', id: getViewerPaneId(layout, layout.activePanePath) }
        : { kind: 'preset', preset: 'single' });
    } else if (action === 'pair') {
      this.dispatch({ kind: 'preset', preset: this.pairPreset() });
    } else if (preset) {
      if (preset === '2' || preset === 'stacked') this.setPairDirection(preset === '2' ? 'vertical' : 'horizontal');
      this.dispatch({ kind: 'preset', preset: preset as ViewerPanePreset });
    } else if (showPane) {
      this.dispatch({ kind: 'show', id: showPane });
    } else if (action === 'equalize') {
      this.dispatch({ kind: 'equalize' });
    } else if (action === 'sync') {
      const paused = { view: false, cursor: false, roi: false };
      this.dispatch({ kind: 'sync', patch: syncKeys.some(k => layout.sync[k]) ? paused : this.savedSync });
    }
  }

  setBlocked(blocked: boolean): void {
    this.toolbar.inert = blocked;
    if (blocked) this.closePanel();
    this.updateOrientation();
  }

  setLabels(labels: ViewerPaneLabels): void {
    this.labels = labels;
    if (this.layout) this.renderLabels(this.layout);
  }

  setPairDirection(direction: ViewerPaneSplitOrientation | null): void {
    this.direction = direction;
    this.updateOrientation();
  }

  private pairPreset(): '2' | 'stacked' {
    return (this.direction ?? this.autoDirection) === 'vertical' ? '2' : 'stacked';
  }

  private updateOrientation(): void {
    if (this.pendingFrame !== null) {
      window.cancelAnimationFrame(this.pendingFrame);
      this.pendingFrame = null;
    }
    const layout = this.layout;
    if (!layout || this.toolbar.inert || this.direction || layout.maximized) return;
    const current = layoutPreset(layout.root);
    if ((current !== '2' && current !== 'stacked') || current === this.pairPreset()) return;
    // Defer a responsive split until after layout rendering and resize observers finish.
    this.pendingFrame = window.requestAnimationFrame(() => {
      this.pendingFrame = null;
      this.dispatch({ kind: 'preset', preset: this.pairPreset() });
    });
  }

  render(layout: ViewerPaneLayoutState, viewport: ViewportInfo): void {
    this.layout = layout;
    this.autoDirection = viewport.width < viewport.height ? 'horizontal' : 'vertical';
    this.toolbar.classList.remove('hidden');
    this.updateOrientation();
    const preset = layout.maximized ? 'single' : layoutPreset(layout.root);
    const single = preset === 'single';
    const pair = preset === '2' || preset === 'stacked';
    const grid = preset === '2x2';
    const singleButton = this.find<HTMLButtonElement>('[data-action=single]');
    singleButton.disabled = layout.root.type === 'leaf';
    singleButton.setAttribute('aria-pressed', String(single));
    singleButton.title = singleButton.disabled ? 'One pane visible'
      : single ? 'Restore previous layout' : 'Show active pane only';
    singleButton.setAttribute('aria-label', '1 pane · ' + singleButton.title);
    const pairButton = this.find('[data-action=pair]');
    pairButton.setAttribute('aria-pressed', String(pair));
    pairButton.title = this.pairPreset() === '2' ? 'Side by side' : 'Stacked';
    pairButton.setAttribute('aria-label', '2 panes · ' + pairButton.title);
    this.find('[data-action=pair] .pane-diagram').dataset.layout = this.pairPreset();
    this.find('[data-preset="2x2"]').setAttribute('aria-pressed', String(grid));
    const count = this.find('.pane-custom-count');
    count.hidden = single || pair || grid;
    const more = this.find('[data-action=layouts]');
    if (!count.hidden) count.textContent = String(collectViewerPaneLeaves(layout).length);
    more.classList.toggle('is-current', !count.hidden);
    more.setAttribute('aria-label', count.hidden ? 'More layouts' : count.textContent + ' panes · More layouts');
    this.find<HTMLButtonElement>('[data-action=equalize]').disabled = single;
    if (single && this.openButton?.dataset.action === 'sync-settings') this.closePanel();
    this.find('.pane-sync-group').hidden = single;
    this.renderSync(layout.sync);
    this.renderLabels(layout);
    this.renderChoices(layout);
  }

  private renderSync(sync: ViewerPaneSync): void {
    const { view, cursor, roi } = sync;
    const selected = syncKeys.filter(k => sync[k]);
    const on = selected.length > 0;
    if (on) this.savedSync = { view, cursor, roi };
    const text = !on ? 'Sync off' : selected.length === 3 ? 'Sync all' : selected.map(k => syncNames[k]).join(' · ');
    const button = this.find('[data-action=sync]');
    button.setAttribute('aria-pressed', String(on));
    button.title = on ? 'Pause sync' : 'Resume sync';
    button.setAttribute('aria-label', text + ' · ' + button.title);
    this.find('.pane-sync-label').textContent = text;
    this.find('.pane-sync-short').textContent = selected.length === 1 || selected.length === 2 ? 'Sync ' + selected.length + '/3' : text;
    for (const key of syncKeys) this.find<HTMLInputElement>('[data-sync=' + key + ']').checked = sync[key];
    this.find<HTMLSelectElement>('select').value = sync.mode;
  }

  private renderChoices(layout: ViewerPaneLayoutState): void {
    if (this.openButton?.dataset.action !== 'layouts') return;
    const active = getViewerPaneId(layout, layout.activePanePath);
    this.find('.pane-layout-hint').textContent = 'Blue marks pane ' + active + '. Hidden panes keep their settings.';
    for (const button of this.toolbar.querySelectorAll<HTMLButtonElement>('.pane-layout-choices button')) {
      const preset = button.dataset.preset as ViewerPanePreset;
      const preview = applyViewerPaneAction(layout, { kind: 'preset', preset });
      const diagram = document.createElement('span');
      diagram.className = 'pane-diagram';
      diagram.dataset.layout = preset;
      diagram.setAttribute('aria-hidden', 'true');
      for (const { id } of collectViewerPaneLeaves(preview)) {
        const cell = document.createElement('i');
        cell.textContent = id;
        cell.classList.toggle('is-active', id === active);
        diagram.append(cell);
      }
      button.querySelector('.pane-diagram')?.remove();
      button.prepend(diagram);
      button.setAttribute('aria-pressed', String(!layout.maximized && layoutPreset(layout.root) === preset));
    }
  }

  private renderLabels(layout: ViewerPaneLayoutState): void {
    const active = getViewerPaneId(layout, layout.activePanePath);
    const file = this.find('.pane-active-file');
    file.textContent = file.title = this.labels[active]?.file ?? '';
    const panes = collectAllViewerPaneLeaves(layout);
    const hidden = panes.filter(leaf => leaf.hidden);
    this.find('.pane-recall').hidden = !hidden.length;
    const list = this.find('.pane-recall-list');
    const buttons = list.querySelectorAll('button');
    const sharedFile = panes.every(pane => pane.sessionId === panes[0].sessionId);
    hidden.forEach(({ id }, index) => {
      const button = buttons[index] ?? document.createElement('button');
      button.type = 'button';
      button.dataset.showPane = id;
      const label = this.labels[id];
      button.textContent = [id, label?.channel, sharedFile ? '' : label?.file].filter(Boolean).join(' · ');
      button.title = 'Show ' + button.textContent + ' in place of pane ' + active;
      if (!button.parentElement) list.append(button);
    });
    while (list.children.length > hidden.length) list.lastElementChild?.remove();
  }

  clear(): void {
    this.layout = null;
    this.closePanel();
    this.updateOrientation();
    this.toolbar.classList.add('hidden');
    this.overlay.classList.remove('hide-pane-headers');
    this.find<HTMLInputElement>('[data-action=headers]').checked = true;
  }
}
