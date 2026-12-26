import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import { IPC, IPC_EVENTS, type IpcChannel, type IpcEventChannel } from '../shared/constants/ipc';
import { createBridgeError, parseErrorPayload } from '../shared/ipc-error';
import type {
  AppConfirmCloseWindowRequest,
  AppConfirmCloseWindowResponse,
  AppConfirmRemoveProjectRequest,
  AppConfirmRemoveProjectResponse,
  AppInfo,
  AppNewWindowRequest,
  AppOpenExternalResponse,
  AppNewWindowResponse,
  AppOnMenuCommandEvent,
  AppOnNewUntitledEvent,
  AppOnOpenRequestEvent,
  AppOpenExternalRequest,
  AppOpenTargetRequest,
  AppOpenTargetResponse,
  AppRestoreDraftRequest,
  AppRestoreDraftResponse,
  ConfigOnChangedEvent,
  DialogMessageRequest,
  DialogMessageResponse,
  DialogOpenFileRequest,
  DialogOpenFileResponse,
  DialogOpenFolderRequest,
  DialogOpenFolderResponse,
  DialogSaveFileRequest,
  DialogSaveFileResponse,
  ExportReadAssetRequest,
  ExportReadAssetResponse,
  ExportSaveRequest,
  ExportSaveResponse,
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
  ThemeExportCssRequest,
  ThemeExportCssResponse,
  ThemeImportResponse,
  ThemeListResponse,
  ThemeRemoveRequest,
  ThemeRemoveResponse,
  WindowEditCommandRequest,
  WindowEditCommandResponse,
  WindowMinimizeResponse,
  PluginGetStateResponse,
  PluginSetBuiltinEnabledRequest,
  PluginSetInstalledEnabledRequest,
  PluginSetSourceRequest,
  PluginSetSourceResponse,
  PluginListCatalogRequest,
  PluginListCatalogResponse,
  PluginInstallRequest,
  PluginInstallResponse,
  PluginUninstallRequest,
  PluginUninstallResponse,
  PluginGetModulesResponse,
  WindowToggleMaximizeResponse,
  WindowCloseResponse,
  WindowOnCloseRequestEvent,
  WindowOnContextChangedEvent,
  WindowOnFocusFileEvent,
  WindowOnRestoreDraftEvent,
  WindowSyncDocumentsRequest,
  WindowSyncDocumentsResponse,
  WorkspaceAddProjectRequest,
  WorkspaceAddProjectResponse,
  WorkspaceFindBindingRequest,
  WorkspaceFindBindingResponse,
  WorkspaceGetTreeRequest,
  WorkspaceGetTreeResponse,
  WorkspaceSearchRequest,
  WorkspaceSearchResponse,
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

type EventListener = (payload: unknown) => void;

/**
 * 事件缓冲：主进程可能在渲染层 React 订阅前派发初始事件（如新窗口直接打开目标）。
 * preload 在加载时即监听全部已知事件通道，订阅者出现前先暂存载荷，首个订阅注册时
 * 同步回放，避免丢失初始打开请求；不向渲染层暴露任何通道字符串。
 */
const eventListeners = new Map<IpcEventChannel, Set<EventListener>>();
const bufferedEvents = new Map<IpcEventChannel, unknown[]>();

for (const channel of Object.values(IPC_EVENTS)) {
  eventListeners.set(channel, new Set<EventListener>());
  ipcRenderer.on(channel, (_event: IpcRendererEvent, ...args: unknown[]) => {
    const payload = args[0];
    const listeners = eventListeners.get(channel);
    if (listeners && listeners.size > 0) {
      for (const listener of [...listeners]) {
        listener(payload);
      }
      return;
    }
    const queue = bufferedEvents.get(channel);
    if (queue) {
      queue.push(payload);
    } else {
      bufferedEvents.set(channel, [payload]);
    }
  });
}

/** Subscribe to a main-to-renderer event and return an unsubscribe function. */
function subscribe<T>(channel: IpcEventChannel, listener: (payload: T) => void): () => void {
  let listeners = eventListeners.get(channel);
  if (!listeners) {
    listeners = new Set<EventListener>();
    eventListeners.set(channel, listeners);
  }
  const wrapped: EventListener = (payload) => {
    listener(payload as T);
  };
  listeners.add(wrapped);
  const queued = bufferedEvents.get(channel);
  if (queued && queued.length > 0) {
    const pending = queued.splice(0, queued.length);
    for (const payload of pending) {
      listener(payload as T);
    }
  }
  return () => {
    listeners.delete(wrapped);
  };
}

const api: TinyViewerApi = {
  app: {
    getInfo: () => invoke<AppInfo>(IPC.appGetInfo),
    openTarget: (request: AppOpenTargetRequest) =>
      invoke<AppOpenTargetResponse>(IPC.appOpenTarget, request),
    restoreDraft: (request: AppRestoreDraftRequest) =>
      invoke<AppRestoreDraftResponse>(IPC.appRestoreDraft, request),
    newWindow: (request?: AppNewWindowRequest) =>
      invoke<AppNewWindowResponse>(IPC.appNewWindow, request),
    confirmCloseWindow: (request: AppConfirmCloseWindowRequest) =>
      invoke<AppConfirmCloseWindowResponse>(IPC.appConfirmCloseWindow, request),
    confirmRemoveProject: (request: AppConfirmRemoveProjectRequest) =>
      invoke<AppConfirmRemoveProjectResponse>(IPC.appConfirmRemoveProject, request),
    openExternal: (request: AppOpenExternalRequest) =>
      invoke<AppOpenExternalResponse>(IPC.appOpenExternal, request),
    logWrite: (request: LogWriteRequest) => invoke<LogWriteResponse>(IPC.logWrite, request),
    onOpenRequest: (listener) =>
      subscribe<AppOnOpenRequestEvent>(IPC_EVENTS.appOnOpenRequest, listener),
    onNewUntitled: (listener) =>
      subscribe<AppOnNewUntitledEvent>(IPC_EVENTS.appOnNewUntitled, listener),
    onMenuCommand: (listener) =>
      subscribe<AppOnMenuCommandEvent>(IPC_EVENTS.appOnMenuCommand, listener),
  },
  window: {
    getContext: () => invoke<WindowContext>(IPC.windowGetContext),
    syncDocuments: (request: WindowSyncDocumentsRequest) =>
      invoke<WindowSyncDocumentsResponse>(IPC.windowSyncDocuments, request),
    close: () => invoke<WindowCloseResponse>(IPC.windowClose),
    editCommand: (request: WindowEditCommandRequest) =>
      invoke<WindowEditCommandResponse>(IPC.windowEditCommand, request),
    minimize: () => invoke<WindowMinimizeResponse>(IPC.windowMinimize),
    toggleMaximize: () => invoke<WindowToggleMaximizeResponse>(IPC.windowToggleMaximize),
    onContextChanged: (listener) =>
      subscribe<WindowOnContextChangedEvent>(IPC_EVENTS.windowOnContextChanged, listener),
    onCloseRequest: (listener) =>
      subscribe<WindowOnCloseRequestEvent>(IPC_EVENTS.windowOnCloseRequest, listener),
    onFocusFile: (listener) =>
      subscribe<WindowOnFocusFileEvent>(IPC_EVENTS.windowOnFocusFile, listener),
    onRestoreDraft: (listener) =>
      subscribe<WindowOnRestoreDraftEvent>(IPC_EVENTS.windowOnRestoreDraft, listener),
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
    findBinding: (request: WorkspaceFindBindingRequest) =>
      invoke<WorkspaceFindBindingResponse>(IPC.workspaceFindBinding, request),
    getTree: (request: WorkspaceGetTreeRequest) =>
      invoke<WorkspaceGetTreeResponse>(IPC.workspaceGetTree, request),
    search: (request: WorkspaceSearchRequest) =>
      invoke<WorkspaceSearchResponse>(IPC.workspaceSearch, request),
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
  theme: {
    exportCss: (request: ThemeExportCssRequest) =>
      invoke<ThemeExportCssResponse>(IPC.themeExportCss, request),
    list: () => invoke<ThemeListResponse>(IPC.themeList),
    importCss: () => invoke<ThemeImportResponse>(IPC.themeImport),
    remove: (request: ThemeRemoveRequest) => invoke<ThemeRemoveResponse>(IPC.themeRemove, request),
  },
  plugin: {
    getState: () => invoke<PluginGetStateResponse>(IPC.pluginGetState),
    setBuiltinEnabled: (request: PluginSetBuiltinEnabledRequest) =>
      invoke<PluginGetStateResponse>(IPC.pluginSetBuiltinEnabled, request),
    setInstalledEnabled: (request: PluginSetInstalledEnabledRequest) =>
      invoke<PluginGetStateResponse>(IPC.pluginSetInstalledEnabled, request),
    setSource: (request: PluginSetSourceRequest) =>
      invoke<PluginSetSourceResponse>(IPC.pluginSetSource, request),
    listCatalog: (request: PluginListCatalogRequest) =>
      invoke<PluginListCatalogResponse>(IPC.pluginListCatalog, request),
    install: (request: PluginInstallRequest) =>
      invoke<PluginInstallResponse>(IPC.pluginInstall, request),
    uninstall: (request: PluginUninstallRequest) =>
      invoke<PluginUninstallResponse>(IPC.pluginUninstall, request),
    getModules: () => invoke<PluginGetModulesResponse>(IPC.pluginGetModules),
  },
  export: {
    save: (request: ExportSaveRequest) => invoke<ExportSaveResponse>(IPC.exportSave, request),
    readAsset: (request: ExportReadAssetRequest) =>
      invoke<ExportReadAssetResponse>(IPC.exportReadAsset, request),
  },
  getDroppedPath: (file: File): string => webUtils.getPathForFile(file),
};

contextBridge.exposeInMainWorld('tinyViewer', api);
