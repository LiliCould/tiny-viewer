import { useCallback, useRef } from 'react';
import { decodeTinyViewerError, type ErrorPayload } from '../../../shared/errors';
import type { ProjectWithExists, TinyViewerApi, WindowContext } from '../../../shared/types';
import type { DocumentStoreApi } from '../../stores/documentStore';
import type { UnsavedGuard } from '../dialogs/useUnsavedGuard';
import {
  resetWindowDocuments,
  syncWindowDocuments,
  type DocumentActionController,
} from '../documents/documentActions';

export interface RemoveProjectDeps {
  api: {
    workspace: Pick<TinyViewerApi['workspace'], 'removeProject' | 'listProjects'>;
    app: Pick<TinyViewerApi['app'], 'confirmRemoveProject'>;
    dialog: Pick<TinyViewerApi['dialog'], 'message'>;
    window: Pick<TinyViewerApi['window'], 'getContext' | 'syncDocuments'>;
  };
  controller: DocumentActionController;
  documentStore: DocumentStoreApi;
  guard: UnsavedGuard;
  /** 返回当前窗口 id，用于区分“本窗口绑定项目”与其他窗口发起的移除。 */
  getWindowId(): string | null;
  setProjects?(projects: ProjectWithExists[]): void;
  setContext?(context: WindowContext): void;
  setError?(error: ErrorPayload | null): void;
}

export interface RemoveProjectFlow {
  removeProject(project: ProjectWithExists): Promise<void>;
  /** 绑定窗口收到主进程委托移除请求时执行同一确认/守护流程。 */
  confirmRemovalById(projectId: string, projectName: string): Promise<void>;
}

/**
 * 项目移除流程（响应驱动）：
 * - removed：刷新项目列表；
 * - not-found：显示本地化 PROJECT_NOT_FOUND 并刷新项目列表；
 * - needs-close：先确认移除，再守护全部未保存文档；只有 proceed 才调用
 *   app.confirmRemoveProject，随后重置本窗口文档并回到欢迎页。
 * 用户取消任一确认/守护时不调用确认 IPC，项目与文档保持原状。
 */
export function useRemoveProject(deps: RemoveProjectDeps): RemoveProjectFlow {
  const depsRef = useRef(deps);
  depsRef.current = deps;

  const refreshProjects = useCallback(async (): Promise<void> => {
    const current = depsRef.current;
    try {
      const projects = await current.api.workspace.listProjects();
      current.setProjects?.(projects);
    } catch {
      // 刷新失败保留现有列表，后续主进程 workspaceOnChanged 仍可更新。
    }
  }, []);

  const syncContext = useCallback(async (): Promise<void> => {
    const current = depsRef.current;
    try {
      const context = await current.api.window.getContext();
      current.setContext?.(context);
    } catch {
      // 主进程窗口上下文事件仍会同步状态。
    }
  }, []);

  const confirmRemoval = useCallback(
    async (projectId: string, projectName: string): Promise<void> => {
      const current = depsRef.current;
      current.setError?.(null);
      let decision;
      try {
        decision = await current.api.dialog.message({
          type: 'question',
          messageKey: 'projects.removeConfirmMessage',
          params: { name: projectName },
          confirm: true,
        });
      } catch (caught) {
        current.setError?.(decodeTinyViewerError(caught).toPayload());
        return;
      }
      if (!decision || decision.confirmed !== true) {
        return;
      }

      const guardResult = await current.guard();
      if (guardResult !== 'proceed') {
        return;
      }

      let confirmed;
      try {
        confirmed = await current.api.app.confirmRemoveProject({
          projectId,
          confirmed: true,
        });
      } catch (caught) {
        current.setError?.(decodeTinyViewerError(caught).toPayload());
        return;
      }
      if (!confirmed.removed) {
        await refreshProjects();
        return;
      }
      resetWindowDocuments(current.controller, current.documentStore);
      await syncWindowDocuments({
        api: { window: current.api.window },
        documentStore: current.documentStore,
      }).catch((caught: unknown) => {
        current.setError?.(decodeTinyViewerError(caught).toPayload());
      });
      await syncContext();
      await refreshProjects();
    },
    [refreshProjects, syncContext],
  );

  const removeProject = useCallback(
    async (project: ProjectWithExists): Promise<void> => {
      const current = depsRef.current;
      current.setError?.(null);
      let response;
      try {
        response = await current.api.workspace.removeProject({ projectId: project.id });
      } catch (caught) {
        current.setError?.(decodeTinyViewerError(caught).toPayload());
        return;
      }

      if (response.status === 'removed') {
        await refreshProjects();
        return;
      }
      if (response.status === 'not-found') {
        current.setError?.({
          code: 'PROJECT_NOT_FOUND',
          params: { path: project.path },
        });
        await refreshProjects();
        return;
      }

      const windowId = current.getWindowId();
      if (windowId !== null && response.windowId !== windowId) {
        // 其他窗口绑定的项目由绑定窗口响应主进程委托事件，此处避免重复提示。
        return;
      }
      await confirmRemoval(project.id, project.name);
    },
    [confirmRemoval, refreshProjects],
  );

  const confirmRemovalById = useCallback(
    async (projectId: string, projectName: string): Promise<void> => {
      await confirmRemoval(projectId, projectName);
    },
    [confirmRemoval],
  );

  return { removeProject, confirmRemovalById };
}
