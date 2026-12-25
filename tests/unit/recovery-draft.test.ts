// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useRecoveryDraft, type RecoveryDraftApi } from '../../src/renderer/hooks/useRecoveryDraft';
import type { DocumentMeta } from '../../src/renderer/stores/documentStore';
import { RECOVERY_DEBOUNCE_MS } from '../../src/shared/constants/limits';
import { RECOVERY_SCHEMA_VERSION } from '../../src/shared/constants/storage';
import type { RecoveryDraft } from '../../src/shared/schemas/recovery';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-02T03:04:05.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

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
  const writeDraft = vi.fn(async (_draft: RecoveryDraft) => ({ written: true }));
  const clearDraft = vi.fn(async (_id: string) => ({ cleared: true }));
  const logWrite = vi.fn(async () => ({ logged: true }));
  const api: RecoveryDraftApi = {
    recovery: { writeDraft, clearDraft },
    app: { logWrite },
  };
  return { api, writeDraft, clearDraft, logWrite };
}

function createController(texts: Map<string, string>) {
  return { getText: (docId: string): string => texts.get(docId) ?? '' };
}

function dispatchWindowEvent(type: string): void {
  const host = globalThis as unknown as { dispatchEvent?: (event: Event) => boolean };
  host.dispatchEvent?.(new Event(type));
}

describe('useRecoveryDraft', () => {
  it('debounces repeated edits and writes only the latest text once', async () => {
    const fake = createFakeApi();
    const texts = new Map<string, string>([['doc-1', 'first']]);
    const controller = createController(texts);
    const docs: Record<string, DocumentMeta> = { 'doc-1': createMeta() };
    const { rerender, unmount } = renderHook(
      ({ currentDocs }: { currentDocs: Record<string, DocumentMeta> }) =>
        useRecoveryDraft({ api: fake.api, docs: currentDocs, controller }),
      { initialProps: { currentDocs: docs } },
    );

    await act(async () => {
      vi.advanceTimersByTime(RECOVERY_DEBOUNCE_MS - 1);
    });
    expect(fake.writeDraft).not.toHaveBeenCalled();

    texts.set('doc-1', 'second');
    rerender({ currentDocs: { 'doc-1': { ...docs['doc-1'], dirty: true } } });
    await act(async () => {
      vi.advanceTimersByTime(RECOVERY_DEBOUNCE_MS - 1);
    });
    expect(fake.writeDraft).not.toHaveBeenCalled();

    texts.set('doc-1', 'third');
    rerender({ currentDocs: { 'doc-1': { ...docs['doc-1'], dirty: true, title: 'a.md' } } });
    await act(async () => {
      vi.advanceTimersByTime(RECOVERY_DEBOUNCE_MS);
      await Promise.resolve();
    });

    expect(fake.writeDraft).toHaveBeenCalledTimes(1);
    expect(fake.writeDraft).toHaveBeenCalledWith({
      schemaVersion: RECOVERY_SCHEMA_VERSION,
      id: 'doc-1',
      filePath: 'C:\\Notes\\a.md',
      title: 'a.md',
      text: 'third',
      encoding: 'utf8',
      eol: 'lf',
      baselineVersion: 'v1',
      updatedAt: Date.now(),
    });

    rerender({ currentDocs: { 'doc-1': { ...docs['doc-1'], dirty: false } } });
    unmount();
  });

  it('clears the draft and cancels the timer when a document becomes clean', async () => {
    const fake = createFakeApi();
    const texts = new Map<string, string>([['doc-1', 'draft']]);
    const controller = createController(texts);
    const docs: Record<string, DocumentMeta> = { 'doc-1': createMeta() };
    const { rerender, unmount } = renderHook(
      ({ currentDocs }: { currentDocs: Record<string, DocumentMeta> }) =>
        useRecoveryDraft({ api: fake.api, docs: currentDocs, controller }),
      { initialProps: { currentDocs: docs } },
    );

    await act(async () => {
      vi.advanceTimersByTime(RECOVERY_DEBOUNCE_MS / 2);
    });
    rerender({ currentDocs: { 'doc-1': { ...docs['doc-1'], dirty: false } } });

    expect(fake.clearDraft).toHaveBeenCalledWith('doc-1');
    await act(async () => {
      vi.advanceTimersByTime(RECOVERY_DEBOUNCE_MS);
      await Promise.resolve();
    });
    expect(fake.writeDraft).not.toHaveBeenCalled();
    unmount();
  });

  it('clears the draft and cancels the timer when a dirty document is removed', async () => {
    const fake = createFakeApi();
    const texts = new Map<string, string>([['doc-1', 'draft']]);
    const controller = createController(texts);
    const docs: Record<string, DocumentMeta> = { 'doc-1': createMeta() };
    const { rerender, unmount } = renderHook(
      ({ currentDocs }: { currentDocs: Record<string, DocumentMeta> }) =>
        useRecoveryDraft({ api: fake.api, docs: currentDocs, controller }),
      { initialProps: { currentDocs: docs } },
    );

    await act(async () => {
      vi.advanceTimersByTime(RECOVERY_DEBOUNCE_MS / 2);
    });
    rerender({ currentDocs: {} });

    expect(fake.clearDraft).toHaveBeenCalledWith('doc-1');
    await act(async () => {
      vi.advanceTimersByTime(RECOVERY_DEBOUNCE_MS);
      await Promise.resolve();
    });
    expect(fake.writeDraft).not.toHaveBeenCalled();
    unmount();
  });

  it('discardDirty clears the draft, cancels the timer and suppresses blur/unmount writes for discarded text', async () => {
    const fake = createFakeApi();
    const texts = new Map<string, string>([['doc-1', 'discarded text']]);
    const controller = createController(texts);
    const docs: Record<string, DocumentMeta> = { 'doc-1': createMeta() };
    const { result, unmount } = renderHook(
      ({ currentDocs }: { currentDocs: Record<string, DocumentMeta> }) =>
        useRecoveryDraft({ api: fake.api, docs: currentDocs, controller }),
      { initialProps: { currentDocs: docs } },
    );

    await act(async () => {
      vi.advanceTimersByTime(RECOVERY_DEBOUNCE_MS / 2);
    });
    act(() => {
      result.current.discardDirty();
    });
    expect(fake.clearDraft).toHaveBeenCalledWith('doc-1');

    await act(async () => {
      vi.advanceTimersByTime(RECOVERY_DEBOUNCE_MS);
      await Promise.resolve();
    });
    act(() => {
      dispatchWindowEvent('blur');
    });
    expect(fake.writeDraft).not.toHaveBeenCalled();

    unmount();
    expect(fake.writeDraft).not.toHaveBeenCalled();
  });

  it('allows a new draft after discarded text changes', async () => {
    const fake = createFakeApi();
    const texts = new Map<string, string>([['doc-1', 'discarded text']]);
    const controller = createController(texts);
    const docs: Record<string, DocumentMeta> = { 'doc-1': createMeta() };
    const { result, rerender, unmount } = renderHook(
      ({ currentDocs }: { currentDocs: Record<string, DocumentMeta> }) =>
        useRecoveryDraft({ api: fake.api, docs: currentDocs, controller }),
      { initialProps: { currentDocs: docs } },
    );

    act(() => {
      result.current.discardDirty();
    });
    texts.set('doc-1', 'new edit');
    rerender({ currentDocs: { 'doc-1': { ...docs['doc-1'], dirty: true } } });
    await act(async () => {
      vi.advanceTimersByTime(RECOVERY_DEBOUNCE_MS);
      await Promise.resolve();
    });

    expect(fake.writeDraft).toHaveBeenCalledTimes(1);
    expect(fake.writeDraft).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'doc-1', text: 'new edit' }),
    );

    rerender({ currentDocs: { 'doc-1': { ...docs['doc-1'], dirty: false } } });
    unmount();
  });

  it('writes immediately on window blur, beforeunload and unmount with the latest text', async () => {
    const fake = createFakeApi();
    const texts = new Map<string, string>([['doc-1', 'latest']]);
    const controller = createController(texts);
    const docs: Record<string, DocumentMeta> = { 'doc-1': createMeta() };
    const { rerender, unmount } = renderHook(
      ({ currentDocs }: { currentDocs: Record<string, DocumentMeta> }) =>
        useRecoveryDraft({ api: fake.api, docs: currentDocs, controller }),
      { initialProps: { currentDocs: docs } },
    );

    act(() => {
      dispatchWindowEvent('blur');
    });
    expect(fake.writeDraft).toHaveBeenCalledTimes(1);
    expect(fake.writeDraft).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'doc-1', text: 'latest' }),
    );

    await act(async () => {
      vi.advanceTimersByTime(RECOVERY_DEBOUNCE_MS);
      await Promise.resolve();
    });
    expect(fake.writeDraft).toHaveBeenCalledTimes(1);

    texts.set('doc-1', 'latest-2');
    rerender({ currentDocs: { 'doc-1': { ...docs['doc-1'], dirty: true } } });
    act(() => {
      dispatchWindowEvent('beforeunload');
    });
    expect(fake.writeDraft).toHaveBeenCalledTimes(2);
    expect(fake.writeDraft).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'doc-1', text: 'latest-2' }),
    );

    texts.set('doc-1', 'latest-3');
    rerender({ currentDocs: { 'doc-1': { ...docs['doc-1'], dirty: true } } });
    unmount();
    expect(fake.writeDraft).toHaveBeenCalledTimes(3);
    expect(fake.writeDraft).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'doc-1', text: 'latest-3' }),
    );
  });
});
