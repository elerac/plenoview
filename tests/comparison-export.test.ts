// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createImageExportPixelsResolver } from '../src/app/bootstrap/export-actions';
import { ViewerAppCore } from '../src/app/viewer-app-core';
import type { WebGlExrRenderer } from '../src/renderer';
import type { RenderCacheService } from '../src/services/render-cache-service';
import { buildViewerStateForLayer, createInitialState } from '../src/viewer-store';
import { createImage, createLayer } from './helpers/state-fixtures';

afterEach(() => vi.restoreAllMocks());

function setup(filename = 'test.exr') {
  const core = new ViewerAppCore();
  const decoded = createImage([createLayer()]);
  core.dispatch({
    type: 'sessionLoaded',
    session: {
      id: 'shot', filename, displayName: filename, fileSizeBytes: 16,
      source: { kind: 'url', url: '/' + filename }, decoded,
      state: buildViewerStateForLayer(createInitialState(), decoded, 0)
    }
  });
  core.dispatch({ type: 'viewerPaneSplit', orientation: 'vertical' });
  core.dispatch({ type: 'viewerPaneAction', action: { kind: 'resize', path: [], ratio: 0.25 } });
  core.dispatch({ type: 'exposureSet', exposureEv: -3 });
  const operations: string[] = [];
  const context = {
    scale: vi.fn(), fillRect: vi.fn(), fillText: vi.fn(),
    measureText: (text: string) => ({ width: text.length * 6 }),
    getImageData: (_x: number, _y: number, width: number, height: number) => {
      operations.push('read');
      return { data: new Uint8ClampedArray(width * height * 4) };
    }
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
  const renderer = {
    getComparisonSize: () => ({ viewport: { width: 800, height: 400 }, width: 1600, height: 800 }),
    beginPaneRender: vi.fn(),
    renderImagePane: vi.fn((pane: { rect: { width: number } }, view: { exposureEv: number }) => {
      operations.push('render ' + pane.rect.width + ' ' + view.exposureEv);
    }),
    renderValueOverlayPane: vi.fn(), renderProbeOverlayPane: vi.fn(), renderRulerOverlayPane: vi.fn(),
    setColormapTexture: vi.fn(), clearColormapTexture: vi.fn(),
    drawComparisonFrame: () => operations.push('copy')
  };
  const cache = { prepareActiveSession: vi.fn(), setVisibleDisplaySources: vi.fn() };
  const resolve = createImageExportPixelsResolver({
    core,
    getRenderCache: () => cache as unknown as RenderCacheService,
    getRenderer: () => renderer as unknown as WebGlExrRenderer,
    getDisplayController: () => { throw new Error('Unexpected single-pane controller access'); },
    isDisposed: () => false
  });
  return { core, context, operations, resolve };
}

describe('comparison screenshot', () => {
  it('redraws every visible pane using its own state and copies the whole high-DPI surface before readback', async () => {
    const { resolve, context, operations } = setup();
    const pixels = await resolve({ mode: 'comparison', includePaneLabels: true });
    expect([pixels.width, pixels.height]).toEqual([1600, 800]);
    expect(context.scale).toHaveBeenCalledWith(2, 2);
    expect(operations).toEqual(['render 200 0', 'render 600 -3', 'copy', 'read']);
    expect(context.fillText.mock.calls.map(([text]) => text)).toEqual([
      expect.stringMatching(/^A.*test\.exr.*RGB/), expect.stringMatching(/^B.*test\.exr.*RGB/)
    ]);
  });

  it('keeps channel names visible for long filenames', async () => {
    const { resolve, context } = setup('camera-very-long-file-name-for-a-narrow-pane.exr');
    await resolve({ mode: 'comparison', includePaneLabels: true });
    expect(context.fillText.mock.calls[0][0]).toMatch(/^A.*….*RGB$/);
  });

  it('bounds the preview and can omit pane labels', async () => {
    const { resolve, context } = setup();
    const pixels = await resolve({ mode: 'comparison', includePaneLabels: false }, { previewMaxLongestEdge: 256 });
    expect([pixels.width, pixels.height]).toEqual([256, 128]);
    expect(context.fillText).not.toHaveBeenCalled();
  });

  it('exports only the maximized pane and refuses a stale request after returning to single pane', async () => {
    const { resolve, core, operations } = setup();
    core.dispatch({ type: 'viewerPaneAction', action: { kind: 'maximize', id: 'B' } });
    await resolve({ mode: 'comparison', includePaneLabels: true });
    expect(operations).toEqual(['render 800 -3', 'copy', 'read']);
    core.dispatch({ type: 'viewerPaneReset' });
    await expect(resolve({ mode: 'comparison', includePaneLabels: true })).rejects.toThrow('Split the viewer');
  });
});
