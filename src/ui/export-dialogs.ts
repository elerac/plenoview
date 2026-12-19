import type { Disposable } from '../lifecycle';
import type { ExportSaveResult } from '../platform';
import type { Elements } from './elements';
import type { UiCallbacks } from './viewer-ui';
import { ExportColormapDialogController } from './export-colormap-dialog';
import { ExportImageBatchDialogController } from './export-image-batch-dialog';
import { ExportImageDialogController } from './export-image-dialog';

interface ScreenshotCallbacks {
  hide(): void;
  setScale(scale: number): void;
  setSize(size: { width: number; height: number }): void;
}

function normalizeExportSaveResult(result: ExportSaveResult | void): ExportSaveResult {
  return result ?? { status: 'saved' };
}

export class ExportDialogs implements Disposable {
  readonly image: ExportImageDialogController;
  readonly batch: ExportImageBatchDialogController;
  readonly colormap: ExportColormapDialogController;

  constructor(elements: Elements, callbacks: UiCallbacks, screenshot: ScreenshotCallbacks) {
    this.image = new ExportImageDialogController(elements, {
      onExportImage: async (request, onProgress) => {
        const result = normalizeExportSaveResult(await callbacks.onExportImage(request, onProgress));
        if (result.status === 'saved' && request.mode === 'screenshot') {
          screenshot.hide();
        }
        return result;
      },
      onExportScreenshotRegions: async (request, onProgress) => {
        screenshot.setScale(request.outputScale);
        const result = normalizeExportSaveResult(await callbacks.onExportScreenshotRegions(request, onProgress));
        if (result.status === 'saved') {
          screenshot.hide();
        }
        return result;
      },
      onCancel: (target) => {
        if (target?.kind === 'screenshot' || target?.kind === 'screenshot-regions') {
          screenshot.hide();
        }
      },
      onScreenshotOutputSizeChange: screenshot.setSize,
      onScreenshotOutputScaleChange: screenshot.setScale,
      onResolveExportImagePreview: callbacks.onResolveExportImagePreview
    });
    this.batch = new ExportImageBatchDialogController(elements, {
      onExportImageBatch: async (request, signal, onProgress) => {
        const result = normalizeExportSaveResult(await callbacks.onExportImageBatch(request, signal, onProgress));
        if (result.status === 'saved' && request.entries.some((entry) => entry.mode === 'screenshot')) {
          screenshot.hide();
        }
        return result;
      },
      onResolveExportImageBatchPreview: callbacks.onResolveExportImageBatchPreview,
      onCancel: (mode) => {
        if (mode === 'screenshot') {
          screenshot.hide();
        }
      },
      onScreenshotOutputSizeChange: screenshot.setSize,
      onScreenshotOutputScaleChange: screenshot.setScale
    });
    this.colormap = new ExportColormapDialogController(elements, {
      onExportColormap: async (request) => {
        return normalizeExportSaveResult(await callbacks.onExportColormap(request));
      },
      onResolveExportColormapPreview: callbacks.onResolveExportColormapPreview
    });
  }

  dispose(): void {
    this.colormap.dispose();
    this.batch.dispose();
    this.image.dispose();
  }
}
