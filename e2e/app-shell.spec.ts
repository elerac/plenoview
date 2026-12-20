import { expect, test, type Download, type Locator, type Page } from './helpers/test';
import { unzipSync } from 'fflate';
import { Buffer } from 'node:buffer';
import { gotoViewerApp, openGalleryCbox, waitForE2ERenderIdle } from './helpers/app';
import {
  buildPortraitRgbExr,
  buildRgbAuxExr,
  buildRgbStokesExr,
  buildScalarChannelExr,
  expectedColormapLabels
} from './helpers/exr-fixtures';
import {
  clickChannelStackToggle,
  expectColormapAutoRange,
  expectColormapDisplayMode,
  expectColormapZeroCentered,
  expectRgbDisplayMode,
  getChannelThumbnailTile,
  getSelectedChannelThumbnailTile,
  readProbeCoords,
  resetColormapAutoRange,
  resolveViewerPoint,
  selectColormapPalette,
  selectPaletteNone,
  setExposureValue
} from './helpers/viewer';

async function expectVisibleShellGap(page: Page, upper: Locator, lower: Locator): Promise<void> {
  const [expectedGap, upperBox, lowerBox] = await Promise.all([
    page.locator('#app').evaluate((element) => {
      const style = getComputedStyle(element);
      return Number.parseFloat(style.rowGap || style.gap) || 0;
    }),
    upper.boundingBox(),
    lower.boundingBox()
  ]);

  if (!upperBox || !lowerBox) {
    throw new Error('Expected shell layout targets to be visible.');
  }

  const actualGap = lowerBox.y - (upperBox.y + upperBox.height);
  expect(Math.abs(actualGap - expectedGap)).toBeLessThanOrEqual(1);
}

async function expectMainPanelTopsAligned(viewer: Locator, imagePanel: Locator, rightStack: Locator): Promise<void> {
  const [viewerBox, imagePanelBox, rightStackBox] = await Promise.all([
    viewer.boundingBox(),
    imagePanel.boundingBox(),
    rightStack.boundingBox()
  ]);

  if (!viewerBox || !imagePanelBox || !rightStackBox) {
    throw new Error('Expected main layout panels to be visible.');
  }

  expect(Math.abs(imagePanelBox.y - viewerBox.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(rightStackBox.y - viewerBox.y)).toBeLessThanOrEqual(1);
}

async function readDownloadBytes(download: Download): Promise<Buffer> {
  const stream = await download.createReadStream();
  expect(stream).not.toBeNull();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function expectPngSignature(bytes: Uint8Array): void {
  expect(Buffer.from(bytes.subarray(0, 8))).toEqual(
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  );
}

function getBoxCenter(box: { x: number; y: number; width: number; height: number }): { x: number; y: number } {
  return {
    x: box.x + box.width * 0.5,
    y: box.y + box.height * 0.5
  };
}

async function readChromeVisualState(locator: Locator): Promise<{
  opacity: number;
  pointerEvents: string;
  filter: string;
  backdropFilter: string;
  overlayBackgroundColor: string;
}> {
  return locator.evaluate((element) => {
    const style = getComputedStyle(element);
    const webkitStyle = style as CSSStyleDeclaration & { webkitBackdropFilter?: string };
    const overlayStyle = getComputedStyle(element, '::after');
    return {
      opacity: Number.parseFloat(style.opacity),
      pointerEvents: style.pointerEvents,
      filter: style.filter,
      backdropFilter: style.backdropFilter || webkitStyle.webkitBackdropFilter || '',
      overlayBackgroundColor: overlayStyle.backgroundColor
    };
  });
}

async function readAutoFitButtonVisualState(page: Page): Promise<{
  backgroundColor: string;
  boxShadow: string;
  outlineStyle: string;
  outlineWidth: string;
}> {
  return page.locator('#app-auto-fit-image-button').evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      backgroundColor: style.backgroundColor,
      boxShadow: style.boxShadow,
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth
    };
  });
}

async function expectInactiveScreenshotChrome(locator: Locator): Promise<void> {
  await expect.poll(async () => (await readChromeVisualState(locator)).opacity).toBeCloseTo(1, 2);
  await expect.poll(async () => (await readChromeVisualState(locator)).pointerEvents).toBe('none');
  await expect.poll(async () => (await readChromeVisualState(locator)).filter).toBe('none');
  await expect.poll(async () => parseCssColorAlpha((await readChromeVisualState(locator)).overlayBackgroundColor))
    .toBeGreaterThan(0);
}

async function expectInactiveScreenshotResizer(locator: Locator): Promise<void> {
  await expect.poll(async () => (await readChromeVisualState(locator)).opacity).toBeCloseTo(0.46, 2);
  await expect.poll(async () => (await readChromeVisualState(locator)).pointerEvents).toBe('none');
  await expect.poll(async () => (await readChromeVisualState(locator)).filter).toBe('none');
}

async function expectActiveScreenshotTarget(locator: Locator): Promise<void> {
  await expect.poll(async () => (await readChromeVisualState(locator)).opacity).toBeCloseTo(1, 2);
  await expect.poll(async () => (await readChromeVisualState(locator)).pointerEvents).toBe('auto');
  await expect.poll(async () => (await readChromeVisualState(locator)).filter).toBe('none');
}

function parseCssColorAlpha(color: string): number {
  if (color === 'transparent') {
    return 0;
  }

  const match = color.match(/^rgba?\((.+)\)$/);
  if (!match) {
    return 0;
  }

  const alpha = match[1]?.split(',').at(3)?.trim();
  return alpha === undefined ? 1 : Number.parseFloat(alpha);
}

async function expectViewerCheckerBackground(viewer: Locator): Promise<void> {
  const background = await viewer.evaluate((element) => {
    if (!(element instanceof HTMLElement)) {
      throw new Error('Expected the viewer container to be an HTML element.');
    }

    const style = getComputedStyle(element);
    const checkerStyle = getComputedStyle(element, '::after');
    const rect = element.getBoundingClientRect();
    const hasLayoutBox = element.offsetWidth > 0 && element.offsetHeight > 0;
    const scaleX = hasLayoutBox ? rect.width / element.offsetWidth : 1;
    const scaleY = hasLayoutBox ? rect.height / element.offsetHeight : 1;
    return {
      color: style.backgroundColor,
      image: checkerStyle.backgroundImage,
      opacity: checkerStyle.opacity,
      size: checkerStyle.backgroundSize,
      position: checkerStyle.backgroundPosition,
      offsetX: style.getPropertyValue('--viewer-checker-offset-x').trim(),
      offsetY: style.getPropertyValue('--viewer-checker-offset-y').trim(),
      contentLeft: hasLayoutBox ? rect.left + element.clientLeft * scaleX : rect.left,
      contentTop: hasLayoutBox ? rect.top + element.clientTop * scaleY : rect.top
    };
  });

  expect(background.color).toBe('rgb(11, 15, 21)');
  expect(background.image).toContain('conic-gradient');
  expect(background.image).toContain('rgb(31, 31, 31)');
  expect(background.opacity).toBe('1');
  expect(background.size).toBe('32px 32px');
  expect(background.position).toBeTruthy();
  expect(Number.parseFloat(background.offsetX)).toBeCloseTo(-background.contentLeft, 2);
  expect(Number.parseFloat(background.offsetY)).toBeCloseTo(-background.contentTop, 2);
}

test('boots an empty app shell with menu actions gated until an image opens @smoke', async ({ page }) => {
  await gotoViewerApp(page);

  const viewer = page.locator('#viewer-container');
  const openedImages = page.locator('#opened-images-select');
  const appMenuTitle = page.locator('.app-menu-title');
  const fileMenuButton = page.getByRole('button', { name: 'File', exact: true });
  const fileMenu = page.locator('#file-menu');
  const galleryMenuButton = page.getByRole('button', { name: 'Gallery', exact: true });
  const galleryMenu = page.locator('#gallery-menu');
  const settingsDialogButton = page.locator('#settings-dialog-button');
  const settingsDialog = page.locator('#settings-dialog');
  const galleryCboxItem = page.getByRole('menuitem', { name: 'cbox_rgb.exr', exact: true });
  const galleryBeachballItem = page.locator('#gallery-beachball-menu-button');
  const galleryBeachballMenu = page.locator('#gallery-beachball-menu');
  const galleryMultipartItem = page.getByRole('menuitem', { name: 'multipart.0001.exr', exact: true });
  const galleryMiddleburyItem = page.locator('#gallery-middlebury-menu-button');
  const galleryMiddleburyMenu = page.locator('#gallery-middlebury-menu');
  const galleryMiddleburyChess1Item = page.getByRole('menuitem', {
    name: 'middlebury_chess1_rgb_p.exr',
    exact: true
  });
  const galleryPolyHavenItem = page.locator('#gallery-polyhaven-menu-button');
  const galleryPolyHavenMenu = page.locator('#gallery-polyhaven-menu');
  const galleryArtistWorkshopItem = page.locator('#gallery-polyhaven-artist-workshop-1k-button');
  const galleryBrownPhotostudioItem = page.getByRole('menuitem', { name: 'brown_photostudio_02_1k.exr', exact: true });
  const gallerySymmetricalGardenItem = page.locator('#gallery-polyhaven-symmetrical-garden-02-1k-button');
  const galleryKaistItem = page.locator('#gallery-kaist-menu-button');
  const galleryKaistMenu = page.locator('#gallery-kaist-menu');
  const galleryKaistScene01Item = page.locator('#gallery-kaist-scene01-reflectance-button');
  const galleryKaistScene27Item = page.locator('#gallery-kaist-scene27-reflectance-button');
  const galleryKaistScene30Item = page.locator('#gallery-kaist-scene30-reflectance-button');
  const galleryPolanalyserItem = page.locator('#gallery-polanalyser-menu-button');
  const galleryPolanalyserMenu = page.locator('#gallery-polanalyser-menu');
  const galleryPolanalyserAvocadoItem = page.locator('#gallery-polanalyser-avocado-button');
  const galleryPolanalyserOwlSpheresItem = page.locator('#gallery-polanalyser-owl-spheres-button');
  const galleryPolanalyserSpoonsItem = page.locator('#gallery-polanalyser-spoons-button');
  const openMenuItem = page.locator('#open-file-button');
  const exportMenuItem = page.locator('#export-image-button');
  const reloadAllMenuItem = page.locator('#reload-all-opened-images-button');
  const closeAllMenuItem = page.locator('#close-all-opened-images-button');
  const autoFitButton = page.locator('#app-auto-fit-image-button');
  const autoExposureButton = page.locator('#app-auto-exposure-button');
  const invalidValueWarningButton = page.locator('#app-invalid-value-warning-button');
  const themeInput = page.locator('#theme-select');
  const imageLoadWorkersInput = page.locator('#image-load-workers-input');
  const budgetModeInput = page.locator('#display-cache-budget-mode-input');
  const budgetFixedRow = page.locator('#display-cache-budget-fixed-row');
  const budgetInput = page.locator('#display-cache-budget-input');
  const budgetBreakdownValue = page.locator('#display-cache-budget-breakdown-value');
  const viewerStatePanel = page.locator('#viewer-state-panel');
  const viewerStateImageFields = page.locator('#viewer-state-image-fields');
  const viewerStatePanoramaFields = page.locator('#viewer-state-panorama-fields');
  const viewerStateInputs = page.locator(
    '#viewer-state-zoom-input, #viewer-state-pan-x-input, #viewer-state-pan-y-input, #viewer-state-yaw-input, #viewer-state-pitch-input, #viewer-state-hfov-input'
  );

  await expect(page.getByRole('heading', { name: 'Inspector' })).toHaveCount(0);
  await expect(appMenuTitle).toHaveText('Plenoview');
  await expect(fileMenuButton).toBeVisible();
  await expect(fileMenu).toBeHidden();
  await expect(galleryMenuButton).toBeVisible();
  await expect(galleryMenu).toBeHidden();
  await expect(page.locator('.app-menu-nav').getByRole('button', { name: 'Settings', exact: true })).toHaveCount(0);
  await expect(settingsDialogButton).toBeVisible();
  await expect(settingsDialogButton).toHaveAttribute('aria-label', 'Settings');
  await expect(settingsDialogButton).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(settingsDialogButton).toHaveAttribute('aria-expanded', 'false');
  await expect(settingsDialog).toBeHidden();
  await expect(page.locator('.image-panel-actions')).toHaveCount(0);
  await expect(page.locator('.image-panel-titlebar')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Image', exact: true })).toHaveCount(0);
  await expect(viewerStatePanel).toBeVisible();
  await expect(viewerStatePanel.getByRole('heading', { name: 'View', exact: true })).toBeVisible();
  await expect(page.locator('#viewer-state-empty-state')).toContainText('Open an image to edit view state.');
  await expect(viewerStateImageFields).toBeHidden();
  await expect(viewerStatePanoramaFields).toBeHidden();
  await expect(viewerStateInputs).toHaveCount(6);
  for (const viewerStateInput of await viewerStateInputs.all()) {
    await expect(viewerStateInput).toBeDisabled();
  }
  await expect(page.locator('#zoom-readout')).toHaveCount(0);
  await expect(page.locator('#pan-readout')).toHaveCount(0);
  await expect(openedImages.locator('option')).toHaveCount(0);
  await expect(page.locator('#opened-files-list')).toContainText('No open files');
  await expect(page.locator('#viewer-idle-message')).toHaveCount(0);
  await expect(autoFitButton).toBeVisible();
  await expect(autoFitButton).toHaveAttribute('aria-label', 'Auto fit selected images');
  await expect(autoFitButton).toHaveAttribute('aria-pressed', 'false');
  await expect(autoExposureButton).toBeVisible();
  await expect(autoExposureButton).toHaveAttribute('aria-label', 'Auto exposure');
  await expect(autoExposureButton).toHaveAttribute('aria-pressed', 'false');
  await expect(invalidValueWarningButton).toBeVisible();
  await expect(invalidValueWarningButton).toHaveAttribute('aria-label', 'Warn invalid values');
  await expect(invalidValueWarningButton).toHaveAttribute('aria-pressed', 'false');
  await expectViewerCheckerBackground(viewer);

  await autoFitButton.click();
  await expect(autoFitButton).toHaveAttribute('aria-pressed', 'true');
  await autoFitButton.click();
  await expect(autoFitButton).toHaveAttribute('aria-pressed', 'false');
  await invalidValueWarningButton.click();
  await expect(invalidValueWarningButton).toHaveAttribute('aria-pressed', 'true');
  await invalidValueWarningButton.click();
  await expect(invalidValueWarningButton).toHaveAttribute('aria-pressed', 'false');

  await fileMenuButton.click();
  await expect(fileMenu).toBeVisible();
  await expect(openMenuItem).toBeEnabled();
  await expect(exportMenuItem).toBeDisabled();
  await expect(reloadAllMenuItem).toBeDisabled();
  await expect(closeAllMenuItem).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(fileMenu).toBeHidden();
  await expect(fileMenuButton).toHaveAttribute('aria-expanded', 'false');

  await galleryMenuButton.click();
  await expect(galleryMenu).toBeVisible();
  await expect(galleryCboxItem).toBeVisible();
  await expect(galleryCboxItem).toBeEnabled();
  await expect(galleryBeachballItem).toBeVisible();
  await expect(galleryBeachballItem).toBeEnabled();
  await expect(galleryBeachballMenu).toBeHidden();
  await galleryBeachballItem.click();
  await expect(galleryBeachballMenu).toBeVisible();
  await expect(galleryMultipartItem).toBeVisible();
  await expect(galleryMultipartItem).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(galleryBeachballMenu).toBeHidden();
  await expect(galleryMiddleburyItem).toBeVisible();
  await expect(galleryMiddleburyItem).toBeEnabled();
  await expect(galleryMiddleburyMenu).toBeHidden();
  await galleryMiddleburyItem.click();
  await expect(galleryMiddleburyMenu).toBeVisible();
  await expect(galleryMiddleburyChess1Item).toBeVisible();
  await expect(galleryMiddleburyChess1Item).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(galleryMiddleburyMenu).toBeHidden();
  await expect(galleryPolyHavenItem).toBeVisible();
  await expect(galleryPolyHavenItem).toBeEnabled();
  await expect(galleryPolyHavenMenu).toBeHidden();
  await galleryPolyHavenItem.click();
  await expect(galleryPolyHavenMenu).toBeVisible();
  await expect(galleryArtistWorkshopItem).toBeVisible();
  await expect(galleryArtistWorkshopItem).toBeEnabled();
  await expect(galleryBrownPhotostudioItem).toBeVisible();
  await expect(galleryBrownPhotostudioItem).toBeEnabled();
  await expect(gallerySymmetricalGardenItem).toBeVisible();
  await expect(gallerySymmetricalGardenItem).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(galleryPolyHavenMenu).toBeHidden();
  await expect(galleryKaistItem).toBeVisible();
  await expect(galleryKaistItem).toBeEnabled();
  await expect(galleryKaistMenu).toBeHidden();
  await galleryKaistItem.click();
  await expect(galleryKaistMenu).toBeVisible();
  await expect(galleryKaistScene01Item).toBeVisible();
  await expect(galleryKaistScene01Item).toBeEnabled();
  await expect(galleryKaistScene27Item).toBeVisible();
  await expect(galleryKaistScene27Item).toBeEnabled();
  await expect(galleryKaistScene30Item).toBeVisible();
  await expect(galleryKaistScene30Item).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(galleryKaistMenu).toBeHidden();
  await expect(galleryPolanalyserItem).toBeVisible();
  await expect(galleryPolanalyserItem).toBeEnabled();
  await expect(galleryPolanalyserMenu).toBeHidden();
  await galleryPolanalyserItem.click();
  await expect(galleryPolanalyserMenu).toBeVisible();
  await expect(galleryPolanalyserAvocadoItem).toBeVisible();
  await expect(galleryPolanalyserAvocadoItem).toBeEnabled();
  await expect(galleryPolanalyserOwlSpheresItem).toBeVisible();
  await expect(galleryPolanalyserOwlSpheresItem).toBeEnabled();
  await expect(galleryPolanalyserSpoonsItem).toBeVisible();
  await expect(galleryPolanalyserSpoonsItem).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(galleryPolanalyserMenu).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(galleryMenu).toBeHidden();

  await settingsDialogButton.click();
  await expect(settingsDialog).toBeVisible();
  await expect(settingsDialogButton).toHaveAttribute('aria-expanded', 'true');
  await expect(themeInput).toBeVisible();
  await expect(themeInput).toHaveValue('default');
  await expect(themeInput.locator('option')).toHaveText(['Default', 'Spectrum lattice']);
  await expect(page.locator('#spectrum-lattice-motion-select')).toHaveCount(0);
  await expect(page.getByText('Spectrum lattice motion', { exact: true })).toHaveCount(0);
  const defaultImageLoadWorkers = String(await page.evaluate(() => {
    return Math.max(1, Math.floor(navigator.hardwareConcurrency || 2));
  }));
  await expect(imageLoadWorkersInput).toBeVisible();
  await expect(imageLoadWorkersInput).toHaveValue(defaultImageLoadWorkers);
  await expect(imageLoadWorkersInput).toHaveAttribute('min', '1');
  await expect(imageLoadWorkersInput).toHaveAttribute('step', '1');
  expect(Number(await imageLoadWorkersInput.getAttribute('max'))).toBeGreaterThanOrEqual(1);
  await expect(budgetModeInput).toBeVisible();
  await expect(budgetModeInput).toHaveValue('automatic');
  await expect(budgetModeInput.locator('option')).toHaveText(['Automatic', 'Fixed']);
  await expect(budgetFixedRow).toBeHidden();
  await expect(budgetInput).toBeHidden();
  await expect(budgetInput).toBeDisabled();
  await expect(budgetBreakdownValue).toContainText(/^Automatic \(\d+ MB\)$/);
  await budgetModeInput.selectOption('fixed');
  await expect(budgetInput).toBeVisible();
  await expect(budgetInput).toHaveValue('256');
  await expect(budgetInput.locator('option')).toHaveText(['64', '128', '256', '512', '1024']);
  await page.keyboard.press('Escape');
  await expect(settingsDialog).toBeHidden();
  await expect(settingsDialogButton).toHaveAttribute('aria-expanded', 'false');
  await expect(settingsDialogButton).toBeFocused();

  await fileMenuButton.click();
  await expect(fileMenu).toBeVisible();
  await galleryMenuButton.hover();
  await expect(fileMenu).toBeHidden();
  await expect(galleryMenu).toBeVisible();
  await settingsDialogButton.hover();
  await expect(galleryMenu).toBeHidden();
  await expect(settingsDialog).toBeHidden();
});

test('keeps Gallery directory submenu open across the trigger boundary', async ({ page }) => {
  await gotoViewerApp(page);

  const galleryMenuButton = page.getByRole('button', { name: 'Gallery', exact: true });
  const galleryMenu = page.locator('#gallery-menu');
  const galleryPolyHavenItem = page.locator('#gallery-polyhaven-menu-button');
  const galleryPolyHavenMenu = page.locator('#gallery-polyhaven-menu');
  const galleryArtistWorkshopItem = page.locator('#gallery-polyhaven-artist-workshop-1k-button');

  await galleryMenuButton.click();
  await expect(galleryMenu).toBeVisible();
  await galleryPolyHavenItem.hover();
  await expect(galleryPolyHavenMenu).toBeVisible();
  await expect(galleryArtistWorkshopItem).toBeVisible();

  const [triggerBox, submenuBox, itemBox] = await Promise.all([
    galleryPolyHavenItem.boundingBox(),
    galleryPolyHavenMenu.boundingBox(),
    galleryArtistWorkshopItem.boundingBox()
  ]);
  if (!triggerBox || !submenuBox || !itemBox) {
    throw new Error('Expected Gallery submenu targets to be visible.');
  }

  const triggerRight = triggerBox.x + triggerBox.width;
  const triggerCenter = getBoxCenter(triggerBox);
  const itemCenter = getBoxCenter(itemBox);
  const boundaryY = Math.min(
    Math.max(triggerCenter.y, submenuBox.y + 2),
    submenuBox.y + submenuBox.height - 2
  );

  expect(submenuBox.x).toBeLessThanOrEqual(triggerRight);
  await page.mouse.move(triggerCenter.x, triggerCenter.y);
  await page.mouse.move(triggerRight - 0.5, boundaryY);
  await page.mouse.move(triggerRight + 1, boundaryY);

  await expect(galleryPolyHavenMenu).toBeVisible();
  await expect(galleryArtistWorkshopItem).toBeVisible();

  await page.mouse.move(itemCenter.x, itemCenter.y, { steps: 8 });
  await expect(galleryPolyHavenMenu).toBeVisible();
  await expect(galleryArtistWorkshopItem).toBeVisible();
});

test('does not expose unchecked view menu checkmarks in the accessibility tree', async ({ page }) => {
  await gotoViewerApp(page);

  const viewMenuButton = page.getByRole('button', { name: 'View', exact: true });
  const viewMenu = page.locator('#view-menu');

  await viewMenuButton.click();

  await expect(viewMenu).toMatchAriaSnapshot(`
- menu "View":
  - menuitemradio "✓ Image viewer" [checked] [disabled]
  - menuitem "Panorama viewer ›" [disabled]
  - menuitemradio "3D viewer" [disabled]
  - separator
  - menuitemcheckbox "Rulers"
`);
});

test('distinguishes auto-fit pressed state from hover feedback', async ({ page }) => {
  await gotoViewerApp(page);

  const autoFitButton = page.locator('#app-auto-fit-image-button');

  await page.mouse.move(1, 1);
  await expect(autoFitButton).toHaveAttribute('aria-pressed', 'false');
  const initialState = await readAutoFitButtonVisualState(page);
  expect(initialState.boxShadow).toBe('none');

  await autoFitButton.click();
  await expect(autoFitButton).toHaveAttribute('aria-pressed', 'true');
  const pressedState = await readAutoFitButtonVisualState(page);
  expect(pressedState.boxShadow).not.toBe('none');
  expect(pressedState.boxShadow.match(/\binset\b/g)).toHaveLength(1);
  expect(pressedState.boxShadow).not.toContain('-2px');

  await autoFitButton.click();
  await expect(autoFitButton).toHaveAttribute('aria-pressed', 'false');
  const hoveredOffState = await readAutoFitButtonVisualState(page);
  expect(hoveredOffState.boxShadow).toBe('none');
  expect(hoveredOffState.backgroundColor).not.toBe(pressedState.backgroundColor);
});

test('keeps pointer-toggled auto-fit button unfocused while panning with wasd keys', async ({ page }) => {
  await gotoViewerApp(page);
  await openGalleryCbox(page);

  const autoFitButton = page.locator('#app-auto-fit-image-button');
  const viewer = page.locator('#viewer-container');
  const probeCoords = page.locator('#probe-coords');

  await autoFitButton.click();
  await expect(autoFitButton).toHaveAttribute('aria-pressed', 'true');
  await viewer.hover();
  await expect.poll(async () => await readProbeCoords(probeCoords)).not.toBeNull();
  const initialCoords = await readProbeCoords(probeCoords);
  if (!initialCoords) {
    throw new Error('Expected probe coordinates after hovering the viewer.');
  }

  await page.keyboard.press('d');
  await expect.poll(async () => {
    const coords = await readProbeCoords(probeCoords);
    return coords
      ? coords.x !== initialCoords.x || coords.y !== initialCoords.y
      : false;
  }).toBe(true);

  await expect(autoFitButton).not.toBeFocused();
  const keyboardPanState = await readAutoFitButtonVisualState(page);
  expect(keyboardPanState.outlineStyle).toBe('none');
  expect(Number.parseFloat(keyboardPanState.outlineWidth)).toBe(0);
});

test('opens the gallery demo image and keeps core display controls stable @smoke', async ({ page }) => {
  await gotoViewerApp(page);

  const openedImages = page.locator('#opened-images-select');
  const channelTiles = page.locator('#channel-thumbnail-strip .channel-thumbnail-tile');
  const selectedChannelTile = getSelectedChannelThumbnailTile(page);
  const probeCoords = page.locator('#probe-coords');
  const probeColorValues = page.locator('#probe-color-values');
  const metadataTable = page.locator('#metadata-table');
  const appMenuBar = page.locator('#app-menu-bar');
  const mainLayout = page.locator('#main-layout');
  const imagePanel = page.locator('#image-panel');
  const rightStack = page.locator('#right-stack');
  const viewer = page.locator('#viewer-container');
  const displayHeading = page.locator('#display-control-heading');
  const displayToggle = page.locator('#display-control-toggle');
  const displayContent = page.locator('#display-control-content');
  const exposureValue = page.locator('#exposure-value');
  const colormapSelect = page.locator('#colormap-select');
  const colormapRangeSlider = page.locator('#colormap-range-slider');
  const colormapVminInput = page.locator('#colormap-vmin-input');
  const colormapVmaxInput = page.locator('#colormap-vmax-input');
  const colormapVminSlider = page.locator('#colormap-vmin-slider');
  const colormapVmaxSlider = page.locator('#colormap-vmax-slider');
  const openedFileRow = page.locator('#opened-files-list .opened-file-row').filter({ hasText: 'cbox_rgb.exr' });
  const reloadOpenedFileButton = page.getByRole('button', { name: 'Reload cbox_rgb.exr', exact: true });
  const closeOpenedFileButton = page.getByRole('button', { name: 'Close cbox_rgb.exr', exact: true });
  const fileMenuButton = page.getByRole('button', { name: 'File', exact: true });
  const fileMenu = page.locator('#file-menu');
  const openMenuItem = page.locator('#open-file-button');
  const exportMenuItem = page.locator('#export-image-button');
  const reloadAllMenuItem = page.locator('#reload-all-opened-images-button');
  const closeAllMenuItem = page.locator('#close-all-opened-images-button');

  await openGalleryCbox(page);

  await expect(openedImages.locator('option')).toHaveCount(1, { timeout: 30000 });
  await expect(openedImages.locator('option:checked')).toContainText('cbox_rgb.exr');
  await expect(openedFileRow).toHaveCount(1);
  await expect(openedFileRow.locator('.opened-file-thumbnail')).toHaveAttribute('src', /^data:image\/png;base64,/);
  await expect(reloadOpenedFileButton).toBeVisible();
  await expect(closeOpenedFileButton).toBeVisible();
  await expect(openedFileRow.locator('.opened-file-label')).not.toHaveAttribute('title');
  const openedFileTooltip = page.locator('#opened-file-info-tooltip');
  await openedFileRow.locator('.opened-file-label').hover();
  await expect(openedFileTooltip).toHaveCount(0);
  await openedFileRow.locator('.opened-file-thumbnail').hover();
  await expect(openedFileTooltip).toBeVisible();
  await expect(openedFileTooltip).toContainText('cbox_rgb.exr');
  await expect(openedFileTooltip).toContainText('0.0 MB');
  await expect(openedFileTooltip).not.toContainText('compression');
  await page.mouse.move(0, 0);
  await expect(metadataTable).toContainText('compression');
  await expect(metadataTable).toContainText('PIZ');
  await expect(metadataTable).toContainText('dataWindow');
  await expect(metadataTable).toContainText('channels');
  await expect(metadataTable).toContainText('3 (R, G, B)');

  await viewer.hover();
  await expect.poll(async () => await readProbeCoords(probeCoords)).not.toBeNull();
  await expect(probeColorValues.locator('.probe-color-channel')).toHaveText(['R:', 'G:', 'B:']);
  await expect(page.locator('#probe-values')).toHaveCount(0);

  const lockedProbePoint = await resolveViewerPoint(viewer, 0.5, 0.5);
  await page.mouse.click(lockedProbePoint.x, lockedProbePoint.y);
  await expect(page.locator('#probe-mode')).toHaveText('Locked');

  await expect(selectedChannelTile).toHaveText('RGB');
  await expect(channelTiles.filter({ hasText: /^R$/ })).toHaveCount(0);
  await clickChannelStackToggle(page, 'group:');
  await expect(selectedChannelTile).toHaveText('R');
  await expect(channelTiles.filter({ hasText: /^R$/ })).toHaveCount(1);
  await expect(channelTiles.filter({ hasText: /^G$/ })).toHaveCount(1);
  await expect(channelTiles.filter({ hasText: /^B$/ })).toHaveCount(1);
  await getChannelThumbnailTile(page, 'channel:R').click();
  await expect(probeColorValues.locator('.probe-color-channel')).toHaveText(['Mono:']);
  await clickChannelStackToggle(page, 'channel:R');
  await expect(selectedChannelTile).toHaveText('RGB');

  await expect(page.locator('#display-toolbar')).toHaveCount(0);
  await expect(page.locator('#window-toolbar-menu-item')).toHaveCount(0);
  await expectVisibleShellGap(page, appMenuBar, mainLayout);
  await expectMainPanelTopsAligned(viewer, imagePanel, rightStack);

  await expect(displayHeading).toBeVisible();
  await expect(displayToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(displayContent).toBeVisible();
  await displayToggle.click();
  await expect(displayToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(displayContent).toBeHidden();
  await displayToggle.click();
  await expect(displayToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(displayContent).toBeVisible();
  await expectRgbDisplayMode(page);
  await setExposureValue(exposureValue, '1.3');
  await expect(exposureValue).toHaveValue('1.3');
  await setExposureValue(exposureValue, '-0.7');
  await expect(exposureValue).toHaveValue('-0.7');

  await selectColormapPalette(page, expectedColormapLabels[0]);
  await expectColormapDisplayMode(page, expectedColormapLabels[0]);
  await expect(probeColorValues.locator('.probe-color-channel')).toHaveText(['Mono:']);
  await expectColormapAutoRange(page, true);
  await expectColormapZeroCentered(page, false);
  const rdBuId = String(expectedColormapLabels.indexOf('RdBu'));
  expect(rdBuId).not.toBe('-1');
  await expect(colormapSelect.locator('option')).toHaveText(['None', ...expectedColormapLabels]);
  await expect(colormapSelect).toHaveValue('0');
  await selectColormapPalette(page, 'RdBu');
  await expect(colormapSelect).toHaveValue(rdBuId);
  await expect(colormapRangeSlider).toBeVisible();
  await expect(colormapVminInput).toBeEnabled();
  await expect(colormapVmaxInput).toBeEnabled();
  await expect(colormapVmaxSlider).toBeEnabled();
  await expectColormapZeroCentered(page, true);
  await expect(colormapRangeSlider).toHaveClass(/zero-centered/);

  const autoMin = Number(await colormapVminInput.inputValue());
  const autoMax = Number(await colormapVmaxInput.inputValue());
  expect(autoMax).toBeGreaterThan(autoMin);
  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        const track = document.querySelector('#colormap-range-slider');
        const slider = document.querySelector('#colormap-vmax-slider');
        if (!track || !slider) {
          return 0;
        }

        const trackWidth = track.getBoundingClientRect().width;
        return slider.getBoundingClientRect().width - trackWidth / 2;
      });
    })
    .toBeCloseTo(0, 1);

  const zeroCenteredAutoMax = Math.max(Math.abs(autoMin), Math.abs(autoMax));
  expect(Number(await colormapVminSlider.getAttribute('max'))).toBeLessThan(0);
  expect(Number(await colormapVmaxSlider.getAttribute('min'))).toBeGreaterThan(0);
  await expect.poll(async () => Number(await colormapVminInput.inputValue())).toBeCloseTo(-zeroCenteredAutoMax, 5);
  await expect.poll(async () => Number(await colormapVmaxInput.inputValue())).toBeCloseTo(zeroCenteredAutoMax, 5);

  const manualMax = 1e-16;
  await colormapVmaxInput.fill(String(manualMax));
  await colormapVmaxInput.dispatchEvent('change');
  await colormapVmaxInput.blur();
  await expectColormapAutoRange(page, false);
  await expectColormapZeroCentered(page, true);
  await expect.poll(async () => Number(await colormapVminInput.inputValue())).toBeCloseTo(-manualMax, 12);
  await expect.poll(async () => Number(await colormapVmaxInput.inputValue())).toBeCloseTo(manualMax, 12);

  await reloadOpenedFileButton.click();
  await waitForE2ERenderIdle(page);
  await expect(openedImages.locator('option:checked')).toContainText('cbox_rgb.exr');
  await expectColormapAutoRange(page, false);
  await expectColormapZeroCentered(page, true);
  await expect
    .poll(async () => Number(await colormapVminInput.inputValue()), { timeout: 30000 })
    .toBeCloseTo(-manualMax, 12);
  await expect
    .poll(async () => Number(await colormapVmaxInput.inputValue()), { timeout: 30000 })
    .toBeCloseTo(manualMax, 12);

  await resetColormapAutoRange(page);
  await expectColormapAutoRange(page, true);
  await expect.poll(async () => Number(await colormapVminInput.inputValue())).toBeCloseTo(-zeroCenteredAutoMax, 5);
  await expect.poll(async () => Number(await colormapVmaxInput.inputValue())).toBeCloseTo(zeroCenteredAutoMax, 5);

  await selectPaletteNone(page);
  await expectRgbDisplayMode(page);

  await closeOpenedFileButton.click();
  await expect(openedImages.locator('option')).toHaveCount(0, { timeout: 30000 });
  await expect.poll(async () => await probeCoords.evaluate((element) => element.textContent ?? '')).toBe('x -   y -');
  await fileMenuButton.click();
  await expect(fileMenu).toBeVisible();
  await expect(openMenuItem).toBeEnabled();
  await expect(exportMenuItem).toBeDisabled();
  await expect(reloadAllMenuItem).toBeDisabled();
  await expect(closeAllMenuItem).toBeDisabled();
});

test('exports the active image as a png download from the file menu @smoke', async ({ page }) => {
  await gotoViewerApp(page);
  await openGalleryCbox(page);

  const fileMenuButton = page.getByRole('button', { name: 'File', exact: true });
  const exportMenuItem = page.locator('#export-image-button');
  const exportDialog = page.locator('#export-dialog-form');
  const exportFilenameInput = page.locator('#export-filename-input');
  const exportSubmitButton = page.locator('#export-dialog-submit-button');

  await fileMenuButton.click();
  await exportMenuItem.click();

  await expect(exportDialog).toBeVisible();
  await expect(exportFilenameInput).toHaveValue('cbox_rgb.png');

  const downloadPromise = page.waitForEvent('download');
  await exportSubmitButton.click();
  const download = await downloadPromise;

  await expect(exportDialog).toBeHidden();
  expect(download.suggestedFilename()).toBe('cbox_rgb.png');

  expectPngSignature(await readDownloadBytes(download));
});

test('keeps export dialog actions visible and scrolls body on short viewports', async ({ page }) => {
  await page.setViewportSize({ width: 1159, height: 533 });
  await gotoViewerApp(page);
  await openGalleryCbox(page);

  const fileMenuButton = page.getByRole('button', { name: 'File', exact: true });
  const exportMenuItem = page.locator('#export-image-button');
  const exportDialog = page.locator('#export-dialog-form');
  const exportDialogBody = exportDialog.locator('.app-dialog-body');
  const exportPreviewCanvas = page.locator('#export-preview-canvas');

  await fileMenuButton.click();
  await exportMenuItem.click();

  await expect(exportDialog).toBeVisible();
  await expect(exportPreviewCanvas).toBeVisible({ timeout: 30000 });

  const initialLayout = await exportDialog.evaluate((dialog) => {
    const body = dialog.querySelector<HTMLElement>('.app-dialog-body');
    const actions = dialog.querySelector<HTMLElement>('.app-dialog-actions');
    const cancelButton = dialog.querySelector<HTMLElement>('#export-dialog-cancel-button');
    const submitButton = dialog.querySelector<HTMLElement>('#export-dialog-submit-button');
    if (!body || !actions || !cancelButton || !submitButton) {
      throw new Error('Expected export dialog layout elements.');
    }

    const dialogRect = dialog.getBoundingClientRect();
    const bodyRect = body.getBoundingClientRect();
    const actionsRect = actions.getBoundingClientRect();
    const cancelRect = cancelButton.getBoundingClientRect();
    const submitRect = submitButton.getBoundingClientRect();
    const bodyStyle = getComputedStyle(body);

    return {
      actionsBottom: actionsRect.bottom,
      actionsTop: actionsRect.top,
      bodyBottom: bodyRect.bottom,
      bodyClientHeight: body.clientHeight,
      bodyOverflowX: bodyStyle.overflowX,
      bodyOverflowY: bodyStyle.overflowY,
      bodyScrollHeight: body.scrollHeight,
      cancelBottom: cancelRect.bottom,
      cancelTop: cancelRect.top,
      dialogBottom: dialogRect.bottom,
      dialogTop: dialogRect.top,
      submitBottom: submitRect.bottom,
      submitTop: submitRect.top,
      viewportHeight: window.innerHeight
    };
  });

  expect(initialLayout.dialogTop).toBeGreaterThanOrEqual(16);
  expect(initialLayout.dialogBottom).toBeLessThanOrEqual(initialLayout.viewportHeight - 16);
  expect(initialLayout.bodyOverflowX).toBe('hidden');
  expect(initialLayout.bodyOverflowY).toBe('auto');
  expect(initialLayout.bodyScrollHeight).toBeGreaterThan(initialLayout.bodyClientHeight + 1);
  expect(initialLayout.actionsTop).toBeGreaterThanOrEqual(initialLayout.bodyBottom - 1);
  expect(initialLayout.cancelTop).toBeGreaterThanOrEqual(initialLayout.actionsTop - 1);
  expect(initialLayout.submitTop).toBeGreaterThanOrEqual(initialLayout.actionsTop - 1);
  expect(initialLayout.cancelBottom).toBeLessThanOrEqual(initialLayout.actionsBottom + 1);
  expect(initialLayout.submitBottom).toBeLessThanOrEqual(initialLayout.actionsBottom + 1);
  expect(initialLayout.actionsBottom).toBeLessThanOrEqual(initialLayout.viewportHeight - 16);

  await exportDialogBody.evaluate((body) => {
    body.scrollTop = body.scrollHeight;
  });

  const scrolledLayout = await exportDialog.evaluate((dialog) => {
    const body = dialog.querySelector<HTMLElement>('.app-dialog-body');
    const actions = dialog.querySelector<HTMLElement>('.app-dialog-actions');
    const previewStage = dialog.querySelector<HTMLElement>('#export-preview-stage');
    if (!body || !actions || !previewStage) {
      throw new Error('Expected export dialog scroll elements.');
    }

    const bodyRect = body.getBoundingClientRect();
    const actionsRect = actions.getBoundingClientRect();
    const previewRect = previewStage.getBoundingClientRect();

    return {
      actionsBottom: actionsRect.bottom,
      bodyBottom: bodyRect.bottom,
      bodyScrollTop: body.scrollTop,
      previewBottom: previewRect.bottom,
      previewTop: previewRect.top,
      viewportHeight: window.innerHeight
    };
  });

  expect(scrolledLayout.bodyScrollTop).toBeGreaterThan(0);
  expect(scrolledLayout.previewTop).toBeLessThan(scrolledLayout.bodyBottom);
  expect(scrolledLayout.previewBottom).toBeLessThanOrEqual(scrolledLayout.bodyBottom + 1);
  expect(scrolledLayout.actionsBottom).toBeLessThanOrEqual(scrolledLayout.viewportHeight - 16);
});

test('temporarily renames an open file from the Open Files list', async ({ page }) => {
  await gotoViewerApp(page);
  await openGalleryCbox(page);

  const openedImages = page.locator('#opened-images-select');
  const openedFileRow = page.locator('#opened-files-list .opened-file-row').first();
  const openedFileLabel = openedFileRow.locator('.opened-file-label');
  const fileMenuButton = page.getByRole('button', { name: 'File', exact: true });
  const exportMenuItem = page.locator('#export-image-button');
  const exportFilenameInput = page.locator('#export-filename-input');

  await expect(openedFileRow).toHaveCount(1);
  await expect(openedFileRow).toContainText('cbox_rgb.exr');
  await openedFileLabel.dblclick();

  const renameInput = openedFileRow.locator('.opened-file-rename-input');
  await expect(renameInput).toBeFocused();
  await renameInput.fill('Hero Plate.exr');
  await renameInput.press('Enter');

  const renamedRow = page.locator('#opened-files-list .opened-file-row').filter({ hasText: 'Hero Plate.exr' });
  await expect(renamedRow.locator('.opened-file-label')).toHaveText('Hero Plate.exr');
  await expect(openedImages.locator('option:checked')).toContainText('Hero Plate.exr');
  await expect(renamedRow.locator('.opened-file-label')).not.toHaveAttribute('title');

  await fileMenuButton.click();
  await exportMenuItem.click();
  await expect(exportFilenameInput).toHaveValue('Hero Plate.png');
});

test('exports an adjusted image-viewer screenshot region as a png download', async ({ page }) => {
  await gotoViewerApp(page);
  await openGalleryCbox(page);

  const fileMenuButton = page.getByRole('button', { name: 'File', exact: true });
  const exportScreenshotMenuItem = page.locator('#export-screenshot-button');
  const selectionOverlay = page.locator('#screenshot-selection-overlay');
  const selectionBox = page.locator('#screenshot-selection-box');
  const overlayExportButton = page.locator('#screenshot-selection-export-button');
  const exportDialog = page.locator('#export-dialog-form');
  const exportDialogBackdrop = page.locator('#export-dialog-backdrop');
  const exportFilenameInput = page.locator('#export-filename-input');
  const exportSizeField = page.locator('#export-size-field');
  const exportWidthInput = page.locator('#export-width-input');
  const exportHeightInput = page.locator('#export-height-input');
  const exportSubmitButton = page.locator('#export-dialog-submit-button');

  await fileMenuButton.click();
  await exportScreenshotMenuItem.click();

  await expect(selectionOverlay).toBeVisible();
  await expect(selectionBox).toBeVisible();

  const initialBox = await selectionBox.boundingBox();
  if (!initialBox) {
    throw new Error('Expected screenshot selection box to be visible.');
  }

  const dragSelectionWithKeys = async (
    keys: string[],
    from: { x: number; y: number },
    to: { x: number; y: number },
    button: 'left' | 'right' = 'left'
  ): Promise<void> => {
    for (const key of keys) {
      await page.keyboard.down(key);
    }
    try {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down({ button });
      await page.mouse.move(to.x, to.y, { steps: 4 });
      await page.mouse.up({ button });
    } finally {
      for (const key of [...keys].reverse()) {
        await page.keyboard.up(key);
      }
    }
  };

  const initialCenter = getBoxCenter(initialBox);
  await dragSelectionWithKeys(
    ['Control'],
    {
      x: initialBox.x + initialBox.width,
      y: initialBox.y + initialBox.height * 0.5
    },
    {
      x: initialBox.x + initialBox.width - 48,
      y: initialBox.y + initialBox.height * 0.5
    },
    'right'
  );

  const centerResizedBox = await selectionBox.boundingBox();
  if (!centerResizedBox) {
    throw new Error('Expected center-resized screenshot selection box to be visible.');
  }
  expect(getBoxCenter(centerResizedBox).x).toBeCloseTo(initialCenter.x, 0);
  expect(getBoxCenter(centerResizedBox).y).toBeCloseTo(initialCenter.y, 0);

  const centerResizedRatio = centerResizedBox.width / centerResizedBox.height;
  await dragSelectionWithKeys(
    ['Control', 'Shift'],
    {
      x: centerResizedBox.x + centerResizedBox.width,
      y: centerResizedBox.y + centerResizedBox.height
    },
    {
      x: centerResizedBox.x + centerResizedBox.width - 40,
      y: centerResizedBox.y + centerResizedBox.height - 20
    }
  );

  const resizedBox = await selectionBox.boundingBox();
  if (!resizedBox) {
    throw new Error('Expected resized screenshot selection box to be visible.');
  }
  expect(getBoxCenter(resizedBox).x).toBeCloseTo(initialCenter.x, 0);
  expect(getBoxCenter(resizedBox).y).toBeCloseTo(initialCenter.y, 0);
  expect(resizedBox.width / resizedBox.height).toBeCloseTo(centerResizedRatio, 1);
  expect(resizedBox.width).toBeLessThan(initialBox.width);
  expect(resizedBox.height).toBeLessThan(initialBox.height);

  await overlayExportButton.click();

  await expect(exportDialog).toBeVisible();
  await expect(exportFilenameInput).toHaveValue('cbox_rgb-screenshot.png');
  await expect(exportSizeField).toBeVisible();

  const initialWidth = Number(await exportWidthInput.inputValue());
  const initialHeight = Number(await exportHeightInput.inputValue());
  expect(initialWidth).toBeGreaterThan(0);
  expect(initialHeight).toBeGreaterThan(0);

  const [widthInputBox, dialogBox] = await Promise.all([
    exportWidthInput.boundingBox(),
    exportDialog.boundingBox()
  ]);
  if (!widthInputBox || !dialogBox) {
    throw new Error('Expected screenshot export dialog and width input to be visible.');
  }

  await page.mouse.move(
    widthInputBox.x + widthInputBox.width - 4,
    widthInputBox.y + widthInputBox.height / 2
  );
  await page.mouse.down();
  await page.mouse.move(dialogBox.x - 8, widthInputBox.y + widthInputBox.height / 2, { steps: 4 });
  await page.mouse.up();

  await expect(exportDialogBackdrop).toBeVisible();
  await expect(exportDialog).toBeVisible();

  const nextWidth = Math.max(80, Math.round(initialWidth * 0.6));
  await exportWidthInput.fill(String(nextWidth));
  const nextHeight = Number(await exportHeightInput.inputValue());
  expect(nextHeight).toBeGreaterThan(0);
  expect(nextHeight).not.toBe(initialHeight);
  expect(nextHeight / nextWidth).toBeCloseTo(initialHeight / initialWidth, 1);

  const downloadPromise = page.waitForEvent('download');
  await exportSubmitButton.click();
  const download = await downloadPromise;

  await expect(exportDialog).toBeHidden();
  await expect(selectionOverlay).toBeHidden();
  expect(download.suggestedFilename()).toBe('cbox_rgb-screenshot.png');

  expectPngSignature(await readDownloadBytes(download));
});

test('exports image-viewer screenshot reproduction metadata as a zip download', async ({ page }) => {
  await gotoViewerApp(page);
  await openGalleryCbox(page);

  const fileMenuButton = page.getByRole('button', { name: 'File', exact: true });
  const exportScreenshotMenuItem = page.locator('#export-screenshot-button');
  const selectionOverlay = page.locator('#screenshot-selection-overlay');
  const overlayExportButton = page.locator('#screenshot-selection-export-button');
  const exportDialog = page.locator('#export-dialog-form');
  const exportSubmitButton = page.locator('#export-dialog-submit-button');
  const reproductionMetadataCheckbox = page.locator('#export-reproduction-metadata-checkbox');

  await fileMenuButton.click();
  await exportScreenshotMenuItem.click();

  await expect(selectionOverlay).toBeVisible();
  await overlayExportButton.click();

  await expect(exportDialog).toBeVisible();
  await expect(reproductionMetadataCheckbox).toBeVisible();
  await expect(reproductionMetadataCheckbox).not.toBeChecked();
  const sourceLocation = page.locator('#export-source-location-checkbox');
  await expect(sourceLocation).toBeHidden();
  await reproductionMetadataCheckbox.check();
  await expect(sourceLocation).toBeVisible();
  await expect(sourceLocation).not.toBeChecked();
  await expect(page.locator('#export-dialog-subtitle')).toHaveText(/ZIP.*PNG.*JSON/);
  await expect(page.locator('#export-filename-input')).toHaveValue('cbox_rgb-screenshot.zip');

  const downloadPromise = page.waitForEvent('download');
  await exportSubmitButton.click();
  const download = await downloadPromise;

  await expect(exportDialog).toBeHidden();
  await expect(selectionOverlay).toBeHidden();
  expect(download.suggestedFilename()).toBe('cbox_rgb-screenshot.zip');

  const zipEntries = unzipSync(await readDownloadBytes(download));
  expect(Object.keys(zipEntries).sort()).toEqual([
    'cbox_rgb-screenshot.json',
    'cbox_rgb-screenshot.png'
  ]);
  expectPngSignature(zipEntries['cbox_rgb-screenshot.png']);

  const metadataBytes = zipEntries['cbox_rgb-screenshot.json'];
  expect(metadataBytes).toBeDefined();
  const metadata = JSON.parse(Buffer.from(metadataBytes).toString('utf8')) as {
    schemaVersion: number;
    export: { pngFilename: string; jsonFilename: string };
    screenshot: {
      crop: {
        coordinateSpace: string;
        imageRect?: { x: number; y: number; width: number; height: number };
      };
      outputWidth: number;
      outputHeight: number;
    };
    viewer: { viewerMode: string };
  };
  expect(metadata.schemaVersion).toBe(4);
  expect(metadata).toMatchObject({ sourceImage: { source: { detail: null } } });
  expect(metadata.export).toMatchObject({
    pngFilename: 'cbox_rgb-screenshot.png',
    jsonFilename: 'cbox_rgb-screenshot.json'
  });
  expect(metadata.screenshot.crop.coordinateSpace).toBe('image');
  expect(metadata.screenshot.crop.imageRect?.width).toBeGreaterThan(0);
  expect(metadata.screenshot.crop.imageRect?.height).toBeGreaterThan(0);
  expect(metadata.screenshot.outputWidth).toBeGreaterThan(0);
  expect(metadata.screenshot.outputHeight).toBeGreaterThan(0);
  expect(metadata.viewer.viewerMode).toBe('image');
});

test('exports multiple image-viewer screenshot regions as a zip download', async ({ page }) => {
  await gotoViewerApp(page);
  await openGalleryCbox(page);

  const fileMenuButton = page.getByRole('button', { name: 'File', exact: true });
  const exportScreenshotMenuItem = page.locator('#export-screenshot-button');
  const selectionOverlay = page.locator('#screenshot-selection-overlay');
  const selectionBox = page.locator('#screenshot-selection-box');
  const addRegionButton = page.locator('#screenshot-selection-add-button');
  const inactiveRegions = page.locator('.screenshot-selection-region-box');
  const overlayExportButton = page.locator('#screenshot-selection-export-button');
  const exportDialog = page.locator('#export-dialog-form');
  const exportSubmitButton = page.locator('#export-dialog-submit-button');
  const exportFilenameInput = page.locator('#export-filename-input');
  const exportWidthInput = page.locator('#export-width-input');
  const exportHeightInput = page.locator('#export-height-input');
  const regionPreviewCanvases = page.locator('.export-screenshot-region-preview-canvas');
  const regionSizeLabels = page.locator('.export-screenshot-region-preview-size');

  await fileMenuButton.click();
  await exportScreenshotMenuItem.click();

  await expect(selectionOverlay).toBeVisible();
  await addRegionButton.click();

  await expect(inactiveRegions).toHaveCount(1);
  await expect(selectionBox.locator('.screenshot-selection-region-badge')).toHaveText('2');

  await overlayExportButton.click();

  await expect(exportDialog).toBeVisible();
  await expect(page.locator('#export-dialog-title')).toHaveText('Export Screenshot Regions');
  await expect(page.locator('#export-filename-field-label')).toHaveText('Archive');
  await expect(exportFilenameInput).toHaveValue('cbox_rgb-screenshot.zip');
  await expect(page.locator('#export-size-field-label')).toHaveText('Scale');
  await expect(page.locator('#export-width-field-label')).toHaveText('Percent');
  await expect(exportWidthInput).toHaveValue('100');
  await expect(exportHeightInput).toBeHidden();
  await expect(page.locator('#export-preview-status')).toContainText('2 regions selected');
  await expect(regionPreviewCanvases).toHaveCount(2, { timeout: 30000 });
  await expect(regionSizeLabels).toHaveCount(2);
  await expect(regionSizeLabels.nth(0)).toHaveText(/\d+ x \d+ px/);
  await expect(regionSizeLabels.nth(1)).toHaveText(/\d+ x \d+ px/);

  const downloadPromise = page.waitForEvent('download');
  await exportSubmitButton.click();
  const download = await downloadPromise;

  await expect(exportDialog).toBeHidden();
  await expect(selectionOverlay).toBeHidden();
  expect(download.suggestedFilename()).toBe('cbox_rgb-screenshot.zip');

  const zipEntries = unzipSync(await readDownloadBytes(download));
  expect(Object.keys(zipEntries).sort()).toEqual([
    'cbox_rgb-screenshot.region-01.png',
    'cbox_rgb-screenshot.region-02.png'
  ]);
  expectPngSignature(zipEntries['cbox_rgb-screenshot.region-01.png']);
  expectPngSignature(zipEntries['cbox_rgb-screenshot.region-02.png']);
});

test('marks non-viewer chrome inactive while screenshot selection is active', async ({ page }) => {
  await gotoViewerApp(page);
  await openGalleryCbox(page);

  const appShell = page.locator('#app');
  const fileMenuButton = page.getByRole('button', { name: 'File', exact: true });
  const exportScreenshotMenuItem = page.locator('#export-screenshot-button');
  const appMenuBar = page.locator('#app-menu-bar');
  const rightStack = page.locator('#right-stack');
  const imagePanel = page.locator('#image-panel');
  const bottomPanel = page.locator('#bottom-panel');
  const imagePanelResizer = page.locator('#image-panel-resizer');
  const rightPanelResizer = page.locator('#right-panel-resizer');
  const bottomPanelResizer = page.locator('#bottom-panel-resizer');
  const selectionOverlay = page.locator('#screenshot-selection-overlay');
  const selectionControls = page.locator('#screenshot-selection-controls');
  const selectionCancelButton = page.locator('#screenshot-selection-cancel-button');

  await fileMenuButton.click();
  await exportScreenshotMenuItem.click();

  await expect(selectionOverlay).toBeVisible();
  await expect(appShell).toHaveClass(/is-screenshot-selecting/);

  for (const inactiveChrome of [
    appMenuBar,
    rightStack,
    imagePanel,
    bottomPanel
  ]) {
    await expectInactiveScreenshotChrome(inactiveChrome);
  }

  for (const inactiveResizer of [
    imagePanelResizer,
    rightPanelResizer,
    bottomPanelResizer
  ]) {
    await expectInactiveScreenshotResizer(inactiveResizer);
  }

  await expectActiveScreenshotTarget(selectionControls);
  await expectActiveScreenshotTarget(selectionCancelButton);

  await selectionCancelButton.click();

  await expect(selectionOverlay).toBeHidden();
  await expect(appShell).not.toHaveClass(/is-screenshot-selecting/);
  for (const restoredChrome of [
    appMenuBar,
    rightStack,
    imagePanel,
    bottomPanel,
    imagePanelResizer,
    rightPanelResizer,
    bottomPanelResizer
  ]) {
    await expectActiveScreenshotTarget(restoredChrome);
  }
});

test('preserves Spectrum lattice chrome blur while screenshot selection is active', async ({ page }) => {
  await gotoViewerApp(page);

  const settingsDialogButton = page.locator('#settings-dialog-button');
  const themeInput = page.locator('#theme-select');
  const appShell = page.locator('#app');
  const appMenuBar = page.locator('#app-menu-bar');
  const rightStack = page.locator('#right-stack');
  const imagePanel = page.locator('#image-panel');
  const bottomPanel = page.locator('#bottom-panel');
  const appScreenshotButton = page.locator('#app-screenshot-button');
  const selectionOverlay = page.locator('#screenshot-selection-overlay');

  await settingsDialogButton.click();
  await themeInput.selectOption('spectrum-lattice');
  await expect(themeInput).toHaveValue('spectrum-lattice');
  await page.keyboard.press('Escape');

  await openGalleryCbox(page);
  await appScreenshotButton.click();

  await expect(selectionOverlay).toBeVisible();
  await expect(appShell).toHaveClass(/is-screenshot-selecting/);

  for (const inactiveChrome of [
    appMenuBar,
    rightStack,
    imagePanel,
    bottomPanel
  ]) {
    await expectInactiveScreenshotChrome(inactiveChrome);
    await expect.poll(async () => (await readChromeVisualState(inactiveChrome)).backdropFilter).toContain('blur');
  }
});

test('exports a panorama-viewer screenshot region as a png download', async ({ page }) => {
  test.slow();
  await gotoViewerApp(page);
  await openGalleryCbox(page);

  const fileMenuButton = page.getByRole('button', { name: 'File', exact: true });
  const viewMenuButton = page.getByRole('button', { name: 'View', exact: true });
  const panoramaViewerMenuItem = page.locator('#panorama-viewer-menu-item');
  const panoramaMenuItem = page.locator('#panorama-image-menu-item');
  const exportScreenshotMenuItem = page.locator('#export-screenshot-button');
  const selectionOverlay = page.locator('#screenshot-selection-overlay');
  const overlayExportButton = page.locator('#screenshot-selection-export-button');
  const exportDialog = page.locator('#export-dialog-form');
  const exportSizeField = page.locator('#export-size-field');
  const exportSubmitButton = page.locator('#export-dialog-submit-button');

  await viewMenuButton.click();
  await panoramaViewerMenuItem.click();
  await panoramaMenuItem.click();
  await expect(panoramaMenuItem).toHaveAttribute('aria-checked', 'true');

  await fileMenuButton.click();
  await exportScreenshotMenuItem.click();

  await expect(selectionOverlay).toBeVisible();
  await overlayExportButton.click();

  await expect(exportDialog).toBeVisible();
  await expect(exportSizeField).toBeVisible();

  const downloadPromise = page.waitForEvent('download');
  await exportSubmitButton.click();
  const download = await downloadPromise;

  await expect(exportDialog).toBeHidden();
  await expect(selectionOverlay).toBeHidden();
  expect(download.suggestedFilename()).toBe('cbox_rgb-screenshot.png');

  expectPngSignature(await readDownloadBytes(download));
});

test('cancels screenshot mode when screenshot export dialog is canceled', async ({ page }) => {
  await gotoViewerApp(page);
  await openGalleryCbox(page);

  const fileMenuButton = page.getByRole('button', { name: 'File', exact: true });
  const exportScreenshotMenuItem = page.locator('#export-screenshot-button');
  const selectionOverlay = page.locator('#screenshot-selection-overlay');
  const overlayExportButton = page.locator('#screenshot-selection-export-button');
  const exportDialog = page.locator('#export-dialog-form');
  const exportCancelButton = page.locator('#export-dialog-cancel-button');

  await fileMenuButton.click();
  await exportScreenshotMenuItem.click();
  await expect(selectionOverlay).toBeVisible();

  await overlayExportButton.click();
  await expect(exportDialog).toBeVisible();

  await exportCancelButton.click();
  await expect(exportDialog).toBeHidden();
  await expect(selectionOverlay).toBeHidden();
});

test('exports selected file-channel cells as one batch zip download @smoke', async ({ page }) => {
  await gotoViewerApp(page);

  const openedImages = page.locator('#opened-images-select');
  await page.setInputFiles('#file-input', {
    name: 'rgb_aux.exr',
    mimeType: 'image/exr',
    buffer: buildRgbAuxExr()
  });
  await expect(openedImages.locator('option:checked')).toContainText('rgb_aux.exr', { timeout: 30000 });

  await page.setInputFiles('#file-input', {
    name: 'scalar_z.exr',
    mimeType: 'image/exr',
    buffer: buildScalarChannelExr()
  });
  await expect(openedImages.locator('option')).toHaveCount(2, { timeout: 30000 });
  await expect(openedImages.locator('option:checked')).toContainText('scalar_z.exr');

  const fileMenuButton = page.getByRole('button', { name: 'File', exact: true });
  const exportBatchMenuItem = page.locator('#export-image-batch-button');
  const exportBatchDialog = page.locator('#export-batch-dialog-form');
  const exportBatchSubmitButton = page.locator('#export-batch-dialog-submit-button');

  await fileMenuButton.click();
  await expect(exportBatchMenuItem).toBeEnabled();
  await exportBatchMenuItem.click();

  await expect(exportBatchDialog).toBeVisible();
  await expect(page.locator('#export-batch-archive-filename-input')).toHaveValue('openexr-export.zip');
  await expect(page.locator('.export-batch-file-toggle').filter({ hasText: 'rgb_aux.exr' })).toBeVisible();
  await page.locator('#export-batch-select-all-button').click();

  const downloadPromise = page.waitForEvent('download');
  await exportBatchSubmitButton.click();
  const download = await downloadPromise;

  await expect(exportBatchDialog).toBeHidden();
  expect(download.suggestedFilename()).toBe('openexr-export.zip');

  const zipEntries = unzipSync(await readDownloadBytes(download));
  expect(Object.keys(zipEntries).sort()).toEqual([
    'rgb_aux.RGBA.png',
    'rgb_aux.mask_A.png',
    'scalar_z.Z.png'
  ]);
  for (const entry of Object.values(zipEntries)) {
    expectPngSignature(entry);
  }
});

test('remembers selected batch export file rows after canceling the dialog', async ({ page }) => {
  await gotoViewerApp(page);

  const openedImages = page.locator('#opened-images-select');
  await page.setInputFiles('#file-input', {
    name: 'rgb_aux.exr',
    mimeType: 'image/exr',
    buffer: buildRgbAuxExr()
  });
  await expect(openedImages.locator('option:checked')).toContainText('rgb_aux.exr', { timeout: 30000 });

  await page.setInputFiles('#file-input', {
    name: 'scalar_z.exr',
    mimeType: 'image/exr',
    buffer: buildScalarChannelExr()
  });
  await expect(openedImages.locator('option')).toHaveCount(2, { timeout: 30000 });

  const fileMenuButton = page.getByRole('button', { name: 'File', exact: true });
  const exportBatchMenuItem = page.locator('#export-image-batch-button');
  const exportBatchDialog = page.locator('#export-batch-dialog-form');
  const cancelButton = page.locator('#export-batch-dialog-cancel-button');
  const checkedCells = page.locator('input[data-batch-toggle="cell"]:checked');
  const rgbAuxRowToggle = page.locator('.export-batch-file-toggle').filter({ hasText: 'rgb_aux.exr' }).locator('input');
  const scalarRowToggle = page.locator('.export-batch-file-toggle').filter({ hasText: 'scalar_z.exr' }).locator('input');

  await fileMenuButton.click();
  await expect(exportBatchMenuItem).toBeEnabled();
  await exportBatchMenuItem.click();
  await expect(exportBatchDialog).toBeVisible();

  await page.locator('#export-batch-deselect-all-button').click();
  await rgbAuxRowToggle.click();
  await expect(checkedCells).toHaveCount(2);
  await expect(rgbAuxRowToggle).toBeChecked();
  await expect(scalarRowToggle).not.toBeChecked();

  await cancelButton.click();
  await expect(exportBatchDialog).toBeHidden();

  await fileMenuButton.click();
  await exportBatchMenuItem.click();
  await expect(exportBatchDialog).toBeVisible();
  await expect(checkedCells).toHaveCount(2);
  await expect(rgbAuxRowToggle).toBeChecked();
  await expect(scalarRowToggle).not.toBeChecked();
});

test('remembers selected screenshot batch export file rows after canceling the dialog', async ({ page }) => {
  await gotoViewerApp(page);

  const openedImages = page.locator('#opened-images-select');
  await page.setInputFiles('#file-input', {
    name: 'rgb_aux.exr',
    mimeType: 'image/exr',
    buffer: buildRgbAuxExr()
  });
  await expect(openedImages.locator('option:checked')).toContainText('rgb_aux.exr', { timeout: 30000 });

  await page.setInputFiles('#file-input', {
    name: 'scalar_z.exr',
    mimeType: 'image/exr',
    buffer: buildScalarChannelExr()
  });
  await expect(openedImages.locator('option')).toHaveCount(2, { timeout: 30000 });

  const fileMenuButton = page.getByRole('button', { name: 'File', exact: true });
  const exportScreenshotMenuItem = page.locator('#export-screenshot-button');
  const selectionOverlay = page.locator('#screenshot-selection-overlay');
  const addRegionButton = page.locator('#screenshot-selection-add-button');
  const overlayBatchButton = page.locator('#screenshot-selection-export-batch-button');
  const exportBatchDialog = page.locator('#export-batch-dialog-form');
  const cancelButton = page.locator('#export-batch-dialog-cancel-button');
  const checkedCells = page.locator('input[data-batch-toggle="cell"]:checked');
  const rgbAuxRowToggle = page.locator('.export-batch-file-toggle').filter({ hasText: 'rgb_aux.exr' }).locator('input');
  const scalarRowToggle = page.locator('.export-batch-file-toggle').filter({ hasText: 'scalar_z.exr' }).locator('input');

  await fileMenuButton.click();
  await expect(exportScreenshotMenuItem).toBeEnabled();
  await exportScreenshotMenuItem.click();
  await expect(selectionOverlay).toBeVisible();
  await addRegionButton.click();
  await overlayBatchButton.click();
  await expect(exportBatchDialog).toBeVisible();
  await expect(page.locator('#export-batch-dialog-title')).toHaveText('Export Screenshot Regions Batch');

  await page.locator('#export-batch-deselect-all-button').click();
  await rgbAuxRowToggle.click();
  await expect(checkedCells).toHaveCount(4);
  await expect(rgbAuxRowToggle).toBeChecked();
  await expect(scalarRowToggle).not.toBeChecked();

  await cancelButton.click();
  await expect(exportBatchDialog).toBeHidden();
  await expect(selectionOverlay).toBeHidden();

  await fileMenuButton.click();
  await exportScreenshotMenuItem.click();
  await expect(selectionOverlay).toBeVisible();
  await overlayBatchButton.click();
  await expect(exportBatchDialog).toBeVisible();
  await expect(checkedCells).toHaveCount(4);
  await expect(rgbAuxRowToggle).toBeChecked();
  await expect(scalarRowToggle).not.toBeChecked();
});

test('keeps batch export actions separated from scrollable content at constrained height', async ({ page }) => {
  await page.setViewportSize({ width: 1159, height: 733 });
  await gotoViewerApp(page);

  const openedImages = page.locator('#opened-images-select');
  const batchFileNames = [
    'batch_rgb_1.exr',
    'batch_rgb_2.exr',
    'batch_rgb_3.exr',
    'batch_rgb_4.exr',
    'batch_rgb_5.exr'
  ];
  const batchFileBuffer = buildRgbStokesExr();

  for (const [index, name] of batchFileNames.entries()) {
    await page.setInputFiles('#file-input', {
      name,
      mimeType: 'image/exr',
      buffer: batchFileBuffer
    });
    await expect(openedImages.locator('option')).toHaveCount(index + 1, { timeout: 30000 });
  }

  const fileMenuButton = page.getByRole('button', { name: 'File', exact: true });
  const exportBatchMenuItem = page.locator('#export-image-batch-button');
  const exportBatchDialog = page.locator('#export-batch-dialog-form');

  await fileMenuButton.click();
  await expect(exportBatchMenuItem).toBeEnabled();
  await exportBatchMenuItem.click();
  await expect(exportBatchDialog).toBeVisible();
  await expect(page.locator('.export-batch-file-toggle').filter({ hasText: batchFileNames[0] })).toBeVisible();

  const layout = await exportBatchDialog.evaluate((dialog) => {
    const body = dialog.querySelector<HTMLElement>('.app-dialog-body');
    const actions = dialog.querySelector<HTMLElement>('.app-dialog-actions');
    const matrix = dialog.querySelector<HTMLElement>('#export-batch-matrix');
    const cancelButton = dialog.querySelector<HTMLElement>('#export-batch-dialog-cancel-button');
    const submitButton = dialog.querySelector<HTMLElement>('#export-batch-dialog-submit-button');
    if (!body || !actions || !matrix || !cancelButton || !submitButton) {
      throw new Error('Expected batch export dialog layout elements.');
    }

    const bodyRect = body.getBoundingClientRect();
    const actionsRect = actions.getBoundingClientRect();
    const cancelRect = cancelButton.getBoundingClientRect();
    const submitRect = submitButton.getBoundingClientRect();
    const bodyStyle = getComputedStyle(body);
    const matrixStyle = getComputedStyle(matrix);

    return {
      actionsBottom: actionsRect.bottom,
      actionsTop: actionsRect.top,
      bodyBottom: bodyRect.bottom,
      bodyClientHeight: body.clientHeight,
      bodyOverflowX: bodyStyle.overflowX,
      bodyOverflowY: bodyStyle.overflowY,
      bodyScrollHeight: body.scrollHeight,
      cancelBottom: cancelRect.bottom,
      cancelTop: cancelRect.top,
      matrixClientHeight: matrix.clientHeight,
      matrixClientWidth: matrix.clientWidth,
      matrixOverflowX: matrixStyle.overflowX,
      matrixOverflowY: matrixStyle.overflowY,
      matrixScrollHeight: matrix.scrollHeight,
      matrixScrollWidth: matrix.scrollWidth,
      submitBottom: submitRect.bottom,
      submitTop: submitRect.top,
      viewportHeight: window.innerHeight
    };
  });

  expect(layout.bodyOverflowX).toBe('hidden');
  expect(layout.bodyOverflowY).toBe('auto');
  expect(layout.bodyScrollHeight).toBeGreaterThan(layout.bodyClientHeight + 1);
  expect(layout.actionsTop).toBeGreaterThanOrEqual(layout.bodyBottom - 1);
  expect(layout.cancelTop).toBeGreaterThanOrEqual(layout.bodyBottom - 1);
  expect(layout.submitTop).toBeGreaterThanOrEqual(layout.bodyBottom - 1);
  expect(layout.cancelBottom).toBeLessThanOrEqual(layout.actionsBottom + 1);
  expect(layout.submitBottom).toBeLessThanOrEqual(layout.actionsBottom + 1);
  expect(layout.actionsBottom).toBeLessThanOrEqual(layout.viewportHeight - 16);
  expect(layout.matrixOverflowX).toBe('auto');
  expect(layout.matrixOverflowY).toBe('hidden');
  expect(layout.matrixScrollHeight).toBeLessThanOrEqual(layout.matrixClientHeight + 1);
  expect(layout.matrixScrollWidth).toBeGreaterThan(layout.matrixClientWidth + 1);
});

test('fits portrait batch export thumbnails inside their preview frames', async ({ page }) => {
  await gotoViewerApp(page);

  const openedImages = page.locator('#opened-images-select');
  await page.setInputFiles('#file-input', {
    name: 'portrait_rgb.exr',
    mimeType: 'image/exr',
    buffer: buildPortraitRgbExr()
  });
  await expect(openedImages.locator('option:checked')).toContainText('portrait_rgb.exr', { timeout: 30000 });

  const fileMenuButton = page.getByRole('button', { name: 'File', exact: true });
  const exportBatchMenuItem = page.locator('#export-image-batch-button');

  await fileMenuButton.click();
  await expect(exportBatchMenuItem).toBeEnabled();
  await exportBatchMenuItem.click();
  await expect(page.locator('#export-batch-dialog-form')).toBeVisible();

  const preview = page.locator('.export-batch-cell-preview').first();
  const image = preview.locator('.export-batch-cell-preview-image');
  await expect(image).toHaveAttribute('src', /^data:image\/png;base64,/);
  await expect(image).toBeVisible();

  const geometry = await preview.evaluate((previewElement) => {
    const imageElement = previewElement.querySelector<HTMLImageElement>('.export-batch-cell-preview-image');
    if (!imageElement) {
      throw new Error('Expected batch thumbnail preview image.');
    }

    const previewRect = previewElement.getBoundingClientRect();
    const imageRect = imageElement.getBoundingClientRect();
    const previewStyle = getComputedStyle(previewElement);
    const imageStyle = getComputedStyle(imageElement);
    return {
      preview: {
        left: previewRect.left,
        top: previewRect.top,
        right: previewRect.right,
        bottom: previewRect.bottom,
        width: previewRect.width,
        height: previewRect.height
      },
      image: {
        left: imageRect.left,
        top: imageRect.top,
        right: imageRect.right,
        bottom: imageRect.bottom,
        width: imageRect.width,
        height: imageRect.height
      },
      naturalWidth: imageElement.naturalWidth,
      naturalHeight: imageElement.naturalHeight,
      previewBackgroundImage: previewStyle.backgroundImage,
      imageObjectFit: imageStyle.objectFit
    };
  });

  expect(geometry.naturalHeight).toBeGreaterThan(geometry.naturalWidth);
  expect(geometry.imageObjectFit).toBe('contain');
  expect(geometry.previewBackgroundImage).toBe('none');
  expect(geometry.image.width).toBeLessThanOrEqual(geometry.preview.width + 1);
  expect(geometry.image.height).toBeLessThanOrEqual(geometry.preview.height + 1);
  expect(geometry.image.left).toBeGreaterThanOrEqual(geometry.preview.left - 1);
  expect(geometry.image.top).toBeGreaterThanOrEqual(geometry.preview.top - 1);
  expect(geometry.image.right).toBeLessThanOrEqual(geometry.preview.right + 1);
  expect(geometry.image.bottom).toBeLessThanOrEqual(geometry.preview.bottom + 1);
});
