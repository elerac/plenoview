// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
import {
  initializeFullViewerHandoffReceiver,
  registerEmbedMessageBridge,
  runInitialBootstrapLoad
} from '../src/embed/embed-runtime';
import {
  EMBED_CONFIG_MESSAGE, EMBED_LOAD_ERROR_MESSAGE, EMBED_LOAD_FILE_MESSAGE,
  LOCAL_HANDOFF_FILE_MESSAGE, LOCAL_HANDOFF_READY_MESSAGE
} from '../src/embed/local-file-handoff';
import type { AppHandle } from '../src/app/bootstrap';

function createAppHandle(): AppHandle {
  return {
    loadUrl: vi.fn(async () => undefined),
    loadGallery: vi.fn(async () => undefined),
    loadFile: vi.fn(async () => undefined),
    applyState: vi.fn(),
    setError: vi.fn(),
    setEmbedPanoramaAnimationConfig: vi.fn(),
    setEmbedThreeDAnimationConfig: vi.fn(),
    deferInitialLoad: vi.fn(),
    openFullViewer: vi.fn(),
    dispose: vi.fn()
  };
}

describe('embed runtime', () => {
  it.each([false, true])('accepts a file during startup and respects receiver cleanup (closed=%s)', async (closed) => {
    const app = createAppHandle();
    let ready!: (app: AppHandle) => void;
    const viewer = new Promise<AppHandle>((resolve) => { ready = resolve; });
    const post = vi.spyOn(window, 'postMessage').mockImplementation(() => {});
    vi.stubGlobal('opener', window);
    const cleanup = initializeFullViewerHandoffReceiver('handoff', viewer, { viewerMode: 'panorama' });
    try {
      expect(post).toHaveBeenCalledWith({ type: LOCAL_HANDOFF_READY_MESSAGE, id: 'handoff' }, window.location.origin);
      const file = new File(['pixels'], 'local.exr');
      const send = (id: string, origin: string, name: string) => window.dispatchEvent(new MessageEvent('message', {
        source: window,
        origin,
        data: { type: LOCAL_HANDOFF_FILE_MESSAGE, id, name, file, state: null }
      }));
      send('handoff', 'https://invalid.example', 'wrong origin');
      send('other', window.location.origin, 'wrong id');
      send('handoff', window.location.origin, 'first');
      send('handoff', window.location.origin, 'duplicate');
      expect(app.loadFile).not.toHaveBeenCalled();
      if (closed) cleanup();
      ready(app);
      await viewer;
      expect(app.loadFile).toHaveBeenCalledTimes(closed ? 0 : 1);
      if (!closed) {
        expect(app.loadFile).toHaveBeenCalledWith(file, { name: 'first', state: { viewerMode: 'panorama' } });
      }
    } finally {
      cleanup();
      post.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('passes explicit names through initial URL loads', () => {
    const urlApp = createAppHandle();
    runInitialBootstrapLoad({
      uiMode: 'embed',
      src: 'https://example.com/beauty.exr',
      name: 'Beauty pass',
      view: null,
      autoLoad: true,
      bottomPanel: 'probe',
      panoramaAnimation: { autoRotate: false, rotationSpeedDegPerSecond: 6 },
      threeDAnimation: {
        autoOrbit: false,
        orbitSpeedDegPerSecond: 6,
        orbitYawAmplitudeDeg: 12,
        orbitPitchAmplitudeDeg: 2
      },
      handoffId: null,
      state: null
    }, urlApp);

    expect(urlApp.loadUrl).toHaveBeenCalledWith('https://example.com/beauty.exr', {
      name: 'Beauty pass',
      state: null
    });
    expect(urlApp.loadGallery).not.toHaveBeenCalled();
  });

  it('defers initial embed URL loads when autoLoad is false', async () => {
    const urlApp = createAppHandle();
    const deferred: { load: (() => void | Promise<void>) | null } = { load: null };
    vi.mocked(urlApp.deferInitialLoad).mockImplementation((load) => {
      deferred.load = load;
    });

    runInitialBootstrapLoad({
      uiMode: 'embed',
      src: 'https://example.com/beauty.exr',
      name: 'Beauty pass',
      view: 'panorama',
      autoLoad: false,
      bottomPanel: 'probe',
      panoramaAnimation: { autoRotate: false, rotationSpeedDegPerSecond: 6 },
      threeDAnimation: {
        autoOrbit: false,
        orbitSpeedDegPerSecond: 6,
        orbitYawAmplitudeDeg: 12,
        orbitPitchAmplitudeDeg: 2
      },
      handoffId: null,
      state: null
    }, urlApp);

    expect(urlApp.loadUrl).not.toHaveBeenCalled();
    expect(urlApp.deferInitialLoad).toHaveBeenCalledTimes(1);

    const deferredLoad = deferred.load;
    if (!deferredLoad) {
      throw new Error('Expected deferred load callback to be registered.');
    }
    await deferredLoad();
    expect(urlApp.loadUrl).toHaveBeenCalledWith('https://example.com/beauty.exr', {
      name: 'Beauty pass',
      state: {
        viewerMode: 'panorama'
      }
    });
  });

  it('passes wrapper-provided local file names and state to app file loads', () => {
    const app = createAppHandle();
    const cleanup = registerEmbedMessageBridge(app);
    const file = new File(['pixels'], 'beauty.exr');

    window.dispatchEvent(new MessageEvent('message', {
      source: window,
      data: {
        type: EMBED_LOAD_FILE_MESSAGE,
        file,
        name: 'Beauty local',
        state: {
          viewerMode: 'panorama'
        }
      }
    }));

    expect(app.loadFile).toHaveBeenCalledWith(file, {
      name: 'Beauty local',
      state: {
        viewerMode: 'panorama'
      }
    });
    cleanup();
  });

  it('passes wrapper-provided load errors to the app error state', () => {
    const app = createAppHandle();
    const cleanup = registerEmbedMessageBridge(app);

    window.dispatchEvent(new MessageEvent('message', {
      source: window,
      data: {
        type: EMBED_LOAD_ERROR_MESSAGE,
        message: 'Failed to load image.exr (404)'
      }
    }));

    expect(app.setError).toHaveBeenCalledWith('Failed to load image.exr (404)');
    cleanup();
  });

  it('passes wrapper-provided embed animation config to the app', () => {
    const app = createAppHandle();
    const cleanup = registerEmbedMessageBridge(app);

    window.dispatchEvent(new MessageEvent('message', {
      source: window,
      data: {
        type: EMBED_CONFIG_MESSAGE,
        panoramaAutoRotate: true,
        panoramaRotationSpeed: -12.5
      }
    }));

    expect(app.setEmbedPanoramaAnimationConfig).toHaveBeenCalledWith({
      autoRotate: true,
      rotationSpeedDegPerSecond: -12.5
    });
    expect(app.setEmbedThreeDAnimationConfig).not.toHaveBeenCalled();
    cleanup();
  });

  it('passes wrapper-provided 3D embed animation config to the app', () => {
    const app = createAppHandle();
    const cleanup = registerEmbedMessageBridge(app);

    window.dispatchEvent(new MessageEvent('message', {
      source: window,
      data: {
        type: EMBED_CONFIG_MESSAGE,
        panoramaAutoRotate: false,
        panoramaRotationSpeed: 6,
        threeDAutoOrbit: true,
        threeDOrbitSpeed: 9,
        threeDOrbitYaw: 14,
        threeDOrbitPitch: 3
      }
    }));

    expect(app.setEmbedThreeDAnimationConfig).toHaveBeenCalledWith({
      autoOrbit: true,
      orbitSpeedDegPerSecond: 9,
      orbitYawAmplitudeDeg: 14,
      orbitPitchAmplitudeDeg: 3
    });
    cleanup();
  });
});
