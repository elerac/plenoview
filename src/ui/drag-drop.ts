import { DisposableBag, type Disposable } from '../lifecycle';
import {
  createFolderLoadAdmission,
  isExrFilename,
  type FolderLoadAdmission
} from '../folder-load-limits';
import type { DragDropElements } from './elements';

type FileSystemHandleLike = FileSystemFileHandleLike | FileSystemDirectoryHandleLike;

interface FileSystemFileHandleLike {
  kind: 'file';
  name: string;
  getFile: () => Promise<File>;
}

interface FileSystemDirectoryHandleLike {
  kind: 'directory';
  name: string;
  values: () => AsyncIterable<FileSystemHandleLike>;
}

interface LegacyFileSystemEntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
}

interface LegacyFileSystemFileEntryLike extends LegacyFileSystemEntryLike {
  isFile: true;
  file: (success: (file: File) => void, error?: (error: DOMException) => void) => void;
}

interface LegacyFileSystemDirectoryReaderLike {
  readEntries: (
    success: (entries: LegacyFileSystemEntryLike[]) => void,
    error?: (error: DOMException) => void
  ) => void;
}

interface LegacyFileSystemDirectoryEntryLike extends LegacyFileSystemEntryLike {
  isDirectory: true;
  createReader: () => LegacyFileSystemDirectoryReaderLike;
}

type DirectoryAwareDataTransferItem = DataTransferItem & {
  getAsEntry?: () => LegacyFileSystemEntryLike | null;
  getAsFileSystemHandle?: () => Promise<FileSystemHandleLike | null>;
};

interface ResolvedDroppedFiles {
  files: File[];
  containsDirectory: boolean;
  overrideLimits?: boolean;
}

type DroppedEntry = FileSystemHandleLike | LegacyFileSystemEntryLike;

interface DragDropControllerCallbacks {
  onFolderSelected: (files: File[], options?: { overrideLimits?: boolean }) => void;
  onFilesDropped: (files: File[]) => void;
  confirmLargeFolderLoad?: (admission: FolderLoadAdmission) => Promise<boolean>;
}

export class DragDropController implements Disposable {
  private readonly disposables = new DisposableBag();
  private disposed = false;

  constructor(
    private readonly elements: DragDropElements,
    private readonly callbacks: DragDropControllerCallbacks
  ) {
    this.disposables.addEventListener(window, 'dragover', (event) => {
      if (!hasDroppedFiles(event)) {
        return;
      }
      event.preventDefault();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = 'copy';
      }
    });

    this.disposables.addEventListener(window, 'drop', (event) => {
      void this.handleDropEvent(event);
    });

    this.disposables.addEventListener(this.elements.viewerContainer, 'dragover', (event) => {
      if (!hasDroppedFiles(event)) {
        return;
      }
      event.preventDefault();
      this.showOverlay(true);
    });

    this.disposables.addEventListener(this.elements.viewerContainer, 'dragleave', (event) => {
      if (!hasDroppedFiles(event)) {
        return;
      }
      event.preventDefault();

      const nextTarget = event.relatedTarget;
      if (nextTarget instanceof Node && this.elements.viewerContainer.contains(nextTarget)) {
        return;
      }
      this.showOverlay(false);
    });

    this.disposables.addEventListener(this.elements.viewerContainer, 'drop', (event) => {
      void this.handleDropEvent(event, true);
    });
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.disposed = true;
    this.disposables.dispose();
  }

  showOverlay(show: boolean): void {
    this.elements.dropOverlay.classList.toggle('hidden', !show);
  }

  private async handleDropEvent(event: DragEvent, stopPropagation = false): Promise<void> {
    if (!hasDroppedFiles(event)) {
      return;
    }

    event.preventDefault();
    if (stopPropagation) {
      event.stopPropagation();
    }
    this.showOverlay(false);

    const { files, containsDirectory, overrideLimits } = await resolveDroppedFiles(
      event.dataTransfer,
      this.callbacks.confirmLargeFolderLoad
    );
    if (this.disposed || files.length === 0) {
      return;
    }

    if (containsDirectory) {
      if (overrideLimits) {
        this.callbacks.onFolderSelected(files, { overrideLimits: true });
      } else {
        this.callbacks.onFolderSelected(files);
      }
      return;
    }

    this.callbacks.onFilesDropped(files);
  }
}

function hasDroppedFiles(event: DragEvent): boolean {
  const types = event.dataTransfer?.types;
  if (!types) {
    return false;
  }
  return Array.from(types).includes('Files');
}

async function resolveDroppedFiles(
  dataTransfer: DataTransfer | null | undefined,
  confirmLargeFolderLoad?: (admission: FolderLoadAdmission) => Promise<boolean>
): Promise<ResolvedDroppedFiles> {
  // The browser only exposes drop data for the duration of this event turn.
  const fallbackFiles = Array.from(dataTransfer?.files ?? []);
  const items: DirectoryAwareDataTransferItem[] = Array.from(dataTransfer?.items ?? [])
    .filter(item => item.kind === 'file');
  const handles = items.length > 0 && items.every(item => typeof item.getAsFileSystemHandle === 'function')
    ? Promise.all(items.map(async item => item.getAsFileSystemHandle!()))
    : null;
  const entries = items.map(getDroppedEntry);

  // Keep the decision across a fallback if a subsequent handle read fails.
  let overrideLimits = false;
  const collect = async (roots: DroppedEntry[]): Promise<ResolvedDroppedFiles> => {
    const containsDirectory = roots.some(isDirectory);
    const files: File[] = [];
    const stats = { exrFileCount: 0, totalBytes: 0, partial: true };
    for (const root of roots) {
      for await (const file of walkDroppedFiles(root)) {
        files.push(file);
        if (!containsDirectory || !confirmLargeFolderLoad || overrideLimits || !isExrFilename(file.name)) {
          continue;
        }

        stats.exrFileCount += 1;
        stats.totalBytes += file.size;
        const admission = createFolderLoadAdmission(stats);
        if (admission.exceeded) {
          try {
            overrideLimits = await confirmLargeFolderLoad(admission);
          } catch {
            // A failed confirmation must not trigger another drop API or bypass limits.
            return { files: [], containsDirectory };
          }
          if (!overrideLimits) {
            return { files: [], containsDirectory };
          }
        }
      }
    }
    return { files, containsDirectory, overrideLimits };
  };

  if (handles) {
    try {
      const roots = (await handles).filter(handle => handle !== null);
      if (roots.length) {
        return await collect(roots);
      }
    } catch {
      // Fall through to entry/plain-file resolution.
    }
  }

  try {
    const roots = entries.filter(entry => entry !== null);
    if (roots.length) {
      return await collect(roots);
    }
  } catch {
    // Fall through to the captured plain files.
  }

  return { files: fallbackFiles, containsDirectory: false };
}

function getDroppedEntry(item: DirectoryAwareDataTransferItem): LegacyFileSystemEntryLike | null {
  try {
    return item.getAsEntry?.() ?? item.webkitGetAsEntry?.() ?? null;
  } catch {
    return null;
  }
}

function isDirectory(
  entry: DroppedEntry
): entry is FileSystemDirectoryHandleLike | LegacyFileSystemDirectoryEntryLike {
  return 'kind' in entry ? entry.kind === 'directory' : entry.isDirectory;
}

async function* walkDroppedFiles(entry: DroppedEntry, prefix = ''): AsyncGenerator<File> {
  if (isDirectory(entry)) {
    const children = 'kind' in entry ? entry.values() : readLegacyDirectory(entry);
    const childPrefix = `${prefix}${entry.name}/`;
    for await (const child of children) {
      yield* walkDroppedFiles(child, childPrefix);
    }
  } else if ('kind' in entry) {
    const file = await entry.getFile();
    yield prefix ? withRelativePath(file, prefix + file.name) : file;
  } else if (isLegacyFileEntry(entry)) {
    const file = await new Promise<File>((resolve, reject) => entry.file(resolve, reject));
    yield prefix ? withRelativePath(file, prefix + entry.name) : file;
  }
}

function isLegacyFileEntry(entry: LegacyFileSystemEntryLike): entry is LegacyFileSystemFileEntryLike {
  return entry.isFile;
}

async function* readLegacyDirectory(
  directory: LegacyFileSystemDirectoryEntryLike
): AsyncGenerator<LegacyFileSystemEntryLike> {
  const reader = directory.createReader();
  while (true) {
    const batch = await new Promise<LegacyFileSystemEntryLike[]>((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });
    if (!batch.length) {
      return;
    }
    yield* batch;
  }
}

function withRelativePath(file: File, relativePath: string): File {
  const normalizedPath = relativePath.trim();
  if (!normalizedPath) {
    return file;
  }

  try {
    Object.defineProperty(file, 'webkitRelativePath', {
      configurable: true,
      value: normalizedPath
    });
    return file;
  } catch {
    const clonedFile = new File([file], file.name, {
      type: file.type,
      lastModified: file.lastModified
    });
    Object.defineProperty(clonedFile, 'webkitRelativePath', {
      configurable: true,
      value: normalizedPath
    });
    return clonedFile;
  }
}
