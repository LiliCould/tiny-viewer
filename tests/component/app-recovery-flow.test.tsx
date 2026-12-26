// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/renderer/app/App';
import { rendererI18n } from '../../src/renderer/i18n';
import { useUiStore } from '../../src/renderer/stores/uiStore';
import { RECOVERY_SCHEMA_VERSION } from '../../src/shared/constants/storage';
import type {
  RecoveryDraft,
  RecoveryListItem,
  Settings,
  TinyViewerApi,
  WindowContext,
  WindowOnRestoreDraftEvent,
} from '../../src/shared/types';
import type { WindowSyncDocumentsRequest } from '../../src/shared/schemas/ipc';

const WORKSPACE_PATH = 'C:\\Notes';
const DRAFT_PATH = `${WORKSPACE_PATH}\\计划.md`;
const SECOND_PATH = `${WORKSPACE_PATH}\\二稿.md`;

const WORKSPACE_CONTEXT: WindowContext = {
  windowId: 'window-1',
  kind: 'workspace',
  workspacePath: WORKSPACE_PATH,
  filePath: null,
  allowedRoots: [WORKSPACE_PATH],
};

const SINGLE_FILE_CONTEXT: WindowContext = {
  windowId: 'window-1',
  kind: 'single-file',
  workspacePath: null,
  filePath: null,
  allowedRoots: [],
};

const SETTINGS: Settings = { language: 'zh-CN', pageMode: 'multi-tab', theme: 'system' };

function makeDraft(overrides: Partial<RecoveryDraft> = {}): RecoveryDraft {
  return {
    schemaVersion: RECOVERY_SCHEMA_VERSION,
    id: 'draft-1',
    filePath: DRAFT_PATH,
    title: '计划.md',
    text: '# 恢复的草稿',
    encoding: 'utf8',
    eol: 'lf',
    baselineVersion: 'v1',
    updatedAt: 1_000,
    ...overrides,
  };
}

function toListItem(draft: RecoveryDraft, state: RecoveryListItem['state']): RecoveryListItem {
  return {
    id: draft.id,
    title: draft.title,
    filePath: draft.filePath,
    updatedAt: draft.updatedAt,
    state,
  };
}

interface FakeApiOptions {
  context?: WindowContext;
  settings?: Settings;
  items?: RecoveryListItem[];
  restoreStatus?: Awaited<ReturnType<TinyViewerApi['app']['restoreDraft']>>['status'];
}

type RestoreDraftResponse = Awaited<ReturnType<TinyViewerApi['app']['restoreDraft']>>;

function createFakeApi(options: FakeApiOptions = {}) {
  const context = options.context ?? WORKSPACE_CONTEXT;
  const settings = options.settings ?? SETTINGS;
  const restoreListeners = new Set<(event: WindowOnRestoreDraftEvent) => void>();
  const menuListeners = new Set<(event: { commandId: string }) => void>();
  const openListeners = new Set<
    (event: {
      target: { kind: 'file' | 'folder'; path: string };
      mode: 'ask' | 'direct';
      restoreDraftId?: string;
    }) => void
  >();

  let listedItems = options.items ?? [];
  const list = vi.fn<TinyViewerApi['recovery']['list']>(async () =>
    listedItems.map((item) => ({ ...item })),
  );
  const load = vi.fn<TinyViewerApi['recovery']['load']>(async ({ id }) => {
    throw new Error(`Unexpected load for ${id}`);
  });
  const discard = vi.fn<TinyViewerApi['recovery']['discard']>(async () => ({ discarded: true }));
  const writeDraft = vi.fn<TinyViewerApi['recovery']['writeDraft']>(async () => ({
    written: true,
  }));
  const clearDraft = vi.fn<TinyViewerApi['recovery']['clearDraft']>(async () => ({
    cleared: true,
  }));
  const restoreDraft = vi.fn<TinyViewerApi['app']['restoreDraft']>(
    async (): Promise<RestoreDraftResponse> => ({
      status: options.restoreStatus ?? 'restored',
    }),
  );
  const read = vi.fn<TinyViewerApi['file']['read']>(async ({ filePath }) => ({
    filePath,
    text: 'from disk',
    encoding: 'utf8' as const,
    eol: 'lf' as const,
    version: 'v-disk',
    mtimeMs: 1,
  }));
  const syncRequests: WindowSyncDocumentsRequest[] = [];
  const syncDocuments = vi.fn(async (request: WindowSyncDocumentsRequest) => {
    syncRequests.push(request);
    return { synced: true };
  });
  const logWrite = vi.fn(async () => ({ logged: true }));
  const message = vi.fn(async () => ({ confirmed: false }));
  const saveFile = vi.fn<TinyViewerApi['dialog']['saveFile']>(async () => ({ canceled: true }));

  const api: TinyViewerApi = {
    app: {
      getInfo: vi.fn(async () => ({ name: 'tiny-viewer', version: '0.1.0', isDev: true })),
      openTarget: vi.fn(async () => ({ status: 'opened-current' as const })),
      newWindow: vi.fn(async () => context),
      confirmCloseWindow: vi.fn(async () => ({ closed: false })),
      confirmRemoveProject: vi.fn(async () => ({ removed: true })),
      logWrite,
      openExternal: vi.fn(async () => ({ opened: true as const })),
      restoreDraft,
      onOpenRequest: (listener) => {
        openListeners.add(listener);
        return () => openListeners.delete(listener);
      },
      onNewUntitled: vi.fn(() => () => {}),
      onMenuCommand: (listener) => {
        menuListeners.add(listener as (event: { commandId: string }) => void);
        return () => menuListeners.delete(listener as (event: { commandId: string }) => void);
      },
    },
    window: {
      getContext: vi.fn(async () => context),
      syncDocuments,
      close: vi.fn(async () => ({ status: 'closing' as const })),
      onContextChanged: vi.fn(() => () => {}),
      onCloseRequest: vi.fn(() => () => {}),
      onFocusFile: vi.fn(() => () => {}),
      onRestoreDraft: (listener) => {
        restoreListeners.add(listener);
        return () => restoreListeners.delete(listener);
      },
    },
    config: {
      get: vi.fn(async () => settings),
      update: vi.fn(async () => settings),
      onChanged: vi.fn(() => () => {}),
    },
    workspace: {
      listProjects: vi.fn(async () => []),
      addProject: vi.fn(async () => ({
        id: 'p1',
        path: WORKSPACE_PATH,
        name: 'Notes',
        addedAt: 1,
      })),
      removeProject: vi.fn(async () => ({ status: 'removed' as const })),
      switch: vi.fn(),
      findBinding: vi.fn(async () => ({ windowId: null })),
      getTree: vi.fn(async () => []),
      search: vi.fn(async () => ({ files: [], totalMatches: 0, truncated: false })),
      onChanged: vi.fn(() => () => {}),
      onRemoveRequest: vi.fn(() => () => {}),
    },
    file: {
      read,
      save: vi.fn(),
      saveAs: vi.fn(),
      checkVersion: vi.fn(),
      onExternalChange: vi.fn(() => () => {}),
    },
    dialog: {
      openFolder: vi.fn(async () => ({ canceled: true as const })),
      openFile: vi.fn(async () => ({ canceled: true as const })),
      saveFile,
      message,
    },
    theme: {
      exportCss: vi.fn(async () => ({ canceled: true as const })),
      list: vi.fn(async () => []),
      importCss: vi.fn(async () => ({ canceled: true as const })),
      remove: vi.fn(async () => ({ removed: true as const })),
    },
    recovery: { list, load, discard, writeDraft, clearDraft },
    getDroppedPath: vi.fn(() => ''),
  };

  return {
    api,
    list,
    load,
    discard,
    writeDraft,
    clearDraft,
    restoreDraft,
    syncDocuments,
    syncRequests,
    read,
    setListedItems(items: RecoveryListItem[]) {
      listedItems = items;
    },
    emitMenu(commandId: string) {
      for (const listener of [...menuListeners]) {
        listener({ commandId });
      }
    },
    emitRestoreDraft(event: WindowOnRestoreDraftEvent) {
      for (const listener of [...restoreListeners]) {
        listener(event);
      }
    },
    emitOpen(event: {
      target: { kind: 'file' | 'folder'; path: string };
      mode: 'ask' | 'direct';
      restoreDraftId?: string;
    }) {
      for (const listener of [...openListeners]) {
        listener(event);
      }
    },
    listenerCounts() {
      return { restore: restoreListeners.size, menu: menuListeners.size };
    },
  };
}

beforeEach(async () => {
  useUiStore.getState().reset();
  await rendererI18n.changeLanguage('zh-CN');
});

async function waitForListeners(fake: ReturnType<typeof createFakeApi>) {
  await waitFor(() => {
    expect(fake.listenerCounts()).toEqual({ restore: 1, menu: 1 });
  });
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('App startup recovery dialog', () => {
  it('opens the recovery dialog on startup only when drafts exist and reopens from the menu', async () => {
    const empty = createFakeApi({ items: [] });
    window.tinyViewer = empty.api;
    const emptyView = render(<App />);
    await waitForListeners(empty);
    await waitFor(() => {
      expect(empty.list).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    emptyView.unmount();

    const draft = makeDraft();
    const fake = createFakeApi({ items: [toListItem(draft, 'normal-dirty')] });
    window.tinyViewer = fake.api;
    render(<App />);
    await waitForListeners(fake);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('计划.md')).toBeInTheDocument();
    expect(within(dialog).getByText(DRAFT_PATH)).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(within(dialog).getByRole('button', { name: '关闭' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    fake.emitMenu('app:recovery');
    await waitFor(() => {
      expect(fake.list).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('suppresses startup auto-open in a window that receives a restore event while still loading drafts', async () => {
    const draft = makeDraft();
    const items = [toListItem(draft, 'conflict')];
    const fake = createFakeApi({ items });
    const pendingList = deferred<RecoveryListItem[]>();
    fake.list.mockImplementationOnce(() => pendingList.promise);
    fake.load.mockResolvedValueOnce({ draft, state: 'conflict', currentVersion: 'v-disk' });
    window.tinyViewer = fake.api;
    render(<App />);
    await waitForListeners(fake);
    await waitFor(() => {
      expect(fake.list).toHaveBeenCalledTimes(1);
    });

    fake.emitRestoreDraft({ draftId: draft.id });
    expect(await screen.findByRole('alert')).toHaveTextContent('计划.md');
    await waitFor(() => {
      expect(fake.writeDraft).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await act(async () => {
      pendingList.resolve(items);
      await pendingList.promise;
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    const user = userEvent.setup();
    fake.emitMenu('app:recovery');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('计划.md')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: '关闭' }));
  });

  it('closes an already open recovery dialog in the target window when a restore event is handled', async () => {
    const draft = makeDraft();
    const fake = createFakeApi({ items: [toListItem(draft, 'normal-dirty')] });
    fake.load.mockResolvedValueOnce({ draft, state: 'conflict', currentVersion: 'v-disk' });
    window.tinyViewer = fake.api;
    render(<App />);
    await waitForListeners(fake);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();

    fake.emitRestoreDraft({ draftId: draft.id });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('计划.md');
    await waitFor(() => {
      expect(fake.writeDraft).toHaveBeenCalledTimes(1);
    });
  });

  it('asks for confirmation and discards a draft from the dialog', async () => {
    const draft = makeDraft();
    const fake = createFakeApi({ items: [toListItem(draft, 'normal-dirty')] });
    window.tinyViewer = fake.api;
    render(<App />);
    await waitForListeners(fake);
    const user = userEvent.setup();
    const dialog = await screen.findByRole('dialog');

    await user.click(within(dialog).getByRole('button', { name: '丢弃' }));
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('button', { name: '确认丢弃' }));

    await waitFor(() => {
      expect(fake.discard).toHaveBeenCalledWith({ id: draft.id });
    });
    await waitFor(() => {
      expect(
        within(screen.getByRole('dialog')).getByText(rendererI18n.t('recovery.emptyTitle')),
      ).toBeInTheDocument();
    });
  });
});

describe('App multi-tab recovery restore', () => {
  it('restores a file draft from windowOnRestoreDraft, persists updated draft immediately and shows conflict state', async () => {
    const draft = makeDraft();
    const fake = createFakeApi({ items: [toListItem(draft, 'conflict')] });
    fake.restoreDraft.mockResolvedValueOnce({ status: 'restored' });
    fake.load.mockResolvedValueOnce({ draft, state: 'conflict', currentVersion: 'v-disk' });
    window.tinyViewer = fake.api;
    render(<App />);
    await waitForListeners(fake);
    const user = userEvent.setup();
    const dialog = await screen.findByRole('dialog');

    await user.click(within(dialog).getByRole('button', { name: '恢复' }));
    await waitFor(() => {
      expect(fake.restoreDraft).toHaveBeenCalledWith({ draftId: draft.id });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    fake.emitRestoreDraft({ draftId: draft.id });

    expect(await screen.findByRole('alert')).toHaveTextContent('计划.md');
    await waitFor(() => {
      expect(fake.writeDraft).toHaveBeenCalledTimes(1);
    });
    expect(fake.writeDraft).toHaveBeenCalledWith({
      ...draft,
      updatedAt: expect.any(Number),
    });
    expect(fake.writeDraft.mock.calls[0]?.[0].updatedAt).toBeGreaterThan(draft.updatedAt);
    expect(fake.discard).not.toHaveBeenCalled();
    expect(fake.clearDraft).not.toHaveBeenCalled();
    expect(fake.read).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(fake.syncRequests).toContainEqual({
        filePaths: [DRAFT_PATH],
        activeFilePath: DRAFT_PATH,
        hasLocalDocuments: true,
      });
    });
    expect(document.title).toBe('计划.md');
  });

  it('restores an untitled draft as a dirty tab in a workspace window', async () => {
    const draft = makeDraft({
      id: 'draft-untitled',
      filePath: null,
      baselineVersion: null,
      title: '未命名草稿',
    });
    const fake = createFakeApi({ items: [toListItem(draft, 'unsaved')] });
    fake.load.mockResolvedValueOnce({ draft, state: 'unsaved' });
    window.tinyViewer = fake.api;
    render(<App />);
    await waitForListeners(fake);
    const user = userEvent.setup();
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: '恢复' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    fake.emitRestoreDraft({ draftId: draft.id });

    expect(await screen.findByRole('tab', { name: /未命名草稿/ })).toBeInTheDocument();
    await waitFor(() => {
      expect(fake.writeDraft).toHaveBeenCalledWith({
        ...draft,
        updatedAt: expect.any(Number),
      });
    });
    await waitFor(() => {
      expect(fake.syncRequests).toContainEqual({
        filePaths: [],
        activeFilePath: null,
        hasLocalDocuments: true,
      });
    });
  });

  it('keeps the draft and skips loading when the target file is already open in the window', async () => {
    const openDraft = makeDraft({ id: 'open-doc', title: '已打开.md' });
    const draft = makeDraft();
    const fake = createFakeApi({ items: [toListItem(openDraft, 'normal-dirty')] });
    fake.load.mockResolvedValueOnce({ draft: openDraft, state: 'normal-dirty' });
    window.tinyViewer = fake.api;
    render(<App />);
    await waitForListeners(fake);
    const user = userEvent.setup();
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: '恢复' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    fake.emitRestoreDraft({ draftId: openDraft.id });
    expect(await screen.findByRole('tab', { name: /已打开\.md/ })).toBeInTheDocument();
    await waitFor(() => {
      expect(fake.writeDraft).toHaveBeenCalledTimes(1);
    });

    fake.writeDraft.mockClear();
    fake.clearDraft.mockClear();
    fake.discard.mockClear();
    fake.read.mockClear();

    fake.load.mockResolvedValueOnce({ draft, state: 'normal-dirty' });

    // 已打开同路径草稿：主进程若仍派发恢复事件，窗口内应聚焦已有标签并保留草稿。
    fake.emitRestoreDraft({ draftId: draft.id });
    await waitFor(() => {
      expect(fake.load).toHaveBeenCalledWith({ id: draft.id });
    });
    expect(fake.writeDraft).not.toHaveBeenCalled();
    expect(fake.clearDraft).not.toHaveBeenCalled();
    expect(fake.discard).not.toHaveBeenCalled();
    expect(fake.read).not.toHaveBeenCalled();
  });
});

describe('App single-page recovery prompt and unsaved guard', () => {
  it('prompts via OpenChoiceDialog, guards current-window restore, and closes after restoring one draft', async () => {
    const firstDraft = makeDraft({ id: 'draft-one', title: '一稿.md', filePath: DRAFT_PATH });
    const secondDraft = makeDraft({ id: 'draft-two', title: '二稿.md', filePath: SECOND_PATH });
    const items = [toListItem(firstDraft, 'normal-dirty'), toListItem(secondDraft, 'normal-dirty')];
    const fake = createFakeApi({
      context: SINGLE_FILE_CONTEXT,
      settings: { language: 'zh-CN', pageMode: 'single-page', theme: 'system' },
      items,
    });
    fake.load.mockResolvedValueOnce({ draft: firstDraft, state: 'conflict', currentVersion: 'v2' });
    window.tinyViewer = fake.api;
    render(<App />);
    await waitForListeners(fake);
    const user = userEvent.setup();

    const dialog = await screen.findByRole('dialog');
    const firstItem = within(dialog)
      .getAllByRole('listitem')
      .find((item) => item.textContent?.includes('一稿.md'));
    expect(firstItem).toBeDefined();
    await user.click(within(firstItem as HTMLElement).getByRole('button', { name: '恢复' }));
    await waitFor(() => {
      expect(fake.restoreDraft).toHaveBeenCalledWith({ draftId: 'draft-one' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    fake.emitRestoreDraft({ draftId: 'draft-one' });
    expect(await screen.findByRole('alert')).toHaveTextContent('一稿.md');
    await waitFor(() => {
      expect(fake.writeDraft).toHaveBeenCalledTimes(1);
    });

    // 第二次恢复：单页窗口已有内容，主进程返回 prompted。
    fake.restoreDraft.mockResolvedValueOnce({ status: 'prompted' });
    fake.emitMenu('app:recovery');
    const secondDialog = await screen.findByRole('dialog');
    const secondItem = within(secondDialog)
      .getAllByRole('listitem')
      .find((item) => item.textContent?.includes('二稿.md'));
    expect(secondItem).toBeDefined();
    await user.click(within(secondItem as HTMLElement).getByRole('button', { name: '恢复' }));

    const choiceDialog = await screen.findByRole('dialog', { name: '打开目标' });
    expect(choiceDialog).toHaveTextContent('二稿.md');

    await user.click(within(choiceDialog).getByRole('button', { name: '当前窗口打开' }));
    const unsavedDialog = await screen.findByRole('dialog', { name: '未保存的更改' });
    expect(unsavedDialog).toHaveTextContent('一稿.md');

    await user.click(within(unsavedDialog).getByRole('button', { name: '取消' }));
    await waitFor(() => {
      expect(fake.restoreDraft).toHaveBeenLastCalledWith({
        draftId: 'draft-two',
        choice: 'cancel',
      });
    });
    expect(fake.restoreDraft).not.toHaveBeenCalledWith({
      draftId: 'draft-two',
      choice: 'current-window',
    });
    expect(screen.getByRole('alert')).toHaveTextContent('一稿.md');

    // 再次恢复并选择不保存：需先过未保存守护，再执行当前窗口恢复。
    fake.restoreDraft.mockResolvedValueOnce({ status: 'prompted' });
    fake.emitMenu('app:recovery');
    const thirdDialog = await screen.findByRole('dialog');
    const thirdItem = within(thirdDialog)
      .getAllByRole('listitem')
      .find((item) => item.textContent?.includes('二稿.md'));
    await user.click(within(thirdItem as HTMLElement).getByRole('button', { name: '恢复' }));
    const thirdChoice = await screen.findByRole('dialog', { name: '打开目标' });
    await user.click(within(thirdChoice).getByRole('button', { name: '当前窗口打开' }));
    const secondUnsaved = await screen.findByRole('dialog', { name: '未保存的更改' });

    fake.restoreDraft.mockResolvedValueOnce({ status: 'restored' });
    fake.load.mockResolvedValueOnce({ draft: secondDraft, state: 'normal-dirty' });
    fake.syncRequests.length = 0;
    await user.click(within(secondUnsaved).getByRole('button', { name: '不保存' }));

    await waitFor(() => {
      expect(fake.restoreDraft).toHaveBeenLastCalledWith({
        draftId: 'draft-two',
        choice: 'current-window',
      });
    });
    await waitFor(() => {
      expect(fake.syncRequests.length).toBeGreaterThan(0);
    });

    fake.emitRestoreDraft({ draftId: 'draft-two' });
    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
    expect(document.title).toBe('二稿.md');
    await waitFor(() => {
      expect(fake.syncRequests).toContainEqual({
        filePaths: [SECOND_PATH],
        activeFilePath: SECOND_PATH,
        hasLocalDocuments: true,
      });
    });
    expect(fake.writeDraft).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'draft-two', updatedAt: expect.any(Number) }),
    );
  });
});
