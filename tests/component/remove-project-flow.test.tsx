// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useMemo, useState, type ReactElement } from 'react';
import { I18nextProvider } from 'react-i18next';
import { useStore } from 'zustand';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DialogHost } from '../../src/renderer/features/dialogs/DialogHost';
import { createUnsavedGuard } from '../../src/renderer/features/dialogs/useUnsavedGuard';
import { useRemoveProject } from '../../src/renderer/features/workspace/useRemoveProject';
import { ProjectList } from '../../src/renderer/features/welcome/ProjectList';
import { initRendererI18n } from '../../src/renderer/i18n';
import { createDocumentStore } from '../../src/renderer/stores/documentStore';
import { useUiStore } from '../../src/renderer/stores/uiStore';
import { createBridgeError } from '../../src/shared/ipc-error';
import type {
  ProjectWithExists,
  Settings,
  TinyViewerApi,
  WindowContext,
} from '../../src/shared/types';

const WORKSPACE_PATH = 'C:\\Notes\\项目';
const WELCOME_CONTEXT: WindowContext = {
  windowId: 'window-1',
  kind: 'workspace',
  workspacePath: null,
  filePath: null,
  allowedRoots: [],
};
const WORKSPACE_CONTEXT: WindowContext = {
  windowId: 'window-1',
  kind: 'workspace',
  workspacePath: WORKSPACE_PATH,
  filePath: null,
  allowedRoots: [WORKSPACE_PATH],
};
const PROJECT: ProjectWithExists = {
  id: 'project-1',
  name: '项目',
  path: WORKSPACE_PATH,
  addedAt: 1,
  exists: true,
};
const SETTINGS: Settings = { language: 'zh-CN', pageMode: 'multi-tab', theme: 'system' };

interface FakeOptions {
  removeResult?:
    { status: 'removed' } | { status: 'needs-close'; windowId: string } | { status: 'not-found' };
  confirmResult?: { removed: boolean };
  projectsAfter?: ProjectWithExists[];
  confirmDecision?: boolean;
  saveResult?: boolean;
}

function createFakeApi(options: FakeOptions = {}) {
  const state = {
    context: WORKSPACE_CONTEXT,
    projects: [PROJECT],
    removeResult: options.removeResult ?? { status: 'removed' as const },
    confirmResult: options.confirmResult ?? { removed: true },
  };
  const calls: string[] = [];
  const removeProject = vi.fn(async () => {
    calls.push('removeProject');
    if (state.removeResult.status !== 'needs-close' && options.projectsAfter !== undefined) {
      state.projects = options.projectsAfter;
    }
    return state.removeResult;
  });
  const listProjects = vi.fn(async () => {
    calls.push('listProjects');
    return state.projects;
  });
  const confirmRemoveProject = vi.fn(async () => {
    calls.push('confirmRemoveProject');
    if (options.confirmResult?.removed !== false) {
      state.projects = options.projectsAfter ?? [];
      state.context = WELCOME_CONTEXT;
    }
    return options.confirmResult ?? { removed: true };
  });
  const message = vi.fn(async () => {
    calls.push('message');
    return { confirmed: options.confirmDecision ?? true };
  });

  const api: TinyViewerApi = {
    app: {
      getInfo: vi.fn(async () => ({ name: 'tiny-viewer', version: '0.1.0', isDev: true })),
      openTarget: vi.fn(async () => ({ status: 'opened-current' as const })),
      restoreDraft: vi.fn(async () => ({ status: 'restored' as const })),
      newWindow: vi.fn(async () => WELCOME_CONTEXT),
      confirmCloseWindow: vi.fn(async () => ({ closed: false })),
      confirmRemoveProject,
      logWrite: vi.fn(async () => ({ logged: true })),
      openExternal: vi.fn(async () => ({ opened: true as const })),
      onOpenRequest: vi.fn(() => () => {}),
      onNewUntitled: vi.fn(() => () => {}),
      onMenuCommand: vi.fn(() => () => {}),
    },
    window: {
      getContext: vi.fn(async () => state.context),
      syncDocuments: vi.fn(async () => ({ synced: true })),
      close: vi.fn(async () => ({ status: 'closing' as const })),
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
      listProjects,
      addProject: vi.fn(async () => PROJECT),
      removeProject,
      switch: vi.fn(),
      findBinding: vi.fn(async () => ({ windowId: null })),
      getTree: vi.fn(async () => []),
      search: vi.fn(async () => ({ files: [], totalMatches: 0, truncated: false })),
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
      openFolder: vi.fn(async () => ({ canceled: true as const })),
      openFile: vi.fn(async () => ({ canceled: true as const })),
      saveFile: vi.fn(async () => ({ canceled: true as const })),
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
    getDroppedPath: vi.fn(() => ''),
  };

  return {
    api,
    state,
    calls,
    removeProject,
    listProjects,
    confirmRemoveProject,
    message,
  };
}

interface HarnessProps {
  api: TinyViewerApi;
  dirty?: boolean;
  saveResult?: boolean;
  initialProjects?: ProjectWithExists[];
  initialContext?: WindowContext;
}

function FlowHarness({
  api,
  dirty = false,
  saveResult = true,
  initialProjects = [PROJECT],
  initialContext = WORKSPACE_CONTEXT,
}: HarnessProps) {
  const [controller] = useState(() => {
    const contents = new Map<string, string>();
    return {
      contents,
      createDocument: (docId: string, text: string) => contents.set(docId, text),
      destroyDocument: (docId: string) => contents.delete(docId),
      getText: (docId: string) => contents.get(docId) ?? '',
      replaceText: (docId: string, text: string) => contents.set(docId, text),
    };
  });
  const [documentStore] = useState(() => createDocumentStore());
  const [projects, setProjects] = useState(initialProjects);
  const [context, setContext] = useState(initialContext);
  const [error, setError] = useState<string | null>(null);
  const tabCount = useStore(documentStore, (state) => state.tabOrder.length);
  const [seeded, setSeeded] = useState(false);

  if (!seeded) {
    controller.createDocument('doc-1', 'hello');
    documentStore.getState().addDocument({
      id: 'doc-1',
      kind: 'file',
      filePath: `${WORKSPACE_PATH}\\a.md`,
      title: 'a.md',
      dirty,
      baselineVersion: 'v1',
      encoding: 'utf8',
      eol: 'lf',
      mode: 'edit',
      conflict: null,
      missing: false,
    });
    setSeeded(true);
  }

  const guard = useMemo(
    () =>
      createUnsavedGuard({
        getDirtyDocs: () =>
          Object.values(documentStore.getState().docs)
            .filter((doc) => doc.dirty)
            .map((doc) => ({ id: doc.id, title: doc.title })),
        requestChoice: (doc) =>
          new Promise((resolve) => {
            useUiStore.getState().setUnsaved({
              docId: doc.id,
              title: doc.title,
              resolve: (choice) => {
                useUiStore.getState().setUnsaved(null);
                resolve(choice);
              },
            });
          }),
        saveDocument: vi.fn(async () => saveResult),
      }),
    [documentStore, saveResult],
  );

  const { removeProject } = useRemoveProject({
    api,
    controller,
    documentStore,
    guard,
    getWindowId: () => context.windowId,
    setProjects,
    setContext,
    setError: (payload) => setError(payload?.code ?? null),
  });

  return (
    <>
      <output data-testid="tab-count">{tabCount}</output>
      <output data-testid="workspace">{context.workspacePath ?? 'welcome'}</output>
      <output data-testid="error">{error ?? ''}</output>
      {projects.length > 0 ? (
        <ProjectList
          projects={projects}
          onOpenProject={() => {}}
          onRemoveProject={(project) => {
            void removeProject(project);
          }}
        />
      ) : (
        <p data-testid="projects-empty">empty</p>
      )}
      <DialogHost onOpenChoice={() => {}} />
    </>
  );
}

function renderFlow(props: HarnessProps) {
  const i18n = initRendererI18n('zh-CN', 'zh-CN');
  const ui: ReactElement = (
    <I18nextProvider i18n={i18n}>
      <FlowHarness {...props} />
    </I18nextProvider>
  );
  return { ...render(ui), i18n };
}

beforeEach(() => {
  useUiStore.getState().reset();
});

afterEach(() => {
  useUiStore.getState().reset();
});

describe('remove project flow', () => {
  it('refreshes the project list directly when the project is removed', async () => {
    const fake = createFakeApi({ removeResult: { status: 'removed' }, projectsAfter: [] });
    renderFlow({ api: fake.api });
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: '移除项目' }));

    await waitFor(() => {
      expect(screen.getByTestId('projects-empty')).toBeInTheDocument();
    });
    expect(fake.removeProject).toHaveBeenCalledWith({ projectId: PROJECT.id });
    expect(fake.listProjects).toHaveBeenCalledTimes(1);
    expect(fake.confirmRemoveProject).not.toHaveBeenCalled();
    expect(fake.message).not.toHaveBeenCalled();
  });

  it('closes tabs, confirms removal, and returns to welcome after confirming needs-close', async () => {
    const fake = createFakeApi({
      removeResult: { status: 'needs-close', windowId: 'window-1' },
      confirmResult: { removed: true },
      projectsAfter: [],
      confirmDecision: true,
    });
    renderFlow({ api: fake.api });
    const user = userEvent.setup();

    expect(screen.getByTestId('tab-count')).toHaveTextContent('1');
    await user.click(screen.getByRole('button', { name: '移除项目' }));

    await waitFor(() => {
      expect(fake.confirmRemoveProject).toHaveBeenCalledWith({
        projectId: PROJECT.id,
        confirmed: true,
      });
    });
    await waitFor(() => {
      expect(screen.getByTestId('tab-count')).toHaveTextContent('0');
      expect(screen.getByTestId('workspace')).toHaveTextContent('welcome');
      expect(screen.getByTestId('projects-empty')).toBeInTheDocument();
    });
    expect(fake.message).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'question',
        messageKey: 'projects.removeConfirmMessage',
        params: { name: PROJECT.name },
        confirm: true,
      }),
    );
    expect(fake.calls.indexOf('message')).toBeLessThan(fake.calls.indexOf('confirmRemoveProject'));
  });

  it('keeps tabs and project when the removal confirmation is cancelled', async () => {
    const fake = createFakeApi({
      removeResult: { status: 'needs-close', windowId: 'window-1' },
      confirmDecision: false,
    });
    renderFlow({ api: fake.api });
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: '移除项目' }));

    await waitFor(() => {
      expect(fake.message).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(fake.confirmRemoveProject).not.toHaveBeenCalled();
    });
    expect(screen.getByTestId('tab-count')).toHaveTextContent('1');
    expect(screen.getByRole('button', { name: '移除项目' })).toBeInTheDocument();
  });

  it('aborts removal when the unsaved dialog is cancelled', async () => {
    const fake = createFakeApi({
      removeResult: { status: 'needs-close', windowId: 'window-1' },
      confirmDecision: true,
    });
    renderFlow({ api: fake.api, dirty: true });
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: '移除项目' }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('a.md');
    await user.click(screen.getByRole('button', { name: '取消' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(fake.confirmRemoveProject).not.toHaveBeenCalled();
    expect(screen.getByTestId('tab-count')).toHaveTextContent('1');
    expect(screen.getByRole('button', { name: '移除项目' })).toBeInTheDocument();
  });

  it('shows a localized error and refreshes the project list when the project is not found', async () => {
    const fake = createFakeApi({ removeResult: { status: 'not-found' }, projectsAfter: [] });
    renderFlow({ api: fake.api });
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: '移除项目' }));

    await waitFor(() => {
      expect(screen.getByTestId('error')).toHaveTextContent('PROJECT_NOT_FOUND');
    });
    expect(fake.listProjects).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('projects-empty')).toBeInTheDocument();
    expect(fake.confirmRemoveProject).not.toHaveBeenCalled();
  });

  it('surfaces errors thrown by workspace.removeProject', async () => {
    const fake = createFakeApi();
    fake.removeProject.mockRejectedValueOnce(
      createBridgeError({ code: 'PROJECT_NOT_FOUND', params: { path: WORKSPACE_PATH } }),
    );
    renderFlow({ api: fake.api });
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: '移除项目' }));

    await waitFor(() => {
      expect(screen.getByTestId('error')).toHaveTextContent('PROJECT_NOT_FOUND');
    });
    expect(screen.getByTestId('tab-count')).toHaveTextContent('1');
  });
});
