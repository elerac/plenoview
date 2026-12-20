import type { ViewerRuntimeUi } from '../ui/viewer-runtime-ui';
import { DEFAULT_ENVIRONMENT_SPHERE_MATERIAL } from '../environment-sphere-material';
import { normalizePathTracingMaxSamples } from '../path-tracing-settings';
import { ViewerUiInvalidationFlags } from './viewer-app-ui';
import { selectViewerPaneLabels } from './viewer-pane-state';
import type { ViewerUiTransition } from './viewer-app-types';

export function applyUiEffects(ui: ViewerRuntimeUi, transition: ViewerUiTransition): void {
  const { snapshot, invalidation } = transition;

  if (invalidation & ViewerUiInvalidationFlags.Error) {
    ui.setError(snapshot.errorMessage);
  }

  if (invalidation & ViewerUiInvalidationFlags.Loading) {
    ui.setLoading(snapshot.isLoading, snapshot.isViewerLoadBlocked, snapshot.downloadProgress);
    ui.setRgbViewLoading(snapshot.isDisplayBusy, snapshot.isDisplayOverlayLoading);
  }

  if (invalidation & ViewerUiInvalidationFlags.OpenedImages) {
    ui.setOpenedImageOptions(snapshot.openedImageOptions, snapshot.activeSessionId);
  }

  if (invalidation & ViewerUiInvalidationFlags.ExportTarget) {
    ui.setExportTarget(snapshot.exportTarget);
  }

  if (invalidation & ViewerUiInvalidationFlags.ExportBatchTarget) {
    ui.setExportBatchTarget(snapshot.exportBatchTarget);
  }

  if (invalidation & ViewerUiInvalidationFlags.AutoFitImageOnSelect) {
    ui.setAutoFitImageOnSelect(snapshot.autoFitImageOnSelect);
  }

  if (invalidation & ViewerUiInvalidationFlags.AutoExposure) {
    ui.setAutoExposureEnabled(snapshot.autoExposureEnabled);
  }

  if (invalidation & ViewerUiInvalidationFlags.RulersVisible) {
    ui.setRulersVisible(snapshot.rulersVisible);
  }

  if (invalidation & ViewerUiInvalidationFlags.ViewerPaneLayout) {
    ui.setViewerPaneLayout(snapshot.viewerPaneLayout);
  }

  if (invalidation & (
    ViewerUiInvalidationFlags.ViewerPaneLayout | ViewerUiInvalidationFlags.OpenedImages |
    ViewerUiInvalidationFlags.LayerOptions | ViewerUiInvalidationFlags.RgbGroupOptions
  )) {
    ui.setViewerPaneLabels?.(selectViewerPaneLabels(transition.state));
  }

  if (invalidation & ViewerUiInvalidationFlags.Exposure) {
    ui.setExposureRange?.(snapshot.exposureRange);
    ui.setExposure(snapshot.exposureEv);
    ui.setColormapExposure(snapshot.colormapExposureEv);
  }

  if (invalidation & ViewerUiInvalidationFlags.DisplayGamma) {
    ui.setDisplayGamma(snapshot.displayGamma);
    ui.setColormapGamma(snapshot.colormapGamma);
  }

  if (invalidation & ViewerUiInvalidationFlags.ViewerMode) {
    ui.setViewerMode(snapshot.viewerMode);
    ui.setPanoramaDisplayMode(snapshot.panoramaDisplayMode);
    ui.setPanoramaLightingMethod?.(snapshot.panoramaLightingMethod);
    ui.setEnvironmentSphereMaterial?.(snapshot.environmentSphereMaterial ?? DEFAULT_ENVIRONMENT_SPHERE_MATERIAL);
    ui.setPathTracingMaxSamples?.(normalizePathTracingMaxSamples(snapshot.pathTracingMaxSamples));
    ui.setThreeDModeAvailable(Boolean(snapshot.threeDModeAvailable));
  }

  if (invalidation & ViewerUiInvalidationFlags.ThreeDModeAvailability) {
    ui.setThreeDModeAvailable(Boolean(snapshot.threeDModeAvailable));
  }

  if (invalidation & ViewerUiInvalidationFlags.VisualizationMode) {
    ui.setVisualizationMode(snapshot.visualizationMode);
  }

  if (invalidation & ViewerUiInvalidationFlags.StokesDegreeModulation) {
    ui.setStokesDegreeModulationControl(
      snapshot.stokesDegreeModulationControl?.label ?? null,
      snapshot.stokesDegreeModulationControl?.enabled ?? false,
      snapshot.stokesDegreeModulationControl?.showAolpMode ?? false,
      snapshot.stokesDegreeModulationControl?.aolpMode ?? 'value',
      snapshot.stokesDegreeModulationControl?.aolpGamma ?? 1
    );
  }

  if (invalidation & ViewerUiInvalidationFlags.ActiveColormap) {
    ui.setActiveColormap(snapshot.activeColormapId);
  }

  if (invalidation & ViewerUiInvalidationFlags.ColormapOptions) {
    ui.setColormapOptions(snapshot.colormapOptions, snapshot.activeColormapId);
  }

  if (invalidation & (
    ViewerUiInvalidationFlags.ColormapOptions |
    ViewerUiInvalidationFlags.StokesColormapDefaults |
    ViewerUiInvalidationFlags.StokesParameterVisibility
  )) {
    ui.setStokesDefaultSettingsOptions(
      snapshot.colormapOptions,
      snapshot.stokesColormapDefaults,
      snapshot.stokesParameterVisibility
    );
  }

  if (invalidation & ViewerUiInvalidationFlags.MaskInvalidStokesVectors) {
    ui.setMaskInvalidStokesVectors(snapshot.maskInvalidStokesVectors);
  }

  if (invalidation & ViewerUiInvalidationFlags.SpectralRgbGrouping) {
    ui.setSpectralRgbGroupingEnabled(snapshot.spectralRgbGroupingEnabled);
  }

  if (invalidation & ViewerUiInvalidationFlags.ChannelRecognitionSettings) {
    ui.setChannelRecognitionSettings(snapshot.channelRecognitionSettings);
  }

  if (invalidation & ViewerUiInvalidationFlags.ChannelRecognitionNameRules) {
    ui.setChannelRecognitionNameRules(snapshot.channelRecognitionNameRules);
  }

  if (invalidation & ViewerUiInvalidationFlags.InvalidValueWarning) {
    ui.setInvalidValueWarningEnabled(snapshot.invalidValueWarningEnabled);
  }

  if (invalidation & ViewerUiInvalidationFlags.ViewerBackground) {
    ui.setViewerBackground(snapshot.viewerBackground);
  }

  if (invalidation & ViewerUiInvalidationFlags.ColormapGradient) {
    ui.setColormapGradient(snapshot.activeColormapLut, snapshot.colormapReversed);
  }

  if (invalidation & ViewerUiInvalidationFlags.ColormapReverse) {
    ui.setColormapReversed(snapshot.colormapReversed);
  }

  if (invalidation & ViewerUiInvalidationFlags.ColormapRange) {
    ui.setColormapRange(
      snapshot.colormapRange,
      snapshot.activeDisplayLuminanceRange ?? snapshot.colormapRange,
      snapshot.isColormapAutoRange,
      snapshot.colormapZeroCentered
    );
  }

  if (invalidation & ViewerUiInvalidationFlags.LayerOptions) {
    ui.setLayerOptions(snapshot.layerOptions, snapshot.activeLayer);
  }

  if (invalidation & ViewerUiInvalidationFlags.Metadata) {
    ui.setMetadata(snapshot.metadata);
  }

  if (invalidation & ViewerUiInvalidationFlags.RgbGroupOptions) {
    ui.setRgbGroupOptions(
      snapshot.rgbGroupChannelNames,
      snapshot.displaySelection,
      snapshot.channelThumbnailItems,
      `${snapshot.activeSessionId ?? 'none'}:${snapshot.activeLayer}`
    );
  }

  if (invalidation & ViewerUiInvalidationFlags.ClearPanels) {
    ui.clearImageBrowserPanels();
  }
}
