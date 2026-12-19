import { expect, test, type Page } from './helpers/test';
import {
  expectViewerAppReady,
  gotoViewerApp,
  openGalleryCbox,
  waitForE2ERenderIdle,
  waitForE2ESessionCount
} from './helpers/app';
import { dragBy } from './helpers/viewer';

async function readPanelShellVisualState(page: Page): Promise<Array<{
  id: string;
  backgroundColor: string;
  backgroundImage: string;
  backdropFilter: string;
  boxShadow: string;
}>> {
  return await page.evaluate(() => {
    return ['image-panel', 'right-stack', 'bottom-panel'].map((id) => {
      const element = document.getElementById(id);
      if (!(element instanceof HTMLElement)) {
        throw new Error(`Missing panel shell: ${id}`);
      }

      const style = getComputedStyle(element);
      const webkitStyle = style as CSSStyleDeclaration & { webkitBackdropFilter?: string };
      return {
        id,
        backgroundColor: style.backgroundColor,
        backgroundImage: style.backgroundImage,
        backdropFilter: style.backdropFilter || webkitStyle.webkitBackdropFilter || '',
        boxShadow: style.boxShadow
      };
    });
  });
}

async function readTopBarVisualState(page: Page): Promise<{
  backgroundColor: string;
  backgroundImage: string;
  backdropFilter: string;
  boxShadow: string;
}> {
  return await page.evaluate(() => {
    const element = document.getElementById('app-menu-bar');
    if (!(element instanceof HTMLElement)) {
      throw new Error('Missing app menu bar.');
    }

    const style = getComputedStyle(element);
    const webkitStyle = style as CSSStyleDeclaration & { webkitBackdropFilter?: string };
    return {
      backgroundColor: style.backgroundColor,
      backgroundImage: style.backgroundImage,
      backdropFilter: style.backdropFilter || webkitStyle.webkitBackdropFilter || '',
      boxShadow: style.boxShadow
    };
  });
}

async function readSpectrumThemeState(page: Page): Promise<{
  theme: string | undefined;
  storedTheme: string | null;
  themeSelectValue: string;
  settingsDialogHidden: boolean;
  settingsDialogBackdropHidden: boolean;
  openSessionCount: number;
  appIdle: boolean;
  mainIdle: boolean;
  viewerIdle: boolean;
}> {
  return await page.evaluate(() => {
    const themeSelect = document.getElementById('theme-select');
    const settingsDialog = document.getElementById('settings-dialog');
    const settingsDialogBackdrop = document.getElementById('settings-dialog-backdrop');
    const openedImagesSelect = document.getElementById('opened-images-select');
    const appShell = document.getElementById('app');
    const mainLayout = document.getElementById('main-layout');
    const viewer = document.getElementById('viewer-container');
    if (
      !(themeSelect instanceof HTMLSelectElement) ||
      !(settingsDialog instanceof HTMLElement) ||
      !(settingsDialogBackdrop instanceof HTMLElement) ||
      !(openedImagesSelect instanceof HTMLSelectElement) ||
      !(appShell instanceof HTMLElement) ||
      !(mainLayout instanceof HTMLElement) ||
      !(viewer instanceof HTMLElement)
    ) {
      throw new Error('Missing Spectrum theme state elements.');
    }

    return {
      theme: document.documentElement.dataset.theme,
      storedTheme: window.localStorage.getItem('plenoview:theme:v1'),
      themeSelectValue: themeSelect.value,
      settingsDialogHidden: settingsDialog.getClientRects().length === 0,
      settingsDialogBackdropHidden:
        settingsDialogBackdrop.classList.contains('hidden') &&
        settingsDialogBackdrop.getClientRects().length === 0,
      openSessionCount: openedImagesSelect.options.length,
      appIdle: appShell.classList.contains('is-spectrum-lattice-idle'),
      mainIdle: mainLayout.classList.contains('is-spectrum-lattice-idle'),
      viewerIdle: viewer.classList.contains('is-spectrum-lattice-idle')
    };
  });
}

async function readViewerBackgroundState(page: Page): Promise<{
  backgroundColor: string;
  backgroundImage: string;
  checkerBackgroundImage: string;
  checkerOpacity: string;
  checkerTransitionDuration: string;
  checkerTransitionProperty: string;
  spectrumGridBackgroundImage: string;
  spectrumGridOpacity: string;
  spectrumGridTransitionDuration: string;
  spectrumGridTransitionProperty: string;
}> {
  return await page.evaluate(() => {
    const element = document.getElementById('viewer-container');
    if (!(element instanceof HTMLElement)) {
      throw new Error('Missing viewer container.');
    }

    const style = getComputedStyle(element);
    const checkerStyle = getComputedStyle(element, '::after');
    const spectrumGridStyle = getComputedStyle(element, '::before');
    return {
      backgroundColor: style.backgroundColor,
      backgroundImage: style.backgroundImage,
      checkerBackgroundImage: checkerStyle.backgroundImage,
      checkerOpacity: checkerStyle.opacity,
      checkerTransitionDuration: checkerStyle.transitionDuration,
      checkerTransitionProperty: checkerStyle.transitionProperty,
      spectrumGridBackgroundImage: spectrumGridStyle.backgroundImage,
      spectrumGridOpacity: spectrumGridStyle.opacity,
      spectrumGridTransitionDuration: spectrumGridStyle.transitionDuration,
      spectrumGridTransitionProperty: spectrumGridStyle.transitionProperty
    };
  });
}

async function readSpectrumLatticeCanvasState(page: Page): Promise<{
  hasWebGl2: boolean;
  fallback: boolean;
  width: number;
  height: number;
}> {
  return await page.evaluate(async () => {
    const canvas = document.getElementById('spectrum-lattice-canvas');
    if (!(canvas instanceof HTMLCanvasElement)) {
      throw new Error('Missing Spectrum lattice canvas.');
    }

    const waitFrame = async () => {
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });
    };

    await waitFrame();
    await waitFrame();

    const gl = canvas.getContext('webgl2');
    if (!gl) {
      return {
        hasWebGl2: false,
        fallback: canvas.classList.contains('spectrum-lattice-canvas--fallback'),
        width: canvas.width,
        height: canvas.height
      };
    }

    return {
      hasWebGl2: true,
      fallback: canvas.classList.contains('spectrum-lattice-canvas--fallback'),
      width: canvas.width,
      height: canvas.height
    };
  });
}

interface SpectrumLatticeRenderProbeState {
  drawCalls: number;
  timeUniformValues: number[];
  lastTime: number | null;
  timeAdvanced: boolean;
}

interface SpectrumLatticeRenderProbePayload {
  drawCalls: number;
  timeUniformValues: number[];
  lastTime: number | null;
}

type SpectrumLatticeRenderProbeWindow = Window & {
  __spectrumLatticeRenderProbeInstalled?: boolean;
  __spectrumLatticeRenderProbe?: SpectrumLatticeRenderProbePayload;
};

async function installSpectrumLatticeRenderProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const targetWindow = window as SpectrumLatticeRenderProbeWindow;
    if (targetWindow.__spectrumLatticeRenderProbeInstalled) {
      return;
    }

    targetWindow.__spectrumLatticeRenderProbeInstalled = true;
    targetWindow.__spectrumLatticeRenderProbe = {
      drawCalls: 0,
      timeUniformValues: [],
      lastTime: null
    };

    if (typeof WebGL2RenderingContext === 'undefined') {
      return;
    }

    const originalGetUniformLocation = WebGL2RenderingContext.prototype.getUniformLocation;
    const originalUniform1f = WebGL2RenderingContext.prototype.uniform1f;
    const originalDrawArrays = WebGL2RenderingContext.prototype.drawArrays;
    const uniformNames = new WeakMap<WebGLUniformLocation, string>();
    const timeByContext = new WeakMap<WebGL2RenderingContext, number>();

    const isSpectrumLatticeContext = (gl: WebGL2RenderingContext): boolean => {
      return gl.canvas instanceof HTMLCanvasElement && gl.canvas.id === 'spectrum-lattice-canvas';
    };

    WebGL2RenderingContext.prototype.getUniformLocation = function (
      this: WebGL2RenderingContext,
      program: WebGLProgram,
      name: string
    ): WebGLUniformLocation | null {
      const location = originalGetUniformLocation.call(this, program, name);
      if (location && name === 'uTime' && isSpectrumLatticeContext(this)) {
        uniformNames.set(location, name);
      }
      return location;
    };

    WebGL2RenderingContext.prototype.uniform1f = function (
      this: WebGL2RenderingContext,
      location: WebGLUniformLocation | null,
      x: GLfloat
    ): void {
      originalUniform1f.call(this, location, x);
      if (location && uniformNames.get(location) === 'uTime' && isSpectrumLatticeContext(this)) {
        timeByContext.set(this, Number(x));
      }
    };

    WebGL2RenderingContext.prototype.drawArrays = function (
      this: WebGL2RenderingContext,
      mode: GLenum,
      first: GLint,
      count: GLsizei
    ): void {
      originalDrawArrays.call(this, mode, first, count);
      if (!isSpectrumLatticeContext(this)) {
        return;
      }

      const probe = targetWindow.__spectrumLatticeRenderProbe;
      if (!probe) {
        return;
      }

      const time = timeByContext.get(this);
      probe.drawCalls += 1;
      probe.lastTime = typeof time === 'number' ? time : null;
      if (typeof time === 'number') {
        probe.timeUniformValues.push(time);
        if (probe.timeUniformValues.length > 60) {
          probe.timeUniformValues.splice(0, probe.timeUniformValues.length - 60);
        }
      }
    };
  });
}

async function readSpectrumLatticeRenderProbeState(page: Page): Promise<SpectrumLatticeRenderProbeState> {
  return await page.evaluate(() => {
    const probe = (window as SpectrumLatticeRenderProbeWindow).__spectrumLatticeRenderProbe;
    if (!probe) {
      throw new Error('Spectrum lattice render probe was not installed.');
    }

    const timeUniformValues = probe.timeUniformValues.slice();
    return {
      drawCalls: probe.drawCalls,
      timeUniformValues,
      lastTime: probe.lastTime,
      timeAdvanced: timeUniformValues.some((time, index) => index > 0 && time > timeUniformValues[index - 1])
    };
  });
}

async function waitForSpectrumLatticeTimeAdvance(page: Page): Promise<SpectrumLatticeRenderProbeState> {
  let latestState: SpectrumLatticeRenderProbeState | null = null;
  await expect.poll(async () => {
    latestState = await readSpectrumLatticeRenderProbeState(page);
    return latestState.timeAdvanced;
  }, { timeout: 7000 }).toBe(true);

  return latestState ?? await readSpectrumLatticeRenderProbeState(page);
}

async function expectSpectrumLatticeDrawCountToSettle(page: Page): Promise<SpectrumLatticeRenderProbeState> {
  await expect.poll(async () => {
    const before = await readSpectrumLatticeRenderProbeState(page);
    await page.waitForTimeout(750);
    const after = await readSpectrumLatticeRenderProbeState(page);
    return after.drawCalls - before.drawCalls;
  }, { timeout: 7000 }).toBe(0);

  return await readSpectrumLatticeRenderProbeState(page);
}

async function expectViewerBackgroundLayerOpacity(
  page: Page,
  expected: { checker: number; spectrumGrid: number }
): Promise<void> {
  await expect.poll(async () => {
    const state = await readViewerBackgroundState(page);
    return {
      checker: normalizePolledOpacity(state.checkerOpacity, expected.checker),
      spectrumGrid: normalizePolledOpacity(state.spectrumGridOpacity, expected.spectrumGrid)
    };
  }, { timeout: 7000 }).toEqual(expected);
}

function normalizePolledOpacity(value: string, expected: number): number {
  const numericValue = Number(value);
  if (Math.abs(numericValue - expected) < 0.01) {
    return expected;
  }

  return Number(numericValue.toFixed(4));
}

async function expectOverlayCanvasesTransparent(page: Page): Promise<void> {
  await expect.poll(async () => await readOpaqueOverlayCanvasIds(page), { timeout: 7000 }).toEqual([]);
}

async function readOpaqueOverlayCanvasIds(page: Page): Promise<string[]> {
  return await page.evaluate(() => {
    const opaqueCanvasIds: string[] = [];
    for (const canvasId of ['overlay-canvas', 'probe-overlay-canvas']) {
      const canvas = document.getElementById(canvasId);
      if (!(canvas instanceof HTMLCanvasElement)) {
        throw new Error(`Missing overlay canvas: ${canvasId}`);
      }
      if (canvas.width <= 0 || canvas.height <= 0) {
        continue;
      }

      const context = canvas.getContext('2d');
      if (!context) {
        throw new Error(`Unable to read overlay canvas: ${canvasId}`);
      }

      const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let index = 3; index < data.length; index += 4) {
        if ((data[index] ?? 0) > 0) {
          opaqueCanvasIds.push(canvasId);
          break;
        }
      }
    }
    return opaqueCanvasIds;
  });
}

async function gotoViewerAppWithoutRuntime(
  page: Page,
  storedPanelSplits: Record<string, unknown>
): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript((storedValue) => {
    window.localStorage.setItem('plenoview:panel-splits:v1', JSON.stringify(storedValue));
  }, storedPanelSplits);
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() === 'script') {
      await route.fulfill({
        contentType: 'application/javascript',
        body: ''
      });
      return;
    }

    await route.fallback();
  });
  await page.goto(process.env.PLAYWRIGHT_APP_PATH ?? '/app/', { waitUntil: 'load' });
}

async function readInitialPanelLayout(page: Page): Promise<{
  initialImagePanelWidth: string;
  initialImagePanelResizerWidth: string;
  imageWidth: number;
  imageResizerWidth: number;
}> {
  return await page.evaluate(() => {
    const imagePanelContent = document.getElementById('image-panel-content');
    const imagePanelResizer = document.getElementById('image-panel-resizer');
    if (!(imagePanelContent instanceof HTMLElement) || !(imagePanelResizer instanceof HTMLElement)) {
      throw new Error('Missing initial panel layout elements.');
    }

    return {
      initialImagePanelWidth: document.documentElement.style.getPropertyValue('--initial-image-panel-width'),
      initialImagePanelResizerWidth: document.documentElement.style.getPropertyValue(
        '--initial-image-panel-resizer-width'
      ),
      imageWidth: imagePanelContent.getBoundingClientRect().width,
      imageResizerWidth: imagePanelResizer.getBoundingClientRect().width
    };
  });
}

async function readViewerCheckerOffsetState(page: Page): Promise<{
  viewportLeft: number;
  viewportTop: number;
  viewportWidth: number;
  viewportHeight: number;
  checkerOffsetX: number;
  checkerOffsetY: number;
  checkerBackgroundPosition: string;
  glCanvasWidth: number;
  glCanvasHeight: number;
}> {
  return await page.evaluate(() => {
    const viewer = document.getElementById('viewer-container');
    const glCanvas = document.getElementById('gl-canvas');
    if (!(viewer instanceof HTMLElement) || !(glCanvas instanceof HTMLCanvasElement)) {
      throw new Error('Missing viewer checker offset elements.');
    }

    const rect = viewer.getBoundingClientRect();
    const hasLayoutBox = viewer.offsetWidth > 0 && viewer.offsetHeight > 0;
    const scaleX = hasLayoutBox ? rect.width / viewer.offsetWidth : 1;
    const scaleY = hasLayoutBox ? rect.height / viewer.offsetHeight : 1;
    const style = getComputedStyle(viewer);
    const checkerStyle = getComputedStyle(viewer, '::after');
    return {
      viewportLeft: hasLayoutBox ? rect.left + viewer.clientLeft * scaleX : rect.left,
      viewportTop: hasLayoutBox ? rect.top + viewer.clientTop * scaleY : rect.top,
      viewportWidth: hasLayoutBox ? viewer.clientWidth * scaleX : rect.width,
      viewportHeight: hasLayoutBox ? viewer.clientHeight * scaleY : rect.height,
      checkerOffsetX: Number.parseFloat(style.getPropertyValue('--viewer-checker-offset-x')),
      checkerOffsetY: Number.parseFloat(style.getPropertyValue('--viewer-checker-offset-y')),
      checkerBackgroundPosition: checkerStyle.backgroundPosition,
      glCanvasWidth: glCanvas.width,
      glCanvasHeight: glCanvas.height
    };
  });
}

async function gotoViewerAppWithDelayedRuntime(page: Page): Promise<() => Promise<void>> {
  await page.setViewportSize({ width: 1440, height: 900 });

  let releaseRuntime!: () => void;
  let runtimeScriptRequested!: () => void;
  let hasBlockedRuntimeScript = false;
  const runtimeBlock = new Promise<void>((resolve) => {
    releaseRuntime = resolve;
  });
  const runtimeScriptRequest = new Promise<void>((resolve) => {
    runtimeScriptRequested = resolve;
  });

  await page.route('**/*', async (route) => {
    if (!hasBlockedRuntimeScript && route.request().resourceType() === 'script') {
      hasBlockedRuntimeScript = true;
      runtimeScriptRequested();
      await runtimeBlock;
    }

    await route.fallback();
  });

  const navigation = page.goto(process.env.PLAYWRIGHT_APP_PATH ?? '/app/', { waitUntil: 'load' });
  await page.waitForSelector('#opened-files-list', { state: 'attached' });
  await runtimeScriptRequest;

  return async () => {
    releaseRuntime();
    await navigation;
    await page.unroute('**/*');
  };
}

async function gotoViewerAppWithDelayedColormapManifest(page: Page): Promise<() => Promise<void>> {
  await page.setViewportSize({ width: 1440, height: 900 });

  let releaseManifest!: () => void;
  let manifestRequested!: () => void;
  const manifestBlock = new Promise<void>((resolve) => {
    releaseManifest = resolve;
  });
  const manifestRequest = new Promise<void>((resolve) => {
    manifestRequested = resolve;
  });

  await page.route('**/colormaps/manifest.json', async (route) => {
    manifestRequested();
    await manifestBlock;
    await route.fallback();
  });

  await page.goto(process.env.PLAYWRIGHT_APP_PATH ?? '/app/', { waitUntil: 'domcontentloaded' });
  await manifestRequest;
  // The preload request can start before the interface has mounted.
  await page.locator('#viewer-container[data-viewer-background]').waitFor();

  return async () => {
    releaseManifest();
    await page.waitForLoadState('load');
    await page.unroute('**/colormaps/manifest.json');
  };
}

async function readLeftPanelStartupGeometry(page: Page): Promise<{
  openedFilesText: string;
  openedFilesListTop: number;
  openedFilesListHeight: number;
  removedLeftPanelIds: string[];
}> {
  return await page.evaluate(() => {
    const readElement = (id: string): HTMLElement => {
      const element = document.getElementById(id);
      if (!(element instanceof HTMLElement)) {
        throw new Error(`Missing left panel element: ${id}`);
      }

      return element;
    };
    const readRect = (id: string): DOMRect => readElement(id).getBoundingClientRect();
    const round = (value: number): number => Math.round(value * 100) / 100;
    const openedFilesElement = readElement('opened-files-list');
    const openedFilesList = readRect('opened-files-list');
    const removedLeftPanelIds = [
      'channel-view-toggle',
      'channel-view-heading',
      'channel-view-count',
      'channel-view-list',
      'rgb-group-select',
      'rgb-split-toggle-button',
      'layer-control',
      'layer-select',
      'parts-layers-toggle',
      'parts-layers-heading',
      'parts-layers-count',
      'parts-layers-list'
    ].filter((id) => document.getElementById(id) !== null);

    return {
      openedFilesText: openedFilesElement.textContent ?? '',
      openedFilesListTop: round(openedFilesList.top),
      openedFilesListHeight: round(openedFilesList.height),
      removedLeftPanelIds
    };
  });
}

async function readInitialEmptyAppState(page: Page): Promise<{
  openedFilesText: string;
  openedFilesDisabled: boolean;
  openedFilesListHeight: number;
  openedFilesBackingSelectDisabled: boolean;
  removedLeftPanelIds: string[];
  appScreenshotDisabled: boolean;
  exportImageDisabled: boolean;
  exportScreenshotDisabled: boolean;
  exportImageBatchDisabled: boolean;
  reloadAllDisabled: boolean;
  closeAllDisabled: boolean;
}> {
  return await page.evaluate(() => {
    const openedFilesList = document.getElementById('opened-files-list');
    const openedImagesSelect = document.getElementById('opened-images-select');
    const appScreenshotButton = document.getElementById('app-screenshot-button');
    const exportImageButton = document.getElementById('export-image-button');
    const exportScreenshotButton = document.getElementById('export-screenshot-button');
    const exportImageBatchButton = document.getElementById('export-image-batch-button');
    const reloadAllOpenedImagesButton = document.getElementById('reload-all-opened-images-button');
    const closeAllOpenedImagesButton = document.getElementById('close-all-opened-images-button');
    if (
      !(openedFilesList instanceof HTMLElement) ||
      !(openedImagesSelect instanceof HTMLSelectElement) ||
      !(appScreenshotButton instanceof HTMLButtonElement) ||
      !(exportImageButton instanceof HTMLButtonElement) ||
      !(exportScreenshotButton instanceof HTMLButtonElement) ||
      !(exportImageBatchButton instanceof HTMLButtonElement) ||
      !(reloadAllOpenedImagesButton instanceof HTMLButtonElement) ||
      !(closeAllOpenedImagesButton instanceof HTMLButtonElement)
    ) {
      throw new Error('Missing initial empty app state elements.');
    }
    const removedLeftPanelIds = [
      'channel-view-toggle',
      'channel-view-heading',
      'channel-view-count',
      'channel-view-list',
      'rgb-group-select',
      'rgb-split-toggle-button',
      'layer-control',
      'layer-select',
      'parts-layers-toggle',
      'parts-layers-heading',
      'parts-layers-count',
      'parts-layers-list'
    ].filter((id) => document.getElementById(id) !== null);

    return {
      openedFilesText: openedFilesList.textContent ?? '',
      openedFilesDisabled: openedFilesList.classList.contains('is-disabled'),
      openedFilesListHeight: openedFilesList.getBoundingClientRect().height,
      openedFilesBackingSelectDisabled: openedImagesSelect.disabled,
      removedLeftPanelIds,
      appScreenshotDisabled: appScreenshotButton.disabled,
      exportImageDisabled: exportImageButton.disabled,
      exportScreenshotDisabled: exportScreenshotButton.disabled,
      exportImageBatchDisabled: exportImageBatchButton.disabled,
      reloadAllDisabled: reloadAllOpenedImagesButton.disabled,
      closeAllDisabled: closeAllOpenedImagesButton.disabled
    };
  });
}

function expectCheckerOffsetAnchoredToViewport(state: Awaited<ReturnType<typeof readViewerCheckerOffsetState>>): void {
  expect(state.viewportLeft).toBeGreaterThan(0);
  expect(state.viewportTop).toBeGreaterThan(0);
  expect(Math.abs(state.checkerOffsetX + state.viewportLeft)).toBeLessThanOrEqual(0.01);
  expect(Math.abs(state.checkerOffsetY + state.viewportTop)).toBeLessThanOrEqual(0.01);
  expect(state.checkerBackgroundPosition).not.toBe('0px 0px');
}

test('renders empty app state before the app runtime starts', async ({ page }) => {
  await gotoViewerAppWithoutRuntime(page, {});

  const state = await readInitialEmptyAppState(page);

  expect(state.openedFilesText).toContain('No open files');
  expect(state.openedFilesDisabled).toBe(true);
  expect(state.openedFilesBackingSelectDisabled).toBe(true);
  expect(state.removedLeftPanelIds).toEqual([]);
  expect(state.appScreenshotDisabled).toBe(true);
  expect(state.exportImageDisabled).toBe(true);
  expect(state.exportScreenshotDisabled).toBe(true);
  expect(state.exportImageBatchDisabled).toBe(true);
  expect(state.reloadAllDisabled).toBe(true);
  expect(state.closeAllDisabled).toBe(true);
});

test('anchors the default checkerboard before the app runtime starts', async ({ page }) => {
  await gotoViewerAppWithoutRuntime(page, {});

  expectCheckerOffsetAnchoredToViewport(await readViewerCheckerOffsetState(page));
});

test('keeps left panel startup geometry stable while the app runtime starts', async ({ page }) => {
  const releaseRuntime = await gotoViewerAppWithDelayedRuntime(page);
  const beforeRuntime = await readLeftPanelStartupGeometry(page);
  await expect(page.locator('#app')).toHaveAttribute('aria-busy', 'true');

  await releaseRuntime();
  await expect(page.locator('#app')).not.toHaveAttribute('aria-busy', 'true');

  const afterRuntime = await readLeftPanelStartupGeometry(page);

  expect(beforeRuntime.openedFilesText).toContain('No open files');
  expect(afterRuntime.openedFilesText).toContain('No open files');
  expect(beforeRuntime.removedLeftPanelIds).toEqual([]);
  expect(afterRuntime.removedLeftPanelIds).toEqual([]);
  expect(Math.abs(afterRuntime.openedFilesListTop - beforeRuntime.openedFilesListTop)).toBeLessThanOrEqual(1);
  expect(Math.abs(afterRuntime.openedFilesListHeight - beforeRuntime.openedFilesListHeight)).toBeLessThanOrEqual(1);
});

test('anchors the default checkerboard while colormap initialization is pending', async ({ page }) => {
  const releaseManifest = await gotoViewerAppWithDelayedColormapManifest(page);

  try {
    const state = await readViewerCheckerOffsetState(page);
    expectCheckerOffsetAnchoredToViewport(state);
    expect(state.glCanvasWidth).toBe(Math.floor(state.viewportWidth));
    expect(state.glCanvasHeight).toBe(Math.floor(state.viewportHeight));
  } finally {
    await releaseManifest();
  }
});

test('applies persisted left panel width before the app runtime starts', async ({ page }) => {
  await gotoViewerAppWithoutRuntime(page, {
    imagePanelWidth: 340,
    rightPanelWidth: 300,
    bottomPanelHeight: 140,
    imagePanelCollapsed: false,
    rightPanelCollapsed: false,
    bottomPanelCollapsed: false
  });

  const layout = await readInitialPanelLayout(page);

  expect(layout.initialImagePanelWidth).toBe('340px');
  expect(layout.initialImagePanelResizerWidth).toBe('');
  expect(layout.imageWidth).toBeCloseTo(340, 0);
  expect(layout.imageResizerWidth).toBeGreaterThanOrEqual(7);
});

test('applies persisted collapsed left panel before the app runtime starts', async ({ page }) => {
  await gotoViewerAppWithoutRuntime(page, {
    imagePanelWidth: 340,
    rightPanelWidth: 300,
    bottomPanelHeight: 140,
    imagePanelCollapsed: true,
    rightPanelCollapsed: false,
    bottomPanelCollapsed: false
  });

  const layout = await readInitialPanelLayout(page);

  expect(layout.initialImagePanelWidth).toBe('0px');
  expect(layout.initialImagePanelResizerWidth).toBe('0px');
  expect(layout.imageWidth).toBeLessThan(1);
  expect(layout.imageResizerWidth).toBeLessThan(1);
});

test('persists the cache budget and keeps open-file actions limited to reload and close', async ({ page }) => {
  await gotoViewerApp(page);

  const settingsDialogButton = page.getByRole('button', { name: 'Settings', exact: true });
  const settingsDialog = page.locator('#settings-dialog');
  const budgetModeInput = page.locator('#display-cache-budget-mode-input');
  const budgetFixedRow = page.locator('#display-cache-budget-fixed-row');
  const budgetInput = page.locator('#display-cache-budget-input');
  const budgetBreakdownValue = page.locator('#display-cache-budget-breakdown-value');

  await settingsDialogButton.click();
  await expect(settingsDialog).toBeVisible();
  await expect(budgetModeInput).toBeVisible();
  await expect(budgetModeInput).toHaveValue('automatic');
  await expect(budgetFixedRow).toBeHidden();
  await expect(budgetInput).toBeHidden();
  await expect(budgetInput).toBeDisabled();
  await expect(budgetInput).toHaveValue('256');
  await expect(budgetBreakdownValue).toContainText(/^Automatic \(\d+ MB\)$/);
  await page.keyboard.press('Escape');
  await expect(settingsDialog).toBeHidden();

  await openGalleryCbox(page);

  await expect(page.getByRole('button', { name: 'Reload cbox_rgb.exr', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close cbox_rgb.exr', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Pin cache|Unpin cache/ })).toHaveCount(0);

  await settingsDialogButton.click();
  await expect(settingsDialog).toBeVisible();
  await budgetModeInput.selectOption('fixed');
  await expect(budgetFixedRow).toBeVisible();
  await expect(budgetInput).toBeEnabled();
  await budgetInput.selectOption('128');

  await expect(budgetModeInput).toHaveValue('fixed');
  await expect(budgetInput).toHaveValue('128');
  await expect(budgetBreakdownValue).toContainText('Fixed (128 MB)');
  await expect.poll(async () => {
    return await page.evaluate(() => {
      return JSON.parse(window.localStorage.getItem('plenoview:display-cache-budget-mb:v1') ?? 'null');
    });
  }).toEqual({ mode: 'fixed', fixedMb: 128 });

  await page.reload();
  await expectViewerAppReady(page);

  await settingsDialogButton.click();
  await expect(settingsDialog).toBeVisible();
  await expect(budgetModeInput).toHaveValue('fixed');
  await expect(budgetFixedRow).toBeVisible();
  await expect(budgetInput).toBeEnabled();
  await expect(budgetInput).toHaveValue('128');
  await expect(budgetBreakdownValue).toContainText('Fixed (128 MB)');
  await page.keyboard.press('Escape');
  await expect(settingsDialog).toBeHidden();

  await openGalleryCbox(page);
  await expect(page.getByRole('button', { name: 'Reload cbox_rgb.exr', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close cbox_rgb.exr', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Pin cache|Unpin cache/ })).toHaveCount(0);
});

test('keeps Stokes Defaults table columns visible in Settings on desktop', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await gotoViewerApp(page);

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.locator('#settings-dialog')).toBeVisible();

  const layout = await page.evaluate(() => {
    const dialog = document.getElementById('settings-dialog');
    const wrap = document.querySelector('#stokes-default-settings-control .app-menu-setting-table-wrap');
    const table = document.getElementById('stokes-default-settings-table');
    if (!(dialog instanceof HTMLElement) || !(wrap instanceof HTMLElement) || !(table instanceof HTMLTableElement)) {
      throw new Error('Missing Stokes Defaults layout elements.');
    }

    const wrapRect = wrap.getBoundingClientRect();
    const clippedHeaders = Array.from(table.querySelectorAll('thead th'))
      .filter((header) => {
        const rect = header.getBoundingClientRect();
        return rect.left < wrapRect.left - 1 || rect.right > wrapRect.right + 1;
      })
      .map((header) => header.textContent?.trim() ?? '');

    return {
      dialogWidth: dialog.getBoundingClientRect().width,
      wrapClientWidth: wrap.clientWidth,
      wrapScrollWidth: wrap.scrollWidth,
      clippedHeaders
    };
  });

  expect(layout.dialogWidth).toBeGreaterThanOrEqual(680);
  expect(layout.wrapScrollWidth).toBeLessThanOrEqual(layout.wrapClientWidth + 1);
  expect(layout.clippedHeaders).toEqual([]);
});

test('stacks Stokes Defaults settings on narrow viewports without horizontal clipping @smoke', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await gotoViewerApp(page);

  await page.locator('#settings-dialog-button').dispatchEvent('click');
  await expect(page.locator('#settings-dialog')).toBeVisible();

  const layout = await page.evaluate(() => {
    const wrap = document.querySelector('#stokes-default-settings-control .app-menu-setting-table-wrap');
    const table = document.getElementById('stokes-default-settings-table');
    if (!(wrap instanceof HTMLElement) || !(table instanceof HTMLTableElement)) {
      throw new Error('Missing Stokes Defaults layout elements.');
    }

    const targetControlIds = [
      'stokes-default-aolp-enabled-checkbox',
      'stokes-default-aolp-vmax-input',
      'stokes-default-aolp-zero-center-checkbox',
      'stokes-default-aolp-modulation-checkbox',
      'stokes-default-aolp-modulation-mode-select',
      'stokes-default-degree-enabled-checkbox',
      'stokes-default-degree-vmax-input',
      'stokes-default-degree-zero-center-checkbox',
      'stokes-default-cop-enabled-checkbox',
      'stokes-default-cop-vmax-input',
      'stokes-default-cop-zero-center-checkbox',
      'stokes-default-cop-modulation-checkbox',
      'stokes-default-top-enabled-checkbox',
      'stokes-default-top-vmax-input',
      'stokes-default-top-zero-center-checkbox',
      'stokes-default-top-modulation-checkbox',
      'stokes-default-normalized-enabled-checkbox',
      'stokes-default-normalized-vmax-input',
      'stokes-default-normalized-zero-center-checkbox'
    ];
    const wrapRect = wrap.getBoundingClientRect();
    const clippedControls = targetControlIds.filter((id) => {
      const element = document.getElementById(id);
      if (!(element instanceof HTMLElement)) {
        throw new Error(`Missing Stokes Defaults control: ${id}`);
      }

      const rect = element.getBoundingClientRect();
      return rect.left < wrapRect.left - 1 || rect.right > wrapRect.right + 1;
    });
    const responsiveLabels = Array.from(table.querySelectorAll<HTMLTableCellElement>('tbody td[data-label]'))
      .map((cell) => {
        const content = getComputedStyle(cell, '::before').content;
        return content.replace(/^"|"$/g, '');
      })
      .filter((label) => label === 'vmax' || label === 'Zero Center' || label === 'Modulation');

    return {
      tableDisplay: getComputedStyle(table).display,
      wrapClientWidth: wrap.clientWidth,
      wrapScrollWidth: wrap.scrollWidth,
      clippedControls,
      responsiveLabels: Array.from(new Set(responsiveLabels))
    };
  });

  expect(layout.tableDisplay).toBe('grid');
  expect(layout.wrapScrollWidth).toBeLessThanOrEqual(layout.wrapClientWidth + 1);
  expect(layout.clippedControls).toEqual([]);
  expect(layout.responsiveLabels).toEqual(expect.arrayContaining(['vmax', 'Zero Center', 'Modulation']));
});

test('persists Spectrum lattice as animated idle and frozen active chrome', async ({ page }) => {
  await installSpectrumLatticeRenderProbe(page);
  await gotoViewerApp(page);

  const settingsDialogButton = page.getByRole('button', { name: 'Settings', exact: true });
  const settingsDialogBackdrop = page.locator('#settings-dialog-backdrop');
  const settingsDialog = page.locator('#settings-dialog');
  const themeInput = page.locator('#theme-select');
  const appShell = page.locator('#app');
  const mainLayout = page.locator('#main-layout');
  const viewer = page.locator('#viewer-container');
  const idleCanvas = page.locator('#spectrum-lattice-canvas');

  await expect(page.locator('#viewer-idle-message')).toHaveCount(0);
  await expect(page.locator('#spectrum-lattice-idle')).toHaveCount(0);
  await expect(idleCanvas).toBeHidden();
  const defaultViewerBackground = await readViewerBackgroundState(page);
  expect(defaultViewerBackground.backgroundImage).toBe('none');
  expect(defaultViewerBackground.checkerBackgroundImage).toContain('conic-gradient');
  expect(defaultViewerBackground.checkerOpacity).toBe('1');
  expect(defaultViewerBackground.spectrumGridBackgroundImage).toContain('linear-gradient');
  expect(defaultViewerBackground.spectrumGridOpacity).toBe('0');
  const defaultPanelState = await readPanelShellVisualState(page);
  expect(defaultPanelState.every((panel) => panel.backgroundColor === 'rgb(23, 29, 38)')).toBe(true);
  expect(defaultPanelState.every((panel) => panel.backgroundImage === 'none')).toBe(true);
  expect(defaultPanelState.every((panel) => panel.backdropFilter === 'none' || panel.backdropFilter === '')).toBe(true);
  const defaultTopBarState = await readTopBarVisualState(page);
  expect(defaultTopBarState.backgroundImage).toBe('none');
  expect(defaultTopBarState.backdropFilter === 'none' || defaultTopBarState.backdropFilter === '').toBe(true);
  expect(defaultTopBarState.boxShadow).toBe('none');
  await settingsDialogButton.click();
  await expect(settingsDialog).toBeVisible();
  await themeInput.selectOption('spectrum-lattice');

  await expect(themeInput).toHaveValue('spectrum-lattice');
  await expect(idleCanvas).toBeVisible();
  const spectrumPanelState = await readPanelShellVisualState(page);
  expect(spectrumPanelState.every((panel) => panel.backgroundImage.includes('linear-gradient'))).toBe(true);
  expect(spectrumPanelState.every((panel) => panel.backdropFilter.includes('blur'))).toBe(true);
  expect(spectrumPanelState.every((panel) => panel.boxShadow !== 'none')).toBe(true);
  const spectrumTopBarState = await readTopBarVisualState(page);
  expect(spectrumTopBarState.backgroundImage.includes('linear-gradient')).toBe(true);
  expect(spectrumTopBarState.backdropFilter.includes('blur')).toBe(true);
  expect(spectrumTopBarState.boxShadow).not.toBe('none');
  await expectViewerBackgroundLayerOpacity(page, { checker: 0, spectrumGrid: 1 });
  const spectrumViewerBackground = await readViewerBackgroundState(page);
  expect(spectrumViewerBackground.checkerBackgroundImage).toContain('conic-gradient');
  expect(spectrumViewerBackground.spectrumGridBackgroundImage).toContain('linear-gradient');
  const spectrumCanvasState = await readSpectrumLatticeCanvasState(page);
  expect(spectrumCanvasState.hasWebGl2).toBe(true);
  expect(spectrumCanvasState.fallback).toBe(false);
  expect(spectrumCanvasState.width).toBeGreaterThan(0);
  expect(spectrumCanvasState.height).toBeGreaterThan(0);
  const spectrumRenderProbeState = await waitForSpectrumLatticeTimeAdvance(page);
  expect(spectrumRenderProbeState.drawCalls).toBeGreaterThan(1);
  const spectrumLayoutState = await page.evaluate(() => {
    const appShell = document.getElementById('app');
    const mainLayout = document.getElementById('main-layout');
    const canvas = document.getElementById('spectrum-lattice-canvas');
    const viewer = document.getElementById('viewer-container');
    if (
      !(appShell instanceof HTMLElement) ||
      !(mainLayout instanceof HTMLElement) ||
      !(canvas instanceof HTMLCanvasElement) ||
      !(viewer instanceof HTMLElement)
    ) {
      throw new Error('Missing Spectrum layout elements.');
    }

    const viewerStyle = getComputedStyle(viewer);
    return {
      canvasParentId: canvas.parentElement?.id,
      appIdle: appShell.classList.contains('is-spectrum-lattice-idle'),
      mainIdle: mainLayout.classList.contains('is-spectrum-lattice-idle'),
      viewerIdle: viewer.classList.contains('is-spectrum-lattice-idle'),
      viewerBackgroundColor: viewerStyle.backgroundColor,
      viewerBackgroundImage: viewerStyle.backgroundImage
    };
  });
  expect(spectrumLayoutState.canvasParentId).toBe('app');
  expect(spectrumLayoutState.appIdle).toBe(true);
  expect(spectrumLayoutState.mainIdle).toBe(true);
  expect(spectrumLayoutState.viewerIdle).toBe(true);
  expect(spectrumLayoutState.viewerBackgroundColor).toBe('rgba(0, 0, 0, 0)');
  expect(spectrumLayoutState.viewerBackgroundImage).toBe('none');
  await expect.poll(async () => {
    return await page.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      storedTheme: window.localStorage.getItem('plenoview:theme:v1')
    }));
  }).toEqual({
    theme: 'spectrum-lattice',
    storedTheme: 'spectrum-lattice'
  });

  await page.reload();
  await expectViewerAppReady(page);
  await expect(idleCanvas).toBeVisible();
  await expect(appShell).toHaveClass(/is-spectrum-lattice-idle/);
  await expect(mainLayout).toHaveClass(/is-spectrum-lattice-idle/);
  await expect(viewer).toHaveClass(/is-spectrum-lattice-idle/);
  const reloadedSpectrumViewerBackground = await readViewerBackgroundState(page);
  expect(reloadedSpectrumViewerBackground.checkerOpacity).toBe('0');
  expect(reloadedSpectrumViewerBackground.spectrumGridOpacity).toBe('1');
  await settingsDialogButton.click();
  await expect(settingsDialog).toBeVisible();
  await expect(themeInput).toHaveValue('spectrum-lattice');
  await page.keyboard.press('Escape');
  await expect(settingsDialogBackdrop).toBeHidden();
  await expect(settingsDialog).toBeHidden();

  await openGalleryCbox(page);
  await expect(idleCanvas).toBeVisible();
  await expect(appShell).not.toHaveClass(/is-spectrum-lattice-idle/);
  await expect(mainLayout).not.toHaveClass(/is-spectrum-lattice-idle/);
  await expect(viewer).not.toHaveClass(/is-spectrum-lattice-idle/);
  await expectViewerBackgroundLayerOpacity(page, { checker: 1, spectrumGrid: 0 });
  const activeViewerBackground = await readViewerBackgroundState(page);
  expect(activeViewerBackground.backgroundColor).toBe('rgba(0, 0, 0, 0)');
  expect(activeViewerBackground.backgroundImage).toBe('none');
  expect(activeViewerBackground.checkerBackgroundImage).toContain('conic-gradient');
  expect(activeViewerBackground.spectrumGridBackgroundImage).toContain('linear-gradient');
  const activePanelState = await readPanelShellVisualState(page);
  expect(activePanelState.every((panel) => panel.backgroundImage.includes('linear-gradient'))).toBe(true);
  expect(activePanelState.every((panel) => panel.backdropFilter.includes('blur'))).toBe(true);
  const activeTopBarState = await readTopBarVisualState(page);
  expect(activeTopBarState.backgroundImage.includes('linear-gradient')).toBe(true);
  expect(activeTopBarState.backdropFilter.includes('blur')).toBe(true);
  await expect.poll(async () => {
    return await readSpectrumThemeState(page);
  }, { timeout: 30000 }).toEqual({
    theme: 'spectrum-lattice',
    storedTheme: 'spectrum-lattice',
    themeSelectValue: 'spectrum-lattice',
    settingsDialogHidden: true,
    settingsDialogBackdropHidden: true,
    openSessionCount: 1,
    appIdle: false,
    mainIdle: false,
    viewerIdle: false
  });

  await page.getByRole('button', { name: 'Close cbox_rgb.exr', exact: true }).click();
  await waitForE2ESessionCount(page, 0);
  await expect(page.locator('#opened-images-select option')).toHaveCount(0);
  await waitForE2ERenderIdle(page);
  await expect(appShell).toHaveClass(/is-spectrum-lattice-idle/);
  await expect(mainLayout).toHaveClass(/is-spectrum-lattice-idle/);
  await expect(viewer).toHaveClass(/is-spectrum-lattice-idle/);
  await expectOverlayCanvasesTransparent(page);
  await expectViewerBackgroundLayerOpacity(page, { checker: 0, spectrumGrid: 1 });
});

test('follows reduced motion for Spectrum lattice without a Settings override', async ({ page }) => {
  await installSpectrumLatticeRenderProbe(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await gotoViewerApp(page);

  const settingsDialogButton = page.getByRole('button', { name: 'Settings', exact: true });
  const settingsDialog = page.locator('#settings-dialog');
  const themeInput = page.locator('#theme-select');
  const idleCanvas = page.locator('#spectrum-lattice-canvas');

  await settingsDialogButton.click();
  await expect(settingsDialog).toBeVisible();
  await expect(page.locator('#spectrum-lattice-motion-select')).toHaveCount(0);
  await expect(page.getByText('Spectrum lattice motion', { exact: true })).toHaveCount(0);
  await themeInput.selectOption('spectrum-lattice');
  await expect(idleCanvas).toBeVisible();

  const followSystemState = await readSpectrumLatticeCanvasState(page);
  expect(followSystemState.hasWebGl2).toBe(true);
  expect(followSystemState.fallback).toBe(false);
  await expectSpectrumLatticeDrawCountToSettle(page);
  await expect.poll(async () => {
    return await page.evaluate(() => window.localStorage.getItem('plenoview:spectrum-lattice-motion:v1'));
  }).toBeNull();
});

test('resets settings back to the default budget and panel layout', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoViewerApp(page);

  const settingsDialogButton = page.getByRole('button', { name: 'Settings', exact: true });
  const settingsDialog = page.locator('#settings-dialog');
  const themeInput = page.locator('#theme-select');
  const imageLoadWorkersInput = page.locator('#image-load-workers-input');
  const budgetModeInput = page.locator('#display-cache-budget-mode-input');
  const budgetFixedRow = page.locator('#display-cache-budget-fixed-row');
  const budgetInput = page.locator('#display-cache-budget-input');
  const budgetBreakdownValue = page.locator('#display-cache-budget-breakdown-value');
  const resetSettingsButton = page.getByRole('button', { name: 'Reset Settings', exact: true });
  const imageResizer = page.locator('#image-panel-resizer');
  const rightResizer = page.locator('#right-panel-resizer');
  const bottomResizer = page.locator('#bottom-panel-resizer');
  const imageCollapseButton = page.locator('#image-panel-collapse-button');
  const rightCollapseButton = page.locator('#right-panel-collapse-button');
  const bottomCollapseButton = page.locator('#bottom-panel-collapse-button');
  const defaultImageLoadWorkers = String(await page.evaluate(() => {
    return Math.max(1, Math.floor(navigator.hardwareConcurrency || 2));
  }));
  const imageLoadWorkersOverride = defaultImageLoadWorkers === '1' ? defaultImageLoadWorkers : '1';
  const expectedStoredImageLoadWorkers = imageLoadWorkersOverride === defaultImageLoadWorkers
    ? null
    : imageLoadWorkersOverride;

  const readLayout = async () => {
    return await page.evaluate(() => {
      const imagePanelContent = document.querySelector('#image-panel-content');
      const inspectorPanel = document.querySelector('#inspector-panel');
      const bottomPanelContent = document.querySelector('#bottom-panel-content');
      const imageCollapseButton = document.querySelector('#image-panel-collapse-button');
      const rightCollapseButton = document.querySelector('#right-panel-collapse-button');
      const bottomCollapseButton = document.querySelector('#bottom-panel-collapse-button');
      if (
        !(imagePanelContent instanceof HTMLElement) ||
        !(inspectorPanel instanceof HTMLElement) ||
        !(bottomPanelContent instanceof HTMLElement) ||
        !(imageCollapseButton instanceof HTMLButtonElement) ||
        !(rightCollapseButton instanceof HTMLButtonElement) ||
        !(bottomCollapseButton instanceof HTMLButtonElement)
      ) {
        throw new Error('Missing layout elements.');
      }

      return {
        imageWidth: imagePanelContent.getBoundingClientRect().width,
        rightWidth: inspectorPanel.getBoundingClientRect().width,
        bottomHeight: bottomPanelContent.getBoundingClientRect().height,
        imageExpanded: imageCollapseButton.getAttribute('aria-expanded'),
        rightExpanded: rightCollapseButton.getAttribute('aria-expanded'),
        bottomExpanded: bottomCollapseButton.getAttribute('aria-expanded'),
        storedBudget: window.localStorage.getItem('plenoview:display-cache-budget-mb:v1'),
        storedImageLoadWorkers: window.localStorage.getItem('plenoview:image-load-workers:v1'),
        storedTheme: window.localStorage.getItem('plenoview:theme:v1'),
        storedSpectrumMotion: window.localStorage.getItem('plenoview:spectrum-lattice-motion:v1'),
        storedPanel: window.localStorage.getItem('plenoview:panel-splits:v1')
      };
    });
  };

  await settingsDialogButton.click();
  await expect(settingsDialog).toBeVisible();
  await themeInput.selectOption('spectrum-lattice');
  await expect(themeInput).toHaveValue('spectrum-lattice');
  await expect(page.locator('#spectrum-lattice-motion-select')).toHaveCount(0);
  await imageLoadWorkersInput.fill(imageLoadWorkersOverride);
  await imageLoadWorkersInput.dispatchEvent('change');
  await expect(imageLoadWorkersInput).toHaveValue(imageLoadWorkersOverride);
  await budgetModeInput.selectOption('fixed');
  await expect(budgetFixedRow).toBeVisible();
  await expect(budgetInput).toBeEnabled();
  await budgetInput.selectOption('128');
  await expect(budgetModeInput).toHaveValue('fixed');
  await expect(budgetInput).toHaveValue('128');
  await expect(budgetBreakdownValue).toContainText('Fixed (128 MB)');
  await page.keyboard.press('Escape');
  await expect(settingsDialog).toBeHidden();

  await dragBy(page, imageResizer, 48, 0);
  await dragBy(page, rightResizer, -48, 0);
  await expect(bottomCollapseButton).toHaveAttribute('aria-expanded', 'true');
  await expect(bottomResizer).toBeVisible();
  await dragBy(page, bottomResizer, 0, -48);
  await imageCollapseButton.click();
  await rightCollapseButton.click();
  await bottomCollapseButton.click();
  await page.waitForTimeout(100);

  const mutated = await readLayout();
  expect(mutated.imageWidth).toBeLessThan(2);
  expect(mutated.rightWidth).toBeLessThan(2);
  expect(mutated.bottomHeight).toBeLessThanOrEqual(2);
  expect(mutated.imageExpanded).toBe('false');
  expect(mutated.rightExpanded).toBe('false');
  expect(mutated.bottomExpanded).toBe('false');
  expect(JSON.parse(mutated.storedBudget ?? 'null')).toEqual({ mode: 'fixed', fixedMb: 128 });
  expect(mutated.storedImageLoadWorkers).toBe(expectedStoredImageLoadWorkers);
  expect(mutated.storedTheme).toBe('spectrum-lattice');
  expect(mutated.storedSpectrumMotion).toBeNull();

  await settingsDialogButton.click();
  await expect(settingsDialog).toBeVisible();
  await expect(themeInput).toHaveValue('spectrum-lattice');
  await expect(page.locator('#spectrum-lattice-motion-select')).toHaveCount(0);
  await expect(imageLoadWorkersInput).toHaveValue(imageLoadWorkersOverride);
  await expect(budgetModeInput).toHaveValue('fixed');
  await expect(budgetFixedRow).toBeVisible();
  await expect(budgetInput).toBeEnabled();
  await expect(budgetInput).toHaveValue('128');
  await resetSettingsButton.click();

  await expect(settingsDialog).toBeVisible();
  await expect(settingsDialogButton).toHaveAttribute('aria-expanded', 'true');
  await expect(themeInput).toHaveValue('default');
  await expect(imageLoadWorkersInput).toHaveValue(defaultImageLoadWorkers);
  await expect(budgetModeInput).toHaveValue('automatic');
  await expect(budgetFixedRow).toBeHidden();
  await expect(budgetInput).toBeHidden();
  await expect(budgetInput).toBeDisabled();
  await expect(budgetInput).toHaveValue('256');
  await expect(budgetBreakdownValue).toContainText(/^Automatic \(\d+ MB\)$/);

  const afterReset = await readLayout();
  expect(Math.abs(afterReset.imageWidth - 220)).toBeLessThanOrEqual(2);
  expect(Math.abs(afterReset.rightWidth - 280)).toBeLessThanOrEqual(2);
  expect(Math.abs(afterReset.bottomHeight - 120)).toBeLessThanOrEqual(2);
  expect(afterReset.imageExpanded).toBe('true');
  expect(afterReset.rightExpanded).toBe('true');
  expect(afterReset.bottomExpanded).toBe('true');
  expect(JSON.parse(afterReset.storedBudget ?? 'null')).toEqual({ mode: 'automatic', fixedMb: 256 });
  expect(afterReset.storedImageLoadWorkers).toBeNull();
  expect(afterReset.storedTheme).toBeNull();
  expect(afterReset.storedSpectrumMotion).toBeNull();
  expect(JSON.parse(afterReset.storedPanel ?? '{}')).toEqual({
    imagePanelWidth: 220,
    rightPanelWidth: 280,
    bottomPanelHeight: 120,
    imagePanelCollapsed: false,
    rightPanelCollapsed: false,
    bottomPanelCollapsed: false
  });

  await page.reload();
  await expectViewerAppReady(page);

  await settingsDialogButton.click();
  await expect(settingsDialog).toBeVisible();
  await expect(themeInput).toHaveValue('default');
  await expect(page.locator('#spectrum-lattice-motion-select')).toHaveCount(0);
  await expect(imageLoadWorkersInput).toHaveValue(defaultImageLoadWorkers);
  await expect(budgetModeInput).toHaveValue('automatic');
  await expect(budgetFixedRow).toBeHidden();
  await expect(budgetInput).toBeHidden();
  await expect(budgetInput).toBeDisabled();
  await expect(budgetInput).toHaveValue('256');
  await expect(budgetBreakdownValue).toContainText(/^Automatic \(\d+ MB\)$/);

  const afterReload = await readLayout();
  expect(Math.abs(afterReload.imageWidth - 220)).toBeLessThanOrEqual(2);
  expect(Math.abs(afterReload.rightWidth - 280)).toBeLessThanOrEqual(2);
  expect(Math.abs(afterReload.bottomHeight - 120)).toBeLessThanOrEqual(2);
  expect(afterReload.imageExpanded).toBe('true');
  expect(afterReload.rightExpanded).toBe('true');
  expect(afterReload.bottomExpanded).toBe('true');
  expect(JSON.parse(afterReload.storedBudget ?? 'null')).toEqual({ mode: 'automatic', fixedMb: 256 });
  expect(afterReload.storedTheme).toBeNull();
  expect(afterReload.storedSpectrumMotion).toBeNull();
  expect(JSON.parse(afterReload.storedPanel ?? '{}')).toEqual({
    imagePanelWidth: 220,
    rightPanelWidth: 280,
    bottomPanelHeight: 120,
    imagePanelCollapsed: false,
    rightPanelCollapsed: false,
    bottomPanelCollapsed: false
  });
});

test('resizes desktop panel splits and persists them', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoViewerApp(page);

  const imageResizer = page.locator('#image-panel-resizer');
  const rightResizer = page.locator('#right-panel-resizer');
  const bottomResizer = page.locator('#bottom-panel-resizer');
  const imageCollapseButton = page.locator('#image-panel-collapse-button');
  const rightCollapseButton = page.locator('#right-panel-collapse-button');
  const bottomCollapseButton = page.locator('#bottom-panel-collapse-button');
  const viewer = page.locator('#viewer-container');
  const bottomPanel = page.locator('#bottom-panel');
  const inspectorPanel = page.locator('#inspector-panel');
  const imagePanel = page.locator('#image-panel');

  await expect(imageResizer).toBeVisible();
  await expect(rightResizer).toBeVisible();
  await expect(bottomResizer).toBeVisible();
  await expect(imageCollapseButton).toBeVisible();
  await expect(rightCollapseButton).toBeVisible();
  await expect(bottomCollapseButton).toBeVisible();

  const readLayout = async () => {
    return await page.evaluate(() => {
      const mainLayout = document.querySelector('#main-layout');
      const imagePanel = document.querySelector('#image-panel');
      const imagePanelContent = document.querySelector('#image-panel-content');
      const rightStack = document.querySelector('#right-stack');
      const inspectorPanel = document.querySelector('#inspector-panel');
      const bottomPanel = document.querySelector('#bottom-panel');
      const bottomPanelContent = document.querySelector('#bottom-panel-content');
      const imageResizer = document.querySelector('#image-panel-resizer');
      const rightResizer = document.querySelector('#right-panel-resizer');
      const bottomResizer = document.querySelector('#bottom-panel-resizer');
      const imageCollapseButton = document.querySelector('#image-panel-collapse-button');
      const rightCollapseButton = document.querySelector('#right-panel-collapse-button');
      const bottomCollapseButton = document.querySelector('#bottom-panel-collapse-button');
      const viewerContainer = document.querySelector('#viewer-container');
      const canvas = document.querySelector('#gl-canvas');
      if (
        !(mainLayout instanceof HTMLElement) ||
        !(imagePanel instanceof HTMLElement) ||
        !(imagePanelContent instanceof HTMLElement) ||
        !(rightStack instanceof HTMLElement) ||
        !(inspectorPanel instanceof HTMLElement) ||
        !(bottomPanel instanceof HTMLElement) ||
        !(bottomPanelContent instanceof HTMLElement) ||
        !(imageResizer instanceof HTMLElement) ||
        !(rightResizer instanceof HTMLElement) ||
        !(bottomResizer instanceof HTMLElement) ||
        !(imageCollapseButton instanceof HTMLButtonElement) ||
        !(rightCollapseButton instanceof HTMLButtonElement) ||
        !(bottomCollapseButton instanceof HTMLButtonElement) ||
        !(viewerContainer instanceof HTMLElement) ||
        !(canvas instanceof HTMLCanvasElement)
      ) {
        throw new Error('Missing layout elements.');
      }

      const imagePanelRect = imagePanel.getBoundingClientRect();
      const imagePanelContentRect = imagePanelContent.getBoundingClientRect();
      const rightStackRect = rightStack.getBoundingClientRect();
      const inspectorPanelRect = inspectorPanel.getBoundingClientRect();
      const bottomPanelRect = bottomPanel.getBoundingClientRect();
      const bottomPanelContentRect = bottomPanelContent.getBoundingClientRect();
      const imageCollapseButtonRect = imageCollapseButton.getBoundingClientRect();
      const rightCollapseButtonRect = rightCollapseButton.getBoundingClientRect();
      const bottomCollapseButtonRect = bottomCollapseButton.getBoundingClientRect();
      const mainLayoutRect = mainLayout.getBoundingClientRect();

      return {
        mainWidth: mainLayoutRect.width,
        imageShellWidth: imagePanelRect.width,
        imageWidth: imagePanelContentRect.width,
        imageButtonHeight: imageCollapseButtonRect.height,
        imageShellHeight: imagePanelRect.height,
        imageButtonLeft: imageCollapseButtonRect.left,
        imageShellLeft: imagePanelRect.left,
        rightShellWidth: rightStackRect.width,
        rightWidth: inspectorPanelRect.width,
        rightButtonHeight: rightCollapseButtonRect.height,
        rightShellHeight: rightStackRect.height,
        rightButtonRight: rightCollapseButtonRect.right,
        rightShellRight: rightStackRect.right,
        bottomShellWidth: bottomPanelRect.width,
        bottomShellHeight: bottomPanelRect.height,
        bottomHeight: bottomPanelContentRect.height,
        bottomButtonWidth: bottomCollapseButtonRect.width,
        bottomButtonBottom: bottomCollapseButtonRect.bottom,
        bottomShellBottom: bottomPanelRect.bottom,
        imageResizerWidth: imageResizer.getBoundingClientRect().width,
        rightResizerWidth: rightResizer.getBoundingClientRect().width,
        bottomResizerHeight: bottomResizer.getBoundingClientRect().height,
        viewerWidth: viewerContainer.getBoundingClientRect().width,
        viewerHeight: viewerContainer.getBoundingClientRect().height,
        canvasWidth: canvas.width,
        canvasHeight: canvas.height,
        stored: window.localStorage.getItem('plenoview:panel-splits:v1')
      };
    });
  };

  const initial = await readLayout();
  expect(Math.abs(initial.imageButtonHeight - initial.imageShellHeight)).toBeLessThan(3);
  expect(Math.abs(initial.rightButtonHeight - initial.rightShellHeight)).toBeLessThan(3);
  expect(Math.abs(initial.imageButtonLeft - initial.imageShellLeft)).toBeLessThan(2);
  expect(Math.abs(initial.rightButtonRight - initial.rightShellRight)).toBeLessThan(2);
  expect(Math.abs(initial.bottomButtonWidth - initial.bottomShellWidth)).toBeLessThan(3);
  expect(Math.abs(initial.bottomButtonBottom - initial.bottomShellBottom)).toBeLessThan(2);
  expect(Math.abs(initial.bottomShellWidth - initial.mainWidth)).toBeLessThan(3);
  expect(initial.bottomHeight).toBeGreaterThanOrEqual(110);
  expect(initial.bottomHeight).toBeLessThanOrEqual(120);

  await dragBy(page, imageResizer, 48, 0);
  const afterImageResize = await readLayout();
  expect(afterImageResize.imageWidth).toBeGreaterThan(initial.imageWidth + 30);
  expect(afterImageResize.viewerWidth).toBeGreaterThan(360);

  await dragBy(page, rightResizer, -48, 0);
  const afterRightResize = await readLayout();
  expect(afterRightResize.rightWidth).toBeGreaterThan(afterImageResize.rightWidth + 30);
  expect(afterRightResize.canvasWidth).toBeGreaterThan(0);
  expect(afterRightResize.canvasHeight).toBeGreaterThan(0);

  await expect(bottomCollapseButton).toHaveAttribute('aria-expanded', 'true');
  await expect(bottomResizer).toBeVisible();

  await dragBy(page, bottomResizer, 0, 160);
  const afterBottomResize = await readLayout();
  expect(afterBottomResize.bottomHeight).toBeLessThan(120);
  expect(afterBottomResize.bottomHeight).toBeGreaterThanOrEqual(68);
  expect(afterBottomResize.bottomHeight).toBeLessThanOrEqual(74);
  expect(afterBottomResize.viewerHeight).toBeGreaterThan(afterRightResize.viewerHeight + 30);

  expect(afterBottomResize.stored).not.toBeNull();

  const stored = JSON.parse(afterBottomResize.stored ?? '{}') as {
    imagePanelWidth?: number;
    rightPanelWidth?: number;
    bottomPanelHeight?: number;
    imagePanelCollapsed?: boolean;
    rightPanelCollapsed?: boolean;
    bottomPanelCollapsed?: boolean;
  };
  expect(stored.imagePanelWidth).toBeCloseTo(afterBottomResize.imageWidth, 0);
  expect(stored.rightPanelWidth).toBeCloseTo(afterBottomResize.rightWidth, 0);
  expect(stored.bottomPanelHeight).toBeGreaterThanOrEqual(72);
  expect(stored.bottomPanelHeight).toBeLessThan(120);
  expect(Math.abs((stored.bottomPanelHeight ?? 0) - afterBottomResize.bottomHeight)).toBeLessThanOrEqual(2);
  expect(stored.imagePanelCollapsed).toBe(false);
  expect(stored.rightPanelCollapsed).toBe(false);
  expect(stored.bottomPanelCollapsed).toBe(false);

  await page.reload();
  await expectViewerAppReady(page);
  const afterReload = await readLayout();
  expect(afterReload.imageWidth).toBeCloseTo(afterBottomResize.imageWidth, 0);
  expect(afterReload.rightWidth).toBeCloseTo(afterBottomResize.rightWidth, 0);
  expect(afterReload.bottomHeight).toBeCloseTo(afterBottomResize.bottomHeight, 0);

  await imageCollapseButton.click();
  await page.waitForTimeout(100);
  const afterImageCollapse = await readLayout();
  expect(afterImageCollapse.imageWidth).toBeLessThan(2);
  expect(afterImageCollapse.imageShellWidth).toBeGreaterThan(10);
  expect(afterImageCollapse.imageResizerWidth).toBeLessThan(2);
  expect(afterImageCollapse.viewerWidth).toBeGreaterThan(afterReload.viewerWidth + 30);
  await expect(imageResizer).toBeHidden();
  await expect(imageCollapseButton).toHaveAttribute('aria-expanded', 'false');

  const storedAfterImageCollapse = JSON.parse(afterImageCollapse.stored ?? '{}') as {
    imagePanelWidth?: number;
    imagePanelCollapsed?: boolean;
  };
  expect(storedAfterImageCollapse.imagePanelWidth).toBeCloseTo(afterReload.imageWidth, 0);
  expect(storedAfterImageCollapse.imagePanelCollapsed).toBe(true);

  await page.reload();
  await expectViewerAppReady(page);
  const afterImageCollapseReload = await readLayout();
  expect(afterImageCollapseReload.imageWidth).toBeLessThan(2);
  await expect(imageCollapseButton).toHaveAttribute('aria-expanded', 'false');

  await imageCollapseButton.click();
  await page.waitForTimeout(100);
  const afterImageReopen = await readLayout();
  expect(afterImageReopen.imageWidth).toBeCloseTo(afterReload.imageWidth, 0);
  await expect(imageResizer).toBeVisible();
  await expect(imageCollapseButton).toHaveAttribute('aria-expanded', 'true');

  await rightCollapseButton.click();
  await page.waitForTimeout(100);
  const afterRightCollapse = await readLayout();
  expect(afterRightCollapse.rightWidth).toBeLessThan(2);
  expect(afterRightCollapse.rightShellWidth).toBeGreaterThan(10);
  expect(afterRightCollapse.rightResizerWidth).toBeLessThan(2);
  expect(afterRightCollapse.viewerWidth).toBeGreaterThan(afterImageReopen.viewerWidth + 30);
  await expect(rightResizer).toBeHidden();
  await expect(rightCollapseButton).toHaveAttribute('aria-expanded', 'false');

  const storedAfterRightCollapse = JSON.parse(afterRightCollapse.stored ?? '{}') as {
    rightPanelWidth?: number;
    rightPanelCollapsed?: boolean;
  };
  expect(storedAfterRightCollapse.rightPanelWidth).toBeCloseTo(afterImageReopen.rightWidth, 0);
  expect(storedAfterRightCollapse.rightPanelCollapsed).toBe(true);

  await page.reload();
  await expectViewerAppReady(page);
  const afterRightCollapseReload = await readLayout();
  expect(afterRightCollapseReload.rightWidth).toBeLessThan(2);
  await expect(rightCollapseButton).toHaveAttribute('aria-expanded', 'false');

  await rightCollapseButton.click();
  await page.waitForTimeout(100);
  const afterRightReopen = await readLayout();
  expect(afterRightReopen.rightWidth).toBeCloseTo(afterImageReopen.rightWidth, 0);
  await expect(rightResizer).toBeVisible();
  await expect(rightCollapseButton).toHaveAttribute('aria-expanded', 'true');

  await bottomCollapseButton.click();
  await page.waitForTimeout(100);
  const afterBottomCollapse = await readLayout();
  expect(afterBottomCollapse.bottomHeight).toBeLessThanOrEqual(2);
  expect(afterBottomCollapse.bottomShellHeight).toBeGreaterThan(10);
  expect(afterBottomCollapse.bottomResizerHeight).toBeLessThan(2);
  expect(afterBottomCollapse.viewerHeight).toBeGreaterThan(afterRightReopen.viewerHeight + 30);
  await expect(bottomResizer).toBeHidden();
  await expect(bottomCollapseButton).toHaveAttribute('aria-expanded', 'false');

  const storedAfterBottomCollapse = JSON.parse(afterBottomCollapse.stored ?? '{}') as {
    bottomPanelHeight?: number;
    bottomPanelCollapsed?: boolean;
  };
  expect(Math.abs((storedAfterBottomCollapse.bottomPanelHeight ?? 0) - afterRightReopen.bottomHeight)).toBeLessThanOrEqual(2);
  expect(storedAfterBottomCollapse.bottomPanelCollapsed).toBe(true);

  await page.reload();
  await expectViewerAppReady(page);
  const afterBottomCollapseReload = await readLayout();
  expect(afterBottomCollapseReload.bottomHeight).toBeLessThanOrEqual(2);
  await expect(bottomCollapseButton).toHaveAttribute('aria-expanded', 'false');

  await bottomCollapseButton.click();
  await page.waitForTimeout(100);
  const afterBottomReopen = await readLayout();
  expect(afterBottomReopen.bottomHeight).toBeCloseTo(afterRightReopen.bottomHeight, 0);
  await expect(bottomResizer).toBeVisible();
  await expect(bottomCollapseButton).toHaveAttribute('aria-expanded', 'true');

  await page.setViewportSize({ width: 800, height: 700 });
  await expect(imageResizer).toBeHidden();
  await expect(rightResizer).toBeHidden();
  await expect(bottomResizer).toBeHidden();
  await expect(imageCollapseButton).toBeHidden();
  await expect(rightCollapseButton).toBeHidden();
  await expect(bottomCollapseButton).toBeHidden();
  await expect(viewer).toBeVisible();
  await expect(bottomPanel).toBeVisible();
  await expect(inspectorPanel).toBeVisible();
  await expect(imagePanel).toBeVisible();

  const mobileOrder = await page.evaluate(() => {
    const viewer = document.querySelector('#viewer-container');
    const bottom = document.querySelector('#bottom-panel');
    const panel = document.querySelector('#inspector-panel');
    const image = document.querySelector('#image-panel');
    if (
      !(viewer instanceof HTMLElement) ||
      !(bottom instanceof HTMLElement) ||
      !(panel instanceof HTMLElement) ||
      !(image instanceof HTMLElement)
    ) {
      throw new Error('Missing mobile layout elements.');
    }

    return {
      viewerTop: viewer.getBoundingClientRect().top,
      bottomTop: bottom.getBoundingClientRect().top,
      panelTop: panel.getBoundingClientRect().top,
      imageTop: image.getBoundingClientRect().top
    };
  });
  expect(mobileOrder.bottomTop).toBeGreaterThan(mobileOrder.viewerTop);
  expect(mobileOrder.panelTop).toBeGreaterThan(mobileOrder.bottomTop);
  expect(mobileOrder.imageTop).toBeGreaterThan(mobileOrder.panelTop);
});

test('keeps desktop panel heights stable after opening an image', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoViewerApp(page);

  const imageCollapseButton = page.locator('#image-panel-collapse-button');
  const rightCollapseButton = page.locator('#right-panel-collapse-button');

  await expect(imageCollapseButton).toBeVisible();
  await expect(rightCollapseButton).toBeVisible();

  const readHeights = async () => {
    return await page.evaluate(() => {
      const mainLayout = document.querySelector('#main-layout');
      const imagePanel = document.querySelector('#image-panel');
      const rightStack = document.querySelector('#right-stack');
      const imageCollapseButton = document.querySelector('#image-panel-collapse-button');
      const rightCollapseButton = document.querySelector('#right-panel-collapse-button');

      if (
        !(mainLayout instanceof HTMLElement) ||
        !(imagePanel instanceof HTMLElement) ||
        !(rightStack instanceof HTMLElement) ||
        !(imageCollapseButton instanceof HTMLButtonElement) ||
        !(rightCollapseButton instanceof HTMLButtonElement)
      ) {
        throw new Error('Missing panel height elements.');
      }

      return {
        mainLayoutHeight: mainLayout.getBoundingClientRect().height,
        imageShellHeight: imagePanel.getBoundingClientRect().height,
        rightShellHeight: rightStack.getBoundingClientRect().height,
        imageButtonHeight: imageCollapseButton.getBoundingClientRect().height,
        rightButtonHeight: rightCollapseButton.getBoundingClientRect().height
      };
    });
  };

  const initial = await readHeights();
  expect(Math.abs(initial.imageButtonHeight - initial.imageShellHeight)).toBeLessThan(3);
  expect(Math.abs(initial.rightButtonHeight - initial.rightShellHeight)).toBeLessThan(3);

  await openGalleryCbox(page);
  await page.waitForTimeout(250);

  const afterOpen = await readHeights();
  expect(afterOpen.mainLayoutHeight).toBeCloseTo(initial.mainLayoutHeight, 0);
  expect(afterOpen.imageShellHeight).toBeCloseTo(initial.imageShellHeight, 0);
  expect(afterOpen.rightShellHeight).toBeCloseTo(initial.rightShellHeight, 0);
  expect(Math.abs(afterOpen.imageButtonHeight - afterOpen.imageShellHeight)).toBeLessThan(3);
  expect(Math.abs(afterOpen.rightButtonHeight - afterOpen.rightShellHeight)).toBeLessThan(3);
});
