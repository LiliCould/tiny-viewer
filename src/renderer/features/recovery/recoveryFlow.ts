import { DEFAULT_EDITOR_MODE } from '../../../shared/constants/editor';
import { decodeTinyViewerError, type ErrorPayload } from '../../../shared/errors';
import type { RecoveryDraft, RecoveryState } from '../../../shared/schemas/recovery';
import type { TinyViewerApi, WindowContext } from '../../../shared/types';
import type { DocumentMeta, DocumentStoreApi } from '../../stores/documentStore';
import { resetWindowDocuments, type DocumentActionController } from '../documents/documentActions';
import { isPathWithin, parentFolder, samePath } from '../documents/pathUtils';
import { syncWindowDocuments } from '../documents/windowSync';

/** 静态状态标签 key 映射；禁止动态拼接翻译 key。 */
const RECOVERY_STATE_LABEL_KEYS: Record<RecoveryState, string> = {
  unsaved: 'recovery.state.unsaved',
  'normal-dirty': 'recovery.state.normalDirty',
  conflict: 'recovery.state.conflict',
  missing: 'recovery.state.missing',
};

export function recoveryStateLabelKey(state: RecoveryState): string {
  return RECOVERY_STATE_LABEL_KEYS[state];
}

export interface RestoredDocument {
  meta: DocumentMeta;
  text: string;
}

/**
 * 根据草稿与当前磁盘状态构建恢复后的文档元数据：
 * 恢复出的文档一律为脏；磁盘变更进入冲突、删除进入 missing，
 * 但都不自动重载或覆盖磁盘内容。
 */
export function buildRestoredDocument(
  draft: RecoveryDraft,
  state: RecoveryState,
  currentVersion?: string,
): RestoredDocument {
  const meta: DocumentMeta = {
    id: draft.id,
    kind: draft.filePath !== null ? 'file' : 'untitled',
    filePath: draft.filePath,
    title: draft.title,
    dirty: true,
    baselineVersion: draft.baselineVersion,
    encoding: draft.encoding,
    eol: draft.eol,
    mode: DEFAULT_EDITOR_MODE,
    missing: state === 'missing',
    conflict:
      state === 'conflict' ? { currentVersion: currentVersion ?? '', keepMine: false } : null,
  };
  return { meta, text: draft.text };
}

export interface RestoreDraftFlowApi {
  recovery: Pick<TinyViewerApi['recovery'], 'load' | 'writeDraft'>;
  window: Pick<TinyViewerApi['window'], 'getContext' | 'syncDocuments'>;
}

export interface RestoreDraftInWindowDeps {
  api: RestoreDraftFlowApi;
  controller: DocumentActionController;
  documentStore: DocumentStoreApi;
  setContext?(context: WindowContext): void;
  setTitle?(title: string): void;
  now?(): number;
}

export type RestoreDraftInWindowResult =
  | { status: 'restored'; docId: string }
  | { status: 'focused'; docId: string }
  | { status: 'failed'; error: ErrorPayload };

function findOpenDocument(
  docs: Record<string, DocumentMeta>,
  draft: RecoveryDraft,
): DocumentMeta | undefined {
  const byId = docs[draft.id];
  if (byId !== undefined) {
    return byId;
  }
  const filePath = draft.filePath;
  if (filePath === null) {
    return undefined;
  }
  return Object.values(docs).find(
    (doc) => doc.filePath !== null && samePath(doc.filePath, filePath),
  );
}

function nextUpdatedAt(previousUpdatedAt: number, now: number): number {
  return now > previousUpdatedAt ? now : previousUpdatedAt + 1;
}

/**
 * 在目标窗口执行一次草稿恢复：
 * 1. 重新从主进程加载草稿并实时计算磁盘状态；同路径/同 id 已打开时仅聚焦并保留草稿；
 * 2. 单文件窗口先清理旧内容，再创建全新 EditorState 与脏元数据；
 * 3. 立即以新 `updatedAt` 覆盖同一 id 草稿（不先删除），随后绑定窗口上下文并同步占用；
 * 4. 后续保存成功或丢弃文档时由既有流程清理草稿。
 */
export async function restoreDraftInWindow(
  draftId: string,
  deps: RestoreDraftInWindowDeps,
): Promise<RestoreDraftInWindowResult> {
  try {
    const loaded = await deps.api.recovery.load({ id: draftId });
    const existing = findOpenDocument(deps.documentStore.getState().docs, loaded.draft);
    if (existing !== undefined) {
      deps.documentStore.getState().activate(existing.id);
      deps.setTitle?.(existing.title);
      return { status: 'focused', docId: existing.id };
    }

    const context = await deps.api.window.getContext();
    if (!context) {
      return { status: 'failed', error: { code: 'INVALID_PAYLOAD' } };
    }
    if (context.kind === 'single-file') {
      resetWindowDocuments(deps.controller, deps.documentStore);
    }

    const { meta, text } = buildRestoredDocument(loaded.draft, loaded.state, loaded.currentVersion);
    deps.controller.createDocument(meta.id, text);
    deps.documentStore.getState().addDocument(meta);

    const updatedAt = nextUpdatedAt(loaded.draft.updatedAt, deps.now?.() ?? Date.now());
    await deps.api.recovery.writeDraft({ ...loaded.draft, updatedAt });

    let nextContext: WindowContext | null = null;
    if (meta.filePath !== null) {
      const folder = parentFolder(meta.filePath);
      if (context.kind === 'single-file') {
        nextContext = {
          windowId: context.windowId,
          kind: 'single-file',
          workspacePath: null,
          filePath: meta.filePath,
          allowedRoots: [folder],
        };
      } else {
        const workspacePath =
          context.workspacePath !== null && isPathWithin(context.workspacePath, meta.filePath)
            ? context.workspacePath
            : folder;
        nextContext = {
          windowId: context.windowId,
          kind: 'workspace',
          workspacePath,
          filePath: meta.filePath,
          allowedRoots: [workspacePath],
        };
      }
    } else if (context.kind === 'single-file') {
      nextContext = {
        windowId: context.windowId,
        kind: 'single-file',
        workspacePath: null,
        filePath: null,
        allowedRoots: [...context.allowedRoots],
      };
    }

    if (nextContext !== null) {
      deps.setContext?.(nextContext);
    }
    deps.setTitle?.(meta.title);
    await syncWindowDocuments({
      api: { window: deps.api.window },
      documentStore: deps.documentStore,
    });
    return { status: 'restored', docId: meta.id };
  } catch (caught) {
    try {
      // 恢复失败时仍上报当前真实状态（通常为空），避免服务端预占的文件永久残留。
      await syncWindowDocuments(
        {
          api: { window: deps.api.window },
          documentStore: deps.documentStore,
        },
        { initialState: true },
      );
    } catch {
      // 同步失败不覆盖原始恢复错误。
    }
    return { status: 'failed', error: decodeTinyViewerError(caught).toPayload() };
  }
}
