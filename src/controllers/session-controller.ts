import { createAbortError, isAbortError, throwIfAborted, type Disposable } from '../lifecycle';
import { downloadImageBytes, type DownloadByteProgress } from '../download-image';
import {
  errorResource,
  isPendingMatch,
  pendingResource,
  successResource,
  type AsyncResource
} from '../async-resource';
import { ViewerAppCore } from '../app/viewer-app-core';
import { buildLoadedSession, buildReloadedSession } from '../app/session-resource';
import { selectActiveSession } from '../app/viewer-app-selectors';
import { LoadQueueService, type LoadQueueOptions, type LoadQueuePriority } from '../services/load-queue';
import type { DecodeAdmissionState, DecodeBytesOptions } from '../exr-decode-context';
import type { DecodeMemoryReservationReason } from '../memory/memory-manager';
import { buildSessionDisplayName, collectSessionDisplayNames, normalizeSessionDisplayName } from '../session-state';
import {
  DEFAULT_FOLDER_LOAD_LIMITS,
  createFolderLoadAdmission,
  formatByteCount,
  getFolderExrFiles,
  getFolderLoadStats
} from '../folder-load-limits';
import type {
  DecodedExrImage,
  OpenedImageDropPlacement,
  OpenedImageSession,
  PendingOpenedImageReservation,
  SessionSource,
  ViewerMode,
  ViewportInfo,
  ViewportInsets
} from '../types';
import type { ViewerPanePath } from '../viewer-pane-layout';
import { presentDesktopError, type DesktopFileEntry, type PathFileProvider } from '../platform';

interface GalleryImage {
  id: string;
  label: string;
  filename: string;
  url?: string;
  viewerMode?: ViewerMode;
}

const DESKTOP_CBOX_RGB_URL = 'https://raw.githubusercontent.com/elerac/plenoview/main/public/cbox_rgb.exr';
const DESKTOP_MIDDLEBURY_CHESS1_RGB_P_URL =
  'https://raw.githubusercontent.com/elerac/plenoview/main/public/middlebury_chess1_rgb_p.exr';
const POLANALYSER_STOKES_BASE_URL =
  'https://huggingface.co/datasets/elerac/polanalyser/resolve/main/data/stokes/imx250mzr/stokes/';
const KAIST_HYPERSPECTRAL_BASE_URL =
  'https://huggingface.co/datasets/danaroth/kaist-hyperspectral/resolve/main/exr/';
const POLY_HAVEN_HDRI_BASE_URL = 'https://dl.polyhaven.org/file/ph-assets/HDRIs/exr/1k/';
const POLY_HAVEN_GALLERY_FILES: readonly [string, string][] = [
  ['polyhaven-artist-workshop-1k', 'artist_workshop_1k.exr'],
  ['brown-photostudio-02-1k', 'brown_photostudio_02_1k.exr'],
  ['polyhaven-symmetrical-garden-02-1k', 'symmetrical_garden_02_1k.exr']
];
const POLANALYSER_STOKES_FILENAMES = [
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
] as const;
const KAIST_HYPERSPECTRAL_FILENAMES = [
  'scene01_reflectance.exr',
  'scene02_reflectance.exr',
  'scene03_reflectance.exr',
  'scene04_reflectance.exr',
  'scene05_reflectance.exr',
  'scene06_reflectance.exr',
  'scene07_reflectance.exr',
  'scene08_reflectance.exr',
  'scene09_reflectance.exr',
  'scene10_reflectance.exr',
  'scene11_reflectance.exr',
  'scene12_reflectance.exr',
  'scene13_reflectance.exr',
  'scene14_reflectance.exr',
  'scene15_reflectance.exr',
  'scene16_reflectance.exr',
  'scene17_reflectance.exr',
  'scene18_reflectance.exr',
  'scene19_reflectance.exr',
  'scene20_reflectance.exr',
  'scene21_reflectance.exr',
  'scene22_reflectance.exr',
  'scene23_reflectance.exr',
  'scene24_reflectance.exr',
  'scene25_reflectance.exr',
  'scene26_reflectance.exr',
  'scene27_reflectance.exr',
  'scene28_reflectance.exr',
  'scene29_reflectance.exr',
  'scene30_reflectance.exr'
] as const;
const useRemotePackagedGallerySamples = import.meta.env.MODE === 'desktop' || import.meta.env.MODE === 'vscode';

const CBOX_RGB_GALLERY_IMAGE = useRemotePackagedGallerySamples
  ? {
      id: 'cbox-rgb',
      label: 'cbox_rgb.exr',
      filename: 'cbox_rgb.exr',
      url: DESKTOP_CBOX_RGB_URL
    }
  : {
      id: 'cbox-rgb',
      label: 'cbox_rgb.exr',
      filename: 'cbox_rgb.exr'
    };

const MIDDLEBURY_CHESS1_RGB_P_GALLERY_IMAGE: GalleryImage = useRemotePackagedGallerySamples
  ? {
      id: 'middlebury-chess1-rgb-p',
      label: 'middlebury_chess1_rgb_p.exr',
      filename: 'middlebury_chess1_rgb_p.exr',
      url: DESKTOP_MIDDLEBURY_CHESS1_RGB_P_URL,
      viewerMode: '3d'
    }
  : {
      id: 'middlebury-chess1-rgb-p',
      label: 'middlebury_chess1_rgb_p.exr',
      filename: 'middlebury_chess1_rgb_p.exr',
      viewerMode: '3d'
    };

const POLY_HAVEN_GALLERY_IMAGES: GalleryImage[] = POLY_HAVEN_GALLERY_FILES.map(([id, filename]) => ({
  id,
  label: filename,
  filename,
  url: `${POLY_HAVEN_HDRI_BASE_URL}${filename}`
}));

const POLANALYSER_GALLERY_IMAGES: GalleryImage[] = POLANALYSER_STOKES_FILENAMES.map((filename) => ({
  id: `polanalyser-${filename.replace(/\.exr$/, '').replaceAll('_', '-')}`,
  label: filename,
  filename,
  url: `${POLANALYSER_STOKES_BASE_URL}${filename}`
}));

const KAIST_GALLERY_IMAGES: GalleryImage[] = KAIST_HYPERSPECTRAL_FILENAMES.map((filename) => ({
  id: `kaist-${filename.replace(/\.exr$/, '').replaceAll('_', '-')}`,
  label: filename,
  filename,
  url: `${KAIST_HYPERSPECTRAL_BASE_URL}${filename}`
}));

const GALLERY_IMAGES: GalleryImage[] = [
  CBOX_RGB_GALLERY_IMAGE,
  {
    id: 'beachball-multipart-0001',
    label: 'multipart.0001.exr',
    filename: 'multipart.0001.exr',
    url: 'https://raw.githubusercontent.com/AcademySoftwareFoundation/openexr-images/main/Beachball/multipart.0001.exr'
  },
  MIDDLEBURY_CHESS1_RGB_P_GALLERY_IMAGE
].concat(POLY_HAVEN_GALLERY_IMAGES, KAIST_GALLERY_IMAGES, POLANALYSER_GALLERY_IMAGES);

const LOAD_CATEGORY_OPEN_FILES = 'open-files';
const LOAD_CATEGORY_FOLDER = 'folder';
const LOAD_CATEGORY_GALLERY = 'gallery';
const LOAD_CATEGORY_RELOAD_SESSION = 'reload-session';
const LOAD_CATEGORY_RELOAD_ALL = 'reload-all';

interface PendingLoadResource {
  key: string;
  requestId: number;
}

type LocalLoad = { file: File } | { entry: DesktopFileEntry };

type LoadResult =
  | { status: 'loaded'; decoded: DecodedExrImage }
  | { status: 'aborted' }
  | { status: 'failed'; error: unknown };

interface OrderedLoadGroup {
  initialActiveSessionId: string | null;
  priority: LoadQueuePriority;
  pendingIds: Set<string>;
  ready: Map<number, {
    reservation: PendingOpenedImageReservation;
    input: LocalLoad;
    result: LoadResult;
  }>;
  nextCommitIndex: number;
  activatedLoadedFile: boolean;
}

export interface FolderLoadOptions {
  overrideLimits?: boolean;
}

export interface FileLoadOptions {
  displayName?: string;
}

export interface SessionControllerDependencies {
  core: ViewerAppCore;
  loadQueue: LoadQueueService;
  decodeBytes: (bytes: Uint8Array, options?: DecodeBytesOptions) => Promise<DecodedExrImage>;
  pathFileProvider?: PathFileProvider | null;
  onPathSessionLoaded?: (entry: DesktopFileEntry) => void;
  onPathSessionLoadFailed?: (entry: DesktopFileEntry, error: unknown) => void;
  retryDecodeAdmission?: () => void;
  getViewport: () => ViewportInfo;
  getFitInsets: () => ViewportInsets | undefined;
}

export class SessionController implements Disposable {
  private readonly core: ViewerAppCore;
  private readonly loadQueue: LoadQueueService;
  private readonly decodeBytes: SessionControllerDependencies['decodeBytes'];
  private readonly pathFileProvider: PathFileProvider | null;
  private readonly onPathSessionLoaded: NonNullable<SessionControllerDependencies['onPathSessionLoaded']>;
  private readonly onPathSessionLoadFailed: NonNullable<SessionControllerDependencies['onPathSessionLoadFailed']>;
  private readonly retryDecodeAdmission: NonNullable<SessionControllerDependencies['retryDecodeAdmission']>;
  private readonly getViewport: SessionControllerDependencies['getViewport'];
  private readonly getFitInsets: SessionControllerDependencies['getFitInsets'];

  private readonly abortController = new AbortController();
  private readonly loadResourcesByKey = new Map<string, AsyncResource<void>>();
  private readonly downloads = new Map<symbol, DownloadByteProgress & { filename: string }>();
  private readonly pendingGroups = new Set<OrderedLoadGroup>();
  private nextLoadRequestId = 1;
  private nextLoadGroupId = 1;
  private disposed = false;

  constructor(dependencies: SessionControllerDependencies) {
    this.core = dependencies.core;
    this.loadQueue = dependencies.loadQueue;
    this.decodeBytes = dependencies.decodeBytes;
    this.pathFileProvider = dependencies.pathFileProvider ?? null;
    this.onPathSessionLoaded = dependencies.onPathSessionLoaded ?? (() => {});
    this.onPathSessionLoadFailed = dependencies.onPathSessionLoadFailed ?? (() => {});
    this.retryDecodeAdmission = dependencies.retryDecodeAdmission ?? (() => {});
    this.getViewport = dependencies.getViewport;
    this.getFitInsets = dependencies.getFitInsets;
  }

  enqueueFiles(files: File[], options: FileLoadOptions = {}): Promise<void> {
    if (this.disposed || files.length === 0) {
      return Promise.resolve();
    }

    this.cancelBackgroundReloads();
    return this.enqueueOrderedLoads(files.map((file) => ({ file })), {
      priority: 'foreground',
      category: LOAD_CATEGORY_OPEN_FILES,
      displayName: options.displayName
    });
  }

  enqueuePaths(paths: string[], options: FileLoadOptions = {}): Promise<void> {
    if (this.disposed || paths.length === 0) {
      return Promise.resolve();
    }
    if (!this.pathFileProvider) {
      this.core.dispatch({
        type: 'errorSet',
        message: 'Desktop path loading is unavailable.'
      });
      return Promise.resolve();
    }

    this.cancelBackgroundReloads();
    return this.resolvePathEntries(
      (signal) => this.pathFileProvider!.resolveExrPaths(paths, signal),
      true,
      (error) => {
        for (const path of paths) {
          this.onPathSessionLoadFailed({
            grantId: '',
            path,
            filename: inferFilenameFromUrl(path),
            displayPath: path,
            fileSizeBytes: 0
          }, error);
        }
      }
    ).then((entries) => {
      if (this.disposed) {
        return;
      }
      if (entries.length === 0) {
        this.core.dispatch({
          type: 'errorSet',
          message: 'No OpenEXR files found.'
        });
        return;
      }

      return this.enqueuePathEntries(entries, {
        priority: 'foreground',
        category: LOAD_CATEGORY_OPEN_FILES,
        displayName: entries.length === 1 ? options.displayName : undefined
      });
    });
  }

  enqueuePathEntries(
    entries: DesktopFileEntry[],
    options: FileLoadOptions & Partial<Pick<LoadQueueOptions, 'priority' | 'category' | 'groupId'>> = {}
  ): Promise<void> {
    if (this.disposed || entries.length === 0) {
      return Promise.resolve();
    }
    this.cancelBackgroundReloads();
    return this.loadPathEntries(entries, {
      priority: options.priority ?? 'foreground',
      category: options.category ?? LOAD_CATEGORY_OPEN_FILES,
      groupId: options.groupId,
      displayName: entries.length === 1 ? options.displayName : undefined
    });
  }

  enqueueFolderFiles(files: File[], options: FolderLoadOptions = {}): Promise<void> {
    if (this.disposed || files.length === 0) {
      return Promise.resolve();
    }

    const exrFiles = getFolderExrFiles(files);
    if (exrFiles.length === 0) {
      this.core.dispatch({
        type: 'errorSet',
        message: 'No OpenEXR files found in the selected folder.'
      });
      return Promise.resolve();
    }

    const admission = createFolderLoadAdmission(getFolderLoadStats(exrFiles), DEFAULT_FOLDER_LOAD_LIMITS);
    if (admission.exceeded && !options.overrideLimits) {
      this.core.dispatch({
        type: 'errorSet',
        message: formatFolderLimitMessage(admission.reasons)
      });
      return Promise.resolve();
    }

    return this.enqueueOrderedLoads(exrFiles.map((file) => ({ file })), {
      priority: 'background',
      category: LOAD_CATEGORY_FOLDER,
      groupId: this.takeLoadGroupId('folder')
    });
  }

  enqueueFolderPath(path: string, options: FolderLoadOptions = {}): Promise<void> {
    if (this.disposed) {
      return Promise.resolve();
    }
    if (!this.pathFileProvider) {
      this.core.dispatch({
        type: 'errorSet',
        message: 'Desktop folder loading is unavailable.'
      });
      return Promise.resolve();
    }

    const groupId = this.takeLoadGroupId('folder');
    return this.resolvePathEntries(
      (signal) => this.pathFileProvider!.listExrFolder(path, signal),
      true
    ).then((entries) => {
      if (this.disposed) {
        return;
      }
      if (entries.length === 0) {
        this.core.dispatch({
          type: 'errorSet',
          message: 'No OpenEXR files found in the selected folder.'
        });
        return;
      }

      return this.loadPathEntries(entries, {
        priority: 'background',
        category: LOAD_CATEGORY_FOLDER,
        groupId,
        folderOptions: options
      });
    });
  }

  enqueueFolderPathEntries(entries: DesktopFileEntry[], options: FolderLoadOptions = {}): Promise<void> {
    if (this.disposed || entries.length === 0) {
      return Promise.resolve();
    }

    const groupId = this.takeLoadGroupId('folder');
    return this.loadPathEntries(entries, {
      priority: 'background',
      category: LOAD_CATEGORY_FOLDER,
      groupId,
      folderOptions: options
    });
  }

  enqueueGalleryImage(galleryId: string, options: { displayName?: string } = {}): Promise<void> {
    if (this.disposed) {
      return Promise.resolve();
    }

    this.cancelBackgroundReloads();
    return this.enqueueLoadTask(async (signal) => {
      this.throwIfStopped(signal);
      await this.loadGalleryImage(galleryId, signal, {
        displayName: options.displayName
      });
    }, {
      priority: 'foreground',
      category: LOAD_CATEGORY_GALLERY
    });
  }

  enqueueUrl(url: string, options: { filename?: string; displayName?: string } = {}): Promise<void> {
    if (this.disposed) {
      return Promise.resolve();
    }

    this.cancelBackgroundReloads();
    return this.enqueueLoadTask(async (signal) => {
      this.throwIfStopped(signal);
      await this.loadUrlImage(url, {
        signal,
        filename: options.filename ?? inferFilenameFromUrl(url),
        displayName: options.displayName
      });
    }, {
      priority: 'foreground',
      category: LOAD_CATEGORY_GALLERY
    });
  }

  reloadSession(sessionId: string): Promise<void> {
    if (this.disposed) {
      return Promise.resolve();
    }

    this.cancelBackgroundReloads();
    return this.enqueueLoadTask(async (signal) => {
      this.throwIfStopped(signal);
      const error = await this.reloadSessionByIdInternal(sessionId, signal, 'reload-cold-session');
      if (error) {
        this.core.dispatch({ type: 'errorSet', message: `Reload failed: ${error.message}` });
      }
    }, {
      priority: 'foreground',
      category: LOAD_CATEGORY_RELOAD_SESSION,
      sessionId
    });
  }

  retryPendingMemoryLoad(sessionId: string): void {
    if (this.disposed) {
      return;
    }

    if (!this.core.getState().pendingOpenedImages.some((reservation) => reservation.id === sessionId)) {
      return;
    }

    this.core.dispatch({
      type: 'pendingOpenedImageStatusChanged',
      sessionId,
      loadStatus: 'waitingForMemory'
    });
    this.retryDecodeAdmission();
  }

  reloadAllSessions(): Promise<void> {
    if (this.disposed || this.getSessions().length === 0) {
      return Promise.resolve();
    }

    const groupId = this.takeLoadGroupId('reload-all');
    const failures: string[] = [];
    const reloadTargets = this.getSessions().map((session) => ({
      id: session.id,
      label: session.displayName
    }));
    const promises = reloadTargets.map((target, index) => {
      return this.enqueueLoadTask(async (signal) => {
        this.throwIfStopped(signal);
        const currentSession = this.getSessions().find((session) => session.id === target.id);
        if (!currentSession) {
          return;
        }

        const error = await this.reloadSessionByIdInternal(target.id, signal, 'background-load');
        if (error) {
          failures.push(`${target.label}: ${error.message}`);
        }
      }, {
        priority: 'background',
        category: LOAD_CATEGORY_RELOAD_ALL,
        sessionId: target.id,
        groupId
      }, index === 0);
    });

    return Promise.all(promises).then(() => {
      if (this.disposed || this.getSessions().length === 0 || failures.length === 0) {
        return;
      }

      const preview = failures.slice(0, 3).join(' | ');
      const suffix = failures.length > 3 ? ` (+${failures.length - 3} more)` : '';
      this.core.dispatch({
        type: 'errorSet',
        message: `Reload all finished with ${failures.length} failure(s): ${preview}${suffix}`
      });
    });
  }

  switchActiveSession(
    sessionId: string,
    options: { panePath?: ViewerPanePath; viewport?: ViewportInfo } = {}
  ): void {
    if (this.disposed) {
      return;
    }

    this.loadQueue.promoteWhere((entry) => {
      return entry.category === LOAD_CATEGORY_RELOAD_ALL && entry.sessionId === sessionId;
    });
    const state = this.core.getState();
    this.core.dispatch({
      type: 'activeSessionSwitched',
      sessionId,
      panePath: options.panePath,
      viewport: state.autoFitImageOnSelect ? options.viewport ?? this.getViewport() : undefined,
      fitInsets: state.autoFitImageOnSelect ? this.getFitInsets() : undefined
    });
  }

  assignSessionToViewerPane(sessionId: string, panePath: ViewerPanePath): void {
    if (this.disposed) {
      return;
    }

    this.core.dispatch({
      type: 'viewerPaneSessionAssigned',
      sessionId,
      panePath
    });
  }

  reorderSessions(
    draggedSessionId: string,
    targetSessionId: string,
    placement: OpenedImageDropPlacement
  ): void {
    if (this.disposed) {
      return;
    }

    this.core.dispatch({
      type: 'sessionsReordered',
      draggedSessionId,
      targetSessionId,
      placement
    });
  }

  renameSessionDisplayName(sessionId: string, displayName: string): void {
    if (this.disposed) {
      return;
    }

    this.core.dispatch({
      type: 'sessionDisplayNameChanged',
      sessionId,
      displayName
    });
  }

  closeSession(sessionId: string): void {
    if (this.disposed) {
      return;
    }

    this.loadQueue.cancelWhere((entry) => {
      return (
        entry.sessionId === sessionId &&
        (entry.category === LOAD_CATEGORY_RELOAD_SESSION || entry.category === LOAD_CATEGORY_RELOAD_ALL)
      );
    }, 'Session load was cancelled.');
    this.core.dispatch({
      type: 'sessionClosed',
      sessionId
    });
  }

  closeAllSessions(): void {
    if (this.disposed) {
      return;
    }

    this.loadQueue.cancelAll('All session loads were cancelled.');
    if (this.getSessions().length === 0 && this.core.getState().pendingOpenedImages.length === 0) {
      return;
    }
    this.clearAllPendingOpenedImageReservations();
    this.core.dispatch({
      type: 'allSessionsClosed'
    });
  }

  resetActiveSessionState(): void {
    if (this.disposed) {
      return;
    }

    this.core.dispatch({
      type: 'activeSessionReset',
      viewport: this.getViewport(),
      fitInsets: this.getFitInsets()
    });
  }

  resetActiveSessionViewState(): void {
    if (this.disposed) {
      return;
    }

    this.core.dispatch({
      type: 'activeSessionViewReset',
      viewport: this.getViewport(),
      fitInsets: this.getFitInsets()
    });
  }

  fitActiveSessionToViewport(): void {
    if (this.disposed) {
      return;
    }

    this.core.dispatch({
      type: 'activeSessionFitToViewport',
      viewport: this.getViewport(),
      fitInsets: this.getFitInsets()
    });
  }

  getSessions(): OpenedImageSession[] {
    return this.core.getState().sessions;
  }

  getActiveSession(): OpenedImageSession | null {
    return selectActiveSession(this.core.getState());
  }

  getActiveSessionId(): string | null {
    return this.core.getState().activeSessionId;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.disposed = true;
    this.abortController.abort(createAbortError('Session controller has been disposed.'));
    this.loadQueue.cancelAll('Session controller has been disposed.');
    this.downloads.clear();
    this.core.dispatch({ type: 'downloadProgressSet', progress: null });
    this.clearAllPendingOpenedImageReservations();
  }

  private enqueueLoadTask(
    task: (signal: AbortSignal) => Promise<void>,
    options: LoadQueueOptions,
    clearError = true
  ): Promise<void> {
    const loadResource = this.beginQueuedLoad(clearError);
    return this.loadQueue.enqueue(task, options).then(() => {
      this.finishQueuedLoad(loadResource);
    }).catch((error) => {
      this.finishQueuedLoad(loadResource, error);
      if (isAbortError(error)) {
        return;
      }
      throw error;
    });
  }

  private enqueueOrderedLoads(
    inputs: LocalLoad[],
    options: LoadQueueOptions & { priority: LoadQueuePriority; displayName?: string }
  ): Promise<void> {
    const reservations = this.reservePendingLoads(inputs, options.displayName);
    const group: OrderedLoadGroup = {
      initialActiveSessionId: this.core.getState().activeSessionId,
      priority: options.priority,
      pendingIds: new Set(reservations.map((reservation) => reservation.id)),
      ready: new Map(),
      nextCommitIndex: 0,
      activatedLoadedFile: false
    };
    this.pendingGroups.add(group);
    this.core.dispatch({ type: 'pendingOpenedImagesReserved', reservations });

    // Each queued task captures only its own source and reservation.
    const promises: Promise<void>[] = [];
    for (const [index, input] of inputs.entries()) {
      const reservation = reservations[index];
      promises.push(this.enqueueLoadTask(async (signal) => {
        this.throwIfStopped(signal);
        if (!this.pendingGroups.has(group)) {
          return;
        }
        const decodeOptions = {
          reservationReason: resolveDecodeReservationReason(options),
          sessionId: reservation.id
        };
        let result: LoadResult;
        try {
          const decoded = 'file' in input
            ? await this.decodeFile(input.file, signal, decodeOptions)
            : await this.decodePathEntry(input.entry, signal, decodeOptions);
          result = { status: 'loaded', decoded };
        } catch (error) {
          result = isAbortError(error) ? { status: 'aborted' } : { status: 'failed', error };
        }

        this.throwIfStopped(signal);
        if (!this.pendingGroups.has(group)) {
          return;
        }
        group.ready.set(index, { reservation, input, result });
        this.commitReadyLoads(group);
      }, {
        ...options,
        sessionId: reservation.id
      }, index === 0));
    }

    return Promise.all(promises).then(() => undefined).finally(() => {
      this.clearPendingGroup(group);
    });
  }

  private async resolvePathEntries(
    resolve: (signal: AbortSignal) => Promise<DesktopFileEntry[]>,
    clearError: boolean,
    onError?: (error: unknown) => void
  ): Promise<DesktopFileEntry[]> {
    const loadResource = this.beginQueuedLoad(clearError);
    try {
      this.throwIfStopped(this.abortController.signal);
      const entries = await resolve(this.abortController.signal);
      this.throwIfStopped(this.abortController.signal);
      this.finishQueuedLoad(loadResource);
      return entries;
    } catch (error) {
      this.finishQueuedLoad(loadResource, error);
      if (isAbortError(error)) {
        return [];
      }
      onError?.(error);
      const { message } = presentDesktopError(error, 'Failed to inspect desktop paths.');
      this.core.dispatch({ type: 'errorSet', message });
      return [];
    }
  }

  private async loadPathEntries(
    entries: DesktopFileEntry[],
    options: LoadQueueOptions & {
      displayName?: string;
      folderOptions?: FolderLoadOptions;
    }
  ): Promise<void> {
    const dedupedEntries = this.filterDuplicatePathEntries(entries);
    if (dedupedEntries.length === 0) {
      return;
    }

    const priority = options.priority ?? 'foreground';
    const category = options.category ?? LOAD_CATEGORY_OPEN_FILES;

    if (category === LOAD_CATEGORY_FOLDER) {
      const admission = createFolderLoadAdmission(getPathLoadStats(dedupedEntries), DEFAULT_FOLDER_LOAD_LIMITS);
      if (admission.exceeded && !options.folderOptions?.overrideLimits) {
        this.core.dispatch({
          type: 'errorSet',
          message: formatFolderLimitMessage(admission.reasons)
        });
        return;
      }
    }

    await this.enqueueOrderedLoads(dedupedEntries.map((entry) => ({ entry })), {
      priority,
      category,
      groupId: options.groupId,
      displayName: options.displayName
    });
  }

  private filterDuplicatePathEntries(entries: DesktopFileEntry[]): DesktopFileEntry[] {
    if (entries.length === 0) {
      return [];
    }

    const state = this.core.getState();
    const openGrantIds = new Set<string>();
    const openPaths = new Set<string>();
    for (const source of [
      ...state.sessions.map((session) => session.source),
      ...state.pendingOpenedImages.map((reservation) => reservation.source)
    ]) {
      if (source.kind !== 'path') {
        continue;
      }
      openGrantIds.add(source.grantId);
      openPaths.add(source.path);
    }

    const seenGrantIds = new Set<string>();
    const seenPaths = new Set<string>();
    return entries.filter((entry) => {
      if (
        openGrantIds.has(entry.grantId) ||
        openPaths.has(entry.path) ||
        seenGrantIds.has(entry.grantId) ||
        seenPaths.has(entry.path)
      ) {
        return false;
      }
      seenGrantIds.add(entry.grantId);
      seenPaths.add(entry.path);
      return true;
    });
  }

  private commitReadyLoads(group: OrderedLoadGroup): void {
    while (true) {
      const load = group.ready.get(group.nextCommitIndex);
      if (!load) {
        return;
      }

      // Retain only results waiting for a predecessor. A later load can stay
      // paused for memory even after the user closes an earlier session.
      group.ready.delete(group.nextCommitIndex);
      group.nextCommitIndex += 1;
      const { reservation, input, result } = load;
      if (result.status === 'loaded') {
        // sessionLoaded also removes this reservation from the viewer state.
        this.applyDecodedImage(result.decoded, reservation.filename, reservation.fileSizeBytes, reservation.source, {
          activate: !group.activatedLoadedFile && (
            group.priority === 'foreground' || group.initialActiveSessionId === this.core.getState().activeSessionId
          ),
          sessionId: reservation.id,
          displayName: reservation.displayNameIsCustom ? reservation.displayName : undefined
        });
        group.activatedLoadedFile = true;
        group.pendingIds.delete(reservation.id);
        if ('entry' in input) {
          this.onPathSessionLoaded(input.entry);
        }
        continue;
      }

      if (result.status === 'failed' && 'entry' in input) {
        this.onPathSessionLoadFailed(input.entry, result.error);
      }
      group.pendingIds.delete(reservation.id);
      this.core.dispatch({ type: 'pendingOpenedImagesCleared', sessionIds: [reservation.id] });
      if (result.status === 'failed' && !this.disposed) {
        this.core.dispatch({
          type: 'errorSet',
          message: `Load failed: ${presentDesktopError(result.error, 'Load failed.').message}`
        });
      }
    }
  }

  private beginQueuedLoad(clearError: boolean): PendingLoadResource {
    const requestId = this.nextLoadRequestId;
    this.nextLoadRequestId += 1;
    const key = `load:${requestId}`;
    const hadPendingLoads = this.hasPendingLoadResources();
    this.loadResourcesByKey.set(key, pendingResource(key, requestId));
    if (!hadPendingLoads) {
      this.core.dispatch({ type: 'loadingSet', loading: true });
    }
    if (clearError) {
      this.core.dispatch({ type: 'errorSet', message: null });
    }
    return { key, requestId };
  }

  private finishQueuedLoad(loadResource: PendingLoadResource, error?: unknown): void {
    const currentResource = this.loadResourcesByKey.get(loadResource.key);
    if (
      !currentResource ||
      !isPendingMatch(currentResource, loadResource.key, loadResource.requestId)
    ) {
      return;
    }

    this.loadResourcesByKey.set(
      loadResource.key,
      error === undefined
        ? successResource(loadResource.key, undefined)
        : errorResource(loadResource.key, error)
    );
    this.loadResourcesByKey.delete(loadResource.key);
    if (!this.hasPendingLoadResources()) {
      this.core.dispatch({ type: 'loadingSet', loading: false });
    }
  }

  private hasPendingLoadResources(): boolean {
    for (const resource of this.loadResourcesByKey.values()) {
      if (resource.status === 'pending') {
        return true;
      }
    }
    return false;
  }

  private cancelBackgroundReloads(): void {
    // A foreground open gets the next available worker. Folder imports keep
    // their in-flight decodes, queued entries and ordered commit reservations.
    this.loadQueue.cancelWhere(
      (entry) => entry.category === LOAD_CATEGORY_RELOAD_ALL,
      'Foreground load superseded background reload.'
    );
  }

  private takeLoadGroupId(prefix: string): string {
    const id = `${prefix}-${this.nextLoadGroupId}`;
    this.nextLoadGroupId += 1;
    return id;
  }

  private reservePendingLoads(inputs: LocalLoad[], displayName?: string): PendingOpenedImageReservation[] {
    const customDisplayName = inputs.length === 1 ? normalizeSessionDisplayName(displayName) : null;
    const currentState = this.core.getState();
    const existingNames = collectSessionDisplayNames([...currentState.sessions, ...currentState.pendingOpenedImages]);
    return inputs.map((input) => {
      const filename = 'file' in input ? input.file.name : input.entry.filename;
      const reservation: PendingOpenedImageReservation = {
        id: this.core.issueSessionId(),
        filename,
        displayName: buildSessionDisplayName(customDisplayName ?? filename, existingNames),
        ...(customDisplayName ? { displayNameIsCustom: true } : {}),
        fileSizeBytes: 'file' in input ? input.file.size : input.entry.fileSizeBytes,
        source: 'file' in input
          ? { kind: 'file', file: input.file }
          : {
              kind: 'path',
              grantId: input.entry.grantId,
              path: input.entry.path,
              filename,
              fileSizeBytes: input.entry.fileSizeBytes,
              ...(input.entry.displayPath ? { displayPath: input.entry.displayPath } : {}),
              ...(input.entry.relativePath ? { relativePath: input.entry.relativePath } : {})
            }
      };
      existingNames.add(reservation.displayName);
      return reservation;
    });
  }

  private clearPendingGroup(group: OrderedLoadGroup): void {
    if (!this.pendingGroups.delete(group)) {
      return;
    }
    group.ready.clear();
    if (group.pendingIds.size > 0) {
      this.core.dispatch({ type: 'pendingOpenedImagesCleared', sessionIds: [...group.pendingIds] });
    }
  }

  private clearAllPendingOpenedImageReservations(): void {
    for (const group of this.pendingGroups) {
      group.ready.clear();
    }
    this.pendingGroups.clear();
    if (this.core.getState().pendingOpenedImages.length > 0) {
      this.core.dispatch({ type: 'pendingOpenedImagesCleared' });
    }
  }

  private handlePendingDecodeAdmissionState(sessionId: string, state: DecodeAdmissionState): void {
    if (this.disposed || !this.core.getState().pendingOpenedImages.some((reservation) => reservation.id === sessionId)) {
      return;
    }

    switch (state.phase) {
      case 'waitingForMemory':
      case 'retrying':
        this.core.dispatch({
          type: 'pendingOpenedImageStatusChanged',
          sessionId,
          loadStatus: 'waitingForMemory'
        });
        break;
      case 'pausedMemoryPressure':
        this.core.dispatch({
          type: 'pendingOpenedImageStatusChanged',
          sessionId,
          loadStatus: 'pausedMemoryPressure',
          retryable: true
        });
        break;
      case 'started':
      case 'released':
      case 'failed':
        this.core.dispatch({
          type: 'pendingOpenedImageStatusChanged',
          sessionId,
          loadStatus: 'loading'
        });
        break;
    }
  }

  private async loadGalleryImage(
    galleryId: string,
    signal: AbortSignal,
    options: { displayName?: string } = {}
  ): Promise<void> {
    this.throwIfStopped(signal);

    const galleryImage = GALLERY_IMAGES.find((item) => item.id === galleryId);
    if (!galleryImage) {
      this.core.dispatch({ type: 'errorSet', message: `Unknown gallery image: ${galleryId}` });
      return;
    }

    try {
      await this.loadUrlImage(getGalleryImageUrl(galleryImage), {
        signal,
        filename: galleryImage.filename,
        displayName: options.displayName
      });
      if (galleryImage.viewerMode) {
        this.core.dispatch({
          type: 'viewerModeSet',
          viewerMode: galleryImage.viewerMode
        });
      }
    } catch (error) {
      if (!isAbortError(error) && !this.disposed) {
        this.core.dispatch({
          type: 'errorSet',
          message: error instanceof Error ? error.message : `Unknown error while loading ${galleryImage.label}`
        });
      }
    }
  }

  private async loadUrlImage(
    url: string,
    options: { signal: AbortSignal; filename: string; displayName?: string }
  ): Promise<void> {
    this.throwIfStopped(options.signal);

    const bytes = await this.downloadUrlBytes(url, options.filename, options.signal);
    this.throwIfStopped(options.signal);
    const decoded = await this.decodeBytes(bytes, {
      signal: options.signal,
      filename: options.filename,
      reservationReason: 'active-open'
    });
    this.throwIfStopped(options.signal);
    this.applyDecodedImage(decoded, options.filename, bytes.byteLength, {
      kind: 'url',
      url
    }, {
      displayName: options.displayName
    });
  }

  private async downloadUrlBytes(url: string, filename: string, signal: AbortSignal): Promise<Uint8Array> {
    this.throwIfStopped(signal);
    const id = Symbol();
    try {
      return await downloadImageBytes(url, signal, (progress) => {
        this.throwIfStopped(signal);
        this.downloads.set(id, { filename, ...progress });
        this.publishDownloadProgress();
      });
    } finally {
      this.downloads.delete(id);
      if (!this.disposed) {
        this.publishDownloadProgress();
      }
    }
  }

  private publishDownloadProgress(): void {
    const downloads = [...this.downloads.values()];
    this.core.dispatch({
      type: 'downloadProgressSet',
      progress: downloads.length === 0 ? null : {
        filename: downloads[0]!.filename,
        activeDownloads: downloads.length,
        downloadedBytes: downloads.reduce((sum, download) => sum + download.downloadedBytes, 0),
        totalBytes: downloads.every((download) => download.totalBytes !== null)
          ? downloads.reduce((sum, download) => sum + download.totalBytes!, 0)
          : null
      }
    });
  }

  private async decodeFile(
    file: File,
    signal: AbortSignal,
    options: { reservationReason: DecodeMemoryReservationReason; sessionId: string }
  ): Promise<DecodedExrImage> {
    this.throwIfStopped(signal);

    const bytes = new Uint8Array(await file.arrayBuffer());
    this.throwIfStopped(signal);
    const decoded = await this.decodeBytes(bytes, {
      signal,
      filename: getFileDecodeName(file),
      reservationReason: options.reservationReason,
      onDecodeAdmissionState: (state) => {
        this.handlePendingDecodeAdmissionState(options.sessionId, state);
      }
    });
    this.throwIfStopped(signal);
    return decoded;
  }

  private async decodePathEntry(
    entry: DesktopFileEntry,
    signal: AbortSignal,
    options: { reservationReason: DecodeMemoryReservationReason; sessionId: string }
  ): Promise<DecodedExrImage> {
    if (!this.pathFileProvider) {
      throw new Error('Desktop path loading is unavailable.');
    }

    this.throwIfStopped(signal);
    const file = await this.pathFileProvider.readExrFile(entry.grantId, signal);
    this.throwIfStopped(signal);
    const decoded = await this.decodeBytes(file.bytes, {
      signal,
      filename: entry.relativePath || entry.filename,
      reservationReason: options.reservationReason,
      onDecodeAdmissionState: (state) => {
        this.handlePendingDecodeAdmissionState(options.sessionId, state);
      }
    });
    this.throwIfStopped(signal);
    return decoded;
  }

  private applyDecodedImage(
    decoded: DecodedExrImage,
    filename: string,
    fileSizeBytes: number | null,
    source: SessionSource,
    options: { activate?: boolean; sessionId?: string; displayName?: string } = {}
  ): void {
    const currentState = this.core.getState();
    const activeSession = selectActiveSession(currentState);
    const session = buildLoadedSession({
      sessionId: options.sessionId ?? this.core.issueSessionId(),
      decoded,
      filename,
      displayName: options.displayName,
      fileSizeBytes,
      source,
      existingSessions: [...currentState.sessions, ...currentState.pendingOpenedImages],
      defaultColormapId: currentState.defaultColormapId,
      viewport: this.getViewport(),
      fitInsets: this.getFitInsets(),
      currentSessionState: currentState.sessionState,
      hasActiveSession: Boolean(activeSession),
      previousImage: activeSession?.decoded ?? null,
      autoFitImageOnSelect: currentState.autoFitImageOnSelect,
      stokesParameterVisibility: currentState.stokesParameterVisibility,
      spectralRgbGroupingEnabled: currentState.spectralRgbGroupingEnabled,
      channelRecognitionSettings: currentState.channelRecognitionSettings,
      channelRecognitionNameRules: currentState.channelRecognitionNameRules
    });

    this.core.dispatch({
      type: 'sessionLoaded',
      session,
      activate: options.activate
    });
  }

  private async reloadSessionByIdInternal(
    sessionId: string,
    signal: AbortSignal,
    reservationReason: DecodeMemoryReservationReason
  ): Promise<Error | null> {
    this.throwIfStopped(signal);

    const session = this.getSessions().find((current) => current.id === sessionId);
    if (!session) {
      return new Error('Session not found.');
    }

    try {
      const decoded = await decodeExrFromSessionSource(
        session.source,
        session.filename,
        this.decodeBytes,
        this.pathFileProvider,
        signal,
        reservationReason,
        (url) => this.downloadUrlBytes(url, session.filename, signal)
      );
      this.throwIfStopped(signal);
      const baseState = this.getActiveSessionId() === sessionId
        ? this.core.getState().sessionState
        : session.state;
      const reloadedSession = buildReloadedSession(
        session,
        decoded,
        baseState,
        this.core.getState().stokesParameterVisibility,
        this.core.getState().spectralRgbGroupingEnabled,
        this.core.getState().channelRecognitionSettings,
        this.core.getState().channelRecognitionNameRules
      );
      this.core.dispatch({
        type: 'sessionReloaded',
        sessionId,
        session: reloadedSession
      });
      const currentState = this.core.getState();
      if (currentState.autoFitImageOnSelect && currentState.activeSessionId === sessionId) {
        this.fitActiveSessionToViewport();
      }
      return null;
    } catch (error) {
      if (isAbortError(error)) {
        throw error;
      }
      return new Error(presentDesktopError(error, 'Unknown error.').message);
    }
  }

  private throwIfStopped(signal?: AbortSignal): void {
    if (this.disposed) {
      throw createAbortError('Session controller has been disposed.');
    }

    throwIfAborted(this.abortController.signal, 'Session controller has been disposed.');
    if (signal) {
      throwIfAborted(signal, 'Load queue has been disposed.');
    }
  }
}

function getGalleryImageUrl(galleryImage: GalleryImage): string {
  return typeof galleryImage.url === 'string'
    ? galleryImage.url
    : `${import.meta.env.BASE_URL}${galleryImage.filename}`;
}

function inferFilenameFromUrl(url: string): string {
  try {
    const base = typeof window === 'undefined' ? 'http://localhost/' : window.location.href;
    const parsed = new URL(url, base);
    const pathname = parsed.pathname.split('/').filter(Boolean).pop()?.trim();
    return pathname || 'image.exr';
  } catch {
    const pathname = url.split(/[?#]/, 1)[0]?.split('/').filter(Boolean).pop()?.trim();
    return pathname || 'image.exr';
  }
}

async function decodeExrFromSessionSource(
  source: SessionSource,
  filename: string,
  decodeBytes: (bytes: Uint8Array, options?: DecodeBytesOptions) => Promise<DecodedExrImage>,
  pathFileProvider: PathFileProvider | null,
  signal: AbortSignal | undefined,
  reservationReason: DecodeMemoryReservationReason,
  downloadUrlBytes: (url: string) => Promise<Uint8Array>
): Promise<DecodedExrImage> {
  if (source.kind === 'url') {
    const bytes = await downloadUrlBytes(source.url);
    if (signal) {
      throwIfAborted(signal, 'Session reload was aborted.');
    }
    return decodeBytes(bytes, { signal, filename, reservationReason });
  }

  if (source.kind === 'path') {
    if (!pathFileProvider) {
      throw new Error('Desktop path loading is unavailable.');
    }
    const file = await pathFileProvider.readExrFile(source.grantId, signal);
    if (signal) {
      throwIfAborted(signal, 'Session reload was aborted.');
    }
    return decodeBytes(file.bytes, {
      signal,
      filename: source.relativePath || source.filename || filename,
      reservationReason
    });
  }

  const bytes = new Uint8Array(await source.file.arrayBuffer());
  if (signal) {
    throwIfAborted(signal, 'Session reload was aborted.');
  }
  return decodeBytes(bytes, {
    signal,
    filename: getFileDecodeName(source.file) || filename,
    reservationReason
  });
}

function getFileDecodeName(file: File): string {
  const relativePath = file.webkitRelativePath.trim();
  return relativePath || file.name;
}

function getPathLoadStats(entries: DesktopFileEntry[]) {
  return {
    exrFileCount: entries.length,
    totalBytes: entries.reduce((total, entry) => total + entry.fileSizeBytes, 0),
    partial: false
  };
}

function resolveDecodeReservationReason(options: LoadQueueOptions): DecodeMemoryReservationReason {
  if (options.category === LOAD_CATEGORY_FOLDER) {
    return 'folder-load';
  }

  if (options.priority === 'background') {
    return 'background-load';
  }

  return 'active-open';
}

function formatFolderLimitMessage(reasons: string[]): string {
  const limits = DEFAULT_FOLDER_LOAD_LIMITS;
  const reasonText = reasons.length > 0 ? ` ${reasons.join('; ')}.` : '';
  return `Folder load blocked.${reasonText} Limit: ${limits.maxFileCount} EXR files or ${formatByteCount(limits.maxTotalBytes)}.`;
}
