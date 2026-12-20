import { describe, expect, it } from 'vitest';
import {
  buildExportBatchTarget,
  buildExportTarget,
  buildOpenedImageOptions,
  buildPathAwareOpenedImageLabels
} from '../src/app/viewer-app-selectors';
import { ViewerAppCore } from '../src/app/viewer-app-core';
import { buildViewerStateForLayer, createInitialState } from '../src/viewer-store';
import type { DecodedExrImage, OpenedImageSession } from '../src/types';
import { createLayerFromChannels } from './helpers/state-fixtures';

function createDecodedImage(): DecodedExrImage {
  return {
    width: 2,
    height: 1,
    layers: [createLayerFromChannels({ R: [1, 0], G: [1, 0], B: [1, 0] })]
  };
}

function createFile(name: string, webkitRelativePath: string): File {
  return {
    name,
    size: 3,
    webkitRelativePath,
    arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer
  } as unknown as File;
}

function createSession(args: {
  id: string;
  filename: string;
  displayName: string;
  displayNameIsCustom?: boolean;
  sourceDetail: string;
  decoded?: DecodedExrImage;
  activeLayer?: number;
}): OpenedImageSession {
  const decoded = args.decoded ?? createDecodedImage();
  return {
    id: args.id,
    filename: args.filename,
    displayName: args.displayName,
    displayNameIsCustom: args.displayNameIsCustom,
    fileSizeBytes: 3,
    source: {
      kind: 'file',
      file: createFile(args.filename, args.sourceDetail)
    },
    decoded,
    state: buildViewerStateForLayer(createInitialState(), decoded, args.activeLayer ?? 0)
  };
}

describe('path-aware opened image labels', () => {
  it('keeps fallback labels for unique basenames', () => {
    expect(buildPathAwareOpenedImageLabels([
      { fallbackLabel: 'beauty.exr', sourceDetail: 'shots/a/beauty.exr' },
      { fallbackLabel: 'depth.exr', sourceDetail: 'shots/a/depth.exr' }
    ])).toEqual(['beauty.exr', 'depth.exr']);
  });

  it('uses the shortest unique trailing path for duplicate relative-path basenames', () => {
    expect(buildPathAwareOpenedImageLabels([
      { fallbackLabel: 'image.exr', sourceDetail: 'shots/hoge/image.exr' },
      { fallbackLabel: 'image.exr (2)', sourceDetail: 'shots/fuga/image.exr' }
    ])).toEqual(['hoge/image.exr', 'fuga/image.exr']);
  });

  it('expands deeper when duplicate paths share a parent suffix', () => {
    expect(buildPathAwareOpenedImageLabels([
      { fallbackLabel: 'image.exr', sourceDetail: 'left/shot/a/image.exr' },
      { fallbackLabel: 'image.exr (2)', sourceDetail: 'right/shot/a/image.exr' }
    ])).toEqual(['left/shot/a/image.exr', 'right/shot/a/image.exr']);
  });

  it('keeps duplicate numbering when identical full paths cannot be separated by path', () => {
    expect(buildPathAwareOpenedImageLabels([
      { fallbackLabel: 'image.exr', sourceDetail: 'hoge/image.exr' },
      { fallbackLabel: 'image.exr (2)', sourceDetail: 'hoge/image.exr' }
    ])).toEqual(['hoge/image.exr', 'hoge/image.exr (2)']);
  });

  it('stops at the shortest unique suffix separately for paths of different depths', () => {
    expect(buildPathAwareOpenedImageLabels([
      { fallbackLabel: 'image.exr', sourceDetail: 'a/image.exr' },
      { fallbackLabel: 'image.exr (2)', sourceDetail: 'a/image.exr' },
      { fallbackLabel: 'image.exr (3)', sourceDetail: 'x/a/image.exr' },
      { fallbackLabel: 'image.exr (4)', sourceDetail: 'y/a/image.exr' },
      { fallbackLabel: 'image.exr (5)', sourceDetail: 'y/b/image.exr' }
    ])).toEqual(['a/image.exr', 'a/image.exr (2)', 'x/a/image.exr', 'y/a/image.exr', 'b/image.exr']);
  });

  it('uses numeric fallback only for duplicate basenames without path context', () => {
    expect(buildPathAwareOpenedImageLabels([
      { fallbackLabel: 'image.exr', sourceDetail: 'image.exr' },
      { fallbackLabel: 'image.exr (2)', sourceDetail: 'shots/fuga/image.exr' }
    ])).toEqual(['image.exr', 'fuga/image.exr']);
  });

  it('normalizes backslash separators before comparing paths', () => {
    expect(buildPathAwareOpenedImageLabels([
      { fallbackLabel: 'image.exr', sourceDetail: 'shots\\hoge\\image.exr' },
      { fallbackLabel: 'image.exr (2)', sourceDetail: 'shots\\fuga\\image.exr' }
    ])).toEqual(['hoge/image.exr', 'fuga/image.exr']);
  });
});

describe('opened image option labels', () => {
  it('marks pending opened-image reservations as thumbnail loading', () => {
    const core = new ViewerAppCore();
    core.dispatch({
      type: 'pendingOpenedImagesReserved',
      reservations: [{
        id: 'pending-1',
        filename: 'sphere_owl.exr',
        displayName: 'Hero Sphere',
        displayNameIsCustom: true,
        fileSizeBytes: 3,
        source: {
          kind: 'url',
          url: '/sphere_owl.exr'
        }
      }]
    });

    expect(buildOpenedImageOptions(core.getState())[0]).toMatchObject({
      label: 'Hero Sphere',
      displayNameIsCustom: true,
      thumbnailDataUrl: null,
      thumbnailLoading: true,
      selectable: false
    });
  });

  it('exposes pending opened-image memory status and retry state', () => {
    const core = new ViewerAppCore();
    core.dispatch({
      type: 'pendingOpenedImagesReserved',
      reservations: [{
        id: 'pending-1',
        filename: 'large.exr',
        displayName: 'large.exr',
        fileSizeBytes: 3,
        source: {
          kind: 'url',
          url: '/large.exr'
        }
      }]
    });
    core.dispatch({
      type: 'pendingOpenedImageStatusChanged',
      sessionId: 'pending-1',
      loadStatus: 'pausedMemoryPressure',
      retryable: true
    });

    expect(buildOpenedImageOptions(core.getState())[0]).toMatchObject({
      loadStatus: 'pausedMemoryPressure',
      statusText: 'Paused due to memory pressure',
      retryable: true,
      selectable: false
    });
  });

  it('tracks loaded opened-image thumbnail loading status until thumbnail generation finishes', () => {
    const core = new ViewerAppCore();
    core.dispatch({
      type: 'sessionLoaded',
      session: createSession({
        id: 'session-1',
        filename: 'image.exr',
        displayName: 'image.exr',
        sourceDetail: 'shots/image.exr'
      })
    });

    expect(buildOpenedImageOptions(core.getState())[0]).toMatchObject({
      thumbnailDataUrl: null,
      thumbnailLoading: true
    });

    core.dispatch({ type: 'thumbnailRequested', sessionId: 'session-1', token: 1 });
    core.dispatch({
      type: 'thumbnailReady',
      sessionId: 'session-1',
      token: 1,
      thumbnailDataUrl: 'data:image/png;base64,AAAA'
    });

    expect(buildOpenedImageOptions(core.getState())[0]).toMatchObject({
      thumbnailDataUrl: 'data:image/png;base64,AAAA',
      thumbnailLoading: false
    });

    core.dispatch({ type: 'thumbnailRequested', sessionId: 'session-1', token: 2 });

    expect(buildOpenedImageOptions(core.getState())[0]).toMatchObject({
      thumbnailDataUrl: 'data:image/png;base64,AAAA',
      thumbnailLoading: true
    });

    core.dispatch({
      type: 'thumbnailReady',
      sessionId: 'session-1',
      token: 2,
      thumbnailDataUrl: null
    });

    expect(buildOpenedImageOptions(core.getState())[0]).toMatchObject({
      thumbnailDataUrl: null,
      thumbnailLoading: false
    });
  });

  it('keeps URL query strings and absolute desktop paths out of archive names', () => {
    const core = new ViewerAppCore();
    for (const index of [1, 2]) {
      const session = createSession({
        id: `session-${index}`,
        filename: 'frame.exr',
        displayName: index === 1 ? 'frame.exr' : 'frame.exr (2)',
        sourceDetail: ''
      });
      session.source = { kind: 'url', url: 'https://example.com/shot/frame.exr?signature=temporary' };
      core.dispatch({ type: 'sessionLoaded', session });
    }
    const local = createSession({
      id: 'local', filename: 'plate.exr', displayName: 'plate.exr', sourceDetail: ''
    });
    local.source = {
      kind: 'path', grantId: 'local', path: '/home/artist/shot/plate.exr',
      filename: 'plate.exr', relativePath: 'shot/plate.exr', fileSizeBytes: 3
    };
    core.dispatch({ type: 'sessionLoaded', session: local });
    const files = buildExportBatchTarget(core.getState())!.files;
    expect(files.map((file) => file.label)).toEqual(['shot/frame.exr', 'shot/frame.exr (2)', 'plate.exr']);
    expect(files.map((file) => file.sourcePath)).toEqual(['frame.exr', 'frame.exr', 'shot/plate.exr']);
  });

  it('shows compact path labels for folder-loaded duplicate basenames', () => {
    const core = new ViewerAppCore();
    core.dispatch({
      type: 'sessionLoaded',
      session: createSession({
        id: 'session-1',
        filename: 'image.exr',
        displayName: 'image.exr',
        sourceDetail: 'shots/hoge/image.exr'
      })
    });
    core.dispatch({
      type: 'sessionLoaded',
      session: createSession({
        id: 'session-2',
        filename: 'image.exr',
        displayName: 'image.exr (2)',
        sourceDetail: 'shots/fuga/image.exr'
      })
    });

    expect(buildOpenedImageOptions(core.getState()).map((option) => option.label)).toEqual([
      'hoge/image.exr',
      'fuga/image.exr'
    ]);
    expect(buildOpenedImageOptions(core.getState()).map((option) => option.sourceDetail)).toEqual([
      'shots/hoge/image.exr',
      'shots/fuga/image.exr'
    ]);
  });

  it('uses custom display names directly while preserving path-aware labels for non-custom duplicates', () => {
    const core = new ViewerAppCore();
    core.dispatch({
      type: 'sessionLoaded',
      session: createSession({
        id: 'session-1',
        filename: 'image.exr',
        displayName: 'Hero Plate.exr',
        displayNameIsCustom: true,
        sourceDetail: 'shots/custom/image.exr'
      })
    });
    core.dispatch({
      type: 'sessionLoaded',
      session: createSession({
        id: 'session-2',
        filename: 'image.exr',
        displayName: 'image.exr',
        sourceDetail: 'shots/hoge/image.exr'
      })
    });
    core.dispatch({
      type: 'sessionLoaded',
      session: createSession({
        id: 'session-3',
        filename: 'image.exr',
        displayName: 'image.exr (2)',
        sourceDetail: 'shots/fuga/image.exr'
      })
    });

    expect(buildOpenedImageOptions(core.getState()).map((option) => option.label)).toEqual([
      'Hero Plate.exr',
      'hoge/image.exr',
      'fuga/image.exr'
    ]);
    expect(buildOpenedImageOptions(core.getState())[0]).toMatchObject({
      label: 'Hero Plate.exr',
      displayNameIsCustom: true
    });
  });

  it('uses custom display names for export defaults and batch labels without changing source paths', () => {
    const core = new ViewerAppCore();
    core.dispatch({
      type: 'sessionLoaded',
      session: createSession({
        id: 'session-1',
        filename: 'image.exr',
        displayName: 'Hero Plate.exr',
        displayNameIsCustom: true,
        sourceDetail: 'shots/hoge/image.exr'
      })
    });

    const state = core.getState();
    const session = state.sessions[0] ?? null;
    const batchTarget = buildExportBatchTarget(state);

    expect(buildExportTarget(session)).toEqual({ filename: 'Hero Plate.png' });
    expect(batchTarget?.files[0]).toMatchObject({
      sessionId: 'session-1',
      filename: 'image.exr',
      label: 'Hero Plate.exr',
      sourcePath: 'shots/hoge/image.exr'
    });
  });

  it('includes each opened file effective active-layer metadata', () => {
    const core = new ViewerAppCore();
    const decoded = {
      width: 2,
      height: 1,
      layers: [
        {
          ...createLayerFromChannels({ R: [1, 0] }, 'beauty'),
          metadata: [{ key: 'compression', label: 'Compression', value: 'PIZ' }]
        },
        {
          ...createLayerFromChannels({ Z: [0.5, 0.25] }, 'depth'),
          metadata: [{ key: 'name', label: 'Name', value: 'depth' }]
        }
      ]
    };

    core.dispatch({
      type: 'sessionLoaded',
      session: createSession({
        id: 'session-1',
        filename: 'layered.exr',
        displayName: 'layered.exr',
        sourceDetail: 'shots/layered.exr',
        decoded
      })
    });

    expect(buildOpenedImageOptions(core.getState())[0]?.metadata).toEqual([
      { key: 'compression', label: 'Compression', value: 'PIZ' }
    ]);

    core.dispatch({
      type: 'sessionLoaded',
      activate: false,
      session: createSession({
        id: 'session-2',
        filename: 'inactive-layered.exr',
        displayName: 'inactive-layered.exr',
        sourceDetail: 'shots/inactive-layered.exr',
        decoded,
        activeLayer: 1
      })
    });

    expect(buildOpenedImageOptions(core.getState())[1]?.metadata).toEqual([
      { key: 'name', label: 'Name', value: 'depth' }
    ]);

    core.dispatch({ type: 'activeLayerSet', activeLayer: 1 });

    expect(buildOpenedImageOptions(core.getState())[0]?.metadata).toEqual([
      { key: 'name', label: 'Name', value: 'depth' }
    ]);
    expect(buildOpenedImageOptions(core.getState())[1]?.metadata).toEqual([
      { key: 'name', label: 'Name', value: 'depth' }
    ]);
  });
});
