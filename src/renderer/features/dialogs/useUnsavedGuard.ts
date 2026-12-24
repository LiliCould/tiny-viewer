/** 待确认的脏文档元数据；不含正文。 */
export interface UnsavedGuardDoc {
  id: string;
  title: string;
}

export type UnsavedChoice = 'save' | 'discard' | 'cancel';
export type UnsavedGuardResult = 'proceed' | 'cancelled';

export interface UnsavedGuardDeps {
  /** 返回当前所有脏文档（按标签顺序）。 */
  getDirtyDocs(): UnsavedGuardDoc[];
  /** 弹出未保存对话框并等待用户选择本文件的保存/放弃/取消。 */
  requestChoice(doc: UnsavedGuardDoc): Promise<UnsavedChoice>;
  /** 保存单个文档；返回 false 表示保存失败或取消保存，视作取消本次守护。 */
  saveDocument(docId: string): Promise<boolean>;
}

export type UnsavedGuard = (docs?: string[]) => Promise<UnsavedGuardResult>;

/**
 * 统一未保存守护：
 * 逐个询问脏文档；保存失败或任一取消立即返回 cancelled 且不改变任何文档；
 * 全部通过才返回 proceed。调用方只能在 proceed 后关闭标签、替换窗口内容、
 * 切换工作区、移除项目或关闭窗口。
 */
export interface WindowCloseHandlerDeps {
  guard: UnsavedGuard;
  confirmCloseWindow(request: { windowId: string; confirmed: boolean }): Promise<unknown>;
  onError?(error: unknown): void;
}

/**
 * 处理主进程窗口关闭请求：guard 全部文档后才确认关闭；任一取消或异常都回传
 * confirmed:false 保持窗口打开，避免脏文档被静默丢弃。
 */
export function createWindowCloseHandler(
  deps: WindowCloseHandlerDeps,
): (windowId: string) => Promise<void> {
  return async (windowId: string): Promise<void> => {
    let confirmed = false;
    try {
      confirmed = (await deps.guard()) === 'proceed';
    } catch {
      confirmed = false;
    }
    try {
      await deps.confirmCloseWindow({ windowId, confirmed });
    } catch (error) {
      deps.onError?.(error);
    }
  };
}

export function createUnsavedGuard(deps: UnsavedGuardDeps): UnsavedGuard {
  return async (docs?: string[]): Promise<UnsavedGuardResult> => {
    const dirtyDocs = deps.getDirtyDocs();
    const selected =
      docs === undefined ? dirtyDocs : dirtyDocs.filter((doc) => docs.includes(doc.id));
    for (const doc of selected) {
      let choice: UnsavedChoice;
      try {
        choice = await deps.requestChoice({ id: doc.id, title: doc.title });
      } catch {
        return 'cancelled';
      }
      if (choice === 'cancel') {
        return 'cancelled';
      }
      if (choice === 'discard') {
        continue;
      }
      if (choice === 'save') {
        let saved = false;
        try {
          saved = await deps.saveDocument(doc.id);
        } catch {
          saved = false;
        }
        if (!saved) {
          return 'cancelled';
        }
      }
    }
    return 'proceed';
  };
}
