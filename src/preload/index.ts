import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import {
  ERROR_CODES,
  type ErrorCode,
  type ErrorParams,
  type ErrorPayload,
} from '../shared/constants/errors';
import { IPC, IPC_EVENTS, type IpcChannel, type IpcEventChannel } from '../shared/constants/ipc';
import type {
  AppConfirmCloseWindowRequest,
  AppConfirmCloseWindowResponse,
  AppConfirmRemoveProjectRequest,
  AppConfirmRemoveProjectResponse,
  AppInfo,
  AppOnMenuCommandEvent,
  AppOnOpenRequestEvent,
  AppOpenTargetRequest,
  AppOpenTargetResponse,
  ConfigOnChangedEvent,
  DialogMessageRequest,
  DialogMessageResponse,
  DialogOpenFileRequest,
  DialogOpenFileResponse,
  DialogOpenFolderRequest,
  DialogOpenFolderResponse,
  DialogSaveFileRequest,
  DialogSaveFileResponse,
  FileCheckVersionRequest,
  FileCheckVersionResponse,
  FileOnExternalChangeEvent,
  FileReadRequest,
  FileReadResponse,
  FileSaveAsRequest,
  FileSaveAsResponse,
  FileSaveRequest,
  FileSaveResponse,
  LogWriteRequest,
  LogWriteResponse,
  RecoveryClearDraftResponse,
  RecoveryDiscardRequest,
  RecoveryDiscardResponse,
  RecoveryListResponse,
  RecoveryLoadRequest,
  RecoveryLoadResponse,
  RecoveryWriteDraftRequest,
  RecoveryWriteDraftResponse,
  WindowCloseResponse,
  WindowOnCloseRequestEvent,
  WindowOnContextChangedEvent,
  WindowOnFocusFileEvent,
  WorkspaceAddProjectRequest,
  WorkspaceAddProjectResponse,
  WorkspaceGetTreeRequest,
  WorkspaceGetTreeResponse,
  WorkspaceListProjectsResponse,
  WorkspaceOnChangedEvent,
  WorkspaceOnRemoveRequestEvent,
  WorkspaceRemoveProjectRequest,
  WorkspaceRemoveProjectResponse,
  WorkspaceSwitchRequest,
  WorkspaceSwitchResponse,
} from '../shared/schemas/ipc';
import type { Settings, SettingsPatch } from '../shared/schemas/config';
import type { WindowContext } from '../shared/schemas/documents';
import type { TinyViewerApi } from '../shared/types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && (ERROR_CODES as readonly string[]).includes(value);
}

function parseErrorPayload(value: unknown): ErrorPayload | null {
  if (!isRecord(value) || !isErrorCode(value['code'])) {
    return null;
  }
  const params = value['params'];
  if (params === undefined) {
    return { code: value['code'] };
  }
  if (!isRecord(params)) {
    return null;
  }
  const validatedParams: ErrorParams = {};
  for (const [key, paramValue] of Object.entries(params)) {
    if (typeof paramValue !== 'string' && typeof paramValue !== 'number') {
      return null;
    }
    validatedParams[key] = paramValue;
  }
  return { code: value['code'], params: validatedParams };
}

/** Error thrown by the preload bridge, carrying the structured ErrorPayload. */
export class TinyViewerIpcError extends Error {
  readonly code: ErrorCode;
  readonly params?: ErrorParams;
  readonly payload: ErrorPayload;

  constructor(payload: ErrorPayload) {
    super(payload.code);
    this.name = 'TinyViewerIpcError';
    this.code = payload.code;
    this.params = payload.params;
    this.payload = payload;
  }

  toPayload(): ErrorPayload {
    return this.payload;
  }
}

/**
 * Invoke a main-process handler and unwrap the shared result envelope.
 * Failures reject with a TinyViewerIpcError carrying the structured payload.
 */
async function invoke<T>(channel: IpcChannel, payload?: unknown): Promise<T> {
  const response: unknown =
    payload === undefined
      ? await ipcRenderer.invoke(channel)
      : await ipcRenderer.invoke(channel, payload);

  if (isRecord(response) && response['ok'] === true && 'data' in response) {
    return response['data'] as T;
  }
  if (isRecord(response) && response['ok'] === false) {
    const errorPayload = parseErrorPayload(response['error']);
    if (errorPayload) {
      throw new TinyViewerIpcError(errorPayload);
    }
  }
  throw new TinyViewerIpcError({ code: 'UNKNOWN_ERROR' });
}

/** Subscribe to a main-to-renderer event and return an unsubscribe function. */
function subscribe<T>(channel: IpcEventChannel, listener: (payload: T) => void): () => void {
  const wrapped = (_event: IpcRendererEvent, ...args: unknown[]): void => {
    listener(args[0] as T);
  };
  ipcRenderer.on(channel, wrapped);
  return () => {
    ipcRenderer.removeListener(channel, wrapped);
  };
}

const api: TinyViewerApi = {
  app: {
    getInfo: () => invoke<AppInfo>(IPC.appGetInfo),
    openTarget: (request: AppOpenTargetRequest) =>
      invoke<AppOpenTargetResponse>(IPC.appOpenTarget, request),
    confirmCloseWindow: (request: AppConfirmCloseWindowRequest) =>
      invoke<AppConfirmCloseWindowResponse>(IPC.appConfirmCloseWindow, request),
    confirmRemoveProject: (request: AppConfirmRemoveProjectRequest) =>
      invoke<AppConfirmRemoveProjectResponse>(IPC.appConfirmRemoveProject, request),
    logWrite: (request: LogWriteRequest) => invoke<LogWriteResponse>(IPC.logWrite, request),
    onOpenRequest: (listener) =>
      subscribe<AppOnOpenRequestEvent>(IPC_EVENTS.appOnOpenRequest, listener),
    onMenuCommand: (listener) =>
      subscribe<AppOnMenuCommandEvent>(IPC_EVENTS.appOnMenuCommand, listener),
  },
  window: {
    getContext: () => invoke<WindowContext>(IPC.windowGetContext),
    close: () => invoke<WindowCloseResponse>(IPC.windowClose),
    onContextChanged: (listener) =>
      subscribe<WindowOnContextChangedEvent>(IPC_EVENTS.windowOnContextChanged, listener),
    onCloseRequest: (listener) =>
      subscribe<WindowOnCloseRequestEvent>(IPC_EVENTS.windowOnCloseRequest, listener),
    onFocusFile: (listener) =>
      subscribe<WindowOnFocusFileEvent>(IPC_EVENTS.windowOnFocusFile, listener),
  },
  config: {
    get: () => invoke<Settings>(IPC.configGet),
    update: (patch: SettingsPatch) => invoke<Settings>(IPC.configUpdate, patch),
    onChanged: (listener) => subscribe<ConfigOnChangedEvent>(IPC_EVENTS.configOnChanged, listener),
  },
  workspace: {
    listProjects: () => invoke<WorkspaceListProjectsResponse>(IPC.workspaceListProjects),
    addProject: (request: WorkspaceAddProjectRequest) =>
      invoke<WorkspaceAddProjectResponse>(IPC.workspaceAddProject, request),
    removeProject: (request: WorkspaceRemoveProjectRequest) =>
      invoke<WorkspaceRemoveProjectResponse>(IPC.workspaceRemoveProject, request),
    switch: (request: WorkspaceSwitchRequest) =>
      invoke<WorkspaceSwitchResponse>(IPC.workspaceSwitch, request),
    getTree: (request: WorkspaceGetTreeRequest) =>
      invoke<WorkspaceGetTreeResponse>(IPC.workspaceGetTree, request),
    onChanged: (listener) =>
      subscribe<WorkspaceOnChangedEvent>(IPC_EVENTS.workspaceOnChanged, listener),
    onRemoveRequest: (listener) =>
      subscribe<WorkspaceOnRemoveRequestEvent>(IPC_EVENTS.workspaceOnRemoveRequest, listener),
  },
  file: {
    read: (request: FileReadRequest) => invoke<FileReadResponse>(IPC.fileRead, request),
    save: (request: FileSaveRequest) => invoke<FileSaveResponse>(IPC.fileSave, request),
    saveAs: (request: FileSaveAsRequest) => invoke<FileSaveAsResponse>(IPC.fileSaveAs, request),
    checkVersion: (request: FileCheckVersionRequest) =>
      invoke<FileCheckVersionResponse>(IPC.fileCheckVersion, request),
    onExternalChange: (listener) =>
      subscribe<FileOnExternalChangeEvent>(IPC_EVENTS.fileOnExternalChange, listener),
  },
  dialog: {
    openFolder: (request?: DialogOpenFolderRequest) =>
      invoke<DialogOpenFolderResponse>(IPC.dialogOpenFolder, request),
    openFile: (request?: DialogOpenFileRequest) =>
      invoke<DialogOpenFileResponse>(IPC.dialogOpenFile, request),
    saveFile: (request?: DialogSaveFileRequest) =>
      invoke<DialogSaveFileResponse>(IPC.dialogSaveFile, request),
    message: (request: DialogMessageRequest) =>
      invoke<DialogMessageResponse>(IPC.dialogMessage, request),
  },
  recovery: {
    list: () => invoke<RecoveryListResponse>(IPC.recoveryList),
    load: (request: RecoveryLoadRequest) => invoke<RecoveryLoadResponse>(IPC.recoveryLoad, request),
    discard: (request: RecoveryDiscardRequest) =>
      invoke<RecoveryDiscardResponse>(IPC.recoveryDiscard, request),
    writeDraft: (request: RecoveryWriteDraftRequest) =>
      invoke<RecoveryWriteDraftResponse>(IPC.recoveryWriteDraft, request),
    clearDraft: (id: string) => invoke<RecoveryClearDraftResponse>(IPC.recoveryClearDraft, { id }),
  },
  getDroppedPath: (file: File): string => webUtils.getPathForFile(file),
};

contextBridge.exposeInMainWorld('tinyViewer', api);
