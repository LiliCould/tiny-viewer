// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/renderer/app/App';
import { rendererI18n } from '../../src/renderer/i18n';
import { createBridgeError } from '../../src/shared/ipc-error';
import type {
  ProjectWithExists,
  Settings,
  TinyViewerApi,
  WindowContext,
} from '../../src/shared/types';

const SETTINGS: Settings = { language: 'zh-CN', pageMode: 'multi-tab', theme: 'system' };
const WELCOME_CONTEXT: WindowContext = {
  windowId: 'window-1',
  kind: 'workspace',
  workspacePath: null,
  filePath: null,
  allowedRoots: [],
};
const SINGLE_FILE_CONTEXT: WindowContext = {
  ...WELCOME_CONTEXT,
  kind: 'single-file',
};

function createFakeApi() {
  const getInfo = vi.fn(async () => ({
    name: 'tiny-viewer',
    version: '0.1.0',
    isDev: true,
  }));
  const getConfig = vi.fn(async (): Promise<Settings> => SETTINGS);
  const updateConfig = vi.fn(async (): Promise<Settings> => SETTINGS);
  const listProjects = vi.fn(async (): Promise<ProjectWithExists[]> => []);
  const getContext = vi.fn(async (): Promise<WindowContext> => WELCOME_CONTEXT);
  const openTarget = vi.fn(async () => ({ status: 'opened-current' as const }));
  const openFolder = vi.fn(async () => ({ canceled: false as const, path: 'C:\\Missing' }));
  const openFile = vi.fn(async () => ({ canceled: false as const, path: 'C:\\Docs\\a.md' }));
  const removeProject = vi.fn(async () => ({ status: 'removed' as const }));
  const onConfigChanged = vi.fn(() => () => {});

  const api: TinyViewerApi = {
    app: {
      getInfo,
      openTarget,
      restoreDraft: vi.fn(async () => ({ status: 'restored' as const })),
      newWindow: vi.fn(async () => WELCOME_CONTEXT),
      confirmCloseWindow: vi.fn(),
      confirmRemoveProject: vi.fn(),
      logWrite: vi.fn(),
      openExternal: vi.fn(async () => ({ opened: true as const })),
      onOpenRequest: vi.fn(() => () => {}),
      onNewUntitled: vi.fn(() => () => {}),
      onMenuCommand: vi.fn(() => () => {}),
    },
    window: {
      getContext,
      syncDocuments: vi.fn(async () => ({ synced: true })),
      close: vi.fn(),
      onContextChanged: vi.fn(() => () => {}),
      onCloseRequest: vi.fn(() => () => {}),
      onFocusFile: vi.fn(() => () => {}),
      onRestoreDraft: vi.fn(() => () => {}),
    },
    config: {
      get: getConfig,
      update: updateConfig,
      onChanged: onConfigChanged,
    },
    workspace: {
      listProjects,
      addProject: vi.fn(),
      removeProject,
      switch: vi.fn(),
      findBinding: vi.fn(async () => ({ windowId: null })),
      getTree: vi.fn(),
      search: vi.fn(),
      onChanged: vi.fn(() => () => {}),
      onRemoveRequest: vi.fn(() => () => {}),
    },
    file: {
      read: vi.fn(),
      save: vi.fn(),
      saveAs: vi.fn(),
      checkVersion: vi.fn(),
      onExternalChange: vi.fn(() => () => {}),
    },
    dialog: {
      openFolder,
      openFile,
      saveFile: vi.fn(),
      message: vi.fn(),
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
    getConfig,
    updateConfig,
    listProjects,
    getContext,
    openTarget,
    openFolder,
    openFile,
    removeProject,
    onConfigChanged,
  };
}

beforeEach(async () => {
  await rendererI18n.changeLanguage('zh-CN');
});

describe('App error handling', () => {
  it('shows a localized recoverable error view when initialization fails and retries', async () => {
    const fake = createFakeApi();
    fake.getConfig.mockRejectedValueOnce(
      createBridgeError({ code: 'WORKSPACE_OPEN_FAILED', params: { path: 'C:\\Missing' } }),
    );
    window.tinyViewer = fake.api;
    const user = userEvent.setup();
    render(<App />);

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: rendererI18n.t('common.initializationErrorTitle'),
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(rendererI18n.t('errors:WORKSPACE_OPEN_FAILED', { path: 'C:\\Missing' })),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { level: 1, name: rendererI18n.t('welcome.title') }),
    ).not.toBeInTheDocument();
    expect(fake.getConfig).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: rendererI18n.t('common.retry') }));

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: rendererI18n.t('welcome.title'),
      }),
    ).toBeInTheDocument();
    expect(fake.getConfig).toHaveBeenCalledTimes(2);
    expect(fake.onConfigChanged).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('surfaces open-folder errors, dismisses them, and clears them on the next success', async () => {
    const fake = createFakeApi();
    fake.openTarget.mockRejectedValueOnce(
      createBridgeError({ code: 'WORKSPACE_OPEN_FAILED', params: { path: 'C:\\Missing' } }),
    );
    window.tinyViewer = fake.api;
    const user = userEvent.setup();
    render(<App />);

    await user.click(
      await screen.findByRole('button', { name: rendererI18n.t('welcome.openFolder') }),
    );

    const firstAlert = await screen.findByRole('alert');
    expect(firstAlert).toHaveTextContent(
      rendererI18n.t('errors:WORKSPACE_OPEN_FAILED', { path: 'C:\\Missing' }),
    );

    await user.click(
      within(firstAlert).getByRole('button', { name: rendererI18n.t('common.dismiss') }),
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    fake.openTarget.mockRejectedValueOnce(
      createBridgeError({ code: 'PERMISSION_DENIED', params: { path: 'C:\\Missing' } }),
    );
    await user.click(screen.getByRole('button', { name: rendererI18n.t('welcome.openFolder') }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      rendererI18n.t('errors:PERMISSION_DENIED', { path: 'C:\\Missing' }),
    );

    fake.openFolder.mockResolvedValueOnce({ canceled: false, path: 'C:\\Docs' });
    fake.openTarget.mockResolvedValueOnce({ status: 'opened-current' });
    await user.click(screen.getByRole('button', { name: rendererI18n.t('welcome.openFolder') }));
    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
    expect(fake.openTarget).toHaveBeenCalledTimes(3);
  });

  it('surfaces remove-project errors in workspace mode', async () => {
    const fake = createFakeApi();
    fake.listProjects.mockResolvedValueOnce([
      { id: 'project-1', name: '工作笔记', path: 'C:\\Notes', addedAt: 1, exists: true },
    ]);
    fake.removeProject.mockRejectedValueOnce(
      createBridgeError({ code: 'PROJECT_NOT_FOUND', params: { path: 'C:\\Notes' } }),
    );
    window.tinyViewer = fake.api;
    const user = userEvent.setup();
    render(<App />);

    await user.click(
      await screen.findByRole('button', { name: rendererI18n.t('projects.remove') }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      rendererI18n.t('errors:PROJECT_NOT_FOUND', { path: 'C:\\Notes' }),
    );
  });

  it('surfaces open-file errors in single-file mode', async () => {
    const fake = createFakeApi();
    fake.getConfig.mockResolvedValueOnce({
      language: 'zh-CN',
      pageMode: 'single-page',
      theme: 'system',
    });
    fake.getContext.mockResolvedValueOnce(SINGLE_FILE_CONTEXT);
    fake.openFile.mockResolvedValueOnce({ canceled: false, path: 'C:\\Docs\\bad.txt' });
    fake.openTarget.mockRejectedValueOnce(
      createBridgeError({ code: 'INVALID_PATH', params: { path: 'C:\\Docs\\bad.txt' } }),
    );
    window.tinyViewer = fake.api;
    const user = userEvent.setup();
    render(<App />);

    await user.click(
      await screen.findByRole('button', { name: rendererI18n.t('welcome.openFile') }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      rendererI18n.t('errors:INVALID_PATH', { path: 'C:\\Docs\\bad.txt' }),
    );
  });
});
