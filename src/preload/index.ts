import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import { IPC, IPC_EVENTS, type IpcChannel, type IpcEventChannel } from '../shared/constants/ipc';
import { createBridgeError, parseErrorPayload } from '../shared/ipc-error';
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

/**
 * Invoke a main-process handler and unwrap the shared result envelope.
 * Failures throw a plain Error whose message embeds the structured payload so
 * it survives contextBridge copying; the renderer restores it with
 * decodeTinyViewerError. Transport-level rejections map to UNKNOWN_ERROR.
 */
async function invoke<T>(channel: IpcChannel, payload?: unknown): Promise<T> {
  let response: unknown;
  try {
    response =
      payload === undefined
        ? await ipcRenderer.invoke(channel)
        : await ipcRenderer.invoke(channel, payload);
  } catch {
    throw createBridgeError({ code: 'UNKNOWN_ERROR' });
  }

  if (isRecord(response) && response['ok'] === true && 'data' in response) {
    return response['data'] as T;
  }
  if (isRecord(response) && response['ok'] === false) {
    const errorPayload = parseErrorPayload(response['error']);
    if (errorPayload) {
      throw createBridgeError(errorPayload);
    }
  }
  throw createBridgeError({ code: 'UNKNOWN_ERROR' });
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
