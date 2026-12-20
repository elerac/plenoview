import { describe, expect, it } from 'vitest';
import { ViewerAppCore } from '../src/app/viewer-app-core';
import { createViewerRenderSnapshotSelector } from '../src/app/viewer-app-render';
import { selectViewerPaneLabels } from '../src/app/viewer-pane-state';
import { buildViewerStateForLayer, createInitialState } from '../src/viewer-store';
import type { OpenedImageSession } from '../src/types';
import { createChannelMonoSelection, createLayerFromChannels, createStokesSelection } from './helpers/state-fixtures';

function image(id: string, width = 8): OpenedImageSession {
  const pixels = new Float32Array(width * width);
  const decoded = {
    width, height: width, layers: [createLayerFromChannels({ R: pixels, G: pixels, B: pixels }, 'color')]
  };
  const state = buildViewerStateForLayer(createInitialState(), decoded);
  return {
    id, filename: id, displayName: id, fileSizeBytes: 512,
    source: { kind: 'url', url: '/' + id }, decoded, state
  };
}

function comparison() {
  const core = new ViewerAppCore();
  const first = image('ref.exr');
  core.dispatch({ type: 'sessionLoaded', session: first });
  core.dispatch({ type: 'viewerPaneSplit', orientation: 'vertical' });
  return core;
}

const rect = { x0: 2, y0: 1, x1: 5, y1: 6 };
const point = { ix: 3, iy: 4 };

describe('comparison panes', () => {
  it('keeps independent channels and exposures on shared data, including swap, clone, maximize and close', () => {
    const core = comparison();
    const render = createViewerRenderSnapshotSelector();
    const red = createChannelMonoSelection('R');
    core.dispatch({ type: 'displaySelectionSet', displaySelection: red });
    core.dispatch({ type: 'exposureSet', exposureEv: 3 });
    const [a, b] = render(core.getState()).paneRenderSources;
    expect(a.session.decoded).toBe(b.session.decoded);
    expect(a.renderState.exposureEv).toBe(0);
    expect(b.renderState.exposureEv).toBe(3);
    expect(selectViewerPaneLabels(core.getState())).toEqual({
      A: { file: 'ref.exr', channel: 'RGB' },
      B: { file: 'ref.exr', channel: 'R' }
    });
    core.dispatch({ type: 'viewerPaneAction', action: { kind: 'swap', firstId: 'A', secondId: 'B' } });
    expect(render(core.getState()).paneRenderSources[0].renderState.displaySelection).toEqual(red);
    core.dispatch({ type: 'viewerPaneAction', action: { kind: 'maximize', id: 'A' } });
    expect(render(core.getState()).paneRenderSources).toHaveLength(1);
    expect(core.getState().sessionState.exposureEv).toBe(0);
    core.dispatch({ type: 'viewerPaneAction', action: { kind: 'maximize', id: 'A' } });
    core.dispatch({ type: 'viewerPaneActivated', path: [0] });
    expect(core.getState().sessionState.displaySelection).toEqual(red);
    core.dispatch({ type: 'viewerPaneAction', action: { kind: 'preset', preset: '2x2' } });
    expect(core.getState().paneViews.D.displaySelection).toEqual(red);
    core.dispatch({ type: 'viewerPaneAction', action: { kind: 'preset', preset: '2' } });
    expect(Object.keys(core.getState().paneViews)).toHaveLength(4);
    expect(render(core.getState()).paneRenderSources).toHaveLength(2);
    core.dispatch({ type: 'viewerPaneAction', action: { kind: 'close', id: 'B' } });
    expect(Object.keys(core.getState().paneViews).sort()).toEqual(['A', 'C', 'D']);
    expect(core.getState().paneViews.D.displaySelection).toEqual(red);
    expect(core.getState().sessionState.exposureEv).toBe(0);
    expect(core.getState().sessions).toHaveLength(1);
  });

  it('keeps hidden views out of both navigation sync and rendering until recalled', () => {
    const core = comparison();
    const render = createViewerRenderSnapshotSelector();
    core.dispatch({ type: 'viewerPaneAction', action: { kind: 'preset', preset: '2x2' } });
    core.dispatch({ type: 'viewerPaneActivated', path: [1, 0] });
    core.dispatch({ type: 'exposureSet', exposureEv: -2 });
    core.dispatch({ type: 'displaySelectionSet', displaySelection: createChannelMonoSelection('G') });
    core.dispatch({ type: 'viewerPaneActivated', path: [0, 0] });
    core.dispatch({ type: 'viewerPaneActivated', path: [1, 1] });
    core.dispatch({ type: 'viewerPaneAction', action: { kind: 'preset', preset: '2' } });
    const parked = core.getState().paneViews.C;
    core.dispatch({ type: 'viewerStateEdited', patch: { zoom: 3, panX: 2 } });
    core.dispatch({ type: 'roiSet', roi: rect });
    expect(core.getState().paneViews.C).toEqual(parked);
    const other = core.getState().paneViews.A;
    core.dispatch({ type: 'viewerPaneAction', action: { kind: 'preset', preset: 'single' } });
    core.dispatch({ type: 'viewerStateEdited', patch: { zoom: 4 } });
    expect(render(core.getState()).paneRenderSources).toHaveLength(1);
    expect(core.getState().paneViews.A).toEqual(other);
    core.dispatch({ type: 'viewerPaneAction', action: { kind: 'preset', preset: '2x2' } });
    expect(render(core.getState()).paneRenderSources).toHaveLength(4);
    expect(core.getState().paneViews.C).toEqual(parked);
    core.dispatch({ type: 'viewerPaneActivated', path: [1, 0] });
    expect(core.getState().sessionState).toMatchObject({ exposureEv: -2, displaySelection: createChannelMonoSelection('G') });
  });

  it('recalls a hidden file and removes any stale assignments when the file closes', () => {
    const core = comparison();
    core.dispatch({ type: 'viewerPaneAction', action: { kind: 'preset', preset: '2x2' } });
    core.dispatch({ type: 'viewerPaneActivated', path: [1, 0] });
    core.dispatch({ type: 'sessionLoaded', session: image('other.exr') });
    core.dispatch({ type: 'exposureSet', exposureEv: 2 });
    core.dispatch({ type: 'viewerPaneActivated', path: [0, 0] });
    core.dispatch({ type: 'viewerPaneActivated', path: [1, 1] });
    core.dispatch({ type: 'viewerPaneAction', action: { kind: 'preset', preset: '2' } });
    expect(selectViewerPaneLabels(core.getState()).C.file).toBe('other.exr');
    core.dispatch({ type: 'viewerPaneAction', action: { kind: 'show', id: 'C' } });
    expect(core.getState().activeSessionId).toBe('other.exr');
    expect(core.getState().sessionState.exposureEv).toBe(2);
    core.dispatch({ type: 'viewerPaneAction', action: { kind: 'show', id: 'D' } });
    core.dispatch({ type: 'sessionClosed', sessionId: 'other.exr' });
    core.dispatch({ type: 'viewerPaneAction', action: { kind: 'preset', preset: '2x2' } });
    expect(selectViewerPaneLabels(core.getState()).C.file).toBe('ref.exr');
  });

  it('restores the original palette independently when leaving a polarization channel', () => {
    const core = new ViewerAppCore();
    const source = image('polarization');
    const values = new Float32Array(64);
    source.decoded.layers[0] = createLayerFromChannels({ R: values, S0: values, S1: values, S2: values });
    source.state.displaySelection = createChannelMonoSelection('R');
    core.dispatch({ type: 'sessionLoaded', session: source });
    core.dispatch({ type: 'viewerPaneSplit', orientation: 'vertical' });
    core.dispatch({ type: 'colormapGammaSet', gamma: 2 });
    core.dispatch({ type: 'displaySelectionSet', displaySelection: createStokesSelection('dolp') });
    core.dispatch({ type: 'viewerPaneActivated', path: [0] });
    core.dispatch({ type: 'colormapGammaSet', gamma: 3 });
    core.dispatch({ type: 'displaySelectionSet', displaySelection: createStokesSelection('aolp') });
    core.dispatch({ type: 'viewerPaneActivated', path: [1] });
    core.dispatch({ type: 'displaySelectionSet', displaySelection: createChannelMonoSelection('R') });
    expect(core.getState().sessionState.colormapGamma).toBe(2);
    core.dispatch({ type: 'viewerPaneActivated', path: [0] });
    core.dispatch({ type: 'displaySelectionSet', displaySelection: createChannelMonoSelection('R') });
    expect(core.getState().sessionState.colormapGamma).toBe(3);
  });

  it('synchronizes hover, draft, locked and committed coordinates and preserves independent edits when unlinked', () => {
    const core = comparison();
    const render = createViewerRenderSnapshotSelector();
    core.dispatch({ type: 'interactionStatePublished', interactionState: {
      ...core.getState().interactionState, hoveredPixel: point, draftRoi: rect
    } });
    expect(render(core.getState()).paneRenderSources[0].renderState).toMatchObject({ hoveredPixel: point, draftRoi: rect });
    core.dispatch({ type: 'viewerStateEdited', patch: { zoom: 3, panX: 2 } });
    core.dispatch({ type: 'lockedPixelSet', pixel: point });
    core.dispatch({ type: 'roiSet', roi: rect });
    core.dispatch({ type: 'viewerPaneAction', action: { kind: 'sync', patch: { view: false, cursor: false, roi: false } } });
    core.dispatch({ type: 'viewerStateEdited', patch: { zoom: 4 } });
    core.dispatch({ type: 'lockedPixelSet', pixel: null });
    core.dispatch({ type: 'roiSet', roi: null });
    core.dispatch({ type: 'viewerPaneActivated', path: [0] });
    expect(core.getState().sessionState).toMatchObject({ zoom: 3, panX: 2, lockedPixel: point, roi: rect });
    core.dispatch({ type: 'viewerPaneAction', action: { kind: 'sync', patch: { view: true, cursor: true } } });
    expect(core.getState().paneViews.B).toMatchObject({ zoom: 3, lockedPixel: point, roi: null });
  });

  it('maps relative coordinates across resolutions without accumulating rounding errors when activating panes', () => {
    const core = comparison();
    core.dispatch({ type: 'viewerPaneAction', action: { kind: 'sync', patch: { mode: 'normalized' } } });
    core.dispatch({ type: 'viewerStateEdited', patch: { zoom: 2, panX: 5, panY: 3 } });
    core.dispatch({ type: 'lockedPixelSet', pixel: point });
    core.dispatch({ type: 'roiSet', roi: rect });
    core.dispatch({ type: 'sessionLoaded', session: image('half.exr', 4) });
    expect(core.getState().sessionState).toMatchObject({
      zoom: 4, panX: 2.5, panY: 1.5, lockedPixel: { ix: 1, iy: 2 },
      roi: { x0: 1, y0: 0, x1: 2, y1: 3 }
    });
    core.dispatch({ type: 'viewerPaneActivated', path: [0] });
    expect(core.getState().sessionState).toMatchObject({ zoom: 2, lockedPixel: point, roi: rect });
    core.dispatch({ type: 'viewerPaneAction', action: { kind: 'close', id: 'A' } });
    expect(core.getState().sessionState.zoom).toBe(4);
    expect(core.getState().activeSessionId).toBe('half.exr');
  });

  it('honors EXR display offsets and excludes padding from linked measurements', () => {
    const core = comparison();
    const second = image('crop');
    second.decoded.layers[0].metadata = [
      { key: 'displayWindow', label: '', value: '[1,1]-[8,8]' },
      { key: 'dataWindow', label: '', value: '[4,2]-[7,6]' }
    ];
    core.dispatch({ type: 'sessionLoaded', session: second, activate: false });
    core.dispatch({ type: 'viewerPaneSessionAssigned', sessionId: second.id, panePath: [0] });
    core.dispatch({ type: 'lockedPixelSet', pixel: point });
    core.dispatch({ type: 'roiSet', roi: rect });
    expect(core.getState().paneViews.A).toMatchObject({ lockedPixel: null, roi: { x0: 3, y0: 1, x1: 4, y1: 5 } });
    core.dispatch({ type: 'roiSet', roi: { ...rect, x1: 3 } });
    expect(core.getState().paneViews.A.roi).toBeNull();
  });
});
