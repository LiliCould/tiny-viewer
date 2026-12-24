import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { BrowserWindowConstructorOptions } from 'electron';
import { DEV_SERVER_URL_ENV } from '../../shared/constants/dev';
import { IPC_EVENTS, type IpcEventChannel } from '../../shared/constants/ipc';
import { AppError } from '../../shared/errors';
import type { WindowContext, WindowRecord } from '../../shared/types';
import { pathKey } from '../platform/path';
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
  close?(): void;
  focus?(): void;
  restore?(): void;
  isMinimized?(): boolean;
}

export interface WindowManagerDeps {
  createWindow(options: BrowserWindowConstructorOptions): BrowserWindowLike;
  registry: WindowRegistry;
  preloadPath: string;
  loadUrl(webContents: WebContentsLike, url: string): Promise<void>;
  /** App entry URL; defaults to the dev server URL or built renderer file. */
  entryUrl?: string;
  /** Override dev/prod CSP detection; inferred from entryUrl otherwise. */
  isDev?: boolean;
  /** Called after a window closes so OpenCoordinator can release file claims. */
  onWindowClosed?: (windowId: string) => void;
  /** Alias for onWindowClosed. */
  onClosed?: (windowId: string) => void;
}

export interface WindowManager {
  create(context: Omit<WindowContext, 'windowId'>): WindowContext;
  close(windowId: string): void;
  get(windowId: string): WindowContext | undefined;
  list(): WindowContext[];
  setFocused(windowId: string): void;
  updateContext(windowId: string, patch: Partial<Omit<WindowContext, 'windowId'>>): WindowContext;
  sendToWindow(windowId: string, event: IpcEventChannel, payload: unknown): void;
  onClosed(listener: (windowId: string) => void): () => void;
}

interface ResolvedEntry {
  url: string;
  isDev: boolean;
}

const RENDERER_ENTRY_RELATIVE_PATH = path.join('..', 'renderer', 'index.html');

/** Resolve the renderer entry URL from the environment or the built output. */
export function resolveRendererEntry(env: NodeJS.ProcessEnv = process.env): ResolvedEntry {
  const devServerUrl = env[DEV_SERVER_URL_ENV];
  if (devServerUrl && devServerUrl.trim().length > 0) {
    return { url: devServerUrl, isDev: true };
  }
  return {
    url: pathToFileURL(path.join(import.meta.dirname, RENDERER_ENTRY_RELATIVE_PATH)).href,
    isDev: false,
  };
}

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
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
    filePath: record.filePaths[0] ?? null,
    allowedRoots: [...record.allowedRoots],
  };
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
  const entry: ResolvedEntry = deps.entryUrl
    ? { url: deps.entryUrl, isDev: deps.isDev ?? isHttpUrl(deps.entryUrl) }
    : resolveRendererEntry();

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
      try {
        const options = buildBrowserWindowOptions(entry.url, deps.preloadPath);
        window = deps.createWindow(options);
      } catch (error) {
        registry.remove(id);
        throw error;
      }

      windows.set(id, window);
      secureWebContents(window.webContents);
      window.on('closed', () => {
        handleClosed(id);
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
      if (!windows.has(windowId)) {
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
        recordPatch.filePaths = patch.filePath === null ? [] : [patch.filePath];
      }
      const updated = registry.update(windowId, recordPatch);
      const context = toWindowContext(updated);
      this.sendToWindow(windowId, IPC_EVENTS.windowOnContextChanged, context);
      return context;
    },

    sendToWindow(windowId: string, event: IpcEventChannel, payload: unknown): void {
      const knownEvents = Object.values(IPC_EVENTS) as readonly string[];
      if (!knownEvents.includes(event)) {
        throw new AppError('INVALID_PAYLOAD');
      }
      const window = requireWindow(windowId);
      if (window.webContents.isDestroyed?.()) {
        throw new AppError('INVALID_PAYLOAD');
      }
      window.webContents.send(event, payload);
    },

    onClosed(listener: (windowId: string) => void): () => void {
      closedListeners.add(listener);
      return () => {
        closedListeners.delete(listener);
      };
    },
  };
}
