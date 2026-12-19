import { afterEach, describe, expect, it, vi } from 'vitest';
import { COLORMAP_MANIFEST_PATH, fetchColormapAsset, preloadColormaps } from '../src/colormap-assets';

afterEach(() => vi.unstubAllGlobals());

describe('colormap startup requests', () => {
  it('starts both downloads together and consumes each response only once', async () => {
    const fetch = vi.fn(async (url: string) => new Response(url));
    vi.stubGlobal('fetch', fetch);
    const finish = preloadColormaps('test.npy');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(await (await fetchColormapAsset(COLORMAP_MANIFEST_PATH)).text()).toBe('/colormaps/manifest.json');
    expect(await (await fetchColormapAsset('colormaps/test.npy')).text()).toBe('/colormaps/test.npy');
    expect(fetch).toHaveBeenCalledTimes(2);
    await fetchColormapAsset(COLORMAP_MANIFEST_PATH);
    expect(fetch).toHaveBeenCalledTimes(3);
    finish();
  });

  it('retries a network failure and respects a changed default and a cancelled request', async () => {
    const fetch = vi.fn(async (url: string) => new Response(url)).mockRejectedValueOnce(new Error('offline'));
    vi.stubGlobal('fetch', fetch);
    const finish = preloadColormaps('old.npy');
    expect((await fetchColormapAsset(COLORMAP_MANIFEST_PATH)).ok).toBe(true);
    expect(await (await fetchColormapAsset('colormaps/new.npy')).text()).toBe('/colormaps/new.npy');
    const controller = new AbortController();
    controller.abort();
    await expect(fetchColormapAsset('colormaps/old.npy', controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetch).toHaveBeenCalledTimes(4);
    finish();
  });
});
