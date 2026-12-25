import { describe, expect, it, vi } from 'vitest';
import {
  saveDocument,
  type SaveDocumentApi,
  type SaveDocumentController,
  type SaveDocumentDeps,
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
    conflict: null,
    missing: false,
    ...overrides,
  };
}

function createFakeApi() {
  const save = vi.fn(async (): Promise<Awaited<ReturnType<SaveDocumentApi['file']['save']>>> => ({
    status: 'saved',
    version: 'v2',
    mtimeMs: 2,
  }));
  const saveAs = vi.fn(
    async (): Promise<Awaited<ReturnType<SaveDocumentApi['file']['saveAs']>>> => ({
      status: 'saved',
      version: 'v2',
      mtimeMs: 2,
    }),
  );
  const saveFile = vi.fn<SaveDocumentApi['dialog']['saveFile']>(async () => ({ canceled: true }));
  const clearDraft = vi.fn(async (_id: string) => ({ cleared: true }));
  const api: SaveDocumentApi = {
    file: { save, saveAs },
    dialog: { saveFile },
    recovery: { clearDraft },
  };
  return { api, save, saveAs, saveFile, clearDraft };
}

function createHarness(
  metaOverrides: Partial<DocumentMeta> = {},
  options: { text?: string; confirmResult?: boolean } = {},
) {
  const meta = createMeta(metaOverrides);
  const store = createDocumentStore();
  store.getState().addDocument(meta);
  const text = options.text ?? 'local edit';
  const controller: SaveDocumentController & { getText: ReturnType<typeof vi.fn> } = {
    getText: vi.fn((docId: string) => (docId === meta.id ? text : '')),
  };
  const requestOverwriteConfirm = vi.fn(async () => options.confirmResult ?? true);
  const fake = createFakeApi();
  const deps: SaveDocumentDeps = {
    api: fake.api,
    store,
    controller,
    requestOverwriteConfirm,
  };
  return { store, controller, requestOverwriteConfirm, deps, meta, ...fake };
}

describe('saveDocument', () => {
  it('saves an existing file, updates baseline and dirty state, and clears the recovery draft', async () => {
    const harness = createHarness();
    harness.save.mockResolvedValueOnce({ status: 'saved', version: 'v2', mtimeMs: 20 });

    const result = await saveDocument('doc-1', harness.deps);

    expect(result).toEqual({ status: 'saved' });
    expect(harness.save).toHaveBeenCalledWith({
      filePath: 'C:\\Notes\\a.md',
      text: 'local edit',
      encoding: 'utf8',
      eol: 'lf',
      baseline: { exists: true, version: 'v1' },
    });
    expect(harness.requestOverwriteConfirm).not.toHaveBeenCalled();
    expect(harness.store.getState().docs['doc-1']).toMatchObject({
      baselineVersion: 'v2',
      dirty: false,
      conflict: null,
      missing: false,
    });
    expect(harness.clearDraft).toHaveBeenCalledWith('doc-1');
  });

  it('keeps the document dirty and records conflict metadata when disk changed', async () => {
    const harness = createHarness();
    harness.save.mockResolvedValueOnce({
      status: 'conflict',
      currentVersion: 'v-disk',
      currentMtimeMs: 30,
    });

    const result = await saveDocument('doc-1', harness.deps);

    expect(result).toEqual({ status: 'conflict' });
    expect(harness.store.getState().docs['doc-1']).toMatchObject({
      dirty: true,
      baselineVersion: 'v1',
      conflict: { currentVersion: 'v-disk', keepMine: false },
      missing: false,
    });
    expect(harness.clearDraft).not.toHaveBeenCalled();
  });

  it('reports missing without recreating or overwriting the deleted file', async () => {
    const harness = createHarness();
    harness.save.mockResolvedValueOnce({ status: 'missing' });

    const result = await saveDocument('doc-1', harness.deps);

    expect(result).toEqual({ status: 'missing' });
    expect(harness.save).toHaveBeenCalledWith({
      filePath: 'C:\\Notes\\a.md',
      text: 'local edit',
      encoding: 'utf8',
      eol: 'lf',
      baseline: { exists: true, version: 'v1' },
    });
    expect(harness.store.getState().docs['doc-1']).toMatchObject({
      dirty: true,
      missing: true,
      baselineVersion: 'v1',
    });
    expect(harness.clearDraft).not.toHaveBeenCalled();
  });

  it('fails Save As to an already open path without marking the document clean', async () => {
    const harness = createHarness(
      { kind: 'untitled', filePath: null, title: '未命名文档', baselineVersion: null },
      { text: 'untitled body' },
    );
    const destination = 'C:\\Notes\\open.md';
    harness.saveFile.mockResolvedValueOnce({ canceled: false, path: destination });
    harness.saveAs.mockRejectedValueOnce(new AppError('FILE_ALREADY_OPEN', { path: destination }));

    const result = await saveDocument('doc-1', harness.deps);

    expect(result).toEqual({
      status: 'failed',
      error: { code: 'FILE_ALREADY_OPEN', params: { path: destination } },
    });
    expect(harness.saveAs).toHaveBeenCalledWith({
      filePath: destination,
      text: 'untitled body',
      encoding: 'utf8',
      eol: 'lf',
      sourceFilePath: null,
    });
    expect(harness.store.getState().docs['doc-1']).toMatchObject({
      kind: 'untitled',
      filePath: null,
      title: '未命名文档',
      dirty: true,
      baselineVersion: null,
      conflict: null,
      missing: false,
    });
    expect(harness.clearDraft).not.toHaveBeenCalled();
  });

  it('returns cancelled when the Save As dialog is cancelled', async () => {
    const harness = createHarness(
      { kind: 'untitled', filePath: null, title: '未命名文档', baselineVersion: null },
      { text: 'untitled body' },
    );
    harness.saveFile.mockResolvedValueOnce({ canceled: true });

    const result = await saveDocument('doc-1', harness.deps);

    expect(result).toEqual({ status: 'cancelled' });
    expect(harness.saveFile).toHaveBeenCalledWith({ suggestedName: '未命名文档.md' });
    expect(harness.saveAs).not.toHaveBeenCalled();
    expect(harness.store.getState().docs['doc-1']).toMatchObject({
      kind: 'untitled',
      filePath: null,
      dirty: true,
    });
    expect(harness.clearDraft).not.toHaveBeenCalled();
  });

  it('Save As for an existing file rebinds the document to the picked path', async () => {
    const harness = createHarness();
    const destination = 'C:\\Docs\\renamed.md';
    harness.saveFile.mockResolvedValueOnce({ canceled: false, path: destination });
    harness.saveAs.mockResolvedValueOnce({ status: 'saved', version: 'v-new', mtimeMs: 40 });

    const result = await saveDocument('doc-1', harness.deps, { saveAs: true });

    expect(result).toEqual({ status: 'saved' });
    expect(harness.saveFile).toHaveBeenCalledWith({ defaultPath: 'C:\\Notes\\a.md' });
    expect(harness.saveAs).toHaveBeenCalledWith({
      filePath: destination,
      text: 'local edit',
      encoding: 'utf8',
      eol: 'lf',
      sourceFilePath: 'C:\\Notes\\a.md',
    });
    expect(harness.store.getState().docs['doc-1']).toMatchObject({
      kind: 'file',
      filePath: destination,
      title: 'renamed.md',
      baselineVersion: 'v-new',
      dirty: false,
      conflict: null,
      missing: false,
    });
    expect(harness.clearDraft).toHaveBeenCalledWith('doc-1');
  });

  it('serializes overlapping saves of the same document and resolves both as saved without conflict', async () => {
    const harness = createHarness();
    let resolveSave:
      ((value: Awaited<ReturnType<SaveDocumentApi['file']['save']>>) => void) | undefined;
    harness.save.mockImplementationOnce(
      () =>
        new Promise<Awaited<ReturnType<SaveDocumentApi['file']['save']>>>((resolve) => {
          resolveSave = resolve;
        }),
    );

    const first = saveDocument('doc-1', harness.deps);
    const second = saveDocument('doc-1', harness.deps);
    expect(second).toBe(first);
    expect(harness.save).toHaveBeenCalledTimes(1);

    resolveSave?.({ status: 'saved', version: 'v2', mtimeMs: 20 });
    await expect(Promise.all([first, second])).resolves.toEqual([
      { status: 'saved' },
      { status: 'saved' },
    ]);

    expect(harness.save).toHaveBeenCalledTimes(1);
    expect(harness.store.getState().docs['doc-1']).toMatchObject({
      baselineVersion: 'v2',
      dirty: false,
      conflict: null,
      missing: false,
    });
    expect(harness.clearDraft).toHaveBeenCalledWith('doc-1');

    // 保存完成后允许下一次保存，并使用更新后的基线
    harness.save.mockResolvedValueOnce({ status: 'saved', version: 'v3', mtimeMs: 21 });
    const third = await saveDocument('doc-1', harness.deps);
    expect(third).toEqual({ status: 'saved' });
    expect(harness.save).toHaveBeenLastCalledWith(
      expect.objectContaining({ baseline: { exists: true, version: 'v2' } }),
    );
  });

  it('returns failed and keeps dirty state when file.save rejects', async () => {
    const harness = createHarness();
    harness.save.mockRejectedValueOnce(new AppError('SAVE_FAILED', { path: 'C:\\Notes\\a.md' }));

    const result = await saveDocument('doc-1', harness.deps);

    expect(result).toEqual({
      status: 'failed',
      error: { code: 'SAVE_FAILED', params: { path: 'C:\\Notes\\a.md' } },
    });
    expect(harness.store.getState().docs['doc-1']).toMatchObject({
      dirty: true,
      baselineVersion: 'v1',
      conflict: null,
      missing: false,
    });
    expect(harness.clearDraft).not.toHaveBeenCalled();
  });
});
