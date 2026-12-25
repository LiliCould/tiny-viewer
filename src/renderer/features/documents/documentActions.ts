import { DEFAULT_EDITOR_MODE } from '../../../shared/constants/editor';
import { decodeTinyViewerError, type ErrorPayload } from '../../../shared/errors';
import type { OpenTarget, TinyViewerApi, WindowContext } from '../../../shared/types';
import type { DocumentStoreApi } from '../../stores/documentStore';
import { baseName, isPathWithin, parentFolder, samePath } from './pathUtils';
import { saveDocument, type SaveDocumentOptions } from './saveDocument';
import {
  buildWindowDocumentState,
  syncWindowDocuments,
  type SyncWindowDocumentsOverrides,
} from './windowSync';

export { buildWindowDocumentState, syncWindowDocuments };

/** documentActions 所需 IPC 能力的最小集合，便于单测注入轻量伪造实现。 */
export interface DocumentActionApi {
  app: Pick<TinyViewerApi['app'], 'openTarget' | 'logWrite'>;
  window: Pick<TinyViewerApi['window'], 'getContext' | 'syncDocuments'>;
  workspace: Pick<TinyViewerApi['workspace'], 'addProject' | 'getTree' | 'listProjects'>;
  file: Pick<TinyViewerApi['file'], 'read' | 'save' | 'saveAs'>;
  dialog: Pick<TinyViewerApi['dialog'], 'saveFile'> &
    Partial<Pick<TinyViewerApi['dialog'], 'message'>>;
  recovery?: Pick<TinyViewerApi['recovery'], 'clearDraft'>;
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

async function trySyncWindowDocuments(
  deps: DocumentActionDeps,
  overrides: SyncWindowDocumentsOverrides = {},
): Promise<void> {
  try {
    await syncWindowDocuments(deps, overrides);
  } catch (caught) {
    // 同步失败不阻断已完成的文档操作，但必须把占用冲突等错误暴露给用户。
    deps.setError?.(decodeTinyViewerError(caught).toPayload());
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
      mode: DEFAULT_EDITOR_MODE,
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
    // 初始打开失败时也必须把空状态作为最终报告同步给主进程，释放服务端预占。
    await trySyncWindowDocuments(deps, { initialState: true });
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
    mode: DEFAULT_EDITOR_MODE,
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

/**
 * 未保存确认守护使用的保存适配器：
 * 复用完整 saveDocument（冲突/缺失/另存为打开路径校验与草稿清理），
 * 返回 true 仅表示已经真正保存；失败时通过 setError 显示本地化错误。
 */
export async function saveDocumentInWindow(
  docId: string,
  deps: DocumentActionDeps,
  options: SaveDocumentOptions = {},
): Promise<boolean> {
  const meta = deps.documentStore.getState().docs[docId];
  if (!meta) {
    return true;
  }
  const result = await saveDocument(
    docId,
    {
      api: deps.api,
      store: deps.documentStore,
      controller: deps.controller,
      requestOverwriteConfirm: async (filePath) => {
        const message = deps.api.dialog.message;
        if (!message) {
          return false;
        }
        try {
          const response = await message({
            type: 'warning',
            messageKey: 'conflict.overwriteConfirm',
            params: { path: filePath },
            confirm: true,
          });
          return response.confirmed;
        } catch {
          return false;
        }
      },
    },
    options,
  );
  if (result.status === 'failed') {
    deps.setError?.(result.error);
  }
  if (result.status === 'saved') {
    const updated = deps.documentStore.getState().docs[docId];
    if (updated) {
      deps.setTitle?.(updated.title);
    }
    return true;
  }
  return false;
}
