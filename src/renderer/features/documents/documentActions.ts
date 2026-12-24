import { MARKDOWN_EXTENSION } from '../../../shared/constants/app';
import { decodeTinyViewerError, type ErrorPayload } from '../../../shared/errors';
import type { WindowSyncDocumentsRequest } from '../../../shared/schemas/ipc';
import type { OpenTarget, TinyViewerApi, WindowContext } from '../../../shared/types';
import type { DocumentMeta, DocumentStoreApi } from '../../stores/documentStore';
import { baseName, isPathWithin, parentFolder, samePath } from './pathUtils';

/** documentActions 所需 IPC 能力的最小集合，便于单测注入轻量伪造实现。 */
export interface DocumentActionApi {
  app: Pick<TinyViewerApi['app'], 'openTarget' | 'logWrite'>;
  window: Pick<TinyViewerApi['window'], 'getContext' | 'syncDocuments'>;
  workspace: Pick<TinyViewerApi['workspace'], 'addProject' | 'getTree' | 'listProjects'>;
  file: Pick<TinyViewerApi['file'], 'read' | 'save' | 'saveAs'>;
  dialog: Pick<TinyViewerApi['dialog'], 'saveFile'>;
}

/** 文档动作所需的编辑器控制器最小接口。 */
export interface DocumentActionController {
  createDocument(docId: string, text: string): void;
  destroyDocument(docId: string): void;
  getText(docId: string): string;
}

export interface DocumentActionDeps {
  api: DocumentActionApi;
  controller: DocumentActionController;
  documentStore: DocumentStoreApi;
  setContext?(context: WindowContext): void;
  setTitle?(title: string): void;
  setError?(error: ErrorPayload | null): void;
}

export interface OpenTargetInWindowOptions {
  /** 调用方已确认替换窗口内容时使用，强制清空旧标签。 */
  replace?: boolean;
}

export type OpenTargetInWindowResult =
  | { status: 'opened'; docId?: string }
  | { status: 'focused'; docId?: string; filePath?: string }
  | { status: 'failed'; error: ErrorPayload };

let documentSequence = 0;

function createDocumentId(): string {
  documentSequence += 1;
  return `doc-${Date.now().toString(36)}-${documentSequence.toString(36)}`;
}

/** 根据本地文档元数据构造同步到主进程的窗口文档状态。 */
export function buildWindowDocumentState(
  documentStore: DocumentStoreApi,
  overrides: { activeFilePath?: string | null } = {},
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
  overrides: { activeFilePath?: string | null } = {},
): Promise<void> {
  await deps.api.window.syncDocuments(buildWindowDocumentState(deps.documentStore, overrides));
}

async function trySyncWindowDocuments(
  deps: SyncDocumentsDeps,
  overrides: { activeFilePath?: string | null } = {},
): Promise<void> {
  try {
    await syncWindowDocuments(deps, overrides);
  } catch {
    // 同步失败不阻断已完成的文档操作；后续显式同步或主进程提示仍会纠正状态。
  }
}

/**
 * 判断在当前窗口直接打开目标是否会替换（清空/重置）现有文档，
 * 供 direct 事件处理方在内容替换前执行未保存守护。
 */
export function targetWouldReplaceDocuments(
  target: OpenTarget,
  context: WindowContext,
  documentStore: DocumentStoreApi,
): boolean {
  const docs = Object.values(documentStore.getState().docs);
  if (target.kind === 'folder') {
    return docs.length > 0;
  }
  const filePath = target.path;
  if (docs.some((doc) => doc.filePath !== null && samePath(doc.filePath, filePath))) {
    return false;
  }
  if (context.kind === 'single-file') {
    return docs.length > 0;
  }
  const workspacePath =
    context.workspacePath !== null && isPathWithin(context.workspacePath, filePath)
      ? context.workspacePath
      : parentFolder(filePath);
  const workspaceChanged =
    context.workspacePath !== null && !samePath(context.workspacePath, workspacePath);
  const hasStaleDocs = docs.some(
    (doc) => doc.filePath !== null && !isPathWithin(workspacePath, doc.filePath),
  );
  return workspaceChanged || hasStaleDocs;
}

/** 销毁控制器与 store 中的全部窗口文档，回到无标签状态。 */
export function resetWindowDocuments(
  controller: DocumentActionController,
  documentStore: DocumentStoreApi,
): void {
  const ids = Object.keys(documentStore.getState().docs);
  for (const id of ids) {
    controller.destroyDocument(id);
  }
  documentStore.getState().reset();
}

/** 关闭单个标签：同步清理编辑器状态与文档元数据。 */
export function closeDocumentInWindow(docId: string, deps: DocumentActionDeps): void {
  deps.controller.destroyDocument(docId);
  deps.documentStore.getState().removeDocument(docId);
}

/**
 * 在当前窗口内执行已协调好的打开目标：
 * - folder：重置文档、绑定工作区上下文、加载文件树并更新标题；
 * - file：按窗口类型决定工作区绑定，读取文件并在 store/controller 中创建文档；
 * 文件已在本地标签打开时直接聚焦；`FILE_ALREADY_OPEN` 时请求主进程聚焦已有会话；
 * 其他失败保持空文档/欢迎态并返回错误载荷，由调用方展示本地化错误。
 */
export async function openTargetInThisWindow(
  target: OpenTarget,
  context: WindowContext,
  deps: DocumentActionDeps,
  options: OpenTargetInWindowOptions = {},
): Promise<OpenTargetInWindowResult> {
  if (target.kind === 'folder') {
    const folderPath = target.path;
    resetWindowDocuments(deps.controller, deps.documentStore);
    const nextContext: WindowContext = {
      windowId: context.windowId,
      kind: 'workspace',
      workspacePath: folderPath,
      filePath: null,
      allowedRoots: [folderPath],
    };
    deps.setContext?.(nextContext);
    try {
      await deps.api.workspace.getTree({ workspacePath: folderPath });
      const title = baseName(folderPath);
      deps.setTitle?.(title);
      await trySyncWindowDocuments(deps);
      return { status: 'opened' };
    } catch (caught) {
      await trySyncWindowDocuments(deps);
      return { status: 'failed', error: decodeTinyViewerError(caught).toPayload() };
    }
  }

  const filePath = target.path;
  const existingLocal = Object.values(deps.documentStore.getState().docs).find(
    (doc) => doc.filePath !== null && samePath(doc.filePath, filePath),
  );
  if (existingLocal) {
    deps.documentStore.getState().activate(existingLocal.id);
    deps.setTitle?.(existingLocal.title);
    await trySyncWindowDocuments(deps);
    return { status: 'focused', docId: existingLocal.id, filePath };
  }

  const isWorkspaceWindow = context.kind === 'workspace';
  const workspacePath = isWorkspaceWindow
    ? context.workspacePath !== null && isPathWithin(context.workspacePath, filePath)
      ? context.workspacePath
      : parentFolder(filePath)
    : null;

  const currentDocs = Object.values(deps.documentStore.getState().docs);
  const workspaceChanged =
    isWorkspaceWindow &&
    context.workspacePath !== null &&
    workspacePath !== null &&
    !samePath(context.workspacePath, workspacePath);
  const hasStaleDocs =
    isWorkspaceWindow &&
    workspacePath !== null &&
    currentDocs.some((doc) => doc.filePath !== null && !isPathWithin(workspacePath, doc.filePath));
  const shouldReset =
    context.kind === 'single-file' || options.replace === true || workspaceChanged || hasStaleDocs;
  if (shouldReset) {
    resetWindowDocuments(deps.controller, deps.documentStore);
  }

  try {
    if (isWorkspaceWindow && workspacePath !== null) {
      await deps.api.workspace.addProject({ folderPath: workspacePath });
    }
    const file = await deps.api.file.read({ filePath });
    const docId = createDocumentId();
    deps.controller.createDocument(docId, file.text);
    const title = baseName(file.filePath);
    deps.documentStore.getState().addDocument({
      id: docId,
      kind: 'file',
      filePath: file.filePath,
      title,
      dirty: false,
      baselineVersion: file.version,
      encoding: file.encoding,
      eol: file.eol,
      conflict: null,
      missing: false,
    });
    const nextContext: WindowContext =
      isWorkspaceWindow && workspacePath !== null
        ? {
            windowId: context.windowId,
            kind: 'workspace',
            workspacePath,
            filePath: file.filePath,
            allowedRoots: [workspacePath],
          }
        : {
            windowId: context.windowId,
            kind: 'single-file',
            workspacePath: null,
            filePath: file.filePath,
            allowedRoots: [parentFolder(file.filePath)],
          };
    deps.setContext?.(nextContext);
    deps.setTitle?.(title);
    await trySyncWindowDocuments(deps);
    return { status: 'opened', docId };
  } catch (caught) {
    await trySyncWindowDocuments(deps);
    const appError = decodeTinyViewerError(caught);
    if (appError.code === 'FILE_ALREADY_OPEN') {
      try {
        await deps.api.app.openTarget({ target: { kind: 'file', path: filePath } });
      } catch {
        // 聚焦已有会话失败时仍向调用方返回聚焦结果，避免误报打开失败。
      }
      return { status: 'focused', filePath };
    }
    return { status: 'failed', error: appError.toPayload() };
  }
}

/** 在当前窗口创建新的未保存（untitled）文档；单文件窗口保证只保留唯一文档。 */
export async function createUntitledDocument(
  context: WindowContext,
  deps: DocumentActionDeps,
  title: string,
): Promise<string> {
  if (context.kind === 'single-file') {
    resetWindowDocuments(deps.controller, deps.documentStore);
  }
  const docId = createDocumentId();
  deps.controller.createDocument(docId, '');
  deps.documentStore.getState().addDocument({
    id: docId,
    kind: 'untitled',
    filePath: null,
    title,
    dirty: false,
    baselineVersion: null,
    encoding: 'utf8',
    eol: 'lf',
    conflict: null,
    missing: false,
  });
  if (context.kind === 'single-file') {
    deps.setContext?.({
      windowId: context.windowId,
      kind: 'single-file',
      workspacePath: null,
      filePath: null,
      allowedRoots: [...context.allowedRoots],
    });
  }
  deps.setTitle?.(title);
  // 关键：立即告知主进程窗口存在本地 untitled 文档，避免协调器把窗口误判为空而直接替换。
  await trySyncWindowDocuments(deps);
  return docId;
}

function ensureMarkdownFileName(title: string): string {
  return title.toLowerCase().endsWith(MARKDOWN_EXTENSION) ? title : `${title}${MARKDOWN_EXTENSION}`;
}

/**
 * 未保存确认守护使用的最小保存实现：
 * 现有文件先同步活动标签到主进程再走 file.save 并更新基线；untitled 走另存为对话框与
 * file.saveAs 并在成功后同步主进程窗口上下文/打开文件注册表。
 * 任务 15 会以完整的冲突/缺失 UI 保存流程替换该适配器；失败时一律返回 false 保持文档打开。
 */
export async function saveDocumentInWindow(
  docId: string,
  deps: DocumentActionDeps,
): Promise<boolean> {
  const meta = deps.documentStore.getState().docs[docId];
  if (!meta) {
    return true;
  }
  try {
    const text = deps.controller.getText(docId);
    if (meta.kind === 'untitled' || meta.filePath === null) {
      await syncWindowDocuments(deps);
      const picked = await deps.api.dialog.saveFile({
        suggestedName: ensureMarkdownFileName(meta.title),
      });
      if (picked.canceled) {
        return false;
      }
      const outcome = await deps.api.file.saveAs({
        filePath: picked.path,
        text,
        encoding: meta.encoding,
        eol: meta.eol,
        sourceFilePath: null,
      });
      if (outcome.status !== 'saved') {
        deps.setError?.({
          code: outcome.status === 'conflict' ? 'FILE_CONFLICT' : 'SAVE_FAILED',
          params: { path: picked.path },
        });
        return false;
      }
      const title = baseName(picked.path);
      deps.documentStore.getState().updateDocument(docId, {
        kind: 'file',
        filePath: picked.path,
        title,
        baselineVersion: outcome.version,
        dirty: false,
        conflict: null,
        missing: false,
      });
      deps.setTitle?.(title);
      await syncWindowDocuments(deps);
      return true;
    }

    let overrodeActiveFile = false;
    try {
      // 后台标签保存前把目标文件同步为主进程当前活动文件，确保 sender.filePath/注册表一致。
      await syncWindowDocuments(deps, { activeFilePath: meta.filePath });
      overrodeActiveFile = true;
      const outcome = await deps.api.file.save({
        filePath: meta.filePath,
        text,
        encoding: meta.encoding,
        eol: meta.eol,
        baseline:
          meta.baselineVersion === null
            ? { exists: false }
            : { exists: true, version: meta.baselineVersion },
      });
      if (outcome.status !== 'saved') {
        deps.setError?.({
          code: outcome.status === 'conflict' ? 'FILE_CONFLICT' : 'FILE_DELETED',
          params: { path: meta.filePath },
        });
        return false;
      }
      deps.documentStore.getState().updateDocument(docId, {
        baselineVersion: outcome.version,
        dirty: false,
        conflict: null,
        missing: false,
      });
      return true;
    } finally {
      if (overrodeActiveFile) {
        await trySyncWindowDocuments(deps);
      }
    }
  } catch (caught) {
    deps.setError?.(decodeTinyViewerError(caught).toPayload());
    return false;
  }
}
