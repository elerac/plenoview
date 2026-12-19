type FileSystemHandleLike = FileSystemFileHandleLike | FileSystemDirectoryHandleLike;

interface FileSystemFileHandleLike {
  kind: 'file';
  name: string;
  getFile: () => Promise<File>;
}

export interface FileSystemDirectoryHandleLike {
  kind: 'directory';
  name: string;
  values: () => AsyncIterable<FileSystemHandleLike>;
}

export interface LegacyFileSystemEntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
}

export interface LegacyFileSystemFileEntryLike extends LegacyFileSystemEntryLike {
  isFile: true;
  file: (success: (file: File) => void, error?: (error: DOMException) => void) => void;
}

interface LegacyFileSystemDirectoryReaderLike {
  readEntries: (
    success: (entries: LegacyFileSystemEntryLike[]) => void,
    error?: (error: DOMException) => void
  ) => void;
}

export interface LegacyFileSystemDirectoryEntryLike extends LegacyFileSystemEntryLike {
  isDirectory: true;
  createReader: () => LegacyFileSystemDirectoryReaderLike;
}

type DirectoryAwareDataTransferItem = DataTransferItem & {
  getAsEntry?: () => LegacyFileSystemEntryLike | null;
  getAsFileSystemHandle?: () => Promise<FileSystemHandleLike | null>;
};

export type DroppedEntry = FileSystemHandleLike | LegacyFileSystemEntryLike;

export function hasDroppedFiles(event: DragEvent): boolean {
  const types = event.dataTransfer?.types;
  if (!types) {
    return false;
  }
  return Array.from(types).includes('Files');
}

export function captureFileDrop(dataTransfer: DataTransfer | null) {
  // The browser only exposes drop data for the duration of this event turn.
  const fallbackFiles = Array.from(dataTransfer?.files ?? []);
  const items: DirectoryAwareDataTransferItem[] = Array.from(dataTransfer?.items ?? [])
    .filter(item => item.kind === 'file');
  const handles = items.length > 0 && items.every(item => typeof item.getAsFileSystemHandle === 'function')
    ? Promise.all(items.map(async item => item.getAsFileSystemHandle!()))
        .then(roots => roots.filter(root => root !== null), () => [])
    : null;
  const entries = items.map(getDroppedEntry);

  return { fallbackFiles, handles, entries };
}

export type CapturedFileDrop = ReturnType<typeof captureFileDrop>;

function getDroppedEntry(item: DirectoryAwareDataTransferItem): LegacyFileSystemEntryLike | null {
  try {
    return item.getAsEntry?.() ?? item.webkitGetAsEntry?.() ?? null;
  } catch {
    return null;
  }
}

type ReceiveDrop = (input: CapturedFileDrop) => void;

function listen(receive: ReceiveDrop): () => void {
  const onDragOver = (event: DragEvent) => {
    if (!event.dataTransfer || !hasDroppedFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };
  const onDrop = (event: DragEvent) => {
    if (!hasDroppedFiles(event)) return;
    event.preventDefault();
    receive(captureFileDrop(event.dataTransfer));
  };
  window.addEventListener('dragover', onDragOver);
  window.addEventListener('drop', onDrop);
  return () => {
    window.removeEventListener('dragover', onDragOver);
    window.removeEventListener('drop', onDrop);
  };
}

// The shell is visible before the full UI chunk arrives. Capture the browser's
// short-lived handles now and let the normal folder checks run when it mounts.
let startup: { drops: CapturedFileDrop[]; stop: () => void } | null = null;

export function bufferStartupFileDrops(): () => void {
  startup?.stop();
  const drops: CapturedFileDrop[] = [];
  const stop = listen(input => drops.push(input));
  startup = { drops, stop };
  return () => {
    if (startup?.drops === drops) {
      stop();
      drops.length = 0;
      startup = null;
    }
  };
}

export function listenForFileDrops(receive: ReceiveDrop): () => void {
  if (startup) {
    const { drops, stop } = startup;
    startup = null;
    stop();
    for (const drop of drops) receive(drop);
    drops.length = 0;
  }
  return listen(receive);
}
