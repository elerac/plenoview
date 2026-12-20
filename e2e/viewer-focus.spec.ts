import { expect, test } from './helpers/test';
import { gotoViewerApp, openGalleryCbox } from './helpers/app';

test('keeps screenshot controls reachable by keyboard and restores focus on exit', async ({ page }) => {
  await gotoViewerApp(page);
  await openGalleryCbox(page);
  const launch = page.locator('#app-screenshot-button');
  const selector = page.getByRole('dialog', { name: 'Screenshot selection' });
  const fit = selector.getByRole('button', { name: 'Fit', exact: true });
  const add = selector.getByRole('button', { name: 'Add' });
  const batch = selector.getByRole('button', { name: 'Export Batch...' });

  await launch.click();
  await expect(fit).toBeFocused();
  const region = selector.locator('#screenshot-selection-box');
  const original = await region.boundingBox();
  await page.keyboard.press('Shift+ArrowLeft');
  expect((await region.boundingBox())!.width).toBeLessThan(original!.width);
  await page.keyboard.press('ArrowRight');
  expect((await region.boundingBox())!.x).toBeGreaterThan(original!.x);
  await page.keyboard.press('Shift+Tab');
  await expect(add).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(region).toHaveText('2');
  await page.keyboard.press('PageUp');
  await expect(region).toHaveText('1');
  await page.keyboard.press('PageDown');
  await expect(region).toHaveText('2');
  await page.keyboard.press('Shift+Tab');
  await expect(batch).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(add).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(selector.getByRole('button', { name: 'Delete' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(fit).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(selector.getByRole('button', { name: 'Export...', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#export-filename-input')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('#export-dialog-submit-button')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(selector).toBeHidden();
  await expect(launch).toBeFocused();
});

test('keeps metadata modal and context menu input local to their controls', async ({ page }) => {
  await gotoViewerApp(page);
  await openGalleryCbox(page);
  await page.locator('#app-metadata-button').click();
  const close = page.locator('#metadata-dialog-close-button');
  for (const key of ['Tab', 'Shift+Tab', 'f', 'Meta+D']) {
    await page.keyboard.press(key);
    await expect(close).toBeFocused();
  }
  await expect(page.locator('#window-normal-menu-item')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('.viewer-pane-frame')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('#app-metadata-button')).toBeFocused();

  const viewer = page.locator('#viewer-container');
  await viewer.click({ button: 'right' });
  const menu = page.locator('#viewer-context-menu');
  const items = menu.getByRole('menuitem');
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('f');
  await expect(items.nth(1)).toBeFocused();
  await expect(page.locator('#window-normal-menu-item')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowUp');
  await expect(items.last()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(viewer).toBeFocused();
});

test('only removes desktop collapsed side panels from tab navigation', async ({ page }) => {
  await gotoViewerApp(page);
  const inspector = page.locator('#inspector-panel');
  const files = page.locator('#image-panel-content');
  await page.locator('#right-panel-collapse-button').click();
  await page.locator('#image-panel-collapse-button').click();
  await expect(inspector).toHaveJSProperty('inert', true);
  await expect(files).toHaveJSProperty('inert', true);
  await page.setViewportSize({ width: 800, height: 700 });
  await expect(inspector).toHaveJSProperty('inert', false);
  await expect(files).toHaveJSProperty('inert', false);
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(inspector).toHaveJSProperty('inert', true);
  await expect(files).toHaveJSProperty('inert', true);
});

test('offers a visible exit when fullscreen preview falls back to the window', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Element.prototype, 'requestFullscreen', { value: undefined });
  });
  await gotoViewerApp(page);
  await openGalleryCbox(page);
  await page.locator('#window-menu-button').click();
  await page.locator('#window-full-screen-preview-menu-item').click();
  const exit = page.getByRole('button', { name: 'Exit Preview' });
  await expect(exit).toBeVisible();
  await exit.click();
  await expect(exit).toBeHidden();
  await expect(page.locator('#window-menu-button')).toBeFocused();
});
