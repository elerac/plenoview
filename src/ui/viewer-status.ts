import { DisposableBag } from '../lifecycle';
import type { ViewerStateReadoutModel } from '../app/viewer-app-types';
import type { ViewerMode, ViewportInfo } from '../types';
import type { Elements } from './elements';

export class ViewerStatus {
  private readonly disposables = new DisposableBag();
  private readonly panels: NodeListOf<HTMLButtonElement>;
  private selecting = false;

  constructor(private readonly elements: Elements, fit: () => void) {
    this.panels = elements.mainLayout.querySelectorAll<HTMLButtonElement>('.panel-switcher button');
    for (const button of this.panels) {
      this.disposables.addEventListener(button, 'click', () => {
        const next = button.dataset.panel!;
        this.showPanel(elements.mainLayout.dataset.panel === next ? 'none' : next);
      });
    }
    this.disposables.addEventListener(elements.statusFit, 'click', fit);
    this.disposables.addEventListener(elements.measureRoi, 'click', () => this.setSelecting(!this.selecting));
    this.disposables.addEventListener(document, 'keydown', event => {
      if (this.selecting && event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        this.setSelecting(false);
      }
    });
  }

  dispose(): void {
    this.disposables.dispose();
  }

  private showPanel(panel: string): void {
    this.elements.mainLayout.dataset.panel = panel;
    for (const button of this.panels) {
      button.setAttribute('aria-pressed', String(button.dataset.panel === panel));
    }
    this.elements.sidePanel.querySelector('.side-panel-body')?.scrollTo?.(0, 0);
  }

  get measuring(): boolean {
    return this.selecting;
  }

  setSelecting(active: boolean): void {
    this.selecting = active;
    this.elements.measureRoi.setAttribute('aria-pressed', String(active));
    this.elements.measureRoi.textContent = active ? 'Cancel ROI' : 'Measure ROI';
    this.elements.measureHint.classList.toggle('hidden', !active);
    this.elements.viewerContainer.classList.toggle('is-measuring', active);
  }

  finishMeasurement(): void {
    if (!this.selecting) return;
    this.setSelecting(false);
    if (this.panels[0]?.getClientRects().length) this.showPanel('inspect');
    const toggle = this.elements.roiToggle;
    if (toggle.getAttribute('aria-expanded') === 'false') toggle.click();
    toggle.closest('section')?.scrollIntoView?.({ block: 'nearest' });
  }

  updateActions(mode: ViewerMode, available: boolean): void {
    const disabled = !available || mode !== 'image';
    this.elements.measureRoi.disabled = disabled;
    this.elements.statusFit.disabled = disabled;
    if (disabled && this.selecting) this.setSelecting(false);
  }

  setSelection(label: string, channelCount: number, size: ViewportInfo | null): void {
    this.elements.statusSelection.textContent = label;
    this.elements.statusSelection.title = label;
    this.elements.statusChannelCount.textContent = channelCount
      ? channelCount + (channelCount === 1 ? ' channel' : ' channels') : '';
    this.elements.statusSize.textContent = size ? size.width + ' × ' + size.height : '';
  }

  setView({ hasActiveImage, viewerMode, view }: ViewerStateReadoutModel): void {
    const value = !hasActiveImage ? '' : viewerMode === 'panorama'
      ? 'HFOV ' + Number(view.panoramaHfovDeg.toFixed(1)) + '°'
      : viewerMode === '3d' ? '3D' : Number((view.zoom * 100).toFixed(1)) + '%';
    if (this.elements.statusView.textContent !== value) this.elements.statusView.textContent = value;
  }
}
