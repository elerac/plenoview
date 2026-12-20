import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from './helpers/test';
import { gotoViewerApp, openGalleryCbox } from './helpers/app';
import { buildScalarChannelExr, buildSizedRgbExr } from './helpers/exr-fixtures';
import { resolveViewerPoint, setExposureValue } from './helpers/viewer';

test('splits with Cmd+D and restores the previous layout from Single Pane', async ({ page }) => {
  await gotoViewerApp(page);
  await openGalleryCbox(page);

  const viewer = page.locator('#viewer-container');
  const exportScreenshot = page.locator('#export-screenshot-button');
  const appScreenshot = page.locator('#app-screenshot-button');
  const panX = page.getByRole('spinbutton', { name: 'Pan X' });

  await expect(exportScreenshot).toBeEnabled();

  await page.keyboard.press('Meta+D');
  await expectPaneCount(page, 2);
  await expect(exportScreenshot).toBeEnabled();
  await expect(appScreenshot).toBeEnabled();

  const rightPanePoint = await resolveViewerPoint(viewer, 0.75, 0.5);
  await page.mouse.move(rightPanePoint.x, rightPanePoint.y);
  await page.keyboard.press('Meta+Shift+D');
  await expectPaneCount(page, 3);

  const initialPanX = await readNumberInput(panX);
  await page.mouse.click(rightPanePoint.x, rightPanePoint.y);
  await page.keyboard.down('d');
  try {
    await expect.poll(async () => await readNumberInput(panX)).not.toBe(initialPanX);
  } finally {
    await page.keyboard.up('d');
  }

  await expectPaneCount(page, 3);

  await expect(page.locator('#window-menu-button')).toBeVisible();
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await expect(page.locator('#window-normal-menu-item')).toBeVisible();
  await expect(page.locator('#window-full-screen-preview-menu-item')).toBeVisible();
  await page.getByRole('menuitem', { name: 'Single Pane' }).click();

  await expectPaneCount(page, 1);
  await expect(exportScreenshot).toBeEnabled();
  await page.locator('[data-action=restore]').click();
  await expectPaneCount(page, 3);
});

test('honors explicit split directions and returns to the normal viewer after closing a pane', async ({ page }) => {
  await gotoViewerApp(page);
  await openGalleryCbox(page);
  const compare = page.locator('#viewer-compare-button');
  for (const [name, orientation] of [['Split Vertically', 'vertical'], ['Split Horizontally', 'horizontal']]) {
    await expect(compare).toBeVisible();
    await page.locator('#window-menu-button').click();
    await page.getByRole('menuitem', { name }).click();
    await expectPaneCount(page, 2);
    await expect(compare).toBeHidden();
    await expect(page.locator('.viewer-pane-divider')).toHaveAttribute('aria-orientation', orientation);
    const active = page.locator('.viewer-pane-frame.is-active');
    await active.locator('[data-action=activate]').hover();
    const close = active.locator('[data-action=close]');
    await expect(close).toBeVisible();
    const paneBox = (await active.boundingBox())!;
    const closeBox = (await close.boundingBox())!;
    expect(closeBox.x).toBeGreaterThan(paneBox.x + paneBox.width / 2);
    expect(closeBox.y).toBeLessThan(paneBox.y + paneBox.height / 2);
    await close.click();
    await expectPaneCount(page, 0);
    await expect(page.locator('#viewer-pane-toolbar')).toBeHidden();
    await expect(page.locator('#app-screenshot-button')).toBeEnabled();
  }
});

test('keeps different opened images assigned to split panes', async ({ page }) => {
  await gotoViewerApp(page);
  await openGalleryCbox(page);

  const viewer = page.locator('#viewer-container');
  const openedImages = page.locator('#opened-images-select');

  await page.keyboard.press('Meta+D');
  await expectPaneCount(page, 2);

  await page.setInputFiles('#file-input', {
    name: 'scalar_z.exr',
    mimeType: 'image/exr',
    buffer: buildScalarChannelExr()
  });
  await expect(openedImages.locator('option:checked')).toContainText('scalar_z.exr', { timeout: 30000 });

  const leftPanePoint = await resolveViewerPoint(viewer, 0.25, 0.5);
  await page.mouse.click(leftPanePoint.x, leftPanePoint.y);
  await expect(openedImages.locator('option:checked')).toContainText('cbox_rgb.exr');

  const rightPanePoint = await resolveViewerPoint(viewer, 0.75, 0.5);
  await page.mouse.click(rightPanePoint.x, rightPanePoint.y);
  await expect(openedImages.locator('option:checked')).toContainText('scalar_z.exr');
});

test('exports a comparison PNG with the visible exposure of each pane', async ({ page }) => {
  await gotoViewerApp(page);
  await page.setInputFiles('#file-input', {
    name: 'gradient.exr', mimeType: 'image/exr', buffer: buildSizedRgbExr(128, 128)
  });
  await expect(page.locator('#opened-images-select option:checked')).toContainText('gradient.exr');
  await page.keyboard.press('Meta+D');
  await expectPaneCount(page, 2);
  await setExposureValue(page.locator('#exposure-value'), '-3');
  await page.locator('#app-screenshot-button').click();
  await expect(page.locator('#export-dialog-title')).toHaveText('Export Comparison');
  await expect(page.locator('#export-pane-labels-checkbox')).toBeChecked();
  await expect(page.locator('#export-preview-canvas')).toBeVisible({ timeout: 15000 });
  const size = await page.locator('#gl-canvas').evaluate((node: HTMLCanvasElement) => [node.width, node.height]);
  const pendingDownload = page.waitForEvent('download');
  await page.locator('#export-dialog-submit-button').click();
  const download = await pendingDownload;
  expect(download.suggestedFilename()).toBe('comparison.png');
  const bytes = await readFile(await download.path());
  const captured = await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + base64;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    const blue = (ratio: number) => ctx.getImageData(canvas.width * ratio, canvas.height / 2, 1, 1).data[2];
    return { size: [canvas.width, canvas.height], left: blue(0.25), right: blue(0.75) };
  }, bytes.toString('base64'));
  expect(captured.size).toEqual(size);
  // Both panes use blue = 0.5 in linear space, with 0 EV and -3 EV respectively.
  expect(captured.left).toBeGreaterThan(150);
  expect(captured.right).toBeGreaterThan(40);
  expect(captured.right).toBeLessThan(120);
  await expectPaneCount(page, 2);
});

async function expectPaneCount(page: Page, count: number): Promise<void> {
  await expect.poll(async () => {
    return page.locator('.viewer-pane-frame').count();
  }).toBe(count);
}

async function readNumberInput(locator: ReturnType<Page['getByRole']>): Promise<number> {
  return Number(await locator.inputValue());
}
