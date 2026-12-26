/**
 * Shared public domain types. Types are inferred from the zod schemas so the
 * runtime contracts and compile-time types cannot drift apart.
 */
import type {
  DocumentWidthSetting,
  LanguageSetting,
  PageMode,
  Settings,
  SettingsPatch,
  ThemeSetting,
} from './schemas/config';
import type { ResolvedTheme } from './theme';
import type {
  DirNode,
  Eol,
  FileChangeEvent,
  FileNode,
  FileTreeNode,
  OpenChoice,
  OpenTarget,
  Project,
  ProjectWithExists,
  TextEncoding,
  WindowContext,
  WindowKind,
} from './schemas/documents';
import type {
  RecoveryDraft,
  RecoveryId,
  RecoveryListItem,
  RecoveryState,
} from './schemas/recovery';
import type {
  AppConfirmCloseWindowRequest,
  AppConfirmCloseWindowResponse,
  AppConfirmRemoveProjectRequest,
  AppConfirmRemoveProjectResponse,
  AppInfo,
  AppNewWindowRequest,
  AppNewWindowResponse,
  AppOnMenuCommandEvent,
  AppOnNewUntitledEvent,
  AppOnOpenRequestEvent,
  AppOpenExternalRequest,
  AppOpenExternalResponse,
  AppOpenTargetRequest,
  AppOpenTargetResponse,
  AppRestoreDraftRequest,
  AppRestoreDraftResponse,
  ConfigOnChangedEvent,
  ExportReadAssetRequest,
  ExportReadAssetResponse,
  ExportSaveRequest,
  ExportSaveResponse,
  DialogMessageRequest,
  DialogMessageResponse,
  DialogOpenFileRequest,
  DialogOpenFileResponse,
  DialogOpenFolderRequest,
  DialogOpenFolderResponse,
  DialogPickResult,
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
  SaveOutcome,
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
  VersionCheck,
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
  WorkspaceListProjectsResponse,
  WorkspaceOnChangedEvent,
  WorkspaceOnRemoveRequestEvent,
  WorkspaceRemoveProjectRequest,
  WorkspaceRemoveProjectResponse,
  WorkspaceSearchRequest,
  WorkspaceSearchResponse,
  WorkspaceSwitchRequest,
  WorkspaceSwitchResponse,
} from './schemas/ipc';
import type { CommandId } from './constants/commands';
import type { ThemeDefinition } from './schemas/theme';
import type { ErrorCode, ErrorMessageKey, ErrorParams, ErrorPayload } from './errors';

export type {
  ThemeDefinition,
  DocumentWidthSetting,
  LanguageSetting,
  PageMode,
  Settings,
  SettingsPatch,
  ThemeSetting,
  ResolvedTheme,
};

export type {
  DirNode,
  Eol,
  FileChangeEvent,
  FileNode,
  FileTreeNode,
  OpenChoice,
  OpenTarget,
  Project,
  ProjectWithExists,
  TextEncoding,
  WindowContext,
  WindowKind,
};

export type { RecoveryDraft, RecoveryId, RecoveryListItem, RecoveryState };

export type { ErrorCode, ErrorMessageKey, ErrorParams, ErrorPayload };
export type { CommandId };

export type {
  AppInfo,
  AppOpenExternalRequest,
  AppOpenExternalResponse,
  AppRestoreDraftRequest,
  AppRestoreDraftResponse,
  DialogPickResult,
  SaveOutcome,
  VersionCheck,
  WindowOnRestoreDraftEvent,
};

/**
 * Main-process window registry record.
 * Workspace windows can be on the welcome page (`workspacePath === null`), and
 * carry their open tab files in `filePaths` ordered with the active file first
 * (`filePaths[0]`), matching `WindowContext.filePath`. Single-file windows
 * never bind a workspace and hold at most one file.
 */
export interface WindowRecord {
  id: string;
  kind: WindowKind;
  workspacePath: string | null;
  filePaths: string[];
  allowedRoots: string[];
  /** 渲染进程是否存在未保存（untitled）等本地文档；false/缺失时窗口可视为空。 */
  hasLocalDocuments?: boolean;
  /** 当前活动文件；null 表示活动文档为 untitled 或无文档；缺失时回退 filePaths[0]。 */
  activeFilePath?: string | null;
}

type Unsubscribe = () => void;
type EventListener<T> = (payload: T) => void;

/**
 * Narrow typed bridge exposed to the renderer as `window.tinyViewer`.
 * Every invoke unwraps `{ ok: true, data } | { ok: false, error }` and rejects
 * with an error carrying `ErrorPayload`; every subscription returns an
 * unsubscribe function.
 */
export interface TinyViewerApi {
  app: {
    getInfo(): Promise<AppInfo>;
    openTarget(request: AppOpenTargetRequest): Promise<AppOpenTargetResponse>;
    restoreDraft(request: AppRestoreDraftRequest): Promise<AppRestoreDraftResponse>;
    newWindow(request?: AppNewWindowRequest): Promise<AppNewWindowResponse>;
    confirmCloseWindow(
      request: AppConfirmCloseWindowRequest,
    ): Promise<AppConfirmCloseWindowResponse>;
    confirmRemoveProject(
      request: AppConfirmRemoveProjectRequest,
    ): Promise<AppConfirmRemoveProjectResponse>;
    openExternal(request: AppOpenExternalRequest): Promise<AppOpenExternalResponse>;
    logWrite(request: LogWriteRequest): Promise<LogWriteResponse>;
    onOpenRequest(listener: EventListener<AppOnOpenRequestEvent>): Unsubscribe;
    onNewUntitled(listener: EventListener<AppOnNewUntitledEvent>): Unsubscribe;
    onMenuCommand(listener: EventListener<AppOnMenuCommandEvent>): Unsubscribe;
  };
  window: {
    getContext(): Promise<WindowContext>;
    syncDocuments(request: WindowSyncDocumentsRequest): Promise<WindowSyncDocumentsResponse>;
    close(): Promise<WindowCloseResponse>;
    editCommand?(request: WindowEditCommandRequest): Promise<WindowEditCommandResponse>;
    minimize?(): Promise<WindowMinimizeResponse>;
    toggleMaximize?(): Promise<WindowToggleMaximizeResponse>;
    onContextChanged(listener: EventListener<WindowOnContextChangedEvent>): Unsubscribe;
    onCloseRequest(listener: EventListener<WindowOnCloseRequestEvent>): Unsubscribe;
    onFocusFile(listener: EventListener<WindowOnFocusFileEvent>): Unsubscribe;
    onRestoreDraft(listener: EventListener<WindowOnRestoreDraftEvent>): Unsubscribe;
  };
  config: {
    get(): Promise<Settings>;
    update(patch: SettingsPatch): Promise<Settings>;
    onChanged(listener: EventListener<ConfigOnChangedEvent>): Unsubscribe;
  };
  workspace: {
    listProjects(): Promise<WorkspaceListProjectsResponse>;
    addProject(request: WorkspaceAddProjectRequest): Promise<WorkspaceAddProjectResponse>;
    removeProject(request: WorkspaceRemoveProjectRequest): Promise<WorkspaceRemoveProjectResponse>;
    switch(request: WorkspaceSwitchRequest): Promise<WorkspaceSwitchResponse>;
    findBinding(request: WorkspaceFindBindingRequest): Promise<WorkspaceFindBindingResponse>;
    getTree(request: WorkspaceGetTreeRequest): Promise<WorkspaceGetTreeResponse>;
    search(request: WorkspaceSearchRequest): Promise<WorkspaceSearchResponse>;
    onChanged(listener: EventListener<WorkspaceOnChangedEvent>): Unsubscribe;
    onRemoveRequest(listener: EventListener<WorkspaceOnRemoveRequestEvent>): Unsubscribe;
  };
  file: {
    read(request: FileReadRequest): Promise<FileReadResponse>;
    save(request: FileSaveRequest): Promise<FileSaveResponse>;
    saveAs(request: FileSaveAsRequest): Promise<FileSaveAsResponse>;
    checkVersion(request: FileCheckVersionRequest): Promise<FileCheckVersionResponse>;
    onExternalChange(listener: EventListener<FileOnExternalChangeEvent>): Unsubscribe;
  };
  dialog: {
    openFolder(request?: DialogOpenFolderRequest): Promise<DialogOpenFolderResponse>;
    openFile(request?: DialogOpenFileRequest): Promise<DialogOpenFileResponse>;
    saveFile(request?: DialogSaveFileRequest): Promise<DialogSaveFileResponse>;
    message(request: DialogMessageRequest): Promise<DialogMessageResponse>;
  };
  recovery: {
    list(): Promise<RecoveryListResponse>;
    load(request: RecoveryLoadRequest): Promise<RecoveryLoadResponse>;
    discard(request: RecoveryDiscardRequest): Promise<RecoveryDiscardResponse>;
    writeDraft(request: RecoveryWriteDraftRequest): Promise<RecoveryWriteDraftResponse>;
    clearDraft(id: string): Promise<RecoveryClearDraftResponse>;
  };
  theme: {
    exportCss(request: ThemeExportCssRequest): Promise<ThemeExportCssResponse>;
    list(): Promise<ThemeListResponse>;
    importCss(): Promise<ThemeImportResponse>;
    remove(request: ThemeRemoveRequest): Promise<ThemeRemoveResponse>;
  };
  plugin?: {
    getState(): Promise<PluginGetStateResponse>;
    setBuiltinEnabled(request: PluginSetBuiltinEnabledRequest): Promise<PluginGetStateResponse>;
    setInstalledEnabled(request: PluginSetInstalledEnabledRequest): Promise<PluginGetStateResponse>;
    setSource(request: PluginSetSourceRequest): Promise<PluginSetSourceResponse>;
    listCatalog(request: PluginListCatalogRequest): Promise<PluginListCatalogResponse>;
    install(request: PluginInstallRequest): Promise<PluginInstallResponse>;
    uninstall(request: PluginUninstallRequest): Promise<PluginUninstallResponse>;
    getModules(): Promise<PluginGetModulesResponse>;
  };
  export?: {
    save(request: ExportSaveRequest): Promise<ExportSaveResponse>;
    readAsset(request: ExportReadAssetRequest): Promise<ExportReadAssetResponse>;
  };
  /** Resolve the real path of a dropped file inside the sandboxed preload. */
  getDroppedPath(file: File): string;
}
