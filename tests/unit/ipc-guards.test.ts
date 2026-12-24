import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  bindIpcSender,
  configureIpcGuards,
  createIpcHandler,
  type IpcSenderEvent,
} from '../../src/main/ipc/guards';
import { createWindowRegistry } from '../../src/main/window/registry';
import { AppError } from '../../src/shared/errors';

const requestSchema = z.object({
  value: z.number().int().positive(),
});

const validEvent: IpcSenderEvent = { sender: { id: 101 } };

function createRegistryWithWindow() {
  const registry = createWindowRegistry();
  registry.add({
    id: 'window-1',
    kind: 'workspace',
    workspacePath: 'C:\\Notes',
    filePaths: ['C:\\Notes\\a.md', 'C:\\Notes\\b.md'],
    allowedRoots: ['C:\\Notes'],
  });
  return registry;
}

describe('createIpcHandler', () => {
  let registry: ReturnType<typeof createWindowRegistry>;
  let loggedErrors: Array<{ message: string; error: unknown }>;

  beforeEach(() => {
    registry = createRegistryWithWindow();
    loggedErrors = [];
    configureIpcGuards({
      registry,
      logError: (message: string, error?: unknown) => {
        loggedErrors.push({ message, error });
      },
    });
    bindIpcSender('window-1', 101);
  });

  it('validates the payload and passes the parsed request plus sender context', async () => {
    const handler = vi.fn(async (request: z.infer<typeof requestSchema>, sender) => ({
      doubled: request.value * 2,
      windowId: sender.windowId,
      filePath: sender.filePath,
      allowedRoots: sender.allowedRoots,
    }));

    const wrapped = createIpcHandler(requestSchema, handler);
    const result = await wrapped(validEvent, { value: 21, ignored: true });

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(
      { value: 21 },
      {
        windowId: 'window-1',
        kind: 'workspace',
        workspacePath: 'C:\\Notes',
        filePath: 'C:\\Notes\\a.md',
        allowedRoots: ['C:\\Notes'],
      },
    );
    expect(result).toEqual({
      ok: true,
      data: {
        doubled: 42,
        windowId: 'window-1',
        filePath: 'C:\\Notes\\a.md',
        allowedRoots: ['C:\\Notes'],
      },
    });
    expect(loggedErrors).toEqual([]);
  });

  it('rejects senders not bound to a registered window without running the handler', async () => {
    const handler = vi.fn(async () => 'ok');
    const wrapped = createIpcHandler(requestSchema, handler);

    const unknown = await wrapped({ sender: { id: 999 } }, { value: 1 });
    expect(unknown).toEqual({ ok: false, error: { code: 'INVALID_PAYLOAD' } });

    registry.remove('window-1');
    const removed = await wrapped(validEvent, { value: 1 });
    expect(removed).toEqual({ ok: false, error: { code: 'INVALID_PAYLOAD' } });

    expect(handler).not.toHaveBeenCalled();
    expect(loggedErrors).toEqual([]);
  });

  it('rejects senders whose webContents reports destroyed', async () => {
    const handler = vi.fn(async () => 'ok');
    const wrapped = createIpcHandler(requestSchema, handler);

    const result = await wrapped({ sender: { id: 101, isDestroyed: () => true } }, { value: 1 });

    expect(result).toEqual({ ok: false, error: { code: 'INVALID_PAYLOAD' } });
    expect(handler).not.toHaveBeenCalled();
  });

  it('returns INVALID_PAYLOAD when the payload fails schema validation', async () => {
    const handler = vi.fn(async () => 'ok');
    const wrapped = createIpcHandler(requestSchema, handler);

    for (const payload of [undefined, null, {}, { value: -1 }, { value: '1' }]) {
      const result = await wrapped(validEvent, payload);
      expect(result).toEqual({ ok: false, error: { code: 'INVALID_PAYLOAD' } });
    }

    expect(handler).not.toHaveBeenCalled();
    expect(loggedErrors).toEqual([]);
  });

  it('maps AppError to its structured payload with code and params preserved', async () => {
    const wrapped = createIpcHandler(requestSchema, async () => {
      throw new AppError('FILE_NOT_FOUND', { path: 'C:\\Notes\\missing.md' });
    });

    const result = await wrapped(validEvent, { value: 1 });

    expect(result).toEqual({
      ok: false,
      error: { code: 'FILE_NOT_FOUND', params: { path: 'C:\\Notes\\missing.md' } },
    });
    expect(loggedErrors).toEqual([]);
  });

  it('maps unknown errors to a sanitized UNKNOWN_ERROR and logs the technical detail', async () => {
    const cause = new Error('sqlite exploded with secret detail');
    const wrapped = createIpcHandler(requestSchema, async () => {
      throw cause;
    });

    const result = await wrapped(validEvent, { value: 1 });

    expect(result).toEqual({ ok: false, error: { code: 'UNKNOWN_ERROR' } });
    expect(JSON.stringify(result)).not.toContain('sqlite exploded');
    expect(loggedErrors).toHaveLength(1);
    expect(loggedErrors[0]?.message.length).toBeGreaterThan(0);
    expect(loggedErrors[0]?.error).toBe(cause);
  });

  it('sanitizes non-Error thrown values as well', async () => {
    const wrapped = createIpcHandler(requestSchema, async () => {
      throw 'plain failure';
    });

    const result = await wrapped(validEvent, { value: 1 });

    expect(result).toEqual({ ok: false, error: { code: 'UNKNOWN_ERROR' } });
    expect(loggedErrors).toHaveLength(1);
    expect(loggedErrors[0]?.error).toBe('plain failure');
  });
});
