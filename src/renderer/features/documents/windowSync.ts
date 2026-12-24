import type { WindowSyncDocumentsRequest } from '../../../shared/schemas/ipc';
import type { TinyViewerApi } from '../../../shared/types';
import type { DocumentMeta, DocumentStoreApi } from '../../stores/documentStore';
import { samePath } from './pathUtils';

export interface SyncWindowDocumentsOverrides {
  activeFilePath?: string | null;
  /** 初次打开/恢复处理完成后的最终状态报告；为空也覆盖主进程预占。 */
  initialState?: boolean;
}

/** 根据本地文档元数据构造同步到主进程的窗口文档状态。 */
export function buildWindowDocumentState(
  documentStore: DocumentStoreApi,
  overrides: SyncWindowDocumentsOverrides = {},
): WindowSyncDocumentsRequest {
  const state = documentStore.getState();
  const ordered = state.tabOrder
    .map((id) => state.docs[id])
    .filter((doc): doc is DocumentMeta => doc !== undefined);
  const filePaths = ordered
    .map((doc) => doc.filePath)
    .filter((filePath): filePath is string => filePath !== null);
  const activeFilePath =
    overrides.activeFilePath !== undefined
      ? overrides.activeFilePath
      : state.activeId === null
        ? null
        : (state.docs[state.activeId]?.filePath ?? null);
  if (
    activeFilePath !== null &&
    !filePaths.some((candidate) => samePath(candidate, activeFilePath))
  ) {
    filePaths.push(activeFilePath);
  }
  return {
    filePaths,
    activeFilePath,
    hasLocalDocuments: ordered.length > 0,
    ...(overrides.initialState === undefined ? {} : { initialState: overrides.initialState }),
  };
}

export interface SyncDocumentsDeps {
  api: { window: Pick<TinyViewerApi['window'], 'syncDocuments'> };
  documentStore: DocumentStoreApi;
}

/**
 * 将本窗口当前打开的文档（含仅存在于渲染进程的 untitled 文档）同步给主进程：
 * 更新窗口注册表的 filePaths/活动文件/本地文档标记，并协调 openFiles 占用。
 */
export async function syncWindowDocuments(
  deps: SyncDocumentsDeps,
  overrides: SyncWindowDocumentsOverrides = {},
): Promise<void> {
  await deps.api.window.syncDocuments(buildWindowDocumentState(deps.documentStore, overrides));
}
