import { formatChannelViewLabel } from '../channel-view-items';
import { getDisplaySelectionOptionLabel, sameDisplaySelection } from '../display-model';
import { clampExposureEv } from '../exposure-settings';
import { createInteractionState, samePixel, sameRoi } from '../view-state';
import { collectAllViewerPaneLeaves, getViewerPaneId, isSingleViewerPaneLayout, type ViewerPaneLabels } from '../viewer-pane-layout';
import { buildViewerStateForLayer } from '../viewer-store';
import type { OpenedImageSession, ViewerSessionState } from '../types';
import { paneCoordinates } from './pane-coordinates';
import { clearAnalysisContext, updateActiveSessionStoredState } from './reducers/shared';
import { selectActiveSession } from './viewer-app-selectors';
import type { ViewerAppState, ViewerIntent } from './viewer-app-types';

export function selectViewerPaneLabels(state: ViewerAppState): ViewerPaneLabels {
  const labels: ViewerPaneLabels = {};
  if (isSingleViewerPaneLayout(state.viewerPaneLayout)) return labels;
  for (const pane of collectAllViewerPaneLeaves(state.viewerPaneLayout)) {
    const session = state.sessions.find(item => item.id === pane.sessionId);
    if (!session) continue;
    const view = state.paneViews[pane.id] ?? session.state;
    const layer = session.decoded.layers[view.activeLayer];
    const label = view.displaySelection ? formatChannelViewLabel(getDisplaySelectionOptionLabel(view.displaySelection)) : '';
    labels[pane.id] = {
      file: session.displayName,
      channel: session.decoded.layers.length > 1 ? (layer?.name || String(view.activeLayer + 1)) + ' · ' + label : label
    };
  }
  return labels;
}

function activateView(state: ViewerAppState, session: OpenedImageSession, view: ViewerSessionState): ViewerAppState {
  const current = state.sessionState;
  const changedSelection = state.activeSessionId !== session.id ||
    view.activeLayer !== current.activeLayer || view.visualizationMode !== current.visualizationMode ||
    !sameDisplaySelection(view.displaySelection, current.displaySelection);
  return {
    ...(changedSelection ? clearAnalysisContext(state) : state),
    activeSessionId: session.id,
    sessionState: view,
    sessions: updateActiveSessionStoredState(state.sessions, session.id, view),
    interactionState: createInteractionState(view),
    pendingSelectionTransitionRequestId: null,
    pendingColormapActivation: null
  };
}

// Share immutable decoded buffers through the session. A pane owns only its
// presentation, with the active one also exposed through the normal editor.
export function reconcilePaneViews(
  previous: ViewerAppState,
  state: ViewerAppState,
  intent: ViewerIntent
): ViewerAppState {
  const before = previous.viewerPaneLayout;
  const layout = state.viewerPaneLayout;
  if (state === previous || (isSingleViewerPaneLayout(before) && isSingleViewerPaneLayout(layout))) return state;
  const reload = intent.type === 'sessionReloaded' ? intent.sessionId : null;
  const settingsChanged = state.channelRecognitionSettings !== previous.channelRecognitionSettings ||
    state.channelRecognitionNameRules !== previous.channelRecognitionNameRules ||
    state.stokesParameterVisibility !== previous.stokesParameterVisibility ||
    state.spectralRgbGroupingEnabled !== previous.spectralRgbGroupingEnabled;
  if (layout === before && state.sessionState === previous.sessionState && !reload &&
    state.stokesDisplayRestoreStates === previous.stokesDisplayRestoreStates &&
    !settingsChanged && intent.type !== 'exposureRangeSet') return state;

  const oldId = getViewerPaneId(before, before.activePanePath);
  const panes = collectAllViewerPaneLeaves(layout);
  const active = panes.find(pane => pane.active)!;
  const oldPanes = new Map(collectAllViewerPaneLeaves(before).map(pane => [pane.id, pane]));
  const sessions = new Map(state.sessions.map(session => [session.id, session]));
  const source = active.sessionId ? sessions.get(active.sessionId) : null;
  if (!source || intent.type === 'viewerPaneReset') return { ...state, paneViews: {}, paneStokesRestores: {} };
  const changedPane = active.id !== oldId;
  const oldActive = oldPanes.get(active.id);
  const oldView = previous.paneViews[active.id];
  const switching = changedPane && oldActive?.sessionId === source.id ? oldView : null;
  if (switching || state.activeSessionId !== source.id) {
    state = activateView(state, source, switching ?? source.state);
    if (switching) {
      // Each pane remembers its own palette from before entering Stokes mode.
      const restores = { ...state.stokesDisplayRestoreStates };
      const restore = previous.paneStokesRestores[active.id];
      if (restore) restores[source.id] = restore;
      else delete restores[source.id];
      state = { ...state, stokesDisplayRestoreStates: restores };
    }
  } else if (changedPane) {
    state = { ...state, interactionState: createInteractionState(state.sessionState),
      pendingSelectionTransitionRequestId: null, pendingColormapActivation: null };
  }
  if (isSingleViewerPaneLayout(layout)) return { ...state, paneViews: {}, paneStokesRestores: {} };

  const sync = layout.sync;
  const oldSource = selectActiveSession(previous);
  const old = previous.sessionState;
  // Replacing the comparison image keeps the existing reference coordinates.
  if (!switching && oldSource && source.id !== oldSource.id && old.viewerMode === 'image' &&
    state.sessionState.viewerMode === 'image') {
    const coords = paneCoordinates(oldSource.decoded, old, source.decoded, state.sessionState, sync.mode);
    state = activateView(state, source, {
      ...state.sessionState,
      ...(sync.view ? coords.view(old) : {}),
      ...(sync.cursor ? { lockedPixel: coords.pixel(old.lockedPixel) } : {}),
      ...(sync.roi ? { roi: coords.roi(old.roi) } : {})
    });
  }
  const view = state.sessionState;
  const paneViews: ViewerAppState['paneViews'] = { [active.id]: view };
  const paneStokesRestores: ViewerAppState['paneStokesRestores'] = {};
  const activeRestore = state.stokesDisplayRestoreStates[source.id];
  if (activeRestore) paneStokesRestores[active.id] = activeRestore;
  const modeChanged = before.sync.mode !== sync.mode;
  const edited = !changedPane && source.id === previous.activeSessionId;
  // Only propagate actual edits. Merely activating a smaller image must never
  // round or crop the original pane's pixel, region or zoom.
  for (const pane of panes) {
    if (pane.active || !pane.sessionId) continue;
    const session = sessions.get(pane.sessionId);
    if (!session) continue;
    const previousPane = oldPanes.get(pane.id);
    const originalId = previousPane ? pane.id : pane.clonedFrom ?? oldId;
    const sameFile = oldPanes.get(originalId)?.sessionId === session.id;
    const assigned = !sameFile || session.id === reload;
    const restore = sameFile
      ? isSingleViewerPaneLayout(before) ? previous.stokesDisplayRestoreStates[session.id] : previous.paneStokesRestores[originalId]
      : state.stokesDisplayRestoreStates[session.id];
    if (restore) paneStokesRestores[pane.id] = intent.type === 'exposureRangeSet'
      ? { ...restore, colormapExposureEv: clampExposureEv(restore.colormapExposureEv, state.exposureRange) }
      : restore;
    let target = sameFile ? previous.paneViews[originalId] ?? old : session.state;
    if (settingsChanged || session.id === reload) {
      target = buildViewerStateForLayer(target, session.decoded, target.activeLayer, state);
    }
    if (intent.type === 'exposureRangeSet') {
      target = {
        ...target,
        exposureEv: clampExposureEv(target.exposureEv, state.exposureRange),
        colormapExposureEv: clampExposureEv(target.colormapExposureEv, state.exposureRange),
        channelThumbnailExposureEv: clampExposureEv(target.channelThumbnailExposureEv, state.exposureRange)
      };
    }
    // Hidden panes still follow file reloads and preferences, but keep their own view.
    if (!pane.hidden && view.viewerMode === 'image' && target.viewerMode === 'image') {
      const align = assigned || modeChanged || (edited && old.viewerMode !== 'image');
      const move = sync.view && (align || !before.sync.view || (edited &&
        (old.zoom !== view.zoom || old.panX !== view.panX || old.panY !== view.panY)));
      const cursor = sync.cursor && (align || !before.sync.cursor || (edited && !samePixel(old.lockedPixel, view.lockedPixel)));
      const roi = sync.roi && (align || !before.sync.roi || (edited && !sameRoi(old.roi, view.roi)));
      if (move || cursor || roi) {
        const coords = paneCoordinates(source.decoded, view, session.decoded, target, sync.mode);
        target = {
          ...target,
          ...(move ? coords.view(view) : {}),
          ...(cursor ? { lockedPixel: coords.pixel(view.lockedPixel) } : {}),
          ...(roi ? { roi: coords.roi(view.roi) } : {})
        };
      }
    }
    paneViews[pane.id] = target;
  }
  return { ...state, paneViews, paneStokesRestores };
}
