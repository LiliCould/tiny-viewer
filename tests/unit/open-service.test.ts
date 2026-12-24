import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createConfigStore, type KeyValueStore } from '../../src/main/config/store';
import {
  createOpenService,
  type OpenUiMessage,
  type OpenUiPort,
} from '../../src/main/open/service';
import { createOpenFileRegistry } from '../../src/main/open/file-registry';
import { pathKey } from '../../src/main/platform/path';
import { createProjectStore } from '../../src/main/projects/store';
import { createWindowRegistry, type WindowRegistry } from '../../src/main/window/registry';
import { createWorkspaceService } from '../../src/main/workspace/service';
import { IPC_EVENTS, type IpcEventChannel } from '../../src/shared/constants/ipc';
import { AppError } from '../../src/shared/errors';
import type { OpenTarget, PageMode, WindowContext } from '../../src/shared/types';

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

interface SentEvent {
  windowId: string;
  event: IpcEventChannel;
  payload: unknown;
}

type ContextWithoutId = Omit<WindowContext, 'windowId'>;

class FakeOpenUi implements OpenUiPort {
  readonly createdContexts: ContextWithoutId[] = [];
  readonly focused: string[] = [];
  readonly updated: Array<{ windowId: string; patch: Partial<ContextWithoutId> }> = [];
  readonly sent: SentEvent[] = [];
  readonly broadcasts: Array<{ event: IpcEventChannel; payload: unknown }> = [];
  readonly messages: OpenUiMessage[] = [];
  readonly confirmCalls: Array<{ windowId: string; target: OpenTarget }> = [];
  readonly order: string[] = [];
  private readonly confirmResults: boolean[] = [];
  private nextId = 0;

  constructor(private readonly registry: WindowRegistry) {}

  setConfirmResults(...results: boolean[]): void {
    this.confirmResults.push(...results);
  }

  createWindow(context: ContextWithoutId): WindowContext {
    this.order.push('createWindow');
    const windowId = `window-${++this.nextId}`;
    this.registry.add({
      id: windowId,
      kind: context.kind,
      workspacePath: context.workspacePath,
      filePaths: context.filePath === null ? [] : [context.filePath],
      allowedRoots: [...context.allowedRoots],
    });
    this.registry.setFocused(windowId);
    this.createdContexts.push(context);
    return {
      windowId,
      ...context,
      allowedRoots: [...context.allowedRoots],
    };
  }

  updateContext(windowId: string, patch: Partial<ContextWithoutId>): WindowContext {
    this.order.push(`updateContext:${windowId}`);
    const existing = this.registry.get(windowId);
    if (!existing) {
      throw new AppError('INVALID_PAYLOAD');
    }
    const kind = patch.kind ?? existing.kind;
    let filePaths = existing.filePaths;
    if (patch.filePath !== undefined) {
      if (patch.filePath === null) {
        filePaths = [];
      } else if (kind === 'single-file') {
        filePaths = [patch.filePath];
      } else {
        const key = pathKey(patch.filePath);
        const matched = existing.filePaths.find((candidate) => pathKey(candidate) === key);
        const active = matched ?? patch.filePath;
        filePaths = [
          active,
          ...existing.filePaths.filter((candidate) => pathKey(candidate) !== key),
        ];
      }
    }
    const updated = this.registry.update(windowId, {
      ...(patch.kind !== undefined ? { kind: patch.kind } : {}),
      ...(patch.workspacePath !== undefined ? { workspacePath: patch.workspacePath } : {}),
      ...(patch.allowedRoots !== undefined ? { allowedRoots: [...patch.allowedRoots] } : {}),
      filePaths,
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
    this.order.push(`replaceContext:${windowId}`);
    const existing = this.registry.get(windowId);
    if (!existing) {
      throw new AppError('INVALID_PAYLOAD');
    }
    const updated = this.registry.update(windowId, {
      ...(patch.kind !== undefined ? { kind: patch.kind } : {}),
      ...(patch.workspacePath !== undefined ? { workspacePath: patch.workspacePath } : {}),
      ...(patch.allowedRoots !== undefined ? { allowedRoots: [...patch.allowedRoots] } : {}),
      filePaths: patch.filePath === null || patch.filePath === undefined ? [] : [patch.filePath],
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

  focusWindow(windowId: string): void {
    this.order.push(`focus:${windowId}`);
    this.registry.setFocused(windowId);
    this.focused.push(windowId);
  }

  sendToWindow(windowId: string, event: IpcEventChannel, payload: unknown): void {
    this.order.push(`send:${windowId}:${event}`);
    this.sent.push({ windowId, event, payload });
  }

  broadcast(event: IpcEventChannel, payload: unknown): void {
    this.broadcasts.push({ event, payload });
  }

  showMessage(message: OpenUiMessage): Promise<void> {
    this.messages.push(message);
    return Promise.resolve();
  }

  confirmReplaceContent(windowId: string, target: OpenTarget): Promise<boolean> {
    this.order.push(`confirm:${windowId}`);
    this.confirmCalls.push({ windowId, target });
    return Promise.resolve(this.confirmResults.shift() ?? true);
  }
}

let tempDir: string;
let workspaceDir: string;
let otherDir: string;
let fileA: string;
let fileB: string;
let fileOther: string;
let nestedFile: string;

beforeEach(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), 'tiny-viewer-open-'));
  workspaceDir = path.join(tempDir, '工作 区');
  otherDir = path.join(tempDir, 'other');
  await mkdir(path.join(workspaceDir, 'nested'), { recursive: true });
  await mkdir(otherDir, { recursive: true });
  fileA = path.join(workspaceDir, 'a.md');
  fileB = path.join(workspaceDir, 'B.MD');
  fileOther = path.join(otherDir, 'other.md');
  nestedFile = path.join(workspaceDir, 'nested', '深 层.md');
  await writeFile(fileA, '# A');
  await writeFile(fileB, '# B');
  await writeFile(fileOther, '# Other');
  await writeFile(nestedFile, '# Nested');
  await writeFile(path.join(workspaceDir, 'notes.txt'), 'plain');
});

afterEach(async () => {
  await rm(tempDir, { recursive: true, force: true });
});

function createHarness(pageMode: PageMode = 'multi-tab') {
  const registry = createWindowRegistry();
  const ui = new FakeOpenUi(registry);
  const config = createConfigStore(createMemoryStore());
  if (pageMode !== 'multi-tab') {
    config.update({ pageMode });
  }
  const projects = createProjectStore(createMemoryStore());
  const workspace = createWorkspaceService();
  const openFiles = createOpenFileRegistry();
  const service = createOpenService({ registry, config, projects, workspace, openFiles, ui });
  let nextWindowId = 0;

  const addWindow = (context: ContextWithoutId): string => {
    const windowId = `existing-${++nextWindowId}`;
    registry.add({
      id: windowId,
      kind: context.kind,
      workspacePath: context.workspacePath,
      filePaths: context.filePath === null ? [] : [context.filePath],
      allowedRoots: [...context.allowedRoots],
    });
    registry.setFocused(windowId);
    return windowId;
  };

  return { registry, ui, config, projects, workspace, openFiles, service, addWindow };
}

describe('resolveOpenTarget', () => {
  it('resolves Markdown files case-insensitively and directories with normalized paths', async () => {
    const { service } = createHarness();

    await expect(service.resolveOpenTarget(fileA)).resolves.toEqual({
      kind: 'file',
      path: path.resolve(fileA),
    });
    await expect(service.resolveOpenTarget(path.join(workspaceDir, 'B.MD'))).resolves.toEqual({
      kind: 'file',
      path: path.resolve(fileB),
    });
    await expect(service.resolveOpenTarget(workspaceDir + path.sep)).resolves.toEqual({
      kind: 'folder',
      path: path.resolve(workspaceDir),
    });
  });

  it('rejects missing paths, non-Markdown files and blank input with INVALID_PATH', async () => {
    const { service } = createHarness();

    const invalidInputs = [
      path.join(workspaceDir, 'missing.md'),
      path.join(workspaceDir, 'notes.txt'),
      '',
      '   ',
    ];
    for (const input of invalidInputs) {
      let caught: unknown;
      try {
        await service.resolveOpenTarget(input);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(AppError);
      expect((caught as AppError).code).toBe('INVALID_PATH');
    }
  });
});

describe('handleOpenRequest', () => {
  it('focuses the window and switches tab when the file is already open', async () => {
    const harness = createHarness();
    const windowId = harness.addWindow({
      kind: 'workspace',
      workspacePath: workspaceDir,
      filePath: fileB,
      allowedRoots: [workspaceDir],
    });
    harness.ui.updateContext(windowId, { filePath: fileA });
    // 恢复活动标签为 B，确保 a.md 在后台标签中。
    harness.ui.updateContext(windowId, { filePath: fileB });
    harness.ui.sent.length = 0;
    harness.ui.focused.length = 0;
    harness.ui.order.length = 0;

    const otherId = harness.addWindow({
      kind: 'workspace',
      workspacePath: otherDir,
      filePath: null,
      allowedRoots: [otherDir],
    });
    expect(harness.registry.focusedId).toBe(otherId);

    await harness.service.handleOpenRequest({ kind: 'file', path: fileA });

    expect(harness.ui.focused).toEqual([windowId]);
    expect(harness.registry.focusedId).toBe(windowId);
    expect(harness.ui.createdContexts).toHaveLength(0);
    expect(harness.ui.sent).toContainEqual({
      windowId,
      event: IPC_EVENTS.windowOnFocusFile,
      payload: { filePath: fileA },
    });
    expect(harness.registry.get(windowId)?.filePaths[0]).toBe(fileA);
  });

  it('focuses the existing workspace window when the folder is already bound', async () => {
    const harness = createHarness();
    const boundId = harness.addWindow({
      kind: 'workspace',
      workspacePath: workspaceDir,
      filePath: null,
      allowedRoots: [workspaceDir],
    });
    const otherId = harness.addWindow({
      kind: 'workspace',
      workspacePath: otherDir,
      filePath: null,
      allowedRoots: [otherDir],
    });
    expect(harness.registry.focusedId).toBe(otherId);

    await harness.service.handleOpenRequest({ kind: 'folder', path: workspaceDir });

    expect(harness.ui.focused).toEqual([boundId]);
    expect(harness.registry.focusedId).toBe(boundId);
    expect(harness.ui.createdContexts).toHaveLength(0);
    expect(harness.ui.sent).toHaveLength(0);
  });

  it('opens a file directly in an empty welcome workspace and adds its folder to projects', async () => {
    const harness = createHarness();
    const windowId = harness.addWindow({
      kind: 'workspace',
      workspacePath: null,
      filePath: null,
      allowedRoots: [],
    });
    const target: OpenTarget = { kind: 'file', path: fileA };

    await harness.service.handleOpenRequest(target);

    expect(harness.ui.createdContexts).toHaveLength(0);
    const context = harness.registry.get(windowId);
    expect(context).toEqual({
      id: windowId,
      kind: 'workspace',
      workspacePath: path.resolve(workspaceDir),
      filePaths: [path.resolve(fileA)],
      allowedRoots: [path.resolve(workspaceDir)],
    });
    expect(harness.ui.sent).toContainEqual({
      windowId,
      event: IPC_EVENTS.appOnOpenRequest,
      payload: { target, mode: 'direct' },
    });
    expect(harness.projects.list()).toEqual([
      expect.objectContaining({ path: path.resolve(workspaceDir) }),
    ]);
    expect(harness.ui.broadcasts).toContainEqual({
      event: IPC_EVENTS.workspaceOnChanged,
      payload: {
        projects: [expect.objectContaining({ path: path.resolve(workspaceDir), exists: true })],
      },
    });
    expect(harness.openFiles.isPathOpen(fileA)).toBe(true);
  });

  it('opens a folder directly in an empty welcome workspace and adds the project', async () => {
    const harness = createHarness();
    const windowId = harness.addWindow({
      kind: 'workspace',
      workspacePath: null,
      filePath: null,
      allowedRoots: [],
    });
    const target: OpenTarget = { kind: 'folder', path: workspaceDir };

    await harness.service.handleOpenRequest(target);

    expect(harness.registry.get(windowId)?.workspacePath).toBe(path.resolve(workspaceDir));
    expect(harness.registry.get(windowId)?.filePaths).toEqual([]);
    expect(harness.ui.sent).toContainEqual({
      windowId,
      event: IPC_EVENTS.appOnOpenRequest,
      payload: { target, mode: 'direct' },
    });
    expect(harness.projects.list()).toHaveLength(1);
  });

  it('opens a nested file directly in the workspace window that contains it without prompting', async () => {
    const harness = createHarness();
    const windowId = harness.addWindow({
      kind: 'workspace',
      workspacePath: workspaceDir,
      filePath: fileB,
      allowedRoots: [workspaceDir],
    });
    const target: OpenTarget = { kind: 'file', path: nestedFile };

    const response = await harness.service.handleOpenTargetRequest({ target }, windowId);

    expect(response).toEqual({ status: 'opened-current' });
    expect(harness.ui.createdContexts).toHaveLength(0);
    expect(harness.registry.get(windowId)?.filePaths).toEqual([
      path.resolve(nestedFile),
      path.resolve(fileB),
    ]);
    expect(harness.ui.sent).toContainEqual({
      windowId,
      event: IPC_EVENTS.appOnOpenRequest,
      payload: { target, mode: 'direct' },
    });
  });

  it('sends appOnOpenRequest in ask mode when the focused window must be replaced', async () => {
    const harness = createHarness();
    const windowId = harness.addWindow({
      kind: 'workspace',
      workspacePath: workspaceDir,
      filePath: fileB,
      allowedRoots: [workspaceDir],
    });
    const target: OpenTarget = { kind: 'file', path: fileOther };

    const response = await harness.service.handleOpenTargetRequest({ target }, windowId);

    expect(response).toEqual({ status: 'prompted' });
    expect(harness.ui.sent).toContainEqual({
      windowId,
      event: IPC_EVENTS.appOnOpenRequest,
      payload: { target, mode: 'ask' },
    });
    expect(harness.ui.createdContexts).toHaveLength(0);
    expect(harness.registry.get(windowId)?.workspacePath).toBe(path.resolve(workspaceDir));
  });

  it('creates a new window when no focused window exists or when a new window is requested', async () => {
    const harness = createHarness();
    const target: OpenTarget = { kind: 'file', path: fileA };

    const created = await harness.service.handleOpenTargetRequest({ target }, 'unused');
    expect(created).toEqual({ status: 'opened-new-window' });
    expect(harness.ui.createdContexts).toEqual([
      {
        kind: 'workspace',
        workspacePath: path.resolve(workspaceDir),
        filePath: path.resolve(fileA),
        allowedRoots: [path.resolve(workspaceDir)],
      },
    ]);
    const newWindowId = harness.registry.list()[0]?.id;
    expect(newWindowId).toBeDefined();
    expect(harness.ui.sent).toContainEqual({
      windowId: newWindowId,
      event: IPC_EVENTS.appOnOpenRequest,
      payload: { target, mode: 'direct' },
    });
    expect(harness.openFiles.isPathOpen(fileA)).toBe(true);
    expect(harness.projects.list()).toHaveLength(1);

    // 追加一个需要提示的场景，再选择在新窗口打开。
    const focusedId = harness.addWindow({
      kind: 'workspace',
      workspacePath: otherDir,
      filePath: fileOther,
      allowedRoots: [otherDir],
    });
    const unboundDir = path.join(tempDir, 'unbound');
    await mkdir(unboundDir, { recursive: true });
    const secondTarget: OpenTarget = { kind: 'file', path: path.join(unboundDir, 'second.md') };
    await writeFile(secondTarget.path, '# Second');
    const prompted = await harness.service.handleOpenTargetRequest(
      { target: secondTarget },
      focusedId,
    );
    expect(prompted).toEqual({ status: 'prompted' });

    const openedNew = await harness.service.handleOpenTargetRequest(
      { target: secondTarget, choice: 'new-window' },
      focusedId,
    );
    expect(openedNew).toEqual({ status: 'opened-new-window' });
    expect(harness.ui.createdContexts).toHaveLength(2);
    const createdContext = harness.ui.createdContexts[1];
    expect(createdContext).toEqual({
      kind: 'workspace',
      workspacePath: path.resolve(unboundDir),
      filePath: path.resolve(secondTarget.path),
      allowedRoots: [path.resolve(unboundDir)],
    });
    expect(harness.registry.get(focusedId)?.filePaths).toEqual([path.resolve(fileOther)]);
  });

  it('refuses to create a new window for an already-open file without leaving an orphan window', async () => {
    const harness = createHarness();
    const ownerId = harness.addWindow({
      kind: 'workspace',
      workspacePath: workspaceDir,
      filePath: fileB,
      allowedRoots: [workspaceDir],
    });
    harness.openFiles.claim({ windowId: ownerId, tabId: pathKey(fileB), filePath: fileB });
    const senderId = harness.addWindow({
      kind: 'workspace',
      workspacePath: otherDir,
      filePath: fileOther,
      allowedRoots: [otherDir],
    });
    const target: OpenTarget = { kind: 'file', path: fileB };

    let caught: unknown;
    try {
      await harness.service.handleOpenTargetRequest({ target, choice: 'new-window' }, senderId);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AppError);
    expect((caught as AppError).code).toBe('FILE_ALREADY_OPEN');
    expect(harness.ui.createdContexts).toHaveLength(0);
    expect(harness.ui.sent).toHaveLength(0);
    expect(harness.registry.list()).toHaveLength(2);
    expect(harness.registry.get(ownerId)?.filePaths).toEqual([path.resolve(fileB)]);
    expect(harness.registry.get(senderId)?.filePaths).toEqual([path.resolve(fileOther)]);
  });

  it('requires unsaved confirmation before replacing the focused window with current-window', async () => {
    const harness = createHarness();
    const windowId = harness.addWindow({
      kind: 'workspace',
      workspacePath: workspaceDir,
      filePath: fileB,
      allowedRoots: [workspaceDir],
    });
    harness.openFiles.claim({ windowId, tabId: pathKey(fileB), filePath: fileB });
    const target: OpenTarget = { kind: 'file', path: fileOther };

    harness.ui.setConfirmResults(false);
    const cancelled = await harness.service.handleOpenTargetRequest(
      { target, choice: 'current-window' },
      windowId,
    );

    expect(cancelled).toEqual({ status: 'cancelled' });
    expect(harness.ui.confirmCalls).toEqual([{ windowId, target }]);
    expect(harness.ui.updated).toHaveLength(0);
    expect(harness.ui.sent).toHaveLength(0);
    expect(harness.registry.get(windowId)?.workspacePath).toBe(path.resolve(workspaceDir));
    expect(harness.openFiles.isPathOpen(fileB)).toBe(true);
    expect(harness.openFiles.isPathOpen(fileOther)).toBe(false);

    harness.ui.setConfirmResults(true);
    harness.ui.order.length = 0;
    const opened = await harness.service.handleOpenTargetRequest(
      { target, choice: 'current-window' },
      windowId,
    );

    expect(opened).toEqual({ status: 'opened-current' });
    expect(harness.ui.confirmCalls).toHaveLength(2);
    expect(harness.ui.order.indexOf(`confirm:${windowId}`)).toBeLessThan(
      harness.ui.order.indexOf(`replaceContext:${windowId}`),
    );
    expect(harness.registry.get(windowId)).toEqual({
      id: windowId,
      kind: 'workspace',
      workspacePath: path.resolve(otherDir),
      filePaths: [path.resolve(fileOther)],
      allowedRoots: [path.resolve(otherDir)],
    });
    expect(harness.openFiles.isPathOpen(fileB)).toBe(false);
    expect(harness.openFiles.isPathOpen(fileOther)).toBe(true);
    // “当前窗口打开”由渲染端收到 opened-current 后执行，主进程不重复派发 direct 事件。
    expect(harness.ui.sent).not.toContainEqual({
      windowId,
      event: IPC_EVENTS.appOnOpenRequest,
      payload: { target, mode: 'direct' },
    });
    expect(harness.ui.sent).toHaveLength(0);
  });

  it('cancels without changing anything when the prompt choice is cancel', async () => {
    const harness = createHarness();
    const windowId = harness.addWindow({
      kind: 'workspace',
      workspacePath: workspaceDir,
      filePath: fileB,
      allowedRoots: [workspaceDir],
    });
    const target: OpenTarget = { kind: 'file', path: fileOther };

    const response = await harness.service.handleOpenTargetRequest(
      { target, choice: 'cancel' },
      windowId,
    );

    expect(response).toEqual({ status: 'cancelled' });
    expect(harness.ui.confirmCalls).toHaveLength(0);
    expect(harness.ui.updated).toHaveLength(0);
    expect(harness.ui.sent).toHaveLength(0);
    expect(harness.registry.get(windowId)?.workspacePath).toBe(path.resolve(workspaceDir));
  });

  it('rejects folder targets in single-page mode with a localized switch-mode message', async () => {
    const harness = createHarness('single-page');
    const windowId = harness.addWindow({
      kind: 'single-file',
      workspacePath: null,
      filePath: null,
      allowedRoots: [],
    });
    const target: OpenTarget = { kind: 'folder', path: workspaceDir };

    const response = await harness.service.handleOpenTargetRequest({ target }, windowId);

    expect(response).toEqual({ status: 'rejected' });
    expect(harness.ui.messages).toEqual([
      expect.objectContaining({ type: 'warning', messageKey: 'open.folderRequiresMultiTab' }),
    ]);
    expect(harness.ui.createdContexts).toHaveLength(0);
    expect(harness.ui.updated).toHaveLength(0);
    expect(harness.ui.sent).toHaveLength(0);
  });

  it('uses single-file windows in single-page mode and never adds projects for them', async () => {
    const harness = createHarness('single-page');
    const windowId = harness.addWindow({
      kind: 'single-file',
      workspacePath: null,
      filePath: null,
      allowedRoots: [],
    });
    const target: OpenTarget = { kind: 'file', path: fileA };

    const opened = await harness.service.handleOpenTargetRequest({ target }, windowId);

    expect(opened).toEqual({ status: 'opened-current' });
    expect(harness.registry.get(windowId)).toEqual({
      id: windowId,
      kind: 'single-file',
      workspacePath: null,
      filePaths: [path.resolve(fileA)],
      allowedRoots: [path.resolve(workspaceDir)],
    });
    expect(harness.projects.list()).toEqual([]);

    const newHarness = createHarness('single-page');
    const created = await newHarness.service.handleOpenTargetRequest({ target }, 'unused');
    expect(created).toEqual({ status: 'opened-new-window' });
    expect(newHarness.ui.createdContexts).toEqual([
      {
        kind: 'single-file',
        workspacePath: null,
        filePath: path.resolve(fileA),
        allowedRoots: [path.resolve(workspaceDir)],
      },
    ]);
  });

  it('prompts and keeps window binding unchanged on cancel when local untitled documents exist', async () => {
    const singlePage = createHarness('single-page');
    const singleId = singlePage.addWindow({
      kind: 'single-file',
      workspacePath: null,
      filePath: null,
      allowedRoots: [],
    });
    singlePage.registry.update(singleId, { hasLocalDocuments: true });
    const fileTarget: OpenTarget = { kind: 'file', path: fileA };

    const singleResponse = await singlePage.service.handleOpenTargetRequest(
      { target: fileTarget },
      singleId,
    );
    expect(singleResponse).toEqual({ status: 'prompted' });
    expect(singlePage.ui.sent).toContainEqual({
      windowId: singleId,
      event: IPC_EVENTS.appOnOpenRequest,
      payload: { target: fileTarget, mode: 'ask' },
    });
    expect(singlePage.registry.get(singleId)).toMatchObject({
      kind: 'single-file',
      workspacePath: null,
      filePaths: [],
      allowedRoots: [],
    });
    await expect(
      singlePage.service.handleOpenTargetRequest(
        { target: fileTarget, choice: 'cancel' },
        singleId,
      ),
    ).resolves.toEqual({ status: 'cancelled' });
    expect(singlePage.registry.get(singleId)).toMatchObject({
      kind: 'single-file',
      workspacePath: null,
      filePaths: [],
      allowedRoots: [],
    });

    const multiTab = createHarness();
    const welcomeId = multiTab.addWindow({
      kind: 'workspace',
      workspacePath: null,
      filePath: null,
      allowedRoots: [],
    });
    multiTab.registry.update(welcomeId, { hasLocalDocuments: true });
    const folderTarget: OpenTarget = { kind: 'folder', path: workspaceDir };

    const folderResponse = await multiTab.service.handleOpenTargetRequest(
      { target: folderTarget },
      welcomeId,
    );
    expect(folderResponse).toEqual({ status: 'prompted' });
    expect(multiTab.ui.sent).toContainEqual({
      windowId: welcomeId,
      event: IPC_EVENTS.appOnOpenRequest,
      payload: { target: folderTarget, mode: 'ask' },
    });
    expect(multiTab.registry.get(welcomeId)).toMatchObject({
      kind: 'workspace',
      workspacePath: null,
      filePaths: [],
      allowedRoots: [],
    });
    await expect(
      multiTab.service.handleOpenTargetRequest(
        { target: folderTarget, choice: 'cancel' },
        welcomeId,
      ),
    ).resolves.toEqual({ status: 'cancelled' });
    expect(multiTab.registry.get(welcomeId)).toMatchObject({
      kind: 'workspace',
      workspacePath: null,
      filePaths: [],
      allowedRoots: [],
    });
  });
});
