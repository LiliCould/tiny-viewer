import { describe, expect, it, vi } from 'vitest';
import {
  buildRestoredDocument,
  recoveryStateLabelKey,
  restoreDraftInWindow,
  type RestoreDraftInWindowDeps,
} from '../../src/renderer/features/recovery/recoveryFlow';
import { createDocumentStore } from '../../src/renderer/stores/documentStore';
import { RECOVERY_SCHEMA_VERSION } from '../../src/shared/constants/storage';
import { AppError } from '../../src/shared/errors';
import type { RecoveryDraft, RecoveryState } from '../../src/shared/schemas/recovery';
import type { WindowContext } from '../../src/shared/types';
import enUsCommon from '../../src/locales/en-US/common.json';
import zhCnCommon from '../../src/locales/zh-CN/common.json';

function makeDraft(overrides: Partial<RecoveryDraft> = {}): RecoveryDraft {
  return {
    schemaVersion: RECOVERY_SCHEMA_VERSION,
    id: 'draft-1',
    filePath: 'C:\\Notes\\计划.md',
    title: '计划.md',
    text: '# 草稿\n\n正文',
    encoding: 'utf16le',
    eol: 'crlf',
    baselineVersion: 'hash-1',
    updatedAt: 1_000,
    ...overrides,
  };
}

function readNestedKey(resource: Record<string, unknown>, key: string): unknown {
  let current: unknown = resource;
  for (const segment of key.split('.')) {
    if (typeof current !== 'object' || current === null || Array.isArray(current)) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

describe('buildRestoredDocument', () => {
  it('builds a dirty untitled document from an unsaved draft', () => {
    const draft = makeDraft({ filePath: null, baselineVersion: null, title: '未命名草稿' });

    const result = buildRestoredDocument(draft, 'unsaved');

    expect(result.text).toBe(draft.text);
    expect(result.meta).toEqual({
      id: draft.id,
      kind: 'untitled',
      filePath: null,
      title: '未命名草稿',
      dirty: true,
      baselineVersion: null,
      encoding: 'utf16le',
      eol: 'crlf',
      mode: 'edit',
      conflict: null,
      missing: false,
    });
  });

  it('keeps dirty true and no conflict when the disk matches the draft baseline', () => {
    const draft = makeDraft();

    const result = buildRestoredDocument(draft, 'normal-dirty');

    expect(result.meta).toEqual({
      id: 'draft-1',
      kind: 'file',
      filePath: 'C:\\Notes\\计划.md',
      title: '计划.md',
      dirty: true,
      baselineVersion: 'hash-1',
      encoding: 'utf16le',
      eol: 'crlf',
      mode: 'edit',
      conflict: null,
      missing: false,
    });
  });

  it('restores conflict state with the current disk version while staying dirty', () => {
    const draft = makeDraft();

    const withVersion = buildRestoredDocument(draft, 'conflict', 'hash-2');
    expect(withVersion.meta.dirty).toBe(true);
    expect(withVersion.meta.missing).toBe(false);
    expect(withVersion.meta.conflict).toEqual({ currentVersion: 'hash-2', keepMine: false });

    const withoutVersion = buildRestoredDocument(draft, 'conflict');
    expect(withoutVersion.meta.conflict).toEqual({ currentVersion: '', keepMine: false });
  });

  it('restores missing state as dirty without conflict metadata', () => {
    const draft = makeDraft({ baselineVersion: null });

    const result = buildRestoredDocument(draft, 'missing');

    expect(result.meta.dirty).toBe(true);
    expect(result.meta.missing).toBe(true);
    expect(result.meta.conflict).toBeNull();
    expect(result.meta.baselineVersion).toBeNull();
    expect(result.meta.kind).toBe('file');
  });
});

describe('recoveryStateLabelKey', () => {
  const states: RecoveryState[] = ['unsaved', 'normal-dirty', 'conflict', 'missing'];
  const expectedKeys: Record<RecoveryState, string> = {
    unsaved: 'recovery.state.unsaved',
    'normal-dirty': 'recovery.state.normalDirty',
    conflict: 'recovery.state.conflict',
    missing: 'recovery.state.missing',
  };

  it('maps every state to a static key present in both locales', () => {
    for (const state of states) {
      const key = recoveryStateLabelKey(state);
      expect(key).toBe(expectedKeys[state]);
      expect(typeof readNestedKey(zhCnCommon, key)).toBe('string');
      expect(typeof readNestedKey(enUsCommon, key)).toBe('string');
    }
  });
});

interface RestoreHarnessOptions {
  draft?: RecoveryDraft;
  state?: RecoveryState;
  currentVersion?: string;
  context?: WindowContext;
  now?: number;
  loadError?: Error;
}

function createRestoreHarness(options: RestoreHarnessOptions = {}) {
  const draft = options.draft ?? makeDraft();
  const context: WindowContext = options.context ?? {
    windowId: 'window-1',
    kind: 'workspace',
    workspacePath: 'C:\\Notes',
    filePath: null,
    allowedRoots: ['C:\\Notes'],
  };
  const order: string[] = [];
  const texts = new Map<string, string>();
  const controller = {
    createDocument: vi.fn((docId: string, text: string) => {
      order.push(`create:${docId}`);
      texts.set(docId, text);
    }),
    destroyDocument: vi.fn((docId: string) => {
      order.push(`destroy:${docId}`);
      texts.delete(docId);
    }),
    getText: vi.fn((docId: string) => texts.get(docId) ?? ''),
  };
  const documentStore = createDocumentStore();
  const load = vi.fn(async ({ id }: { id: string }) => {
    order.push('load');
    if (id !== draft.id) {
      throw new AppError('RECOVERY_INVALID');
    }
    if (options.loadError) {
      throw options.loadError;
    }
    return {
      draft,
      state: options.state ?? 'normal-dirty',
      ...(options.currentVersion === undefined ? {} : { currentVersion: options.currentVersion }),
    };
  });
  const writeDraft = vi.fn(async (next: RecoveryDraft) => {
    order.push('writeDraft');
    expect(next).toBeDefined();
    return { written: true };
  });
  const syncDocuments = vi.fn(async () => {
    order.push('sync');
    return { synced: true };
  });
  const getContext = vi.fn(async () => context);
  const setContext = vi.fn();
  const setTitle = vi.fn();

  const deps: RestoreDraftInWindowDeps = {
    api: {
      recovery: { load, writeDraft },
      window: { getContext, syncDocuments },
    },
    controller,
    documentStore,
    setContext,
    setTitle,
    now: () => options.now ?? 2_000,
  };
  return {
    deps,
    draft,
    context,
    order,
    controller,
    documentStore,
    load,
    writeDraft,
    syncDocuments,
    getContext,
    setContext,
    setTitle,
  };
}

describe('restoreDraftInWindow', () => {
  it('restores a file draft, overwrites the same draft id atomically before syncing, and binds context', async () => {
    const harness = createRestoreHarness({
      state: 'conflict',
      currentVersion: 'hash-2',
    });

    const result = await restoreDraftInWindow('draft-1', harness.deps);

    expect(result).toEqual({ status: 'restored', docId: 'draft-1' });
    expect(harness.controller.createDocument).toHaveBeenCalledWith('draft-1', harness.draft.text);
    const meta = harness.documentStore.getState().docs['draft-1'];
    expect(meta).toMatchObject({
      id: 'draft-1',
      kind: 'file',
      filePath: 'C:\\Notes\\计划.md',
      dirty: true,
      baselineVersion: 'hash-1',
      conflict: { currentVersion: 'hash-2', keepMine: false },
      missing: false,
    });
    expect(harness.documentStore.getState().activeId).toBe('draft-1');

    expect(harness.writeDraft).toHaveBeenCalledTimes(1);
    expect(harness.writeDraft).toHaveBeenCalledWith({
      ...harness.draft,
      updatedAt: 2_000,
    });
    expect(harness.syncDocuments).toHaveBeenCalledWith({
      filePaths: ['C:\\Notes\\计划.md'],
      activeFilePath: 'C:\\Notes\\计划.md',
      hasLocalDocuments: true,
    });
    expect(harness.setContext).toHaveBeenCalledWith({
      windowId: 'window-1',
      kind: 'workspace',
      workspacePath: 'C:\\Notes',
      filePath: 'C:\\Notes\\计划.md',
      allowedRoots: ['C:\\Notes'],
    });
    expect(harness.setTitle).toHaveBeenCalledWith('计划.md');

    // 顺序保证：加载后立即覆盖同一 id 草稿，再同步窗口/占用文件，期间不删除草稿。
    expect(harness.order.indexOf('load')).toBeLessThan(harness.order.indexOf('create:draft-1'));
    expect(harness.order.indexOf('create:draft-1')).toBeLessThan(
      harness.order.indexOf('writeDraft'),
    );
    expect(harness.order.indexOf('writeDraft')).toBeLessThan(harness.order.indexOf('sync'));
  });

  it('ensures a refreshed updatedAt even when the clock equals the stored timestamp', async () => {
    const harness = createRestoreHarness({ draft: makeDraft({ updatedAt: 5_000 }), now: 4_000 });

    await restoreDraftInWindow('draft-1', harness.deps);

    expect(harness.writeDraft).toHaveBeenCalledWith({
      ...harness.draft,
      updatedAt: 5_001,
    });
  });

  it('restores conflict state and missing state from freshly loaded drafts', async () => {
    const conflict = createRestoreHarness({ state: 'conflict', currentVersion: 'v-next' });
    await restoreDraftInWindow('draft-1', conflict.deps);
    expect(conflict.documentStore.getState().docs['draft-1']?.conflict).toEqual({
      currentVersion: 'v-next',
      keepMine: false,
    });
    expect(conflict.documentStore.getState().docs['draft-1']?.dirty).toBe(true);

    const missing = createRestoreHarness({
      draft: makeDraft({ id: 'draft-2' }),
      state: 'missing',
    });
    await restoreDraftInWindow('draft-2', missing.deps);
    expect(missing.documentStore.getState().docs['draft-2']).toMatchObject({
      dirty: true,
      missing: true,
      conflict: null,
    });
  });

  it('restores an untitled draft into a workspace window without file claims', async () => {
    const draft = makeDraft({
      id: 'draft-u',
      filePath: null,
      baselineVersion: null,
      title: '未保存',
    });
    const harness = createRestoreHarness({ draft, state: 'unsaved' });

    const result = await restoreDraftInWindow('draft-u', harness.deps);

    expect(result).toEqual({ status: 'restored', docId: 'draft-u' });
    expect(harness.documentStore.getState().docs['draft-u']).toMatchObject({
      kind: 'untitled',
      filePath: null,
      dirty: true,
    });
    expect(harness.syncDocuments).toHaveBeenCalledWith({
      filePaths: [],
      activeFilePath: null,
      hasLocalDocuments: true,
    });
    expect(harness.setContext).not.toHaveBeenCalled();
  });

  it('replaces existing single-file window content when restoring an untitled draft', async () => {
    const harness = createRestoreHarness({
      draft: makeDraft({ id: 'draft-new', filePath: null, baselineVersion: null }),
      state: 'unsaved',
      context: {
        windowId: 'window-single',
        kind: 'single-file',
        workspacePath: null,
        filePath: 'C:\\Notes\\old.md',
        allowedRoots: ['C:\\Notes'],
      },
    });
    harness.controller.createDocument('old-doc', 'old text');
    harness.documentStore.getState().addDocument({
      id: 'old-doc',
      kind: 'file',
      filePath: 'C:\\Notes\\old.md',
      title: 'old.md',
      dirty: true,
      baselineVersion: 'v1',
      encoding: 'utf8',
      eol: 'lf',
      mode: 'edit',
      conflict: null,
      missing: false,
    });

    const result = await restoreDraftInWindow('draft-new', harness.deps);

    expect(result).toEqual({ status: 'restored', docId: 'draft-new' });
    expect(harness.controller.destroyDocument).toHaveBeenCalledWith('old-doc');
    expect(harness.documentStore.getState().docs['old-doc']).toBeUndefined();
    expect(harness.documentStore.getState().tabOrder).toEqual(['draft-new']);
    expect(harness.setContext).toHaveBeenCalledWith({
      windowId: 'window-single',
      kind: 'single-file',
      workspacePath: null,
      filePath: null,
      allowedRoots: ['C:\\Notes'],
    });
    expect(harness.syncDocuments).toHaveBeenCalledWith({
      filePaths: [],
      activeFilePath: null,
      hasLocalDocuments: true,
    });
  });

  it('focuses an existing same-path document and keeps the draft untouched', async () => {
    const harness = createRestoreHarness();
    harness.documentStore.getState().addDocument({
      id: 'existing-doc',
      kind: 'file',
      filePath: 'C:\\Notes\\计划.md',
      title: '计划.md',
      dirty: false,
      baselineVersion: 'hash-1',
      encoding: 'utf8',
      eol: 'lf',
      mode: 'edit',
      conflict: null,
      missing: false,
    });
    harness.documentStore.getState().addDocument({
      id: 'other-doc',
      kind: 'untitled',
      filePath: null,
      title: '未命名',
      dirty: false,
      baselineVersion: null,
      encoding: 'utf8',
      eol: 'lf',
      mode: 'edit',
      conflict: null,
      missing: false,
    });

    const result = await restoreDraftInWindow('draft-1', harness.deps);

    expect(result).toEqual({ status: 'focused', docId: 'existing-doc' });
    expect(harness.documentStore.getState().activeId).toBe('existing-doc');
    expect(harness.writeDraft).not.toHaveBeenCalled();
    expect(harness.controller.createDocument).not.toHaveBeenCalled();
    expect(harness.syncDocuments).not.toHaveBeenCalled();
  });

  it('does not create a second editor state when the draft id is already open', async () => {
    const harness = createRestoreHarness();
    harness.controller.createDocument('draft-1', 'existing');
    harness.documentStore.getState().addDocument({
      id: 'draft-1',
      kind: 'file',
      filePath: 'C:\\Notes\\计划.md',
      title: '计划.md',
      dirty: true,
      baselineVersion: 'hash-1',
      encoding: 'utf8',
      eol: 'lf',
      mode: 'edit',
      conflict: null,
      missing: false,
    });

    const result = await restoreDraftInWindow('draft-1', harness.deps);

    expect(result).toEqual({ status: 'focused', docId: 'draft-1' });
    expect(harness.controller.createDocument).toHaveBeenCalledTimes(1);
    expect(harness.writeDraft).not.toHaveBeenCalled();
  });

  it('returns a structured error payload when loading the draft fails', async () => {
    const harness = createRestoreHarness({ loadError: new AppError('RECOVERY_INVALID') });

    const result = await restoreDraftInWindow('draft-1', harness.deps);

    expect(result).toEqual({
      status: 'failed',
      error: { code: 'RECOVERY_INVALID' },
    });
    expect(harness.documentStore.getState().tabOrder).toEqual([]);
    expect(harness.syncDocuments).toHaveBeenCalledWith({
      filePaths: [],
      activeFilePath: null,
      hasLocalDocuments: false,
      initialState: true,
    });
  });
});
