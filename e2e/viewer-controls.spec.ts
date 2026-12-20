import { expect, test } from './helpers/test';
import { gotoViewerApp } from './helpers/app';
import { buildSpectralExr } from './helpers/exr-fixtures';
import { getChannelStackToggle, getChannelThumbnailTile, selectColormapPalette, setExposureValue } from './helpers/viewer';

test('opens a sample from the empty viewer and restores the prompt after closing it', async ({ page }) => {
  await gotoViewerApp(page);
  const welcome = page.locator('#viewer-welcome');
  await expect(welcome).toBeVisible();
  await welcome.getByRole('button', { name: 'Try sample' }).click();
  await expect(page.locator('#opened-images-select option:checked')).toContainText('cbox_rgb.exr');
  await expect(welcome).toBeHidden();

  const exposure = page.locator('#exposure-value');
  await setExposureValue(exposure, '2.0');
  await expect(exposure).toHaveValue('2.0');
  await page.getByRole('button', { name: 'Reset display', exact: true }).click();
  await expect(exposure).toHaveValue('0.0');
  await selectColormapPalette(page, 'viridis');
  const minimum = page.locator('#colormap-vmin-input');
  await minimum.fill('-1');
  await minimum.press('Tab');
  await expect(page.locator('#colormap-range-mode')).toHaveText('Manual');
  await page.getByRole('button', { name: 'Reset range', exact: true }).click();
  await expect(page.locator('#colormap-range-mode')).toHaveText('Auto');
  await page.getByRole('button', { name: 'Close cbox_rgb.exr', exact: true }).click();
  await expect(welcome).toBeVisible();
});

test('keeps channel names readable and expands compact groups with the keyboard', async ({ page }) => {
  await gotoViewerApp(page);
  const chooseFile = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open EXR…' }).click();
  await (await chooseFile).setFiles({
    name: 'spectral.exr',
    mimeType: 'image/exr',
    buffer: buildSpectralExr()
  });

  const parent = getChannelThumbnailTile(page, 'spectralRgb:');
  const label = parent.locator('.channel-thumbnail-tile-label');
  await expect(label).toHaveText('Spectral RGB');
  await expect.poll(() => label.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);

  await page.locator('#bottom-panel-collapse-button').click();
  const expand = getChannelStackToggle(page, 'spectralRgb:');
  await expect(expand).toBeVisible();
  await parent.focus();
  await page.keyboard.press('Tab');
  await expect(expand).toBeFocused();
  await page.keyboard.press('Enter');
  const collapse = getChannelStackToggle(page, 'channel:400nm');
  await expect(collapse).toBeVisible();
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');
  await collapse.press('Space');
  await expect(parent).toBeVisible();
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
});
