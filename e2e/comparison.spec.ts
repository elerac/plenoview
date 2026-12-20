import { expect, test } from './helpers/test';
import { gotoViewerApp, openGalleryCbox } from './helpers/app';
import { clickChannelStackToggle, dragBy, getChannelThumbnailTile, resolveViewerPoint, setExposureValue } from './helpers/viewer';

test('compares channels of one file, drops a component, and retains settings across layout changes', async ({ page }) => {
  await gotoViewerApp(page);
  await openGalleryCbox(page);
  await page.keyboard.press('Meta+D');
  const viewer = page.locator('#viewer-container');
  const a = page.locator('[data-pane-id=A]');
  const b = page.locator('[data-pane-id=B]');
  const ev = page.locator('#exposure-value');
  await expect(a.locator('.pane-channel')).toHaveText('RGB');
  await expect(page.locator('#display-pane-id')).toHaveText('· Pane B');
  const headers = page.locator('[data-action=headers]');
  await page.locator('[data-action=layouts]').click();
  await headers.click();
  await expect(a.locator('.viewer-pane-header')).toBeHidden();
  await headers.click();
  await expect(a.locator('.viewer-pane-header')).toBeVisible();
  await page.keyboard.press('Escape');
  await clickChannelStackToggle(page, 'group:');
  await expect(b.locator('.pane-channel')).toHaveText('R');
  await setExposureValue(ev, '-2');
  const box = (await viewer.boundingBox())!;
  await getChannelThumbnailTile(page, 'channel:G').dragTo(viewer, {
    targetPosition: { x: box.width * 0.25, y: box.height * 0.6 }
  });
  await expect(a.locator('.pane-channel')).toHaveText('G');
  await expect(ev).toHaveValue('0.0');
  await expect(b.locator('.pane-channel')).toHaveText('R');
  await b.locator('[data-action=activate]').click();
  await expect(ev).toHaveValue('-2.0');
  await b.locator('[data-action=activate]').dragTo(a.locator('[data-action=activate]'));
  await expect(b).toHaveAttribute('data-pane-path', '0');
  await page.locator('[data-preset="2x2"]').click();
  await expect(page.locator('.viewer-pane-frame')).toHaveCount(4);
  await expect(page.locator('[data-pane-id=D] .pane-channel')).toHaveText('R');
  await a.locator('[data-action=activate]').dblclick();
  await expect(page.locator('.viewer-pane-frame')).toHaveCount(1);
  await expect(ev).toHaveValue('0.0');
  await page.locator('[data-action=restore]').click();
  await expect(page.locator('.viewer-pane-frame')).toHaveCount(4);
  await a.locator('[data-action=activate]').hover();
  await a.locator('[data-action=close]').click();
  await expect(page.locator('.viewer-pane-frame')).toHaveCount(3);
  await expect(page.locator('#opened-images-select option')).toHaveCount(1);
  await page.locator('[data-action=single]').click();
  await expect(page.locator('.viewer-pane-frame')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.viewer-pane-frame')).toHaveCount(3);
});

test('moves a snapshot of the dragged pane with the pointer and identifies the swap destination', async ({ page }) => {
  await gotoViewerApp(page);
  await openGalleryCbox(page);
  await page.locator('#viewer-compare-button').click();
  await page.locator('[data-preset="2x2"]').click();
  const source = page.locator('[data-pane-id=D] [data-action=activate]');
  await source.click();
  await clickChannelStackToggle(page, 'group:');
  await expect(source).toContainText('R');
  const preview = page.locator('.pane-drag-preview');
  const viewer = page.locator('#viewer-container');
  const origin = await resolveViewerPoint(viewer, 0.78, 0.65);
  const destination = await resolveViewerPoint(viewer, 0.25, 0.25);
  await source.hover();
  await page.mouse.down();
  await expect(preview).toHaveCount(0);
  await page.mouse.move(origin.x, origin.y, { steps: 3 });
  await expect(preview.locator('strong')).toHaveText('D');
  await expect(preview.locator('span')).toHaveText('R');
  await expect(preview.locator('b')).toBeEmpty();
  const start = (await preview.boundingBox())!;
  await page.mouse.move(destination.x, destination.y, { steps: 6 });
  await expect(preview.locator('b')).toHaveText('⇄ A');
  const end = (await preview.boundingBox())!;
  expect(end.x).toBeLessThan(start.x - 50);
  expect(end.y).toBeLessThan(start.y - 50);
  // D shows the red component in grayscale. A blank buffer or an RGB crop from A is incorrect.
  const pixels = await preview.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
    const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    let brightest = 0;
    let colored = 0;
    for (let i = 0; i < data.length; i += 4) {
      brightest = Math.max(brightest, data[i]);
      if (Math.abs(data[i] - data[i + 1]) > 8) colored++;
    }
    return { brightest, colored };
  });
  expect(pixels.brightest).toBeGreaterThan(150);
  expect(pixels.colored).toBeLessThan(10);
  const nearTop = await resolveViewerPoint(viewer, 0.25, 0.06);
  await page.mouse.move(nearTop.x, nearTop.y);
  expect((await preview.boundingBox())!.y).toBeLessThan(end.y - 12);
  // Freeze the real animations in the drop task, before even a slow test runner
  // could miss them. The new layout must already be interactive underneath.
  await page.evaluate(() => {
    window.addEventListener('pointerup', () => {
      for (const tile of document.querySelectorAll('.pane-swap-tile')) {
        for (const animation of tile.getAnimations()) animation.pause();
      }
    }, { once: true });
  });
  await page.mouse.up();
  await expect(preview).toHaveCount(0);
  await expect(page.locator('[data-pane-id=D]')).toHaveAttribute('data-pane-path', '0.0');
  const tiles = page.locator('.pane-swap-tile');
  await expect(tiles).toHaveCount(2);
  const motion = await tiles.evaluateAll(nodes => nodes.map(node => {
    const animation = node.getAnimations()[0];
    const duration = Number(animation.effect!.getTiming().duration);
    const bounds = [0, 0.4, 1].map(fraction => {
      animation.currentTime = duration * fraction;
      return node.getBoundingClientRect().left;
    });
    const canvas = node.querySelector('canvas')!;
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    const lit = pixels.some((value, index) => index % 4 === 0 && value > 150);
    animation.currentTime = 0;
    animation.play();
    return { id: node.getAttribute('data-swap-id'), bounds, lit };
  }));
  expect(motion.map(tile => tile.id)).toEqual(['A', 'D']);
  expect(motion.every(tile => tile.lit)).toBe(true);
  const [a, d] = motion.map(tile => tile.bounds);
  expect(a[0]).toBeLessThan(a[1]);
  expect(a[1]).toBeLessThan(a[2]);
  expect(d[0]).toBeGreaterThan(d[1]);
  expect(d[1]).toBeGreaterThan(d[2]);
  await expect(tiles).toHaveCount(0);
});

test('accepts a fast return swap without an intermediate pointermove during the first animation', async ({ page }) => {
  await gotoViewerApp(page);
  await openGalleryCbox(page);
  await page.keyboard.press('Meta+D');
  const a = page.locator('[data-pane-id=A]');
  const b = page.locator('[data-pane-id=B]');
  const header = a.locator('[data-action=activate]');
  await page.evaluate(() => {
    window.addEventListener('pointerup', () => {
      for (const tile of document.querySelectorAll('.pane-swap-tile')) tile.getAnimations()[0].pause();
    }, { once: true });
  });
  await header.dragTo(b.locator('[data-action=activate]'));
  await expect(a).toHaveAttribute('data-pane-path', '1');
  const firstAnimation = page.locator('.pane-swap-transition');
  await expect(firstAnimation).toBeVisible();
  const start = (await header.boundingBox())!;
  const end = (await b.boundingBox())!;
  // Send a press and release at different positions with no mouse move in between.
  const input = await page.context().newCDPSession(page);
  try {
    await input.send('Input.dispatchMouseEvent', {
      type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, x: start.x + 10, y: start.y + 10
    });
    await expect(firstAnimation).toHaveCount(0);
    await input.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased', button: 'left', buttons: 0, clickCount: 1, x: end.x + end.width / 2, y: end.y + end.height / 2
    });
  } finally {
    await input.detach();
  }
  await expect(a).toHaveAttribute('data-pane-path', '0');
  await expect(b).toHaveAttribute('data-pane-path', '1');
  await expect(page.locator('#display-pane-id')).toHaveText('· Pane B');
});

test('swaps unequal panes immediately when reduced motion is requested', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await gotoViewerApp(page);
  await openGalleryCbox(page);
  await page.locator('#viewer-compare-button').click();
  await page.locator('[data-action=layouts]').click();
  await page.locator('[data-preset="1+2"]').click();
  const header = (id: string) => page.locator('[data-pane-id=' + id + '] [data-action=activate]');
  await page.evaluate(() => {
    window.addEventListener('pointerup', () => {
      document.body.dataset.swapAnimated = String(!!document.querySelector('.pane-swap-transition'));
    }, { once: true });
  });
  await header('A').dragTo(header('C'));
  await expect(page.locator('[data-pane-id=C]')).toHaveAttribute('data-pane-path', '0');
  await expect(page.locator('body')).toHaveAttribute('data-swap-animated', 'false');
});

test('swaps only the two panes selected from a header context menu', async ({ page }) => {
  await gotoViewerApp(page);
  await openGalleryCbox(page);
  await page.locator('#viewer-compare-button').click();
  await page.locator('[data-preset="2x2"]').click();
  const pane = (id: string) => page.locator('[data-pane-id=' + id + ']');
  await expect(page.locator('.viewer-pane-frame')).toHaveCount(4);
  await expect(page.locator('.viewer-pane-frame :is([data-action=swap], [data-action=maximize])')).toHaveCount(0);
  await pane('A').locator('[data-action=activate]').click({ button: 'right' });
  const menu = page.getByRole('menu').filter({ has: page.locator('[data-swap-with=D]') });
  await expect(menu.getByRole('menuitem')).toHaveCount(3);
  await expect(menu.locator('[data-swap-with=A]')).toHaveCount(0);
  await menu.locator('[data-swap-with=D]').click();
  await expect(menu).toBeHidden();
  await expect(pane('A')).toHaveAttribute('data-pane-path', '1.1');
  await expect(pane('B')).toHaveAttribute('data-pane-path', '0.1');
  await expect(pane('C')).toHaveAttribute('data-pane-path', '1.0');
  await expect(pane('D')).toHaveAttribute('data-pane-path', '0.0');
});

test('opens, dismisses and confirms a pane swap from the keyboard', async ({ page }) => {
  await gotoViewerApp(page);
  await openGalleryCbox(page);
  await page.keyboard.press('Meta+D');
  const a = page.locator('[data-pane-id=A]');
  const b = page.locator('[data-pane-id=B]');
  const header = a.locator('[data-action=activate]');
  const target = page.getByRole('menu').locator('[role=menuitem][data-swap-with=B]');
  await header.focus();
  await page.keyboard.press('Shift+F10');
  await expect(target).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(target).toBeHidden();
  await expect(header).toBeFocused();
  await expect(a).toHaveAttribute('data-pane-path', '0');
  await page.keyboard.press('Shift+F10');
  await expect(target).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(target).toBeHidden();
  await expect(a).toHaveAttribute('data-pane-path', '1');
  await expect(b).toHaveAttribute('data-pane-path', '0');
});

test('resizes panes, zooms under the pointer and can unlink navigation', async ({ page }) => {
  await gotoViewerApp(page);
  await openGalleryCbox(page);
  await page.keyboard.press('Meta+D');
  const divider = page.locator('.viewer-pane-divider');
  await dragBy(page, divider, 70, 0);
  await expect(divider).not.toHaveAttribute('aria-valuenow', '50');
  await divider.dblclick();
  await expect(divider).toHaveAttribute('aria-valuenow', '50');
  const zoom = page.locator('#viewer-state-zoom-input');
  const viewer = page.locator('#viewer-container');
  const left = await resolveViewerPoint(viewer, 0.25, 0.5);
  const initial = await zoom.inputValue();
  await page.mouse.move(left.x, left.y);
  await page.mouse.wheel(0, -180);
  await expect(page.locator('[data-pane-id=A]')).toHaveClass(/is-active/);
  await expect(zoom).not.toHaveValue(initial);
  const synced = await zoom.inputValue();
  await page.locator('[data-pane-id=B] [data-action=activate]').click();
  await expect(zoom).toHaveValue(synced);
  await page.locator('[data-action=sync-settings]').click();
  await page.locator('[data-sync=view]').click();
  await page.keyboard.press('Escape');
  await page.mouse.move(left.x, left.y);
  await page.mouse.wheel(0, 180);
  await expect(zoom).not.toHaveValue(synced);
  await page.locator('[data-pane-id=B] [data-action=activate]').click();
  await expect(zoom).toHaveValue(synced);
});

test('shares the measured region until unlinked and restores the view after a header double click', async ({ page }) => {
  await gotoViewerApp(page);
  await openGalleryCbox(page);
  await page.keyboard.press('Meta+D');
  const viewer = page.locator('#viewer-container');
  const first = page.locator('[data-pane-id=A] [data-action=activate]');
  const second = page.locator('[data-pane-id=B] [data-action=activate]');
  const bounds = page.locator('#roi-bounds');
  const point = await resolveViewerPoint(viewer, 0.7, 0.45);
  await page.locator('#measure-roi').click();
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + 64, point.y + 60, { steps: 4 });
  await page.mouse.up();
  await expect(bounds).toBeVisible();
  const measured = await bounds.innerText();
  await first.click();
  await expect(bounds).toHaveText(measured);
  await page.locator('[data-action=sync-settings]').click();
  await page.locator('[data-sync=roi]').click();
  await page.keyboard.press('Escape');
  await page.locator('#clear-roi-button').click();
  await expect(bounds).toBeHidden();
  await second.dblclick();
  await expect(page.locator('.viewer-pane-frame')).toHaveCount(1);
  await expect(bounds).toHaveText(measured);
  await second.dblclick();
  await expect(page.locator('.viewer-pane-frame')).toHaveCount(2);
  await first.dragTo(second);
  await expect(page.locator('[data-pane-id=A]')).toHaveAttribute('data-pane-path', '1');
  await page.locator('[data-action=layouts]').click();
  await page.locator('[data-preset=stacked]').click();
  await expect(page.locator('.viewer-pane-divider')).toHaveAttribute('aria-orientation', 'horizontal');
});

test('retains all four exposures and recalls a hidden pane from the layout preview', async ({ page }) => {
  await gotoViewerApp(page);
  await openGalleryCbox(page);
  await page.locator('#viewer-compare-button').click();
  const toolbar = page.locator('#viewer-pane-toolbar');
  const frames = page.locator('.viewer-pane-frame');
  const activate = (id: string) => page.locator('[data-pane-id=' + id + '] [data-action=activate]').click();
  const exposure = page.locator('#exposure-value');
  await expect(frames).toHaveCount(2);
  await toolbar.locator('[data-preset="2x2"]').click();
  for (const [index, id] of [...'ABCD'].entries()) {
    await activate(id);
    await setExposureValue(exposure, String(-index));
  }
  await toolbar.locator('[data-action=pair]').click();
  await expect(frames).toHaveCount(2);
  await expect(page.locator('[data-pane-id=D]')).toHaveClass(/is-active/);
  await toolbar.locator('[data-action=single]').click();
  await expect(frames).toHaveCount(1);
  await expect(toolbar.locator('[data-action=sync]')).toBeHidden();
  await toolbar.locator('[data-action=layouts]').click();
  await expect(toolbar.locator('[data-preset=stacked] .is-active')).toHaveText('D');
  await page.keyboard.press('Escape');
  await expect(frames).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(frames).toHaveCount(2);
  await toolbar.locator('[data-action=layouts]').click();
  await toolbar.locator('[data-show-pane=B]').click();
  await expect(exposure).toHaveValue('-1.0');
  await toolbar.locator('[data-preset="2x2"]').click();
  for (const [index, id] of [...'ABCD'].entries()) {
    await activate(id);
    await expect(exposure).toHaveValue((-index).toFixed(1));
  }
});

test('auto-orients the pair on resize, respects a manual layout and remembers partial sync', async ({ page }) => {
  await gotoViewerApp(page);
  await openGalleryCbox(page);
  await page.locator('#viewer-compare-button').click();
  const divider = page.locator('.viewer-pane-divider');
  await page.setViewportSize({ width: 390, height: 900 });
  await expect(divider).toHaveAttribute('aria-orientation', 'horizontal');
  const toolbar = page.locator('#viewer-pane-toolbar');
  await toolbar.locator('[data-action=sync-settings]').click();
  await toolbar.locator('[data-sync=cursor]').uncheck();
  await page.keyboard.press('Escape');
  const sync = toolbar.locator('[data-action=sync]');
  await sync.click();
  await expect(sync).toHaveAttribute('aria-pressed', 'false');
  await sync.click();
  await toolbar.locator('[data-action=sync-settings]').click();
  await expect(toolbar.locator('[data-sync=cursor]')).not.toBeChecked();
  await expect(toolbar.locator('[data-sync=view]')).toBeChecked();
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 320, height: 780 });
  await toolbar.locator('[data-action=layouts]').click();
  await expect(toolbar.locator('[data-preset="2"]')).toBeInViewport();
  expect(await toolbar.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await toolbar.locator('[data-preset="2"]').click();
  await expect(divider).toHaveAttribute('aria-orientation', 'vertical');
  await page.setViewportSize({ width: 390, height: 880 });
  await expect(divider).toHaveAttribute('aria-orientation', 'vertical');
});

test.describe('touch comparison', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('drags a touch preview vertically and drops without triggering the long-press menu', async ({ page }) => {
    await gotoViewerApp(page);
    await openGalleryCbox(page);
    await page.locator('#viewer-compare-button').tap();
    const a = page.locator('[data-pane-id=A]');
    const header = (await a.locator('[data-action=activate]').boundingBox())!;
    const viewer = page.locator('#viewer-container');
    const preview = page.locator('.pane-drag-preview');
    const session = await page.context().newCDPSession(page);
    const point = await resolveViewerPoint(viewer, 0.5, 0.8);
    try {
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchStart', touchPoints: [{ x: header.x + 14, y: header.y + 14 }]
      });
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] });
      await expect(preview.locator('canvas')).toBeInViewport();
      await expect(preview.locator('b')).toHaveText('⇄ B');
      const box = (await preview.boundingBox())!;
      expect(box.y + box.height).toBeLessThan(point.y);
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await session.detach();
    }
    await expect(preview).toHaveCount(0);
    await expect(page.locator('#viewer-pane-swap-menu')).toBeHidden();
    await expect(a).toHaveAttribute('data-pane-path', '1');
  });

  test('opens the swap menu by holding a header and lets the user tap the other pane', async ({ page }) => {
    await gotoViewerApp(page);
    await openGalleryCbox(page);
    await page.locator('#viewer-compare-button').tap();
    const a = page.locator('[data-pane-id=A]');
    const header = a.locator('[data-action=activate]');
    await expect(header).toBeInViewport();
    const box = (await header.boundingBox())!;
    const target = page.getByRole('menu').locator('[role=menuitem][data-swap-with=B]');
    const session = await page.context().newCDPSession(page);
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }]
    });
    try {
      await expect(target).toBeInViewport();
    } finally {
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await session.detach();
    }
    await target.tap();
    await expect(a).toHaveAttribute('data-pane-path', '1');
    await expect(page.locator('[data-pane-id=B]')).toHaveAttribute('data-pane-path', '0');
  });

  test('uses 1 pane, restores the grid and closes the selected pane without hover', async ({ page }) => {
    await gotoViewerApp(page);
    await openGalleryCbox(page);
    await page.locator('#viewer-compare-button').tap();
    await page.locator('[data-preset="2x2"]').tap();
    const d = page.locator('[data-pane-id=D]');
    await d.locator('[data-action=activate]').tap();
    await expect(d).toHaveClass(/is-active/);
    await page.locator('#viewer-pane-toolbar [data-action=single]').tap();
    await expect(page.locator('.viewer-pane-frame')).toHaveCount(1);
    await expect(d).toBeVisible();
    await page.locator('#app-screenshot-button').tap();
    await expect(page.locator('#screenshot-selection-overlay')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.viewer-pane-frame')).toHaveCount(1);
    await page.locator('[data-action=restore]').tap();
    await expect(page.locator('.viewer-pane-frame')).toHaveCount(4);
    await expect(d).toHaveClass(/is-active/);
    await d.locator('[data-action=close]').tap();
    await expect(page.locator('.viewer-pane-frame')).toHaveCount(3);
    await expect(d).toHaveCount(0);
  });
});
