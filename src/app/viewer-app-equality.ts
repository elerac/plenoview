import { sameDisplayLuminanceRange } from '../colormap-range';
import { sameChannelRecognitionSettings } from '../channel-recognition-settings';
import { sameChannelRecognitionNameRules } from '../channel-recognition-name-rules';
import { sameDisplaySelection } from '../display-model';
import { normalizePathTracingMaxSamples } from '../path-tracing-settings';
import {
  DEFAULT_ENVIRONMENT_SPHERE_MATERIAL,
  sameEnvironmentSphereMaterial
} from '../environment-sphere-material';
import { sameImageRoi } from '../roi';
import type { ProbeColorPreview, ProbeDisplayValue } from '../probe';
import type { ExportImageBatchTarget, ImageStats, PixelSample, ViewerSessionState } from '../types';
import { samePixel, sameViewState } from '../view-state';
import type {
  ProbeReadoutModel,
  ImageStatsReadoutModel,
  RoiReadoutModel,
  SpectralPlotReadoutModel,
  StokesDegreeModulationControlModel,
  ViewerChannelThumbnailItem,
  ViewerDisplayRangeRequest,
  ViewerLayerOption,
  ViewerOpenedImageOption,
  ViewerResourceTarget,
  ViewerStateReadoutModel
} from './viewer-app-types';

export function sameViewerSessionState(a: ViewerSessionState, b: ViewerSessionState): boolean {
  return (
    a.exposureEv === b.exposureEv &&
    a.channelThumbnailExposureEv === b.channelThumbnailExposureEv &&
    a.displayGamma === b.displayGamma &&
    a.channelThumbnailDisplayGamma === b.channelThumbnailDisplayGamma &&
    a.viewerMode === b.viewerMode &&
    (a.panoramaDisplayMode ?? 'image') === (b.panoramaDisplayMode ?? 'image') &&
    (a.panoramaLightingMethod ?? 'pathTracing') ===
      (b.panoramaLightingMethod ?? 'pathTracing') &&
    normalizePathTracingMaxSamples(a.pathTracingMaxSamples) === normalizePathTracingMaxSamples(b.pathTracingMaxSamples) &&
    sameEnvironmentSphereMaterial(a.environmentSphereMaterial, b.environmentSphereMaterial) &&
    a.visualizationMode === b.visualizationMode &&
    a.activeColormapId === b.activeColormapId &&
    a.colormapExposureEv === b.colormapExposureEv &&
    a.colormapGamma === b.colormapGamma &&
    sameDisplayLuminanceRange(a.colormapRange, b.colormapRange) &&
    a.colormapRangeMode === b.colormapRangeMode &&
    a.colormapZeroCentered === b.colormapZeroCentered &&
    a.colormapReversed === b.colormapReversed &&
    a.stokesDegreeModulation.aolp === b.stokesDegreeModulation.aolp &&
    a.stokesDegreeModulation.cop === b.stokesDegreeModulation.cop &&
    a.stokesDegreeModulation.top === b.stokesDegreeModulation.top &&
    a.stokesAolpDegreeModulationMode === b.stokesAolpDegreeModulationMode &&
    a.stokesAolpDegreeModulationGamma === b.stokesAolpDegreeModulationGamma &&
    sameViewState(a, b) &&
    a.activeLayer === b.activeLayer &&
    sameDisplaySelection(a.displaySelection, b.displaySelection) &&
    a.depthChannel === b.depthChannel &&
    a.depthFocalLengthPx === b.depthFocalLengthPx &&
    a.depthPointSizePx === b.depthPointSizePx &&
    samePixel(a.lockedPixel, b.lockedPixel)
    && sameImageRoi(a.roi, b.roi)
  );
}

export function sameOpenedImageOptions(a: ViewerOpenedImageOption[], b: ViewerOpenedImageOption[]): boolean {
  if (a === b) {
    return true;
  }

  if (a.length !== b.length) {
    return false;
  }

  return a.every((item, index) => {
    const other = b[index];
    return Boolean(other)
      && item.id === other.id
      && item.label === other.label
      && item.displayNameIsCustom === other.displayNameIsCustom
      && item.sizeBytes === other.sizeBytes
      && item.sourceDetail === other.sourceDetail
      && sameMetadata(item.metadata, other.metadata)
      && item.thumbnailDataUrl === other.thumbnailDataUrl
      && item.thumbnailAspectRatio === other.thumbnailAspectRatio
      && item.thumbnailLoading === other.thumbnailLoading
      && item.selectable === other.selectable
      && item.loadStatus === other.loadStatus
      && item.statusText === other.statusText
      && item.retryable === other.retryable;
  });
}

export function sameLayerOptions(a: ViewerLayerOption[], b: ViewerLayerOption[]): boolean {
  if (a.length !== b.length) {
    return false;
  }

  return a.every((item, index) => {
    const other = b[index];
    return Boolean(other)
      && item.index === other.index
      && item.label === other.label
      && item.channelCount === other.channelCount;
  });
}

export function sameChannelThumbnailItems(a: ViewerChannelThumbnailItem[], b: ViewerChannelThumbnailItem[]): boolean {
  if (a.length !== b.length) {
    return false;
  }

  return a.every((item, index) => {
    const other = b[index];
    return Boolean(other)
      && item.value === other.value
      && item.selectionKey === other.selectionKey
      && item.recognitionKey === other.recognitionKey
      && item.mergedParentKey === other.mergedParentKey
      && sameDisplaySelection(item.selection, other.selection)
      && item.label === other.label
      && item.meta === other.meta
      && item.thumbnailDataUrl === other.thumbnailDataUrl
      && item.mergedOrder === other.mergedOrder
      && item.splitOrder === other.splitOrder
      && sameStringArray(item.splitChildKeys, other.splitChildKeys)
      && sameStringArray(item.swatches, other.swatches);
  });
}

export function sameColormapOptions(
  a: Array<{ id: string; label: string }>,
  b: Array<{ id: string; label: string }>
): boolean {
  if (a.length !== b.length) {
    return false;
  }

  return a.every((item, index) => item.id === b[index]?.id && item.label === b[index]?.label);
}

export function sameExportTarget(
  a: { filename: string } | null,
  b: { filename: string } | null
): boolean {
  if (!a && !b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }

  return a.filename === b.filename;
}

export function sameExportBatchTarget(
  a: ExportImageBatchTarget | null,
  b: ExportImageBatchTarget | null
): boolean {
  if (a === b) {
    return true;
  }

  if (!a || !b) {
    return false;
  }

  return (
    a.archiveFilename === b.archiveFilename &&
    a.activeSessionId === b.activeSessionId &&
    sameExportBatchFiles(a.files, b.files)
  );
}

export function sameStokesControl(
  a: StokesDegreeModulationControlModel | null,
  b: StokesDegreeModulationControlModel | null
): boolean {
  if (!a && !b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }

  return (
    a.label === b.label &&
    a.enabled === b.enabled &&
    a.showAolpMode === b.showAolpMode &&
    a.aolpMode === b.aolpMode &&
    a.aolpGamma === b.aolpGamma
  );
}

function sameExportBatchFiles(
  a: ExportImageBatchTarget['files'],
  b: ExportImageBatchTarget['files']
): boolean {
  if (a.length !== b.length) {
    return false;
  }

  return a.every((item, index) => {
    const other = b[index];
    return Boolean(other) &&
      item.sessionId === other.sessionId &&
      item.filename === other.filename &&
      item.label === other.label &&
      item.sourcePath === other.sourcePath &&
      item.activeLayer === other.activeLayer &&
      sameDisplaySelection(item.displaySelection, other.displaySelection) &&
      sameExportBatchChannels(item.channels, other.channels);
  });
}

function sameExportBatchChannels(
  a: ExportImageBatchTarget['files'][number]['channels'],
  b: ExportImageBatchTarget['files'][number]['channels']
): boolean {
  if (a === b) {
    return true;
  }

  if (a.length !== b.length) {
    return false;
  }

  return a.every((item, index) => {
    const other = b[index];
    return Boolean(other) &&
      item.value === other.value &&
      item.label === other.label &&
      item.selectionKey === other.selectionKey &&
      sameDisplaySelection(item.selection, other.selection) &&
      item.mergedOrder === other.mergedOrder &&
      item.splitOrder === other.splitOrder &&
      sameStringArray(item.swatches, other.swatches);
  });
}

export function sameMetadata(
  a: Array<{ key: string; value: string }> | null,
  b: Array<{ key: string; value: string }> | null
): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b || a.length !== b.length) {
    return false;
  }

  return a.every((item, index) => item.key === b[index]?.key && item.value === b[index]?.value);
}

export function sameProbeReadout(a: ProbeReadoutModel, b: ProbeReadoutModel): boolean {
  return (
    a.mode === b.mode &&
    samePixel(
      a.sample ? { ix: a.sample.x, iy: a.sample.y } : null,
      b.sample ? { ix: b.sample.x, iy: b.sample.y } : null
    ) &&
    samePixelSample(a.sample, b.sample) &&
    sameProbeColorPreview(a.colorPreview, b.colorPreview) &&
    sameImageSize(a.imageSize, b.imageSize)
  );
}

export function sameSpectralPlotReadout(
  a: SpectralPlotReadoutModel,
  b: SpectralPlotReadoutModel
): boolean {
  if (!a.visible && !b.visible) {
    return true;
  }

  return (
    a.visible === b.visible &&
    a.mode === b.mode &&
    sameSpectralPixel(a.pixel, b.pixel) &&
    sameImageSize(a.imageSize, b.imageSize) &&
    sameSpectralChannels(a.channels, b.channels) &&
    sameSpectralPlotPoints(a.points, b.points) &&
    sameSpectralYAxis(a.yAxis, b.yAxis)
  );
}

export function sameResourceTarget(a: ViewerResourceTarget | null, b: ViewerResourceTarget | null): boolean {
  if (!a && !b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }

  return (
    a.sessionId === b.sessionId &&
    a.activeLayer === b.activeLayer &&
    a.visualizationMode === b.visualizationMode &&
    a.maskInvalidStokesVectors === b.maskInvalidStokesVectors &&
    a.spectralRgbGroupingEnabled === b.spectralRgbGroupingEnabled &&
    sameChannelRecognitionSettings(a.channelRecognitionSettings, b.channelRecognitionSettings) &&
    sameChannelRecognitionNameRules(a.channelRecognitionNameRules, b.channelRecognitionNameRules) &&
    sameDisplaySelection(a.displaySelection, b.displaySelection) &&
    a.decodedRef === b.decodedRef
  );
}

export function sameRoiReadout(a: RoiReadoutModel, b: RoiReadoutModel): boolean {
  return sameImageRoi(a.roi, b.roi) && sameRoiStats(a.stats, b.stats);
}

export function sameViewerStateReadout(
  a: ViewerStateReadoutModel,
  b: ViewerStateReadoutModel
): boolean {
  return (
    a.hasActiveImage === b.hasActiveImage &&
    a.viewerMode === b.viewerMode &&
    (a.panoramaDisplayMode ?? 'image') === (b.panoramaDisplayMode ?? 'image') &&
    (a.panoramaLightingMethod ?? 'pathTracing') ===
      (b.panoramaLightingMethod ?? 'pathTracing') &&
    normalizePathTracingMaxSamples(a.pathTracingMaxSamples) === normalizePathTracingMaxSamples(b.pathTracingMaxSamples) &&
    sameEnvironmentSphereMaterial(
      a.environmentSphereMaterial ?? DEFAULT_ENVIRONMENT_SPHERE_MATERIAL,
      b.environmentSphereMaterial ?? DEFAULT_ENVIRONMENT_SPHERE_MATERIAL
    ) &&
    sameViewerStateReadoutView(a.view, b.view) &&
    sameDepthReadout(a.depth, b.depth)
  );
}

function sameViewerStateReadoutView(
  a: ViewerStateReadoutModel['view'],
  b: ViewerStateReadoutModel['view']
): boolean {
  return (
    a.zoom === b.zoom &&
    a.panX === b.panX &&
    a.panY === b.panY &&
    a.panoramaYawDeg === b.panoramaYawDeg &&
    a.panoramaPitchDeg === b.panoramaPitchDeg &&
    a.panoramaHfovDeg === b.panoramaHfovDeg &&
    (a.depthYawDeg ?? 0) === (b.depthYawDeg ?? 0) &&
    (a.depthPitchDeg ?? 0) === (b.depthPitchDeg ?? 0) &&
    (a.depthZoom ?? 1) === (b.depthZoom ?? 1) &&
    (a.depthTargetX ?? 0) === (b.depthTargetX ?? 0) &&
    (a.depthTargetY ?? 0) === (b.depthTargetY ?? 0) &&
    (a.depthTargetZ ?? 0) === (b.depthTargetZ ?? 0)
  );
}

function sameDepthReadout(
  a: ViewerStateReadoutModel['depth'],
  b: ViewerStateReadoutModel['depth']
): boolean {
  if (!a && !b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }

  return (
    a.channel === b.channel &&
    (a.sourceKind ?? null) === (b.sourceKind ?? null) &&
    a.focalLengthPx === b.focalLengthPx &&
    a.resolvedFocalLengthPx === b.resolvedFocalLengthPx &&
    a.pointSizePx === b.pointSizePx &&
    sameDepthChannelOptions(a.channelOptions, b.channelOptions)
  );
}

function sameDepthChannelOptions(
  a: NonNullable<ViewerStateReadoutModel['depth']>['channelOptions'],
  b: NonNullable<ViewerStateReadoutModel['depth']>['channelOptions']
): boolean {
  if (a.length !== b.length) {
    return false;
  }

  return a.every((item, index) => item.value === b[index]?.value && item.label === b[index]?.label);
}

export function sameImageStatsReadout(a: ImageStatsReadoutModel, b: ImageStatsReadoutModel): boolean {
  return (
    a.hasActiveImage === b.hasActiveImage &&
    a.isLoading === b.isLoading &&
    sameImageStats(a.stats, b.stats)
  );
}

export function sameDisplayRangeRequest(
  a: ViewerDisplayRangeRequest | null,
  b: ViewerDisplayRangeRequest | null
): boolean {
  if (!a && !b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }

  return a.requestKey === b.requestKey && sameResourceTarget(a, b);
}

function sameProbeColorPreview(a: ProbeColorPreview | null, b: ProbeColorPreview | null): boolean {
  if (!a && !b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }

  return a.cssColor === b.cssColor && sameProbeDisplayValues(a.displayValues, b.displayValues);
}

function sameProbeDisplayValues(a: ProbeDisplayValue[], b: ProbeDisplayValue[]): boolean {
  if (a.length !== b.length) {
    return false;
  }

  return a.every((item, index) => item.label === b[index]?.label && item.value === b[index]?.value);
}

function sameSpectralPlotPoints(
  a: SpectralPlotReadoutModel['points'],
  b: SpectralPlotReadoutModel['points']
): boolean {
  return sameSpectralChannels(a, b) && a.every((item, index) => item.intensity === b[index]?.intensity);
}

function sameSpectralChannels(
  a: SpectralPlotReadoutModel['channels'],
  b: SpectralPlotReadoutModel['channels']
): boolean {
  if (a.length !== b.length) {
    return false;
  }

  return a.every((item, index) => {
    const other = b[index];
    return Boolean(other) &&
      item.channelName === other.channelName &&
      item.wavelength === other.wavelength;
  });
}

function sameSpectralYAxis(
  a: SpectralPlotReadoutModel['yAxis'],
  b: SpectralPlotReadoutModel['yAxis']
): boolean {
  if (!a && !b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }

  return a.zeroCentered === b.zeroCentered && sameDisplayLuminanceRange(a.range, b.range);
}

function sameSpectralPixel(
  a: SpectralPlotReadoutModel['pixel'],
  b: SpectralPlotReadoutModel['pixel']
): boolean {
  if (!a && !b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }

  return a.x === b.x && a.y === b.y;
}

function samePixelSample(a: PixelSample | null, b: PixelSample | null): boolean {
  if (!a && !b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }

  if (a.x !== b.x || a.y !== b.y) {
    return false;
  }

  return sameSampleValues(a.values, b.values);
}

function sameSampleValues(a: Record<string, number>, b: Record<string, number>): boolean {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) {
    return false;
  }

  return aKeys.every((key) => b[key] === a[key]);
}

function sameStringArray(a: string[], b: string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }

  return a.every((item, index) => item === b[index]);
}

function sameImageSize(
  a: { width: number; height: number } | null,
  b: { width: number; height: number } | null
): boolean {
  if (!a && !b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }

  return a.width === b.width && a.height === b.height;
}

function sameRoiStats(
  a: RoiReadoutModel['stats'],
  b: RoiReadoutModel['stats']
): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }

  if (
    !sameImageRoi(a.roi, b.roi) ||
    a.width !== b.width ||
    a.height !== b.height ||
    a.pixelCount !== b.pixelCount ||
    a.channels.length !== b.channels.length
  ) {
    return false;
  }

  return a.channels.every((channel, index) => {
    const other = b.channels[index];
    return Boolean(other)
      && channel.label === other.label
      && channel.min === other.min
      && channel.mean === other.mean
      && channel.max === other.max
      && channel.validPixelCount === other.validPixelCount
      && channel.nanPixelCount === other.nanPixelCount
      && channel.negativeInfinityPixelCount === other.negativeInfinityPixelCount
      && channel.positiveInfinityPixelCount === other.positiveInfinityPixelCount;
  });
}

function sameImageStats(a: ImageStats | null, b: ImageStats | null): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }

  if (
    a.width !== b.width ||
    a.height !== b.height ||
    a.pixelCount !== b.pixelCount ||
    a.channels.length !== b.channels.length
  ) {
    return false;
  }

  return a.channels.every((channel, index) => {
    const other = b.channels[index];
    return Boolean(other)
      && channel.label === other.label
      && channel.min === other.min
      && channel.mean === other.mean
      && channel.max === other.max
      && channel.validPixelCount === other.validPixelCount
      && channel.nanPixelCount === other.nanPixelCount
      && channel.negativeInfinityPixelCount === other.negativeInfinityPixelCount
      && channel.positiveInfinityPixelCount === other.positiveInfinityPixelCount;
  });
}
