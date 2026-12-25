import { describe, expect, it, vi } from 'vitest';
import {
  createWindowManager,
  resolveRendererEntry,
  type BrowserWindowLike,
  type WebContentsLike,
  type WillNavigateEventLike,
} from '../../src/main/window/manager';
import type {
  CspSessionLike,
  HeadersReceivedDetailsLike,
  HeadersReceivedResponseLike,
} from '../../src/main/window/csp';
import { WindowRegistry } from '../../src/main/window/registry';
import { AppError } from '../../src/shared/errors';
import { DEV_SERVER_URL_ENV } from '../../src/shared/constants/dev';
import { IPC_EVENTS } from '../../src/shared/constants/ipc';
import type { WindowContext } from '../../src/shared/types';

type HeadersListener = (
  details: HeadersReceivedDetailsLike,
  callback: (response: HeadersReceivedResponseLike) => void,
) => void;

class FakeWebContents implements WebContentsLike {
  readonly sent: Array<{ channel: string; payload: unknown }> = [];
  openHandler: ((details: { url: string }) => { action: 'deny' | 'allow' }) | null = null;
  private readonly navigateListeners: Array<(event: WillNavigateEventLike, url: string) => void> =
    [];
  headersListener: HeadersListener | null = null;
  readonly session: CspSessionLike = {
    webRequest: {
      onHeadersReceived: vi.fn((_filter: { urls: string[] }, listener: HeadersListener) => {
        this.headersListener = listener;
      }),
    },
  };

  on(event: 'will-navigate', listener: (event: WillNavigateEventLike, url: string) => void): void {
    if (event === 'will-navigate') {
      this.navigateListeners.push(listener);
    }
  }

  send(channel: string, payload: unknown): void {
    this.sent.push({ channel, payload });
  }

  setWindowOpenHandler(handler: (details: { url: string }) => { action: 'deny' | 'allow' }): void {
    this.openHandler = handler;
  }

  emitNavigate(event: WillNavigateEventLike, url: string): void {
    for (const listener of this.navigateListeners) {
      listener(event, url);
    }
  }

  isDestroyed(): boolean {
    return false;
  }
}

class FakeWindow implements BrowserWindowLike {
  readonly webContents = new FakeWebContents();
  readonly focus = vi.fn();
  readonly restore = vi.fn();
  readonly maximize = vi.fn();
  readonly close = vi.fn(() => {
    this.emitClosed();
  });
  private closedListeners: Array<() => void> = [];
  private focusListeners: Array<() => void> = [];

  on(event: 'closed' | 'focus', listener: () => void): void {
    if (event === 'closed') {
      this.closedListeners.push(listener);
    } else {
      this.focusListeners.push(listener);
    }
  }

  isMinimized(): boolean {
    return false;
  }

  emitClosed(): void {
    for (const listener of this.closedListeners) {
      listener();
    }
  }

  emitFocus(): void {
    for (const listener of this.focusListeners) {
      listener();
    }
  }
}

const builtEntryUrl = resolveRendererEntry({ env: {}, isPackaged: true }).url;

interface HarnessOptions {
  /** `null` omits entryUrl so the manager resolves it from options/env. */
  entryUrl?: string | null;
  isDev?: boolean;
  isPackaged?: boolean;
  appIconPath?: string;
  resolveInitialWindowState?: (kind: 'workspace' | 'single-file') => {
    bounds: { x: number; y: number; width: number; height: number };
    maximized: boolean;
  };
}

function createHarnessWith(options: HarnessOptions = {}) {
  const registry = new WindowRegistry();
  const createdWindows: FakeWindow[] = [];
  const loadUrl = vi.fn(async () => undefined);
  const onWindowClosed = vi.fn();
  const createWindow = vi.fn((_options: unknown) => {
    const window = new FakeWindow();
    createdWindows.push(window);
    return window as unknown as BrowserWindowLike;
  });
  const manager = createWindowManager({
    createWindow,
    registry,
    preloadPath: 'C:\\app\\out\\preload\\index.cjs',
    loadUrl,
    onWindowClosed,
    ...(options.entryUrl === null || options.entryUrl === undefined
      ? {}
      : { entryUrl: options.entryUrl }),
    ...(options.isDev === undefined ? {} : { isDev: options.isDev }),
    ...(options.isPackaged === undefined ? {} : { isPackaged: options.isPackaged }),
    ...(options.appIconPath === undefined ? {} : { appIconPath: options.appIconPath }),
    ...(options.resolveInitialWindowState === undefined
      ? {}
      : { resolveInitialWindowState: options.resolveInitialWindowState }),
  });
  const entryUrl = options.entryUrl ?? builtEntryUrl;
  return { manager, registry, createdWindows, loadUrl, createWindow, onWindowClosed, entryUrl };
}

function createHarness(entryUrl: string = builtEntryUrl) {
  return createHarnessWith({ entryUrl });
}

const workspaceContext: Omit<WindowContext, 'windowId'> = {
  kind: 'workspace',
  workspacePath: 'C:\\Notes',
  filePath: null,
  allowedRoots: ['C:\\Notes'],
};

describe('createWindowManager', () => {
  it('passes the resolved app icon path to window creation', () => {
    const harness = createHarnessWith({ appIconPath: 'C:\\app\\build\\icon.png' });
    harness.manager.create(workspaceContext);

    expect(harness.createWindow).toHaveBeenCalledWith(
      expect.objectContaining({ icon: 'C:\\app\\build\\icon.png' }),
    );
  });

  it('applies clamped initial bounds/min size and maximizes restored windows', () => {
    const resolveInitialWindowState = vi.fn(() => ({
      bounds: { x: 30, y: 40, width: 1120, height: 720 },
      maximized: true,
    }));
    const harness = createHarnessWith({ resolveInitialWindowState });
    harness.manager.create(workspaceContext);

    expect(resolveInitialWindowState).toHaveBeenCalledWith('workspace');
    expect(harness.createWindow).toHaveBeenCalledWith(
      expect.objectContaining({
        x: 30,
        y: 40,
        width: 1120,
        height: 720,
        minWidth: 720,
        minHeight: 480,
      }),
    );
    expect(harness.createdWindows[0]?.maximize).toHaveBeenCalledTimes(1);
  });

  it('creates a window, registers its record, loads the entry URL and returns context', async () => {
    const harness = createHarness();
    const context = harness.manager.create(workspaceContext);

    expect(context.windowId).toBeTruthy();
    expect(context).toEqual({ windowId: context.windowId, ...workspaceContext });
    expect(harness.registry.list()).toEqual([
      {
        id: context.windowId,
        kind: 'workspace',
        workspacePath: 'C:\\Notes',
        filePaths: [],
        allowedRoots: ['C:\\Notes'],
      },
    ]);
    expect(harness.createdWindows).toHaveLength(1);
    expect(harness.createWindow).toHaveBeenCalledWith(
      expect.objectContaining({
        webPreferences: expect.objectContaining({
          contextIsolation: true,
          sandbox: true,
          nodeIntegration: false,
          webSecurity: true,
          preload: 'C:\\app\\out\\preload\\index.cjs',
        }),
      }),
    );
    await Promise.resolve();
    expect(harness.loadUrl).toHaveBeenCalledWith(expect.anything(), harness.entryUrl);
    expect(harness.manager.get(context.windowId)).toEqual(context);
    expect(harness.manager.list()).toEqual([context]);
  });

  it('supports welcome workspace and single-file contexts', () => {
    const harness = createHarness();
    const welcome = harness.manager.create({
      kind: 'workspace',
      workspacePath: null,
      filePath: null,
      allowedRoots: [],
    });
    const single = harness.manager.create({
      kind: 'single-file',
      workspacePath: null,
      filePath: 'C:\\Notes\\a.md',
      allowedRoots: ['C:\\Notes'],
    });

    expect(harness.registry.findByFile('c:/notes/A.MD')?.id).toBe(single.windowId);
    expect(harness.registry.get(welcome.windowId)?.workspacePath).toBeNull();
    expect(harness.manager.get(single.windowId)?.filePath).toBe('C:\\Notes\\a.md');
  });

  it('installs CSP and denies new windows and external navigation', () => {
    const harness = createHarness();
    harness.manager.create(workspaceContext);
    const window = harness.createdWindows[0];
    const webContents = window.webContents;

    expect(webContents.openHandler).not.toBeNull();
    expect(webContents.openHandler?.({ url: 'https://example.com' })).toEqual({ action: 'deny' });

    const allowedEvent = {
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
    };
    webContents.emitNavigate(allowedEvent, harness.entryUrl);
    expect(allowedEvent.defaultPrevented).toBe(false);

    const externalEvent = {
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
    };
    webContents.emitNavigate(externalEvent, 'https://evil.example/');
    expect(externalEvent.defaultPrevented).toBe(true);

    expect(webContents.session.webRequest.onHeadersReceived).toHaveBeenCalledTimes(1);
    const headersListener = webContents.headersListener;
    expect(headersListener).not.toBeNull();
    const callback = vi.fn();
    headersListener?.({ responseHeaders: { 'X-Test': ['1'] } }, callback);
    expect(callback).toHaveBeenCalledWith({
      responseHeaders: expect.objectContaining({
        'X-Test': ['1'],
        'Content-Security-Policy': [expect.stringContaining("script-src 'self'")],
      }),
    });
  });

  it('removes closed windows from the registry and notifies listeners', () => {
    const harness = createHarness();
    const closedListener = vi.fn();
    harness.manager.onClosed(closedListener);
    const context = harness.manager.create(workspaceContext);
    harness.manager.setFocused(context.windowId);
    expect(harness.registry.focusedId).toBe(context.windowId);

    harness.createdWindows[0].emitClosed();

    expect(harness.registry.get(context.windowId)).toBeUndefined();
    expect(harness.registry.focusedId).toBeNull();
    expect(harness.onWindowClosed).toHaveBeenCalledWith(context.windowId);
    expect(closedListener).toHaveBeenCalledWith(context.windowId);
  });

  it('updates contexts, sends typed events and validates unknown windows', () => {
    const harness = createHarness();
    const context = harness.manager.create(workspaceContext);

    const updated = harness.manager.updateContext(context.windowId, {
      filePath: 'C:\\Notes\\a.md',
      allowedRoots: ['C:\\Notes', 'C:\\Notes\\sub'],
    });
    expect(updated.filePath).toBe('C:\\Notes\\a.md');
    expect(harness.registry.get(context.windowId)?.filePaths).toEqual(['C:\\Notes\\a.md']);
    expect(harness.createdWindows[0].webContents.sent).toContainEqual({
      channel: IPC_EVENTS.windowOnContextChanged,
      payload: updated,
    });

    harness.manager.sendToWindow(context.windowId, IPC_EVENTS.windowOnFocusFile, {
      filePath: 'C:\\Notes\\a.md',
    });
    expect(harness.createdWindows[0].webContents.sent).toContainEqual({
      channel: IPC_EVENTS.windowOnFocusFile,
      payload: { filePath: 'C:\\Notes\\a.md' },
    });

    expect(() =>
      harness.manager.sendToWindow('missing', IPC_EVENTS.windowOnFocusFile, {
        filePath: 'a.md',
      }),
    ).toThrowError(AppError);
    expect(() => harness.manager.updateContext('missing', { filePath: null })).toThrowError(
      AppError,
    );
    expect(() => harness.manager.setFocused('missing')).toThrowError(AppError);
  });

  it('focuses the window and updates registry when focus changes', () => {
    const harness = createHarness();
    harness.manager.create(workspaceContext);
    const second = harness.manager.create(workspaceContext);

    harness.manager.setFocused(second.windowId);
    expect(harness.registry.focusedId).toBe(second.windowId);
    expect(harness.createdWindows[1].focus).toHaveBeenCalled();
  });

  it('tracks real OS focus transitions from window focus events', () => {
    const harness = createHarness();
    const first = harness.manager.create(workspaceContext);
    const second = harness.manager.create(workspaceContext);
    expect(harness.registry.focusedId).toBe(second.windowId);

    harness.createdWindows[0].emitFocus();
    expect(harness.registry.focusedId).toBe(first.windowId);

    harness.createdWindows[1].emitFocus();
    expect(harness.registry.focusedId).toBe(second.windowId);
  });

  it('closes a window through the underlying window', () => {
    const harness = createHarness();
    const context = harness.manager.create(workspaceContext);

    harness.manager.close(context.windowId);
    expect(harness.createdWindows[0].close).toHaveBeenCalled();
    expect(harness.registry.get(context.windowId)).toBeUndefined();
  });

  it('preserves background tabs when switching the active file in a workspace window', () => {
    const harness = createHarness();
    const context = harness.manager.create({
      kind: 'workspace',
      workspacePath: null,
      filePath: null,
      allowedRoots: ['C:\\Notes'],
    });

    const first = harness.manager.updateContext(context.windowId, { filePath: 'C:\\Notes\\a.md' });
    expect(first.filePath).toBe('C:\\Notes\\a.md');

    const second = harness.manager.updateContext(context.windowId, { filePath: 'C:\\Notes\\b.md' });
    expect(second.filePath).toBe('C:\\Notes\\b.md');
    expect(harness.registry.get(context.windowId)?.filePaths).toEqual([
      'C:\\Notes\\b.md',
      'C:\\Notes\\a.md',
    ]);
    expect(harness.registry.findByFile('c:/notes/A.MD')?.id).toBe(context.windowId);

    const switched = harness.manager.updateContext(context.windowId, {
      filePath: 'C:\\Notes\\a.md',
    });
    expect(switched.filePath).toBe('C:\\Notes\\a.md');
    expect(harness.registry.get(context.windowId)?.filePaths).toEqual([
      'C:\\Notes\\a.md',
      'C:\\Notes\\b.md',
    ]);

    const synced = harness.manager.setOpenFiles(context.windowId, [
      'C:\\Notes\\b.md',
      'C:\\Notes\\c.md',
    ]);
    expect(synced.filePath).toBe('C:\\Notes\\b.md');
    expect(harness.registry.get(context.windowId)?.filePaths).toEqual([
      'C:\\Notes\\b.md',
      'C:\\Notes\\c.md',
    ]);
    expect(harness.registry.findByFile('C:\\Notes\\a.md')).toBeUndefined();

    const added = harness.manager.addOpenFile(context.windowId, 'C:\\Notes\\d.md');
    expect(added.filePath).toBe('C:\\Notes\\b.md');
    expect(harness.registry.get(context.windowId)?.filePaths).toEqual([
      'C:\\Notes\\b.md',
      'C:\\Notes\\c.md',
      'C:\\Notes\\d.md',
    ]);

    const removed = harness.manager.removeOpenFile(context.windowId, 'c:\\notes\\C.MD');
    expect(removed.filePath).toBe('C:\\Notes\\b.md');
    expect(harness.registry.get(context.windowId)?.filePaths).toEqual([
      'C:\\Notes\\b.md',
      'C:\\Notes\\d.md',
    ]);
  });

  it('keeps single-file windows limited to one file when its context updates', () => {
    const harness = createHarness();
    const context = harness.manager.create({
      kind: 'single-file',
      workspacePath: null,
      filePath: 'C:\\Notes\\a.md',
      allowedRoots: ['C:\\Notes'],
    });

    const replaced = harness.manager.updateContext(context.windowId, {
      filePath: 'C:\\Notes\\b.md',
    });
    expect(replaced.filePath).toBe('C:\\Notes\\b.md');
    expect(harness.registry.get(context.windowId)?.filePaths).toEqual(['C:\\Notes\\b.md']);
    expect(() => harness.manager.addOpenFile(context.windowId, 'C:\\Notes\\c.md')).toThrowError(
      AppError,
    );
  });

  it('resolves trusted dev URLs only when development is allowed', () => {
    expect(
      resolveRendererEntry({
        env: { [DEV_SERVER_URL_ENV]: 'http://localhost:5173' },
        isPackaged: true,
      }),
    ).toEqual({ url: builtEntryUrl, isDev: false });
    expect(
      resolveRendererEntry({
        env: { [DEV_SERVER_URL_ENV]: 'http://localhost:5173' },
        isPackaged: false,
      }),
    ).toEqual({ url: 'http://localhost:5173', isDev: true });
    expect(
      resolveRendererEntry({
        env: { [DEV_SERVER_URL_ENV]: 'https://evil.example' },
        isPackaged: false,
      }),
    ).toEqual({ url: builtEntryUrl, isDev: false });
    expect(
      resolveRendererEntry({
        env: { [DEV_SERVER_URL_ENV]: 'http://localhost:5173' },
        isPackaged: false,
        isDev: false,
      }),
    ).toEqual({ url: builtEntryUrl, isDev: false });
    expect(resolveRendererEntry({ env: {}, isPackaged: false, isDev: true })).toEqual({
      url: builtEntryUrl,
      isDev: true,
    });
  });

  it('ignores dev server env in packaged builds and rejects untrusted explicit entry URLs', async () => {
    const original = process.env[DEV_SERVER_URL_ENV];
    process.env[DEV_SERVER_URL_ENV] = 'https://evil.example/app';
    try {
      const production = createHarnessWith({ entryUrl: null, isPackaged: true });
      production.manager.create(workspaceContext);
      await Promise.resolve();
      expect(production.loadUrl).toHaveBeenCalledWith(expect.anything(), builtEntryUrl);

      const nonPackagedInvalidEnv = createHarnessWith({ entryUrl: null, isPackaged: false });
      nonPackagedInvalidEnv.manager.create(workspaceContext);
      await Promise.resolve();
      expect(nonPackagedInvalidEnv.loadUrl).toHaveBeenCalledWith(expect.anything(), builtEntryUrl);

      expect(() => createHarnessWith({ entryUrl: 'https://evil.example/app' })).toThrowError(
        AppError,
      );
    } finally {
      if (original === undefined) {
        delete process.env[DEV_SERVER_URL_ENV];
      } else {
        process.env[DEV_SERVER_URL_ENV] = original;
      }
    }
  });

  it('loads the trusted loopback dev URL in development and honors isDev overrides', async () => {
    const original = process.env[DEV_SERVER_URL_ENV];
    process.env[DEV_SERVER_URL_ENV] = 'http://localhost:5173';
    try {
      const dev = createHarnessWith({ entryUrl: null, isPackaged: false });
      dev.manager.create(workspaceContext);
      await Promise.resolve();
      expect(dev.loadUrl).toHaveBeenCalledWith(expect.anything(), 'http://localhost:5173');

      const productionOverride = createHarnessWith({
        entryUrl: null,
        isPackaged: false,
        isDev: false,
      });
      productionOverride.manager.create(workspaceContext);
      await Promise.resolve();
      expect(productionOverride.loadUrl).toHaveBeenCalledWith(expect.anything(), builtEntryUrl);

      const forcedDevWithoutEnv = createHarnessWith({
        entryUrl: null,
        isPackaged: true,
        isDev: true,
      });
      forcedDevWithoutEnv.manager.create(workspaceContext);
      await Promise.resolve();
      expect(forcedDevWithoutEnv.loadUrl).toHaveBeenCalledWith(expect.anything(), builtEntryUrl);
    } finally {
      if (original === undefined) {
        delete process.env[DEV_SERVER_URL_ENV];
      } else {
        process.env[DEV_SERVER_URL_ENV] = original;
      }
    }
  });

  it('uses dev CSP when isDev is explicitly enabled without entryUrl', async () => {
    const dev = createHarnessWith({ entryUrl: null, isPackaged: false, isDev: true });
    dev.manager.create(workspaceContext);
    await Promise.resolve();

    const headersListener = dev.createdWindows[0].webContents.headersListener;
    expect(headersListener).not.toBeNull();
    const callback = vi.fn();
    headersListener?.({ responseHeaders: { 'X-Test': ['1'] } }, callback);
    expect(callback).toHaveBeenCalledWith({
      responseHeaders: expect.objectContaining({
        'X-Test': ['1'],
        'Content-Security-Policy': [expect.stringContaining('http://localhost:5173')],
      }),
    });
  });
});
