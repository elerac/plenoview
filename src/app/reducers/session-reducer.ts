import { buildSessionDisplayName, cloneViewerSessionState, collectSessionDisplayNames } from '../../session-state';
import { createInteractionState } from '../../view-state';
import { buildViewerStateForLayer } from '../../viewer-store';
import {
  assignActiveViewerPaneSession,
  assignViewerPaneSession,
  getActiveViewerPaneSessionId,
  pruneViewerPaneSessions,
  resetViewerPaneLayout,
  sameViewerPaneLayout
} from '../../viewer-pane-layout';
import { selectActiveSession } from '../viewer-app-selectors';
import {
  buildResetSessionState,
  buildSwitchedSessionState,
  createClearedViewerState
} from '../session-resource';
import type { ViewerAppState, ViewerIntent } from '../viewer-app-types';
import {
  patchSessionState,
  updateActiveSessionStoredState,
  type ViewerReducerContext
} from './shared';

export function sessionReducer(
  state: ViewerAppState,
  intent: ViewerIntent,
  _context: ViewerReducerContext
): ViewerAppState {
  switch (intent.type) {
    case 'pendingOpenedImagesReserved': {
      if (intent.reservations.length === 0) {
        return state;
      }

      const existingIds = new Set([
        ...state.sessions.map((session) => session.id),
        ...state.pendingOpenedImages.map((reservation) => reservation.id)
      ]);
      const reservations = intent.reservations.filter((reservation) => !existingIds.has(reservation.id));
      if (reservations.length === 0) {
        return state;
      }

      return {
        ...state,
        pendingOpenedImages: [
          ...state.pendingOpenedImages,
          ...reservations
        ]
      };
    }
    case 'pendingOpenedImagesCleared': {
      if (state.pendingOpenedImages.length === 0) {
        return state;
      }

      if (!intent.sessionIds) {
        return {
          ...state,
          pendingOpenedImages: []
        };
      }

      const removeIds = new Set(intent.sessionIds);
      const pendingOpenedImages = state.pendingOpenedImages.filter((reservation) => !removeIds.has(reservation.id));
      return pendingOpenedImages.length === state.pendingOpenedImages.length
        ? state
        : {
            ...state,
            pendingOpenedImages
          };
    }
    case 'pendingOpenedImageStatusChanged': {
      let changed = false;
      const pendingOpenedImages = state.pendingOpenedImages.map((reservation) => {
        if (reservation.id !== intent.sessionId) {
          return reservation;
        }

        const retryable = intent.retryable === true;
        if (reservation.loadStatus === intent.loadStatus && (reservation.retryable === true) === retryable) {
          return reservation;
        }

        changed = true;
        return {
          ...reservation,
          loadStatus: intent.loadStatus,
          ...(retryable ? { retryable: true } : { retryable: undefined })
        };
      });

      return changed
        ? {
            ...state,
            pendingOpenedImages
          }
        : state;
    }
    case 'sessionLoaded': {
      const shouldActivate = intent.activate !== false || !selectActiveSession(state);
      const pendingOpenedImages = state.pendingOpenedImages.filter(
        (reservation) => reservation.id !== intent.session.id
      );
      if (!shouldActivate) {
        return {
          ...state,
          sessions: [...state.sessions, intent.session],
          pendingOpenedImages
        };
      }

      return {
        ...state,
        sessions: [...state.sessions, intent.session],
        pendingOpenedImages,
        activeSessionId: intent.session.id,
        sessionState: cloneViewerSessionState(intent.session.state),
        interactionState: createInteractionState(intent.session.state),
        viewerPaneLayout: assignActiveViewerPaneSession(state.viewerPaneLayout, intent.session.id)
      };
    }
    case 'sessionReloaded': {
      const exists = state.sessions.find((session) => session.id === intent.sessionId);
      if (!exists) {
        return state;
      }

      const sessions = state.sessions.map((session) => (session.id === intent.sessionId ? intent.session : session));
      if (state.activeSessionId !== intent.sessionId) {
        return {
          ...state,
          sessions
        };
      }

      return {
        ...state,
        sessions,
        sessionState: cloneViewerSessionState(intent.session.state),
        interactionState: createInteractionState(intent.session.state)
      };
    }
    case 'sessionDisplayNameChanged': {
      const displayName = intent.displayName.trim();
      if (!displayName) {
        return state;
      }

      const session = state.sessions.find((item) => item.id === intent.sessionId);
      if (!session || session.displayName === displayName) {
        return state;
      }

      const existingNames = collectSessionDisplayNames([...state.sessions, ...state.pendingOpenedImages], session.id);
      return {
        ...state,
        sessions: state.sessions.map((item) => {
          return item.id === intent.sessionId
            ? {
                ...item,
                displayName: buildSessionDisplayName(displayName, existingNames),
                displayNameIsCustom: true
              }
            : item;
        })
      };
    }
    case 'activeSessionSwitched': {
      const nextSession = state.sessions.find((session) => session.id === intent.sessionId);
      if (!nextSession) {
        return state;
      }

      const viewerPaneLayout = intent.panePath
        ? assignViewerPaneSession(state.viewerPaneLayout, intent.panePath, nextSession.id, true)
        : assignActiveViewerPaneSession(state.viewerPaneLayout, nextSession.id);
      if (state.activeSessionId === nextSession.id) {
        return sameViewerPaneLayout(state.viewerPaneLayout, viewerPaneLayout)
          ? state
          : {
              ...state,
              viewerPaneLayout
            };
      }

      const nextSessionState = buildSwitchedSessionState(
        nextSession,
        state.sessionState,
        selectActiveSession(state)?.decoded ?? null,
        {
          autoFitViewport: state.autoFitImageOnSelect ? intent.viewport ?? null : null,
          autoFitInsets: state.autoFitImageOnSelect ? intent.fitInsets ?? null : null,
          stokesParameterVisibility: state.stokesParameterVisibility,
          spectralRgbGroupingEnabled: state.spectralRgbGroupingEnabled,
          channelRecognitionSettings: state.channelRecognitionSettings,
          channelRecognitionNameRules: state.channelRecognitionNameRules
        }
      );
      const sessionsWithCurrentState = updateActiveSessionStoredState(
        state.sessions,
        state.activeSessionId,
        state.sessionState
      );
      return {
        ...state,
        sessions: updateActiveSessionStoredState(sessionsWithCurrentState, nextSession.id, nextSessionState),
        activeSessionId: nextSession.id,
        sessionState: nextSessionState,
        interactionState: createInteractionState(nextSessionState),
        viewerPaneLayout
      };
    }
    case 'viewerPaneActivated': {
      const sessionId = getActiveViewerPaneSessionId(state.viewerPaneLayout);
      if (!sessionId || sessionId === state.activeSessionId) {
        return state;
      }

      const nextSession = state.sessions.find((session) => session.id === sessionId);
      if (!nextSession) {
        return state;
      }

      const nextSessionState = buildViewerStateForLayer(
        cloneViewerSessionState(nextSession.state),
        nextSession.decoded,
        nextSession.state.activeLayer,
        {
          stokesParameterVisibility: state.stokesParameterVisibility,
          spectralRgbGroupingEnabled: state.spectralRgbGroupingEnabled,
          channelRecognitionSettings: state.channelRecognitionSettings,
          channelRecognitionNameRules: state.channelRecognitionNameRules
        }
      );
      return {
        ...state,
        sessions: updateActiveSessionStoredState(state.sessions, state.activeSessionId, state.sessionState),
        activeSessionId: nextSession.id,
        sessionState: nextSessionState,
        interactionState: createInteractionState(nextSessionState)
      };
    }
    case 'viewerPaneSessionAssigned': {
      const session = state.sessions.find((item) => item.id === intent.sessionId);
      if (!session) {
        return state;
      }

      const viewerPaneLayout = assignViewerPaneSession(
        state.viewerPaneLayout,
        intent.panePath,
        session.id,
        false
      );
      return sameViewerPaneLayout(state.viewerPaneLayout, viewerPaneLayout)
        ? state
        : {
            ...state,
            viewerPaneLayout
          };
    }
    case 'sessionsReordered': {
      if (state.sessions.length <= 1) {
        return state;
      }

      const draggedIndex = state.sessions.findIndex((session) => session.id === intent.draggedSessionId);
      if (draggedIndex < 0) {
        return state;
      }

      const remaining = [...state.sessions];
      const [draggedSession] = remaining.splice(draggedIndex, 1);
      if (!draggedSession) {
        return state;
      }

      const targetIndex = remaining.findIndex((session) => session.id === intent.targetSessionId);
      if (targetIndex < 0) {
        return state;
      }

      const insertionIndex = intent.placement === 'before' ? targetIndex : targetIndex + 1;
      const reordered = [...remaining];
      reordered.splice(insertionIndex, 0, draggedSession);
      return {
        ...state,
        sessions: reordered
      };
    }
    case 'sessionClosed': {
      const removeIndex = state.sessions.findIndex((session) => session.id === intent.sessionId);
      if (removeIndex < 0) {
        const pendingOpenedImages = state.pendingOpenedImages.filter(
          (reservation) => reservation.id !== intent.sessionId
        );
        return pendingOpenedImages.length === state.pendingOpenedImages.length
          ? state
          : {
              ...state,
              pendingOpenedImages
            };
      }

      const removingActive = state.activeSessionId === intent.sessionId;
      const removedSession = state.sessions[removeIndex] ?? null;
      const remainingSessions = state.sessions.filter((session) => session.id !== intent.sessionId);

      if (!removingActive) {
        const validSessionIds = new Set(remainingSessions.map((session) => session.id));
        const fallbackSessionId = state.activeSessionId && validSessionIds.has(state.activeSessionId)
          ? state.activeSessionId
          : remainingSessions[0]?.id ?? null;
        return {
          ...state,
          sessions: remainingSessions,
          pendingOpenedImages: state.pendingOpenedImages.filter(
            (reservation) => reservation.id !== intent.sessionId
          ),
          viewerPaneLayout: pruneViewerPaneSessions(state.viewerPaneLayout, validSessionIds, fallbackSessionId)
        };
      }

      if (remainingSessions.length === 0) {
        const cleared = createClearedViewerState(state.defaultColormapId);
        return {
          ...state,
          sessions: [],
          activeSessionId: null,
          sessionState: cleared,
          interactionState: createInteractionState(cleared),
          viewerPaneLayout: resetViewerPaneLayout(null)
        };
      }

      const nextIndex = Math.min(removeIndex, remainingSessions.length - 1);
      const nextSession = remainingSessions[nextIndex];
      if (!nextSession) {
        return state;
      }

      const nextSessionState = buildSwitchedSessionState(
        nextSession,
        state.sessionState,
        removedSession?.decoded ?? null,
        {
          stokesParameterVisibility: state.stokesParameterVisibility,
          spectralRgbGroupingEnabled: state.spectralRgbGroupingEnabled,
          channelRecognitionSettings: state.channelRecognitionSettings,
          channelRecognitionNameRules: state.channelRecognitionNameRules
        }
      );
      return {
        ...state,
        sessions: remainingSessions,
        pendingOpenedImages: state.pendingOpenedImages.filter(
          (reservation) => reservation.id !== intent.sessionId
        ),
        activeSessionId: nextSession.id,
        sessionState: nextSessionState,
        interactionState: createInteractionState(nextSessionState),
        viewerPaneLayout: pruneViewerPaneSessions(
          state.viewerPaneLayout,
          new Set(remainingSessions.map((session) => session.id)),
          nextSession.id
        )
      };
    }
    case 'allSessionsClosed': {
      const cleared = createClearedViewerState(state.defaultColormapId);
      return {
        ...state,
        sessions: [],
        pendingOpenedImages: [],
        activeSessionId: null,
        sessionState: cleared,
        interactionState: createInteractionState(cleared),
        viewerPaneLayout: resetViewerPaneLayout(null)
      };
    }
    case 'activeSessionReset': {
      const nextSessionState = buildResetSessionState(
        selectActiveSession(state),
        state.sessionState,
        state.defaultColormapId,
        intent.viewport,
        intent.fitInsets,
        {
          stokesParameterVisibility: state.stokesParameterVisibility,
          spectralRgbGroupingEnabled: state.spectralRgbGroupingEnabled,
          channelRecognitionSettings: state.channelRecognitionSettings,
          channelRecognitionNameRules: state.channelRecognitionNameRules
        }
      );
      return patchSessionState(state, nextSessionState, {
        syncInteractionView: true,
        clearHover: true,
        resetDisplayRangeContext: true
      });
    }
    default:
      return state;
  }
}
