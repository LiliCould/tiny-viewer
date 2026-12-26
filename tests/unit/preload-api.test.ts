import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PROJECT_URLS } from '../../src/shared/constants/app';
import { IPC, IPC_EVENTS } from '../../src/shared/constants/ipc';
import { AppError, decodeTinyViewerError } from '../../src/shared/errors';
import type { TinyViewerApi } from '../../src/shared/types';

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  on: vi.fn((channel: string, callback: (...args: unknown[]) => void) => {
    mocks.onHandlers.set(channel, callback);
  }),
  onHandlers: new Map<string, (...args: unknown[]) => void>(),
  removeListener: vi.fn(),
  exposeInMainWorld: vi.fn(),
  getPathForFile: vi.fn(),
}));

vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: mocks.exposeInMainWorld },
  ipcRenderer: {
    invoke: mocks.invoke,
    on: mocks.on,
    removeListener: mocks.removeListener,
  },
  webUtils: { getPathForFile: mocks.getPathForFile },
}));

await import('../../src/preload/index');

const exposedCall = mocks.exposeInMainWorld.mock.calls[0] as [string, TinyViewerApi] | undefined;
const exposedName = exposedCall?.[0];
const exposedApi = exposedCall?.[1];

function getExposedApi(): TinyViewerApi {
  expect(exposedCall).toBeDefined();
  expect(exposedName).toBe('tinyViewer');
  return exposedApi as TinyViewerApi;
}

/**
 * Emulate Electron's contextBridge copy semantics: rejected Error values lose
 * custom prototypes and properties, preserving only message/stack.
 */
function copyAcrossContextBridge(error: unknown): Error {
  return new Error(error instanceof Error ? error.message : String(error));
}

async function captureBridgeRejection(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (error) {
    return copyAcrossContextBridge(error);
  }
  throw new Error('Expected promise to reject');
}

describe('preload tinyViewer bridge', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('exposes only the grouped narrow API without generic invoke or ipcRenderer', () => {
    const api = getExposedApi();
    expect(Object.keys(api).sort()).toEqual(
      [
        'app',
        'config',
        'dialog',
        'export',
        'file',
        'getDroppedPath',
        'plugin',
        'recovery',
        'theme',
        'window',
        'workspace',
      ].sort(),
    );
    expect((api as unknown as Record<string, unknown>)['invoke']).toBeUndefined();
    expect((api as unknown as Record<string, unknown>)['ipcRenderer']).toBeUndefined();
    expect(JSON.stringify(Object.keys(api))).not.toContain('require');
  });

  it('unwraps successful invoke envelopes with centralized channels', async () => {
    const api = getExposedApi();
    const info = { name: 'tiny-viewer', version: '0.1.0', isDev: false };
    mocks.invoke.mockResolvedValueOnce({ ok: true, data: info });

    await expect(api.app.getInfo()).resolves.toEqual(info);
    expect(mocks.invoke).toHaveBeenCalledWith(IPC.appGetInfo);

    mocks.invoke.mockResolvedValueOnce({ ok: true, data: { opened: true } });
    await expect(api.app.openExternal({ url: PROJECT_URLS.readme })).resolves.toEqual({
      opened: true,
    });
    expect(mocks.invoke).toHaveBeenLastCalledWith(IPC.appOpenExternal, {
      url: PROJECT_URLS.readme,
    });

    mocks.invoke.mockResolvedValueOnce({ ok: true, data: { closing: true } });
    await expect(api.window.close()).resolves.toEqual({ closing: true });
    expect(mocks.invoke).toHaveBeenLastCalledWith(IPC.windowClose);

    mocks.invoke.mockResolvedValueOnce({ ok: true, data: { cleared: true } });
    await expect(api.recovery.clearDraft('doc-1')).resolves.toEqual({ cleared: true });
    expect(mocks.invoke).toHaveBeenLastCalledWith(IPC.recoveryClearDraft, { id: 'doc-1' });

    mocks.invoke.mockResolvedValueOnce({ ok: true, data: [] });
    await expect(api.workspace.getTree({ workspacePath: 'C:\\Notes' })).resolves.toEqual([]);
    expect(mocks.invoke).toHaveBeenLastCalledWith(IPC.workspaceGetTree, {
      workspacePath: 'C:\\Notes',
    });

    mocks.invoke.mockResolvedValueOnce({ ok: true, data: { windowId: 'window-2' } });
    await expect(api.workspace.findBinding({ workspacePath: 'C:\\Notes' })).resolves.toEqual({
      windowId: 'window-2',
    });
    expect(mocks.invoke).toHaveBeenLastCalledWith(IPC.workspaceFindBinding, {
      workspacePath: 'C:\\Notes',
    });

    mocks.invoke.mockResolvedValueOnce({ ok: true, data: { status: 'restored' } });
    await expect(api.app.restoreDraft({ draftId: 'draft-1' })).resolves.toEqual({
      status: 'restored',
    });
    expect(mocks.invoke).toHaveBeenLastCalledWith(IPC.appRestoreDraft, { draftId: 'draft-1' });

    mocks.invoke.mockResolvedValueOnce({
      ok: true,
      data: { canceled: false, path: 'C:\\theme.css' },
    });
    await expect(
      api.theme.exportCss({ css: ':root {}', suggestedName: 'tiny-viewer-theme.css' }),
    ).resolves.toEqual({ canceled: false, path: 'C:\\theme.css' });
    expect(mocks.invoke).toHaveBeenLastCalledWith(IPC.themeExportCss, {
      css: ':root {}',
      suggestedName: 'tiny-viewer-theme.css',
    });
  });

  it('carries ErrorPayload across contextBridge Error copies', async () => {
    const api = getExposedApi();
    mocks.invoke.mockResolvedValueOnce({
      ok: false,
      error: { code: 'SAVE_FAILED', params: { path: 'C:\\Notes\\a.md' } },
    });

    const bridgeCopy = await captureBridgeRejection(
      api.file.save({
        filePath: 'C:\\Notes\\a.md',
        text: 'hello',
        encoding: 'utf8',
        eol: 'lf',
        baseline: { exists: false },
      }),
    );
    expect(bridgeCopy).toBeInstanceOf(Error);
    expect(Reflect.get(bridgeCopy, 'code')).toBeUndefined();
    expect(Reflect.get(bridgeCopy, 'params')).toBeUndefined();

    const restored = decodeTinyViewerError(bridgeCopy);
    expect(restored).toBeInstanceOf(AppError);
    expect(restored).toMatchObject({
      code: 'SAVE_FAILED',
      params: { path: 'C:\\Notes\\a.md' },
    });
  });

  it('maps malformed responses and invalid error payloads to UNKNOWN_ERROR', async () => {
    const api = getExposedApi();
    mocks.invoke.mockResolvedValueOnce({ nope: true });

    const malformed = decodeTinyViewerError(await captureBridgeRejection(api.config.get()));
    expect(malformed).toBeInstanceOf(AppError);
    expect(malformed).toMatchObject({ code: 'UNKNOWN_ERROR' });

    mocks.invoke.mockResolvedValueOnce({ ok: false, error: { code: 'NOT_A_REAL_CODE' } });
    const invalidError = decodeTinyViewerError(await captureBridgeRejection(api.app.getInfo()));
    expect(invalidError).toMatchObject({ code: 'UNKNOWN_ERROR' });
  });

  it('normalizes rejected ipcRenderer.invoke calls to UNKNOWN_ERROR', async () => {
    const api = getExposedApi();
    mocks.invoke.mockRejectedValueOnce(new Error('channel unavailable'));

    const bridgeCopy = await captureBridgeRejection(api.window.getContext());
    const restored = decodeTinyViewerError(bridgeCopy);
    expect(restored).toBeInstanceOf(AppError);
    expect(restored).toMatchObject({ code: 'UNKNOWN_ERROR' });
  });

  it('delivers subscribed events and stops after unsubscribe', () => {
    const api = getExposedApi();
    const handler = vi.fn();

    const unsubscribe = api.file.onExternalChange(handler);
    const listener = mocks.onHandlers.get(IPC_EVENTS.fileOnExternalChange);
    expect(listener).toBeDefined();

    const payload = { filePath: 'C:\\Notes\\a.md', kind: 'changed' as const };
    listener?.({}, payload);
    expect(handler).toHaveBeenCalledWith(payload);

    expect(typeof unsubscribe).toBe('function');
    unsubscribe();
    listener?.({}, { filePath: 'C:\\Notes\\a.md', kind: 'deleted' as const });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('buffers initial events until the renderer subscribes', () => {
    const api = getExposedApi();
    const listener = mocks.onHandlers.get(IPC_EVENTS.appOnNewUntitled);
    expect(listener).toBeDefined();

    listener?.({}, {});
    const handler = vi.fn();
    const unsubscribe = api.app.onNewUntitled(handler);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith({});
    unsubscribe();
  });

  it('buffers restore-draft events for newly created windows until subscribed', () => {
    const api = getExposedApi();
    const listener = mocks.onHandlers.get(IPC_EVENTS.windowOnRestoreDraft);
    expect(listener).toBeDefined();

    listener?.({}, { draftId: 'draft-1' });
    const handler = vi.fn();
    const unsubscribe = api.window.onRestoreDraft(handler);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith({ draftId: 'draft-1' });
    unsubscribe();

    listener?.({}, { draftId: 'draft-2' });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('invokes the new-window channel with optional untitled flag', async () => {
    const api = getExposedApi();
    const created = {
      windowId: 'w2',
      kind: 'single-file',
      workspacePath: null,
      filePath: null,
      allowedRoots: [],
    };
    mocks.invoke.mockResolvedValueOnce({ ok: true, data: created });

    await expect(api.app.newWindow({ untitled: true })).resolves.toEqual(created);
    expect(mocks.invoke).toHaveBeenLastCalledWith(IPC.appNewWindow, { untitled: true });
  });

  it('resolves dropped file paths through webUtils', () => {
    const api = getExposedApi();
    const fakeFile = { name: 'a.md' } as unknown as File;
    mocks.getPathForFile.mockReturnValue('C:\\Notes\\a.md');

    expect(api.getDroppedPath(fakeFile)).toBe('C:\\Notes\\a.md');
    expect(mocks.getPathForFile).toHaveBeenCalledWith(fakeFile);
  });
});
