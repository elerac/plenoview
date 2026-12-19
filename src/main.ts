import { bootstrapApp } from './app/bootstrap';
import { parseViewerBootstrapParams } from './embed/embed-params';
import {
  initializeFullViewerHandoffReceiver,
  registerEmbedMessageBridge,
  runInitialBootstrapLoad
} from './embed/embed-runtime';

const params = parseViewerBootstrapParams(window.location);
void bootstrapApp({
  mode: params.uiMode,
  embedBottomPanel: params.bottomPanel,
  embedPanoramaAnimation: params.panoramaAnimation,
  embedThreeDAnimation: params.threeDAnimation
}).then((app) => {
  const cleanupHandoffReceiver = initializeFullViewerHandoffReceiver(params.handoffId, app, params.state);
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
  // A stale or interrupted deployment can leave the selected UI chunk unavailable.
  const banner = document.getElementById('error-banner');
  if (banner) {
    banner.textContent = 'Plenoview could not start. Reload the page to try again.';
    banner.classList.remove('hidden');
  }
  console.error('Failed to load the viewer.', error);
}).finally(() => {
  document.getElementById('app')?.removeAttribute('aria-busy');
});
