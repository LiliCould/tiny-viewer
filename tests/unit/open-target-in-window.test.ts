import { describe, expect, it, vi } from 'vitest';
import {
  closeDocumentInWindow,
  createUntitledDocument,
  openTargetInThisWindow,
  resetWindowDocuments,
  saveDocumentInWindow,
  type DocumentActionApi,
  type DocumentActionDeps,
  type DocumentActionController,
} from '../../src/renderer/features/documents/documentActions';
import { createDocumentStore } from '../../src/renderer/stores/documentStore';
import { AppError } from '../../src/shared/errors';
import type { WindowSyncDocumentsRequest } from '../../src/shared/schemas/ipc';
import type { WindowContext } from '../../src/shared/types';

function createFakeController(): DocumentActionController & { docs: Map<string, string> } {
  const docs = new Map<string, string>();
  return {
    docs,
    createDocument(docId, text) {
      docs.set(docId, text);
    },
    destroyDocument(docId) {
      docs.delete(docId);
    },
    getText(docId) {
      const text = docs.get(docId);
      if (text === undefined) {
        throw new Error(`missing ${docId}`);
      }
      return text;
    },
  };
}

function createFakeApi() {
  const addProject = vi.fn(async (request: { folderPath: string }) => ({
    id: 'project-1',
    name: 'Notes',
    path: request.folderPath,
    addedAt: 1,
  }));
  const getTree = vi.fn(async () => []);
  const read = vi.fn();
  const save = vi.fn();
  const saveAs = vi.fn();
  const saveFile = vi.fn<DocumentActionApi['dialog']['saveFile']>(async () => ({
    canceled: true,
  }));
  const syncRequests: WindowSyncDocumentsRequest[] = [];
  const syncDocuments = vi.fn(async (request: WindowSyncDocumentsRequest) => {
    syncRequests.push(request);
    return { synced: true };
  });
  const openTarget = vi.fn(async () => ({ status: 'opened-current' as const }));
  const api: DocumentActionApi = {
    app: {
      openTarget,
      logWrite: vi.fn(async () => ({ logged: true })),
    },
    window: {
      getContext: vi.fn(),
      syncDocuments,
    },
    workspace: {
      addProject,
      getTree,
      listProjects: vi.fn(async () => []),
    },
    file: {
      read,
      save,
      saveAs,
    },
    dialog: {
      saveFile,
    },
  };
  return {
    api,
    addProject,
    getTree,
    read,
    save,
    saveAs,
    saveFile,
    syncDocuments,
    syncRequests,
    openTarget,
  };
}

const WORKSPACE_CONTEXT: WindowContext = {
  windowId: 'window-1',
  kind: 'workspace',
  workspacePath: 'C:\\Notes',
  filePath: null,
  allowedRoots: ['C:\\Notes'],
};

const WELCOME_CONTEXT: WindowContext = {
  windowId: 'window-1',
  kind: 'workspace',
  workspacePath: null,
  filePath: null,
  allowedRoots: [],
};

const SINGLE_FILE_CONTEXT: WindowContext = {
  windowId: 'window-2',
  kind: 'single-file',
  workspacePath: null,
  filePath: 'C:\\Notes\\old.md',
  allowedRoots: ['C:\\Notes'],
};

function createHarness() {
  const controller = createFakeController();
  const documentStore = createDocumentStore();
  const fake = createFakeApi();
  const setContext = vi.fn();
  const setTitle = vi.fn();
  const setError = vi.fn();
  const deps: DocumentActionDeps = {
    api: fake.api,
    controller,
    documentStore,
    setContext,
    setTitle,
    setError,
  };
  return { controller, documentStore, fake, deps, setContext, setTitle, setError };
}

function seedDocument(
  controller: DocumentActionController & { docs: Map<string, string> },
  documentStore: ReturnType<typeof createDocumentStore>,
  overrides: { id?: string; filePath?: string | null; title?: string; dirty?: boolean } = {},
) {
  const id = overrides.id ?? 'old-doc';
  const filePath = overrides.filePath === undefined ? 'C:\\Old\\old.md' : overrides.filePath;
  controller.createDocument(id, 'old text');
  documentStore.getState().addDocument({
    id,
    kind: filePath === null ? 'untitled' : 'file',
    filePath,
    title: overrides.title ?? 'old.md',
    dirty: overrides.dirty ?? false,
    baselineVersion: 'old-version',
    encoding: 'utf8',
    eol: 'lf',
    mode: 'edit',
    conflict: null,
    missing: false,
  });
}

describe('openTargetInThisWindow', () => {
  it('resets documents, updates context to workspace, loads the tree and title for folder targets', async () => {
    const { controller, documentStore, fake, deps, setContext, setTitle } = createHarness();
    seedDocument(controller, documentStore);

    const result = await openTargetInThisWindow(
      { kind: 'folder', path: 'C:\\Notes' },
      WELCOME_CONTEXT,
      deps,
    );

    expect(result).toEqual({ status: 'opened' });
    expect(controller.docs.size).toBe(0);
    expect(documentStore.getState()).toMatchObject({ docs: {}, tabOrder: [], activeId: null });
    expect(fake.getTree).toHaveBeenCalledWith({ workspacePath: 'C:\\Notes' });
    expect(setContext).toHaveBeenCalledWith({
      windowId: 'window-1',
      kind: 'workspace',
      workspacePath: 'C:\\Notes',
      filePath: null,
      allowedRoots: ['C:\\Notes'],
    });
    expect(setTitle).toHaveBeenCalledWith('Notes');
    expect(fake.read).not.toHaveBeenCalled();
  });

  it('opens a file as a new tab in the current workspace without dropping existing tabs', async () => {
    const { controller, documentStore, fake, deps, setContext, setTitle } = createHarness();
    seedDocument(controller, documentStore, {
      id: 'existing',
      filePath: 'C:\\Notes\\other.md',
      title: 'other.md',
    });
    fake.read.mockResolvedValueOnce({
      filePath: 'C:\\Notes\\计划.md',
      text: '# 计划',
      encoding: 'utf8',
      eol: 'lf',
      version: 'v1',
      mtimeMs: 10,
    });

    const result = await openTargetInThisWindow(
      { kind: 'file', path: 'C:\\Notes\\计划.md' },
      WORKSPACE_CONTEXT,
      deps,
    );

    expect(result).toMatchObject({ status: 'opened' });
    expect(fake.addProject).toHaveBeenCalledWith({ folderPath: 'C:\\Notes' });
    expect(fake.read).toHaveBeenCalledWith({ filePath: 'C:\\Notes\\计划.md' });
    expect(documentStore.getState().tabOrder).toHaveLength(2);
    expect(documentStore.getState().tabOrder[0]).toBe('existing');
    const activeId = documentStore.getState().activeId;
    expect(activeId).not.toBeNull();
    const active = activeId === null ? null : documentStore.getState().docs[activeId];
    expect(active).toMatchObject({
      kind: 'file',
      filePath: 'C:\\Notes\\计划.md',
      title: '计划.md',
      dirty: false,
      baselineVersion: 'v1',
      encoding: 'utf8',
      eol: 'lf',
      mode: 'edit',
      conflict: null,
      missing: false,
    });
    expect(controller.getText(activeId ?? '')).toBe('# 计划');
    expect(setContext).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'workspace',
        workspacePath: 'C:\\Notes',
        filePath: 'C:\\Notes\\计划.md',
      }),
    );
    expect(setTitle).toHaveBeenCalledWith('计划.md');
  });

  it('resets old tabs when replacing the current workspace content', async () => {
    const { controller, documentStore, fake, deps } = createHarness();
    seedDocument(controller, documentStore, {
      id: 'old',
      filePath: 'C:\\Old\\old.md',
      title: 'old.md',
    });
    fake.read.mockResolvedValueOnce({
      filePath: 'C:\\Other\\new.md',
      text: '# New',
      encoding: 'utf8',
      eol: 'lf',
      version: 'v2',
      mtimeMs: 20,
    });

    const result = await openTargetInThisWindow(
      { kind: 'file', path: 'C:\\Other\\new.md' },
      { ...WELCOME_CONTEXT, workspacePath: 'C:\\Other', allowedRoots: ['C:\\Other'] },
      deps,
      { replace: true },
    );

    expect(result).toMatchObject({ status: 'opened' });
    expect(controller.docs.has('old')).toBe(false);
    expect(documentStore.getState().tabOrder).toHaveLength(1);
    expect(documentStore.getState().docs['old']).toBeUndefined();
    expect(fake.addProject).toHaveBeenCalledWith({ folderPath: 'C:\\Other' });
  });

  it('drops stale tabs from a previous workspace when the context changed', async () => {
    const { controller, documentStore, fake, deps } = createHarness();
    seedDocument(controller, documentStore, {
      id: 'old',
      filePath: 'C:\\Old\\old.md',
      title: 'old.md',
    });
    fake.read.mockResolvedValueOnce({
      filePath: 'C:\\Other\\new.md',
      text: '# New',
      encoding: 'utf8',
      eol: 'lf',
      version: 'v1',
      mtimeMs: 20,
    });

    await openTargetInThisWindow(
      { kind: 'file', path: 'C:\\Other\\new.md' },
      { ...WELCOME_CONTEXT, workspacePath: 'C:\\Other', allowedRoots: ['C:\\Other'] },
      deps,
    );

    expect(controller.docs.has('old')).toBe(false);
    expect(documentStore.getState().tabOrder).toHaveLength(1);
  });

  it('replaces the sole document in a single-file window without adding a project', async () => {
    const { controller, documentStore, fake, deps, setContext } = createHarness();
    seedDocument(controller, documentStore, {
      id: 'old',
      filePath: 'C:\\Notes\\old.md',
      title: 'old.md',
    });
    fake.read.mockResolvedValueOnce({
      filePath: 'C:\\Docs\\next.md',
      text: '# Next',
      encoding: 'utf8',
      eol: 'lf',
      version: 'v3',
      mtimeMs: 30,
    });

    const result = await openTargetInThisWindow(
      { kind: 'file', path: 'C:\\Docs\\next.md' },
      SINGLE_FILE_CONTEXT,
      deps,
    );

    expect(result).toMatchObject({ status: 'opened' });
    expect(fake.addProject).not.toHaveBeenCalled();
    expect(controller.docs.has('old')).toBe(false);
    expect(documentStore.getState().tabOrder).toHaveLength(1);
    const active = documentStore.getState().getActive();
    expect(active).toMatchObject({
      kind: 'file',
      filePath: 'C:\\Docs\\next.md',
      title: 'next.md',
    });
    expect(setContext).toHaveBeenCalledWith({
      windowId: 'window-2',
      kind: 'single-file',
      workspacePath: null,
      filePath: 'C:\\Docs\\next.md',
      allowedRoots: ['C:\\Docs'],
    });
  });

  it('keeps the welcome state and returns a localized error when reading fails', async () => {
    const { controller, documentStore, fake, deps, setContext, setTitle } = createHarness();
    fake.read.mockRejectedValueOnce(new AppError('FILE_NOT_FOUND', { path: 'C:\\Missing\\a.md' }));

    const result = await openTargetInThisWindow(
      { kind: 'file', path: 'C:\\Missing\\a.md' },
      WELCOME_CONTEXT,
      deps,
    );

    expect(result).toEqual({
      status: 'failed',
      error: { code: 'FILE_NOT_FOUND', params: { path: 'C:\\Missing\\a.md' } },
    });
    expect(controller.docs.size).toBe(0);
    expect(documentStore.getState()).toMatchObject({ docs: {}, tabOrder: [], activeId: null });
    expect(setContext).not.toHaveBeenCalled();
    expect(setTitle).not.toHaveBeenCalled();
    expect(fake.syncDocuments).toHaveBeenLastCalledWith({
      filePaths: [],
      activeFilePath: null,
      hasLocalDocuments: false,
      initialState: true,
    });
  });

  it('focuses the existing session when file.read reports FILE_ALREADY_OPEN', async () => {
    const { controller, documentStore, fake, deps } = createHarness();
    fake.read.mockRejectedValueOnce(new AppError('FILE_ALREADY_OPEN', { path: 'C:\\Notes\\a.md' }));

    const result = await openTargetInThisWindow(
      { kind: 'file', path: 'C:\\Notes\\a.md' },
      WORKSPACE_CONTEXT,
      deps,
    );

    expect(result).toEqual({ status: 'focused', filePath: 'C:\\Notes\\a.md' });
    expect(fake.openTarget).toHaveBeenCalledWith({
      target: { kind: 'file', path: 'C:\\Notes\\a.md' },
    });
    expect(controller.docs.size).toBe(0);
    expect(documentStore.getState().tabOrder).toHaveLength(0);
  });

  it('focuses an already open local tab instead of reading it again', async () => {
    const { controller, documentStore, fake, deps } = createHarness();
    seedDocument(controller, documentStore, {
      id: 'open-tab',
      filePath: 'C:\\Notes\\计划.md',
      title: '计划.md',
    });
    documentStore.getState().addDocument({
      id: 'second-tab',
      kind: 'untitled',
      filePath: null,
      title: 'untitled',
      dirty: false,
      baselineVersion: null,
      encoding: 'utf8',
      eol: 'lf',
      mode: 'edit',
      conflict: null,
      missing: false,
    });

    const result = await openTargetInThisWindow(
      { kind: 'file', path: 'C:\\notes\\计划.MD' },
      WORKSPACE_CONTEXT,
      deps,
    );

    expect(result).toEqual({
      status: 'focused',
      docId: 'open-tab',
      filePath: 'C:\\notes\\计划.MD',
    });
    expect(fake.read).not.toHaveBeenCalled();
    expect(documentStore.getState().activeId).toBe('open-tab');
  });
});

describe('untitled creation and save synchronization', () => {
  it('reports an untitled document to main immediately so the window is not treated as empty', async () => {
    const { controller, documentStore, fake, deps, setContext } = createHarness();
    const welcomeSingleFile: WindowContext = {
      windowId: 'window-2',
      kind: 'single-file',
      workspacePath: null,
      filePath: null,
      allowedRoots: [],
    };

    const docId = await createUntitledDocument(welcomeSingleFile, deps, '未命名文档');

    expect(documentStore.getState().docs[docId]).toMatchObject({
      kind: 'untitled',
      filePath: null,
      title: '未命名文档',
    });
    expect(controller.docs.has(docId)).toBe(true);
    expect(fake.syncDocuments).toHaveBeenCalledWith({
      filePaths: [],
      activeFilePath: null,
      hasLocalDocuments: true,
    });
    expect(setContext).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'single-file', filePath: null }),
    );
  });

  it('syncs the background tab as active before file.save and restores the real active tab afterwards', async () => {
    const { controller, documentStore, fake, deps } = createHarness();
    seedDocument(controller, documentStore, {
      id: 'active',
      filePath: 'C:\\Notes\\active.md',
      title: 'active.md',
    });
    seedDocument(controller, documentStore, {
      id: 'background',
      filePath: 'C:\\Notes\\background.md',
      title: 'background.md',
      dirty: true,
    });
    documentStore.getState().activate('active');
    documentStore.getState().activate('background');
    // 重新激活 active，使 background 成为后台脏标签。
    documentStore.getState().activate('active');
    fake.save.mockResolvedValueOnce({ status: 'saved', version: 'v2', mtimeMs: 2 });

    await expect(saveDocumentInWindow('background', deps)).resolves.toBe(true);

    expect(fake.syncRequests[0]).toMatchObject({
      activeFilePath: 'C:\\Notes\\background.md',
      hasLocalDocuments: true,
    });
    expect(fake.syncRequests.at(-1)).toMatchObject({
      activeFilePath: 'C:\\Notes\\active.md',
      hasLocalDocuments: true,
    });
    expect(fake.save).toHaveBeenCalledWith(
      expect.objectContaining({
        filePath: 'C:\\Notes\\background.md',
        baseline: { exists: true, version: 'old-version' },
      }),
    );
    expect(documentStore.getState().docs['background']).toMatchObject({
      dirty: false,
      baselineVersion: 'v2',
    });
  });

  it('saveAs marks sourceFilePath null then allows a subsequent file.save of the saved document', async () => {
    const { controller, documentStore, fake, deps } = createHarness();
    const welcomeSingleFile: WindowContext = {
      windowId: 'window-2',
      kind: 'single-file',
      workspacePath: null,
      filePath: null,
      allowedRoots: [],
    };
    const docId = await createUntitledDocument(welcomeSingleFile, deps, '未命名文档');
    documentStore.getState().updateDocument(docId, { dirty: true });
    controller.createDocument(docId, 'untitled body');
    fake.saveFile.mockResolvedValueOnce({ canceled: false, path: 'C:\\Docs\\saved.md' });
    fake.saveAs.mockResolvedValueOnce({ status: 'saved', version: 'v-saved', mtimeMs: 5 });

    await expect(saveDocumentInWindow(docId, deps)).resolves.toBe(true);

    expect(fake.saveAs).toHaveBeenCalledWith({
      filePath: 'C:\\Docs\\saved.md',
      text: 'untitled body',
      encoding: 'utf8',
      eol: 'lf',
      sourceFilePath: null,
    });
    expect(documentStore.getState().docs[docId]).toMatchObject({
      kind: 'file',
      filePath: 'C:\\Docs\\saved.md',
      title: 'saved.md',
      dirty: false,
      baselineVersion: 'v-saved',
    });
    expect(fake.syncDocuments).toHaveBeenLastCalledWith(
      expect.objectContaining({
        filePaths: ['C:\\Docs\\saved.md'],
        activeFilePath: 'C:\\Docs\\saved.md',
        hasLocalDocuments: true,
      }),
    );

    fake.save.mockResolvedValueOnce({ status: 'saved', version: 'v-next', mtimeMs: 6 });
    await expect(saveDocumentInWindow(docId, deps)).resolves.toBe(true);
    expect(fake.save).toHaveBeenCalledWith(
      expect.objectContaining({
        filePath: 'C:\\Docs\\saved.md',
        baseline: { exists: true, version: 'v-saved' },
      }),
    );
    expect(fake.saveAs).toHaveBeenCalledTimes(1);
  });
});

describe('document close and reset helpers', () => {
  it('closes one document from both the controller and document store', () => {
    const { controller, documentStore, deps } = createHarness();
    seedDocument(controller, documentStore, { id: 'doc-1' });
    seedDocument(controller, documentStore, { id: 'doc-2', filePath: 'C:\\Notes\\b.md' });

    closeDocumentInWindow('doc-2', deps);

    expect(controller.docs.has('doc-2')).toBe(false);
    expect(documentStore.getState().docs['doc-2']).toBeUndefined();
    expect(documentStore.getState().tabOrder).toEqual(['doc-1']);
  });

  it('resets every document in the controller and store', () => {
    const { controller, documentStore } = createHarness();
    seedDocument(controller, documentStore, { id: 'doc-1' });
    seedDocument(controller, documentStore, { id: 'doc-2', filePath: 'C:\\Notes\\b.md' });

    resetWindowDocuments(controller, documentStore);

    expect(controller.docs.size).toBe(0);
    expect(documentStore.getState()).toMatchObject({ docs: {}, tabOrder: [], activeId: null });
  });
});
