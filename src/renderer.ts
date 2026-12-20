import { GlImageRenderer } from './rendering/gl-image-renderer';
import { resolveDisplayImageSize } from './display-size';
import { OverlayRenderer } from './rendering/overlay-renderer';
import { ProbeOverlayRenderer } from './rendering/probe-overlay-renderer';
import { RulerOverlayRenderer } from './rendering/ruler-overlay-renderer';
import {
  createAdaptiveDepthPointBudgetResolver,
  type DepthPointBudgetResolver
} from './depth-point-budget';
import type { ExportImagePixels } from './export/export-pixels';
import type { Disposable } from './lifecycle';
import type { DisplaySourceBinding } from './display/bindings';
import type { DepthSource, DepthSourceGeometry } from './depth';
import type { ResidentChannelUpload } from './display-cache';
import type { ChannelRecognitionNameRules } from './channel-recognition-name-rules';
import type { DecodedLayer, ViewerRenderState, ViewerState, ViewportInfo } from './types';
import type { ViewerPaneRenderInfo } from './viewer-pane-layout';
import type { ReadExportPixelsArgs } from './rendering/gl-image-renderer';
import {
  computeEnvironmentMapImportanceSampling,
  resolvePanoramaDisplayMode,
  type EnvironmentImportanceSamplingTable
} from './panorama-lighting';

interface CachedEnvironmentLighting {
  importanceSampling: EnvironmentImportanceSamplingTable;
}

export class WebGlExrRenderer implements Disposable {
  private readonly imageRenderer: GlImageRenderer;
  private readonly overlayRenderer: OverlayRenderer;
  private readonly probeOverlayRenderer: ProbeOverlayRenderer;
  private readonly rulerOverlayRenderer: RulerOverlayRenderer;
  private rulersVisible = false;
  private panes: ViewerPaneRenderInfo[] = [];
  private readonly environmentLightingCache = new Map<string, CachedEnvironmentLighting>();
  private disposed = false;

  constructor(
    private readonly glCanvas: HTMLCanvasElement,
    private readonly overlayCanvas: HTMLCanvasElement,
    private readonly probeOverlayCanvas: HTMLCanvasElement,
    rulerOverlaySvg: SVGSVGElement,
    rulerLabelOverlay: HTMLElement,
    resolveDepthPointBudget: DepthPointBudgetResolver = createAdaptiveDepthPointBudgetResolver()
  ) {
    this.imageRenderer = new GlImageRenderer(glCanvas, resolveDepthPointBudget);
    this.overlayRenderer = new OverlayRenderer(overlayCanvas);
    this.probeOverlayRenderer = new ProbeOverlayRenderer(probeOverlayCanvas, resolveDepthPointBudget);
    this.rulerOverlayRenderer = new RulerOverlayRenderer(rulerOverlaySvg, rulerLabelOverlay);
  }

  getViewport(): ViewportInfo {
    return this.panes.find((pane) => pane.active)?.viewport ?? this.panes[0]?.viewport ?? this.imageRenderer.getViewport();
  }

  getImageSize(): { width: number; height: number } | null {
    return this.imageRenderer.getImageSize();
  }

  resize(width: number, height: number, viewportLeft = 0, viewportTop = 0): void {
    if (this.disposed) {
      return;
    }

    this.imageRenderer.resize(width, height, viewportLeft, viewportTop);
    const viewport = this.imageRenderer.getViewport();
    this.overlayRenderer.resize(viewport.width, viewport.height);
    this.probeOverlayRenderer.resize(viewport.width, viewport.height);
    this.rulerOverlayRenderer.resize(viewport.width, viewport.height);
  }

  setViewerPanes(panes: readonly ViewerPaneRenderInfo[]): void {
    if (this.disposed) {
      return;
    }

    this.panes = panes.map(clonePaneRenderInfo);
    this.imageRenderer.setPanes(this.panes);
    this.overlayRenderer.setPanes(this.panes);
    this.probeOverlayRenderer.setPanes(this.panes);
    this.rulerOverlayRenderer.setPanes(this.panes);
  }

  ensureLayerChannelsResident(
    sessionId: string,
    layerIndex: number,
    width: number,
    height: number,
    layer: DecodedLayer,
    channelNames: string[],
    channelRecognitionNameRules?: ChannelRecognitionNameRules
  ): ResidentChannelUpload[] {
    if (this.disposed) {
      return [];
    }

    return this.imageRenderer.ensureLayerChannelsResident(
      sessionId,
      layerIndex,
      width,
      height,
      layer,
      channelNames,
      channelRecognitionNameRules
    );
  }

  setDisplaySelectionBindings(
    sessionId: string,
    layerIndex: number,
    width: number,
    height: number,
    layer: DecodedLayer,
    selection: ViewerState['displaySelection'],
    visualizationMode: ViewerState['visualizationMode'],
    maskInvalidStokesVectors: ViewerState['maskInvalidStokesVectors'] | undefined,
    spectralRgbGroupingEnabled: ViewerState['spectralRgbGroupingEnabled'] | undefined,
    textureRevisionKey: string,
    binding: DisplaySourceBinding,
    channelRecognitionNameRules?: ViewerState['channelRecognitionNameRules']
  ): void {
    if (this.disposed) {
      return;
    }

    this.imageRenderer.setDisplaySelectionBindings(
      sessionId,
      layerIndex,
      width,
      height,
      binding,
      textureRevisionKey
    );
    const environmentCacheKey = buildEnvironmentLightingCacheKey(
      sessionId,
      layerIndex,
      textureRevisionKey
    );
    let environmentLighting = this.environmentLightingCache.get(environmentCacheKey);
    if (!environmentLighting) {
      const environmentSource = {
        layer,
        sourceWidth: width,
        sourceHeight: height,
        selection,
        visualizationMode,
        maskInvalidStokesVectors,
        spectralRgbGroupingEnabled,
        channelRecognitionNameRules
      };
      environmentLighting = {
        importanceSampling: computeEnvironmentMapImportanceSampling(environmentSource)
      };
      this.environmentLightingCache.set(environmentCacheKey, environmentLighting);
    }
    this.imageRenderer.setEnvironmentImportanceSampling(environmentLighting.importanceSampling);
    const displaySize = resolveDisplayImageSize(width, height, selection);
    this.overlayRenderer.setDisplaySelectionContext(width, height, layer, selection, visualizationMode, {
      maskInvalidStokesVectors,
      spectralRgbGroupingEnabled,
      channelRecognitionNameRules
    });
    this.probeOverlayRenderer.setImagePresent(true);
    this.probeOverlayRenderer.setSourceContext(width, height, layer);
    this.rulerOverlayRenderer.setImageSize(displaySize.width, displaySize.height);
  }

  setDepthSourceBinding(
    sessionId: string,
    layerIndex: number,
    width: number,
    height: number,
    source: DepthSource | null,
    geometry: DepthSourceGeometry | null
  ): void {
    if (this.disposed) {
      return;
    }

    this.imageRenderer.setDepthSourceBinding(
      sessionId,
      layerIndex,
      width,
      height,
      source,
      geometry
    );
    this.probeOverlayRenderer.setDepthSourceContext(source, geometry);
  }

  setProbeOverlayEnabled(enabled: boolean): void {
    if (this.disposed) {
      return;
    }

    this.probeOverlayRenderer.setProbeMarkerEnabled(enabled);
  }

  setColormapTexture(entryCount: number, rgba8: Uint8Array): void {
    if (this.disposed) {
      return;
    }

    this.imageRenderer.setColormapTexture(entryCount, rgba8);
  }

  setInvalidValueWarningPhase(phase: number): void {
    if (this.disposed) {
      return;
    }

    this.imageRenderer.setInvalidValueWarningPhase(phase);
  }

  clearColormapTexture(): void {
    if (this.disposed) {
      return;
    }

    this.imageRenderer.clearColormapTexture();
  }

  discardSessionTextures(sessionId: string): void {
    if (this.disposed) {
      return;
    }

    this.imageRenderer.discardSessionTextures(sessionId);
    discardEnvironmentLightingCacheEntries(this.environmentLightingCache, `${sessionId}:`);
  }

  discardLayerSourceTextures(sessionId: string, layerIndex: number): void {
    if (this.disposed) {
      return;
    }

    this.imageRenderer.discardLayerSourceTextures(sessionId, layerIndex);
    discardEnvironmentLightingCacheEntries(
      this.environmentLightingCache,
      `${sessionId}:${layerIndex}:`
    );
  }

  discardChannelMaterializedBuffer(sessionId: string, layerIndex: number, channelName: string): void {
    if (this.disposed) {
      return;
    }

    this.imageRenderer.discardChannelMaterializedBuffer(sessionId, layerIndex, channelName);
  }

  discardChannelSourceTexture(sessionId: string, layerIndex: number, channelName: string): void {
    if (this.disposed) {
      return;
    }

    this.imageRenderer.discardChannelSourceTexture(sessionId, layerIndex, channelName);
  }

  clearImage(): void {
    if (this.disposed) {
      return;
    }

    this.imageRenderer.clearImage();
    this.overlayRenderer.clearImage();
    this.probeOverlayRenderer.clearImage();
    this.rulerOverlayRenderer.clearImage();
  }

  beginPaneRender(): void {
    if (this.disposed) {
      return;
    }

    this.imageRenderer.clearFramebuffer();
    this.overlayRenderer.clearValues();
    this.probeOverlayRenderer.clearOverlay();
    this.rulerOverlayRenderer.clearOverlay();
  }

  beginProgressiveImageRender(): void {
    if (this.disposed) {
      return;
    }

    this.imageRenderer.clearFramebuffer();
  }

  render(state: ViewerRenderState): void {
    if (this.disposed) {
      return;
    }

    this.renderImage(state);
    this.renderValueOverlay(state);
    this.renderProbeOverlay(state);
    this.renderRulerOverlay(state);
  }

  renderImage(state: ViewerState): boolean {
    if (this.disposed) {
      return false;
    }

    return this.imageRenderer.render(state);
  }

  renderImagePane(pane: ViewerPaneRenderInfo, state: ViewerState): boolean {
    if (this.disposed) {
      return false;
    }

    return this.imageRenderer.renderPane(state, pane);
  }

  renderValueOverlay(state: ViewerState): void {
    if (this.disposed) {
      return;
    }

    if (isEnvironmentLightingMode(state)) {
      this.overlayRenderer.clearValues();
      return;
    }
    this.overlayRenderer.renderValues(state);
  }

  renderValueOverlayPane(pane: ViewerPaneRenderInfo, state: ViewerState): void {
    if (this.disposed) {
      return;
    }

    if (!isEnvironmentLightingMode(state)) {
      this.overlayRenderer.renderPaneValues(state, pane);
    }
  }

  renderProbeOverlay(state: ViewerState): void {
    if (this.disposed) {
      return;
    }

    if (isEnvironmentLightingMode(state)) {
      this.probeOverlayRenderer.clearOverlay();
      return;
    }
    this.probeOverlayRenderer.render(state);
  }

  renderProbeOverlayPane(pane: ViewerPaneRenderInfo, state: ViewerState): void {
    if (this.disposed) {
      return;
    }

    if (!isEnvironmentLightingMode(state)) {
      this.probeOverlayRenderer.renderPane(state, pane);
    }
  }

  setRulersVisible(visible: boolean): void {
    if (this.disposed) {
      return;
    }

    this.rulersVisible = visible;
  }

  renderRulerOverlay(state: ViewerState): void {
    if (this.disposed) {
      return;
    }

    this.rulerOverlayRenderer.render(state, this.rulersVisible && !isEnvironmentLightingMode(state));
  }

  renderRulerOverlayPane(pane: ViewerPaneRenderInfo, state: ViewerState): void {
    if (this.disposed) {
      return;
    }

    this.rulerOverlayRenderer.renderPane(
      state,
      this.rulersVisible && !isEnvironmentLightingMode(state),
      pane
    );
  }

  getComparisonSize(): { viewport: ViewportInfo; width: number; height: number } {
    return {
      viewport: this.imageRenderer.getViewport(),
      width: this.glCanvas.width,
      height: this.glCanvas.height
    };
  }

  drawComparisonFrame(context: CanvasRenderingContext2D): void {
    if (this.disposed || this.glCanvas.getContext('webgl2')?.isContextLost()) {
      throw new Error('The viewer is unavailable. Try exporting again.');
    }
    const { width, height } = this.imageRenderer.getViewport();
    context.drawImage(this.glCanvas, 0, 0, width, height);
    context.drawImage(this.overlayCanvas, 0, 0, width, height);
    context.drawImage(this.probeOverlayCanvas, 0, 0, width, height);
  }

  readExportPixels(args: ReadExportPixelsArgs): ExportImagePixels {
    if (this.disposed) {
      throw new Error('Renderer has been disposed.');
    }

    return this.imageRenderer.readExportPixels(args);
  }

  preparePanoramaPrograms(state: ViewerState, signal?: AbortSignal): Promise<void> {
    return this.imageRenderer.preparePanoramaPrograms(state, signal);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.disposed = true;
    this.environmentLightingCache.clear();
    this.rulerOverlayRenderer.dispose();
    this.probeOverlayRenderer.dispose();
    this.overlayRenderer.dispose();
    this.imageRenderer.dispose();
  }
}

function buildEnvironmentLightingCacheKey(
  sessionId: string,
  layerIndex: number,
  textureRevisionKey: string
): string {
  return `${sessionId}:${layerIndex}:${textureRevisionKey}`;
}

function discardEnvironmentLightingCacheEntries(
  cache: Map<string, CachedEnvironmentLighting>,
  prefix: string
): void {
  for (const key of cache.keys()) {
    if (key.startsWith(prefix)) {
      cache.delete(key);
    }
  }
}

function isEnvironmentLightingMode(state: ViewerState): boolean {
  return state.viewerMode === 'panorama' &&
    resolvePanoramaDisplayMode(state.panoramaDisplayMode) === 'environmentLighting';
}

function clonePaneRenderInfo(pane: ViewerPaneRenderInfo): ViewerPaneRenderInfo {
  return {
    path: [...pane.path],
    rect: { ...pane.rect },
    viewport: { ...pane.viewport },
    active: pane.active
  };
}
