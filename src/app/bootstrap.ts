import type { EmbedBottomPanelMode, EmbedPanoramaAnimationConfig, EmbedThreeDAnimationConfig } from '../embed/embed-params';
import type { EmbedViewerStateSnapshot } from '../embed/embed-state';

export interface BootstrapAppOptions {
  mode?: 'full' | 'embed';
  embedBottomPanel?: EmbedBottomPanelMode;
  embedPanoramaAnimation?: EmbedPanoramaAnimationConfig;
  embedThreeDAnimation?: EmbedThreeDAnimationConfig;
}

export interface AppHandle {
  loadUrl(url: string, options?: { name?: string; state?: EmbedViewerStateSnapshot | null }): Promise<void>;
  loadGallery(galleryId: string, options?: { name?: string; state?: EmbedViewerStateSnapshot | null }): Promise<void>;
  loadFile(file: File, options?: { name?: string; state?: EmbedViewerStateSnapshot | null }): Promise<void>;
  applyState(state: EmbedViewerStateSnapshot | null | undefined): void;
  setError(message: string | null): void;
  setEmbedPanoramaAnimationConfig(config: EmbedPanoramaAnimationConfig): void;
  setEmbedThreeDAnimationConfig(config: EmbedThreeDAnimationConfig): void;
  deferInitialLoad(load: () => void | Promise<void>): void;
  openFullViewer(): void;
  dispose(): void;
}

export async function bootstrapApp(options: BootstrapAppOptions = {}): Promise<AppHandle> {
  // Fetch the selected interface alongside the renderer and controllers.
  const [{ startViewer }, ui] = await Promise.all([
    import('./start-viewer'),
    options.mode === 'embed' ? import('../embed/embed-viewer-ui') : import('./bootstrap/create-ui')
  ]);
  return startViewer(options, ui);
}
