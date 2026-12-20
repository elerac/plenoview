import type { PanoramaDisplayMode, PanoramaLightingMethod, ViewerRenderState } from './types';

export const DEFAULT_PANORAMA_DISPLAY_MODE: PanoramaDisplayMode = 'image';
export const DEFAULT_PANORAMA_LIGHTING_METHOD: PanoramaLightingMethod = 'pathTracing';

export function resolvePanoramaDisplayMode(
  mode: PanoramaDisplayMode | null | undefined
): PanoramaDisplayMode {
  return mode === 'environmentLighting' ? mode : DEFAULT_PANORAMA_DISPLAY_MODE;
}

export function resolvePanoramaLightingMethod(
  method: PanoramaLightingMethod | null | undefined
): PanoramaLightingMethod {
  return method === 'pathTracing' ? method : DEFAULT_PANORAMA_LIGHTING_METHOD;
}

export function usesPathTracingEnvironmentLighting(
  state: Pick<ViewerRenderState, 'viewerMode' | 'panoramaDisplayMode' | 'panoramaLightingMethod'>
): boolean {
  return state.viewerMode === 'panorama' &&
    resolvePanoramaDisplayMode(state.panoramaDisplayMode) === 'environmentLighting' &&
    resolvePanoramaLightingMethod(state.panoramaLightingMethod) === 'pathTracing';
}
