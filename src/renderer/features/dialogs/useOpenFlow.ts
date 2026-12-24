import { useCallback, useEffect, useRef } from 'react';
import { decodeTinyViewerError, type ErrorPayload } from '../../../shared/errors';
import type { AppOnOpenRequestEvent } from '../../../shared/schemas/ipc';
import type { OpenChoice, TinyViewerApi, WindowContext } from '../../../shared/types';
import type { DocumentStoreApi } from '../../stores/documentStore';
import { useUiStore } from '../../stores/uiStore';
import {
  createUntitledDocument,
  openTargetInThisWindow,
  syncWindowDocuments,
  targetWouldReplaceDocuments,
  type DocumentActionApi,
  type DocumentActionController,
  type DocumentActionDeps,
} from '../documents/documentActions';
import { samePath } from '../documents/pathUtils';
import type { UnsavedGuard } from './useUnsavedGuard';

export interface OpenFlowApi extends DocumentActionApi {
  app: DocumentActionApi['app'] &
    Pick<TinyViewerApi['app'], 'newWindow' | 'onOpenRequest' | 'onNewUntitled' | 'restoreDraft'>;
  window: DocumentActionApi['window'] & Pick<TinyViewerApi['window'], 'onFocusFile'>;
}

export interface OpenFlowDeps {
  api: OpenFlowApi;
  controller: DocumentActionController;
  documentStore: DocumentStoreApi;
  guard: UnsavedGuard;
  getContext(): WindowContext | null;
  /** 当前语言下的未保存（untitled）文档标题。 */
  untitledTitle(): string;
  /** 开始新的打开流程时清理临时弹窗（如上次保存遗留的缺失提示）。 */
  onBeforeOpen?(): void;
  setContext?(context: WindowContext): void;
  setTitle?(title: string): void;
  setError?(error: ErrorPayload | null): void;
}

export interface OpenFlow {
  /** 处理统一打开提示（或本地 untitled 提示）的用户选择。 */
  handleOpenChoice(choice: OpenChoice): Promise<void>;
  /** 菜单“新建”命令：多标签窗口新增 untitled 标签，单文件窗口必要时复用打开提示。 */
  handleNewUntitled(): Promise<void>;
}

function toActionDeps(deps: OpenFlowDeps): DocumentActionDeps {
  return {
    api: deps.api,
    controller: deps.controller,
    documentStore: deps.documentStore,
    setContext: deps.setContext,
    setTitle: deps.setTitle,
    setError: deps.setError,
  };
}

async function resolveContext(deps: OpenFlowDeps): Promise<WindowContext | null> {
  try {
    return await deps.api.window.getContext();
  } catch {
    return deps.getContext();
  }
}

function reportError(deps: OpenFlowDeps, caught: unknown): void {
  deps.setError?.(decodeTinyViewerError(caught).toPayload());
}

async function createUntitledInCurrentWindow(
  deps: OpenFlowDeps,
  context: WindowContext,
): Promise<void> {
  await createUntitledDocument(context, toActionDeps(deps), deps.untitledTitle());
}

async function syncBeforeMainAction(deps: OpenFlowDeps): Promise<void> {
  try {
    await syncWindowDocuments(deps);
  } catch (caught) {
    // 同步失败时后续主进程校验仍会返回结构化错误；先把冲突等错误暴露给用户。
    reportError(deps, caught);
  }
}

/**
 * 统一打开流程：
 * - 订阅 appOnOpenRequest：ask 模式写入 uiStore 打开提示；direct 模式直接在本窗口打开；
 * - “当前窗口打开”先执行未保存守护，proceed 后再请求主进程确认并调用 openTargetInThisWindow；
 *   取消时只通知主进程结束等待，旧文档/窗口状态保持不变；
 * - “新建窗口打开”交给主进程创建新窗口并直接派发目标；
 * - 订阅 appOnNewUntitled（单页新建窗口）与 windowOnFocusFile（聚焦已有标签，未打开则记日志）。
 */
export function useOpenFlow(deps: OpenFlowDeps): OpenFlow {
  const depsRef = useRef(deps);
  depsRef.current = deps;

  const handleOpenChoice = useCallback(async (choice: OpenChoice): Promise<void> => {
    const current = depsRef.current;
    const prompt = useUiStore.getState().openChoice;
    useUiStore.getState().setOpenChoice(null);
    if (!prompt) {
      return;
    }
    current.onBeforeOpen?.();
    current.setError?.(null);

    if (prompt.restoreDraftId !== undefined) {
      const draftId = prompt.restoreDraftId;
      if (choice === 'cancel') {
        try {
          await current.api.app.restoreDraft({ draftId, choice: 'cancel' });
        } catch {
          // 仅结束恢复提示；现有文档与窗口保持原样。
        }
        return;
      }
      if (choice === 'new-window') {
        try {
          await current.api.app.restoreDraft({ draftId, choice: 'new-window' });
        } catch (caught) {
          reportError(current, caught);
        }
        return;
      }
      const guardResult = await current.guard();
      if (guardResult !== 'proceed') {
        try {
          await current.api.app.restoreDraft({ draftId, choice: 'cancel' });
        } catch {
          // 未保存守护取消：保持旧内容、窗口绑定与草稿不变。
        }
        return;
      }
      await syncBeforeMainAction(current);
      try {
        await current.api.app.restoreDraft({ draftId, choice: 'current-window' });
      } catch (caught) {
        reportError(current, caught);
      }
      return;
    }

    if (prompt.untitled) {
      if (choice === 'cancel') {
        return;
      }
      if (choice === 'new-window') {
        try {
          await current.api.app.newWindow({ untitled: true });
        } catch (caught) {
          reportError(current, caught);
        }
        return;
      }
      const guardResult = await current.guard();
      if (guardResult !== 'proceed') {
        return;
      }
      const context = await resolveContext(current);
      if (!context) {
        current.setError?.({ code: 'INVALID_PAYLOAD' });
        return;
      }
      await createUntitledInCurrentWindow(current, context);
      return;
    }

    if (choice === 'new-window') {
      await syncBeforeMainAction(current);
      try {
        await current.api.app.openTarget({ target: prompt.target, choice: 'new-window' });
      } catch (caught) {
        reportError(current, caught);
      }
      return;
    }

    if (choice === 'cancel') {
      if (prompt.mode === 'ask') {
        try {
          await current.api.app.openTarget({ target: prompt.target, choice: 'cancel' });
        } catch {
          // 取消只需结束主进程等待，失败不改变本窗口状态。
        }
      }
      return;
    }

    if (prompt.mode === 'direct') {
      const context = await resolveContext(current);
      if (!context) {
        current.setError?.({ code: 'INVALID_PAYLOAD' });
        return;
      }
      const result = await openTargetInThisWindow(prompt.target, context, toActionDeps(current), {
        replace: false,
      });
      if (result.status === 'failed') {
        current.setError?.(result.error);
      }
      return;
    }

    const guardResult = await current.guard();
    if (guardResult !== 'proceed') {
      try {
        await current.api.app.openTarget({ target: prompt.target, choice: 'cancel' });
      } catch {
        // 结束主进程等待；本地文档保持原样。
      }
      return;
    }

    await syncBeforeMainAction(current);
    let response;
    try {
      response = await current.api.app.openTarget({
        target: prompt.target,
        choice: 'current-window',
      });
    } catch (caught) {
      reportError(current, caught);
      return;
    }
    if (response.status !== 'opened-current') {
      return;
    }

    const context = await resolveContext(current);
    if (!context) {
      current.setError?.({ code: 'INVALID_PAYLOAD' });
      return;
    }
    const result = await openTargetInThisWindow(prompt.target, context, toActionDeps(current), {
      replace: true,
    });
    if (result.status === 'failed') {
      current.setError?.(result.error);
    }
  }, []);

  const handleNewUntitled = useCallback(async (): Promise<void> => {
    const current = depsRef.current;
    const context = current.getContext();
    if (!context) {
      return;
    }
    current.setError?.(null);
    if (context.kind === 'workspace') {
      await createUntitledInCurrentWindow(current, context);
      return;
    }
    if (current.documentStore.getState().tabOrder.length === 0) {
      await createUntitledInCurrentWindow(current, context);
      return;
    }
    useUiStore.getState().setOpenChoice({
      target: { kind: 'file', path: '' },
      mode: 'ask',
      untitled: true,
    });
  }, []);

  useEffect(() => {
    const api = deps.api;

    const openDirectly = (target: AppOnOpenRequestEvent['target']): void => {
      void (async () => {
        const current = depsRef.current;
        current.onBeforeOpen?.();
        current.setError?.(null);
        const context = await resolveContext(current);
        if (!context) {
          current.setError?.({ code: 'INVALID_PAYLOAD' });
          try {
            await syncWindowDocuments(current, { initialState: true });
          } catch {
            // 上下文获取失败时尽力上报初始空状态以释放可能的主进程预占。
          }
          return;
        }
        // 防御：direct 目标若会替换本地文档且存在未保存内容，仍先走统一未保存守护；
        // 正常路径下主进程已通过 syncDocuments 得知本地文档而不会误判为空窗口。
        if (targetWouldReplaceDocuments(target, context, current.documentStore)) {
          const guardResult = await current.guard();
          if (guardResult !== 'proceed') {
            return;
          }
        }
        const result = await openTargetInThisWindow(target, context, toActionDeps(current), {
          replace: false,
        });
        if (result.status === 'failed') {
          current.setError?.(result.error);
        }
      })();
    };

    const unsubscribeOpen = api.app.onOpenRequest((event) => {
      if (event.mode === 'ask') {
        const prompt = {
          target: event.target,
          mode: 'ask' as const,
          ...(event.restoreDraftId === undefined ? {} : { restoreDraftId: event.restoreDraftId }),
        };
        useUiStore.getState().setOpenChoice(prompt);
        return;
      }
      openDirectly(event.target);
    });

    const unsubscribeNewUntitled = api.app.onNewUntitled(() => {
      void (async () => {
        const current = depsRef.current;
        const context = await resolveContext(current);
        if (!context) {
          return;
        }
        await createUntitledInCurrentWindow(current, context);
      })();
    });

    const unsubscribeFocus = api.window.onFocusFile(({ filePath }) => {
      const current = depsRef.current;
      const found = Object.values(current.documentStore.getState().docs).find(
        (doc) => doc.filePath !== null && samePath(doc.filePath, filePath),
      );
      if (found) {
        current.documentStore.getState().activate(found.id);
        return;
      }
      void current.api.app
        .logWrite({
          level: 'warn',
          message: 'Focus file ignored because no matching tab is open',
          detail: filePath,
        })
        .catch(() => undefined);
    });

    return () => {
      unsubscribeOpen();
      unsubscribeNewUntitled();
      unsubscribeFocus();
    };
  }, [deps.api]);

  return { handleOpenChoice, handleNewUntitled };
}
