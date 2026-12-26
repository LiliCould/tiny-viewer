import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createBridgeError } from '../../src/shared/ipc-error';
import type {
  ConfigOnChangedEvent,
  WindowOnContextChangedEvent,
  WorkspaceOnChangedEvent,
} from '../../src/shared/schemas/ipc';
import type {
  ProjectWithExists,
  Settings,
  TinyViewerApi,
  WindowContext,
} from '../../src/shared/types';
import { createAppStore } from '../../src/renderer/stores/appStore';
import { useUiStore } from '../../src/renderer/stores/uiStore';

function createSubscription<T>() {
  const listeners = new Set<(payload: T) => void>();
  const unsubscribe = vi.fn();
  return {
    subscribe(listener: (payload: T) => void): () => void {
      listeners.add(listener);
      return () => {
        unsubscribe();
        listeners.delete(listener);
      };
    },
    emit(payload: T): void {
      for (const listener of [...listeners]) {
        listener(payload);
      }
    },
    unsubscribe,
  };
}

const INITIAL_SETTINGS: Settings = { language: 'system', pageMode: 'multi-tab', theme: 'system' };
const INITIAL_PROJECTS: ProjectWithExists[] = [
  {
    id: 'project-1',
    name: '工作笔记',
    path: 'C:\\Users\\测试\\工作笔记',
    addedAt: 1,
    exists: true,
  },
];
const INITIAL_CONTEXT: WindowContext = {
  windowId: 'window-1',
  kind: 'workspace',
  workspacePath: null,
  filePath: null,
  allowedRoots: [],
};

function createFakeApi() {
  const config = createSubscription<ConfigOnChangedEvent>();
  const workspace = createSubscription<WorkspaceOnChangedEvent>();
  const context = createSubscription<WindowOnContextChangedEvent>();

  const getInfo = vi.fn(async () => ({
    name: 'tiny-viewer',
    version: '0.1.0',
    isDev: true,
  }));
  const getConfig = vi.fn(async (): Promise<Settings> => INITIAL_SETTINGS);
  const listProjects = vi.fn(async (): Promise<ProjectWithExists[]> => INITIAL_PROJECTS);
  const getContext = vi.fn(async (): Promise<WindowContext> => INITIAL_CONTEXT);

  const onConfigChanged = vi.fn((listener: (payload: ConfigOnChangedEvent) => void) =>
    config.subscribe(listener),
  );
  const onWorkspaceChanged = vi.fn((listener: (payload: WorkspaceOnChangedEvent) => void) =>
    workspace.subscribe(listener),
  );
  const onContextChanged = vi.fn((listener: (payload: WindowOnContextChangedEvent) => void) =>
    context.subscribe(listener),
  );

  const api: TinyViewerApi = {
    app: {
      getInfo,
      openTarget: vi.fn(),
      restoreDraft: vi.fn(),
      newWindow: vi.fn(),
      confirmCloseWindow: vi.fn(),
      confirmRemoveProject: vi.fn(),
      logWrite: vi.fn(),
      openExternal: vi.fn(async () => ({ opened: true as const })),
      onOpenRequest: vi.fn(),
      onNewUntitled: vi.fn(),
      onMenuCommand: vi.fn(),
    },
    window: {
      getContext,
      syncDocuments: vi.fn(),
      close: vi.fn(),
      onContextChanged,
      onCloseRequest: vi.fn(),
      onFocusFile: vi.fn(),
      onRestoreDraft: vi.fn(),
    },
    config: {
      get: getConfig,
      update: vi.fn(),
      onChanged: onConfigChanged,
    },
    workspace: {
      listProjects,
      addProject: vi.fn(),
      removeProject: vi.fn(),
      switch: vi.fn(),
      findBinding: vi.fn(),
      getTree: vi.fn(),
      search: vi.fn(),
      onChanged: onWorkspaceChanged,
      onRemoveRequest: vi.fn(),
    },
    file: {
      read: vi.fn(),
      save: vi.fn(),
      saveAs: vi.fn(),
      checkVersion: vi.fn(),
      onExternalChange: vi.fn(),
    },
    dialog: {
      openFolder: vi.fn(),
      openFile: vi.fn(),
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
      list: vi.fn(),
      load: vi.fn(),
      discard: vi.fn(),
      writeDraft: vi.fn(),
      clearDraft: vi.fn(),
    },
    getDroppedPath: vi.fn(),
  };

  return {
    api,
    config,
    workspace,
    context,
    getInfo,
    getConfig,
    listProjects,
    getContext,
    onConfigChanged,
    onWorkspaceChanged,
    onContextChanged,
  };
}

describe('createAppStore', () => {
  it('initializes ready state, settings, projects and context from parallel IPC calls', async () => {
    const fake = createFakeApi();
    const store = createAppStore({ api: fake.api });

    expect(store.getState()).toMatchObject({
      ready: false,
      settings: null,
      projects: [],
      context: null,
      error: null,
    });

    await store.getState().initialize();

    expect(fake.getInfo).toHaveBeenCalledTimes(1);
    expect(fake.getConfig).toHaveBeenCalledTimes(1);
    expect(fake.listProjects).toHaveBeenCalledTimes(1);
    expect(fake.getContext).toHaveBeenCalledTimes(1);
    expect(fake.onConfigChanged).toHaveBeenCalledTimes(1);
    expect(fake.onWorkspaceChanged).toHaveBeenCalledTimes(1);
    expect(fake.onContextChanged).toHaveBeenCalledTimes(1);
    expect(store.getState()).toMatchObject({
      ready: true,
      settings: INITIAL_SETTINGS,
      projects: INITIAL_PROJECTS,
      context: INITIAL_CONTEXT,
      error: null,
    });
  });

  it('updates state from config, workspace and window context events', async () => {
    const fake = createFakeApi();
    const store = createAppStore({ api: fake.api });
    await store.getState().initialize();

    const nextSettings: Settings = { language: 'en-US', pageMode: 'single-page', theme: 'system' };
    fake.config.emit(nextSettings);
    expect(store.getState().settings).toEqual(nextSettings);

    const nextProjects: ProjectWithExists[] = [
      { id: 'project-2', name: '文档', path: 'D:\\Docs', addedAt: 2, exists: false },
    ];
    fake.workspace.emit({ projects: nextProjects });
    expect(store.getState().projects).toEqual(nextProjects);

    const nextContext: WindowContext = {
      windowId: 'window-1',
      kind: 'single-file',
      workspacePath: null,
      filePath: 'D:\\Docs\\a.md',
      allowedRoots: ['D:\\Docs'],
    };
    fake.context.emit(nextContext);
    expect(store.getState().context).toEqual(nextContext);
  });

  it('unsubscribes all events in dispose and ignores later events', async () => {
    const fake = createFakeApi();
    const store = createAppStore({ api: fake.api });
    await store.getState().initialize();

    store.getState().dispose();

    expect(fake.config.unsubscribe).toHaveBeenCalledTimes(1);
    expect(fake.workspace.unsubscribe).toHaveBeenCalledTimes(1);
    expect(fake.context.unsubscribe).toHaveBeenCalledTimes(1);

    fake.config.emit({ language: 'en-US', pageMode: 'single-page', theme: 'system' });
    fake.workspace.emit({ projects: [] });
    fake.context.emit({ ...INITIAL_CONTEXT, kind: 'single-file' });

    expect(store.getState().settings).toEqual(INITIAL_SETTINGS);
    expect(store.getState().projects).toEqual(INITIAL_PROJECTS);
    expect(store.getState().context).toEqual(INITIAL_CONTEXT);
  });

  it('exposes state mutators for settings, projects, context and error', () => {
    const fake = createFakeApi();
    const store = createAppStore({ api: fake.api });

    const nextSettings: Settings = { language: 'zh-CN', pageMode: 'single-page', theme: 'system' };
    store.getState().applySettings(nextSettings);
    expect(store.getState().settings).toEqual(nextSettings);

    const nextProjects: ProjectWithExists[] = [];
    store.getState().setProjects(nextProjects);
    expect(store.getState().projects).toEqual(nextProjects);

    const nextContext: WindowContext = {
      windowId: 'window-2',
      kind: 'single-file',
      workspacePath: null,
      filePath: 'C:\\note.md',
      allowedRoots: ['C:\\'],
    };
    store.getState().setContext(nextContext);
    expect(store.getState().context).toEqual(nextContext);

    const error = { code: 'SAVE_FAILED' as const, params: { path: 'C:\\note.md' } };
    store.getState().setError(error);
    expect(store.getState().error).toEqual(error);
    store.getState().setError(null);
    expect(store.getState().error).toBeNull();
  });

  it('decodes preload errors into ErrorPayload and marks initialization as ready', async () => {
    const fake = createFakeApi();
    fake.getConfig.mockRejectedValueOnce(
      createBridgeError({ code: 'WORKSPACE_OPEN_FAILED', params: { path: 'C:\\Missing' } }),
    );
    const store = createAppStore({ api: fake.api });

    await store.getState().initialize();

    expect(store.getState().ready).toBe(true);
    expect(store.getState().error).toEqual({
      code: 'WORKSPACE_OPEN_FAILED',
      params: { path: 'C:\\Missing' },
    });
    expect(store.getState().settings).toBeNull();
    expect(fake.onConfigChanged).not.toHaveBeenCalled();
  });

  it('allows retrying initialize after a failed attempt and clears the error on success', async () => {
    const fake = createFakeApi();
    fake.getConfig.mockRejectedValueOnce(
      createBridgeError({ code: 'WORKSPACE_OPEN_FAILED', params: { path: 'C:\\Missing' } }),
    );
    const store = createAppStore({ api: fake.api });

    await store.getState().initialize();
    expect(store.getState().error).toEqual({
      code: 'WORKSPACE_OPEN_FAILED',
      params: { path: 'C:\\Missing' },
    });
    expect(store.getState().context).toBeNull();

    await store.getState().initialize();

    expect(fake.getConfig).toHaveBeenCalledTimes(2);
    expect(fake.getContext).toHaveBeenCalledTimes(2);
    expect(fake.onConfigChanged).toHaveBeenCalledTimes(1);
    expect(store.getState()).toMatchObject({
      ready: true,
      settings: INITIAL_SETTINGS,
      projects: INITIAL_PROJECTS,
      context: INITIAL_CONTEXT,
      error: null,
    });
  });

  it('runs initialize only once for concurrent calls until disposed', async () => {
    const fake = createFakeApi();
    const store = createAppStore({ api: fake.api });

    await Promise.all([store.getState().initialize(), store.getState().initialize()]);

    expect(fake.getConfig).toHaveBeenCalledTimes(1);
    expect(fake.getContext).toHaveBeenCalledTimes(1);
  });
});

describe('uiStore', () => {
  beforeEach(() => {
    useUiStore.getState().reset();
  });

  it('stores the current open-choice and unsaved prompts without document contents', () => {
    const resolve = vi.fn();
    useUiStore.getState().setOpenChoice({
      target: { kind: 'folder', path: 'C:\\Notes' },
      mode: 'ask',
      restoreDraftId: 'draft-1',
    });
    expect(useUiStore.getState().openChoice).toEqual({
      target: { kind: 'folder', path: 'C:\\Notes' },
      mode: 'ask',
      restoreDraftId: 'draft-1',
    });

    useUiStore.getState().setUnsaved({
      docId: 'doc-1',
      title: 'a.md',
      resolve,
    });
    expect(useUiStore.getState().unsaved).toMatchObject({ docId: 'doc-1', title: 'a.md' });

    useUiStore.getState().unsaved?.resolve('discard');
    expect(resolve).toHaveBeenCalledWith('discard');

    useUiStore.getState().setUnsaved(null);
    useUiStore.getState().setOpenChoice(null);
    expect(useUiStore.getState().unsaved).toBeNull();
    expect(useUiStore.getState().openChoice).toBeNull();
  });

  it('stores notifications as i18n keys and params that can be cleared', () => {
    useUiStore.getState().notify('common.saved', { count: 2 });
    expect(useUiStore.getState().notification).toEqual({
      messageKey: 'common.saved',
      params: { count: 2 },
    });

    useUiStore.getState().clearNotification();
    expect(useUiStore.getState().notification).toBeNull();
  });
});
