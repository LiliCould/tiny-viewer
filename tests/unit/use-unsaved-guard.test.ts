import { describe, expect, it, vi } from 'vitest';
import {
  createUnsavedGuard,
  createWindowCloseHandler,
  type UnsavedGuardDoc,
  type UnsavedGuardDeps,
} from '../../src/renderer/features/dialogs/useUnsavedGuard';

function createDeps(
  dirtyDocs: UnsavedGuardDoc[],
  options: {
    choices?: Record<string, 'save' | 'discard' | 'cancel'>;
    saveResults?: Record<string, boolean>;
    requestChoice?: UnsavedGuardDeps['requestChoice'];
    saveDocument?: UnsavedGuardDeps['saveDocument'];
  } = {},
) {
  const requestChoice = vi.fn<UnsavedGuardDeps['requestChoice']>(
    options.requestChoice ??
      (async (doc: UnsavedGuardDoc) => options.choices?.[doc.id] ?? 'discard'),
  );
  const saveDocument = vi.fn<UnsavedGuardDeps['saveDocument']>(
    options.saveDocument ?? (async (docId: string) => options.saveResults?.[docId] ?? true),
  );
  const deps: UnsavedGuardDeps = {
    getDirtyDocs: vi.fn(() => dirtyDocs.map((doc) => ({ ...doc }))),
    requestChoice,
    saveDocument,
  };
  return { deps, requestChoice, saveDocument };
}

describe('createUnsavedGuard', () => {
  it('returns proceed immediately when there are no dirty documents', async () => {
    const { deps, requestChoice, saveDocument } = createDeps([]);
    const guard = createUnsavedGuard(deps);

    await expect(guard()).resolves.toBe('proceed');
    expect(requestChoice).not.toHaveBeenCalled();
    expect(saveDocument).not.toHaveBeenCalled();
  });

  it('asks each dirty document in order and proceeds after save succeeds', async () => {
    const docs = [
      { id: 'doc-1', title: 'a.md' },
      { id: 'doc-2', title: 'b.md' },
    ];
    const { deps, requestChoice, saveDocument } = createDeps(docs, {
      choices: { 'doc-1': 'save', 'doc-2': 'discard' },
      saveResults: { 'doc-1': true },
    });
    const guard = createUnsavedGuard(deps);

    await expect(guard()).resolves.toBe('proceed');
    expect(requestChoice.mock.calls.map(([doc]) => doc.id)).toEqual(['doc-1', 'doc-2']);
    expect(saveDocument).toHaveBeenCalledTimes(1);
    expect(saveDocument).toHaveBeenCalledWith('doc-1');
  });

  it('returns cancelled when saving a dirty document fails', async () => {
    const { deps, requestChoice, saveDocument } = createDeps(
      [
        { id: 'doc-1', title: 'a.md' },
        { id: 'doc-2', title: 'b.md' },
      ],
      {
        choices: { 'doc-1': 'save', 'doc-2': 'discard' },
        saveResults: { 'doc-1': false },
      },
    );
    const guard = createUnsavedGuard(deps);
    const closeAction = vi.fn();

    const result = await guard();
    if (result === 'proceed') {
      closeAction();
    }

    expect(result).toBe('cancelled');
    expect(saveDocument).toHaveBeenCalledWith('doc-1');
    expect(requestChoice).toHaveBeenCalledTimes(1);
    expect(closeAction).not.toHaveBeenCalled();
  });

  it('returns cancelled when saveDocument rejects without asking later documents', async () => {
    const saveDocument = vi.fn(async () => {
      throw new Error('save failed');
    });
    const { deps, requestChoice } = createDeps(
      [
        { id: 'doc-1', title: 'a.md' },
        { id: 'doc-2', title: 'b.md' },
      ],
      { choices: { 'doc-1': 'save', 'doc-2': 'discard' }, saveDocument },
    );
    const guard = createUnsavedGuard(deps);

    await expect(guard()).resolves.toBe('cancelled');
    expect(saveDocument).toHaveBeenCalledTimes(1);
    expect(requestChoice).toHaveBeenCalledTimes(1);
  });

  it('proceeds after discarding dirty documents without saving', async () => {
    const { deps, requestChoice, saveDocument } = createDeps(
      [
        { id: 'doc-1', title: 'a.md' },
        { id: 'doc-2', title: 'b.md' },
      ],
      { choices: { 'doc-1': 'discard', 'doc-2': 'discard' } },
    );
    const guard = createUnsavedGuard(deps);

    await expect(guard()).resolves.toBe('proceed');
    expect(requestChoice).toHaveBeenCalledTimes(2);
    expect(saveDocument).not.toHaveBeenCalled();
  });

  it('stops at cancel on the second document without closing or saving the second', async () => {
    const { deps, requestChoice, saveDocument } = createDeps(
      [
        { id: 'doc-1', title: 'a.md' },
        { id: 'doc-2', title: 'b.md' },
        { id: 'doc-3', title: 'c.md' },
      ],
      {
        choices: { 'doc-1': 'discard', 'doc-2': 'cancel', 'doc-3': 'discard' },
      },
    );
    const guard = createUnsavedGuard(deps);
    const closeAction = vi.fn();

    const result = await guard();
    if (result === 'proceed') {
      closeAction();
    }

    expect(result).toBe('cancelled');
    expect(requestChoice.mock.calls.map(([doc]) => doc.id)).toEqual(['doc-1', 'doc-2']);
    expect(saveDocument).not.toHaveBeenCalled();
    expect(closeAction).not.toHaveBeenCalled();
  });

  it('confirms window close only after the guard proceeds', async () => {
    const guard = vi.fn(async () => 'proceed' as const);
    const confirmCloseWindow = vi.fn(async () => ({ closed: true }));
    const handler = createWindowCloseHandler({ guard, confirmCloseWindow });

    await handler('window-1');

    expect(confirmCloseWindow).toHaveBeenCalledWith({ windowId: 'window-1', confirmed: true });
  });

  it('keeps the window open when the guard cancels or throws', async () => {
    const confirmCloseWindow = vi.fn(async () => ({ closed: false }));
    const cancelled = createWindowCloseHandler({
      guard: vi.fn(async () => 'cancelled' as const),
      confirmCloseWindow,
    });
    await cancelled('window-1');
    expect(confirmCloseWindow).toHaveBeenLastCalledWith({
      windowId: 'window-1',
      confirmed: false,
    });

    const failing = createWindowCloseHandler({
      guard: vi.fn(async () => {
        throw new Error('guard failed');
      }),
      confirmCloseWindow,
    });
    await failing('window-2');
    expect(confirmCloseWindow).toHaveBeenLastCalledWith({
      windowId: 'window-2',
      confirmed: false,
    });
  });

  it('only checks the explicitly requested document ids when provided', async () => {
    const { deps, requestChoice } = createDeps(
      [
        { id: 'doc-1', title: 'a.md' },
        { id: 'doc-2', title: 'b.md' },
      ],
      { choices: { 'doc-1': 'cancel', 'doc-2': 'discard' } },
    );
    const guard = createUnsavedGuard(deps);

    await expect(guard(['doc-2'])).resolves.toBe('proceed');
    expect(requestChoice).toHaveBeenCalledTimes(1);
    expect(requestChoice).toHaveBeenCalledWith({ id: 'doc-2', title: 'b.md' });
  });
});
