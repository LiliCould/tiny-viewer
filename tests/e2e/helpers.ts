import {
  _electron as electron,
  type ElectronApplication,
  type Locator,
  type Page,
} from '@playwright/test';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TEST_ENV } from '../../src/shared/constants/app';

/** 项目根目录（构建产物与 locale 资源所在位置）。 */
export const APP_DIR = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

interface LocaleCommon {
  app: { name: string };
  common: {
    cancel: string;
    confirm: string;
    save: string;
    discard: string;
    remove: string;
    open: string;
    settings: string;
    close: string;
    newWindow: string;
    ok: string;
    retry: string;
    dismiss: string;
    initializationErrorTitle: string;
    unexpectedErrorTitle: string;
    unexpectedErrorDescription: string;
  };
  menu: {
    file: string;
    view: string;
    help: string;
    fileNew: string;
    fileOpen: string;
    fileOpenFolder: string;
    windowNew: string;
    fileSave: string;
    fileSaveAs: string;
    fileClose: string;
    windowClose: string;
    appRecovery: string;
    appSettings: string;
    appAbout: string;
    appOpenRepository: string;
    fileExportHtml: string;
    fileExportPdf: string;
    editFind: string;
    editReplace: string;
    workspaceSearch: string;
  };
  search: {
    barLabel: string;
    findLabel: string;
    replaceLabel: string;
    replaceAll: string;
    paletteLabel: string;
    regex: string;
    invalidRegex: string;
    noResults: string;
  };
  export: {
    dialogTitle: string;
    formatPdf: string;
    exportHtml: string;
    exportPdf: string;
    previewAria: string;
  };
  open: {
    folderRequiresMultiTab: string;
    choiceTitle: string;
    choiceDescription: string;
    currentWindow: string;
    newWindow: string;
    cancel: string;
  };
  unsaved: {
    title: string;
    description: string;
    save: string;
    discard: string;
    cancel: string;
  };
  save: { save: string; saveAs: string };
  conflict: {
    bannerTitle: string;
    bannerDescription: string;
    loadDisk: string;
    keepMine: string;
    loadDiskConfirmTitle: string;
    loadDiskConfirmDescription: string;
    confirmLoadDisk: string;
    cancel: string;
    overwriteConfirm: string;
  };
  missing: {
    title: string;
    description: string;
    recreate: string;
    saveAs: string;
    cancel: string;
  };
  file: { reloaded: string };
  window: { untitledName: string };
  recovery: {
    dialogTitle: string;
    dialogDescription: string;
    emptyTitle: string;
    emptyDescription: string;
    listLabel: string;
    untitledPath: string;
    untitledTitle: string;
    restore: string;
    discard: string;
    updatedAt: string;
    state: {
      unsaved: string;
      normalDirty: string;
      conflict: string;
      missing: string;
    };
    discardConfirmTitle: string;
    discardConfirmDescription: string;
    confirmDiscard: string;
  };
  dialog: { markdownFilter: string; cssFilter: string };
  welcome: {
    title: string;
    subtitle: string;
    openFolder: string;
    openFile: string;
    singlePageHint: string;
  };
  drop: { overlayHint: string };
  status: {
    saved: string;
    unsaved: string;
    conflict: string;
    missing: string;
    markdown: string;
  };
  projects: {
    title: string;
    remove: string;
    removeConfirmMessage: string;
    missing: string;
    empty: string;
  };
  workspace: {
    sidebarLabel: string;
    tabsLabel: string;
    filesTab: string;
    projects: string;
    openFolder: string;
    removeProject: string;
    fileTree: string;
    loadingTree: string;
    emptyTree: string;
  };
  tabs: { list: string; close: string; unsaved: string };
  editor: {
    label: string;
    modeLegend: string;
    modeSource: string;
    modeEdit: string;
    modeRead: string;
    modeUnavailable: string;
  };
  reader: {
    label: string;
    imageUnavailable: string;
    mermaidUnavailable: string;
  };
  outline: {
    title: string;
    empty: string;
    toggle: string;
    collapse: string;
    expand: string;
  };
  table: {
    toolbarLabel: string;
    addRow: string;
    removeRow: string;
    addColumn: string;
    removeColumn: string;
    align: string;
    alignDefault: string;
    alignLeft: string;
    alignCenter: string;
    alignRight: string;
    editSource: string;
    headerRow: string;
    cellLabel: string;
  };
  settings: {
    title: string;
    description: string;
    appearanceLegend: string;
    themeLegend: string;
    themeSystem: string;
    themeLight: string;
    themeDark: string;
    themeSystemDescription: string;
    themeLightDescription: string;
    themeDarkDescription: string;
    exportThemeCss: string;
    exportThemeHint: string;
    exportThemeSuccess: string;
    exportThemeFailed: string;
    languageLegend: string;
    languageSystem: string;
    languageZhCn: string;
    languageEnUs: string;
    pageModeLegend: string;
    pageModeMultiTab: string;
    pageModeSinglePage: string;
    pageModeNote: string;
    settingsNavPage: string;
    docWidthLegend: string;
    docWidthComfortable: string;
    docWidthWide: string;
    docWidthFull: string;
    settingsNavPlugins: string;
    settingsPluginsNameMermaid: string;
    settingsPluginsInstall: string;
    settingsPluginsInstallTitle: string;
    settingsPluginsInstallFromDirect: string;
    settingsPluginsStartDownload: string;
    settingsPluginsUninstall: string;
    settingsPluginsEnable: string;
    settingsPluginsVersion: string;
    settingsPluginsNameInlineHtml: string;
    settingsPluginsInlineHtmlRiskTitle: string;
  };
}

function loadZhLocale<T>(relativePath: string): T {
  const content = readFileSync(path.join(APP_DIR, 'src', 'locales', 'zh-CN', relativePath), 'utf8');
  return JSON.parse(content) as T;
}

/** 默认语言 zh-CN 的文案资源（测试断言直接引用，避免与资源漂移）。 */
export const zhCommon: LocaleCommon = loadZhLocale<LocaleCommon>('common.json');
export const zhErrors: Record<string, string> = loadZhLocale<Record<string, string>>('errors.json');

export function getAppDir(): string {
  return APP_DIR;
}

/** 解析 node_modules 中 Electron 可执行文件路径（用于主启动与 second-instance 子进程）。 */
export function getElectronExecutablePath(): string {
  const require = createRequire(import.meta.url);
  const resolved: unknown = require('electron');
  if (typeof resolved !== 'string') {
    throw new Error('Unable to resolve the Electron executable path');
  }
  return resolved;
}

const tempPaths = new Set<string>();
let currentUserDataDir: string | null = null;

/** 创建受控临时目录；所有通过 helpers 创建的目录会由 cleanup() 统一清理。 */
export function createTempDir(prefix = 'tiny-viewer-e2e-'): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tempPaths.add(dir);
  return dir;
}

/**
 * 创建临时工作区并写入文件。
 * 默认工作区目录名包含中文与空格，以覆盖 Windows 中文/空格路径场景。
 */
export function createTempWorkspace(
  files: Record<string, string | { content: Buffer }>,
  options: { name?: string } = {},
): string {
  const root = createTempDir();
  const workspacePath = path.join(root, options.name ?? '工作区 项目');
  mkdirSync(workspacePath, { recursive: true });
  for (const [relativePath, value] of Object.entries(files)) {
    const targetPath = path.join(workspacePath, relativePath);
    mkdirSync(path.dirname(targetPath), { recursive: true });
    if (typeof value === 'string') {
      writeFileSync(targetPath, value, 'utf8');
    } else {
      writeFileSync(targetPath, value.content);
    }
  }
  return workspacePath;
}

function buildChildEnv(userDataDir: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined || key === 'ELECTRON_RENDERER_URL' || key === 'ELECTRON_RUN_AS_NODE') {
      continue;
    }
    env[key] = value;
  }
  env[TEST_ENV.userDataDir] = userDataDir;
  return env;
}

export interface LaunchAppOptions {
  userDataDir: string;
  args?: string[];
  locale?: string;
  restoreSession?: boolean;
}

/**
 * 启动构建后的 Electron 应用：使用隔离 userData 目录并等待首窗口与 preload 桥接就绪。
 * 默认固定 locale 为 zh-CN（与默认/回退语言一致），避免受测试机系统语言影响。
 */
export async function launchApp(options: LaunchAppOptions): Promise<{
  app: ElectronApplication;
  page: Page;
}> {
  mkdirSync(options.userDataDir, { recursive: true });
  if (options.restoreSession !== true) {
    const settingsPath = path.join(options.userDataDir, 'settings.json');
    if (!existsSync(settingsPath)) {
      writeFileSync(
        settingsPath,
        JSON.stringify({
          settings: {
            language: 'system',
            pageMode: 'multi-tab',
            theme: 'system',
            restoreSession: false,
          },
        }),
        'utf8',
      );
    }
  }
  const app = await electron.launch({
    executablePath: getElectronExecutablePath(),
    args: [APP_DIR, ...(options.args ?? [])],
    cwd: APP_DIR,
    env: buildChildEnv(options.userDataDir),
    locale: options.locale ?? 'zh-CN',
    timeout: 60_000,
  });
  try {
    const page = await app.firstWindow({ timeout: 60_000 });
    await page.waitForFunction(() => {
      const scope = globalThis as unknown as {
        tinyViewer?: unknown;
        document?: {
          getElementById(id: string): { childElementCount: number } | null;
        };
      };
      const root = scope.document?.getElementById('root');
      return (
        Boolean(scope.tinyViewer) &&
        root !== undefined &&
        root !== null &&
        root.childElementCount > 0
      );
    });
    await ensureDialogMock(app);
    currentUserDataDir = options.userDataDir;
    return { app, page };
  } catch (error) {
    await killApp(app).catch(() => undefined);
    throw error;
  }
}

/**
 * 使用相同 userData 环境变量启动第二个 Electron 进程，验证单实例锁与 argv 转交。
 * 未显式传入 userDataDir 时沿用最近一次 launchApp 的隔离目录。
 */
export async function secondInstanceOpen(
  executablePath: string,
  appDir: string,
  targetPath: string,
  userDataDir?: string,
): Promise<void> {
  const resolvedUserDataDir = userDataDir ?? currentUserDataDir;
  if (resolvedUserDataDir === null) {
    throw new Error('secondInstanceOpen requires a userDataDir or a prior launchApp call');
  }
  const child = spawn(executablePath, [appDir, targetPath], {
    cwd: appDir,
    env: buildChildEnv(resolvedUserDataDir),
    stdio: 'ignore',
  });
  await waitForChildExit(child, 30_000);
}

function waitForChildClose(proc: ChildProcess, timeoutMs: number): Promise<void> {
  if (proc.exitCode !== null || proc.signalCode !== null) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    proc.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function waitForChildExit(proc: ChildProcess, timeoutMs: number): Promise<void> {
  if (proc.exitCode !== null || proc.signalCode !== null) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Timed out waiting for Electron process to exit'));
    }, timeoutMs);
    const onExit = (): void => {
      cleanup();
      resolve();
    };
    const onError = (error: Error): void => {
      cleanup();
      reject(error);
    };
    const cleanup = (): void => {
      clearTimeout(timer);
      proc.off('exit', onExit);
      proc.off('error', onError);
    };
    proc.once('exit', onExit);
    proc.once('error', onError);
  });
}

/**
 * 强制终止测试中的 Electron 进程树并等待退出（不触发渲染层未保存对话框）。
 * Windows 下 Playwright 通过 shell 启动，app.process() 是 cmd 包装进程，
 * 因此先取主进程真实 PID 再终止整棵进程树，确保模拟真实崩溃且不遗留进程。
 */
export async function killApp(app: ElectronApplication): Promise<void> {
  const proc = app.process();
  if (proc.exitCode !== null || proc.signalCode !== null) {
    return;
  }
  let mainPid: number | null = null;
  try {
    mainPid = await app.evaluate(() => process.pid);
  } catch {
    mainPid = null;
  }
  if (mainPid !== null) {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(mainPid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      try {
        process.kill(mainPid, 'SIGKILL');
      } catch {
        // 进程可能已退出
      }
    }
  } else {
    try {
      proc.kill();
    } catch {
      // 进程可能已退出
    }
  }
  await waitForChildClose(proc, 15_000);
}

export async function waitForAppExit(app: ElectronApplication, timeoutMs = 15_000): Promise<void> {
  await waitForChildExit(app.process(), timeoutMs);
}

/**
 * 通过 webContents.sendInputEvent 发送真实按键事件以触发 Electron 原生菜单加速键。
 * Playwright page.keyboard 走 CDP 注入，不会经过浏览器端的菜单加速键预处理。
 */
export async function pressMenuShortcut(
  app: ElectronApplication,
  page: Page,
  keyCode: string,
  modifiers: Array<'control' | 'shift' | 'alt' | 'meta'> = [],
): Promise<void> {
  const handle = await app.browserWindow(page);
  try {
    await handle.evaluate(
      (target, arg) => {
        const window = target as unknown as {
          webContents: { sendInputEvent(event: Record<string, unknown>): void };
        };
        window.webContents.sendInputEvent({
          type: 'keyDown',
          keyCode: arg.keyCode,
          modifiers: arg.modifiers,
        });
        window.webContents.sendInputEvent({
          type: 'keyUp',
          keyCode: arg.keyCode,
          modifiers: arg.modifiers,
        });
      },
      { keyCode, modifiers },
    );
  } finally {
    await handle.dispose();
  }
}

/** 清理所有由 helpers 创建的临时工作区与 userData 目录。 */
export function cleanup(): void {
  for (const target of tempPaths) {
    try {
      rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // 清理失败不应掩盖测试结果
    }
  }
  tempPaths.clear();
  currentUserDataDir = null;
}

/* -------------------------- 原生对话框桩 -------------------------- */

export interface MessageBoxCall {
  type?: string;
  message?: string;
  buttons?: string[];
  defaultId?: number;
  cancelId?: number;
}

export interface SaveDialogCall {
  defaultPath?: string;
}

export interface OpenDialogCall {
  properties?: string[];
  defaultPath?: string;
}

const DIALOG_MOCK_KEY = '__tinyViewerE2EDialogMock';

/**
 * 在 Electron 主进程内替换原生 dialog 方法，使测试可确定性控制确认框与文件选择结果；
 * 未排队的对话框分别回退为“取消/取消/取消”，不会阻塞测试或误确认破坏性操作。
 */
async function ensureDialogMock(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ dialog }, key) => {
    interface MockState {
      installed: boolean;
      messageBoxQueue: number[];
      messageBoxCalls: Array<{
        type?: string;
        message?: string;
        buttons?: string[];
        defaultId?: number;
        cancelId?: number;
      }>;
      saveQueue: Array<string | null>;
      saveCalls: Array<{ defaultPath?: string }>;
      openQueue: Array<string | null>;
      openCalls: Array<{ properties?: string[]; defaultPath?: string }>;
    }
    const holder = globalThis as unknown as Record<string, MockState | undefined>;
    if (holder[key]?.installed) {
      return;
    }
    const state: MockState = holder[key] ?? {
      installed: true,
      messageBoxQueue: [],
      messageBoxCalls: [],
      saveQueue: [],
      saveCalls: [],
      openQueue: [],
      openCalls: [],
    };
    state.installed = true;
    holder[key] = state;

    dialog.showMessageBox = (async (...args: unknown[]) => {
      const options = args[args.length - 1] as
        | {
            type?: string;
            message?: string;
            buttons?: string[];
            defaultId?: number;
            cancelId?: number;
          }
        | undefined;
      state.messageBoxCalls.push({
        ...(options?.type === undefined ? {} : { type: options.type }),
        ...(options?.message === undefined ? {} : { message: options.message }),
        ...(options?.buttons === undefined ? {} : { buttons: options.buttons }),
        ...(options?.defaultId === undefined ? {} : { defaultId: options.defaultId }),
        ...(options?.cancelId === undefined ? {} : { cancelId: options.cancelId }),
      });
      const response = state.messageBoxQueue.shift() ?? 1;
      return { response, checkboxChecked: false };
    }) as unknown as typeof dialog.showMessageBox;

    dialog.showSaveDialog = (async (...args: unknown[]) => {
      const options = args[args.length - 1] as { defaultPath?: string } | undefined;
      state.saveCalls.push({
        ...(options?.defaultPath === undefined ? {} : { defaultPath: options.defaultPath }),
      });
      const picked = state.saveQueue.shift();
      if (picked === undefined || picked === null) {
        return { canceled: true, filePath: '' };
      }
      return { canceled: false, filePath: picked };
    }) as unknown as typeof dialog.showSaveDialog;

    dialog.showOpenDialog = (async (...args: unknown[]) => {
      const options = args[args.length - 1] as
        { properties?: string[]; defaultPath?: string } | undefined;
      state.openCalls.push({
        ...(options?.properties === undefined ? {} : { properties: options.properties }),
        ...(options?.defaultPath === undefined ? {} : { defaultPath: options.defaultPath }),
      });
      const picked = state.openQueue.shift();
      if (picked === undefined || picked === null) {
        return { canceled: true, filePaths: [] };
      }
      return { canceled: false, filePaths: [picked] };
    }) as unknown as typeof dialog.showOpenDialog;
  }, DIALOG_MOCK_KEY);
}

export async function mockMessageBox(app: ElectronApplication, responses: number[]): Promise<void> {
  await ensureDialogMock(app);
  await app.evaluate(
    (_electron, arg) => {
      interface MockState {
        installed: boolean;
        messageBoxQueue: number[];
      }
      const state = (globalThis as unknown as Record<string, MockState | undefined>)[arg.key];
      if (!state) {
        return;
      }
      state.messageBoxQueue.push(...arg.responses);
    },
    { key: DIALOG_MOCK_KEY, responses },
  );
}

export async function mockSaveDialog(
  app: ElectronApplication,
  paths: Array<string | null>,
): Promise<void> {
  await ensureDialogMock(app);
  await app.evaluate(
    (_electron, arg) => {
      interface MockState {
        installed: boolean;
        saveQueue: Array<string | null>;
      }
      const state = (globalThis as unknown as Record<string, MockState | undefined>)[arg.key];
      if (!state) {
        return;
      }
      state.saveQueue.push(...arg.paths);
    },
    { key: DIALOG_MOCK_KEY, paths },
  );
}

export async function mockOpenDialog(
  app: ElectronApplication,
  paths: Array<string | null>,
): Promise<void> {
  await ensureDialogMock(app);
  await app.evaluate(
    (_electron, arg) => {
      interface MockState {
        installed: boolean;
        openQueue: Array<string | null>;
      }
      const state = (globalThis as unknown as Record<string, MockState | undefined>)[arg.key];
      if (!state) {
        return;
      }
      state.openQueue.push(...arg.paths);
    },
    { key: DIALOG_MOCK_KEY, paths },
  );
}

export async function getDialogCalls(app: ElectronApplication): Promise<{
  messageBox: MessageBoxCall[];
  save: SaveDialogCall[];
  open: OpenDialogCall[];
}> {
  await ensureDialogMock(app);
  return app.evaluate((_electron, key) => {
    interface MockState {
      installed: boolean;
      messageBoxCalls: Array<{
        type?: string;
        message?: string;
        buttons?: string[];
        defaultId?: number;
        cancelId?: number;
      }>;
      saveCalls: Array<{ defaultPath?: string }>;
      openCalls: Array<{ properties?: string[]; defaultPath?: string }>;
    }
    const state = (globalThis as unknown as Record<string, MockState | undefined>)[key];
    return {
      messageBox: state?.messageBoxCalls ?? [],
      save: state?.saveCalls ?? [],
      open: state?.openCalls ?? [],
    };
  }, DIALOG_MOCK_KEY);
}

/* -------------------------- 菜单 / 窗口辅助 -------------------------- */

/** 通过自绘标题栏菜单点击菜单项（用于无加速键的菜单命令，如“恢复草稿”）。 */
export async function clickMenuItem(
  app: ElectronApplication,
  label: string,
  targetPage?: Page,
): Promise<void> {
  const page = targetPage ?? (await app.firstWindow());
  const topMenus = page.getByRole('menubar').getByRole('menuitem');
  const topCount = await topMenus.count();
  for (let index = 0; index < topCount; index += 1) {
    await topMenus.nth(index).click();
    const item = page.getByRole('menu').getByRole('menuitem', { name: new RegExp(label) });
    if ((await item.count()) > 0 && (await item.first().isVisible())) {
      await item.first().click();
      return;
    }
    await page.keyboard.press('Escape');
  }
  throw new Error(`Menu item not found or not clickable: ${label}`);
}

export async function getWindowCount(app: ElectronApplication): Promise<number> {
  return app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
}

/** 展开工作区侧栏的项目切换器并返回项目列表区域；已展开时直接返回。 */
export async function openSidebarProjects(sidebar: Locator): Promise<Locator> {
  const switcher = sidebar.locator('button[aria-expanded]');
  if ((await switcher.getAttribute('aria-expanded')) === 'false') {
    await switcher.click();
  }
  const list = sidebar.getByRole('region', { name: zhCommon.workspace.projects });
  await list.waitFor({ state: 'visible' });
  return list;
}

/** 调整指定页面所属窗口尺寸，用于验证窄窗口布局。 */
export async function resizePageWindow(
  app: ElectronApplication,
  page: Page,
  width: number,
  height: number,
): Promise<void> {
  const handle = await app.browserWindow(page);
  try {
    await handle.evaluate(
      (target, size) => {
        const window = target as unknown as {
          setSize(width: number, height: number): void;
        };
        window.setSize(size.width, size.height);
      },
      { width, height },
    );
  } finally {
    await handle.dispose();
  }
}

export async function getWindowStates(
  app: ElectronApplication,
): Promise<Array<{ title: string; visible: boolean; focused: boolean }>> {
  return app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().map((window) => ({
      title: window.getTitle(),
      visible: window.isVisible(),
      focused: window.isFocused(),
    })),
  );
}

/** 通过真实 BrowserWindow.focus() 聚焦指定页面所属窗口，触发 Electron focus 事件。 */
export async function focusPageWindow(app: ElectronApplication, page: Page): Promise<void> {
  const handle = await app.browserWindow(page);
  try {
    await handle.evaluate((target) => {
      const window = target as unknown as {
        show(): void;
        focus(): void;
      };
      window.show();
      window.focus();
    });
  } finally {
    await handle.dispose();
  }
}

export async function closeWindowByTitle(app: ElectronApplication, title: string): Promise<void> {
  const closed = await app.evaluate(({ BrowserWindow }, targetTitle) => {
    const window = BrowserWindow.getAllWindows().find((item) => item.getTitle() === targetTitle);
    if (!window) {
      return false;
    }
    window.close();
    return true;
  }, title);
  if (!closed) {
    throw new Error(`Window not found by title: ${title}`);
  }
}

export async function closeWindowByIndex(app: ElectronApplication, index = 0): Promise<void> {
  const closed = await app.evaluate(({ BrowserWindow }, targetIndex) => {
    const window = BrowserWindow.getAllWindows()[targetIndex];
    if (!window) {
      return false;
    }
    window.close();
    return true;
  }, index);
  if (!closed) {
    throw new Error(`Window not found at index: ${String(index)}`);
  }
}

/** 判断指定页面所属 BrowserWindow 当前是否拥有焦点。 */
export async function isPageWindowFocused(app: ElectronApplication, page: Page): Promise<boolean> {
  const handle = await app.browserWindow(page);
  try {
    return await handle.evaluate((target) =>
      (target as unknown as { isFocused(): boolean }).isFocused(),
    );
  } finally {
    await handle.dispose();
  }
}

export async function waitForWindowCount(
  app: ElectronApplication,
  expected: number,
  timeoutMs = 15_000,
): Promise<void> {
  await waitFor(async () => (await getWindowCount(app)) === expected, {
    timeoutMs,
    message: `Expected ${String(expected)} Electron window(s)`,
  });
}

/* -------------------------- 文件与草稿辅助 -------------------------- */

/** 简单异步轮询等待条件成立，超时抛出包含原因的错误。 */
export async function waitFor(
  condition: () => boolean | Promise<boolean>,
  options: { timeoutMs?: number; intervalMs?: number; message?: string } = {},
): Promise<void> {
  const timeoutMs = options.timeoutMs ?? 15_000;
  const intervalMs = options.intervalMs ?? 100;
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() <= deadline) {
    try {
      if (await condition()) {
        return;
      }
      lastError = undefined;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  const detail = lastError instanceof Error ? ` (last error: ${lastError.message})` : '';
  throw new Error(`${options.message ?? 'Condition not met'}${detail}`);
}

export interface StoredRecoveryDraft {
  schemaVersion: number;
  id: string;
  filePath: string | null;
  title: string;
  text: string;
  encoding: string;
  eol: string;
  baselineVersion: string | null;
  updatedAt: number;
}

export function getRecoveryDir(userDataDir: string): string {
  return path.join(userDataDir, 'recovery');
}

export function listDraftFiles(userDataDir: string): string[] {
  const dir = getRecoveryDir(userDataDir);
  if (!existsSync(dir)) {
    return [];
  }
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort();
}

export function readDrafts(userDataDir: string): StoredRecoveryDraft[] {
  const dir = getRecoveryDir(userDataDir);
  const drafts: StoredRecoveryDraft[] = [];
  for (const file of listDraftFiles(userDataDir)) {
    try {
      drafts.push(JSON.parse(readFileSync(path.join(dir, file), 'utf8')) as StoredRecoveryDraft);
    } catch {
      // 忽略写入中的临时内容
    }
  }
  return drafts;
}

/** 轮询等待 recovery 目录出现草稿 JSON；可按 id 精确匹配并返回解析后的草稿。 */
export async function waitForDraft(
  userDataDir: string,
  docId?: string,
  timeoutMs = 15_000,
): Promise<StoredRecoveryDraft> {
  let matched: StoredRecoveryDraft | undefined;
  await waitFor(
    () => {
      const drafts = readDrafts(userDataDir);
      matched = docId === undefined ? drafts[0] : drafts.find((draft) => draft.id === docId);
      return matched !== undefined;
    },
    {
      timeoutMs,
      message: `Expected recovery draft${docId === undefined ? '' : ` ${docId}`} in ${getRecoveryDir(userDataDir)}`,
    },
  );
  if (!matched) {
    throw new Error('Draft was not found');
  }
  return matched;
}

export async function waitForDraftCount(
  userDataDir: string,
  expectedCount: number,
  timeoutMs = 15_000,
): Promise<StoredRecoveryDraft[]> {
  let drafts: StoredRecoveryDraft[] = [];
  await waitFor(
    () => {
      drafts = readDrafts(userDataDir);
      return drafts.length === expectedCount;
    },
    {
      timeoutMs,
      message: `Expected ${String(expectedCount)} recovery draft(s) in ${getRecoveryDir(userDataDir)}`,
    },
  );
  return drafts;
}

/* -------------------------- 编辑器辅助 -------------------------- */

export function editorRegion(page: Page): ReturnType<Page['getByRole']> {
  return page.getByRole('region', { name: zhCommon.editor.label });
}

export async function waitForEditor(page: Page): Promise<void> {
  await editorRegion(page).waitFor({ state: 'visible' });
}

/** 读取 CM6 源码编辑器当前行文本（按行拼接为 \n，避免 innerText 差异）。 */
export async function getEditorText(page: Page): Promise<string> {
  return page.locator('.cm-content').evaluate((element) => {
    const container = element as unknown as {
      querySelectorAll(selector: string): ArrayLike<{ textContent: string | null }>;
    };
    return Array.from(container.querySelectorAll('.cm-line'))
      .map((line) => line.textContent ?? '')
      .join('\n');
  });
}

/** 聚焦编辑器并把光标移到文档末尾，插入纯文本（支持中文）。 */
export async function appendEditorText(page: Page, text: string): Promise<void> {
  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText(text);
}

/** 聚焦编辑器后全选并替换为给定文本。 */
export async function replaceEditorText(page: Page, text: string): Promise<void> {
  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+A');
  if (text.length === 0) {
    await page.keyboard.press('Backspace');
    return;
  }
  await page.keyboard.insertText(text);
}

/** 通过 Chromium 拖放协议模拟从系统拖入文件/文件夹到页面（使用真实本地路径）。 */
export async function dropPathsOnPage(page: Page, filePaths: string[]): Promise<void> {
  const client = await page.context().newCDPSession(page);
  try {
    const data = {
      items: filePaths.map((filePath) => ({ mimeType: 'text/plain', data: filePath })),
      files: filePaths,
      dragOperationsMask: 1,
    };
    for (const type of ['dragEnter', 'dragOver', 'drop'] as const) {
      await client.send('Input.dispatchDragEvent', { type, x: 300, y: 200, data });
    }
  } finally {
    await client.detach();
  }
}

/** 文档标签栏（区分于侧栏的文件/大纲 tablist）。 */
export function documentTablist(page: Page): ReturnType<Page['getByRole']> {
  return page.getByRole('tablist', { name: zhCommon.tabs.list });
}

/** 文档标签栏内的标签数量断言辅助。 */
export function documentTabs(page: Page): ReturnType<Page['getByRole']> {
  return documentTablist(page).getByRole('tab');
}

/** 按标题文本定位标签（脏标签的无障碍名称会额外包含隐藏的“未保存”文本）。 */
export function tabByTitle(page: Page, title: string): ReturnType<Page['getByRole']> {
  return documentTablist(page).getByRole('tab').filter({ hasText: title });
}

/** 读取指定标签页是否显示未保存圆点。 */
export async function isTabDirty(page: Page, title: string): Promise<boolean> {
  return (await tabByTitle(page, title).locator('[data-dirty-dot="true"]').count()) > 0;
}
