import { describe, expect, it, vi } from 'vitest';
import { pathToFileURL } from 'node:url';
import {
  createWindowManager,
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
  readonly close = vi.fn(() => {
    this.emitClosed();
  });
  private closedListeners: Array<() => void> = [];

  on(event: 'closed', listener: () => void): void {
    if (event === 'closed') {
      this.closedListeners.push(listener);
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
}

function createHarness(entryUrl = pathToFileURL('C:\\app\\renderer\\index.html').href) {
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
    entryUrl,
    onWindowClosed,
  });
  return { manager, registry, createdWindows, loadUrl, createWindow, onWindowClosed, entryUrl };
}

const workspaceContext: Omit<WindowContext, 'windowId'> = {
  kind: 'workspace',
  workspacePath: 'C:\\Notes',
  filePath: null,
  allowedRoots: ['C:\\Notes'],
};

describe('createWindowManager', () => {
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

  it('closes a window through the underlying window', () => {
    const harness = createHarness();
    const context = harness.manager.create(workspaceContext);

    harness.manager.close(context.windowId);
    expect(harness.createdWindows[0].close).toHaveBeenCalled();
    expect(harness.registry.get(context.windowId)).toBeUndefined();
  });
});
