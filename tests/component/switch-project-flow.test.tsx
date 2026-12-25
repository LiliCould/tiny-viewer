// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { UnsavedGuard } from '../../src/renderer/features/dialogs/useUnsavedGuard';
import { useSwitchProject } from '../../src/renderer/features/workspace/useSwitchProject';
import { createDocumentStore } from '../../src/renderer/stores/documentStore';
import type { ProjectWithExists, WindowContext } from '../../src/shared/types';

const CURRENT_WORKSPACE = 'C:\\Old';
const TARGET_WORKSPACE = 'D:\\Archive';
const CURRENT_CONTEXT: WindowContext = {
  windowId: 'window-1',
  kind: 'workspace',
  workspacePath: CURRENT_WORKSPACE,
  filePath: `${CURRENT_WORKSPACE}\\a.md`,
  allowedRoots: [CURRENT_WORKSPACE],
};
const TARGET_CONTEXT: WindowContext = {
  windowId: 'window-1',
  kind: 'workspace',
  workspacePath: TARGET_WORKSPACE,
  filePath: null,
  allowedRoots: [TARGET_WORKSPACE],
};
const PROJECT: ProjectWithExists = {
  id: 'project-2',
  name: '归档',
  path: TARGET_WORKSPACE,
  addedAt: 2,
  exists: true,
};

function createHarness() {
  const documentStore = createDocumentStore();
  const controller = {
    createDocument: vi.fn(),
    destroyDocument: vi.fn(),
    getText: vi.fn(() => 'text'),
  };
  documentStore.getState().addDocument({
    id: 'doc-1',
    kind: 'file',
    filePath: `${CURRENT_WORKSPACE}\\a.md`,
    title: 'a.md',
    dirty: true,
    baselineVersion: 'v1',
    encoding: 'utf8',
    eol: 'lf',
    mode: 'edit',
    conflict: null,
    missing: false,
  });

  let bindingWindowId: string | null = null;
  let switchResult: WindowContext = TARGET_CONTEXT;
  const guard = vi.fn<UnsavedGuard>(async () => 'proceed');
  const findBinding = vi.fn(async (_request: { workspacePath: string }) => ({
    windowId: bindingWindowId,
  }));
  const switchWorkspace = vi.fn(async (_request: { workspacePath: string }) => switchResult);
  const syncDocuments = vi.fn(async () => ({ synced: true }));
  const getContext = vi.fn(async () => switchResult);
  const setContext = vi.fn();
  const setError = vi.fn();

  const deps = {
    api: {
      workspace: { findBinding, switch: switchWorkspace },
      window: { getContext, syncDocuments },
    },
    controller,
    documentStore,
    guard,
    getWindowId: () => 'window-1',
    setContext,
    setError,
  };

  return {
    deps,
    documentStore,
    guard,
    findBinding,
    switchWorkspace,
    syncDocuments,
    getContext,
    setContext,
    setError,
    setBindingWindowId(value: string | null) {
      bindingWindowId = value;
    },
    setSwitchResult(value: WindowContext) {
      switchResult = value;
    },
  };
}

describe('useSwitchProject', () => {
  it('does not guard or mutate the current window when the target is bound to another window', async () => {
    const harness = createHarness();
    harness.setBindingWindowId('window-2');
    const { result } = renderHook(() => useSwitchProject(harness.deps));

    await act(async () => {
      await result.current.switchProject(PROJECT);
    });

    expect(harness.findBinding).toHaveBeenCalledWith({ workspacePath: TARGET_WORKSPACE });
    expect(harness.guard).not.toHaveBeenCalled();
    expect(harness.switchWorkspace).toHaveBeenCalledWith({ workspacePath: TARGET_WORKSPACE });
    expect(harness.documentStore.getState().tabOrder).toEqual(['doc-1']);
    expect(harness.documentStore.getState().docs['doc-1']?.dirty).toBe(true);
    expect(harness.syncDocuments).not.toHaveBeenCalled();
    expect(harness.setContext).not.toHaveBeenCalled();
    expect(harness.setError).toHaveBeenCalledWith(null);
  });

  it('is a no-op when the target is already bound to the current window', async () => {
    const harness = createHarness();
    harness.setBindingWindowId('window-1');
    const { result } = renderHook(() => useSwitchProject(harness.deps));

    await act(async () => {
      await result.current.switchProject(PROJECT);
    });

    expect(harness.guard).not.toHaveBeenCalled();
    expect(harness.switchWorkspace).not.toHaveBeenCalled();
    expect(harness.documentStore.getState().tabOrder).toEqual(['doc-1']);
  });

  it('runs the unsaved guard before switching to an unbound workspace and aborts on cancel', async () => {
    const harness = createHarness();
    harness.guard.mockResolvedValueOnce('cancelled');
    const { result } = renderHook(() => useSwitchProject(harness.deps));

    await act(async () => {
      await result.current.switchProject(PROJECT);
    });

    expect(harness.guard).toHaveBeenCalledTimes(1);
    expect(harness.switchWorkspace).not.toHaveBeenCalled();
    expect(harness.documentStore.getState().tabOrder).toEqual(['doc-1']);
    expect(harness.syncDocuments).not.toHaveBeenCalled();
  });

  it('resets documents and syncs after an unbound switch passes the guard', async () => {
    const harness = createHarness();
    const { result } = renderHook(() => useSwitchProject(harness.deps));

    await act(async () => {
      await result.current.switchProject(PROJECT);
    });

    expect(harness.guard).toHaveBeenCalledTimes(1);
    expect(harness.switchWorkspace).toHaveBeenCalledWith({ workspacePath: TARGET_WORKSPACE });
    expect(harness.documentStore.getState().tabOrder).toEqual([]);
    expect(harness.syncDocuments).toHaveBeenCalledWith({
      filePaths: [],
      activeFilePath: null,
      hasLocalDocuments: false,
    });
    expect(harness.getContext).toHaveBeenCalledTimes(1);
    expect(harness.setContext).toHaveBeenCalledWith(TARGET_CONTEXT);
  });

  it('keeps the current window state when another window binds the target between check and switch', async () => {
    const harness = createHarness();
    harness.setSwitchResult(CURRENT_CONTEXT);
    const { result } = renderHook(() => useSwitchProject(harness.deps));

    await act(async () => {
      await result.current.switchProject(PROJECT);
    });

    expect(harness.guard).toHaveBeenCalledTimes(1);
    expect(harness.switchWorkspace).toHaveBeenCalledWith({ workspacePath: TARGET_WORKSPACE });
    expect(harness.documentStore.getState().tabOrder).toEqual(['doc-1']);
    expect(harness.syncDocuments).not.toHaveBeenCalled();
    expect(harness.setContext).toHaveBeenCalledWith(CURRENT_CONTEXT);
  });
});
