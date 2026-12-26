import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  protocol,
  screen,
  shell,
  type OpenDialogOptions,
  type SaveDialogOptions,
} from 'electron';
import Store from 'electron-store';
import path from 'node:path';
import { APP_NAME, MARKDOWN_EXTENSION } from '../shared/constants/app';
import { IPC_EVENTS, type IpcEventChannel } from '../shared/constants/ipc';
import { ASSET_PROTOCOL } from '../shared/constants/markdown';
import { PLUGIN_ASSET_PROTOCOL } from '../shared/constants/plugin';
import { STORAGE_FILE_NAMES } from '../shared/constants/storage';
import { WINDOW_DEFAULT_SIZE, WINDOW_STATE_SAVE_DEBOUNCE_MS } from '../shared/constants/window';
import { AppError, ERROR_MESSAGE_KEYS } from '../shared/errors';
import type {
  AppInfo,
  DialogMessageRequest,
  DialogMessageResponse,
  DialogOpenFileRequest,
  DialogOpenFileResponse,
  DialogOpenFolderRequest,
  DialogOpenFolderResponse,
  DialogPickResult,
  DialogSaveFileRequest,
  DialogSaveFileResponse,
  ThemeExportCssRequest,
  ThemeExportCssResponse,
} from '../shared/schemas/ipc';
import type { OpenTarget, Settings, WindowContext, WindowKind } from '../shared/types';
import { createAppServices, type AppServices } from './app-services';
import type { KeyValueStore } from './config/store';
import { atomicWriteFile } from './files/atomic-write';
import { setMainLanguage, getMainT } from './i18n/instance';
import { bindIpcSender, configureIpcGuards, unbindIpcSender } from './ipc/guards';
import {
  registerIpcHandlers,
  type IpcDialogPort,
  type IpcExportPort,
  type IpcRegistrar,
  type IpcWindowPort,
} from './ipc/register';
import { buildPdfWindowOptions, generatePdfFromHtml } from './export/pdf';
import { createExportService } from './export/service';
import { buildMenuTemplate } from './menu/template';
import { extractOpenPath } from './open/argv';
import { pickInitialWindowKind } from './open/coordinator';
import {
  createOpenService,
  type OpenService,
  type OpenUiMessage,
  type OpenUiPort,
} from './open/service';
import { normalizePath } from './platform/path';
import { loadAsset } from './protocol/asset';
import { handlePluginRequest } from './plugins/protocol';
import { applyNativeTheme } from './theme/native';
import { clampWindowBounds, createWindowStateStore } from './window/state';
import { createSessionStore } from './session/store';
import { createSessionRecorder } from './session/recorder';
import { restoreSessionWindows } from './session/restore';
import { resolveUserDataDir } from './user-data';
import { resolveAppIconPath } from './window/icon';
import {
  createWindowManager,
  type BrowserWindowLike,
  type WindowManager,
  type WebContentsLike,
} from './window/manager';

interface ActiveRuntime {
  openPath(rawPath: string): Promise<void>;
  focusAnyWindow(): void;
  onBeforeQuit(event: { preventDefault(): void }): void;
  activate(): void;
}

const OPEN_PATH_OPTIONS = {
  appPath: app.getAppPath(),
  mainEntryPaths: [
    path.join(import.meta.dirname, 'index.js'),
    path.join(import.meta.dirname, 'index.cjs'),
  ],
};

const pendingOpenPaths: string[] = [];
let activeRuntime: ActiveRuntime | null = null;

// 自定义资源协议必须在 app ready 之前注册特权。
protocol.registerSchemesAsPrivileged([
  {
    scheme: ASSET_PROTOCOL,
    privileges: { standard: true, secure: true, stream: true },
  },
  {
    scheme: PLUGIN_ASSET_PROTOCOL,
    privileges: { standard: true, secure: true, corsEnabled: true, supportFetchAPI: true },
  },
]);

function createElectronStoreAdapter(name: string): KeyValueStore {
  const store = new Store({ name });
  return {
    get(key: string): unknown {
      return store.get(key);
    },
    set(key: string, value: unknown): void {
      store.set(key, value);
    },
  };
}

function markdownFileFilters() {
  return [
    {
      name: getMainT('dialog.markdownFilter'),
      extensions: [MARKDOWN_EXTENSION.slice(1)],
    },
  ];
}

function createDialogPort(): IpcDialogPort {
  const pickResult = (canceled: boolean, pickedPath?: string): DialogPickResult => {
    if (canceled || pickedPath === undefined) {
      return { canceled: true };
    }
    return { canceled: false, path: pickedPath };
  };

  return {
    async openFolder(request: DialogOpenFolderRequest): Promise<DialogOpenFolderResponse> {
      const defaultPath = request?.defaultPath;
      const options: OpenDialogOptions = {
        properties: ['openDirectory'],
        ...(defaultPath === undefined ? {} : { defaultPath }),
      };
      const result = await dialog.showOpenDialog(options);
      return pickResult(result.canceled, result.filePaths[0]);
    },

    async openFile(request: DialogOpenFileRequest): Promise<DialogOpenFileResponse> {
      const defaultPath = request?.defaultPath;
      const options: OpenDialogOptions = {
        properties: ['openFile'],
        filters: markdownFileFilters(),
        ...(defaultPath === undefined ? {} : { defaultPath }),
      };
      const result = await dialog.showOpenDialog(options);
      return pickResult(result.canceled, result.filePaths[0]);
    },

    async saveFile(request: DialogSaveFileRequest): Promise<DialogSaveFileResponse> {
      const defaultPath = request?.defaultPath ?? request?.suggestedName;
      const options: SaveDialogOptions = {
        filters: markdownFileFilters(),
        ...(defaultPath === undefined ? {} : { defaultPath }),
      };
      const result = await dialog.showSaveDialog(options);
      return pickResult(result.canceled, result.filePath);
    },

    async message(request: DialogMessageRequest): Promise<DialogMessageResponse> {
      const buttons = request.confirm
        ? [getMainT('common.confirm'), getMainT('common.cancel')]
        : [getMainT('common.ok')];
      const result = await dialog.showMessageBox({
        type: request.type,
        message: getMainT(request.messageKey, request.params),
        buttons,
        ...(request.confirm ? { defaultId: 0, cancelId: 1 } : {}),
      });
      return { confirmed: result.response === 0 };
    },

    async pickThemeFile(): Promise<{ canceled: boolean; path?: string }> {
      const result = await dialog.showOpenDialog({
        properties: ['openFile'],
        filters: [{ name: getMainT('dialog.cssFilter'), extensions: ['css'] }],
      });
      if (result.canceled || result.filePaths[0] === undefined) {
        return { canceled: true };
      }
      return { canceled: false, path: result.filePaths[0] };
    },

    async exportCss(request: ThemeExportCssRequest): Promise<ThemeExportCssResponse> {
      const defaultPath = request.defaultPath ?? request.suggestedName;
      const options: SaveDialogOptions = {
        title: getMainT('dialog.cssFilter'),
        filters: [{ name: getMainT('dialog.cssFilter'), extensions: ['css'] }],
        ...(defaultPath === undefined ? {} : { defaultPath }),
      };
      const result = await dialog.showSaveDialog(options);
      if (result.canceled || result.filePath === undefined) {
        return { canceled: true };
      }
      await atomicWriteFile(result.filePath, Buffer.from(request.css, 'utf8'));
      return { canceled: false, path: result.filePath };
    },
  };
}

async function bootstrap(): Promise<void> {
  const services: AppServices = createAppServices({
    userDataPath: app.getPath('userData'),
    appVersion: app.getVersion(),
    configStore: createElectronStoreAdapter(STORAGE_FILE_NAMES.settings),
    projectStore: createElectronStoreAdapter(STORAGE_FILE_NAMES.projects),
  });
  const windowStateStore = createWindowStateStore(
    createElectronStoreAdapter(STORAGE_FILE_NAMES.windowState),
    {
      onError: (error) => {
        services.logger.warn('Failed to read window state', error);
      },
    },
  );
  const initialSettings = services.config.get();
  const initialCustomTheme = initialSettings.theme.startsWith('custom:')
    ? services.themes.list().find((theme) => theme.id === initialSettings.theme)
    : undefined;
  const sessionStore = createSessionStore({
    directory: app.getPath('userData'),
    onError: (error: unknown) => services.logger.warn('Failed to read session state', error),
  });
  applyNativeTheme(nativeTheme, initialSettings.theme, initialCustomTheme?.appearance);

  protocol.handle(PLUGIN_ASSET_PROTOCOL, async (request) =>
    handlePluginRequest(request, path.join(app.getPath('userData'), 'plugins')),
  );

  protocol.handle(ASSET_PROTOCOL, async (request) => {
    const asset = await loadAsset(request.url, services.windows.allAllowedRoots());
    if (!asset) {
      return new Response(null, { status: 404 });
    }
    return new Response(asset.body as unknown as BodyInit, {
      headers: {
        'content-type': asset.mimeType,
        'cache-control': 'no-cache',
      },
    });
  });

  // 记录工厂同步创建的真实 BrowserWindow，以便绑定 sender、关闭拦截与事件发送。
  const createdQueue: BrowserWindow[] = [];
  const browserWindows = new Map<string, BrowserWindow>();
  const windowsAllowClose = new Set<string>();
  const closingPrompts = new Set<string>();
  const loadedWindows = new Set<string>();
  const pendingEvents = new Map<string, Array<{ event: IpcEventChannel; payload: unknown }>>();
  let quitting = false;
  let quitQueue: string[] = [];
  let quitAwaitingWindowId: string | null = null;

  const resetQuitState = (): void => {
    quitting = false;
    quitQueue = [];
    quitAwaitingWindowId = null;
  };

  // 先声明后赋值，供 WindowManager 的依赖闭包引用。
  const windowManagerDeps = {
    createWindow: (options: ConstructorParameters<typeof BrowserWindow>[0]): BrowserWindowLike => {
      const browserWindow = new BrowserWindow(options);
      createdQueue.push(browserWindow);
      return browserWindow;
    },
    registry: services.windows,
    preloadPath: path.join(import.meta.dirname, '../preload/index.cjs'),
    appIconPath: resolveAppIconPath({
      appPath: app.getAppPath(),
      isPackaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
    }),
    loadUrl: (webContents: WebContentsLike, url: string): Promise<void> => {
      const owner = createdQueue.find((candidate) => candidate.webContents === webContents);
      if (!owner) {
        return Promise.resolve();
      }
      return owner.loadURL(url);
    },
    isPackaged: app.isPackaged,
    resolveInitialWindowState: (kind: WindowKind) => {
      const workAreas = screen.getAllDisplays().map((display) => display.workArea);
      const primary = screen.getPrimaryDisplay().workArea;
      const stored = windowStateStore.load(kind);
      const fallback = {
        x: Math.round(primary.x + Math.max(0, (primary.width - WINDOW_DEFAULT_SIZE.width) / 2)),
        y: Math.round(primary.y + Math.max(0, (primary.height - WINDOW_DEFAULT_SIZE.height) / 2)),
        width: WINDOW_DEFAULT_SIZE.width,
        height: WINDOW_DEFAULT_SIZE.height,
      };
      const bounds = clampWindowBounds(stored ?? fallback, workAreas);
      return { bounds, maximized: stored?.maximized ?? false };
    },
    onClosed: (windowId: string): void => {
      browserWindows.delete(windowId);
      unbindIpcSender(windowId);
      windowsAllowClose.delete(windowId);
      closingPrompts.delete(windowId);
      loadedWindows.delete(windowId);
      pendingEvents.delete(windowId);
      services.openFiles.releaseWindow(windowId);
      handleQuitWindowClosed(windowId);
    },
  };
  const windowManager: WindowManager = createWindowManager(windowManagerDeps);
  const sessionRecorder = createSessionRecorder({
    store: sessionStore,
    registry: services.windows,
  });

  function flushPendingEvents(windowId: string): void {
    const queued = pendingEvents.get(windowId);
    if (!queued || queued.length === 0) {
      return;
    }
    pendingEvents.delete(windowId);
    for (const item of queued) {
      try {
        windowManager.sendToWindow(windowId, item.event, item.payload);
      } catch (error) {
        services.logger.warn('Failed to deliver queued window event', error);
      }
    }
  }

  function sendToWindow(windowId: string, event: IpcEventChannel, payload: unknown): void {
    const browserWindow = browserWindows.get(windowId);
    if (browserWindow && !browserWindow.isDestroyed() && !loadedWindows.has(windowId)) {
      let queue = pendingEvents.get(windowId);
      if (!queue) {
        queue = [];
        pendingEvents.set(windowId, queue);
      }
      queue.push({ event, payload });
      return;
    }
    windowManager.sendToWindow(windowId, event, payload);
  }

  function attachCloseHandler(windowId: string, browserWindow: BrowserWindow): void {
    browserWindow.on('close', (event) => {
      if (windowsAllowClose.has(windowId)) {
        windowsAllowClose.delete(windowId);
        return;
      }
      event.preventDefault();
      if (closingPrompts.has(windowId)) {
        return;
      }
      closingPrompts.add(windowId);
      try {
        sendToWindow(windowId, IPC_EVENTS.windowOnCloseRequest, { windowId });
      } catch (error) {
        closingPrompts.delete(windowId);
        services.logger.warn('Failed to send window close request', error);
      }
    });
  }

  function createManagedWindow(context: Omit<WindowContext, 'windowId'>): WindowContext {
    const created = windowManager.create(context);
    const browserWindow = createdQueue.pop();
    if (browserWindow) {
      browserWindows.set(created.windowId, browserWindow);
      bindIpcSender(created.windowId, browserWindow.webContents.id);
      attachCloseHandler(created.windowId, browserWindow);

      const windowKind = context.kind;
      let windowStateTimer: ReturnType<typeof setTimeout> | null = null;
      const persistWindowState = (): void => {
        if (browserWindow.isDestroyed()) {
          return;
        }
        const maximized = browserWindow.isMaximized();
        const rect = maximized ? browserWindow.getNormalBounds() : browserWindow.getBounds();
        windowStateStore.save(windowKind, {
          x: Math.round(rect.x),
          y: Math.round(rect.y),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          maximized,
        });
      };
      const scheduleWindowStateSave = (): void => {
        if (windowStateTimer !== null) {
          clearTimeout(windowStateTimer);
        }
        windowStateTimer = setTimeout(() => {
          windowStateTimer = null;
          if (!browserWindow.isDestroyed() && !browserWindow.isMinimized()) {
            persistWindowState();
          }
        }, WINDOW_STATE_SAVE_DEBOUNCE_MS);
      };
      browserWindow.on('resize', scheduleWindowStateSave);
      browserWindow.on('move', scheduleWindowStateSave);
      browserWindow.on('maximize', scheduleWindowStateSave);
      browserWindow.on('unmaximize', scheduleWindowStateSave);
      browserWindow.on('close', () => {
        if (windowStateTimer !== null) {
          clearTimeout(windowStateTimer);
          windowStateTimer = null;
        }
        if (!browserWindow.isDestroyed()) {
          persistWindowState();
        }
      });
      browserWindow.on('closed', () => {
        if (windowStateTimer !== null) {
          clearTimeout(windowStateTimer);
          windowStateTimer = null;
        }
      });
      // 窗口以 show:false 创建以避免白屏，首帧就绪后显示；加载完成兜底确保窗口不会永久隐藏。
      browserWindow.once('ready-to-show', () => {
        if (!browserWindow.isDestroyed()) {
          browserWindow.show();
        }
      });
      browserWindow.webContents.once('did-finish-load', () => {
        if (!browserWindow.isDestroyed() && !browserWindow.isVisible()) {
          browserWindow.show();
        }
        if (browserWindows.get(created.windowId) !== browserWindow) {
          return;
        }
        loadedWindows.add(created.windowId);
        flushPendingEvents(created.windowId);
      });
    }
    return created;
  }

  /** 退出时按顺序逐个窗口请求未保存确认，任一取消即中止整个退出。 */
  function requestNextQuitClose(): void {
    if (!quitting || quitAwaitingWindowId !== null) {
      return;
    }
    while (quitQueue.length > 0) {
      const nextId = quitQueue.shift();
      if (nextId === undefined || !browserWindows.has(nextId)) {
        continue;
      }
      quitAwaitingWindowId = nextId;
      if (closingPrompts.has(nextId)) {
        return;
      }
      closingPrompts.add(nextId);
      try {
        sendToWindow(nextId, IPC_EVENTS.windowOnCloseRequest, { windowId: nextId });
        return;
      } catch (error) {
        closingPrompts.delete(nextId);
        quitAwaitingWindowId = null;
        services.logger.warn('Failed to request window close during quit', error);
      }
    }
    resetQuitState();
  }

  function handleQuitWindowClosed(windowId: string): void {
    if (!quitting) {
      return;
    }
    quitQueue = quitQueue.filter((id) => id !== windowId);
    if (quitAwaitingWindowId === windowId) {
      quitAwaitingWindowId = null;
    }
    requestNextQuitClose();
  }

  const uiPort: OpenUiPort = {
    createWindow: (context) => createManagedWindow(context),
    updateContext: (windowId, patch) => windowManager.updateContext(windowId, patch),
    replaceContext: (windowId, patch) => {
      windowManager.setOpenFiles(windowId, []);
      const context = windowManager.updateContext(windowId, patch);
      services.windows.update(windowId, { hasLocalDocuments: false });
      return context;
    },
    focusWindow: (windowId) => windowManager.setFocused(windowId),
    sendToWindow: (windowId, event, payload) => {
      sendToWindow(windowId, event, payload);
    },
    broadcast: (event, payload) => {
      for (const context of windowManager.list()) {
        try {
          sendToWindow(context.windowId, event, payload);
        } catch (error) {
          services.logger.warn('Failed to broadcast event to window', error);
        }
      }
    },
    showMessage: async (message: OpenUiMessage) => {
      await dialog.showMessageBox({
        type: message.type,
        message: getMainT(message.messageKey, message.params),
        buttons: [getMainT('common.ok')],
      });
    },
    // 渲染进程在调用当前窗口打开前已执行交互式未保存确认；主进程保留该闸门。
    confirmReplaceContent: () => true,
  };

  const openService: OpenService = createOpenService({
    registry: services.windows,
    config: services.config,
    projects: services.projects,
    workspace: services.workspace,
    openFiles: services.openFiles,
    ui: uiPort,
  });

  function confirmCloseWindow(windowId: string, confirmed: boolean): { closed: boolean } {
    if (!confirmed) {
      closingPrompts.delete(windowId);
      if (quitting) {
        resetQuitState();
      }
      return { closed: false };
    }
    const browserWindow = browserWindows.get(windowId);
    if (!browserWindow) {
      closingPrompts.delete(windowId);
      if (quitting && quitAwaitingWindowId === windowId) {
        quitAwaitingWindowId = null;
        requestNextQuitClose();
      }
      return { closed: false };
    }
    closingPrompts.delete(windowId);
    windowsAllowClose.add(windowId);
    windowManager.close(windowId);
    return { closed: true };
  }

  const windowPort: IpcWindowPort = {
    editCommand(windowId, command) {
      const browserWindow = browserWindows.get(windowId);
      if (!browserWindow || browserWindow.isDestroyed()) {
        return false;
      }
      const contents = browserWindow.webContents;
      switch (command) {
        case 'undo':
          contents.undo();
          return true;
        case 'redo':
          contents.redo();
          return true;
        case 'cut':
          contents.cut();
          return true;
        case 'copy':
          contents.copy();
          return true;
        case 'paste':
          contents.paste();
          return true;
        case 'selectAll':
          contents.selectAll();
          return true;
        default:
          return false;
      }
    },
    minimizeWindow(windowId) {
      const browserWindow = browserWindows.get(windowId);
      if (!browserWindow || browserWindow.isDestroyed()) return false;
      browserWindow.minimize();
      return true;
    },
    toggleMaximizeWindow(windowId) {
      const browserWindow = browserWindows.get(windowId);
      if (!browserWindow || browserWindow.isDestroyed())
        return { applied: false, maximized: false };
      if (browserWindow.isMaximized()) browserWindow.unmaximize();
      else browserWindow.maximize();
      return { applied: true, maximized: browserWindow.isMaximized() };
    },
    closeWindow(windowId) {
      const browserWindow = browserWindows.get(windowId);
      if (!browserWindow) {
        return { status: 'closing' };
      }
      windowManager.close(windowId);
      return { status: browserWindows.has(windowId) ? 'intercepted' : 'closing' };
    },
    confirmCloseWindow,
  };

  const registrar: IpcRegistrar = {
    handle(channel, listener) {
      ipcMain.handle(channel, (event, payload: unknown) => listener(event, payload));
    },
  };

  function rebuildMenu(): void {
    const settings = services.config.get();
    setMainLanguage(settings.language, app.getLocale());
    const template = buildMenuTemplate({
      t: (key) => getMainT(key),
      pageMode: settings.pageMode,
      theme: settings.theme,
      onCommand: (commandId) => {
        const focusedId = services.windows.focusedId;
        if (!focusedId) {
          return;
        }
        try {
          sendToWindow(focusedId, IPC_EVENTS.appOnMenuCommand, { commandId });
        } catch (error) {
          services.logger.warn('Failed to send menu command', error);
        }
      },
      onThemeChange: (theme) => {
        try {
          services.config.update({ theme });
        } catch (error) {
          services.logger.warn('Failed to update theme from menu', error);
        }
      },
    });
    if (process.platform !== 'darwin') {
      Menu.setApplicationMenu(null);
      return;
    }
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  }

  configureIpcGuards({
    registry: services.windows,
    logError: (message, error) => services.logger.error(message, error),
  });

  const exportPort: IpcExportPort = createExportService({
    showSaveDialog: async (options) => {
      const result = await dialog.showSaveDialog({
        defaultPath: options.defaultPath,
        filters: options.filters,
      });
      if (result.canceled || result.filePath === undefined) {
        return { canceled: true };
      }
      return { canceled: false, filePath: result.filePath };
    },
    writeFile: async (filePath, bytes) => {
      await atomicWriteFile(filePath, bytes);
    },
    generatePdf: async (html) =>
      generatePdfFromHtml(html, {
        createWindow: () => new BrowserWindow(buildPdfWindowOptions()),
      }),
    filters: {
      html: { name: getMainT('dialog.htmlFilter'), extensions: ['html'] },
      pdf: { name: getMainT('dialog.pdfFilter'), extensions: ['pdf'] },
    },
  });

  registerIpcHandlers({
    ipcMain: registrar,
    services,
    windows: windowManager,
    ui: uiPort,
    openService,
    dialogs: createDialogPort(),
    exportPort,
    windowPort,
    getAppInfo: (): AppInfo => ({
      name: APP_NAME,
      version: app.getVersion(),
      isDev: !app.isPackaged,
    }),
    openExternal: async (url) => {
      await shell.openExternal(url);
    },
    onConfigChanged: (settings) => {
      const custom = settings.theme.startsWith('custom:')
        ? services.themes.list().find((theme) => theme.id === settings.theme)
        : undefined;
      applyNativeTheme(nativeTheme, settings.theme, custom?.appearance);
      rebuildMenu();
    },
  });

  rebuildMenu();

  const createWelcomeWindow = (): void => {
    const settings: Settings = services.config.get();
    createManagedWindow({
      kind: pickInitialWindowKind(settings.pageMode),
      workspacePath: null,
      filePath: null,
      allowedRoots: [],
    });
  };

  const openPath = async (rawPath: string): Promise<void> => {
    try {
      const target: OpenTarget = await openService.resolveOpenTarget(rawPath);
      await openService.handleOpenRequest(target);
    } catch (error) {
      services.logger.warn('Failed to open external target', error);
      if (services.windows.list().length === 0) {
        createWelcomeWindow();
      }
      const messageKey =
        error instanceof AppError
          ? ERROR_MESSAGE_KEYS[error.code]
          : ERROR_MESSAGE_KEYS.UNKNOWN_ERROR;
      const params = error instanceof AppError ? error.params : undefined;
      try {
        await Promise.resolve(
          uiPort.showMessage({
            type: 'error',
            messageKey,
            ...(params === undefined ? {} : { params }),
          }),
        );
      } catch (notifyError) {
        services.logger.warn('Failed to show open target error', notifyError);
      }
    }
  };

  const focusWindow = (windowId: string): void => {
    try {
      windowManager.setFocused(windowId);
    } catch (error) {
      services.logger.warn('Failed to focus window', error);
    }
  };

  activeRuntime = {
    openPath,
    focusAnyWindow(): void {
      const targetId = services.windows.focusedId ?? services.windows.list()[0]?.id ?? null;
      if (targetId) {
        focusWindow(targetId);
      }
    },
    onBeforeQuit(event): void {
      const openWindows = windowManager.list();
      if (openWindows.length === 0) {
        resetQuitState();
        return;
      }
      event.preventDefault();
      if (quitting) {
        return;
      }
      quitting = true;
      quitQueue = openWindows.map((context) => context.windowId);
      quitAwaitingWindowId = null;
      requestNextQuitClose();
    },
    activate(): void {
      // macOS 激活占位：仅在没有窗口时按当前模式重建欢迎窗口。
      if (process.platform === 'darwin' && services.windows.list().length === 0) {
        createWelcomeWindow();
      }
    },
  };

  const startupTarget =
    extractOpenPath(process.argv, OPEN_PATH_OPTIONS) ?? pendingOpenPaths.shift();
  if (startupTarget !== undefined) {
    await openPath(startupTarget);
    if (services.windows.list().length === 0) {
      createWelcomeWindow();
    }
  } else {
    const settings = services.config.get();
    const restored = await restoreSessionWindows({
      store: sessionStore,
      restoreEnabled: settings.restoreSession !== false,
      createWindow: () => undefined,
      openFile: async (filePath: string) => {
        await openPath(filePath);
      },
    });
    if (restored.skipped.length > 0) {
      services.logger.warn('Skipped missing session files', restored.skipped.join(', '));
    }
    if (restored.restored === 0) {
      createWelcomeWindow();
    }
  }
  sessionRecorder.flush();
  for (const queuedPath of pendingOpenPaths.splice(0)) {
    await openPath(queuedPath);
  }
}

// E2E/测试隔离：仅在未打包（开发/测试）模式读取 userData 重定向，打包版一律忽略。
const defaultUserDataPath = app.getPath('userData');
const resolvedUserDataPath = resolveUserDataDir({
  defaultPath: defaultUserDataPath,
  isDev: !app.isPackaged,
});
if (resolvedUserDataPath !== normalizePath(defaultUserDataPath)) {
  app.setPath('userData', resolvedUserDataPath);
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const target = extractOpenPath(argv, OPEN_PATH_OPTIONS);
    if (activeRuntime) {
      if (target !== undefined) {
        void activeRuntime.openPath(target);
      } else {
        activeRuntime.focusAnyWindow();
      }
    } else if (target !== undefined) {
      pendingOpenPaths.push(target);
    }
  });

  app.on('before-quit', (event) => {
    activeRuntime?.onBeforeQuit(event);
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('activate', () => {
    activeRuntime?.activate();
  });

  void app
    .whenReady()
    .then(bootstrap)
    .catch((error: unknown) => {
      console.error(error);
      app.quit();
    });
}
