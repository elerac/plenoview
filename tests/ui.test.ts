// @vitest-environment jsdom

import { applyViewerPaneAction, createSinglePaneLayout, splitActiveViewerPane } from '../src/viewer-pane-layout';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildChannelViewItems, getChannelViewSwatches } from '../src/channel-view-items';
import { getPanelSplitSizeRange } from '../src/ui/layout-split-controller';
import {
  clampPanelSplitSizes,
  getPanelSplitKeyboardAction,
  parsePanelSplitStorageValue
} from '../src/ui/layout-split-controller';
import {
  buildExportBatchColumns,
  buildExportBatchChannelFilenameToken,
  buildExportBatchOutputFilename,
  buildExportBatchScreenshotOutputFilename
} from '../src/ui/export-image-batch-dialog';
import {
  ProgressiveLoadingOverlayDisclosure,
  type LoadingOverlayPhase
} from '../src/ui/loading-overlay-disclosure';
import {
  formatDisplayCacheBudgetLabel,
  formatDisplayCacheUsageText,
  getDisplayCacheMemoryUsageState,
  getDisplayCacheUsageState
} from '../src/ui/opened-images-panel';
import { type PanelSplitMetrics } from '../src/ui/panel-layout-types';
import { formatProbeCoordinates } from '../src/ui/probe-readout';
import { getListboxOptionIndexAtClientY } from '../src/ui/render-helpers';
import { preloadExportDialogs, ViewerUi } from '../src/ui/viewer-ui';
import { SPECTRUM_LATTICE_THEME_ID, THEME_STORAGE_KEY } from '../src/theme';
import {
  VIEWER_BACKGROUNDS,
  VIEWER_BACKGROUND_STORAGE_KEY
} from '../src/viewer-background-settings';
import type { ExportImagePreviewRequest, ViewerMode, ViewportRect } from '../src/types';
import {
  createDefaultStokesColormapDefaultSettings,
  createDefaultStokesParameterVisibilitySettings
} from '../src/stokes';
import {
  CHANNEL_RECOGNITION_SETTINGS_STORAGE_KEY,
  CHANNEL_RECOGNITION_SETTING_DESCRIPTORS,
  createDefaultChannelRecognitionSettings,
  type ChannelRecognitionSettingId
} from '../src/channel-recognition-settings';
import { createDefaultChannelRecognitionNameRules } from '../src/channel-recognition-name-rules';
import { AUTO_EXPOSURE_PERCENTILE } from '../src/auto-exposure';
import { EXPOSURE_RANGE_STORAGE_KEY } from '../src/exposure-settings';
import {
  getDefaultImageLoadWorkers,
  IMAGE_LOAD_WORKERS_STORAGE_KEY
} from '../src/image-load-workers';
import { SPECTRAL_RGB_GROUPING_STORAGE_KEY } from '../src/spectral-default-settings';
import {
  createDefaultEnvironmentSphereMaterial,
  normalizeEnvironmentSphereMaterial,
  type EnvironmentSphereMaterialPatch
} from '../src/environment-sphere-material';

const AUTO_EXPOSURE_PERCENTILE_STORAGE_KEY = 'plenoview:auto-exposure-percentile:v1';
const SPECTRUM_LATTICE_MOTION_STORAGE_KEY = 'plenoview:spectrum-lattice-motion:v1';
const RULERS_VISIBLE_STORAGE_KEY = 'plenoview:rulers-visible:v1';

function getRecognitionCheckbox(id: ChannelRecognitionSettingId): HTMLInputElement {
  return document.querySelector<HTMLInputElement>(`input[data-channel-recognition-setting="${id}"]`)!;
}

interface ResizeObserverRegistration {
  callback: ResizeObserverCallback;
  observedElements: Element[];
}

const resizeObserverRegistrations: ResizeObserverRegistration[] = [];

// Exercise the synchronous path after hover/focus. Browser tests cover cold imports.
beforeAll(async () => {
  await preloadExportDialogs();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  delete document.documentElement.dataset.theme;
  delete window.__openExrViewerInteractionTrace;
  window.localStorage.clear();
  resizeObserverRegistrations.length = 0;
});

describe('first export dialog request', () => {
  it.each(['open', 'escape', 'switch', 'dispose'])('handles %s while the dialog code loads', async (action) => {
    vi.resetModules();
    const { ViewerUi: ColdViewerUi } = await import('../src/ui/viewer-ui');
    installUiFixture();
    const ui = new ColdViewerUi(createUiCallbacks());
    try {
      ui.setOpenedImageOptions([{ id: 'first', label: 'first.exr' }], 'first');
      ui.setExportTarget({ filename: 'first.png' });
      document.getElementById('export-image-button')!.click();
      const backdrop = document.getElementById('export-dialog-backdrop')!;
      expect(backdrop.classList.contains('hidden')).toBe(true);
      if (action === 'escape') {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      } else if (action === 'switch') {
        ui.setOpenedImageOptions([{ id: 'second', label: 'second.exr' }], 'second');
        ui.setExportTarget({ filename: 'second.png' });
      } else if (action === 'dispose') {
        ui.dispose();
      }
      await vi.dynamicImportSettled();
      expect(backdrop.classList.contains('hidden')).toBe(action !== 'open');
      if (action === 'open') {
        expect((document.getElementById('export-filename-input') as HTMLInputElement).value).toBe('first.png');
      }
    } finally {
      ui.dispose();
    }
  });
});

describe('progressive loading overlay disclosure', () => {
  function createDisclosure(): {
    disclosure: ProgressiveLoadingOverlayDisclosure;
    phases: LoadingOverlayPhase[];
  } {
    const phases: LoadingOverlayPhase[] = [];
    return {
      disclosure: new ProgressiveLoadingOverlayDisclosure((phase) => {
        phases.push(phase);
      }),
      phases
    };
  }

  it('does not reveal loading UI when loading finishes before 200 ms', () => {
    vi.useFakeTimers();
    const { disclosure, phases } = createDisclosure();

    disclosure.setLoading(true);
    vi.advanceTimersByTime(199);
    disclosure.setLoading(false);
    vi.advanceTimersByTime(1000);

    expect(phases).toEqual(['hidden', 'hidden']);
    expect(phases).not.toContain('subtle');
    expect(phases).not.toContain('darkening');
    expect(phases).not.toContain('message');
  });

  it('shows only the subtle indicator from 200 ms until 1 s', () => {
    vi.useFakeTimers();
    const { disclosure, phases } = createDisclosure();

    disclosure.setLoading(true);
    vi.advanceTimersByTime(200);
    vi.advanceTimersByTime(799);

    expect(phases).toEqual(['hidden', 'subtle']);
  });

  it('starts darkening at 1 s without showing the explicit message yet', () => {
    vi.useFakeTimers();
    const { disclosure, phases } = createDisclosure();

    disclosure.setLoading(true);
    vi.advanceTimersByTime(1000);

    expect(phases).toEqual(['hidden', 'subtle', 'darkening']);
    expect(phases).not.toContain('message');
  });

  it('shows the explicit message after the 0.5 s darkening transition', () => {
    vi.useFakeTimers();
    const { disclosure, phases } = createDisclosure();

    disclosure.setLoading(true);
    vi.advanceTimersByTime(1499);

    expect(phases).toEqual(['hidden', 'subtle', 'darkening']);

    vi.advanceTimersByTime(1);

    expect(phases).toEqual(['hidden', 'subtle', 'darkening', 'message']);
  });

  it('hides and clears pending phases after the subtle state', () => {
    vi.useFakeTimers();
    const { disclosure, phases } = createDisclosure();

    disclosure.setLoading(true);
    vi.advanceTimersByTime(200);
    disclosure.setLoading(false);
    vi.advanceTimersByTime(1000);

    expect(phases).toEqual(['hidden', 'subtle', 'hidden']);
  });

  it('hides and clears pending phases after the darkening state', () => {
    vi.useFakeTimers();
    const { disclosure, phases } = createDisclosure();

    disclosure.setLoading(true);
    vi.advanceTimersByTime(1000);
    disclosure.setLoading(false);
    vi.advanceTimersByTime(500);

    expect(phases).toEqual(['hidden', 'subtle', 'darkening', 'hidden']);
  });

  it('hides after the explicit message state', () => {
    vi.useFakeTimers();
    const { disclosure, phases } = createDisclosure();

    disclosure.setLoading(true);
    vi.advanceTimersByTime(1500);
    disclosure.setLoading(false);

    expect(phases).toEqual(['hidden', 'subtle', 'darkening', 'message', 'hidden']);
  });

  it('keeps the original disclosure schedule while loading remains active', () => {
    vi.useFakeTimers();
    const { disclosure, phases } = createDisclosure();

    disclosure.setLoading(true);
    vi.advanceTimersByTime(500);
    disclosure.setLoading(true);
    vi.advanceTimersByTime(1000);

    expect(phases).toEqual(['hidden', 'subtle', 'darkening', 'message']);
  });
});

describe('listbox hit testing', () => {
  it('maps client coordinates using the full scrollable content height', () => {
    const index = getListboxOptionIndexAtClientY(150, {
      top: 100,
      height: 200,
      scrollTop: 0,
      scrollHeight: 400,
      optionCount: 20
    });

    expect(index).toBe(2);
  });

  it('accounts for scroll offset when the listbox has been scrolled', () => {
    const index = getListboxOptionIndexAtClientY(110, {
      top: 100,
      height: 200,
      scrollTop: 120,
      scrollHeight: 400,
      optionCount: 20
    });

    expect(index).toBe(6);
  });

  it('returns -1 for points outside the listbox bounds', () => {
    const index = getListboxOptionIndexAtClientY(90, {
      top: 100,
      height: 200,
      scrollTop: 0,
      scrollHeight: 200,
      optionCount: 5
    });

    expect(index).toBe(-1);
  });
});

describe('probe coordinate formatting', () => {
  it('pads x and y to the maximum digit width for the image size', () => {
    expect(formatProbeCoordinates({ x: 7, y: 42 }, { width: 1024, height: 100 })).toBe('x    7   y 42');
  });

  it('uses the same widths for empty probe coordinates', () => {
    expect(formatProbeCoordinates(null, { width: 1024, height: 100 })).toBe('x    -   y  -');
  });

  it('renders probe display values without the lower raw-value list', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setProbeReadout(
      'Hover',
      {
        x: 4,
        y: 7,
        values: {
          big: 1234,
          normal: 0.25,
          tiny: 0.0005,
          zero: 0
        }
      },
      {
        cssColor: 'rgb(137, 137, 137)',
        displayValues: [{ label: 'Mono', value: '0.250' }]
      }
    );

    expect((document.getElementById('probe-coords') as HTMLElement).textContent).toBe('x 4   y 7');
    expect(document.querySelector('#probe-values')).toBeNull();
    expect(
      Array.from(document.querySelectorAll('#probe-color-values .probe-color-row')).map((row) => ({
        key: row.querySelector('.probe-color-channel')?.textContent,
        value: row.querySelector('.probe-color-number')?.textContent
      }))
    ).toEqual([{ key: 'Mono:', value: '0.250' }]);
  });

  it('reuses keyed probe display rows when labels stay stable', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setProbeReadout(
      'Hover',
      {
        x: 1,
        y: 2,
        values: {
          A: 0.1,
          B: 0.2
        }
      },
      {
        cssColor: 'rgb(50, 60, 70)',
        displayValues: [
          { label: 'Mono', value: '0.100' },
          { label: 'A', value: '1.000' }
        ]
      }
    );

    const initialColorRows = Array.from(document.querySelectorAll('#probe-color-values .probe-color-row'));

    ui.setProbeReadout(
      'Hover',
      {
        x: 1,
        y: 2,
        values: {
          A: 0.3,
          B: 0.4
        }
      },
      {
        cssColor: 'rgb(80, 90, 100)',
        displayValues: [
          { label: 'Mono', value: '0.300' },
          { label: 'A', value: '0.500' }
        ]
      }
    );

    const nextColorRows = Array.from(document.querySelectorAll('#probe-color-values .probe-color-row'));

    expect(nextColorRows).toHaveLength(2);
    expect(nextColorRows[0]).toBe(initialColorRows[0]);
    expect(nextColorRows[1]).toBe(initialColorRows[1]);
    expect(nextColorRows.map((row) => row.querySelector('.probe-color-number')?.textContent)).toEqual(['0.300', '0.500']);
  });
});

describe('spectral inspector', () => {
  it('initializes hidden but keeps its collapsible controls ready', () => {
    installUiFixture();

    new ViewerUi(createUiCallbacks());

    const spectralPanel = document.getElementById('spectral-panel') as HTMLElement;
    const spectralToggle = document.getElementById('spectral-toggle') as HTMLButtonElement;
    const spectralContent = document.getElementById('spectral-content') as HTMLDivElement;

    expect(spectralPanel.classList.contains('hidden')).toBe(true);
    expect(spectralToggle.getAttribute('aria-expanded')).toBe('true');
    expect(spectralContent.hidden).toBe(false);

    spectralToggle.click();

    expect(spectralToggle.getAttribute('aria-expanded')).toBe('false');
    expect(spectralContent.hidden).toBe(true);
    expect(spectralPanel.classList.contains('is-collapsed')).toBe(true);
  });

  it('uses only the latest sample when the plot loads and ignores a closed viewer', async () => {
    installUiFixture();
    const channel = { channelName: '520nm', wavelength: 520, seriesKey: '', seriesLabel: '' };
    const readout = {
      visible: true,
      mode: 'Hover' as const,
      pixel: { x: 0, y: 0 },
      imageSize: { width: 2, height: 1 },
      channels: [channel],
      points: [{ ...channel, intensity: 1 }],
      yAxis: null
    };
    const ui = new ViewerUi(createUiCallbacks());
    const panel = document.getElementById('spectral-panel')!;
    ui.setSpectralReadout(readout);
    ui.setSpectralReadout({ ...readout, visible: false });
    await vi.dynamicImportSettled();
    expect(panel.classList.contains('hidden')).toBe(true);
    expect(panel.querySelector('svg')).toBeNull();

    ui.setSpectralReadout(readout);
    ui.setSpectralReadout({ ...readout, points: [{ ...channel, intensity: 2 }] });
    await vi.dynamicImportSettled();
    expect(panel.querySelector('circle')?.getAttribute('data-intensity')).toBe('2');
    ui.dispose();

    installUiFixture();
    const nextUi = new ViewerUi(createUiCallbacks());
    nextUi.setSpectralReadout(readout);
    nextUi.dispose();
    await vi.dynamicImportSettled();
    expect(document.querySelector('#spectral-panel svg')).toBeNull();
  });

  it('toggles visibility and renders spectral plot points', async () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setSpectralReadout({
      visible: true,
      mode: 'Hover',
      pixel: { x: 1, y: 2 },
      imageSize: { width: 10, height: 20 },
      channels: [
        { channelName: '405.5nm', wavelength: 405.5, seriesKey: '', seriesLabel: '' },
        { channelName: 'HOGE.520nm', wavelength: 520, seriesKey: 'HOGE', seriesLabel: 'HOGE' },
        { channelName: 'FUGA735.25nm', wavelength: 735.25, seriesKey: '', seriesLabel: '' }
      ],
      points: [
        { channelName: '405.5nm', wavelength: 405.5, seriesKey: '', seriesLabel: '', intensity: 0.25 },
        { channelName: 'HOGE.520nm', wavelength: 520, seriesKey: 'HOGE', seriesLabel: 'HOGE', intensity: 0.75 },
        { channelName: 'FUGA735.25nm', wavelength: 735.25, seriesKey: '', seriesLabel: '', intensity: 0.5 }
      ],
      yAxis: null
    });
    await vi.dynamicImportSettled();

    const spectralPanel = document.getElementById('spectral-panel') as HTMLElement;
    const spectralEmptyState = document.getElementById('spectral-empty-state') as HTMLElement;
    const spectralPlot = document.getElementById('spectral-plot') as HTMLElement;
    const spectralClipRect = document.querySelector<SVGRectElement>('#spectral-plot .spectral-plot-clip-rect');
    const spectralPlotArea = document.querySelector<SVGRectElement>('#spectral-plot .spectral-plot-area');
    const points = Array.from(document.querySelectorAll<SVGCircleElement>('#spectral-plot .spectral-point'));
    const wavelengthTickLabels = Array.from(
      document.querySelectorAll<SVGTextElement>('#spectral-plot .spectral-tick-label--x')
    ).map((text) => text.textContent);
    const yTickLabels = Array.from(
      document.querySelectorAll<SVGTextElement>('#spectral-plot .spectral-tick-label--y')
    ).map((text) => text.textContent);

    expect(spectralPanel.classList.contains('hidden')).toBe(false);
    expect(spectralEmptyState.classList.contains('hidden')).toBe(true);
    expect(spectralPlot.classList.contains('hidden')).toBe(false);
    expect(document.querySelector('#spectral-plot svg')).not.toBeNull();
    expect(spectralClipRect).not.toBeNull();
    expect(spectralPlotArea).not.toBeNull();
    expect(spectralClipRect!.getAttribute('rx')).toBeNull();
    expect(spectralPlotArea!.getAttribute('rx')).toBeNull();
    expect(Array.from(document.querySelectorAll('#spectral-plot text')).map((text) => text.textContent)).not.toEqual(
      expect.arrayContaining(['Spectral intensity plot', 'Intensity', 'Wavelength (nm)'])
    );
    expect(wavelengthTickLabels).toEqual(expect.arrayContaining(['405.5', '735.25']));
    expect(wavelengthTickLabels).not.toContain('800');
    expect(points.map((point) => point.getAttribute('data-wavelength'))).toEqual(['405.5', '520', '735.25']);
    expect(points.map((point) => point.getAttribute('data-intensity'))).toEqual(['0.25', '0.75', '0.5']);
    expect(points.map((point) => point.getAttribute('r'))).toEqual(['2.6', '2.6', '2.6']);
    expect(points.at(0)?.getAttribute('cx')).toBe('42');
    expect(points.at(-1)?.getAttribute('cx')).toBe('346');
    expect(points.at(1)?.getAttribute('cy')).toBe('14');
    expect(yTickLabels).not.toContain('0.75');
    expect(yTickLabels).not.toEqual(expect.arrayContaining(['1', '1.0', '1.00']));

    ui.setSpectralReadout({
      visible: true,
      mode: 'Hover',
      pixel: null,
      imageSize: { width: 10, height: 20 },
      channels: [
        { channelName: '405.5nm', wavelength: 405.5, seriesKey: '', seriesLabel: '' },
        { channelName: 'HOGE.520nm', wavelength: 520, seriesKey: 'HOGE', seriesLabel: 'HOGE' },
        { channelName: 'FUGA735.25nm', wavelength: 735.25, seriesKey: '', seriesLabel: '' }
      ],
      points: [],
      yAxis: null
    });

    expect(spectralPanel.classList.contains('hidden')).toBe(false);
    expect(spectralEmptyState.classList.contains('hidden')).toBe(false);
    expect(spectralEmptyState.textContent).toBe('');
    expect(spectralPlot.classList.contains('hidden')).toBe(false);
    expect(document.querySelector('#spectral-plot svg')).not.toBeNull();
    expect(document.querySelectorAll('#spectral-plot .spectral-point')).toHaveLength(0);
    expect(Array.from(
      document.querySelectorAll<SVGTextElement>('#spectral-plot .spectral-tick-label--x')
    ).map((text) => text.textContent)).toEqual(expect.arrayContaining(['405.5', '735.25']));

    ui.setSpectralReadout({
      visible: false,
      mode: 'Hover',
      pixel: null,
      imageSize: null,
      channels: [],
      points: [],
      yAxis: null
    });

    expect(spectralPanel.classList.contains('hidden')).toBe(true);
  });

  it('reuses plot nodes on hover and refreshes the curve, scale, labels and channel identity', async () => {
    installUiFixture();
    const ui = new ViewerUi(createUiCallbacks());
    const channels = [400, 500].map((wavelength) => ({
      wavelength, channelName: `${wavelength}nm`, seriesKey: '', seriesLabel: ''
    }));
    const sample = {
      visible: true,
      mode: 'Hover' as const,
      pixel: { x: 0, y: 0 },
      imageSize: { width: 10, height: 10 },
      channels,
      points: channels.map((channel, i) => ({ ...channel, intensity: i + 1 })),
      yAxis: null
    };
    ui.setSpectralReadout(sample);
    await vi.dynamicImportSettled();
    const plot = document.getElementById('spectral-plot')!;
    const curve = plot.querySelector('path')!;
    const first = plot.querySelector('circle')!;
    const gradient = plot.querySelector('linearGradient')!;
    const path = curve.getAttribute('d');
    const points = [{ ...sample.points[0], intensity: -2 }, sample.points[1]];
    ui.setSpectralReadout({ ...sample, mode: 'Locked', points });
    expect(plot.querySelector('circle')).toBe(first);
    expect(plot.querySelector('linearGradient')).toBe(gradient);
    expect(first.getAttribute('data-intensity')).toBe('-2');
    expect(first.querySelector('title')?.textContent).toContain('-2');
    expect(plot.querySelector('.spectral-zero-line')).not.toBeNull();
    expect(plot.querySelector('.spectral-line-segment')?.getAttribute('y1')).toBe(first.getAttribute('cy'));
    expect(curve.getAttribute('d')).not.toBe(path);
    expect(plot.querySelector('svg')?.getAttribute('aria-label')).toContain('locked');

    const other = { ...sample.points[0], channelName: 'other.400nm' };
    ui.setSpectralReadout({ ...sample, channels: [other, channels[1]], points: [other, points[1]] });
    expect(plot.querySelector('circle')?.getAttribute('data-channel')).toBe('other.400nm');
    expect(plot.querySelector('.spectral-zero-line')).toBeNull();
    ui.dispose();
  });

  it('renders spectral chart in measured CSS pixels and rerenders after plot resize', async () => {
    installUiFixture();

    const spectralPlot = document.getElementById('spectral-plot') as HTMLElement;
    mockDomRect(spectralPlot, { top: 0, bottom: 307, height: 307, width: 480 });

    const ui = new ViewerUi(createUiCallbacks());
    ui.setSpectralReadout({
      visible: true,
      mode: 'Hover',
      pixel: { x: 1, y: 2 },
      imageSize: { width: 10, height: 20 },
      channels: [
        { channelName: '400nm', wavelength: 400, seriesKey: '', seriesLabel: '' },
        { channelName: '500nm', wavelength: 500, seriesKey: '', seriesLabel: '' },
        { channelName: '700nm', wavelength: 700, seriesKey: '', seriesLabel: '' }
      ],
      points: [
        { channelName: '400nm', wavelength: 400, seriesKey: '', seriesLabel: '', intensity: 0.25 },
        { channelName: '500nm', wavelength: 500, seriesKey: '', seriesLabel: '', intensity: 0.75 },
        { channelName: '700nm', wavelength: 700, seriesKey: '', seriesLabel: '', intensity: 0.5 }
      ],
      yAxis: null
    });
    await vi.dynamicImportSettled();

    const initialSvg = document.querySelector<SVGSVGElement>('#spectral-plot svg');
    expect(initialSvg).not.toBeNull();
    expect(readSvgViewBox(initialSvg!)).toEqual({
      x: 0,
      y: 0,
      width: 480,
      height: 306.667
    });
    expect(initialSvg!.getAttribute('width')).toBe('480');
    expect(initialSvg!.getAttribute('height')).toBe('306.667');
    expect(document.querySelector<SVGCircleElement>('#spectral-plot .spectral-point:last-of-type')?.getAttribute('cx'))
      .toBe('466');

    mockDomRect(spectralPlot, { top: 0, bottom: 192, height: 192, width: 300 });
    triggerResizeObserversForElement(spectralPlot);

    const resizedSvg = document.querySelector<SVGSVGElement>('#spectral-plot svg');
    expect(resizedSvg).not.toBeNull();
    expect(resizedSvg).not.toBe(initialSvg);
    expect(readSvgViewBox(resizedSvg!)).toEqual({
      x: 0,
      y: 0,
      width: 300,
      height: 191.667
    });
    expect(resizedSvg!.getAttribute('width')).toBe('300');
    expect(resizedSvg!.getAttribute('height')).toBe('191.667');
    expect(document.querySelector<SVGCircleElement>('#spectral-plot .spectral-point:last-of-type')?.getAttribute('cx'))
      .toBe('286');
  });

  it('uses the raw spectral maximum as the y-axis endpoint for values above one', async () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setSpectralReadout({
      visible: true,
      mode: 'Hover',
      pixel: { x: 1, y: 2 },
      imageSize: { width: 10, height: 20 },
      channels: [
        { channelName: '400nm', wavelength: 400, seriesKey: '', seriesLabel: '' },
        { channelName: '500nm', wavelength: 500, seriesKey: '', seriesLabel: '' },
        { channelName: '600nm', wavelength: 600, seriesKey: '', seriesLabel: '' }
      ],
      points: [
        { channelName: '400nm', wavelength: 400, seriesKey: '', seriesLabel: '', intensity: 40 },
        { channelName: '500nm', wavelength: 500, seriesKey: '', seriesLabel: '', intensity: 100.5 },
        { channelName: '600nm', wavelength: 600, seriesKey: '', seriesLabel: '', intensity: 80 }
      ],
      yAxis: null
    });
    await vi.dynamicImportSettled();

    const points = Array.from(document.querySelectorAll<SVGCircleElement>('#spectral-plot .spectral-point'));
    const yTickLabels = Array.from(
      document.querySelectorAll<SVGTextElement>('#spectral-plot .spectral-tick-label--y')
    ).map((text) => text.textContent);

    expect(points.at(1)?.getAttribute('cy')).toBe('14');
    expect(yTickLabels).not.toContain('100.5');
    expect(yTickLabels).not.toContain('112.56');
  });

  it('uses the raw spectral minimum as the y-axis endpoint when values are negative', async () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setSpectralReadout({
      visible: true,
      mode: 'Hover',
      pixel: { x: 1, y: 2 },
      imageSize: { width: 10, height: 20 },
      channels: [
        { channelName: '400nm', wavelength: 400, seriesKey: '', seriesLabel: '' },
        { channelName: '500nm', wavelength: 500, seriesKey: '', seriesLabel: '' },
        { channelName: '600nm', wavelength: 600, seriesKey: '', seriesLabel: '' }
      ],
      points: [
        { channelName: '400nm', wavelength: 400, seriesKey: '', seriesLabel: '', intensity: -4 },
        { channelName: '500nm', wavelength: 500, seriesKey: '', seriesLabel: '', intensity: 8 },
        { channelName: '600nm', wavelength: 600, seriesKey: '', seriesLabel: '', intensity: 2 }
      ],
      yAxis: null
    });
    await vi.dynamicImportSettled();

    const points = Array.from(document.querySelectorAll<SVGCircleElement>('#spectral-plot .spectral-point'));
    const zeroLine = document.querySelector<SVGLineElement>('#spectral-plot .spectral-zero-line');
    const yTickLabels = Array.from(
      document.querySelectorAll<SVGTextElement>('#spectral-plot .spectral-tick-label--y')
    ).map((text) => text.textContent);

    expect(Number(points.at(0)?.getAttribute('cy'))).toBeCloseTo(200, 6);
    expect(Number(points.at(1)?.getAttribute('cy'))).toBeCloseTo(14, 6);
    expect(yTickLabels).toEqual(expect.arrayContaining(['-4', '0', '8']));
    const zeroY = Number(zeroLine?.getAttribute('y1'));
    expect(zeroY).toBeCloseTo(138, 6);
    expect(Number(zeroLine?.getAttribute('y2'))).toBeCloseTo(zeroY, 6);
  });

  it('uses fixed signed y-axis ranges with a zero spectral reference line', async () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setSpectralReadout({
      visible: true,
      mode: 'Hover',
      pixel: { x: 1, y: 2 },
      imageSize: { width: 10, height: 20 },
      channels: [
        { channelName: 'S1/S0.400nm', wavelength: 400, seriesKey: 'S1/S0', seriesLabel: 'S1/S0' },
        { channelName: 'S1/S0.500nm', wavelength: 500, seriesKey: 'S1/S0', seriesLabel: 'S1/S0' }
      ],
      points: [
        { channelName: 'S1/S0.400nm', wavelength: 400, seriesKey: 'S1/S0', seriesLabel: 'S1/S0', intensity: -0.5 },
        { channelName: 'S1/S0.500nm', wavelength: 500, seriesKey: 'S1/S0', seriesLabel: 'S1/S0', intensity: 0.5 }
      ],
      yAxis: {
        range: { min: -1, max: 1 },
        zeroCentered: true
      }
    });
    await vi.dynamicImportSettled();

    const zeroLine = document.querySelector<SVGLineElement>('#spectral-plot .spectral-zero-line');
    const areaPath = document.querySelector<SVGPathElement>('#spectral-plot path');
    const yTickLabels = Array.from(
      document.querySelectorAll<SVGTextElement>('#spectral-plot .spectral-tick-label--y')
    ).map((text) => text.textContent);

    expect(yTickLabels).toEqual(expect.arrayContaining(['-1', '0', '1']));
    const zeroY = Number(zeroLine?.getAttribute('y1'));
    expect(zeroY).toBeCloseTo(107, 6);
    expect(Number(zeroLine?.getAttribute('y2'))).toBeCloseTo(zeroY, 6);
    expect(areaPath?.getAttribute('d')?.startsWith(`M 42 ${zeroLine?.getAttribute('y1')}`)).toBe(true);
  });

  it('keeps crowded min and max wavelength tick labels over normal tick labels', async () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setSpectralReadout({
      visible: true,
      mode: 'Hover',
      pixel: { x: 1, y: 2 },
      imageSize: { width: 10, height: 20 },
      channels: [
        { channelName: '398nm', wavelength: 398, seriesKey: '', seriesLabel: '' },
        { channelName: '500nm', wavelength: 500, seriesKey: '', seriesLabel: '' },
        { channelName: '604nm', wavelength: 604, seriesKey: '', seriesLabel: '' }
      ],
      points: [
        { channelName: '398nm', wavelength: 398, seriesKey: '', seriesLabel: '', intensity: 0.25 },
        { channelName: '500nm', wavelength: 500, seriesKey: '', seriesLabel: '', intensity: 0.75 },
        { channelName: '604nm', wavelength: 604, seriesKey: '', seriesLabel: '', intensity: 0.5 }
      ],
      yAxis: null
    });
    await vi.dynamicImportSettled();

    const wavelengthTickLabels = Array.from(
      document.querySelectorAll<SVGTextElement>('#spectral-plot .spectral-tick-label--x')
    ).map((text) => text.textContent);

    expect(wavelengthTickLabels).toEqual(expect.arrayContaining(['398', '604']));
    expect(wavelengthTickLabels).not.toEqual(expect.arrayContaining(['400', '600']));
  });
});

describe('metadata inspector', async () => {
  it('starts with all inspector readout sections expanded and toggles them independently', () => {
    installUiFixture();

    new ViewerUi(createUiCallbacks());

    const displayToggle = document.getElementById('display-control-toggle') as HTMLButtonElement;
    const displayContent = document.getElementById('display-control-content') as HTMLDivElement;
    const probeToggle = document.getElementById('probe-toggle') as HTMLButtonElement;
    const probeContent = document.getElementById('probe-content') as HTMLDivElement;
    const roiToggle = document.getElementById('roi-toggle') as HTMLButtonElement;
    const roiContent = document.getElementById('roi-content') as HTMLDivElement;
    const imageStatsToggle = document.getElementById('image-stats-toggle') as HTMLButtonElement;
    const imageStatsContent = document.getElementById('image-stats-content') as HTMLDivElement;

    expect(document.getElementById('metadata-panel')).toBeNull();
    expect(document.getElementById('metadata-toggle')).toBeNull();
    expect(document.getElementById('metadata-content')).toBeNull();
    expect(displayToggle.getAttribute('aria-expanded')).toBe('true');
    expect(displayContent.hidden).toBe(false);
    expect(probeToggle.getAttribute('aria-expanded')).toBe('true');
    expect(probeContent.hidden).toBe(false);
    expect(roiToggle.getAttribute('aria-expanded')).toBe('true');
    expect(roiContent.hidden).toBe(false);
    expect(imageStatsToggle.getAttribute('aria-expanded')).toBe('true');
    expect(imageStatsContent.hidden).toBe(false);

    displayToggle.click();
    probeToggle.click();
    roiToggle.click();
    imageStatsToggle.click();

    expect(displayToggle.getAttribute('aria-expanded')).toBe('false');
    expect(displayContent.hidden).toBe(true);
    expect(probeToggle.getAttribute('aria-expanded')).toBe('false');
    expect(probeContent.hidden).toBe(true);
    expect(roiToggle.getAttribute('aria-expanded')).toBe('false');
    expect(roiContent.hidden).toBe(true);
    expect(imageStatsToggle.getAttribute('aria-expanded')).toBe('false');
    expect(imageStatsContent.hidden).toBe(true);
    expect(document.querySelector('#display-control-panel.readout-block .readout-block-header')).not.toBeNull();
    expect(document.querySelector('#probe-panel .readout-block-header')).not.toBeNull();
    expect(document.querySelector('#roi-panel .readout-block-header')).not.toBeNull();
    expect(document.querySelector('#image-stats-panel .readout-block-header')).not.toBeNull();
  });

  it('opens metadata from the top bar dialog and closes it with Escape, backdrop, and Close', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());

    const button = document.getElementById('app-metadata-button') as HTMLButtonElement;
    const backdrop = document.getElementById('metadata-dialog-backdrop') as HTMLDivElement;
    const dialog = document.getElementById('metadata-dialog') as HTMLElement;
    const closeButton = document.getElementById('metadata-dialog-close-button') as HTMLButtonElement;

    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-labelledby')).toBe('metadata-dialog-title');
    expect(backdrop.classList.contains('hidden')).toBe(true);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.disabled).toBe(true);

    ui.setMetadata([{ key: 'compression', label: 'Compression', value: 'PIZ' }]);
    expect(button.disabled).toBe(false);

    button.focus();
    button.click();

    expect(backdrop.classList.contains('hidden')).toBe(false);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(closeButton);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(backdrop.classList.contains('hidden')).toBe(true);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(button);

    button.click();
    backdrop.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    backdrop.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(backdrop.classList.contains('hidden')).toBe(true);
    expect(button.getAttribute('aria-expanded')).toBe('false');

    button.click();
    closeButton.click();

    expect(backdrop.classList.contains('hidden')).toBe(true);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(button);
  });

  it('disables the metadata button and shows the empty state until metadata is available', () => {
    installUiFixture();

    new ViewerUi(createUiCallbacks());

    const button = document.getElementById('app-metadata-button') as HTMLButtonElement;

    expect(button.disabled).toBe(true);
    expect((document.getElementById('metadata-dialog-backdrop') as HTMLElement).classList.contains('hidden')).toBe(true);
    expect((document.getElementById('metadata-empty-state') as HTMLElement).textContent).toContain(
      'No metadata available.'
    );
    expect((document.getElementById('metadata-table') as HTMLElement).classList.contains('hidden')).toBe(true);
  });

  it('renders metadata rows and updates them when the active layer changes', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    const button = document.getElementById('app-metadata-button') as HTMLButtonElement;
    ui.setMetadata([
      { key: 'compression', label: 'Compression', value: 'PIZ' },
      { key: 'channels', label: 'Channels', value: '3 (R, G, B)' }
    ]);

    expect(button.disabled).toBe(false);
    expect((document.getElementById('metadata-empty-state') as HTMLElement).classList.contains('hidden')).toBe(true);
    expect((document.getElementById('metadata-table') as HTMLElement).classList.contains('hidden')).toBe(false);
    expect(
      Array.from(document.querySelectorAll('#metadata-table .metadata-row')).map((row) => ({
        key: row.querySelector('.metadata-key')?.textContent,
        value: row.querySelector('.metadata-value')?.textContent
      }))
    ).toEqual([
      { key: 'Compression', value: 'PIZ' },
      { key: 'Channels', value: '3 (R, G, B)' }
    ]);

    ui.setMetadata([{ key: 'owner', label: 'Owner', value: 'render-farm-a' }]);

    expect(
      Array.from(document.querySelectorAll('#metadata-table .metadata-row')).map((row) => ({
        key: row.querySelector('.metadata-key')?.textContent,
        value: row.querySelector('.metadata-value')?.textContent
      }))
    ).toEqual([{ key: 'Owner', value: 'render-farm-a' }]);
  });

  it('updates metadata content while the dialog is closed', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    const button = document.getElementById('app-metadata-button') as HTMLButtonElement;
    const backdrop = document.getElementById('metadata-dialog-backdrop') as HTMLDivElement;

    expect(backdrop.classList.contains('hidden')).toBe(true);
    expect(button.disabled).toBe(true);

    ui.setMetadata([{ key: 'owner', label: 'Owner', value: 'render-farm-a' }]);

    expect(button.disabled).toBe(false);
    expect(
      Array.from(document.querySelectorAll('#metadata-table .metadata-row')).map((row) => ({
        key: row.querySelector('.metadata-key')?.textContent,
        value: row.querySelector('.metadata-value')?.textContent
      }))
    ).toEqual([{ key: 'Owner', value: 'render-farm-a' }]);
  });

  it('disables and closes the metadata dialog when metadata becomes unavailable', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    const button = document.getElementById('app-metadata-button') as HTMLButtonElement;
    const backdrop = document.getElementById('metadata-dialog-backdrop') as HTMLDivElement;

    ui.setMetadata([{ key: 'owner', label: 'Owner', value: 'render-farm-a' }]);
    button.click();

    expect(backdrop.classList.contains('hidden')).toBe(false);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(button.disabled).toBe(false);

    ui.setMetadata([]);

    expect(backdrop.classList.contains('hidden')).toBe(true);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.disabled).toBe(true);
    expect((document.getElementById('metadata-empty-state') as HTMLElement).classList.contains('hidden')).toBe(false);
    expect((document.getElementById('metadata-table') as HTMLElement).classList.contains('hidden')).toBe(true);
  });
});

describe('top bar and display controls', () => {
  it('persists and dispatches the top-bar auto-fit selected images toggle and immediate fit action', () => {
    installUiFixture();

    const onAutoFitImageOnSelectChange = vi.fn();
    const onAutoFitImage = vi.fn();
    new ViewerUi(createUiCallbacks({ onAutoFitImageOnSelectChange, onAutoFitImage }));
    const button = document.getElementById('app-auto-fit-image-button') as HTMLButtonElement;

    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(onAutoFitImageOnSelectChange).toHaveBeenLastCalledWith(false);
    expect(onAutoFitImage).not.toHaveBeenCalled();

    button.click();

    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(window.localStorage.getItem('plenoview:auto-fit-image-on-select:v1')).toBe('true');
    expect(onAutoFitImageOnSelectChange).toHaveBeenLastCalledWith(true);
    expect(onAutoFitImage).toHaveBeenCalledTimes(1);

    installUiFixture();
    const restoredCallback = vi.fn();
    const restoredAutoFitImage = vi.fn();
    new ViewerUi(createUiCallbacks({
      onAutoFitImageOnSelectChange: restoredCallback,
      onAutoFitImage: restoredAutoFitImage
    }));
    const restoredButton = document.getElementById('app-auto-fit-image-button') as HTMLButtonElement;

    expect(restoredButton.getAttribute('aria-pressed')).toBe('true');
    expect(restoredCallback).toHaveBeenLastCalledWith(true);
    expect(restoredAutoFitImage).not.toHaveBeenCalled();

    restoredButton.click();

    expect(restoredButton.getAttribute('aria-pressed')).toBe('false');
    expect(window.localStorage.getItem('plenoview:auto-fit-image-on-select:v1')).toBe('false');
    expect(restoredCallback).toHaveBeenLastCalledWith(false);
    expect(restoredAutoFitImage).not.toHaveBeenCalled();
  });

  it('disables the top-bar auto-fit toggle in panorama mode without clearing its pressed state', () => {
    installUiFixture();

    const onAutoFitImageOnSelectChange = vi.fn();
    const onAutoFitImage = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onAutoFitImageOnSelectChange, onAutoFitImage }));
    const button = document.getElementById('app-auto-fit-image-button') as HTMLButtonElement;

    expect(button.disabled).toBe(false);
    button.click();

    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(window.localStorage.getItem('plenoview:auto-fit-image-on-select:v1')).toBe('true');
    expect(onAutoFitImageOnSelectChange).toHaveBeenLastCalledWith(true);
    expect(onAutoFitImage).toHaveBeenCalledTimes(1);

    onAutoFitImageOnSelectChange.mockClear();
    onAutoFitImage.mockClear();

    ui.setViewerMode('panorama');

    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-pressed')).toBe('true');

    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(window.localStorage.getItem('plenoview:auto-fit-image-on-select:v1')).toBe('true');
    expect(onAutoFitImageOnSelectChange).not.toHaveBeenCalled();
    expect(onAutoFitImage).not.toHaveBeenCalled();

    ui.setViewerMode('image');

    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-pressed')).toBe('true');
  });

  it('persists and dispatches the top-bar auto exposure toggle', () => {
    installUiFixture();

    const onAutoExposureChange = vi.fn();
    new ViewerUi(createUiCallbacks({ onAutoExposureChange }));
    const button = document.getElementById('app-auto-exposure-button') as HTMLButtonElement;

    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(onAutoExposureChange).toHaveBeenLastCalledWith(false);

    button.click();

    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(window.localStorage.getItem('plenoview:auto-exposure:v1')).toBe('true');
    expect(onAutoExposureChange).toHaveBeenLastCalledWith(true);

    installUiFixture();
    const restoredCallback = vi.fn();
    new ViewerUi(createUiCallbacks({ onAutoExposureChange: restoredCallback }));
    const restoredButton = document.getElementById('app-auto-exposure-button') as HTMLButtonElement;

    expect(restoredButton.getAttribute('aria-pressed')).toBe('true');
    expect(restoredCallback).toHaveBeenLastCalledWith(true);

    restoredButton.click();

    expect(restoredButton.getAttribute('aria-pressed')).toBe('false');
    expect(window.localStorage.getItem('plenoview:auto-exposure:v1')).toBe('false');
    expect(restoredCallback).toHaveBeenLastCalledWith(false);
  });

  it('dispatches the top-bar invalid value warning toggle', () => {
    installUiFixture();

    const onInvalidValueWarningChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onInvalidValueWarningChange }));
    const button = document.getElementById('app-invalid-value-warning-button') as HTMLButtonElement;

    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(button.closest('#app-menu-bar')).not.toBeNull();
    expect(document.getElementById('invalid-value-warning-control')).toBeNull();
    expect(document.getElementById('invalid-value-warning-checkbox')).toBeNull();

    button.click();

    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(onInvalidValueWarningChange).toHaveBeenLastCalledWith(true);

    ui.setInvalidValueWarningEnabled(false);

    expect(button.getAttribute('aria-pressed')).toBe('false');
  });

  it('persists EV limits, updates both exposure controls, and restores them on reload', () => {
    installUiFixture();
    const onExposureRangeChange = vi.fn();
    const onExposureChange = vi.fn();
    const onColormapExposureChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onExposureRangeChange, onExposureChange, onColormapExposureChange }));
    const minInput = document.getElementById('exposure-min-input') as HTMLInputElement;
    const maxInput = document.getElementById('exposure-max-input') as HTMLInputElement;

    expect(onExposureRangeChange).toHaveBeenLastCalledWith({ minEv: -10, maxEv: 10 });
    minInput.value = '-24';
    minInput.dispatchEvent(new Event('change', { bubbles: true }));
    maxInput.value = '18';
    maxInput.dispatchEvent(new Event('change', { bubbles: true }));

    expect(onExposureRangeChange).toHaveBeenLastCalledWith({ minEv: -24, maxEv: 18 });
    expect(JSON.parse(window.localStorage.getItem(EXPOSURE_RANGE_STORAGE_KEY)!)).toEqual({ minEv: -24, maxEv: 18 });
    for (const id of ['exposure-slider', 'exposure-value', 'colormap-exposure-slider', 'colormap-exposure-value']) {
      const input = document.getElementById(id) as HTMLInputElement;
      expect(input.min).toBe('-24');
      expect(input.max).toBe('18');
    }

    const exposureValue = document.getElementById('exposure-value') as HTMLInputElement;
    exposureValue.value = '-20';
    exposureValue.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onExposureChange).toHaveBeenLastCalledWith(-20);
    const colormapExposureValue = document.getElementById('colormap-exposure-value') as HTMLInputElement;
    colormapExposureValue.value = '16';
    colormapExposureValue.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onColormapExposureChange).toHaveBeenLastCalledWith(16);

    ui.dispose();
    installUiFixture();
    const restoredCallback = vi.fn();
    const restoredUi = new ViewerUi(createUiCallbacks({ onExposureRangeChange: restoredCallback }));
    expect(restoredCallback).toHaveBeenLastCalledWith({ minEv: -24, maxEv: 18 });
    expect((document.getElementById('exposure-min-input') as HTMLInputElement).value).toBe('-24');
    expect((document.getElementById('exposure-max-input') as HTMLInputElement).value).toBe('18');
    restoredUi.dispose();
  });

  it('keeps valid EV limits after invalid edits, clamps controls when narrowed, and resets defaults', () => {
    installUiFixture();
    const onExposureRangeChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onExposureRangeChange }));
    const minInput = document.getElementById('exposure-min-input') as HTMLInputElement;
    const maxInput = document.getElementById('exposure-max-input') as HTMLInputElement;
    ui.setExposure(-8);
    ui.setColormapExposure(8);
    minInput.value = '-4.24';
    minInput.dispatchEvent(new Event('change', { bubbles: true }));
    maxInput.value = '5';
    maxInput.dispatchEvent(new Event('change', { bubbles: true }));
    expect(minInput.value).toBe('-4.2');
    expect((document.getElementById('exposure-value') as HTMLInputElement).value).toBe('-4.2');
    expect((document.getElementById('colormap-exposure-value') as HTMLInputElement).value).toBe('5');

    onExposureRangeChange.mockClear();
    for (const value of ['', '2']) {
      minInput.value = value;
      minInput.dispatchEvent(new Event('change', { bubbles: true }));
      expect(minInput.value).toBe('-4.2');
    }
    maxInput.value = '-5';
    maxInput.dispatchEvent(new Event('change', { bubbles: true }));
    expect(maxInput.value).toBe('5');
    expect(onExposureRangeChange).not.toHaveBeenCalled();

    document.getElementById('reset-settings-button')!.click();
    expect(onExposureRangeChange).toHaveBeenLastCalledWith({ minEv: -10, maxEv: 10 });
    expect(window.localStorage.getItem(EXPOSURE_RANGE_STORAGE_KEY)).toBeNull();
    expect(minInput.value).toBe('-10');
    expect(maxInput.value).toBe('10');
    expect((document.getElementById('colormap-exposure-slider') as HTMLInputElement).max).toBe('10');
    ui.dispose();
  });

  it('persists and dispatches the auto exposure percentile setting', () => {
    installUiFixture();

    const onAutoExposurePercentileChange = vi.fn();
    new ViewerUi(createUiCallbacks({ onAutoExposurePercentileChange }));
    const input = document.getElementById('auto-exposure-percentile-input') as HTMLInputElement;

    expect(input.value).toBe('99.5');
    expect(input.min).toBe('1');
    expect(input.max).toBe('100');
    expect(input.step).toBe('0.1');
    expect(onAutoExposurePercentileChange).toHaveBeenLastCalledWith(AUTO_EXPOSURE_PERCENTILE);

    input.value = '98.24';
    input.dispatchEvent(new Event('change', { bubbles: true }));

    expect(input.value).toBe('98.2');
    expect(window.localStorage.getItem(AUTO_EXPOSURE_PERCENTILE_STORAGE_KEY)).toBe('98.2');
    expect(onAutoExposurePercentileChange).toHaveBeenLastCalledWith(98.2);

    input.value = '500';
    input.dispatchEvent(new Event('change', { bubbles: true }));

    expect(input.value).toBe('100.0');
    expect(window.localStorage.getItem(AUTO_EXPOSURE_PERCENTILE_STORAGE_KEY)).toBe('100.0');
    expect(onAutoExposurePercentileChange).toHaveBeenLastCalledWith(100);

    installUiFixture();
    const restoredCallback = vi.fn();
    new ViewerUi(createUiCallbacks({ onAutoExposurePercentileChange: restoredCallback }));
    const restoredInput = document.getElementById('auto-exposure-percentile-input') as HTMLInputElement;

    expect(restoredInput.value).toBe('100.0');
    expect(restoredCallback).toHaveBeenLastCalledWith(100);

    restoredInput.value = 'bad';
    restoredInput.dispatchEvent(new Event('change', { bubbles: true }));

    expect(restoredInput.value).toBe('99.5');
    expect(window.localStorage.getItem(AUTO_EXPOSURE_PERCENTILE_STORAGE_KEY)).toBeNull();
    expect(restoredCallback).toHaveBeenLastCalledWith(99.5);
  });

  it('persists and dispatches the image load worker setting', () => {
    vi.stubGlobal('navigator', { hardwareConcurrency: 4 });
    installUiFixture();

    const onImageLoadWorkersChange = vi.fn();
    new ViewerUi(createUiCallbacks({ onImageLoadWorkersChange }));
    const input = document.getElementById('image-load-workers-input') as HTMLInputElement;

    expect(input.value).toBe('4');
    expect(input.min).toBe('1');
    expect(input.max).toBe('4');
    expect(input.step).toBe('1');
    expect(onImageLoadWorkersChange).toHaveBeenLastCalledWith(4);

    input.value = '3';
    input.dispatchEvent(new Event('change', { bubbles: true }));

    expect(input.value).toBe('3');
    expect(window.localStorage.getItem(IMAGE_LOAD_WORKERS_STORAGE_KEY)).toBe('3');
    expect(onImageLoadWorkersChange).toHaveBeenLastCalledWith(3);

    input.value = '99';
    input.dispatchEvent(new Event('change', { bubbles: true }));

    expect(input.value).toBe('4');
    expect(window.localStorage.getItem(IMAGE_LOAD_WORKERS_STORAGE_KEY)).toBeNull();
    expect(onImageLoadWorkersChange).toHaveBeenLastCalledWith(4);

    input.value = 'bad';
    input.dispatchEvent(new Event('change', { bubbles: true }));

    expect(input.value).toBe('4');
    expect(window.localStorage.getItem(IMAGE_LOAD_WORKERS_STORAGE_KEY)).toBeNull();
    expect(onImageLoadWorkersChange).toHaveBeenLastCalledWith(4);
  });

  it('does not retain focus after pointer auto exposure activation', () => {
    installUiFixture();

    new ViewerUi(createUiCallbacks());
    const button = document.getElementById('app-auto-exposure-button') as HTMLButtonElement;

    button.focus();
    const mouseDownEvent = new MouseEvent('mousedown', { bubbles: true, button: 0, cancelable: true });
    button.dispatchEvent(mouseDownEvent);
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));

    expect(mouseDownEvent.defaultPrevented).toBe(true);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement).not.toBe(button);
  });

  it('persists and dispatches the image ruler visibility toggle', () => {
    installUiFixture();

    const onRulersVisibleChange = vi.fn();
    new ViewerUi(createUiCallbacks({ onRulersVisibleChange }));
    const rulersItem = document.getElementById('rulers-menu-item') as HTMLButtonElement;

    expect(rulersItem.getAttribute('aria-checked')).toBe('false');
    expect(onRulersVisibleChange).toHaveBeenLastCalledWith(false);

    rulersItem.click();

    expect(rulersItem.getAttribute('aria-checked')).toBe('true');
    expect(window.localStorage.getItem(RULERS_VISIBLE_STORAGE_KEY)).toBe('true');
    expect(onRulersVisibleChange).toHaveBeenLastCalledWith(true);

    installUiFixture();
    const restoredCallback = vi.fn();
    new ViewerUi(createUiCallbacks({ onRulersVisibleChange: restoredCallback }));
    const restoredRulersItem = document.getElementById('rulers-menu-item') as HTMLButtonElement;

    expect(restoredRulersItem.getAttribute('aria-checked')).toBe('true');
    expect(restoredCallback).toHaveBeenLastCalledWith(true);

    restoredRulersItem.click();

    expect(restoredRulersItem.getAttribute('aria-checked')).toBe('false');
    expect(window.localStorage.getItem(RULERS_VISIBLE_STORAGE_KEY)).toBe('false');
    expect(restoredCallback).toHaveBeenLastCalledWith(false);
  });

  it('does not retain focus after pointer auto-fit activation', () => {
    installUiFixture();

    new ViewerUi(createUiCallbacks());
    const button = document.getElementById('app-auto-fit-image-button') as HTMLButtonElement;

    button.focus();
    const mouseDownEvent = new MouseEvent('mousedown', { bubbles: true, button: 0, cancelable: true });
    button.dispatchEvent(mouseDownEvent);
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));

    expect(mouseDownEvent.defaultPrevented).toBe(true);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement).not.toBe(button);
  });

  it('keeps focus after keyboard auto-fit activation', () => {
    installUiFixture();

    new ViewerUi(createUiCallbacks());
    const button = document.getElementById('app-auto-fit-image-button') as HTMLButtonElement;

    button.focus();
    button.click();

    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement).toBe(button);
  });

  it('offers file and gallery actions when idle and enables resets only for an active image', () => {
    installUiFixture();
    const onOpenFileClick = vi.fn();
    const onGalleryImageSelected = vi.fn();
    const onResetView = vi.fn();
    const onViewerStateReset = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onOpenFileClick, onGalleryImageSelected, onResetView, onViewerStateReset }));
    const welcome = document.getElementById('viewer-welcome')!;
    const resetDisplay = document.getElementById('display-reset-button') as HTMLButtonElement;
    const resetView = document.getElementById('viewer-state-reset-button') as HTMLButtonElement;
    expect(welcome.hidden).toBe(false);
    expect(resetDisplay.disabled).toBe(true);
    expect(resetView.disabled).toBe(true);
    document.getElementById('viewer-open-file')!.click();
    expect(onOpenFileClick).toHaveBeenCalledOnce();
    document.getElementById('viewer-open-sample')!.click();
    expect(onGalleryImageSelected).toHaveBeenCalledWith('cbox-rgb');
    ui.setLoading(true);
    expect(welcome.hidden).toBe(true);
    ui.setOpenedImageOptions([{ id: '1', label: 'sample.exr' }], '1');
    expect(resetView.disabled).toBe(true);
    ui.setLoading(false);
    expect(welcome.hidden).toBe(true);
    resetDisplay.click();
    resetView.click();
    expect(onResetView).toHaveBeenCalledOnce();
    expect(onViewerStateReset).toHaveBeenCalledOnce();
    ui.setOpenedImageOptions([], null);
    expect(welcome.hidden).toBe(false);
  });

  it('dispatches display reset from a Display heading double-click', () => {
    installUiFixture();

    const onResetView = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onResetView }));
    const displayHeading = document.getElementById('display-control-heading') as HTMLHeadingElement;

    displayHeading.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(onResetView).toHaveBeenCalledTimes(1);

    ui.setLoading(true);
    expect(displayHeading.getAttribute('aria-disabled')).toBe('true');

    displayHeading.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(onResetView).toHaveBeenCalledTimes(1);

    ui.setLoading(false);
    expect(displayHeading.getAttribute('aria-disabled')).toBe('false');
  });

  it('dispatches view state reset from a View heading double-click', () => {
    installUiFixture();

    const onViewerStateReset = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerStateReset }));
    const viewHeading = document.getElementById('viewer-state-heading') as HTMLHeadingElement;

    expect(viewHeading.title).toBe('Double-click to reset view');

    viewHeading.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(onViewerStateReset).toHaveBeenCalledTimes(1);

    ui.setLoading(true);
    expect(viewHeading.getAttribute('aria-disabled')).toBe('true');

    viewHeading.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(onViewerStateReset).toHaveBeenCalledTimes(1);

    ui.setLoading(false);
    expect(viewHeading.getAttribute('aria-disabled')).toBe('false');
  });

  it('dispatches palette changes from the inspector palette select', () => {
    installUiFixture();

    const onColormapChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onColormapChange }));
    const paletteSelect = document.getElementById('colormap-select') as HTMLSelectElement;

    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setColormapOptions([{ id: '0', label: 'Viridis' }], null);

    expect(Array.from(paletteSelect.options).map((option) => option.textContent)).toEqual(['None', 'Viridis']);

    paletteSelect.value = '0';
    paletteSelect.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onColormapChange).toHaveBeenLastCalledWith('0');

    paletteSelect.value = paletteSelect.options[0]?.value ?? '';
    paletteSelect.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onColormapChange).toHaveBeenLastCalledWith(null);
  });

  it('syncs palette-driven visualization control visibility', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    const exposureControl = document.getElementById('exposure-control') as HTMLDivElement;
    const colormapRangeControl = document.getElementById('colormap-range-control') as HTMLDivElement;

    ui.setVisualizationMode('rgb');

    expect(exposureControl.classList.contains('hidden')).toBe(false);
    expect(colormapRangeControl.classList.contains('hidden')).toBe(true);

    ui.setVisualizationMode('colormap');

    expect(exposureControl.classList.contains('hidden')).toBe(true);
    expect(colormapRangeControl.classList.contains('hidden')).toBe(false);
  });

  it('syncs inspector palette disabled state', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    const paletteSelect = document.getElementById('colormap-select') as HTMLSelectElement;

    ui.setColormapOptions([{ id: '0', label: 'Viridis' }], null);
    expect(paletteSelect.disabled).toBe(true);

    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    expect(paletteSelect.disabled).toBe(false);

    ui.setLoading(true);
    expect(paletteSelect.disabled).toBe(true);

    ui.setLoading(false);
    expect(paletteSelect.disabled).toBe(false);
  });

  it('syncs and dispatches the colormap reverse control', () => {
    installUiFixture();

    const onColormapReverseToggle = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onColormapReverseToggle }));
    const reverseButton = document.getElementById('colormap-reverse-button') as HTMLInputElement;

    expect(reverseButton.disabled).toBe(true);

    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setVisualizationMode('rgb');
    expect(reverseButton.disabled).toBe(true);

    ui.setVisualizationMode('colormap');
    expect(reverseButton.disabled).toBe(false);

    ui.setColormapReversed(true);
    expect(reverseButton.checked).toBe(true);

    reverseButton.click();
    expect(onColormapReverseToggle).toHaveBeenCalledTimes(1);

    ui.setLoading(true);
    expect(reverseButton.disabled).toBe(true);
  });

  it('updates inspector exposure controls through the shared exposure state', () => {
    installUiFixture();

    const onExposureChange = vi.fn();
    const onExposureCommit = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onExposureChange, onExposureCommit }));
    const exposureSlider = document.getElementById('exposure-slider') as HTMLInputElement;
    const exposureValue = document.getElementById('exposure-value') as HTMLInputElement;

    ui.setExposure(1.2);

    expect(exposureSlider.value).toBe('1.2');
    expect(exposureValue.value).toBe('1.2');

    exposureSlider.value = '2.3';
    exposureSlider.dispatchEvent(new Event('input', { bubbles: true }));
    expect(onExposureChange).toHaveBeenLastCalledWith(2.3);
    expect(onExposureCommit).not.toHaveBeenCalled();

    exposureSlider.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onExposureCommit).toHaveBeenCalledTimes(1);

    exposureValue.value = '-12';
    exposureValue.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onExposureChange).toHaveBeenLastCalledWith(-10);
    expect(onExposureCommit).toHaveBeenCalledTimes(2);

    ui.setExposure(-0.7);

    expect(exposureSlider.value).toBe('-0.7');
    expect(exposureValue.value).toBe('-0.7');
  });

  it('updates inspector gamma controls through the shared display gamma state', () => {
    installUiFixture();

    const onDisplayGammaChange = vi.fn();
    const onDisplayGammaCommit = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onDisplayGammaChange, onDisplayGammaCommit }));
    const gammaSlider = document.getElementById('gamma-slider') as HTMLInputElement;
    const gammaValue = document.getElementById('gamma-value') as HTMLInputElement;

    ui.setDisplayGamma(2.2);

    expect(gammaSlider.value).toBe('2.2');
    expect(gammaValue.value).toBe('2.2');

    gammaSlider.value = '1.8';
    gammaSlider.dispatchEvent(new Event('input', { bubbles: true }));
    expect(onDisplayGammaChange).toHaveBeenLastCalledWith(1.8);
    expect(onDisplayGammaCommit).not.toHaveBeenCalled();

    gammaSlider.value = '2.23';
    gammaSlider.dispatchEvent(new Event('input', { bubbles: true }));
    expect(onDisplayGammaChange).toHaveBeenLastCalledWith(2.2);
    expect(gammaSlider.value).toBe('2.2');
    expect(onDisplayGammaCommit).not.toHaveBeenCalled();

    gammaSlider.value = '2.26';
    gammaSlider.dispatchEvent(new Event('input', { bubbles: true }));
    expect(onDisplayGammaChange).toHaveBeenLastCalledWith(2.26);
    expect(gammaSlider.value).toBe('2.26');
    expect(onDisplayGammaCommit).not.toHaveBeenCalled();

    gammaSlider.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onDisplayGammaCommit).toHaveBeenCalledTimes(1);

    gammaValue.value = '2.23';
    gammaValue.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onDisplayGammaChange).toHaveBeenLastCalledWith(2.23);
    expect(onDisplayGammaCommit).toHaveBeenCalledTimes(2);

    gammaValue.value = '9';
    gammaValue.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onDisplayGammaChange).toHaveBeenLastCalledWith(5);
    expect(onDisplayGammaCommit).toHaveBeenCalledTimes(3);

    gammaValue.value = '-1';
    gammaValue.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onDisplayGammaChange).toHaveBeenLastCalledWith(0.01);
    expect(onDisplayGammaCommit).toHaveBeenCalledTimes(4);

    ui.setDisplayGamma(0.5);

    expect(gammaSlider.value).toBe('0.5');
    expect(gammaValue.value).toBe('0.5');
  });

  it('updates colormap EV and gamma controls separately from RGB exposure', () => {
    installUiFixture();

    const onColormapExposureChange = vi.fn();
    const onColormapGammaChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onColormapExposureChange, onColormapGammaChange }));
    const exposureSlider = document.getElementById('colormap-exposure-slider') as HTMLInputElement;
    const exposureValue = document.getElementById('colormap-exposure-value') as HTMLInputElement;
    const gammaSlider = document.getElementById('colormap-gamma-slider') as HTMLInputElement;
    const gammaValue = document.getElementById('colormap-gamma-value') as HTMLInputElement;

    ui.setColormapExposure(1.2);
    ui.setColormapGamma(1.75);

    expect(exposureSlider.value).toBe('1.2');
    expect(exposureValue.value).toBe('1.2');
    expect(gammaSlider.value).toBe('1.75');
    expect(gammaValue.value).toBe('1.75');

    exposureSlider.value = '-2.3';
    exposureSlider.dispatchEvent(new Event('input', { bubbles: true }));
    expect(onColormapExposureChange).toHaveBeenLastCalledWith(-2.3);

    exposureValue.value = '12';
    exposureValue.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onColormapExposureChange).toHaveBeenLastCalledWith(10);

    gammaSlider.value = '0.1';
    gammaSlider.dispatchEvent(new Event('input', { bubbles: true }));
    expect(onColormapGammaChange).toHaveBeenLastCalledWith(0.2);

    gammaValue.value = '9';
    gammaValue.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onColormapGammaChange).toHaveBeenLastCalledWith(5);
  });

  it('adjusts DoLP gamma only for active AoLP modulation and resets to one', () => {
    installUiFixture();
    const onStokesAolpDegreeModulationGammaChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onStokesAolpDegreeModulationGammaChange }));
    const control = document.getElementById('stokes-aolp-modulation-gamma-control')!;
    const slider = document.getElementById('stokes-aolp-modulation-gamma-slider') as HTMLInputElement;
    const value = document.getElementById('stokes-aolp-modulation-gamma-value') as HTMLInputElement;
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setVisualizationMode('colormap');
    ui.setStokesDegreeModulationControl('DoLP', false, true, 'value', 1);
    expect(control.classList.contains('hidden')).toBe(false);
    expect(slider.disabled).toBe(true);
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    expect(onStokesAolpDegreeModulationGammaChange).not.toHaveBeenCalled();

    ui.setStokesDegreeModulationControl('DoLP', true, true, 'saturation', 1.5);
    expect(slider.disabled).toBe(false);
    expect(slider.value).toBe('1.5');
    expect(value.value).toBe('1.5');
    slider.value = '2';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    expect(onStokesAolpDegreeModulationGammaChange).toHaveBeenLastCalledWith(2);
    expect(value.value).toBe('2');
    value.value = '8';
    value.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onStokesAolpDegreeModulationGammaChange).toHaveBeenLastCalledWith(4);
    expect(slider.value).toBe('4');
    document.querySelector('label[for="stokes-aolp-modulation-gamma-slider"]')!
      .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(onStokesAolpDegreeModulationGammaChange).toHaveBeenLastCalledWith(1);
    expect(slider.value).toBe('1');

    ui.setStokesDegreeModulationControl('DoP', true, false);
    expect(control.classList.contains('hidden')).toBe(true);
    expect(slider.disabled).toBe(true);
    expect(value.disabled).toBe(true);
  });

  it('resets EV and gamma controls when their labels are double-clicked', () => {
    installUiFixture();

    const onExposureChange = vi.fn();
    const onExposureCommit = vi.fn();
    const onDisplayGammaChange = vi.fn();
    const onDisplayGammaCommit = vi.fn();
    const onColormapExposureChange = vi.fn();
    const onColormapGammaChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({
      onExposureChange,
      onExposureCommit,
      onDisplayGammaChange,
      onDisplayGammaCommit,
      onColormapExposureChange,
      onColormapGammaChange
    }));
    const exposureSlider = document.getElementById('exposure-slider') as HTMLInputElement;
    const exposureValue = document.getElementById('exposure-value') as HTMLInputElement;
    const gammaSlider = document.getElementById('gamma-slider') as HTMLInputElement;
    const gammaValue = document.getElementById('gamma-value') as HTMLInputElement;
    const colormapExposureSlider = document.getElementById('colormap-exposure-slider') as HTMLInputElement;
    const colormapExposureValue = document.getElementById('colormap-exposure-value') as HTMLInputElement;
    const colormapGammaSlider = document.getElementById('colormap-gamma-slider') as HTMLInputElement;
    const colormapGammaValue = document.getElementById('colormap-gamma-value') as HTMLInputElement;
    const exposureLabel = document.querySelector('label[for="exposure-slider"]') as HTMLLabelElement;
    const gammaLabel = document.querySelector('label[for="gamma-slider"]') as HTMLLabelElement;
    const colormapExposureLabel = document.querySelector('label[for="colormap-exposure-slider"]') as HTMLLabelElement;
    const colormapGammaLabel = document.querySelector('label[for="colormap-gamma-slider"]') as HTMLLabelElement;

    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExposure(1.2);
    ui.setDisplayGamma(1.75);
    exposureLabel.click();
    gammaLabel.click();

    expect(exposureSlider.value).toBe('1.2');
    expect(exposureValue.value).toBe('1.2');
    expect(gammaSlider.value).toBe('1.75');
    expect(gammaValue.value).toBe('1.75');
    expect(onExposureChange).not.toHaveBeenCalled();
    expect(onExposureCommit).not.toHaveBeenCalled();
    expect(onDisplayGammaChange).not.toHaveBeenCalled();
    expect(onDisplayGammaCommit).not.toHaveBeenCalled();

    exposureLabel.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, button: 0 }));
    gammaLabel.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, button: 0 }));

    expect(exposureSlider.value).toBe('0.0');
    expect(exposureValue.value).toBe('0.0');
    expect(gammaSlider.value).toBe('2.2');
    expect(gammaValue.value).toBe('2.2');
    expect(onExposureChange).toHaveBeenLastCalledWith(0);
    expect(onExposureCommit).toHaveBeenCalledTimes(1);
    expect(onDisplayGammaChange).toHaveBeenLastCalledWith(2.2);
    expect(onDisplayGammaCommit).toHaveBeenCalledTimes(1);

    ui.setVisualizationMode('colormap');
    ui.setColormapExposure(2.4);
    ui.setColormapGamma(1.8);
    colormapExposureLabel.click();
    colormapGammaLabel.click();

    expect(colormapExposureSlider.value).toBe('2.4');
    expect(colormapExposureValue.value).toBe('2.4');
    expect(colormapGammaSlider.value).toBe('1.8');
    expect(colormapGammaValue.value).toBe('1.8');
    expect(onColormapExposureChange).not.toHaveBeenCalled();
    expect(onColormapGammaChange).not.toHaveBeenCalled();

    colormapExposureLabel.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, button: 0 }));
    colormapGammaLabel.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, button: 0 }));

    expect(colormapExposureSlider.value).toBe('0');
    expect(colormapExposureValue.value).toBe('0');
    expect(colormapGammaSlider.value).toBe('1');
    expect(colormapGammaValue.value).toBe('1');
    expect(onColormapExposureChange).toHaveBeenLastCalledWith(0);
    expect(onColormapGammaChange).toHaveBeenLastCalledWith(1);
  });

  it('resets the colormap range when the Range label is double-clicked', () => {
    installUiFixture();

    const onColormapRangeReset = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onColormapRangeReset }));
    const rangeLabel = document.getElementById('colormap-range-reset-label') as HTMLSpanElement;

    const rangeReset = document.getElementById('colormap-reset-range-button') as HTMLButtonElement;
    const rangeMode = document.getElementById('colormap-range-mode')!;
    expect(rangeReset.disabled).toBe(true);

    rangeLabel.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, button: 0 }));
    expect(onColormapRangeReset).not.toHaveBeenCalled();

    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setVisualizationMode('colormap');
    ui.setColormapRange({ min: 0.2, max: 0.8 }, { min: 0, max: 1 }, false, false);

    rangeLabel.click();
    expect(onColormapRangeReset).not.toHaveBeenCalled();

    rangeLabel.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, button: 0 }));
    expect(onColormapRangeReset).toHaveBeenCalledTimes(1);
    expect(rangeMode.textContent).toBe('Manual');
    rangeReset.click();
    expect(onColormapRangeReset).toHaveBeenCalledTimes(2);
    ui.setColormapRange({ min: 0, max: 1 }, { min: 0, max: 1 }, true, false);
    expect(rangeMode.textContent).toBe('Auto');
  });

  it('compacts displayed colormap range values to the input width', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    const vminInput = document.getElementById('colormap-vmin-input') as HTMLInputElement;
    const vmaxInput = document.getElementById('colormap-vmax-input') as HTMLInputElement;

    Object.defineProperty(vminInput, 'clientWidth', { configurable: true, value: 72 });
    Object.defineProperty(vmaxInput, 'clientWidth', { configurable: true, value: 72 });

    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setVisualizationMode('colormap');
    ui.setColormapRange(
      { min: 0.000123456789, max: Math.PI },
      { min: 0.000123456789, max: Math.PI },
      false,
      false
    );

    expect(vminInput.value.length).toBeLessThanOrEqual(8);
    expect(vmaxInput.value.length).toBeLessThanOrEqual(8);
    expect(Number(vminInput.value)).toBeCloseTo(0.000123456789, 6);
    expect(Number(vmaxInput.value)).toBeCloseTo(Math.PI, 6);
  });

  it('hides inspector exposure whenever visualization uses colormap', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    const exposureControl = document.getElementById('exposure-control') as HTMLDivElement;

    ui.setVisualizationMode('rgb');
    expect(exposureControl.classList.contains('hidden')).toBe(false);

    ui.setVisualizationMode('colormap');
    expect(exposureControl.classList.contains('hidden')).toBe(true);

    ui.setVisualizationMode('rgb');
    expect(exposureControl.classList.contains('hidden')).toBe(false);
  });
});

describe('roi inspector', () => {
  it('shows the empty-state hint until an ROI exists', () => {
    installUiFixture();

    new ViewerUi(createUiCallbacks());

    expect((document.getElementById('roi-empty-state') as HTMLElement).textContent).toContain(
      'Use Measure ROI or Shift-drag.'
    );
    expect((document.getElementById('roi-details') as HTMLElement).classList.contains('hidden')).toBe(true);
    expect((document.getElementById('clear-roi-button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('renders ROI summaries and stats and dispatches clear requests', () => {
    installUiFixture();

    const onClearRoi = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onClearRoi }));
    ui.setRoiReadout({
      roi: { x0: 2, y0: 3, x1: 5, y1: 7 },
      stats: {
        roi: { x0: 2, y0: 3, x1: 5, y1: 7 },
        width: 4,
        height: 5,
        pixelCount: 20,
        channels: [
          createStatsChannel('Mono', 0.1, 0.25, 0.5, 18),
          createStatsChannel('A', 0, 0.5, 1, 20)
        ]
      }
    });

    expect((document.getElementById('roi-empty-state') as HTMLElement).classList.contains('hidden')).toBe(true);
    expect((document.getElementById('roi-bounds') as HTMLElement).textContent).toBe('x 2..5  y 3..7');
    expect((document.getElementById('roi-size') as HTMLElement).textContent).toBe('4 × 5 px');
    expect((document.getElementById('roi-pixel-count') as HTMLElement).textContent).toBe('20');
    expect((document.getElementById('roi-valid-count') as HTMLElement).textContent).toBe('Mono 18/20, A 20/20');

    const rows = Array.from(document.querySelectorAll('#roi-stats .roi-stats-row')).map((row) =>
      Array.from(row.children).map((cell) => cell.textContent)
    );
    expect(rows).toEqual([
      ['Channel', 'Min', 'Mean', 'Max'],
      ['Mono', '0.100', '0.250', '0.500'],
      ['A', '0.00', '0.500', '1.00']
    ]);

    (document.getElementById('clear-roi-button') as HTMLButtonElement).click();
    expect(onClearRoi).toHaveBeenCalledTimes(1);
  });

  it('updates probe and roi content while their sections are collapsed', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    const probeToggle = document.getElementById('probe-toggle') as HTMLButtonElement;
    const probeContent = document.getElementById('probe-content') as HTMLDivElement;
    const roiToggle = document.getElementById('roi-toggle') as HTMLButtonElement;
    const roiContent = document.getElementById('roi-content') as HTMLDivElement;

    probeToggle.click();
    roiToggle.click();
    expect(probeContent.hidden).toBe(true);
    expect(roiContent.hidden).toBe(true);

    ui.setProbeReadout(
      'Locked',
      {
        x: 1,
        y: 2,
        values: { Y: 0.5 }
      },
      {
        cssColor: 'rgb(128, 128, 128)',
        displayValues: [{ label: 'Mono', value: '0.500' }]
      }
    );
    ui.setRoiReadout({
      roi: { x0: 2, y0: 3, x1: 5, y1: 7 },
      stats: {
        roi: { x0: 2, y0: 3, x1: 5, y1: 7 },
        width: 4,
        height: 5,
        pixelCount: 20,
        channels: [createStatsChannel('Mono', 0.1, 0.25, 0.5, 18)]
      }
    });

    expect((document.getElementById('probe-mode') as HTMLElement).textContent).toBe('Locked');
    expect((document.getElementById('probe-coords') as HTMLElement).textContent).toBe('x 1   y 2');
    expect(
      Array.from(document.querySelectorAll('#probe-color-values .probe-color-row')).map((row) => ({
        key: row.querySelector('.probe-color-channel')?.textContent,
        value: row.querySelector('.probe-color-number')?.textContent
      }))
    ).toEqual([{ key: 'Mono:', value: '0.500' }]);
    expect(document.querySelector('#probe-values')).toBeNull();
    expect((document.getElementById('roi-bounds') as HTMLElement).textContent).toBe('x 2..5  y 3..7');
    expect((document.getElementById('roi-valid-count') as HTMLElement).textContent).toBe('Mono 18/20');
  });
});

describe('viewer state inspector', () => {
  it('shows a disabled empty state until an image is active', () => {
    installUiFixture();

    new ViewerUi(createUiCallbacks());

    expect((document.getElementById('viewer-state-empty-state') as HTMLElement).classList.contains('hidden')).toBe(false);
    expect((document.getElementById('viewer-state-image-fields') as HTMLElement).classList.contains('hidden')).toBe(true);
    expect((document.getElementById('viewer-state-panorama-fields') as HTMLElement).classList.contains('hidden')).toBe(true);
    expect((document.getElementById('viewer-state-zoom-input') as HTMLInputElement).disabled).toBe(true);
  });

  it('renders image view fields and commits edits on Enter or blur', () => {
    installUiFixture();

    const onViewerViewStateChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerViewStateChange }));
    ui.setViewerStateReadout({
      hasActiveImage: true,
      viewerMode: 'image',
      view: {
        zoom: 2,
        panX: 10,
        panY: 12.5,
        panoramaYawDeg: 30,
        panoramaPitchDeg: 5,
        panoramaHfovDeg: 80
      }
    });

    const zoomInput = document.getElementById('viewer-state-zoom-input') as HTMLInputElement;
    const panXInput = document.getElementById('viewer-state-pan-x-input') as HTMLInputElement;

    expect((document.getElementById('viewer-state-empty-state') as HTMLElement).classList.contains('hidden')).toBe(true);
    expect((document.getElementById('viewer-state-image-fields') as HTMLElement).classList.contains('hidden')).toBe(false);
    expect((document.getElementById('viewer-state-panorama-fields') as HTMLElement).classList.contains('hidden')).toBe(true);
    expect(zoomInput.value).toBe('2');
    expect(panXInput.value).toBe('10');
    expect((document.getElementById('viewer-state-pan-y-input') as HTMLInputElement).value).toBe('12.5');

    zoomInput.value = '3.5';
    const enterEvent = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    zoomInput.dispatchEvent(enterEvent);

    panXInput.value = '11.25';
    panXInput.dispatchEvent(new Event('blur'));

    expect(enterEvent.defaultPrevented).toBe(true);
    expect(onViewerViewStateChange.mock.calls).toEqual([
      [{ zoom: 3.5 }],
      [{ panX: 11.25 }]
    ]);
  });

  it('renders panorama view fields and normalizes typed values', () => {
    installUiFixture();

    const onViewerViewStateChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerViewStateChange }));
    ui.setViewerStateReadout({
      hasActiveImage: true,
      viewerMode: 'panorama',
      view: {
        zoom: 2,
        panX: 10,
        panY: 12.5,
        panoramaYawDeg: 30,
        panoramaPitchDeg: 5,
        panoramaHfovDeg: 80
      }
    });

    const yawInput = document.getElementById('viewer-state-yaw-input') as HTMLInputElement;
    const pitchInput = document.getElementById('viewer-state-pitch-input') as HTMLInputElement;
    const hfovInput = document.getElementById('viewer-state-hfov-input') as HTMLInputElement;

    expect((document.getElementById('viewer-state-image-fields') as HTMLElement).classList.contains('hidden')).toBe(true);
    expect((document.getElementById('viewer-state-panorama-fields') as HTMLElement).classList.contains('hidden')).toBe(false);
    expect(yawInput.value).toBe('30');
    expect(pitchInput.value).toBe('5');
    expect(hfovInput.value).toBe('80');

    yawInput.value = '190';
    yawInput.dispatchEvent(new Event('blur'));
    pitchInput.value = '120';
    pitchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    hfovInput.value = '0';
    hfovInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

    expect(yawInput.value).toBe('-170');
    expect(pitchInput.value).toBe('90');
    expect(hfovInput.value).toBe('1');
    expect(onViewerViewStateChange.mock.calls).toEqual([
      [{ panoramaYawDeg: -170 }],
      [{ panoramaPitchDeg: 90 }],
      [{ panoramaHfovDeg: 1 }]
    ]);
  });

  it('does not expose environment sphere material controls', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setViewerStateReadout({
      hasActiveImage: true,
      viewerMode: 'panorama' as const,
      panoramaDisplayMode: 'environmentLighting' as const,
      environmentSphereMaterial: {
        type: 'roughplastic',
        diffuseReflectance: { r: 0.2, g: 0.3, b: 0.4 },
        alpha: 0.15,
        intIor: 1.6,
        extIor: 1.000277,
        distribution: 'beckmann' as const,
        nonlinear: false
      },
      view: {
        zoom: 1,
        panX: 0,
        panY: 0,
        panoramaYawDeg: 30,
        panoramaPitchDeg: 5,
        panoramaHfovDeg: 80
      }
    });

    expect(document.querySelector('[aria-label="Environment sphere material"]')).toBeNull();
    expect(document.querySelector('[id^="viewer-state-environment-"]')).toBeNull();
  });

  it('renders auto depth focal as a full numeric value without committing manual state on unchanged blur', () => {
    installUiFixture();

    const onDepthSettingsChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onDepthSettingsChange }));
    ui.setViewerStateReadout({
      hasActiveImage: true,
      viewerMode: '3d',
      view: {
        zoom: 2,
        panX: 10,
        panY: 12.5,
        panoramaYawDeg: 30,
        panoramaPitchDeg: 5,
        panoramaHfovDeg: 80,
        depthYawDeg: 0,
        depthPitchDeg: 0,
        depthZoom: 1
      },
      depth: {
        channel: 'Z',
        channelOptions: [{ value: 'Z', label: 'Z' }],
        focalLengthPx: null,
        resolvedFocalLengthPx: 1920,
        pointSizePx: 2
      }
    });

    const focalInput = document.getElementById('viewer-state-depth-focal-input') as HTMLInputElement;

    expect((document.getElementById('viewer-state-depth-fields') as HTMLElement).classList.contains('hidden')).toBe(false);
    expect(focalInput.type).toBe('text');
    expect(focalInput.inputMode).toBe('decimal');
    expect(focalInput.value).toBe('1920');
    expect(focalInput.placeholder).toBe('');
    expect(focalInput.title).toBe('1920');
    expect(focalInput.className).toBe('viewer-state-input');

    focalInput.dispatchEvent(new Event('blur'));

    expect(onDepthSettingsChange).not.toHaveBeenCalled();
  });

  it('hides depth focal input for position depth sources', () => {
    installUiFixture();

    const onDepthSettingsChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onDepthSettingsChange }));
    ui.setViewerStateReadout({
      hasActiveImage: true,
      viewerMode: '3d',
      view: {
        zoom: 2,
        panX: 10,
        panY: 12.5,
        panoramaYawDeg: 30,
        panoramaPitchDeg: 5,
        panoramaHfovDeg: 80,
        depthYawDeg: 0,
        depthPitchDeg: 0,
        depthZoom: 1
      },
      depth: {
        channel: '__position:P',
        sourceKind: 'xyzPosition',
        channelOptions: [{ value: '__position:P', label: 'P.X/P.Y/P.Z' }],
        focalLengthPx: null,
        resolvedFocalLengthPx: null,
        pointSizePx: 2
      }
    });

    const sourceSelect = document.getElementById('viewer-state-depth-channel-select') as HTMLSelectElement;
    const focalLabel = document.getElementById('viewer-state-depth-focal-label') as HTMLLabelElement;
    const focalInput = document.getElementById('viewer-state-depth-focal-input') as HTMLInputElement;

    expect(sourceSelect.value).toBe('__position:P');
    expect(focalLabel.classList.contains('hidden')).toBe(true);
    expect(focalInput.classList.contains('hidden')).toBe(true);
    expect(focalInput.disabled).toBe(true);
    expect(focalInput.title).toBe('Focal length applies to scalar depth sources.');

    focalInput.value = '2048';
    focalInput.dispatchEvent(new Event('blur'));

    expect(onDepthSettingsChange).not.toHaveBeenCalled();
  });

  it('renders 3D view fields and clamps typed orbit values to the front-facing range', () => {
    installUiFixture();

    const onViewerViewStateChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerViewStateChange }));
    ui.setViewerStateReadout({
      hasActiveImage: true,
      viewerMode: '3d',
      view: {
        zoom: 2,
        panX: 10,
        panY: 12.5,
        panoramaYawDeg: 30,
        panoramaPitchDeg: 5,
        panoramaHfovDeg: 80,
        depthYawDeg: 30,
        depthPitchDeg: 5,
        depthZoom: 1
      },
      depth: {
        channel: 'Z',
        channelOptions: [{ value: 'Z', label: 'Z' }],
        focalLengthPx: null,
        resolvedFocalLengthPx: 1920,
        pointSizePx: 2
      }
    });

    const yawInput = document.getElementById('viewer-state-depth-yaw-input') as HTMLInputElement;
    const pitchInput = document.getElementById('viewer-state-depth-pitch-input') as HTMLInputElement;

    expect(yawInput.value).toBe('30');
    expect(pitchInput.value).toBe('5');

    yawInput.value = '120';
    yawInput.dispatchEvent(new Event('blur'));
    pitchInput.value = '-120';
    pitchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

    expect(yawInput.value).toBe('89.9');
    expect(pitchInput.value).toBe('-89.9');
    expect(onViewerViewStateChange.mock.calls).toEqual([
      [{ depthYawDeg: 89.9 }],
      [{ depthPitchDeg: -89.9 }]
    ]);
  });

  it('renders 3D target fields and commits typed target edits', () => {
    installUiFixture();

    const onViewerViewStateChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerViewStateChange }));
    ui.setViewerStateReadout({
      hasActiveImage: true,
      viewerMode: '3d',
      view: {
        zoom: 2,
        panX: 10,
        panY: 12.5,
        panoramaYawDeg: 30,
        panoramaPitchDeg: 5,
        panoramaHfovDeg: 80,
        depthYawDeg: 30,
        depthPitchDeg: 5,
        depthZoom: 1,
        depthTargetX: 0.123,
        depthTargetY: -0.25,
        depthTargetZ: 1.5
      },
      depth: {
        channel: 'Z',
        channelOptions: [{ value: 'Z', label: 'Z' }],
        focalLengthPx: null,
        resolvedFocalLengthPx: 1920,
        pointSizePx: 2
      }
    });

    const targetXInput = document.getElementById('viewer-state-depth-target-x-input') as HTMLInputElement;
    const targetYInput = document.getElementById('viewer-state-depth-target-y-input') as HTMLInputElement;
    const targetZInput = document.getElementById('viewer-state-depth-target-z-input') as HTMLInputElement;

    expect(targetXInput.value).toBe('0.12');
    expect(targetYInput.value).toBe('-0.25');
    expect(targetZInput.value).toBe('1.5');

    targetXInput.value = '0.333';
    targetXInput.dispatchEvent(new Event('blur'));
    targetYInput.value = '-0.5';
    targetYInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    targetZInput.value = '2';
    targetZInput.dispatchEvent(new Event('blur'));

    expect(targetXInput.value).toBe('0.33');
    expect(onViewerViewStateChange.mock.calls).toEqual([
      [{ depthTargetX: 0.333 }],
      [{ depthTargetY: -0.5 }],
      [{ depthTargetZ: 2 }]
    ]);
  });

  it('allows typed depth orbit values past the front-facing range for position sources', () => {
    installUiFixture();

    const onViewerViewStateChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerViewStateChange }));
    ui.setViewerStateReadout({
      hasActiveImage: true,
      viewerMode: '3d',
      view: {
        zoom: 2,
        panX: 10,
        panY: 12.5,
        panoramaYawDeg: 30,
        panoramaPitchDeg: 5,
        panoramaHfovDeg: 80,
        depthYawDeg: 30,
        depthPitchDeg: 5,
        depthZoom: 1
      },
      depth: {
        channel: '__position:P',
        sourceKind: 'xyzPosition',
        channelOptions: [{ value: '__position:P', label: 'P.X/P.Y/P.Z' }],
        focalLengthPx: null,
        resolvedFocalLengthPx: null,
        pointSizePx: 2
      }
    });

    const yawInput = document.getElementById('viewer-state-depth-yaw-input') as HTMLInputElement;
    const pitchInput = document.getElementById('viewer-state-depth-pitch-input') as HTMLInputElement;

    yawInput.value = '120';
    yawInput.dispatchEvent(new Event('blur'));
    pitchInput.value = '-120';
    pitchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

    expect(yawInput.value).toBe('120');
    expect(pitchInput.value).toBe('-120');
    expect(onViewerViewStateChange.mock.calls).toEqual([
      [{ depthYawDeg: 120 }],
      [{ depthPitchDeg: -120 }]
    ]);
  });

  it('commits manual depth focal edits and clears back to auto focal', () => {
    installUiFixture();

    const onDepthSettingsChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onDepthSettingsChange }));
    ui.setViewerStateReadout({
      hasActiveImage: true,
      viewerMode: '3d',
      view: {
        zoom: 2,
        panX: 10,
        panY: 12.5,
        panoramaYawDeg: 30,
        panoramaPitchDeg: 5,
        panoramaHfovDeg: 80,
        depthYawDeg: 0,
        depthPitchDeg: 0,
        depthZoom: 1
      },
      depth: {
        channel: 'Z',
        channelOptions: [{ value: 'Z', label: 'Z' }],
        focalLengthPx: null,
        resolvedFocalLengthPx: 1920,
        pointSizePx: 2
      }
    });

    const focalInput = document.getElementById('viewer-state-depth-focal-input') as HTMLInputElement;
    focalInput.value = '2048';
    focalInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

    expect(focalInput.value).toBe('2048');
    expect(focalInput.title).toBe('2048');
    expect(onDepthSettingsChange.mock.calls).toEqual([
      [{ depthFocalLengthPx: 2048 }]
    ]);

    ui.setViewerStateReadout({
      hasActiveImage: true,
      viewerMode: '3d',
      view: {
        zoom: 2,
        panX: 10,
        panY: 12.5,
        panoramaYawDeg: 30,
        panoramaPitchDeg: 5,
        panoramaHfovDeg: 80,
        depthYawDeg: 0,
        depthPitchDeg: 0,
        depthZoom: 1
      },
      depth: {
        channel: 'Z',
        channelOptions: [{ value: 'Z', label: 'Z' }],
        focalLengthPx: 2048,
        resolvedFocalLengthPx: 1920,
        pointSizePx: 2
      }
    });

    focalInput.value = '';
    focalInput.dispatchEvent(new Event('blur'));

    expect(focalInput.value).toBe('');
    expect(focalInput.title).toBe('');
    expect(onDepthSettingsChange.mock.calls).toEqual([
      [{ depthFocalLengthPx: 2048 }],
      [{ depthFocalLengthPx: null }]
    ]);
  });

  it('rejects invalid depth focal values without dispatching edits', () => {
    installUiFixture();

    const onDepthSettingsChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onDepthSettingsChange }));
    ui.setViewerStateReadout({
      hasActiveImage: true,
      viewerMode: '3d',
      view: {
        zoom: 2,
        panX: 10,
        panY: 12.5,
        panoramaYawDeg: 30,
        panoramaPitchDeg: 5,
        panoramaHfovDeg: 80,
        depthYawDeg: 0,
        depthPitchDeg: 0,
        depthZoom: 1
      },
      depth: {
        channel: 'Z',
        channelOptions: [{ value: 'Z', label: 'Z' }],
        focalLengthPx: null,
        resolvedFocalLengthPx: 1920,
        pointSizePx: 2
      }
    });

    const focalInput = document.getElementById('viewer-state-depth-focal-input') as HTMLInputElement;
    focalInput.value = '0';
    focalInput.dispatchEvent(new Event('blur'));

    expect(focalInput.getAttribute('aria-invalid')).toBe('true');
    expect(onDepthSettingsChange).not.toHaveBeenCalled();

    focalInput.value = '-1';
    focalInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

    expect(focalInput.getAttribute('aria-invalid')).toBe('true');
    expect(onDepthSettingsChange).not.toHaveBeenCalled();
  });

  it('rejects invalid typed values without dispatching edits', () => {
    installUiFixture();

    const onViewerViewStateChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerViewStateChange }));
    ui.setViewerStateReadout({
      hasActiveImage: true,
      viewerMode: 'image',
      view: {
        zoom: 2,
        panX: 10,
        panY: 12.5,
        panoramaYawDeg: 30,
        panoramaPitchDeg: 5,
        panoramaHfovDeg: 80
      }
    });

    const zoomInput = document.getElementById('viewer-state-zoom-input') as HTMLInputElement;
    zoomInput.value = '';
    zoomInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

    expect(zoomInput.getAttribute('aria-invalid')).toBe('true');
    expect(onViewerViewStateChange).not.toHaveBeenCalled();

    ui.setViewerStateReadout({
      hasActiveImage: true,
      viewerMode: 'image',
      view: {
        zoom: 4,
        panX: 10,
        panY: 12.5,
        panoramaYawDeg: 30,
        panoramaPitchDeg: 5,
        panoramaHfovDeg: 80
      }
    });
    expect(zoomInput.getAttribute('aria-invalid')).toBeNull();
    expect(zoomInput.value).toBe('4');
  });
});

describe('image stats inspector', () => {
  it('highlights the invalid value warning icon when the image contains an invalid value', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    const button = document.getElementById('app-invalid-value-warning-button') as HTMLButtonElement;

    expect(button.classList.contains('has-invalid-values')).toBe(false);

    ui.setImageStats({
      hasActiveImage: true,
      isLoading: false,
      stats: {
        width: 2,
        height: 1,
        pixelCount: 2,
        channels: [createStatsChannel('R', 0.5, 0.5, 0.5, 1, 0, 0, 1)]
      }
    });

    expect(button.classList.contains('has-invalid-values')).toBe(true);
    expect(button.getAttribute('aria-pressed')).toBe('false');

    ui.setImageStats({
      hasActiveImage: true,
      isLoading: false,
      stats: {
        width: 1,
        height: 1,
        pixelCount: 1,
        channels: [createStatsChannel('R', 0.5, 0.5, 0.5, 1)]
      }
    });

    expect(button.classList.contains('has-invalid-values')).toBe(false);
  });

  it('groups ROI and Image Stats before View and exposes the invalid value breakdown', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setImageStats({
      hasActiveImage: true,
      isLoading: false,
      stats: {
        width: 5,
        height: 4,
        pixelCount: 20,
        channels: [
          createStatsChannel('R', 0.1, 0.25, 0.5, 18, 1, 0, 1),
          createStatsChannel('G', null, null, null, 0, 20, 0, 0)
        ]
      }
    });

    const panelOrder = Array.from(document.querySelectorAll('.readout-block')).map((section) => section.id);
    expect(panelOrder.indexOf('roi-panel')).toBeLessThan(panelOrder.indexOf('image-stats-panel'));
    expect(panelOrder.indexOf('viewer-state-panel')).toBeGreaterThan(panelOrder.indexOf('roi-panel'));
    expect(panelOrder.indexOf('viewer-state-panel')).toBeGreaterThan(panelOrder.indexOf('image-stats-panel'));
    expect(panelOrder).not.toContain('metadata-panel');
    expect((document.getElementById('image-stats-empty-state') as HTMLElement).classList.contains('hidden')).toBe(true);
    expect((document.getElementById('image-stats-loading-state') as HTMLElement).classList.contains('hidden')).toBe(true);

    const rows = Array.from(document.querySelectorAll('#image-stats-table .image-stats-row')).map((row) =>
      Array.from(row.children).map((cell) => cell.textContent)
    );
    expect(rows).toEqual([
      ['Channel', 'Min', 'Mean', 'Max'],
      ['R', '0.100', '0.250', '0.500'],
      ['G', 'n/a', 'n/a', 'n/a']
    ]);
    const summary = document.querySelector('#image-stats-table summary')!;
    expect(summary.textContent).toBe('20 pixels · 22 invalid values');
    expect(summary.classList.contains('has-invalid-values')).toBe(true);
    expect(Array.from(document.querySelectorAll('#image-stats-table dd'), cell => cell.textContent))
      .toEqual(['18', '1', '0', '1', '10%', '0', '20', '0', '0', '100%']);
  });

  it('shows loading state and updates while collapsed', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    const imageStatsToggle = document.getElementById('image-stats-toggle') as HTMLButtonElement;
    const imageStatsContent = document.getElementById('image-stats-content') as HTMLDivElement;

    ui.setImageStats({
      hasActiveImage: true,
      isLoading: true,
      stats: null
    });
    expect((document.getElementById('image-stats-loading-state') as HTMLElement).classList.contains('hidden')).toBe(false);
    expect((document.getElementById('image-stats-table') as HTMLElement).classList.contains('hidden')).toBe(true);

    imageStatsToggle.click();
    expect(imageStatsContent.hidden).toBe(true);

    ui.setImageStats({
      hasActiveImage: true,
      isLoading: false,
      stats: {
        width: 1,
        height: 1,
        pixelCount: 1,
        channels: [createStatsChannel('Mono', 1, 1, 1, 1)]
      }
    });

    expect(
      Array.from(document.querySelectorAll('#image-stats-table .image-stats-row')).map((row) =>
        Array.from(row.children).map((cell) => cell.textContent)
      )
    ).toEqual([
      ['Channel', 'Min', 'Mean', 'Max'],
      ['Mono', '1.00', '1.00', '1.00']
    ]);
  });
});

describe('panel split sizing', () => {
  const metrics: PanelSplitMetrics = {
    mainWidth: 900,
    mainHeight: 500,
    imagePanelTabWidth: 18,
    imageResizerWidth: 8,
    rightPanelTabWidth: 18,
    rightResizerWidth: 8,
    bottomPanelTabHeight: 18,
    bottomResizerHeight: 8
  };

  it('ignores corrupt panel split storage', () => {
    expect(parsePanelSplitStorageValue('{not-json')).toEqual({});
    expect(parsePanelSplitStorageValue('"not-an-object"')).toEqual({});
  });

  it('keeps valid partial panel split storage values', () => {
    expect(
      parsePanelSplitStorageValue(
        JSON.stringify({
          imagePanelWidth: 260,
          bottomPanelHeight: 210,
          rightPanelWidth: 'wide',
          imagePanelCollapsed: true,
          bottomPanelCollapsed: true,
          removedPanelHeight: 180
        })
      )
    ).toEqual({
      imagePanelWidth: 260,
      bottomPanelHeight: 210,
      imagePanelCollapsed: true,
      bottomPanelCollapsed: true
    });
  });

  it('clamps saved panel sizes to keep the viewer usable', () => {
    const sizes = clampPanelSplitSizes(
      {
        imagePanelWidth: 999,
        rightPanelWidth: 999,
        bottomPanelHeight: 999
      },
      metrics
    );

    expect(sizes.imagePanelWidth + sizes.rightPanelWidth).toBeLessThanOrEqual(488);
    expect(sizes.imagePanelWidth).toBeGreaterThanOrEqual(160);
    expect(sizes.rightPanelWidth).toBeGreaterThanOrEqual(240);
    expect(sizes.bottomPanelHeight).toBeLessThanOrEqual(234);
    expect(sizes.bottomPanelHeight).toBeGreaterThanOrEqual(72);
  });

  it('preserves the active side split as much as possible while clamping overflow', () => {
    const sizes = clampPanelSplitSizes(
      {
        imagePanelWidth: 420,
        rightPanelWidth: 520,
        bottomPanelHeight: 180
      },
      metrics,
      'imagePanelWidth'
    );

    expect(sizes.imagePanelWidth).toBe(248);
    expect(sizes.rightPanelWidth).toBe(240);
  });

  it('reports the reduced bottom-panel minimum height in the resizer range', () => {
    expect(
      getPanelSplitSizeRange(
        'bottomPanelHeight',
        {
          imagePanelWidth: 220,
          rightPanelWidth: 280,
          bottomPanelHeight: 120
        },
        metrics
      )
    ).toEqual({ min: 72, max: 234 });
  });

  it('maps splitter keyboard input to resize actions', () => {
    expect(getPanelSplitKeyboardAction('ArrowRight', false)).toEqual({ type: 'delta', delta: 16 });
    expect(getPanelSplitKeyboardAction('ArrowLeft', true)).toEqual({ type: 'delta', delta: -64 });
    expect(getPanelSplitKeyboardAction('Home', false)).toEqual({ type: 'snap', target: 'min' });
    expect(getPanelSplitKeyboardAction('End', false)).toEqual({ type: 'snap', target: 'max' });
    expect(getPanelSplitKeyboardAction('ArrowDown', false)).toBeNull();
  });

  it('maps vertical splitter keyboard input to resize actions', () => {
    expect(getPanelSplitKeyboardAction('ArrowUp', false, 'vertical')).toEqual({ type: 'delta', delta: -16 });
    expect(getPanelSplitKeyboardAction('ArrowDown', true, 'vertical')).toEqual({ type: 'delta', delta: 64 });
    expect(getPanelSplitKeyboardAction('ArrowRight', false, 'vertical')).toBeNull();
  });

  it('keeps legacy saved panel side layouts open and bottom layout collapsed by default', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();
    window.localStorage.setItem(
      'plenoview:panel-splits:v1',
      JSON.stringify({
        imagePanelWidth: 260,
        rightPanelWidth: 340
      })
    );

    new ViewerUi(createUiCallbacks());

    const imageButton = document.getElementById('image-panel-collapse-button') as HTMLButtonElement;
    const rightButton = document.getElementById('right-panel-collapse-button') as HTMLButtonElement;
    const bottomButton = document.getElementById('bottom-panel-collapse-button') as HTMLButtonElement;
    const mainLayout = document.getElementById('main-layout') as HTMLElement;

    expect(imageButton.getAttribute('aria-expanded')).toBe('true');
    expect(rightButton.getAttribute('aria-expanded')).toBe('true');
    expect(bottomButton.getAttribute('aria-expanded')).toBe('true');
    expect(mainLayout.style.getPropertyValue('--image-panel-width')).toBe('260px');
    expect(mainLayout.style.getPropertyValue('--right-panel-width')).toBe('340px');
    expect(mainLayout.style.getPropertyValue('--bottom-panel-height')).toBe('120px');
  });

  it('toggles panel collapse buttons and restores the last expanded widths', () => {
    installUiFixture();
    mockDesktopLayoutGeometry({ imageWidth: 280, rightWidth: 340 });

    new ViewerUi(createUiCallbacks());

    const imageButton = document.getElementById('image-panel-collapse-button') as HTMLButtonElement;
    const rightButton = document.getElementById('right-panel-collapse-button') as HTMLButtonElement;
    const mainLayout = document.getElementById('main-layout') as HTMLElement;

    imageButton.click();

    expect(imageButton.getAttribute('aria-expanded')).toBe('false');
    expect(imageButton.getAttribute('aria-label')).toBe('Expand left panel');
    expect(mainLayout.style.getPropertyValue('--image-panel-width')).toBe('0px');
    expect(mainLayout.style.getPropertyValue('--image-panel-tab-width')).toBe('18px');
    expect(mainLayout.style.getPropertyValue('--image-panel-resizer-width')).toBe('0px');
    expect(JSON.parse(window.localStorage.getItem('plenoview:panel-splits:v1') ?? '{}')).toMatchObject({
      imagePanelWidth: 280,
      imagePanelCollapsed: true
    });

    rightButton.click();

    expect(rightButton.getAttribute('aria-expanded')).toBe('false');
    expect(rightButton.getAttribute('aria-label')).toBe('Expand right panel');
    expect(mainLayout.style.getPropertyValue('--right-panel-width')).toBe('0px');
    expect(mainLayout.style.getPropertyValue('--right-panel-tab-width')).toBe('18px');
    expect(mainLayout.style.getPropertyValue('--right-panel-resizer-width')).toBe('0px');

    imageButton.click();
    rightButton.click();

    expect(imageButton.getAttribute('aria-expanded')).toBe('true');
    expect(rightButton.getAttribute('aria-expanded')).toBe('true');
    expect(mainLayout.style.getPropertyValue('--image-panel-width')).toBe('280px');
    expect(mainLayout.style.getPropertyValue('--right-panel-width')).toBe('340px');
  });

  it('ignores resizer keyboard input while the matching panel is collapsed', () => {
    installUiFixture();
    mockDesktopLayoutGeometry({ imageWidth: 280, rightWidth: 340 });

    new ViewerUi(createUiCallbacks());

    const imageButton = document.getElementById('image-panel-collapse-button') as HTMLButtonElement;
    const imageResizer = document.getElementById('image-panel-resizer') as HTMLElement;
    const mainLayout = document.getElementById('main-layout') as HTMLElement;

    imageButton.click();
    imageResizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));

    expect(imageResizer.getAttribute('aria-disabled')).toBe('true');
    expect(imageResizer.tabIndex).toBe(-1);
    expect(mainLayout.style.getPropertyValue('--image-panel-width')).toBe('0px');
    expect(JSON.parse(window.localStorage.getItem('plenoview:panel-splits:v1') ?? '{}')).toMatchObject({
      imagePanelWidth: 280,
      imagePanelCollapsed: true
    });

    imageButton.click();
    imageResizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));

    expect(imageResizer.getAttribute('aria-disabled')).toBe('false');
    expect(imageResizer.tabIndex).toBe(0);
    expect(mainLayout.style.getPropertyValue('--image-panel-width')).toBe('296px');
  });

  it('toggles the bottom collapse button and restores the last expanded height', () => {
    installUiFixture();
    mockDesktopLayoutGeometry({ imageWidth: 280, rightWidth: 340, bottomHeight: 210 });

    new ViewerUi(createUiCallbacks());

    const bottomButton = document.getElementById('bottom-panel-collapse-button') as HTMLButtonElement;
    const mainLayout = document.getElementById('main-layout') as HTMLElement;

    bottomButton.click();

    expect(bottomButton.getAttribute('aria-expanded')).toBe('false');
    expect(mainLayout.style.getPropertyValue('--bottom-panel-height')).toBe('0px');

    bottomButton.click();

    expect(bottomButton.getAttribute('aria-expanded')).toBe('true');
    expect(bottomButton.getAttribute('aria-label')).toBe('Collapse bottom panel');
    expect(mainLayout.style.getPropertyValue('--bottom-panel-height')).toBe('210px');
    expect(mainLayout.style.getPropertyValue('--bottom-panel-tab-height')).toBe('18px');
    expect(mainLayout.style.getPropertyValue('--bottom-panel-resizer-height')).toBe('0.5rem');
    expect(JSON.parse(window.localStorage.getItem('plenoview:panel-splits:v1') ?? '{}')).toMatchObject({
      bottomPanelHeight: 210,
      bottomPanelCollapsed: false
    });
  });

  it('renders saved collapsed panels expanded on initial mobile layout', () => {
    installUiFixture();
    mockDesktopLayoutGeometry({ imageWidth: 280, rightWidth: 340, bottomHeight: 210 });
    mockPanelLayoutMode('mobile');
    window.localStorage.setItem(
      'plenoview:panel-splits:v1',
      JSON.stringify({
        imagePanelWidth: 280,
        rightPanelWidth: 340,
        bottomPanelHeight: 210,
        imagePanelCollapsed: true,
        rightPanelCollapsed: true,
        bottomPanelCollapsed: true
      })
    );

    new ViewerUi(createUiCallbacks());

    const imageButton = document.getElementById('image-panel-collapse-button') as HTMLButtonElement;
    const rightButton = document.getElementById('right-panel-collapse-button') as HTMLButtonElement;
    const bottomButton = document.getElementById('bottom-panel-collapse-button') as HTMLButtonElement;
    const mainLayout = document.getElementById('main-layout') as HTMLElement;
    const bottomPanel = document.getElementById('bottom-panel') as HTMLElement;
    const bottomPanelContent = document.getElementById('bottom-panel-content') as HTMLElement;

    expect(imageButton.getAttribute('aria-expanded')).toBe('true');
    expect(rightButton.getAttribute('aria-expanded')).toBe('true');
    expect(bottomButton.getAttribute('aria-expanded')).toBe('true');
    expect(mainLayout.style.getPropertyValue('--image-panel-width')).toBe('280px');
    expect(mainLayout.style.getPropertyValue('--right-panel-width')).toBe('340px');
    expect(mainLayout.style.getPropertyValue('--bottom-panel-height')).toBe('210px');
    expect(bottomPanel.classList.contains('is-collapsed')).toBe(false);
    expect(bottomPanelContent.classList.contains('is-collapsed')).toBe(false);
    expect(JSON.parse(window.localStorage.getItem('plenoview:panel-splits:v1') ?? '{}')).toMatchObject({
      imagePanelCollapsed: true,
      rightPanelCollapsed: true,
      bottomPanelCollapsed: true
    });
  });

  it('restores saved desktop collapsed state after rendering expanded on mobile resize', () => {
    installUiFixture();
    mockDesktopLayoutGeometry({ imageWidth: 280, rightWidth: 340, bottomHeight: 210 });
    const layoutMode = mockPanelLayoutMode('desktop');
    window.localStorage.setItem(
      'plenoview:panel-splits:v1',
      JSON.stringify({
        imagePanelWidth: 280,
        rightPanelWidth: 340,
        bottomPanelHeight: 210,
        imagePanelCollapsed: true,
        rightPanelCollapsed: true,
        bottomPanelCollapsed: true
      })
    );

    new ViewerUi(createUiCallbacks());

    const mainLayout = document.getElementById('main-layout') as HTMLElement;
    const bottomButton = document.getElementById('bottom-panel-collapse-button') as HTMLButtonElement;
    const bottomPanelContent = document.getElementById('bottom-panel-content') as HTMLElement;

    expect(bottomButton.getAttribute('aria-expanded')).toBe('false');
    expect(mainLayout.style.getPropertyValue('--bottom-panel-height')).toBe('0px');
    expect(bottomPanelContent.classList.contains('is-collapsed')).toBe(true);

    layoutMode.setMode('mobile');
    triggerResizeObserversForElement(mainLayout);

    expect(bottomButton.getAttribute('aria-expanded')).toBe('true');
    expect(mainLayout.style.getPropertyValue('--bottom-panel-height')).toBe('210px');
    expect(bottomPanelContent.classList.contains('is-collapsed')).toBe(false);

    layoutMode.setMode('desktop');
    triggerResizeObserversForElement(mainLayout);

    expect(bottomButton.getAttribute('aria-expanded')).toBe('false');
    expect(mainLayout.style.getPropertyValue('--bottom-panel-height')).toBe('0px');
    expect(bottomPanelContent.classList.contains('is-collapsed')).toBe(true);
  });

  it('reserves collapsed bottom strip content only while channel labels are available', () => {
    installUiFixture();
    mockDesktopLayoutGeometry({ bottomHeight: 210 });

    const ui = new ViewerUi(createUiCallbacks());
    const bottomButton = document.getElementById('bottom-panel-collapse-button') as HTMLButtonElement;
    const mainLayout = document.getElementById('main-layout') as HTMLElement;
    const channelNames = ['beauty.R', 'beauty.G', 'beauty.B'];

    bottomButton.click();

    expect(bottomButton.getAttribute('aria-expanded')).toBe('false');
    expect(mainLayout.style.getPropertyValue('--bottom-panel-height')).toBe('0px');

    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelRgb',
      r: 'beauty.R',
      g: 'beauty.G',
      b: 'beauty.B',
      alpha: null
    }, buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: null
    })));

    expect(mainLayout.style.getPropertyValue('--bottom-panel-height')).toBe('34px');

    ui.setRgbGroupOptions([], null, []);

    expect(mainLayout.style.getPropertyValue('--bottom-panel-height')).toBe('0px');
  });

  it('ignores vertical resizer keyboard input while the bottom panel is collapsed', () => {
    installUiFixture();
    mockDesktopLayoutGeometry({ bottomHeight: 210 });

    new ViewerUi(createUiCallbacks());

    const bottomButton = document.getElementById('bottom-panel-collapse-button') as HTMLButtonElement;
    const bottomResizer = document.getElementById('bottom-panel-resizer') as HTMLElement;
    const mainLayout = document.getElementById('main-layout') as HTMLElement;

    bottomButton.click();
    bottomResizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));

    expect(bottomResizer.getAttribute('aria-disabled')).toBe('true');
    expect(bottomResizer.tabIndex).toBe(-1);
    expect(mainLayout.style.getPropertyValue('--bottom-panel-height')).toBe('0px');
    expect(JSON.parse(window.localStorage.getItem('plenoview:panel-splits:v1') ?? '{}')).toMatchObject({
      bottomPanelHeight: 210,
      bottomPanelCollapsed: true
    });

    bottomButton.click();
    bottomResizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));

    expect(bottomResizer.getAttribute('aria-disabled')).toBe('false');
    expect(bottomResizer.tabIndex).toBe(0);
    expect(mainLayout.style.getPropertyValue('--bottom-panel-height')).toBe('226px');

    bottomResizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));

    expect(mainLayout.style.getPropertyValue('--bottom-panel-height')).toBe('72px');
    expect(bottomResizer.getAttribute('aria-valuemin')).toBe('72');
    expect(bottomResizer.getAttribute('aria-valuenow')).toBe('72');
  });

  it('resets stored panel layout defaults and dispatches reset-settings callbacks', () => {
    installUiFixture();
    mockDesktopLayoutGeometry({ imageWidth: 280, rightWidth: 340, bottomHeight: 210 });
    window.localStorage.setItem(
      'plenoview:panel-splits:v1',
      JSON.stringify({
        imagePanelWidth: 280,
        rightPanelWidth: 340,
        bottomPanelHeight: 210,
        imagePanelCollapsed: true,
        rightPanelCollapsed: true,
        bottomPanelCollapsed: true
      })
    );
    window.localStorage.setItem(THEME_STORAGE_KEY, SPECTRUM_LATTICE_THEME_ID);
    window.localStorage.setItem(VIEWER_BACKGROUND_STORAGE_KEY, 'black');
    window.localStorage.setItem(SPECTRUM_LATTICE_MOTION_STORAGE_KEY, 'system');
    window.localStorage.setItem(IMAGE_LOAD_WORKERS_STORAGE_KEY, '1');
    window.localStorage.setItem(SPECTRAL_RGB_GROUPING_STORAGE_KEY, 'false');

    const onResetSettings = vi.fn();
    const onMaskInvalidStokesVectorsChange = vi.fn();
    const onChannelRecognitionSettingsChange = vi.fn();
    const onInvalidValueWarningChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({
      onResetSettings,
      onMaskInvalidStokesVectorsChange,
      onChannelRecognitionSettingsChange,
      onInvalidValueWarningChange
    }));
    ui.setStokesDefaultSettingsOptions([
      { id: '0', label: 'Viridis' },
      { id: '1', label: 'HSV' },
      { id: '2', label: 'Black-Red' },
      { id: '3', label: 'RdBu' },
      { id: '4', label: 'Yellow-Black-Blue' },
      { id: '5', label: 'Yellow-Cyan-Yellow' }
    ], {
      ...createDefaultStokesColormapDefaultSettings(),
      aolp: {
        ...createDefaultStokesColormapDefaultSettings().aolp,
        colormapLabel: 'Viridis'
      }
    });

    const resetSettingsButton = document.getElementById('reset-settings-button') as HTMLButtonElement;
    const themeSelect = document.getElementById('theme-select') as HTMLSelectElement;
    const viewerBackgroundSelect = document.getElementById('viewer-background-select') as HTMLSelectElement;
    const autoExposurePercentileInput = document.getElementById(
      'auto-exposure-percentile-input'
    ) as HTMLInputElement;
    const imageLoadWorkersInput = document.getElementById('image-load-workers-input') as HTMLInputElement;
    const stokesAolpSelect = document.getElementById('stokes-default-aolp-colormap-select') as HTMLSelectElement;
    const stokesMaskCheckbox = document.getElementById('stokes-invalid-vector-mask-checkbox') as HTMLInputElement;
    const spectralGroupingCheckbox = getRecognitionCheckbox('spectral.series');
    const invalidValueWarningButton = document.getElementById(
      'app-invalid-value-warning-button'
    ) as HTMLButtonElement;
    const imageButton = document.getElementById('image-panel-collapse-button') as HTMLButtonElement;
    const rightButton = document.getElementById('right-panel-collapse-button') as HTMLButtonElement;
    const bottomButton = document.getElementById('bottom-panel-collapse-button') as HTMLButtonElement;
    const mainLayout = document.getElementById('main-layout') as HTMLElement;

    expect(imageButton.getAttribute('aria-expanded')).toBe('false');
    expect(rightButton.getAttribute('aria-expanded')).toBe('false');
    expect(bottomButton.getAttribute('aria-expanded')).toBe('false');
    expect(mainLayout.style.getPropertyValue('--image-panel-width')).toBe('0px');
    expect(mainLayout.style.getPropertyValue('--right-panel-width')).toBe('0px');
    expect(mainLayout.style.getPropertyValue('--bottom-panel-height')).toBe('0px');
    expect(themeSelect.value).toBe(SPECTRUM_LATTICE_THEME_ID);
    expect(viewerBackgroundSelect.value).toBe('black');
    expect(document.getElementById('spectrum-lattice-motion-select')).toBeNull();
    expect(window.localStorage.getItem(SPECTRUM_LATTICE_MOTION_STORAGE_KEY)).toBeNull();
    expect(imageLoadWorkersInput.value).toBe('1');
    expect(stokesAolpSelect.value).toBe('0');
    stokesMaskCheckbox.checked = true;
    spectralGroupingCheckbox.checked = false;
    invalidValueWarningButton.click();
    expect(invalidValueWarningButton.getAttribute('aria-pressed')).toBe('true');
    onInvalidValueWarningChange.mockClear();
    autoExposurePercentileInput.value = '97.5';
    autoExposurePercentileInput.dispatchEvent(new Event('change', { bubbles: true }));
    expect(window.localStorage.getItem(AUTO_EXPOSURE_PERCENTILE_STORAGE_KEY)).toBe('97.5');

    resetSettingsButton.click();

    expect(onResetSettings).toHaveBeenCalledTimes(1);
    expect(onMaskInvalidStokesVectorsChange).toHaveBeenCalledWith(false);
    expect(onChannelRecognitionSettingsChange).toHaveBeenCalledWith(createDefaultChannelRecognitionSettings());
    expect(onInvalidValueWarningChange).toHaveBeenCalledWith(false);
    expect(themeSelect.value).toBe('default');
    expect(viewerBackgroundSelect.value).toBe('checker');
    expect(autoExposurePercentileInput.value).toBe('99.5');
    expect(imageLoadWorkersInput.value).toBe(String(getDefaultImageLoadWorkers()));
    expect(stokesAolpSelect.value).toBe('1');
    expect(stokesMaskCheckbox.checked).toBe(false);
    expect(spectralGroupingCheckbox.checked).toBe(true);
    expect(invalidValueWarningButton.getAttribute('aria-pressed')).toBe('false');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(VIEWER_BACKGROUND_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(SPECTRUM_LATTICE_MOTION_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(AUTO_EXPOSURE_PERCENTILE_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(CHANNEL_RECOGNITION_SETTINGS_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(IMAGE_LOAD_WORKERS_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(SPECTRAL_RGB_GROUPING_STORAGE_KEY)).toBeNull();
    expect(imageButton.getAttribute('aria-expanded')).toBe('true');
    expect(rightButton.getAttribute('aria-expanded')).toBe('true');
    expect(bottomButton.getAttribute('aria-expanded')).toBe('true');
    expect(mainLayout.style.getPropertyValue('--image-panel-width')).toBe('220px');
    expect(mainLayout.style.getPropertyValue('--right-panel-width')).toBe('280px');
    expect(mainLayout.style.getPropertyValue('--bottom-panel-height')).toBe('120px');
    expect(JSON.parse(window.localStorage.getItem('plenoview:panel-splits:v1') ?? '{}')).toEqual({
      imagePanelWidth: 220,
      rightPanelWidth: 280,
      bottomPanelHeight: 120,
      imagePanelCollapsed: false,
      rightPanelCollapsed: false,
      bottomPanelCollapsed: false
    });
  });
});

describe('view menu', () => {
  it('renders file menu items with separators between open, export, and reload groups', () => {
    installUiFixture();

    const fileMenu = document.getElementById('file-menu') as HTMLElement;
    const labels = Array.from(fileMenu.querySelectorAll('.app-menu-item')).map((item) => item.textContent?.trim());
    expect(labels).toEqual([
      'Open...',
      'Open Folder...',
      'Export...',
      'Export Screenshot...',
      'Export Batch...',
      'Export Colormap...',
      'Reload All',
      'Close All'
    ]);

    const children = Array.from(fileMenu.children).map((element) =>
      element.classList.contains('app-menu-separator') ? 'separator' : element.textContent?.trim()
    );
    expect(children).toEqual([
      'Open...',
      'Open Folder...',
      'separator',
      'Export...',
      'Export Screenshot...',
      'Export Batch...',
      'Export Colormap...',
      'separator',
      'Reload All',
      'Close All'
    ]);

    const separators = Array.from(fileMenu.querySelectorAll('.app-menu-separator'));
    expect(separators).toHaveLength(2);
    expect(separators.map((separator) => separator.getAttribute('role'))).toEqual(['separator', 'separator']);
    expect(separators.map((separator) => separator.getAttribute('aria-orientation'))).toEqual(['horizontal', 'horizontal']);
    expect(fileMenu.querySelectorAll('.app-menu-separator[role="menuitem"]')).toHaveLength(0);
  });

  it('renders the visible top menu tabs in file-view-window-gallery order without Settings in the menu nav', () => {
    installUiFixture();

    const menuNav = document.querySelector('.app-menu-nav') as HTMLElement;
    const windowButton = document.getElementById('window-menu-button') as HTMLButtonElement;
    const labels = Array.from(menuNav.querySelectorAll('.app-menu-tab:not(.hidden)')).map((item) => item.textContent?.trim());
    const navButtonLabels = Array.from(menuNav.querySelectorAll('button:not(.hidden)')).map((item) => item.textContent?.trim());

    expect(labels).toEqual(['File', 'View', 'Window', 'Gallery']);
    expect(windowButton).not.toBeNull();
    expect(windowButton.classList.contains('hidden')).toBe(false);
    expect(navButtonLabels).toContain('Window');
    expect(navButtonLabels).not.toContain('Settings');
  });

  const KAIST_GALLERY_FILES: readonly [string, string][] = Array.from({ length: 30 }, (_, index): [string, string] => {
    const sceneNumber = String(index + 1).padStart(2, '0');
    return [`kaist-scene${sceneNumber}-reflectance`, `scene${sceneNumber}_reflectance.exr`];
  });
  const KAIST_GALLERY_IDS = KAIST_GALLERY_FILES.map(([galleryId]) => galleryId);
  const KAIST_GALLERY_LABELS = KAIST_GALLERY_FILES.map(([, label]) => label);
  const POLY_HAVEN_GALLERY_FILES: readonly [string, string][] = [
    ['polyhaven-artist-workshop-1k', 'artist_workshop_1k.exr'],
    ['brown-photostudio-02-1k', 'brown_photostudio_02_1k.exr'],
    ['polyhaven-symmetrical-garden-02-1k', 'symmetrical_garden_02_1k.exr']
  ];
  const POLY_HAVEN_GALLERY_IDS = POLY_HAVEN_GALLERY_FILES.map(([galleryId]) => galleryId);
  const POLY_HAVEN_GALLERY_LABELS = POLY_HAVEN_GALLERY_FILES.map(([, label]) => label);
  const MIDDLEBURY_CHESS1_RGB_P_GALLERY_ID = 'middlebury-chess1-rgb-p';
  const MIDDLEBURY_CHESS1_RGB_P_GALLERY_LABEL = 'middlebury_chess1_rgb_p.exr';

  it('dispatches gallery selections for every gallery menu item', () => {
    installUiFixture();

    const onGalleryImageSelected = vi.fn();
    new ViewerUi(createUiCallbacks({ onGalleryImageSelected }));

    const galleryMenu = document.getElementById('gallery-menu') as HTMLElement;
    const galleryTopLevelLabels = Array.from(galleryMenu.children).map((item) => {
      if (item.classList.contains('app-menu-submenu')) {
        return item.querySelector('.app-menu-submenu-trigger')?.textContent?.trim();
      }
      return item.textContent?.trim();
    });
    const galleryItems = Array.from(document.querySelectorAll<HTMLButtonElement>('#gallery-menu [data-gallery-id]'));
    for (const galleryItem of galleryItems) {
      galleryItem.click();
    }

    expect(galleryTopLevelLabels).toEqual([
      'cbox_rgb.exr',
      'Beachball',
      'Middlebury Stereo',
      'Poly Haven',
      'KAIST Hyperspectral',
      'Polanalyser'
    ]);
    expect(galleryItems.map((item) => item.textContent?.trim())).toEqual([
      'cbox_rgb.exr',
      'multipart.0001.exr',
      MIDDLEBURY_CHESS1_RGB_P_GALLERY_LABEL,
      ...POLY_HAVEN_GALLERY_LABELS,
      ...KAIST_GALLERY_LABELS,
      'avocado.exr',
      'bean.exr',
      'camera.exr',
      'carps.exr',
      'dragon.exr',
      'fruits.exr',
      'lp000.exr',
      'lp045.exr',
      'lp090.exr',
      'lp135.exr',
      'orange.exr',
      'owl_spheres.exr',
      'plastic.exr',
      'spheres1.exr',
      'spheres2.exr',
      'spoons.exr'
    ]);
    expect(onGalleryImageSelected.mock.calls.map(([galleryId]) => galleryId)).toEqual([
      'cbox-rgb',
      'beachball-multipart-0001',
      MIDDLEBURY_CHESS1_RGB_P_GALLERY_ID,
      ...POLY_HAVEN_GALLERY_IDS,
      ...KAIST_GALLERY_IDS,
      'polanalyser-avocado',
      'polanalyser-bean',
      'polanalyser-camera',
      'polanalyser-carps',
      'polanalyser-dragon',
      'polanalyser-fruits',
      'polanalyser-lp000',
      'polanalyser-lp045',
      'polanalyser-lp090',
      'polanalyser-lp135',
      'polanalyser-orange',
      'polanalyser-owl-spheres',
      'polanalyser-plastic',
      'polanalyser-spheres1',
      'polanalyser-spheres2',
      'polanalyser-spoons'
    ]);
  });

  it('renders top bar icon actions in the expected order', () => {
    installUiFixture();

    new ViewerUi(createUiCallbacks());

    const actions = document.querySelector('.app-menu-actions') as HTMLElement;
    const autoFitButton = document.getElementById('app-auto-fit-image-button') as HTMLButtonElement;
    const autoExposureButton = document.getElementById('app-auto-exposure-button') as HTMLButtonElement;
    const invalidValueWarningButton = document.getElementById(
      'app-invalid-value-warning-button'
    ) as HTMLButtonElement;
    const actionsSeparator = document.querySelector('.app-menu-actions-separator') as HTMLDivElement;
    const screenshotButton = document.getElementById('app-screenshot-button') as HTMLButtonElement;
    const metadataButton = document.getElementById('app-metadata-button') as HTMLButtonElement;
    const fullscreenButton = document.getElementById('app-fullscreen-button') as HTMLButtonElement;
    const settingsButton = document.getElementById('settings-dialog-button') as HTMLButtonElement;
    const windowControls = document.querySelector('.desktop-window-controls') as HTMLElement;

    expect(screenshotButton.closest('#app-menu-bar')).not.toBeNull();
    expect(metadataButton.closest('#app-menu-bar')).not.toBeNull();
    expect(settingsButton.closest('#app-menu-bar')).not.toBeNull();
    expect(actions).not.toBeNull();
    expect(windowControls.closest('#app-menu-bar')).not.toBeNull();
    expect(Array.from(windowControls.children).map((child) => child.id)).toEqual([
      'desktop-window-minimize-button',
      'desktop-window-maximize-button',
      'desktop-window-close-button'
    ]);
    expect(Array.from(actions.children).map((child) => child.id || child.className)).toEqual([
      'app-auto-fit-image-button',
      'app-auto-exposure-button',
      'app-invalid-value-warning-button',
      'app-menu-actions-separator',
      'app-screenshot-button',
      'app-metadata-button',
      'app-fullscreen-button',
      'settings-dialog-button'
    ]);
    expect(autoExposureButton.previousElementSibling).toBe(autoFitButton);
    expect(invalidValueWarningButton.previousElementSibling).toBe(autoExposureButton);
    expect(actionsSeparator.previousElementSibling).toBe(invalidValueWarningButton);
    expect(actionsSeparator.nextElementSibling).toBe(screenshotButton);
    expect(actionsSeparator.getAttribute('role')).toBe('separator');
    expect(actionsSeparator.getAttribute('aria-orientation')).toBe('vertical');
    expect(screenshotButton.previousElementSibling).toBe(actionsSeparator);
    expect(metadataButton.previousElementSibling).toBe(screenshotButton);
    expect(fullscreenButton.previousElementSibling).toBe(metadataButton);
    expect(settingsButton.previousElementSibling).toBe(fullscreenButton);
    expect(autoFitButton.getAttribute('aria-label')).toBe('Auto fit selected images');
    expect(autoFitButton.dataset.tooltip).toBe('Auto fit selected images');
    expect(autoFitButton.title).toBe('Auto fit selected images');
    expect(autoExposureButton.getAttribute('aria-label')).toBe('Auto exposure');
    expect(autoExposureButton.getAttribute('aria-pressed')).toBe('false');
    expect(autoExposureButton.dataset.tooltip).toBe('Auto exposure');
    expect(autoExposureButton.title).toBe('Auto exposure');
    expect(invalidValueWarningButton.getAttribute('aria-label')).toBe('Warn invalid values');
    expect(invalidValueWarningButton.getAttribute('aria-pressed')).toBe('false');
    expect(invalidValueWarningButton.dataset.tooltip).toBe('Warn invalid values');
    expect(invalidValueWarningButton.title).toBe('Warn invalid values');
    expect(invalidValueWarningButton.querySelectorAll('.app-menu-icon')).toHaveLength(1);
    expect(screenshotButton.getAttribute('aria-label')).toBe('Export Screenshot...');
    expect(screenshotButton.dataset.tooltip).toBe('Export screenshot');
    expect(screenshotButton.title).toBe('Export Screenshot...');
    expect(screenshotButton.querySelectorAll('.app-menu-icon')).toHaveLength(1);
    expect(metadataButton.getAttribute('aria-label')).toBe('Metadata');
    expect(metadataButton.getAttribute('aria-haspopup')).toBe('dialog');
    expect(metadataButton.getAttribute('aria-expanded')).toBe('false');
    expect(metadataButton.getAttribute('aria-controls')).toBe('metadata-dialog');
    expect(metadataButton.dataset.tooltip).toBe('Metadata');
    expect(metadataButton.title).toBe('Metadata');
    expect(metadataButton.disabled).toBe(true);
    expect(metadataButton.querySelectorAll('.app-menu-icon')).toHaveLength(1);
    expect(settingsButton.getAttribute('aria-label')).toBe('Settings');
    expect(settingsButton.getAttribute('aria-haspopup')).toBe('dialog');
    expect(settingsButton.getAttribute('aria-expanded')).toBe('false');
    expect(settingsButton.getAttribute('aria-controls')).toBe('settings-dialog');
    expect(settingsButton.dataset.tooltip).toBe('Settings');
    expect(settingsButton.title).toBe('Settings');
  });

  it('defines macOS desktop titlebar overlay styling that keeps quick actions and removes the bar from layout', () => {
    installUiFixture();

    const appShell = document.getElementById('app') as HTMLElement;
    const title = document.querySelector('.app-menu-title') as HTMLElement;
    const nav = document.querySelector('.app-menu-nav') as HTMLElement;
    const actions = document.querySelector('.app-menu-actions') as HTMLElement;
    const css = readStyleSheet();

    appShell.classList.add('is-desktop-native-menu', 'is-desktop-titlebar-overlay');

    expect(title.closest('#app-menu-bar')).not.toBeNull();
    expect(nav.closest('#app-menu-bar')).not.toBeNull();
    expect(actions.closest('#app-menu-bar')).not.toBeNull();
    expect(css).toContain('.app-shell.is-desktop-native-menu .app-menu-title');
    expect(css).toContain('.app-shell.is-desktop-native-menu .app-menu-nav');
    expect(css).toContain('.app-shell.is-desktop-titlebar-overlay');
    expect(css).toContain('.app-shell.is-desktop-titlebar-overlay .app-menu-bar');
    expect(css).toContain('position: fixed');
    expect(css).toContain('padding-top: var(--desktop-titlebar-height)');
  });

  it('defines Windows custom chrome styling that hides the title and keeps quick actions and window controls', () => {
    installUiFixture();

    const appShell = document.getElementById('app') as HTMLElement;
    const title = document.querySelector('.app-menu-title') as HTMLElement;
    const nav = document.querySelector('.app-menu-nav') as HTMLElement;
    const actions = document.querySelector('.app-menu-actions') as HTMLElement;
    const windowControls = document.querySelector('.desktop-window-controls') as HTMLElement;
    const css = readStyleSheet();

    appShell.classList.add('is-desktop-custom-chrome');

    expect(title.closest('#app-menu-bar')).not.toBeNull();
    expect(nav.closest('#app-menu-bar')).not.toBeNull();
    expect(actions.closest('#app-menu-bar')).not.toBeNull();
    expect(windowControls.closest('#app-menu-bar')).not.toBeNull();
    expect(css).toContain('.app-shell.is-desktop-custom-chrome .app-menu-nav');
    expect(css).toContain('.app-shell.is-desktop-custom-chrome .app-menu-title');
    expect(css).toContain(`.app-shell.is-desktop-custom-chrome .app-menu-title {
  display: none;
}`);
    expect(css).toContain('.app-shell.is-desktop-custom-chrome .desktop-window-controls');
    expect(css).toContain('display: flex');
  });

  it('shows short help for top bar icon buttons on hover and focus', () => {
    vi.useFakeTimers();
    installUiFixture();
    installFullscreenApiMock();

    const ui = new ViewerUi(createUiCallbacks());

    const invalidValueWarningButton = document.getElementById(
      'app-invalid-value-warning-button'
    ) as HTMLButtonElement;
    const screenshotButton = document.getElementById('app-screenshot-button') as HTMLButtonElement;
    const metadataButton = document.getElementById('app-metadata-button') as HTMLButtonElement;
    const fullscreenButton = document.getElementById('app-fullscreen-button') as HTMLButtonElement;
    const tooltip = document.getElementById('app-icon-tooltip') as HTMLElement;

    screenshotButton.disabled = false;
    screenshotButton.dispatchEvent(new Event('pointerenter'));
    expect(tooltip.hidden).toBe(true);

    vi.advanceTimersByTime(350);
    expect(tooltip.hidden).toBe(false);
    expect(tooltip.textContent).toBe('Export screenshot');
    expect(screenshotButton.getAttribute('aria-describedby')).toBe('app-icon-tooltip');

    screenshotButton.dispatchEvent(new Event('pointerleave'));
    expect(tooltip.hidden).toBe(true);
    expect(screenshotButton.hasAttribute('aria-describedby')).toBe(false);

    invalidValueWarningButton.focus();
    expect(tooltip.hidden).toBe(false);
    expect(tooltip.textContent).toBe('Warn invalid values');

    ui.setMetadata([{ key: 'compression', label: 'Compression', value: 'PIZ' }]);
    metadataButton.focus();
    expect(tooltip.hidden).toBe(false);
    expect(tooltip.textContent).toBe('Metadata');

    metadataButton.blur();
    fullscreenButton.focus();
    expect(tooltip.hidden).toBe(false);
    expect(tooltip.textContent).toBe('Enter fullscreen');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(tooltip.hidden).toBe(true);
  });

  it('renders the app fullscreen button in the top bar', () => {
    installUiFixture();
    installFullscreenApiMock();

    new ViewerUi(createUiCallbacks());

    const button = document.getElementById('app-fullscreen-button') as HTMLButtonElement;

    expect(button.closest('#app-menu-bar')).not.toBeNull();
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-label')).toBe('Enter app fullscreen');
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(button.dataset.tooltip).toBe('Enter fullscreen');
    expect(button.title).toBe('Enter app fullscreen');
    expect(button.querySelectorAll('.app-fullscreen-icon')).toHaveLength(1);
    expect(button.querySelector('.app-fullscreen-icon--enter')).not.toBeNull();
  });

  it('exposes short help when app fullscreen is unavailable', () => {
    installUiFixture();

    new ViewerUi(createUiCallbacks());

    const button = document.getElementById('app-fullscreen-button') as HTMLButtonElement;

    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-label')).toBe('App fullscreen unavailable');
    expect(button.dataset.tooltip).toBe('Fullscreen unavailable');
    expect(button.title).toBe('App fullscreen unavailable');
  });

  it('toggles app fullscreen without requiring an open image', async () => {
    installUiFixture();

    const { requestFullscreen, getFullscreenElement } = installFullscreenApiMock();
    new ViewerUi(createUiCallbacks());

    const button = document.getElementById('app-fullscreen-button') as HTMLButtonElement;
    const appShell = document.getElementById('app') as HTMLElement;

    button.click();
    await flushMicrotasks();

    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    expect(getFullscreenElement()).toBe(appShell);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.getAttribute('aria-label')).toBe('Exit app fullscreen');
    expect(button.dataset.tooltip).toBe('Exit fullscreen');
    expect(button.title).toBe('Exit app fullscreen');
    expect(button.querySelectorAll('.app-fullscreen-icon')).toHaveLength(1);
    expect(button.querySelector('.app-fullscreen-icon--enter')).not.toBeNull();
  });

  it('exits app fullscreen through the app fullscreen button', async () => {
    installUiFixture();

    const { exitFullscreen, getFullscreenElement } = installFullscreenApiMock();
    new ViewerUi(createUiCallbacks());

    const button = document.getElementById('app-fullscreen-button') as HTMLButtonElement;

    button.click();
    await flushMicrotasks();
    button.click();
    await flushMicrotasks();

    expect(exitFullscreen).toHaveBeenCalledTimes(1);
    expect(getFullscreenElement()).toBeNull();
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(button.getAttribute('aria-label')).toBe('Enter app fullscreen');
  });

  it('syncs app fullscreen button state when fullscreen exits outside the button handler', async () => {
    installUiFixture();

    const { setFullscreenElement } = installFullscreenApiMock();
    new ViewerUi(createUiCallbacks());

    const button = document.getElementById('app-fullscreen-button') as HTMLButtonElement;
    const appShell = document.getElementById('app') as HTMLElement;

    button.click();
    await flushMicrotasks();

    setFullscreenElement(appShell);
    setFullscreenElement(null);

    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(button.getAttribute('aria-label')).toBe('Enter app fullscreen');
  });

  it('does not mark full screen preview active when app fullscreen is entered', async () => {
    installUiFixture();

    installFullscreenApiMock();
    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');

    const button = document.getElementById('app-fullscreen-button') as HTMLButtonElement;
    const normalItem = document.getElementById('window-normal-menu-item') as HTMLButtonElement;
    const previewItem = document.getElementById('window-full-screen-preview-menu-item') as HTMLButtonElement;

    button.click();
    await flushMicrotasks();

    expect(previewItem.disabled).toBe(false);
    expect(normalItem.getAttribute('aria-checked')).toBe('true');
    expect(previewItem.getAttribute('aria-checked')).toBe('false');
  });

  it('switches from full screen preview to app fullscreen as separate fullscreen modes', async () => {
    installUiFixture();

    const { getFullscreenElement } = installFullscreenApiMock();
    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');

    const button = document.getElementById('app-fullscreen-button') as HTMLButtonElement;
    const appShell = document.getElementById('app') as HTMLElement;
    const normalItem = document.getElementById('window-normal-menu-item') as HTMLButtonElement;
    const previewItem = document.getElementById('window-full-screen-preview-menu-item') as HTMLButtonElement;

    previewItem.click();
    await flushMicrotasks();
    button.click();
    await flushMicrotasks();

    expect(getFullscreenElement()).toBe(appShell);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(normalItem.getAttribute('aria-checked')).toBe('true');
    expect(previewItem.getAttribute('aria-checked')).toBe('false');
  });

  it('exposes pane actions and keeps divider controls focused while resizing', () => {
    installUiFixture();
    const onViewerPaneAction = vi.fn();
    const onViewerPaneActivated = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerPaneAction, onViewerPaneActivated }));
    const toolbar = document.getElementById('viewer-pane-toolbar')!;
    const layout = splitActiveViewerPane(createSinglePaneLayout('photo'), 'vertical');
    expect(toolbar.classList.contains('hidden')).toBe(true);
    ui.setViewerPaneLayout(layout);
    ui.setViewerViewportRect({ left: 0, top: 0, width: 600, height: 400 });
    ui.setViewerPaneLabels({ A: { file: 'sample.exr', channel: 'RGB' } });
    expect(toolbar.classList.contains('hidden')).toBe(false);
    const button = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!;
    const activate = button('[data-pane-id=A] [data-action=activate]');
    expect(activate.getAttribute('aria-label')).toContain('sample.exr · RGB');
    activate.click();
    expect(onViewerPaneActivated).toHaveBeenCalledWith([0]);
    activate.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(onViewerPaneAction).toHaveBeenLastCalledWith({ kind: 'maximize', id: 'A' });
    activate.dispatchEvent(createPointerTestEvent('pointerdown', { clientX: 20, clientY: 15 }));
    activate.dispatchEvent(createPointerTestEvent('pointermove', { clientX: 450, clientY: 15 }));
    expect(document.querySelector('[data-pane-id=B]')!.classList.contains('is-swap-target')).toBe(true);
    activate.dispatchEvent(createPointerTestEvent('pointerup', { clientX: 450, clientY: 15 }));
    expect(onViewerPaneAction).toHaveBeenLastCalledWith({ kind: 'swap', firstId: 'A', secondId: 'B' });
    button('[data-pane-id=B] [data-action=close]').click();
    expect(onViewerPaneAction).toHaveBeenLastCalledWith({ kind: 'close', id: 'B' });
    button('[data-action=layouts]').click();
    button('[data-preset=stacked]').click();
    expect(onViewerPaneAction).toHaveBeenLastCalledWith({ kind: 'preset', preset: 'stacked' });
    button('[data-action=sync-settings]').click();
    button('[data-sync=cursor]').click();
    expect(onViewerPaneAction).toHaveBeenLastCalledWith({ kind: 'sync', patch: { cursor: false } });
    const separator = document.querySelector<HTMLElement>('.viewer-pane-divider')!;
    separator.focus();
    separator.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
    expect(onViewerPaneAction).toHaveBeenLastCalledWith({ kind: 'resize', path: [], ratio: 0.48 });
    separator.dispatchEvent(createPointerTestEvent('pointerdown', { clientX: 300 }));
    separator.dispatchEvent(createPointerTestEvent('pointermove', { clientX: 360 }));
    separator.dispatchEvent(createPointerTestEvent('pointerup', { clientX: 360 }));
    expect(onViewerPaneAction).toHaveBeenLastCalledWith({ kind: 'resize', path: [], ratio: 0.6 });
    ui.setViewerViewportRect({ left: 0, top: 0, width: 640, height: 400 });
    expect(document.activeElement).toBe(separator);
    ui.setViewerPaneLayout(createSinglePaneLayout());
    expect(toolbar.classList.contains('hidden')).toBe(true);
    expect(document.querySelector('.viewer-pane-frame')).toBeNull();
  });

  it('distinguishes a header click from a quick drop using the release position', () => {
    installUiFixture();
    const onViewerPaneAction = vi.fn();
    const onViewerPaneActivated = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerPaneAction, onViewerPaneActivated }));
    ui.setViewerPaneLayout(splitActiveViewerPane(createSinglePaneLayout('photo'), 'vertical'));
    ui.setViewerViewportRect({ left: 0, top: 0, width: 600, height: 400 });
    const header = document.querySelector<HTMLButtonElement>('[data-pane-id=A] [data-action=activate]')!;
    const release = (x: number, type = 'pointerup') => {
      header.dispatchEvent(createPointerTestEvent('pointerdown', { clientX: 20, clientY: 15 }));
      header.dispatchEvent(createPointerTestEvent('pointermove', { clientX: 22, clientY: 15 }));
      header.dispatchEvent(createPointerTestEvent(type, { clientX: x, clientY: 15 }));
      header.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    };
    release(450);
    expect(onViewerPaneAction).toHaveBeenCalledWith({ kind: 'swap', firstId: 'A', secondId: 'B' });
    release(450, 'pointercancel');
    release(650);
    release(150);
    expect(onViewerPaneActivated).not.toHaveBeenCalled();
    release(24);
    expect(onViewerPaneActivated).toHaveBeenCalledTimes(1);
    expect(onViewerPaneActivated).toHaveBeenCalledWith([0]);
    expect(onViewerPaneAction).toHaveBeenCalledTimes(1);
  });

  it('cancels an in-progress header swap and clears both drop indicators on Escape', () => {
    installUiFixture();
    const onViewerPaneAction = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerPaneAction }));
    ui.setViewerPaneLayout(splitActiveViewerPane(createSinglePaneLayout('photo'), 'vertical'));
    ui.setViewerViewportRect({ left: 0, top: 0, width: 600, height: 400 });
    const header = document.querySelector<HTMLButtonElement>('[data-pane-id=A] [data-action=activate]')!;
    expect(header.title).toContain('Drag');
    expect(header.getAttribute('aria-keyshortcuts')).toBe('Shift+F10');
    header.dispatchEvent(createPointerTestEvent('pointerdown', { clientX: 20, clientY: 15 }));
    header.dispatchEvent(createPointerTestEvent('pointermove', { clientX: 450, clientY: 15 }));
    expect(document.querySelector('.pane-drag-preview')?.textContent).toContain('⇄ B');
    expect(document.querySelector('[data-pane-id=A].is-swap-source')).not.toBeNull();
    expect(document.querySelector('[data-pane-id=B].is-swap-target')).not.toBeNull();
    header.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    header.dispatchEvent(createPointerTestEvent('pointerup', { clientX: 450, clientY: 15 }));
    expect(document.querySelector('.is-swap-source, .is-swap-target, .pane-drag-preview')).toBeNull();
    expect(onViewerPaneAction).not.toHaveBeenCalled();
  });

  it('offers visible swap partners in spatial order, navigates them and clears stale choices', () => {
    installUiFixture();
    const onViewerPaneAction = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerPaneAction }));
    ui.setOpenedImageOptions([{ id: 'photo', label: 'sample.exr' }], 'photo');
    const grid = applyViewerPaneAction(createSinglePaneLayout('photo'), { kind: 'preset', preset: '2x2' });
    const swapped = applyViewerPaneAction(grid, { kind: 'swap', firstId: 'B', secondId: 'D' });
    ui.setViewerPaneLayout(swapped);
    ui.setViewerPaneLabels({ D: { file: 'sample.exr', channel: 'G' } });
    const header = document.querySelector<HTMLButtonElement>('[data-pane-id=A] [data-action=activate]')!;
    const menu = document.getElementById('viewer-pane-swap-menu')!;
    const open = () => header.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    open();
    expect(Array.from(menu.querySelectorAll('button'), b => b.dataset.swapWith)).toEqual(['D', 'C', 'B']);
    expect(document.activeElement?.textContent).toContain('G');
    expect(document.getElementById('viewer-context-menu')!.classList.contains('hidden')).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(menu.lastElementChild);
    (menu.lastElementChild as HTMLButtonElement).click();
    expect(onViewerPaneAction).toHaveBeenCalledWith({ kind: 'swap', firstId: 'A', secondId: 'B' });
    expect(document.activeElement).toBe(header);
    open();
    ui.setViewerPaneLayout(applyViewerPaneAction(swapped, { kind: 'preset', preset: '2' }));
    expect(menu.childElementCount).toBe(0);
    open();
    expect(menu.childElementCount).toBe(1);
    const single = applyViewerPaneAction(swapped, { kind: 'preset', preset: 'single' });
    ui.setViewerPaneLayout(single);
    expect(header.hasAttribute('aria-haspopup')).toBe(false);
    open();
    expect(menu.classList.contains('hidden')).toBe(true);
  });

  it('shows pane commands in the Window menu alongside preview options', () => {
    installUiFixture();

    const visibleLabels = Array.from(document.querySelectorAll('#window-menu .app-menu-item:not(.hidden)')).map((item) => (
      item.textContent?.replace(/\s+/g, ' ').trim()
    ));
    expect(visibleLabels).toEqual([
      'Normal', 'Full Screen Preview', 'Single Pane', 'Split Vertically ⌘D', 'Split Horizontally ⌘⇧D'
    ]);
    expect(document.querySelectorAll('#window-menu .app-menu-separator:not(.hidden)')).toHaveLength(1);
  });

  it('routes Window pane menu commands through pane callbacks and enables screenshots while split', () => {
    installUiFixture();

    const onViewerPaneSplit = vi.fn();
    const onViewerPaneAction = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerPaneSplit, onViewerPaneAction }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    const singlePaneItem = document.getElementById('window-single-pane-menu-item') as HTMLButtonElement;
    const splitVerticalItem = document.getElementById('window-split-vertical-menu-item') as HTMLButtonElement;
    const splitHorizontalItem = document.getElementById('window-split-horizontal-menu-item') as HTMLButtonElement;
    const screenshotButton = document.getElementById('export-screenshot-button') as HTMLButtonElement;

    const compareButton = document.getElementById('viewer-compare-button') as HTMLButtonElement;
    expect(compareButton.classList.contains('hidden')).toBe(false);
    compareButton.click();
    expect(onViewerPaneAction).toHaveBeenCalledWith({ kind: 'preset', preset: '2' });
    expect(splitVerticalItem.disabled).toBe(false);
    expect(splitHorizontalItem.disabled).toBe(false);
    expect(singlePaneItem.disabled).toBe(true);
    expect(screenshotButton.disabled).toBe(false);

    splitVerticalItem.click();
    expect(onViewerPaneSplit).toHaveBeenCalledWith('vertical');

    ui.setViewerPaneLayout(splitActiveViewerPane(createSinglePaneLayout('session-1'), 'vertical'));

    expect(singlePaneItem.disabled).toBe(false);
    expect(compareButton.classList.contains('hidden')).toBe(true);
    expect(screenshotButton.disabled).toBe(false);
    splitHorizontalItem.click();
    expect(onViewerPaneSplit).toHaveBeenCalledWith('horizontal');

    singlePaneItem.click();
    expect(onViewerPaneAction).toHaveBeenLastCalledWith({ kind: 'preset', preset: 'single' });
  });

  it('exports the split comparison with optional labels and restores ordinary screenshot controls', async () => {
    installUiFixture();
    const onExportImage = vi.fn(async () => ({ status: 'saved' }));
    const onResolveExportImagePreview = vi.fn(async () => createPreviewPixels());
    const ui = new ViewerUi(createUiCallbacks({ onExportImage, onResolveExportImagePreview }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });
    const layout = createSinglePaneLayout('session-1');
    ui.setViewerPaneLayout(splitActiveViewerPane(layout, 'vertical'));
    const camera = document.getElementById('app-screenshot-button') as HTMLButtonElement;
    const labels = document.getElementById('export-pane-labels-checkbox') as HTMLInputElement;
    const overlay = document.getElementById('screenshot-selection-overlay')!;
    camera.click();
    await flushMicrotasks();

    expect(overlay.classList.contains('hidden')).toBe(true);
    expect(document.getElementById('export-dialog-title')?.textContent).toBe('Export Comparison');
    expect(labels.closest('label')?.classList.contains('hidden')).toBe(false);
    expect(labels.checked).toBe(true);
    expect(document.getElementById('export-reproduction-metadata-field')?.classList.contains('hidden')).toBe(true);
    expect(onResolveExportImagePreview).toHaveBeenCalledWith(
      { mode: 'comparison', includePaneLabels: true }, expect.any(AbortSignal)
    );
    labels.click();
    await flushMicrotasks();
    expect(onResolveExportImagePreview).toHaveBeenLastCalledWith(
      { mode: 'comparison', includePaneLabels: false }, expect.any(AbortSignal)
    );
    document.getElementById('export-dialog-submit-button')!.click();
    await flushMicrotasks();
    expect(onExportImage).toHaveBeenCalledWith({
      mode: 'comparison', filename: 'comparison.png', format: 'png', pngCompressionLevel: 9, includePaneLabels: false
    }, expect.any(Function));
    expect(document.activeElement).toBe(camera);
    ui.setViewerPaneLayout(layout);
    camera.click();
    expect(overlay.classList.contains('hidden')).toBe(false);
    document.getElementById('screenshot-selection-export-button')!.click();
    await flushMicrotasks();
    expect(labels.closest('label')?.classList.contains('hidden')).toBe(true);
    expect(document.getElementById('export-dialog-title')?.textContent).toBe('Export Screenshot');
    document.getElementById('export-dialog-cancel-button')!.click();
    ui.dispose();
  });

  it('routes Cmd+D and Cmd+Shift+D to split commands without treating Ctrl+D as a shortcut', () => {
    installUiFixture();

    const onViewerPaneSplit = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerPaneSplit }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');

    const vertical = dispatchViewerPaneKeyboardEvent(ui, { key: 'd', metaKey: true });
    const horizontal = dispatchViewerPaneKeyboardEvent(ui, { key: 'D', metaKey: true, shiftKey: true });
    const ctrl = dispatchViewerPaneKeyboardEvent(ui, { key: 'd', ctrlKey: true });

    expect(vertical.defaultPrevented).toBe(true);
    expect(horizontal.defaultPrevented).toBe(true);
    expect(ctrl.defaultPrevented).toBe(false);
    expect(onViewerPaneSplit).toHaveBeenNthCalledWith(1, 'vertical');
    expect(onViewerPaneSplit).toHaveBeenNthCalledWith(2, 'horizontal');
  });

  it('renders Reset Settings in the settings dialog', () => {
    installUiFixture();

    const settingsDialog = document.getElementById('settings-dialog') as HTMLElement;
    const resetSettingsButton = document.getElementById('reset-settings-button') as HTMLButtonElement;

    expect(settingsDialog.getAttribute('role')).toBe('dialog');
    expect(settingsDialog.getAttribute('aria-modal')).toBe('true');
    expect(settingsDialog.getAttribute('aria-labelledby')).toBe('settings-dialog-title');
    expect(resetSettingsButton).not.toBeNull();
    expect(resetSettingsButton.closest('#settings-dialog')).toBe(settingsDialog);
    expect(resetSettingsButton.textContent?.trim()).toBe('Reset Settings');
    expect(resetSettingsButton.getAttribute('role')).toBeNull();
    expect(resetSettingsButton.type).toBe('button');
  });

  it('renders the theme and Stokes defaults table before the exposure and cache settings', () => {
    installUiFixture();
    new ViewerUi(createUiCallbacks());

    const labels = Array.from(document.querySelectorAll('#settings-dialog .app-menu-setting-label'))
      .map((item) => item.textContent?.trim());
    const themeSelect = document.getElementById('theme-select') as HTMLSelectElement;
    const viewerBackgroundSelect = document.getElementById('viewer-background-select') as HTMLSelectElement;
    const autoExposurePercentileInput = document.getElementById(
      'auto-exposure-percentile-input'
    ) as HTMLInputElement;
    const imageLoadWorkersInput = document.getElementById('image-load-workers-input') as HTMLInputElement;

    expect(labels).toEqual([
      'Theme',
      'Background',
      'Channel Recognition',
      'Stokes Defaults',
      'Minimum EV',
      'Maximum EV',
      'Auto Exposure Percentile',
      'Image Load Workers',
      'Display Cache Budget'
    ]);
    expect(Array.from(document.querySelectorAll('#channel-recognition-settings-control input[data-channel-recognition-setting]'))
      .map((input) => (input as HTMLInputElement).dataset.channelRecognitionSetting)).toEqual(
      CHANNEL_RECOGNITION_SETTING_DESCRIPTORS
        .filter((descriptor) => descriptor.mutable)
        .map((descriptor) => descriptor.id)
    );
    expect(autoExposurePercentileInput.value).toBe('99.5');
    expect(autoExposurePercentileInput.min).toBe('1');
    expect(autoExposurePercentileInput.max).toBe('100');
    expect(autoExposurePercentileInput.step).toBe('0.1');
    expect(imageLoadWorkersInput.value).toBe(String(getDefaultImageLoadWorkers()));
    expect(imageLoadWorkersInput.min).toBe('1');
    expect(Number(imageLoadWorkersInput.max)).toBeGreaterThanOrEqual(1);
    expect(imageLoadWorkersInput.step).toBe('1');
    expect(Array.from(document.querySelectorAll('#stokes-default-settings-table tbody th')).map((cell) => cell.textContent?.trim())).toEqual([
      'AoLP',
      'Degree',
      'CoP',
      'ToP',
      'Normalized'
    ]);
    expect(Array.from(document.querySelectorAll('#stokes-default-settings-table thead th')).map((cell) => cell.textContent?.trim())).toEqual([
      'Parameter',
      'Colormap',
      'vmin',
      'vmax',
      'Zero Center',
      'Modulation'
    ]);
    expect(Array.from(themeSelect.options).map((option) => option.textContent)).toEqual([
      'Default',
      'Spectrum lattice'
    ]);
    expect(Array.from(themeSelect.options).map((option) => option.value)).toEqual([
      'default',
      SPECTRUM_LATTICE_THEME_ID
    ]);
    expect(Array.from(viewerBackgroundSelect.options).map((option) => option.textContent)).toEqual(
      VIEWER_BACKGROUNDS.map((background) => background.label)
    );
    expect(Array.from(viewerBackgroundSelect.options).map((option) => option.value)).toEqual(
      VIEWER_BACKGROUNDS.map((background) => background.id)
    );
    expect(document.getElementById('spectrum-lattice-motion-select')).toBeNull();
  });

  it('renders and dispatches Stokes default table settings from Settings', () => {
    installUiFixture();

    const onStokesDefaultSettingChange = vi.fn();
    const onStokesParameterVisibilityChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({
      onStokesDefaultSettingChange,
      onStokesParameterVisibilityChange
    }));
    const defaults = createDefaultStokesColormapDefaultSettings();
    const visibility = createDefaultStokesParameterVisibilitySettings();
    const aolpSelect = document.getElementById('stokes-default-aolp-colormap-select') as HTMLSelectElement;
    const degreeSelect = document.getElementById('stokes-default-degree-colormap-select') as HTMLSelectElement;
    const degreeEnabledCheckbox = document.getElementById('stokes-default-degree-enabled-checkbox') as HTMLInputElement;
    const degreeVminInput = document.getElementById('stokes-default-degree-vmin-input') as HTMLInputElement;
    const degreeVmaxInput = document.getElementById('stokes-default-degree-vmax-input') as HTMLInputElement;
    const normalizedZeroCenterCheckbox = document.getElementById(
      'stokes-default-normalized-zero-center-checkbox'
    ) as HTMLInputElement;
    const aolpModulationCheckbox = document.getElementById(
      'stokes-default-aolp-modulation-checkbox'
    ) as HTMLInputElement;
    const aolpModeSelect = document.getElementById('stokes-default-aolp-modulation-mode-select') as HTMLSelectElement;

    ui.setStokesDefaultSettingsOptions([
      { id: '0', label: 'Viridis' },
      { id: '1', label: 'HSV' },
      { id: '2', label: 'Black-Red' },
      { id: '3', label: 'RdBu' }
    ], {
      ...defaults,
      aolp: {
        ...defaults.aolp,
        colormapLabel: 'HSV'
      },
      degree: {
        ...defaults.degree,
        colormapLabel: 'RdBu',
        range: { min: 0.2, max: 0.8 }
      }
    }, {
      ...visibility,
      degree: false
    });

    expect(Array.from(aolpSelect.options).map((option) => option.textContent)).toEqual([
      'Viridis',
      'HSV',
      'Black-Red',
      'RdBu'
    ]);
    expect(aolpSelect.value).toBe('1');
    expect(degreeSelect.value).toBe('3');
    expect(degreeEnabledCheckbox.checked).toBe(false);
    expect(degreeSelect.disabled).toBe(true);
    expect(degreeVminInput.disabled).toBe(true);
    expect(degreeVmaxInput.disabled).toBe(true);
    expect(degreeVminInput.value).toBe('0.2');
    expect(degreeVmaxInput.value).toBe('0.8');
    expect(normalizedZeroCenterCheckbox.checked).toBe(true);
    expect(aolpModulationCheckbox.checked).toBe(false);
    expect(aolpModeSelect.value).toBe('value');

    degreeEnabledCheckbox.checked = true;
    degreeEnabledCheckbox.dispatchEvent(new Event('change', { bubbles: true }));

    expect(onStokesParameterVisibilityChange).toHaveBeenLastCalledWith('degree', true);
    expect(degreeSelect.disabled).toBe(false);
    expect(degreeVminInput.disabled).toBe(false);
    expect(degreeVmaxInput.disabled).toBe(false);

    degreeSelect.value = '2';
    degreeSelect.dispatchEvent(new Event('change', { bubbles: true }));

    expect(onStokesDefaultSettingChange).toHaveBeenLastCalledWith('degree', {
      ...defaults.degree,
      colormapLabel: 'Black-Red',
      range: { min: 0.2, max: 0.8 }
    });

    onStokesDefaultSettingChange.mockClear();
    degreeVminInput.value = '2';
    degreeVmaxInput.value = '1';
    degreeVminInput.dispatchEvent(new Event('change', { bubbles: true }));

    expect(onStokesDefaultSettingChange).not.toHaveBeenCalled();
    expect(degreeVminInput.getAttribute('aria-invalid')).toBe('true');
    expect(degreeVmaxInput.getAttribute('aria-invalid')).toBe('true');

    degreeVminInput.value = '0.1';
    degreeVmaxInput.value = '0.9';
    degreeVmaxInput.dispatchEvent(new Event('change', { bubbles: true }));

    expect(onStokesDefaultSettingChange).toHaveBeenLastCalledWith('degree', {
      ...defaults.degree,
      colormapLabel: 'Black-Red',
      range: { min: 0.1, max: 0.9 }
    });
    expect(degreeVminInput.getAttribute('aria-invalid')).toBe('false');
    expect(degreeVmaxInput.getAttribute('aria-invalid')).toBe('false');

    normalizedZeroCenterCheckbox.checked = false;
    normalizedZeroCenterCheckbox.dispatchEvent(new Event('change', { bubbles: true }));

    expect(onStokesDefaultSettingChange).toHaveBeenLastCalledWith('normalized', {
      ...defaults.normalized,
      zeroCentered: false
    });

    aolpModulationCheckbox.checked = true;
    aolpModulationCheckbox.dispatchEvent(new Event('change', { bubbles: true }));
    aolpModeSelect.value = 'saturation';
    aolpModeSelect.dispatchEvent(new Event('change', { bubbles: true }));

    expect(onStokesDefaultSettingChange).toHaveBeenLastCalledWith('aolp', {
      ...defaults.aolp,
      colormapLabel: 'HSV',
      modulation: { enabled: true, aolpMode: 'saturation' }
    });
  });

  it('renders and dispatches the invalid Stokes vector mask setting from Settings', () => {
    installUiFixture();

    const onMaskInvalidStokesVectorsChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onMaskInvalidStokesVectorsChange }));
    const control = document.getElementById('stokes-invalid-vector-mask-control') as HTMLElement;
    const checkbox = document.getElementById('stokes-invalid-vector-mask-checkbox') as HTMLInputElement;

    expect(control).not.toBeNull();
    expect(control.closest('#stokes-default-settings-control')).toBe(
      document.getElementById('stokes-default-settings-control')
    );
    expect(checkbox).not.toBeNull();
    expect(checkbox.checked).toBe(false);
    expect(checkbox.closest('#settings-dialog')).toBe(document.getElementById('settings-dialog'));

    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));

    expect(onMaskInvalidStokesVectorsChange).toHaveBeenCalledWith(true);

    ui.setMaskInvalidStokesVectors(false);

    expect(checkbox.checked).toBe(false);
  });

  it('renders and dispatches Channel Recognition settings from Settings', () => {
    installUiFixture();

    const onChannelRecognitionSettingsChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onChannelRecognitionSettingsChange }));
    const control = document.getElementById('channel-recognition-settings-control') as HTMLElement;
    const checkbox = getRecognitionCheckbox('spectral.series');

    expect(control).not.toBeNull();
    expect(control.closest('#settings-dialog')).toBe(document.getElementById('settings-dialog'));
    expect(checkbox).not.toBeNull();
    expect(checkbox.checked).toBe(true);
    expect(checkbox.closest('#channel-recognition-settings-control')).toBe(control);
    expect(control.querySelector('[data-channel-recognition-setting="fallback.singleChannel"]')).toBeNull();

    checkbox.checked = false;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));

    expect(onChannelRecognitionSettingsChange).toHaveBeenCalledWith({
      ...createDefaultChannelRecognitionSettings(),
      'spectral.series': false
    });
    expect(window.localStorage.getItem(SPECTRAL_RGB_GROUPING_STORAGE_KEY)).toBeNull();

    ui.setChannelRecognitionSettings(createDefaultChannelRecognitionSettings());

    expect(checkbox.checked).toBe(true);
  });

  it('edits Channel Recognition name rules as a validated draft', () => {
    installUiFixture();

    const onChannelRecognitionNameRulesChange = vi.fn();
    new ViewerUi(createUiCallbacks({ onChannelRecognitionNameRulesChange }));
    const defaults = createDefaultChannelRecognitionNameRules();
    const editButton = document.getElementById('channel-recognition-edit-name-rules-button') as HTMLButtonElement;
    const editor = document.getElementById('channel-recognition-name-rule-editor') as HTMLElement;
    const patternInput = document.getElementById('channel-recognition-rule-component-rgb-pattern') as HTMLInputElement;
    const applyButton = document.getElementById('channel-recognition-apply-rules-button') as HTMLButtonElement;
    const resetRowButton = editor.querySelector<HTMLButtonElement>('[aria-label="Reset RGB component groups name rule"]')!;

    editButton.click();

    expect(editor.classList.contains('hidden')).toBe(false);
    expect(patternInput.disabled).toBe(false);
    expect(patternInput.value).toBe(defaults['component.rgb'].pattern);
    expect(resetRowButton.disabled).toBe(false);
    expect(resetRowButton.getAttribute('aria-disabled')).toBe('true');
    expect(document.getElementById('channel-recognition-rule-component-rgb-case')).toBeNull();
    expect(editor.textContent).not.toContain('Ignore case');
    expect(editor.querySelector('aside')).toBeNull();
    expect(editor.textContent).not.toContain('Preview');
    expect(document.getElementById('channel-recognition-reset-rules-button')).toBeNull();
    expect(editor.textContent).not.toContain('Reset Draft to Defaults');

    patternInput.value = '(?<r>R';
    patternInput.dispatchEvent(new Event('input', { bubbles: true }));
    applyButton.click();

    expect(onChannelRecognitionNameRulesChange).not.toHaveBeenCalled();
    expect(patternInput.value).toBe('(?<r>R');
    expect(resetRowButton.getAttribute('aria-disabled')).toBe('false');
    expect(patternInput.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(patternInput);

    patternInput.value = '^(?<base>.+)_(?:(?<r>red)|(?<g>green)|(?<b>blue)|(?<a>alpha))$';
    patternInput.dispatchEvent(new Event('input', { bubbles: true }));

    expect(patternInput.getAttribute('aria-invalid')).toBe('false');
    expect(resetRowButton.getAttribute('aria-disabled')).toBe('false');

    resetRowButton.click();

    expect(patternInput.value).toBe(defaults['component.rgb'].pattern);
    expect(resetRowButton.disabled).toBe(false);
    expect(resetRowButton.getAttribute('aria-disabled')).toBe('true');

    patternInput.value = '^(?<base>.+)_(?:(?<r>red)|(?<g>green)|(?<b>blue)|(?<a>alpha))$';
    patternInput.dispatchEvent(new Event('input', { bubbles: true }));
    expect(resetRowButton.getAttribute('aria-disabled')).toBe('false');

    patternInput.value = defaults['component.rgb'].pattern;
    patternInput.dispatchEvent(new Event('input', { bubbles: true }));
    expect(resetRowButton.disabled).toBe(false);
    expect(resetRowButton.getAttribute('aria-disabled')).toBe('true');

    patternInput.value = '^(?<base>.+)_(?:(?<r>red)|(?<g>green)|(?<b>blue)|(?<a>alpha))$';
    patternInput.dispatchEvent(new Event('input', { bubbles: true }));
    applyButton.click();

    expect(onChannelRecognitionNameRulesChange).toHaveBeenCalledTimes(1);
    expect(onChannelRecognitionNameRulesChange.mock.calls[0]?.[0]['component.rgb']).toEqual({
      pattern: '^(?<base>.+)_(?:(?<r>red)|(?<g>green)|(?<b>blue)|(?<a>alpha))$'
    });
  });

  it('discards unapplied Channel Recognition name-rule drafts when Settings closes', () => {
    installUiFixture();

    const onChannelRecognitionNameRulesChange = vi.fn();
    new ViewerUi(createUiCallbacks({ onChannelRecognitionNameRulesChange }));
    const defaults = createDefaultChannelRecognitionNameRules();
    const settingsButton = document.getElementById('settings-dialog-button') as HTMLButtonElement;
    const closeButton = document.getElementById('settings-dialog-close-button') as HTMLButtonElement;
    const editButton = document.getElementById('channel-recognition-edit-name-rules-button') as HTMLButtonElement;
    const editor = document.getElementById('channel-recognition-name-rule-editor') as HTMLElement;
    const patternInput = document.getElementById('channel-recognition-rule-component-rgb-pattern') as HTMLInputElement;

    settingsButton.click();
    editButton.click();
    patternInput.value = '^(?<base>.+)_(?:(?<r>red)|(?<g>green)|(?<b>blue)|(?<a>alpha))$';
    patternInput.dispatchEvent(new Event('input', { bubbles: true }));
    closeButton.click();

    expect(editor.classList.contains('hidden')).toBe(true);
    expect(patternInput.disabled).toBe(true);
    expect(onChannelRecognitionNameRulesChange).not.toHaveBeenCalled();

    settingsButton.click();
    editButton.click();

    expect(patternInput.value).toBe(defaults['component.rgb'].pattern);
  });

  it('keeps the invalid value warning setting out of Settings', () => {
    installUiFixture();

    new ViewerUi(createUiCallbacks());

    expect(document.getElementById('invalid-value-warning-control')).toBeNull();
    expect(document.getElementById('invalid-value-warning-checkbox')).toBeNull();
  });

  it('applies and persists the Spectrum lattice theme from Settings', async () => {
    installUiFixture();

    new ViewerUi(createUiCallbacks());
    const themeSelect = document.getElementById('theme-select') as HTMLSelectElement;
    const appShell = document.getElementById('app') as HTMLElement;
    const mainLayout = document.getElementById('main-layout') as HTMLElement;
    const viewer = document.getElementById('viewer-container') as HTMLElement;
    const canvas = document.getElementById('spectrum-lattice-canvas') as HTMLCanvasElement;

    expect(themeSelect.value).toBe('default');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);

    themeSelect.value = SPECTRUM_LATTICE_THEME_ID;
    themeSelect.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.dynamicImportSettled();

    expect(themeSelect.value).toBe(SPECTRUM_LATTICE_THEME_ID);
    expect(document.documentElement.dataset.theme).toBe(SPECTRUM_LATTICE_THEME_ID);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe(SPECTRUM_LATTICE_THEME_ID);
    expect(canvas.parentElement).toBe(appShell);
    expect(appShell.classList.contains('is-spectrum-lattice-idle')).toBe(true);
    expect(mainLayout.classList.contains('is-spectrum-lattice-idle')).toBe(true);
    expect(viewer.classList.contains('is-spectrum-lattice-idle')).toBe(true);
    expect(canvas.classList.contains('hidden')).toBe(false);
    expect(canvas.classList.contains('spectrum-lattice-canvas--fallback')).toBe(true);
  });

  it('applies, persists, and reads the viewer background from Settings', () => {
    installUiFixture();
    const onViewerBackgroundChange = vi.fn();

    const ui = new ViewerUi(createUiCallbacks({ onViewerBackgroundChange }));
    const viewerBackgroundSelect = document.getElementById('viewer-background-select') as HTMLSelectElement;
    const viewer = document.getElementById('viewer-container') as HTMLElement;

    expect(viewerBackgroundSelect.value).toBe('checker');
    expect(viewer.dataset.viewerBackground).toBe('checker');
    expect(window.localStorage.getItem(VIEWER_BACKGROUND_STORAGE_KEY)).toBeNull();
    expect(onViewerBackgroundChange).toHaveBeenLastCalledWith('checker');

    viewerBackgroundSelect.value = 'gray';
    viewerBackgroundSelect.dispatchEvent(new Event('change', { bubbles: true }));

    expect(viewerBackgroundSelect.value).toBe('gray');
    expect(viewer.dataset.viewerBackground).toBe('gray');
    expect(window.localStorage.getItem(VIEWER_BACKGROUND_STORAGE_KEY)).toBe('gray');
    expect(onViewerBackgroundChange).toHaveBeenLastCalledWith('gray');

    ui.dispose();
    document.body.innerHTML = '';
    window.localStorage.setItem(VIEWER_BACKGROUND_STORAGE_KEY, 'white');
    installUiFixture();
    new ViewerUi(createUiCallbacks());

    expect((document.getElementById('viewer-background-select') as HTMLSelectElement).value).toBe('white');
    expect((document.getElementById('viewer-container') as HTMLElement).dataset.viewerBackground).toBe('white');
  });

  it('clears the legacy Spectrum lattice motion preference during UI initialization', () => {
    installUiFixture();
    window.localStorage.setItem(SPECTRUM_LATTICE_MOTION_STORAGE_KEY, 'system');

    new ViewerUi(createUiCallbacks());

    expect(document.getElementById('spectrum-lattice-motion-select')).toBeNull();
    expect(window.localStorage.getItem(SPECTRUM_LATTICE_MOTION_STORAGE_KEY)).toBeNull();
  });

  it('defines controller-driven viewer background blend layers for Spectrum lattice', () => {
    const viewerRule = readStyleRule('.viewer-container');
    const spectrumGridRule = readStyleRule('.viewer-container::before');
    const checkerRule = readStyleRule('.viewer-container::after', 1);
    const grayBackgroundRule = readStyleRule(".viewer-container[data-viewer-background='gray']");
    const spectrumTokenRule = readStyleRule(":root[data-theme='spectrum-lattice']");
    const stylesheet = readStyleSheet();
    const indexMarkup = readIndexMarkup();
    const bootstrapIndex = indexMarkup.indexOf("plenoview:theme:v1");
    const stylesheetIndex = indexMarkup.indexOf('<link rel="stylesheet" href="/src/style.css"');

    expect(viewerRule).toContain('background-image: none');
    expect(spectrumTokenRule).toContain('--viewer-background: transparent');
    expect(spectrumTokenRule).toContain('--viewer-checker-opacity: 0');
    expect(spectrumTokenRule).toContain('--viewer-grid-opacity: 1');
    expect(checkerRule).toContain('conic-gradient');
    expect(checkerRule).toContain('opacity: var(--viewer-checker-opacity)');
    expect(grayBackgroundRule).toContain('--viewer-background: #808080');
    expect(grayBackgroundRule).toContain('--viewer-checker-opacity: 0');
    expect(grayBackgroundRule).toContain('--viewer-grid-opacity: 0');
    expect(spectrumGridRule).toContain('linear-gradient');
    expect(spectrumGridRule).toContain('opacity: var(--viewer-grid-opacity)');
    expect(stylesheet).not.toContain('transition: opacity 3000ms ease-in-out');
    expect(bootstrapIndex).toBeGreaterThanOrEqual(0);
    expect(stylesheetIndex).toBeGreaterThan(bootstrapIndex);
  });

  it('reads the stored theme during UI initialization', async () => {
    installUiFixture();
    window.localStorage.setItem(THEME_STORAGE_KEY, SPECTRUM_LATTICE_THEME_ID);

    new ViewerUi(createUiCallbacks());
    await vi.dynamicImportSettled();

    expect((document.getElementById('theme-select') as HTMLSelectElement).value).toBe(SPECTRUM_LATTICE_THEME_ID);
    expect(document.documentElement.dataset.theme).toBe(SPECTRUM_LATTICE_THEME_ID);
    expect((document.getElementById('spectrum-lattice-canvas') as HTMLElement).classList.contains('hidden')).toBe(false);
  });

  it('freezes the Spectrum lattice canvas while an image is active', async () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    const themeSelect = document.getElementById('theme-select') as HTMLSelectElement;
    const appShell = document.getElementById('app') as HTMLElement;
    const mainLayout = document.getElementById('main-layout') as HTMLElement;
    const viewer = document.getElementById('viewer-container') as HTMLElement;
    const canvas = document.getElementById('spectrum-lattice-canvas') as HTMLElement;

    themeSelect.value = SPECTRUM_LATTICE_THEME_ID;
    themeSelect.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.dynamicImportSettled();
    expect(appShell.classList.contains('is-spectrum-lattice-idle')).toBe(true);
    expect(mainLayout.classList.contains('is-spectrum-lattice-idle')).toBe(true);
    expect(viewer.classList.contains('is-spectrum-lattice-idle')).toBe(true);
    expect(canvas.classList.contains('hidden')).toBe(false);

    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');

    expect(appShell.classList.contains('is-spectrum-lattice-idle')).toBe(false);
    expect(mainLayout.classList.contains('is-spectrum-lattice-idle')).toBe(false);
    expect(viewer.classList.contains('is-spectrum-lattice-idle')).toBe(false);
    expect(canvas.classList.contains('hidden')).toBe(false);
    expect(canvas.classList.contains('spectrum-lattice-canvas--fallback')).toBe(true);

    ui.setOpenedImageOptions([], null);
    expect(appShell.classList.contains('is-spectrum-lattice-idle')).toBe(true);
    expect(mainLayout.classList.contains('is-spectrum-lattice-idle')).toBe(true);
    expect(viewer.classList.contains('is-spectrum-lattice-idle')).toBe(true);
    expect(canvas.classList.contains('hidden')).toBe(false);

    themeSelect.value = 'default';
    themeSelect.dispatchEvent(new Event('change', { bubbles: true }));
    expect(appShell.classList.contains('is-spectrum-lattice-idle')).toBe(false);
    expect(mainLayout.classList.contains('is-spectrum-lattice-idle')).toBe(false);
    expect(viewer.classList.contains('is-spectrum-lattice-idle')).toBe(false);
    expect(canvas.classList.contains('hidden')).toBe(true);
  });

  it('keeps viewer mode items disabled until an image is active', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    const imageItem = document.getElementById('image-viewer-menu-item') as HTMLButtonElement;
    const panoramaItem = document.getElementById('panorama-viewer-menu-item') as HTMLButtonElement;
    const panoramaImageItem = document.getElementById('panorama-image-menu-item') as HTMLButtonElement;
    const environmentPathTracingItem = document.getElementById(
      'environment-path-tracing-menu-item'
    ) as HTMLButtonElement;

    expect(imageItem.disabled).toBe(true);
    expect(panoramaItem.disabled).toBe(true);
    expect(panoramaImageItem.disabled).toBe(true);
    expect(environmentPathTracingItem.disabled).toBe(true);

    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');

    expect(imageItem.disabled).toBe(false);
    expect(panoramaItem.disabled).toBe(false);
    expect(panoramaImageItem.disabled).toBe(false);
    expect(environmentPathTracingItem.disabled).toBe(false);
  });

  it('keeps full screen preview disabled until an image is active', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    const normalItem = document.getElementById('window-normal-menu-item') as HTMLButtonElement;
    const previewItem = document.getElementById('window-full-screen-preview-menu-item') as HTMLButtonElement;

    expect(normalItem.disabled).toBe(false);
    expect(normalItem.getAttribute('aria-checked')).toBe('true');
    expect(previewItem.disabled).toBe(true);

    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');

    expect(previewItem.disabled).toBe(false);
  });

  it('tracks and dispatches panorama image and path-traced lighting choices', () => {
    installUiFixture();

    const onViewerModeChange = vi.fn();
    const onPanoramaDisplayModeChange = vi.fn();
    const onPanoramaLightingMethodChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({
      onViewerModeChange,
      onPanoramaDisplayModeChange,
      onPanoramaLightingMethodChange
    }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setViewerMode('panorama');

    const imageItem = document.getElementById('image-viewer-menu-item') as HTMLButtonElement;
    const panoramaItem = document.getElementById('panorama-viewer-menu-item') as HTMLButtonElement;
    const panoramaImageItem = document.getElementById('panorama-image-menu-item') as HTMLButtonElement;
    const environmentPathTracingItem = document.getElementById(
      'environment-path-tracing-menu-item'
    ) as HTMLButtonElement;
    expect(imageItem.getAttribute('aria-checked')).toBe('false');
    expect(panoramaItem.getAttribute('aria-current')).toBe('true');
    expect(panoramaImageItem.getAttribute('aria-checked')).toBe('true');
    expect(environmentPathTracingItem.getAttribute('aria-checked')).toBe('false');

    ui.setPanoramaDisplayMode('environmentLighting');
    expect(panoramaImageItem.getAttribute('aria-checked')).toBe('false');

    ui.setPanoramaLightingMethod('pathTracing');
    expect(environmentPathTracingItem.getAttribute('aria-checked')).toBe('true');

    environmentPathTracingItem.click();
    expect(onPanoramaLightingMethodChange).toHaveBeenLastCalledWith('pathTracing');
    expect(onPanoramaDisplayModeChange).toHaveBeenLastCalledWith('environmentLighting');

    expect(onViewerModeChange).toHaveBeenCalledWith('panorama');

    panoramaImageItem.click();
    expect(onPanoramaDisplayModeChange).toHaveBeenLastCalledWith('image');
    expect(onViewerModeChange).toHaveBeenCalledTimes(2);
  });

  it('preserves source thumbnails and hides locked source probes while showing path-traced results', () => {
    installUiFixture();
    const onRgbGroupChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onRgbGroupChange }));
    const strip = document.getElementById('channel-thumbnail-strip')!;
    const probe = document.getElementById('probe-panel')!;
    const channels = ['S0.R', 'S0.G', 'S0.B', 'S1.R', 'S1.G', 'S1.B', 'S2.R', 'S2.G', 'S2.B'];
    const items = buildChannelViewItems(channels).map(item => ({
      ...item,
      thumbnailDataUrl: 'data:image/png;base64,AAAA'
    }));
    ui.setOpenedImageOptions([{ id: 'penvmap', label: 'penvmap.exr' }], 'penvmap');
    ui.setRgbGroupOptions(channels, items[0]!.selection, items);
    ui.setProbeReadout('Locked', { x: 0, y: 0, values: { 'S0.R': 7 } }, {
      cssColor: 'rgb(255, 0, 0)',
      displayValues: [{ label: 'R', value: '7' }]
    });
    const sourcePreview = strip.querySelector('img')!;
    expect(probe.classList.contains('hidden')).toBe(false);

    ui.setViewerMode('panorama');
    ui.setPanoramaDisplayMode('environmentLighting');
    ui.setPanoramaLightingMethod('pathTracing');
    expect(probe.classList.contains('hidden')).toBe(true);
    expect(strip.querySelector('img')).toBe(sourcePreview);
    (strip.querySelector('.channel-thumbnail-tile[aria-selected="false"]') as HTMLButtonElement).click();
    expect(onRgbGroupChange).toHaveBeenCalled();

    ui.setPanoramaDisplayMode('image');
    expect(probe.classList.contains('hidden')).toBe(false);
    ui.setPanoramaDisplayMode('environmentLighting');
    expect(probe.classList.contains('hidden')).toBe(true);
    ui.setViewerMode('image');
    expect(probe.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('probe-color-values')!.textContent).toContain('7');
    ui.dispose();
  });

  it('synchronizes maximum SPP between the View panel, panorama menu dialog, and native command', () => {
    installUiFixture();
    const onPathTracingMaxSamplesChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onPathTracingMaxSamplesChange }));
    const input = document.getElementById('path-tracing-max-samples-input') as HTMLInputElement;
    const menuItem = document.getElementById('path-tracing-max-samples-menu-item') as HTMLButtonElement;
    const dialog = document.getElementById('path-tracing-max-samples-dialog') as HTMLDialogElement;
    const dialogInput = document.getElementById('path-tracing-max-samples-dialog-input') as HTMLInputElement;
    const form = document.getElementById('path-tracing-max-samples-form') as HTMLFormElement;
    dialog.showModal = vi.fn(() => { dialog.open = true; });
    dialog.close = vi.fn(() => { dialog.open = false; });
    expect(input.value).toBe('65536');
    expect(input.disabled).toBe(true);
    expect(menuItem.disabled).toBe(true);
    ui.setViewerMode('panorama');
    ui.setPanoramaDisplayMode('environmentLighting');
    ui.setPanoramaLightingMethod('pathTracing');
    expect(menuItem.disabled).toBe(true);
    ui.setOpenedImageOptions([{ id: 'penvmap', label: 'penvmap.exr' }], 'penvmap');
    expect(input.disabled).toBe(false);
    expect(menuItem.disabled).toBe(false);
    expect(ui.getDesktopCommandState().pathTracingMaxSamples).toBe(true);
    ui.setPathTracingMaxSamples(262144);
    expect(input.value).toBe('262144');
    expect(dialogInput.value).toBe('262144');
    input.value = '8192';
    input.dispatchEvent(new Event('change'));
    expect(onPathTracingMaxSamplesChange).toHaveBeenLastCalledWith(8192);
    expect(dialogInput.value).toBe('8192');

    (document.getElementById('view-menu-button') as HTMLButtonElement).click();
    (document.getElementById('panorama-viewer-menu-item') as HTMLButtonElement).click();
    menuItem.click();
    expect(dialog.showModal).toHaveBeenCalledOnce();
    expect(dialog.open).toBe(true);
    expect(document.activeElement).toBe(dialogInput);
    expect(dialogInput.value).toBe('8192');
    dialogInput.value = '131072';
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(onPathTracingMaxSamplesChange).toHaveBeenLastCalledWith(131072);
    expect(input.value).toBe('131072');
    expect(dialog.open).toBe(false);
    expect(document.activeElement).toBe(document.getElementById('view-menu-button'));

    ui.executeDesktopCommand('pathTracingMaxSamples');
    expect(dialog.open).toBe(true);
    expect(dialogInput.value).toBe('131072');
    dialogInput.value = '1';
    (document.getElementById('path-tracing-max-samples-cancel-button') as HTMLButtonElement).click();
    expect(input.value).toBe('131072');
    expect(dialog.open).toBe(false);
    ui.executeDesktopCommand('pathTracingMaxSamples');
    expect(dialogInput.value).toBe('131072');
    ui.setPanoramaDisplayMode('image');
    expect(dialog.open).toBe(false);
    expect(input.disabled).toBe(true);
    expect(menuItem.disabled).toBe(true);
    expect(ui.getDesktopCommandState().pathTracingMaxSamples).toBe(false);
    ui.dispose();
  });

  it('validates maximum SPP edits and contains modal keyboard shortcuts without applying cancelled drafts', () => {
    installUiFixture();
    const onPathTracingMaxSamplesChange = vi.fn();
    const onViewerPaneSplit = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onPathTracingMaxSamplesChange, onViewerPaneSplit }));
    const input = document.getElementById('path-tracing-max-samples-input') as HTMLInputElement;
    const dialog = document.getElementById('path-tracing-max-samples-dialog') as HTMLDialogElement;
    const dialogInput = document.getElementById('path-tracing-max-samples-dialog-input') as HTMLInputElement;
    const form = document.getElementById('path-tracing-max-samples-form') as HTMLFormElement;
    dialog.showModal = vi.fn(() => { dialog.open = true; });
    dialog.close = vi.fn(() => { dialog.open = false; });
    ui.setOpenedImageOptions([{ id: 'penvmap', label: 'penvmap.exr' }], 'penvmap');
    ui.setViewerMode('panorama');
    ui.setPanoramaDisplayMode('environmentLighting');
    ui.setPanoramaLightingMethod('pathTracing');
    for (const [value, normalized] of [['10.8', 10], ['0', 1], ['2000000', 1048576]] as const) {
      input.value = value;
      input.dispatchEvent(new Event('change'));
      expect(onPathTracingMaxSamplesChange).toHaveBeenLastCalledWith(normalized);
      expect(input.value).toBe(String(normalized));
    }
    onPathTracingMaxSamplesChange.mockClear();
    input.value = '';
    input.dispatchEvent(new Event('change'));
    expect(input.value).toBe('1048576');
    expect(onPathTracingMaxSamplesChange).not.toHaveBeenCalled();
    ui.executeDesktopCommand('pathTracingMaxSamples');
    for (const invalid of ['', '0', '1.5', '1048577']) {
      dialogInput.value = invalid;
      form.dispatchEvent(new Event('submit', { cancelable: true }));
      expect(dialog.open).toBe(true);
      expect(onPathTracingMaxSamplesChange).not.toHaveBeenCalled();
    }
    const key = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true });
    dialogInput.dispatchEvent(key);
    expect(key.defaultPrevented).toBe(true);
    expect(document.getElementById('export-dialog-backdrop')!.classList.contains('hidden')).toBe(true);
    dialogInput.dispatchEvent(new KeyboardEvent('keydown', { key: '\\', ctrlKey: true, bubbles: true }));
    expect(onViewerPaneSplit).not.toHaveBeenCalled();
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(dialog.open).toBe(false);
    expect(onPathTracingMaxSamplesChange).not.toHaveBeenCalled();
    expect(input.value).toBe('1048576');
    ui.setViewerMode('image');
    input.value = '123';
    input.dispatchEvent(new Event('change'));
    expect(input.value).toBe('1048576');
    expect(onPathTracingMaxSamplesChange).not.toHaveBeenCalled();
    ui.dispose();
  });

  it('offers three rough material presets with editable preset alpha defaults and fixed Beckmann distribution', () => {
    installUiFixture();
    let currentMaterial = createDefaultEnvironmentSphereMaterial();
    const onEnvironmentSphereMaterialChange = vi.fn((patch: EnvironmentSphereMaterialPatch) => {
      currentMaterial = normalizeEnvironmentSphereMaterial(patch, currentMaterial);
      ui.setEnvironmentSphereMaterial(currentMaterial);
    });
    const ui = new ViewerUi(createUiCallbacks({ onEnvironmentSphereMaterialChange }));
    const fields = document.getElementById('environment-material-fields') as HTMLDivElement;
    const material = document.getElementById('environment-material-select') as HTMLSelectElement;
    const roughness = document.getElementById('environment-roughness-input') as HTMLInputElement;
    expect(Array.from(material.options, option => [option.value, option.textContent])).toEqual([
      ['roughConductor', 'Rough Conductor'],
      ['roughPlasticWhite', 'Rough Plastic (White)'],
      ['roughPlasticBlack', 'Rough Plastic (Black)']
    ]);
    expect(document.getElementById('environment-distribution-select')).toBeNull();
    expect(document.querySelectorAll('#environment-roughness-input')).toHaveLength(1);
    expect(fields.classList.contains('hidden')).toBe(true);
    ui.setOpenedImageOptions([{ id: 'penvmap', label: 'penvmap.exr' }], 'penvmap');
    ui.setViewerMode('panorama');
    ui.setPanoramaDisplayMode('environmentLighting');
    ui.setPanoramaLightingMethod('pathTracing');
    expect(fields.classList.contains('hidden')).toBe(false);
    expect(material.disabled).toBe(false);
    expect(material.value).toBe('roughConductor');
    expect(roughness.disabled).toBe(false);
    expect(roughness.value).toBe('0.01');
    expect(roughness.step).toBe('0.001');
    roughness.value = '0.035';
    roughness.dispatchEvent(new Event('change'));
    expect(onEnvironmentSphereMaterialChange).toHaveBeenLastCalledWith({ alpha: 0.035 });
    expect(roughness.value).toBe('0.035');

    material.value = 'roughPlasticWhite';
    material.dispatchEvent(new Event('change'));
    expect(onEnvironmentSphereMaterialChange).toHaveBeenLastCalledWith({
      type: 'pplastic', diffuseReflectance: { r: 1, g: 1, b: 1 }, distribution: 'beckmann', alpha: 0.1
    });
    expect(material.value).toBe('roughPlasticWhite');
    expect(roughness.value).toBe('0.1');
    expect(roughness.disabled).toBe(false);

    material.value = 'roughPlasticBlack';
    material.dispatchEvent(new Event('change'));
    expect(onEnvironmentSphereMaterialChange).toHaveBeenLastCalledWith({
      type: 'pplastic', diffuseReflectance: { r: 0, g: 0, b: 0 }, distribution: 'beckmann', alpha: 0.1
    });
    expect(material.value).toBe('roughPlasticBlack');
    expect(roughness.value).toBe('0.1');
    expect(roughness.disabled).toBe(false);
    roughness.value = '0.07';
    roughness.dispatchEvent(new Event('change'));
    expect(onEnvironmentSphereMaterialChange).toHaveBeenLastCalledWith({ alpha: 0.07 });
    expect(roughness.value).toBe('0.07');

    material.value = 'roughConductor';
    material.dispatchEvent(new Event('change'));
    expect(onEnvironmentSphereMaterialChange).toHaveBeenLastCalledWith({ type: 'roughSilver', distribution: 'beckmann', alpha: 0.01 });
    expect(material.value).toBe('roughConductor');
    expect(roughness.value).toBe('0.01');
    expect(roughness.disabled).toBe(false);
    ui.setPanoramaDisplayMode('image');
    expect(fields.classList.contains('hidden')).toBe(true);
    expect(roughness.disabled).toBe(true);
    ui.dispose();
  });

  it('requests browser fullscreen and updates checked state when full screen preview is selected', async () => {
    installUiFixture();

    const { requestFullscreen, getFullscreenElement } = installFullscreenApiMock();
    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');

    const normalItem = document.getElementById('window-normal-menu-item') as HTMLButtonElement;
    const previewItem = document.getElementById('window-full-screen-preview-menu-item') as HTMLButtonElement;
    const viewerContainer = document.getElementById('viewer-container') as HTMLElement;

    previewItem.click();
    await flushMicrotasks();

    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    expect(getFullscreenElement()).toBe(viewerContainer);
    expect(normalItem.getAttribute('aria-checked')).toBe('false');
    expect(previewItem.getAttribute('aria-checked')).toBe('true');
  });

  it('selecting Normal exits full screen preview and restores checked state', async () => {
    installUiFixture();

    const { exitFullscreen, getFullscreenElement } = installFullscreenApiMock();
    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');

    const normalItem = document.getElementById('window-normal-menu-item') as HTMLButtonElement;
    const previewItem = document.getElementById('window-full-screen-preview-menu-item') as HTMLButtonElement;

    previewItem.click();
    await flushMicrotasks();

    normalItem.click();
    await flushMicrotasks();

    expect(exitFullscreen).toHaveBeenCalledTimes(1);
    expect(getFullscreenElement()).toBeNull();
    expect(normalItem.getAttribute('aria-checked')).toBe('true');
    expect(previewItem.getAttribute('aria-checked')).toBe('false');
  });

  it('syncs the Window menu when fullscreenchange exits preview outside the menu handlers', async () => {
    installUiFixture();

    const { setFullscreenElement } = installFullscreenApiMock();
    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');

    const normalItem = document.getElementById('window-normal-menu-item') as HTMLButtonElement;
    const previewItem = document.getElementById('window-full-screen-preview-menu-item') as HTMLButtonElement;
    const viewerContainer = document.getElementById('viewer-container') as HTMLElement;

    previewItem.click();
    await flushMicrotasks();

    setFullscreenElement(viewerContainer);
    setFullscreenElement(null);

    expect(normalItem.getAttribute('aria-checked')).toBe('true');
    expect(previewItem.getAttribute('aria-checked')).toBe('false');
  });

  it('toggles full screen preview with the F shortcut when focus is not in an editable control', async () => {
    installUiFixture();

    const { requestFullscreen, exitFullscreen } = installFullscreenApiMock();
    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true }));
    await flushMicrotasks();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'F', bubbles: true }));
    await flushMicrotasks();

    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    expect(exitFullscreen).toHaveBeenCalledTimes(1);
  });

  it('ignores the F shortcut while a text input is focused', async () => {
    installUiFixture();

    const { requestFullscreen } = installFullscreenApiMock();
    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');

    const filenameInput = document.createElement('input');
    document.body.append(filenameInput);

    filenameInput.focus();
    expect(document.activeElement).toBe(filenameInput);

    filenameInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true }));
    await flushMicrotasks();

    expect(requestFullscreen).not.toHaveBeenCalled();
  });

  it('uses Escape for dialogs before exiting full screen preview', async () => {
    installUiFixture();

    const { exitFullscreen } = installFullscreenApiMock();
    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    const previewItem = document.getElementById('window-full-screen-preview-menu-item') as HTMLButtonElement;
    const exportButton = document.getElementById('export-image-button') as HTMLButtonElement;
    const dialogBackdrop = document.getElementById('export-dialog-backdrop') as HTMLDivElement;

    previewItem.click();
    await flushMicrotasks();

    exportButton.click();
    expect(dialogBackdrop.classList.contains('hidden')).toBe(false);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flushMicrotasks();

    expect(dialogBackdrop.classList.contains('hidden')).toBe(true);
    expect(exitFullscreen).not.toHaveBeenCalled();
    expect(previewItem.getAttribute('aria-checked')).toBe('true');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flushMicrotasks();

    expect(exitFullscreen).toHaveBeenCalledTimes(1);
    expect(previewItem.getAttribute('aria-checked')).toBe('false');
  });

  it('keeps panel widths and stored layout unchanged across full screen preview enter and exit', async () => {
    installUiFixture();
    mockDesktopLayoutGeometry({ imageWidth: 280, rightWidth: 340, bottomHeight: 210 });
    window.localStorage.setItem(
      'plenoview:panel-splits:v1',
      JSON.stringify({
        imagePanelWidth: 280,
        rightPanelWidth: 340,
        bottomPanelHeight: 210,
        imagePanelCollapsed: false,
        rightPanelCollapsed: false,
        bottomPanelCollapsed: false
      })
    );
    installFullscreenApiMock();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');

    const normalItem = document.getElementById('window-normal-menu-item') as HTMLButtonElement;
    const previewItem = document.getElementById('window-full-screen-preview-menu-item') as HTMLButtonElement;
    const mainLayout = document.getElementById('main-layout') as HTMLElement;
    const beforeStorage = window.localStorage.getItem('plenoview:panel-splits:v1');

    expect(mainLayout.style.getPropertyValue('--image-panel-width')).toBe('280px');
    expect(mainLayout.style.getPropertyValue('--right-panel-width')).toBe('340px');
    expect(mainLayout.style.getPropertyValue('--bottom-panel-height')).toBe('210px');

    previewItem.click();
    await flushMicrotasks();
    normalItem.click();
    await flushMicrotasks();

    expect(mainLayout.style.getPropertyValue('--image-panel-width')).toBe('280px');
    expect(mainLayout.style.getPropertyValue('--right-panel-width')).toBe('340px');
    expect(mainLayout.style.getPropertyValue('--bottom-panel-height')).toBe('210px');
    expect(window.localStorage.getItem('plenoview:panel-splits:v1')).toBe(beforeStorage);
  });

  it('falls back to an immersive in-window preview when the fullscreen API is unavailable', async () => {
    installUiFixture();

    const { exitFullscreen } = installFullscreenApiMock({ requestBehavior: 'missing' });
    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');

    const appShell = document.getElementById('app') as HTMLElement;
    const normalItem = document.getElementById('window-normal-menu-item') as HTMLButtonElement;
    const previewItem = document.getElementById('window-full-screen-preview-menu-item') as HTMLButtonElement;

    previewItem.click();
    await flushMicrotasks();

    expect(appShell.classList.contains('is-window-preview')).toBe(true);
    expect(normalItem.getAttribute('aria-checked')).toBe('false');
    expect(previewItem.getAttribute('aria-checked')).toBe('true');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flushMicrotasks();

    expect(exitFullscreen).not.toHaveBeenCalled();
    expect(appShell.classList.contains('is-window-preview')).toBe(false);
    expect(normalItem.getAttribute('aria-checked')).toBe('true');
    expect(previewItem.getAttribute('aria-checked')).toBe('false');
  });

  it('returns to Normal when the last open image is closed during preview', async () => {
    installUiFixture();

    const { exitFullscreen } = installFullscreenApiMock();
    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');

    const normalItem = document.getElementById('window-normal-menu-item') as HTMLButtonElement;
    const previewItem = document.getElementById('window-full-screen-preview-menu-item') as HTMLButtonElement;

    previewItem.click();
    await flushMicrotasks();

    ui.setOpenedImageOptions([], null);
    await flushMicrotasks();

    expect(exitFullscreen).toHaveBeenCalledTimes(1);
    expect(normalItem.getAttribute('aria-checked')).toBe('true');
    expect(previewItem.getAttribute('aria-checked')).toBe('false');
    expect(previewItem.disabled).toBe(true);
  });

  it('temporarily closes top menus over non-tab top-bar space and reopens on tab hover', () => {
    installUiFixture();

    new ViewerUi(createUiCallbacks());
    const fileButton = document.getElementById('file-menu-button') as HTMLButtonElement;
    const viewButton = document.getElementById('view-menu-button') as HTMLButtonElement;
    const galleryButton = document.getElementById('gallery-menu-button') as HTMLButtonElement;
    const title = document.querySelector('.app-menu-title') as HTMLElement;
    const fileMenuRegion = fileButton.parentElement as HTMLElement;

    fileButton.click();
    expectTopMenuOpen('file-menu-button', 'file-menu');

    fileMenuRegion.dispatchEvent(new PointerEvent('pointerover', { pointerType: 'mouse', bubbles: true }));
    expectTopMenuOpen('file-menu-button', 'file-menu');

    title.dispatchEvent(new PointerEvent('pointerover', { pointerType: 'mouse', bubbles: true }));
    expectTopMenuClosed('file-menu-button', 'file-menu');

    fileButton.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    expectTopMenuOpen('file-menu-button', 'file-menu');

    viewButton.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    expectTopMenuOpen('view-menu-button', 'view-menu');
    expectTopMenuClosed('file-menu-button', 'file-menu');

    title.dispatchEvent(new PointerEvent('pointerover', { pointerType: 'mouse', bubbles: true }));
    expectTopMenuClosed('view-menu-button', 'view-menu');

    galleryButton.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    expectTopMenuOpen('gallery-menu-button', 'gallery-menu');
  });

  it('opens and closes the Gallery dataset submenus by pointer and keyboard', () => {
    installUiFixture();

    new ViewerUi(createUiCallbacks());
    const galleryButton = document.getElementById('gallery-menu-button') as HTMLButtonElement;
    const beachballButton = document.getElementById('gallery-beachball-menu-button') as HTMLButtonElement;
    const beachballRoot = beachballButton.closest('.app-menu-submenu') as HTMLElement;
    const beachballMenu = document.getElementById('gallery-beachball-menu') as HTMLElement;
    const multipartButton = document.getElementById('gallery-beachball-multipart-0001-button') as HTMLButtonElement;
    const polyHavenButton = document.getElementById('gallery-polyhaven-menu-button') as HTMLButtonElement;
    const polyHavenRoot = polyHavenButton.closest('.app-menu-submenu') as HTMLElement;
    const polyHavenMenu = document.getElementById('gallery-polyhaven-menu') as HTMLElement;
    const artistWorkshopButton = document.getElementById(
      'gallery-polyhaven-artist-workshop-1k-button'
    ) as HTMLButtonElement;
    const kaistButton = document.getElementById('gallery-kaist-menu-button') as HTMLButtonElement;
    const kaistRoot = kaistButton.closest('.app-menu-submenu') as HTMLElement;
    const kaistMenu = document.getElementById('gallery-kaist-menu') as HTMLElement;
    const kaistScene01Button = document.getElementById('gallery-kaist-scene01-reflectance-button') as HTMLButtonElement;
    const polanalyserButton = document.getElementById('gallery-polanalyser-menu-button') as HTMLButtonElement;
    const polanalyserRoot = polanalyserButton.closest('.app-menu-submenu') as HTMLElement;
    const polanalyserMenu = document.getElementById('gallery-polanalyser-menu') as HTMLElement;
    const avocadoButton = document.getElementById('gallery-polanalyser-avocado-button') as HTMLButtonElement;

    galleryButton.click();
    expectTopMenuOpen('gallery-menu-button', 'gallery-menu');
    expect(beachballMenu.classList.contains('hidden')).toBe(true);
    expect(beachballButton.getAttribute('aria-expanded')).toBe('false');
    expect(polyHavenMenu.classList.contains('hidden')).toBe(true);
    expect(polyHavenButton.getAttribute('aria-expanded')).toBe('false');
    expect(kaistMenu.classList.contains('hidden')).toBe(true);
    expect(kaistButton.getAttribute('aria-expanded')).toBe('false');
    expect(polanalyserMenu.classList.contains('hidden')).toBe(true);
    expect(polanalyserButton.getAttribute('aria-expanded')).toBe('false');

    beachballRoot.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    expect(beachballMenu.classList.contains('hidden')).toBe(false);
    expect(beachballButton.getAttribute('aria-expanded')).toBe('true');

    beachballRoot.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse', relatedTarget: document.body }));
    expect(beachballMenu.classList.contains('hidden')).toBe(true);
    expect(beachballButton.getAttribute('aria-expanded')).toBe('false');

    beachballButton.focus();
    beachballButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(beachballMenu.classList.contains('hidden')).toBe(false);
    expect(document.activeElement).toBe(multipartButton);

    multipartButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(beachballMenu.classList.contains('hidden')).toBe(true);
    expect(document.activeElement).toBe(beachballButton);

    polyHavenRoot.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    expect(polyHavenMenu.classList.contains('hidden')).toBe(false);
    expect(polyHavenButton.getAttribute('aria-expanded')).toBe('true');

    polyHavenRoot.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse', relatedTarget: document.body }));
    expect(polyHavenMenu.classList.contains('hidden')).toBe(true);
    expect(polyHavenButton.getAttribute('aria-expanded')).toBe('false');

    polyHavenButton.focus();
    polyHavenButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(polyHavenMenu.classList.contains('hidden')).toBe(false);
    expect(document.activeElement).toBe(artistWorkshopButton);

    artistWorkshopButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(polyHavenMenu.classList.contains('hidden')).toBe(true);
    expect(document.activeElement).toBe(polyHavenButton);

    kaistRoot.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    expect(kaistMenu.classList.contains('hidden')).toBe(false);
    expect(kaistButton.getAttribute('aria-expanded')).toBe('true');

    kaistRoot.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse', relatedTarget: document.body }));
    expect(kaistMenu.classList.contains('hidden')).toBe(true);
    expect(kaistButton.getAttribute('aria-expanded')).toBe('false');

    kaistButton.focus();
    kaistButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(kaistMenu.classList.contains('hidden')).toBe(false);
    expect(document.activeElement).toBe(kaistScene01Button);

    kaistScene01Button.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(kaistMenu.classList.contains('hidden')).toBe(true);
    expect(document.activeElement).toBe(kaistButton);

    polanalyserRoot.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    expect(polanalyserMenu.classList.contains('hidden')).toBe(false);
    expect(polanalyserButton.getAttribute('aria-expanded')).toBe('true');

    polanalyserRoot.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse', relatedTarget: document.body }));
    expect(polanalyserMenu.classList.contains('hidden')).toBe(true);
    expect(polanalyserButton.getAttribute('aria-expanded')).toBe('false');

    polanalyserButton.focus();
    polanalyserButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(polanalyserMenu.classList.contains('hidden')).toBe(false);
    expect(document.activeElement).toBe(avocadoButton);

    avocadoButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(polanalyserMenu.classList.contains('hidden')).toBe(true);
    expect(document.activeElement).toBe(polanalyserButton);
  });

  it('closes sticky top menus when clicking outside the menu bar', () => {
    installUiFixture();

    new ViewerUi(createUiCallbacks());
    const fileButton = document.getElementById('file-menu-button') as HTMLButtonElement;

    fileButton.click();
    expectTopMenuOpen('file-menu-button', 'file-menu');

    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expectTopMenuClosed('file-menu-button', 'file-menu');
  });

  it('closes keyboard-opened menus on Escape and restores focus to the menu button', () => {
    installUiFixture();

    new ViewerUi(createUiCallbacks());
    const fileButton = document.getElementById('file-menu-button') as HTMLButtonElement;
    const openFileButton = document.getElementById('open-file-button') as HTMLButtonElement;

    fileButton.focus();
    fileButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));

    expectTopMenuOpen('file-menu-button', 'file-menu');
    expect(document.activeElement).toBe(openFileButton);

    openFileButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expectTopMenuClosed('file-menu-button', 'file-menu');
    expect(document.activeElement).toBe(fileButton);
  });

  it('focuses the settings dialog first, tabs to Theme and restores focus on Escape', () => {
    installUiFixture();

    new ViewerUi(createUiCallbacks());
    const settingsButton = document.getElementById('settings-dialog-button') as HTMLButtonElement;
    const settingsBackdrop = document.getElementById('settings-dialog-backdrop') as HTMLElement;
    const settingsDialog = document.getElementById('settings-dialog') as HTMLElement;
    const themeSelect = document.getElementById('theme-select') as HTMLSelectElement;
    const viewerBackgroundSelect = document.getElementById('viewer-background-select') as HTMLSelectElement;
    const editNameRulesButton = document.getElementById('channel-recognition-edit-name-rules-button') as HTMLButtonElement;
    const rgbRecognition = getRecognitionCheckbox('component.rgb');
    const xyzRecognition = getRecognitionCheckbox('component.xyz');
    const normalMapRecognition = getRecognitionCheckbox('normal.map');
    const depthMapRecognition = getRecognitionCheckbox('depth.map');
    const positionMapRecognition = getRecognitionCheckbox('position.map');
    const uvRecognition = getRecognitionCheckbox('component.uv');
    const spectralGroupingCheckbox = getRecognitionCheckbox('spectral.series');
    const scalarStokesRecognition = getRecognitionCheckbox('stokes.scalar');
    const rgbStokesRecognition = getRecognitionCheckbox('stokes.rgb');
    const spectralStokesRecognition = getRecognitionCheckbox('stokes.spectral');
    const scalarMuellerRecognition = getRecognitionCheckbox('mueller.scalar');
    const rgbMuellerRecognition = getRecognitionCheckbox('mueller.rgb');
    const alphaCompanionsRecognition = getRecognitionCheckbox('fallback.alphaCompanions');
    const stokesMaskCheckbox = document.getElementById('stokes-invalid-vector-mask-checkbox') as HTMLInputElement;
    const aolpEnabled = document.getElementById('stokes-default-aolp-enabled-checkbox') as HTMLInputElement;
    const aolpVmin = document.getElementById('stokes-default-aolp-vmin-input') as HTMLInputElement;
    const aolpVmax = document.getElementById('stokes-default-aolp-vmax-input') as HTMLInputElement;
    const aolpZeroCenter = document.getElementById('stokes-default-aolp-zero-center-checkbox') as HTMLInputElement;
    const aolpModulation = document.getElementById('stokes-default-aolp-modulation-checkbox') as HTMLInputElement;
    const aolpMode = document.getElementById('stokes-default-aolp-modulation-mode-select') as HTMLSelectElement;
    const degreeEnabled = document.getElementById('stokes-default-degree-enabled-checkbox') as HTMLInputElement;
    const degreeVmin = document.getElementById('stokes-default-degree-vmin-input') as HTMLInputElement;
    const degreeVmax = document.getElementById('stokes-default-degree-vmax-input') as HTMLInputElement;
    const degreeZeroCenter = document.getElementById('stokes-default-degree-zero-center-checkbox') as HTMLInputElement;
    const copEnabled = document.getElementById('stokes-default-cop-enabled-checkbox') as HTMLInputElement;
    const copVmin = document.getElementById('stokes-default-cop-vmin-input') as HTMLInputElement;
    const copVmax = document.getElementById('stokes-default-cop-vmax-input') as HTMLInputElement;
    const copZeroCenter = document.getElementById('stokes-default-cop-zero-center-checkbox') as HTMLInputElement;
    const copModulation = document.getElementById('stokes-default-cop-modulation-checkbox') as HTMLInputElement;
    const topEnabled = document.getElementById('stokes-default-top-enabled-checkbox') as HTMLInputElement;
    const topVmin = document.getElementById('stokes-default-top-vmin-input') as HTMLInputElement;
    const topVmax = document.getElementById('stokes-default-top-vmax-input') as HTMLInputElement;
    const topZeroCenter = document.getElementById('stokes-default-top-zero-center-checkbox') as HTMLInputElement;
    const topModulation = document.getElementById('stokes-default-top-modulation-checkbox') as HTMLInputElement;
    const normalizedEnabled = document.getElementById('stokes-default-normalized-enabled-checkbox') as HTMLInputElement;
    const normalizedVmin = document.getElementById('stokes-default-normalized-vmin-input') as HTMLInputElement;
    const normalizedVmax = document.getElementById('stokes-default-normalized-vmax-input') as HTMLInputElement;
    const normalizedZeroCenter = document.getElementById(
      'stokes-default-normalized-zero-center-checkbox'
    ) as HTMLInputElement;
    const autoExposurePercentileInput = document.getElementById(
      'auto-exposure-percentile-input'
    ) as HTMLInputElement;
    const imageLoadWorkersInput = document.getElementById('image-load-workers-input') as HTMLInputElement;
    const budgetModeInput = document.getElementById('display-cache-budget-mode-input') as HTMLSelectElement;
    const resetSettingsButton = document.getElementById('reset-settings-button') as HTMLButtonElement;
    const closeButton = document.getElementById('settings-dialog-close-button') as HTMLButtonElement;
    const focusableSettingsControls = Array.from(
      settingsDialog.querySelectorAll<HTMLElement>('button, input, select, textarea')
    ).filter((element) => !('disabled' in element && element.disabled));

    expect(focusableSettingsControls).toEqual([
      themeSelect,
      viewerBackgroundSelect,
      editNameRulesButton,
      rgbRecognition,
      xyzRecognition,
      normalMapRecognition,
      depthMapRecognition,
      positionMapRecognition,
      uvRecognition,
      spectralGroupingCheckbox,
      scalarStokesRecognition,
      rgbStokesRecognition,
      spectralStokesRecognition,
      scalarMuellerRecognition,
      rgbMuellerRecognition,
      alphaCompanionsRecognition,
      stokesMaskCheckbox,
      aolpEnabled,
      aolpVmin,
      aolpVmax,
      aolpZeroCenter,
      aolpModulation,
      aolpMode,
      degreeEnabled,
      degreeVmin,
      degreeVmax,
      degreeZeroCenter,
      copEnabled,
      copVmin,
      copVmax,
      copZeroCenter,
      copModulation,
      topEnabled,
      topVmin,
      topVmax,
      topZeroCenter,
      topModulation,
      normalizedEnabled,
      normalizedVmin,
      normalizedVmax,
      normalizedZeroCenter,
      document.getElementById('exposure-min-input'),
      document.getElementById('exposure-max-input'),
      autoExposurePercentileInput,
      imageLoadWorkersInput,
      budgetModeInput,
      resetSettingsButton,
      closeButton
    ]);

    const onThemeFocus = vi.fn();
    themeSelect.addEventListener('focus', onThemeFocus);
    settingsButton.focus();
    settingsButton.click();

    expect(settingsBackdrop.classList.contains('hidden')).toBe(false);
    expect(settingsButton.getAttribute('aria-expanded')).toBe('true');
    expect(onThemeFocus).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(settingsDialog);

    settingsDialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(document.activeElement).toBe(themeSelect);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(settingsBackdrop.classList.contains('hidden')).toBe(true);
    expect(settingsButton.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(settingsButton);
  });

  it('keeps export disabled until an image is active and blocks it during rgb-view loading', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    const exportButton = document.getElementById('export-image-button') as HTMLButtonElement;
    const exportScreenshotButton = document.getElementById('export-screenshot-button') as HTMLButtonElement;
    const appScreenshotButton = document.getElementById('app-screenshot-button') as HTMLButtonElement;

    expect(exportButton.disabled).toBe(true);
    expect(exportScreenshotButton.disabled).toBe(true);
    expect(appScreenshotButton.disabled).toBe(true);
    expect(appScreenshotButton.classList.contains('is-display-busy-disabled')).toBe(false);
    expect(appScreenshotButton.hasAttribute('aria-busy')).toBe(false);

    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });
    expect(exportButton.disabled).toBe(false);
    expect(exportScreenshotButton.disabled).toBe(false);
    expect(appScreenshotButton.disabled).toBe(false);
    expect(appScreenshotButton.classList.contains('is-display-busy-disabled')).toBe(false);
    expect(appScreenshotButton.hasAttribute('aria-busy')).toBe(false);

    ui.setRgbViewLoading(true);
    expect(exportButton.disabled).toBe(true);
    expect(exportScreenshotButton.disabled).toBe(true);
    expect(appScreenshotButton.disabled).toBe(true);
    expect(appScreenshotButton.classList.contains('is-display-busy-disabled')).toBe(true);
    expect(appScreenshotButton.getAttribute('aria-busy')).toBe('true');

    ui.setRgbViewLoading(false);
    expect(appScreenshotButton.disabled).toBe(false);
    expect(appScreenshotButton.classList.contains('is-display-busy-disabled')).toBe(false);
    expect(appScreenshotButton.hasAttribute('aria-busy')).toBe(false);

    ui.setExportTarget(null);
    expect(appScreenshotButton.disabled).toBe(true);
    expect(appScreenshotButton.classList.contains('is-display-busy-disabled')).toBe(false);
    expect(appScreenshotButton.hasAttribute('aria-busy')).toBe(false);
  });

  it('does not show the loading overlay while display selection is only busy', () => {
    vi.useFakeTimers();
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    const loadingOverlay = document.getElementById('loading-overlay') as HTMLDivElement;

    ui.setRgbViewLoading(true, false);
    vi.advanceTimersByTime(2000);

    expect(loadingOverlay.classList.contains('hidden')).toBe(true);
    expect(loadingOverlay.classList.contains('loading-overlay--subtle')).toBe(false);
    expect(loadingOverlay.classList.contains('loading-overlay--darkening')).toBe(false);
    expect(loadingOverlay.classList.contains('loading-overlay--message')).toBe(false);
  });

  it('keeps loaded image rows and image controls usable while more files are loading', () => {
    vi.useFakeTimers();
    installUiFixture();

    const onOpenedImageSelected = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onOpenedImageSelected }));
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'first.exr' },
      { id: 'session-2', label: 'second.exr' }
    ], 'session-1');

    ui.setLoading(true, false);
    vi.advanceTimersByTime(2000);

    const loadingOverlay = document.getElementById('loading-overlay') as HTMLDivElement;
    const galleryItems = Array.from(document.querySelectorAll<HTMLButtonElement>('#gallery-menu [data-gallery-id]'));
    expect(loadingOverlay.classList.contains('hidden')).toBe(true);
    expect((document.getElementById('open-file-button') as HTMLButtonElement).disabled).toBe(true);
    expect((document.getElementById('open-folder-button') as HTMLButtonElement).disabled).toBe(true);
    expect(galleryItems.map((item) => item.dataset.galleryId)).toEqual([
      'cbox-rgb',
      'beachball-multipart-0001',
      MIDDLEBURY_CHESS1_RGB_P_GALLERY_ID,
      ...POLY_HAVEN_GALLERY_IDS,
      ...KAIST_GALLERY_IDS,
      'polanalyser-avocado',
      'polanalyser-bean',
      'polanalyser-camera',
      'polanalyser-carps',
      'polanalyser-dragon',
      'polanalyser-fruits',
      'polanalyser-lp000',
      'polanalyser-lp045',
      'polanalyser-lp090',
      'polanalyser-lp135',
      'polanalyser-orange',
      'polanalyser-owl-spheres',
      'polanalyser-plastic',
      'polanalyser-spheres1',
      'polanalyser-spheres2',
      'polanalyser-spoons'
    ]);
    expect(galleryItems.every((item) => item.disabled)).toBe(true);
    expect((document.getElementById('display-control-heading') as HTMLHeadingElement).getAttribute('aria-disabled')).toBe('false');
    expect((document.getElementById('image-viewer-menu-item') as HTMLButtonElement).disabled).toBe(false);
    expect((document.getElementById('reload-all-opened-images-button') as HTMLButtonElement).disabled).toBe(true);
    expect((document.getElementById('close-all-opened-images-button') as HTMLButtonElement).disabled).toBe(true);

    const rows = Array.from(document.querySelectorAll<HTMLElement>('.opened-file-row'));
    expect(rows).toHaveLength(2);
    expect(rows[0]?.getAttribute('aria-disabled')).toBe('false');
    expect(rows[1]?.getAttribute('aria-disabled')).toBe('false');
    expect(Array.from(rows[0]?.querySelectorAll('button') ?? []).every((button) => button.disabled)).toBe(true);

    rows[1]?.click();

    expect(onOpenedImageSelected).toHaveBeenCalledWith('session-2');
  });

  it('keeps colormap export disabled until colormaps are available and allows it without an active image', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    const exportColormapButton = document.getElementById('export-colormap-button') as HTMLButtonElement;

    expect(exportColormapButton.disabled).toBe(true);

    ui.setColormapOptions([{ id: '0', label: 'Viridis' }], '0');
    expect(exportColormapButton.disabled).toBe(false);

    ui.setRgbViewLoading(true);
    expect(exportColormapButton.disabled).toBe(false);
  });

  it('closes the file menu and dispatches open-folder clicks', () => {
    installUiFixture();

    const onOpenFolderClick = vi.fn();
    new ViewerUi(createUiCallbacks({ onOpenFolderClick }));
    const fileButton = document.getElementById('file-menu-button') as HTMLButtonElement;
    const openFolderButton = document.getElementById('open-folder-button') as HTMLButtonElement;

    fileButton.click();
    expectTopMenuOpen('file-menu-button', 'file-menu');

    openFolderButton.click();

    expect(onOpenFolderClick).toHaveBeenCalledTimes(1);
    expectTopMenuClosed('file-menu-button', 'file-menu');
  });

  it('forwards folder input selections and clears the input value', () => {
    installUiFixture();

    const onFolderSelected = vi.fn();
    new ViewerUi(createUiCallbacks({ onFolderSelected }));
    const folderInput = document.getElementById('folder-input') as HTMLInputElement;
    const beautyFile = new File(['beauty'], 'beauty.exr', { type: 'image/exr' });
    const albedoFile = new File(['albedo'], 'albedo.exr', { type: 'image/exr' });

    Object.defineProperty(beautyFile, 'webkitRelativePath', {
      configurable: true,
      value: 'shot/beauty.exr'
    });
    Object.defineProperty(albedoFile, 'webkitRelativePath', {
      configurable: true,
      value: 'shot/aovs/albedo.exr'
    });
    Object.defineProperty(folderInput, 'files', {
      configurable: true,
      value: createFileList([beautyFile, albedoFile])
    });
    Object.defineProperty(folderInput, 'value', {
      configurable: true,
      writable: true,
      value: 'selected-folder'
    });

    folderInput.dispatchEvent(new Event('change', { bubbles: true }));

    expect(onFolderSelected).toHaveBeenCalledWith([beautyFile, albedoFile]);
    expect(folderInput.value).toBe('');
  });

  it('asks for confirmation before forwarding over-limit folder input selections', async () => {
    installUiFixture();

    const onFolderSelected = vi.fn();
    new ViewerUi(createUiCallbacks({ onFolderSelected }));
    const folderInput = document.getElementById('folder-input') as HTMLInputElement;
    const files = Array.from({ length: 251 }, (_value, index) => {
      const file = new File(['x'], `${index}.exr`, { type: 'image/exr' });
      Object.defineProperty(file, 'webkitRelativePath', {
        configurable: true,
        value: `shot/${index}.exr`
      });
      return file;
    });

    Object.defineProperty(folderInput, 'files', {
      configurable: true,
      value: createFileList(files)
    });
    folderInput.dispatchEvent(new Event('change', { bubbles: true }));

    const dialogBackdrop = document.getElementById('folder-load-dialog-backdrop') as HTMLDivElement;
    expect(dialogBackdrop.classList.contains('hidden')).toBe(false);
    expect(onFolderSelected).not.toHaveBeenCalled();

    (document.getElementById('folder-load-dialog-submit-button') as HTMLButtonElement).click();
    await flushMicrotasks();

    expect(dialogBackdrop.classList.contains('hidden')).toBe(true);
    expect(onFolderSelected).toHaveBeenCalledWith(files, { overrideLimits: true });
  });

  it('cancels over-limit folder input selections from the confirmation dialog', async () => {
    installUiFixture();

    const onFolderSelected = vi.fn();
    new ViewerUi(createUiCallbacks({ onFolderSelected }));
    const folderInput = document.getElementById('folder-input') as HTMLInputElement;
    const files = Array.from({ length: 251 }, (_value, index) => {
      return new File(['x'], `${index}.exr`, { type: 'image/exr' });
    });

    Object.defineProperty(folderInput, 'files', {
      configurable: true,
      value: createFileList(files)
    });
    folderInput.dispatchEvent(new Event('change', { bubbles: true }));

    (document.getElementById('folder-load-dialog-cancel-button') as HTMLButtonElement).click();
    await flushMicrotasks();

    expect(onFolderSelected).not.toHaveBeenCalled();
  });

  it('disables open-folder while loading, matching open-file behavior', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    const openFileButton = document.getElementById('open-file-button') as HTMLButtonElement;
    const openFolderButton = document.getElementById('open-folder-button') as HTMLButtonElement;

    expect(openFileButton.disabled).toBe(false);
    expect(openFolderButton.disabled).toBe(false);

    ui.setLoading(true);

    expect(openFileButton.disabled).toBe(true);
    expect(openFolderButton.disabled).toBe(true);

    ui.setLoading(false);

    expect(openFileButton.disabled).toBe(false);
    expect(openFolderButton.disabled).toBe(false);
  });

  it('opens export dialog with defaults and normalizes the filename', async () => {
    installUiFixture();

    const onExportImage = vi.fn(async () => undefined);
    const ui = new ViewerUi(createUiCallbacks({ onExportImage }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    const exportButton = document.getElementById('export-image-button') as HTMLButtonElement;
    const dialogBackdrop = document.getElementById('export-dialog-backdrop') as HTMLDivElement;
    const filenameInput = document.getElementById('export-filename-input') as HTMLInputElement;
    const compressionInput = document.getElementById('export-compression-input') as HTMLInputElement;
    const metadataField = document.getElementById('export-reproduction-metadata-field') as HTMLElement;
    const error = document.getElementById('export-dialog-error') as HTMLElement;
    const submitButton = document.getElementById('export-dialog-submit-button') as HTMLButtonElement;

    exportButton.click();

    expect(dialogBackdrop.classList.contains('hidden')).toBe(false);
    expect(filenameInput.value).toBe('image.png');
    expect(compressionInput.value).toBe('9');
    expect(metadataField.classList.contains('hidden')).toBe(true);

    filenameInput.value = 'graded-output';
    compressionInput.value = '10';
    submitButton.click();
    await flushMicrotasks();

    expect(error.textContent).toBe('PNG compression must be an integer from 0 to 9.');
    expect(onExportImage).not.toHaveBeenCalled();

    compressionInput.value = '5';
    submitButton.click();
    await flushMicrotasks();

    expect(onExportImage).toHaveBeenCalledWith(
      {
        filename: 'graded-output.png',
        format: 'png',
        pngCompressionLevel: 5
      },
      expect.any(Function)
    );
    expect(dialogBackdrop.classList.contains('hidden')).toBe(true);
  });

  it('opens the export dialog with the Ctrl+S shortcut and prevents browser save', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    const event = new KeyboardEvent('keydown', {
      key: 's',
      ctrlKey: true,
      bubbles: true,
      cancelable: true
    });
    document.body.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect((document.getElementById('export-dialog-backdrop') as HTMLDivElement).classList.contains('hidden')).toBe(false);
    expect((document.getElementById('export-filename-input') as HTMLInputElement).value).toBe('image.png');
  });

  it('opens the export dialog with the Cmd+S shortcut', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    document.body.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'S',
      metaKey: true,
      bubbles: true,
      cancelable: true
    }));

    expect((document.getElementById('export-dialog-backdrop') as HTMLDivElement).classList.contains('hidden')).toBe(false);
  });

  it('opens the viewer context menu on right-click and copies the image', async () => {
    installUiFixture();

    const onCopyImageToClipboard = vi.fn(async () => undefined);
    const ui = new ViewerUi(createUiCallbacks({ onCopyImageToClipboard }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');

    const viewerContainer = document.getElementById('viewer-container') as HTMLElement;
    const contextMenu = document.getElementById('viewer-context-menu') as HTMLDivElement;
    const copyButton = document.getElementById('viewer-context-copy-image-button') as HTMLButtonElement;
    mockDomRect(viewerContainer, {
      top: 10,
      bottom: 210,
      height: 200,
      left: 20,
      width: 300
    });
    mockDomRect(contextMenu, {
      top: 0,
      bottom: 36,
      height: 36,
      width: 120
    });

    const event = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 50,
      clientY: 60
    });

    expect(viewerContainer.dispatchEvent(event)).toBe(false);
    expect(event.defaultPrevented).toBe(true);
    expect(contextMenu.classList.contains('hidden')).toBe(false);
    expect(contextMenu.style.left).toBe('30px');
    expect(contextMenu.style.top).toBe('50px');
    expect(document.activeElement).toBe(copyButton);

    copyButton.click();
    await flushMicrotasks();

    expect(onCopyImageToClipboard).toHaveBeenCalledTimes(1);
    expect(onCopyImageToClipboard).toHaveBeenCalledWith(1);
    expect(contextMenu.classList.contains('hidden')).toBe(true);
  });

  it('offers scaled copy-image actions in the viewer context menu', async () => {
    installUiFixture();

    const onCopyImageToClipboard = vi.fn(async () => undefined);
    const ui = new ViewerUi(createUiCallbacks({ onCopyImageToClipboard }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');

    const viewerContainer = document.getElementById('viewer-container') as HTMLElement;
    const contextMenu = document.getElementById('viewer-context-menu') as HTMLDivElement;
    const buttons = Array.from(
      contextMenu.querySelectorAll<HTMLButtonElement>('[data-copy-image-scale]')
    );

    viewerContainer.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 50,
      clientY: 60
    }));

    expect(buttons.map((button) => ({
      action: button.querySelector('.viewer-context-copy-image-action')?.textContent,
      size: button.querySelector('.viewer-context-copy-image-size')?.textContent
    }))).toEqual([
      { action: 'Copy Image ×1', size: '(200 × 100)' },
      { action: 'Copy Image ×4', size: '(800 × 400)' },
      { action: 'Copy Image ×2', size: '(400 × 200)' },
      { action: 'Copy Image ×0.5', size: '(100 × 50)' },
      { action: 'Copy Image ×0.25', size: '(50 × 25)' }
    ]);
    expect(buttons.map((button) => button.classList.contains('viewer-context-copy-image-item')))
      .toEqual([true, true, true, true, true]);

    for (const button of buttons) {
      viewerContainer.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 50,
        clientY: 60
      }));
      button.click();
    }
    await flushMicrotasks();

    expect(onCopyImageToClipboard.mock.calls).toEqual([
      [1],
      [4],
      [2],
      [0.5],
      [0.25]
    ]);
  });

  it('leaves the browser context menu alone when no image is active', () => {
    installUiFixture();

    const onCopyImageToClipboard = vi.fn(async () => undefined);
    new ViewerUi(createUiCallbacks({ onCopyImageToClipboard }));

    const viewerContainer = document.getElementById('viewer-container') as HTMLElement;
    const contextMenu = document.getElementById('viewer-context-menu') as HTMLDivElement;
    const event = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 50,
      clientY: 60
    });

    expect(viewerContainer.dispatchEvent(event)).toBe(true);
    expect(event.defaultPrevented).toBe(false);
    expect(contextMenu.classList.contains('hidden')).toBe(true);
    expect(onCopyImageToClipboard).not.toHaveBeenCalled();
  });

  it('closes the viewer context menu on outside click and Escape', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');

    const viewerContainer = document.getElementById('viewer-container') as HTMLElement;
    const contextMenu = document.getElementById('viewer-context-menu') as HTMLDivElement;
    const openContextMenu = () => {
      viewerContainer.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 50,
        clientY: 60
      }));
    };

    openContextMenu();
    expect(contextMenu.classList.contains('hidden')).toBe(false);

    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(contextMenu.classList.contains('hidden')).toBe(true);

    openContextMenu();
    expect(contextMenu.classList.contains('hidden')).toBe(false);
    const escape = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true
    });
    document.dispatchEvent(escape);

    expect(escape.defaultPrevented).toBe(true);
    expect(contextMenu.classList.contains('hidden')).toBe(true);
  });

  it('opens the export dialog with the save shortcut while focus is in an editable control', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    const input = document.createElement('input');
    document.body.append(input);
    input.focus();

    const event = new KeyboardEvent('keydown', {
      key: 's',
      ctrlKey: true,
      bubbles: true,
      cancelable: true
    });
    input.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect((document.getElementById('export-dialog-backdrop') as HTMLDivElement).classList.contains('hidden')).toBe(false);
  });

  it('prevents browser save but does not open export when export is disabled', () => {
    installUiFixture();

    new ViewerUi(createUiCallbacks());

    const event = new KeyboardEvent('keydown', {
      key: 's',
      ctrlKey: true,
      bubbles: true,
      cancelable: true
    });
    document.body.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect((document.getElementById('export-dialog-backdrop') as HTMLDivElement).classList.contains('hidden')).toBe(true);
  });

  it('prevents browser save but does not open export while a modal dialog is open', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    const settingsBackdrop = document.getElementById('settings-dialog-backdrop') as HTMLDivElement;
    (document.getElementById('settings-dialog-button') as HTMLButtonElement).click();
    expect(settingsBackdrop.classList.contains('hidden')).toBe(false);

    const event = new KeyboardEvent('keydown', {
      key: 's',
      ctrlKey: true,
      bubbles: true,
      cancelable: true
    });
    document.body.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(settingsBackdrop.classList.contains('hidden')).toBe(false);
    expect((document.getElementById('export-dialog-backdrop') as HTMLDivElement).classList.contains('hidden')).toBe(true);
  });

  it('requests and renders an image export preview when the dialog opens', async () => {
    installUiFixture();

    const onResolveExportImagePreview = vi.fn<(
      _request: unknown,
      _signal: AbortSignal
    ) => Promise<ReturnType<typeof createPreviewPixels>>>(async () => createPreviewPixels(32, 16));
    const ui = new ViewerUi(createUiCallbacks({ onResolveExportImagePreview }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    const exportButton = document.getElementById('export-image-button') as HTMLButtonElement;
    const dialogBackdrop = document.getElementById('export-dialog-backdrop') as HTMLDivElement;
    const previewCanvas = document.getElementById('export-preview-canvas') as HTMLCanvasElement;
    const previewStatus = document.getElementById('export-preview-status') as HTMLElement;

    exportButton.click();
    await flushMicrotasks();

    expect(dialogBackdrop.classList.contains('hidden')).toBe(false);
    expect(onResolveExportImagePreview).toHaveBeenCalledWith({ mode: 'image' }, expect.any(AbortSignal));
    expect(previewCanvas.classList.contains('hidden')).toBe(false);
    expect(previewCanvas.width).toBe(32);
    expect(previewCanvas.height).toBe(16);
    expect(previewStatus.classList.contains('hidden')).toBe(true);
  });

  it('shows image preview failures inline without submitting export', async () => {
    installUiFixture();

    const onExportImage = vi.fn(async () => undefined);
    const onResolveExportImagePreview = vi.fn(async () => {
      throw new Error('Preview unavailable');
    });
    const ui = new ViewerUi(createUiCallbacks({ onExportImage, onResolveExportImagePreview }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    const exportButton = document.getElementById('export-image-button') as HTMLButtonElement;
    const previewCanvas = document.getElementById('export-preview-canvas') as HTMLCanvasElement;
    const previewStatus = document.getElementById('export-preview-status') as HTMLElement;
    const submitError = document.getElementById('export-dialog-error') as HTMLElement;

    exportButton.click();
    await flushMicrotasks();

    expect(previewCanvas.classList.contains('hidden')).toBe(true);
    expect(previewStatus.textContent).toBe('Preview unavailable');
    expect(submitError.classList.contains('hidden')).toBe(true);
    expect(onExportImage).not.toHaveBeenCalled();
  });

  it('aborts pending image previews on close and ignores stale responses after reopen', async () => {
    installUiFixture();

    const firstPreview = createDeferred<ReturnType<typeof createPreviewPixels>>();
    const secondPreview = createDeferred<ReturnType<typeof createPreviewPixels>>();
    const onResolveExportImagePreview = vi
      .fn<(_: unknown, _signal: AbortSignal) => Promise<ReturnType<typeof createPreviewPixels>>>()
      .mockReturnValueOnce(firstPreview.promise)
      .mockReturnValueOnce(secondPreview.promise);
    const ui = new ViewerUi(createUiCallbacks({ onResolveExportImagePreview }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    const exportButton = document.getElementById('export-image-button') as HTMLButtonElement;
    const cancelButton = document.getElementById('export-dialog-cancel-button') as HTMLButtonElement;
    const dialogBackdrop = document.getElementById('export-dialog-backdrop') as HTMLDivElement;
    const previewCanvas = document.getElementById('export-preview-canvas') as HTMLCanvasElement;
    const previewStatus = document.getElementById('export-preview-status') as HTMLElement;

    exportButton.click();
    await flushMicrotasks();

    const initialSignal = onResolveExportImagePreview.mock.calls[0]?.[1] as AbortSignal;
    cancelButton.click();
    await flushMicrotasks();

    expect(initialSignal.aborted).toBe(true);
    expect(dialogBackdrop.classList.contains('hidden')).toBe(true);
    expect(previewCanvas.classList.contains('hidden')).toBe(true);
    expect(previewStatus.classList.contains('hidden')).toBe(true);

    exportButton.click();
    await flushMicrotasks();
    firstPreview.resolve(createPreviewPixels(10, 5));
    await flushMicrotasks();

    expect(previewCanvas.classList.contains('hidden')).toBe(true);
    expect(previewStatus.textContent).toBe('Loading preview...');

    secondPreview.resolve(createPreviewPixels(20, 10));
    await flushMicrotasks();

    expect(onResolveExportImagePreview).toHaveBeenCalledTimes(2);
    expect(previewCanvas.classList.contains('hidden')).toBe(false);
    expect(previewCanvas.width).toBe(20);
    expect(previewCanvas.height).toBe(10);
    expect(previewStatus.classList.contains('hidden')).toBe(true);
  });

  it('keeps the export dialog open while the export callback is pending and shows failures inline', async () => {
    installUiFixture();

    const deferred = createDeferred<void>();
    const onExportImage = vi
      .fn<(_: unknown) => Promise<void>>()
      .mockReturnValueOnce(deferred.promise)
      .mockRejectedValueOnce(new Error('Encode failed'));
    const ui = new ViewerUi(createUiCallbacks({ onExportImage }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    const exportButton = document.getElementById('export-image-button') as HTMLButtonElement;
    const dialogBackdrop = document.getElementById('export-dialog-backdrop') as HTMLDivElement;
    const submitButton = document.getElementById('export-dialog-submit-button') as HTMLButtonElement;
    const cancelButton = document.getElementById('export-dialog-cancel-button') as HTMLButtonElement;
    const error = document.getElementById('export-dialog-error') as HTMLElement;

    exportButton.click();
    submitButton.click();
    await flushMicrotasks();

    expect(submitButton.disabled).toBe(true);
    expect(cancelButton.disabled).toBe(true);
    expect(submitButton.textContent).toBe('Exporting...');

    deferred.resolve();
    await flushMicrotasks();
    expect(dialogBackdrop.classList.contains('hidden')).toBe(true);

    exportButton.click();
    submitButton.click();
    await flushMicrotasks();

    expect(dialogBackdrop.classList.contains('hidden')).toBe(false);
    expect(error.textContent).toBe('Encode failed');
    expect(error.classList.contains('hidden')).toBe(false);
    expect(submitButton.disabled).toBe(false);
    expect(cancelButton.disabled).toBe(false);
  });

  it('shows delayed indeterminate progress for pending single image exports without flashing for quick exports', async () => {
    vi.useFakeTimers();
    installUiFixture();

    const pendingExport = createDeferred<void>();
    const onExportImage = vi
      .fn<(_: unknown, onProgress?: (update: {
        completed: number;
        total: number;
        stage: 'preparing' | 'rendering' | 'encoding' | 'packaging';
        indeterminate?: boolean;
      }) => void) => Promise<void>>()
      .mockResolvedValueOnce(undefined)
      .mockImplementationOnce((_request, onProgress) => {
        onProgress?.({
          completed: 0,
          total: 1,
          stage: 'rendering',
          indeterminate: true
        });
        return pendingExport.promise;
      });
    const ui = new ViewerUi(createUiCallbacks({ onExportImage }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    const exportButton = document.getElementById('export-image-button') as HTMLButtonElement;
    const submitButton = document.getElementById('export-dialog-submit-button') as HTMLButtonElement;
    const progress = document.getElementById('export-progress') as HTMLDivElement;
    const progressBar = document.getElementById('export-progress-bar') as HTMLProgressElement;
    const progressLabel = document.getElementById('export-progress-label') as HTMLElement;

    exportButton.click();
    submitButton.click();
    await flushMicrotasks();
    vi.advanceTimersByTime(300);
    await flushMicrotasks();

    expect(progress.classList.contains('hidden')).toBe(true);

    exportButton.click();
    submitButton.click();
    await flushMicrotasks();

    vi.advanceTimersByTime(299);
    expect(progress.classList.contains('hidden')).toBe(true);

    vi.advanceTimersByTime(1);
    expect(progress.classList.contains('hidden')).toBe(false);
    expect(progressBar.hasAttribute('value')).toBe(false);
    expect(progressLabel.textContent).toBe('Rendering image...');

    pendingExport.resolve();
    await flushMicrotasks();

    expect(progress.classList.contains('hidden')).toBe(true);
  });

  it('exports an aspect-locked screenshot selection from the viewer overlay', async () => {
    installUiFixture();

    const onExportImage = vi.fn(async () => undefined);
    const onResolveExportImagePreview = vi.fn<(
      _request: unknown,
      _signal: AbortSignal
    ) => Promise<ReturnType<typeof createPreviewPixels>>>(async () => createPreviewPixels(32, 16));
    const ui = new ViewerUi(createUiCallbacks({ onExportImage, onResolveExportImagePreview }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    const viewerContainer = document.getElementById('viewer-container') as HTMLElement;
    mockDomRect(viewerContainer, { top: 0, bottom: 100, height: 100, width: 200 });

    const screenshotButton = document.getElementById('export-screenshot-button') as HTMLButtonElement;
    const overlay = document.getElementById('screenshot-selection-overlay') as HTMLDivElement;
    const selectionBox = document.getElementById('screenshot-selection-box') as HTMLDivElement;
    const selectionSize = document.getElementById('screenshot-selection-size') as HTMLDivElement;
    const overlayExportButton = document.getElementById('screenshot-selection-export-button') as HTMLButtonElement;
    const dialogBackdrop = document.getElementById('export-dialog-backdrop') as HTMLDivElement;
    const filenameInput = document.getElementById('export-filename-input') as HTMLInputElement;
    const sizeField = document.getElementById('export-size-field') as HTMLDivElement;
    const widthInput = document.getElementById('export-width-input') as HTMLInputElement;
    const heightInput = document.getElementById('export-height-input') as HTMLInputElement;
    const metadataField = document.getElementById('export-reproduction-metadata-field') as HTMLElement;
    const metadataCheckbox = document.getElementById('export-reproduction-metadata-checkbox') as HTMLInputElement;
    const dialogCancelButton = document.getElementById('export-dialog-cancel-button') as HTMLButtonElement;
    const submitButton = document.getElementById('export-dialog-submit-button') as HTMLButtonElement;

    screenshotButton.click();

    expect(overlay.classList.contains('hidden')).toBe(false);
    expect(selectionBox.style.left).toBe('30px');
    expect(selectionBox.style.top).toBe('15px');
    expect(selectionBox.style.width).toBe('140px');
    expect(selectionBox.style.height).toBe('70px');
    expect(selectionSize.classList.contains('hidden')).toBe(true);

    ui.setScreenshotSelectionResizeActive(true);
    ui.setScreenshotSelectionRect({ x: 30, y: 15, width: 92, height: 46 });

    expect(selectionSize.classList.contains('hidden')).toBe(false);
    expect(selectionSize.textContent).toBe('92 x 46');

    ui.setScreenshotSelectionResizeActive(false);

    expect(selectionSize.classList.contains('hidden')).toBe(true);
    ui.setScreenshotSelectionRect({ x: 30, y: 15, width: 140, height: 70 });

    overlayExportButton.click();
    await flushMicrotasks();

    expect(dialogBackdrop.classList.contains('hidden')).toBe(false);
    expect(filenameInput.value).toBe('image-screenshot.png');
    expect(sizeField.classList.contains('hidden')).toBe(false);
    expect(metadataField.classList.contains('hidden')).toBe(false);
    expect(metadataCheckbox.checked).toBe(false);
    expect(widthInput.value).toBe('140');
    expect(heightInput.value).toBe('70');
    expect(onResolveExportImagePreview).toHaveBeenCalledWith({
      mode: 'screenshot',
      coordinateSpace: 'image',
      imageRect: { x: 30, y: 15, width: 140, height: 70 },
      outputWidth: 140,
      outputHeight: 70
    }, expect.any(AbortSignal));

    widthInput.value = '280';
    widthInput.dispatchEvent(new Event('input', { bubbles: true }));
    expect(heightInput.value).toBe('140');
    const sourceLocation = document.getElementById('export-source-location-checkbox') as HTMLInputElement;
    const subtitle = document.getElementById('export-dialog-subtitle') as HTMLElement;
    expect(document.getElementById('export-format-select')).toBeNull();
    expect(sourceLocation.closest('label')?.classList.contains('hidden')).toBe(true);
    metadataCheckbox.click();
    expect(sourceLocation.closest('label')?.classList.contains('hidden')).toBe(false);
    expect(sourceLocation.checked).toBe(false);
    expect(filenameInput.value).toBe('image-screenshot.zip');
    expect(document.getElementById('export-filename-field-label')?.textContent).toBe('Archive');
    expect(subtitle.textContent).toMatch(/ZIP.*PNG.*JSON/);
    sourceLocation.click();
    filenameInput.value = 'edited.zip';
    metadataCheckbox.click();
    expect(filenameInput.value).toBe('edited.png');
    expect(sourceLocation.checked).toBe(false);
    expect(subtitle.textContent).not.toContain('ZIP');
    metadataCheckbox.click();
    expect(filenameInput.value).toBe('edited.zip');

    submitButton.click();
    await flushMicrotasks();

    expect(onExportImage).toHaveBeenCalledWith(
      {
        filename: 'edited.png',
        format: 'png',
        pngCompressionLevel: 9,
        mode: 'screenshot',
        coordinateSpace: 'image',
        imageRect: { x: 30, y: 15, width: 140, height: 70 },
        outputWidth: 280,
        outputHeight: 140,
        includeReproductionMetadata: true
      },
      expect.any(Function)
    );
    expect(overlay.classList.contains('hidden')).toBe(true);
    expect(dialogBackdrop.classList.contains('hidden')).toBe(true);

    screenshotButton.click();

    expect(overlay.classList.contains('hidden')).toBe(false);
    expect(selectionBox.style.left).toBe('30px');
    expect(selectionBox.style.top).toBe('15px');
    expect(selectionBox.style.width).toBe('140px');
    expect(selectionBox.style.height).toBe('70px');

    ui.setScreenshotSelectionRect({ x: 40, y: 20, width: 140, height: 70 });

    expect(selectionBox.style.left).toBe('40px');
    expect(selectionBox.style.top).toBe('20px');
    expect(selectionBox.style.width).toBe('140px');
    expect(selectionBox.style.height).toBe('70px');

    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'image.exr' },
      { id: 'session-2', label: 'second.exr' }
    ], 'session-2');
    ui.setExportTarget({ filename: 'second.png' });

    expect(overlay.classList.contains('hidden')).toBe(false);
    expect(selectionBox.style.left).toBe('40px');
    expect(selectionBox.style.top).toBe('20px');
    expect(selectionBox.style.width).toBe('140px');
    expect(selectionBox.style.height).toBe('70px');

    const channelNames = ['Y', 'A'];
    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelMono',
      channel: 'Y',
      alpha: null
    }, buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: null
    })));

    expect(overlay.classList.contains('hidden')).toBe(false);
    expect(selectionBox.style.left).toBe('40px');
    expect(selectionBox.style.top).toBe('20px');
    expect(selectionBox.style.width).toBe('140px');
    expect(selectionBox.style.height).toBe('70px');

    overlayExportButton.click();
    await flushMicrotasks();

    expect(dialogBackdrop.classList.contains('hidden')).toBe(false);
    expect(filenameInput.value).toBe('second-screenshot.png');
    expect(widthInput.value).toBe('280');
    expect(heightInput.value).toBe('140');
    expect(onResolveExportImagePreview).toHaveBeenLastCalledWith({
      mode: 'screenshot',
      coordinateSpace: 'image',
      imageRect: { x: 40, y: 20, width: 140, height: 70 },
      outputWidth: 280,
      outputHeight: 140
    }, expect.any(AbortSignal));

    dialogCancelButton.click();
    expect(overlay.classList.contains('hidden')).toBe(true);

    screenshotButton.click();
    expect(overlay.classList.contains('hidden')).toBe(false);
    expect(selectionBox.style.left).toBe('40px');
    expect(selectionBox.style.top).toBe('20px');
    expect(selectionBox.style.width).toBe('140px');
    expect(selectionBox.style.height).toBe('70px');

    overlayExportButton.click();
    await flushMicrotasks();

    expect(widthInput.value).toBe('280');
    expect(heightInput.value).toBe('140');
    expect(onResolveExportImagePreview).toHaveBeenLastCalledWith({
      mode: 'screenshot',
      coordinateSpace: 'image',
      imageRect: { x: 40, y: 20, width: 140, height: 70 },
      outputWidth: 280,
      outputHeight: 140
    }, expect.any(AbortSignal));

    dialogCancelButton.click();
    screenshotButton.click();
    ui.setScreenshotSelectionRect({ x: 40, y: 20, width: 120, height: 60 });

    expect(selectionBox.style.left).toBe('40px');
    expect(selectionBox.style.top).toBe('20px');
    expect(selectionBox.style.width).toBe('120px');
    expect(selectionBox.style.height).toBe('60px');

    overlayExportButton.click();
    await flushMicrotasks();

    expect(widthInput.value).toBe('120');
    expect(heightInput.value).toBe('60');
    expect(onResolveExportImagePreview).toHaveBeenLastCalledWith({
      mode: 'screenshot',
      coordinateSpace: 'image',
      imageRect: { x: 40, y: 20, width: 120, height: 60 },
      outputWidth: 120,
      outputHeight: 60
    }, expect.any(AbortSignal));

    dialogCancelButton.click();
  });

  it('keeps image screenshot selections anchored to source pixels after a viewer resize', async () => {
    installUiFixture();

    const onResolveExportImagePreview = vi.fn(async () => createPreviewPixels(32, 16));
    const ui = new ViewerUi(createUiCallbacks({ onResolveExportImagePreview }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    const viewerContainer = document.getElementById('viewer-container') as HTMLElement;
    mockDomRect(viewerContainer, { top: 0, bottom: 100, height: 100, width: 200 });

    const selectionBox = document.getElementById('screenshot-selection-box') as HTMLDivElement;
    const widthInput = document.getElementById('export-width-input') as HTMLInputElement;
    const heightInput = document.getElementById('export-height-input') as HTMLInputElement;

    (document.getElementById('export-screenshot-button') as HTMLButtonElement).click();
    ui.setScreenshotSelectionRect({ x: 40, y: 20, width: 120, height: 60 });

    mockDomRect(viewerContainer, { top: 0, bottom: 150, height: 150, width: 300 });
    ui.setViewerViewportRect({ left: 0, top: 0, width: 300, height: 150 });

    expect(selectionBox.style.left).toBe('90px');
    expect(selectionBox.style.top).toBe('45px');
    expect(selectionBox.style.width).toBe('120px');
    expect(selectionBox.style.height).toBe('60px');

    (document.getElementById('screenshot-selection-export-button') as HTMLButtonElement).click();
    await flushMicrotasks();

    expect(widthInput.value).toBe('120');
    expect(heightInput.value).toBe('60');
    expect(onResolveExportImagePreview).toHaveBeenLastCalledWith({
      mode: 'screenshot',
      coordinateSpace: 'image',
      imageRect: { x: 40, y: 20, width: 120, height: 60 },
      outputWidth: 120,
      outputHeight: 60
    }, expect.any(AbortSignal));

    (document.getElementById('export-dialog-cancel-button') as HTMLButtonElement).click();
    ui.dispose();
  });

  it('keeps panorama screenshot selections anchored to projection coordinates after a viewer resize', async () => {
    installUiFixture();

    const onResolveExportImagePreview = vi.fn(async () => createPreviewPixels(32, 16));
    const ui = new ViewerUi(createUiCallbacks({
      getScreenshotSelectionContext: () => ({
        viewerMode: 'panorama' as const,
        view: {
          zoom: 1,
          panX: 100,
          panY: 50,
          panoramaYawDeg: 0,
          panoramaPitchDeg: 0,
          panoramaHfovDeg: 90
        },
        imageSize: { width: 200, height: 100 }
      }),
      onResolveExportImagePreview
    }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    const viewerContainer = document.getElementById('viewer-container') as HTMLElement;
    mockDomRect(viewerContainer, { top: 0, bottom: 200, height: 200, width: 400 });

    const selectionBox = document.getElementById('screenshot-selection-box') as HTMLDivElement;
    const widthInput = document.getElementById('export-width-input') as HTMLInputElement;
    const heightInput = document.getElementById('export-height-input') as HTMLInputElement;

    (document.getElementById('export-screenshot-button') as HTMLButtonElement).click();
    ui.setScreenshotSelectionRect({ x: 150, y: 70, width: 100, height: 60 });

    mockDomRect(viewerContainer, { top: 0, bottom: 300, height: 300, width: 600 });
    ui.setViewerViewportRect({ left: 0, top: 0, width: 600, height: 300 });

    expect(selectionBox.style.left).toBe('225px');
    expect(selectionBox.style.top).toBe('105px');
    expect(selectionBox.style.width).toBe('150px');
    expect(selectionBox.style.height).toBe('90px');

    (document.getElementById('screenshot-selection-export-button') as HTMLButtonElement).click();
    await flushMicrotasks();

    expect(widthInput.value).toBe('150');
    expect(heightInput.value).toBe('90');
    expect(onResolveExportImagePreview).toHaveBeenLastCalledWith({
      mode: 'screenshot',
      coordinateSpace: 'viewport',
      rect: { x: 225, y: 105, width: 150, height: 90 },
      sourceViewport: { width: 600, height: 300 },
      outputWidth: 150,
      outputHeight: 90
    }, expect.any(AbortSignal));

    (document.getElementById('export-dialog-cancel-button') as HTMLButtonElement).click();
    ui.dispose();
  });

  it('fits screenshot selection to the current visible image bounds', () => {
    installUiFixture();

    const getScreenshotFitRect = vi.fn(() => ({ x: 20, y: 10, width: 150, height: 72 }));
    const ui = new ViewerUi(createUiCallbacks({ getScreenshotFitRect }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    const viewerContainer = document.getElementById('viewer-container') as HTMLElement;
    mockDomRect(viewerContainer, { top: 0, bottom: 120, height: 120, width: 220 });

    const screenshotButton = document.getElementById('export-screenshot-button') as HTMLButtonElement;
    const fitButton = document.getElementById('screenshot-selection-fit-button') as HTMLButtonElement;
    const overlay = document.getElementById('screenshot-selection-overlay') as HTMLDivElement;
    const selectionBox = document.getElementById('screenshot-selection-box') as HTMLDivElement;

    screenshotButton.click();
    ui.setScreenshotSelectionRect({ x: 30, y: 20, width: 80, height: 50 });
    fitButton.click();

    expect(getScreenshotFitRect).toHaveBeenCalledTimes(1);
    expect(overlay.classList.contains('hidden')).toBe(false);
    expect(selectionBox.style.left).toBe('20px');
    expect(selectionBox.style.top).toBe('10px');
    expect(selectionBox.style.width).toBe('150px');
    expect(selectionBox.style.height).toBe('72px');

    ui.cancelScreenshotSelection();
  });

  it('fits screenshot selection to clipped visible image bounds', () => {
    installUiFixture();

    const getScreenshotFitRect = vi.fn(() => ({ x: 0, y: 18, width: 96, height: 82 }));
    const ui = new ViewerUi(createUiCallbacks({ getScreenshotFitRect }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    const viewerContainer = document.getElementById('viewer-container') as HTMLElement;
    mockDomRect(viewerContainer, { top: 0, bottom: 100, height: 100, width: 160 });

    const screenshotButton = document.getElementById('export-screenshot-button') as HTMLButtonElement;
    const fitButton = document.getElementById('screenshot-selection-fit-button') as HTMLButtonElement;
    const selectionBox = document.getElementById('screenshot-selection-box') as HTMLDivElement;

    screenshotButton.click();
    fitButton.click();

    expect(selectionBox.style.left).toBe('0px');
    expect(selectionBox.style.top).toBe('18px');
    expect(selectionBox.style.width).toBe('96px');
    expect(selectionBox.style.height).toBe('82px');

    ui.cancelScreenshotSelection();
  });

  it('leaves screenshot selection unchanged when fit bounds are unavailable', () => {
    installUiFixture();

    const getScreenshotFitRect = vi.fn(() => null);
    const ui = new ViewerUi(createUiCallbacks({ getScreenshotFitRect }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    const viewerContainer = document.getElementById('viewer-container') as HTMLElement;
    mockDomRect(viewerContainer, { top: 0, bottom: 100, height: 100, width: 200 });

    const screenshotButton = document.getElementById('export-screenshot-button') as HTMLButtonElement;
    const fitButton = document.getElementById('screenshot-selection-fit-button') as HTMLButtonElement;
    const selectionBox = document.getElementById('screenshot-selection-box') as HTMLDivElement;

    screenshotButton.click();
    ui.setScreenshotSelectionRect({ x: 40, y: 20, width: 120, height: 60 });
    fitButton.click();

    expect(getScreenshotFitRect).toHaveBeenCalledTimes(1);
    expect(selectionBox.style.left).toBe('40px');
    expect(selectionBox.style.top).toBe('20px');
    expect(selectionBox.style.width).toBe('120px');
    expect(selectionBox.style.height).toBe('60px');

    ui.cancelScreenshotSelection();
  });

  it('starts screenshot selection from the top bar screenshot button', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    const viewerContainer = document.getElementById('viewer-container') as HTMLElement;
    mockDomRect(viewerContainer, { top: 0, bottom: 100, height: 100, width: 200 });

    const appScreenshotButton = document.getElementById('app-screenshot-button') as HTMLButtonElement;
    const overlay = document.getElementById('screenshot-selection-overlay') as HTMLDivElement;
    const selectionBox = document.getElementById('screenshot-selection-box') as HTMLDivElement;

    appScreenshotButton.click();

    expect(overlay.classList.contains('hidden')).toBe(false);
    expect(selectionBox.classList.contains('hidden')).toBe(false);

    ui.cancelScreenshotSelection();
  });

  it('shows square snap feedback and exports the snapped screenshot rectangle', async () => {
    installUiFixture();

    const onResolveExportImagePreview = vi.fn(async () => createPreviewPixels(32, 32));
    const ui = new ViewerUi(createUiCallbacks({ onResolveExportImagePreview }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    const viewerContainer = document.getElementById('viewer-container') as HTMLElement;
    mockDomRect(viewerContainer, { top: 0, bottom: 160, height: 160, width: 200 });

    const screenshotButton = document.getElementById('export-screenshot-button') as HTMLButtonElement;
    const selectionBox = document.getElementById('screenshot-selection-box') as HTMLDivElement;
    const selectionSize = document.getElementById('screenshot-selection-size') as HTMLDivElement;
    const overlayExportButton = document.getElementById('screenshot-selection-export-button') as HTMLButtonElement;
    const widthInput = document.getElementById('export-width-input') as HTMLInputElement;
    const heightInput = document.getElementById('export-height-input') as HTMLInputElement;
    const dialogCancelButton = document.getElementById('export-dialog-cancel-button') as HTMLButtonElement;

    screenshotButton.click();
    ui.setScreenshotSelectionResizeActive(true);
    ui.setScreenshotSelectionRect({ x: 40, y: 30, width: 88, height: 88 }, { squareSnapped: true });

    expect(selectionBox.classList.contains('is-square-snapped')).toBe(true);
    expect(selectionSize.classList.contains('is-square-snapped')).toBe(true);
    expect(selectionSize.classList.contains('hidden')).toBe(false);
    expect(selectionSize.textContent).toBe('1:1 · 88 x 88');

    ui.setScreenshotSelectionSquareSnapActive(false);

    expect(selectionBox.classList.contains('is-square-snapped')).toBe(false);
    expect(selectionSize.classList.contains('is-square-snapped')).toBe(false);
    expect(selectionSize.textContent).toBe('88 x 88');

    ui.setScreenshotSelectionSquareSnapActive(true);
    ui.setScreenshotSelectionResizeActive(false);

    expect(selectionBox.classList.contains('is-square-snapped')).toBe(false);
    expect(selectionSize.classList.contains('is-square-snapped')).toBe(false);
    expect(selectionSize.classList.contains('hidden')).toBe(true);

    overlayExportButton.click();
    await flushMicrotasks();

    expect(widthInput.value).toBe('88');
    expect(heightInput.value).toBe('88');
    expect(onResolveExportImagePreview).toHaveBeenLastCalledWith({
      mode: 'screenshot',
      coordinateSpace: 'image',
      imageRect: { x: 40, y: 0, width: 88, height: 88 },
      outputWidth: 88,
      outputHeight: 88
    }, expect.any(AbortSignal));

    dialogCancelButton.click();
  });

  it('shows snap guide lines while a screenshot selection is snapped', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    const viewerContainer = document.getElementById('viewer-container') as HTMLElement;
    mockDomRect(viewerContainer, { top: 0, bottom: 160, height: 160, width: 200 });

    const screenshotButton = document.getElementById('export-screenshot-button') as HTMLButtonElement;
    const verticalGuide = document.getElementById('screenshot-selection-guide-vertical') as HTMLDivElement;
    const horizontalGuide = document.getElementById('screenshot-selection-guide-horizontal') as HTMLDivElement;

    screenshotButton.click();

    expect(verticalGuide.classList.contains('hidden')).toBe(true);
    expect(horizontalGuide.classList.contains('hidden')).toBe(true);

    ui.setScreenshotSelectionRect({ x: 40, y: 24, width: 120, height: 60 }, {
      snapGuide: { x: 100, y: 80 }
    });

    expect(verticalGuide.classList.contains('hidden')).toBe(false);
    expect(verticalGuide.style.left).toBe('100px');
    expect(verticalGuide.style.top).toBe('0px');
    expect(verticalGuide.style.width).toBe('1px');
    expect(verticalGuide.style.height).toBe('160px');
    expect(horizontalGuide.classList.contains('hidden')).toBe(false);
    expect(horizontalGuide.style.left).toBe('0px');
    expect(horizontalGuide.style.top).toBe('80px');
    expect(horizontalGuide.style.width).toBe('200px');
    expect(horizontalGuide.style.height).toBe('1px');

    ui.setScreenshotSelectionSnapGuide({ x: null, y: null });

    expect(verticalGuide.classList.contains('hidden')).toBe(true);
    expect(horizontalGuide.classList.contains('hidden')).toBe(true);

    ui.setScreenshotSelectionRect({ x: 40, y: 24, width: 120, height: 60 }, {
      snapGuide: { x: 100, y: null }
    });

    expect(verticalGuide.classList.contains('hidden')).toBe(false);
    expect(horizontalGuide.classList.contains('hidden')).toBe(true);

    ui.cancelScreenshotSelection();

    expect(verticalGuide.classList.contains('hidden')).toBe(true);
    expect(horizontalGuide.classList.contains('hidden')).toBe(true);
  });

  it('opens screenshot batch export from the selection overlay and submits cropped batch entries', async () => {
    vi.useFakeTimers();
    installUiFixture();

    const onExportImageBatch = vi.fn<(_: {
      archiveFilename: string;
      entries: Array<{
        mode?: 'image' | 'screenshot';
        coordinateSpace?: 'image' | 'viewport';
        imageRect?: { x: number; y: number; width: number; height: number };
        rect?: { x: number; y: number; width: number; height: number };
        sourceViewport?: { width: number; height: number };
        outputWidth?: number;
        outputHeight?: number;
        outputFilename: string;
      }>;
      format: 'png-zip';
      pngCompressionLevel?: number;
      includeReproductionMetadata?: boolean;
    }, _signal: AbortSignal) => Promise<void>>(async () => undefined);
    const onResolveExportImageBatchPreview = vi.fn<(_request: {
      sessionId: string;
      activeLayer: number;
      displaySelection: unknown;
      channelLabel: string;
      mode?: 'image' | 'screenshot';
      outputWidth?: number;
      outputHeight?: number;
    }, _signal: AbortSignal) => Promise<ReturnType<typeof createPreviewPixels>>>(async () => createPreviewPixels());
    const ui = new ViewerUi(createUiCallbacks({
      onExportImageBatch,
      onResolveExportImageBatchPreview
    }));
    const rgbSelection = {
      kind: 'channelRgb' as const,
      r: 'R',
      g: 'G',
      b: 'B',
      alpha: null
    };
    const depthSelection = {
      kind: 'channelMono' as const,
      channel: 'Z',
      alpha: null
    };
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'Hero Plate.exr' },
      { id: 'session-2', label: 'Depth Pass.exr' }
    ], 'session-1');
    ui.setExportTarget({ filename: 'beauty.png' });
    ui.setExportBatchTarget({
      archiveFilename: 'openexr-export.zip',
      activeSessionId: 'session-1',
      files: [
        {
          sessionId: 'session-1',
          filename: 'beauty.exr',
          label: 'Hero Plate.exr',
          sourcePath: 'shots/beauty.exr',
          thumbnailDataUrl: null,
          activeLayer: 0,
          displaySelection: rgbSelection,
          channels: [
            {
              value: 'group:',
              label: 'RGB',
              selectionKey: 'channelRgb:R:G:B:',
              selection: rgbSelection,
              swatches: ['#ff6570', '#6bd66f', '#51aefe'],
              mergedOrder: 0,
              splitOrder: 0
            }
          ]
        },
        {
          sessionId: 'session-2',
          filename: 'depth.exr',
          label: 'Depth Pass.exr',
          sourcePath: 'shots/aovs/depth.exr',
          thumbnailDataUrl: null,
          activeLayer: 0,
          displaySelection: depthSelection,
          channels: [
            {
              value: 'channel:Z',
              label: 'Z',
              selectionKey: 'channelMono:Z:',
              selection: depthSelection,
              swatches: ['#8f83e6'],
              mergedOrder: 0,
              splitOrder: 0
            }
          ]
        }
      ]
    });

    const viewerContainer = document.getElementById('viewer-container') as HTMLElement;
    mockDomRect(viewerContainer, { top: 0, bottom: 100, height: 100, width: 200 });

    const screenshotButton = document.getElementById('export-screenshot-button') as HTMLButtonElement;
    const overlay = document.getElementById('screenshot-selection-overlay') as HTMLDivElement;
    const overlayBatchButton = document.getElementById('screenshot-selection-export-batch-button') as HTMLButtonElement;
    const batchDialog = document.getElementById('export-batch-dialog-backdrop') as HTMLDivElement;
    const title = document.getElementById('export-batch-dialog-title') as HTMLElement;
    const sizeField = document.getElementById('export-batch-size-field') as HTMLDivElement;
    const widthInput = document.getElementById('export-batch-width-input') as HTMLInputElement;
    const heightInput = document.getElementById('export-batch-height-input') as HTMLInputElement;
    const metadataField = document.getElementById('export-batch-reproduction-metadata-field') as HTMLElement;
    const metadataCheckbox = document.getElementById('export-batch-reproduction-metadata-checkbox') as HTMLInputElement;
    const archiveInput = document.getElementById('export-batch-archive-filename-input') as HTMLInputElement;
    const useOpenFilesNamesCheckbox = document.getElementById(
      'export-batch-use-open-files-names-checkbox'
    ) as HTMLInputElement;
    const compressionInput = document.getElementById('export-batch-compression-input') as HTMLInputElement;
    const selectAllButton = document.getElementById('export-batch-select-all-button') as HTMLButtonElement;
    const submitButton = document.getElementById('export-batch-dialog-submit-button') as HTMLButtonElement;

    screenshotButton.click();
    ui.setScreenshotSelectionRect({ x: 30, y: 15, width: 140, height: 70 });
    expect(overlayBatchButton.disabled).toBe(false);

    overlayBatchButton.click();

    expect(batchDialog.classList.contains('hidden')).toBe(false);
    expect(title.textContent).toBe('Export Screenshot Batch');
    expect(archiveInput.value).toBe('openexr-screenshot-export.zip');
    expect(useOpenFilesNamesCheckbox.checked).toBe(true);
    expect(compressionInput.value).toBe('9');
    expect(sizeField.classList.contains('hidden')).toBe(false);
    expect(metadataField.classList.contains('hidden')).toBe(false);
    expect(metadataCheckbox.checked).toBe(false);
    expect(widthInput.value).toBe('140');
    expect(heightInput.value).toBe('70');

    widthInput.value = '280';
    widthInput.dispatchEvent(new Event('input', { bubbles: true }));
    expect(heightInput.value).toBe('140');

    await flushBatchPreviewQueue({ includeScreenshotSizeDebounce: true });

    expect(onResolveExportImageBatchPreview).toHaveBeenCalledTimes(2);
    expect(onResolveExportImageBatchPreview.mock.calls.map(([request]) => ({
      sessionId: request.sessionId,
      channelLabel: request.channelLabel,
      mode: request.mode,
      outputWidth: request.outputWidth,
      outputHeight: request.outputHeight
    }))).toEqual([
      {
        sessionId: 'session-1',
        channelLabel: 'RGB',
        mode: 'screenshot',
        outputWidth: 280,
        outputHeight: 140
      },
      {
        sessionId: 'session-2',
        channelLabel: 'Z',
        mode: 'screenshot',
        outputWidth: 280,
        outputHeight: 140
      }
    ]);

    expect(getCheckedExportBatchCellColumnKeys()).toEqual(['RGB']);
    selectAllButton.click();
    expect(getCheckedExportBatchCellColumnKeys()).toEqual(['RGB', 'Z']);
    metadataCheckbox.click();
    const sourceLocation = document.getElementById('export-batch-source-location-checkbox') as HTMLInputElement;
    expect(sourceLocation.checked).toBe(false);
    expect(sourceLocation.closest('label')?.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('export-batch-dialog-subtitle')?.textContent).toMatch(/ZIP.*PNG.*JSON/);
    sourceLocation.click();

    submitButton.click();
    await flushMicrotasks();

    expect(onExportImageBatch).toHaveBeenCalledTimes(1);
    expect(onExportImageBatch.mock.calls[0]?.[0]).toMatchObject({
      archiveFilename: 'openexr-screenshot-export.zip',
      format: 'png-zip',
      pngCompressionLevel: 9,
      includeReproductionMetadata: true,
      includeSourceLocation: true,
      entries: [
        {
          mode: 'screenshot',
          coordinateSpace: 'image',
          imageRect: { x: 30, y: 15, width: 140, height: 70 },
          outputWidth: 280,
          outputHeight: 140,
          outputFilename: 'Hero Plate-screenshot.RGB.png'
        },
        {
          mode: 'screenshot',
          coordinateSpace: 'image',
          imageRect: { x: 30, y: 15, width: 140, height: 70 },
          outputWidth: 280,
          outputHeight: 140,
          outputFilename: 'Depth Pass-screenshot.Z.png'
        }
      ]
    });
    expect(batchDialog.classList.contains('hidden')).toBe(true);
    expect(overlay.classList.contains('hidden')).toBe(true);
  });

  it('exports multiple screenshot regions for the active display as a scaled ZIP', async () => {
    installUiFixture();

    const onExportScreenshotRegions = vi.fn(async () => undefined);
    const onResolveExportImagePreview = vi.fn<(
      _request: unknown,
      _signal: AbortSignal
    ) => Promise<ReturnType<typeof createPreviewPixels>>>(async () => createPreviewPixels(32, 16));
    const ui = new ViewerUi(createUiCallbacks({ onExportScreenshotRegions, onResolveExportImagePreview }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    const viewerContainer = document.getElementById('viewer-container') as HTMLElement;
    mockDomRect(viewerContainer, { top: 0, bottom: 100, height: 100, width: 200 });

    (document.getElementById('export-screenshot-button') as HTMLButtonElement).click();
    ui.setScreenshotSelectionRect({ x: 30, y: 15, width: 140, height: 70 });
    (document.getElementById('screenshot-selection-add-button') as HTMLButtonElement).click();

    const selectionBox = document.getElementById('screenshot-selection-box') as HTMLDivElement;
    expect(selectionBox.style.left).toBe('54px');
    expect(selectionBox.style.top).toBe('30px');
    expect(document.querySelectorAll('.screenshot-selection-region-box')).toHaveLength(1);
    expect((selectionBox.querySelector('.screenshot-selection-region-badge') as HTMLElement).textContent).toBe('2');

    (document.getElementById('screenshot-selection-export-button') as HTMLButtonElement).click();
    await flushMicrotasks();

    expect((document.getElementById('export-dialog-title') as HTMLElement).textContent).toBe('Export Screenshot Regions');
    const archiveInput = document.getElementById('export-filename-input') as HTMLInputElement;
    const scaleInput = document.getElementById('export-width-input') as HTMLInputElement;
    const heightField = (document.getElementById('export-height-input') as HTMLInputElement).closest('.app-dialog-inline-field') as HTMLElement;
    expect(archiveInput.value).toBe('image-screenshot.zip');
    expect(scaleInput.value).toBe('100');
    expect(heightField.classList.contains('hidden')).toBe(true);
    expect(Array.from(document.querySelectorAll('.export-screenshot-region-preview-label')).map((element) => element.textContent)).toEqual([
      'Region 1',
      'Region 2'
    ]);
    expect(Array.from(document.querySelectorAll('.export-screenshot-region-preview-size')).map((element) => element.textContent)).toEqual([
      '140 x 70 px',
      '140 x 70 px'
    ]);
    expect(document.querySelectorAll('.export-screenshot-region-preview-canvas')).toHaveLength(2);
    const initialPreviewRequests = onResolveExportImagePreview.mock.calls.map(
      ([request]) => request as ExportImagePreviewRequest
    );
    expect(initialPreviewRequests.map((request) => ({
      mode: request.mode,
      imageRect: request.mode === 'screenshot' && request.coordinateSpace === 'image' ? request.imageRect : null,
      outputWidth: request.mode === 'screenshot' ? request.outputWidth : null,
      outputHeight: request.mode === 'screenshot' ? request.outputHeight : null
    }))).toEqual([
      {
        mode: 'screenshot',
        imageRect: { x: 30, y: 15, width: 140, height: 70 },
        outputWidth: 140,
        outputHeight: 70
      },
      {
        mode: 'screenshot',
        imageRect: { x: 54, y: 30, width: 140, height: 70 },
        outputWidth: 140,
        outputHeight: 70
      }
    ]);

    scaleInput.value = '200';
    scaleInput.dispatchEvent(new Event('input', { bubbles: true }));
    await flushMicrotasks();
    expect(Array.from(document.querySelectorAll('.export-screenshot-region-preview-size')).map((element) => element.textContent)).toEqual([
      '280 x 140 px',
      '280 x 140 px'
    ]);
    expect(document.querySelectorAll('.export-screenshot-region-preview-canvas')).toHaveLength(2);
    expect(onResolveExportImagePreview).toHaveBeenCalledTimes(4);
    const scaledPreviewRequests = onResolveExportImagePreview.mock.calls.slice(2).map(
      ([request]) => request as ExportImagePreviewRequest
    );
    expect(scaledPreviewRequests.map((request) => ({
      mode: request.mode,
      outputWidth: request.mode === 'screenshot' ? request.outputWidth : null,
      outputHeight: request.mode === 'screenshot' ? request.outputHeight : null
    }))).toEqual([
      { mode: 'screenshot', outputWidth: 280, outputHeight: 140 },
      { mode: 'screenshot', outputWidth: 280, outputHeight: 140 }
    ]);

    document.getElementById('export-reproduction-metadata-checkbox')!.click();
    document.getElementById('export-source-location-checkbox')!.click();
    expect(archiveInput.value).toBe('image-screenshot.zip');
    expect(document.getElementById('export-dialog-subtitle')?.textContent).toMatch(/ZIP.*PNG.*JSON/);
    (document.getElementById('export-dialog-submit-button') as HTMLButtonElement).click();
    await flushMicrotasks();

    expect(onExportScreenshotRegions).toHaveBeenCalledWith(
      expect.objectContaining({
        archiveFilename: 'image-screenshot.zip',
        includeReproductionMetadata: true,
        includeSourceLocation: true,
        baseFilename: 'image.png',
        format: 'png-zip',
        mode: 'screenshot-regions',
        outputScale: 2,
        regions: [
          expect.objectContaining({
            label: 'Region 1',
            index: 0,
            count: 2,
            coordinateSpace: 'image',
            imageRect: { x: 30, y: 15, width: 140, height: 70 },
            outputWidth: 280,
            outputHeight: 140
          }),
          expect.objectContaining({
            label: 'Region 2',
            index: 1,
            count: 2,
            coordinateSpace: 'image',
            imageRect: { x: 54, y: 30, width: 140, height: 70 },
            outputWidth: 280,
            outputHeight: 140
          })
        ]
      }),
      expect.any(Function)
    );
  });

  it('renders overlapping screenshot selection mask holes as a union', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    mockDomRect(document.getElementById('viewer-container') as HTMLElement, {
      top: 0,
      bottom: 100,
      height: 100,
      width: 200
    });

    (document.getElementById('export-screenshot-button') as HTMLButtonElement).click();
    ui.setScreenshotSelectionRect({ x: 20, y: 10, width: 100, height: 60 });
    (document.getElementById('screenshot-selection-add-button') as HTMLButtonElement).click();
    ui.setScreenshotSelectionRect({ x: 80, y: 30, width: 100, height: 50 });

    const maskPath = document.querySelector<SVGElement>('#screenshot-selection-mask-path');
    expect(maskPath).not.toBeNull();
    expect(maskPath!.getAttribute('d')).toBe(
      'M0 0 H200 V100 H0 Z ' +
      'M20 10 H80 V70 H20 Z ' +
      'M80 10 H120 V80 H80 Z ' +
      'M120 30 H180 V80 H120 Z'
    );

    ui.cancelScreenshotSelection();
    ui.dispose();
  });

  it('deletes the active screenshot region without leaving selection mode until the last region is removed', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    mockDomRect(document.getElementById('viewer-container') as HTMLElement, {
      top: 0,
      bottom: 100,
      height: 100,
      width: 200
    });

    const overlay = document.getElementById('screenshot-selection-overlay') as HTMLDivElement;
    const selectionBox = document.getElementById('screenshot-selection-box') as HTMLDivElement;
    const deleteButton = document.getElementById('screenshot-selection-delete-button') as HTMLButtonElement;
    const deleteDisabledRule = readStyleRule('.screenshot-selection-controls button:disabled');

    expect(deleteDisabledRule).toContain('color: color-mix(in srgb, var(--text-dim) 54%, transparent)');
    expect(deleteDisabledRule).toContain('box-shadow: none');
    expect(deleteDisabledRule).toContain('cursor: not-allowed');
    expect(deleteDisabledRule).toContain('opacity: 0.52');

    (document.getElementById('export-screenshot-button') as HTMLButtonElement).click();
    ui.setScreenshotSelectionRect({ x: 30, y: 15, width: 120, height: 60 });
    expect(deleteButton.disabled).toBe(true);
    deleteButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(overlay.classList.contains('hidden')).toBe(false);

    (document.getElementById('screenshot-selection-add-button') as HTMLButtonElement).click();
    expect(deleteButton.disabled).toBe(false);

    deleteButton.click();
    expect(overlay.classList.contains('hidden')).toBe(false);
    expect(selectionBox.style.left).toBe('30px');
    expect(selectionBox.style.top).toBe('15px');
    expect(document.querySelectorAll('.screenshot-selection-region-box')).toHaveLength(0);
    expect(deleteButton.disabled).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }));
    expect(overlay.classList.contains('hidden')).toBe(true);
  });

  it('multiplies screenshot batch entries by selected regions', async () => {
    installUiFixture();

    const onExportImageBatch = vi.fn<(_: {
      archiveFilename: string;
      entries: Array<{
        outputFilename: string;
        coordinateSpace?: 'image' | 'viewport';
        imageRect?: { x: number; y: number; width: number; height: number };
        rect?: { x: number; y: number; width: number; height: number };
        outputWidth?: number;
        outputHeight?: number;
        screenshotRegionIndex?: number;
        screenshotRegionCount?: number;
      }>;
      format: 'png-zip';
    }, _signal: AbortSignal) => Promise<void>>(async () => undefined);
    const ui = new ViewerUi(createUiCallbacks({ onExportImageBatch }));
    const target = createRgbExportBatchTarget(2, ['R', 'G', 'B', 'Z']);
    applyBatchTarget(ui, target);
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'Image 1.exr' },
      { id: 'session-2', label: 'Image 2.exr' }
    ], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    mockDomRect(document.getElementById('viewer-container') as HTMLElement, {
      top: 0,
      bottom: 100,
      height: 100,
      width: 200
    });

    (document.getElementById('export-screenshot-button') as HTMLButtonElement).click();
    ui.setScreenshotSelectionRect({ x: 20, y: 10, width: 120, height: 60 });
    (document.getElementById('screenshot-selection-add-button') as HTMLButtonElement).click();
    (document.getElementById('screenshot-selection-export-batch-button') as HTMLButtonElement).click();

    expect((document.getElementById('export-batch-dialog-title') as HTMLElement).textContent).toBe(
      'Export Screenshot Regions Batch'
    );
    const scaleInput = document.getElementById('export-batch-width-input') as HTMLInputElement;
    expect(scaleInput.value).toBe('100');
    scaleInput.value = '200';
    scaleInput.dispatchEvent(new Event('input', { bubbles: true }));
    (document.getElementById('export-batch-select-all-button') as HTMLButtonElement).click();
    (document.getElementById('export-batch-dialog-submit-button') as HTMLButtonElement).click();
    await flushMicrotasks();

    const request = onExportImageBatch.mock.calls[0]?.[0];
    expect(request?.entries.map((entry) => entry.outputFilename)).toEqual([
      'image-1-screenshot.R1.RGB.png',
      'image-1-screenshot.R1.Z.png',
      'image-1-screenshot.R2.RGB.png',
      'image-1-screenshot.R2.Z.png',
      'image-2-screenshot.R1.RGB.png',
      'image-2-screenshot.R1.Z.png',
      'image-2-screenshot.R2.RGB.png',
      'image-2-screenshot.R2.Z.png'
    ]);
    expect(request?.entries[0]).toMatchObject({
      coordinateSpace: 'image',
      imageRect: { x: 20, y: 10, width: 120, height: 60 },
      outputWidth: 240,
      outputHeight: 120,
      screenshotRegionIndex: 0,
      screenshotRegionLabel: 'R1',
      screenshotRegionCount: 2
    });
    expect(request?.entries[2]).toMatchObject({
      coordinateSpace: 'image',
      imageRect: { x: 44, y: 34, width: 120, height: 60 },
      outputWidth: 240,
      outputHeight: 120,
      screenshotRegionIndex: 1,
      screenshotRegionLabel: 'R2',
      screenshotRegionCount: 2
    });
  });

  it('renders multi-region screenshot batch previews as separate region rows', async () => {
    installUiFixture();

    const onResolveExportImageBatchPreview = vi.fn<(_request: {
      sessionId: string;
      channelLabel: string;
      mode?: 'image' | 'screenshot';
      coordinateSpace?: 'image' | 'viewport';
      imageRect?: { x: number; y: number; width: number; height: number };
      rect?: { x: number; y: number; width: number; height: number };
      outputWidth?: number;
      outputHeight?: number;
    }, _signal: AbortSignal) => Promise<ReturnType<typeof createPreviewPixels>>>(async () => createPreviewPixels());
    const ui = new ViewerUi(createUiCallbacks({ onResolveExportImageBatchPreview }));
    const target = createRgbExportBatchTarget(1, ['R', 'G', 'B', 'Z']);
    applyBatchTarget(ui, target);
    ui.setExportTarget({ filename: 'image.png' });

    mockDomRect(document.getElementById('viewer-container') as HTMLElement, {
      top: 0,
      bottom: 100,
      height: 100,
      width: 200
    });

    (document.getElementById('export-screenshot-button') as HTMLButtonElement).click();
    ui.setScreenshotSelectionRect({ x: 20, y: 10, width: 120, height: 60 });
    (document.getElementById('screenshot-selection-add-button') as HTMLButtonElement).click();
    (document.getElementById('screenshot-selection-export-batch-button') as HTMLButtonElement).click();

    expect(Array.from(document.querySelectorAll('#export-batch-matrix thead th')).map((element) => (
      element.textContent?.trim()
    ))).toEqual(['File', 'Region', 'RGB', 'Z']);
    expect(document.querySelectorAll('.export-batch-cell-preview-stack')).toHaveLength(0);
    expect(document.querySelectorAll('.export-batch-region-preview-frame')).toHaveLength(0);
    expect(document.querySelectorAll('.export-batch-cell-preview')).toHaveLength(4);
    expect(Array.from(document.querySelectorAll('.export-batch-region-label')).map((element) => element.textContent)).toEqual([
      'R1',
      'R2'
    ]);
    expect(Array.from(document.querySelectorAll('.export-batch-region-size')).map((element) => element.textContent)).toEqual([
      '120 x 60 px',
      '120 x 60 px'
    ]);
    expect(getCheckedExportBatchCellRegionColumnKeys()).toEqual(['R1:RGB', 'R2:RGB']);

    await flushBatchPreviewQueue();

    expect(document.querySelectorAll('.export-batch-cell-preview-image')).toHaveLength(4);
    expect(onResolveExportImageBatchPreview.mock.calls.map(([request]) => ({
      channelLabel: request.channelLabel,
      mode: request.mode,
      imageRect: request.imageRect,
      outputWidth: request.outputWidth,
      outputHeight: request.outputHeight
    }))).toEqual([
      {
        channelLabel: 'RGB',
        mode: 'screenshot',
        imageRect: { x: 20, y: 10, width: 120, height: 60 },
        outputWidth: 120,
        outputHeight: 60
      },
      {
        channelLabel: 'RGB',
        mode: 'screenshot',
        imageRect: { x: 44, y: 34, width: 120, height: 60 },
        outputWidth: 120,
        outputHeight: 60
      },
      {
        channelLabel: 'Z',
        mode: 'screenshot',
        imageRect: { x: 20, y: 10, width: 120, height: 60 },
        outputWidth: 120,
        outputHeight: 60
      },
      {
        channelLabel: 'Z',
        mode: 'screenshot',
        imageRect: { x: 44, y: 34, width: 120, height: 60 },
        outputWidth: 120,
        outputHeight: 60
      }
    ]);

    const scaleInput = document.getElementById('export-batch-width-input') as HTMLInputElement;
    scaleInput.value = '200';
    scaleInput.dispatchEvent(new Event('input', { bubbles: true }));
    await flushBatchPreviewQueue();

    expect(Array.from(document.querySelectorAll('.export-batch-region-size')).map((element) => element.textContent)).toEqual([
      '240 x 120 px',
      '240 x 120 px'
    ]);
    expect(onResolveExportImageBatchPreview.mock.calls.slice(4).map(([request]) => ({
      channelLabel: request.channelLabel,
      outputWidth: request.outputWidth,
      outputHeight: request.outputHeight
    }))).toEqual([
      { channelLabel: 'RGB', outputWidth: 240, outputHeight: 120 },
      { channelLabel: 'RGB', outputWidth: 240, outputHeight: 120 },
      { channelLabel: 'Z', outputWidth: 240, outputHeight: 120 },
      { channelLabel: 'Z', outputWidth: 240, outputHeight: 120 }
    ]);

    const firstRegionRgb = document.querySelector<HTMLInputElement>(
      'input[data-batch-toggle="cell"][data-region-id="screenshot-region-1"][data-column-key="RGB"]'
    );
    expect(firstRegionRgb).not.toBeNull();
    firstRegionRgb!.click();
    expect(getCheckedExportBatchCellRegionColumnKeys()).toEqual(['R2:RGB']);
    ui.dispose();
  });

  it('remembers multi-region screenshot batch file rows after canceling and reopening the screenshot batch dialog', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    applyBatchTarget(ui, createRgbExportBatchTarget(2, ['R', 'G', 'B', 'Z']));
    ui.setExportTarget({ filename: 'image.png' });

    mockDomRect(document.getElementById('viewer-container') as HTMLElement, {
      top: 0,
      bottom: 100,
      height: 100,
      width: 200
    });

    const screenshotButton = document.getElementById('export-screenshot-button') as HTMLButtonElement;
    const addRegionButton = document.getElementById('screenshot-selection-add-button') as HTMLButtonElement;
    const overlayBatchButton = document.getElementById('screenshot-selection-export-batch-button') as HTMLButtonElement;
    const batchCancelButton = document.getElementById('export-batch-dialog-cancel-button') as HTMLButtonElement;
    const deselectAllButton = document.getElementById('export-batch-deselect-all-button') as HTMLButtonElement;

    screenshotButton.click();
    ui.setScreenshotSelectionRect({ x: 20, y: 10, width: 120, height: 60 });
    addRegionButton.click();
    overlayBatchButton.click();

    deselectAllButton.click();
    clickExportBatchFileRow('session-2');
    expect(getCheckedExportBatchRegionCellLabels()).toEqual([
      'session-2:R1:RGB',
      'session-2:R1:Z',
      'session-2:R2:RGB',
      'session-2:R2:Z'
    ]);

    batchCancelButton.click();
    expect((document.getElementById('screenshot-selection-overlay') as HTMLDivElement).classList.contains('hidden')).toBe(true);

    screenshotButton.click();
    overlayBatchButton.click();
    expect(getCheckedExportBatchRegionCellLabels()).toEqual([
      'session-2:R1:RGB',
      'session-2:R1:Z',
      'session-2:R2:RGB',
      'session-2:R2:Z'
    ]);
    ui.dispose();
  });

  it('cancels screenshot selection from the overlay and Escape without forgetting screenshot info', async () => {
    installUiFixture();

    const onResolveExportImagePreview = vi.fn(async () => createPreviewPixels(32, 16));
    const ui = new ViewerUi(createUiCallbacks({ onResolveExportImagePreview }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    const viewerContainer = document.getElementById('viewer-container') as HTMLElement;
    mockDomRect(viewerContainer, { top: 0, bottom: 100, height: 100, width: 200 });
    const screenshotButton = document.getElementById('export-screenshot-button') as HTMLButtonElement;
    const cancelButton = document.getElementById('screenshot-selection-cancel-button') as HTMLButtonElement;
    const exportButton = document.getElementById('screenshot-selection-export-button') as HTMLButtonElement;
    const dialogCancelButton = document.getElementById('export-dialog-cancel-button') as HTMLButtonElement;
    const overlay = document.getElementById('screenshot-selection-overlay') as HTMLDivElement;
    const selectionBox = document.getElementById('screenshot-selection-box') as HTMLDivElement;
    const filenameInput = document.getElementById('export-filename-input') as HTMLInputElement;
    const widthInput = document.getElementById('export-width-input') as HTMLInputElement;
    const heightInput = document.getElementById('export-height-input') as HTMLInputElement;

    screenshotButton.click();
    expect(overlay.classList.contains('hidden')).toBe(false);
    ui.setScreenshotSelectionRect({ x: 40, y: 20, width: 120, height: 60 });

    exportButton.click();
    await flushMicrotasks();
    widthInput.value = '240';
    widthInput.dispatchEvent(new Event('input', { bubbles: true }));
    expect(heightInput.value).toBe('120');
    await flushMicrotasks();
    expect(onResolveExportImagePreview).toHaveBeenLastCalledWith({
      mode: 'screenshot',
      coordinateSpace: 'image',
      imageRect: { x: 40, y: 20, width: 120, height: 60 },
      outputWidth: 240,
      outputHeight: 120
    }, expect.any(AbortSignal));

    dialogCancelButton.click();
    expect(overlay.classList.contains('hidden')).toBe(true);

    screenshotButton.click();
    expect(overlay.classList.contains('hidden')).toBe(false);
    expect(selectionBox.style.left).toBe('40px');
    expect(selectionBox.style.top).toBe('20px');
    expect(selectionBox.style.width).toBe('120px');
    expect(selectionBox.style.height).toBe('60px');
    cancelButton.click();
    expect(overlay.classList.contains('hidden')).toBe(true);

    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'image.exr' },
      { id: 'session-2', label: 'second.exr' }
    ], 'session-2');
    ui.setExportTarget({ filename: 'second.png' });
    const channelNames = ['Y', 'A'];
    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelMono',
      channel: 'Y',
      alpha: null
    }, buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: null
    })));
    ui.setRgbViewLoading(true);
    ui.setRgbViewLoading(false);

    screenshotButton.click();
    expect(overlay.classList.contains('hidden')).toBe(false);
    expect(selectionBox.style.left).toBe('40px');
    expect(selectionBox.style.top).toBe('20px');
    expect(selectionBox.style.width).toBe('120px');
    expect(selectionBox.style.height).toBe('60px');

    exportButton.click();
    await flushMicrotasks();
    expect(filenameInput.value).toBe('second-screenshot.png');
    expect(widthInput.value).toBe('240');
    expect(heightInput.value).toBe('120');
    expect(onResolveExportImagePreview).toHaveBeenLastCalledWith({
      mode: 'screenshot',
      coordinateSpace: 'image',
      imageRect: { x: 40, y: 20, width: 120, height: 60 },
      outputWidth: 240,
      outputHeight: 120
    }, expect.any(AbortSignal));

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(overlay.classList.contains('hidden')).toBe(true);

    screenshotButton.click();
    exportButton.click();
    await flushMicrotasks();
    expect(widthInput.value).toBe('240');
    expect(heightInput.value).toBe('120');

    dialogCancelButton.click();
  });

  it('cancels screenshot selection from the export dialog backdrop', async () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    const viewerContainer = document.getElementById('viewer-container') as HTMLElement;
    mockDomRect(viewerContainer, { top: 0, bottom: 100, height: 100, width: 200 });
    const screenshotButton = document.getElementById('export-screenshot-button') as HTMLButtonElement;
    const exportButton = document.getElementById('screenshot-selection-export-button') as HTMLButtonElement;
    const overlay = document.getElementById('screenshot-selection-overlay') as HTMLDivElement;
    const dialogBackdrop = document.getElementById('export-dialog-backdrop') as HTMLDivElement;

    screenshotButton.click();
    expect(overlay.classList.contains('hidden')).toBe(false);
    exportButton.click();
    await flushMicrotasks();

    expect(dialogBackdrop.classList.contains('hidden')).toBe(false);
    dialogBackdrop.click();

    expect(dialogBackdrop.classList.contains('hidden')).toBe(true);
    expect(overlay.classList.contains('hidden')).toBe(true);
  });

  it('keeps the screenshot export dialog open when a size input drag ends on the backdrop', async () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    const viewerContainer = document.getElementById('viewer-container') as HTMLElement;
    mockDomRect(viewerContainer, { top: 0, bottom: 100, height: 100, width: 200 });
    const screenshotButton = document.getElementById('export-screenshot-button') as HTMLButtonElement;
    const exportButton = document.getElementById('screenshot-selection-export-button') as HTMLButtonElement;
    const overlay = document.getElementById('screenshot-selection-overlay') as HTMLDivElement;
    const dialogBackdrop = document.getElementById('export-dialog-backdrop') as HTMLDivElement;
    const dialogCancelButton = document.getElementById('export-dialog-cancel-button') as HTMLButtonElement;
    const widthInput = document.getElementById('export-width-input') as HTMLInputElement;

    screenshotButton.click();
    expect(overlay.classList.contains('hidden')).toBe(false);
    exportButton.click();
    await flushMicrotasks();

    expect(dialogBackdrop.classList.contains('hidden')).toBe(false);

    widthInput.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    dialogBackdrop.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
    dialogBackdrop.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));

    expect(dialogBackdrop.classList.contains('hidden')).toBe(false);
    expect(overlay.classList.contains('hidden')).toBe(false);

    dialogCancelButton.click();
  });

  it('blocks unrelated app chrome while screenshot selection is active', async () => {
    installUiFixture();

    const onOpenFileClick = vi.fn();
    const onResetView = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onOpenFileClick, onResetView }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    const viewerContainer = document.getElementById('viewer-container') as HTMLElement;
    mockDomRect(viewerContainer, { top: 0, bottom: 100, height: 100, width: 200 });
    const appShell = document.getElementById('app') as HTMLElement;
    const screenshotButton = document.getElementById('export-screenshot-button') as HTMLButtonElement;
    const openFileButton = document.getElementById('open-file-button') as HTMLButtonElement;
    const displayHeading = document.getElementById('display-control-heading') as HTMLHeadingElement;
    const overlay = document.getElementById('screenshot-selection-overlay') as HTMLDivElement;
    const overlayExportButton = document.getElementById('screenshot-selection-export-button') as HTMLButtonElement;
    const dialogBackdrop = document.getElementById('export-dialog-backdrop') as HTMLDivElement;

    screenshotButton.click();
    expect(overlay.classList.contains('hidden')).toBe(false);
    expect(appShell.classList.contains('is-screenshot-selecting')).toBe(true);

    openFileButton.click();
    displayHeading.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));

    expect(onOpenFileClick).not.toHaveBeenCalled();
    expect(onResetView).not.toHaveBeenCalled();

    overlayExportButton.click();
    await flushMicrotasks();

    expect(dialogBackdrop.classList.contains('hidden')).toBe(false);
    (document.getElementById('export-dialog-cancel-button') as HTMLButtonElement).click();
  });

  it('clears remembered screenshot info when all opened images close', async () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    const viewerContainer = document.getElementById('viewer-container') as HTMLElement;
    mockDomRect(viewerContainer, { top: 0, bottom: 100, height: 100, width: 200 });
    const screenshotButton = document.getElementById('export-screenshot-button') as HTMLButtonElement;
    const cancelButton = document.getElementById('screenshot-selection-cancel-button') as HTMLButtonElement;
    const exportButton = document.getElementById('screenshot-selection-export-button') as HTMLButtonElement;
    const dialogCancelButton = document.getElementById('export-dialog-cancel-button') as HTMLButtonElement;
    const overlay = document.getElementById('screenshot-selection-overlay') as HTMLDivElement;
    const selectionBox = document.getElementById('screenshot-selection-box') as HTMLDivElement;
    const widthInput = document.getElementById('export-width-input') as HTMLInputElement;
    const heightInput = document.getElementById('export-height-input') as HTMLInputElement;

    screenshotButton.click();
    ui.setScreenshotSelectionRect({ x: 40, y: 20, width: 120, height: 60 });
    exportButton.click();
    await flushMicrotasks();
    widthInput.value = '240';
    widthInput.dispatchEvent(new Event('input', { bubbles: true }));
    expect(heightInput.value).toBe('120');
    dialogCancelButton.click();
    cancelButton.click();
    expect(overlay.classList.contains('hidden')).toBe(true);

    ui.setOpenedImageOptions([], null);
    ui.setExportTarget(null);
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    screenshotButton.click();
    expect(selectionBox.style.left).toBe('30px');
    expect(selectionBox.style.top).toBe('15px');
    expect(selectionBox.style.width).toBe('140px');
    expect(selectionBox.style.height).toBe('70px');

    exportButton.click();
    await flushMicrotasks();
    expect(widthInput.value).toBe('140');
    expect(heightInput.value).toBe('70');

    dialogCancelButton.click();
  });

  it('builds the batch matrix only while the dialog is visible', () => {
    installUiFixture();
    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setExportBatchTarget(createRgbExportBatchTarget(2));
    const matrix = document.getElementById('export-batch-matrix')!;
    const open = document.getElementById('export-image-batch-button')!;
    const cancel = document.getElementById('export-batch-dialog-cancel-button')!;
    expect(matrix.childElementCount).toBe(0);
    open.click();
    expect(matrix.querySelector('table')).not.toBeNull();
    cancel.click();
    ui.setExportBatchTarget(createRgbExportBatchTarget(2));
    expect(matrix.childElementCount).toBe(0);
    ui.dispose();
  });

  it('opens batch export as a separate dialog and submits selected file-channel cells', async () => {
    installUiFixture();

    const onExportImageBatch = vi.fn<(_: {
      archiveFilename: string;
      entries: Array<{ outputFilename: string }>;
      format: 'png-zip';
    }, _signal: AbortSignal) => Promise<void>>(async () => undefined);
    const onResolveExportImageBatchPreview = vi.fn<(_request: {
      sessionId: string;
      activeLayer: number;
      displaySelection: unknown;
      channelLabel: string;
    }, _signal: AbortSignal) => Promise<ReturnType<typeof createPreviewPixels>>>(async () => createPreviewPixels());
    const ui = new ViewerUi(createUiCallbacks({
      onExportImageBatch,
      onResolveExportImageBatchPreview
    }));
    const rgbSelection = {
      kind: 'channelRgb' as const,
      r: 'R',
      g: 'G',
      b: 'B',
      alpha: null
    };
    const depthSelection = {
      kind: 'channelMono' as const,
      channel: 'Z',
      alpha: null
    };
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'beauty.exr' },
      { id: 'session-2', label: 'depth.exr' }
    ], 'session-1');
    ui.setExportTarget({ filename: 'beauty.png' });
    ui.setExportBatchTarget({
      archiveFilename: 'openexr-export.zip',
      activeSessionId: 'session-1',
      files: [
        {
          sessionId: 'session-1',
          filename: 'beauty.exr',
          label: 'beauty.exr',
          sourcePath: 'shots/beauty.exr',
          thumbnailDataUrl: null,
          activeLayer: 0,
          displaySelection: rgbSelection,
          channels: [
            {
              value: 'group:',
              label: 'RGB',
              selectionKey: 'channelRgb:R:G:B:',
              selection: rgbSelection,
              swatches: ['#ff6570', '#6bd66f', '#51aefe'],
              mergedOrder: 0,
              splitOrder: 0
            },
            {
              value: 'channel:Z',
              label: 'Z',
              selectionKey: 'channelMono:Z:',
              selection: depthSelection,
              swatches: ['#8f83e6'],
              mergedOrder: 1,
              splitOrder: 1
            }
          ]
        },
        {
          sessionId: 'session-2',
          filename: 'depth.exr',
          label: 'depth.exr',
          sourcePath: 'shots/aovs/depth.exr',
          thumbnailDataUrl: null,
          activeLayer: 0,
          displaySelection: depthSelection,
          channels: [
            {
              value: 'channel:Z',
              label: 'Z',
              selectionKey: 'channelMono:Z:',
              selection: depthSelection,
              swatches: ['#8f83e6'],
              mergedOrder: 0,
              splitOrder: 0
            }
          ]
        }
      ]
    });

    const singleExportDialog = document.getElementById('export-dialog-backdrop') as HTMLDivElement;
    const batchButton = document.getElementById('export-image-batch-button') as HTMLButtonElement;
    const batchDialog = document.getElementById('export-batch-dialog-backdrop') as HTMLDivElement;
    const archiveInput = document.getElementById('export-batch-archive-filename-input') as HTMLInputElement;
    const useOpenFilesNamesCheckbox = document.getElementById(
      'export-batch-use-open-files-names-checkbox'
    ) as HTMLInputElement;
    const compressionInput = document.getElementById('export-batch-compression-input') as HTMLInputElement;
    const selectAllButton = document.getElementById('export-batch-select-all-button') as HTMLButtonElement;
    const deselectAllButton = document.getElementById('export-batch-deselect-all-button') as HTMLButtonElement;
    const status = document.getElementById('export-batch-dialog-status') as HTMLElement;
    const error = document.getElementById('export-batch-dialog-error') as HTMLElement;
    const submitButton = document.getElementById('export-batch-dialog-submit-button') as HTMLButtonElement;

    batchButton.click();

    expect(singleExportDialog.classList.contains('hidden')).toBe(true);
    expect(batchDialog.classList.contains('hidden')).toBe(false);
    expect(archiveInput.value).toBe('openexr-export.zip');
    expect(useOpenFilesNamesCheckbox.checked).toBe(true);
    expect(compressionInput.value).toBe('9');
    expect(document.querySelectorAll('.export-batch-cell-disabled')).toHaveLength(1);
    expect(document.querySelectorAll('.export-batch-cell-swatches')).toHaveLength(0);
    expect(document.querySelectorAll('.export-batch-cell-preview')).toHaveLength(3);
    expect(getCheckedExportBatchCellColumnKeys()).toEqual(['RGB']);
    expect(selectAllButton.disabled).toBe(false);
    expect(deselectAllButton.disabled).toBe(false);

    await flushBatchPreviewQueue();

    expect(document.querySelectorAll('.export-batch-cell-preview-image')).toHaveLength(3);
    expect(onResolveExportImageBatchPreview).toHaveBeenCalledTimes(3);
    expect(onResolveExportImageBatchPreview.mock.calls.map(([request]) => ({
      sessionId: request.sessionId,
      activeLayer: request.activeLayer,
      channelLabel: request.channelLabel,
      displaySelection: request.displaySelection
    }))).toEqual([
      {
        sessionId: 'session-1',
        activeLayer: 0,
        channelLabel: 'RGB',
        displaySelection: rgbSelection
      },
      {
        sessionId: 'session-1',
        activeLayer: 0,
        channelLabel: 'Z',
        displaySelection: depthSelection
      },
      {
        sessionId: 'session-2',
        activeLayer: 0,
        channelLabel: 'Z',
        displaySelection: depthSelection
      }
    ]);

    selectAllButton.click();
    expect(getCheckedExportBatchCellColumnKeys()).toEqual(['RGB', 'Z', 'Z']);
    expect(selectAllButton.disabled).toBe(true);
    expect(deselectAllButton.disabled).toBe(false);
    expect(onResolveExportImageBatchPreview).toHaveBeenCalledTimes(3);

    deselectAllButton.click();
    expect(getCheckedExportBatchCellColumnKeys()).toEqual([]);
    expect(status.textContent).toBe('0 images selected.');
    expect(submitButton.disabled).toBe(true);
    expect(selectAllButton.disabled).toBe(false);
    expect(deselectAllButton.disabled).toBe(true);
    expect(onResolveExportImageBatchPreview).toHaveBeenCalledTimes(3);

    selectAllButton.click();
    expect(onResolveExportImageBatchPreview).toHaveBeenCalledTimes(3);

    archiveInput.value = 'selected-frames';
    compressionInput.value = '10';
    submitButton.click();
    await flushMicrotasks();

    expect(error.textContent).toBe('PNG compression must be an integer from 0 to 9.');
    expect(onExportImageBatch).not.toHaveBeenCalled();

    compressionInput.value = '3';
    submitButton.click();
    await flushMicrotasks();

    expect(onExportImageBatch).toHaveBeenCalledTimes(1);
    const [request, signal] = onExportImageBatch.mock.calls[0] ?? [];
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(request).toMatchObject({
      archiveFilename: 'selected-frames.zip',
      format: 'png-zip',
      pngCompressionLevel: 3
    });
    expect(request?.entries.map((entry) => entry.outputFilename)).toEqual([
      'beauty.RGB.png',
      'beauty.Z.png',
      'depth.Z.png'
    ]);
    expect(batchDialog.classList.contains('hidden')).toBe(true);
  });

  it('remembers successfully exported batch cells when reopening batch export', async () => {
    installUiFixture();

    const onExportImageBatch = vi.fn<(_: {
      entries: Array<{ outputFilename: string }>;
    }, _signal: AbortSignal) => Promise<void>>(async () => undefined);
    const ui = new ViewerUi(createUiCallbacks({ onExportImageBatch }));
    applyBatchTarget(ui, createRgbExportBatchTarget(2));

    const batchButton = document.getElementById('export-image-batch-button') as HTMLButtonElement;
    const deselectAllButton = document.getElementById('export-batch-deselect-all-button') as HTMLButtonElement;
    const submitButton = document.getElementById('export-batch-dialog-submit-button') as HTMLButtonElement;

    batchButton.click();
    deselectAllButton.click();
    clickExportBatchCell('session-2', 'Z');
    expect(getCheckedExportBatchCellIds()).toEqual(['session-2:Z']);

    submitButton.click();
    await flushMicrotasks();

    expect(onExportImageBatch).toHaveBeenCalledTimes(1);
    expect(onExportImageBatch.mock.calls[0]?.[0].entries.map((entry) => entry.outputFilename)).toEqual([
      'image-2.Z.png'
    ]);

    batchButton.click();
    expect(getCheckedExportBatchCellIds()).toEqual(['session-2:Z']);
  });

  it('remembers edited batch cells when reopening after canceling the dialog', async () => {
    installUiFixture();

    const onExportImageBatch = vi.fn<(_: {
      entries: Array<{ outputFilename: string }>;
    }, _signal: AbortSignal) => Promise<void>>(async () => undefined);
    const ui = new ViewerUi(createUiCallbacks({ onExportImageBatch }));
    applyBatchTarget(ui, createRgbExportBatchTarget(2));

    const batchButton = document.getElementById('export-image-batch-button') as HTMLButtonElement;
    const deselectAllButton = document.getElementById('export-batch-deselect-all-button') as HTMLButtonElement;
    const submitButton = document.getElementById('export-batch-dialog-submit-button') as HTMLButtonElement;
    const cancelButton = document.getElementById('export-batch-dialog-cancel-button') as HTMLButtonElement;

    batchButton.click();
    deselectAllButton.click();
    clickExportBatchCell('session-2', 'Z');
    submitButton.click();
    await flushMicrotasks();

    batchButton.click();
    deselectAllButton.click();
    clickExportBatchCell('session-1', 'RGB');
    expect(getCheckedExportBatchCellIds()).toEqual(['session-1:RGB']);
    cancelButton.click();

    batchButton.click();
    expect(onExportImageBatch).toHaveBeenCalledTimes(1);
    expect(getCheckedExportBatchCellIds()).toEqual(['session-1:RGB']);
  });

  it('remembers selected batch file rows when reopening after canceling the dialog', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    applyBatchTarget(ui, createRgbExportBatchTarget(2));

    const batchButton = document.getElementById('export-image-batch-button') as HTMLButtonElement;
    const deselectAllButton = document.getElementById('export-batch-deselect-all-button') as HTMLButtonElement;
    const cancelButton = document.getElementById('export-batch-dialog-cancel-button') as HTMLButtonElement;

    batchButton.click();
    deselectAllButton.click();
    clickExportBatchFileRow('session-2');
    expect(getCheckedExportBatchCellIds()).toEqual(['session-2:RGB', 'session-2:Z']);
    cancelButton.click();

    batchButton.click();
    expect(getCheckedExportBatchCellIds()).toEqual(['session-2:RGB', 'session-2:Z']);
  });

  it('remembers submitted batch cells when an in-progress export is cancelled', async () => {
    installUiFixture();

    const onExportImageBatch = vi.fn<(_: {
      entries: Array<{ outputFilename: string }>;
    }, signal: AbortSignal) => Promise<void>>((_request, signal) => {
      return new Promise<void>((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          reject(signal.reason);
        }, { once: true });
      });
    });
    const ui = new ViewerUi(createUiCallbacks({ onExportImageBatch }));
    applyBatchTarget(ui, createRgbExportBatchTarget(2));

    const batchButton = document.getElementById('export-image-batch-button') as HTMLButtonElement;
    const deselectAllButton = document.getElementById('export-batch-deselect-all-button') as HTMLButtonElement;
    const submitButton = document.getElementById('export-batch-dialog-submit-button') as HTMLButtonElement;
    const cancelButton = document.getElementById('export-batch-dialog-cancel-button') as HTMLButtonElement;

    batchButton.click();
    deselectAllButton.click();
    clickExportBatchCell('session-2', 'Z');
    submitButton.click();
    await flushMicrotasks();

    expect(onExportImageBatch).toHaveBeenCalledTimes(1);
    expect(onExportImageBatch.mock.calls[0]?.[0].entries.map((entry) => entry.outputFilename)).toEqual([
      'image-2.Z.png'
    ]);

    cancelButton.click();
    await flushMicrotasks();

    batchButton.click();
    expect(getCheckedExportBatchCellIds()).toEqual(['session-2:Z']);
  });

  it('restores split RGB batch mode with the remembered successful cells', async () => {
    installUiFixture();

    const onExportImageBatch = vi.fn<(_: {
      entries: Array<{ outputFilename: string }>;
    }, _signal: AbortSignal) => Promise<void>>(async () => undefined);
    const ui = new ViewerUi(createUiCallbacks({ onExportImageBatch }));
    applyBatchTarget(ui, createRgbExportBatchTarget(1, ['R', 'G', 'B', 'Z']));

    const batchButton = document.getElementById('export-image-batch-button') as HTMLButtonElement;
    const splitToggle = document.getElementById('export-batch-split-toggle-button') as HTMLButtonElement;
    const deselectAllButton = document.getElementById('export-batch-deselect-all-button') as HTMLButtonElement;
    const submitButton = document.getElementById('export-batch-dialog-submit-button') as HTMLButtonElement;

    batchButton.click();
    splitToggle.click();
    deselectAllButton.click();
    clickExportBatchCell('session-1', 'G');
    submitButton.click();
    await flushMicrotasks();

    expect(onExportImageBatch.mock.calls[0]?.[0].entries.map((entry) => entry.outputFilename)).toEqual([
      'image-1.G.png'
    ]);

    batchButton.click();
    expect(splitToggle.getAttribute('aria-pressed')).toBe('true');
    expect(getExportBatchColumnLabels()).toEqual(['R', 'G', 'B', 'Z']);
    expect(getCheckedExportBatchCellIds()).toEqual(['session-1:G']);
  });

  it('sorts equal-order numeric batch export columns naturally', () => {
    const firstChannels = createBatchChannels(['AOV10']);
    const secondChannels = createBatchChannels(['AOV2']);
    const columns = buildExportBatchColumns([
      {
        sessionId: 'session-1',
        filename: 'first.exr',
        label: 'first.exr',
        sourcePath: 'first.exr',
        thumbnailDataUrl: null,
        activeLayer: 0,
        displaySelection: firstChannels[0]!.selection,
        channels: firstChannels
      },
      {
        sessionId: 'session-2',
        filename: 'second.exr',
        label: 'second.exr',
        sourcePath: 'second.exr',
        thumbnailDataUrl: null,
        activeLayer: 0,
        displaySelection: secondChannels[0]!.selection,
        channels: secondChannels
      }
    ]);

    expect(columns.map((column) => column.label)).toEqual(['AOV2', 'AOV10']);
  });

  it('falls back to the default batch selection when remembered cells are incompatible', async () => {
    installUiFixture();

    const onExportImageBatch = vi.fn<(_: {
      entries: Array<{ outputFilename: string }>;
    }, _signal: AbortSignal) => Promise<void>>(async () => undefined);
    const ui = new ViewerUi(createUiCallbacks({ onExportImageBatch }));

    applyBatchTarget(ui, createRgbExportBatchTarget(2));

    const batchButton = document.getElementById('export-image-batch-button') as HTMLButtonElement;
    const deselectAllButton = document.getElementById('export-batch-deselect-all-button') as HTMLButtonElement;
    const submitButton = document.getElementById('export-batch-dialog-submit-button') as HTMLButtonElement;

    batchButton.click();
    deselectAllButton.click();
    clickExportBatchCell('session-2', 'Z');
    submitButton.click();
    await flushMicrotasks();

    applyBatchTarget(ui, createRgbExportBatchTarget(1));

    batchButton.click();
    expect(getCheckedExportBatchCellIds()).toEqual(['session-1:RGB']);
  });

  it('reconciles current batch cells without resetting edits when the target refreshes while open', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    const target = createRgbExportBatchTarget(2);
    applyBatchTarget(ui, target);

    const batchButton = document.getElementById('export-image-batch-button') as HTMLButtonElement;
    const deselectAllButton = document.getElementById('export-batch-deselect-all-button') as HTMLButtonElement;
    const archiveInput = document.getElementById('export-batch-archive-filename-input') as HTMLInputElement;

    batchButton.click();
    deselectAllButton.click();
    clickExportBatchCell('session-2', 'Z');
    archiveInput.value = 'custom-export.zip';

    applyBatchTarget(ui, target);

    expect(archiveInput.value).toBe('custom-export.zip');
    expect(getCheckedExportBatchCellIds()).toEqual(['session-2:Z']);
  });

  it('shows immediate determinate batch export progress and hides it when cancelled', async () => {
    installUiFixture();

    let rejectExport!: (reason?: unknown) => void;
    let reportProgress: ((update: {
      completed: number;
      total: number;
      stage: 'preparing' | 'rendering' | 'encoding' | 'packaging';
      currentFilename?: string;
    }) => void) | undefined;
    const onExportImageBatch = vi.fn((
      _request: unknown,
      signal: AbortSignal,
      onProgress?: typeof reportProgress
    ) => {
      reportProgress = onProgress;
      signal.addEventListener('abort', () => {
        rejectExport(signal.reason);
      }, { once: true });
      return new Promise<void>((_resolve, reject) => {
        rejectExport = reject;
      });
    });
    const ui = new ViewerUi(createUiCallbacks({ onExportImageBatch }));
    applyBatchTarget(ui, createRgbExportBatchTarget(3, ['R', 'G', 'B']));

    (document.getElementById('export-image-batch-button') as HTMLButtonElement).click();
    (document.getElementById('export-batch-select-all-button') as HTMLButtonElement).click();
    (document.getElementById('export-batch-dialog-submit-button') as HTMLButtonElement).click();
    await flushMicrotasks();

    const progress = document.getElementById('export-batch-progress') as HTMLDivElement;
    const progressBar = document.getElementById('export-batch-progress-bar') as HTMLProgressElement;
    const progressLabel = document.getElementById('export-batch-progress-label') as HTMLElement;
    const status = document.getElementById('export-batch-dialog-status') as HTMLElement;
    const dialog = document.getElementById('export-batch-dialog-form') as HTMLFormElement;
    const dialogBody = dialog.querySelector('.app-dialog-body') as HTMLElement;

    expect(progress.parentElement).toBe(dialog);
    expect(dialogBody.contains(progress)).toBe(false);
    expect(progress.nextElementSibling?.classList.contains('app-dialog-actions')).toBe(true);
    expect(progress.classList.contains('hidden')).toBe(false);
    expect(progressBar.max).toBe(3);
    expect(progressBar.value).toBe(0);
    expect(progressLabel.textContent).toBe('Preparing batch export...');
    expect(status.textContent).toBe('Preparing batch export...');

    reportProgress?.({
      completed: 0,
      total: 3,
      stage: 'rendering',
      currentFilename: 'image-1.RGB.png'
    });

    expect(progressBar.value).toBe(0);
    expect(progressLabel.textContent).toBe('Exporting 1 of 3: image-1.RGB.png');
    expect(status.textContent).toBe('Exporting 1 of 3: image-1.RGB.png');

    reportProgress?.({
      completed: 2,
      total: 3,
      stage: 'rendering',
      currentFilename: 'image-3.RGB.png'
    });

    expect(progressBar.value).toBe(2);
    expect(progressLabel.textContent).toBe('Exporting 3 of 3: image-3.RGB.png');
    expect(status.textContent).toBe('Exporting 3 of 3: image-3.RGB.png');

    (document.getElementById('export-batch-dialog-cancel-button') as HTMLButtonElement).click();
    await flushMicrotasks();

    expect(progress.classList.contains('hidden')).toBe(true);
    expect((document.getElementById('export-batch-dialog-backdrop') as HTMLDivElement).classList.contains('hidden')).toBe(true);
  });

  it('defers large batch preview rendering after opening the dialog', async () => {
    installUiFixture();

    const onResolveExportImageBatchPreview = vi.fn<(_request: {
      sessionId: string;
      channelLabel: string;
    }, _signal: AbortSignal) => Promise<ReturnType<typeof createPreviewPixels>>>(async () => createPreviewPixels());
    const ui = new ViewerUi(createUiCallbacks({ onResolveExportImageBatchPreview }));
    const target = createRgbExportBatchTarget(12);
    applyBatchTarget(ui, target);

    (document.getElementById('export-image-batch-button') as HTMLButtonElement).click();

    expect(document.querySelectorAll('.export-batch-cell-preview')).toHaveLength(24);
    expect(onResolveExportImageBatchPreview).not.toHaveBeenCalled();
    ui.dispose();
  });

  it('processes normal batch previews in four-item idle bursts and keeps visible cells first', async () => {
    installUiFixture();
    const idleCallbacks = installDeferredIdleCallbacks();

    const onResolveExportImageBatchPreview = vi.fn<(_request: {
      sessionId: string;
      channelLabel: string;
    }, _signal: AbortSignal) => Promise<ReturnType<typeof createPreviewPixels>>>(async () => createPreviewPixels());
    const ui = new ViewerUi(createUiCallbacks({ onResolveExportImageBatchPreview }));
    const target = createRgbExportBatchTarget(6, ['R', 'G', 'B']);
    applyBatchTarget(ui, target);

    const visiblePreviewIndexes = new Set([0]);
    const rect = (
      top: number,
      bottom: number,
      left = 0,
      right = 96
    ) => ({
      x: left,
      y: top,
      top,
      bottom,
      left,
      right,
      width: right - left,
      height: bottom - top,
      toJSON: () => ({})
    }) as DOMRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('app-dialog-body')) {
        return rect(0, 80, 0, 160);
      }
      if (this.id === 'export-batch-matrix') {
        return rect(0, 420, 0, 160);
      }
      if (this.classList.contains('export-batch-cell-preview')) {
        const previews = Array.from(document.querySelectorAll<HTMLElement>('.export-batch-cell-preview'));
        const index = previews.indexOf(this);
        return visiblePreviewIndexes.has(index)
          ? rect(0, 40)
          : rect(200 + index * 60, 240 + index * 60);
      }
      return rect(200, 200, 0, 0);
    });

    (document.getElementById('export-image-batch-button') as HTMLButtonElement).click();

    expect(document.querySelectorAll('.export-batch-cell-preview')).toHaveLength(6);
    expect(document.querySelectorAll('.export-batch-cell-preview.is-loading')).toHaveLength(1);
    expect(document.querySelectorAll('.export-batch-cell-preview.is-unavailable')).toHaveLength(0);
    expect(onResolveExportImageBatchPreview).not.toHaveBeenCalled();

    await flushPreviewWorkMicrotasks();
    idleCallbacks.shift()?.();
    await flushPreviewWorkMicrotasks();

    expect(onResolveExportImageBatchPreview.mock.calls.map(([request]) => request.sessionId)).toEqual([
      'session-1',
      'session-2',
      'session-3',
      'session-4'
    ]);

    visiblePreviewIndexes.clear();
    visiblePreviewIndexes.add(5);
    const batchDialogBody = document.querySelector<HTMLElement>('#export-batch-dialog-form .app-dialog-body');
    expect(batchDialogBody).not.toBeNull();
    batchDialogBody!.dispatchEvent(new Event('scroll'));
    await flushPreviewWorkMicrotasks();
    idleCallbacks.shift()?.();
    await flushPreviewWorkMicrotasks();

    expect(onResolveExportImageBatchPreview.mock.calls.map(([request]) => request.sessionId)).toEqual([
      'session-1',
      'session-2',
      'session-3',
      'session-4',
      'session-6',
      'session-5'
    ]);
    ui.dispose();
  });

  it('prioritizes checked batch preview cells before unchecked cells', async () => {
    installUiFixture();

    const onResolveExportImageBatchPreview = vi.fn<(_request: {
      sessionId: string;
      channelLabel: string;
    }, _signal: AbortSignal) => Promise<ReturnType<typeof createPreviewPixels>>>(async () => createPreviewPixels());
    const ui = new ViewerUi(createUiCallbacks({ onResolveExportImageBatchPreview }));
    const target = createRgbExportBatchTarget(1);
    applyBatchTarget(ui, target);

    (document.getElementById('export-image-batch-button') as HTMLButtonElement).click();
    await flushBatchPreviewQueue();

    expect(onResolveExportImageBatchPreview.mock.calls.map(([request]) => request.channelLabel)).toEqual([
      'RGB',
      'Z'
    ]);
    ui.dispose();
  });

  it('keeps screenshot batch previews to one item per idle slot', async () => {
    installUiFixture();
    const idleCallbacks = installDeferredIdleCallbacks();

    const onResolveExportImageBatchPreview = vi.fn<(_request: {
      sessionId: string;
      mode?: 'image' | 'screenshot';
    }, _signal: AbortSignal) => Promise<ReturnType<typeof createPreviewPixels>>>(async () => createPreviewPixels());
    const ui = new ViewerUi(createUiCallbacks({ onResolveExportImageBatchPreview }));
    const target = createRgbExportBatchTarget(3, ['R', 'G', 'B']);
    applyBatchTarget(ui, target);
    openScreenshotBatchDialog(ui);

    await flushPreviewWorkMicrotasks();
    idleCallbacks.shift()?.();
    await flushPreviewWorkMicrotasks();

    expect(onResolveExportImageBatchPreview.mock.calls.map(([request]) => request.sessionId)).toEqual([
      'session-1'
    ]);
    expect(onResolveExportImageBatchPreview.mock.calls[0]?.[0].mode).toBe('screenshot');

    await flushPreviewWorkMicrotasks();
    idleCallbacks.shift()?.();
    await flushPreviewWorkMicrotasks();

    expect(onResolveExportImageBatchPreview.mock.calls.map(([request]) => request.sessionId)).toEqual([
      'session-1',
      'session-2'
    ]);
    ui.dispose();
  });

  it('stops a preview burst when the dialog closes during an in-flight preview', async () => {
    installUiFixture();
    const idleCallbacks = installDeferredIdleCallbacks();
    const firstPreview = createDeferred<ReturnType<typeof createPreviewPixels>>();

    const onResolveExportImageBatchPreview = vi
      .fn<(_request: { sessionId: string }, _signal: AbortSignal) => Promise<ReturnType<typeof createPreviewPixels>>>()
      .mockImplementation(() => (
        onResolveExportImageBatchPreview.mock.calls.length === 1
          ? firstPreview.promise
          : Promise.resolve(createPreviewPixels())
      ));
    const ui = new ViewerUi(createUiCallbacks({ onResolveExportImageBatchPreview }));
    const target = createRgbExportBatchTarget(4, ['R', 'G', 'B']);
    applyBatchTarget(ui, target);

    (document.getElementById('export-image-batch-button') as HTMLButtonElement).click();
    await flushPreviewWorkMicrotasks();
    idleCallbacks.shift()?.();
    await flushPreviewWorkMicrotasks();

    expect(onResolveExportImageBatchPreview).toHaveBeenCalledTimes(1);

    (document.getElementById('export-batch-dialog-cancel-button') as HTMLButtonElement).click();
    firstPreview.resolve(createPreviewPixels());
    await flushPreviewWorkMicrotasks();

    expect(onResolveExportImageBatchPreview).toHaveBeenCalledTimes(1);
    ui.dispose();
  });

  it('reprioritizes pending batch previews when a new cell scrolls horizontally into view', async () => {
    installUiFixture();
    const idleCallbacks = installDeferredIdleCallbacks();

    const onResolveExportImageBatchPreview = vi.fn<(_request: {
      sessionId: string;
      channelLabel: string;
    }, _signal: AbortSignal) => Promise<ReturnType<typeof createPreviewPixels>>>(async () => createPreviewPixels());
    const ui = new ViewerUi(createUiCallbacks({ onResolveExportImageBatchPreview }));
    const target = createRgbExportBatchTarget(6, ['R', 'G', 'B']);
    applyBatchTarget(ui, target);

    const visiblePreviewIndexes = new Set([0]);
    const rect = (
      top: number,
      bottom: number,
      left = 0,
      right = 96
    ) => ({
      x: left,
      y: top,
      top,
      bottom,
      left,
      right,
      width: right - left,
      height: bottom - top,
      toJSON: () => ({})
    }) as DOMRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('app-dialog-body')) {
        return rect(0, 120, 0, 160);
      }
      if (this.id === 'export-batch-matrix') {
        return rect(0, 120, 0, 160);
      }
      if (this.classList.contains('export-batch-cell-preview')) {
        const previews = Array.from(document.querySelectorAll<HTMLElement>('.export-batch-cell-preview'));
        const index = previews.indexOf(this);
        return visiblePreviewIndexes.has(index) ? rect(0, 40) : rect(0, 40, 220, 316);
      }
      return rect(200, 200, 0, 0);
    });

    (document.getElementById('export-image-batch-button') as HTMLButtonElement).click();

    await flushPreviewWorkMicrotasks();
    idleCallbacks.shift()?.();
    await flushPreviewWorkMicrotasks();

    expect(onResolveExportImageBatchPreview.mock.calls.map(([request]) => request.sessionId)).toEqual([
      'session-1',
      'session-2',
      'session-3',
      'session-4'
    ]);

    visiblePreviewIndexes.clear();
    visiblePreviewIndexes.add(5);
    (document.getElementById('export-batch-matrix') as HTMLElement).dispatchEvent(new Event('scroll'));
    await flushPreviewWorkMicrotasks();
    idleCallbacks.shift()?.();
    await flushPreviewWorkMicrotasks();

    expect(onResolveExportImageBatchPreview.mock.calls.map(([request]) => request.sessionId)).toEqual([
      'session-1',
      'session-2',
      'session-3',
      'session-4',
      'session-6',
      'session-5'
    ]);
    ui.dispose();
  });

  it('debounces screenshot batch preview refreshes while output size changes', async () => {
    vi.useFakeTimers();
    installUiFixture();

    const onResolveExportImageBatchPreview = vi.fn<(_request: {
      sessionId: string;
      channelLabel: string;
      mode?: 'image' | 'screenshot';
      outputWidth?: number;
      outputHeight?: number;
    }, _signal: AbortSignal) => Promise<ReturnType<typeof createPreviewPixels>>>(async () => createPreviewPixels());
    const ui = new ViewerUi(createUiCallbacks({ onResolveExportImageBatchPreview }));
    const target = createRgbExportBatchTarget(2, ['R', 'G', 'B']);
    applyBatchTarget(ui, target);
    openScreenshotBatchDialog(ui, { x: 20, y: 10, width: 120, height: 60 });

    const widthInput = document.getElementById('export-batch-width-input') as HTMLInputElement;
    const heightInput = document.getElementById('export-batch-height-input') as HTMLInputElement;

    widthInput.value = '180';
    widthInput.dispatchEvent(new Event('input', { bubbles: true }));
    widthInput.value = '240';
    widthInput.dispatchEvent(new Event('input', { bubbles: true }));
    widthInput.value = '360';
    widthInput.dispatchEvent(new Event('input', { bubbles: true }));

    expect(heightInput.value).toBe('180');
    expect(onResolveExportImageBatchPreview).not.toHaveBeenCalled();

    await flushBatchPreviewQueue({ includeScreenshotSizeDebounce: true });

    expect(onResolveExportImageBatchPreview).toHaveBeenCalledTimes(2);
    expect(onResolveExportImageBatchPreview.mock.calls.map(([request]) => ({
      mode: request.mode,
      outputWidth: request.outputWidth,
      outputHeight: request.outputHeight
    }))).toEqual([
      { mode: 'screenshot', outputWidth: 360, outputHeight: 180 },
      { mode: 'screenshot', outputWidth: 360, outputHeight: 180 }
    ]);
    ui.dispose();
  });

  it('clears screenshot batch previews and disables export when output dimensions are invalid', async () => {
    vi.useFakeTimers();
    installUiFixture();

    const onResolveExportImageBatchPreview = vi.fn<(_request: {
      sessionId: string;
      channelLabel: string;
    }, _signal: AbortSignal) => Promise<ReturnType<typeof createPreviewPixels>>>(async () => createPreviewPixels());
    const ui = new ViewerUi(createUiCallbacks({ onResolveExportImageBatchPreview }));
    const target = createRgbExportBatchTarget(1, ['R', 'G', 'B']);
    applyBatchTarget(ui, target);
    openScreenshotBatchDialog(ui);

    const widthInput = document.getElementById('export-batch-width-input') as HTMLInputElement;
    const submitButton = document.getElementById('export-batch-dialog-submit-button') as HTMLButtonElement;
    const status = document.getElementById('export-batch-dialog-status') as HTMLElement;

    widthInput.value = '';
    widthInput.dispatchEvent(new Event('input', { bubbles: true }));
    await flushBatchPreviewQueue({ includeScreenshotSizeDebounce: true });

    expect(submitButton.disabled).toBe(true);
    expect(status.textContent).toBe('Enter a positive width and height.');
    expect(onResolveExportImageBatchPreview).not.toHaveBeenCalled();
    expect(document.querySelectorAll('.export-batch-cell-preview-image')).toHaveLength(0);
    expect(document.querySelector('.export-batch-cell-preview')?.classList.contains('is-unavailable')).toBe(true);
    ui.dispose();
  });

  it('can use source paths for batch export filenames when Open Files names are disabled', async () => {
    installUiFixture();

    const onExportImageBatch = vi.fn<(_: {
      archiveFilename: string;
      entries: Array<{ outputFilename: string }>;
      format: 'png-zip';
    }, _signal: AbortSignal) => Promise<void>>(async () => undefined);
    const ui = new ViewerUi(createUiCallbacks({ onExportImageBatch }));
    const rgbSelection = {
      kind: 'channelRgb' as const,
      r: 'R',
      g: 'G',
      b: 'B',
      alpha: null
    };

    ui.setOpenedImageOptions([{ id: 'session-1', label: 'Hero Plate.exr' }], 'session-1');
    ui.setExportBatchTarget({
      archiveFilename: 'openexr-export.zip',
      activeSessionId: 'session-1',
      files: [{
        sessionId: 'session-1',
        filename: 'beauty.exr',
        label: 'Hero Plate.exr',
        sourcePath: 'shots/beauty.exr',
        thumbnailDataUrl: null,
        activeLayer: 0,
        displaySelection: rgbSelection,
        channels: [{
          value: 'group:',
          label: 'RGB',
          selectionKey: 'channelRgb:R:G:B:',
          selection: rgbSelection,
          swatches: ['#ff6570', '#6bd66f', '#51aefe'],
          mergedOrder: 0,
          splitOrder: 0
        }]
      }]
    });

    (document.getElementById('export-image-batch-button') as HTMLButtonElement).click();
    const useOpenFilesNamesCheckbox = document.getElementById(
      'export-batch-use-open-files-names-checkbox'
    ) as HTMLInputElement;
    expect(useOpenFilesNamesCheckbox.checked).toBe(true);

    useOpenFilesNamesCheckbox.checked = false;
    (document.getElementById('export-batch-dialog-submit-button') as HTMLButtonElement).click();
    await flushMicrotasks();

    expect(onExportImageBatch).toHaveBeenCalledTimes(1);
    expect(onExportImageBatch.mock.calls[0]?.[0].entries.map((entry) => entry.outputFilename)).toEqual([
      'shots/beauty.RGB.png'
    ]);

    (document.getElementById('export-image-batch-button') as HTMLButtonElement).click();
    expect(useOpenFilesNamesCheckbox.checked).toBe(true);
  });

  it('renders wide and tall batch export thumbnails inside fit-to-frame preview elements', async () => {
    installUiFixture();

    const onResolveExportImageBatchPreview = vi
      .fn<(_request: {
        sessionId: string;
        activeLayer: number;
        displaySelection: unknown;
        channelLabel: string;
      }, _signal: AbortSignal) => Promise<ReturnType<typeof createPreviewPixels>>>()
      .mockResolvedValueOnce(createPreviewPixels(96, 12))
      .mockResolvedValueOnce(createPreviewPixels(12, 96));
    const ui = new ViewerUi(createUiCallbacks({ onResolveExportImageBatchPreview }));
    const rgbSelection = {
      kind: 'channelRgb' as const,
      r: 'R',
      g: 'G',
      b: 'B',
      alpha: null
    };
    const depthSelection = {
      kind: 'channelMono' as const,
      channel: 'Z',
      alpha: null
    };

    ui.setOpenedImageOptions([{ id: 'session-1', label: 'beauty.exr' }], 'session-1');
    ui.setExportBatchTarget({
      archiveFilename: 'openexr-export.zip',
      activeSessionId: 'session-1',
      files: [{
        sessionId: 'session-1',
        filename: 'beauty.exr',
        label: 'beauty.exr',
        sourcePath: 'beauty.exr',
        thumbnailDataUrl: 'data:image/png;base64,filethumbnail',
        activeLayer: 0,
        displaySelection: rgbSelection,
        channels: [
          {
            value: 'group:',
            label: 'RGB',
            selectionKey: 'channelRgb:R:G:B:',
            selection: rgbSelection,
            swatches: ['#ff6570', '#6bd66f', '#51aefe'],
            mergedOrder: 0,
            splitOrder: 0
          },
          {
            value: 'channel:Z',
            label: 'Z',
            selectionKey: 'channelMono:Z:',
            selection: depthSelection,
            swatches: ['#8f83e6'],
            mergedOrder: 1,
            splitOrder: 1
          }
        ]
      }]
    });

    (document.getElementById('export-image-batch-button') as HTMLButtonElement).click();
    await flushBatchPreviewQueue();

    const previewImages = Array.from(document.querySelectorAll<HTMLImageElement>('.export-batch-cell-preview-image'));
    expect(previewImages).toHaveLength(2);
    expect(previewImages.every((image) => image.closest('.export-batch-cell-preview'))).toBe(true);
    expect(document.querySelector('.export-batch-file-toggle .opened-file-thumbnail')).toBeNull();

    const previewImageRule = readStyleRule('.export-batch-cell-preview-image');
    expect(previewImageRule).toContain('width: 100%;');
    expect(previewImageRule).toContain('height: 100%;');
    expect(previewImageRule).toContain('object-fit: contain;');
    expect(previewImageRule).toContain('object-position: center;');
    expect(previewImageRule).not.toContain('object-fit: cover;');
    const previewFrameRule = readStyleRule('.export-batch-cell-preview');
    expect(previewFrameRule).toContain('overflow: hidden;');
    expect(previewFrameRule).toContain('background: #161b24;');
    expect(previewFrameRule).not.toContain('linear-gradient');
  });

  it('opens batch export in merged mode and submits the merged RGB default', async () => {
    installUiFixture();

    const onExportImageBatch = vi.fn<(_: {
      archiveFilename: string;
      entries: Array<{ outputFilename: string }>;
      format: 'png-zip';
    }, _signal: AbortSignal) => Promise<void>>(async () => undefined);
    const ui = new ViewerUi(createUiCallbacks({ onExportImageBatch }));
    const rgbSelection = {
      kind: 'channelRgb' as const,
      r: 'R',
      g: 'G',
      b: 'B',
      alpha: null
    };

    ui.setOpenedImageOptions([{ id: 'session-1', label: 'beauty.exr' }], 'session-1');
    ui.setExportBatchTarget({
      archiveFilename: 'openexr-export.zip',
      activeSessionId: 'session-1',
      files: [{
        sessionId: 'session-1',
        filename: 'beauty.exr',
        label: 'beauty.exr',
        sourcePath: 'beauty.exr',
        thumbnailDataUrl: null,
        activeLayer: 0,
        displaySelection: rgbSelection,
        channels: createBatchChannels(['R', 'G', 'B', 'Z'])
      }]
    });

    (document.getElementById('export-image-batch-button') as HTMLButtonElement).click();

    const splitToggle = document.getElementById('export-batch-split-toggle-button') as HTMLButtonElement;
    expect(splitToggle.classList.contains('hidden')).toBe(false);
    expect(splitToggle.getAttribute('aria-pressed')).toBe('false');
    expect(getExportBatchColumnLabels()).toEqual(['RGB', 'Z']);

    (document.getElementById('export-batch-dialog-submit-button') as HTMLButtonElement).click();
    await flushMicrotasks();

    expect(onExportImageBatch).toHaveBeenCalledTimes(1);
    expect(onExportImageBatch.mock.calls[0]?.[0].entries.map((entry) => entry.outputFilename)).toEqual([
      'beauty.RGB.png'
    ]);
  });

  it('selects only visible split RGB batch columns after switching to split mode', async () => {
    installUiFixture();

    const onExportImageBatch = vi.fn<(_: {
      archiveFilename: string;
      entries: Array<{ outputFilename: string }>;
      format: 'png-zip';
    }, _signal: AbortSignal) => Promise<void>>(async () => undefined);
    const ui = new ViewerUi(createUiCallbacks({ onExportImageBatch }));
    const rgbaSelection = {
      kind: 'channelRgb' as const,
      r: 'R',
      g: 'G',
      b: 'B',
      alpha: 'A'
    };

    ui.setOpenedImageOptions([{ id: 'session-1', label: 'beauty.exr' }], 'session-1');
    ui.setExportBatchTarget({
      archiveFilename: 'openexr-export.zip',
      activeSessionId: 'session-1',
      files: [{
        sessionId: 'session-1',
        filename: 'beauty.exr',
        label: 'beauty.exr',
        sourcePath: 'beauty.exr',
        thumbnailDataUrl: null,
        activeLayer: 0,
        displaySelection: rgbaSelection,
        channels: createBatchChannels(['R', 'G', 'B', 'A'])
      }]
    });

    (document.getElementById('export-image-batch-button') as HTMLButtonElement).click();
    const splitToggle = document.getElementById('export-batch-split-toggle-button') as HTMLButtonElement;
    const selectAllButton = document.getElementById('export-batch-select-all-button') as HTMLButtonElement;
    splitToggle.click();

    expect(splitToggle.getAttribute('aria-pressed')).toBe('true');
    expect(getExportBatchColumnLabels()).toEqual(['R', 'G', 'B', 'A']);
    expect(getCheckedExportBatchCellColumnKeys()).toEqual(['R']);

    selectAllButton.click();
    expect(getCheckedExportBatchCellColumnKeys()).toEqual(['R', 'G', 'B', 'A']);

    (document.getElementById('export-batch-dialog-submit-button') as HTMLButtonElement).click();
    await flushMicrotasks();

    expect(onExportImageBatch).toHaveBeenCalledTimes(1);
    expect(onExportImageBatch.mock.calls[0]?.[0].entries.map((entry) => entry.outputFilename)).toEqual([
      'beauty.R.png',
      'beauty.G.png',
      'beauty.B.png',
      'beauty.A.png'
    ]);
  });

  it('dedupes multiple split RGB checks when toggling batch export back to merged mode', async () => {
    installUiFixture();

    const onExportImageBatch = vi.fn<(_: {
      archiveFilename: string;
      entries: Array<{ outputFilename: string }>;
      format: 'png-zip';
    }, _signal: AbortSignal) => Promise<void>>(async () => undefined);
    const ui = new ViewerUi(createUiCallbacks({ onExportImageBatch }));
    const rgbSelection = {
      kind: 'channelRgb' as const,
      r: 'R',
      g: 'G',
      b: 'B',
      alpha: null
    };

    ui.setOpenedImageOptions([{ id: 'session-1', label: 'beauty.exr' }], 'session-1');
    ui.setExportBatchTarget({
      archiveFilename: 'openexr-export.zip',
      activeSessionId: 'session-1',
      files: [{
        sessionId: 'session-1',
        filename: 'beauty.exr',
        label: 'beauty.exr',
        sourcePath: 'beauty.exr',
        thumbnailDataUrl: null,
        activeLayer: 0,
        displaySelection: rgbSelection,
        channels: createBatchChannels(['R', 'G', 'B'])
      }]
    });

    (document.getElementById('export-image-batch-button') as HTMLButtonElement).click();
    const splitToggle = document.getElementById('export-batch-split-toggle-button') as HTMLButtonElement;
    splitToggle.click();

    const rowToggle = document.querySelector<HTMLInputElement>(
      'input[data-batch-toggle="row"][data-session-id="session-1"]'
    );
    expect(rowToggle).not.toBeNull();
    rowToggle!.click();

    expect(getCheckedExportBatchCellColumnKeys()).toEqual(['R', 'G', 'B']);

    splitToggle.click();

    expect(splitToggle.getAttribute('aria-pressed')).toBe('false');
    expect(getExportBatchColumnLabels()).toEqual(['RGB']);
    expect(getCheckedExportBatchCellColumnKeys()).toEqual(['RGB']);

    (document.getElementById('export-batch-dialog-submit-button') as HTMLButtonElement).click();
    await flushMicrotasks();

    expect(onExportImageBatch).toHaveBeenCalledTimes(1);
    expect(onExportImageBatch.mock.calls[0]?.[0].entries.map((entry) => entry.outputFilename)).toEqual([
      'beauty.RGB.png'
    ]);
  });

  it('hides the batch split RGB button when no batch channels can be split', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    const depthSelection = {
      kind: 'channelMono' as const,
      channel: 'Z',
      alpha: null
    };

    ui.setOpenedImageOptions([{ id: 'session-1', label: 'depth.exr' }], 'session-1');
    ui.setExportBatchTarget({
      archiveFilename: 'openexr-export.zip',
      activeSessionId: 'session-1',
      files: [{
        sessionId: 'session-1',
        filename: 'depth.exr',
        label: 'depth.exr',
        sourcePath: 'depth.exr',
        thumbnailDataUrl: null,
        activeLayer: 0,
        displaySelection: depthSelection,
        channels: createBatchChannels(['Z'])
      }]
    });

    (document.getElementById('export-image-batch-button') as HTMLButtonElement).click();

    const splitToggle = document.getElementById('export-batch-split-toggle-button') as HTMLButtonElement;
    expect(splitToggle.classList.contains('hidden')).toBe(true);
    expect(splitToggle.disabled).toBe(true);
    expect(getExportBatchColumnLabels()).toEqual(['Z']);
  });

  it('aborts pending batch exports from the dialog cancel button', async () => {
    installUiFixture();

    const onExportImageBatch = vi.fn<(_: unknown, signal: AbortSignal) => Promise<void>>((_request, signal) => {
      return new Promise<void>((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          reject(signal.reason);
        }, { once: true });
      });
    });
    const ui = new ViewerUi(createUiCallbacks({ onExportImageBatch }));
    const rgbSelection = {
      kind: 'channelRgb' as const,
      r: 'R',
      g: 'G',
      b: 'B',
      alpha: null
    };
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'beauty.exr' }], 'session-1');
    ui.setExportBatchTarget({
      archiveFilename: 'openexr-export.zip',
      activeSessionId: 'session-1',
      files: [{
        sessionId: 'session-1',
        filename: 'beauty.exr',
        label: 'beauty.exr',
        sourcePath: 'beauty.exr',
        thumbnailDataUrl: null,
        activeLayer: 0,
        displaySelection: rgbSelection,
        channels: [{
          value: 'group:',
          label: 'RGB',
          selectionKey: 'channelRgb:R:G:B:',
          selection: rgbSelection,
          swatches: ['#ff6570', '#6bd66f', '#51aefe'],
          mergedOrder: 0,
          splitOrder: 0
        }]
      }]
    });

    (document.getElementById('export-image-batch-button') as HTMLButtonElement).click();
    (document.getElementById('export-batch-dialog-submit-button') as HTMLButtonElement).click();
    await flushMicrotasks();

    const signal = onExportImageBatch.mock.calls[0]?.[1] as AbortSignal;
    expect(signal.aborted).toBe(false);

    (document.getElementById('export-batch-dialog-cancel-button') as HTMLButtonElement).click();
    await flushMicrotasks();

    expect(signal.aborted).toBe(true);
    expect((document.getElementById('export-batch-dialog-backdrop') as HTMLDivElement).classList.contains('hidden')).toBe(true);
  });

  it('builds stable batch export filenames from source paths and channel labels', () => {
    const used = new Map<string, number>();

    expect(buildExportBatchChannelFilenameToken('Stokes AoLP')).toBe('AoLP');
    expect(buildExportBatchChannelFilenameToken('S1/S0.(R,G,B)')).toBe('S1_over_S0.RGB');
    expect(buildExportBatchOutputFilename('shots/a/beauty.exr', 'RGB', used)).toBe('shots/a/beauty.RGB.png');
    expect(buildExportBatchOutputFilename('shots/a/beauty.exr', 'RGB', used)).toBe('shots/a/beauty.RGB (2).png');
    expect(buildExportBatchScreenshotOutputFilename('shots/a/beauty.exr', 'RGB', used)).toBe('shots/a/beauty-screenshot.RGB.png');
    expect(buildExportBatchScreenshotOutputFilename('shots/a/beauty.exr', 'RGB', used, { index: 0, count: 2 })).toBe(
      'shots/a/beauty-screenshot.R1.RGB.png'
    );
  });

  it('requests and renders a colormap export preview when the dialog opens', async () => {
    installUiFixture();

    const onResolveExportColormapPreview = vi.fn(async () => createPreviewPixels(32, 2));
    const ui = new ViewerUi(createUiCallbacks({ onResolveExportColormapPreview }));
    ui.setColormapOptions([{ id: '0', label: 'Viridis' }], '0');
    ui.setActiveColormap('0');

    const exportButton = document.getElementById('export-colormap-button') as HTMLButtonElement;
    const dialogBackdrop = document.getElementById('export-colormap-dialog-backdrop') as HTMLDivElement;
    const previewCanvas = document.getElementById('export-colormap-preview-canvas') as HTMLCanvasElement;
    const previewStatus = document.getElementById('export-colormap-preview-status') as HTMLElement;

    exportButton.click();
    await flushMicrotasks();

    expect(dialogBackdrop.classList.contains('hidden')).toBe(false);
    expect(onResolveExportColormapPreview).toHaveBeenCalledWith({
      colormapId: '0',
      width: 256,
      height: 16,
      orientation: 'horizontal'
    }, expect.any(AbortSignal));
    expect(previewCanvas.classList.contains('hidden')).toBe(false);
    expect(previewCanvas.width).toBe(32);
    expect(previewCanvas.height).toBe(2);
    expect(previewStatus.classList.contains('hidden')).toBe(true);
  });

  it('refreshes the colormap export preview when dialog settings change', async () => {
    installUiFixture();

    const onResolveExportColormapPreview = vi.fn(async () => createPreviewPixels());
    const ui = new ViewerUi(createUiCallbacks({ onResolveExportColormapPreview }));
    ui.setColormapOptions([
      { id: '0', label: 'Viridis' },
      { id: '1', label: 'RdBu' }
    ], '0');
    ui.setActiveColormap('0');

    const exportButton = document.getElementById('export-colormap-button') as HTMLButtonElement;
    const colormapSelect = document.getElementById('export-colormap-select') as HTMLSelectElement;
    const orientationSelect = document.getElementById('export-colormap-orientation-select') as HTMLSelectElement;
    const widthInput = document.getElementById('export-colormap-width-input') as HTMLInputElement;
    const heightInput = document.getElementById('export-colormap-height-input') as HTMLInputElement;

    exportButton.click();
    await flushMicrotasks();

    colormapSelect.value = '1';
    colormapSelect.dispatchEvent(new Event('change', { bubbles: true }));
    orientationSelect.value = 'vertical';
    orientationSelect.dispatchEvent(new Event('change', { bubbles: true }));
    widthInput.value = '32';
    widthInput.dispatchEvent(new Event('input', { bubbles: true }));
    heightInput.value = '8';
    heightInput.dispatchEvent(new Event('input', { bubbles: true }));
    await flushMicrotasks();

    expect(onResolveExportColormapPreview).toHaveBeenNthCalledWith(1, {
      colormapId: '0',
      width: 256,
      height: 16,
      orientation: 'horizontal'
    }, expect.any(AbortSignal));
    expect(onResolveExportColormapPreview).toHaveBeenNthCalledWith(2, {
      colormapId: '1',
      width: 256,
      height: 16,
      orientation: 'horizontal'
    }, expect.any(AbortSignal));
    expect(onResolveExportColormapPreview).toHaveBeenNthCalledWith(3, {
      colormapId: '1',
      width: 256,
      height: 16,
      orientation: 'vertical'
    }, expect.any(AbortSignal));
    expect(onResolveExportColormapPreview).toHaveBeenNthCalledWith(4, {
      colormapId: '1',
      width: 32,
      height: 16,
      orientation: 'vertical'
    }, expect.any(AbortSignal));
    expect(onResolveExportColormapPreview).toHaveBeenNthCalledWith(5, {
      colormapId: '1',
      width: 32,
      height: 8,
      orientation: 'vertical'
    }, expect.any(AbortSignal));
  });

  it('shows preview-specific validation when dimensions are invalid without submitting export', async () => {
    installUiFixture();

    const onExportColormap = vi.fn(async () => undefined);
    const onResolveExportColormapPreview = vi.fn(async () => createPreviewPixels(24, 2));
    const ui = new ViewerUi(createUiCallbacks({ onExportColormap, onResolveExportColormapPreview }));
    ui.setColormapOptions([{ id: '0', label: 'Viridis' }], '0');

    const exportButton = document.getElementById('export-colormap-button') as HTMLButtonElement;
    const widthInput = document.getElementById('export-colormap-width-input') as HTMLInputElement;
    const previewCanvas = document.getElementById('export-colormap-preview-canvas') as HTMLCanvasElement;
    const previewStatus = document.getElementById('export-colormap-preview-status') as HTMLElement;
    const submitError = document.getElementById('export-colormap-dialog-error') as HTMLElement;

    exportButton.click();
    await flushMicrotasks();
    expect(onResolveExportColormapPreview).toHaveBeenCalledTimes(1);
    expect(previewCanvas.classList.contains('hidden')).toBe(false);

    widthInput.value = '';
    widthInput.dispatchEvent(new Event('input', { bubbles: true }));
    await flushMicrotasks();

    expect(onResolveExportColormapPreview).toHaveBeenCalledTimes(1);
    expect(previewCanvas.classList.contains('hidden')).toBe(true);
    expect(previewStatus.textContent).toBe('Enter a valid width and height to preview.');
    expect(submitError.classList.contains('hidden')).toBe(true);
    expect(onExportColormap).not.toHaveBeenCalled();
  });

  it('ignores stale preview responses when a newer request resolves later', async () => {
    installUiFixture();

    const firstPreview = createDeferred<ReturnType<typeof createPreviewPixels>>();
    const secondPreview = createDeferred<ReturnType<typeof createPreviewPixels>>();
    const onResolveExportColormapPreview = vi
      .fn<(_: {
        colormapId: string;
        width: number;
        height: number;
        orientation: 'horizontal' | 'vertical';
      }, signal: AbortSignal) => Promise<ReturnType<typeof createPreviewPixels>>>()
      .mockReturnValueOnce(firstPreview.promise)
      .mockReturnValueOnce(secondPreview.promise);
    const ui = new ViewerUi(createUiCallbacks({ onResolveExportColormapPreview }));
    ui.setColormapOptions([{ id: '0', label: 'Viridis' }], '0');

    const exportButton = document.getElementById('export-colormap-button') as HTMLButtonElement;
    const widthInput = document.getElementById('export-colormap-width-input') as HTMLInputElement;
    const previewCanvas = document.getElementById('export-colormap-preview-canvas') as HTMLCanvasElement;
    const previewStatus = document.getElementById('export-colormap-preview-status') as HTMLElement;

    exportButton.click();
    await flushMicrotasks();

    widthInput.value = '512';
    widthInput.dispatchEvent(new Event('input', { bubbles: true }));
    await flushMicrotasks();

    firstPreview.resolve(createPreviewPixels(12, 1));
    await flushMicrotasks();

    expect(previewCanvas.classList.contains('hidden')).toBe(true);
    expect(previewStatus.textContent).toBe('Loading preview...');

    secondPreview.resolve(createPreviewPixels(18, 3));
    await flushMicrotasks();

    expect(previewCanvas.classList.contains('hidden')).toBe(false);
    expect(previewCanvas.width).toBe(18);
    expect(previewCanvas.height).toBe(3);
    expect(previewStatus.classList.contains('hidden')).toBe(true);
  });

  it('aborts pending preview work on close and starts cleanly when reopened', async () => {
    installUiFixture();

    const firstPreview = createDeferred<ReturnType<typeof createPreviewPixels>>();
    const onResolveExportColormapPreview = vi
      .fn<(_: {
        colormapId: string;
        width: number;
        height: number;
        orientation: 'horizontal' | 'vertical';
      }, signal: AbortSignal) => Promise<ReturnType<typeof createPreviewPixels>>>()
      .mockReturnValueOnce(firstPreview.promise)
      .mockResolvedValueOnce(createPreviewPixels(20, 4));
    const ui = new ViewerUi(createUiCallbacks({ onResolveExportColormapPreview }));
    ui.setColormapOptions([{ id: '0', label: 'Viridis' }], '0');

    const exportButton = document.getElementById('export-colormap-button') as HTMLButtonElement;
    const cancelButton = document.getElementById('export-colormap-dialog-cancel-button') as HTMLButtonElement;
    const dialogBackdrop = document.getElementById('export-colormap-dialog-backdrop') as HTMLDivElement;
    const previewCanvas = document.getElementById('export-colormap-preview-canvas') as HTMLCanvasElement;
    const previewStatus = document.getElementById('export-colormap-preview-status') as HTMLElement;

    exportButton.click();
    await flushMicrotasks();

    const initialSignal = onResolveExportColormapPreview.mock.calls[0]?.[1] as AbortSignal;
    cancelButton.click();
    await flushMicrotasks();

    expect(initialSignal.aborted).toBe(true);
    expect(dialogBackdrop.classList.contains('hidden')).toBe(true);
    expect(previewCanvas.classList.contains('hidden')).toBe(true);
    expect(previewStatus.classList.contains('hidden')).toBe(true);

    firstPreview.resolve(createPreviewPixels(10, 2));
    await flushMicrotasks();

    exportButton.click();
    await flushMicrotasks();

    expect(onResolveExportColormapPreview).toHaveBeenCalledTimes(2);
    expect(previewCanvas.classList.contains('hidden')).toBe(false);
    expect(previewCanvas.width).toBe(20);
    expect(previewCanvas.height).toBe(4);
  });

  it('opens the colormap export dialog with defaults and normalizes the filename', async () => {
    installUiFixture();

    const onExportColormap = vi.fn(async () => undefined);
    const ui = new ViewerUi(createUiCallbacks({ onExportColormap }));
    ui.setColormapOptions([{ id: '0', label: 'Red / Black / Green' }], '0');
    ui.setActiveColormap('0');

    const exportButton = document.getElementById('export-colormap-button') as HTMLButtonElement;
    const dialogBackdrop = document.getElementById('export-colormap-dialog-backdrop') as HTMLDivElement;
    const colormapSelect = document.getElementById('export-colormap-select') as HTMLSelectElement;
    const widthInput = document.getElementById('export-colormap-width-input') as HTMLInputElement;
    const heightInput = document.getElementById('export-colormap-height-input') as HTMLInputElement;
    const orientationSelect = document.getElementById('export-colormap-orientation-select') as HTMLSelectElement;
    const compressionInput = document.getElementById('export-colormap-compression-input') as HTMLInputElement;
    const filenameInput = document.getElementById('export-colormap-filename-input') as HTMLInputElement;
    const submitButton = document.getElementById('export-colormap-dialog-submit-button') as HTMLButtonElement;

    exportButton.click();

    expect(dialogBackdrop.classList.contains('hidden')).toBe(false);
    expect(colormapSelect.value).toBe('0');
    expect(widthInput.value).toBe('256');
    expect(heightInput.value).toBe('16');
    expect(orientationSelect.value).toBe('horizontal');
    expect(compressionInput.value).toBe('9');
    expect(filenameInput.value).toBe('Red-Black-Green.png');

    filenameInput.value = 'paper-ready';
    compressionInput.value = '4';
    submitButton.click();
    await flushMicrotasks();

    expect(onExportColormap).toHaveBeenCalledWith({
      colormapId: '0',
      width: 256,
      height: 16,
      orientation: 'horizontal',
      filename: 'paper-ready.png',
      format: 'png',
      pngCompressionLevel: 4
    });
    expect(dialogBackdrop.classList.contains('hidden')).toBe(true);
  });

  it('validates colormap export dimensions before submitting', async () => {
    installUiFixture();

    const onExportColormap = vi.fn(async () => undefined);
    const ui = new ViewerUi(createUiCallbacks({ onExportColormap }));
    ui.setColormapOptions([{ id: '0', label: 'Viridis' }], '0');

    const exportButton = document.getElementById('export-colormap-button') as HTMLButtonElement;
    const widthInput = document.getElementById('export-colormap-width-input') as HTMLInputElement;
    const heightInput = document.getElementById('export-colormap-height-input') as HTMLInputElement;
    const compressionInput = document.getElementById('export-colormap-compression-input') as HTMLInputElement;
    const submitButton = document.getElementById('export-colormap-dialog-submit-button') as HTMLButtonElement;
    const error = document.getElementById('export-colormap-dialog-error') as HTMLElement;

    exportButton.click();

    Object.defineProperty(widthInput, 'value', { configurable: true, writable: true, value: '' });
    submitButton.click();
    await flushMicrotasks();
    expect(error.textContent).toBe('Width must be a positive integer.');

    Object.defineProperty(widthInput, 'value', { configurable: true, writable: true, value: '1.5' });
    submitButton.click();
    await flushMicrotasks();
    expect(error.textContent).toBe('Width must be a positive integer.');

    Object.defineProperty(widthInput, 'value', { configurable: true, writable: true, value: '256' });
    Object.defineProperty(heightInput, 'value', { configurable: true, writable: true, value: '0' });
    submitButton.click();
    await flushMicrotasks();
    expect(error.textContent).toBe('Height must be a positive integer.');

    Object.defineProperty(heightInput, 'value', { configurable: true, writable: true, value: '16' });
    Object.defineProperty(compressionInput, 'value', { configurable: true, writable: true, value: '1.5' });
    submitButton.click();
    await flushMicrotasks();
    expect(error.textContent).toBe('PNG compression must be an integer from 0 to 9.');

    expect(onExportColormap).not.toHaveBeenCalled();
  });

  it('updates colormap export auto-filenames when the selection changes without overwriting manual edits', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setColormapOptions([
      { id: '0', label: 'Viridis' },
      { id: '1', label: 'RdBu' }
    ], '0');
    ui.setActiveColormap('0');

    const exportButton = document.getElementById('export-colormap-button') as HTMLButtonElement;
    const colormapSelect = document.getElementById('export-colormap-select') as HTMLSelectElement;
    const filenameInput = document.getElementById('export-colormap-filename-input') as HTMLInputElement;

    exportButton.click();
    expect(filenameInput.value).toBe('Viridis.png');

    colormapSelect.value = '1';
    colormapSelect.dispatchEvent(new Event('change', { bubbles: true }));
    expect(filenameInput.value).toBe('RdBu.png');

    filenameInput.value = 'my-paper-figure';
    colormapSelect.value = '0';
    colormapSelect.dispatchEvent(new Event('change', { bubbles: true }));
    expect(filenameInput.value).toBe('my-paper-figure');
  });

  it('keeps the colormap export dialog open while the export callback is pending and shows failures inline', async () => {
    installUiFixture();

    const deferred = createDeferred<void>();
    const onExportColormap = vi
      .fn<(_: {
        colormapId: string;
        width: number;
        height: number;
        orientation: 'horizontal' | 'vertical';
        filename: string;
        format: 'png';
      }) => Promise<void>>()
      .mockReturnValueOnce(deferred.promise)
      .mockRejectedValueOnce(new Error('Gradient encode failed'));
    const ui = new ViewerUi(createUiCallbacks({ onExportColormap }));
    ui.setColormapOptions([{ id: '0', label: 'Viridis' }], '0');

    const exportButton = document.getElementById('export-colormap-button') as HTMLButtonElement;
    const dialogBackdrop = document.getElementById('export-colormap-dialog-backdrop') as HTMLDivElement;
    const submitButton = document.getElementById('export-colormap-dialog-submit-button') as HTMLButtonElement;
    const cancelButton = document.getElementById('export-colormap-dialog-cancel-button') as HTMLButtonElement;
    const error = document.getElementById('export-colormap-dialog-error') as HTMLElement;
    const select = document.getElementById('export-colormap-select') as HTMLSelectElement;
    const widthInput = document.getElementById('export-colormap-width-input') as HTMLInputElement;
    const heightInput = document.getElementById('export-colormap-height-input') as HTMLInputElement;
    const orientationSelect = document.getElementById('export-colormap-orientation-select') as HTMLSelectElement;
    const filenameInput = document.getElementById('export-colormap-filename-input') as HTMLInputElement;

    exportButton.click();
    submitButton.click();
    await flushMicrotasks();

    expect(submitButton.disabled).toBe(true);
    expect(cancelButton.disabled).toBe(true);
    expect(select.disabled).toBe(true);
    expect(widthInput.disabled).toBe(true);
    expect(heightInput.disabled).toBe(true);
    expect(orientationSelect.disabled).toBe(true);
    expect(filenameInput.disabled).toBe(true);
    expect(submitButton.textContent).toBe('Exporting...');

    deferred.resolve();
    await flushMicrotasks();
    expect(dialogBackdrop.classList.contains('hidden')).toBe(true);

    exportButton.click();
    submitButton.click();
    await flushMicrotasks();

    expect(dialogBackdrop.classList.contains('hidden')).toBe(false);
    expect(error.textContent).toBe('Gradient encode failed');
    expect(error.classList.contains('hidden')).toBe(false);
    expect(submitButton.disabled).toBe(false);
    expect(cancelButton.disabled).toBe(false);
    expect(select.disabled).toBe(false);
    expect(widthInput.disabled).toBe(false);
    expect(heightInput.disabled).toBe(false);
    expect(orientationSelect.disabled).toBe(false);
    expect(filenameInput.disabled).toBe(false);
  });
});

describe('drag and drop', () => {
  it('keeps plain file drops on the existing file-drop callback', async () => {
    installUiFixture();

    const onFilesDropped = vi.fn();
    const onFolderSelected = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onFilesDropped, onFolderSelected }));
    const beautyFile = new File(['beauty'], 'beauty.exr', { type: 'image/exr' });

    ui.viewerContainer.dispatchEvent(createFileDropEvent('drop', [beautyFile]));
    await flushMicrotasks();

    expect(onFilesDropped).toHaveBeenCalledWith([beautyFile]);
    expect(onFolderSelected).not.toHaveBeenCalled();
  });

  it('captures dropped files synchronously before async fallbacks run', async () => {
    installUiFixture();

    const onFilesDropped = vi.fn();
    const onFolderSelected = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onFilesDropped, onFolderSelected }));
    const beautyFile = new File(['beauty'], 'beauty.exr', { type: 'image/exr' });
    let fileReadCount = 0;

    ui.viewerContainer.dispatchEvent(createEphemeralFileDropEvent('drop', [beautyFile]));
    await flushMicrotasks();
    await flushMicrotasks();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(onFilesDropped).toHaveBeenCalledWith([beautyFile]);
    expect(onFolderSelected).not.toHaveBeenCalled();
    expect(fileReadCount).toBeGreaterThanOrEqual(1);

    function createEphemeralFileDropEvent(type: 'drop' | 'dragover', files: File[]): Event {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'dataTransfer', {
        value: {
          types: ['Files'],
          items: [
            {
              kind: 'file'
            }
          ],
          get files() {
            fileReadCount += 1;
            return fileReadCount === 1 ? createFileList(files) : createFileList([]);
          }
        }
      });
      return event;
    }
  });

  it('resolves dropped folders recursively and routes them through the folder callback', async () => {
    installUiFixture();

    const onFilesDropped = vi.fn();
    const onFolderSelected = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onFilesDropped, onFolderSelected }));
    const beautyFile = new File(['beauty'], 'beauty.exr', { type: 'image/exr' });
    const depthFile = new File(['depth'], 'depth.exr', { type: 'image/exr' });
    const notesFile = new File(['notes'], 'notes.txt', { type: 'text/plain' });

    ui.viewerContainer.dispatchEvent(createHandleDropEvent('drop', [
      createDirectoryEntryDropItem(createLegacyDirectoryEntry('shots', [
        createLegacyFileEntry(beautyFile),
        createLegacyDirectoryEntry('aovs', [
          createLegacyFileEntry(depthFile),
          createLegacyFileEntry(notesFile)
        ])
      ]))
    ]));
    await flushMicrotasks();
    await flushMicrotasks();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(onFilesDropped).not.toHaveBeenCalled();
    expect(onFolderSelected).toHaveBeenCalledTimes(1);
    expect(onFolderSelected.mock.calls[0]?.[0].map((file: File) => ({
      name: file.name,
      relativePath: file.webkitRelativePath
    }))).toEqual([
      { name: 'beauty.exr', relativePath: 'shots/beauty.exr' },
      { name: 'depth.exr', relativePath: 'shots/aovs/depth.exr' },
      { name: 'notes.txt', relativePath: 'shots/aovs/notes.txt' }
    ]);
  });

  it('confirms over-limit recursive folder drops before forwarding them', async () => {
    installUiFixture();

    const onFolderSelected = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onFolderSelected }));
    const files = Array.from({ length: 251 }, (_value, index) => {
      return new File(['x'], `${index}.exr`, { type: 'image/exr' });
    });

    ui.viewerContainer.dispatchEvent(createHandleDropEvent('drop', [
      createDirectoryEntryDropItem(createLegacyDirectoryEntry('shots', files.map(createLegacyFileEntry)))
    ]));
    await flushMicrotasks();
    await flushMicrotasks();
    await new Promise((resolve) => setTimeout(resolve, 0));

    const dialogBackdrop = document.getElementById('folder-load-dialog-backdrop') as HTMLDivElement;
    expect(dialogBackdrop.classList.contains('hidden')).toBe(false);
    expect(onFolderSelected).not.toHaveBeenCalled();

    (document.getElementById('folder-load-dialog-submit-button') as HTMLButtonElement).click();
    await flushMicrotasks();
    await flushMicrotasks();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(onFolderSelected).toHaveBeenCalledTimes(1);
    expect(onFolderSelected.mock.calls[0]?.[0]).toHaveLength(251);
    expect(onFolderSelected.mock.calls[0]?.[1]).toEqual({ overrideLimits: true });
  });
});

describe('ui disposal', () => {
  it('clears pending loading overlay timers when disposed', () => {
    vi.useFakeTimers();
    const phases: LoadingOverlayPhase[] = [];
    const disclosure = new ProgressiveLoadingOverlayDisclosure((phase) => {
      phases.push(phase);
    });

    disclosure.setLoading(true);
    disclosure.dispose();
    vi.advanceTimersByTime(2000);

    expect(phases).toEqual(['hidden']);
  });

  it.each([false, true])('removes listeners and disconnects observers on dispose (spectral plot=%s)', async (spectral) => {
    const html = readFileSync(resolve(process.cwd(), 'app/index.html'), 'utf8');
    const bodyMarkup = html.match(/<body[^>]*>([\s\S]*)<\/body>/i)?.[1] ?? html;
    document.body.innerHTML = bodyMarkup;

    const disconnectSpy = vi.fn();
    class ResizeObserverMock {
      observe(): void {}
      unobserve(): void {}
      disconnect = disconnectSpy;
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock);

    const onOpenFileClick = vi.fn();
    const onFilesDropped = vi.fn();
    const onReorderOpenedImage = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onOpenFileClick, onFilesDropped, onReorderOpenedImage }));
    if (spectral) {
      ui.setSpectralReadout({
        visible: true, mode: 'Hover', pixel: null, imageSize: null, channels: [], points: [], yAxis: null
      });
      await vi.dynamicImportSettled();
    }
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'first.exr' },
      { id: 'session-2', label: 'second.exr' }
    ], 'session-1');

    const firstRow = document.querySelector('.opened-file-row') as HTMLDivElement;
    const dataTransfer = createMockDataTransfer();
    firstRow.dispatchEvent(createOpenedFileDragEvent('dragstart', dataTransfer));
    expect(document.querySelector('.opened-file-drag-image')).toBeInstanceOf(HTMLDivElement);

    ui.dispose();
    expect(document.querySelector('.opened-file-drag-image')).toBeNull();

    (document.getElementById('open-file-button') as HTMLButtonElement).click();
    window.dispatchEvent(createFileDropEvent('drop'));
    firstRow.dispatchEvent(createOpenedFileDragEvent('dragover', dataTransfer, { clientX: 20, clientY: 80 }));

    expect(onOpenFileClick).not.toHaveBeenCalled();
    expect(onFilesDropped).not.toHaveBeenCalled();
    expect(onReorderOpenedImage).not.toHaveBeenCalled();
    expect(disconnectSpy).toHaveBeenCalledTimes(spectral ? 3 : 2);
  });
});

describe('display cache UI helpers', () => {
  it('formats display cache usage readouts in MB', () => {
    expect(formatDisplayCacheUsageText(0, 256 * 1024 * 1024)).toBe('0 / 256 MB');
    expect(formatDisplayCacheUsageText(126 * 1024 * 1024, 256 * 1024 * 1024)).toBe('126 / 256 MB');
  });

  it('marks the usage state when retained caches exceed the budget', () => {
    expect(getDisplayCacheUsageState(64 * 1024 * 1024, 256 * 1024 * 1024)).toEqual({
      text: '64 / 256 MB',
      overBudget: false
    });
    expect(getDisplayCacheUsageState(300 * 1024 * 1024, 256 * 1024 * 1024)).toEqual({
      text: '300 / 256 MB',
      overBudget: true
    });
  });

  it('marks the memory snapshot state from retained display residency only', () => {
    expect(getDisplayCacheMemoryUsageState({
      decodedBytes: 400,
      gpuTextureBytes: 40,
      cpuMaterializedBytes: 20,
      analysisCacheBytes: 10,
      totalTrackedBytes: 470,
      activeReservationBytes: 0
    }, 64)).toEqual({
      retainedDisplayBytes: 60,
      totalTrackedBytes: 470,
      overBudget: false
    });
  });

  it('formats display cache budget mode labels', () => {
    expect(formatDisplayCacheBudgetLabel({ mode: 'automatic', fixedMb: 256 }, 512 * 1024 * 1024)).toBe(
      'Automatic (512 MB)'
    );
    expect(formatDisplayCacheBudgetLabel({ mode: 'fixed', fixedMb: 128 }, 128 * 1024 * 1024)).toBe(
      'Fixed (128 MB)'
    );
  });

  it('renders Automatic mode and the memory snapshot breakdown in Settings', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setDisplayCacheBudget({ mode: 'automatic', fixedMb: 256 }, 512);
    ui.setDisplayCacheUsage({
      decodedBytes: 10 * 1024 * 1024,
      gpuTextureBytes: 20 * 1024 * 1024,
      cpuMaterializedBytes: 30 * 1024 * 1024,
      analysisCacheBytes: 1 * 1024 * 1024,
      totalTrackedBytes: 61 * 1024 * 1024,
      activeReservationBytes: 0
    }, 512 * 1024 * 1024);

    const modeInput = document.getElementById('display-cache-budget-mode-input') as HTMLSelectElement;
    const fixedRow = document.getElementById('display-cache-budget-fixed-row') as HTMLDivElement;
    const fixedInput = document.getElementById('display-cache-budget-input') as HTMLSelectElement;

    expect(modeInput.value).toBe('automatic');
    expect(fixedRow.classList.contains('hidden')).toBe(true);
    expect(fixedInput.disabled).toBe(true);
    expect(document.getElementById('display-cache-explanation')?.textContent?.trim()).toBe(
      'The display cache budget limits retained display textures and materialized display buffers. Decoded image pixels and browser/GPU overhead may exceed this value.'
    );
    expect(document.getElementById('display-cache-budget-breakdown-value')?.textContent).toBe('Automatic (512 MB)');
    expect(document.getElementById('display-cache-decoded-pixels-value')?.textContent).toBe('10.0 MB');
    expect(document.getElementById('display-cache-gpu-textures-value')?.textContent).toBe('20.0 MB');
    expect(document.getElementById('display-cache-cpu-materialized-value')?.textContent).toBe('30.0 MB');
    expect(document.getElementById('display-cache-analysis-cache-value')?.textContent).toBe('1.0 MB');
    expect(document.getElementById('display-cache-in-flight-reservations-row')?.classList.contains('hidden')).toBe(
      true
    );
    expect(document.getElementById('display-cache-usage')?.textContent).toBe('61.0 MB');
  });

  it('renders and dispatches Fixed display cache budget preferences', () => {
    installUiFixture();

    const onDisplayCacheBudgetPreferenceChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onDisplayCacheBudgetPreferenceChange }));
    const modeInput = document.getElementById('display-cache-budget-mode-input') as HTMLSelectElement;
    const fixedRow = document.getElementById('display-cache-budget-fixed-row') as HTMLDivElement;
    const fixedInput = document.getElementById('display-cache-budget-input') as HTMLSelectElement;

    modeInput.value = 'fixed';
    modeInput.dispatchEvent(new Event('change', { bubbles: true }));

    expect(onDisplayCacheBudgetPreferenceChange).toHaveBeenLastCalledWith({
      mode: 'fixed',
      fixedMb: 256
    });

    ui.setDisplayCacheBudget({ mode: 'fixed', fixedMb: 128 }, 128);

    expect(fixedRow.classList.contains('hidden')).toBe(false);
    expect(fixedInput.disabled).toBe(false);
    expect(fixedInput.value).toBe('128');

    fixedInput.value = '512';
    fixedInput.dispatchEvent(new Event('change', { bubbles: true }));

    expect(onDisplayCacheBudgetPreferenceChange).toHaveBeenLastCalledWith({
      mode: 'fixed',
      fixedMb: 512
    });
  });

  it('shows in-flight reservations only when the snapshot reports them', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setDisplayCacheUsage({
      decodedBytes: 0,
      gpuTextureBytes: 0,
      cpuMaterializedBytes: 0,
      analysisCacheBytes: 0,
      totalTrackedBytes: 0,
      activeReservationBytes: 2 * 1024 * 1024
    }, 256 * 1024 * 1024);

    expect(document.getElementById('display-cache-in-flight-reservations-row')?.classList.contains('hidden')).toBe(
      false
    );
    expect(document.getElementById('display-cache-in-flight-reservations-value')?.textContent).toBe('2.0 MB');
  });

  it('describes the usage tooltip as total tracked memory versus display cache budget', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setDisplayCacheUsage({
      decodedBytes: 64 * 1024 * 1024,
      gpuTextureBytes: 0,
      cpuMaterializedBytes: 0,
      analysisCacheBytes: 0,
      totalTrackedBytes: 64 * 1024 * 1024,
      activeReservationBytes: 0
    }, 256 * 1024 * 1024);

    expect(document.getElementById('display-cache-usage')?.getAttribute('title')).toBe(
      'Total tracked memory: 64.0 MB; Display cache budget: 256.0 MB'
    );
  });
});

describe('opened files actions', () => {
  it('renders thumbnails plus reload and close actions without a reorder grip or pin toggle', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{
      id: 'session-1',
      label: 'beauty.exr',
      thumbnailDataUrl: 'data:image/png;base64,AAAA',
      thumbnailAspectRatio: 2
    }], 'session-1');

    const openedFilesList = document.getElementById('opened-files-list') as HTMLDivElement;
    const firstRow = openedFilesList.querySelector('.opened-file-row') as HTMLDivElement;
    const actionLabels = Array.from(
      document.querySelectorAll('#opened-files-list .opened-file-action-button')
    ).map((button) => button.getAttribute('aria-label'));

    expect(openedFilesList.getAttribute('aria-describedby')).toBe('opened-files-reorder-hint');
    expect(document.getElementById('opened-files-reorder-hint')?.textContent).toBe(
      'Drag rows to reorder open files or drop a row on the image viewer to assign it to a pane. Press Alt+Up/Down or Option+Up/Down to reorder open files.'
    );
    expect(openedFilesList.querySelector('.opened-file-grip')).toBeNull();
    expect(openedFilesList.querySelector('.opened-file-thumbnail')).toBeInstanceOf(HTMLImageElement);
    expect(firstRow.childElementCount).toBe(3);
    expect(firstRow.draggable).toBe(true);
    expect(actionLabels).toEqual(['Reload beauty.exr', 'Close beauty.exr']);
    expect(openedFilesList.querySelectorAll('button')).toHaveLength(2);
    expect(document.querySelector('[aria-label="Pin cache for beauty.exr"]')).toBeNull();

    ui.setLoading(true);

    expect((openedFilesList.querySelector('.opened-file-row') as HTMLDivElement).draggable).toBe(false);
  });

  it('renders pending opened-file rows with filename, disabled actions, and a loading thumbnail indicator', () => {
    installUiFixture();

    const onOpenedImageSelected = vi.fn();
    const onReloadSelectedOpenedImage = vi.fn();
    const onCloseSelectedOpenedImage = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({
      onOpenedImageSelected,
      onReloadSelectedOpenedImage,
      onCloseSelectedOpenedImage
    }));
    ui.setOpenedImageOptions([{
      id: 'session-1',
      label: 'queued.exr',
      sourceDetail: 'shots/queued.exr',
      sizeBytes: 3,
      thumbnailDataUrl: null,
      thumbnailAspectRatio: null,
      thumbnailLoading: true,
      selectable: false
    }], null);

    const openedFilesList = document.getElementById('opened-files-list') as HTMLDivElement;
    const row = openedFilesList.querySelector('.opened-file-row') as HTMLDivElement;
    const [reloadButton, closeButton] = Array.from(
      openedFilesList.querySelectorAll<HTMLButtonElement>('.opened-file-action-button')
    );
    const option = (document.getElementById('opened-images-select') as HTMLSelectElement).options[0]!;

    expect(row.textContent).toContain('queued.exr');
    expect(row.getAttribute('aria-disabled')).toBe('true');
    expect(row.getAttribute('aria-busy')).toBe('true');
    expect(row.getAttribute('aria-selected')).toBe('false');
    expect(row.draggable).toBe(false);
    expect(openedFilesList.querySelector('.opened-file-thumbnail-loading')).toBeInstanceOf(HTMLSpanElement);
    expect(openedFilesList.querySelector('.opened-file-thumbnail-loading-icon')).toBeInstanceOf(SVGSVGElement);
    expect(openedFilesList.querySelector('.file-row-icon')).toBeNull();
    expect(openedFilesList.querySelector('.opened-file-thumbnail')).toBeNull();
    expect(reloadButton?.disabled).toBe(true);
    expect(closeButton?.disabled).toBe(true);
    expect(reloadButton?.getAttribute('aria-label')).toBe('Reload queued.exr');
    expect(closeButton?.getAttribute('aria-label')).toBe('Close queued.exr');
    expect(option.disabled).toBe(true);
    expect(option.selected).toBe(false);

    row.click();
    reloadButton?.click();
    closeButton?.click();

    expect(onOpenedImageSelected).not.toHaveBeenCalled();
    expect(onReloadSelectedOpenedImage).not.toHaveBeenCalled();
    expect(onCloseSelectedOpenedImage).not.toHaveBeenCalled();
  });

  it('renders memory-delayed pending rows and routes retry without selecting the row', () => {
    installUiFixture();

    const onOpenedImageSelected = vi.fn();
    const onRetryPendingOpenedImageLoad = vi.fn();
    const onReloadSelectedOpenedImage = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({
      onOpenedImageSelected,
      onRetryPendingOpenedImageLoad,
      onReloadSelectedOpenedImage
    }));
    ui.setOpenedImageOptions([{
      id: 'session-1',
      label: 'huge.exr',
      sourceDetail: 'shots/huge.exr',
      sizeBytes: 3,
      thumbnailDataUrl: null,
      thumbnailAspectRatio: null,
      thumbnailLoading: true,
      selectable: false,
      loadStatus: 'pausedMemoryPressure',
      statusText: 'Paused due to memory pressure',
      retryable: true
    }], null);

    const openedFilesList = document.getElementById('opened-files-list') as HTMLDivElement;
    const row = openedFilesList.querySelector('.opened-file-row') as HTMLDivElement;
    const retryButton = openedFilesList.querySelector<HTMLButtonElement>('.opened-file-action-button--reload');

    expect(row.textContent).toContain('huge.exr');
    expect(row.textContent).toContain('Paused due to memory pressure');
    expect(row.getAttribute('aria-disabled')).toBe('true');
    expect(retryButton?.disabled).toBe(false);
    expect(retryButton?.getAttribute('aria-label')).toBe('Retry huge.exr');

    retryButton?.click();
    row.click();

    expect(onRetryPendingOpenedImageLoad).toHaveBeenCalledWith('session-1');
    expect(onReloadSelectedOpenedImage).not.toHaveBeenCalled();
    expect(onOpenedImageSelected).not.toHaveBeenCalled();
  });

  it('renders a loading indicator in the open-file thumbnail slot until the thumbnail arrives', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{
      id: 'session-1',
      label: 'beauty.exr',
      thumbnailDataUrl: null,
      thumbnailLoading: true
    }], 'session-1');

    const row = document.querySelector('#opened-files-list .opened-file-row') as HTMLDivElement;

    expect(row.getAttribute('aria-busy')).toBe('true');
    expect(row.querySelector('.opened-file-thumbnail-loading')).toBeInstanceOf(HTMLSpanElement);
    expect(row.querySelector('.opened-file-thumbnail-loading-icon')).toBeInstanceOf(SVGSVGElement);
    expect(row.querySelector('.file-row-icon')).toBeNull();
    expect(row.querySelector('.opened-file-thumbnail')).toBeNull();

    ui.setOpenedImageOptions([{
      id: 'session-1',
      label: 'beauty.exr',
      thumbnailDataUrl: 'data:image/png;base64,AAAA',
      thumbnailLoading: false
    }], 'session-1');

    expect(row.getAttribute('aria-busy')).toBeNull();
    expect(row.querySelector('.opened-file-thumbnail')).toBeInstanceOf(HTMLImageElement);
    expect(row.querySelector('.opened-file-thumbnail-loading')).toBeNull();
    expect(row.querySelector('.file-row-icon')).toBeNull();
  });

  it('keeps a stale opened-file thumbnail visible while a refreshed thumbnail is loading', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{
      id: 'session-1',
      label: 'beauty.exr',
      thumbnailDataUrl: 'data:image/png;base64,AAAA',
      thumbnailLoading: true
    }], 'session-1');

    const row = document.querySelector('#opened-files-list .opened-file-row') as HTMLDivElement;
    const thumbnail = row.querySelector('.opened-file-thumbnail') as HTMLImageElement;

    expect(row.getAttribute('aria-busy')).toBe('true');
    expect(thumbnail).toBeInstanceOf(HTMLImageElement);
    expect(thumbnail.src).toBe('data:image/png;base64,AAAA');
    expect(row.querySelector('.opened-file-thumbnail-loading')).toBeNull();
    expect(row.querySelector('.file-row-icon')).toBeNull();
  });

  it('renders path-aware opened file labels in the row and compatibility select', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([
      {
        id: 'session-1',
        label: 'hoge/image.exr',
        sourceDetail: 'shots/hoge/image.exr'
      },
      {
        id: 'session-2',
        label: 'fuga/image.exr',
        sourceDetail: 'shots/fuga/image.exr'
      }
    ], 'session-1');

    const rowLabels = Array.from(
      document.querySelectorAll('#opened-files-list .opened-file-label')
    ).map((label) => label.textContent);
    const selectLabels = Array.from(
      (document.getElementById('opened-images-select') as HTMLSelectElement).options
    ).map((option) => option.label);

    expect(rowLabels).toEqual(['hoge/image.exr', 'fuga/image.exr']);
    expect(selectLabels).toEqual(['hoge/image.exr', 'fuga/image.exr']);
    expect(document.querySelector('#opened-files-list .opened-file-label')?.hasAttribute('title')).toBe(false);
  });

  it('shows opened-file filename and size quickly when hovering the thumbnail slot', () => {
    vi.useFakeTimers();
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{
      id: 'session-1',
      label: 'beauty.exr',
      sizeBytes: 3 * 1024 * 1024,
      metadata: [
        { key: 'compression', label: 'Compression', value: 'PIZ' },
        { key: 'channels', label: 'Channels', value: '3 (R, G, B)' }
      ]
    }], 'session-1');

    const row = mockOpenedFilesListGeometry()[0] as HTMLDivElement;
    const thumbnailSlot = row.querySelector('.file-row-icon') as HTMLElement;
    thumbnailSlot.dispatchEvent(new MouseEvent('pointerover', {
      bubbles: true,
      relatedTarget: document.body
    }));
    vi.advanceTimersByTime(74);

    expect(document.querySelector('.opened-file-info-tooltip')).toBeNull();

    vi.advanceTimersByTime(1);

    const tooltip = document.querySelector('.opened-file-info-tooltip') as HTMLElement;
    expect(tooltip).toBeInstanceOf(HTMLDivElement);
    expect(tooltip.id).toBe('opened-file-info-tooltip');
    expect(tooltip.getAttribute('role')).toBe('tooltip');
    expect(tooltip.querySelector('.opened-file-info-tooltip-filename')?.textContent).toBe('beauty.exr');
    expect(tooltip.querySelector('.opened-file-info-tooltip-size')?.textContent).toBe('3.0 MB');
    expect(tooltip.querySelector('.opened-file-info-tooltip-metadata')).toBeNull();
    expect(tooltip.querySelector('.metadata-row')).toBeNull();
    expect(row.getAttribute('aria-describedby')).toBe('opened-file-info-tooltip');

    thumbnailSlot.dispatchEvent(new MouseEvent('pointerout', {
      bubbles: true,
      relatedTarget: document.body
    }));

    expect(document.querySelector('.opened-file-info-tooltip')).toBeNull();
    expect(row.hasAttribute('aria-describedby')).toBe(false);
  });

  it('does not show opened-file info when hovering the filename label', () => {
    vi.useFakeTimers();
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{
      id: 'session-1',
      label: 'beauty.exr',
      sizeBytes: 3 * 1024 * 1024,
      metadata: [
        { key: 'compression', label: 'Compression', value: 'PIZ' }
      ]
    }], 'session-1');

    const row = mockOpenedFilesListGeometry()[0] as HTMLDivElement;
    const label = row.querySelector('.opened-file-label') as HTMLSpanElement;
    label.dispatchEvent(new MouseEvent('pointerover', {
      bubbles: true,
      relatedTarget: document.body
    }));
    vi.advanceTimersByTime(75);

    expect(document.querySelector('.opened-file-info-tooltip')).toBeNull();
    expect(row.hasAttribute('aria-describedby')).toBe(false);
  });

  it('hides opened-file info when moving from the thumbnail slot to the filename label', () => {
    vi.useFakeTimers();
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{
      id: 'session-1',
      label: 'beauty.exr',
      sizeBytes: 3 * 1024 * 1024,
      thumbnailDataUrl: 'data:image/png;base64,AAAA'
    }], 'session-1');

    const row = mockOpenedFilesListGeometry()[0] as HTMLDivElement;
    const thumbnail = row.querySelector('.opened-file-thumbnail') as HTMLImageElement;
    const label = row.querySelector('.opened-file-label') as HTMLSpanElement;
    thumbnail.dispatchEvent(new MouseEvent('pointerover', {
      bubbles: true,
      relatedTarget: document.body
    }));
    vi.advanceTimersByTime(75);
    expect(document.querySelector('.opened-file-info-tooltip')).not.toBeNull();

    thumbnail.dispatchEvent(new MouseEvent('pointerout', {
      bubbles: true,
      relatedTarget: label
    }));
    vi.advanceTimersByTime(75);

    expect(document.querySelector('.opened-file-info-tooltip')).toBeNull();
    expect(row.hasAttribute('aria-describedby')).toBe(false);
  });

  it('does not reopen opened-file info from filename click focus', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{
      id: 'session-1',
      label: 'beauty.exr',
      sizeBytes: 3 * 1024 * 1024
    }], 'session-1');

    const row = mockOpenedFilesListGeometry()[0] as HTMLDivElement;
    const label = row.querySelector('.opened-file-label') as HTMLSpanElement;
    label.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));

    expect(document.activeElement).toBe(row);
    expect(document.querySelector('.opened-file-info-tooltip')).toBeNull();
    expect(row.hasAttribute('aria-describedby')).toBe(false);
  });

  it('opens the opened-file info tooltip from thumbnail hover and keyboard focus', () => {
    vi.useFakeTimers();
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{
      id: 'session-1',
      label: 'preview.exr',
      sizeBytes: 1024 * 1024,
      thumbnailDataUrl: 'data:image/png;base64,AAAA'
    }], 'session-1');

    const row = mockOpenedFilesListGeometry()[0] as HTMLDivElement;
    const thumbnail = row.querySelector('.opened-file-thumbnail') as HTMLImageElement;
    thumbnail.dispatchEvent(new MouseEvent('pointerover', {
      bubbles: true,
      relatedTarget: document.body
    }));
    vi.advanceTimersByTime(75);

    expect(document.querySelector('.opened-file-info-tooltip')?.textContent).toBe('preview.exr1.0 MB');

    thumbnail.dispatchEvent(new MouseEvent('pointerout', {
      bubbles: true,
      relatedTarget: document.body
    }));
    expect(document.querySelector('.opened-file-info-tooltip')).toBeNull();

    row.dispatchEvent(new FocusEvent('focusin', { bubbles: true, relatedTarget: null }));

    expect(document.querySelector('.opened-file-info-tooltip')?.textContent).toBe('preview.exr1.0 MB');
  });

  it('hides the opened-file info tooltip on drag start', () => {
    vi.useFakeTimers();
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{
      id: 'session-1',
      label: 'drag.exr',
      sizeBytes: 1024 * 1024
    }], 'session-1');

    const row = mockOpenedFilesListGeometry()[0] as HTMLDivElement;
    const thumbnailSlot = row.querySelector('.file-row-icon') as HTMLElement;
    thumbnailSlot.dispatchEvent(new MouseEvent('pointerover', {
      bubbles: true,
      relatedTarget: document.body
    }));
    vi.advanceTimersByTime(75);
    expect(document.querySelector('.opened-file-info-tooltip')).not.toBeNull();

    row.dispatchEvent(createOpenedFileDragEvent('dragstart', createMockDataTransfer()));

    expect(document.querySelector('.opened-file-info-tooltip')).toBeNull();
    expect(row.hasAttribute('aria-describedby')).toBe(false);
  });

  it('uses the unavailable size marker in opened-file info for pending rows', () => {
    vi.useFakeTimers();
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{
      id: 'session-1',
      label: 'queued.exr',
      sizeBytes: null,
      thumbnailLoading: true,
      selectable: false
    }], null);

    const row = mockOpenedFilesListGeometry()[0] as HTMLDivElement;
    const thumbnailSlot = row.querySelector('.opened-file-thumbnail-loading') as HTMLElement;
    thumbnailSlot.dispatchEvent(new MouseEvent('pointerover', {
      bubbles: true,
      relatedTarget: document.body
    }));
    vi.advanceTimersByTime(75);

    const tooltip = document.querySelector('.opened-file-info-tooltip') as HTMLElement;
    expect(tooltip.querySelector('.opened-file-info-tooltip-filename')?.textContent).toBe('queued.exr');
    expect(tooltip.querySelector('.opened-file-info-tooltip-size')?.textContent).toBe('-- MB');
    expect(tooltip.querySelector('.opened-file-info-tooltip-metadata')).toBeNull();
  });

  it('filters visible open-file rows by label or source path without changing total open files', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([
      {
        id: 'session-1',
        label: 'beauty.exr',
        sourceDetail: 'shots/hero/beauty.exr'
      },
      {
        id: 'session-2',
        label: 'depth.exr',
        sourceDetail: 'passes/depth.exr'
      },
      {
        id: 'session-3',
        label: 'mask.exr',
        sourceDetail: 'shots/mattes/mask.exr'
      }
    ], 'session-2');

    const filterInput = document.getElementById('opened-files-filter-input') as HTMLInputElement;
    const openedFilesList = document.getElementById('opened-files-list') as HTMLDivElement;
    const openedFilesCount = document.getElementById('opened-files-count') as HTMLElement;
    const openedImagesSelect = document.getElementById('opened-images-select') as HTMLSelectElement;
    const readRowLabels = (): string[] => Array.from(
      openedFilesList.querySelectorAll<HTMLElement>('.opened-file-label')
    ).map((label) => label.textContent ?? '');

    expect(filterInput.disabled).toBe(false);
    expect(readRowLabels()).toEqual(['beauty.exr', 'depth.exr', 'mask.exr']);

    filterInput.value = 'hero';
    filterInput.dispatchEvent(new Event('input', { bubbles: true }));

    expect(readRowLabels()).toEqual(['beauty.exr']);
    expect(openedFilesCount.textContent).toBe('3');
    expect(openedImagesSelect.options).toHaveLength(3);
    expect(openedImagesSelect.value).toBe('session-2');

    filterInput.value = 'MASK';
    filterInput.dispatchEvent(new Event('input', { bubbles: true }));

    expect(readRowLabels()).toEqual(['mask.exr']);

    filterInput.value = 'missing';
    filterInput.dispatchEvent(new Event('input', { bubbles: true }));

    expect(openedFilesList.querySelectorAll('.opened-file-row')).toHaveLength(0);
    expect(openedFilesList.textContent).toBe('No matching open files');

    filterInput.value = '';
    filterInput.dispatchEvent(new Event('input', { bubbles: true }));

    expect(readRowLabels()).toEqual(['beauty.exr', 'depth.exr', 'mask.exr']);
  });

  it('uses filtered open-file rows for keyboard selection and reorder', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onOpenedImageSelected = vi.fn();
    const onReorderOpenedImage = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onOpenedImageSelected, onReorderOpenedImage }));
    const items = [
      { id: 'session-1', label: 'image-a.exr' },
      { id: 'session-2', label: 'keep-a.exr' },
      { id: 'session-3', label: 'image-c.exr' },
      { id: 'session-4', label: 'keep-b.exr' }
    ];
    const filterInput = document.getElementById('opened-files-filter-input') as HTMLInputElement;
    const openedImagesSelect = document.getElementById('opened-images-select') as HTMLSelectElement;

    ui.setOpenedImageOptions(items, 'session-1');
    filterInput.value = 'keep';
    filterInput.dispatchEvent(new Event('input', { bubbles: true }));

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));

    expect(onOpenedImageSelected).toHaveBeenNthCalledWith(1, 'session-2');
    expect(onOpenedImageSelected).toHaveBeenNthCalledWith(2, 'session-4');
    expect(openedImagesSelect.value).toBe('session-4');

    ui.setOpenedImageOptions(items, 'session-1');
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));

    expect(onOpenedImageSelected).toHaveBeenLastCalledWith('session-4');
    expect(openedImagesSelect.value).toBe('session-4');

    ui.setOpenedImageOptions(items, 'session-2');
    document.body.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'ArrowDown',
      altKey: true,
      bubbles: true,
      cancelable: true
    }));

    expect(onReorderOpenedImage).toHaveBeenCalledTimes(1);
    expect(onReorderOpenedImage).toHaveBeenCalledWith('session-2', 'session-4', 'after');
    expect(onReorderOpenedImage).not.toHaveBeenCalledWith('session-2', 'session-3', 'after');
  });

  it('starts inline rename with Enter on a focused open-file row and commits with Enter in the input', () => {
    installUiFixture();

    const onOpenedImageDisplayNameChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onOpenedImageDisplayNameChange }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');

    const row = document.querySelector('#opened-files-list .opened-file-row') as HTMLDivElement;
    row.focus();
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    const input = document.querySelector('#opened-files-list .opened-file-rename-input') as HTMLInputElement;
    expect(input).toBeInstanceOf(HTMLInputElement);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('image.exr');
    expect(row.draggable).toBe(false);
    expect(input.draggable).toBe(false);

    input.value = '  Hero Plate.exr  ';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(onOpenedImageDisplayNameChange).toHaveBeenCalledWith('session-1', 'Hero Plate.exr');
    expect(document.querySelector('#opened-files-list .opened-file-rename-input')).toBeNull();
  });

  it('starts inline rename with double-click on an open-file label and commits with Enter', () => {
    installUiFixture();

    const onOpenedImageDisplayNameChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onOpenedImageDisplayNameChange }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');

    const label = document.querySelector('#opened-files-list .opened-file-label') as HTMLSpanElement;
    label.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, button: 0 }));

    const input = document.querySelector('#opened-files-list .opened-file-rename-input') as HTMLInputElement;
    expect(input).toBeInstanceOf(HTMLInputElement);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('image.exr');

    input.value = '  Hero Plate.exr  ';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(onOpenedImageDisplayNameChange).toHaveBeenCalledWith('session-1', 'Hero Plate.exr');
    expect(document.querySelector('#opened-files-list .opened-file-rename-input')).toBeNull();
  });

  it('does not reselect the active open-file row before double-click rename', () => {
    installUiFixture();

    const onOpenedImageSelected = vi.fn();
    const onOpenedImageDisplayNameChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onOpenedImageSelected, onOpenedImageDisplayNameChange }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');

    const row = document.querySelector('#opened-files-list .opened-file-row') as HTMLDivElement;
    const label = row.querySelector('.opened-file-label') as HTMLSpanElement;
    row.click();

    expect(onOpenedImageSelected).not.toHaveBeenCalled();

    label.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, button: 0 }));

    const input = document.querySelector('#opened-files-list .opened-file-rename-input') as HTMLInputElement;
    expect(input).toBeInstanceOf(HTMLInputElement);
    expect(document.activeElement).toBe(input);

    input.value = '  Hero Plate.exr  ';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(onOpenedImageDisplayNameChange).toHaveBeenCalledWith('session-1', 'Hero Plate.exr');
  });

  it('ignores double-click rename outside open-file labels', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');

    const row = document.querySelector('#opened-files-list .opened-file-row') as HTMLDivElement;
    const thumbnail = row.querySelector('.file-row-icon, .opened-file-thumbnail') as HTMLElement;
    const reloadButton = row.querySelector('.opened-file-action-button--reload') as HTMLButtonElement;

    for (const target of [row, thumbnail, reloadButton]) {
      target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, button: 0 }));
      expect(document.querySelector('#opened-files-list .opened-file-rename-input')).toBeNull();
    }
  });

  it('cancels inline rename with Escape and ignores blank or unchanged committed names', () => {
    installUiFixture();

    const onOpenedImageDisplayNameChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onOpenedImageDisplayNameChange }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');

    const row = document.querySelector('#opened-files-list .opened-file-row') as HTMLDivElement;
    row.focus();
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    let input = document.querySelector('#opened-files-list .opened-file-rename-input') as HTMLInputElement;
    input.value = 'Cancelled.exr';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    row.focus();
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    input = document.querySelector('#opened-files-list .opened-file-rename-input') as HTMLInputElement;
    input.value = '   ';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    row.focus();
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    input = document.querySelector('#opened-files-list .opened-file-rename-input') as HTMLInputElement;
    input.value = 'image.exr';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(onOpenedImageDisplayNameChange).not.toHaveBeenCalled();
    expect(document.querySelector('#opened-files-list .opened-file-rename-input')).toBeNull();
  });

  it('commits inline rename on blur', () => {
    installUiFixture();

    const onOpenedImageDisplayNameChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onOpenedImageDisplayNameChange }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');

    const row = document.querySelector('#opened-files-list .opened-file-row') as HTMLDivElement;
    row.focus();
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    const input = document.querySelector('#opened-files-list .opened-file-rename-input') as HTMLInputElement;
    input.value = 'Blur Name.exr';
    input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));

    expect(onOpenedImageDisplayNameChange).toHaveBeenCalledWith('session-1', 'Blur Name.exr');
    expect(document.querySelector('#opened-files-list .opened-file-rename-input')).toBeNull();
  });

  it('keeps rename input keyboard and mouse events from selecting or reordering rows', () => {
    installUiFixture();

    const onOpenedImageSelected = vi.fn();
    const onReorderOpenedImage = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onOpenedImageSelected, onReorderOpenedImage }));
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'first.exr' },
      { id: 'session-2', label: 'second.exr' }
    ], 'session-1');

    const rows = mockOpenedFilesListGeometry();
    const firstRow = rows[0] as HTMLDivElement;
    firstRow.focus();
    firstRow.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    const input = document.querySelector('#opened-files-list .opened-file-rename-input') as HTMLInputElement;
    const dataTransfer = createMockDataTransfer();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true }));
    input.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientY: 10 }));
    input.dispatchEvent(createOpenedFileDragEvent('dragstart', dataTransfer));

    expect(onOpenedImageSelected).not.toHaveBeenCalled();
    expect(onReorderOpenedImage).not.toHaveBeenCalled();
    expect(document.querySelector('.opened-file-drag-image')).toBeNull();
    expect((document.getElementById('opened-images-select') as HTMLSelectElement).value).toBe('session-1');
  });

  it('updates open-file row, select, and action labels after a renamed option is rendered', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'Hero Plate.exr' }], 'session-1');

    const rowLabel = document.querySelector('#opened-files-list .opened-file-label') as HTMLSpanElement;
    const select = document.getElementById('opened-images-select') as HTMLSelectElement;

    expect(rowLabel.textContent).toBe('Hero Plate.exr');
    expect(select.options[0]?.label).toBe('Hero Plate.exr');
    expect(document.querySelector('.opened-file-action-button--reload')?.getAttribute('aria-label')).toBe(
      'Reload Hero Plate.exr'
    );
    expect(document.querySelector('.opened-file-action-button--close')?.getAttribute('aria-label')).toBe(
      'Close Hero Plate.exr'
    );
  });
});

describe('opened files reordering', () => {
  it.each(['list drop', 'viewer drop', 'cancel'])('only commits the preview order for a list drop (%s)', (action) => {
    installUiFixture();
    const items = ['one', 'two', 'three'].map(id => ({ id, label: id + '.exr' }));
    const onOpenedImageSelected = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({
      onOpenedImageSelected,
      // Mirror the synchronous session update so the dragged row moves in the DOM.
      onReorderOpenedImage(id: string, target: string, placement: string) {
        const [item] = items.splice(items.findIndex(entry => entry.id === id), 1);
        const index = items.findIndex(entry => entry.id === target);
        items.splice(index + Number(placement === 'after'), 0, item);
        ui.setOpenedImageOptions(items, 'one');
        mockOpenedFilesListGeometry();
      }
    }));
    ui.setOpenedImageOptions(items, 'one');
    const list = document.getElementById('opened-files-list')!;
    const [first, second] = mockOpenedFilesListGeometry();
    const order = () => Array.from(list.querySelectorAll<HTMLElement>('.opened-file-row'), row => row.dataset.sessionId);
    const dataTransfer = createMockDataTransfer();
    const point = { clientX: 20, clientY: 5 };
    second.dispatchEvent(createOpenedFileDragEvent('dragstart', dataTransfer));
    first.dispatchEvent(createOpenedFileDragEvent('dragover', dataTransfer, point));
    expect(order()).toEqual(['two', 'one', 'three']);
    expect(list.querySelector('.opened-file-row--dragging')).toBe(second);
    expect(list.classList.contains('is-assigning-to-viewer')).toBe(false);

    if (action === 'list drop') {
      // The placeholder can move under the pointer just before release.
      const enter = createOpenedFileDragEvent('dragenter', dataTransfer, point);
      second.dispatchEvent(enter);
      expect(enter.defaultPrevented).toBe(true);
      second.dispatchEvent(createOpenedFileDragEvent('drop', dataTransfer, point));
    } else if (action === 'viewer drop') {
      mockDomRect(ui.viewerContainer, { top: 0, bottom: 120, height: 120, left: 300, width: 420 });
      ui.setViewerViewportRect({ top: 0, left: 300, width: 420, height: 120 });
      const viewerPoint = { clientX: 360, clientY: 60 };
      ui.viewerContainer.dispatchEvent(createOpenedFileDragEvent('dragenter', dataTransfer, viewerPoint));
      expect(list.classList.contains('is-assigning-to-viewer')).toBe(true);
      ui.viewerContainer.dispatchEvent(createOpenedFileDragEvent('drop', dataTransfer, viewerPoint));
      expect(list.classList.contains('is-assigning-to-viewer')).toBe(false);
      expect(onOpenedImageSelected).toHaveBeenCalledWith('two', expect.anything());
    }
    second.dispatchEvent(createOpenedFileDragEvent('dragend', dataTransfer));
    expect(order()).toEqual(action === 'list drop' ? ['two', 'one', 'three'] : ['one', 'two', 'three']);
    expect(list.classList.contains('is-assigning-to-viewer')).toBe(false);
    expect(list.querySelector('.opened-file-row--dragging')).toBeNull();
  });

  it('keeps the active image selected when dragging another open file to reorder', () => {
    installUiFixture();

    const onOpenedImageSelected = vi.fn();
    const onReorderOpenedImage = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onOpenedImageSelected, onReorderOpenedImage }));
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'first.exr' },
      { id: 'session-2', label: 'second.exr' },
      { id: 'session-3', label: 'third.exr' }
    ], 'session-1');

    const rows = mockOpenedFilesListGeometry();
    const secondRow = rows[1] as HTMLDivElement;
    const thirdRow = rows[2] as HTMLDivElement;
    const openedImagesSelect = document.getElementById('opened-images-select') as HTMLSelectElement;
    const dataTransfer = createMockDataTransfer();

    thirdRow.dispatchEvent(createOpenedFileDragEvent('dragstart', dataTransfer));
    secondRow.dispatchEvent(createOpenedFileDragEvent('dragover', dataTransfer, { clientX: 20, clientY: 25 }));
    secondRow.dispatchEvent(createOpenedFileDragEvent('drop', dataTransfer, { clientX: 20, clientY: 25 }));

    expect(onReorderOpenedImage).toHaveBeenCalledTimes(1);
    expect(onReorderOpenedImage).toHaveBeenCalledWith('session-3', 'session-2', 'before');
    expect(onOpenedImageSelected).not.toHaveBeenCalled();
    expect(openedImagesSelect.value).toBe('session-1');
    expect(secondRow.classList.contains('opened-file-row--drop-before')).toBe(false);
    expect(thirdRow.classList.contains('opened-file-row--dragging')).toBe(false);
  });

  it('selects another open file when a row click does not become a reorder drag', () => {
    installUiFixture();

    const onOpenedImageSelected = vi.fn();
    const onReorderOpenedImage = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onOpenedImageSelected, onReorderOpenedImage }));
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'first.exr' },
      { id: 'session-2', label: 'second.exr', thumbnailDataUrl: 'data:image/png;base64,AAAA' }
    ], 'session-1');

    const rows = mockOpenedFilesListGeometry();
    const secondRow = rows[1] as HTMLDivElement;
    const openedImagesSelect = document.getElementById('opened-images-select') as HTMLSelectElement;

    secondRow.click();

    expect(onReorderOpenedImage).not.toHaveBeenCalled();
    expect(onOpenedImageSelected).toHaveBeenCalledTimes(1);
    expect(onOpenedImageSelected).toHaveBeenCalledWith('session-2');
    expect(openedImagesSelect.value).toBe('session-2');
  });

  it('dispatches before-placement when dragging into the top half of a row', () => {
    installUiFixture();

    const onReorderOpenedImage = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onReorderOpenedImage }));
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'first.exr' },
      { id: 'session-2', label: 'second.exr' },
      { id: 'session-3', label: 'third.exr' }
    ], 'session-1');

    const rows = mockOpenedFilesListGeometry();
    const secondRow = rows[1] as HTMLDivElement;
    const thirdRow = rows[2] as HTMLDivElement;
    const dataTransfer = createMockDataTransfer();

    thirdRow.dispatchEvent(createOpenedFileDragEvent('dragstart', dataTransfer));
    secondRow.dispatchEvent(createOpenedFileDragEvent('dragover', dataTransfer, { clientX: 20, clientY: 25 }));

    expect(onReorderOpenedImage).toHaveBeenCalledTimes(1);
    expect(onReorderOpenedImage).toHaveBeenCalledWith('session-3', 'session-2', 'before');
    expect(dataTransfer.dropEffect).toBe('move');
    expect(thirdRow.classList.contains('opened-file-row--dragging')).toBe(true);
    expect(secondRow.classList.contains('opened-file-row--drop-before')).toBe(true);
  });

  it('uses settled row positions for drop targets while file rows slide past the pointer', () => {
    installUiFixture();
    const onReorderOpenedImage = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onReorderOpenedImage }));
    ui.setOpenedImageOptions([
      { id: 'one', label: 'first.exr' },
      { id: 'two', label: 'second.exr' },
      { id: 'three', label: 'third.exr' }
    ], 'one');
    const rows = mockOpenedFilesListGeometry();
    rows.forEach((row, index) => {
      Object.defineProperties(row, {
        offsetParent: { value: row.parentElement },
        offsetTop: { value: index * 20 },
        offsetHeight: { value: 19 }
      });
    });
    // The second row still looks like it is in the last slot.
    mockDomRect(rows[1] as HTMLElement, { top: 40, bottom: 59, height: 19 });
    const dataTransfer = createMockDataTransfer();
    rows[0].dispatchEvent(createOpenedFileDragEvent('dragstart', dataTransfer));
    rows[2].dispatchEvent(createOpenedFileDragEvent('dragover', dataTransfer, { clientX: 20, clientY: 35 }));
    expect(onReorderOpenedImage).toHaveBeenCalledWith('one', 'two', 'after');
    rows[0].dispatchEvent(createOpenedFileDragEvent('dragend', dataTransfer));
  });

  it('dispatches after-placement once per boundary when dragging into the bottom half of a row', () => {
    installUiFixture();

    const onReorderOpenedImage = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onReorderOpenedImage }));
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'first.exr' },
      { id: 'session-2', label: 'second.exr' },
      { id: 'session-3', label: 'third.exr' }
    ], 'session-1');

    const rows = mockOpenedFilesListGeometry();
    const firstRow = rows[0] as HTMLDivElement;
    const secondRow = rows[1] as HTMLDivElement;
    const dataTransfer = createMockDataTransfer();

    firstRow.dispatchEvent(createOpenedFileDragEvent('dragstart', dataTransfer));
    secondRow.dispatchEvent(createOpenedFileDragEvent('dragover', dataTransfer, { clientX: 20, clientY: 35 }));
    secondRow.dispatchEvent(createOpenedFileDragEvent('dragover', dataTransfer, { clientX: 20, clientY: 36 }));

    expect(onReorderOpenedImage).toHaveBeenCalledTimes(1);
    expect(onReorderOpenedImage).toHaveBeenCalledWith('session-1', 'session-2', 'after');
    expect(secondRow.classList.contains('opened-file-row--drop-after')).toBe(true);
  });

  it('selects an open file when its row is dragged onto the image viewer', () => {
    installUiFixture();

    const onOpenedImageSelected = vi.fn();
    const onReorderOpenedImage = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onOpenedImageSelected, onReorderOpenedImage }));
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'first.exr' },
      { id: 'session-2', label: 'second.exr', thumbnailDataUrl: 'data:image/png;base64,AAAA' }
    ], 'session-1');

    const rows = mockOpenedFilesListGeometry();
    const secondRow = rows[1] as HTMLDivElement;
    const openedImagesSelect = document.getElementById('opened-images-select') as HTMLSelectElement;
    const dataTransfer = createMockDataTransfer();
    mockDomRect(ui.viewerContainer, { top: 0, bottom: 120, height: 120, left: 300, width: 420 });
    ui.setViewerViewportRect({ top: 0, left: 300, width: 420, height: 120 });

    secondRow.dispatchEvent(createOpenedFileDragEvent('dragstart', dataTransfer));

    const dragImage = document.querySelector('.opened-file-drag-image') as HTMLDivElement;
    expect(dataTransfer.effectAllowed).toBe('copyMove');
    expect(dataTransfer.getData('application/x-plenoview-opened-file')).toBe('session-2');
    expect(dataTransfer.getData('text/plain')).toBe('second.exr');
    expect(dataTransfer.setDragImage).toHaveBeenCalledWith(dragImage, 16, 16);
    expect(dragImage).toBeInstanceOf(HTMLDivElement);
    expect(dragImage.dataset.sessionId).toBe('session-2');
    expect(dragImage.textContent).toContain('second.exr');
    expect(dragImage.querySelector('.opened-file-drag-image-thumbnail')).toBeInstanceOf(HTMLImageElement);

    ui.viewerContainer.dispatchEvent(createOpenedFileDragEvent('dragover', dataTransfer, {
      clientX: 360,
      clientY: 60
    }));

    expect(dataTransfer.dropEffect).toBe('copy');
    expect(ui.viewerContainer.classList.contains('is-opened-file-drop-target')).toBe(true);
    expect(onReorderOpenedImage).not.toHaveBeenCalled();

    ui.viewerContainer.dispatchEvent(createOpenedFileDragEvent('drop', dataTransfer, {
      clientX: 360,
      clientY: 60
    }));

    expect(ui.viewerContainer.classList.contains('is-opened-file-drop-target')).toBe(false);
    expect(document.querySelector('.opened-file-drag-image')).toBeNull();
    expect(onOpenedImageSelected).toHaveBeenCalledTimes(1);
    expect(onOpenedImageSelected).toHaveBeenCalledWith('session-2', {
      path: [],
      viewport: { width: 420, height: 120 }
    });
    expect(onReorderOpenedImage).not.toHaveBeenCalled();
    expect(openedImagesSelect.value).toBe('session-1');
  });

  it('assigns an open file to the split pane under the drop point without selecting it', () => {
    installUiFixture();

    const onOpenedImageSelected = vi.fn();
    const onOpenedImageAssignedToViewerPane = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({
      onOpenedImageSelected,
      onOpenedImageAssignedToViewerPane
    }));
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'first.exr' },
      { id: 'session-2', label: 'second.exr' }
    ], 'session-1');
    ui.setViewerPaneLayout(splitActiveViewerPane(createSinglePaneLayout('session-1'), 'vertical'));

    const rows = mockOpenedFilesListGeometry();
    const secondRow = rows[1] as HTMLDivElement;
    const dataTransfer = createMockDataTransfer();
    mockDomRect(ui.viewerContainer, { top: 0, bottom: 120, height: 120, left: 300, width: 420 });
    ui.setViewerViewportRect({ top: 0, left: 300, width: 420, height: 120 });

    secondRow.dispatchEvent(createOpenedFileDragEvent('dragstart', dataTransfer));
    ui.viewerContainer.dispatchEvent(createOpenedFileDragEvent('dragover', dataTransfer, {
      clientX: 360,
      clientY: 60
    }));
    const highlight = '.viewer-pane-frame.is-opened-file-drop-target';
    expect(document.querySelector<HTMLElement>(highlight)?.dataset.panePath).toBe('0');
    ui.viewerContainer.dispatchEvent(createOpenedFileDragEvent('drop', dataTransfer, {
      clientX: 360,
      clientY: 60
    }));

    expect(document.querySelector(highlight)).toBeNull();
    expect(onOpenedImageSelected).not.toHaveBeenCalled();
    expect(onOpenedImageAssignedToViewerPane).toHaveBeenCalledTimes(1);
    expect(onOpenedImageAssignedToViewerPane).toHaveBeenCalledWith('session-2', {
      path: [0],
      viewport: { width: 210, height: 120 }
    });
  });

  it('uses the transformed inner client box for pane layout and opened-file drop hit testing', () => {
    installUiFixture();

    const onOpenedImageSelected = vi.fn();
    const onOpenedImageAssignedToViewerPane = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({
      onOpenedImageSelected,
      onOpenedImageAssignedToViewerPane
    }));
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'first.exr' },
      { id: 'session-2', label: 'second.exr' }
    ], 'session-1');
    mockDomRect(ui.viewerContainer, {
      left: 300,
      top: 40,
      width: 204,
      height: 104,
      bottom: 144
    });
    Object.defineProperties(ui.viewerContainer, {
      offsetWidth: { configurable: true, value: 102 },
      offsetHeight: { configurable: true, value: 52 },
      clientLeft: { configurable: true, value: 1 },
      clientTop: { configurable: true, value: 1 },
      clientWidth: { configurable: true, value: 100 },
      clientHeight: { configurable: true, value: 50 }
    });
    ui.setViewerPaneLayout(splitActiveViewerPane(createSinglePaneLayout('session-1'), 'vertical'));

    expect(ui.getViewerPaneRenderInfos()).toEqual([
      {
        path: [0],
        rect: { x: 0, y: 0, width: 100, height: 100 },
        viewport: { width: 100, height: 100 },
        active: false
      },
      {
        path: [1],
        rect: { x: 100, y: 0, width: 100, height: 100 },
        viewport: { width: 100, height: 100 },
        active: true
      }
    ]);

    const rows = mockOpenedFilesListGeometry();
    const secondRow = rows[1] as HTMLDivElement;
    const dataTransfer = createMockDataTransfer();
    secondRow.dispatchEvent(createOpenedFileDragEvent('dragstart', dataTransfer));
    ui.viewerContainer.dispatchEvent(createOpenedFileDragEvent('drop', dataTransfer, {
      clientX: 401,
      clientY: 52
    }));

    expect(onOpenedImageSelected).not.toHaveBeenCalled();
    expect(onOpenedImageAssignedToViewerPane).toHaveBeenCalledWith('session-2', {
      path: [0],
      viewport: { width: 100, height: 100 }
    });
  });

  it('uses a file icon fallback for the open-file native drag image without a thumbnail', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'first.exr' },
      { id: 'session-2', label: 'second.exr' }
    ], 'session-1');

    const rows = mockOpenedFilesListGeometry();
    const secondRow = rows[1] as HTMLDivElement;
    const dataTransfer = createMockDataTransfer();

    secondRow.dispatchEvent(createOpenedFileDragEvent('dragstart', dataTransfer));

    const dragImage = document.querySelector('.opened-file-drag-image') as HTMLDivElement;
    expect(dragImage).toBeInstanceOf(HTMLDivElement);
    expect(dragImage.textContent).toContain('second.exr');
    expect(dragImage.querySelector('.file-row-icon')).toBeInstanceOf(HTMLSpanElement);
    expect(dragImage.querySelector('.opened-file-drag-image-thumbnail')).toBeNull();
    expect(dataTransfer.setDragImage).toHaveBeenCalledWith(dragImage, 16, 16);

    secondRow.dispatchEvent(createOpenedFileDragEvent('dragend', dataTransfer));

    expect(document.querySelector('.opened-file-drag-image')).toBeNull();
  });

  it('uses a stale thumbnail for the open-file native drag image while a refreshed thumbnail is loading', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'first.exr' },
      {
        id: 'session-2',
        label: 'second.exr',
        thumbnailDataUrl: 'data:image/png;base64,AAAA',
        thumbnailLoading: true
      }
    ], 'session-1');

    const rows = mockOpenedFilesListGeometry();
    const secondRow = rows[1] as HTMLDivElement;
    const dataTransfer = createMockDataTransfer();

    secondRow.dispatchEvent(createOpenedFileDragEvent('dragstart', dataTransfer));

    const dragImage = document.querySelector('.opened-file-drag-image') as HTMLDivElement;
    const thumbnail = dragImage.querySelector('.opened-file-drag-image-thumbnail') as HTMLImageElement;
    expect(thumbnail).toBeInstanceOf(HTMLImageElement);
    expect(thumbnail.src).toBe('data:image/png;base64,AAAA');
    expect(dragImage.querySelector('.opened-file-thumbnail-loading')).toBeNull();
    expect(dragImage.querySelector('.file-row-icon')).toBeNull();

    secondRow.dispatchEvent(createOpenedFileDragEvent('dragend', dataTransfer));

    expect(document.querySelector('.opened-file-drag-image')).toBeNull();
  });

  it('clears the open-file viewer drop target when the drag leaves the viewer', () => {
    installUiFixture();

    const onOpenedImageSelected = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onOpenedImageSelected }));
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'first.exr' },
      { id: 'session-2', label: 'second.exr' }
    ], 'session-1');

    const rows = mockOpenedFilesListGeometry();
    const secondRow = rows[1] as HTMLDivElement;
    const list = document.getElementById('opened-files-list')!;
    const openedImagesSelect = document.getElementById('opened-images-select') as HTMLSelectElement;
    const dataTransfer = createMockDataTransfer();
    mockDomRect(ui.viewerContainer, { top: 0, bottom: 120, height: 120, left: 300, width: 420 });

    secondRow.dispatchEvent(createOpenedFileDragEvent('dragstart', dataTransfer));
    secondRow.dispatchEvent(createOpenedFileDragEvent('dragleave', dataTransfer, { relatedTarget: document.body }));
    expect(secondRow.classList.contains('opened-file-row--dragging')).toBe(true);
    expect(list.classList.contains('is-assigning-to-viewer')).toBe(false);
    ui.viewerContainer.dispatchEvent(createOpenedFileDragEvent('dragover', dataTransfer, {
      clientX: 360,
      clientY: 60
    }));

    expect(ui.viewerContainer.classList.contains('is-opened-file-drop-target')).toBe(true);
    expect(list.classList.contains('is-assigning-to-viewer')).toBe(true);

    ui.viewerContainer.dispatchEvent(createOpenedFileDragEvent('dragleave', dataTransfer, {
      relatedTarget: document.body
    }));

    expect(ui.viewerContainer.classList.contains('is-opened-file-drop-target')).toBe(false);
    expect(list.classList.contains('is-assigning-to-viewer')).toBe(false);
    expect(secondRow.classList.contains('opened-file-row--dragging')).toBe(true);

    // A rapid return to the list can reach dragover before the viewer sees dragleave.
    ui.viewerContainer.dispatchEvent(createOpenedFileDragEvent('dragenter', dataTransfer, { clientX: 360, clientY: 60 }));
    secondRow.dispatchEvent(createOpenedFileDragEvent('dragover', dataTransfer, { clientX: 20, clientY: 25 }));
    expect(list.classList.contains('is-assigning-to-viewer')).toBe(false);

    secondRow.dispatchEvent(createOpenedFileDragEvent('dragend', dataTransfer));

    expect(onOpenedImageSelected).not.toHaveBeenCalled();
    expect(document.querySelector('.opened-file-drag-image')).toBeNull();
    expect(openedImagesSelect.value).toBe('session-1');
  });

  it('keeps an open-file drag inert outside the list and viewer', () => {
    installUiFixture();

    const onOpenedImageSelected = vi.fn();
    const onReorderOpenedImage = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onOpenedImageSelected, onReorderOpenedImage }));
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'first.exr' },
      { id: 'session-2', label: 'second.exr' }
    ], 'session-1');

    const rows = mockOpenedFilesListGeometry();
    const secondRow = rows[1] as HTMLDivElement;
    const openedImagesSelect = document.getElementById('opened-images-select') as HTMLSelectElement;
    const dataTransfer = createMockDataTransfer();
    mockDomRect(ui.viewerContainer, { top: 0, bottom: 120, height: 120, left: 500, width: 420 });

    secondRow.dispatchEvent(createOpenedFileDragEvent('dragstart', dataTransfer));
    document.body.dispatchEvent(createOpenedFileDragEvent('dragover', dataTransfer, { clientX: 260, clientY: 30 }));

    expect(secondRow.classList.contains('opened-file-row--dragging')).toBe(true);
    expect(document.querySelector('.opened-file-drag-image')).toBeInstanceOf(HTMLDivElement);
    expect(secondRow.classList.contains('opened-file-row--drop-before')).toBe(false);
    expect(secondRow.classList.contains('opened-file-row--drop-after')).toBe(false);
    expect(onReorderOpenedImage).not.toHaveBeenCalled();

    secondRow.dispatchEvent(createOpenedFileDragEvent('dragend', dataTransfer));

    expect(onOpenedImageSelected).not.toHaveBeenCalled();
    expect(document.querySelector('.opened-file-drag-image')).toBeNull();
    expect(onReorderOpenedImage).not.toHaveBeenCalled();
    expect(openedImagesSelect.value).toBe('session-1');
  });

  it('clears the open-file native drag state on loading and window blur', () => {
    installUiFixture();

    const ui = new ViewerUi(createUiCallbacks());
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'first.exr' },
      { id: 'session-2', label: 'second.exr' }
    ], 'session-1');

    let rows = mockOpenedFilesListGeometry();
    let secondRow = rows[1] as HTMLDivElement;
    let dataTransfer = createMockDataTransfer();
    secondRow.dispatchEvent(createOpenedFileDragEvent('dragstart', dataTransfer));

    expect(document.querySelector('.opened-file-drag-image')).toBeInstanceOf(HTMLDivElement);

    ui.setLoading(true);

    expect(document.querySelector('.opened-file-drag-image')).toBeNull();

    ui.setLoading(false);
    rows = mockOpenedFilesListGeometry();
    secondRow = rows[1] as HTMLDivElement;
    dataTransfer = createMockDataTransfer();
    secondRow.dispatchEvent(createOpenedFileDragEvent('dragstart', dataTransfer));

    expect(document.querySelector('.opened-file-drag-image')).toBeInstanceOf(HTMLDivElement);

    window.dispatchEvent(new Event('blur'));

    expect(document.querySelector('.opened-file-drag-image')).toBeNull();
  });

  it('does not start reordering from reload or close action buttons', () => {
    installUiFixture();

    const onReorderOpenedImage = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onReorderOpenedImage }));
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'first.exr' },
      { id: 'session-2', label: 'second.exr' }
    ], 'session-1');

    mockOpenedFilesListGeometry();
    const reloadButton = document.querySelector(
      '#opened-files-list .opened-file-action-button--reload'
    ) as HTMLButtonElement;
    const dataTransfer = createMockDataTransfer();
    const dragStartEvent = createOpenedFileDragEvent('dragstart', dataTransfer);

    reloadButton.dispatchEvent(dragStartEvent);

    expect(dragStartEvent.defaultPrevented).toBe(true);
    expect(onReorderOpenedImage).not.toHaveBeenCalled();
    expect(document.querySelector('.opened-file-drag-image')).toBeNull();
  });

  it('moves the active file before the previous row with Alt+ArrowUp from a focused row', () => {
    installUiFixture();

    const onReorderOpenedImage = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onReorderOpenedImage }));
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'first.exr' },
      { id: 'session-2', label: 'second.exr' },
      { id: 'session-3', label: 'third.exr' }
    ], 'session-2');

    const secondRow = document.querySelector(
      '#opened-files-list .opened-file-row[data-session-id="session-2"]'
    ) as HTMLDivElement;
    secondRow.focus();
    const event = new KeyboardEvent('keydown', {
      key: 'ArrowUp',
      altKey: true,
      bubbles: true,
      cancelable: true
    });
    secondRow.dispatchEvent(event);

    expect(onReorderOpenedImage).toHaveBeenCalledTimes(1);
    expect(onReorderOpenedImage).toHaveBeenCalledWith('session-2', 'session-1', 'before');
    expect(event.defaultPrevented).toBe(true);
    expect((document.getElementById('opened-images-select') as HTMLSelectElement).value).toBe('session-2');
  });

  it('moves the active file after the next row with Alt+ArrowDown from a focused row', () => {
    installUiFixture();

    const onReorderOpenedImage = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onReorderOpenedImage }));
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'first.exr' },
      { id: 'session-2', label: 'second.exr' },
      { id: 'session-3', label: 'third.exr' }
    ], 'session-2');

    const secondRow = document.querySelector(
      '#opened-files-list .opened-file-row[data-session-id="session-2"]'
    ) as HTMLDivElement;
    secondRow.focus();
    const event = new KeyboardEvent('keydown', {
      key: 'ArrowDown',
      altKey: true,
      bubbles: true,
      cancelable: true
    });
    secondRow.dispatchEvent(event);

    expect(onReorderOpenedImage).toHaveBeenCalledTimes(1);
    expect(onReorderOpenedImage).toHaveBeenCalledWith('session-2', 'session-3', 'after');
    expect(event.defaultPrevented).toBe(true);
    expect((document.getElementById('opened-images-select') as HTMLSelectElement).value).toBe('session-2');
  });

  it('consumes Alt+ArrowUp and Alt+ArrowDown at open-file reorder boundaries', () => {
    installUiFixture();

    const onReorderOpenedImage = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onReorderOpenedImage }));
    const items = [
      { id: 'session-1', label: 'first.exr' },
      { id: 'session-2', label: 'second.exr' },
      { id: 'session-3', label: 'third.exr' }
    ];

    ui.setOpenedImageOptions(items, 'session-1');
    const firstRow = document.querySelector(
      '#opened-files-list .opened-file-row[data-session-id="session-1"]'
    ) as HTMLDivElement;
    const upEvent = new KeyboardEvent('keydown', {
      key: 'ArrowUp',
      altKey: true,
      bubbles: true,
      cancelable: true
    });
    firstRow.dispatchEvent(upEvent);

    ui.setOpenedImageOptions(items, 'session-3');
    const thirdRow = document.querySelector(
      '#opened-files-list .opened-file-row[data-session-id="session-3"]'
    ) as HTMLDivElement;
    const downEvent = new KeyboardEvent('keydown', {
      key: 'ArrowDown',
      altKey: true,
      bubbles: true,
      cancelable: true
    });
    thirdRow.dispatchEvent(downEvent);

    expect(onReorderOpenedImage).not.toHaveBeenCalled();
    expect(upEvent.defaultPrevented).toBe(true);
    expect(downEvent.defaultPrevented).toBe(true);
  });
});

describe('channel view icons', () => {
  it('uses semantic channel colors instead of positional RGB colors', () => {
    expect(getChannelViewSwatches({
      displayR: 'R',
      displayG: 'G',
      displayB: 'B',
      displayA: 'A'
    })).toEqual(['#ff6570', '#6bd66f', '#51aefe']);

    const scalarAlphaSwatches = getChannelViewSwatches({
      displayR: 'mask',
      displayG: 'mask',
      displayB: 'mask',
      displayA: 'A'
    });
    expect(scalarAlphaSwatches).not.toEqual(['#ff6570', '#6bd66f']);
    expect(scalarAlphaSwatches[1]).toBe('#c6cbd2');

    expect(getChannelViewSwatches({
      displayR: 'G',
      displayG: 'G',
      displayB: 'G',
      displayA: null
    })).toEqual(['#6bd66f']);
  });
});

describe('channel thumbnail strip', () => {
  it('renders an empty thumbnail state by default', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    new ViewerUi(createUiCallbacks());

    const strip = document.getElementById('channel-thumbnail-strip') as HTMLElement;
    expect(strip.querySelectorAll('.image-browser-empty')).toHaveLength(1);
    expect(strip.querySelectorAll('.channel-thumbnail-tile')).toHaveLength(0);
    expect(strip.textContent?.trim()).toBe('');
  });

  it('shows a no-channels message for an active image with no visible channel items', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const ui = new ViewerUi(createUiCallbacks());

    ui.setRgbGroupOptions([], null, []);

    const strip = document.getElementById('channel-thumbnail-strip') as HTMLElement;
    expect(strip.querySelectorAll('.image-browser-empty')).toHaveLength(1);
    expect(strip.querySelectorAll('.channel-thumbnail-tile')).toHaveLength(0);
    expect(strip.textContent).toContain('No channels');
  });

  it('renders placeholder thumbnails, syncs click selection, and supports horizontal keyboard navigation', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onRgbGroupChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onRgbGroupChange }));
    const channelNames = ['beauty.R', 'beauty.G', 'beauty.B', 'beauty.A', 'depth.Z'];
    const baseItems = buildChannelViewItems(channelNames);
    const channelThumbnailItems = baseItems.map((item) => ({
      ...item,
      thumbnailDataUrl: null
    }));
    const selected = {
      kind: 'channelRgb' as const,
      r: 'beauty.R',
      g: 'beauty.G',
      b: 'beauty.B',
      alpha: 'beauty.A'
    };

    ui.setRgbGroupOptions(channelNames, selected, channelThumbnailItems);

    const tiles = Array.from(document.querySelectorAll<HTMLButtonElement>('#channel-thumbnail-strip .channel-thumbnail-tile'));
    const depthItem = channelThumbnailItems.find((item) => item.value === 'channel:depth.Z');
    expect(tiles).toHaveLength(2);
    expect(document.querySelectorAll('#channel-thumbnail-strip .channel-thumbnail-placeholder')).toHaveLength(2);
    expect(Array.from(document.querySelectorAll<HTMLElement>('#channel-thumbnail-strip .channel-thumbnail-tile-preview')).map((preview) => preview.style.getPropertyValue('--thumbnail-aspect-ratio'))).toEqual(['', '']);
    expect(document.querySelectorAll('#channel-thumbnail-strip .channel-thumbnail-tile-meta')).toHaveLength(0);
    expect(depthItem).toBeTruthy();

    const firstTile = tiles[0]!;
    firstTile.focus();
    firstTile.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));

    expect(onRgbGroupChange).toHaveBeenLastCalledWith({
      kind: 'channelMono',
      channel: 'depth.Z',
      alpha: null
    });
    expect(getSelectedChannelThumbnailValue()).toBe(depthItem?.value);

    const nextItems = channelThumbnailItems.map((item) => ({
      ...item,
      thumbnailDataUrl: 'data:image/png;base64,AAAA'
    }));
    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelMono',
      channel: 'depth.Z',
      alpha: null
    }, nextItems);

    expect(document.querySelectorAll('#channel-thumbnail-strip .channel-thumbnail-image')).toHaveLength(2);
  });

  it('keeps the first thumbnail pointer selection when thumbnails rerender before pointerup', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onRgbGroupChange = vi.fn();
    const traceEvents: string[] = [];
    window.__openExrViewerInteractionTrace = (event) => {
      if (event.type === 'channelThumbnailPointerDown' || event.type === 'channelThumbnailPointerUp' || event.type === 'channelThumbnailClick') {
        traceEvents.push(`${event.type}:${event.value}`);
      }
    };
    const ui = new ViewerUi(createUiCallbacks({ onRgbGroupChange }));
    const channelNames = ['beauty.R', 'beauty.G', 'beauty.B'];
    const strip = document.getElementById('channel-thumbnail-strip') as HTMLElement;
    const channelThumbnailItems = buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: null
    }));

    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelRgb',
      r: 'beauty.R',
      g: 'beauty.G',
      b: 'beauty.B',
      alpha: null
    }, channelThumbnailItems);
    clickChannelStackToggleForValue('group:beauty');
    onRgbGroupChange.mockClear();

    const greenTile = document.querySelectorAll<HTMLButtonElement>('#channel-thumbnail-strip .channel-thumbnail-tile')[1];
    greenTile?.dispatchEvent(createPointerTestEvent('pointerdown', {
      pointerId: 4,
      clientX: 24,
      clientY: 18
    }));

    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelMono',
      channel: 'beauty.R',
      alpha: null
    }, channelThumbnailItems.map((item) => ({
      ...item,
      thumbnailDataUrl: 'data:image/png;base64,AAAA'
    })));

    strip.dispatchEvent(createPointerTestEvent('pointerup', {
      pointerId: 4,
      clientX: 25,
      clientY: 19
    }));

    const rerenderedGreenTile = document.querySelectorAll<HTMLButtonElement>('#channel-thumbnail-strip .channel-thumbnail-tile')[1];
    rerenderedGreenTile?.click();

    expect(getSelectedChannelThumbnailValue()).toBe('channel:beauty.G');
    expect(onRgbGroupChange).toHaveBeenCalledTimes(1);
    expect(onRgbGroupChange).toHaveBeenCalledWith({
      kind: 'channelMono',
      channel: 'beauty.G',
      alpha: null
    });
    expect(traceEvents).toEqual([
      'channelThumbnailPointerDown:channel:beauty.G',
      'channelThumbnailPointerUp:channel:beauty.G',
      'channelThumbnailClick:channel:beauty.G'
    ]);
  });

  it('uses stack badges to expand and collapse spectral RGB thumbnails', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onRgbGroupChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onRgbGroupChange }));
    const channelNames = ['410nm', '500nm', '650nm'];
    const channelThumbnailItems = buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: null
    }));

    ui.setRgbGroupOptions(channelNames, {
      kind: 'spectralRgb',
      seriesKey: ''
    }, channelThumbnailItems);

    expect(getChannelThumbnailLabels()).toEqual(['Spectral RGB']);
    expect(getSelectedChannelThumbnailValue()).toBe('spectralRgb:');
    expect(document.querySelectorAll('#channel-thumbnail-strip .channel-thumbnail-tile')).toHaveLength(1);
    expect(getChannelStackToggleForValue('spectralRgb:').textContent).toBe('3');

    clickChannelStackToggleForValue('spectralRgb:');

    expect(getChannelThumbnailLabels()).toEqual([
      '410nm',
      '500nm',
      '650nm'
    ]);
    expect(getSelectedChannelThumbnailValue()).toBe('channel:410nm');
    expect(document.querySelectorAll('#channel-thumbnail-strip .channel-thumbnail-tile')).toHaveLength(3);
    expect(Array.from(document.querySelectorAll<HTMLButtonElement>('#channel-thumbnail-strip .channel-thumbnail-stack-toggle')).map((toggle) => toggle.textContent)).toEqual([
      '1/3',
      '2/3',
      '3/3'
    ]);
    expect(onRgbGroupChange).toHaveBeenLastCalledWith({
      kind: 'channelMono',
      channel: '410nm',
      alpha: null
    });

    clickChannelStackToggleForValue('channel:500nm');

    expect(getChannelThumbnailLabels()).toEqual(['Spectral RGB']);
    expect(getSelectedChannelThumbnailValue()).toBe('spectralRgb:');
    expect(document.querySelectorAll('#channel-thumbnail-strip .channel-thumbnail-tile')).toHaveLength(1);
    expect(onRgbGroupChange).toHaveBeenLastCalledWith({
      kind: 'spectralRgb',
      seriesKey: ''
    });
  });

  it('preserves horizontal scroll when stack toggles restore selected thumbnail focus', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onRgbGroupChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onRgbGroupChange }));
    const channelNames = ['410nm', '500nm', '650nm'];
    const channelThumbnailItems = buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: null
    }));
    const strip = document.getElementById('channel-thumbnail-strip') as HTMLElement;
    const originalFocus = HTMLButtonElement.prototype.focus;
    const focusSpy = vi.spyOn(HTMLButtonElement.prototype, 'focus').mockImplementation(function (
      this: HTMLButtonElement,
      options?: FocusOptions
    ) {
      originalFocus.call(this, options);
      if (strip.contains(this) && options?.preventScroll !== true) {
        strip.scrollLeft = 0;
      }
    });

    ui.setRgbGroupOptions(channelNames, {
      kind: 'spectralRgb',
      seriesKey: ''
    }, channelThumbnailItems);

    const parentToggle = getChannelStackToggleForValue('spectralRgb:');
    parentToggle.focus();
    focusSpy.mockClear();
    strip.scrollLeft = 96;

    parentToggle.click();

    expect(strip.scrollLeft).toBe(96);
    expect(getSelectedChannelThumbnailValue()).toBe('channel:410nm');
    expect(onRgbGroupChange).toHaveBeenLastCalledWith({
      kind: 'channelMono',
      channel: '410nm',
      alpha: null
    });
    expect(focusSpy.mock.calls.some((args) => args[0]?.preventScroll === true)).toBe(true);

    const childToggle = getChannelStackToggleForValue('channel:500nm');
    childToggle.focus();
    focusSpy.mockClear();
    strip.scrollLeft = 144;

    childToggle.click();

    expect(strip.scrollLeft).toBe(144);
    expect(getSelectedChannelThumbnailValue()).toBe('spectralRgb:');
    expect(onRgbGroupChange).toHaveBeenLastCalledWith({
      kind: 'spectralRgb',
      seriesKey: ''
    });
    expect(focusSpy.mock.calls.some((args) => args[0]?.preventScroll === true)).toBe(true);
  });

  it('keeps stack buttons operable when preview images shrink', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const ui = new ViewerUi(createUiCallbacks());
    const channelNames = ['410nm', '500nm', '650nm'];
    const strip = document.getElementById('channel-thumbnail-strip') as HTMLElement;
    const channelThumbnailItems = buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: 'data:image/png;base64,AAAA'
    }));

    ui.setRgbGroupOptions(channelNames, {
      kind: 'spectralRgb',
      seriesKey: ''
    }, channelThumbnailItems);

    const toggle = getChannelStackToggleForValue('spectralRgb:');
    mockChannelThumbnailStripGeometry({ stripHeight: 70, tileHeight: 56, labelHeight: 16 });
    triggerResizeObserversForElement(strip);

    expect(toggle.getAttribute('aria-hidden')).toBe('false');
    expect(toggle.tabIndex).toBe(0);
    toggle.click();
    expect(getChannelStackToggleForValue('channel:410nm').getAttribute('aria-expanded')).toBe('true');
  });

  it('uses stack badges to expand and collapse spectral Stokes RGB thumbnails', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onRgbGroupChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onRgbGroupChange }));
    const channelNames = [
      'S0.400nm', 'S1.400nm', 'S2.400nm', 'S3.400nm',
      'S0.500nm', 'S1.500nm', 'S2.500nm', 'S3.500nm'
    ];
    const channelThumbnailItems = buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: null
    }));

    ui.setRgbGroupOptions(channelNames, {
      kind: 'stokesScalar',
      parameter: 's1_over_s0',
      source: { kind: 'spectralRgb' }
    }, channelThumbnailItems);

    expect(getChannelThumbnailLabels()).toContain('S1/S0 Spectral RGB');
    expect(getChannelThumbnailLabels()).not.toContain('S1/S0.400nm');
    expect(getSelectedChannelThumbnailValue()).toBe('stokesSpectralRgb:s1_over_s0:group');
    expect(getChannelStackToggleForValue('stokesSpectralRgb:s1_over_s0:group').textContent).toBe('2');

    clickChannelStackToggleForValue('stokesSpectralRgb:s1_over_s0:group');

    expect(getChannelThumbnailLabels()).toContain('S1/S0.400nm');
    expect(getChannelThumbnailLabels()).not.toContain('S1/S0 Spectral RGB');
    expect(getSelectedChannelThumbnailValue()).toBe('stokesScalar:s1_over_s0:400nm');
    expect(onRgbGroupChange).toHaveBeenLastCalledWith({
      kind: 'stokesScalar',
      parameter: 's1_over_s0',
      source: { kind: 'scalar', suffix: '400nm' }
    });

    clickChannelStackToggleForValue('stokesScalar:s1_over_s0:500nm');

    expect(getSelectedChannelThumbnailValue()).toBe('stokesSpectralRgb:s1_over_s0:group');
    expect(onRgbGroupChange).toHaveBeenLastCalledWith({
      kind: 'stokesScalar',
      parameter: 's1_over_s0',
      source: { kind: 'spectralRgb' }
    });
  });

  it('selects a bottom thumbnail when it is dropped on the image viewer', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onRgbGroupChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onRgbGroupChange }));
    const viewerContainer = ui.viewerContainer;
    const channelNames = ['beauty.R', 'beauty.G', 'beauty.B'];

    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelRgb',
      r: 'beauty.R',
      g: 'beauty.G',
      b: 'beauty.B',
      alpha: null
    }, buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: null
    })));
    clickChannelStackToggleForValue('group:beauty');
    onRgbGroupChange.mockClear();

    const tiles = Array.from(document.querySelectorAll<HTMLButtonElement>('#channel-thumbnail-strip .channel-thumbnail-tile'));
    const dataTransfer = createMockDataTransfer();
    tiles[1]!.dispatchEvent(createChannelThumbnailDragEvent('dragstart', dataTransfer));
    viewerContainer.dispatchEvent(createChannelThumbnailDragEvent('dragover', dataTransfer));

    expect(viewerContainer.classList.contains('is-channel-thumbnail-drop-target')).toBe(true);
    expect(onRgbGroupChange).not.toHaveBeenCalled();

    viewerContainer.dispatchEvent(createChannelThumbnailDragEvent('drop', dataTransfer));

    expect(viewerContainer.classList.contains('is-channel-thumbnail-drop-target')).toBe(false);
    expect(getSelectedChannelThumbnailValue()).toBe('channel:beauty.G');
    expect(onRgbGroupChange).toHaveBeenCalledWith({
      kind: 'channelMono',
      channel: 'beauty.G',
      alpha: null
    });
    expect(
      document.querySelector<HTMLButtonElement>(
        '#channel-thumbnail-strip .channel-thumbnail-tile[data-channel-value="channel:beauty.G"]'
      )?.getAttribute('aria-selected')
    ).toBe('true');
  });

  it.each([true, false])('targets a pane before matching its channels (compatible: %s)', (compatible) => {
    installUiFixture();
    const onRgbGroupChange = vi.fn();
    const onViewerPaneActivated = vi.fn(() => {
      const target = compatible ? ['beauty.R', 'beauty.G', 'beauty.B', 'beauty.A'] : ['Z'];
      const items = buildChannelViewItems(target).map((item) => ({ ...item, thumbnailDataUrl: null }));
      ui.setRgbGroupOptions(target, items[0]!.selection, items, 'target');
    });
    const ui = new ViewerUi(createUiCallbacks({ onRgbGroupChange, onViewerPaneActivated }));
    mockDomRect(ui.viewerContainer, { left: 300, top: 0, width: 420, height: 120, bottom: 120 });
    ui.setViewerPaneLayout(splitActiveViewerPane(createSinglePaneLayout('session-1'), 'vertical'));
    ui.setViewerViewportRect({ top: 0, left: 300, width: 420, height: 120 });
    const source = ['beauty.R', 'beauty.G', 'beauty.B'];
    const items = buildChannelViewItems(source).map((item) => ({ ...item, thumbnailDataUrl: null }));
    const channel = items.find((item) => item.value === 'channel:beauty.G')!;
    ui.setRgbGroupOptions(source, channel.selection, items, 'source');

    const data = createMockDataTransfer();
    const tile = document.querySelector<HTMLElement>('.channel-thumbnail-tile[aria-selected="true"]')!;
    tile.dispatchEvent(createChannelThumbnailDragEvent('dragstart', data));
    const highlight = '.viewer-pane-frame.is-channel-thumbnail-drop-target';
    ui.viewerContainer.dispatchEvent(createOpenedFileDragEvent('dragover', data, { clientX: 630, clientY: 60 }));
    expect(document.querySelector<HTMLElement>(highlight)?.dataset.panePath).toBe('1');
    ui.viewerContainer.dispatchEvent(createOpenedFileDragEvent('dragover', data, { clientX: 360, clientY: 60 }));
    expect(document.querySelector<HTMLElement>(highlight)?.dataset.panePath).toBe('0');
    expect(onViewerPaneActivated).not.toHaveBeenCalled();
    ui.viewerContainer.dispatchEvent(createOpenedFileDragEvent('drop', data, { clientX: 360, clientY: 60 }));
    expect(document.querySelector(highlight)).toBeNull();
    expect(onViewerPaneActivated).toHaveBeenCalledWith([0]);
    if (compatible) {
      expect(onRgbGroupChange).toHaveBeenCalledTimes(1);
      expect(onRgbGroupChange).toHaveBeenCalledWith(expect.objectContaining({ channel: 'beauty.G' }));
      expect(getSelectedChannelThumbnailValue()).toBe('channel:beauty.G');
    } else {
      expect(onRgbGroupChange).not.toHaveBeenCalled();
      expect(getSelectedChannelThumbnailValue()).toBe('channel:Z');
      expect(document.getElementById('error-banner')?.textContent).toContain('beauty.G');
    }
    ui.dispose();
  });

  it('reveals an RGB group again when moving back from a pane showing a component', () => {
    installUiFixture();
    const ui = new ViewerUi(createUiCallbacks());
    const names = ['beauty.R', 'beauty.G', 'beauty.B'];
    const items = buildChannelViewItems(names).map((item) => ({ ...item, thumbnailDataUrl: null }));
    ui.setRgbGroupOptions(names, items.find((item) => item.value === 'channel:beauty.G')!.selection, items);
    expect(getSelectedChannelThumbnailValue()).toBe('channel:beauty.G');
    ui.setRgbGroupOptions(names, items.find((item) => item.value === 'group:beauty')!.selection, items);
    expect(getSelectedChannelThumbnailValue()).toBe('group:beauty');
  });

  it('clears the viewer thumbnail-drop affordance when the drag leaves the viewer', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const ui = new ViewerUi(createUiCallbacks());
    const viewerContainer = ui.viewerContainer;
    const channelNames = ['beauty.R', 'beauty.G', 'beauty.B'];

    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelRgb',
      r: 'beauty.R',
      g: 'beauty.G',
      b: 'beauty.B',
      alpha: null
    }, buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: null
    })));
    clickChannelStackToggleForValue('group:beauty');

    const tiles = Array.from(document.querySelectorAll<HTMLButtonElement>('#channel-thumbnail-strip .channel-thumbnail-tile'));
    const dataTransfer = createMockDataTransfer();
    tiles[1]!.dispatchEvent(createChannelThumbnailDragEvent('dragstart', dataTransfer));
    viewerContainer.dispatchEvent(createChannelThumbnailDragEvent('dragover', dataTransfer));

    expect(viewerContainer.classList.contains('is-channel-thumbnail-drop-target')).toBe(true);

    viewerContainer.dispatchEvent(createChannelThumbnailDragEvent('dragleave', dataTransfer, document.body));

    expect(viewerContainer.classList.contains('is-channel-thumbnail-drop-target')).toBe(false);
  });

  it('does not select a dragged thumbnail outside the viewer or from the drag-generated click', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onRgbGroupChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onRgbGroupChange }));
    const channelNames = ['beauty.R', 'beauty.G', 'beauty.B'];

    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelRgb',
      r: 'beauty.R',
      g: 'beauty.G',
      b: 'beauty.B',
      alpha: null
    }, buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: null
    })));
    clickChannelStackToggleForValue('group:beauty');
    onRgbGroupChange.mockClear();

    const tiles = Array.from(document.querySelectorAll<HTMLButtonElement>('#channel-thumbnail-strip .channel-thumbnail-tile'));
    const dataTransfer = createMockDataTransfer();
    tiles[1]!.dispatchEvent(createPointerTestEvent('pointerdown', {
      pointerId: 8,
      clientX: 16,
      clientY: 12
    }));
    tiles[1]!.dispatchEvent(createChannelThumbnailDragEvent('dragstart', dataTransfer));
    tiles[1]!.dispatchEvent(createChannelThumbnailDragEvent('dragend', dataTransfer));
    tiles[1]!.dispatchEvent(createPointerTestEvent('pointerup', {
      pointerId: 8,
      clientX: 16,
      clientY: 12
    }));
    tiles[1]!.click();

    expect(getSelectedChannelThumbnailValue()).toBe('channel:beauty.R');
    expect(onRgbGroupChange).not.toHaveBeenCalled();
  });

  it('keeps normal thumbnail clicks and file-drop routing unchanged', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onRgbGroupChange = vi.fn();
    const onFilesDropped = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onRgbGroupChange, onFilesDropped }));
    const viewerContainer = ui.viewerContainer;
    const dropOverlay = document.getElementById('drop-overlay') as HTMLDivElement;
    const channelNames = ['beauty.R', 'beauty.G', 'beauty.B'];

    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelRgb',
      r: 'beauty.R',
      g: 'beauty.G',
      b: 'beauty.B',
      alpha: null
    }, buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: null
    })));
    clickChannelStackToggleForValue('group:beauty');
    onRgbGroupChange.mockClear();

    let tiles = Array.from(document.querySelectorAll<HTMLButtonElement>('#channel-thumbnail-strip .channel-thumbnail-tile'));
    tiles[2]!.click();

    expect(getSelectedChannelThumbnailValue()).toBe('channel:beauty.B');
    expect(onRgbGroupChange).toHaveBeenCalledWith({
      kind: 'channelMono',
      channel: 'beauty.B',
      alpha: null
    });

    onRgbGroupChange.mockClear();
    tiles = Array.from(document.querySelectorAll<HTMLButtonElement>('#channel-thumbnail-strip .channel-thumbnail-tile'));
    const dataTransfer = createMockDataTransfer();
    tiles[1]!.dispatchEvent(createChannelThumbnailDragEvent('dragstart', dataTransfer));
    viewerContainer.dispatchEvent(createChannelThumbnailDragEvent('dragover', dataTransfer));
    viewerContainer.dispatchEvent(createChannelThumbnailDragEvent('drop', dataTransfer));

    expect(onFilesDropped).not.toHaveBeenCalled();
    expect(dropOverlay.classList.contains('hidden')).toBe(true);
  });

  it('sizes thumbnail previews from the available strip height', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const ui = new ViewerUi(createUiCallbacks());
    const channelNames = ['beauty.R', 'beauty.G', 'beauty.B', 'beauty.A', 'depth.Z'];
    const channelThumbnailItems = buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: 'data:image/png;base64,AAAA'
    }));
    const strip = document.getElementById('channel-thumbnail-strip') as HTMLElement;

    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelRgb',
      r: 'beauty.R',
      g: 'beauty.G',
      b: 'beauty.B',
      alpha: 'beauty.A'
    }, channelThumbnailItems);

    const tiles = Array.from(document.querySelectorAll<HTMLButtonElement>('#channel-thumbnail-strip .channel-thumbnail-tile'));
    expect(tiles).toHaveLength(2);

    strip.style.paddingTop = '6px';
    strip.style.paddingBottom = '8px';
    for (const tile of tiles) {
      tile.style.padding = '4px';
      tile.style.rowGap = '3px';
      tile.style.border = '1px solid transparent';
    }

    mockChannelThumbnailStripGeometry({ stripHeight: 120, tileHeight: 106, labelHeight: 16 });
    triggerResizeObserversForElement(strip);

    const firstTile = tiles[0]!;
    const firstPreview = firstTile.querySelector('.channel-thumbnail-tile-preview') as HTMLElement;
    const firstLabel = firstTile.querySelector('.channel-thumbnail-tile-label') as HTMLElement;

    expect(firstPreview.style.getPropertyValue('--channel-thumbnail-preview-height')).toBe('77px');
    expect(firstPreview.style.getPropertyValue('--channel-thumbnail-preview-width')).toBe('77px');
    expect(firstTile.style.getPropertyValue('--channel-thumbnail-tile-width')).toBe('87px');
    expect(firstLabel.style.getPropertyValue('--channel-thumbnail-label-max-width')).toBe('77px');
  });

  it('recomputes thumbnail sizes when the strip height changes', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const ui = new ViewerUi(createUiCallbacks());
    const channelNames = ['beauty.R', 'beauty.G', 'beauty.B', 'beauty.A', 'depth.Z'];
    const channelThumbnailItems = buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: 'data:image/png;base64,AAAA'
    }));
    const strip = document.getElementById('channel-thumbnail-strip') as HTMLElement;

    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelRgb',
      r: 'beauty.R',
      g: 'beauty.G',
      b: 'beauty.B',
      alpha: 'beauty.A'
    }, channelThumbnailItems);

    const tiles = Array.from(document.querySelectorAll<HTMLButtonElement>('#channel-thumbnail-strip .channel-thumbnail-tile'));
    strip.style.paddingTop = '6px';
    strip.style.paddingBottom = '8px';
    for (const tile of tiles) {
      tile.style.padding = '4px';
      tile.style.rowGap = '3px';
      tile.style.border = '1px solid transparent';
    }

    mockChannelThumbnailStripGeometry({ stripHeight: 120, tileHeight: 106, labelHeight: 16 });
    triggerResizeObserversForElement(strip);

    const firstTile = tiles[0]!;
    const firstPreview = firstTile.querySelector('.channel-thumbnail-tile-preview') as HTMLElement;

    expect(firstPreview.style.getPropertyValue('--channel-thumbnail-preview-height')).toBe('77px');
    expect(firstPreview.style.getPropertyValue('--channel-thumbnail-preview-width')).toBe('77px');
    expect(firstTile.style.getPropertyValue('--channel-thumbnail-tile-width')).toBe('87px');

    mockChannelThumbnailStripGeometry({ stripHeight: 160, tileHeight: 146, labelHeight: 18 });
    triggerResizeObserversForElement(strip);

    expect(firstPreview.style.getPropertyValue('--channel-thumbnail-preview-height')).toBe('115px');
    expect(firstPreview.style.getPropertyValue('--channel-thumbnail-preview-width')).toBe('115px');
    expect(firstTile.style.getPropertyValue('--channel-thumbnail-tile-width')).toBe('125px');
  });

  it('keeps thumbnail frame sizing stable during selection-only rerenders', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const ui = new ViewerUi(createUiCallbacks());
    const channelNames = ['beauty.R', 'beauty.G', 'beauty.B'];
    const channelThumbnailItems = buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: 'data:image/png;base64,AAAA'
    }));
    const strip = document.getElementById('channel-thumbnail-strip') as HTMLElement;

    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelRgb',
      r: 'beauty.R',
      g: 'beauty.G',
      b: 'beauty.B',
      alpha: null
    }, channelThumbnailItems);

    clickChannelStackToggleForValue('group:beauty');

    const tiles = Array.from(document.querySelectorAll<HTMLButtonElement>('#channel-thumbnail-strip .channel-thumbnail-tile'));
    expect(tiles).toHaveLength(3);

    strip.style.paddingTop = '6px';
    strip.style.paddingBottom = '8px';
    for (const tile of tiles) {
      tile.style.padding = '4px';
      tile.style.rowGap = '3px';
      tile.style.border = '1px solid transparent';
    }

    mockChannelThumbnailStripGeometry({ stripHeight: 120, tileHeight: 106, labelHeight: 16 });
    triggerResizeObserversForElement(strip);

    const firstTile = tiles[0]!;
    const firstPreview = firstTile.querySelector('.channel-thumbnail-tile-preview') as HTMLElement;
    const initialPreviewHeight = firstPreview.style.getPropertyValue('--channel-thumbnail-preview-height');
    const initialPreviewWidth = firstPreview.style.getPropertyValue('--channel-thumbnail-preview-width');
    const initialTileWidth = firstTile.style.getPropertyValue('--channel-thumbnail-tile-width');

    expect(initialPreviewHeight).toBe('77px');
    expect(initialPreviewWidth).toBe('77px');
    expect(initialTileWidth).toBe('87px');

    mockChannelThumbnailStripGeometry({ stripHeight: 80, tileHeight: 66, labelHeight: 16 });
    tiles[1]!.click();

    expect(getSelectedChannelThumbnailValue()).toBe('channel:beauty.G');
    expect(firstPreview.style.getPropertyValue('--channel-thumbnail-preview-height')).toBe(initialPreviewHeight);
    expect(firstPreview.style.getPropertyValue('--channel-thumbnail-preview-width')).toBe(initialPreviewWidth);
    expect(firstTile.style.getPropertyValue('--channel-thumbnail-tile-width')).toBe(initialTileWidth);

    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelMono',
      channel: 'beauty.G',
      alpha: null
    }, channelThumbnailItems);

    expect(getSelectedChannelThumbnailValue()).toBe('channel:beauty.G');
    expect(firstPreview.style.getPropertyValue('--channel-thumbnail-preview-height')).toBe(initialPreviewHeight);
    expect(firstPreview.style.getPropertyValue('--channel-thumbnail-preview-width')).toBe(initialPreviewWidth);
    expect(firstTile.style.getPropertyValue('--channel-thumbnail-tile-width')).toBe(initialTileWidth);
  });

  it('uses label-only sizing while collapsed and restores thumbnail sizing after expanding', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const ui = new ViewerUi(createUiCallbacks());
    const channelNames = ['beauty.R', 'beauty.G', 'beauty.B', 'depth.Z'];
    const channelThumbnailItems = buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: 'data:image/png;base64,AAAA'
    }));
    const strip = document.getElementById('channel-thumbnail-strip') as HTMLElement;
    const bottomButton = document.getElementById('bottom-panel-collapse-button') as HTMLButtonElement;

    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelRgb',
      r: 'beauty.R',
      g: 'beauty.G',
      b: 'beauty.B',
      alpha: null
    }, channelThumbnailItems);

    const firstTile = document.querySelector<HTMLButtonElement>('#channel-thumbnail-strip .channel-thumbnail-tile');
    const firstPreview = firstTile?.querySelector('.channel-thumbnail-tile-preview') as HTMLElement;
    const firstLabel = firstTile?.querySelector('.channel-thumbnail-tile-label') as HTMLElement;

    expect(firstTile).toBeTruthy();
    strip.style.paddingTop = '6px';
    strip.style.paddingBottom = '8px';
    firstTile!.style.padding = '4px';
    firstTile!.style.rowGap = '3px';
    firstTile!.style.border = '1px solid transparent';

    mockChannelThumbnailStripGeometry({ stripHeight: 120, tileHeight: 106, labelHeight: 16 });
    triggerResizeObserversForElement(strip);

    expect(firstPreview.style.getPropertyValue('--channel-thumbnail-preview-height')).toBe('77px');
    expect(firstPreview.style.getPropertyValue('--channel-thumbnail-preview-width')).toBe('77px');
    expect(firstTile!.style.getPropertyValue('--channel-thumbnail-tile-width')).toBe('87px');
    expect(firstLabel.style.getPropertyValue('--channel-thumbnail-label-max-width')).toBe('77px');

    bottomButton.click();
    triggerResizeObserversForElement(strip);

    expect(firstPreview.style.getPropertyValue('--channel-thumbnail-preview-height')).toBe('');
    expect(firstPreview.style.getPropertyValue('--channel-thumbnail-preview-width')).toBe('');
    expect(firstTile!.style.getPropertyValue('--channel-thumbnail-tile-width')).toBe('');
    expect(firstLabel.style.getPropertyValue('--channel-thumbnail-label-max-width')).toBe('');

    bottomButton.click();
    mockChannelThumbnailStripGeometry({ stripHeight: 120, tileHeight: 106, labelHeight: 16 });
    triggerResizeObserversForElement(strip);

    expect(firstPreview.style.getPropertyValue('--channel-thumbnail-preview-height')).toBe('77px');
    expect(firstPreview.style.getPropertyValue('--channel-thumbnail-preview-width')).toBe('77px');
    expect(firstTile!.style.getPropertyValue('--channel-thumbnail-tile-width')).toBe('87px');
    expect(firstLabel.style.getPropertyValue('--channel-thumbnail-label-max-width')).toBe('77px');
  });

  it('shows a delayed thumbnail hover preview while collapsed', () => {
    vi.useFakeTimers();
    installUiFixture();
    mockDesktopLayoutGeometry();

    const ui = new ViewerUi(createUiCallbacks());
    const channelNames = ['beauty.R', 'beauty.G', 'beauty.B'];
    const channelThumbnailItems = buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: 'data:image/png;base64,AAAA'
    }));
    const bottomButton = document.getElementById('bottom-panel-collapse-button') as HTMLButtonElement;

    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelRgb',
      r: 'beauty.R',
      g: 'beauty.G',
      b: 'beauty.B',
      alpha: null
    }, channelThumbnailItems);
    bottomButton.click();

    const tile = document.querySelector<HTMLButtonElement>('#channel-thumbnail-strip .channel-thumbnail-tile');
    expect(tile).toBeTruthy();
    mockChannelThumbnailStripGeometry({ stripHeight: 34, tileHeight: 26, labelHeight: 16 });

    tile!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    vi.advanceTimersByTime(499);

    expect(document.querySelector('.channel-thumbnail-hover-preview')).toBeNull();

    vi.advanceTimersByTime(1);

    const preview = document.querySelector('.channel-thumbnail-hover-preview');
    expect(preview).not.toBeNull();
    expect(preview?.querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,AAAA');
  });

  it('switches collapsed hover previews immediately after the first preview appears', () => {
    vi.useFakeTimers();
    installUiFixture();
    mockDesktopLayoutGeometry();

    const ui = new ViewerUi(createUiCallbacks());
    const channelNames = ['beauty.R', 'beauty.G', 'beauty.B', 'depth.Z'];
    const rgbThumbnailUrl = 'data:image/png;base64,AAAA';
    const depthThumbnailUrl = 'data:image/png;base64,BBBB';
    const channelThumbnailItems = buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: item.value === 'channel:depth.Z' ? depthThumbnailUrl : rgbThumbnailUrl
    }));
    const strip = document.getElementById('channel-thumbnail-strip') as HTMLElement;
    const bottomButton = document.getElementById('bottom-panel-collapse-button') as HTMLButtonElement;

    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelRgb',
      r: 'beauty.R',
      g: 'beauty.G',
      b: 'beauty.B',
      alpha: null
    }, channelThumbnailItems);
    bottomButton.click();

    const tiles = mockChannelThumbnailStripGeometry({ stripHeight: 34, tileHeight: 26, tileWidth: 82, labelHeight: 16 });
    const firstTile = tiles[0];
    const secondTile = tiles[1];
    expect(firstTile).toBeTruthy();
    expect(secondTile).toBeTruthy();

    firstTile!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }));
    vi.advanceTimersByTime(499);

    expect(document.querySelector('.channel-thumbnail-hover-preview')).toBeNull();

    vi.advanceTimersByTime(1);

    let previews = document.querySelectorAll('.channel-thumbnail-hover-preview');
    expect(previews).toHaveLength(1);
    expect(previews[0]?.querySelector('img')?.getAttribute('src')).toBe(rgbThumbnailUrl);

    firstTile!.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: secondTile }));
    secondTile!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: firstTile }));

    previews = document.querySelectorAll('.channel-thumbnail-hover-preview');
    expect(previews).toHaveLength(1);
    expect(previews[0]?.querySelector('img')?.getAttribute('src')).toBe(depthThumbnailUrl);

    secondTile!.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: firstTile }));
    firstTile!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: secondTile }));

    previews = document.querySelectorAll('.channel-thumbnail-hover-preview');
    expect(previews).toHaveLength(1);
    expect(previews[0]?.querySelector('img')?.getAttribute('src')).toBe(rgbThumbnailUrl);

    strip.dispatchEvent(new MouseEvent('mouseleave', { relatedTarget: document.body }));
    expect(document.querySelector('.channel-thumbnail-hover-preview')).toBeNull();

    secondTile!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }));
    vi.advanceTimersByTime(499);

    expect(document.querySelector('.channel-thumbnail-hover-preview')).toBeNull();

    vi.advanceTimersByTime(1);

    previews = document.querySelectorAll('.channel-thumbnail-hover-preview');
    expect(previews).toHaveLength(1);
    expect(previews[0]?.querySelector('img')?.getAttribute('src')).toBe(depthThumbnailUrl);
  });

  it('cancels the collapsed hover preview when the mouse leaves before the delay', () => {
    vi.useFakeTimers();
    installUiFixture();
    mockDesktopLayoutGeometry();

    const ui = new ViewerUi(createUiCallbacks());
    const channelNames = ['beauty.R', 'beauty.G', 'beauty.B'];
    const channelThumbnailItems = buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: 'data:image/png;base64,AAAA'
    }));
    const bottomButton = document.getElementById('bottom-panel-collapse-button') as HTMLButtonElement;

    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelRgb',
      r: 'beauty.R',
      g: 'beauty.G',
      b: 'beauty.B',
      alpha: null
    }, channelThumbnailItems);
    bottomButton.click();

    const tile = document.querySelector<HTMLButtonElement>('#channel-thumbnail-strip .channel-thumbnail-tile');
    expect(tile).toBeTruthy();
    tile!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    vi.advanceTimersByTime(250);
    tile!.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    vi.advanceTimersByTime(250);

    expect(document.querySelector('.channel-thumbnail-hover-preview')).toBeNull();
  });

  it('does not show the hover preview while the bottom strip is expanded', () => {
    vi.useFakeTimers();
    installUiFixture();
    mockDesktopLayoutGeometry();

    const ui = new ViewerUi(createUiCallbacks());
    const channelNames = ['beauty.R', 'beauty.G', 'beauty.B'];
    const channelThumbnailItems = buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: 'data:image/png;base64,AAAA'
    }));

    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelRgb',
      r: 'beauty.R',
      g: 'beauty.G',
      b: 'beauty.B',
      alpha: null
    }, channelThumbnailItems);

    const tile = document.querySelector<HTMLButtonElement>('#channel-thumbnail-strip .channel-thumbnail-tile');
    expect(tile).toBeTruthy();
    tile!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    vi.advanceTimersByTime(500);

    expect(document.querySelector('.channel-thumbnail-hover-preview')).toBeNull();
  });

  it('shows the full channel name when hovering an expanded thumbnail tile', () => {
    vi.useFakeTimers();
    installUiFixture();
    mockDesktopLayoutGeometry();

    const ui = new ViewerUi(createUiCallbacks());
    const channelNames = [
      'beauty_render_layer_with_a_very_long_surface_name.R',
      'beauty_render_layer_with_a_very_long_surface_name.G',
      'beauty_render_layer_with_a_very_long_surface_name.B'
    ];
    const channelThumbnailItems = buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: 'data:image/png;base64,AAAA'
    }));

    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelRgb',
      r: channelNames[0]!,
      g: channelNames[1]!,
      b: channelNames[2]!,
      alpha: null
    }, channelThumbnailItems);

    const tile = document.querySelector<HTMLButtonElement>('#channel-thumbnail-strip .channel-thumbnail-tile');
    const preview = tile?.querySelector<HTMLElement>('.channel-thumbnail-tile-preview');
    const label = tile?.querySelector<HTMLElement>('.channel-thumbnail-tile-label');
    expect(tile).toBeTruthy();
    expect(preview).toBeTruthy();
    expect(label).toBeTruthy();
    expect(tile!.getAttribute('title')).toBeNull();
    expect(tile!.getAttribute('aria-label')).toBe('beauty_render_layer_with_a_very_long_surface_name.RGB');
    expect(tile!.dataset.channelLabel).toBe('beauty_render_layer_with_a_very_long_surface_name.RGB');

    preview!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }));
    vi.advanceTimersByTime(250);
    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelRgb',
      r: channelNames[0]!,
      g: channelNames[1]!,
      b: channelNames[2]!,
      alpha: null
    }, channelThumbnailItems);

    vi.advanceTimersByTime(249);
    expect(document.querySelector('.channel-thumbnail-name-tooltip')).toBeNull();

    vi.advanceTimersByTime(251);

    const tooltip = document.querySelector('.channel-thumbnail-name-tooltip');
    expect(tooltip).not.toBeNull();
    expect(tooltip?.textContent).toBe('beauty_render_layer_with_a_very_long_surface_name.RGB');
    expect(document.querySelector('.channel-thumbnail-hover-preview')).toBeNull();

    preview!.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: label }));

    expect(document.querySelector('.channel-thumbnail-name-tooltip')).not.toBeNull();

    label!.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));

    expect(document.querySelector('.channel-thumbnail-name-tooltip')).toBeNull();

    label!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }));
    vi.advanceTimersByTime(500);

    const repeatedTooltip = document.querySelector('.channel-thumbnail-name-tooltip');
    expect(repeatedTooltip).not.toBeNull();
    expect(repeatedTooltip?.textContent).toBe('beauty_render_layer_with_a_very_long_surface_name.RGB');
  });

  it('keeps thumbnail frame sizing stable when the strip rerenders for another image', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const ui = new ViewerUi(createUiCallbacks());
    const channelNames = ['beauty.R', 'beauty.G', 'beauty.B', 'beauty.A', 'depth.Z'];
    const strip = document.getElementById('channel-thumbnail-strip') as HTMLElement;
    const selected = {
      kind: 'channelRgb' as const,
      r: 'beauty.R',
      g: 'beauty.G',
      b: 'beauty.B',
      alpha: 'beauty.A'
    };

    ui.setRgbGroupOptions(channelNames, selected, buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: 'data:image/png;base64,AAAA'
    })));

    strip.style.paddingTop = '6px';
    strip.style.paddingBottom = '8px';

    let tiles = Array.from(document.querySelectorAll<HTMLButtonElement>('#channel-thumbnail-strip .channel-thumbnail-tile'));
    for (const tile of tiles) {
      tile.style.padding = '4px';
      tile.style.rowGap = '3px';
      tile.style.border = '1px solid transparent';
    }

    mockChannelThumbnailStripGeometry({ stripHeight: 120, tileHeight: 106, labelHeight: 16 });
    triggerResizeObserversForElement(strip);

    const firstTile = tiles[0]!;
    const firstPreview = firstTile.querySelector('.channel-thumbnail-tile-preview') as HTMLElement;
    const initialPreviewWidth = firstPreview.style.getPropertyValue('--channel-thumbnail-preview-width');
    const initialTileWidth = firstTile.style.getPropertyValue('--channel-thumbnail-tile-width');

    ui.setRgbGroupOptions(channelNames, selected, buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: 'data:image/png;base64,BBBB'
    })));

    tiles = Array.from(document.querySelectorAll<HTMLButtonElement>('#channel-thumbnail-strip .channel-thumbnail-tile'));
    for (const tile of tiles) {
      tile.style.padding = '4px';
      tile.style.rowGap = '3px';
      tile.style.border = '1px solid transparent';
    }

    mockChannelThumbnailStripGeometry({ stripHeight: 120, tileHeight: 106, labelHeight: 16 });
    triggerResizeObserversForElement(strip);

    const rerenderedTile = tiles[0]!;
    const rerenderedPreview = rerenderedTile.querySelector('.channel-thumbnail-tile-preview') as HTMLElement;

    expect(rerenderedPreview.style.getPropertyValue('--channel-thumbnail-preview-width')).toBe(initialPreviewWidth);
    expect(rerenderedTile.style.getPropertyValue('--channel-thumbnail-tile-width')).toBe(initialTileWidth);
  });

  it('preserves focus across repeated horizontal keyboard navigation in the bottom strip', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onRgbGroupChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onRgbGroupChange }));
    const channelNames = ['beauty.R', 'beauty.G', 'beauty.B'];
    const channelThumbnailItems = buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: null
    }));
    const getTiles = (): HTMLButtonElement[] => Array.from(
      document.querySelectorAll<HTMLButtonElement>('#channel-thumbnail-strip .channel-thumbnail-tile')
    );

    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelRgb',
      r: 'beauty.R',
      g: 'beauty.G',
      b: 'beauty.B',
      alpha: null
    }, channelThumbnailItems);

    clickChannelStackToggleForValue('group:beauty');
    onRgbGroupChange.mockClear();

    let tiles = getTiles();
    expect(tiles).toHaveLength(3);
    expect(document.querySelectorAll('#channel-thumbnail-strip .channel-thumbnail-placeholder')).toHaveLength(3);

    tiles[0]?.focus();
    tiles[0]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));

    tiles = getTiles();
    expect(getSelectedChannelThumbnailValue()).toBe('channel:beauty.G');
    expect(document.activeElement).toBe(tiles[1]);
    expect(tiles[1]?.getAttribute('aria-selected')).toBe('true');
    expect(onRgbGroupChange).toHaveBeenNthCalledWith(1, {
      kind: 'channelMono',
      channel: 'beauty.G',
      alpha: null
    });

    tiles[1]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));

    tiles = getTiles();
    expect(getSelectedChannelThumbnailValue()).toBe('channel:beauty.B');
    expect(document.activeElement).toBe(tiles[2]);
    expect(tiles[2]?.getAttribute('aria-selected')).toBe('true');
    expect(onRgbGroupChange).toHaveBeenNthCalledWith(2, {
      kind: 'channelMono',
      channel: 'beauty.B',
      alpha: null
    });

    tiles[2]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));

    tiles = getTiles();
    expect(getSelectedChannelThumbnailValue()).toBe('channel:beauty.G');
    expect(document.activeElement).toBe(tiles[1]);
    expect(tiles[1]?.getAttribute('aria-selected')).toBe('true');
    expect(onRgbGroupChange).toHaveBeenNthCalledWith(3, {
      kind: 'channelMono',
      channel: 'beauty.G',
      alpha: null
    });
  });

  it('keeps scalar alpha selections when expanding an unrelated RGB stack', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onRgbGroupChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onRgbGroupChange }));
    const channelNames = ['R', 'G', 'B', 'A', 'mask'];

    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelMono',
      channel: 'mask',
      alpha: 'A'
    }, buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: null
    })));

    expect(getSelectedChannelThumbnailLabels()).toEqual(['mask,A']);

    clickChannelStackToggleForValue('group:');

    expect(getSelectedChannelThumbnailLabels()).toEqual(['mask,A']);
    expect(onRgbGroupChange).not.toHaveBeenCalled();
  });

  it('preserves horizontal scroll when selecting a thumbnail from a scrolled strip', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onRgbGroupChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onRgbGroupChange }));
    const channelNames = ['beauty.R', 'beauty.G', 'beauty.B', 'beauty.A', 'depth.Z'];
    const channelThumbnailItems = buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: 'data:image/png;base64,AAAA'
    }));
    const strip = document.getElementById('channel-thumbnail-strip') as HTMLElement;

    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelRgb',
      r: 'beauty.R',
      g: 'beauty.G',
      b: 'beauty.B',
      alpha: 'beauty.A'
    }, channelThumbnailItems);

    strip.scrollLeft = 96;

    const replaceChildren = strip.replaceChildren.bind(strip) as (...nodes: Array<Node | string>) => void;
    vi.spyOn(strip, 'replaceChildren').mockImplementation((...nodes: Array<Node | string>) => {
      replaceChildren(...nodes);
      strip.scrollLeft = 0;
    });

    const secondTile = document.querySelectorAll<HTMLButtonElement>('#channel-thumbnail-strip .channel-thumbnail-tile')[1];
    secondTile?.click();

    expect(strip.scrollLeft).toBe(96);
    expect(onRgbGroupChange).toHaveBeenLastCalledWith({
      kind: 'channelMono',
      channel: 'depth.Z',
      alpha: null
    });
  });
});

describe('global panel arrow navigation', () => {
  it('uses ArrowUp and ArrowDown on the document to move the open-files selection by default', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onOpenedImageSelected = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onOpenedImageSelected }));
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'image-a.exr' },
      { id: 'session-2', label: 'image-b.exr' },
      { id: 'session-3', label: 'image-c.exr' }
    ], 'session-2');

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));

    expect(onOpenedImageSelected).toHaveBeenNthCalledWith(1, 'session-3');
    expect(onOpenedImageSelected).toHaveBeenNthCalledWith(2, 'session-2');
    expect((document.getElementById('opened-images-select') as HTMLSelectElement).value).toBe('session-2');
  });

  it('uses Alt+ArrowUp and Alt+ArrowDown on the document to reorder Open Files by default', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onReorderOpenedImage = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onReorderOpenedImage }));
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'image-a.exr' },
      { id: 'session-2', label: 'image-b.exr' },
      { id: 'session-3', label: 'image-c.exr' }
    ], 'session-2');

    const downEvent = new KeyboardEvent('keydown', {
      key: 'ArrowDown',
      altKey: true,
      bubbles: true,
      cancelable: true
    });
    document.body.dispatchEvent(downEvent);
    const upEvent = new KeyboardEvent('keydown', {
      key: 'ArrowUp',
      altKey: true,
      bubbles: true,
      cancelable: true
    });
    document.body.dispatchEvent(upEvent);

    expect(onReorderOpenedImage).toHaveBeenNthCalledWith(1, 'session-2', 'session-3', 'after');
    expect(onReorderOpenedImage).toHaveBeenNthCalledWith(2, 'session-2', 'session-1', 'before');
    expect(downEvent.defaultPrevented).toBe(true);
    expect(upEvent.defaultPrevented).toBe(true);
    expect((document.getElementById('opened-images-select') as HTMLSelectElement).value).toBe('session-2');
  });

  it('uses ArrowLeft and ArrowRight on the document to move the bottom channel selection', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onRgbGroupChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onRgbGroupChange }));
    const channelNames = ['beauty.R', 'beauty.G', 'beauty.B', 'depth.Z', 'mask'];
    const channelThumbnailItems = buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: null
    }));

    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelRgb',
      r: 'beauty.R',
      g: 'beauty.G',
      b: 'beauty.B',
      alpha: null
    }, channelThumbnailItems);

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));

    expect(onRgbGroupChange).toHaveBeenNthCalledWith(1, {
      kind: 'channelMono',
      channel: 'depth.Z',
      alpha: null
    });
    expect(onRgbGroupChange).toHaveBeenNthCalledWith(2, {
      kind: 'channelRgb',
      r: 'beauty.R',
      g: 'beauty.G',
      b: 'beauty.B',
      alpha: null
    });
  });

  it('keeps ArrowUp and ArrowDown routed to Open Files after a bottom thumbnail click', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onOpenedImageSelected = vi.fn();
    const onRgbGroupChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onOpenedImageSelected, onRgbGroupChange }));
    const channelNames = ['beauty.R', 'beauty.G', 'beauty.B', 'depth.Z'];

    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'image-a.exr' },
      { id: 'session-2', label: 'image-b.exr' }
    ], 'session-1');
    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelRgb',
      r: 'beauty.R',
      g: 'beauty.G',
      b: 'beauty.B',
      alpha: null
    }, buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: null
    })));

    clickChannelStackToggleForValue('group:beauty');
    document.querySelector<HTMLButtonElement>(
      '#channel-thumbnail-strip .channel-thumbnail-tile[data-channel-value="channel:beauty.G"]'
    )?.click();
    onOpenedImageSelected.mockClear();
    onRgbGroupChange.mockClear();

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));

    expect(onOpenedImageSelected).toHaveBeenLastCalledWith('session-2');
    expect((document.getElementById('opened-images-select') as HTMLSelectElement).value).toBe('session-2');
    expect(onRgbGroupChange).not.toHaveBeenCalled();
  });

  it('ignores global arrow routing while the export dialog is open', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onOpenedImageSelected = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onOpenedImageSelected }));
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'image-a.exr' },
      { id: 'session-2', label: 'image-b.exr' }
    ], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    (document.getElementById('export-image-button') as HTMLButtonElement).click();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));

    expect(onOpenedImageSelected).not.toHaveBeenCalled();
    expect((document.getElementById('opened-images-select') as HTMLSelectElement).value).toBe('session-1');
  });

  it('ignores global Open Files reorder while the export dialog is open', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onReorderOpenedImage = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onReorderOpenedImage }));
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'image-a.exr' },
      { id: 'session-2', label: 'image-b.exr' }
    ], 'session-1');
    ui.setExportTarget({ filename: 'image.png' });

    (document.getElementById('export-image-button') as HTMLButtonElement).click();
    document.body.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'ArrowDown',
      altKey: true,
      bubbles: true,
      cancelable: true
    }));

    expect(onReorderOpenedImage).not.toHaveBeenCalled();
  });

  it('ignores global arrow routing while a top menu is open', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onOpenedImageSelected = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onOpenedImageSelected }));
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'image-a.exr' },
      { id: 'session-2', label: 'image-b.exr' }
    ], 'session-1');

    (document.getElementById('file-menu-button') as HTMLButtonElement).click();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));

    expect(onOpenedImageSelected).not.toHaveBeenCalled();
    expect((document.getElementById('opened-images-select') as HTMLSelectElement).value).toBe('session-1');
  });

  it('ignores global Open Files reorder while a top menu is open', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onReorderOpenedImage = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onReorderOpenedImage }));
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'image-a.exr' },
      { id: 'session-2', label: 'image-b.exr' }
    ], 'session-1');

    (document.getElementById('file-menu-button') as HTMLButtonElement).click();
    document.body.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'ArrowDown',
      altKey: true,
      bubbles: true,
      cancelable: true
    }));

    expect(onReorderOpenedImage).not.toHaveBeenCalled();
  });

  it('ignores global arrow routing from editable controls', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onOpenedImageSelected = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onOpenedImageSelected }));
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'image-a.exr' },
      { id: 'session-2', label: 'image-b.exr' }
    ], 'session-1');

    const input = document.createElement('input');
    document.body.append(input);
    input.focus();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));

    expect(onOpenedImageSelected).not.toHaveBeenCalled();
    expect((document.getElementById('opened-images-select') as HTMLSelectElement).value).toBe('session-1');
  });

  it('ignores global Open Files reorder from editable controls', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onReorderOpenedImage = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onReorderOpenedImage }));
    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'image-a.exr' },
      { id: 'session-2', label: 'image-b.exr' }
    ], 'session-1');

    const input = document.createElement('input');
    document.body.append(input);
    input.focus();
    input.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'ArrowDown',
      altKey: true,
      bubbles: true,
      cancelable: true
    }));

    expect(onReorderOpenedImage).not.toHaveBeenCalled();
  });

  it('routes viewer keyboard zoom shortcuts while viewer input is available', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onViewerKeyboardZoomInputChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerKeyboardZoomInputChange }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setViewerMode('image');

    const plainPlus = dispatchViewerZoomKeyboardEvent(ui, { key: '+' });
    dispatchViewerZoomKeyboardKeyUp(ui, { key: '+' });
    const plainMinus = dispatchViewerZoomKeyboardEvent(ui, { key: '-' });
    dispatchViewerZoomKeyboardKeyUp(ui, { key: '-' });
    const primaryPlus = dispatchViewerZoomKeyboardEvent(ui, { key: '+', ctrlKey: true });
    dispatchViewerZoomKeyboardKeyUp(ui, { key: '+' });
    const primaryEquals = dispatchViewerZoomKeyboardEvent(ui, { key: '=', ctrlKey: true });
    dispatchViewerZoomKeyboardKeyUp(ui, { key: '=' });
    const metaMinus = dispatchViewerZoomKeyboardEvent(ui, { key: '-', metaKey: true });
    dispatchViewerZoomKeyboardKeyUp(ui, { key: '-' });

    expect(onViewerKeyboardZoomInputChange.mock.calls).toEqual([
      [{ zoomIn: true, zoomOut: false }],
      [{ zoomIn: false, zoomOut: false }],
      [{ zoomIn: false, zoomOut: true }],
      [{ zoomIn: false, zoomOut: false }],
      [{ zoomIn: true, zoomOut: false }],
      [{ zoomIn: false, zoomOut: false }],
      [{ zoomIn: true, zoomOut: false }],
      [{ zoomIn: false, zoomOut: false }],
      [{ zoomIn: false, zoomOut: true }],
      [{ zoomIn: false, zoomOut: false }]
    ]);
    expect(plainPlus.defaultPrevented).toBe(true);
    expect(plainMinus.defaultPrevented).toBe(true);
    expect(primaryPlus.defaultPrevented).toBe(true);
    expect(primaryEquals.defaultPrevented).toBe(true);
    expect(metaMinus.defaultPrevented).toBe(true);
  });

  it('releases viewer keyboard zoom by physical key code when shifted keyup reports another key', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onViewerKeyboardZoomInputChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerKeyboardZoomInputChange }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setViewerMode('image');

    const minusDown = dispatchViewerZoomKeyboardEvent(ui, { key: '-', code: 'Minus' });
    const shiftDown = dispatchViewerZoomKeyboardEvent(ui, {
      key: 'Shift',
      code: 'ShiftLeft',
      shiftKey: true
    });
    const shiftedMinusUp = dispatchViewerZoomKeyboardKeyUp(ui, {
      key: '_',
      code: 'Minus',
      shiftKey: true
    });
    const shiftUp = dispatchViewerZoomKeyboardKeyUp(ui, { key: 'Shift', code: 'ShiftLeft' });

    expect(onViewerKeyboardZoomInputChange.mock.calls).toEqual([
      [{ zoomIn: false, zoomOut: true }],
      [{ zoomIn: false, zoomOut: false }]
    ]);
    expect(minusDown.defaultPrevented).toBe(true);
    expect(shiftDown.defaultPrevented).toBe(false);
    expect(shiftedMinusUp.defaultPrevented).toBe(true);
    expect(shiftUp.defaultPrevented).toBe(false);
  });

  it('does not start viewer keyboard zoom from shifted minus output alone', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onViewerKeyboardZoomInputChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerKeyboardZoomInputChange }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setViewerMode('image');

    const shiftedMinusDown = dispatchViewerZoomKeyboardEvent(ui, {
      key: '_',
      code: 'Minus',
      shiftKey: true
    });

    expect(onViewerKeyboardZoomInputChange).not.toHaveBeenCalled();
    expect(shiftedMinusDown.defaultPrevented).toBe(false);
  });

  it('ignores viewer keyboard zoom shortcuts when there is no opened image', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onViewerKeyboardZoomInputChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerKeyboardZoomInputChange }));
    ui.setViewerMode('image');

    dispatchViewerZoomKeyboardEvent(ui, { key: '+' });

    expect(onViewerKeyboardZoomInputChange).not.toHaveBeenCalled();
  });

  it('ignores viewer keyboard zoom shortcuts from editable controls', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onViewerKeyboardZoomInputChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerKeyboardZoomInputChange }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setViewerMode('image');

    const input = document.createElement('input');
    document.body.append(input);
    input.focus();
    dispatchViewerZoomKeyboardEvent(ui, { key: '+' });

    expect(onViewerKeyboardZoomInputChange).not.toHaveBeenCalled();
  });

  it('ignores viewer keyboard zoom shortcuts while dialogs, menus, or overlays are active', async () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const { requestFullscreen } = installFullscreenApiMock();
    const onViewerKeyboardZoomInputChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerKeyboardZoomInputChange }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setViewerMode('image');
    ui.setExportTarget({ filename: 'image.png' });

    (document.getElementById('export-image-button') as HTMLButtonElement).click();
    dispatchViewerZoomKeyboardEvent(ui, { key: '+' });

    (document.getElementById('export-dialog-cancel-button') as HTMLButtonElement).click();
    (document.getElementById('file-menu-button') as HTMLButtonElement).click();
    dispatchViewerZoomKeyboardEvent(ui, { key: '+' });

    (document.getElementById('file-menu-button') as HTMLButtonElement).click();
    (document.getElementById('export-screenshot-button') as HTMLButtonElement).click();
    dispatchViewerZoomKeyboardEvent(ui, { key: '+' });

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    (document.getElementById('window-full-screen-preview-menu-item') as HTMLButtonElement).click();
    await flushMicrotasks();
    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    dispatchViewerZoomKeyboardEvent(ui, { key: '+' });

    expect(onViewerKeyboardZoomInputChange).not.toHaveBeenCalled();
  });

  it('ignores repeated viewer keyboard zoom keydown events and clears active zoom on blur', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onViewerKeyboardZoomInputChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerKeyboardZoomInputChange }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setViewerMode('image');

    dispatchViewerZoomKeyboardEvent(ui, { key: '+' });
    dispatchViewerZoomKeyboardEvent(ui, { key: '+', repeat: true });
    window.dispatchEvent(new Event('blur'));

    expect(onViewerKeyboardZoomInputChange.mock.calls).toEqual([
      [{ zoomIn: true, zoomOut: false }],
      [{ zoomIn: false, zoomOut: false }]
    ]);
  });

  it('starts and releases viewer keyboard navigation input on global w/a/s/d keydown and keyup', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onViewerKeyboardNavigationInputChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerKeyboardNavigationInputChange }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setViewerMode('panorama');

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true }));
    document.body.dispatchEvent(new KeyboardEvent('keyup', { key: 'w', bubbles: true }));
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }));
    document.body.dispatchEvent(new KeyboardEvent('keyup', { key: 'd', bubbles: true }));

    expect(onViewerKeyboardNavigationInputChange.mock.calls).toEqual([
      [{ up: true, left: false, down: false, right: false }],
      [{ up: false, left: false, down: false, right: false }],
      [{ up: false, left: false, down: false, right: true }],
      [{ up: false, left: false, down: false, right: false }]
    ]);
  });

  it('ignores repeated viewer keyboard navigation keydown events after the first pressed-state transition', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onViewerKeyboardNavigationInputChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerKeyboardNavigationInputChange }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setViewerMode('panorama');

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }));
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true, repeat: true }));

    expect(onViewerKeyboardNavigationInputChange.mock.calls).toEqual([
      [{ up: false, left: false, down: false, right: true }]
    ]);
  });

  it('clears active viewer keyboard navigation input on window blur', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onViewerKeyboardNavigationInputChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerKeyboardNavigationInputChange }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setViewerMode('panorama');

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }));
    window.dispatchEvent(new Event('blur'));

    expect(onViewerKeyboardNavigationInputChange.mock.calls).toEqual([
      [{ up: false, left: false, down: false, right: true }],
      [{ up: false, left: false, down: false, right: false }]
    ]);
  });

  it('clears active viewer keyboard navigation input when the document becomes hidden', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onViewerKeyboardNavigationInputChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerKeyboardNavigationInputChange }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setViewerMode('panorama');

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }));
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden'
    });
    document.dispatchEvent(new Event('visibilitychange'));

    expect(onViewerKeyboardNavigationInputChange.mock.calls).toEqual([
      [{ up: false, left: false, down: false, right: true }],
      [{ up: false, left: false, down: false, right: false }]
    ]);
  });

  it('clears active viewer keyboard navigation input when switching viewer modes', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onViewerKeyboardNavigationInputChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerKeyboardNavigationInputChange }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setViewerMode('panorama');

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }));
    ui.setViewerMode('image');

    expect(onViewerKeyboardNavigationInputChange.mock.calls).toEqual([
      [{ up: false, left: false, down: false, right: true }],
      [{ up: false, left: false, down: false, right: false }]
    ]);
  });

  it('clears active viewer keyboard navigation input when the active image list becomes empty', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onViewerKeyboardNavigationInputChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerKeyboardNavigationInputChange }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setViewerMode('panorama');

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }));
    ui.setOpenedImageOptions([], null);

    expect(onViewerKeyboardNavigationInputChange.mock.calls).toEqual([
      [{ up: false, left: false, down: false, right: true }],
      [{ up: false, left: false, down: false, right: false }]
    ]);
  });

  it('clears active viewer keyboard navigation input when the export dialog opens and ignores further input while open', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onViewerKeyboardNavigationInputChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerKeyboardNavigationInputChange }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setViewerMode('panorama');
    ui.setExportTarget({ filename: 'image.png' });

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }));
    (document.getElementById('export-image-button') as HTMLButtonElement).click();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }));

    expect(onViewerKeyboardNavigationInputChange.mock.calls).toEqual([
      [{ up: false, left: false, down: false, right: true }],
      [{ up: false, left: false, down: false, right: false }]
    ]);
  });

  it('clears active viewer keyboard navigation input when a top menu opens and ignores further input while open', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onViewerKeyboardNavigationInputChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerKeyboardNavigationInputChange }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setViewerMode('panorama');

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }));
    (document.getElementById('file-menu-button') as HTMLButtonElement).click();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }));

    expect(onViewerKeyboardNavigationInputChange.mock.calls).toEqual([
      [{ up: false, left: false, down: false, right: true }],
      [{ up: false, left: false, down: false, right: false }]
    ]);
  });

  it('starts viewer keyboard navigation input while image mode is active', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onViewerKeyboardNavigationInputChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerKeyboardNavigationInputChange }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setViewerMode('image');

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }));
    document.body.dispatchEvent(new KeyboardEvent('keyup', { key: 'd', bubbles: true }));

    expect(onViewerKeyboardNavigationInputChange.mock.calls).toEqual([
      [{ up: false, left: false, down: false, right: true }],
      [{ up: false, left: false, down: false, right: false }]
    ]);
  });

  it('ignores global w/a/s/d from editable controls', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onViewerKeyboardNavigationInputChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onViewerKeyboardNavigationInputChange }));
    ui.setOpenedImageOptions([{ id: 'session-1', label: 'image.exr' }], 'session-1');
    ui.setViewerMode('panorama');

    const input = document.createElement('input');
    document.body.append(input);
    input.focus();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }));

    expect(onViewerKeyboardNavigationInputChange).not.toHaveBeenCalled();
  });

  it('does not handle a focused strip tile twice when the local handler already consumed the arrow key', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onRgbGroupChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onRgbGroupChange }));
    const channelNames = ['beauty.R', 'beauty.G', 'beauty.B'];
    const channelThumbnailItems = buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: null
    }));

    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelRgb',
      r: 'beauty.R',
      g: 'beauty.G',
      b: 'beauty.B',
      alpha: null
    }, channelThumbnailItems);

    clickChannelStackToggleForValue('group:beauty');
    onRgbGroupChange.mockClear();

    const tiles = Array.from(document.querySelectorAll<HTMLButtonElement>('#channel-thumbnail-strip .channel-thumbnail-tile'));
    tiles[0]?.focus();
    tiles[0]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));

    expect(onRgbGroupChange).toHaveBeenCalledTimes(1);
    expect(onRgbGroupChange).toHaveBeenCalledWith({
      kind: 'channelMono',
      channel: 'beauty.G',
      alpha: null
    });
  });

  it('keeps global left and right routing active while an open-files row is focused', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onRgbGroupChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onRgbGroupChange }));
    const channelNames = ['beauty.R', 'beauty.G', 'beauty.B', 'depth.Z'];

    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'image-a.exr' },
      { id: 'session-2', label: 'image-b.exr' }
    ], 'session-1');
    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelRgb',
      r: 'beauty.R',
      g: 'beauty.G',
      b: 'beauty.B',
      alpha: null
    }, buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: null
    })));

    const openedFileRows = mockOpenedFilesListGeometry() as HTMLDivElement[];
    openedFileRows[0]?.click();
    onRgbGroupChange.mockClear();

    openedFileRows[0]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));

    expect(onRgbGroupChange).toHaveBeenCalledTimes(1);
    expect(onRgbGroupChange).toHaveBeenCalledWith({
      kind: 'channelMono',
      channel: 'depth.Z',
      alpha: null
    });
  });

  it('keeps global up and down routing active while a bottom-strip tile is focused', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onOpenedImageSelected = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onOpenedImageSelected }));
    const channelNames = ['beauty.R', 'beauty.G', 'beauty.B', 'depth.Z'];

    ui.setOpenedImageOptions([
      { id: 'session-1', label: 'image-a.exr' },
      { id: 'session-2', label: 'image-b.exr' }
    ], 'session-1');
    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelRgb',
      r: 'beauty.R',
      g: 'beauty.G',
      b: 'beauty.B',
      alpha: null
    }, buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: null
    })));

    const tile = document.querySelector<HTMLButtonElement>('#channel-thumbnail-strip .channel-thumbnail-tile');
    tile?.focus();

    tile?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));

    expect(onOpenedImageSelected).toHaveBeenCalledTimes(1);
    expect(onOpenedImageSelected).toHaveBeenCalledWith('session-2');
  });

  it('keeps global horizontal routing active when the bottom panel is collapsed', () => {
    installUiFixture();
    mockDesktopLayoutGeometry();

    const onRgbGroupChange = vi.fn();
    const ui = new ViewerUi(createUiCallbacks({ onRgbGroupChange }));
    const channelNames = ['beauty.R', 'beauty.G', 'beauty.B', 'depth.Z'];

    ui.setRgbGroupOptions(channelNames, {
      kind: 'channelRgb',
      r: 'beauty.R',
      g: 'beauty.G',
      b: 'beauty.B',
      alpha: null
    }, buildChannelViewItems(channelNames).map((item) => ({
      ...item,
      thumbnailDataUrl: null
    })));

    (document.getElementById('bottom-panel-collapse-button') as HTMLButtonElement).click();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));

    expect(onRgbGroupChange).toHaveBeenCalledWith({
      kind: 'channelMono',
      channel: 'depth.Z',
      alpha: null
    });
  });

});

function installUiFixture(): void {
  const html = readFileSync(resolve(process.cwd(), 'app/index.html'), 'utf8');
  const bodyMarkup = html.match(/<body[^>]*>([\s\S]*)<\/body>/i)?.[1] ?? html;
  document.body.innerHTML = bodyMarkup;
  resizeObserverRegistrations.length = 0;
  installCanvasRenderingMocks();
  installPreviewSchedulingMocks();

  class ResizeObserverMock {
    private readonly registration: ResizeObserverRegistration;

    constructor(callback: ResizeObserverCallback) {
      this.registration = {
        callback,
        observedElements: []
      };
      resizeObserverRegistrations.push(this.registration);
    }

    observe(target: Element): void {
      if (!this.registration.observedElements.includes(target)) {
        this.registration.observedElements.push(target);
      }
    }

    unobserve(target: Element): void {
      const index = this.registration.observedElements.indexOf(target);
      if (index >= 0) {
        this.registration.observedElements.splice(index, 1);
      }
    }

    disconnect(): void {
      this.registration.observedElements.length = 0;
    }
  }

  vi.stubGlobal('ResizeObserver', ResizeObserverMock);
}

function installPreviewSchedulingMocks(): void {
  let nextAnimationFrameHandle = 1;
  const animationFrameHandles = new Set<number>();
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    const handle = nextAnimationFrameHandle;
    nextAnimationFrameHandle += 1;
    animationFrameHandles.add(handle);
    queueMicrotask(() => {
      if (!animationFrameHandles.delete(handle)) {
        return;
      }

      callback(performance.now());
    });
    return handle;
  });
  vi.stubGlobal('cancelAnimationFrame', (handle: number) => {
    animationFrameHandles.delete(handle);
  });

  let nextIdleCallbackHandle = 1;
  const idleCallbackHandles = new Set<number>();
  vi.stubGlobal('requestIdleCallback', (
    callback: (deadline: { didTimeout: boolean; timeRemaining(): number }) => void
  ) => {
    const handle = nextIdleCallbackHandle;
    nextIdleCallbackHandle += 1;
    idleCallbackHandles.add(handle);
    queueMicrotask(() => {
      if (!idleCallbackHandles.delete(handle)) {
        return;
      }

      callback({
        didTimeout: false,
        timeRemaining: () => 50
      });
    });
    return handle;
  });
  vi.stubGlobal('cancelIdleCallback', (handle: number) => {
    idleCallbackHandles.delete(handle);
  });
}

function createBatchChannels(channelNames: string[]) {
  return buildChannelViewItems(channelNames).map((item) => ({
    value: item.value,
    label: item.label,
    selectionKey: item.selectionKey,
    selection: item.selection,
    swatches: item.swatches,
    mergedOrder: item.mergedOrder,
    splitOrder: item.splitOrder
  }));
}

function createRgbExportBatchTarget(fileCount: number, channelNames = ['R', 'G', 'B', 'Z']) {
  const channels = createBatchChannels(channelNames);
  const displaySelection = channels[0]?.selection ?? {
    kind: 'channelRgb' as const,
    r: 'R',
    g: 'G',
    b: 'B',
    alpha: null
  };

  return {
    archiveFilename: 'openexr-export.zip',
    activeSessionId: 'session-1',
    files: Array.from({ length: fileCount }, (_, index) => {
      const fileNumber = index + 1;
      return {
        sessionId: `session-${fileNumber}`,
        filename: `image-${fileNumber}.exr`,
        label: `image-${fileNumber}.exr`,
        sourcePath: `shots/image-${fileNumber}.exr`,
        thumbnailDataUrl: null,
        activeLayer: 0,
        displaySelection,
        channels: cloneBatchChannels(channels)
      };
    })
  };
}

function cloneBatchChannels(channels: ReturnType<typeof createBatchChannels>) {
  return channels.map((channel) => ({
    ...channel,
    swatches: [...channel.swatches]
  }));
}

function applyBatchTarget(ui: ViewerUi, target: ReturnType<typeof createRgbExportBatchTarget>): void {
  ui.setOpenedImageOptions(
    target.files.map((file) => ({ id: file.sessionId, label: file.label })),
    target.activeSessionId
  );
  ui.setExportBatchTarget(target);
}

function openScreenshotBatchDialog(
  ui: ViewerUi,
  rect: { x: number; y: number; width: number; height: number } = { x: 20, y: 10, width: 120, height: 60 }
): void {
  ui.setExportTarget({ filename: 'image.png' });
  mockDomRect(document.getElementById('viewer-container') as HTMLElement, {
    top: 0,
    bottom: 100,
    height: 100,
    width: 200
  });
  (document.getElementById('export-screenshot-button') as HTMLButtonElement).click();
  ui.setScreenshotSelectionRect(rect);
  (document.getElementById('screenshot-selection-export-batch-button') as HTMLButtonElement).click();
}

function installDeferredIdleCallbacks(): Array<() => void> {
  const idleCallbacks: Array<() => void> = [];
  const idleCallbackHandles = new Map<number, () => void>();
  let nextIdleCallbackHandle = 1;
  vi.stubGlobal('requestIdleCallback', (
    callback: (deadline: { didTimeout: boolean; timeRemaining(): number }) => void
  ) => {
    const handle = nextIdleCallbackHandle;
    nextIdleCallbackHandle += 1;
    const run = () => {
      callback({
        didTimeout: false,
        timeRemaining: () => 50
      });
    };
    idleCallbackHandles.set(handle, run);
    idleCallbacks.push(() => {
      const callbackToRun = idleCallbackHandles.get(handle);
      if (!callbackToRun) {
        return;
      }

      idleCallbackHandles.delete(handle);
      callbackToRun();
    });
    return handle;
  });
  vi.stubGlobal('cancelIdleCallback', (handle: number) => {
    idleCallbackHandles.delete(handle);
  });

  return idleCallbacks;
}

function getExportBatchColumnLabels(): string[] {
  return Array.from(document.querySelectorAll<HTMLElement>('.export-batch-channel-label'))
    .map((element) => element.textContent ?? '');
}

function getCheckedExportBatchCellColumnKeys(): string[] {
  return Array.from(document.querySelectorAll<HTMLInputElement>(
    'input[data-batch-toggle="cell"]:checked'
  )).map((input) => input.dataset.columnKey ?? '');
}

function getCheckedExportBatchCellIds(): string[] {
  return Array.from(document.querySelectorAll<HTMLInputElement>(
    'input[data-batch-toggle="cell"]:checked'
  )).map((input) => {
    const regionId = input.dataset.regionId;
    const regionToken = regionId ? `${regionId}:` : '';
    return `${input.dataset.sessionId ?? ''}:${regionToken}${input.dataset.columnKey ?? ''}`;
  });
}

function clickExportBatchCell(sessionId: string, columnKey: string, regionId: string | null = null): void {
  const regionSelector = regionId ? `[data-region-id="${regionId}"]` : ':not([data-region-id])';
  const input = document.querySelector<HTMLInputElement>(
    `input[data-batch-toggle="cell"][data-session-id="${sessionId}"][data-column-key="${columnKey}"]${regionSelector}`
  );
  expect(input).not.toBeNull();
  input!.click();
}

function clickExportBatchFileRow(sessionId: string): void {
  const input = document.querySelector<HTMLInputElement>(
    `input[data-batch-toggle="row"][data-session-id="${sessionId}"]`
  );
  expect(input).not.toBeNull();
  input!.click();
}

function getCheckedExportBatchCellRegionColumnKeys(): string[] {
  return Array.from(document.querySelectorAll<HTMLInputElement>(
    'input[data-batch-toggle="cell"]:checked'
  )).map((input) => {
    const regionLabel = input.dataset.regionId?.replace(/^screenshot-region-/, 'R') ?? '';
    return `${regionLabel}:${input.dataset.columnKey ?? ''}`;
  });
}

function getCheckedExportBatchRegionCellLabels(): string[] {
  return Array.from(document.querySelectorAll<HTMLInputElement>(
    'input[data-batch-toggle="cell"]:checked'
  )).map((input) => {
    const regionLabel = input.closest('tr')?.querySelector('.export-batch-region-label')?.textContent ?? '';
    const regionToken = regionLabel ? `${regionLabel}:` : '';
    return `${input.dataset.sessionId ?? ''}:${regionToken}${input.dataset.columnKey ?? ''}`;
  });
}

function installCanvasRenderingMocks(): void {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((contextId: string) => {
    if (contextId !== '2d') {
      return null;
    }

    return {
      putImageData: () => {}
    } as never;
  });

  vi.stubGlobal('ImageData', function(this: object, data: Uint8ClampedArray, width: number, height: number) {
    return { data, width, height };
  } as unknown as typeof ImageData);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,preview');
}

function mockDesktopLayoutGeometry(
  args: {
    mainWidth?: number;
    mainHeight?: number;
    imageWidth?: number;
    rightWidth?: number;
    bottomHeight?: number;
  } = {}
): void {
  mockDomRect(document.getElementById('main-layout') as HTMLElement, {
    top: 0,
    bottom: args.mainHeight ?? 800,
    height: args.mainHeight ?? 800,
    width: args.mainWidth ?? 1200
  });
  mockDomRect(document.getElementById('image-panel-content') as HTMLElement, {
    top: 0,
    bottom: args.mainHeight ?? 800,
    height: args.mainHeight ?? 800,
    width: args.imageWidth ?? 220
  });
  mockDomRect(document.getElementById('inspector-panel') as HTMLElement, {
    top: 0,
    bottom: args.mainHeight ?? 800,
    height: args.mainHeight ?? 800,
    width: args.rightWidth ?? 280
  });
  mockDomRect(document.getElementById('bottom-panel-content') as HTMLElement, {
    top: 0,
    bottom: args.bottomHeight ?? 120,
    height: args.bottomHeight ?? 120,
    width: args.mainWidth ?? 1200
  });
}

function mockPanelLayoutMode(initialMode: 'desktop' | 'mobile'): { setMode: (mode: 'desktop' | 'mobile') => void } {
  const imagePanelResizer = document.getElementById('image-panel-resizer');
  const originalGetComputedStyle = window.getComputedStyle.bind(window);
  let mode = initialMode;

  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudoElt) => {
    const style = originalGetComputedStyle(element, pseudoElt);
    if (element !== imagePanelResizer) {
      return style;
    }

    return new Proxy(style, {
      get(target, property, receiver) {
        if (property === 'display') {
          return mode === 'mobile' ? 'none' : 'block';
        }

        return Reflect.get(target, property, receiver);
      }
    });
  });

  return {
    setMode(nextMode: 'desktop' | 'mobile') {
      mode = nextMode;
    }
  };
}

function mockOpenedFilesListGeometry(rowHeight = 20): Element[] {
  const openedFilesList = document.getElementById('opened-files-list') as HTMLDivElement;
  const rows = Array.from(openedFilesList.querySelectorAll('.opened-file-row'));
  const bottom = rows.length * rowHeight;

  mockDomRect(openedFilesList, { top: 0, bottom, height: bottom });
  rows.forEach((row, index) => {
    const top = index * rowHeight;
    mockDomRect(row as HTMLElement, { top, bottom: top + rowHeight, height: rowHeight });
  });

  return rows;
}

function mockChannelThumbnailStripGeometry(
  args: {
    stripHeight: number;
    stripWidth?: number;
    tileHeight: number;
    tileWidth?: number;
    labelHeight: number;
  }
): HTMLButtonElement[] {
  const strip = document.getElementById('channel-thumbnail-strip') as HTMLElement;
  const tiles = Array.from(document.querySelectorAll<HTMLButtonElement>('#channel-thumbnail-strip .channel-thumbnail-tile'));
  const tileWidth = args.tileWidth ?? 120;

  mockDomRect(strip, {
    top: 0,
    bottom: args.stripHeight,
    height: args.stripHeight,
    width: args.stripWidth ?? 360
  });

  tiles.forEach((tile, index) => {
    const left = index * (tileWidth + 8);
    mockDomRect(tile, {
      top: 0,
      bottom: args.tileHeight,
      height: args.tileHeight,
      left,
      width: tileWidth
    });

    const label = tile.querySelector('.channel-thumbnail-tile-label') as HTMLElement;
    mockDomRect(label, {
      top: args.tileHeight - args.labelHeight,
      bottom: args.tileHeight,
      height: args.labelHeight,
      left,
      width: tileWidth
    });
  });

  return tiles;
}

function createPointerTestEvent(
  type: string,
  init: {
    pointerId?: number;
    clientX?: number;
    clientY?: number;
    button?: number;
    isPrimary?: boolean;
  } = {}
): PointerEvent {
  const eventInit = {
    bubbles: true,
    cancelable: true,
    button: init.button ?? 0,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0
  };
  if (typeof PointerEvent === 'function') {
    return new PointerEvent(type, {
      ...eventInit,
      pointerId: init.pointerId ?? 1,
      isPrimary: init.isPrimary ?? true
    });
  }

  const event = new MouseEvent(type, eventInit) as PointerEvent;
  Object.defineProperties(event, {
    pointerId: {
      value: init.pointerId ?? 1
    },
    isPrimary: {
      value: init.isPrimary ?? true
    }
  });
  return event;
}

function triggerResizeObserversForElement(element: Element): void {
  resizeObserverRegistrations
    .filter((registration) => registration.observedElements.includes(element))
    .forEach((registration) => {
      registration.callback([], {} as ResizeObserver);
    });
}

function readSvgViewBox(svg: SVGSVGElement): { x: number; y: number; width: number; height: number } {
  const parts = (svg.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isFinite(part))) {
    throw new Error(`Invalid SVG viewBox: ${svg.getAttribute('viewBox') ?? ''}`);
  }

  return {
    x: parts[0]!,
    y: parts[1]!,
    width: parts[2]!,
    height: parts[3]!
  };
}

function mockDomRect(
  element: HTMLElement,
  rect: { top: number; bottom: number; height: number; left?: number; right?: number; width?: number }
): void {
  const left = rect.left ?? 0;
  const width = rect.width ?? 240;
  const right = rect.right ?? left + width;
  Object.defineProperty(element, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      x: left,
      y: rect.top,
      top: rect.top,
      left,
      right,
      bottom: rect.bottom,
      width,
      height: rect.height,
      toJSON: () => ({})
    })
  });
}

function expectTopMenuOpen(buttonId: string, menuId: string): void {
  const button = document.getElementById(buttonId) as HTMLButtonElement;
  const menu = document.getElementById(menuId) as HTMLElement;
  expect(button.getAttribute('aria-expanded')).toBe('true');
  expect(menu.classList.contains('hidden')).toBe(false);
}

function expectTopMenuClosed(buttonId: string, menuId: string): void {
  const button = document.getElementById(buttonId) as HTMLButtonElement;
  const menu = document.getElementById(menuId) as HTMLElement;
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(menu.classList.contains('hidden')).toBe(true);
}

function installFullscreenApiMock(options: { requestBehavior?: 'resolve' | 'reject' | 'missing' } = {}) {
  const behavior = options.requestBehavior ?? 'resolve';
  const appShell = document.getElementById('app') as HTMLElement;
  const viewerContainer = document.getElementById('viewer-container') as HTMLElement;
  let fullscreenElement: Element | null = null;

  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    get: () => fullscreenElement
  });

  const requestFullscreen = vi.fn(async function(this: HTMLElement) {
    if (behavior === 'reject') {
      throw new Error('Fullscreen request failed.');
    }

    // eslint-disable-next-line @typescript-eslint/no-this-alias
    fullscreenElement = this;
    document.dispatchEvent(new Event('fullscreenchange'));
  });

  const exitFullscreen = vi.fn(async () => {
    fullscreenElement = null;
    document.dispatchEvent(new Event('fullscreenchange'));
  });

  Object.defineProperty(document, 'exitFullscreen', {
    configurable: true,
    value: exitFullscreen
  });

  Object.defineProperty(appShell, 'requestFullscreen', {
    configurable: true,
    value: behavior === 'missing' ? undefined : requestFullscreen
  });

  Object.defineProperty(viewerContainer, 'requestFullscreen', {
    configurable: true,
    value: behavior === 'missing' ? undefined : requestFullscreen
  });

  return {
    requestFullscreen,
    exitFullscreen,
    getFullscreenElement: () => fullscreenElement,
    setFullscreenElement: (element: Element | null) => {
      fullscreenElement = element;
      document.dispatchEvent(new Event('fullscreenchange'));
    }
  };
}

function createUiCallbacks(overrides: Record<string, unknown> = {}) {
  return {
    ...createUiCallbacksBase(),
    ...overrides
  } as ReturnType<typeof createUiCallbacksBase>;
}

function createUiCallbacksBase() {
  return {
    onOpenFileClick: () => {},
    onOpenFolderClick: () => {},
    onExportImage: async (_request: unknown) => ({ status: 'saved' as const }),
    onCopyImageToClipboard: async () => {},
    onExportScreenshotRegions: async (_request: unknown) => ({ status: 'saved' as const }),
    onResolveExportImagePreview: async (_request: unknown, _signal: AbortSignal) => createPreviewPixels(),
    onExportImageBatch: async (_request: {
      archiveFilename: string;
      entries: Array<{
        sessionId: string;
        activeLayer: number;
        displaySelection: unknown;
        channelLabel: string;
        outputFilename: string;
      }>;
      format: 'png-zip';
    }, _signal: AbortSignal) => ({ status: 'saved' as const }),
    onResolveExportImageBatchPreview: async (_request: {
      sessionId: string;
      activeLayer: number;
      displaySelection: unknown;
      channelLabel: string;
    }, _signal: AbortSignal) => createPreviewPixels(),
    onExportColormap: async (_request: {
      colormapId: string;
      width: number;
      height: number;
      orientation: 'horizontal' | 'vertical';
      filename: string;
      format: 'png';
    }) => ({ status: 'saved' as const }),
    onResolveExportColormapPreview: async (_request: {
      colormapId: string;
      width: number;
      height: number;
      orientation: 'horizontal' | 'vertical';
    }, _signal: AbortSignal) => createPreviewPixels(),
    onFileSelected: () => {},
    onFolderSelected: () => {},
    onFilesDropped: () => {},
    onGalleryImageSelected: () => {},
    onReloadAllOpenedImages: () => {},
    onReloadSelectedOpenedImage: () => {},
    onRetryPendingOpenedImageLoad: () => {},
    onCloseSelectedOpenedImage: () => {},
    onCloseAllOpenedImages: () => {},
    onOpenedImageSelected: () => {},
    onOpenedImageAssignedToViewerPane: () => {},
    onOpenedImageDisplayNameChange: () => {},
    onReorderOpenedImage: () => {},
    onDisplayCacheBudgetPreferenceChange: () => {},
    onExposureChange: () => {},
    onExposureCommit: () => {},
    onDisplayGammaChange: () => {},
    onDisplayGammaCommit: () => {},
    onViewerKeyboardNavigationInputChange: () => {},
    onViewerKeyboardZoomInputChange: () => {},
    onViewerViewStateChange: () => {},
    onDepthSettingsChange: () => {},
    onAutoFitImageOnSelectChange: () => {},
    onAutoFitImage: () => {},
    onAutoExposureChange: () => {},
    onAutoExposurePercentileChange: () => {},
    onExposureRangeChange: () => {},
    onImageLoadWorkersChange: () => {},
    onRulersVisibleChange: () => {},
    onViewerBackgroundChange: () => {},
    onViewerPaneSplit: () => {},
    onViewerPaneAction: () => {},
    onViewerPaneActivated: () => {},
    getScreenshotSelectionContext: () => ({
      viewerMode: 'image' as ViewerMode,
      view: {
        zoom: 1,
        panX: 100,
        panY: 50,
        panoramaYawDeg: 0,
        panoramaPitchDeg: 0,
        panoramaHfovDeg: 100
      },
      imageSize: { width: 200, height: 100 }
    }),
    getScreenshotFitRect: (): ViewportRect | null => null,
    onViewerModeChange: () => {},
    onPanoramaDisplayModeChange: () => {},
    onLayerChange: () => {},
    onRgbGroupChange: () => {},
    onColormapChange: () => {},
    onColormapExposureChange: () => {},
    onColormapGammaChange: () => {},
    onColormapRangeChange: () => {},
    onColormapRangeReset: () => {},
    onColormapZeroCenterToggle: () => {},
    onColormapReverseToggle: () => {},
    onStokesDegreeModulationToggle: () => {},
    onStokesAolpDegreeModulationGammaChange: () => {},
    onStokesAolpDegreeModulationModeChange: () => {},
    onStokesDefaultSettingChange: () => {},
    onStokesParameterVisibilityChange: () => {},
    onMaskInvalidStokesVectorsChange: () => {},
    onChannelRecognitionSettingsChange: () => {},
    onChannelRecognitionNameRulesChange: () => {},
    onSpectralRgbGroupingChange: () => {},
    onInvalidValueWarningChange: () => {},
    onClearRoi: () => {},
    onResetSettings: () => {},
    onResetView: () => {},
    onViewerStateReset: () => {}
  };
}

function dispatchViewerZoomKeyboardEvent(
  ui: ViewerUi,
  init: KeyboardEventInit & { key: string }
): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    ...init
  });
  (ui as unknown as {
    globalKeyboardController: {
      handleGlobalViewerKeyboardZoomKeyDown: (event: KeyboardEvent) => boolean;
    };
  }).globalKeyboardController.handleGlobalViewerKeyboardZoomKeyDown(event);
  return event;
}

function dispatchViewerPaneKeyboardEvent(
  ui: ViewerUi,
  init: KeyboardEventInit & { key: string }
): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    ...init
  });
  (ui as unknown as {
    globalKeyboardController: {
      handleViewerPaneShortcutKeyDown: (event: KeyboardEvent) => boolean;
    };
  }).globalKeyboardController.handleViewerPaneShortcutKeyDown(event);
  return event;
}

function dispatchViewerZoomKeyboardKeyUp(
  ui: ViewerUi,
  init: KeyboardEventInit & { key: string }
): KeyboardEvent {
  const event = new KeyboardEvent('keyup', {
    bubbles: true,
    cancelable: true,
    ...init
  });
  (ui as unknown as {
    globalKeyboardController: {
      handleGlobalViewerKeyboardZoomKeyUp: (event: KeyboardEvent) => boolean;
    };
  }).globalKeyboardController.handleGlobalViewerKeyboardZoomKeyUp(event);
  return event;
}

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((innerResolve) => {
    resolve = innerResolve;
  });
  return { promise, resolve };
}

function createPreviewPixels(width = 4, height = 1) {
  return {
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4)
  };
}

function readStyleRule(selector: string, occurrence = 0): string {
  const css = readStyleSheet();
  const pattern = `${selector} {`;
  let ruleStart = -1;
  for (let index = 0; index <= occurrence; index += 1) {
    ruleStart = css.indexOf(pattern, ruleStart + 1);
    if (ruleStart < 0) {
      break;
    }
  }
  if (ruleStart < 0) {
    throw new Error(`Style rule not found: ${selector}`);
  }

  const bodyStart = css.indexOf('{', ruleStart);
  const bodyEnd = css.indexOf('}', bodyStart);
  return css.slice(bodyStart + 1, bodyEnd);
}

function readStyleSheet(): string {
  return readFileSync(resolve(process.cwd(), 'src/style.css'), 'utf8').replace(/\r\n/g, '\n');
}

function readIndexMarkup(): string {
  return readFileSync(resolve(process.cwd(), 'app/index.html'), 'utf8');
}

function createStatsChannel(
  label: string,
  min: number | null,
  mean: number | null,
  max: number | null,
  validPixelCount: number,
  nanPixelCount = 0,
  negativeInfinityPixelCount = 0,
  positiveInfinityPixelCount = 0
) {
  return {
    label,
    min,
    mean,
    max,
    validPixelCount,
    nanPixelCount,
    negativeInfinityPixelCount,
    positiveInfinityPixelCount
  };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

async function flushPreviewWorkMicrotasks(): Promise<void> {
  for (let index = 0; index < 10; index += 1) {
    await flushMicrotasks();
  }
}

async function flushBatchPreviewQueue(options: { includeScreenshotSizeDebounce?: boolean } = {}): Promise<void> {
  if (options.includeScreenshotSizeDebounce) {
    await vi.advanceTimersByTimeAsync(250);
  }

  for (let index = 0; index < 24; index += 1) {
    await flushMicrotasks();
  }
}

function createFileDropEvent(type: 'drop' | 'dragover', files: File[] = [new File(['pixels'], 'sample.exr')]): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', {
    value: {
      types: ['Files'],
      files: createFileList(files)
    }
  });
  return event;
}

function getChannelStackToggleForValue(value: string): HTMLButtonElement {
  const tile = document.querySelector<HTMLButtonElement>(
    `#channel-thumbnail-strip .channel-thumbnail-tile[data-channel-value="${value}"]`
  );
  const toggle = tile?.parentElement?.querySelector<HTMLButtonElement>('.channel-thumbnail-stack-toggle');
  if (!toggle) {
    throw new Error(`No channel stack toggle found for ${value}`);
  }

  return toggle;
}

function getChannelThumbnailLabels(): string[] {
  return Array.from(document.querySelectorAll<HTMLElement>(
    '#channel-thumbnail-strip .channel-thumbnail-tile-label'
  )).map((label) => label.textContent ?? '');
}

function getSelectedChannelThumbnailValue(): string | null {
  return document.querySelector<HTMLButtonElement>(
    '#channel-thumbnail-strip .channel-thumbnail-tile[aria-selected="true"]'
  )?.dataset.channelValue ?? null;
}

function getSelectedChannelThumbnailLabels(): string[] {
  return Array.from(document.querySelectorAll<HTMLButtonElement>(
    '#channel-thumbnail-strip .channel-thumbnail-tile[aria-selected="true"]'
  )).map((tile) => tile.querySelector('.channel-thumbnail-tile-label')?.textContent ?? '');
}

function clickChannelStackToggleForValue(value: string): HTMLButtonElement {
  const toggle = getChannelStackToggleForValue(value);
  toggle.click();
  return toggle;
}

function createChannelThumbnailDragEvent(
  type: 'dragstart' | 'dragover' | 'dragleave' | 'drop' | 'dragend',
  dataTransfer: DataTransfer,
  relatedTarget: EventTarget | null = null
): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', {
    value: dataTransfer
  });
  Object.defineProperty(event, 'relatedTarget', {
    value: relatedTarget
  });
  return event;
}

function createOpenedFileDragEvent(
  type: 'dragstart' | 'dragenter' | 'dragover' | 'dragleave' | 'drop' | 'dragend',
  dataTransfer: DataTransfer,
  options: { clientX?: number; clientY?: number; relatedTarget?: EventTarget | null } = {}
): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', {
    value: dataTransfer
  });
  Object.defineProperty(event, 'clientX', {
    value: options.clientX ?? 0
  });
  Object.defineProperty(event, 'clientY', {
    value: options.clientY ?? 0
  });
  Object.defineProperty(event, 'relatedTarget', {
    value: options.relatedTarget ?? null
  });
  return event;
}

function createMockDataTransfer(): DataTransfer {
  const dragData = new Map<string, string>();
  const types: string[] = [];
  const transfer = {
    dropEffect: 'none',
    effectAllowed: 'uninitialized',
    files: createFileList([]),
    items: [] as unknown as DataTransferItemList,
    get types() {
      return types;
    },
    clearData: (type?: string) => {
      if (type) {
        dragData.delete(type);
        const index = types.indexOf(type);
        if (index >= 0) {
          types.splice(index, 1);
        }
        return;
      }

      dragData.clear();
      types.length = 0;
    },
    getData: (type: string) => dragData.get(type) ?? '',
    setData: (type: string, value: string) => {
      dragData.set(type, value);
      if (!types.includes(type)) {
        types.push(type);
      }
    },
    setDragImage: vi.fn()
  };

  return transfer as DataTransfer;
}

function createHandleDropEvent(type: 'drop' | 'dragover', items: DataTransferItem[]): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', {
    value: {
      types: ['Files'],
      items,
      files: createFileList([])
    }
  });
  return event;
}

function createFileList(files: File[]): FileList {
  const indexedFiles = Object.fromEntries(files.map((file, index) => [String(index), file]));
  return Object.assign(indexedFiles, {
    item: (index: number) => files[index] ?? null,
    length: files.length
  }) as unknown as FileList;
}

interface LegacyMockFileEntry {
  isFile: true;
  isDirectory: false;
  name: string;
  file: (success: (nextFile: File) => void) => void;
}

interface LegacyMockDirectoryEntry {
  isFile: false;
  isDirectory: true;
  name: string;
  createReader: () => {
    readEntries: (success: (nextEntries: LegacyMockEntry[]) => void) => void;
  };
}

type LegacyMockEntry = LegacyMockFileEntry | LegacyMockDirectoryEntry;

function createLegacyFileEntry(file: File): LegacyMockFileEntry {
  return {
    isFile: true,
    isDirectory: false,
    name: file.name,
    file: (success) => {
      success(file);
    }
  };
}

function createLegacyDirectoryEntry(
  name: string,
  entries: LegacyMockEntry[]
): LegacyMockDirectoryEntry {
  return {
    isFile: false,
    isDirectory: true,
    name,
    createReader: () => {
      let emitted = false;
      return {
        readEntries: (success) => {
          if (emitted) {
            success([]);
            return;
          }

          emitted = true;
          success(entries);
        }
      };
    }
  };
}

function createDirectoryEntryDropItem(
  entry: LegacyMockDirectoryEntry
): DataTransferItem {
  return {
    kind: 'file',
    webkitGetAsEntry: () => entry
  } as unknown as DataTransferItem;
}
