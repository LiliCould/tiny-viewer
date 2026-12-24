import { useEffect, useRef } from 'react';
import { decodeTinyViewerError } from '../../../shared/errors';
import type { FileChangeEvent } from '../../../shared/schemas/documents';
import type { TinyViewerApi } from '../../../shared/types';
import type { DocumentMeta, DocumentStoreApi } from '../../stores/documentStore';
import { useUiStore } from '../../stores/uiStore';
import { samePath } from '../documents/pathUtils';

export interface ExternalChangeApi {
  file: Pick<TinyViewerApi['file'], 'checkVersion' | 'read' | 'onExternalChange'>;
  app?: Pick<TinyViewerApi['app'], 'logWrite'>;
}

export interface ExternalChangeController {
  replaceText(docId: string, text: string, options?: { suppressDirty?: boolean }): void;
  /** 真实 EditorController 提供：重建 EditorState 以重置撤销历史。 */
  resetText?(docId: string, text: string): void;
  getText?(docId: string): string;
}

export interface ExternalChangeDeps {
  api: ExternalChangeApi;
  store: DocumentStoreApi;
  controller: ExternalChangeController;
  notify?(messageKey: string, params?: Record<string, string | number>): void;
  log?(message: string, detail?: string): void;
}

function findDocumentByPath(store: DocumentStoreApi, filePath: string): DocumentMeta | undefined {
  return Object.values(store.getState().docs).find(
    (doc) => doc.filePath !== null && samePath(doc.filePath, filePath),
  );
}

function logWarning(deps: ExternalChangeDeps, message: string, detail?: string): void {
  if (deps.log) {
    deps.log(message, detail);
    return;
  }
  const logWrite = deps.api.app?.logWrite;
  if (!logWrite) {
    return;
  }
  try {
    void Promise.resolve(
      logWrite({
        level: 'warn',
        message,
        ...(detail === undefined ? {} : { detail }),
      }),
    ).catch(() => undefined);
  } catch {
    // 日志失败不得影响文档状态
  }
}

/**
 * 处理主进程转发的单个文件外部变更事件：
 * - `deleted`：标记 missing，保留正文、脏状态与基线；
 * - `changed`：先核对当前版本，与基线一致则忽略；
 *   干净文档静默重载并重置撤销历史；脏文档或已有冲突/缺失时进入冲突而不重载。
 */
export async function handleExternalFileChange(
  event: FileChangeEvent,
  deps: ExternalChangeDeps,
): Promise<void> {
  const initial = findDocumentByPath(deps.store, event.filePath);
  if (!initial) {
    return;
  }

  if (event.kind === 'deleted') {
    deps.store.getState().updateDocument(initial.id, { missing: true });
    return;
  }

  if (initial.filePath === null) {
    return;
  }

  let checked;
  try {
    checked = await deps.api.file.checkVersion({ filePath: initial.filePath });
  } catch (caught) {
    logWarning(deps, 'Failed to check external change version', decodeTinyViewerError(caught).code);
    return;
  }

  const afterCheck = deps.store.getState().docs[initial.id];
  if (!afterCheck) {
    return;
  }
  if (!checked.exists) {
    deps.store.getState().updateDocument(initial.id, { missing: true });
    return;
  }
  if (afterCheck.baselineVersion !== null && checked.version === afterCheck.baselineVersion) {
    return;
  }

  const canSilentlyReload =
    !afterCheck.dirty && afterCheck.conflict === null && !afterCheck.missing;
  if (!canSilentlyReload) {
    deps.store.getState().updateDocument(initial.id, {
      conflict: { currentVersion: checked.version, keepMine: false },
    });
    return;
  }

  if (afterCheck.filePath === null) {
    return;
  }
  let disk;
  try {
    disk = await deps.api.file.read({ filePath: afterCheck.filePath });
  } catch (caught) {
    const error = decodeTinyViewerError(caught);
    if (error.code === 'FILE_NOT_FOUND') {
      deps.store.getState().updateDocument(initial.id, { missing: true });
    } else {
      logWarning(deps, 'Failed to reload externally changed file', error.code);
    }
    return;
  }

  const latest = deps.store.getState().docs[initial.id];
  if (!latest) {
    return;
  }
  // IPC 往返期间文档可能被用户编辑、切换路径或进入冲突/缺失：不得用旧磁盘内容覆盖新状态。
  if (latest.filePath === null || !samePath(latest.filePath, afterCheck.filePath)) {
    return;
  }
  if (latest.dirty) {
    deps.store.getState().updateDocument(initial.id, {
      conflict: { currentVersion: disk.version, keepMine: false },
    });
    return;
  }
  if (latest.conflict !== null || latest.missing) {
    return;
  }
  try {
    if (deps.controller.resetText) {
      deps.controller.resetText(initial.id, disk.text);
    } else {
      deps.controller.replaceText(initial.id, disk.text, { suppressDirty: true });
    }
  } catch (caught) {
    logWarning(deps, 'Failed to replace editor content after external change', String(caught));
    return;
  }
  deps.store.getState().updateDocument(initial.id, {
    baselineVersion: disk.version,
    encoding: disk.encoding,
    eol: disk.eol,
    dirty: false,
    conflict: null,
    missing: false,
  });
  const notify =
    deps.notify ??
    ((messageKey: string, params?: Record<string, string | number>) => {
      useUiStore.getState().notify(messageKey, params);
    });
  notify('file.reloaded', { title: latest.title });
}

export interface UseExternalChangeOptions {
  api: ExternalChangeApi;
  store: DocumentStoreApi;
  controller: ExternalChangeController;
}

/** 订阅主进程文件外部变更事件并交由当前窗口文档状态处理。 */
export function useExternalChange({ api, store, controller }: UseExternalChangeOptions): void {
  const depsRef = useRef<ExternalChangeDeps>({ api, store, controller });
  depsRef.current = { api, store, controller };

  useEffect(() => {
    const unsubscribe = api.file.onExternalChange((event) => {
      void handleExternalFileChange(event, depsRef.current);
    });
    return () => {
      unsubscribe();
    };
  }, [api]);
}
