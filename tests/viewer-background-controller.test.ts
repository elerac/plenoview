// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { SPECTRUM_LATTICE_THEME_ID } from '../src/theme';
import { ViewerBackgroundController } from '../src/ui/viewer-background-controller';

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('ViewerBackgroundController', () => {
  it('owns Spectrum idle classes, canvas visibility, blend CSS vars, and checker offset', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const elements = createElements();
    const controller = new ViewerBackgroundController(elements);

    expect(elements.viewerContainer.dataset.viewerBackground).toBe('checker');

    controller.setViewportRect({ left: 40, top: 10, width: 260, height: 200 });
    expect(elements.viewerContainer.style.getPropertyValue('--viewer-checker-offset-x')).toBe('-40px');
    expect(elements.viewerContainer.style.getPropertyValue('--viewer-checker-offset-y')).toBe('-10px');

    controller.setTheme(SPECTRUM_LATTICE_THEME_ID);
    await vi.dynamicImportSettled();
    expect(elements.appShell.classList.contains('is-spectrum-lattice-idle')).toBe(true);
    expect(elements.mainLayout.classList.contains('is-spectrum-lattice-idle')).toBe(true);
    expect(elements.viewerContainer.classList.contains('is-spectrum-lattice-idle')).toBe(true);
    expect(elements.spectrumLatticeCanvas.classList.contains('hidden')).toBe(false);
    expect(elements.viewerContainer.style.getPropertyValue('--viewer-checker-opacity')).toBe('0');
    expect(elements.viewerContainer.style.getPropertyValue('--viewer-grid-opacity')).toBe('1');

    controller.setHasOpenImages(true);
    expect(elements.appShell.classList.contains('is-spectrum-lattice-idle')).toBe(false);
    expect(elements.mainLayout.classList.contains('is-spectrum-lattice-idle')).toBe(false);
    expect(elements.viewerContainer.classList.contains('is-spectrum-lattice-idle')).toBe(false);
    expect(elements.spectrumLatticeCanvas.classList.contains('hidden')).toBe(false);
    expect(elements.viewerContainer.style.getPropertyValue('--viewer-checker-opacity')).toBe('1');
    expect(elements.viewerContainer.style.getPropertyValue('--viewer-grid-opacity')).toBe('0');

    controller.setTheme('default');
    expect(elements.spectrumLatticeCanvas.classList.contains('hidden')).toBe(true);
    expect(elements.viewerContainer.style.getPropertyValue('--viewer-checker-opacity')).toBe('');
    expect(elements.viewerContainer.style.getPropertyValue('--viewer-grid-opacity')).toBe('');
  });

  it('ignores pending renderer loads when the theme changes or the UI closes', async () => {
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const elements = createElements();
    const controller = new ViewerBackgroundController(elements);
    controller.setTheme(SPECTRUM_LATTICE_THEME_ID);
    controller.setTheme('default');
    await vi.dynamicImportSettled();
    expect(elements.spectrumLatticeCanvas.classList.contains('hidden')).toBe(true);
    controller.setTheme(SPECTRUM_LATTICE_THEME_ID);
    controller.dispose();
    await vi.dynamicImportSettled();
    expect(getContext).not.toHaveBeenCalled();
    expect(elements.spectrumLatticeCanvas.classList.contains('hidden')).toBe(true);
  });

  it('applies solid viewer backgrounds and suppresses Spectrum lattice layers', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const elements = createElements();
    const controller = new ViewerBackgroundController(elements);

    controller.setTheme(SPECTRUM_LATTICE_THEME_ID);
    await vi.dynamicImportSettled();
    expect(elements.spectrumLatticeCanvas.classList.contains('hidden')).toBe(false);
    expect(elements.viewerContainer.classList.contains('is-spectrum-lattice-idle')).toBe(true);

    controller.setViewerBackground('gray');
    expect(elements.viewerContainer.dataset.viewerBackground).toBe('gray');
    expect(elements.appShell.classList.contains('is-spectrum-lattice-idle')).toBe(false);
    expect(elements.mainLayout.classList.contains('is-spectrum-lattice-idle')).toBe(false);
    expect(elements.viewerContainer.classList.contains('is-spectrum-lattice-idle')).toBe(false);
    expect(elements.spectrumLatticeCanvas.classList.contains('hidden')).toBe(true);

    controller.setViewerBackground('checker');
    controller.setHasOpenImages(true);
    await vi.dynamicImportSettled();
    expect(elements.viewerContainer.dataset.viewerBackground).toBe('checker');
    expect(elements.viewerContainer.classList.contains('is-spectrum-lattice-idle')).toBe(false);
    expect(elements.viewerContainer.style.getPropertyValue('--viewer-checker-opacity')).toBe('1');
    expect(elements.spectrumLatticeCanvas.classList.contains('hidden')).toBe(false);
    controller.dispose();
  });
});

function createElements(): {
  appShell: HTMLElement;
  mainLayout: HTMLElement;
  viewerContainer: HTMLElement;
  spectrumLatticeCanvas: HTMLCanvasElement;
} {
  const appShell = document.createElement('div');
  const mainLayout = document.createElement('div');
  const viewerContainer = document.createElement('div');
  const spectrumLatticeCanvas = document.createElement('canvas');
  spectrumLatticeCanvas.classList.add('hidden');
  document.body.append(appShell, mainLayout, viewerContainer, spectrumLatticeCanvas);

  return {
    appShell,
    mainLayout,
    viewerContainer,
    spectrumLatticeCanvas
  };
}
