// Resolve assets relative to the importing module before sending URLs to a worker.
export function resolveExrRuntimeWasmUrl(
  assetUrl: string = getDefaultWasmAssetUrl(),
  baseUrl: string = import.meta.url
): string {
  return new URL(assetUrl, baseUrl).href;
}

export function resolveThreadedExrRuntimeWasmUrl(
  assetUrl: string = getDefaultThreadedWasmAssetUrl(),
  baseUrl: string = import.meta.url
): string {
  return new URL(assetUrl, baseUrl).href;
}

export function resolveThreadedExrRuntimeModuleUrl(
  assetUrl: string,
  baseUrl: string = import.meta.url
): string {
  return new URL(assetUrl, baseUrl).href;
}

function getDefaultWasmAssetUrl(): string {
  return new URL('./vendor/tinyexr_wasm.wasm', import.meta.url).href;
}

function getDefaultThreadedWasmAssetUrl(): string {
  return new URL('./vendor/tinyexr_wasm_threaded.wasm', import.meta.url).href;
}
