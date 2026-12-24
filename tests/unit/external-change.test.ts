import { describe, expect, it, vi } from 'vitest';
import {
  handleExternalFileChange,
  type ExternalChangeApi,
  type ExternalChangeController,
} from '../../src/renderer/features/dialogs/useExternalChange';
import { createDocumentStore, type DocumentMeta } from '../../src/renderer/stores/documentStore';

function createMeta(overrides: Partial<DocumentMeta> = {}): DocumentMeta {
  return {
    id: 'doc-1',
    kind: 'file',
    filePath: 'C:\\Notes\\a.md',
    title: 'a.md',
    dirty: false,
    baselineVersion: 'v1',
    encoding: 'utf8',
    eol: 'lf',
    conflict: null,
    missing: false,
    ...overrides,
  };
}

function createHarness(metaOverrides: Partial<DocumentMeta> = {}, text = 'local text') {
  const store = createDocumentStore();
  store.getState().addDocument(createMeta(metaOverrides));
  const texts = new Map<string, string>([['doc-1', text]]);
  const replaceText = vi.fn((docId: string, next: string) => {
    texts.set(docId, next);
  });
  const resetText = vi.fn((docId: string, next: string) => {
    texts.set(docId, next);
  });
  const controller: ExternalChangeController & {
    resetText: typeof resetText;
    replaceText: typeof replaceText;
    getText: (docId: string) => string;
  } = {
    replaceText,
    resetText,
    getText: (docId: string) => texts.get(docId) ?? '',
  };
  const checkVersion = vi.fn<ExternalChangeApi['file']['checkVersion']>();
  const read = vi.fn<ExternalChangeApi['file']['read']>();
  const logWrite = vi.fn(async () => ({ logged: true }));
  const api: ExternalChangeApi = {
    file: {
      checkVersion,
      read,
      onExternalChange: vi.fn(() => () => {}),
    },
    app: { logWrite },
  };
  const notify = vi.fn();
  return { store, controller, texts, api, checkVersion, read, logWrite, notify };
}

describe('handleExternalFileChange', () => {
  it('silently reloads a clean document when disk content changed and notifies lightly', async () => {
    const harness = createHarness();
    harness.checkVersion.mockResolvedValueOnce({ exists: true, version: 'v2', mtimeMs: 5 });
    harness.read.mockResolvedValueOnce({
      filePath: 'C:\\Notes\\a.md',
      text: 'disk v2',
      encoding: 'utf8',
      eol: 'crlf',
      version: 'v2',
      mtimeMs: 5,
    });

    await handleExternalFileChange(
      { filePath: 'C:\\Notes\\a.md', kind: 'changed' },
      {
        api: harness.api,
        store: harness.store,
        controller: harness.controller,
        notify: harness.notify,
      },
    );

    expect(harness.checkVersion).toHaveBeenCalledWith({ filePath: 'C:\\Notes\\a.md' });
    expect(harness.read).toHaveBeenCalledWith({ filePath: 'C:\\Notes\\a.md' });
    expect(harness.controller.resetText).toHaveBeenCalledWith('doc-1', 'disk v2');
    expect(harness.store.getState().docs['doc-1']).toMatchObject({
      dirty: false,
      baselineVersion: 'v2',
      encoding: 'utf8',
      eol: 'crlf',
      conflict: null,
      missing: false,
    });
    expect(harness.notify).toHaveBeenCalledWith('file.reloaded', { title: 'a.md' });
  });

  it('ignores a changed event when the checked version still matches the baseline', async () => {
    const harness = createHarness({ baselineVersion: 'v2' });
    harness.checkVersion.mockResolvedValueOnce({ exists: true, version: 'v2', mtimeMs: 5 });

    await handleExternalFileChange(
      { filePath: 'C:\\notes\\A.MD', kind: 'changed' },
      {
        api: harness.api,
        store: harness.store,
        controller: harness.controller,
        notify: harness.notify,
      },
    );

    expect(harness.checkVersion).toHaveBeenCalledWith({ filePath: 'C:\\Notes\\a.md' });
    expect(harness.read).not.toHaveBeenCalled();
    expect(harness.controller.resetText).not.toHaveBeenCalled();
    expect(harness.notify).not.toHaveBeenCalled();
  });

  it('enters conflict without reloading when a dirty document changed on disk', async () => {
    const harness = createHarness({ dirty: true }, 'my local edit');
    harness.checkVersion.mockResolvedValueOnce({ exists: true, version: 'v-disk', mtimeMs: 8 });

    await handleExternalFileChange(
      { filePath: 'C:\\Notes\\a.md', kind: 'changed' },
      {
        api: harness.api,
        store: harness.store,
        controller: harness.controller,
        notify: harness.notify,
      },
    );

    expect(harness.read).not.toHaveBeenCalled();
    expect(harness.controller.getText('doc-1')).toBe('my local edit');
    expect(harness.store.getState().docs['doc-1']).toMatchObject({
      dirty: true,
      baselineVersion: 'v1',
      conflict: { currentVersion: 'v-disk', keepMine: false },
      missing: false,
    });
    expect(harness.notify).not.toHaveBeenCalled();
  });

  it('marks missing on deleted events while keeping text, dirty state and baseline', async () => {
    const harness = createHarness({ dirty: true }, 'kept text');

    await handleExternalFileChange(
      { filePath: 'c:/notes/A.MD', kind: 'deleted' },
      {
        api: harness.api,
        store: harness.store,
        controller: harness.controller,
        notify: harness.notify,
      },
    );

    expect(harness.checkVersion).not.toHaveBeenCalled();
    expect(harness.controller.getText('doc-1')).toBe('kept text');
    expect(harness.store.getState().docs['doc-1']).toMatchObject({
      dirty: true,
      missing: true,
      baselineVersion: 'v1',
      conflict: null,
    });
  });

  it('marks missing when checkVersion reports the file no longer exists', async () => {
    const harness = createHarness();
    harness.checkVersion.mockResolvedValueOnce({ exists: false });

    await handleExternalFileChange(
      { filePath: 'C:\\Notes\\a.md', kind: 'changed' },
      {
        api: harness.api,
        store: harness.store,
        controller: harness.controller,
        notify: harness.notify,
      },
    );

    expect(harness.read).not.toHaveBeenCalled();
    expect(harness.store.getState().docs['doc-1']).toMatchObject({
      missing: true,
      dirty: false,
      baselineVersion: 'v1',
    });
  });
});
