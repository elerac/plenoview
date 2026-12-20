import { expect, test } from './helpers/test';
import { gotoViewerApp, openGalleryCbox, waitForE2EFrames } from './helpers/app';

test('shows a compact image summary and exposes precise statistics on demand', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await gotoViewerApp(page);
  await openGalleryCbox(page);
  await expect(page.locator('#status-size')).toHaveText('256 × 256');
  await expect(page.locator('#status-channel-count')).toHaveText('3 channels');
  await expect(page.locator('#status-selection')).toHaveText('RGB');
  await expect(page.locator('#opened-files-filter-input')).toBeHidden();
  const table = page.locator('#image-stats-table');
  await expect(table.locator('summary')).toContainText('65536 pixels');
  await expect(table.locator('.stats-header span')).toHaveText(['Channel', 'Min', 'Mean', 'Max']);
  await table.locator('summary').click();
  await expect(table.locator('dd').first()).toHaveText('65536');
  expect(await table.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.locator('#measure-roi').click();
  await expect(page.locator('#measure-hint')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#measure-hint')).toBeHidden();
  await page.locator('#gallery-menu-button').click();
  await page.getByRole('menuitem', { name: 'cbox_rgb.exr', exact: true }).click();
  const filter = page.locator('#opened-files-filter-input');
  await expect(filter).toBeVisible();
  await filter.fill('(2)');
  await page.locator('#opened-files-list').getByRole('button', { name: /Close/ }).click();
  await expect(filter).toBeHidden();
  await expect(page.locator('.opened-file-row')).toHaveCount(1);
});

test.describe('small screen measurement', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('switches tools and creates an ROI with a single touch drag @smoke', async ({ page }) => {
    await gotoViewerApp(page);
    await openGalleryCbox(page);
    const tools = page.getByRole('navigation', { name: 'Viewer panels' });
    await tools.getByText('Files').tap();
    await expect(page.locator('#opened-files-list')).toBeInViewport();
    await tools.getByText('Display').tap();
    await expect(page.locator('#exposure-slider')).toBeInViewport();
    await tools.getByText('Channels').tap();
    await expect(page.locator('#channel-thumbnail-strip')).toBeInViewport();
    await page.locator('#measure-roi').tap();
    const box = (await page.locator('#viewer-container').boundingBox())!;
    const session = await page.context().newCDPSession(page);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    try {
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      // Spread the 80px selection across input frames to avoid a synthetic fling.
      // Hold the endpoint before lifting so Chromium can accept the next tap.
      for (let step = 1; step <= 4; step++) {
        await session.send('Input.dispatchTouchEvent', {
          type: 'touchMove', touchPoints: [{ x: x + 12 * step, y: y + 16 * step }]
        });
      }
      await page.waitForTimeout(150);
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await session.detach();
    }
    await expect(page.locator('#roi-stats')).toBeInViewport();
    await expect(page.locator('#roi-size')).toHaveText(/\d+ × \d+ px/);
    await expect(page.locator('#measure-roi')).toHaveAttribute('aria-pressed', 'false');
    // Finishing a measurement opens and scrolls the inspector. Keep the touch
    // target clear of the panel edge and let Chromium present the new layout.
    const clearRoi = page.getByRole('button', { name: 'Clear ROI', exact: true });
    await clearRoi.evaluate(button => button.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await waitForE2EFrames(page);
    await expect(clearRoi).toBeInViewport({ ratio: 1 });
    await clearRoi.tap();
    await expect(page.locator('#roi-empty-state')).toBeVisible();
    await tools.getByText('Inspect').tap();
    await expect(page.locator('#inspector-panel')).toBeHidden();
    for (const viewport of [{ width: 320, height: 640 }, { width: 844, height: 390 }]) {
      await page.setViewportSize(viewport);
      await tools.getByText('Channels').tap();
      await expect(page.locator('#measure-roi')).toBeInViewport({ ratio: 1 });
      await expect(page.locator('#channel-thumbnail-strip')).toBeInViewport();
      await tools.getByText('Channels').tap();
    }
  });
});
