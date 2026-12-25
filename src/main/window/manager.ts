import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { BrowserWindowConstructorOptions } from 'electron';
import { DEV_SERVER_URL_ENV, VITE_DEV_SERVER_ORIGINS } from '../../shared/constants/dev';
import { IPC_EVENTS, type IpcEventChannel } from '../../shared/constants/ipc';
import { AppError } from '../../shared/errors';
import { WINDOW_MIN_SIZE } from '../../shared/constants/window';
import type { WindowContext, WindowKind, WindowRecord } from '../../shared/types';
import { pathKey } from '../platform/path';
import type { Rect } from './state';
import { installContentSecurityPolicy, type CspSessionLike } from './csp';
import { buildBrowserWindowOptions } from './options';
import type { WindowRegistry } from './registry';

export interface WillNavigateEventLike {
  preventDefault(): void;
}

export interface WebContentsLike {
  send(channel: string, payload: unknown): void;
  setWindowOpenHandler(handler: (details: { url: string }) => { action: 'deny' }): void;
  on(event: 'will-navigate', listener: (event: WillNavigateEventLike, url: string) => void): void;
  isDestroyed?(): boolean;
  session?: CspSessionLike;
}

export interface BrowserWindowLike {
  webContents: WebContentsLike;
  on(event: 'closed', listener: () => void): void;
  on(event: 'focus', listener: () => void): void;
  close?(): void;
  focus?(): void;
  restore?(): void;
  maximize?(): void;
  isMinimized?(): boolean;
}

export interface WindowManagerDeps {
  createWindow(options: BrowserWindowConstructorOptions): BrowserWindowLike;
  registry: WindowRegistry;
  preloadPath: string;
  /** Optional resolved window icon path; omitted when no local icon asset is available. */
  appIconPath?: string;
  loadUrl(webContents: WebContentsLike, url: string): Promise<void>;
  /** App entry URL; must be the built renderer file or a trusted loopback dev origin. */
  entryUrl?: string;
  /** Override dev/prod CSP detection; when entryUrl is omitted it controls env usage. */
  isDev?: boolean;
  /**
   * Whether the app is packaged. Packaged builds never read the dev server URL
   * environment variable; Electron callers should pass app.isPackaged.
   */
  isPackaged?: boolean;
  /** Called after a window closes so OpenCoordinator can release file claims. */
  onWindowClosed?: (windowId: string) => void;
  /** Alias for onWindowClosed. */
  onClosed?: (windowId: string) => void;
  /** 按窗口类型解析已钳制的初始位置/尺寸与最大化状态。 */
  resolveInitialWindowState?(kind: WindowKind): { bounds: Rect; maximized: boolean } | undefined;
}

export interface WindowManager {
  create(context: Omit<WindowContext, 'windowId'>): WindowContext;
  close(windowId: string): void;
  get(windowId: string): WindowContext | undefined;
  list(): WindowContext[];
  setFocused(windowId: string): void;
  updateContext(windowId: string, patch: Partial<Omit<WindowContext, 'windowId'>>): WindowContext;
  /** Explicitly replace the open tab list (active file first). */
  setOpenFiles(windowId: string, filePaths: readonly string[]): WindowContext;
  /** Add a background tab without changing the active file. */
  addOpenFile(windowId: string, filePath: string): WindowContext;
  /** Remove one open tab; the first remaining tab becomes active. */
  removeOpenFile(windowId: string, filePath: string): WindowContext;
  // OpenCoordinator/Task 8 contract: registry snapshots expose all tabs in
  // order with the active file first; use these methods to add/remove/switch
  // without losing background tabs.
  sendToWindow(windowId: string, event: IpcEventChannel, payload: unknown): void;
  onClosed(listener: (windowId: string) => void): () => void;
}

interface ResolvedEntry {
  url: string;
  isDev: boolean;
}

export interface RendererEntryOptions {
  env?: NodeJS.ProcessEnv;
  isDev?: boolean;
  isPackaged?: boolean;
}

const RENDERER_ENTRY_RELATIVE_PATH = path.join('..', 'renderer', 'index.html');

function getBuiltRendererUrl(): string {
  return pathToFileURL(path.join(import.meta.dirname, RENDERER_ENTRY_RELATIVE_PATH)).href;
}

function isDefaultAppLaunch(): boolean {
  const runtimeProcess: NodeJS.Process & { defaultApp?: boolean } = process;
  return runtimeProcess.defaultApp === true;
}

/** True only for the centralized loopback Vite dev server origins. */
export function isTrustedDevServerUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    if (parsed.username !== '' || parsed.password !== '') {
      return false;
    }
    return (
      parsed.protocol === 'http:' &&
      (VITE_DEV_SERVER_ORIGINS as readonly string[]).includes(parsed.origin)
    );
  } catch {
    return false;
  }
}

function isTrustedBuiltRendererUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'file:') {
      return false;
    }
    return pathKey(fileURLToPath(parsed)) === pathKey(fileURLToPath(getBuiltRendererUrl()));
  } catch {
    return false;
  }
}

/**
 * Resolve the renderer entry URL. The dev server environment variable is only
 * honored when the app is not packaged, development is not explicitly
 * disabled, and the URL matches a trusted local loopback dev origin.
 */
export function resolveRendererEntry(options: RendererEntryOptions = {}): ResolvedEntry {
  const env = options.env ?? process.env;
  const builtUrl = getBuiltRendererUrl();
  const packaged = options.isPackaged ?? !isDefaultAppLaunch();
  if (packaged) {
    return { url: builtUrl, isDev: false };
  }

  if (options.isDev !== false) {
    const devServerUrl = env[DEV_SERVER_URL_ENV];
    if (devServerUrl && isTrustedDevServerUrl(devServerUrl)) {
      return { url: devServerUrl, isDev: true };
    }
  }

  return { url: builtUrl, isDev: options.isDev === true };
}

function resolveManagerEntry(deps: WindowManagerDeps): ResolvedEntry {
  if (deps.entryUrl === undefined) {
    return resolveRendererEntry({ isDev: deps.isDev, isPackaged: deps.isPackaged });
  }
  if (isTrustedDevServerUrl(deps.entryUrl)) {
    return { url: deps.entryUrl, isDev: deps.isDev ?? true };
  }
  if (isTrustedBuiltRendererUrl(deps.entryUrl)) {
    return { url: deps.entryUrl, isDev: deps.isDev ?? false };
  }
  throw new AppError('INVALID_PAYLOAD');
}

/**
 * Only the application entry URL may be navigated to inside a window.
 * Dev http(s) entries allow same-origin Vite navigation; built file entries
 * require the exact same local file path.
 */
export function isAllowedAppUrl(candidate: string, entryUrl: string): boolean {
  try {
    const candidateUrl = new URL(candidate);
    const entry = new URL(entryUrl);
    if (entry.protocol === 'file:') {
      if (candidateUrl.protocol !== 'file:') {
        return false;
      }
      return pathKey(fileURLToPath(candidateUrl)) === pathKey(fileURLToPath(entry));
    }
    if (entry.protocol === 'http:' || entry.protocol === 'https:') {
      return candidateUrl.origin === entry.origin;
    }
    return candidateUrl.href === entry.href;
  } catch {
    return false;
  }
}

function toWindowContext(record: WindowRecord): WindowContext {
  return {
    windowId: record.id,
    kind: record.kind,
    workspacePath: record.workspacePath,
    filePath:
      record.activeFilePath !== undefined ? record.activeFilePath : (record.filePaths[0] ?? null),
    allowedRoots: [...record.allowedRoots],
  };
}

function dedupeFilePaths(filePaths: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const filePath of filePaths) {
    const key = pathKey(filePath);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(filePath);
  }
  return result;
}

/**
 * Resolve the open-tab list when the active file changes.
 * Workspace windows keep background tabs and move the active file to the
 * front (`filePaths[0]` is the active file); single-file windows hold one.
 */
function resolveFilePathsForActive(
  existing: WindowRecord,
  kind: WindowRecord['kind'],
  filePath: string | null,
): string[] {
  if (filePath === null) {
    return [];
  }
  if (kind === 'single-file') {
    return [filePath];
  }
  const key = pathKey(filePath);
  const existingIndex = existing.filePaths.findIndex((candidate) => pathKey(candidate) === key);
  if (existingIndex === -1) {
    return [filePath, ...existing.filePaths];
  }
  const active = existing.filePaths[existingIndex];
  if (active === undefined) {
    return [filePath, ...existing.filePaths];
  }
  return [active, ...existing.filePaths.filter((_, index) => index !== existingIndex)];
}

/**
 * Owns window lifecycle and security guards. BrowserWindows are created
 * through injected factories so the manager stays unit-testable without
 * Electron, while production wires real BrowserWindow/session/loadURL ports.
 */
export function createWindowManager(deps: WindowManagerDeps): WindowManager {
  const { registry } = deps;
  const windows = new Map<string, BrowserWindowLike>();
  const closedListeners = new Set<(windowId: string) => void>();
  const securedSessions = new Set<CspSessionLike>();
  const entry: ResolvedEntry = resolveManagerEntry(deps);

  const notifyClosed = (windowId: string): void => {
    deps.onWindowClosed?.(windowId);
    deps.onClosed?.(windowId);
    for (const listener of closedListeners) {
      listener(windowId);
    }
  };

  const handleClosed = (windowId: string): void => {
    if (!windows.delete(windowId)) {
      return;
    }
    if (registry.get(windowId)) {
      registry.remove(windowId);
    }
    notifyClosed(windowId);
  };

  const secureWebContents = (webContents: WebContentsLike): void => {
    webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    webContents.on('will-navigate', (event, url) => {
      if (!isAllowedAppUrl(url, entry.url)) {
        event.preventDefault();
      }
    });
    const windowSession = webContents.session;
    if (windowSession && !securedSessions.has(windowSession)) {
      securedSessions.add(windowSession);
      installContentSecurityPolicy(windowSession, entry.isDev);
    }
  };

  const requireWindow = (windowId: string): BrowserWindowLike => {
    const window = windows.get(windowId);
    if (!window) {
      throw new AppError('INVALID_PAYLOAD');
    }
    return window;
  };

  const sendValidated = (windowId: string, event: IpcEventChannel, payload: unknown): void => {
    const knownEvents = Object.values(IPC_EVENTS) as readonly string[];
    if (!knownEvents.includes(event)) {
      throw new AppError('INVALID_PAYLOAD');
    }
    const window = requireWindow(windowId);
    if (window.webContents.isDestroyed?.()) {
      throw new AppError('INVALID_PAYLOAD');
    }
    window.webContents.send(event, payload);
  };

  const emitContextChanged = (windowId: string, context: WindowContext): void => {
    sendValidated(windowId, IPC_EVENTS.windowOnContextChanged, context);
  };

  return {
    create(context: Omit<WindowContext, 'windowId'>): WindowContext {
      const id = randomUUID();
      const record: WindowRecord = {
        id,
        kind: context.kind,
        workspacePath: context.workspacePath,
        filePaths: context.filePath === null ? [] : [context.filePath],
        allowedRoots: [...context.allowedRoots],
      };
      const added = registry.add(record);

      let window: BrowserWindowLike;
      const initialState = deps.resolveInitialWindowState?.(context.kind);
      try {
        const options = buildBrowserWindowOptions(entry.url, deps.preloadPath, deps.appIconPath, {
          ...(initialState === undefined ? {} : { bounds: initialState.bounds }),
          minSize: WINDOW_MIN_SIZE,
        });
        window = deps.createWindow(options);
      } catch (error) {
        registry.remove(id);
        throw error;
      }
      if (initialState?.maximized === true) {
        window.maximize?.();
      }

      windows.set(id, window);
      secureWebContents(window.webContents);
      window.on('closed', () => {
        handleClosed(id);
      });
      // 真实 OS 焦点切换必须回写注册表，菜单命令、打开协调与提示路由都依赖 focusedId。
      window.on('focus', () => {
        if (registry.get(id)) {
          registry.setFocused(id);
        }
      });
      registry.focusedId = id;

      void Promise.resolve(deps.loadUrl(window.webContents, entry.url)).catch(() => {
        // Load failures surface through Electron's did-fail-load in production;
        // creation itself still returns the registered context.
      });

      return toWindowContext(added);
    },

    close(windowId: string): void {
      const window = windows.get(windowId);
      if (!window) {
        return;
      }
      if (window.close) {
        window.close();
        return;
      }
      handleClosed(windowId);
    },

    get(windowId: string): WindowContext | undefined {
      const record = registry.get(windowId);
      return record ? toWindowContext(record) : undefined;
    },

    list(): WindowContext[] {
      return registry.list().map(toWindowContext);
    },

    setFocused(windowId: string): void {
      registry.setFocused(windowId);
      const window = windows.get(windowId);
      if (!window) {
        return;
      }
      if (window.isMinimized?.()) {
        window.restore?.();
      }
      window.focus?.();
    },

    updateContext(
      windowId: string,
      patch: Partial<Omit<WindowContext, 'windowId'>>,
    ): WindowContext {
      const existing = registry.get(windowId);
      if (!existing || !windows.has(windowId)) {
        throw new AppError('INVALID_PAYLOAD');
      }
      const recordPatch: Partial<Omit<WindowRecord, 'id'>> = {};
      if (patch.kind !== undefined) {
        recordPatch.kind = patch.kind;
      }
      if (patch.workspacePath !== undefined) {
        recordPatch.workspacePath = patch.workspacePath;
      }
      if (patch.allowedRoots !== undefined) {
        recordPatch.allowedRoots = [...patch.allowedRoots];
      }
      if (patch.filePath !== undefined) {
        recordPatch.filePaths = resolveFilePathsForActive(
          existing,
          patch.kind ?? existing.kind,
          patch.filePath,
        );
        if (existing.activeFilePath !== undefined) {
          recordPatch.activeFilePath = patch.filePath;
        }
      }
      const updated = registry.update(windowId, recordPatch);
      const context = toWindowContext(updated);
      emitContextChanged(windowId, context);
      return context;
    },

    setOpenFiles(windowId: string, filePaths: readonly string[]): WindowContext {
      if (!windows.has(windowId)) {
        throw new AppError('INVALID_PAYLOAD');
      }
      const existing = registry.get(windowId);
      const nextFiles = dedupeFilePaths(filePaths);
      const updated = registry.update(windowId, {
        filePaths: nextFiles,
        ...(existing?.activeFilePath === undefined ? {} : { activeFilePath: nextFiles[0] ?? null }),
      });
      const context = toWindowContext(updated);
      emitContextChanged(windowId, context);
      return context;
    },

    addOpenFile(windowId: string, filePath: string): WindowContext {
      const existing = registry.get(windowId);
      if (!existing || !windows.has(windowId)) {
        throw new AppError('INVALID_PAYLOAD');
      }
      const key = pathKey(filePath);
      if (existing.filePaths.some((candidate) => pathKey(candidate) === key)) {
        return toWindowContext(existing);
      }
      const updated = registry.update(windowId, {
        filePaths: [...existing.filePaths, filePath],
      });
      const context = toWindowContext(updated);
      emitContextChanged(windowId, context);
      return context;
    },

    removeOpenFile(windowId: string, filePath: string): WindowContext {
      const existing = registry.get(windowId);
      if (!existing || !windows.has(windowId)) {
        throw new AppError('INVALID_PAYLOAD');
      }
      const key = pathKey(filePath);
      const remaining = existing.filePaths.filter((candidate) => pathKey(candidate) !== key);
      if (remaining.length === existing.filePaths.length) {
        return toWindowContext(existing);
      }
      const activeRemoved =
        existing.activeFilePath !== undefined &&
        existing.activeFilePath !== null &&
        pathKey(existing.activeFilePath) === key;
      const updated = registry.update(windowId, {
        filePaths: remaining,
        ...(activeRemoved ? { activeFilePath: remaining[0] ?? null } : {}),
      });
      const context = toWindowContext(updated);
      emitContextChanged(windowId, context);
      return context;
    },

    sendToWindow(windowId: string, event: IpcEventChannel, payload: unknown): void {
      sendValidated(windowId, event, payload);
    },

    onClosed(listener: (windowId: string) => void): () => void {
      closedListeners.add(listener);
      return () => {
        closedListeners.delete(listener);
      };
    },
  };
}
