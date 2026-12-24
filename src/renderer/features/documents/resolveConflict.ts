import { decodeTinyViewerError, type ErrorPayload } from '../../../shared/errors';
import type { TinyViewerApi } from '../../../shared/types';
import type { DocumentStoreApi } from '../../stores/documentStore';

export interface ResolveConflictApi {
  file: Pick<TinyViewerApi['file'], 'read'>;
  recovery?: Pick<TinyViewerApi['recovery'], 'clearDraft'>;
  window?: Pick<TinyViewerApi['window'], 'syncDocuments'>;
}

export interface ResolveConflictController {
  replaceText(docId: string, text: string, options?: { suppressDirty?: boolean }): void;
  /** 可选：以全新 EditorState 替换正文并清空撤销历史（真实 EditorController 提供）。 */
  resetText?(docId: string, text: string): void;
}

export type ResolveConflictAction = 'load-disk' | 'keep-mine';

export interface ResolveConflictDeps {
  api: ResolveConflictApi;
  store: DocumentStoreApi;
  controller: ResolveConflictController;
}

export type ResolveConflictResult =
  { status: 'resolved' } | { status: 'failed'; error: ErrorPayload };

/**
 * 处理外部修改冲突：
 * - `load-disk`：用磁盘内容静默替换编辑器状态（重置撤销历史、不触发 dirty），更新基线与编码并清理草稿；
 * - `keep-mine`：保留正文并保持脏状态，标记 `conflict.keepMine`，下次保存前须确认覆盖磁盘版本。
 * 调用方负责在 `load-disk` 前确认放弃本地修改；取消时不得调用本函数。
 */
export async function resolveConflict(
  docId: string,
  action: ResolveConflictAction,
  deps: ResolveConflictDeps,
): Promise<ResolveConflictResult> {
  const meta = deps.store.getState().docs[docId];
  if (!meta) {
    return { status: 'failed', error: { code: 'INVALID_PAYLOAD' } };
  }

  if (action === 'keep-mine') {
    deps.store.getState().updateDocument(docId, {
      dirty: true,
      conflict: {
        currentVersion: meta.conflict?.currentVersion ?? meta.baselineVersion ?? '',
        keepMine: true,
      },
    });
    return { status: 'resolved' };
  }

  if (meta.filePath === null) {
    return { status: 'failed', error: { code: 'INVALID_PAYLOAD' } };
  }

  try {
    const disk = await deps.api.file.read({ filePath: meta.filePath });
    if (deps.controller.resetText) {
      deps.controller.resetText(docId, disk.text);
    } else {
      deps.controller.replaceText(docId, disk.text, { suppressDirty: true });
    }
    deps.store.getState().updateDocument(docId, {
      baselineVersion: disk.version,
      encoding: disk.encoding,
      eol: disk.eol,
      dirty: false,
      conflict: null,
      missing: false,
    });
    if (deps.api.recovery) {
      try {
        await deps.api.recovery.clearDraft(docId);
      } catch {
        // 草稿清理失败不影响已加载的磁盘内容
      }
    }
    return { status: 'resolved' };
  } catch (caught) {
    return { status: 'failed', error: decodeTinyViewerError(caught).toPayload() };
  }
}
