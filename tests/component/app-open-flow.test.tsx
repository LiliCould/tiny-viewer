// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/renderer/app/App';
import { rendererI18n } from '../../src/renderer/i18n';
import { useUiStore } from '../../src/renderer/stores/uiStore';
import { PROJECT_URLS } from '../../src/shared/constants/app';
import { createBridgeError } from '../../src/shared/ipc-error';
import type {
  AppOnOpenRequestEvent,
  WorkspaceOnRemoveRequestEvent,
} from '../../src/shared/schemas/ipc';
import type {
  ProjectWithExists,
  Settings,
  TinyViewerApi,
  WindowContext,
} from '../../src/shared/types';

const WORKSPACE_PATH = 'C:\\Notes';
const CONTEXT: WindowContext = {
  windowId: 'window-1',
  kind: 'workspace',
  workspacePath: WORKSPACE_PATH,
  filePath: null,
  allowedRoots: [WORKSPACE_PATH],
};
const SETTINGS: Settings = { language: 'zh-CN', pageMode: 'multi-tab', theme: 'system' };
const PROJECT: ProjectWithExists = {
  id: 'project-1',
  name: 'Notes',
  path: WORKSPACE_PATH,
  addedAt: 1,
  exists: true,
};

function createFakeApi() {
  const openListeners = new Set<(event: AppOnOpenRequestEvent) => void>();
  const closeListeners = new Set<(event: { windowId: string }) => void>();
  const menuListeners = new Set<(event: { commandId: string }) => void>();
  const removeListeners = new Set<(event: WorkspaceOnRemoveRequestEvent) => void>();

  const order: string[] = [];
  const openTarget = vi.fn(async () => {
    order.push('openTarget');
    return { status: 'opened-current' as const };
  });
  const newWindow = vi.fn(async () => CONTEXT);
  const confirmCloseWindow = vi.fn(async () => ({ closed: true }));
  const confirmRemoveProject = vi.fn(async () => ({ removed: true }));
  const openFile = vi.fn<TinyViewerApi['dialog']['openFile']>(async () => ({ canceled: true }));
  const openFolder = vi.fn<TinyViewerApi['dialog']['openFolder']>(async () => ({ canceled: true }));
  const closeWindow = vi.fn(async () => ({ status: 'closing' as const }));
  const syncDocuments = vi.fn(async () => {
    order.push('sync');
    return { synced: true };
  });
  const read = vi.fn(async ({ filePath }: { filePath: string }) => ({
    filePath,
    text: 'hello world',
    encoding: 'utf8' as const,
    eol: 'lf' as const,
    version: 'v1',
    mtimeMs: 1,
  }));
  const listProjects = vi.fn(async () => [PROJECT]);
  const getTree = vi.fn(async () => []);
  const logWrite = vi.fn(async () => ({ logged: true }));

  const api: TinyViewerApi = {
    app: {
      getInfo: vi.fn(async () => ({ name: 'tiny-viewer', version: '0.1.0', isDev: true })),
      openTarget,
      restoreDraft: vi.fn(async () => ({ status: 'restored' as const })),
      newWindow,
      confirmCloseWindow,
      confirmRemoveProject,
      logWrite,
      openExternal: vi.fn(async () => ({ opened: true as const })),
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
      getContext: vi.fn(async () => CONTEXT),
      syncDocuments,
      close: closeWindow,
      onContextChanged: vi.fn(() => () => {}),
      onCloseRequest: (listener) => {
        closeListeners.add(listener);
        return () => closeListeners.delete(listener);
      },
      onFocusFile: vi.fn(() => () => {}),
      onRestoreDraft: vi.fn(() => () => {}),
    },
    config: {
      get: vi.fn(async () => SETTINGS),
      update: vi.fn(async () => SETTINGS),
      onChanged: vi.fn(() => () => {}),
    },
    workspace: {
      listProjects,
      addProject: vi.fn(async () => PROJECT),
      removeProject: vi.fn(async () => ({ status: 'removed' as const })),
      switch: vi.fn(),
      findBinding: vi.fn(async () => ({ windowId: null })),
      getTree,
      search: vi.fn(async () => ({ files: [], totalMatches: 0, truncated: false })),
      onChanged: vi.fn(() => () => {}),
      onRemoveRequest: (listener) => {
        removeListeners.add(listener);
        return () => removeListeners.delete(listener);
      },
    },
    file: {
      read,
      save: vi.fn(),
      saveAs: vi.fn(),
      checkVersion: vi.fn(),
      onExternalChange: vi.fn(() => () => {}),
    },
    dialog: {
      openFolder,
      openFile,
      saveFile: vi.fn(),
      message: vi.fn(async () => ({ confirmed: false })),
    },
    theme: {
      exportCss: vi.fn(async () => ({ canceled: true as const })),
      list: vi.fn(async () => []),
      importCss: vi.fn(async () => ({ canceled: true as const })),
      remove: vi.fn(async () => ({ removed: true as const })),
    },
    recovery: {
      list: vi.fn(async () => []),
      load: vi.fn(),
      discard: vi.fn(),
      writeDraft: vi.fn(),
      clearDraft: vi.fn(),
    },
    getDroppedPath: vi.fn(() => ''),
  };

  return {
    api,
    openTarget,
    newWindow,
    confirmCloseWindow,
    confirmRemoveProject,
    openFile,
    openFolder,
    closeWindow,
    syncDocuments,
    order,
    read,
    listProjects,
    getTree,
    logWrite,
    openExternal: vi.fn(async () => ({ opened: true as const })),
    emitOpen(event: AppOnOpenRequestEvent) {
      for (const listener of [...openListeners]) {
        listener(event);
      }
    },
    emitClose(windowId: string) {
      for (const listener of [...closeListeners]) {
        listener({ windowId });
      }
    },
    emitMenu(commandId: string) {
      for (const listener of [...menuListeners]) {
        listener({ commandId });
      }
    },
    emitRemove(event: WorkspaceOnRemoveRequestEvent) {
      for (const listener of [...removeListeners]) {
        listener(event);
      }
    },
    listenerCounts() {
      return {
        open: openListeners.size,
        close: closeListeners.size,
        menu: menuListeners.size,
        remove: removeListeners.size,
      };
    },
  };
}

beforeEach(async () => {
  useUiStore.getState().reset();
  await rendererI18n.changeLanguage('zh-CN');
});

describe('App open/close command wiring', () => {
  it('maps menu commands for new untitled, open dialogs, new window and close tab', async () => {
    const fake = createFakeApi();
    window.tinyViewer = fake.api;
    const user = userEvent.setup();
    render(<App />);
    await waitFor(() => {
      expect(fake.listenerCounts().menu).toBe(1);
    });

    fake.emitMenu('file:new');
    const tab = await screen.findByRole('tab', { name: /未命名文档/ });
    expect(tab).toBeInTheDocument();

    await user.click(
      document.querySelector<HTMLButtonElement>('button[aria-label="关闭标签 未命名文档"]')!,
    );
    await waitFor(() => {
      expect(screen.queryByRole('tab', { name: /未命名文档/ })).not.toBeInTheDocument();
    });

    fake.emitMenu('file:open');
    fake.emitMenu('file:open-folder');
    await waitFor(() => {
      expect(fake.openFile).toHaveBeenCalledTimes(1);
      expect(fake.openFolder).toHaveBeenCalledTimes(1);
    });

    fake.emitMenu('window:new');
    await waitFor(() => {
      expect(fake.newWindow).toHaveBeenCalledTimes(1);
    });

    fake.emitMenu('window:close');
    await waitFor(() => {
      expect(fake.closeWindow).toHaveBeenCalledTimes(1);
    });
  });

  it('opens the About dialog and trusted repository links from the Help menu', async () => {
    const fake = createFakeApi();
    window.tinyViewer = fake.api;
    const user = userEvent.setup();
    render(<App />);
    await waitFor(() => {
      expect(fake.listenerCounts().menu).toBe(1);
    });

    fake.emitMenu('app:open-repository');
    await waitFor(() => {
      expect(fake.api.app.openExternal).toHaveBeenCalledWith({ url: PROJECT_URLS.repository });
    });

    fake.emitMenu('app:about');
    const dialog = await screen.findByRole('dialog', {
      name: rendererI18n.t('menu.appAbout'),
    });
    expect(dialog).toHaveTextContent('0.1.0');
    await user.click(within(dialog).getByRole('link', { name: /README/ }));
    await waitFor(() => {
      expect(fake.api.app.openExternal).toHaveBeenCalledWith({ url: PROJECT_URLS.readme });
    });
  });

  it('syncs untitled document state to main before renderer-initiated opens', async () => {
    const fake = createFakeApi();
    window.tinyViewer = fake.api;
    render(<App />);
    await waitFor(() => {
      expect(fake.listenerCounts().menu).toBe(1);
    });

    fake.emitMenu('file:new');
    expect(await screen.findByRole('tab', { name: /未命名文档/ })).toBeInTheDocument();
    await waitFor(() => {
      expect(fake.syncDocuments).toHaveBeenCalledWith({
        filePaths: [],
        activeFilePath: null,
        hasLocalDocuments: true,
      });
    });

    fake.openFile.mockResolvedValueOnce({ canceled: false, path: 'C:\\Other\\b.md' });
    fake.order.length = 0;
    fake.emitMenu('file:open');

    await waitFor(() => {
      expect(fake.openTarget).toHaveBeenCalledWith({
        target: { kind: 'file', path: 'C:\\Other\\b.md' },
      });
    });
    expect(fake.order.indexOf('sync')).toBeGreaterThanOrEqual(0);
    expect(fake.order.indexOf('sync')).toBeLessThan(fake.order.indexOf('openTarget'));
  });

  it('opens direct requests through the renderer flow and handles close requests using the guard', async () => {
    const fake = createFakeApi();
    window.tinyViewer = fake.api;
    render(<App />);
    await waitFor(() => {
      expect(fake.listenerCounts().open).toBe(1);
      expect(fake.listenerCounts().close).toBe(1);
    });

    fake.emitOpen({
      target: { kind: 'file', path: `${WORKSPACE_PATH}\\a.md` },
      mode: 'direct',
    });
    expect(await screen.findByRole('tab', { name: /a\.md/ })).toBeInTheDocument();
    expect(fake.read).toHaveBeenCalledWith({ filePath: `${WORKSPACE_PATH}\\a.md` });

    fake.emitClose('window-1');
    await waitFor(() => {
      expect(fake.confirmCloseWindow).toHaveBeenCalledWith({
        windowId: 'window-1',
        confirmed: true,
      });
    });
  });

  it('does not send an empty mount-time sync before buffered direct opens and surfaces sync conflicts', async () => {
    const fake = createFakeApi();
    window.tinyViewer = fake.api;
    render(<App />);
    await waitFor(() => {
      expect(fake.listenerCounts().open).toBe(1);
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fake.syncDocuments).not.toHaveBeenCalledWith({
      filePaths: [],
      activeFilePath: null,
      hasLocalDocuments: false,
    });

    const targetPath = `${WORKSPACE_PATH}\\a.md`;
    fake.syncDocuments.mockRejectedValue(
      createBridgeError({ code: 'FILE_ALREADY_OPEN', params: { path: targetPath } }),
    );
    fake.emitOpen({
      target: { kind: 'file', path: targetPath },
      mode: 'direct',
    });

    expect(await screen.findByRole('tab', { name: /a\.md/ })).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      rendererI18n.t('errors:FILE_ALREADY_OPEN', { path: targetPath }),
    );
  });

  it('reports explicit empty initial state when initial direct open fails and can reopen afterwards', async () => {
    const fake = createFakeApi();
    window.tinyViewer = fake.api;
    render(<App />);
    await waitFor(() => {
      expect(fake.listenerCounts().open).toBe(1);
    });

    const targetPath = `${WORKSPACE_PATH}\\a.md`;
    fake.read.mockRejectedValueOnce(
      createBridgeError({ code: 'UNSUPPORTED_ENCODING', params: { path: targetPath } }),
    );
    fake.emitOpen({ target: { kind: 'file', path: targetPath }, mode: 'direct' });

    await waitFor(() => {
      expect(fake.syncDocuments).toHaveBeenCalledWith({
        filePaths: [],
        activeFilePath: null,
        hasLocalDocuments: false,
        initialState: true,
      });
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      rendererI18n.t('errors:UNSUPPORTED_ENCODING', { path: targetPath }),
    );
    expect(
      screen.queryByRole('tablist', { name: rendererI18n.t('tabs.list') }),
    ).not.toBeInTheDocument();

    // 文件修复后再次打开同一路径应正常创建标签并同步非空状态。
    fake.emitOpen({ target: { kind: 'file', path: targetPath }, mode: 'direct' });
    expect(await screen.findByRole('tab', { name: /a\.md/ })).toBeInTheDocument();
    await waitFor(() => {
      expect(fake.syncDocuments).toHaveBeenCalledWith({
        filePaths: [targetPath],
        activeFilePath: targetPath,
        hasLocalDocuments: true,
      });
    });
  });

  it('does not emit a transient empty sync while replacing documents via current-window open', async () => {
    const fake = createFakeApi();
    window.tinyViewer = fake.api;
    const user = userEvent.setup();
    render(<App />);
    await waitFor(() => {
      expect(fake.listenerCounts().open).toBe(1);
    });

    const firstPath = `${WORKSPACE_PATH}\\a.md`;
    const secondPath = `${WORKSPACE_PATH}\\b.md`;
    fake.openTarget.mockResolvedValueOnce({ status: 'opened-current' });
    fake.emitOpen({ target: { kind: 'file', path: firstPath }, mode: 'direct' });
    expect(await screen.findByRole('tab', { name: /a\.md/ })).toBeInTheDocument();

    fake.syncDocuments.mockClear();
    fake.emitOpen({ target: { kind: 'file', path: secondPath }, mode: 'ask' });
    const dialog = await screen.findByRole('dialog', { name: '打开目标' });
    await user.click(
      within(dialog).getByRole('button', { name: rendererI18n.t('open.currentWindow') }),
    );
    expect(await screen.findByRole('tab', { name: /b\.md/ })).toBeInTheDocument();

    await waitFor(() => {
      expect(fake.syncDocuments).toHaveBeenCalledWith(
        expect.objectContaining({ filePaths: [secondPath], activeFilePath: secondPath }),
      );
    });
    // resetWindowDocuments 触发的中间空状态不得被同步给主进程（会瞬时释放刚预占的目标）。
    expect(fake.syncDocuments).not.toHaveBeenCalledWith(
      expect.objectContaining({ filePaths: [], activeFilePath: null }),
    );
  });

  it('handles cross-window project removal requests delegated to this window', async () => {
    const fake = createFakeApi();
    window.tinyViewer = fake.api;
    render(<App />);
    await waitFor(() => {
      expect(fake.listenerCounts().remove).toBe(1);
    });

    fake.emitOpen({
      target: { kind: 'file', path: `${WORKSPACE_PATH}\\a.md` },
      mode: 'direct',
    });
    expect(await screen.findByRole('tab', { name: /a\.md/ })).toBeInTheDocument();

    fake.emitRemove({ projectId: PROJECT.id, windowId: 'window-1' });
    await waitFor(() => {
      expect(fake.api.dialog.message).toHaveBeenCalled();
    });
    expect(fake.api.dialog.message).toHaveBeenCalledWith(
      expect.objectContaining({
        messageKey: 'projects.removeConfirmMessage',
        params: { name: PROJECT.name },
        confirm: true,
      }),
    );
  });
});
