import type { ViewportClientRect } from '../interaction/image-geometry';
import { DEFAULT_THEME_ID, SPECTRUM_LATTICE_THEME_ID, type ThemeId } from '../theme';
import { type Disposable } from '../lifecycle';
import {
  DEFAULT_VIEWER_BACKGROUND_ID,
  isSolidViewerBackground,
  type ViewerBackgroundId
} from '../viewer-background-settings';
import type { Elements } from './elements';
import type { SpectrumLatticeRenderer, SpectrumLatticeBlend } from './spectrum-lattice-renderer';

type ViewerBackgroundElements = Pick<
  Elements,
  'appShell' | 'mainLayout' | 'viewerContainer' | 'spectrumLatticeCanvas'
>;

const SPECTRUM_IDLE_CLASS = 'is-spectrum-lattice-idle';
const VIEWER_CHECKER_OFFSET_X = '--viewer-checker-offset-x';
const VIEWER_CHECKER_OFFSET_Y = '--viewer-checker-offset-y';
const VIEWER_CHECKER_OPACITY = '--viewer-checker-opacity';
const VIEWER_GRID_OPACITY = '--viewer-grid-opacity';

export class ViewerBackgroundController implements Disposable {
  private spectrumRenderer: SpectrumLatticeRenderer | null = null;
  private loadingSpectrum = false;
  private theme: ThemeId = DEFAULT_THEME_ID;
  private background: ViewerBackgroundId = DEFAULT_VIEWER_BACKGROUND_ID;
  private hasOpenImages = false;
  private disposed = false;

  constructor(private readonly elements: ViewerBackgroundElements) {
    this.sync();
  }

  setTheme(theme: ThemeId): void {
    if (this.disposed || this.theme === theme) {
      return;
    }

    this.theme = theme;
    this.sync();
  }

  setViewerBackground(background: ViewerBackgroundId): void {
    if (this.disposed || this.background === background) {
      return;
    }

    this.background = background;
    this.sync();
  }

  setHasOpenImages(hasOpenImages: boolean): void {
    if (this.disposed || this.hasOpenImages === hasOpenImages) {
      return;
    }

    this.hasOpenImages = hasOpenImages;
    this.sync();
  }

  setViewportRect(rect: ViewportClientRect): void {
    if (this.disposed) {
      return;
    }

    this.elements.viewerContainer.style.setProperty(VIEWER_CHECKER_OFFSET_X, `${-rect.left}px`);
    this.elements.viewerContainer.style.setProperty(VIEWER_CHECKER_OFFSET_Y, `${-rect.top}px`);
    this.spectrumRenderer?.resize();
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.disposed = true;
    delete this.elements.viewerContainer.dataset.viewerBackground;
    this.clearSpectrumIdleClasses();
    this.releaseSpectrum();
  }

  private get spectrumEnabled(): boolean {
    return !this.disposed && this.theme === SPECTRUM_LATTICE_THEME_ID && !isSolidViewerBackground(this.background);
  }

  private sync(): void {
    this.elements.viewerContainer.dataset.viewerBackground = this.background;
    const spectrumIdle = this.spectrumEnabled && !this.hasOpenImages;
    this.elements.appShell.classList.toggle(SPECTRUM_IDLE_CLASS, spectrumIdle);
    this.elements.mainLayout.classList.toggle(SPECTRUM_IDLE_CLASS, spectrumIdle);
    this.elements.viewerContainer.classList.toggle(SPECTRUM_IDLE_CLASS, spectrumIdle);
    if (!this.spectrumEnabled) {
      this.releaseSpectrum();
    } else if (this.spectrumRenderer) {
      this.spectrumRenderer.setMode(spectrumIdle ? 'idle' : 'active');
    } else if (!this.loadingSpectrum) {
      void this.loadSpectrum();
    }
  }

  private async loadSpectrum(): Promise<void> {
    this.loadingSpectrum = true;
    const canvas = this.elements.spectrumLatticeCanvas;
    try {
      const { SpectrumLatticeRenderer } = await import('./spectrum-lattice-renderer');
      if (!this.spectrumEnabled) {
        return;
      }
      this.spectrumRenderer = new SpectrumLatticeRenderer({
        canvas,
        onBlendChange: (blend) => this.applySpectrumBlend(blend)
      });
      this.spectrumRenderer.setMode(this.hasOpenImages ? 'active' : 'idle');
    } catch {
      // The CSS fallback also works when the optional chunk is unavailable.
      if (this.spectrumEnabled) {
        this.releaseSpectrum();
        canvas.classList.add('spectrum-lattice-canvas--fallback');
        canvas.classList.remove('hidden');
      }
    } finally {
      this.loadingSpectrum = false;
    }
  }

  private releaseSpectrum(): void {
    this.spectrumRenderer?.dispose();
    this.spectrumRenderer = null;
    const canvas = this.elements.spectrumLatticeCanvas;
    canvas.classList.remove('spectrum-lattice-canvas--fallback');
    canvas.classList.add('hidden');
    this.applySpectrumBlend(null);
  }

  private clearSpectrumIdleClasses(): void {
    this.elements.appShell.classList.remove(SPECTRUM_IDLE_CLASS);
    this.elements.mainLayout.classList.remove(SPECTRUM_IDLE_CLASS);
    this.elements.viewerContainer.classList.remove(SPECTRUM_IDLE_CLASS);
  }

  private applySpectrumBlend(blend: SpectrumLatticeBlend | null): void {
    if (!blend) {
      this.elements.viewerContainer.style.removeProperty(VIEWER_CHECKER_OPACITY);
      this.elements.viewerContainer.style.removeProperty(VIEWER_GRID_OPACITY);
      return;
    }

    this.elements.viewerContainer.style.setProperty(VIEWER_CHECKER_OPACITY, formatOpacity(blend.checkerOpacity));
    this.elements.viewerContainer.style.setProperty(VIEWER_GRID_OPACITY, formatOpacity(blend.gridOpacity));
  }
}

function formatOpacity(value: number): string {
  return Math.min(1, Math.max(0, value)).toFixed(4).replace(/\.?0+$/, '');
}
