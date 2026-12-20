import { buildChannelViewItems, type ChannelViewItem } from '../channel-view-items';
import { getSuccessValue, idleResource } from '../async-resource';
import { cloneDisplaySelection, sameDisplaySelection } from '../display-model';
import { resolveDisplayImageSize } from '../display-size';
import { resolveDisplaySelectionForLayer } from '../display-selection';
import { sameExportBatchTarget, sameOpenedImageOptions } from './viewer-app-equality';
import {
  serializeChannelThumbnailContextKey,
  serializeChannelThumbnailRequestKey
} from '../channel-thumbnail-keys';
import { getColormapOptions, type ColormapLut } from '../colormaps';
import {
  getStokesDegreeModulationLabel,
  isStokesDegreeModulationParameter
} from '../stokes';
import type {
  DisplayLuminanceRange,
  ExportImageBatchTarget,
  ExportImageBatchFileTarget,
  ImageStats,
  OpenedImageSession,
  PendingOpenedImageReservation,
  ViewerSessionState
} from '../types';
import type {
  StokesDegreeModulationControlModel,
  ViewerAppState,
  ViewerChannelThumbnailItem,
  ViewerLayerOption,
  ViewerOpenedImageOption,
  ViewerUiSnapshot
} from './viewer-app-types';

export function selectActiveSession(state: ViewerAppState): OpenedImageSession | null {
  if (!state.activeSessionId) {
    return null;
  }

  return state.sessions.find((session) => session.id === state.activeSessionId) ?? null;
}

export function selectColormapLutById(state: ViewerAppState, colormapId: string): ColormapLut | null {
  const cached = state.colormapLutsById?.[colormapId];
  if (cached?.status === 'success') {
    return cached.value;
  }

  return state.colormapLutResource.status === 'success' && state.colormapLutResource.key === colormapId
    ? state.colormapLutResource.value
    : null;
}

export function selectActiveColormapLut(state: ViewerAppState): ColormapLut | null {
  return state.sessionState.activeColormapId
    ? selectColormapLutById(state, state.sessionState.activeColormapId)
    : null;
}

export function selectActiveDisplayLuminanceRange(state: ViewerAppState): DisplayLuminanceRange | null {
  return getSuccessValue(state.displayRangeResource) ?? null;
}

export function selectActiveImageStats(state: ViewerAppState): ImageStats | null {
  return getSuccessValue(state.imageStatsResource) ?? null;
}

export function buildOpenedImageOptions(state: ViewerAppState): ViewerOpenedImageOption[] {
  const entries = [
    ...state.sessions.map((session) => buildLoadedOpenedImageEntry(state, session)),
    ...state.pendingOpenedImages.map(buildPendingOpenedImageEntry)
  ];
  const labels = buildOpenedImageOptionLabels(entries);

  return entries.map((entry, index) => ({
    id: entry.id,
    label: labels[index] ?? entry.displayName,
    ...(entry.displayNameIsCustom ? { displayNameIsCustom: true } : {}),
    sizeBytes: entry.fileSizeBytes,
    sourceDetail: entry.sourceDetail,
    metadata: entry.metadata,
    thumbnailDataUrl: entry.thumbnailDataUrl,
    thumbnailAspectRatio: entry.thumbnailAspectRatio,
    thumbnailLoading: entry.thumbnailLoading,
    selectable: entry.selectable,
    ...(entry.loadStatus ? { loadStatus: entry.loadStatus } : {}),
    ...(entry.statusText ? { statusText: entry.statusText } : {}),
    ...(entry.retryable ? { retryable: true } : {})
  }));
}

interface OpenedImageOptionEntry {
  id: string;
  displayName: string;
  displayNameIsCustom?: boolean;
  fileSizeBytes: number | null;
  sourceDetail: string;
  isUrl: boolean;
  metadata: ViewerOpenedImageOption['metadata'];
  thumbnailDataUrl: string | null;
  thumbnailAspectRatio: number | null;
  thumbnailLoading: boolean;
  selectable: boolean;
  loadStatus?: PendingOpenedImageReservation['loadStatus'];
  statusText?: string;
  retryable?: boolean;
}

function buildLoadedOpenedImageEntry(
  state: ViewerAppState,
  session: OpenedImageSession
): OpenedImageOptionEntry {
  const thumbnailResource = state.thumbnailsBySessionId[session.id] ?? idleResource<string | null>();
  const effectiveState = session.id === state.activeSessionId ? state.sessionState : session.state;
  const layer = session.decoded.layers[effectiveState.activeLayer] ?? null;
  const displaySize = resolveDisplayImageSize(
    session.decoded.width,
    session.decoded.height,
    effectiveState.displaySelection
  );
  return {
    id: session.id,
    displayName: session.displayName,
    ...(session.displayNameIsCustom ? { displayNameIsCustom: true } : {}),
    fileSizeBytes: session.fileSizeBytes,
    isUrl: session.source.kind === 'url',
    sourceDetail: getSessionSourceDetail(session),
    metadata: layer?.metadata ?? null,
    thumbnailDataUrl: getSuccessValue(thumbnailResource) ?? null,
    thumbnailAspectRatio: resolveThumbnailAspectRatio(displaySize.width, displaySize.height),
    thumbnailLoading: thumbnailResource.status === 'pending' || thumbnailResource.status === 'stale',
    selectable: true
  };
}

function buildPendingOpenedImageEntry(
  reservation: PendingOpenedImageReservation
): OpenedImageOptionEntry {
  const loadStatus = reservation.loadStatus ?? 'loading';
  return {
    id: reservation.id,
    displayName: reservation.displayName,
    ...(reservation.displayNameIsCustom ? { displayNameIsCustom: true } : {}),
    fileSizeBytes: reservation.fileSizeBytes,
    isUrl: reservation.source.kind === 'url',
    sourceDetail: getOpenedImageSourceDetail(reservation.source, reservation.filename),
    metadata: null,
    thumbnailDataUrl: null,
    thumbnailAspectRatio: null,
    thumbnailLoading: true,
    selectable: false,
    ...(loadStatus === 'loading' ? {} : { loadStatus }),
    ...(loadStatus === 'waitingForMemory' ? { statusText: 'Waiting for memory' } : {}),
    ...(loadStatus === 'pausedMemoryPressure' ? { statusText: 'Paused due to memory pressure' } : {}),
    ...(reservation.retryable ? { retryable: true } : {})
  };
}

function getUrlLabelPath(url: string): string {
  try {
    return new URL(url, 'https://viewer.invalid/').pathname;
  } catch {
    return '';
  }
}

function buildOpenedImageOptionLabels(entries: OpenedImageOptionEntry[]): string[] {
  const labels = entries.map((entry) => entry.displayName);
  const pathAwareSources = entries
    .map((entry, index) => ({
      index,
      entry,
      source: {
        fallbackLabel: entry.displayName,
        // URLs may include private query parameters. Keep those out of
        // path-aware labels and the archive names derived from them.
        sourceDetail: entry.isUrl ? getUrlLabelPath(entry.sourceDetail) : entry.sourceDetail
      }
    }))
    .filter(({ entry }) => !entry.displayNameIsCustom);
  const pathAwareLabels = buildPathAwareOpenedImageLabels(pathAwareSources.map(({ source }) => source));

  for (const [pathAwareIndex, entry] of pathAwareSources.entries()) {
    labels[entry.index] = pathAwareLabels[pathAwareIndex] ?? labels[entry.index] ?? '';
  }

  return labels;
}

export function buildExportTarget(
  session: OpenedImageSession | null
): { filename: string } | null {
  if (!session) {
    return null;
  }

  return {
    filename: buildDefaultExportFilename(session.displayName)
  };
}

type SessionLists = Pick<ViewerUiSnapshot, 'openedImageOptions' | 'exportBatchTarget'>;
type BatchLayer = Pick<ExportImageBatchFileTarget, 'channels' | 'displaySelection'>;
type BatchLayerCache = WeakMap<string[], BatchLayer & {
  requestedSelection: ViewerSessionState['displaySelection'];
}>;

// Both lists use the same path-aware labels. Cache only their inputs so that
// hover and camera updates don't repeat work for every open file.
export function createSessionListSelector(): (state: ViewerAppState) => SessionLists {
  let previous: SessionLists = { openedImageOptions: [], exportBatchTarget: null };
  let previousInputs: Pick<ViewerAppState,
    'sessions' | 'activeSessionId' | 'pendingOpenedImages' | 'thumbnailsBySessionId' |
    'stokesParameterVisibility' | 'spectralRgbGroupingEnabled' | 'channelRecognitionSettings' |
    'channelRecognitionNameRules'
  > & Pick<ViewerSessionState, 'activeLayer' | 'displaySelection'> | null = null;
  let layers: BatchLayerCache = new WeakMap();

  return (state) => {
    const {
      sessions, activeSessionId, pendingOpenedImages, thumbnailsBySessionId,
      stokesParameterVisibility, spectralRgbGroupingEnabled, channelRecognitionSettings, channelRecognitionNameRules
    } = state;
    const { activeLayer, displaySelection } = state.sessionState;
    if (
      !previousInputs ||
      previousInputs.stokesParameterVisibility !== stokesParameterVisibility ||
      previousInputs.spectralRgbGroupingEnabled !== spectralRgbGroupingEnabled ||
      previousInputs.channelRecognitionSettings !== channelRecognitionSettings ||
      previousInputs.channelRecognitionNameRules !== channelRecognitionNameRules
    ) {
      layers = new WeakMap();
    } else if (
      previousInputs.sessions === sessions &&
      previousInputs.activeSessionId === activeSessionId &&
      previousInputs.pendingOpenedImages === pendingOpenedImages &&
      previousInputs.thumbnailsBySessionId === thumbnailsBySessionId &&
      previousInputs.activeLayer === activeLayer &&
      sameDisplaySelection(previousInputs.displaySelection, displaySelection)
    ) {
      return previous;
    }

    const options = buildOpenedImageOptions(state);
    const batch = assembleExportBatchTarget(state, options, layers);
    previousInputs = {
      sessions, activeSessionId, pendingOpenedImages, thumbnailsBySessionId, activeLayer, displaySelection,
      stokesParameterVisibility, spectralRgbGroupingEnabled, channelRecognitionSettings, channelRecognitionNameRules
    };
    previous = {
      openedImageOptions: sameOpenedImageOptions(previous.openedImageOptions, options) ? previous.openedImageOptions : options,
      exportBatchTarget: sameExportBatchTarget(previous.exportBatchTarget, batch) ? previous.exportBatchTarget : batch
    };
    return previous;
  };
}

export function buildExportBatchTarget(state: ViewerAppState): ExportImageBatchTarget | null {
  return assembleExportBatchTarget(state, buildOpenedImageOptions(state));
}

function assembleExportBatchTarget(
  state: ViewerAppState,
  options: ViewerOpenedImageOption[],
  layers?: BatchLayerCache
): ExportImageBatchTarget | null {
  if (state.sessions.length === 0) {
    return null;
  }

  return {
    archiveFilename: 'openexr-export.zip',
    activeSessionId: state.activeSessionId,
    files: state.sessions.map((session, index) => {
      // Open sessions precede pending reservations in buildOpenedImageOptions.
      const option = options[index];
      const effectiveState = session.id === state.activeSessionId ? state.sessionState : session.state;
      const layer = session.decoded.layers[effectiveState.activeLayer];
      const { displaySelection, channels } = layer
        ? resolveBatchLayer(layer.channelNames, effectiveState.displaySelection, state, layers)
        : { displaySelection: cloneDisplaySelection(effectiveState.displaySelection), channels: [] };
      return {
        sessionId: session.id,
        filename: session.filename,
        label: option.label,
        sourcePath: getBatchExportSourcePath(session),
        thumbnailDataUrl: option.thumbnailDataUrl,
        activeLayer: effectiveState.activeLayer,
        displaySelection,
        channels
      };
    })
  };
}

function resolveBatchLayer(
  channelNames: string[],
  requestedSelection: ViewerSessionState['displaySelection'],
  state: ViewerAppState,
  layers?: BatchLayerCache
): BatchLayer {
  // The channel-name array is immutable for a decoded layer. Keep no references
  // to the session, its file, or any pixels in the cached value.
  const cached = layers?.get(channelNames);
  if (cached && sameDisplaySelection(cached.requestedSelection, requestedSelection)) {
    return cached;
  }

  const displaySelection = cloneDisplaySelection(resolveDisplaySelectionForLayer(channelNames, requestedSelection, state));
  const channels = cached?.channels ?? buildChannelViewItems(channelNames, state).map((item) => ({
    value: item.value,
    label: item.label,
    selectionKey: item.selectionKey,
    selection: cloneDisplaySelection(item.selection) ?? item.selection,
    swatches: [...item.swatches],
    mergedOrder: item.mergedOrder,
    splitOrder: item.splitOrder
  }));
  const result = { requestedSelection, displaySelection, channels };
  layers?.set(channelNames, result);
  return result;
}

export function buildLayerOptions(session: OpenedImageSession | null): ViewerLayerOption[] {
  if (!session) {
    return [];
  }

  return session.decoded.layers.map((layer, index) => ({
    index,
    label: buildLayerPanelLabel(layer.name, layer.channelNames, index),
    channelCount: layer.channelNames.length
  }));
}

export function buildChannelThumbnailItems(
  state: ViewerAppState,
  channelViewItems?: readonly ChannelViewItem[]
): ViewerChannelThumbnailItem[] {
  const session = selectActiveSession(state);
  if (!session) {
    return [];
  }

  const layer = session.decoded.layers[state.sessionState.activeLayer] ?? null;
  if (!layer) {
    return [];
  }

  const items = channelViewItems ?? buildChannelViewItems(layer.channelNames, {
    stokesParameterVisibility: state.stokesParameterVisibility,
    spectralRgbGroupingEnabled: state.spectralRgbGroupingEnabled,
    channelRecognitionSettings: state.channelRecognitionSettings,
    channelRecognitionNameRules: state.channelRecognitionNameRules
  });

  return items.map((item) => {
    const requestKey = serializeChannelThumbnailRequestKey({
      sessionId: session.id,
      activeLayer: state.sessionState.activeLayer,
      selection: item.selection,
      exposureEv: state.sessionState.channelThumbnailExposureEv,
      displayGamma: state.sessionState.channelThumbnailDisplayGamma,
      stokesDegreeModulation: state.sessionState.stokesDegreeModulation,
      stokesAolpDegreeModulationMode: state.sessionState.stokesAolpDegreeModulationMode,
      stokesAolpDegreeModulationGamma: state.sessionState.stokesAolpDegreeModulationGamma,
      maskInvalidStokesVectors: state.maskInvalidStokesVectors,
      channelRecognitionSettings: state.channelRecognitionSettings,
      channelRecognitionNameRules: state.channelRecognitionNameRules
    });
    const contextKey = serializeChannelThumbnailContextKey(
      session.id,
      state.sessionState.activeLayer,
      item.selectionKey
    );
    const fallbackRequestKey = state.channelThumbnailLatestRequestKeyByContextKey[contextKey] ?? null;
    const exactThumbnailDataUrl = Object.prototype.hasOwnProperty.call(state.channelThumbnailsByRequestKey, requestKey)
      ? getSuccessValue(state.channelThumbnailsByRequestKey[requestKey] ?? idleResource()) ?? null
      : null;
    const fallbackThumbnailDataUrl = fallbackRequestKey
      ? getSuccessValue(state.channelThumbnailsByRequestKey[fallbackRequestKey] ?? idleResource()) ?? null
      : null;

    return {
      ...item,
      thumbnailDataUrl: exactThumbnailDataUrl ?? fallbackThumbnailDataUrl
    };
  });
}

export function selectStokesDegreeModulationControl(
  sessionState: ViewerSessionState
): StokesDegreeModulationControlModel | null {
  const selection = sessionState.displaySelection;
  if (!selection || !('parameter' in selection) || !isStokesDegreeModulationParameter(selection.parameter)) {
    return null;
  }

  return {
    label: getStokesDegreeModulationLabel(selection.parameter) ?? 'Degree Modulation',
    enabled: sessionState.stokesDegreeModulation[selection.parameter],
    showAolpMode: selection.parameter === 'aolp',
    aolpMode: sessionState.stokesAolpDegreeModulationMode,
    aolpGamma: sessionState.stokesAolpDegreeModulationGamma
  };
}

export function getViewerColormapOptions(state: ViewerAppState): Array<{ id: string; label: string }> {
  return state.colormapRegistry ? getColormapOptions(state.colormapRegistry) : [];
}

export function shouldAutoEnterColormapMode(
  state: ViewerAppState,
  displayLuminanceRange: DisplayLuminanceRange | null
): boolean {
  if (!state.pendingColormapActivation) {
    return false;
  }

  const activeSession = selectActiveSession(state);
  return Boolean(
    activeSession &&
    activeSession.id === state.pendingColormapActivation.sessionId &&
    state.sessionState.activeLayer === state.pendingColormapActivation.activeLayer &&
    sameDisplaySelection(state.sessionState.displaySelection, state.pendingColormapActivation.displaySelection) &&
    displayLuminanceRange
  );
}

export function getSessionSourceDetail(session: OpenedImageSession): string {
  return getOpenedImageSourceDetail(session.source, session.filename);
}

function getBatchExportSourcePath(session: OpenedImageSession): string {
  if (session.source.kind === 'url') {
    return session.filename;
  }
  if (session.source.kind === 'path') {
    return session.source.relativePath || session.filename;
  }

  const relativePath = session.source.file.webkitRelativePath.trim();
  return relativePath || session.source.file.name || session.filename;
}

function getOpenedImageSourceDetail(
  source: OpenedImageSession['source'],
  filename: string
): string {
  if (source.kind === 'url') {
    return source.url;
  }
  if (source.kind === 'path') {
    return source.displayPath ?? source.path;
  }

  const relativePath = source.file.webkitRelativePath.trim();
  return relativePath || source.file.name || filename;
}

export interface PathAwareOpenedImageLabelSource {
  fallbackLabel: string;
  sourceDetail: string;
}

export function buildPathAwareOpenedImageLabels(
  sources: PathAwareOpenedImageLabelSource[]
): string[] {
  const entries = sources.map((source, index) => {
    const segments = splitOpenedImagePath(source.sourceDetail);
    const fallbackBaseName = stripDuplicateSuffix(source.fallbackLabel.trim());
    return {
      index,
      duplicateSuffix: getDuplicateSuffix(source.fallbackLabel),
      segments,
      baseName: segments[segments.length - 1] ?? fallbackBaseName
    };
  });
  const labels = sources.map((source) => source.fallbackLabel);
  const entriesByBaseName = new Map<string, typeof entries>();

  for (const entry of entries) {
    const group = entriesByBaseName.get(entry.baseName) ?? [];
    group.push(entry);
    entriesByBaseName.set(entry.baseName, group);
  }

  for (const group of entriesByBaseName.values()) {
    if (group.length < 2) {
      continue;
    }

    // Count each suffix once per depth. Only collisions need a longer path.
    let unresolved = group.filter((entry) => entry.segments.length >= 2);
    for (let depth = 2; unresolved.length > 0; depth += 1) {
      const counts = new Map<string, number>();
      for (const { index, segments } of unresolved) {
        const suffix = segments.slice(-depth).join('/');
        labels[index] = suffix;
        counts.set(suffix, (counts.get(suffix) ?? 0) + 1);
      }

      unresolved = unresolved.filter(({ index, segments, duplicateSuffix }) => {
        if (counts.get(labels[index]) === 1) {
          return false;
        }
        if (segments.length === depth) {
          labels[index] += duplicateSuffix;
          return false;
        }
        return true;
      });
    }
  }

  return labels;
}

function resolveThumbnailAspectRatio(width: number, height: number): number | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }

  return width / height;
}

function buildDefaultExportFilename(displayName: string): string {
  const trimmed = displayName.trim();
  if (!trimmed) {
    return 'image.png';
  }

  const duplicateSuffixMatch = trimmed.match(/ \(\d+\)$/);
  const duplicateSuffix = duplicateSuffixMatch?.[0] ?? '';
  const baseName = duplicateSuffix ? trimmed.slice(0, -duplicateSuffix.length) : trimmed;
  const pathSeparatorIndex = Math.max(baseName.lastIndexOf('/'), baseName.lastIndexOf('\\'));
  const extensionIndex = baseName.lastIndexOf('.');
  const withoutExtension = extensionIndex > pathSeparatorIndex ? baseName.slice(0, extensionIndex) : baseName;

  return `${withoutExtension}${duplicateSuffix}.png`;
}

function splitOpenedImagePath(path: string): string[] {
  return path
    .trim()
    .replace(/\\/g, '/')
    .split('/')
    .filter((segment) => segment.length > 0);
}

function stripDuplicateSuffix(label: string): string {
  return label.replace(/ \(\d+\)$/, '');
}

function getDuplicateSuffix(label: string): string {
  return label.match(/ \(\d+\)$/)?.[0] ?? '';
}

function buildLayerPanelLabel(name: string | null, channelNames: string[], index: number): string {
  if (name) {
    return name;
  }

  const groupedName = inferDominantChannelGroupName(channelNames);
  if (groupedName) {
    return groupedName;
  }

  return index === 0 ? 'Main Layer' : `Layer ${index + 1}`;
}

function inferDominantChannelGroupName(channelNames: string[]): string | null {
  if (channelNames.length === 0) {
    return null;
  }

  const rgbBases = new Map<string, Set<string>>();
  for (const channelName of channelNames) {
    const match = /^(?:(.+)\.)?([RGBA])$/.exec(channelName);
    if (!match) {
      continue;
    }

    const base = match[1] ?? '';
    const suffix = match[2] ?? '';
    const suffixes = rgbBases.get(base) ?? new Set<string>();
    suffixes.add(suffix);
    rgbBases.set(base, suffixes);
  }

  for (const [base, suffixes] of rgbBases.entries()) {
    if (suffixes.has('R') && suffixes.has('G') && suffixes.has('B')) {
      return base || 'RGB';
    }
  }

  if (channelNames.length === 1) {
    return channelNames[0] ?? null;
  }

  return null;
}
