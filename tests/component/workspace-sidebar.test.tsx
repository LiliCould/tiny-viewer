// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { I18nextProvider } from 'react-i18next';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/renderer/app/App';
import { AppShell } from '../../src/renderer/app/AppShell';
import { WorkspaceSidebar } from '../../src/renderer/features/workspace/WorkspaceSidebar';
import { initRendererI18n } from '../../src/renderer/i18n';
import { createBridgeError } from '../../src/shared/ipc-error';
import type { WorkspaceOnChangedEvent } from '../../src/shared/schemas/ipc';
import type {
  FileTreeNode,
  LanguageSetting,
  ProjectWithExists,
  Settings,
  TinyViewerApi,
  WindowContext,
} from '../../src/shared/types';

const WORKSPACE_PATH = 'C:\\Users\\测试\\工作笔记';

const PROJECTS: ProjectWithExists[] = [
  { id: 'project-1', name: '工作笔记', path: WORKSPACE_PATH, addedAt: 1, exists: true },
  { id: 'project-2', name: '归档', path: 'D:\\Archive', addedAt: 2, exists: false },
];

const TREE: FileTreeNode[] = [
  {
    type: 'directory',
    name: 'docs',
    path: `${WORKSPACE_PATH}\\docs`,
    children: [
      {
        type: 'directory',
        name: 'nested',
        path: `${WORKSPACE_PATH}\\docs\\nested`,
        children: [
          {
            type: 'file',
            name: 'deep.md',
            path: `${WORKSPACE_PATH}\\docs\\nested\\deep.md`,
          },
        ],
      },
      { type: 'file', name: 'guide.md', path: `${WORKSPACE_PATH}\\docs\\guide.md` },
    ],
  },
  { type: 'file', name: 'readme.md', path: `${WORKSPACE_PATH}\\readme.md` },
];

const NEXT_TREE: FileTreeNode[] = [
  {
    type: 'directory',
    name: 'docs',
    path: `${WORKSPACE_PATH}\\docs`,
    children: [
      {
        type: 'directory',
        name: 'nested',
        path: `${WORKSPACE_PATH}\\docs\\nested`,
        children: [
          {
            type: 'file',
            name: 'deep.md',
            path: `${WORKSPACE_PATH}\\docs\\nested\\deep.md`,
          },
        ],
      },
      { type: 'file', name: 'guide.md', path: `${WORKSPACE_PATH}\\docs\\guide.md` },
    ],
  },
  { type: 'file', name: 'added-later.md', path: `${WORKSPACE_PATH}\\added-later.md` },
];

const SETTINGS: Settings = { language: 'zh-CN', pageMode: 'multi-tab', theme: 'system' };

interface WorkspaceSubscription {
  listeners: Set<(payload: WorkspaceOnChangedEvent) => void>;
  unsubscribe: ReturnType<typeof vi.fn<() => void>>;
  emit(payload: WorkspaceOnChangedEvent): void;
}

function createWorkspaceSubscription(): WorkspaceSubscription {
  const listeners = new Set<(payload: WorkspaceOnChangedEvent) => void>();
  const unsubscribe = vi.fn<() => void>();
  return {
    listeners,
    unsubscribe,
    emit(payload) {
      for (const listener of [...listeners]) {
        listener(payload);
      }
    },
  };
}

function createFakeApi(options: { context?: WindowContext; tree?: FileTreeNode[] } = {}) {
  const workspaceSubscription = createWorkspaceSubscription();
  const context: WindowContext = options.context ?? {
    windowId: 'window-1',
    kind: 'workspace',
    workspacePath: WORKSPACE_PATH,
    filePath: null,
    allowedRoots: [WORKSPACE_PATH],
  };
  const getTree = vi.fn(async () => options.tree ?? TREE);
  const addProject = vi.fn(async () => ({
    id: 'project-new',
    name: '新项目',
    path: 'C:\\New',
    addedAt: 3,
  }));
  const openTarget = vi.fn(async () => ({ status: 'opened-current' as const }));
  const message = vi.fn(async () => ({ confirmed: true }));
  const switchWorkspace = vi.fn(async () => ({
    windowId: 'window-1',
    kind: 'workspace' as const,
    workspacePath: 'D:\\Archive',
    filePath: null,
    allowedRoots: ['D:\\Archive'],
  }));
  const findBinding = vi.fn(async (): Promise<{ windowId: string | null }> => ({ windowId: null }));
  const onWorkspaceChanged = vi.fn(
    (listener: (payload: WorkspaceOnChangedEvent) => void): (() => void) => {
      workspaceSubscription.listeners.add(listener);
      return () => {
        workspaceSubscription.unsubscribe();
        workspaceSubscription.listeners.delete(listener);
      };
    },
  );
  const getDroppedPath = vi.fn(() => 'C:\\Dropped');

  const api: TinyViewerApi = {
    app: {
      getInfo: vi.fn(async () => ({ name: 'tiny-viewer', version: '0.1.0', isDev: true })),
      openTarget,
      restoreDraft: vi.fn(async () => ({ status: 'restored' as const })),
      newWindow: vi.fn(async () => context),
      confirmCloseWindow: vi.fn(),
      confirmRemoveProject: vi.fn(),
      logWrite: vi.fn(),
      openExternal: vi.fn(async () => ({ opened: true as const })),
      onOpenRequest: vi.fn(() => () => {}),
      onNewUntitled: vi.fn(() => () => {}),
      onMenuCommand: vi.fn(() => () => {}),
    },
    window: {
      getContext: vi.fn(async () => context),
      syncDocuments: vi.fn(async () => ({ synced: true })),
      close: vi.fn(),
      onContextChanged: vi.fn(() => () => {}),
      onCloseRequest: vi.fn(() => () => {}),
      onFocusFile: vi.fn(() => () => {}),
      onRestoreDraft: vi.fn(() => () => {}),
    },
    config: {
      get: vi.fn(async () => SETTINGS),
      update: vi.fn(async () => SETTINGS),
      onChanged: vi.fn(() => () => {}),
    },
    workspace: {
      listProjects: vi.fn(async () => PROJECTS),
      addProject,
      removeProject: vi.fn(async () => ({ status: 'removed' as const })),
      switch: switchWorkspace,
      findBinding,
      getTree,
      search: vi.fn(async () => ({ files: [], totalMatches: 0, truncated: false })),
      onChanged: onWorkspaceChanged,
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
      openFolder: vi.fn(async () => ({ canceled: true as const })),
      openFile: vi.fn(async () => ({ canceled: true as const })),
      saveFile: vi.fn(),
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
      discard: vi.fn(),
      writeDraft: vi.fn(),
      clearDraft: vi.fn(),
    },
    getDroppedPath,
  };

  return {
    api,
    workspaceSubscription,
    getTree,
    addProject,
    openTarget,
    message,
    switchWorkspace,
    findBinding,
    onWorkspaceChanged,
    getDroppedPath,
  };
}

function renderWithLocale(ui: ReactElement, locale: LanguageSetting = 'zh-CN') {
  const i18n = initRendererI18n(locale, 'zh-CN');
  return { ...render(<I18nextProvider i18n={i18n}>{ui}</I18nextProvider>), i18n };
}

function renderSidebar(overrides: Partial<Parameters<typeof WorkspaceSidebar>[0]> = {}) {
  const props = {
    workspacePath: WORKSPACE_PATH,
    projects: PROJECTS,
    onOpenFile: vi.fn(),
    onOpenFolder: vi.fn(),
    onRemoveProject: vi.fn(),
    ...overrides,
  };
  const result = renderWithLocale(<WorkspaceSidebar {...props} />);
  return { ...result, props };
}

beforeEach(() => {
  window.tinyViewer = createFakeApi().api;
});

describe('WorkspaceSidebar', () => {
  it('renders the virtualized tree, expands and collapses directories, and opens files on click', async () => {
    const fake = createFakeApi();
    window.tinyViewer = fake.api;
    const user = userEvent.setup();
    const { props } = renderSidebar();

    const docs = await screen.findByRole('button', { name: 'docs' });
    expect(fake.getTree).toHaveBeenCalledWith({ workspacePath: WORKSPACE_PATH });
    expect(docs).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: 'readme.md' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'guide.md' })).not.toBeInTheDocument();

    await user.click(docs);
    expect(docs).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'guide.md' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'nested' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );

    await user.click(screen.getByRole('button', { name: 'nested' }));
    expect(screen.getByRole('button', { name: 'deep.md' })).toBeInTheDocument();

    await user.click(docs);
    expect(docs).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: 'guide.md' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'nested' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'readme.md' }));
    expect(props.onOpenFile).toHaveBeenCalledTimes(1);
    expect(props.onOpenFile).toHaveBeenCalledWith(`${WORKSPACE_PATH}\\readme.md`);
  });

  it('marks the active file row and follows active file changes with normalized paths', async () => {
    const fake = createFakeApi();
    window.tinyViewer = fake.api;
    const user = userEvent.setup();
    const { props, rerender, i18n } = renderSidebar({
      activeFilePath: `${WORKSPACE_PATH}\\README.MD`,
    });

    const readme = await screen.findByRole('button', { name: 'readme.md' });
    expect(readme).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'docs' })).not.toHaveAttribute('aria-current');

    await user.click(screen.getByRole('button', { name: 'docs' }));
    const guide = await screen.findByRole('button', { name: 'guide.md' });
    rerender(
      <I18nextProvider i18n={i18n}>
        <WorkspaceSidebar {...props} activeFilePath={`${WORKSPACE_PATH}\\docs\\guide.md`} />
      </I18nextProvider>,
    );

    expect(guide).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'readme.md' })).not.toHaveAttribute('aria-current');
  });

  it('supports Enter/Space toggling and arrow-key roving focus', async () => {
    const fake = createFakeApi();
    window.tinyViewer = fake.api;
    const user = userEvent.setup();
    renderSidebar();

    const docs = await screen.findByRole('button', { name: 'docs' });
    expect(docs).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('button', { name: 'readme.md' })).toHaveAttribute('tabindex', '-1');

    docs.focus();
    await user.keyboard('{Enter}');
    expect(docs).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'guide.md' })).toBeInTheDocument();

    await user.keyboard('{ArrowDown}');
    const nested = screen.getByRole('button', { name: 'nested' });
    expect(nested).toHaveFocus();
    expect(nested).toHaveAttribute('tabindex', '0');

    await user.keyboard('{ArrowDown}');
    const guide = screen.getByRole('button', { name: 'guide.md' });
    expect(guide).toHaveFocus();
    expect(guide).toHaveAttribute('tabindex', '0');

    await user.keyboard('{End}');
    const readme = screen.getByRole('button', { name: 'readme.md' });
    expect(readme).toHaveFocus();

    await user.keyboard('{Home}');
    expect(docs).toHaveFocus();

    await user.keyboard(' ');
    expect(docs).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: 'guide.md' })).not.toBeInTheDocument();
  });

  it('invokes project callbacks with localized accessible remove button names', async () => {
    const fake = createFakeApi();
    window.tinyViewer = fake.api;
    const user = userEvent.setup();
    const { props, i18n } = renderSidebar();

    const switcher = screen.getByRole('button', { name: '工作笔记' });
    expect(switcher).toHaveAttribute('aria-expanded', 'false');
    expect(
      screen.queryByRole('button', {
        name: i18n.t('workspace.removeProject', { name: '工作笔记' }),
      }),
    ).not.toBeInTheDocument();
    await user.click(switcher);
    expect(switcher).toHaveAttribute('aria-expanded', 'true');

    expect(await screen.findByText(WORKSPACE_PATH)).toBeInTheDocument();
    expect(screen.getByText('D:\\Archive')).toBeInTheDocument();

    const removeFirst = await screen.findByRole('button', { name: '移除项目 工作笔记' });
    expect(removeFirst).toHaveAccessibleName(
      i18n.t('workspace.removeProject', { name: '工作笔记' }),
    );
    await user.click(removeFirst);
    expect(props.onRemoveProject).toHaveBeenCalledTimes(1);
    expect(props.onRemoveProject).toHaveBeenCalledWith(PROJECTS[0]);

    const removeSecond = screen.getByRole('button', { name: '移除项目 归档' });
    await user.click(removeSecond);
    expect(props.onRemoveProject).toHaveBeenCalledTimes(2);
    expect(props.onRemoveProject).toHaveBeenLastCalledWith(PROJECTS[1]);

    const openFolder = screen.getByRole('button', { name: i18n.t('workspace.openFolder') });
    await user.click(openFolder);
    expect(props.onOpenFolder).toHaveBeenCalledTimes(1);
  });

  it('delegates project switching through onSwitchProject when provided', async () => {
    const fake = createFakeApi();
    window.tinyViewer = fake.api;
    const onSwitchProject = vi.fn(async () => {});
    const user = userEvent.setup();
    renderSidebar({ onSwitchProject });

    await user.click(screen.getByRole('button', { name: '工作笔记' }));
    const archive = await screen.findByRole('button', { name: /^归档/ });
    await user.click(archive);

    await waitFor(() => {
      expect(onSwitchProject).toHaveBeenCalledWith(PROJECTS[1]);
    });
    expect(fake.switchWorkspace).not.toHaveBeenCalled();
  });

  it('renders localized project controls in en-US resources', async () => {
    const fake = createFakeApi();
    window.tinyViewer = fake.api;
    const props = {
      workspacePath: WORKSPACE_PATH,
      projects: PROJECTS,
      onOpenFile: vi.fn(),
      onOpenFolder: vi.fn(),
      onRemoveProject: vi.fn(),
    };
    const { i18n } = renderWithLocale(<WorkspaceSidebar {...props} />, 'en-US');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: '工作笔记' }));

    expect(
      await screen.findByRole('button', { name: 'Remove project 工作笔记' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open Folder' })).toBeInTheDocument();
    expect(
      screen.getByRole('complementary', { name: i18n.t('workspace.sidebarLabel') }),
    ).toBeInTheDocument();
  });

  it('refreshes the tree when workspaceOnChanged fires and unsubscribes on workspace change', async () => {
    const fake = createFakeApi();
    fake.getTree.mockResolvedValueOnce(TREE).mockResolvedValueOnce(NEXT_TREE);
    window.tinyViewer = fake.api;
    const { props, rerender, i18n } = renderSidebar();

    expect(await screen.findByRole('button', { name: 'readme.md' })).toBeInTheDocument();
    expect(fake.onWorkspaceChanged).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(fake.workspaceSubscription.listeners.size).toBe(1);
    });
    fake.workspaceSubscription.emit({ projects: PROJECTS });

    expect(await screen.findByRole('button', { name: 'added-later.md' })).toBeInTheDocument();
    expect(fake.getTree).toHaveBeenCalledTimes(2);
    expect(fake.getTree).toHaveBeenLastCalledWith({ workspacePath: WORKSPACE_PATH });

    const otherWorkspace = 'D:\\Archive';
    rerender(
      <I18nextProvider i18n={i18n}>
        <WorkspaceSidebar {...props} workspacePath={otherWorkspace} />
      </I18nextProvider>,
    );

    await waitFor(() => {
      expect(fake.workspaceSubscription.unsubscribe).toHaveBeenCalledTimes(1);
    });
    expect(fake.getTree).toHaveBeenLastCalledWith({ workspacePath: otherWorkspace });
    expect(fake.onWorkspaceChanged).toHaveBeenCalledTimes(2);
  });

  it('shows the localized error mapped from the error code and retries', async () => {
    const fake = createFakeApi();
    fake.getTree.mockRejectedValueOnce(
      createBridgeError({ code: 'WORKSPACE_OPEN_FAILED', params: { path: WORKSPACE_PATH } }),
    );
    window.tinyViewer = fake.api;
    const user = userEvent.setup();
    const { i18n } = renderSidebar();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      i18n.t('errors:WORKSPACE_OPEN_FAILED', { path: WORKSPACE_PATH }),
    );
    expect(screen.queryByRole('button', { name: 'readme.md' })).not.toBeInTheDocument();

    await user.click(within(alert).getByRole('button', { name: i18n.t('common.retry') }));
    expect(await screen.findByRole('button', { name: 'readme.md' })).toBeInTheDocument();
    expect(fake.getTree).toHaveBeenCalledTimes(2);
  });

  it('shows localized loading and empty states', async () => {
    const fake = createFakeApi({ tree: [] });
    let resolveTree: (tree: FileTreeNode[]) => void = () => {};
    fake.getTree.mockImplementationOnce(
      () =>
        new Promise<FileTreeNode[]>((resolve) => {
          resolveTree = resolve;
        }),
    );
    window.tinyViewer = fake.api;
    const { i18n } = renderSidebar();

    expect(await screen.findByText(i18n.t('workspace.loadingTree'))).toBeInTheDocument();
    resolveTree([]);
    expect(await screen.findByText(i18n.t('workspace.emptyTree'))).toBeInTheDocument();
  });
});

describe('App workspace sidebar integration', () => {
  it('renders the sidebar for a workspace window and opens tree files through app.openTarget', async () => {
    const fake = createFakeApi();
    window.tinyViewer = fake.api;
    const user = userEvent.setup();
    render(<App />);

    const readme = await screen.findByRole('button', { name: 'readme.md' });
    expect(
      screen.getByRole('complementary', { name: rendererI18nGet('workspace.sidebarLabel') }),
    ).toBeInTheDocument();
    await user.click(readme);
    expect(fake.openTarget).toHaveBeenCalledWith({
      target: { kind: 'file', path: `${WORKSPACE_PATH}\\readme.md` },
    });
  });

  it('opens a historical project from the welcome page through the switch flow', async () => {
    const fake = createFakeApi({
      context: {
        windowId: 'window-1',
        kind: 'workspace',
        workspacePath: null,
        filePath: null,
        allowedRoots: [],
      },
    });
    fake.switchWorkspace.mockResolvedValueOnce({
      windowId: 'window-1',
      kind: 'workspace',
      workspacePath: WORKSPACE_PATH,
      filePath: null,
      allowedRoots: [WORKSPACE_PATH],
    });
    window.tinyViewer = fake.api;
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /工作笔记/ }));
    await waitFor(() => {
      expect(fake.findBinding).toHaveBeenCalledWith({ workspacePath: WORKSPACE_PATH });
      expect(fake.switchWorkspace).toHaveBeenCalledWith({ workspacePath: WORKSPACE_PATH });
    });
  });

  it('does not reset or sync the current window when switch targets an already bound workspace', async () => {
    const fake = createFakeApi();
    fake.findBinding.mockResolvedValueOnce({ windowId: 'window-2' });
    fake.switchWorkspace.mockResolvedValueOnce({
      windowId: 'window-1',
      kind: 'workspace',
      workspacePath: WORKSPACE_PATH,
      filePath: null,
      allowedRoots: [WORKSPACE_PATH],
    });
    window.tinyViewer = fake.api;
    const user = userEvent.setup();
    render(<App />);

    await screen.findByRole('button', { name: 'readme.md' });
    const sidebar = screen.getByRole('complementary', {
      name: rendererI18nGet('workspace.sidebarLabel'),
    });
    await user.click(within(sidebar).getByRole('button', { name: '工作笔记' }));
    await user.click(await within(sidebar).findByRole('button', { name: /^归档/ }));
    await waitFor(() => {
      expect(fake.findBinding).toHaveBeenCalledWith({ workspacePath: 'D:\\Archive' });
      expect(fake.switchWorkspace).toHaveBeenCalledWith({ workspacePath: 'D:\\Archive' });
    });
    expect(fake.api.window.syncDocuments).not.toHaveBeenCalled();
    expect(fake.getTree).not.toHaveBeenCalledWith({ workspacePath: 'D:\\Archive' });
    expect(
      await screen.findByRole('complementary', { name: rendererI18nGet('workspace.sidebarLabel') }),
    ).toHaveTextContent('工作笔记');
  });

  it('does not render the sidebar for a single-file window', async () => {
    const singleFileContext: WindowContext = {
      windowId: 'window-2',
      kind: 'single-file',
      workspacePath: null,
      filePath: 'C:\\Notes\\single.md',
      allowedRoots: ['C:\\Notes'],
    };
    const fake = createFakeApi({ context: singleFileContext });
    window.tinyViewer = fake.api;
    render(<App />);

    await waitFor(() => {
      expect(fake.onWorkspaceChanged).toHaveBeenCalledTimes(1);
    });
    expect(
      screen.queryByRole('complementary', { name: rendererI18nGet('workspace.sidebarLabel') }),
    ).not.toBeInTheDocument();
    expect(fake.getTree).not.toHaveBeenCalled();
  });
});

function rendererI18nGet(key: string): string {
  // 共享 rendererI18n 在测试中默认按 navigator.language 解析，显式用 zh-CN 资源取文案。
  return initRendererI18n('zh-CN', 'zh-CN').t(key);
}

describe('AppShell drag and drop', () => {
  it('opens dropped paths through openTarget with detectKind for main-process classification', async () => {
    const fake = createFakeApi();
    window.tinyViewer = fake.api;
    const onDropError = vi.fn();
    const { container } = render(
      <AppShell windowKind="workspace" onDropError={onDropError}>
        <div />
      </AppShell>,
    );
    const droppedFile = new File(['folder'], 'Dropped');

    fireEvent.drop(container.firstElementChild!, {
      dataTransfer: { files: [droppedFile], types: ['Files'] },
    });

    await waitFor(() => {
      expect(fake.openTarget).toHaveBeenCalledWith({
        target: { kind: 'folder', path: 'C:\\Dropped' },
        detectKind: true,
      });
    });
    expect(fake.getDroppedPath).toHaveBeenCalledWith(droppedFile);
    expect(fake.addProject).not.toHaveBeenCalled();
    expect(onDropError).not.toHaveBeenCalled();
  });

  it('routes a dropped markdown file through the same target flow without a folder warning', async () => {
    const fake = createFakeApi();
    window.tinyViewer = fake.api;
    const onDropError = vi.fn();
    fake.getDroppedPath.mockReturnValue('C:\\Docs\\dropped.md');
    const { container } = render(
      <AppShell windowKind="single-file" onDropError={onDropError}>
        <div />
      </AppShell>,
    );

    fireEvent.drop(container.firstElementChild!, {
      dataTransfer: { files: [new File(['# x'], 'dropped.md')], types: ['Files'] },
    });

    await waitFor(() => {
      expect(fake.openTarget).toHaveBeenCalledWith({
        target: { kind: 'folder', path: 'C:\\Docs\\dropped.md' },
        detectKind: true,
      });
    });
    expect(fake.message).not.toHaveBeenCalled();
    expect(onDropError).not.toHaveBeenCalled();
  });

  it('ignores non-file drags whose dataTransfer types do not include Files', async () => {
    const fake = createFakeApi();
    window.tinyViewer = fake.api;
    const onDropError = vi.fn();
    const { container } = render(
      <AppShell windowKind="workspace" onDropError={onDropError}>
        <div />
      </AppShell>,
    );
    const droppedFile = new File(['text'], 'Dropped');

    fireEvent.drop(container.firstElementChild!, {
      dataTransfer: { files: [droppedFile], types: ['text/plain'] },
    });
    fireEvent.drop(container.firstElementChild!, {
      dataTransfer: { types: ['text/plain'] },
    });

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fake.getDroppedPath).not.toHaveBeenCalled();
    expect(fake.openTarget).not.toHaveBeenCalled();
    expect(fake.message).not.toHaveBeenCalled();
    expect(onDropError).not.toHaveBeenCalled();
  });

  it('switches between file tree and outline tabs', async () => {
    const user = userEvent.setup();
    const { i18n } = renderSidebar({
      outline: <div data-testid="outline-content">outline</div>,
    });
    const filesTab = screen.getByRole('tab', { name: i18n.t('workspace.filesTab') });
    const outlineTab = screen.getByRole('tab', { name: i18n.t('outline.title') });
    expect(filesTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByTestId('outline-content')).not.toBeInTheDocument();

    await user.click(outlineTab);
    expect(outlineTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('outline-content')).toBeVisible();

    await user.click(filesTab);
    expect(filesTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByTestId('outline-content')).not.toBeInTheDocument();
  });
});
