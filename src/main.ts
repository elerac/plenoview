import { bootstrapApp } from './app/bootstrap';
import { preloadColormaps } from './colormap-assets';
import { bufferStartupFileDrops } from './ui/file-drop-input';
import { parseViewerBootstrapParams } from './embed/embed-params';
import {
  initializeFullViewerHandoffReceiver,
  registerEmbedMessageBridge,
  runInitialBootstrapLoad
} from './embed/embed-runtime';

const params = parseViewerBootstrapParams(window.location);
const finishPreloading = preloadColormaps(import.meta.env.DEFAULT_COLORMAP_FILE);
const stopBufferingDrops = params.uiMode === 'full' && import.meta.env.MODE !== 'desktop' && import.meta.env.MODE !== 'vscode'
  ? bufferStartupFileDrops()
  : null;
const viewer = bootstrapApp({
  mode: params.uiMode,
  embedBottomPanel: params.bottomPanel,
  embedPanoramaAnimation: params.panoramaAnimation,
  embedThreeDAnimation: params.threeDAnimation
});
// The opener has a limited window to send its local file. Acknowledge immediately,
// even when the UI chunks or colormap manifest are still in flight.
const cleanupHandoffReceiver = initializeFullViewerHandoffReceiver(params.handoffId, viewer, params.state);
void viewer.then((app) => {
  const cleanupEmbedBridge = params.uiMode === 'embed'
    ? registerEmbedMessageBridge(app)
    : () => {};
  const originalDispose = app.dispose;
  app.dispose = () => {
    cleanupEmbedBridge();
    cleanupHandoffReceiver();
    originalDispose();
  };
  runInitialBootstrapLoad(params, app);
}, (error: unknown) => {
  cleanupHandoffReceiver();
  // A stale or interrupted deployment can leave the selected UI chunk unavailable.
  const banner = document.getElementById('error-banner');
  if (banner) {
    banner.textContent = 'Plenoview could not start. Reload the page to try again.';
    banner.classList.remove('hidden');
  }
  console.error('Failed to load the viewer.', error);
}).finally(() => {
  finishPreloading();
  stopBufferingDrops?.();
  document.getElementById('app')?.removeAttribute('aria-busy');
});
