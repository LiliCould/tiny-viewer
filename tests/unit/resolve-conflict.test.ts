import { describe, expect, it, vi } from 'vitest';
import {
  resolveConflict,
  type ResolveConflictApi,
  type ResolveConflictController,
} from '../../src/renderer/features/documents/resolveConflict';
import {
  saveDocument,
  type SaveDocumentApi,
} from '../../src/renderer/features/documents/saveDocument';
import { createDocumentStore, type DocumentMeta } from '../../src/renderer/stores/documentStore';
import { AppError } from '../../src/shared/errors';

function createMeta(overrides: Partial<DocumentMeta> = {}): DocumentMeta {
  return {
    id: 'doc-1',
    kind: 'file',
    filePath: 'C:\\Notes\\a.md',
    title: 'a.md',
    dirty: true,
    baselineVersion: 'v1',
    encoding: 'utf8',
    eol: 'lf',
    mode: 'edit',
    conflict: { currentVersion: 'v-disk', keepMine: false },
    missing: false,
    ...overrides,
  };
}

function createController(initialText: string) {
  const texts = new Map<string, string>([['doc-1', initialText]]);
  const replaceText = vi.fn(
    (docId: string, text: string, _options?: { suppressDirty?: boolean }): void => {
      texts.set(docId, text);
    },
  );
  const resetText = vi.fn((docId: string, text: string): void => {
    texts.set(docId, text);
  });
  const controller = {
    texts,
    replaceText,
    resetText,
    getText: (docId: string): string => texts.get(docId) ?? '',
  };
  return controller;
}

function createFakeApi() {
  const read = vi.fn<ResolveConflictApi['file']['read']>();
  const save = vi.fn(async () => ({
    status: 'saved' as const,
    version: 'v-new',
    mtimeMs: 9,
  }));
  const saveAs = vi.fn(async () => ({
    status: 'saved' as const,
    version: 'v-new',
    mtimeMs: 9,
  }));
  const saveFile = vi.fn<SaveDocumentApi['dialog']['saveFile']>(async () => ({
    canceled: true,
  }));
  const clearDraft = vi.fn(async (_id: string) => ({ cleared: true }));
  const api = {
    file: { read, save, saveAs },
    dialog: { saveFile },
    recovery: { clearDraft },
  };
  return { api, read, save, saveAs, saveFile, clearDraft };
}

function createHarness() {
  const meta = createMeta();
  const store = createDocumentStore();
  store.getState().addDocument(meta);
  const controller = createController('mine');
  const fake = createFakeApi();
  const requestOverwriteConfirm = vi.fn(async () => true);
  return { sideStore: store, controller, fake, requestOverwriteConfirm, meta };
}

describe('resolveConflict', () => {
  it('load-disk reloads disk content silently, updates baseline and clears the draft', async () => {
    const harness = createHarness();
    harness.fake.read.mockResolvedValueOnce({
      filePath: 'C:\\Notes\\a.md',
      text: '# disk content',
      encoding: 'utf16le',
      eol: 'crlf',
      version: 'v2',
      mtimeMs: 22,
    });

    const result = await resolveConflict('doc-1', 'load-disk', {
      api: harness.fake.api,
      store: harness.sideStore,
      controller: harness.controller,
    });

    expect(result).toEqual({ status: 'resolved' });
    expect(harness.fake.read).toHaveBeenCalledWith({ filePath: 'C:\\Notes\\a.md' });
    expect(harness.controller.getText('doc-1')).toBe('# disk content');
    // 真实控制器有 resetText（重建 EditorState 清空撤销栈）；替身同时暴露时优先调用它
    expect(harness.controller.resetText).toHaveBeenCalledWith('doc-1', '# disk content');
    expect(harness.sideStore.getState().docs['doc-1']).toMatchObject({
      baselineVersion: 'v2',
      encoding: 'utf16le',
      eol: 'crlf',
      dirty: false,
      conflict: null,
      missing: false,
    });
    expect(harness.fake.clearDraft).toHaveBeenCalledWith('doc-1');
    expect(harness.fake.save).not.toHaveBeenCalled();
  });

  it('falls back to silent replaceText when no resetText is available', async () => {
    const harness = createHarness();
    harness.fake.read.mockResolvedValueOnce({
      filePath: 'C:\\Notes\\a.md',
      text: 'disk fallback',
      encoding: 'utf8',
      eol: 'lf',
      version: 'v3',
      mtimeMs: 23,
    });
    const controllerWithoutReset: ResolveConflictController = {
      replaceText: harness.controller.replaceText,
    };

    await resolveConflict('doc-1', 'load-disk', {
      api: harness.fake.api,
      store: harness.sideStore,
      controller: controllerWithoutReset,
    });

    expect(harness.controller.replaceText).toHaveBeenCalledWith('doc-1', 'disk fallback', {
      suppressDirty: true,
    });
    expect(harness.sideStore.getState().docs['doc-1']?.dirty).toBe(false);
  });

  it('keeps local changes for keep-mine without touching disk and requires overwrite confirmation on next save', async () => {
    const harness = createHarness();

    const keepResult = await resolveConflict('doc-1', 'keep-mine', {
      api: harness.fake.api,
      store: harness.sideStore,
      controller: harness.controller,
    });

    expect(keepResult).toEqual({ status: 'resolved' });
    expect(harness.fake.read).not.toHaveBeenCalled();
    expect(harness.fake.save).not.toHaveBeenCalled();
    expect(harness.controller.getText('doc-1')).toBe('mine');
    expect(harness.sideStore.getState().docs['doc-1']).toMatchObject({
      dirty: true,
      baselineVersion: 'v1',
      conflict: { currentVersion: 'v-disk', keepMine: true },
    });

    harness.requestOverwriteConfirm.mockResolvedValueOnce(false);
    const cancelledSave = await saveDocument('doc-1', {
      api: harness.fake.api,
      store: harness.sideStore,
      controller: harness.controller,
      requestOverwriteConfirm: harness.requestOverwriteConfirm,
    });

    expect(cancelledSave).toEqual({ status: 'cancelled' });
    expect(harness.requestOverwriteConfirm).toHaveBeenCalledWith('C:\\Notes\\a.md');
    expect(harness.fake.save).not.toHaveBeenCalled();
    expect(harness.sideStore.getState().docs['doc-1']).toMatchObject({
      dirty: true,
      conflict: { currentVersion: 'v-disk', keepMine: true },
    });

    harness.requestOverwriteConfirm.mockResolvedValueOnce(true);
    harness.fake.save.mockResolvedValueOnce({ status: 'saved', version: 'v-new', mtimeMs: 9 });

    const saved = await saveDocument('doc-1', {
      api: harness.fake.api,
      store: harness.sideStore,
      controller: harness.controller,
      requestOverwriteConfirm: harness.requestOverwriteConfirm,
    });

    expect(saved).toEqual({ status: 'saved' });
    expect(harness.fake.save).toHaveBeenCalledWith(
      expect.objectContaining({
        filePath: 'C:\\Notes\\a.md',
        baseline: { exists: true, version: 'v1' },
        overwrite: true,
      }),
    );
    expect(harness.sideStore.getState().docs['doc-1']).toMatchObject({
      dirty: false,
      baselineVersion: 'v-new',
      conflict: null,
    });
    expect(harness.fake.clearDraft).toHaveBeenCalledWith('doc-1');
  });

  it('keeps conflict state when reading disk fails during load-disk', async () => {
    const harness = createHarness();
    harness.fake.read.mockRejectedValueOnce(
      new AppError('READ_FAILED', { path: 'C:\\Notes\\a.md' }),
    );

    const result = await resolveConflict('doc-1', 'load-disk', {
      api: harness.fake.api,
      store: harness.sideStore,
      controller: harness.controller,
    });

    expect(result).toEqual({
      status: 'failed',
      error: { code: 'READ_FAILED', params: { path: 'C:\\Notes\\a.md' } },
    });
    expect(harness.controller.getText('doc-1')).toBe('mine');
    expect(harness.sideStore.getState().docs['doc-1']).toMatchObject({
      dirty: true,
      conflict: { currentVersion: 'v-disk', keepMine: false },
    });
    expect(harness.fake.clearDraft).not.toHaveBeenCalled();
  });
});
