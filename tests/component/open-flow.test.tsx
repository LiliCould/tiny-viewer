// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useMemo, useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import { useStore } from 'zustand';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DialogHost } from '../../src/renderer/features/dialogs/DialogHost';
import { useOpenFlow, type OpenFlowApi } from '../../src/renderer/features/dialogs/useOpenFlow';
import { createUnsavedGuard } from '../../src/renderer/features/dialogs/useUnsavedGuard';
import { initRendererI18n } from '../../src/renderer/i18n';
import { createDocumentStore } from '../../src/renderer/stores/documentStore';
import { useUiStore } from '../../src/renderer/stores/uiStore';
import type {
  AppOnNewUntitledEvent,
  AppOnOpenRequestEvent,
  WindowOnFocusFileEvent,
} from '../../src/shared/schemas/ipc';
import type { WindowContext } from '../../src/shared/types';

const WORKSPACE_PATH = 'C:\\Notes';
const OTHER_FOLDER = 'C:\\Other';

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
  filePath: 'C:\\Notes\\a.md',
  allowedRoots: ['C:\\Notes'],
};

interface FakeState {
  context: WindowContext;
}

function createFakeApi(initialContext: WindowContext) {
  const state: FakeState = { context: initialContext };
  const openListeners = new Set<(event: AppOnOpenRequestEvent) => void>();
  const newUntitledListeners = new Set<(event: AppOnNewUntitledEvent) => void>();
  const focusListeners = new Set<(event: WindowOnFocusFileEvent) => void>();
  const fileA = `${WORKSPACE_PATH}\\a.md`;
  const fileB = `${WORKSPACE_PATH}\\b.md`;
  const otherFile = `${OTHER_FOLDER}\\b.md`;

  const read = vi.fn(async ({ filePath }: { filePath: string }) => ({
    filePath,
    text: `# ${filePath}`,
    encoding: 'utf8' as const,
    eol: 'lf' as const,
    version: 'v1',
    mtimeMs: 1,
  }));
  const addProject = vi.fn(async (request: { folderPath: string }) => ({
    id: 'project-1',
    name: request.folderPath,
    path: request.folderPath,
    addedAt: 1,
  }));
  const getTree = vi.fn(async () => []);
  const openTarget = vi.fn(
    async (request: { target: { kind: 'file' | 'folder'; path: string }; choice?: string }) => {
      if (request.choice === 'current-window' && request.target.kind === 'file') {
        state.context = {
          windowId: state.context.windowId,
          kind: state.context.kind,
          workspacePath:
            state.context.kind === 'workspace' ? `${OTHER_FOLDER}` : state.context.workspacePath,
          filePath: request.target.path,
          allowedRoots:
            state.context.kind === 'workspace' ? [OTHER_FOLDER] : state.context.allowedRoots,
        };
      }
      return { status: 'opened-current' as const };
    },
  );
  const newWindow = vi.fn(async (_request?: { untitled?: boolean }) => ({
    ...WORKSPACE_CONTEXT,
    windowId: 'window-new',
  }));
  const logWrite = vi.fn(async () => ({ logged: true }));
  const syncDocuments = vi.fn(async () => ({ synced: true }));

  const api: OpenFlowApi = {
    app: {
      openTarget,
      restoreDraft: vi.fn(async () => ({ status: 'restored' as const })),
      newWindow,
      logWrite,
      onOpenRequest: (listener) => {
        openListeners.add(listener);
        return () => openListeners.delete(listener);
      },
      onNewUntitled: (listener) => {
        newUntitledListeners.add(listener);
        return () => newUntitledListeners.delete(listener);
      },
    },
    window: {
      getContext: vi.fn(async () => state.context),
      syncDocuments,
      onFocusFile: (listener) => {
        focusListeners.add(listener);
        return () => focusListeners.delete(listener);
      },
    },
    workspace: {
      addProject,
      getTree,
      listProjects: vi.fn(async () => []),
    },
    file: {
      read,
      save: vi.fn(),
      saveAs: vi.fn(),
    },
    dialog: {
      saveFile: vi.fn(async () => ({ canceled: true as const })),
    },
  };

  return {
    api,
    state,
    read,
    addProject,
    getTree,
    openTarget,
    newWindow,
    logWrite,
    syncDocuments,
    fileA,
    fileB,
    otherFile,
    emitOpen(event: AppOnOpenRequestEvent) {
      for (const listener of [...openListeners]) {
        listener(event);
      }
    },
    emitNewUntitled() {
      for (const listener of [...newUntitledListeners]) {
        listener({});
      }
    },
    emitFocus(event: WindowOnFocusFileEvent) {
      for (const listener of [...focusListeners]) {
        listener(event);
      }
    },
    listenerCounts() {
      return {
        open: openListeners.size,
        newUntitled: newUntitledListeners.size,
        focus: focusListeners.size,
      };
    },
  };
}

interface HarnessProps {
  api: OpenFlowApi;
  state: FakeState;
  seedDirty?: boolean;
  seedFile?: boolean;
  seedUntitledDirty?: boolean;
  initialContext: WindowContext;
  saveResult?: boolean;
}

function OpenFlowHarness({
  api,
  state,
  seedDirty = false,
  seedFile = false,
  seedUntitledDirty = false,
  initialContext,
  saveResult = true,
}: HarnessProps) {
  const [controller] = useState(() => {
    const contents = new Map<string, string>();
    if (seedDirty || seedFile) {
      contents.set('doc-1', 'hello');
    }
    if (seedUntitledDirty) {
      contents.set('untitled-1', 'unsaved text');
    }
    return {
      contents,
      createDocument: (docId: string, text: string) => contents.set(docId, text),
      destroyDocument: (docId: string) => contents.delete(docId),
      getText: (docId: string) => contents.get(docId) ?? '',
    };
  });
  const [documentStore] = useState(() => {
    const store = createDocumentStore();
    if (seedDirty || seedFile) {
      store.getState().addDocument({
        id: 'doc-1',
        kind: 'file',
        filePath: initialContext.filePath ?? `${WORKSPACE_PATH}\\a.md`,
        title: 'a.md',
        dirty: seedDirty,
        baselineVersion: 'v0',
        encoding: 'utf8',
        eol: 'lf',
        mode: 'edit',
        conflict: null,
        missing: false,
      });
    }
    if (seedUntitledDirty) {
      store.getState().addDocument({
        id: 'untitled-1',
        kind: 'untitled',
        filePath: null,
        title: '未命名文档',
        dirty: true,
        baselineVersion: null,
        encoding: 'utf8',
        eol: 'lf',
        mode: 'edit',
        conflict: null,
        missing: false,
      });
    }
    return store;
  });
  const [context, setContext] = useState(initialContext);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const tabCount = useStore(documentStore, (storeState) => storeState.tabOrder.length);
  const activeTitle = useStore(documentStore, (storeState) =>
    storeState.activeId === null ? '' : (storeState.docs[storeState.activeId]?.title ?? ''),
  );
  const activeDirty = useStore(documentStore, (storeState) =>
    storeState.activeId === null ? false : (storeState.docs[storeState.activeId]?.dirty ?? false),
  );

  const guard = useMemo(
    () =>
      createUnsavedGuard({
        getDirtyDocs: () =>
          Object.values(documentStore.getState().docs)
            .filter((doc) => doc.dirty)
            .map((doc) => ({ id: doc.id, title: doc.title })),
        requestChoice: (doc) =>
          new Promise((resolve) => {
            let settled = false;
            useUiStore.getState().setUnsaved({
              docId: doc.id,
              title: doc.title,
              resolve: (choice) => {
                if (settled) {
                  return;
                }
                settled = true;
                useUiStore.getState().setUnsaved(null);
                resolve(choice);
              },
            });
          }),
        saveDocument: vi.fn(async () => saveResult),
      }),
    [documentStore, saveResult],
  );

  const flow = useOpenFlow({
    api,
    controller,
    documentStore,
    guard,
    getContext: () => context,
    untitledTitle: () => '未命名文档',
    setContext: (next) => {
      state.context = next;
      setContext(next);
    },
    setTitle: vi.fn(),
    setError: (error) => {
      setErrorCode(error?.code ?? null);
    },
  });

  return (
    <>
      <output data-testid="tab-count">{tabCount}</output>
      <output data-testid="active-title">{activeTitle}</output>
      <output data-testid="active-dirty">{activeDirty ? 'dirty' : 'clean'}</output>
      <output data-testid="workspace">{context.workspacePath ?? 'welcome'}</output>
      <output data-testid="error">{errorCode ?? ''}</output>
      <button
        type="button"
        onClick={() => {
          void flow.handleNewUntitled();
        }}
      >
        new-untitled
      </button>
      <DialogHost
        onOpenChoice={(choice) => {
          void flow.handleOpenChoice(choice);
        }}
      />
    </>
  );
}

function renderHarness(props: HarnessProps) {
  const i18n = initRendererI18n('zh-CN', 'zh-CN');
  return render(
    <I18nextProvider i18n={i18n}>
      <OpenFlowHarness {...props} />
    </I18nextProvider>,
  );
}

const TARGET_OTHER = { kind: 'file' as const, path: `${OTHER_FOLDER}\\b.md` };

beforeEach(() => {
  useUiStore.getState().reset();
});

afterEach(() => {
  useUiStore.getState().reset();
});

describe('useOpenFlow', () => {
  it('opens an ask target in the current window after guard proceeds', async () => {
    const fake = createFakeApi(WORKSPACE_CONTEXT);
    renderHarness({ api: fake.api, state: fake.state, initialContext: WORKSPACE_CONTEXT });
    const user = userEvent.setup();

    await waitFor(() => {
      expect(fake.listenerCounts().open).toBe(1);
    });
    fake.emitOpen({ target: TARGET_OTHER, mode: 'ask' });

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('b.md');
    await user.click(screen.getByRole('button', { name: '当前窗口打开' }));

    await waitFor(() => {
      expect(screen.getByTestId('tab-count')).toHaveTextContent('1');
    });
    expect(fake.openTarget).toHaveBeenCalledWith({
      target: TARGET_OTHER,
      choice: 'current-window',
    });
    expect(fake.read).toHaveBeenCalledWith({ filePath: TARGET_OTHER.path });
    expect(fake.addProject).toHaveBeenCalledWith({ folderPath: OTHER_FOLDER });
    expect(screen.getByTestId('active-title')).toHaveTextContent('b.md');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('cancels the current-window open without changing state when the unsaved dialog is cancelled', async () => {
    const fake = createFakeApi(WORKSPACE_CONTEXT);
    renderHarness({
      api: fake.api,
      state: fake.state,
      initialContext: WORKSPACE_CONTEXT,
      seedDirty: true,
    });
    const user = userEvent.setup();
    await waitFor(() => {
      expect(fake.listenerCounts().open).toBe(1);
    });

    fake.emitOpen({ target: TARGET_OTHER, mode: 'ask' });
    await screen.findByRole('dialog');
    await user.click(screen.getByRole('button', { name: '当前窗口打开' }));

    expect(await screen.findByRole('dialog')).toHaveTextContent('a.md');
    await user.click(screen.getByRole('button', { name: '取消' }));

    await waitFor(() => {
      expect(fake.openTarget).toHaveBeenCalledWith({
        target: TARGET_OTHER,
        choice: 'cancel',
      });
    });
    expect(fake.openTarget).not.toHaveBeenCalledWith(
      expect.objectContaining({ choice: 'current-window' }),
    );
    expect(fake.read).not.toHaveBeenCalled();
    expect(screen.getByTestId('tab-count')).toHaveTextContent('1');
    expect(screen.getByTestId('active-dirty')).toHaveTextContent('dirty');
    expect(screen.getByTestId('workspace')).toHaveTextContent(WORKSPACE_PATH);
  });

  it('sends cancel to the main process when the open prompt is cancelled', async () => {
    const fake = createFakeApi(WORKSPACE_CONTEXT);
    renderHarness({ api: fake.api, state: fake.state, initialContext: WORKSPACE_CONTEXT });
    const user = userEvent.setup();
    await waitFor(() => {
      expect(fake.listenerCounts().open).toBe(1);
    });

    fake.emitOpen({ target: TARGET_OTHER, mode: 'ask' });
    await screen.findByRole('dialog');
    await user.click(screen.getByRole('button', { name: '取消' }));

    await waitFor(() => {
      expect(fake.openTarget).toHaveBeenCalledWith({
        target: TARGET_OTHER,
        choice: 'cancel',
      });
    });
    expect(fake.read).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('delegates new-window opens to the main process and leaves current tabs untouched', async () => {
    const fake = createFakeApi(WORKSPACE_CONTEXT);
    renderHarness({
      api: fake.api,
      state: fake.state,
      initialContext: WORKSPACE_CONTEXT,
      seedFile: true,
    });
    const user = userEvent.setup();
    await waitFor(() => {
      expect(fake.listenerCounts().open).toBe(1);
    });

    fake.emitOpen({ target: TARGET_OTHER, mode: 'ask' });
    await screen.findByRole('dialog');
    await user.click(screen.getByRole('button', { name: '新建窗口打开' }));

    await waitFor(() => {
      expect(fake.openTarget).toHaveBeenCalledWith({
        target: TARGET_OTHER,
        choice: 'new-window',
      });
    });
    expect(fake.read).not.toHaveBeenCalled();
    expect(screen.getByTestId('tab-count')).toHaveTextContent('1');
    expect(useUiStore.getState().openChoice).toBeNull();
  });

  it('opens direct-mode files as tabs without showing the open prompt', async () => {
    const fake = createFakeApi(WORKSPACE_CONTEXT);
    renderHarness({ api: fake.api, state: fake.state, initialContext: WORKSPACE_CONTEXT });
    await waitFor(() => {
      expect(fake.listenerCounts().open).toBe(1);
    });

    fake.emitOpen({
      target: { kind: 'file', path: `${WORKSPACE_PATH}\\a.md` },
      mode: 'direct',
    });

    await waitFor(() => {
      expect(screen.getByTestId('tab-count')).toHaveTextContent('1');
    });
    expect(fake.read).toHaveBeenCalledWith({ filePath: `${WORKSPACE_PATH}\\a.md` });
    expect(screen.getByTestId('active-title')).toHaveTextContent('a.md');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(useUiStore.getState().openChoice).toBeNull();
  });

  it('focuses an already open tab and logs when the focus target is not open', async () => {
    const fake = createFakeApi(WORKSPACE_CONTEXT);
    renderHarness({ api: fake.api, state: fake.state, initialContext: WORKSPACE_CONTEXT });
    await waitFor(() => {
      expect(fake.listenerCounts().open).toBe(1);
    });

    fake.emitOpen({
      target: { kind: 'file', path: `${WORKSPACE_PATH}\\a.md` },
      mode: 'direct',
    });
    await waitFor(() => {
      expect(screen.getByTestId('tab-count')).toHaveTextContent('1');
    });
    fake.emitOpen({
      target: { kind: 'file', path: `${WORKSPACE_PATH}\\b.md` },
      mode: 'direct',
    });
    await waitFor(() => {
      expect(screen.getByTestId('tab-count')).toHaveTextContent('2');
      expect(screen.getByTestId('active-title')).toHaveTextContent('b.md');
    });

    fake.emitFocus({ filePath: `${WORKSPACE_PATH}\\a.md` });
    await waitFor(() => {
      expect(screen.getByTestId('active-title')).toHaveTextContent('a.md');
    });

    fake.emitFocus({ filePath: `${WORKSPACE_PATH}\\missing.md` });
    await waitFor(() => {
      expect(fake.logWrite).toHaveBeenCalledWith(
        expect.objectContaining({ level: 'warn', detail: `${WORKSPACE_PATH}\\missing.md` }),
      );
    });
  });

  it('creates an untitled document when the main process asks for a new untitled window', async () => {
    const fake = createFakeApi({
      ...SINGLE_FILE_CONTEXT,
      filePath: null,
      allowedRoots: [],
    });
    renderHarness({
      api: fake.api,
      state: fake.state,
      initialContext: { ...SINGLE_FILE_CONTEXT, filePath: null, allowedRoots: [] },
    });
    await waitFor(() => {
      expect(fake.listenerCounts().newUntitled).toBe(1);
    });

    fake.emitNewUntitled();

    await waitFor(() => {
      expect(screen.getByTestId('tab-count')).toHaveTextContent('1');
      expect(screen.getByTestId('active-title')).toHaveTextContent('未命名文档');
    });
    expect(screen.getByTestId('workspace')).toHaveTextContent('welcome');
    expect(fake.syncDocuments).toHaveBeenCalledWith({
      filePaths: [],
      activeFilePath: null,
      hasLocalDocuments: true,
    });
  });

  it('prompts and keeps dirty untitled documents when a direct folder open would replace them', async () => {
    const welcomeContext: WindowContext = {
      ...WORKSPACE_CONTEXT,
      workspacePath: null,
      allowedRoots: [],
    };
    const fake = createFakeApi(welcomeContext);
    renderHarness({
      api: fake.api,
      state: fake.state,
      initialContext: welcomeContext,
      seedUntitledDirty: true,
    });
    const user = userEvent.setup();
    await waitFor(() => {
      expect(fake.listenerCounts().open).toBe(1);
    });

    fake.emitOpen({ target: { kind: 'folder', path: OTHER_FOLDER }, mode: 'direct' });

    expect(await screen.findByRole('dialog')).toHaveTextContent('未命名文档');
    await user.click(screen.getByRole('button', { name: '取消' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('tab-count')).toHaveTextContent('1');
    expect(screen.getByTestId('active-title')).toHaveTextContent('未命名文档');
    expect(screen.getByTestId('active-dirty')).toHaveTextContent('dirty');
    expect(screen.getByTestId('workspace')).toHaveTextContent('welcome');
    expect(fake.getTree).not.toHaveBeenCalled();
    expect(fake.read).not.toHaveBeenCalled();
  });

  it('prompts before replacing dirty untitled documents in a single-file window on direct file open', async () => {
    const singleWelcome: WindowContext = {
      windowId: 'window-1',
      kind: 'single-file',
      workspacePath: null,
      filePath: null,
      allowedRoots: [],
    };
    const fake = createFakeApi(singleWelcome);
    renderHarness({
      api: fake.api,
      state: fake.state,
      initialContext: singleWelcome,
      seedUntitledDirty: true,
    });
    const user = userEvent.setup();
    await waitFor(() => {
      expect(fake.listenerCounts().open).toBe(1);
    });

    fake.emitOpen({ target: TARGET_OTHER, mode: 'direct' });
    expect(await screen.findByRole('dialog')).toHaveTextContent('未命名文档');
    await user.click(screen.getByRole('button', { name: '取消' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('tab-count')).toHaveTextContent('1');
    expect(screen.getByTestId('active-title')).toHaveTextContent('未命名文档');
    expect(screen.getByTestId('active-dirty')).toHaveTextContent('dirty');
    expect(fake.read).not.toHaveBeenCalled();

    fake.emitOpen({ target: TARGET_OTHER, mode: 'direct' });
    expect(await screen.findByRole('dialog')).toHaveTextContent('未命名文档');
    await user.click(screen.getByRole('button', { name: '不保存' }));

    await waitFor(() => {
      expect(screen.getByTestId('tab-count')).toHaveTextContent('1');
      expect(screen.getByTestId('active-title')).toHaveTextContent('b.md');
    });
    expect(fake.read).toHaveBeenCalledWith({ filePath: TARGET_OTHER.path });
  });

  it('reuses the open choice prompt for new untitled documents in single-file windows', async () => {
    const fake = createFakeApi(SINGLE_FILE_CONTEXT);
    renderHarness({
      api: fake.api,
      state: fake.state,
      initialContext: SINGLE_FILE_CONTEXT,
      seedDirty: true,
    });
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'new-untitled' }));
    const choiceDialog = await screen.findByRole('dialog');
    expect(choiceDialog).toHaveTextContent('未命名文档');

    await user.click(screen.getByRole('button', { name: '新建窗口打开' }));
    await waitFor(() => {
      expect(fake.newWindow).toHaveBeenCalledWith({ untitled: true });
    });
    expect(screen.getByTestId('tab-count')).toHaveTextContent('1');
    expect(screen.getByTestId('active-dirty')).toHaveTextContent('dirty');

    await user.click(screen.getByRole('button', { name: 'new-untitled' }));
    await screen.findByRole('dialog');
    await user.click(screen.getByRole('button', { name: '当前窗口打开' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('a.md');
    await user.click(screen.getByRole('button', { name: '不保存' }));

    await waitFor(() => {
      expect(screen.getByTestId('tab-count')).toHaveTextContent('1');
      expect(screen.getByTestId('active-title')).toHaveTextContent('未命名文档');
      expect(screen.getByTestId('active-dirty')).toHaveTextContent('clean');
    });
  });
});
