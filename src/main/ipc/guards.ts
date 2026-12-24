import type { ZodType } from 'zod';
import { AppError } from '../../shared/errors';
import type { IpcResult } from '../../shared/schemas/ipc';
import type { WindowContext } from '../../shared/types';
import type { WindowRegistry } from '../window/registry';

/** Electron `IpcMainInvokeEvent` 的最小结构子集，便于单测注入。 */
export interface IpcSender {
  id: number;
  isDestroyed?(): boolean;
}

export interface IpcSenderEvent {
  sender: IpcSender;
}

export interface IpcGuardEnvironment {
  registry: WindowRegistry;
  /** 记录未预期错误的技术细节；不得将异常信息返回给渲染进程。 */
  logError?: (message: string, error?: unknown) => void;
}

let environment: IpcGuardEnvironment | null = null;
const senderToWindow = new Map<number, string>();
const windowToSender = new Map<string, number>();

/** 配置全局 IPC 守卫环境（注册表与日志），并清空旧的 sender 绑定。 */
export function configureIpcGuards(next: IpcGuardEnvironment | null): void {
  environment = next;
  senderToWindow.clear();
  windowToSender.clear();
}

/** 将已创建窗口的 webContents id 绑定到 WindowRegistry 中的窗口 id。 */
export function bindIpcSender(windowId: string, senderId: number): void {
  const previousSender = windowToSender.get(windowId);
  if (previousSender !== undefined) {
    senderToWindow.delete(previousSender);
  }
  const previousWindow = senderToWindow.get(senderId);
  if (previousWindow !== undefined) {
    windowToSender.delete(previousWindow);
  }
  senderToWindow.set(senderId, windowId);
  windowToSender.set(windowId, senderId);
}

/** 窗口关闭时解除 sender 绑定。 */
export function unbindIpcSender(windowId: string): void {
  const senderId = windowToSender.get(windowId);
  if (senderId === undefined) {
    return;
  }
  windowToSender.delete(windowId);
  senderToWindow.delete(senderId);
}

function invalidPayload(): IpcResult<never> {
  return { ok: false, error: { code: 'INVALID_PAYLOAD' } };
}

function resolveSenderContext(event: IpcSenderEvent): WindowContext | undefined {
  if (!environment) {
    return undefined;
  }
  if (event.sender.isDestroyed?.() === true) {
    return undefined;
  }
  const windowId = senderToWindow.get(event.sender.id);
  if (windowId === undefined) {
    return undefined;
  }
  const record = environment.registry.get(windowId);
  if (!record) {
    return undefined;
  }
  return {
    windowId: record.id,
    kind: record.kind,
    workspacePath: record.workspacePath,
    filePath:
      record.activeFilePath !== undefined ? record.activeFilePath : (record.filePaths[0] ?? null),
    allowedRoots: [...record.allowedRoots],
  };
}

/**
 * 创建类型化 IPC handler：先校验 sender 与请求 schema，再调用业务处理器；
 * AppError 保留错误码/参数，未知错误仅写本地日志并脱敏为 UNKNOWN_ERROR。
 */
export function createIpcHandler<TReq, TRes>(
  schema: ZodType<TReq>,
  handler: (req: TReq, sender: WindowContext) => Promise<TRes>,
): (event: IpcSenderEvent, payload: unknown) => Promise<IpcResult<TRes>> {
  return async (event, payload) => {
    const sender = resolveSenderContext(event);
    if (!sender) {
      return invalidPayload();
    }
    const parsed = schema.safeParse(payload);
    if (!parsed.success) {
      return invalidPayload();
    }
    try {
      const data = await handler(parsed.data, sender);
      return { ok: true, data };
    } catch (error) {
      if (error instanceof AppError) {
        return { ok: false, error: error.toPayload() };
      }
      if (environment) {
        try {
          environment.logError?.('IPC handler failed with an unexpected error', error);
        } catch {
          // 日志失败不得影响错误响应
        }
      }
      return { ok: false, error: { code: 'UNKNOWN_ERROR' } };
    }
  };
}
