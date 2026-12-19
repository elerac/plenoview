// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { resolveElements } from '../src/ui/elements';
import {
  buildExportBatchEntries,
  buildVisibleExportBatchCellKeys,
  ExportImageBatchDialogController
} from '../src/ui/export-image-batch-dialog';
import type { ExportImageBatchTarget } from '../src/types';
import { createChannelMonoSelection } from './helpers/state-fixtures';

function createTarget(files: string[][]): ExportImageBatchTarget {
  return {
    activeSessionId: 'file-0',
    archiveFilename: 'results.zip',
    files: files.map((labels, index) => ({
      sessionId: `file-${index}`,
      filename: `${index}.exr`,
      label: `${index}.exr`,
      sourcePath: `${index}.exr`,
      thumbnailDataUrl: null,
      activeLayer: 0,
      displaySelection: null,
      channels: labels.map((label, order) => ({
        label,
        value: label,
        selectionKey: label,
        selection: createChannelMonoSelection(label),
        swatches: [],
        mergedOrder: order,
        splitOrder: order
      }))
    }))
  };
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

it('keeps focused cells and previews mounted while updating sparse rows and column states', () => {
  const html = readFileSync(resolve(process.cwd(), 'app/index.html'), 'utf8');
  document.body.innerHTML = html.match(/<body[^>]*>([\s\S]*)<\/body>/i)![1];
  const elements = resolveElements();
  elements.exportImageBatchButton.disabled = false;
  const controller = new ExportImageBatchDialogController(elements, {
    onExportImageBatch: vi.fn(),
    onResolveExportImageBatchPreview: vi.fn()
  });
  try {
    controller.setTarget(createTarget([['Y', 'Z'], ['Z'], []]));
    controller.openDialog();
    const matrix = elements.exportBatchMatrix;
    const row = matrix.querySelector<HTMLInputElement>('[data-batch-toggle="row"]')!;
    const emptyRow = matrix.querySelector<HTMLInputElement>('[data-batch-toggle="row"][data-session-id="file-2"]')!;
    const column = matrix.querySelector<HTMLInputElement>('[data-batch-toggle="column"][data-column-key="Z"]')!;
    const cell = matrix.querySelector<HTMLInputElement>('[data-batch-toggle="cell"][data-column-key="Z"]')!;
    const preview = matrix.querySelector('[data-preview-key]');
    expect(row.indeterminate).toBe(true);
    expect(emptyRow.disabled).toBe(true);
    cell.focus();
    cell.click();
    expect(document.activeElement).toBe(cell);
    expect(row.checked).toBe(true);
    expect(row.indeterminate).toBe(false);
    expect(column.indeterminate).toBe(true);
    column.click();
    expect(column.checked).toBe(true);
    expect(column.indeterminate).toBe(false);
    expect(elements.exportBatchDialogStatus.textContent).toBe('3 images selected.');
    expect(elements.exportBatchSelectAllButton.disabled).toBe(true);
    elements.exportBatchDeselectAllButton.click();
    expect(row.checked).toBe(false);
    expect(column.checked).toBe(false);
    expect(matrix.querySelector('[data-preview-key]')).toBe(preview);

    controller.setTarget(createTarget([['Y']]));
    expect(cell.isConnected).toBe(false);
    elements.exportBatchSelectAllButton.click();
    expect(elements.exportBatchDialogStatus.textContent).toBe('1 image selected.');
    controller.close();
    expect(matrix.childElementCount).toBe(0);
  } finally {
    controller.dispose();
  }
});

it('uses the first visible channel for a repeated label and preserves matrix order on export', () => {
  const target = createTarget([['Z', 'Y', 'Z'], ['Y']]);
  target.files[0].channels[2].selection = createChannelMonoSelection('other');
  const visible = buildVisibleExportBatchCellKeys(target);
  const entries = buildExportBatchEntries(target, visible);
  expect(visible.size).toBe(3);
  expect(entries.map(({ sessionId, displaySelection }) => [sessionId, displaySelection])).toEqual([
    ['file-0', createChannelMonoSelection('Y')],
    ['file-0', createChannelMonoSelection('Z')],
    ['file-1', createChannelMonoSelection('Y')]
  ]);
});
