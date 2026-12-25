import { MARKDOWN_EXTENSION } from '../../../shared/constants/app';
import { decodeTinyViewerError, type ErrorPayload } from '../../../shared/errors';
import type { TinyViewerApi } from '../../../shared/types';
import type { DocumentStoreApi } from '../../stores/documentStore';
import { baseName } from './pathUtils';
import { syncWindowDocuments } from './windowSync';

/** saveDocument 所需的最小 IPC 能力集合。 */
export interface SaveDocumentApi {
  file: Pick<TinyViewerApi['file'], 'save' | 'saveAs'>;
  dialog: Pick<TinyViewerApi['dialog'], 'saveFile'>;
  recovery?: Pick<TinyViewerApi['recovery'], 'clearDraft'>;
  window?: Pick<TinyViewerApi['window'], 'syncDocuments'>;
}

export interface SaveDocumentController {
  getText(docId: string): string;
  flushDocument?(docId: string): void;
}

export interface SaveDocumentDeps {
  api: SaveDocumentApi;
  store: DocumentStoreApi;
  controller: SaveDocumentController;
  requestOverwriteConfirm(filePath: string): Promise<boolean>;
}

export interface SaveDocumentOptions {
  saveAs?: boolean;
  /** 用户已确认在外部删除后重新创建原路径。 */
  recreate?: boolean;
}

export type SaveDocumentResult =
  | { status: 'saved' | 'cancelled' | 'conflict' | 'missing' }
  | { status: 'failed'; error: ErrorPayload };

function ensureMarkdownFileName(title: string): string {
  return title.toLowerCase().endsWith(MARKDOWN_EXTENSION) ? title : `${title}${MARKDOWN_EXTENSION}`;
}

async function trySyncWindow(
  api: SaveDocumentApi,
  store: DocumentStoreApi,
  overrides?: { activeFilePath?: string | null },
): Promise<void> {
  if (!api.window) {
    return;
  }
  try {
    await syncWindowDocuments({ api: { window: api.window }, documentStore: store }, overrides);
  } catch {
    // 同步失败不阻断已经成功的保存；后续 store 订阅或主进程校验仍会纠正状态。
  }
}

async function clearDraftQuietly(api: SaveDocumentApi, docId: string): Promise<void> {
  if (!api.recovery) {
    return;
  }
  try {
    await api.recovery.clearDraft(docId);
  } catch {
    // 草稿清理失败不影响磁盘保存结果
  }
}

/** 同一窗口文档 store 上按 docId 串行化保存，避免并发保存使用旧基线互相冲突。 */
const inFlightSaves = new WeakMap<DocumentStoreApi, Map<string, Promise<SaveDocumentResult>>>();

async function saveDocumentInternal(
  docId: string,
  deps: SaveDocumentDeps,
  options: SaveDocumentOptions,
): Promise<SaveDocumentResult> {
  const meta = deps.store.getState().docs[docId];
  if (!meta) {
    return { status: 'failed', error: { code: 'INVALID_PAYLOAD' } };
  }
  deps.controller.flushDocument?.(docId);
  const text = deps.controller.getText(docId);
  const useSaveAs = options.saveAs === true || meta.kind === 'untitled' || meta.filePath === null;

  try {
    if (useSaveAs) {
      const picked =
        meta.filePath !== null && meta.kind === 'file'
          ? await deps.api.dialog.saveFile({ defaultPath: meta.filePath })
          : await deps.api.dialog.saveFile({ suggestedName: ensureMarkdownFileName(meta.title) });
      if (picked.canceled) {
        return { status: 'cancelled' };
      }
      const sourceFilePath = meta.kind === 'file' && meta.filePath !== null ? meta.filePath : null;
      const outcome = await deps.api.file.saveAs({
        filePath: picked.path,
        text,
        encoding: meta.encoding,
        eol: meta.eol,
        sourceFilePath,
      });
      if (outcome.status === 'saved') {
        const title = baseName(picked.path);
        deps.store.getState().updateDocument(docId, {
          kind: 'file',
          filePath: picked.path,
          title,
          baselineVersion: outcome.version,
          dirty: false,
          conflict: null,
          missing: false,
        });
        await clearDraftQuietly(deps.api, docId);
        await trySyncWindow(deps.api, deps.store);
        return { status: 'saved' };
      }
      if (outcome.status === 'conflict') {
        deps.store.getState().updateDocument(docId, {
          conflict: { currentVersion: outcome.currentVersion, keepMine: false },
        });
        return { status: 'conflict' };
      }
      deps.store.getState().updateDocument(docId, { missing: true });
      return { status: 'missing' };
    }

    const filePath = meta.filePath;
    if (filePath === null) {
      return { status: 'failed', error: { code: 'INVALID_PAYLOAD' } };
    }
    const recreate = options.recreate === true;
    let overwrite = recreate;
    if (!recreate && meta.conflict?.keepMine === true) {
      const confirmed = await deps.requestOverwriteConfirm(filePath);
      if (!confirmed) {
        return { status: 'cancelled' };
      }
      overwrite = true;
    }
    const baseline =
      meta.baselineVersion === null
        ? ({ exists: false } as const)
        : ({ exists: true, version: meta.baselineVersion } as const);

    if (deps.api.window) {
      await trySyncWindow(deps.api, deps.store, { activeFilePath: filePath });
    }
    let outcome;
    try {
      outcome = await deps.api.file.save({
        filePath,
        text,
        encoding: meta.encoding,
        eol: meta.eol,
        baseline,
        ...(overwrite ? { overwrite: true } : {}),
        ...(recreate ? { recreate: true } : {}),
      });
    } finally {
      if (deps.api.window) {
        await trySyncWindow(deps.api, deps.store);
      }
    }

    if (outcome.status === 'saved') {
      deps.store.getState().updateDocument(docId, {
        baselineVersion: outcome.version,
        dirty: false,
        conflict: null,
        missing: false,
      });
      await clearDraftQuietly(deps.api, docId);
      return { status: 'saved' };
    }
    if (outcome.status === 'conflict') {
      deps.store.getState().updateDocument(docId, {
        conflict: { currentVersion: outcome.currentVersion, keepMine: false },
      });
      return { status: 'conflict' };
    }
    deps.store.getState().updateDocument(docId, { missing: true });
    return { status: 'missing' };
  } catch (caught) {
    return { status: 'failed', error: decodeTinyViewerError(caught).toPayload() };
  }
}

/**
 * 冲突安全的保存流程：
 * - untitled / 另存为：先弹保存对话框，再调用 file.saveAs（主进程校验目标未被其他标签打开）；
 * - 已有文件：携带原始基线调用 file.save；keep-mine 冲突在保存前确认覆盖；
 * - 只有 `saved` 才更新基线/清除脏标记/清理恢复草稿；
 * - `conflict` 写入冲突元数据但保留脏状态，`missing` 只标记缺失而不重建文件。
 * 同一文档已有保存在途时复用该 Promise，保证按键重复触发不会用旧基线并发写盘。
 */
export function saveDocument(
  docId: string,
  deps: SaveDocumentDeps,
  options: SaveDocumentOptions = {},
): Promise<SaveDocumentResult> {
  const existing = inFlightSaves.get(deps.store)?.get(docId);
  if (existing) {
    return existing;
  }
  let pending = inFlightSaves.get(deps.store);
  if (!pending) {
    pending = new Map<string, Promise<SaveDocumentResult>>();
    inFlightSaves.set(deps.store, pending);
  }
  const task = saveDocumentInternal(docId, deps, options).finally(() => {
    const current = inFlightSaves.get(deps.store);
    if (!current) {
      return;
    }
    current.delete(docId);
    if (current.size === 0) {
      inFlightSaves.delete(deps.store);
    }
  });
  pending.set(docId, task);
  return task;
}
