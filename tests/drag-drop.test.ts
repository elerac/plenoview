// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_FOLDER_LOAD_LIMITS } from '../src/folder-load-limits';
import { DragDropController } from '../src/ui/drag-drop';
import { bufferStartupFileDrops } from '../src/ui/file-drop-input';

let controller: DragDropController;

afterEach(() => controller?.dispose());

function drop(items: object[], confirmLargeFolderLoad?: () => Promise<boolean>, files: File[] = []) {
  const viewerContainer = document.createElement('div');
  const onFolderSelected = vi.fn();
  const onFilesDropped = vi.fn();
  controller = new DragDropController(
    { viewerContainer, dropOverlay: document.createElement('div') },
    { onFolderSelected, onFilesDropped, confirmLargeFolderLoad }
  );
  const event = new Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: { types: ['Files'], items, files } });
  viewerContainer.dispatchEvent(event);
  return { onFolderSelected, onFilesDropped };
}

function nextTurn() {
  return new Promise(resolve => setTimeout(resolve, 0));
}

function legacyFile(file: File) {
  return { isFile: true, isDirectory: false, name: file.name, file: vi.fn((done) => done(file)) };
}

function legacyDirectory(name: string, ...batches: object[][]) {
  const readEntries = vi.fn((done) => done(batches.shift() ?? []));
  return { isFile: false, isDirectory: true, name, createReader: vi.fn(() => ({ readEntries })), readEntries };
}

function fileHandle(file: File) {
  return { kind: 'file', name: file.name, getFile: vi.fn(async () => file) };
}

function directoryHandle(name: string, children: object[]) {
  return { kind: 'directory', name, values: vi.fn(async function* () { yield* children; }) };
}

function largeFile() {
  const file = new File([], 'large.exr');
  Object.defineProperty(file, 'size', { value: DEFAULT_FOLDER_LOAD_LIMITS.maxTotalBytes });
  return file;
}

describe('folder drag and drop', () => {
  it('captures early drops during the event and transfers them once to the mounted viewer', async () => {
    const cleanup = bufferStartupFileDrops();
    const file = new File(['pixel'], 'initial.exr');
    const handle = vi.fn(async () => directoryHandle('early', [fileHandle(file)]));
    const event = new Event('drop', { cancelable: true });
    const transfer = { types: ['Files'], files: [], items: [{ kind: 'file', getAsFileSystemHandle: handle }] };
    Object.defineProperty(event, 'dataTransfer', { value: transfer });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(handle).toHaveBeenCalledOnce();
    transfer.items.length = 0;
    const { onFolderSelected, onFilesDropped } = drop([]);
    cleanup();
    await nextTurn();
    expect(onFolderSelected).toHaveBeenCalledOnce();
    expect(onFolderSelected).toHaveBeenCalledWith([file]);
    expect(file.webkitRelativePath).toBe('early/initial.exr');
    expect(onFilesDropped).not.toHaveBeenCalled();
  });

  it('discards queued files when startup fails', async () => {
    const cleanup = bufferStartupFileDrops();
    const event = new Event('drop', { cancelable: true });
    const file = new File(['pixel'], 'initial.exr');
    Object.defineProperty(event, 'dataTransfer', { value: { types: ['Files'], files: [file] } });
    window.dispatchEvent(event);
    cleanup();
    const { onFilesDropped } = drop([]);
    await nextTurn();
    expect(onFilesDropped).not.toHaveBeenCalled();
  });

  it('pauses handles at the first count violation and resumes the same traversal once', async () => {
    const handles = Array.from({ length: 252 }, (_, i) => fileHandle(new File(['x'], `${i}.EXR`)));
    const tail = directoryHandle('aovs', handles.slice(250));
    const root = directoryHandle('shots', [
      fileHandle(new File(['notes'], 'notes.txt')), ...handles.slice(0, 250), tail
    ]);
    let accept!: (confirmed: boolean) => void;
    const confirm = vi.fn(() => new Promise<boolean>(resolve => { accept = resolve; }));
    const { onFolderSelected } = drop([{ kind: 'file', getAsFileSystemHandle: async () => root }], confirm);
    await nextTurn();

    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
      stats: { exrFileCount: 251, totalBytes: 251, partial: true }
    }));
    expect(onFolderSelected).not.toHaveBeenCalled();
    expect(handles[251].getFile).not.toHaveBeenCalled();
    accept(true);
    await nextTurn();

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(root.values).toHaveBeenCalledTimes(1);
    expect(handles.every(handle => handle.getFile.mock.calls.length === 1)).toBe(true);
    const [files, options] = onFolderSelected.mock.calls[0];
    expect(files).toHaveLength(253);
    expect(files[0].webkitRelativePath).toBe('shots/notes.txt');
    expect(files[252].webkitRelativePath).toBe('shots/aovs/251.EXR');
    expect(options).toEqual({ overrideLimits: true });
  });

  it('stops before reading more legacy batches when the byte limit is declined', async () => {
    const next = legacyFile(new File(['x'], 'next.exr'));
    const root = legacyDirectory('shots',
      [legacyFile(largeFile()), legacyFile(new File(['x'], 'notes.txt'))],
      [legacyFile(new File(['x'], 'extra.exr')), next],
      [legacyFile(new File(['x'], 'last.exr'))]
    );
    const confirm = vi.fn(async () => false);
    const { onFilesDropped, onFolderSelected } = drop(
      [{ kind: 'file', webkitGetAsEntry: () => root }], confirm, [largeFile()]
    );
    await nextTurn();

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
      stats: { exrFileCount: 2, totalBytes: DEFAULT_FOLDER_LOAD_LIMITS.maxTotalBytes + 1, partial: true }
    }));
    expect(root.readEntries).toHaveBeenCalledTimes(2);
    expect(next.file).not.toHaveBeenCalled();
    expect(onFolderSelected).not.toHaveBeenCalled();
    expect(onFilesDropped).not.toHaveBeenCalled();
  });

  it('captures legacy entries before handles fail and continues across batches after approval', async () => {
    const first = legacyFile(largeFile());
    const last = legacyFile(new File([], 'last.exr'));
    const root = legacyDirectory('shots', [first], [legacyFile(new File(['x'], 'extra.exr'))], [last]);
    const getAsEntry = vi.fn(() => root);
    const confirm = vi.fn(async () => true);
    const { onFolderSelected } = drop([{
      kind: 'file', getAsEntry, getAsFileSystemHandle: async () => { throw new Error('Unavailable'); }
    }], confirm);
    expect(getAsEntry).toHaveBeenCalledTimes(1);
    await nextTurn();

    expect(first.file).toHaveBeenCalledTimes(1);
    expect(last.file).toHaveBeenCalledTimes(1);
    expect(root.createReader).toHaveBeenCalledTimes(1);
    expect(onFolderSelected.mock.calls[0][0].map((file: File) => file.webkitRelativePath))
      .toEqual(['shots/large.exr', 'shots/extra.exr', 'shots/last.exr']);
    expect(onFolderSelected.mock.calls[0][1]).toEqual({ overrideLimits: true });
  });

  it('keeps multiple standalone files outside folder limits', async () => {
    const files = [largeFile(), new File(['x'], 'extra.exr')];
    const confirm = vi.fn(async () => false);
    const { onFilesDropped, onFolderSelected } = drop(files.map(file => ({
      kind: 'file', getAsFileSystemHandle: async () => fileHandle(file)
    })), confirm);
    await nextTurn();

    expect(confirm).not.toHaveBeenCalled();
    expect(onFilesDropped).toHaveBeenCalledWith(files);
    expect(onFolderSelected).not.toHaveBeenCalled();
  });

  it('keeps approval if a later handle fails and the same drop needs the legacy reader', async () => {
    const files = [largeFile(), new File(['x'], 'extra.exr'), new File(['y'], 'last.exr')];
    const handles = files.map(fileHandle);
    handles[2].getFile.mockRejectedValueOnce(new Error('Cannot read handle'));
    const root = directoryHandle('shots', handles);
    const fallback = legacyDirectory('shots', files.map(legacyFile));
    const confirm = vi.fn(async () => true);
    const { onFolderSelected } = drop([{
      kind: 'file',
      getAsFileSystemHandle: async () => root,
      webkitGetAsEntry: () => fallback
    }], confirm);
    await nextTurn();

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(onFolderSelected).toHaveBeenCalledTimes(1);
    expect(onFolderSelected).toHaveBeenCalledWith(files, { overrideLimits: true });
  });
});
