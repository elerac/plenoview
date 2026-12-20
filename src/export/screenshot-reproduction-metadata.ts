import { cloneDisplayLuminanceRange } from '../colormap-range';
import { normalizePathTracingMaxSamples } from '../path-tracing-settings';
import { cloneDisplaySelection } from '../display-model';
import {
  cloneScreenshotRegionCrop,
  getScreenshotRegionCropSize,
  type ScreenshotRegionCrop
} from './screenshot-region';
import type {
  ExportScreenshotRegion,
  OpenedImageSession,
  PngCompressionLevel,
  ViewerState,
} from '../types';
import {
  resolvePanoramaDisplayMode,
  resolvePanoramaLightingMethod
} from '../panorama-lighting';
import {
  cloneEnvironmentSphereMaterial,
  type EnvironmentSphereMaterial
} from '../environment-sphere-material';

const SCREENSHOT_REPRODUCTION_METADATA_SCHEMA_VERSION = 4;
const APP_NAME = 'plenoview';

export interface ScreenshotReproductionMetadataBatchContext {
  archiveFilename: string;
  sessionId: string;
  channelLabel: string;
  outputFilename: string;
  regionIndex?: number;
  regionLabel?: string;
  regionCount?: number;
}

export interface BuildScreenshotReproductionMetadataArgs {
  pngFilename: string;
  jsonFilename?: string;
  pngCompressionLevel?: PngCompressionLevel;
  includeSourceLocation?: boolean;
  region: ExportScreenshotRegion;
  session: OpenedImageSession;
  renderState: ViewerState;
  createdAt?: string;
  batch?: ScreenshotReproductionMetadataBatchContext;
}

export interface ScreenshotReproductionMetadataV2 {
  schemaVersion: 4;
  app: {
    name: string;
  };
  export: {
    mode: 'screenshot';
    format: 'png';
    pngFilename: string;
    jsonFilename: string;
    pngCompressionLevel: PngCompressionLevel | null;
    createdAt: string;
    batch?: ScreenshotReproductionMetadataBatchContext;
  };
  screenshot: {
    crop: ScreenshotRegionCrop;
    outputWidth: number;
    outputHeight: number;
    outputScale: {
      x: number;
      y: number;
    };
  };
  viewer: {
    viewerMode: ViewerState['viewerMode'];
    panoramaDisplayMode: NonNullable<ViewerState['panoramaDisplayMode']>;
    panoramaLightingMethod: NonNullable<ViewerState['panoramaLightingMethod']>;
    pathTracingMaxSamples: number;
    environmentSphereMaterial: EnvironmentSphereMaterial;
    zoom: number;
    panX: number;
    panY: number;
    panoramaYawDeg: number;
    panoramaPitchDeg: number;
    panoramaHfovDeg: number;
    depthYawDeg: number;
    depthPitchDeg: number;
    depthZoom: number;
    depthTargetX: number;
    depthTargetY: number;
    depthTargetZ: number;
  };
  sourceImage: {
    sessionId: string;
    filename: string;
    displayName: string;
    source: {
      kind: OpenedImageSession['source']['kind'];
      detail: string | null;
    };
    fileSizeBytes: number | null;
    width: number;
    height: number;
  };
  display: {
    activeLayer: number;
    layerName: string | null;
    displaySelection: ViewerState['displaySelection'];
    visualizationMode: ViewerState['visualizationMode'];
    exposureEv: number;
    displayGamma: number;
    activeColormapId: ViewerState['activeColormapId'];
    colormapExposureEv: number;
    colormapGamma: number;
    colormapRange: ViewerState['colormapRange'];
    colormapRangeMode: ViewerState['colormapRangeMode'];
    colormapZeroCentered: boolean;
    colormapReversed: boolean;
    stokesDegreeModulation: ViewerState['stokesDegreeModulation'];
    stokesAolpDegreeModulationMode: ViewerState['stokesAolpDegreeModulationMode'];
    stokesAolpDegreeModulationGamma: number;
  };
}

export function buildScreenshotReproductionMetadata({
  pngFilename,
  jsonFilename = buildReproductionMetadataFilename(pngFilename),
  pngCompressionLevel,
  includeSourceLocation = false,
  region,
  session,
  renderState,
  createdAt = new Date().toISOString(),
  batch
}: BuildScreenshotReproductionMetadataArgs): ScreenshotReproductionMetadataV2 {
  const layer = session.decoded.layers[renderState.activeLayer] ?? null;
  return {
    schemaVersion: SCREENSHOT_REPRODUCTION_METADATA_SCHEMA_VERSION,
    app: {
      name: APP_NAME
    },
    export: {
      mode: 'screenshot',
      format: 'png',
      pngFilename,
      jsonFilename,
      pngCompressionLevel: pngCompressionLevel ?? null,
      createdAt,
      ...(batch ? { batch: { ...batch } } : {})
    },
    screenshot: {
      crop: cloneScreenshotRegionCrop(region),
      outputWidth: region.outputWidth,
      outputHeight: region.outputHeight,
      outputScale: {
        x: region.outputWidth / getScreenshotRegionCropSize(region).width,
        y: region.outputHeight / getScreenshotRegionCropSize(region).height
      }
    },
    viewer: {
      viewerMode: renderState.viewerMode,
      panoramaDisplayMode: resolvePanoramaDisplayMode(renderState.panoramaDisplayMode),
      panoramaLightingMethod: resolvePanoramaLightingMethod(renderState.panoramaLightingMethod),
      pathTracingMaxSamples: normalizePathTracingMaxSamples(renderState.pathTracingMaxSamples),
      environmentSphereMaterial: cloneEnvironmentSphereMaterial(renderState.environmentSphereMaterial),
      zoom: renderState.zoom,
      panX: renderState.panX,
      panY: renderState.panY,
      panoramaYawDeg: renderState.panoramaYawDeg,
      panoramaPitchDeg: renderState.panoramaPitchDeg,
      panoramaHfovDeg: renderState.panoramaHfovDeg,
      depthYawDeg: renderState.depthYawDeg,
      depthPitchDeg: renderState.depthPitchDeg,
      depthZoom: renderState.depthZoom,
      depthTargetX: renderState.depthTargetX,
      depthTargetY: renderState.depthTargetY,
      depthTargetZ: renderState.depthTargetZ
    },
    sourceImage: {
      sessionId: session.id,
      filename: session.filename,
      displayName: session.displayName,
      source: includeSourceLocation
        ? resolveSourceIdentity(session)
        : { kind: session.source.kind === 'url' ? 'url' : 'file', detail: null },
      fileSizeBytes: session.fileSizeBytes,
      width: session.decoded.width,
      height: session.decoded.height
    },
    display: {
      activeLayer: renderState.activeLayer,
      layerName: layer?.name ?? null,
      displaySelection: cloneDisplaySelection(renderState.displaySelection),
      visualizationMode: renderState.visualizationMode,
      exposureEv: renderState.exposureEv,
      displayGamma: renderState.displayGamma,
      activeColormapId: renderState.activeColormapId,
      colormapExposureEv: renderState.colormapExposureEv,
      colormapGamma: renderState.colormapGamma,
      colormapRange: cloneDisplayLuminanceRange(renderState.colormapRange),
      colormapRangeMode: renderState.colormapRangeMode,
      colormapZeroCentered: renderState.colormapZeroCentered,
      colormapReversed: renderState.colormapReversed,
      stokesDegreeModulation: { ...renderState.stokesDegreeModulation },
      stokesAolpDegreeModulationGamma: renderState.stokesAolpDegreeModulationGamma,
      stokesAolpDegreeModulationMode: renderState.stokesAolpDegreeModulationMode
    }
  };
}

export function buildReproductionMetadataFilename(pngFilename: string): string {
  return /\.png$/i.test(pngFilename)
    ? pngFilename.replace(/\.png$/i, '.json')
    : `${pngFilename}.json`;
}

export function serializeScreenshotReproductionMetadata(metadata: ScreenshotReproductionMetadataV2): string {
  return `${JSON.stringify(metadata, null, 2)}\n`;
}

function resolveSourceIdentity(session: OpenedImageSession): ScreenshotReproductionMetadataV2['sourceImage']['source'] {
  if (session.source.kind === 'url') {
    return {
      kind: 'url',
      detail: session.source.url
    };
  }
  if (session.source.kind === 'path') {
    return {
      kind: 'file',
      detail: session.source.displayPath ?? session.source.path
    };
  }

  const relativePath = session.source.file.webkitRelativePath.trim();
  return {
    kind: 'file',
    detail: relativePath || session.source.file.name || session.filename || null
  };
}
