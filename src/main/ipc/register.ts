import type { ZodType } from 'zod';
import { LOG_WRITE_THROTTLE_MS } from '../../shared/constants/limits';
import { IPC, IPC_EVENTS, type IpcChannel } from '../../shared/constants/ipc';
import { AppError } from '../../shared/errors';
import { isAllowedExternalUrl } from '../../shared/externalLink';
import {
  appConfirmCloseWindowRequestSchema,
  appConfirmRemoveProjectRequestSchema,
  appGetInfoRequestSchema,
  appNewWindowRequestSchema,
  appOpenExternalRequestSchema,
  appOpenTargetRequestSchema,
  appRestoreDraftRequestSchema,
  configGetRequestSchema,
  configUpdateRequestSchema,
  dialogMessageRequestSchema,
  dialogOpenFileRequestSchema,
  dialogOpenFolderRequestSchema,
  dialogSaveFileRequestSchema,
  exportReadAssetRequestSchema,
  exportSaveRequestSchema,
  fileCheckVersionRequestSchema,
  fileReadRequestSchema,
  fileSaveAsRequestSchema,
  fileSaveRequestSchema,
  logWriteRequestSchema,
  recoveryClearDraftRequestSchema,
  recoveryDiscardRequestSchema,
  recoveryListRequestSchema,
  recoveryLoadRequestSchema,
  recoveryWriteDraftRequestSchema,
  themeExportCssRequestSchema,
  themeImportRequestSchema,
  pluginGetStateRequestSchema,
  pluginSetBuiltinEnabledRequestSchema,
  pluginSetInstalledEnabledRequestSchema,
  pluginSetSourceRequestSchema,
  pluginListCatalogRequestSchema,
  pluginInstallRequestSchema,
  pluginUninstallRequestSchema,
  pluginGetModulesRequestSchema,
  themeListRequestSchema,
  themeRemoveRequestSchema,
  windowCloseRequestSchema,
  windowMinimizeRequestSchema,
  windowToggleMaximizeRequestSchema,
  windowEditCommandRequestSchema,
  windowGetContextRequestSchema,
  windowSyncDocumentsRequestSchema,
  workspaceAddProjectRequestSchema,
  workspaceGetTreeRequestSchema,
  workspaceSearchRequestSchema,
  workspaceListProjectsRequestSchema,
  workspaceRemoveProjectRequestSchema,
  workspaceFindBindingRequestSchema,
  workspaceSwitchRequestSchema,
  type AppConfirmCloseWindowResponse,
  type DialogMessageRequest,
  type DialogMessageResponse,
  type DialogOpenFileRequest,
  type DialogOpenFileResponse,
  type DialogOpenFolderRequest,
  type DialogOpenFolderResponse,
  type DialogSaveFileRequest,
  type DialogSaveFileResponse,
  type ThemeExportCssRequest,
  type ThemeExportCssResponse,
  type ExportSaveRequest,
  type ExportSaveResponse,
  type WindowCloseResponse,
} from '../../shared/schemas/ipc';
import type { EditCommand } from '../../shared/schemas/ipc';
import type { RecoveryDraft } from '../../shared/schemas/recovery';
import type { VersionCheck } from '../../shared/schemas/ipc';
import type { AppInfo, ProjectWithExists, Settings, WindowContext } from '../../shared/types';
import { EXPORT_ASSET_MAX_BYTES } from '../../shared/constants/limits';
import { loadAsset } from '../protocol/asset';
import type { AppServices } from '../app-services';
import { parentFolder, pickInitialWindowKind } from '../open/coordinator';
import { fileTabId, type OpenService, type OpenUiPort } from '../open/service';
import { isPathInside, normalizePath, pathKey } from '../platform/path';
import { searchWorkspace } from '../workspace/search';
import { classifyRecovery } from '../recovery/classify';
import type { WindowManager } from '../window/manager';
import { createIpcHandler, type IpcSenderEvent } from './guards';

/** 可注入的 ipcMain.handle 适配端口，便于测试与主进程解耦。 */
export interface IpcRegistrar {
  handle(
    channel: IpcChannel,
    listener: (event: IpcSenderEvent, payload: unknown) => Promise<unknown>,
  ): void;
}

/** 系统对话框适配端口（由主进程注入 Electron dialog 实现）。 */
export interface IpcExportPort {
  save(request: ExportSaveRequest): Promise<ExportSaveResponse>;
}

export interface IpcDialogPort {
  openFolder(request: DialogOpenFolderRequest): Promise<DialogOpenFolderResponse>;
  openFile(request: DialogOpenFileRequest): Promise<DialogOpenFileResponse>;
  saveFile(request: DialogSaveFileRequest): Promise<DialogSaveFileResponse>;
  message(request: DialogMessageRequest): Promise<DialogMessageResponse>;
  exportCss(request: ThemeExportCssRequest): Promise<ThemeExportCssResponse>;
  pickThemeFile?(): Promise<{ canceled: boolean; path?: string }>;
}

/** 窗口关闭拦截端口（由主进程管理真实 BrowserWindow 关闭）。 */
export interface IpcWindowPort {
  closeWindow(windowId: string): WindowCloseResponse;
  minimizeWindow?(windowId: string): boolean;
  toggleMaximizeWindow?(windowId: string): { applied: boolean; maximized: boolean };
  editCommand?(windowId: string, command: EditCommand): boolean;
  confirmCloseWindow(windowId: string, confirmed: boolean): AppConfirmCloseWindowResponse;
}

export interface RegisterIpcDeps {
  ipcMain: IpcRegistrar;
  services: AppServices;
  windows: WindowManager;
  ui: OpenUiPort;
  openService: OpenService;
  dialogs: IpcDialogPort;
  windowPort: IpcWindowPort;
  getAppInfo(): AppInfo;
  /** 打开受信任的项目外部链接（README / 仓库）。 */
  openExternal?(url: string): Promise<void>;
  /** 配置变更后重建应用菜单。 */
  onConfigChanged?: (settings: Settings) => void;
  exportPort?: IpcExportPort;
}

export interface IpcRegistration {
  dispose(): void;
}

const WELCOME_CONTEXT = {
  kind: 'workspace',
  workspacePath: null,
  filePath: null,
  allowedRoots: [],
} as const satisfies Omit<WindowContext, 'windowId'>;

interface TreeSubscription {
  pathKey: string;
  unsubscribe: () => void;
}

/**
 * 注册全部类型化 IPC handler：
 * 每个通道都经 createIpcHandler 校验 sender 与请求 schema，
 * 业务错误只返回 { code, params? }。
 */
export function registerIpcHandlers(deps: RegisterIpcDeps): IpcRegistration {
  const { services, windows, ui, openService } = deps;
  const approvedSavePaths = new Map<string, Set<string>>();
  const treeSubscriptions = new Map<string, TreeSubscription>();
  const trackedFileKeysByWindow = new Map<string, Set<string>>();
  const rendererSyncedWindows = new Set<string>();
  const lastLogAt = new Map<string, number>();

  const approveSavePath = (windowId: string, filePath: string): void => {
    let paths = approvedSavePaths.get(windowId);
    if (!paths) {
      paths = new Set<string>();
      approvedSavePaths.set(windowId, paths);
    }
    paths.add(pathKey(filePath));
  };

  const isSavePathApproved = (windowId: string, filePath: string): boolean =>
    approvedSavePaths.get(windowId)?.has(pathKey(filePath)) ?? false;

  const consumeSavePathApproval = (windowId: string, filePath: string): void => {
    const paths = approvedSavePaths.get(windowId);
    if (!paths) {
      return;
    }
    paths.delete(pathKey(filePath));
    if (paths.size === 0) {
      approvedSavePaths.delete(windowId);
    }
  };

  const handle = <TReq, TRes>(
    channel: IpcChannel,
    schema: ZodType<TReq>,
    handler: (req: TReq, sender: WindowContext) => Promise<TRes>,
  ): void => {
    deps.ipcMain.handle(channel, createIpcHandler(schema, handler));
  };

  const listProjectsWithExists = async (): Promise<ProjectWithExists[]> => {
    const projects = services.projects.list();
    return Promise.all(
      projects.map(async (project) => ({
        ...project,
        exists: await services.workspace.folderExists(project.path),
      })),
    );
  };

  const broadcastWorkspaceChanged = async (): Promise<void> => {
    const projects = await listProjectsWithExists();
    ui.broadcast(IPC_EVENTS.workspaceOnChanged, { projects });
  };

  const assertAllowedPath = (sender: WindowContext, rawPath: string): string => {
    const normalized = normalizePath(rawPath);
    const allowed = sender.allowedRoots.some((root) => isPathInside(root, normalized));
    if (!allowed) {
      throw new AppError('PATH_OUTSIDE_ALLOWED_ROOTS', { path: rawPath });
    }
    return normalized;
  };

  const diskStateForDraft = async (draft: RecoveryDraft): Promise<VersionCheck> => {
    if (draft.filePath === null) {
      return { exists: false };
    }
    try {
      return await services.files.checkVersion(draft.filePath);
    } catch (error) {
      services.logger.warn('Failed to check recovery draft disk state', error);
      return { exists: false };
    }
  };

  const releaseTreeSubscription = (windowId: string): void => {
    const subscription = treeSubscriptions.get(windowId);
    if (!subscription) {
      return;
    }
    subscription.unsubscribe();
    treeSubscriptions.delete(windowId);
  };

  const ensureTreeSubscription = (windowId: string, workspacePath: string): void => {
    const key = pathKey(workspacePath);
    const existing = treeSubscriptions.get(windowId);
    if (existing && existing.pathKey === key) {
      return;
    }
    existing?.unsubscribe();
    const unsubscribe = services.workspace.subscribe(workspacePath, () => {
      void broadcastWorkspaceChanged().catch((error: unknown) => {
        services.logger.warn('Failed to broadcast workspace change', error);
      });
    });
    treeSubscriptions.set(windowId, { pathKey: key, unsubscribe });
  };

  const untrackWindowFiles = (windowId: string): void => {
    trackedFileKeysByWindow.delete(windowId);
    services.fileWatcher.untrack(windowId);
  };

  const syncWindowFileTracking = async (windowId: string): Promise<void> => {
    const entries = services.openFiles.listByWindow(windowId);
    const desiredKeys = new Set(entries.map((entry) => pathKey(entry.filePath)));
    const previousKeys = trackedFileKeysByWindow.get(windowId);
    const sameSet =
      previousKeys !== undefined &&
      previousKeys.size === desiredKeys.size &&
      [...desiredKeys].every((key) => previousKeys.has(key));
    if (!sameSet) {
      services.fileWatcher.untrack(windowId);
      if (desiredKeys.size === 0) {
        trackedFileKeysByWindow.delete(windowId);
      } else {
        trackedFileKeysByWindow.set(windowId, desiredKeys);
      }
    }
    if (entries.length === 0) {
      return;
    }
    try {
      await services.fileWatcher.track(
        entries.map((entry) => ({
          filePath: entry.filePath,
          version: entry.version ?? null,
        })),
        windowId,
      );
    } catch (error) {
      services.logger.warn('Failed to track open file changes', error);
    }
  };

  const unsubscribeFileChange = services.onFileChange((event) => {
    const entry = services.openFiles.findByFile(event.filePath);
    if (!entry) {
      return;
    }
    try {
      ui.sendToWindow(entry.windowId, IPC_EVENTS.fileOnExternalChange, {
        filePath: normalizePath(entry.filePath),
        kind: event.kind,
      });
    } catch (error) {
      services.logger.warn('Failed to forward external file change', error);
    }
  });

  /* ------------------------------ app ------------------------------ */

  handle(IPC.appGetInfo, appGetInfoRequestSchema, async () => deps.getAppInfo());

  handle(IPC.appOpenExternal, appOpenExternalRequestSchema, async (request) => {
    if (!deps.openExternal) {
      throw new AppError('UNKNOWN_ERROR');
    }
    if (!isAllowedExternalUrl(request.url)) {
      throw new AppError('LINK_UNSUPPORTED', { href: request.url });
    }
    await deps.openExternal(request.url);
    return { opened: true as const };
  });

  handle(IPC.appOpenTarget, appOpenTargetRequestSchema, async (request, sender) => {
    if (request.choice === 'cancel') {
      return openService.handleOpenTargetRequest(request, sender.windowId);
    }
    const resolved = await openService.resolveOpenTarget(request.target.path);
    // detectKind 用于系统拖放等调用方无法预知路径类型的场景：以主进程解析结果为准。
    if (request.detectKind !== true && resolved.kind !== request.target.kind) {
      throw new AppError('INVALID_PAYLOAD');
    }
    const normalizedRequest = { ...request, target: resolved };
    return openService.handleOpenTargetRequest(normalizedRequest, sender.windowId);
  });

  handle(IPC.appRestoreDraft, appRestoreDraftRequestSchema, async (request, sender) => {
    const draft = await services.recovery.load(request.draftId);
    if (!draft) {
      throw new AppError('RECOVERY_INVALID');
    }
    return openService.handleRestoreDraftRequest(draft, request, sender.windowId);
  });

  handle(IPC.appNewWindow, appNewWindowRequestSchema, async (request) => {
    const createUntitled = request?.untitled === true;
    const kind = createUntitled
      ? 'single-file'
      : pickInitialWindowKind(services.config.get().pageMode);
    const created = ui.createWindow({
      kind,
      workspacePath: null,
      filePath: null,
      allowedRoots: [],
    });
    if (createUntitled) {
      ui.sendToWindow(created.windowId, IPC_EVENTS.appOnNewUntitled, {});
    }
    return created;
  });

  handle(IPC.appConfirmCloseWindow, appConfirmCloseWindowRequestSchema, async (request, sender) => {
    if (request.windowId !== sender.windowId) {
      throw new AppError('INVALID_PAYLOAD');
    }
    return deps.windowPort.confirmCloseWindow(request.windowId, request.confirmed);
  });

  handle(
    IPC.appConfirmRemoveProject,
    appConfirmRemoveProjectRequestSchema,
    async (request, sender) => {
      if (!request.confirmed) {
        return { removed: false };
      }
      const project = services.projects.list().find((item) => item.id === request.projectId);
      if (!project) {
        return { removed: false };
      }
      const bound = services.windows.findByWorkspace(project.path);
      if (bound && bound.id !== sender.windowId) {
        throw new AppError('INVALID_PAYLOAD');
      }
      const removed = services.projects.remove(project.id);
      if (!removed) {
        return { removed: false };
      }
      if (bound) {
        services.openFiles.releaseWindow(bound.id);
        untrackWindowFiles(bound.id);
        releaseTreeSubscription(bound.id);
        try {
          ui.replaceContext(bound.id, {
            ...WELCOME_CONTEXT,
            allowedRoots: [...WELCOME_CONTEXT.allowedRoots],
          });
        } catch (error) {
          services.logger.warn('Failed to reset window after project removal', error);
        }
      }
      await broadcastWorkspaceChanged();
      return { removed: true };
    },
  );

  /* ----------------------------- window ---------------------------- */

  handle(IPC.windowGetContext, windowGetContextRequestSchema, async (_request, sender) => ({
    ...sender,
    allowedRoots: [...sender.allowedRoots],
  }));

  handle(IPC.windowSyncDocuments, windowSyncDocumentsRequestSchema, async (request, sender) => {
    const record = services.windows.get(sender.windowId);
    if (!record) {
      throw new AppError('INVALID_PAYLOAD');
    }
    const isEmptySync =
      request.filePaths.length === 0 &&
      request.activeFilePath === null &&
      !request.hasLocalDocuments;
    if (
      isEmptySync &&
      request.initialState !== true &&
      !rendererSyncedWindows.has(sender.windowId)
    ) {
      // 新窗口可能在渲染层处理缓冲的打开请求前发出空同步（如重置中间态）；
      // 若主进程已预占文件，忽略这次空同步以免释放预占与注册表绑定。
      const provisioned =
        record.filePaths.length > 0 || services.openFiles.listByWindow(sender.windowId).length > 0;
      if (provisioned) {
        return { synced: true };
      }
      rendererSyncedWindows.add(sender.windowId);
    } else {
      // initialState 显式报告渲染层已完成初始处理（即使为空，如初始打开失败）必须生效。
      rendererSyncedWindows.add(sender.windowId);
    }
    const normalizedFiles: string[] = [];
    for (const rawPath of request.filePaths) {
      const normalized = normalizePath(rawPath);
      const existing = services.openFiles.findByFile(normalized);
      if (existing && existing.windowId !== sender.windowId) {
        throw new AppError('FILE_ALREADY_OPEN', { path: normalized });
      }
      const ownedBySender = existing?.windowId === sender.windowId;
      const withinAllowed = sender.allowedRoots.some((root) => isPathInside(root, normalized));
      if (!ownedBySender && !withinAllowed) {
        throw new AppError('PATH_OUTSIDE_ALLOWED_ROOTS', { path: rawPath });
      }
      if (!normalizedFiles.some((candidate) => pathKey(candidate) === pathKey(normalized))) {
        normalizedFiles.push(normalized);
      }
    }
    if (record.kind === 'single-file' && normalizedFiles.length > 1) {
      throw new AppError('INVALID_PAYLOAD');
    }
    const activeFilePath =
      request.activeFilePath === null ? null : normalizePath(request.activeFilePath);
    if (
      activeFilePath !== null &&
      !normalizedFiles.some((candidate) => pathKey(candidate) === pathKey(activeFilePath))
    ) {
      throw new AppError('INVALID_PAYLOAD');
    }

    const desiredKeys = new Set(normalizedFiles.map((candidate) => pathKey(candidate)));
    for (const entry of services.openFiles.listByWindow(sender.windowId)) {
      if (!desiredKeys.has(pathKey(entry.filePath))) {
        services.openFiles.release(sender.windowId, entry.tabId);
      }
    }
    for (const filePath of normalizedFiles) {
      const existing = services.openFiles.findByFile(filePath);
      if (existing) {
        if (existing.windowId !== sender.windowId) {
          throw new AppError('FILE_ALREADY_OPEN', { path: filePath });
        }
      } else {
        services.openFiles.claim({
          windowId: sender.windowId,
          tabId: fileTabId(filePath),
          filePath,
        });
      }
    }
    const ordered =
      activeFilePath === null
        ? normalizedFiles
        : [
            activeFilePath,
            ...normalizedFiles.filter(
              (candidate) => pathKey(candidate) !== pathKey(activeFilePath),
            ),
          ];
    services.windows.update(sender.windowId, {
      filePaths: ordered,
      activeFilePath,
      hasLocalDocuments: request.hasLocalDocuments,
    });
    await syncWindowFileTracking(sender.windowId);
    return { synced: true };
  });

  handle(IPC.windowClose, windowCloseRequestSchema, async (_request, sender) =>
    deps.windowPort.closeWindow(sender.windowId),
  );

  /* ----------------------------- config ---------------------------- */

  handle(IPC.configGet, configGetRequestSchema, async () => services.config.get());

  handle(IPC.configUpdate, configUpdateRequestSchema, async (patch) =>
    services.config.update(patch),
  );

  /* ---------------------------- workspace -------------------------- */

  handle(IPC.workspaceListProjects, workspaceListProjectsRequestSchema, async () =>
    listProjectsWithExists(),
  );

  handle(IPC.workspaceAddProject, workspaceAddProjectRequestSchema, async (request) => {
    const normalized = await services.workspace.validateFolder(request.folderPath);
    const project = services.projects.add(normalized);
    await broadcastWorkspaceChanged();
    return project;
  });

  handle(IPC.windowEditCommand, windowEditCommandRequestSchema, async (request, sender) => ({
    applied: deps.windowPort.editCommand?.(sender.windowId, request.command) ?? false,
  }));

  handle(IPC.windowMinimize, windowMinimizeRequestSchema, async (_request, sender) => ({
    applied: deps.windowPort.minimizeWindow?.(sender.windowId) ?? false,
  }));

  handle(
    IPC.windowToggleMaximize,
    windowToggleMaximizeRequestSchema,
    async (_request, sender) =>
      deps.windowPort.toggleMaximizeWindow?.(sender.windowId) ?? {
        applied: false,
        maximized: false,
      },
  );

  handle(
    IPC.workspaceRemoveProject,
    workspaceRemoveProjectRequestSchema,
    async (request, sender) => {
      const project = services.projects.list().find((item) => item.id === request.projectId);
      if (!project) {
        return { status: 'not-found' as const };
      }
      const bound = services.windows.findByWorkspace(project.path);
      if (bound) {
        if (bound.id !== sender.windowId) {
          // 跨窗口移除：委托绑定窗口对自己的未保存文档执行确认；调用窗口不重复提示。
          ui.sendToWindow(bound.id, IPC_EVENTS.workspaceOnRemoveRequest, {
            projectId: project.id,
            windowId: bound.id,
          });
        }
        return { status: 'needs-close' as const, windowId: bound.id };
      }
      const removed = services.projects.remove(project.id);
      if (!removed) {
        return { status: 'not-found' as const };
      }
      await broadcastWorkspaceChanged();
      return { status: 'removed' as const };
    },
  );

  handle(IPC.workspaceFindBinding, workspaceFindBindingRequestSchema, async (request) => {
    const normalized = normalizePath(request.workspacePath);
    const bound = services.windows.findByWorkspace(normalized);
    return { windowId: bound?.id ?? null };
  });

  handle(IPC.workspaceSwitch, workspaceSwitchRequestSchema, async (request, sender) => {
    const normalized = await services.workspace.validateFolder(request.workspacePath);
    // 同一个工作区最多只被一个窗口绑定：重复切换时聚焦已有窗口且不修改调用窗口状态。
    const bound = services.windows.findByWorkspace(normalized);
    if (bound) {
      if (bound.id !== sender.windowId) {
        ui.focusWindow(bound.id);
      }
      return { ...sender, allowedRoots: [...sender.allowedRoots] };
    }
    services.openFiles.releaseWindow(sender.windowId);
    untrackWindowFiles(sender.windowId);
    releaseTreeSubscription(sender.windowId);
    const updated = ui.replaceContext(sender.windowId, {
      kind: 'workspace',
      workspacePath: normalized,
      filePath: null,
      allowedRoots: [normalized],
    });
    if (!services.projects.findByPath(normalized)) {
      services.projects.add(normalized);
      await broadcastWorkspaceChanged();
    }
    return updated;
  });

  handle(IPC.workspaceGetTree, workspaceGetTreeRequestSchema, async (request, sender) => {
    const normalized = normalizePath(request.workspacePath);
    if (
      sender.workspacePath === null ||
      pathKey(sender.workspacePath) !== pathKey(normalized) ||
      !sender.allowedRoots.some((root) => isPathInside(root, normalized))
    ) {
      throw new AppError('PATH_OUTSIDE_ALLOWED_ROOTS', { path: request.workspacePath });
    }
    ensureTreeSubscription(sender.windowId, normalized);
    return services.workspace.getTree(normalized);
  });

  handle(IPC.workspaceSearch, workspaceSearchRequestSchema, async (request, sender) => {
    const normalized = normalizePath(request.workspacePath);
    if (
      sender.workspacePath === null ||
      pathKey(sender.workspacePath) !== pathKey(normalized) ||
      !sender.allowedRoots.some((root) => isPathInside(root, normalized))
    ) {
      throw new AppError('PATH_OUTSIDE_ALLOWED_ROOTS', { path: request.workspacePath });
    }
    return searchWorkspace({
      root: normalized,
      query: request.query,
      ...(request.caseSensitive === undefined ? {} : { caseSensitive: request.caseSensitive }),
      ...(request.wholeWord === undefined ? {} : { wholeWord: request.wholeWord }),
      ...(request.regex === undefined ? {} : { regex: request.regex }),
    });
  });

  /* ------------------------------ file ----------------------------- */

  handle(IPC.fileRead, fileReadRequestSchema, async (request, sender) => {
    const normalized = assertAllowedPath(sender, request.filePath);
    const existing = services.openFiles.findByFile(normalized);
    if (existing && existing.windowId !== sender.windowId) {
      throw new AppError('FILE_ALREADY_OPEN', { path: normalized });
    }
    const result = await services.files.read(normalized);
    if (!existing) {
      services.openFiles.claim({
        windowId: sender.windowId,
        tabId: fileTabId(normalized),
        filePath: normalized,
        version: result.version,
      });
    } else {
      services.openFiles.markSaved(normalized, result.version);
    }
    await syncWindowFileTracking(sender.windowId);
    return result;
  });

  handle(IPC.fileSave, fileSaveRequestSchema, async (request, sender) => {
    const normalized = normalizePath(request.filePath);
    const existing = services.openFiles.findByFile(normalized);
    if (existing && existing.windowId !== sender.windowId) {
      throw new AppError('FILE_ALREADY_OPEN', { path: normalized });
    }
    const record = services.windows.get(sender.windowId);
    const isOpenTabInSender =
      existing !== undefined &&
      record !== undefined &&
      record.filePaths.some((candidate) => pathKey(candidate) === pathKey(normalized));
    if (existing && !isOpenTabInSender) {
      throw new AppError('FILE_ALREADY_OPEN', { path: normalized });
    }
    if (!existing && !sender.allowedRoots.some((root) => isPathInside(root, normalized))) {
      throw new AppError('PATH_OUTSIDE_ALLOWED_ROOTS', { path: request.filePath });
    }
    const outcome = await services.files.save({
      filePath: normalized,
      text: request.text,
      encoding: request.encoding,
      eol: request.eol,
      baseline: request.baseline,
      ...(request.overwrite === undefined ? {} : { overwrite: request.overwrite }),
      ...(request.recreate === undefined ? {} : { recreate: request.recreate }),
    });
    if (outcome.status === 'saved') {
      if (!existing) {
        services.openFiles.claim({
          windowId: sender.windowId,
          tabId: fileTabId(normalized),
          filePath: normalized,
          version: outcome.version,
        });
      } else {
        services.openFiles.markSaved(normalized, outcome.version);
      }
      services.fileWatcher.markSaved(normalized, outcome.version);
      await syncWindowFileTracking(sender.windowId);
    }
    return outcome;
  });

  handle(IPC.fileSaveAs, fileSaveAsRequestSchema, async (request, sender) => {
    const normalized = normalizePath(request.filePath);
    const withinAllowed = sender.allowedRoots.some((root) => isPathInside(root, normalized));
    if (!withinAllowed && !isSavePathApproved(sender.windowId, normalized)) {
      throw new AppError('PATH_OUTSIDE_ALLOWED_ROOTS', { path: normalized });
    }
    let activeEntry;
    if (request.sourceFilePath === undefined) {
      // 兼容未携带来源信息的旧调用：按当前活动文件推断被另存的标签。
      if (sender.filePath !== null) {
        const candidate = services.openFiles.findByFile(sender.filePath);
        if (candidate && candidate.windowId === sender.windowId) {
          activeEntry = candidate;
        }
      }
    } else if (request.sourceFilePath !== null) {
      const source = services.openFiles.findByFile(normalizePath(request.sourceFilePath));
      if (source && source.windowId === sender.windowId) {
        activeEntry = source;
      }
    }
    const destinationOwner = services.openFiles.findByFile(normalized);
    const ownedBySourceTab =
      destinationOwner !== undefined &&
      activeEntry !== undefined &&
      destinationOwner.windowId === activeEntry.windowId &&
      destinationOwner.tabId === activeEntry.tabId;
    if (destinationOwner && !ownedBySourceTab) {
      throw new AppError('FILE_ALREADY_OPEN', { path: normalized });
    }
    const outcome = await services.files.save({
      filePath: normalized,
      text: request.text,
      encoding: request.encoding,
      eol: request.eol,
      baseline: { exists: false },
      overwrite: true,
      recreate: true,
    });
    if (outcome.status === 'saved') {
      consumeSavePathApproval(sender.windowId, normalized);
      if (activeEntry) {
        services.openFiles.rebind(activeEntry.windowId, activeEntry.tabId, normalized);
        services.openFiles.markSaved(normalized, outcome.version);
      } else {
        services.openFiles.claim({
          windowId: sender.windowId,
          tabId: fileTabId(normalized),
          filePath: normalized,
          version: outcome.version,
        });
      }
      services.fileWatcher.markSaved(normalized, outcome.version);
      const record = services.windows.get(sender.windowId);
      if (record) {
        let nextFilePaths = [...record.filePaths];
        if (record.kind === 'single-file') {
          nextFilePaths = [normalized];
        } else if (activeEntry) {
          const sourceKey = pathKey(activeEntry.filePath);
          const replaced = nextFilePaths.map((candidate) =>
            pathKey(candidate) === sourceKey ? normalized : candidate,
          );
          nextFilePaths = replaced.some((candidate) => pathKey(candidate) === pathKey(normalized))
            ? replaced
            : [...replaced, normalized];
        } else if (!nextFilePaths.some((candidate) => pathKey(candidate) === pathKey(normalized))) {
          nextFilePaths = [...nextFilePaths, normalized];
        }
        const savedFolder = parentFolder(normalized);
        const hasSavedFolderRoot = record.allowedRoots.some(
          (root) => pathKey(root) === pathKey(savedFolder),
        );
        const allowedRoots =
          record.kind === 'single-file'
            ? [savedFolder]
            : hasSavedFolderRoot
              ? record.allowedRoots
              : [...record.allowedRoots, savedFolder];
        const allowedRootsChanged =
          record.kind === 'single-file' ||
          !hasSavedFolderRoot ||
          record.allowedRoots.length !== allowedRoots.length;
        let nextActiveFilePath = record.activeFilePath;
        if (record.kind === 'single-file') {
          nextActiveFilePath = normalized;
        } else if (
          activeEntry &&
          record.activeFilePath !== undefined &&
          record.activeFilePath !== null &&
          pathKey(record.activeFilePath) === pathKey(activeEntry.filePath)
        ) {
          nextActiveFilePath = normalized;
        }
        services.windows.update(sender.windowId, {
          filePaths: nextFilePaths,
          allowedRoots,
          hasLocalDocuments: true,
          ...(nextActiveFilePath === undefined ? {} : { activeFilePath: nextActiveFilePath }),
        });
        if (allowedRootsChanged) {
          try {
            ui.updateContext(sender.windowId, { allowedRoots });
          } catch (error) {
            services.logger.warn('Failed to emit context change after Save As', error);
          }
        }
      }
      await syncWindowFileTracking(sender.windowId);
    }
    return outcome;
  });

  handle(IPC.fileCheckVersion, fileCheckVersionRequestSchema, async (request, sender) => {
    const normalized = assertAllowedPath(sender, request.filePath);
    return services.files.checkVersion(normalized);
  });

  /* ----------------------------- dialog ---------------------------- */

  handle(IPC.dialogOpenFolder, dialogOpenFolderRequestSchema, async (request) =>
    deps.dialogs.openFolder(request),
  );

  handle(IPC.dialogOpenFile, dialogOpenFileRequestSchema, async (request) =>
    deps.dialogs.openFile(request),
  );

  handle(IPC.dialogSaveFile, dialogSaveFileRequestSchema, async (request, sender) => {
    const result = await deps.dialogs.saveFile(request);
    if (!result.canceled) {
      approveSavePath(sender.windowId, result.path);
    }
    return result;
  });

  handle(IPC.dialogMessage, dialogMessageRequestSchema, async (request) =>
    deps.dialogs.message(request),
  );

  /* ----------------------------- theme ----------------------------- */

  handle(IPC.themeExportCss, themeExportCssRequestSchema, async (request) =>
    deps.dialogs.exportCss(request),
  );

  handle(IPC.themeList, themeListRequestSchema, async () => services.themes.list());

  handle(IPC.themeImport, themeImportRequestSchema, async () => {
    if (!deps.dialogs.pickThemeFile) {
      throw new AppError('UNKNOWN_ERROR');
    }
    const picked = await deps.dialogs.pickThemeFile();
    if (picked.canceled || picked.path === undefined) {
      return { canceled: true as const };
    }
    return { canceled: false as const, theme: services.themes.importFromPath(picked.path) };
  });

  handle(IPC.pluginGetState, pluginGetStateRequestSchema, async () => services.plugins.get());
  handle(IPC.pluginSetBuiltinEnabled, pluginSetBuiltinEnabledRequestSchema, async (request) =>
    services.plugins.setBuiltinEnabled(request.id, request.enabled),
  );
  handle(IPC.pluginSetInstalledEnabled, pluginSetInstalledEnabledRequestSchema, async (request) =>
    services.plugins.setInstalledEnabled(request.id, request.enabled),
  );
  handle(IPC.pluginSetSource, pluginSetSourceRequestSchema, async (request) => {
    if (request.remember === true) {
      services.config.update({ pluginDownloadSource: request.sourceId });
    }
    return { sourceId: request.sourceId };
  });

  handle(IPC.pluginGetModules, pluginGetModulesRequestSchema, async () =>
    services.pluginService.listModules(),
  );

  handle(IPC.pluginListCatalog, pluginListCatalogRequestSchema, async (request) =>
    services.pluginService.listCatalog(request.sourceId),
  );
  handle(IPC.pluginInstall, pluginInstallRequestSchema, async (request) =>
    services.pluginService.install(request),
  );
  handle(IPC.pluginUninstall, pluginUninstallRequestSchema, async (request) =>
    services.pluginService.uninstall(request.id),
  );

  handle(IPC.exportSave, exportSaveRequestSchema, async (request) => {
    if (!deps.exportPort) {
      throw new AppError('UNKNOWN_ERROR');
    }
    return deps.exportPort.save(request);
  });

  handle(IPC.exportReadAsset, exportReadAssetRequestSchema, async (request, sender) => {
    const asset = await loadAsset(request.url, sender.allowedRoots);
    if (!asset || asset.body.byteLength > EXPORT_ASSET_MAX_BYTES) {
      return { dataUrl: null };
    }
    return {
      dataUrl: `data:${asset.mimeType};base64,${Buffer.from(asset.body).toString('base64')}`,
    };
  });

  handle(IPC.themeRemove, themeRemoveRequestSchema, async (request) => {
    services.themes.remove(request.id);
    if (services.config.get().theme === request.id) {
      services.config.update({ theme: 'light' });
    }
    return { removed: true };
  });

  /* ---------------------------- recovery --------------------------- */

  handle(IPC.recoveryList, recoveryListRequestSchema, async () => {
    const drafts = await services.recovery.list();
    return Promise.all(
      drafts.map(async (draft) => {
        const disk = await diskStateForDraft(draft);
        return {
          id: draft.id,
          title: draft.title,
          filePath: draft.filePath,
          updatedAt: draft.updatedAt,
          state: classifyRecovery(draft, disk),
        };
      }),
    );
  });

  handle(IPC.recoveryLoad, recoveryLoadRequestSchema, async (request) => {
    const draft = await services.recovery.load(request.id);
    if (!draft) {
      throw new AppError('RECOVERY_INVALID');
    }
    const disk = await diskStateForDraft(draft);
    const state = classifyRecovery(draft, disk);
    return disk.exists ? { draft, state, currentVersion: disk.version } : { draft, state };
  });

  handle(IPC.recoveryDiscard, recoveryDiscardRequestSchema, async (request) => {
    const existing = await services.recovery.load(request.id);
    if (!existing) {
      return { discarded: false };
    }
    await services.recovery.discard(request.id);
    return { discarded: true };
  });

  handle(IPC.recoveryWriteDraft, recoveryWriteDraftRequestSchema, async (draft) => {
    await services.recovery.write(draft);
    return { written: true };
  });

  handle(IPC.recoveryClearDraft, recoveryClearDraftRequestSchema, async (request) => {
    const existing = await services.recovery.load(request.id);
    if (!existing) {
      return { cleared: false };
    }
    await services.recovery.discard(request.id);
    return { cleared: true };
  });

  /* ------------------------------- log ----------------------------- */

  handle(IPC.logWrite, logWriteRequestSchema, async (request, sender) => {
    const now = Date.now();
    const last = lastLogAt.get(sender.windowId) ?? 0;
    if (now - last < LOG_WRITE_THROTTLE_MS) {
      return { logged: false };
    }
    lastLogAt.set(sender.windowId, now);
    const write = services.logger[request.level];
    write(request.message, request.detail);
    return { logged: true };
  });

  /* --------------------------- side effects ------------------------ */

  const unsubscribeConfig = services.config.onChange((settings) => {
    try {
      ui.broadcast(IPC_EVENTS.configOnChanged, settings);
    } catch (error) {
      services.logger.warn('Failed to broadcast config change', error);
    }
    try {
      deps.onConfigChanged?.(settings);
    } catch (error) {
      services.logger.warn('Failed to rebuild menu after config change', error);
    }
  });

  const unsubscribeClosed = windows.onClosed((windowId) => {
    releaseTreeSubscription(windowId);
    rendererSyncedWindows.delete(windowId);
    lastLogAt.delete(windowId);
    approvedSavePaths.delete(windowId);
    services.openFiles.releaseWindow(windowId);
    untrackWindowFiles(windowId);
  });

  return {
    dispose(): void {
      unsubscribeFileChange();
      unsubscribeConfig();
      unsubscribeClosed();
      for (const subscription of treeSubscriptions.values()) {
        subscription.unsubscribe();
      }
      treeSubscriptions.clear();
      approvedSavePaths.clear();
      trackedFileKeysByWindow.clear();
      rendererSyncedWindows.clear();
      lastLogAt.clear();
      void services.fileWatcher.close();
      void services.workspace.stopAll();
    },
  };
}
