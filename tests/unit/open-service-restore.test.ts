import { mkdir, mkdtemp, rm } from 'node:fs/promises';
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
import { RECOVERY_SCHEMA_VERSION } from '../../src/shared/constants/storage';
import { AppError } from '../../src/shared/errors';
import type { RecoveryDraft } from '../../src/shared/schemas/recovery';
import type { OpenChoice, OpenTarget, PageMode, WindowContext } from '../../src/shared/types';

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
  readonly replaced: Array<{ windowId: string; patch: Partial<ContextWithoutId> }> = [];
  readonly sent: SentEvent[] = [];
  readonly broadcasts: Array<{ event: IpcEventChannel; payload: unknown }> = [];
  readonly messages: OpenUiMessage[] = [];
  readonly confirmCalls: Array<{ windowId: string; target: OpenTarget }> = [];
  private nextId = 0;

  constructor(private readonly registry: WindowRegistry) {}

  createWindow(context: ContextWithoutId): WindowContext {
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
    return { windowId, ...context, allowedRoots: [...context.allowedRoots] };
  }

  updateContext(windowId: string, patch: Partial<ContextWithoutId>): WindowContext {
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
    const existing = this.registry.get(windowId);
    if (!existing) {
      throw new AppError('INVALID_PAYLOAD');
    }
    const updated = this.registry.update(windowId, {
      ...(patch.kind !== undefined ? { kind: patch.kind } : {}),
      ...(patch.workspacePath !== undefined ? { workspacePath: patch.workspacePath } : {}),
      ...(patch.allowedRoots !== undefined ? { allowedRoots: [...patch.allowedRoots] } : {}),
      filePaths: patch.filePath === null || patch.filePath === undefined ? [] : [patch.filePath],
      hasLocalDocuments: false,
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
    this.focused.push(windowId);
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

  confirmReplaceContent(windowId: string, target: OpenTarget): Promise<boolean> {
    this.confirmCalls.push({ windowId, target });
    return Promise.resolve(true);
  }
}

let tempDir: string;
let workspaceDir: string;
let otherDir: string;
let draftFile: string;

beforeEach(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), 'tiny-viewer-restore-open-'));
  workspaceDir = path.join(tempDir, '工作 区');
  otherDir = path.join(tempDir, 'other');
  await mkdir(workspaceDir, { recursive: true });
  await mkdir(otherDir, { recursive: true });
  draftFile = path.join(workspaceDir, 'notes.md');
});

afterEach(async () => {
  await rm(tempDir, { recursive: true, force: true });
});

function makeDraft(overrides: Partial<RecoveryDraft> = {}): RecoveryDraft {
  return {
    schemaVersion: RECOVERY_SCHEMA_VERSION,
    id: 'draft-1',
    filePath: draftFile,
    title: 'notes.md',
    text: '# draft',
    encoding: 'utf8',
    eol: 'lf',
    baselineVersion: 'v1',
    updatedAt: 1_000,
    ...overrides,
  };
}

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

  const addWindow = (
    context: ContextWithoutId,
    extra: { hasLocalDocuments?: boolean; activeFilePath?: string | null } = {},
  ): string => {
    const windowId = `existing-${++nextWindowId}`;
    registry.add({
      id: windowId,
      kind: context.kind,
      workspacePath: context.workspacePath,
      filePaths: context.filePath === null ? [] : [context.filePath],
      allowedRoots: [...context.allowedRoots],
      ...extra,
    });
    registry.setFocused(windowId);
    return windowId;
  };

  return { registry, ui, config, projects, workspace, openFiles, service, addWindow };
}

function restore(
  harness: ReturnType<typeof createHarness>,
  draft: RecoveryDraft,
  senderWindowId: string,
  choice?: OpenChoice,
) {
  return harness.service.handleRestoreDraftRequest(
    draft,
    { draftId: draft.id, ...(choice === undefined ? {} : { choice }) },
    senderWindowId,
  );
}

describe('OpenService restore draft routing', () => {
  it('creates a workspace window bound to the parent folder for a file draft in multi-tab mode', async () => {
    const harness = createHarness();
    const draft = makeDraft();

    const response = await restore(harness, draft, 'unused');

    expect(response).toEqual({ status: 'restored' });
    const folder = path.resolve(workspaceDir);
    expect(harness.ui.createdContexts).toEqual([
      { kind: 'workspace', workspacePath: folder, filePath: null, allowedRoots: [folder] },
    ]);
    const createdId = harness.registry.list()[0]?.id;
    expect(createdId).toBeDefined();
    expect(harness.ui.sent).toEqual([
      {
        windowId: createdId,
        event: IPC_EVENTS.windowOnRestoreDraft,
        payload: { draftId: draft.id },
      },
    ]);
    expect(harness.projects.list()).toEqual([expect.objectContaining({ path: folder })]);
    expect(harness.ui.broadcasts).toContainEqual({
      event: IPC_EVENTS.workspaceOnChanged,
      payload: {
        projects: [expect.objectContaining({ path: folder, exists: true })],
      },
    });
    expect(harness.openFiles.isPathOpen(draftFile)).toBe(true);
    expect(harness.openFiles.findByFile(draftFile)?.windowId).toBe(createdId);
  });

  it('reuses and focuses an existing workspace window bound to the parent folder', async () => {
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
    const draft = makeDraft();

    const response = await restore(harness, draft, otherId);

    expect(response).toEqual({ status: 'restored' });
    expect(harness.ui.createdContexts).toHaveLength(0);
    expect(harness.ui.focused).toEqual([boundId]);
    expect(harness.registry.focusedId).toBe(boundId);
    expect(harness.ui.sent).toEqual([
      { windowId: boundId, event: IPC_EVENTS.windowOnRestoreDraft, payload: { draftId: draft.id } },
    ]);
    expect(harness.projects.list()).toEqual([]);
    expect(harness.openFiles.findByFile(draftFile)?.windowId).toBe(boundId);
  });

  it('creates a parent-folder workspace instead of reusing an unrelated workspace', async () => {
    const harness = createHarness();
    const otherId = harness.addWindow({
      kind: 'workspace',
      workspacePath: otherDir,
      filePath: null,
      allowedRoots: [otherDir],
    });
    const draft = makeDraft({ filePath: path.join(workspaceDir, 'nested.md') });

    const response = await restore(harness, draft, otherId);

    expect(response).toEqual({ status: 'restored' });
    expect(harness.ui.createdContexts).toEqual([
      {
        kind: 'workspace',
        workspacePath: path.resolve(workspaceDir),
        filePath: null,
        allowedRoots: [path.resolve(workspaceDir)],
      },
    ]);
    expect(harness.registry.get(otherId)?.workspacePath).toBe(path.resolve(otherDir));
  });

  it('restores an untitled draft into the focused workspace window in multi-tab mode', async () => {
    const harness = createHarness();
    const focusedId = harness.addWindow({
      kind: 'workspace',
      workspacePath: null,
      filePath: null,
      allowedRoots: [],
    });
    const draft = makeDraft({ id: 'draft-untitled', filePath: null, baselineVersion: null });

    const response = await restore(harness, draft, focusedId);

    expect(response).toEqual({ status: 'restored' });
    expect(harness.ui.createdContexts).toHaveLength(0);
    expect(harness.ui.sent).toEqual([
      {
        windowId: focusedId,
        event: IPC_EVENTS.windowOnRestoreDraft,
        payload: { draftId: draft.id },
      },
    ]);
    expect(harness.openFiles.findByFile(draftFile)).toBeUndefined();
  });

  it('creates a workspace window (never single-file) for an untitled draft without a workspace window', async () => {
    const harness = createHarness();
    const singleId = harness.addWindow({
      kind: 'single-file',
      workspacePath: null,
      filePath: null,
      allowedRoots: [],
    });
    const draft = makeDraft({ id: 'draft-untitled', filePath: null, baselineVersion: null });

    const response = await restore(harness, draft, singleId);

    expect(response).toEqual({ status: 'restored' });
    expect(harness.ui.createdContexts).toEqual([
      { kind: 'workspace', workspacePath: null, filePath: null, allowedRoots: [] },
    ]);
    const createdId = harness.registry.list().find((item) => item.id !== singleId)?.id;
    expect(createdId).toBeDefined();
    expect(harness.ui.sent).toEqual([
      {
        windowId: createdId,
        event: IPC_EVENTS.windowOnRestoreDraft,
        payload: { draftId: draft.id },
      },
    ]);
  });

  it('focuses an existing window/tab when the draft target file is already open and keeps the draft', async () => {
    const harness = createHarness();
    const ownerId = harness.addWindow({
      kind: 'workspace',
      workspacePath: workspaceDir,
      filePath: path.join(workspaceDir, 'other.md'),
      allowedRoots: [workspaceDir],
    });
    harness.ui.updateContext(ownerId, { filePath: draftFile });
    harness.ui.updateContext(ownerId, { filePath: path.join(workspaceDir, 'other.md') });
    harness.openFiles.claim({ windowId: ownerId, tabId: pathKey(draftFile), filePath: draftFile });
    const senderId = harness.addWindow({
      kind: 'workspace',
      workspacePath: otherDir,
      filePath: null,
      allowedRoots: [otherDir],
    });
    harness.ui.sent.length = 0;
    harness.ui.focused.length = 0;
    const draft = makeDraft();

    const response = await restore(harness, draft, senderId);

    expect(response).toEqual({ status: 'focused-existing' });
    expect(harness.ui.createdContexts).toHaveLength(0);
    expect(harness.ui.focused).toEqual([ownerId]);
    expect(harness.registry.focusedId).toBe(ownerId);
    expect(harness.registry.get(ownerId)?.filePaths[0]).toBe(path.resolve(draftFile));
    expect(harness.ui.sent).toEqual([
      {
        windowId: ownerId,
        event: IPC_EVENTS.windowOnFocusFile,
        payload: { filePath: path.resolve(draftFile) },
      },
    ]);
    expect(harness.ui.sent.some((item) => item.event === IPC_EVENTS.windowOnRestoreDraft)).toBe(
      false,
    );
  });

  it('restores directly into an empty focused single-file window in single-page mode', async () => {
    const harness = createHarness('single-page');
    const windowId = harness.addWindow({
      kind: 'single-file',
      workspacePath: null,
      filePath: null,
      allowedRoots: [],
    });
    const draft = makeDraft();

    const response = await restore(harness, draft, windowId);

    expect(response).toEqual({ status: 'restored' });
    expect(harness.ui.createdContexts).toHaveLength(0);
    expect(harness.registry.get(windowId)).toMatchObject({
      kind: 'single-file',
      workspacePath: null,
      filePaths: [path.resolve(draftFile)],
      allowedRoots: [path.resolve(workspaceDir)],
    });
    expect(harness.ui.sent).toEqual([
      {
        windowId,
        event: IPC_EVENTS.windowOnRestoreDraft,
        payload: { draftId: draft.id },
      },
    ]);
    expect(harness.openFiles.findByFile(draftFile)?.windowId).toBe(windowId);
    expect(harness.projects.list()).toEqual([]);
  });

  it('prompts in single-page mode when the focused single-file window has content or the window type mismatches', async () => {
    const occupied = createHarness('single-page');
    const occupiedId = occupied.addWindow({
      kind: 'single-file',
      workspacePath: null,
      filePath: path.join(workspaceDir, 'existing.md'),
      allowedRoots: [workspaceDir],
    });
    const draft = makeDraft();

    const occupiedResponse = await restore(occupied, draft, occupiedId);
    expect(occupiedResponse).toEqual({ status: 'prompted' });
    expect(occupied.ui.sent).toHaveLength(0);
    expect(occupied.ui.createdContexts).toHaveLength(0);
    expect(occupied.registry.get(occupiedId)?.filePaths).toEqual([
      path.resolve(path.join(workspaceDir, 'existing.md')),
    ]);

    const localDocs = createHarness('single-page');
    const localDocsId = localDocs.addWindow(
      {
        kind: 'single-file',
        workspacePath: null,
        filePath: null,
        allowedRoots: [],
      },
      { hasLocalDocuments: true },
    );
    expect(await restore(localDocs, draft, localDocsId)).toEqual({ status: 'prompted' });
    expect(localDocs.ui.sent).toHaveLength(0);

    const mismatch = createHarness('single-page');
    const workspaceId = mismatch.addWindow({
      kind: 'workspace',
      workspacePath: null,
      filePath: null,
      allowedRoots: [],
    });
    expect(await restore(mismatch, draft, workspaceId)).toEqual({ status: 'prompted' });
    expect(mismatch.ui.sent).toHaveLength(0);
  });

  it('opens a new single-file window when the single-page prompt chooses new-window', async () => {
    const harness = createHarness('single-page');
    const senderId = harness.addWindow({
      kind: 'single-file',
      workspacePath: null,
      filePath: path.join(workspaceDir, 'existing.md'),
      allowedRoots: [workspaceDir],
    });
    harness.openFiles.claim({
      windowId: senderId,
      tabId: pathKey(path.join(workspaceDir, 'existing.md')),
      filePath: path.join(workspaceDir, 'existing.md'),
    });
    const draft = makeDraft();

    const response = await restore(harness, draft, senderId, 'new-window');

    expect(response).toEqual({ status: 'restored' });
    expect(harness.ui.createdContexts).toEqual([
      {
        kind: 'single-file',
        workspacePath: null,
        filePath: path.resolve(draftFile),
        allowedRoots: [path.resolve(workspaceDir)],
      },
    ]);
    const newId = harness.registry.list().find((item) => item.id !== senderId)?.id;
    expect(newId).toBeDefined();
    expect(harness.ui.sent).toEqual([
      {
        windowId: newId,
        event: IPC_EVENTS.windowOnRestoreDraft,
        payload: { draftId: draft.id },
      },
    ]);
    expect(harness.registry.get(senderId)?.filePaths).toEqual([
      path.resolve(path.join(workspaceDir, 'existing.md')),
    ]);
    expect(harness.openFiles.findByFile(draftFile)?.windowId).toBe(newId);
  });

  it('replaces the sender window when the single-page prompt chooses current-window', async () => {
    const harness = createHarness('single-page');
    const oldFile = path.join(workspaceDir, 'existing.md');
    const senderId = harness.addWindow({
      kind: 'single-file',
      workspacePath: null,
      filePath: oldFile,
      allowedRoots: [workspaceDir],
    });
    harness.openFiles.claim({ windowId: senderId, tabId: pathKey(oldFile), filePath: oldFile });
    const draft = makeDraft();

    const response = await restore(harness, draft, senderId, 'current-window');

    expect(response).toEqual({ status: 'restored' });
    expect(harness.ui.createdContexts).toHaveLength(0);
    expect(harness.ui.replaced).toEqual([
      {
        windowId: senderId,
        patch: {
          kind: 'single-file',
          workspacePath: null,
          filePath: path.resolve(draftFile),
          allowedRoots: [path.resolve(workspaceDir)],
        },
      },
    ]);
    expect(harness.ui.sent).toEqual([
      {
        windowId: senderId,
        event: IPC_EVENTS.windowOnRestoreDraft,
        payload: { draftId: draft.id },
      },
    ]);
    expect(harness.openFiles.isPathOpen(oldFile)).toBe(false);
    expect(harness.openFiles.findByFile(draftFile)?.windowId).toBe(senderId);
    expect(harness.registry.get(senderId)).toMatchObject({
      kind: 'single-file',
      workspacePath: null,
      filePaths: [path.resolve(draftFile)],
    });
    expect(harness.registry.get(senderId)?.hasLocalDocuments).toBe(false);
  });

  it('converts a mismatched workspace window to single-file for current-window untitled restore', async () => {
    const harness = createHarness('single-page');
    const senderId = harness.addWindow({
      kind: 'workspace',
      workspacePath: workspaceDir,
      filePath: path.join(workspaceDir, 'existing.md'),
      allowedRoots: [workspaceDir],
    });
    const draft = makeDraft({ id: 'draft-untitled', filePath: null, baselineVersion: null });

    const response = await restore(harness, draft, senderId, 'current-window');

    expect(response).toEqual({ status: 'restored' });
    expect(harness.ui.replaced).toEqual([
      {
        windowId: senderId,
        patch: { kind: 'single-file', workspacePath: null, filePath: null, allowedRoots: [] },
      },
    ]);
    expect(harness.ui.sent).toEqual([
      {
        windowId: senderId,
        event: IPC_EVENTS.windowOnRestoreDraft,
        payload: { draftId: draft.id },
      },
    ]);
  });

  it('leaves window state untouched when the prompt choice is cancel', async () => {
    const harness = createHarness('single-page');
    const senderId = harness.addWindow({
      kind: 'single-file',
      workspacePath: null,
      filePath: path.join(workspaceDir, 'existing.md'),
      allowedRoots: [workspaceDir],
    });
    const draft = makeDraft();

    const response = await restore(harness, draft, senderId, 'cancel');

    expect(response).toEqual({ status: 'cancelled' });
    expect(harness.ui.createdContexts).toHaveLength(0);
    expect(harness.ui.updated).toHaveLength(0);
    expect(harness.ui.replaced).toHaveLength(0);
    expect(harness.ui.sent).toHaveLength(0);
    expect(harness.registry.get(senderId)?.filePaths).toEqual([
      path.resolve(path.join(workspaceDir, 'existing.md')),
    ]);
  });
});
