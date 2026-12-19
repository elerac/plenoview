export const COLORMAP_MANIFEST_PATH = 'colormaps/manifest.json';

const startup = new Map<string, Promise<Response | null>>();

function fetchAsset(file: string, signal?: AbortSignal): Promise<Response> {
  return fetch(`${import.meta.env.BASE_URL}${file}`, { signal });
}

// Start both requests alongside the UI chunks. A link preload can download
// these twice on WebKit. The runtime manifest still decides which LUT to use.
export function preloadColormaps(firstPalette: string): () => void {
  const controller = new AbortController();
  for (const file of [COLORMAP_MANIFEST_PATH, `colormaps/${firstPalette}`]) {
    startup.set(file, fetchAsset(file, controller.signal).catch(() => null));
  }
  return () => {
    controller.abort();
    startup.clear();
  };
}

export async function fetchColormapAsset(file: string, signal?: AbortSignal): Promise<Response> {
  const pending = startup.get(file);
  if (pending) {
    startup.delete(file);
    const response = await pending;
    if (signal?.aborted) throw signal.reason;
    if (response) return response;
  }
  return fetchAsset(file, signal);
}
