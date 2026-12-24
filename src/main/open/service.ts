import { stat } from 'node:fs/promises';
import path from 'node:path';
import { MARKDOWN_EXTENSION } from '../../shared/constants/app';
import { IPC_EVENTS, type IpcEventChannel } from '../../shared/constants/ipc';
import { AppError } from '../../shared/errors';
import type {
  AppOpenTargetRequest,
  AppOpenTargetResponse,
  AppRestoreDraftRequest,
  AppRestoreDraftResponse,
} from '../../shared/schemas/ipc';
import type { RecoveryDraft } from '../../shared/schemas/recovery';
import type { ConfigStore } from '../config/store';
import { isPathInside, normalizePath, pathKey } from '../platform/path';
import type { ProjectStore } from '../projects/store';
import type { WindowRegistry } from '../window/registry';
import type { WorkspaceService } from '../workspace/service';
import { decideOpen, parentFolder } from './coordinator';
import type { OpenFileRegistry } from './file-registry';
import type { OpenChoice, OpenTarget, PageMode, WindowContext } from '../../shared/types';

export const FOLDER_REQUIRES_MULTI_TAB_MESSAGE_KEY = 'open.folderRequiresMultiTab';

/** 主进程打开的本地化提示（实际对话框由 OpenUiPort 适配实现）。 */
export interface OpenUiMessage {
  type: 'info' | 'warning' | 'question' | 'error';
  messageKey: string;
  params?: Record<string, string | number>;
}

/** 打开服务所需的全部 Electron 副作用端口，便于注入伪造实现做单测。 */
export interface OpenUiPort {
  createWindow(context: Omit<WindowContext, 'windowId'>): WindowContext;
  updateContext(windowId: string, patch: Partial<Omit<WindowContext, 'windowId'>>): WindowContext;
  /** 替换窗口全部内容：先丢弃旧标签，再应用新上下文。 */
  replaceContext(windowId: string, patch: Partial<Omit<WindowContext, 'windowId'>>): WindowContext;
  focusWindow(windowId: string): void;
  sendToWindow(windowId: string, event: IpcEventChannel, payload: unknown): void;
  broadcast(event: IpcEventChannel, payload: unknown): void;
  showMessage(message: OpenUiMessage): Promise<void> | void;
  /**
   * 在替换当前窗口内容前请求未保存确认；返回 false 时整个打开操作取消。
   * 渲染进程通常已先执行交互式未保存守护，端口仍保留该闸门以强制顺序。
   */
  confirmReplaceContent(windowId: string, target: OpenTarget): Promise<boolean> | boolean;
}

export interface OpenServiceDeps {
  registry: WindowRegistry;
  config: Pick<ConfigStore, 'get'>;
  projects: ProjectStore;
  workspace: Pick<WorkspaceService, 'folderExists'>;
  openFiles: OpenFileRegistry;
  ui: OpenUiPort;
}

export interface OpenService {
  resolveOpenTarget(rawPath: string): Promise<OpenTarget>;
  handleOpenRequest(target: OpenTarget): Promise<void>;
  handleOpenTargetRequest(
    request: AppOpenTargetRequest,
    senderWindowId: string,
  ): Promise<AppOpenTargetResponse>;
  handleRestoreDraftRequest(
    draft: RecoveryDraft,
    request: AppRestoreDraftRequest,
    senderWindowId: string,
  ): Promise<AppRestoreDraftResponse>;
}

/** 将文件路径映射为打开文件注册表使用的稳定标签标识。 */
export function fileTabId(filePath: string): string {
  return pathKey(filePath);
}

function isValidMarkdownPath(filePath: string): boolean {
  return path.extname(filePath).toLowerCase() === MARKDOWN_EXTENSION;
}

async function resolveTarget(rawPath: string): Promise<OpenTarget> {
  if (rawPath.trim().length === 0) {
    throw new AppError('INVALID_PATH', { path: rawPath });
  }
  const normalized = normalizePath(rawPath);
  let stats;
  try {
    stats = await stat(normalized);
  } catch (error) {
    throw new AppError('INVALID_PATH', { path: normalized }, error);
  }
  if (stats.isDirectory()) {
    return { kind: 'folder', path: normalized };
  }
  if (!stats.isFile() || !isValidMarkdownPath(normalized)) {
    throw new AppError('INVALID_PATH', { path: normalized });
  }
  return { kind: 'file', path: normalized };
}

interface WindowTargetPlan {
  patch: Partial<Omit<WindowContext, 'windowId'>>;
  projectFolder: string | null;
  filePath: string | null;
}

function planNewWindow(target: OpenTarget, pageMode: PageMode): WindowTargetPlan {
  if (target.kind === 'folder') {
    const folder = normalizePath(target.path);
    return {
      patch: { kind: 'workspace', workspacePath: folder, filePath: null, allowedRoots: [folder] },
      projectFolder: folder,
      filePath: null,
    };
  }
  const filePath = normalizePath(target.path);
  const folder = parentFolder(filePath);
  if (pageMode === 'single-page') {
    return {
      patch: { kind: 'single-file', workspacePath: null, filePath, allowedRoots: [folder] },
      projectFolder: null,
      filePath,
    };
  }
  return {
    patch: { kind: 'workspace', workspacePath: folder, filePath, allowedRoots: [folder] },
    projectFolder: folder,
    filePath,
  };
}

function planForWindow(
  existing: WindowContext,
  target: OpenTarget,
  pageMode: PageMode,
): WindowTargetPlan {
  if (target.kind === 'folder') {
    const folder = normalizePath(target.path);
    return {
      patch: { kind: 'workspace', workspacePath: folder, filePath: null, allowedRoots: [folder] },
      projectFolder: folder,
      filePath: null,
    };
  }
  const filePath = normalizePath(target.path);
  const folder = parentFolder(filePath);
  if (pageMode === 'single-page') {
    return {
      patch: { kind: 'single-file', workspacePath: null, filePath, allowedRoots: [folder] },
      projectFolder: null,
      filePath,
    };
  }
  const keepsWorkspace =
    existing.kind === 'workspace' &&
    existing.workspacePath !== null &&
    isPathInside(existing.workspacePath, filePath);
  const workspacePath =
    keepsWorkspace && existing.workspacePath !== null ? existing.workspacePath : folder;
  return {
    patch: {
      kind: 'workspace',
      workspacePath,
      filePath,
      allowedRoots: [workspacePath],
    },
    projectFolder: workspacePath,
    filePath,
  };
}

export function createOpenService(deps: OpenServiceDeps): OpenService {
  const { registry, config, projects, workspace, openFiles, ui } = deps;

  const isFolderRejected = (target: OpenTarget): boolean =>
    target.kind === 'folder' && config.get().pageMode === 'single-page';

  const notifyFolderRequiresMultiTab = async (): Promise<AppOpenTargetResponse> => {
    await ui.showMessage({
      type: 'warning',
      messageKey: FOLDER_REQUIRES_MULTI_TAB_MESSAGE_KEY,
    });
    return { status: 'rejected' };
  };

  const ensureProject = async (folderPath: string): Promise<void> => {
    const normalized = normalizePath(folderPath);
    if (projects.findByPath(normalized)) {
      return;
    }
    projects.add(normalized);
    const projectsWithExists = await Promise.all(
      projects.list().map(async (project) => ({
        ...project,
        exists: await workspace.folderExists(project.path),
      })),
    );
    ui.broadcast(IPC_EVENTS.workspaceOnChanged, { projects: projectsWithExists });
  };

  const claimFile = (windowId: string, filePath: string): void => {
    const normalized = normalizePath(filePath);
    const existing = openFiles.findByFile(normalized);
    if (existing) {
      if (existing.windowId !== windowId) {
        throw new AppError('FILE_ALREADY_OPEN', { path: normalized });
      }
      if (pathKey(existing.filePath) !== pathKey(normalized)) {
        openFiles.rebind(existing.windowId, existing.tabId, normalized);
      }
      return;
    }
    openFiles.claim({ windowId, tabId: fileTabId(normalized), filePath: normalized });
  };

  const createTargetWindow = async (target: OpenTarget): Promise<WindowContext> => {
    const pageMode = config.get().pageMode;
    if (isFolderRejected(target)) {
      throw new AppError('INVALID_PATH', { path: target.path });
    }
    const plan = planNewWindow(target, pageMode);
    if (plan.filePath) {
      const normalized = normalizePath(plan.filePath);
      if (openFiles.findByFile(normalized)) {
        throw new AppError('FILE_ALREADY_OPEN', { path: normalized });
      }
    }
    const created = ui.createWindow({
      kind: plan.patch.kind ?? 'workspace',
      workspacePath: plan.patch.workspacePath ?? null,
      filePath: plan.patch.filePath ?? null,
      allowedRoots: plan.patch.allowedRoots ? [...plan.patch.allowedRoots] : [],
    });
    if (plan.filePath) {
      claimFile(created.windowId, plan.filePath);
    }
    if (plan.projectFolder) {
      await ensureProject(plan.projectFolder);
    }
    ui.sendToWindow(created.windowId, IPC_EVENTS.appOnOpenRequest, { target, mode: 'direct' });
    return created;
  };

  const openInWindow = async (
    windowId: string,
    target: OpenTarget,
    replace: boolean,
    notifyRenderer = true,
  ): Promise<WindowContext> => {
    const existing = registry.get(windowId);
    if (!existing) {
      throw new AppError('INVALID_PAYLOAD');
    }
    const pageMode = config.get().pageMode;
    if (isFolderRejected(target)) {
      await notifyFolderRequiresMultiTab();
      throw new AppError('INVALID_PATH', { path: target.path });
    }
    if (target.kind === 'file') {
      const normalized = normalizePath(target.path);
      const openEntry = openFiles.findByFile(normalized);
      if (openEntry && openEntry.windowId !== windowId) {
        throw new AppError('FILE_ALREADY_OPEN', { path: normalized });
      }
    }
    const currentContext: WindowContext = {
      windowId,
      kind: existing.kind,
      workspacePath: existing.workspacePath,
      filePath: existing.filePaths[0] ?? null,
      allowedRoots: [...existing.allowedRoots],
    };
    const plan = planForWindow(currentContext, target, pageMode);
    if (replace) {
      openFiles.releaseWindow(windowId);
    }
    const updated = replace
      ? ui.replaceContext(windowId, plan.patch)
      : ui.updateContext(windowId, plan.patch);
    if (plan.filePath) {
      claimFile(windowId, plan.filePath);
    }
    if (plan.projectFolder) {
      await ensureProject(plan.projectFolder);
    }
    // 响应驱动的“当前窗口打开”由渲染端在拿到 opened-current 后执行，避免重复派发。
    if (notifyRenderer) {
      ui.sendToWindow(windowId, IPC_EVENTS.appOnOpenRequest, { target, mode: 'direct' });
    }
    return updated;
  };

  const applyChoice = async (
    target: OpenTarget,
    choice: OpenChoice,
    senderWindowId: string,
  ): Promise<AppOpenTargetResponse> => {
    if (choice === 'cancel') {
      return { status: 'cancelled' };
    }
    if (isFolderRejected(target)) {
      return notifyFolderRequiresMultiTab();
    }
    if (choice === 'new-window') {
      await createTargetWindow(target);
      return { status: 'opened-new-window' };
    }
    const existing = registry.get(senderWindowId);
    if (!existing) {
      throw new AppError('INVALID_PAYLOAD');
    }
    const confirmed = await ui.confirmReplaceContent(senderWindowId, target);
    if (!confirmed) {
      return { status: 'cancelled' };
    }
    ui.focusWindow(senderWindowId);
    await openInWindow(senderWindowId, target, true, false);
    return { status: 'opened-current' };
  };

  const processOpenRequest = async (target: OpenTarget): Promise<AppOpenTargetResponse> => {
    const pageMode = config.get().pageMode;
    const decision = decideOpen({
      windows: registry.list(),
      focusedWindowId: registry.focusedId,
      pageMode,
      target,
    });

    switch (decision.action) {
      case 'reject':
        return notifyFolderRequiresMultiTab();
      case 'focus-existing': {
        ui.focusWindow(decision.windowId);
        if (decision.filePath !== undefined) {
          ui.updateContext(decision.windowId, { filePath: decision.filePath });
          ui.sendToWindow(decision.windowId, IPC_EVENTS.windowOnFocusFile, {
            filePath: decision.filePath,
          });
        }
        return { status: 'opened-current' };
      }
      case 'open-direct': {
        ui.focusWindow(decision.windowId);
        await openInWindow(decision.windowId, target, false);
        return { status: 'opened-current' };
      }
      case 'create-window': {
        await createTargetWindow(target);
        return { status: 'opened-new-window' };
      }
      case 'prompt': {
        const focusedId = registry.focusedId;
        if (focusedId === null || !registry.get(focusedId)) {
          await createTargetWindow(target);
          return { status: 'opened-new-window' };
        }
        ui.sendToWindow(focusedId, IPC_EVENTS.appOnOpenRequest, { target, mode: 'ask' });
        return { status: 'prompted' };
      }
    }
  };

  const findOpenWindowForFile = (
    filePath: string,
  ): { windowId: string; inTabs: boolean } | null => {
    const tabOwner = registry.findByFile(filePath);
    if (tabOwner) {
      return { windowId: tabOwner.id, inTabs: true };
    }
    const claimed = openFiles.findByFile(filePath);
    if (claimed) {
      return { windowId: claimed.windowId, inTabs: false };
    }
    return null;
  };

  const focusExistingRestoreTarget = (
    windowId: string,
    filePath: string,
    inTabs: boolean,
  ): AppRestoreDraftResponse => {
    ui.focusWindow(windowId);
    if (inTabs) {
      ui.updateContext(windowId, { filePath });
      ui.sendToWindow(windowId, IPC_EVENTS.windowOnFocusFile, { filePath });
    }
    return { status: 'focused-existing' };
  };

  const dispatchRestoreEvent = (windowId: string, draftId: string): void => {
    ui.sendToWindow(windowId, IPC_EVENTS.windowOnRestoreDraft, { draftId });
  };

  const createRestoredSingleFileWindow = (
    draft: RecoveryDraft,
    filePath: string | null,
  ): AppRestoreDraftResponse => {
    const folder = filePath === null ? null : parentFolder(filePath);
    const created = ui.createWindow({
      kind: 'single-file',
      workspacePath: null,
      filePath,
      allowedRoots: folder === null ? [] : [folder],
    });
    if (filePath !== null) {
      claimFile(created.windowId, filePath);
    }
    dispatchRestoreEvent(created.windowId, draft.id);
    return { status: 'restored' };
  };

  const prepareRestoredSingleFileWindow = (
    windowId: string,
    draft: RecoveryDraft,
    filePath: string | null,
    replace: boolean,
  ): AppRestoreDraftResponse => {
    if (!registry.get(windowId)) {
      throw new AppError('INVALID_PAYLOAD');
    }
    const folder = filePath === null ? null : parentFolder(filePath);
    const patch: Partial<Omit<WindowContext, 'windowId'>> = {
      kind: 'single-file',
      workspacePath: null,
      filePath,
      allowedRoots: folder === null ? [] : [folder],
    };
    if (replace) {
      openFiles.releaseWindow(windowId);
    }
    const updated = replace
      ? ui.replaceContext(windowId, patch)
      : ui.updateContext(windowId, patch);
    if (filePath !== null) {
      claimFile(windowId, filePath);
    }
    if (replace) {
      ui.focusWindow(windowId);
    }
    dispatchRestoreEvent(updated.windowId, draft.id);
    return { status: 'restored' };
  };

  const restoreIntoWorkspaceWindow = async (
    draft: RecoveryDraft,
    filePath: string | null,
    forceNewWindow: boolean,
  ): Promise<AppRestoreDraftResponse> => {
    if (filePath === null) {
      const focusedId = registry.focusedId;
      const focused = focusedId === null ? undefined : registry.get(focusedId);
      if (!forceNewWindow && focused && focused.kind === 'workspace') {
        ui.focusWindow(focused.id);
        dispatchRestoreEvent(focused.id, draft.id);
        return { status: 'restored' };
      }
      const created = ui.createWindow({
        kind: 'workspace',
        workspacePath: null,
        filePath: null,
        allowedRoots: [],
      });
      dispatchRestoreEvent(created.windowId, draft.id);
      return { status: 'restored' };
    }

    const folder = parentFolder(filePath);
    if (!forceNewWindow) {
      const bound = registry.findByWorkspace(folder);
      if (bound) {
        ui.focusWindow(bound.id);
        claimFile(bound.id, filePath);
        dispatchRestoreEvent(bound.id, draft.id);
        return { status: 'restored' };
      }
    }
    const created = ui.createWindow({
      kind: 'workspace',
      workspacePath: folder,
      filePath: null,
      allowedRoots: [folder],
    });
    claimFile(created.windowId, filePath);
    await ensureProject(folder);
    dispatchRestoreEvent(created.windowId, draft.id);
    return { status: 'restored' };
  };

  const handleRestoreDraftRequest = async (
    draft: RecoveryDraft,
    request: AppRestoreDraftRequest,
    senderWindowId: string,
  ): Promise<AppRestoreDraftResponse> => {
    const choice = request.choice;
    if (choice === 'cancel') {
      return { status: 'cancelled' };
    }

    const filePath = draft.filePath === null ? null : normalizePath(draft.filePath);
    if (filePath !== null) {
      const opened = findOpenWindowForFile(filePath);
      if (opened) {
        // 目标文件已打开：聚焦已有窗口/标签并保留草稿，避免产生第二个 EditorState。
        return focusExistingRestoreTarget(opened.windowId, filePath, opened.inTabs);
      }
    }

    if (config.get().pageMode === 'single-page') {
      if (choice === 'new-window') {
        return createRestoredSingleFileWindow(draft, filePath);
      }
      if (choice === 'current-window') {
        return prepareRestoredSingleFileWindow(senderWindowId, draft, filePath, true);
      }
      const focusedId = registry.focusedId;
      const focused = focusedId === null ? undefined : registry.get(focusedId);
      if (!focused) {
        return createRestoredSingleFileWindow(draft, filePath);
      }
      const focusedEmptySingleFile =
        focused.kind === 'single-file' &&
        focused.filePaths.length === 0 &&
        focused.hasLocalDocuments !== true;
      if (!focusedEmptySingleFile) {
        return { status: 'prompted' };
      }
      return prepareRestoredSingleFileWindow(focused.id, draft, filePath, false);
    }

    return restoreIntoWorkspaceWindow(draft, filePath, choice === 'new-window');
  };

  return {
    resolveOpenTarget: resolveTarget,
    async handleOpenRequest(target) {
      await processOpenRequest(target);
    },
    async handleOpenTargetRequest(request, senderWindowId) {
      if (request.choice !== undefined) {
        return applyChoice(request.target, request.choice, senderWindowId);
      }
      return processOpenRequest(request.target);
    },
    handleRestoreDraftRequest,
  };
}
