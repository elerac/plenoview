import { findColormapIdByLabel, getColormapAsset, loadColormapLut, type ColormapLut } from '../../colormaps';
import { cloneDisplayLuminanceRange, resolveColormapAutoRange } from '../../colormap-range';
import { computeRec709Luminance } from '../../color';
import { cloneDisplaySelection, isStokesSelection } from '../../display-model';
import { resolveDisplayImageSize } from '../../display-size';
import {
  createDisplayPixelValues,
  readDisplaySelectionPixelValuesAtIndex,
  resolveDisplaySelectionEvaluator
} from '../../display/evaluator';
import { encodePngOffMainThread, zipFilesOffMainThread } from '../../export/export-worker-client';
import { buildColormapExportPixels, type ExportImagePixels } from '../../export/export-pixels';
import { cloneScreenshotRegionCrop } from '../../export/screenshot-region';
import {
  buildReproductionMetadataFilename,
  buildScreenshotReproductionMetadata,
  serializeScreenshotReproductionMetadata,
  type ScreenshotReproductionMetadataV2
} from '../../export/screenshot-reproduction-metadata';
import { createAbortError, isAbortError, throwIfAborted } from '../../lifecycle';
import { RenderCacheService } from '../../services/render-cache-service';
import { getStokesDisplayColormapDefault, isStokesDegreeModulationParameter } from '../../stokes';
import { buildDisplaySelectionThumbnailPixels } from '../../thumbnail';
import { createInteractionState, mergeRenderState } from '../../view-state';
import type { ChannelRecognitionSettings } from '../../channel-recognition-settings';
import type { ChannelRecognitionNameRules } from '../../channel-recognition-name-rules';
import {
  selectActiveColormapLut,
  selectActiveSession,
  selectColormapLutById
} from '../viewer-app-selectors';
import { ViewerAppCore } from '../viewer-app-core';
import { createViewerRenderSnapshotSelector } from '../viewer-app-render';
import { renderPaneSources } from '../viewer-app-render-effects';
import { selectViewerPaneLabels } from '../viewer-pane-state';
import { captureComparisonFrame } from '../../export/comparison';
import { computeViewerPaneRects, isSingleViewerPaneLayout, sameViewerPaneLayout } from '../../viewer-pane-layout';
import type { ViewerAppState } from '../viewer-app-types';
import type { DisplayController } from '../../controllers/display-controller';
import type {
  ExportColormapPreviewRequest,
  ExportColormapRequest,
  CopyImageScale,
  ExportImageBatchPreviewRequest,
  ExportImageBatchRequest,
  ExportImagePreviewRequest,
  ExportImageRequest,
  ExportProgressUpdate,
  ExportScreenshotRegionsRequest,
  DecodedLayer,
  DisplayLuminanceRange,
  OpenedImageSession,
  ViewerState,
  ViewerSessionState,
  VisualizationMode
} from '../../types';
import type { UiCallbacks } from '../../ui/viewer-ui';
import type { WebGlExrRenderer } from '../../renderer';
import { presentDesktopError, type ExportSaveResult, type ExportSink } from '../../platform';

type BatchPreviewRangeStrategy = 'exact' | 'sampledPreview';

type BatchEntryVisualizationState = Pick<
  ViewerSessionState,
  | 'visualizationMode'
  | 'activeColormapId'
  | 'colormapExposureEv'
  | 'colormapGamma'
  | 'colormapRange'
  | 'colormapRangeMode'
  | 'colormapZeroCentered'
  | 'colormapReversed'
>;

interface ColormapExportResolverOptions {
  signal?: AbortSignal;
  previewMaxLongestEdge?: number;
}

interface ImageExportResolverOptions {
  signal?: AbortSignal;
  previewMaxLongestEdge?: number;
  outputScale?: number;
}

interface ColormapExportResolverDependencies {
  core: ViewerAppCore;
  isDisposed: () => boolean;
}

interface ImageExportResolverDependencies {
  core: ViewerAppCore;
  getRenderCache: () => RenderCacheService;
  getRenderer: () => WebGlExrRenderer;
  getDisplayController: () => DisplayController;
  isDisposed: () => boolean;
}

interface ExportImageActionDependencies {
  core: ViewerAppCore;
  resolveImageExportPixels: ReturnType<typeof createImageExportPixelsResolver>;
  exportSink?: ExportSink;
  isDisposed: () => boolean;
}

interface ExportImageBatchActionDependencies {
  core: ViewerAppCore;
  getRenderCache: () => RenderCacheService;
  getRenderer: () => WebGlExrRenderer;
  exportSink?: ExportSink;
  isDisposed: () => boolean;
}

interface ExportImageBatchPreviewActionDependencies {
  core: ViewerAppCore;
  getRenderCache: () => RenderCacheService;
  getRenderer: () => WebGlExrRenderer;
  isDisposed: () => boolean;
  previewMaxLongestEdge: number;
}

type ViewerStateProvider = () => ViewerAppState;
type ExportProgressReporter = (update: ExportProgressUpdate) => void;

const PREVIEW_LUMINANCE_RANGE_MAX_SAMPLES = 4096;
const BATCH_EXPORT_ENCODE_BACKLOG = 2;

interface PendingBatchEncode {
  entryIndex: number;
  entry: ExportImageBatchRequest['entries'][number];
  session: OpenedImageSession;
  renderState: ViewerState;
  pngBytes: Promise<Uint8Array>;
}

interface ExportColormapActionDependencies {
  core: ViewerAppCore;
  resolveColormapExportPixels: ReturnType<typeof createColormapExportPixelsResolver>;
  exportSink?: ExportSink;
  isDisposed: () => boolean;
}

const BROWSER_EXPORT_SINK: ExportSink = {
  async saveBlob(blob, options) {
    triggerBrowserDownload(blob, options.filename);
    return { status: 'saved' };
  },
  validateCopyPngBlob() {
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
      throw new Error('Copying images to the clipboard is not supported by this browser.');
    }
    if (typeof ClipboardItem.supports === 'function' && !ClipboardItem.supports('image/png')) {
      throw new Error('Copying PNG images to the clipboard is not supported by this browser.');
    }
  },
  async copyPngBlob(blob) {
    this.validateCopyPngBlob?.();

    await navigator.clipboard.write([
      new ClipboardItem({
        'image/png': blob
      })
    ]);
  }
};

type ExportCallbacks = Pick<UiCallbacks,
  | 'onExportImage'
  | 'onCopyImageToClipboard'
  | 'onExportScreenshotRegions'
  | 'onResolveExportImagePreview'
  | 'onExportImageBatch'
  | 'onResolveExportImageBatchPreview'
  | 'onExportColormap'
  | 'onResolveExportColormapPreview'
>;

export function createExportCallbacks(
  dependencies: ImageExportResolverDependencies & { exportSink: ExportSink }
): ExportCallbacks {
  const resolveImageExportPixels = createImageExportPixelsResolver(dependencies);
  const resolveColormapExportPixels = createColormapExportPixelsResolver(dependencies);
  const image = { ...dependencies, resolveImageExportPixels };
  return {
    onExportImage: (request, progress) => handleExportImage(request, image, progress),
    onCopyImageToClipboard: (scale) => handleCopyImageToClipboard(image, scale),
    onExportScreenshotRegions: (request, progress) => handleExportScreenshotRegions(request, image, progress),
    onResolveExportImagePreview: (request, signal) =>
      resolveImageExportPixels(request, { signal, previewMaxLongestEdge: 256 }),
    onExportImageBatch: (request, signal, progress) =>
      handleExportImageBatch(request, signal, dependencies, progress),
    onResolveExportImageBatchPreview: (request, signal) =>
      resolveExportImageBatchPreviewPixels(request, signal, { ...dependencies, previewMaxLongestEdge: 64 }),
    onExportColormap: (request) => handleExportColormap(request, { ...dependencies, resolveColormapExportPixels }),
    onResolveExportColormapPreview: (request, signal) =>
      resolveColormapExportPixels(request, { signal, previewMaxLongestEdge: 256 })
  };
}

export function createColormapExportPixelsResolver({
  core,
  isDisposed
}: ColormapExportResolverDependencies) {
  return async (
    request: ExportColormapPreviewRequest | ExportColormapRequest,
    options: ColormapExportResolverOptions = {}
  ) => {
    if (isDisposed()) {
      throw createAbortError('Viewer application has been disposed.');
    }

    if (options.signal) {
      throwIfAborted(options.signal);
    }

    const state = core.getState();
    const registry = state.colormapRegistry;
    if (!registry) {
      throw new Error('No colormaps are available.');
    }

    if (!Number.isInteger(request.width) || request.width <= 0 || !Number.isInteger(request.height) || request.height <= 0) {
      throw new Error('Colormap export dimensions must be positive integers.');
    }

    if (!getColormapAsset(registry, request.colormapId)) {
      throw new Error(`Unknown colormap: ${request.colormapId}`);
    }

    const dimensions = options.previewMaxLongestEdge
      ? resolveBoundedColormapExportSize(request.width, request.height, options.previewMaxLongestEdge)
      : { width: request.width, height: request.height };

    const lut = await loadColormapLut(registry, request.colormapId, options.signal);
    if (options.signal) {
      throwIfAborted(options.signal);
    }

    if (isDisposed()) {
      throw createAbortError('Viewer application has been disposed.');
    }

    return buildColormapExportPixels({
      lut,
      width: dimensions.width,
      height: dimensions.height,
      orientation: request.orientation
    });
  };
}

export function createImageExportPixelsResolver({
  core,
  getRenderCache,
  getRenderer,
  getDisplayController,
  isDisposed
}: ImageExportResolverDependencies): (
  request?: ExportImagePreviewRequest | ExportImageRequest,
  options?: ImageExportResolverOptions
) => Promise<ExportImagePixels> {
  return async (
    request: ExportImagePreviewRequest | ExportImageRequest = { mode: 'image' },
    options: ImageExportResolverOptions = {}
  ) => {
    if (isDisposed()) {
      throw createAbortError('Viewer application has been disposed.');
    }

    if (options.signal) {
      throwIfAborted(options.signal);
    }

    const state = core.getState();
    const activeSession = selectActiveSession(state);
    if (!activeSession) {
      throw new Error('No image is active.');
    }

    if (request.mode === 'comparison') {
      if (isSingleViewerPaneLayout(state.viewerPaneLayout)) {
        throw new Error('Split the viewer to export a comparison.');
      }
      const renderer = getRenderer();
      const cache = getRenderCache();
      const { paneRenderSources: sources } = createViewerRenderSnapshotSelector()(state);
      for (const source of sources) {
        if (source.renderState.visualizationMode === 'colormap' && !source.colormapLut) {
          throw new Error('A pane colormap is not ready for export.');
        }
        if (source.renderState.viewerMode === 'panorama') {
          cache.prepareActiveSession(source.session, source.renderState);
          await renderer.preparePanoramaPrograms(source.renderState, options.signal);
          if (isDisposed()) throw createAbortError('Viewer application has been disposed.');
          assertSessionCurrent(core.getState(), source.session, options.signal);
        }
      }

      const current = core.getState();
      if (!sameViewerPaneLayout(state.viewerPaneLayout, current.viewerPaneLayout)) {
        throw createAbortError('The comparison layout changed before export finished.');
      }
      for (const source of sources) assertSessionCurrent(current, source.session, options.signal);

      const { viewport, width, height } = renderer.getComparisonSize();
      const panes = computeViewerPaneRects(state.viewerPaneLayout, viewport);
      if (sources.length !== panes.length) {
        throw new Error('Wait for all visible panes to load before exporting.');
      }
      return captureComparisonFrame({
        size: options.previewMaxLongestEdge
          ? resolveBoundedImageExportSize(width, height, options.previewMaxLongestEdge)
          : { width, height },
        viewport,
        layout: state.viewerPaneLayout,
        panes,
        labels: request.includePaneLabels ? selectViewerPaneLabels(state) : null,
        background: state.viewerBackground,
        drawFrame: (context) => {
          // The WebGL drawing buffer is transient. Redraw every pane and copy
          // the result synchronously, before the browser composites the frame.
          renderPaneSources(renderer, cache, panes, sources);
          renderer.drawComparisonFrame(context);
        }
      });
    }

    if (
      state.sessionState.visualizationMode === 'colormap' &&
      (
        !state.sessionState.activeColormapId ||
        !getDisplayController().getActiveColormapLutForState(state.sessionState.activeColormapId)
      )
    ) {
      throw new Error('The active colormap is not ready for export.');
    }

    const screenshotRegion = request.mode === 'screenshot' ? request : null;
    if (options.previewMaxLongestEdge && !screenshotRegion) {
      const layer = activeSession.decoded.layers[state.sessionState.activeLayer] ?? null;
      if (!layer) {
        throw new Error('No image layer is active.');
      }

      const pixels = buildDisplaySelectionThumbnailPixels(
        layer,
        activeSession.decoded.width,
        activeSession.decoded.height,
        state.sessionState,
        state.sessionState.displaySelection,
        options.previewMaxLongestEdge,
        {
          visualizationMode: state.sessionState.visualizationMode,
          colormapRange: state.sessionState.colormapRange,
          colormapLut: selectActiveColormapLut(state),
          colormapExposureEv: state.sessionState.colormapExposureEv,
          colormapGamma: state.sessionState.colormapGamma,
          colormapZeroCentered: state.sessionState.colormapZeroCentered,
          colormapReversed: state.sessionState.colormapReversed,
          stokesDegreeModulation: state.sessionState.stokesDegreeModulation,
          stokesAolpDegreeModulationMode: state.sessionState.stokesAolpDegreeModulationMode,
          stokesAolpDegreeModulationGamma: state.sessionState.stokesAolpDegreeModulationGamma,
          maskInvalidStokesVectors: state.maskInvalidStokesVectors,
          spectralRgbGroupingEnabled: state.spectralRgbGroupingEnabled
        },
        {
          maskInvalidStokesVectors: state.maskInvalidStokesVectors,
          spectralRgbGroupingEnabled: state.spectralRgbGroupingEnabled,
          channelRecognitionSettings: state.channelRecognitionSettings,
          channelRecognitionNameRules: state.channelRecognitionNameRules
        }
      );
      assertActiveSessionCurrent(core.getState(), activeSession, options.signal);
      return pixels;
    }

    assertActiveSessionCurrent(core.getState(), activeSession, options.signal);
    const renderState = mergeRenderState(state.sessionState, state.interactionState, {
      maskInvalidStokesVectors: state.maskInvalidStokesVectors,
      spectralRgbGroupingEnabled: state.spectralRgbGroupingEnabled,
      channelRecognitionSettings: state.channelRecognitionSettings,
      channelRecognitionNameRules: state.channelRecognitionNameRules,
      invalidValueWarningEnabled: state.invalidValueWarningEnabled
    });
    getRenderCache().prepareActiveSession(activeSession, renderState);
    if (options.signal) {
      throwIfAborted(options.signal);
    }
    assertActiveSessionCurrent(core.getState(), activeSession, options.signal);

    if (isDisposed()) {
      throw createAbortError('Viewer application has been disposed.');
    }

    const displaySize = resolveDisplayImageSize(
      activeSession.decoded.width,
      activeSession.decoded.height,
      renderState.displaySelection
    );
    const scaledImageSize = !screenshotRegion && options.outputScale !== undefined && options.outputScale !== 1
      ? resolveScaledImageExportSize(displaySize.width, displaySize.height, options.outputScale)
      : null;
    const requestedWidth = screenshotRegion?.outputWidth ?? scaledImageSize?.width ?? displaySize.width;
    const requestedHeight = screenshotRegion?.outputHeight ?? scaledImageSize?.height ?? displaySize.height;
    const outputSize = options.previewMaxLongestEdge
      ? resolveBoundedImageExportSize(requestedWidth, requestedHeight, options.previewMaxLongestEdge)
      : screenshotRegion || scaledImageSize
        ? { width: requestedWidth, height: requestedHeight }
        : null;

    const renderer = getRenderer();
    if (screenshotRegion?.coordinateSpace === 'viewport' && renderState.viewerMode === 'panorama') {
      await renderer.preparePanoramaPrograms(renderState, options.signal);
      assertActiveSessionCurrent(core.getState(), activeSession, options.signal);
      if (isDisposed()) {
        throw createAbortError('Viewer application has been disposed.');
      }
      // Rendering can change the shared GL source and palette while compilation
      // is pending. Restore the export snapshot immediately before readback.
      const colormapLut = selectActiveColormapLut(state);
      if (colormapLut) {
        renderer.setColormapTexture(colormapLut.entryCount, colormapLut.rgba8);
      } else {
        renderer.clearColormapTexture();
      }
      getRenderCache().prepareActiveSession(activeSession, renderState);
      assertActiveSessionCurrent(core.getState(), activeSession, options.signal);
    }

    return renderer.readExportPixels({
      state: renderState,
      sourceWidth: displaySize.width,
      sourceHeight: displaySize.height,
      ...(screenshotRegion ? {
        screenshot: cloneScreenshotRegionCrop(screenshotRegion)
      } : {}),
      ...(outputSize ? {
        outputWidth: outputSize.width,
        outputHeight: outputSize.height
      } : {})
    });
  };
}

export async function handleExportImage(
  request: ExportImageRequest,
  {
    core,
    resolveImageExportPixels,
    exportSink = BROWSER_EXPORT_SINK,
    isDisposed
  }: ExportImageActionDependencies,
  onProgress?: ExportProgressReporter
): Promise<ExportSaveResult> {
  if (isDisposed()) {
    throw createAbortError('Viewer application has been disposed.');
  }

  try {
    emitSingleExportProgress(onProgress, request, 'preparing');
    const stateSnapshot = core.getState();
    const sourceSession = selectActiveSession(stateSnapshot);
    emitSingleExportProgress(onProgress, request, 'rendering');
    const pixels = await resolveImageExportPixels(request);
    if (sourceSession) {
      assertActiveSessionCurrent(core.getState(), sourceSession);
    }
    emitSingleExportProgress(onProgress, request, 'encoding');
    const pngBytes = await encodePngOffMainThread(pixels, {
      compressionLevel: request.pngCompressionLevel
    });
    if (sourceSession) {
      assertActiveSessionCurrent(core.getState(), sourceSession);
    }
    if (isDisposed()) {
      throw createAbortError('Viewer application has been disposed.');
    }
    emitSingleExportProgress(onProgress, request, 'packaging', 1);
    if (sourceSession && request.mode === 'screenshot' && request.includeReproductionMetadata) {
      const jsonFilename = buildReproductionMetadataFilename(request.filename);
      const metadata = buildScreenshotReproductionMetadata({
        includeSourceLocation: request.includeSourceLocation,
        pngFilename: request.filename,
        jsonFilename,
        pngCompressionLevel: request.pngCompressionLevel,
        region: request,
        session: sourceSession,
        renderState: mergeRenderState(stateSnapshot.sessionState, stateSnapshot.interactionState, {
          maskInvalidStokesVectors: stateSnapshot.maskInvalidStokesVectors,
          spectralRgbGroupingEnabled: stateSnapshot.spectralRgbGroupingEnabled,
          channelRecognitionSettings: stateSnapshot.channelRecognitionSettings,
          channelRecognitionNameRules: stateSnapshot.channelRecognitionNameRules,
          invalidValueWarningEnabled: stateSnapshot.invalidValueWarningEnabled
        })
      });
      const zipBytes = await zipFilesOffMainThread({
        [request.filename]: pngBytes,
        [jsonFilename]: createJsonBytes(metadata)
      }, { pngCompressionLevel: request.pngCompressionLevel });
      assertActiveSessionCurrent(core.getState(), sourceSession);
      if (isDisposed()) {
        throw createAbortError('Viewer application has been disposed.');
      }
      return await exportSink.saveBlob(createBlobFromBytes(zipBytes, 'application/zip'), {
        filename: buildScreenshotMetadataBundleFilename(request.filename),
        title: 'Export Screenshot Metadata',
        extensions: ['zip']
      });
    } else {
      return await exportSink.saveBlob(createBlobFromBytes(pngBytes, 'image/png'), {
        filename: request.filename,
        title: request.mode === 'comparison' ? 'Export Comparison' : 'Export Image',
        extensions: ['png']
      });
    }
  } catch (error) {
    if (isDisposed()) {
      throw error instanceof Error ? error : createAbortError('Viewer application has been disposed.');
    }

    if (isAbortError(error)) {
      throw error;
    }

    const { message } = presentDesktopError(error, 'Export failed.');
    core.dispatch({ type: 'errorSet', message });
    throw new Error(message);
  }
}

export async function handleCopyImageToClipboard({
  core,
  resolveImageExportPixels,
  exportSink = BROWSER_EXPORT_SINK,
  isDisposed
}: ExportImageActionDependencies, scale: CopyImageScale = 1): Promise<void> {
  if (isDisposed()) {
    throw createAbortError('Viewer application has been disposed.');
  }

  try {
    exportSink.validateCopyPngBlob?.();

    const stateSnapshot = core.getState();
    const sourceSession = selectActiveSession(stateSnapshot);
    const pixels = await resolveImageExportPixels(
      { mode: 'image' },
      scale === 1 ? undefined : { outputScale: scale }
    );
    if (sourceSession) {
      assertActiveSessionCurrent(core.getState(), sourceSession);
    }
    const pngBytes = await encodePngOffMainThread(pixels);
    if (isDisposed()) {
      throw createAbortError('Viewer application has been disposed.');
    }
    if (sourceSession) {
      assertActiveSessionCurrent(core.getState(), sourceSession);
    }
    await exportSink.copyPngBlob(createBlobFromBytes(pngBytes, 'image/png'));
    if (sourceSession) {
      assertActiveSessionCurrent(core.getState(), sourceSession);
    }
  } catch (error) {
    if (isDisposed()) {
      throw error instanceof Error ? error : createAbortError('Viewer application has been disposed.');
    }

    if (isAbortError(error)) {
      throw error;
    }

    const { message } = presentDesktopError(error, 'Copy image failed.');
    core.dispatch({ type: 'errorSet', message });
    throw new Error(message);
  }
}

export async function handleExportScreenshotRegions(
  request: ExportScreenshotRegionsRequest,
  {
    core,
    resolveImageExportPixels,
    exportSink = BROWSER_EXPORT_SINK,
    isDisposed
  }: ExportImageActionDependencies,
  onProgress?: ExportProgressReporter
): Promise<ExportSaveResult> {
  if (isDisposed()) {
    throw createAbortError('Viewer application has been disposed.');
  }

  try {
    if (request.format !== 'png-zip' || request.mode !== 'screenshot-regions') {
      throw new Error('Unsupported screenshot regions export format.');
    }
    if (request.regions.length === 0) {
      throw new Error('Select at least one screenshot region.');
    }

    const stateSnapshot = core.getState();
    const sourceSession = selectActiveSession(stateSnapshot);
    if (!sourceSession) {
      throw new Error('No image is active.');
    }

    const usedFilenames = new Map<string, number>();
    const files: Record<string, Uint8Array> = {};
    onProgress?.({
      completed: 0,
      total: request.regions.length,
      stage: 'preparing'
    });

    for (const [regionEntryIndex, region] of request.regions.entries()) {
      if (isDisposed()) {
        throw createAbortError('Viewer application has been disposed.');
      }

      const outputFilename = buildScreenshotRegionOutputFilename(
        request.baseFilename,
        region.index,
        region.count,
        usedFilenames
      );
      const regionRequest: ExportImageRequest = {
        filename: outputFilename,
        format: 'png',
        mode: 'screenshot',
        ...cloneScreenshotRegionCrop(region),
        outputWidth: region.outputWidth,
        outputHeight: region.outputHeight,
        pngCompressionLevel: request.pngCompressionLevel
      };

      onProgress?.({
        completed: regionEntryIndex,
        total: request.regions.length,
        stage: 'rendering',
        currentFilename: outputFilename
      });
      const pixels = await resolveImageExportPixels(regionRequest);
      assertActiveSessionCurrent(core.getState(), sourceSession);
      onProgress?.({
        completed: regionEntryIndex,
        total: request.regions.length,
        stage: 'encoding',
        currentFilename: outputFilename
      });
      const pngBytes = await encodePngOffMainThread(pixels, {
        compressionLevel: request.pngCompressionLevel
      });
      assertActiveSessionCurrent(core.getState(), sourceSession);
      files[outputFilename] = pngBytes;

      if (request.includeReproductionMetadata) {
        const jsonFilename = buildReproductionMetadataFilename(outputFilename);
        const metadata = buildScreenshotReproductionMetadata({
          includeSourceLocation: request.includeSourceLocation,
          pngFilename: outputFilename,
          jsonFilename,
          pngCompressionLevel: request.pngCompressionLevel,
          region,
          session: sourceSession,
          renderState: mergeRenderState(stateSnapshot.sessionState, stateSnapshot.interactionState, {
            maskInvalidStokesVectors: stateSnapshot.maskInvalidStokesVectors,
            spectralRgbGroupingEnabled: stateSnapshot.spectralRgbGroupingEnabled,
            channelRecognitionSettings: stateSnapshot.channelRecognitionSettings,
            channelRecognitionNameRules: stateSnapshot.channelRecognitionNameRules,
            invalidValueWarningEnabled: stateSnapshot.invalidValueWarningEnabled
          }),
          batch: {
            archiveFilename: request.archiveFilename,
            sessionId: sourceSession.id,
            channelLabel: 'Current Display',
            outputFilename,
            regionIndex: region.index,
            regionLabel: region.label,
            regionCount: region.count
          }
        });
        files[jsonFilename] = createJsonBytes(metadata);
      }

      onProgress?.({
        completed: regionEntryIndex + 1,
        total: request.regions.length,
        stage: 'encoding'
      });
    }

    onProgress?.({
      completed: request.regions.length,
      total: request.regions.length,
      stage: 'packaging'
    });
    const zipBytes = await zipFilesOffMainThread(files, { pngCompressionLevel: request.pngCompressionLevel });
    assertActiveSessionCurrent(core.getState(), sourceSession);
    if (isDisposed()) {
      throw createAbortError('Viewer application has been disposed.');
    }
    return await exportSink.saveBlob(createBlobFromBytes(zipBytes, 'application/zip'), {
      filename: request.archiveFilename,
      title: 'Export Screenshot Regions',
      extensions: ['zip']
    });
  } catch (error) {
    if (isDisposed()) {
      throw error instanceof Error ? error : createAbortError('Viewer application has been disposed.');
    }

    if (isAbortError(error)) {
      throw error;
    }

    const { message } = presentDesktopError(error, 'Screenshot regions export failed.');
    core.dispatch({ type: 'errorSet', message });
    throw new Error(message);
  }
}

export async function handleExportImageBatch(
  request: ExportImageBatchRequest,
  signal: AbortSignal,
  {
    core,
    getRenderCache,
    getRenderer,
    exportSink = BROWSER_EXPORT_SINK,
    isDisposed
  }: ExportImageBatchActionDependencies,
  onProgress?: ExportProgressReporter
): Promise<ExportSaveResult> {
  if (isDisposed()) {
    throw createAbortError('Viewer application has been disposed.');
  }

  const renderCache = getRenderCache();
  const renderer = getRenderer();
  const stateSnapshot = core.getState();
  const lutCache = new Map<string, ColormapLut>();
  const exportAbortController = new AbortController();
  const abortExportWork = () => {
    exportAbortController.abort(signal.reason instanceof Error
      ? signal.reason
      : createAbortError('Batch export cancelled.'));
  };
  if (signal.aborted) {
    abortExportWork();
  } else {
    signal.addEventListener('abort', abortExportWork, { once: true });
  }
  const exportSignal = exportAbortController.signal;
  const pendingEncodes: PendingBatchEncode[] = [];

  try {
    if (request.format !== 'png-zip') {
      throw new Error('Unsupported batch export format.');
    }
    if (request.entries.length === 0) {
      throw new Error('Select at least one image.');
    }

    const files: Record<string, Uint8Array> = {};
    let completedEntries = 0;
    onProgress?.({
      completed: 0,
      total: request.entries.length,
      stage: 'preparing'
    });

    for (const [entryIndex, entry] of request.entries.entries()) {
      throwIfAborted(exportSignal, 'Batch export cancelled.');
      if (isDisposed()) {
        throw createAbortError('Viewer application has been disposed.');
      }

      const session = stateSnapshot.sessions.find((item) => item.id === entry.sessionId) ?? null;
      if (!session) {
        throw new Error(`Image is no longer open: ${entry.sessionId}`);
      }

      onProgress?.({
        completed: completedEntries,
        total: request.entries.length,
        stage: 'rendering',
        currentFilename: entry.outputFilename
      });
      const result = await resolveBatchEntryExportResult({
        entry,
        session,
        appState: stateSnapshot,
        getCurrentState: () => core.getState(),
        renderCache,
        renderer,
        lutCache,
        signal: exportSignal,
        isDisposed,
        abortMessage: 'Batch export cancelled.'
      });
      onProgress?.({
        completed: completedEntries,
        total: request.entries.length,
        stage: 'encoding',
        currentFilename: entry.outputFilename
      });
      pendingEncodes.push({
        entryIndex,
        entry,
        session,
        renderState: result.renderState,
        pngBytes: encodePngOffMainThread(result.pixels, {
          compressionLevel: request.pngCompressionLevel,
          signal: exportSignal
        })
      });

      while (pendingEncodes.length >= BATCH_EXPORT_ENCODE_BACKLOG) {
        completedEntries = await commitNextBatchEncode({
          pendingEncodes,
          files,
          request,
          core,
          signal: exportSignal,
          completedEntries,
          onProgress
        });
      }
    }

    while (pendingEncodes.length > 0) {
      completedEntries = await commitNextBatchEncode({
        pendingEncodes,
        files,
        request,
        core,
        signal: exportSignal,
        completedEntries,
        onProgress
      });
    }

    onProgress?.({
      completed: request.entries.length,
      total: request.entries.length,
      stage: 'packaging'
    });
    const zipBytes = await zipFilesOffMainThread(files, {
      pngCompressionLevel: request.pngCompressionLevel,
      signal: exportSignal
    });
    const zipBlob = createBlobFromBytes(zipBytes, 'application/zip');
    if (isDisposed()) {
      throw createAbortError('Viewer application has been disposed.');
    }
    return await exportSink.saveBlob(zipBlob, {
      filename: request.archiveFilename,
      title: 'Export Batch',
      extensions: ['zip']
    });
  } catch (error) {
    if (!exportSignal.aborted) {
      exportAbortController.abort(createAbortError('Batch export cancelled.'));
    }
    await Promise.allSettled(pendingEncodes.map((entry) => entry.pngBytes));

    if (isDisposed()) {
      throw error instanceof Error ? error : createAbortError('Viewer application has been disposed.');
    }

    if (signal.aborted || isAbortError(error)) {
      throw error instanceof Error ? error : createAbortError('Batch export cancelled.');
    }

    const { message } = presentDesktopError(error, 'Batch export failed.');
    core.dispatch({ type: 'errorSet', message });
    throw new Error(message);
  } finally {
    signal.removeEventListener('abort', abortExportWork);
    if (!isDisposed()) {
      restoreActiveRendererBinding(core, renderCache, renderer);
    }
  }
}

export async function resolveExportImageBatchPreviewPixels(
  request: ExportImageBatchPreviewRequest,
  signal: AbortSignal,
  {
    core,
    getRenderCache,
    getRenderer,
    isDisposed,
    previewMaxLongestEdge
  }: ExportImageBatchPreviewActionDependencies
): Promise<ExportImagePixels> {
  if (isDisposed()) {
    throw createAbortError('Viewer application has been disposed.');
  }

  const renderCache = getRenderCache();
  const stateSnapshot = core.getState();
  const lutCache = new Map<string, ColormapLut>();

  try {
    throwIfAborted(signal, 'Batch export preview cancelled.');
    if (isDisposed()) {
      throw createAbortError('Viewer application has been disposed.');
    }

    const session = stateSnapshot.sessions.find((item) => item.id === request.sessionId) ?? null;
    if (!session) {
      throw new Error(`Image is no longer open: ${request.sessionId}`);
    }

    const pixels = await resolveBatchEntryPreviewPixels({
      entry: request,
      session,
      appState: stateSnapshot,
      getCurrentState: () => core.getState(),
      renderCache,
      renderer: getRenderer(),
      lutCache,
      signal,
      isDisposed,
      previewMaxLongestEdge,
      abortMessage: 'Batch export preview cancelled.'
    });
    if (isDisposed()) {
      throw createAbortError('Viewer application has been disposed.');
    }

    return pixels;
  } catch (error) {
    if (isDisposed()) {
      throw error instanceof Error ? error : createAbortError('Viewer application has been disposed.');
    }

    if (signal.aborted) {
      throw error instanceof Error ? error : createAbortError('Batch export preview cancelled.');
    }

    throw error instanceof Error ? error : new Error('Batch export preview failed.');
  } finally {
    if (request.mode === 'screenshot' && !isDisposed()) {
      restoreActiveRendererBinding(core, renderCache, getRenderer());
    }
  }
}

async function commitNextBatchEncode({
  pendingEncodes,
  files,
  request,
  core,
  signal,
  completedEntries,
  onProgress
}: {
  pendingEncodes: PendingBatchEncode[];
  files: Record<string, Uint8Array>;
  request: ExportImageBatchRequest;
  core: ViewerAppCore;
  signal: AbortSignal;
  completedEntries: number;
  onProgress?: ExportProgressReporter;
}): Promise<number> {
  const pending = pendingEncodes.shift();
  if (!pending) {
    return completedEntries;
  }

  const pngBytes = await pending.pngBytes;
  throwIfAborted(signal, 'Batch export cancelled.');
  assertSessionCurrent(core.getState(), pending.session, signal);
  files[pending.entry.outputFilename] = pngBytes;

  if (request.includeReproductionMetadata && pending.entry.mode === 'screenshot') {
    const jsonFilename = buildReproductionMetadataFilename(pending.entry.outputFilename);
    const metadata = buildScreenshotReproductionMetadata({
      includeSourceLocation: request.includeSourceLocation,
      pngFilename: pending.entry.outputFilename,
      jsonFilename,
      pngCompressionLevel: request.pngCompressionLevel,
      region: pending.entry,
      session: pending.session,
      renderState: pending.renderState,
      batch: {
        archiveFilename: request.archiveFilename,
        sessionId: pending.entry.sessionId,
        channelLabel: pending.entry.channelLabel,
        outputFilename: pending.entry.outputFilename,
        ...(pending.entry.screenshotRegionIndex !== undefined
          ? {
            regionIndex: pending.entry.screenshotRegionIndex,
            regionLabel: pending.entry.screenshotRegionLabel,
            regionCount: pending.entry.screenshotRegionCount
          }
          : {})
      }
    });
    files[jsonFilename] = createJsonBytes(metadata);
  }

  const nextCompletedEntries = completedEntries + 1;
  onProgress?.({
    completed: nextCompletedEntries,
    total: request.entries.length,
    stage: 'encoding'
  });
  throwIfAborted(signal, 'Batch export cancelled.');
  assertSessionCurrent(core.getState(), pending.session, signal);
  return nextCompletedEntries;
}

export async function handleExportColormap(
  request: ExportColormapRequest,
  {
    core,
    resolveColormapExportPixels,
    exportSink = BROWSER_EXPORT_SINK,
    isDisposed
  }: ExportColormapActionDependencies
): Promise<ExportSaveResult> {
  if (isDisposed()) {
    throw createAbortError('Viewer application has been disposed.');
  }

  try {
    const pixels = await resolveColormapExportPixels(request);
    const pngBytes = await encodePngOffMainThread(pixels, {
      compressionLevel: request.pngCompressionLevel
    });
    if (isDisposed()) {
      throw createAbortError('Viewer application has been disposed.');
    }

    return await exportSink.saveBlob(createBlobFromBytes(pngBytes, 'image/png'), {
      filename: request.filename,
      title: 'Export Colormap',
      extensions: ['png']
    });
  } catch (error) {
    if (isDisposed()) {
      throw error instanceof Error ? error : createAbortError('Viewer application has been disposed.');
    }

    const { message } = presentDesktopError(error, 'Export failed.');
    core.dispatch({ type: 'errorSet', message });
    throw new Error(message);
  }
}

async function resolveBatchEntryExportResult({
  entry,
  session,
  appState,
  getCurrentState,
  renderCache,
  renderer,
  lutCache,
  signal,
  isDisposed,
  previewMaxLongestEdge,
  rangeStrategy = 'exact',
  abortMessage
}: {
  entry: ExportImageBatchPreviewRequest;
  session: OpenedImageSession;
  appState: ViewerAppState;
  getCurrentState: ViewerStateProvider;
  renderCache: RenderCacheService;
  renderer: WebGlExrRenderer;
  lutCache: Map<string, ColormapLut>;
  signal: AbortSignal;
  isDisposed: () => boolean;
  previewMaxLongestEdge?: number;
  rangeStrategy?: BatchPreviewRangeStrategy;
  abortMessage: string;
}): Promise<{ pixels: ExportImagePixels; renderState: ViewerState }> {
  const exportState = await resolveBatchEntryExportState({
    entry,
    session,
    appState,
    renderCache,
    lutCache,
    signal,
    rangeStrategy
  });
  assertSessionCurrent(getCurrentState(), session, signal);
  if (exportState.lut) {
    renderer.setColormapTexture(exportState.lut.entryCount, exportState.lut.rgba8);
  } else {
    renderer.clearColormapTexture();
  }

  assertSessionCurrent(getCurrentState(), session, signal);
  const screenshotRegion = entry.mode === 'screenshot' ? entry : null;
  const displaySize = resolveDisplayImageSize(session.decoded.width, session.decoded.height, exportState.state.displaySelection);
  const requestedWidth = screenshotRegion?.outputWidth ?? displaySize.width;
  const requestedHeight = screenshotRegion?.outputHeight ?? displaySize.height;
  const outputSize = previewMaxLongestEdge
    ? resolveBoundedImageExportSize(requestedWidth, requestedHeight, previewMaxLongestEdge)
    : screenshotRegion
      ? { width: requestedWidth, height: requestedHeight }
      : null;
  const renderState = screenshotRegion
    ? {
      ...mergeRenderState(exportState.state, createInteractionState(exportState.state), {
        maskInvalidStokesVectors: appState.maskInvalidStokesVectors,
        spectralRgbGroupingEnabled: appState.spectralRgbGroupingEnabled,
        channelRecognitionSettings: appState.channelRecognitionSettings,
        channelRecognitionNameRules: appState.channelRecognitionNameRules,
        invalidValueWarningEnabled: appState.invalidValueWarningEnabled
      }),
      viewerMode: appState.sessionState.viewerMode,
      ...appState.interactionState.view
    }
    : mergeRenderState(exportState.state, createInteractionState(exportState.state), {
      maskInvalidStokesVectors: appState.maskInvalidStokesVectors,
      spectralRgbGroupingEnabled: appState.spectralRgbGroupingEnabled,
      channelRecognitionSettings: appState.channelRecognitionSettings,
      channelRecognitionNameRules: appState.channelRecognitionNameRules,
      invalidValueWarningEnabled: appState.invalidValueWarningEnabled
    });

  renderCache.prepareActiveSession(session, renderState);
  throwIfAborted(signal, abortMessage);
  assertSessionCurrent(getCurrentState(), session, signal);

  if (screenshotRegion?.coordinateSpace === 'viewport' && renderState.viewerMode === 'panorama') {
    await renderer.preparePanoramaPrograms(renderState, signal);
    throwIfAborted(signal, abortMessage);
    assertSessionCurrent(getCurrentState(), session, signal);
    if (isDisposed()) {
      throw createAbortError('Viewer application has been disposed.');
    }
    if (exportState.lut) {
      renderer.setColormapTexture(exportState.lut.entryCount, exportState.lut.rgba8);
    } else {
      renderer.clearColormapTexture();
    }
    renderCache.prepareActiveSession(session, renderState);
    throwIfAborted(signal, abortMessage);
    assertSessionCurrent(getCurrentState(), session, signal);
  }

  const pixels = renderer.readExportPixels({
    state: renderState,
    sourceWidth: displaySize.width,
    sourceHeight: displaySize.height,
    ...(screenshotRegion ? {
      screenshot: cloneScreenshotRegionCrop(screenshotRegion)
    } : {}),
    ...(outputSize ? {
      outputWidth: outputSize.width,
      outputHeight: outputSize.height
    } : {})
  });
  throwIfAborted(signal, abortMessage);
  assertSessionCurrent(getCurrentState(), session, signal);
  return { pixels, renderState };
}

async function resolveBatchEntryPreviewPixels({
  entry,
  session,
  appState,
  getCurrentState,
  renderCache,
  renderer,
  lutCache,
  signal,
  isDisposed,
  previewMaxLongestEdge,
  abortMessage
}: {
  entry: ExportImageBatchPreviewRequest;
  session: OpenedImageSession;
  appState: ViewerAppState;
  getCurrentState: ViewerStateProvider;
  renderCache: RenderCacheService;
  renderer: WebGlExrRenderer;
  lutCache: Map<string, ColormapLut>;
  signal: AbortSignal;
  isDisposed: () => boolean;
  previewMaxLongestEdge: number;
  abortMessage: string;
}): Promise<ExportImagePixels> {
  if (entry.mode === 'screenshot') {
    const result = await resolveBatchEntryExportResult({
      entry,
      session,
      appState,
      getCurrentState,
      renderCache,
      renderer,
      lutCache,
      signal,
      isDisposed,
      previewMaxLongestEdge,
      rangeStrategy: 'sampledPreview',
      abortMessage
    });
    return result.pixels;
  }

  const exportState = await resolveBatchEntryExportState({
    entry,
    session,
    appState,
    renderCache,
    lutCache,
    signal,
    rangeStrategy: 'sampledPreview'
  });
  throwIfAborted(signal, abortMessage);
  assertSessionCurrent(getCurrentState(), session, signal);

  const layer = session.decoded.layers[exportState.state.activeLayer] ?? null;
  if (!layer) {
    throw new Error(`Channel is not available for ${session.displayName}: ${entry.channelLabel}`);
  }

  const pixels = buildDisplaySelectionThumbnailPixels(
    layer,
    session.decoded.width,
    session.decoded.height,
    exportState.state,
    exportState.state.displaySelection,
    previewMaxLongestEdge,
    {
      visualizationMode: exportState.state.visualizationMode,
      colormapRange: exportState.state.colormapRange,
      colormapLut: exportState.lut,
      colormapExposureEv: exportState.state.colormapExposureEv,
      colormapGamma: exportState.state.colormapGamma,
      colormapZeroCentered: exportState.state.colormapZeroCentered,
      colormapReversed: exportState.state.colormapReversed,
      stokesDegreeModulation: exportState.state.stokesDegreeModulation,
      stokesAolpDegreeModulationMode: exportState.state.stokesAolpDegreeModulationMode,
      stokesAolpDegreeModulationGamma: exportState.state.stokesAolpDegreeModulationGamma,
      maskInvalidStokesVectors: appState.maskInvalidStokesVectors,
      spectralRgbGroupingEnabled: appState.spectralRgbGroupingEnabled
    },
    {
      maskInvalidStokesVectors: appState.maskInvalidStokesVectors,
      spectralRgbGroupingEnabled: appState.spectralRgbGroupingEnabled,
      channelRecognitionSettings: appState.channelRecognitionSettings,
      channelRecognitionNameRules: appState.channelRecognitionNameRules
    }
  );
  throwIfAborted(signal, abortMessage);
  assertSessionCurrent(getCurrentState(), session, signal);
  return pixels;
}

async function resolveBatchEntryExportState({
  entry,
  session,
  appState,
  renderCache,
  lutCache,
  signal,
  rangeStrategy = 'exact'
}: {
  entry: ExportImageBatchPreviewRequest;
  session: OpenedImageSession;
  appState: ViewerAppState;
  renderCache: RenderCacheService;
  lutCache: Map<string, ColormapLut>;
  signal: AbortSignal;
  rangeStrategy?: BatchPreviewRangeStrategy;
}): Promise<{ state: ViewerSessionState; lut: ColormapLut | null }> {
  const selection = cloneDisplaySelection(entry.displaySelection);
  const layer = session.decoded.layers[entry.activeLayer] ?? null;
  if (!selection || !layer) {
    throw new Error(`Channel is not available for ${session.displayName}: ${entry.channelLabel}`);
  }

  const baseState = session.id === appState.activeSessionId ? appState.sessionState : session.state;
  const currentState = appState.sessionState;
  const stokesDefault = isStokesSelection(selection)
    ? getStokesDisplayColormapDefault(selection, appState.stokesColormapDefaults)
    : null;
  const entryVisualization = resolveBatchEntryVisualizationState(appState, session.id, baseState);

  let visualizationMode = entryVisualization.visualizationMode;
  let activeColormapId = entryVisualization.activeColormapId;
  let colormapExposureEv = entryVisualization.colormapExposureEv;
  let colormapGamma = entryVisualization.colormapGamma;
  let colormapRange = cloneDisplayLuminanceRange(entryVisualization.colormapRange);
  let colormapRangeMode = entryVisualization.colormapRangeMode;
  let colormapZeroCentered = entryVisualization.colormapZeroCentered;
  let colormapReversed = entryVisualization.colormapReversed;
  const stokesDegreeModulation = { ...currentState.stokesDegreeModulation };
  let stokesAolpDegreeModulationMode = currentState.stokesAolpDegreeModulationMode;

  if (stokesDefault) {
    if (!appState.colormapRegistry) {
      throw new Error('No colormaps are available.');
    }

    const stokesColormapId = findColormapIdByLabel(appState.colormapRegistry, stokesDefault.colormapLabel);
    if (!stokesColormapId) {
      throw new Error(`Required colormap not found: ${stokesDefault.colormapLabel}`);
    }

    visualizationMode = 'colormap';
    activeColormapId = stokesColormapId;
    colormapExposureEv = 0;
    colormapGamma = 1;
    colormapRange = cloneDisplayLuminanceRange(stokesDefault.range);
    colormapRangeMode = 'oneTime';
    colormapZeroCentered = stokesDefault.zeroCentered;
    colormapReversed = false;
    if (isStokesSelection(selection) && isStokesDegreeModulationParameter(selection.parameter) && stokesDefault.modulation) {
      stokesDegreeModulation[selection.parameter] = stokesDefault.modulation.enabled;
      if (selection.parameter === 'aolp') {
        stokesAolpDegreeModulationMode = stokesDefault.modulation.aolpMode ?? 'value';
      }
    }
  } else if (visualizationMode === 'colormap' && colormapRangeMode === 'alwaysAuto') {
    const rangeState = {
      activeLayer: entry.activeLayer,
      displaySelection: selection,
      visualizationMode,
      maskInvalidStokesVectors: appState.maskInvalidStokesVectors,
      spectralRgbGroupingEnabled: appState.spectralRgbGroupingEnabled,
      channelRecognitionSettings: appState.channelRecognitionSettings,
      channelRecognitionNameRules: appState.channelRecognitionNameRules
    };
    const displayLuminanceRange = rangeStrategy === 'sampledPreview'
      ? resolvePreviewDisplayLuminanceRange(renderCache, session, layer, rangeState)
      : renderCache.resolveDisplayLuminanceRange(session, rangeState);
    colormapRange = resolveColormapAutoRange(selection, displayLuminanceRange, colormapZeroCentered);
  }

  const exportState: ViewerSessionState = {
    ...baseState,
    activeLayer: entry.activeLayer,
    displaySelection: selection,
    exposureEv: currentState.exposureEv,
    displayGamma: currentState.displayGamma,
    viewerMode: 'image',
    visualizationMode,
    activeColormapId,
    colormapExposureEv,
    colormapGamma,
    colormapRange,
    colormapRangeMode,
    colormapZeroCentered,
    colormapReversed,
    stokesDegreeModulation,
    stokesAolpDegreeModulationMode,
    stokesAolpDegreeModulationGamma: currentState.stokesAolpDegreeModulationGamma,
    lockedPixel: null,
    roi: null
  };

  if (visualizationMode === 'colormap' && !activeColormapId) {
    throw new Error('No colormap palette is selected.');
  }

  const lut = visualizationMode === 'colormap' && activeColormapId
    ? await resolveBatchExportColormapLut(appState, activeColormapId, lutCache, signal)
    : null;

  return { state: exportState, lut };
}

function resolvePreviewDisplayLuminanceRange(
  renderCache: RenderCacheService,
  session: OpenedImageSession,
  layer: DecodedLayer,
  state: {
    activeLayer: number;
    displaySelection: ViewerSessionState['displaySelection'];
    visualizationMode: VisualizationMode;
    maskInvalidStokesVectors?: boolean;
    spectralRgbGroupingEnabled?: boolean;
    channelRecognitionSettings?: ChannelRecognitionSettings;
    channelRecognitionNameRules?: ChannelRecognitionNameRules;
  }
): DisplayLuminanceRange | null {
  const cachedRange = renderCache.getCachedLuminanceRange(session.id, state);
  if (cachedRange) {
    return cachedRange;
  }

  return computeSampledDisplayLuminanceRange(
    layer,
    session.decoded.width,
    session.decoded.height,
    state.displaySelection,
    state.visualizationMode,
    {
      maskInvalidStokesVectors: state.maskInvalidStokesVectors,
      spectralRgbGroupingEnabled: state.spectralRgbGroupingEnabled,
      channelRecognitionNameRules: state.channelRecognitionNameRules
    }
  );
}

function computeSampledDisplayLuminanceRange(
  layer: DecodedLayer,
  width: number,
  height: number,
  selection: ViewerSessionState['displaySelection'],
  visualizationMode: VisualizationMode,
  options: {
    maskInvalidStokesVectors?: boolean;
    spectralRgbGroupingEnabled?: boolean;
    channelRecognitionNameRules?: ChannelRecognitionNameRules;
  } = {}
): DisplayLuminanceRange | null {
  const displaySize = resolveDisplayImageSize(width, height, selection);
  const pixelCount = Math.max(0, displaySize.width * displaySize.height);
  if (pixelCount === 0) {
    return null;
  }

  const evaluator = resolveDisplaySelectionEvaluator(layer, selection, visualizationMode, {
    maskInvalidStokesVectors: options.maskInvalidStokesVectors,
    spectralRgbGroupingEnabled: options.spectralRgbGroupingEnabled,
    channelRecognitionNameRules: options.channelRecognitionNameRules,
    sourceWidth: width,
    sourceHeight: height
  });
  const sample = createDisplayPixelValues();
  const sampleStep = Math.max(1, Math.ceil(pixelCount / PREVIEW_LUMINANCE_RANGE_MAX_SAMPLES));
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let finiteCount = 0;

  for (let pixelIndex = 0; pixelIndex < pixelCount; pixelIndex += sampleStep) {
    readDisplaySelectionPixelValuesAtIndex(evaluator, pixelIndex, sample);
    const luminance = computeRec709Luminance(sample.r, sample.g, sample.b);
    if (!Number.isFinite(luminance)) {
      continue;
    }

    finiteCount += 1;
    min = Math.min(min, luminance);
    max = Math.max(max, luminance);
  }

  return finiteCount > 0 ? { min, max } : null;
}

function resolveBatchEntryVisualizationState(
  appState: ViewerAppState,
  sessionId: string,
  baseState: ViewerSessionState
): BatchEntryVisualizationState {
  const source = isStokesSelection(baseState.displaySelection)
    ? appState.stokesDisplayRestoreStates[sessionId] ?? null
    : baseState;

  if (!source) {
    return {
      visualizationMode: 'rgb',
      activeColormapId: null,
      colormapExposureEv: 0,
      colormapGamma: 1,
      colormapRange: null,
      colormapRangeMode: 'alwaysAuto',
      colormapZeroCentered: false,
      colormapReversed: false
    };
  }

  return {
    visualizationMode: source.visualizationMode,
    activeColormapId: source.activeColormapId,
    colormapExposureEv: source.colormapExposureEv,
    colormapGamma: source.colormapGamma,
    colormapRange: cloneDisplayLuminanceRange(source.colormapRange),
    colormapRangeMode: source.colormapRangeMode,
    colormapZeroCentered: source.colormapZeroCentered,
    colormapReversed: source.colormapReversed
  };
}

async function resolveBatchExportColormapLut(
  appState: ViewerAppState,
  colormapId: string,
  lutCache: Map<string, ColormapLut>,
  signal: AbortSignal
): Promise<ColormapLut> {
  const cached = lutCache.get(colormapId);
  if (cached) {
    return cached;
  }

  const loadedLut = selectColormapLutById(appState, colormapId);
  if (loadedLut) {
    lutCache.set(colormapId, loadedLut);
    return loadedLut;
  }

  const registry = appState.colormapRegistry;
  if (!registry) {
    throw new Error('No colormaps are available.');
  }
  if (!getColormapAsset(registry, colormapId)) {
    throw new Error(`Unknown colormap: ${colormapId}`);
  }

  const lut = await loadColormapLut(registry, colormapId, signal);
  lutCache.set(colormapId, lut);
  return lut;
}

function restoreActiveRendererBinding(
  core: ViewerAppCore,
  renderCache: RenderCacheService,
  renderer: WebGlExrRenderer
): void {
  const state = core.getState();
  const activeSession = selectActiveSession(state);
  if (!activeSession) {
    return;
  }

  if (state.viewerPaneLayout && !isSingleViewerPaneLayout(state.viewerPaneLayout)) {
    const { paneRenderSources } = createViewerRenderSnapshotSelector()(state);
    const panes = computeViewerPaneRects(state.viewerPaneLayout, renderer.getComparisonSize().viewport);
    renderPaneSources(renderer, renderCache, panes, paneRenderSources);
    return;
  }

  const activeColormapLut = selectActiveColormapLut(state);
  if (activeColormapLut) {
    renderer.setColormapTexture(activeColormapLut.entryCount, activeColormapLut.rgba8);
  } else {
    renderer.clearColormapTexture();
  }
  const renderState = mergeRenderState(state.sessionState, state.interactionState, {
    maskInvalidStokesVectors: state.maskInvalidStokesVectors,
    spectralRgbGroupingEnabled: state.spectralRgbGroupingEnabled,
    channelRecognitionSettings: state.channelRecognitionSettings,
    channelRecognitionNameRules: state.channelRecognitionNameRules,
    invalidValueWarningEnabled: state.invalidValueWarningEnabled
  });
  renderCache.prepareActiveSession(activeSession, renderState);
  renderer.renderImage(renderState);
}

function assertActiveSessionCurrent(
  state: ViewerAppState,
  session: OpenedImageSession,
  signal?: AbortSignal
): void {
  if (signal) {
    throwIfAborted(signal, 'Image export cancelled.');
  }

  const activeSession = selectActiveSession(state);
  if (!activeSession || activeSession.id !== session.id || activeSession.decoded !== session.decoded) {
    throw createAbortError('Active image changed before export finished.');
  }
}

function assertSessionCurrent(
  state: ViewerAppState,
  session: OpenedImageSession,
  signal?: AbortSignal
): void {
  if (signal) {
    throwIfAborted(signal, 'Export cancelled.');
  }

  const currentSession = state.sessions.find((item) => item.id === session.id) ?? null;
  if (!currentSession || currentSession.decoded !== session.decoded) {
    throw createAbortError('Image changed before export finished.');
  }
}

export function triggerBrowserDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.hidden = true;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 1000);
}

function createJsonBytes(metadata: ScreenshotReproductionMetadataV2): Uint8Array {
  const bytes = new TextEncoder().encode(serializeScreenshotReproductionMetadata(metadata));
  // fflate checks instanceof Uint8Array. TextEncoder can belong to a different realm.
  return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function createBlobFromBytes(bytes: Uint8Array, type: string): Blob {
  // Blob snapshots the supplied view, including its offset and length.
  const data = bytes.buffer instanceof ArrayBuffer
    ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    : new Uint8Array(bytes);
  return new Blob([data], { type });
}

function emitSingleExportProgress(
  onProgress: ExportProgressReporter | undefined,
  request: ExportImageRequest,
  stage: ExportProgressUpdate['stage'],
  completed = 0
): void {
  onProgress?.({
    completed,
    total: 1,
    stage,
    currentFilename: request.filename,
    indeterminate: true
  });
}

function buildScreenshotMetadataBundleFilename(pngFilename: string): string {
  return /\.png$/i.test(pngFilename)
    ? pngFilename.replace(/\.png$/i, '.zip')
    : `${pngFilename}.zip`;
}

function buildScreenshotRegionOutputFilename(
  baseFilename: string,
  regionIndex: number,
  regionCount: number,
  usedFilenames: Map<string, number>
): string {
  const screenshotFilename = /\.png$/i.test(baseFilename)
    ? baseFilename.replace(/\.png$/i, '-screenshot.png')
    : `${baseFilename}-screenshot.png`;
  const filename = regionCount <= 1
    ? screenshotFilename
    : screenshotFilename.replace(/\.png$/i, `.region-${String(regionIndex + 1).padStart(2, '0')}.png`);
  return uniquifyExportFilename(filename, usedFilenames);
}

function uniquifyExportFilename(filename: string, usedFilenames: Map<string, number>): string {
  const count = usedFilenames.get(filename) ?? 0;
  usedFilenames.set(filename, count + 1);
  if (count === 0) {
    return filename;
  }

  return filename.replace(/\.png$/i, ` (${count + 1}).png`);
}

export function resolveBoundedColormapExportSize(
  width: number,
  height: number,
  maxLongestEdge: number
): { width: number; height: number } {
  const longestEdge = Math.max(width, height);
  if (!Number.isFinite(maxLongestEdge) || maxLongestEdge <= 0 || longestEdge <= maxLongestEdge) {
    return { width, height };
  }

  const scale = maxLongestEdge / longestEdge;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale))
  };
}

export function resolveBoundedImageExportSize(
  width: number,
  height: number,
  maxLongestEdge: number
): { width: number; height: number } {
  return resolveBoundedColormapExportSize(width, height, maxLongestEdge);
}

function resolveScaledImageExportSize(
  width: number,
  height: number,
  scale: number
): { width: number; height: number } {
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new Error('Copy image scale must be positive.');
  }

  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale))
  };
}
