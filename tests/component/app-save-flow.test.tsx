// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/renderer/app/App';
import { rendererI18n } from '../../src/renderer/i18n';
import { useUiStore } from '../../src/renderer/stores/uiStore';
import { RECOVERY_DEBOUNCE_MS } from '../../src/shared/constants/limits';
import type {
  AppOnOpenRequestEvent,
  FileOnExternalChangeEvent,
} from '../../src/shared/schemas/ipc';
import type {
  ProjectWithExists,
  Settings,
  TinyViewerApi,
  WindowContext,
} from '../../src/shared/types';

const WORKSPACE_PATH = 'C:\\Notes';
const FILE_PATH = `${WORKSPACE_PATH}\\a.md`;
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
  const menuListeners = new Set<(event: { commandId: string }) => void>();
  const externalListeners = new Set<(event: FileOnExternalChangeEvent) => void>();
  const closeListeners = new Set<(event: { windowId: string }) => void>();

  const read = vi.fn<TinyViewerApi['file']['read']>(async ({ filePath }) => ({
    filePath,
    text: 'hello world',
    encoding: 'utf8' as const,
    eol: 'lf' as const,
    version: 'v1',
    mtimeMs: 1,
  }));
  const save = vi.fn<TinyViewerApi['file']['save']>(async () => ({
    status: 'saved' as const,
    version: 'v2',
    mtimeMs: 2,
  }));
  const saveAs = vi.fn<TinyViewerApi['file']['saveAs']>(async () => ({
    status: 'saved' as const,
    version: 'v-saved',
    mtimeMs: 3,
  }));
  const checkVersion = vi.fn<TinyViewerApi['file']['checkVersion']>(async () => ({
    exists: true as const,
    version: 'v1',
    mtimeMs: 1,
  }));
  const saveFile = vi.fn<TinyViewerApi['dialog']['saveFile']>(async () => ({ canceled: true }));
  const message = vi.fn<TinyViewerApi['dialog']['message']>(async () => ({ confirmed: false }));
  const writeDraft = vi.fn<TinyViewerApi['recovery']['writeDraft']>(async () => ({
    written: true,
  }));
  const clearDraft = vi.fn<TinyViewerApi['recovery']['clearDraft']>(async () => ({
    cleared: true,
  }));
  const logWrite = vi.fn<TinyViewerApi['app']['logWrite']>(async () => ({ logged: true }));
  const confirmCloseWindow = vi.fn<TinyViewerApi['app']['confirmCloseWindow']>(async () => ({
    closed: true,
  }));

  const api: TinyViewerApi = {
    app: {
      getInfo: vi.fn(async () => ({ name: 'tiny-viewer', version: '0.1.0', isDev: true })),
      openTarget: vi.fn(async () => ({ status: 'opened-current' as const })),
      restoreDraft: vi.fn(async () => ({ status: 'restored' as const })),
      newWindow: vi.fn(async () => CONTEXT),
      confirmCloseWindow,
      confirmRemoveProject: vi.fn(async () => ({ removed: true })),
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
      syncDocuments: vi.fn(async () => ({ synced: true })),
      close: vi.fn(async () => ({ status: 'closing' as const })),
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
      listProjects: vi.fn(async () => [PROJECT]),
      addProject: vi.fn(async () => PROJECT),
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
      save,
      saveAs,
      checkVersion,
      onExternalChange: (listener) => {
        externalListeners.add(listener);
        return () => externalListeners.delete(listener);
      },
    },
    dialog: {
      openFolder: vi.fn<TinyViewerApi['dialog']['openFolder']>(async () => ({ canceled: true })),
      openFile: vi.fn<TinyViewerApi['dialog']['openFile']>(async () => ({ canceled: true })),
      saveFile,
      message,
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
      discard: vi.fn(async () => ({ discarded: true })),
      writeDraft,
      clearDraft,
    },
    getDroppedPath: vi.fn(() => ''),
  };

  return {
    api,
    read,
    save,
    saveAs,
    checkVersion,
    saveFile,
    message,
    writeDraft,
    clearDraft,
    confirmCloseWindow,
    emitOpen(event: AppOnOpenRequestEvent) {
      for (const listener of [...openListeners]) {
        listener(event);
      }
    },
    emitCloseRequest(windowId: string) {
      for (const listener of [...closeListeners]) {
        listener({ windowId });
      }
    },
    emitMenu(commandId: string) {
      for (const listener of [...menuListeners]) {
        listener({ commandId });
      }
    },
    emitExternalChange(event: FileOnExternalChangeEvent) {
      for (const listener of [...externalListeners]) {
        listener(event);
      }
    },
    listenerCounts() {
      return {
        open: openListeners.size,
        menu: menuListeners.size,
        external: externalListeners.size,
      };
    },
  };
}

async function renderWithOpenFile() {
  const fake = createFakeApi();
  window.tinyViewer = fake.api;
  const view = render(<App />);
  await waitFor(() => {
    expect(fake.listenerCounts().open).toBe(1);
    expect(fake.listenerCounts().menu).toBe(1);
    expect(fake.listenerCounts().external).toBe(1);
  });
  fake.emitOpen({ target: { kind: 'file', path: FILE_PATH }, mode: 'direct' });
  expect(await screen.findByRole('tab', { name: /a\.md/ })).toBeInTheDocument();
  return { ...fake, unmount: view.unmount };
}

function dispatchWindowEvent(type: string): void {
  const host = globalThis as unknown as { dispatchEvent?: (event: Event) => boolean };
  host.dispatchEvent?.(new Event(type));
}

beforeEach(async () => {
  useUiStore.getState().reset();
  document.title = '';
  await rendererI18n.changeLanguage('zh-CN');
});

describe('App save conflict and missing wiring', () => {
  it('maps file:save and file:save-as menu commands to the full save flow', async () => {
    const fake = await renderWithOpenFile();

    fake.emitMenu('file:save');
    await waitFor(() => {
      expect(fake.save).toHaveBeenCalledWith({
        filePath: FILE_PATH,
        text: 'hello world',
        encoding: 'utf8',
        eol: 'lf',
        baseline: { exists: true, version: 'v1' },
      });
    });
    expect(fake.clearDraft).toHaveBeenCalledWith(expect.any(String));

    fake.saveFile.mockResolvedValueOnce({ canceled: false, path: `${WORKSPACE_PATH}\\renamed.md` });
    fake.saveAs.mockResolvedValueOnce({ status: 'saved', version: 'v-renamed', mtimeMs: 4 });
    fake.emitMenu('file:save-as');
    await waitFor(() => {
      expect(fake.saveAs).toHaveBeenCalledWith({
        filePath: `${WORKSPACE_PATH}\\renamed.md`,
        text: 'hello world',
        encoding: 'utf8',
        eol: 'lf',
        sourceFilePath: FILE_PATH,
      });
    });
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /renamed\.md/ })).toBeInTheDocument();
    });
    expect(document.title).toBe('renamed.md');
  });

  it('shows the conflict banner on conflict and requires overwrite confirmation for keep-mine saves', async () => {
    const fake = await renderWithOpenFile();
    const user = userEvent.setup();
    fake.save.mockResolvedValueOnce({
      status: 'conflict',
      currentVersion: 'v-disk',
      currentMtimeMs: 5,
    });

    fake.emitMenu('file:save');
    expect(await screen.findByRole('alert')).toHaveTextContent('a.md');
    expect(screen.getByRole('button', { name: '加载磁盘版本' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '保留我的修改' }));

    fake.message.mockResolvedValueOnce({ confirmed: false });
    fake.save.mockClear();
    fake.emitMenu('file:save');
    await waitFor(() => {
      expect(fake.message).toHaveBeenCalledWith(
        expect.objectContaining({
          messageKey: 'conflict.overwriteConfirm',
          confirm: true,
        }),
      );
    });
    expect(fake.save).not.toHaveBeenCalled();

    fake.message.mockResolvedValueOnce({ confirmed: true });
    fake.save.mockResolvedValueOnce({ status: 'saved', version: 'v-overwritten', mtimeMs: 6 });
    fake.emitMenu('file:save');
    await waitFor(() => {
      expect(fake.save).toHaveBeenCalledWith(
        expect.objectContaining({
          filePath: FILE_PATH,
          baseline: { exists: true, version: 'v1' },
          overwrite: true,
        }),
      );
    });
    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  it('loads the disk version from the conflict banner after confirmation', async () => {
    const fake = await renderWithOpenFile();
    const user = userEvent.setup();
    fake.save.mockResolvedValueOnce({
      status: 'conflict',
      currentVersion: 'v-disk',
      currentMtimeMs: 5,
    });
    fake.emitMenu('file:save');
    await screen.findByRole('alert');

    fake.read.mockResolvedValueOnce({
      filePath: FILE_PATH,
      text: 'disk reloaded',
      encoding: 'utf8',
      eol: 'lf',
      version: 'v-disk',
      mtimeMs: 5,
    });
    await user.click(screen.getByRole('button', { name: '加载磁盘版本' }));
    const confirmDialog = await screen.findByRole('alertdialog');
    await user.click(within(confirmDialog).getByRole('button', { name: '确认加载并放弃修改' }));
    await waitFor(() => {
      expect(fake.read).toHaveBeenLastCalledWith({ filePath: FILE_PATH });
    });
    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(fake.clearDraft).toHaveBeenCalled();
    });
  });

  it('shows the missing dialog on missing save and recreates with recreate and overwrite flags', async () => {
    const fake = await renderWithOpenFile();
    const user = userEvent.setup();
    fake.save.mockResolvedValueOnce({ status: 'missing' });

    fake.emitMenu('file:save');
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('a.md');
    expect(screen.getByRole('button', { name: '重新创建文件' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '另存为…' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '取消' })).toBeInTheDocument();

    fake.save.mockResolvedValueOnce({ status: 'saved', version: 'v-recreated', mtimeMs: 7 });
    await user.click(screen.getByRole('button', { name: '重新创建文件' }));

    await waitFor(() => {
      expect(fake.save).toHaveBeenLastCalledWith(
        expect.objectContaining({
          filePath: FILE_PATH,
          baseline: { exists: true, version: 'v1' },
          recreate: true,
          overwrite: true,
        }),
      );
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('saves a missing document as a new file from the missing dialog', async () => {
    const fake = await renderWithOpenFile();
    const user = userEvent.setup();
    fake.save.mockResolvedValueOnce({ status: 'missing' });
    fake.emitMenu('file:save');
    await screen.findByRole('dialog');

    const newPath = `${WORKSPACE_PATH}\\copy.md`;
    fake.saveFile.mockResolvedValueOnce({ canceled: false, path: newPath });
    fake.saveAs.mockResolvedValueOnce({ status: 'saved', version: 'v-copy', mtimeMs: 8 });
    await user.click(screen.getByRole('button', { name: '另存为…' }));

    await waitFor(() => {
      expect(fake.saveFile).toHaveBeenCalledWith({ defaultPath: FILE_PATH });
      expect(fake.saveAs).toHaveBeenCalledWith({
        filePath: newPath,
        text: 'hello world',
        encoding: 'utf8',
        eol: 'lf',
        sourceFilePath: FILE_PATH,
      });
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /copy\.md/ })).toBeInTheDocument();
    });
  });

  it('closes the missing dialog when cancelled and keeps the document unchanged', async () => {
    const fake = await renderWithOpenFile();
    const user = userEvent.setup();
    fake.save.mockResolvedValueOnce({ status: 'missing' });
    fake.emitMenu('file:save');
    await screen.findByRole('dialog');

    await user.click(screen.getByRole('button', { name: '取消' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(fake.saveFile).not.toHaveBeenCalled();
    expect(screen.getByRole('tab', { name: /a\.md/ })).toBeInTheDocument();
  });

  it('routes main-process external change events into the current window documents', async () => {
    const fake = await renderWithOpenFile();
    fake.checkVersion.mockResolvedValueOnce({ exists: true, version: 'v1', mtimeMs: 1 });

    fake.emitExternalChange({ filePath: FILE_PATH, kind: 'changed' });

    await waitFor(() => {
      expect(fake.checkVersion).toHaveBeenCalledWith({ filePath: FILE_PATH });
    });
    expect(fake.read).toHaveBeenCalledTimes(1);

    fake.emitExternalChange({ filePath: FILE_PATH, kind: 'deleted' });
    fake.save.mockResolvedValueOnce({ status: 'missing' });
    fake.emitMenu('file:save');
    expect(await screen.findByRole('dialog')).toHaveTextContent('a.md');
  });

  it('serializes overlapping file:save commands so a double trigger stays clean without conflict', async () => {
    const fake = await renderWithOpenFile();
    let resolveSave:
      ((value: Awaited<ReturnType<TinyViewerApi['file']['save']>>) => void) | undefined;
    fake.save.mockImplementationOnce(
      () =>
        new Promise<Awaited<ReturnType<TinyViewerApi['file']['save']>>>((resolve) => {
          resolveSave = resolve;
        }),
    );

    fake.emitMenu('file:save');
    fake.emitMenu('file:save');
    await waitFor(() => {
      expect(fake.save).toHaveBeenCalledTimes(1);
    });
    resolveSave?.({ status: 'saved', version: 'v2', mtimeMs: 2 });
    await waitFor(() => {
      expect(fake.clearDraft).toHaveBeenCalledWith(expect.any(String));
    });
    expect(fake.save).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    fake.emitMenu('file:save');
    await waitFor(() => {
      expect(fake.save).toHaveBeenCalledTimes(2);
    });
    expect(fake.save).toHaveBeenLastCalledWith(
      expect.objectContaining({ baseline: { exists: true, version: 'v2' } }),
    );
  });

  it('clears discarded drafts on close proceed and suppresses draft writes on blur/unmount', async () => {
    const fake = await renderWithOpenFile();
    const user = userEvent.setup();
    fake.save.mockResolvedValueOnce({
      status: 'conflict',
      currentVersion: 'v-disk',
      currentMtimeMs: 5,
    });
    fake.emitMenu('file:save');
    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: '保留我的修改' }));

    fake.clearDraft.mockClear();
    fake.writeDraft.mockClear();
    fake.emitCloseRequest('window-1');
    await screen.findByRole('dialog');
    await user.click(screen.getByRole('button', { name: '不保存' }));

    await waitFor(() => {
      expect(fake.confirmCloseWindow).toHaveBeenCalledWith({
        windowId: 'window-1',
        confirmed: true,
      });
    });
    expect(fake.clearDraft).toHaveBeenCalledWith(expect.any(String));

    act(() => {
      dispatchWindowEvent('blur');
    });
    fake.unmount();
    expect(fake.writeDraft).not.toHaveBeenCalled();

    await new Promise((resolve) => setTimeout(resolve, RECOVERY_DEBOUNCE_MS + 100));
    expect(fake.writeDraft).not.toHaveBeenCalled();
  });
});
