import { mkdir, mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppServices, type AppServices } from '../../src/main/app-services';
import type { KeyValueStore } from '../../src/main/config/store';
import { bindIpcSender, configureIpcGuards, type IpcSenderEvent } from '../../src/main/ipc/guards';
import {
  registerIpcHandlers,
  type IpcDialogPort,
  type IpcRegistrar,
  type IpcWindowPort,
} from '../../src/main/ipc/register';
import type { OpenService, OpenUiMessage, OpenUiPort } from '../../src/main/open/service';
import { normalizePath } from '../../src/main/platform/path';
import {
  createWindowManager,
  type BrowserWindowLike,
  type WebContentsLike,
  type WindowManager,
} from '../../src/main/window/manager';
import type { WindowRegistry } from '../../src/main/window/registry';
import {
  IPC,
  IPC_EVENTS,
  type IpcChannel,
  type IpcEventChannel,
} from '../../src/shared/constants/ipc';
import { LOG_WRITE_THROTTLE_MS } from '../../src/shared/constants/limits';
import { RECOVERY_SCHEMA_VERSION } from '../../src/shared/constants/storage';
import { AppError, type ErrorPayload } from '../../src/shared/errors';
import type {
  AppRestoreDraftRequest,
  AppRestoreDraftResponse,
  DialogMessageRequest,
  DialogMessageResponse,
  DialogOpenFileRequest,
  DialogOpenFileResponse,
  DialogOpenFolderRequest,
  DialogOpenFolderResponse,
  DialogSaveFileRequest,
  DialogSaveFileResponse,
  WindowCloseResponse,
} from '../../src/shared/schemas/ipc';
import type { RecoveryDraft } from '../../src/shared/schemas/recovery';
import type { Settings, WindowContext } from '../../src/shared/types';

type Envelope<T> = { ok: true; data: T } | { ok: false; error: ErrorPayload };

function expectOk<T>(result: Envelope<T>): T {
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error('Expected success envelope');
  }
  return result.data;
}

function expectError<T>(result: Envelope<T>): ErrorPayload {
  expect(result.ok).toBe(false);
  if (result.ok) {
    throw new Error('Expected error envelope');
  }
  return result.error;
}

function createMemoryStore(initial: Record<string, unknown> = {}): KeyValueStore {
  const data = new Map<string, unknown>(Object.entries(initial));
  return {
    get(key) {
      return data.get(key);
    },
    set(key, value) {
      data.set(key, value);
    },
  };
}

class FakeIpcRegistrar implements IpcRegistrar {
  private readonly handlers = new Map<
    IpcChannel,
    (event: IpcSenderEvent, payload: unknown) => Promise<unknown>
  >();

  handle(
    channel: IpcChannel,
    listener: (event: IpcSenderEvent, payload: unknown) => Promise<unknown>,
  ): void {
    this.handlers.set(channel, listener);
  }

  async invoke<T = unknown>(
    channel: IpcChannel,
    senderId: number,
    payload?: unknown,
  ): Promise<Envelope<T>> {
    const handler = this.handlers.get(channel);
    if (!handler) {
      throw new Error(`No handler registered for ${channel}`);
    }
    return (await handler({ sender: { id: senderId } }, payload)) as Envelope<T>;
  }
}

type ContextWithoutId = Omit<WindowContext, 'windowId'>;

interface SentEvent {
  windowId: string;
  event: IpcEventChannel;
  payload: unknown;
}

class FakeRegisterUi implements OpenUiPort {
  readonly createdContexts: ContextWithoutId[] = [];
  readonly replaced: Array<{ windowId: string; patch: Partial<ContextWithoutId> }> = [];
  readonly updated: Array<{ windowId: string; patch: Partial<ContextWithoutId> }> = [];
  readonly sent: SentEvent[] = [];
  readonly broadcasts: Array<{ event: IpcEventChannel; payload: unknown }> = [];
  readonly messages: OpenUiMessage[] = [];
  private nextId = 0;

  constructor(private readonly registry: WindowRegistry) {}

  createWindow(context: ContextWithoutId): WindowContext {
    const windowId = `ui-window-${++this.nextId}`;
    this.registry.add({
      id: windowId,
      kind: context.kind,
      workspacePath: context.workspacePath,
      filePaths: context.filePath === null ? [] : [context.filePath],
      allowedRoots: [...context.allowedRoots],
    });
    this.registry.setFocused(windowId);
    this.createdContexts.push(context);
    return { windowId, ...context, allowedRoots: [...context.allowedRoots] };
  }

  updateContext(windowId: string, patch: Partial<ContextWithoutId>): WindowContext {
    const existing = this.registry.get(windowId);
    if (!existing) {
      throw new AppError('INVALID_PAYLOAD');
    }
    const updated = this.registry.update(windowId, {
      ...(patch.kind === undefined ? {} : { kind: patch.kind }),
      ...(patch.workspacePath === undefined ? {} : { workspacePath: patch.workspacePath }),
      ...(patch.allowedRoots === undefined ? {} : { allowedRoots: [...patch.allowedRoots] }),
      ...(patch.filePath === undefined
        ? {}
        : {
            filePaths:
              patch.filePath === null
                ? []
                : [patch.filePath, ...existing.filePaths.filter((item) => item !== patch.filePath)],
          }),
    });
    this.updated.push({ windowId, patch });
    return {
      windowId,
      kind: updated.kind,
      workspacePath: updated.workspacePath,
      filePath: updated.filePaths[0] ?? null,
      allowedRoots: [...updated.allowedRoots],
    };
  }

  replaceContext(windowId: string, patch: Partial<ContextWithoutId>): WindowContext {
    const existing = this.registry.get(windowId);
    if (!existing) {
      throw new AppError('INVALID_PAYLOAD');
    }
    const updated = this.registry.update(windowId, {
      ...(patch.kind === undefined ? {} : { kind: patch.kind }),
      ...(patch.workspacePath === undefined ? {} : { workspacePath: patch.workspacePath }),
      ...(patch.allowedRoots === undefined ? {} : { allowedRoots: [...patch.allowedRoots] }),
      filePaths: patch.filePath === null || patch.filePath === undefined ? [] : [patch.filePath],
    });
    this.replaced.push({ windowId, patch });
    return {
      windowId,
      kind: updated.kind,
      workspacePath: updated.workspacePath,
      filePath: updated.filePaths[0] ?? null,
      allowedRoots: [...updated.allowedRoots],
    };
  }

  focusWindow(windowId: string): void {
    this.registry.setFocused(windowId);
  }

  sendToWindow(windowId: string, event: IpcEventChannel, payload: unknown): void {
    this.sent.push({ windowId, event, payload });
  }

  broadcast(event: IpcEventChannel, payload: unknown): void {
    this.broadcasts.push({ event, payload });
  }

  showMessage(message: OpenUiMessage): Promise<void> {
    this.messages.push(message);
    return Promise.resolve();
  }

  confirmReplaceContent(): boolean {
    return true;
  }
}

class FakeDialogs implements IpcDialogPort {
  openFolderResult: DialogOpenFolderResponse = { canceled: true };
  openFileResult: DialogOpenFileResponse = { canceled: true };
  saveFileResult: DialogSaveFileResponse = { canceled: true };
  messageResult: DialogMessageResponse = { confirmed: true };

  async openFolder(_request: DialogOpenFolderRequest): Promise<DialogOpenFolderResponse> {
    return this.openFolderResult;
  }

  async openFile(_request: DialogOpenFileRequest): Promise<DialogOpenFileResponse> {
    return this.openFileResult;
  }

  async saveFile(_request: DialogSaveFileRequest): Promise<DialogSaveFileResponse> {
    return this.saveFileResult;
  }

  async message(_request: DialogMessageRequest): Promise<DialogMessageResponse> {
    return this.messageResult;
  }
}

class FakeWindowPort implements IpcWindowPort {
  closeStatus: WindowCloseResponse = { status: 'intercepted' };
  closeWindow(_windowId: string): WindowCloseResponse {
    return this.closeStatus;
  }

  confirmCloseWindow(_windowId: string, confirmed: boolean): { closed: boolean } {
    return { closed: confirmed };
  }
}

class FakeWebContents implements WebContentsLike {
  readonly sent: Array<{ channel: string; payload: unknown }> = [];

  send(channel: string, payload: unknown): void {
    this.sent.push({ channel, payload });
  }

  setWindowOpenHandler(_handler: (details: { url: string }) => { action: 'deny' }): void {
    // 测试不验证新窗口拦截
  }

  on(
    _event: 'will-navigate',
    _listener: (event: { preventDefault(): void }, url: string) => void,
  ): void {
    // 测试不触发导航事件
  }

  isDestroyed(): boolean {
    return false;
  }
}

class FakeBrowserWindow implements BrowserWindowLike {
  readonly webContents = new FakeWebContents();
  private readonly closedListeners: Array<() => void> = [];

  on(event: 'closed', listener: () => void): void {
    if (event === 'closed') {
      this.closedListeners.push(listener);
    }
  }

  close(): void {
    this.emitClosed();
  }

  emitClosed(): void {
    for (const listener of this.closedListeners) {
      listener();
    }
  }
}

const restoreCalls: Array<{
  draft: RecoveryDraft;
  request: AppRestoreDraftRequest;
  senderWindowId: string;
}> = [];

const openServiceStub: OpenService = {
  async resolveOpenTarget(rawPath: string) {
    return { kind: 'file', path: rawPath };
  },
  async handleOpenRequest() {
    // 注册测试不验证打开服务内部流程
  },
  async handleOpenTargetRequest() {
    return { status: 'opened-current' };
  },
  async handleRestoreDraftRequest(
    draft,
    request,
    senderWindowId,
  ): Promise<AppRestoreDraftResponse> {
    restoreCalls.push({ draft, request, senderWindowId });
    return { status: request.choice === 'cancel' ? 'cancelled' : 'restored' };
  },
};

let tempDir: string;
let workspaceDir: string;
let otherDir: string;
let activeFile: string;
let backgroundFile: string;
let openFile: string;

beforeEach(async () => {
  restoreCalls.length = 0;
  tempDir = await mkdtemp(path.join(os.tmpdir(), 'tiny-viewer-ipc-register-'));
  workspaceDir = path.join(tempDir, '工作 区');
  otherDir = path.join(tempDir, 'other');
  await mkdir(workspaceDir, { recursive: true });
  await mkdir(otherDir, { recursive: true });
  activeFile = path.join(workspaceDir, 'active.md');
  backgroundFile = path.join(workspaceDir, 'background.md');
  openFile = path.join(otherDir, 'open.md');
  await writeFile(activeFile, 'active-original');
  await writeFile(backgroundFile, 'background-original');
  await writeFile(openFile, 'open-original');
});

afterEach(async () => {
  vi.useRealTimers();
  await rm(tempDir, { recursive: true, force: true });
});

interface Harness {
  services: AppServices;
  registrar: FakeIpcRegistrar;
  ui: FakeRegisterUi;
  dialogs: FakeDialogs;
  windowPort: FakeWindowPort;
  manager: WindowManager;
  createdWindows: FakeBrowserWindow[];
  logEntries: Array<{ message: string; error: unknown }>;
  configChanges: Settings[];
  registration: ReturnType<typeof registerIpcHandlers>;
  invoke<T = unknown>(
    channel: IpcChannel,
    senderId: number,
    payload?: unknown,
  ): Promise<Envelope<T>>;
  addWindow(
    id: string,
    context: ContextWithoutId & { filePaths?: string[] },
    senderId: number,
  ): void;
  dispose(): void;
}

function createHarness(): Harness {
  const logEntries: Array<{ message: string; error: unknown }> = [];
  const services = createAppServices({
    userDataPath: path.join(tempDir, 'userData'),
    configStore: createMemoryStore(),
    projectStore: createMemoryStore(),
    log: (message, error) => {
      logEntries.push({ message, error });
    },
  });
  const registrar = new FakeIpcRegistrar();
  const ui = new FakeRegisterUi(services.windows);
  const dialogs = new FakeDialogs();
  const windowPort = new FakeWindowPort();
  const createdWindows: FakeBrowserWindow[] = [];
  const manager = createWindowManager({
    createWindow: () => {
      const window = new FakeBrowserWindow();
      createdWindows.push(window);
      return window;
    },
    registry: services.windows,
    preloadPath: 'C:\\app\\out\\preload\\index.cjs',
    loadUrl: async () => undefined,
  });
  const configChanges: Settings[] = [];

  configureIpcGuards({
    registry: services.windows,
    logError: (message, error) => {
      logEntries.push({ message, error });
    },
  });

  const registration = registerIpcHandlers({
    ipcMain: registrar,
    services,
    windows: manager,
    ui,
    openService: openServiceStub,
    dialogs,
    windowPort,
    getAppInfo: () => ({ name: 'tiny-viewer', version: '0.1.0', isDev: true }),
    onConfigChanged: (settings) => {
      configChanges.push(settings);
    },
  });

  const addWindow = (
    id: string,
    context: ContextWithoutId & { filePaths?: string[] },
    senderId: number,
  ): void => {
    const filePaths = context.filePaths ?? (context.filePath === null ? [] : [context.filePath]);
    services.windows.add({
      id,
      kind: context.kind,
      workspacePath: context.workspacePath,
      filePaths,
      allowedRoots: [...context.allowedRoots],
    });
    bindIpcSender(id, senderId);
  };

  return {
    services,
    registrar,
    ui,
    dialogs,
    windowPort,
    manager,
    createdWindows,
    logEntries,
    configChanges,
    registration,
    invoke: (channel, senderId, payload) => registrar.invoke(channel, senderId, payload),
    addWindow,
    dispose: () => registration.dispose(),
  };
}

describe('registerIpcHandlers', () => {
  it('fileSave saves open background tabs in the same window and rejects orphan entries not in window files', async () => {
    const harness = createHarness();
    try {
      harness.addWindow(
        'win-1',
        {
          kind: 'workspace',
          workspacePath: workspaceDir,
          filePath: activeFile,
          allowedRoots: [workspaceDir],
          filePaths: [activeFile, backgroundFile],
        },
        101,
      );
      harness.services.openFiles.claim({
        windowId: 'win-1',
        tabId: 'tab-active',
        filePath: activeFile,
      });
      harness.services.openFiles.claim({
        windowId: 'win-1',
        tabId: 'tab-background',
        filePath: backgroundFile,
      });

      const saveRequest = (filePath: string, text: string) => ({
        filePath,
        text,
        encoding: 'utf8' as const,
        eol: 'lf' as const,
        baseline: { exists: false as const },
        overwrite: true,
      });

      const backgroundSave = await harness.invoke(
        IPC.fileSave,
        101,
        saveRequest(backgroundFile, 'background-updated'),
      );
      expect(expectOk(backgroundSave)).toMatchObject({ status: 'saved' });
      await expect(readFile(backgroundFile, 'utf8')).resolves.toBe('background-updated');

      const activeSave = await harness.invoke(
        IPC.fileSave,
        101,
        saveRequest(activeFile, 'active-updated'),
      );
      expect(expectOk(activeSave)).toMatchObject({ status: 'saved' });
      await expect(readFile(activeFile, 'utf8')).resolves.toBe('active-updated');

      const orphanFile = path.join(workspaceDir, 'orphan.md');
      await writeFile(orphanFile, 'orphan-original');
      harness.addWindow(
        'win-2',
        {
          kind: 'workspace',
          workspacePath: workspaceDir,
          filePath: null,
          allowedRoots: [workspaceDir],
          filePaths: [],
        },
        102,
      );
      harness.services.openFiles.claim({
        windowId: 'win-2',
        tabId: 'tab-orphan',
        filePath: orphanFile,
      });
      const inactiveSave = await harness.invoke(
        IPC.fileSave,
        102,
        saveRequest(orphanFile, 'hacked-orphan'),
      );
      expect(expectError(inactiveSave)).toMatchObject({ code: 'FILE_ALREADY_OPEN' });
      await expect(readFile(orphanFile, 'utf8')).resolves.toBe('orphan-original');
    } finally {
      harness.dispose();
    }
  });

  it('window.syncDocuments updates local document state, active file, registry and openFiles claims', async () => {
    const harness = createHarness();
    try {
      harness.addWindow(
        'welcome',
        {
          kind: 'workspace',
          workspacePath: null,
          filePath: null,
          allowedRoots: [],
        },
        111,
      );
      harness.addWindow(
        'win-1',
        {
          kind: 'workspace',
          workspacePath: workspaceDir,
          filePath: null,
          allowedRoots: [workspaceDir],
        },
        112,
      );

      const untitledSync = await harness.invoke(IPC.windowSyncDocuments, 111, {
        filePaths: [],
        activeFilePath: null,
        hasLocalDocuments: true,
      });
      expect(expectOk(untitledSync)).toEqual({ synced: true });
      expect(harness.services.windows.get('welcome')).toMatchObject({
        filePaths: [],
        activeFilePath: null,
        hasLocalDocuments: true,
      });

      const filesSync = await harness.invoke(IPC.windowSyncDocuments, 112, {
        filePaths: [activeFile, backgroundFile],
        activeFilePath: backgroundFile,
        hasLocalDocuments: true,
      });
      expect(expectOk(filesSync)).toEqual({ synced: true });
      expect(harness.services.windows.get('win-1')).toMatchObject({
        filePaths: [normalizePath(backgroundFile), normalizePath(activeFile)],
        activeFilePath: normalizePath(backgroundFile),
        hasLocalDocuments: true,
      });
      expect(harness.services.openFiles.findByFile(activeFile)?.windowId).toBe('win-1');
      expect(harness.services.openFiles.findByFile(backgroundFile)?.windowId).toBe('win-1');

      const reducedSync = await harness.invoke(IPC.windowSyncDocuments, 112, {
        filePaths: [activeFile],
        activeFilePath: activeFile,
        hasLocalDocuments: true,
      });
      expect(expectOk(reducedSync)).toEqual({ synced: true });
      expect(harness.services.windows.get('win-1')).toMatchObject({
        filePaths: [normalizePath(activeFile)],
        activeFilePath: normalizePath(activeFile),
      });
      expect(harness.services.openFiles.isPathOpen(backgroundFile)).toBe(false);
      expect(harness.services.openFiles.findByFile(activeFile)?.windowId).toBe('win-1');

      const invalidActive = await harness.invoke(IPC.windowSyncDocuments, 112, {
        filePaths: [activeFile],
        activeFilePath: backgroundFile,
        hasLocalDocuments: true,
      });
      expect(expectError(invalidActive)).toMatchObject({ code: 'INVALID_PAYLOAD' });

      const outsideSync = await harness.invoke(IPC.windowSyncDocuments, 112, {
        filePaths: [openFile],
        activeFilePath: openFile,
        hasLocalDocuments: true,
      });
      expect(expectError(outsideSync)).toMatchObject({ code: 'PATH_OUTSIDE_ALLOWED_ROOTS' });
    } finally {
      harness.dispose();
    }
  });

  it('fileSave succeeds after untitled saveAs in a single-file window and updates window binding', async () => {
    const harness = createHarness();
    try {
      harness.addWindow(
        'single',
        {
          kind: 'single-file',
          workspacePath: null,
          filePath: null,
          allowedRoots: [],
        },
        211,
      );
      const savedDir = path.join(tempDir, 'saved-single');
      await mkdir(savedDir, { recursive: true });
      const savedPath = path.join(savedDir, 'note.md');
      harness.dialogs.saveFileResult = { canceled: false, path: savedPath };

      expect(
        expectOk(await harness.invoke(IPC.dialogSaveFile, 211, { suggestedName: 'note.md' })),
      ).toEqual({ canceled: false, path: savedPath });

      const saved = expectOk(
        await harness.invoke<{ status: 'saved'; version: string }>(IPC.fileSaveAs, 211, {
          filePath: savedPath,
          text: 'first',
          encoding: 'utf8',
          eol: 'lf',
          sourceFilePath: null,
        }),
      );
      expect(saved.status).toBe('saved');
      expect(harness.services.windows.get('single')).toMatchObject({
        kind: 'single-file',
        filePaths: [normalizePath(savedPath)],
        allowedRoots: [normalizePath(savedDir)],
        activeFilePath: normalizePath(savedPath),
      });
      expect(harness.services.openFiles.findByFile(savedPath)?.windowId).toBe('single');

      const resave = await harness.invoke(IPC.fileSave, 211, {
        filePath: savedPath,
        text: 'second',
        encoding: 'utf8',
        eol: 'lf',
        baseline: { exists: true, version: saved.version },
      });
      expect(expectOk(resave)).toMatchObject({ status: 'saved' });
      await expect(readFile(savedPath, 'utf8')).resolves.toBe('second');
    } finally {
      harness.dispose();
    }
  });

  it('untitled saveAs in a multi-tab window keeps active tab and allows saving the background saved file', async () => {
    const harness = createHarness();
    try {
      harness.addWindow(
        'multi',
        {
          kind: 'workspace',
          workspacePath: workspaceDir,
          filePath: activeFile,
          allowedRoots: [workspaceDir],
          filePaths: [activeFile],
        },
        221,
      );
      harness.services.openFiles.claim({
        windowId: 'multi',
        tabId: 'tab-active',
        filePath: activeFile,
      });
      const savedDir = path.join(tempDir, 'saved-multi');
      await mkdir(savedDir, { recursive: true });
      const savedPath = path.join(savedDir, 'untitled.md');
      harness.dialogs.saveFileResult = { canceled: false, path: savedPath };
      expect(expectOk(await harness.invoke(IPC.dialogSaveFile, 221))).toEqual({
        canceled: false,
        path: savedPath,
      });

      const saved = expectOk(
        await harness.invoke<{ status: 'saved'; version: string }>(IPC.fileSaveAs, 221, {
          filePath: savedPath,
          text: 'untitled content',
          encoding: 'utf8',
          eol: 'lf',
          sourceFilePath: null,
        }),
      );
      expect(saved.status).toBe('saved');
      expect(harness.services.windows.get('multi')).toMatchObject({
        filePaths: [normalizePath(activeFile), normalizePath(savedPath)],
      });
      expect(harness.services.openFiles.findByFile(activeFile)?.windowId).toBe('multi');
      expect(harness.services.openFiles.findByFile(savedPath)?.windowId).toBe('multi');

      const backgroundSave = await harness.invoke(IPC.fileSave, 221, {
        filePath: savedPath,
        text: 'saved again',
        encoding: 'utf8',
        eol: 'lf',
        baseline: { exists: true, version: saved.version },
      });
      expect(expectOk(backgroundSave)).toMatchObject({ status: 'saved' });
      await expect(readFile(savedPath, 'utf8')).resolves.toBe('saved again');
      await expect(readFile(activeFile, 'utf8')).resolves.toBe('active-original');
    } finally {
      harness.dispose();
    }
  });

  it('fileSaveAs fails without writing when the destination is already open', async () => {
    const harness = createHarness();
    try {
      harness.addWindow(
        'win-1',
        {
          kind: 'workspace',
          workspacePath: workspaceDir,
          filePath: activeFile,
          allowedRoots: [workspaceDir],
          filePaths: [activeFile, backgroundFile],
        },
        201,
      );
      harness.services.openFiles.claim({
        windowId: 'win-1',
        tabId: 'tab-active',
        filePath: activeFile,
      });
      harness.services.openFiles.claim({
        windowId: 'win-1',
        tabId: 'tab-background',
        filePath: backgroundFile,
      });

      const result = await harness.invoke(IPC.fileSaveAs, 201, {
        filePath: backgroundFile,
        text: 'overwritten-by-save-as',
        encoding: 'utf8',
        eol: 'lf',
      });

      expect(expectError(result)).toMatchObject({ code: 'FILE_ALREADY_OPEN' });
      await expect(readFile(backgroundFile, 'utf8')).resolves.toBe('background-original');
    } finally {
      harness.dispose();
    }
  });

  it('workspace.removeProject requires confirmation from the bound window and preserves state on cancel', async () => {
    const harness = createHarness();
    try {
      const project = harness.services.projects.add(workspaceDir);
      harness.addWindow(
        'bound',
        {
          kind: 'workspace',
          workspacePath: project.path,
          filePath: null,
          allowedRoots: [project.path],
        },
        301,
      );
      harness.addWindow(
        'other',
        {
          kind: 'workspace',
          workspacePath: otherDir,
          filePath: null,
          allowedRoots: [otherDir],
        },
        302,
      );

      const removeRequest = await harness.invoke(IPC.workspaceRemoveProject, 301, {
        projectId: project.id,
      });
      expect(expectOk(removeRequest)).toEqual({
        status: 'needs-close',
        windowId: 'bound',
      });
      // 绑定窗口主动移除时走响应驱动流程，主进程不再并行发送确认事件。
      expect(harness.ui.sent).not.toContainEqual(
        expect.objectContaining({ event: IPC_EVENTS.workspaceOnRemoveRequest }),
      );
      expect(harness.services.projects.list()).toHaveLength(1);

      const cancelled = await harness.invoke(IPC.appConfirmRemoveProject, 301, {
        projectId: project.id,
        confirmed: false,
      });
      expect(expectOk(cancelled)).toEqual({ removed: false });
      expect(harness.services.projects.list()).toHaveLength(1);
      expect(harness.ui.replaced).toHaveLength(0);
      expect(harness.ui.broadcasts).toHaveLength(0);

      const spoofed = await harness.invoke(IPC.appConfirmRemoveProject, 302, {
        projectId: project.id,
        confirmed: true,
      });
      expect(expectError(spoofed)).toMatchObject({ code: 'INVALID_PAYLOAD' });
      expect(harness.services.projects.list()).toHaveLength(1);
      expect(harness.services.windows.get('bound')?.workspacePath).toBe(project.path);

      const confirmed = await harness.invoke(IPC.appConfirmRemoveProject, 301, {
        projectId: project.id,
        confirmed: true,
      });
      expect(expectOk(confirmed)).toEqual({ removed: true });
      expect(harness.services.projects.list()).toEqual([]);
      expect(harness.ui.replaced).toContainEqual({
        windowId: 'bound',
        patch: {
          kind: 'workspace',
          workspacePath: null,
          filePath: null,
          allowedRoots: [],
        },
      });
      expect(harness.ui.broadcasts).toContainEqual({
        event: IPC_EVENTS.workspaceOnChanged,
        payload: { projects: [] },
      });
      expect(harness.services.windows.get('bound')?.workspacePath).toBeNull();
    } finally {
      harness.dispose();
    }
  });

  it('workspace.removeProject delegates cross-window removals to the bound window', async () => {
    const harness = createHarness();
    try {
      const project = harness.services.projects.add(workspaceDir);
      harness.addWindow(
        'bound',
        {
          kind: 'workspace',
          workspacePath: project.path,
          filePath: null,
          allowedRoots: [project.path],
        },
        311,
      );
      harness.addWindow(
        'caller',
        {
          kind: 'workspace',
          workspacePath: null,
          filePath: null,
          allowedRoots: [],
        },
        312,
      );

      const response = await harness.invoke(IPC.workspaceRemoveProject, 312, {
        projectId: project.id,
      });

      expect(expectOk(response)).toEqual({ status: 'needs-close', windowId: 'bound' });
      expect(harness.ui.sent).toContainEqual({
        windowId: 'bound',
        event: IPC_EVENTS.workspaceOnRemoveRequest,
        payload: { projectId: project.id, windowId: 'bound' },
      });
      expect(harness.services.projects.list()).toHaveLength(1);
    } finally {
      harness.dispose();
    }
  });

  it('app.newWindow creates welcome windows by page mode and emits untitled creation for new untitled windows', async () => {
    const harness = createHarness();
    try {
      harness.addWindow(
        'win-1',
        {
          kind: 'workspace',
          workspacePath: null,
          filePath: null,
          allowedRoots: [],
        },
        351,
      );

      const workspaceWindow = await harness.invoke(IPC.appNewWindow, 351);
      expect(expectOk(workspaceWindow)).toMatchObject({
        kind: 'workspace',
        workspacePath: null,
        filePath: null,
        allowedRoots: [],
      });

      harness.services.config.update({ pageMode: 'single-page' });
      const singlePageWindow = await harness.invoke(IPC.appNewWindow, 351, {});
      expect(expectOk(singlePageWindow)).toMatchObject({
        kind: 'single-file',
        workspacePath: null,
        filePath: null,
      });

      harness.services.config.update({ pageMode: 'multi-tab' });
      const untitledWindow = expectOk<WindowContext>(
        await harness.invoke(IPC.appNewWindow, 351, { untitled: true }),
      );
      expect(untitledWindow).toMatchObject({
        kind: 'single-file',
        workspacePath: null,
        filePath: null,
      });
      expect(harness.ui.sent).toContainEqual({
        windowId: untitledWindow.windowId,
        event: IPC_EVENTS.appOnNewUntitled,
        payload: {},
      });

      const invalid = await harness.invoke(IPC.appNewWindow, 351, { untitled: 'yes' });
      expect(expectError(invalid)).toMatchObject({ code: 'INVALID_PAYLOAD' });
    } finally {
      harness.dispose();
    }
  });

  it('config.update persists, broadcasts configOnChanged and triggers menu rebuild', async () => {
    const harness = createHarness();
    try {
      harness.addWindow(
        'win-1',
        {
          kind: 'workspace',
          workspacePath: null,
          filePath: null,
          allowedRoots: [],
        },
        401,
      );

      const result = await harness.invoke<Settings>(IPC.configUpdate, 401, {
        pageMode: 'single-page',
      });
      const settings = expectOk(result);

      expect(settings).toEqual({ language: 'system', pageMode: 'single-page' });
      expect(harness.services.config.get()).toEqual(settings);
      expect(harness.ui.broadcasts).toContainEqual({
        event: IPC_EVENTS.configOnChanged,
        payload: settings,
      });
      expect(harness.configChanges).toEqual([settings]);
    } finally {
      harness.dispose();
    }
  });

  it('log.write throttles per window and writes accepted entries to the logger', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const harness = createHarness();
    try {
      harness.addWindow(
        'win-1',
        {
          kind: 'workspace',
          workspacePath: null,
          filePath: null,
          allowedRoots: [],
        },
        501,
      );
      harness.addWindow(
        'win-2',
        {
          kind: 'workspace',
          workspacePath: null,
          filePath: null,
          allowedRoots: [],
        },
        502,
      );

      const first = await harness.invoke(IPC.logWrite, 501, {
        level: 'info',
        message: 'first entry',
        detail: 'detail',
      });
      expect(expectOk(first)).toEqual({ logged: true });

      const throttled = await harness.invoke(IPC.logWrite, 501, {
        level: 'error',
        message: 'throttled entry',
      });
      expect(expectOk(throttled)).toEqual({ logged: false });

      const otherWindow = await harness.invoke(IPC.logWrite, 502, {
        level: 'warn',
        message: 'other window entry',
      });
      expect(expectOk(otherWindow)).toEqual({ logged: true });

      vi.advanceTimersByTime(LOG_WRITE_THROTTLE_MS);
      const afterWindow = await harness.invoke(IPC.logWrite, 501, {
        level: 'debug',
        message: 'after throttle entry',
      });
      expect(expectOk(afterWindow)).toEqual({ logged: true });

      const messages = harness.logEntries.map((entry) => entry.message);
      expect(messages).toHaveLength(3);
      expect(messages).toEqual(
        expect.arrayContaining([
          expect.stringContaining('first entry'),
          expect.stringContaining('other window entry'),
          expect.stringContaining('after throttle entry'),
        ]),
      );
      expect(messages.some((message) => message.includes('throttled entry'))).toBe(false);
    } finally {
      harness.dispose();
    }
  });

  it('scopes Save As dialog approvals to the owning window and consumes them after success', async () => {
    const harness = createHarness();
    try {
      harness.addWindow(
        'win-a',
        {
          kind: 'workspace',
          workspacePath: workspaceDir,
          filePath: null,
          allowedRoots: [workspaceDir],
        },
        601,
      );
      harness.addWindow(
        'win-b',
        {
          kind: 'workspace',
          workspacePath: otherDir,
          filePath: null,
          allowedRoots: [otherDir],
        },
        602,
      );
      const outsideDir = path.join(tempDir, 'outside');
      await mkdir(outsideDir, { recursive: true });
      const outsidePath = path.join(outsideDir, 'saved.md');
      harness.dialogs.saveFileResult = { canceled: false, path: outsidePath };

      const dialogResult = await harness.invoke(IPC.dialogSaveFile, 601, {
        suggestedName: 'saved.md',
      });
      expect(expectOk(dialogResult)).toEqual({ canceled: false, path: outsidePath });

      const fromOtherWindow = await harness.invoke(IPC.fileSaveAs, 602, {
        filePath: outsidePath,
        text: 'from B',
        encoding: 'utf8',
        eol: 'lf',
      });
      expect(expectError(fromOtherWindow)).toMatchObject({ code: 'PATH_OUTSIDE_ALLOWED_ROOTS' });
      await expect(readFile(outsidePath, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });

      const fromOwner = await harness.invoke(IPC.fileSaveAs, 601, {
        filePath: outsidePath,
        text: 'from A',
        encoding: 'utf8',
        eol: 'lf',
      });
      expect(expectOk(fromOwner)).toMatchObject({ status: 'saved' });
      await expect(readFile(outsidePath, 'utf8')).resolves.toBe('from A');

      const secondPath = path.join(outsideDir, 'saved-2.md');
      harness.dialogs.saveFileResult = { canceled: false, path: secondPath };
      expect(expectOk(await harness.invoke(IPC.dialogSaveFile, 601))).toEqual({
        canceled: false,
        path: secondPath,
      });
      const firstSave = await harness.invoke(IPC.fileSaveAs, 601, {
        filePath: secondPath,
        text: 'first content',
        encoding: 'utf8',
        eol: 'lf',
      });
      expect(expectOk(firstSave)).toMatchObject({ status: 'saved' });

      const reusedApproval = await harness.invoke(IPC.fileSaveAs, 601, {
        filePath: secondPath,
        text: 'second content',
        encoding: 'utf8',
        eol: 'lf',
      });
      expect(expectError(reusedApproval)).toMatchObject({ code: 'PATH_OUTSIDE_ALLOWED_ROOTS' });
      await expect(readFile(secondPath, 'utf8')).resolves.toBe('first content');
    } finally {
      harness.dispose();
    }
  });

  it('clears Save As dialog approvals when the approving window closes', async () => {
    const harness = createHarness();
    try {
      const created = harness.manager.create({
        kind: 'workspace',
        workspacePath: normalizePath(workspaceDir),
        filePath: null,
        allowedRoots: [normalizePath(workspaceDir)],
      });
      const browserWindow = harness.createdWindows[0];
      expect(browserWindow).toBeDefined();
      const senderId = 701;
      bindIpcSender(created.windowId, senderId);

      const outsideDir = path.join(tempDir, 'outside-close');
      await mkdir(outsideDir, { recursive: true });
      const outsidePath = path.join(outsideDir, 'saved.md');
      harness.dialogs.saveFileResult = { canceled: false, path: outsidePath };
      expect(expectOk(await harness.invoke(IPC.dialogSaveFile, senderId))).toEqual({
        canceled: false,
        path: outsidePath,
      });

      browserWindow?.emitClosed();
      expect(harness.services.windows.get(created.windowId)).toBeUndefined();

      // 复用同一窗口 id 与 sender 绑定，确认审批路径已在关闭时清除而非全局残留。
      harness.services.windows.add({
        id: created.windowId,
        kind: 'workspace',
        workspacePath: normalizePath(workspaceDir),
        filePaths: [],
        allowedRoots: [normalizePath(workspaceDir)],
      });
      const afterClose = await harness.invoke(IPC.fileSaveAs, senderId, {
        filePath: outsidePath,
        text: 'after close',
        encoding: 'utf8',
        eol: 'lf',
      });
      expect(expectError(afterClose)).toMatchObject({ code: 'PATH_OUTSIDE_ALLOWED_ROOTS' });
      await expect(readFile(outsidePath, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      harness.dispose();
    }
  });

  it('tracks opened files, records saved versions and forwards external changes and deletion to the owning window', async () => {
    const harness = createHarness();
    try {
      harness.addWindow(
        'win-1',
        {
          kind: 'workspace',
          workspacePath: workspaceDir,
          filePath: activeFile,
          allowedRoots: [workspaceDir],
          filePaths: [activeFile],
        },
        801,
      );

      const readResult = expectOk<{ version: string }>(
        await harness.invoke(IPC.fileRead, 801, { filePath: activeFile }),
      );
      expect(harness.services.openFiles.findByFile(activeFile)?.version).toBe(readResult.version);

      const saved = expectOk<{ status: 'saved'; version: string }>(
        await harness.invoke(IPC.fileSave, 801, {
          filePath: activeFile,
          text: 'own saved content',
          encoding: 'utf8',
          eol: 'lf',
          baseline: { exists: true, version: readResult.version },
        }),
      );
      expect(saved.status).toBe('saved');
      expect(harness.services.openFiles.findByFile(activeFile)?.version).toBe(saved.version);

      // 自身保存产生的变更必须被哈希过滤，不向窗口转发外部修改事件
      await new Promise((resolve) => setTimeout(resolve, 350));
      expect(harness.ui.sent).not.toContainEqual(
        expect.objectContaining({ event: IPC_EVENTS.fileOnExternalChange }),
      );

      await writeFile(activeFile, 'external edit', 'utf8');
      await vi.waitFor(
        () => {
          expect(harness.ui.sent).toContainEqual({
            windowId: 'win-1',
            event: IPC_EVENTS.fileOnExternalChange,
            payload: { filePath: normalizePath(activeFile), kind: 'changed' },
          });
        },
        { timeout: 4000, interval: 25 },
      );

      await unlink(activeFile);
      await vi.waitFor(
        () => {
          expect(harness.ui.sent).toContainEqual({
            windowId: 'win-1',
            event: IPC_EVENTS.fileOnExternalChange,
            payload: { filePath: normalizePath(activeFile), kind: 'deleted' },
          });
        },
        { timeout: 4000, interval: 25 },
      );
    } finally {
      harness.dispose();
    }
  });

  it('routes appRestoreDraft through schema validation and loaded draft lookup', async () => {
    const harness = createHarness();
    try {
      harness.addWindow(
        'win-1',
        {
          kind: 'workspace',
          workspacePath: workspaceDir,
          filePath: null,
          allowedRoots: [workspaceDir],
          filePaths: [],
        },
        911,
      );
      const draft: RecoveryDraft = {
        schemaVersion: RECOVERY_SCHEMA_VERSION,
        id: 'draft-1',
        filePath: activeFile,
        title: 'active.md',
        text: '# draft',
        encoding: 'utf8',
        eol: 'lf',
        baselineVersion: 'v1',
        updatedAt: 1_000,
      };
      await harness.services.recovery.write(draft);

      const restored = await harness.invoke(IPC.appRestoreDraft, 911, { draftId: 'draft-1' });
      expect(expectOk(restored)).toEqual({ status: 'restored' });
      expect(restoreCalls).toEqual([
        { draft, request: { draftId: 'draft-1' }, senderWindowId: 'win-1' },
      ]);

      const withChoice = await harness.invoke(IPC.appRestoreDraft, 911, {
        draftId: 'draft-1',
        choice: 'cancel',
      });
      expect(expectOk(withChoice)).toEqual({ status: 'cancelled' });
      expect(restoreCalls[1]).toEqual({
        draft,
        request: { draftId: 'draft-1', choice: 'cancel' },
        senderWindowId: 'win-1',
      });

      const invalidId = await harness.invoke(IPC.appRestoreDraft, 911, { draftId: '../x' });
      expect(expectError(invalidId)).toEqual({ code: 'INVALID_PAYLOAD' });
      const invalidChoice = await harness.invoke(IPC.appRestoreDraft, 911, {
        draftId: 'draft-1',
        choice: 'bogus',
      });
      expect(expectError(invalidChoice)).toEqual({ code: 'INVALID_PAYLOAD' });
      const missing = await harness.invoke(IPC.appRestoreDraft, 911, { draftId: 'missing-draft' });
      expect(expectError(missing)).toEqual({ code: 'RECOVERY_INVALID' });
      expect(restoreCalls).toHaveLength(2);
    } finally {
      harness.dispose();
    }
  });

  it('allows Save As over the source tab own path and updates its registered version', async () => {
    const harness = createHarness();
    try {
      harness.addWindow(
        'win-1',
        {
          kind: 'workspace',
          workspacePath: workspaceDir,
          filePath: activeFile,
          allowedRoots: [workspaceDir],
          filePaths: [activeFile, backgroundFile],
        },
        811,
      );
      harness.services.openFiles.claim({
        windowId: 'win-1',
        tabId: 'tab-active',
        filePath: activeFile,
      });
      harness.services.openFiles.claim({
        windowId: 'win-1',
        tabId: 'tab-background',
        filePath: backgroundFile,
      });

      const saved = expectOk<{ status: 'saved'; version: string }>(
        await harness.invoke(IPC.fileSaveAs, 811, {
          filePath: backgroundFile,
          text: 'background saved as itself',
          encoding: 'utf8',
          eol: 'lf',
          sourceFilePath: backgroundFile,
        }),
      );

      expect(saved.status).toBe('saved');
      await expect(readFile(backgroundFile, 'utf8')).resolves.toBe('background saved as itself');
      expect(harness.services.openFiles.findByFile(backgroundFile)).toMatchObject({
        windowId: 'win-1',
        tabId: 'tab-background',
        version: saved.version,
      });
    } finally {
      harness.dispose();
    }
  });
});
