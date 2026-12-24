import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IPC, IPC_EVENTS } from '../../src/shared/constants/ipc';
import type { TinyViewerApi } from '../../src/shared/types';

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  on: vi.fn(),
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
        'file',
        'getDroppedPath',
        'recovery',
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
  });

  it('throws an error carrying the ErrorPayload on failed invoke envelopes', async () => {
    const api = getExposedApi();
    mocks.invoke.mockResolvedValueOnce({
      ok: false,
      error: { code: 'SAVE_FAILED', params: { path: 'C:\\Notes\\a.md' } },
    });

    await expect(
      api.file.save({
        filePath: 'C:\\Notes\\a.md',
        text: 'hello',
        encoding: 'utf8',
        eol: 'lf',
        baseline: { exists: false },
      }),
    ).rejects.toMatchObject({
      code: 'SAVE_FAILED',
      params: { path: 'C:\\Notes\\a.md' },
    });
  });

  it('maps malformed responses to UNKNOWN_ERROR', async () => {
    const api = getExposedApi();
    mocks.invoke.mockResolvedValueOnce({ nope: true });

    await expect(api.config.get()).rejects.toMatchObject({ code: 'UNKNOWN_ERROR' });
  });

  it('subscribes to events and returns an unsubscribe function', () => {
    const api = getExposedApi();
    const handler = vi.fn();
    const listener = vi.fn();
    mocks.on.mockImplementation((_channel: string, cb: (...args: unknown[]) => void) => {
      listener.mockImplementation((...args: unknown[]) => cb({}, ...args));
    });

    const unsubscribe = api.file.onExternalChange(handler);
    const channel = mocks.on.mock.calls[0]?.[0];
    expect(channel).toBe(IPC_EVENTS.fileOnExternalChange);

    const payload = { filePath: 'C:\\Notes\\a.md', kind: 'changed' as const };
    listener(payload);
    expect(handler).toHaveBeenCalledWith(payload);

    expect(typeof unsubscribe).toBe('function');
    unsubscribe();
    expect(mocks.removeListener).toHaveBeenCalledWith(channel, expect.any(Function));
  });

  it('resolves dropped file paths through webUtils', () => {
    const api = getExposedApi();
    const fakeFile = { name: 'a.md' } as unknown as File;
    mocks.getPathForFile.mockReturnValue('C:\\Notes\\a.md');

    expect(api.getDroppedPath(fakeFile)).toBe('C:\\Notes\\a.md');
    expect(mocks.getPathForFile).toHaveBeenCalledWith(fakeFile);
  });
});
