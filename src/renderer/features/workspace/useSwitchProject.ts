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
import { samePath } from '../documents/pathUtils';

export interface SwitchProjectDeps {
  api: {
    workspace: Pick<TinyViewerApi['workspace'], 'findBinding' | 'switch'>;
    window: Pick<TinyViewerApi['window'], 'getContext' | 'syncDocuments'>;
  };
  controller: DocumentActionController;
  documentStore: DocumentStoreApi;
  guard: UnsavedGuard;
  /** 返回当前窗口 id，用于识别目标工作区已经绑定在本窗口（幂等无操作）。 */
  getWindowId(): string | null;
  setContext?(context: WindowContext): void;
  setError?(error: ErrorPayload | null): void;
}

export interface SwitchProjectFlow {
  switchProject(project: ProjectWithExists): Promise<void>;
}

/**
 * 侧栏项目切换流程：
 * - 先只读查询目标工作区绑定；已绑定其他窗口时跳过未保存守护并请求切换以聚焦已有窗口，
 *   已绑定本窗口时直接无操作，避免无意义的保存/放弃提示；
 * - 未绑定时先执行未保存守护，通过后再由主进程切换并重置本窗口文档/上下文；
 * - 若检查与切换之间目标被其他窗口抢占，保持本窗口文档与上下文不变。
 */
export function useSwitchProject(deps: SwitchProjectDeps): SwitchProjectFlow {
  const depsRef = useRef(deps);
  depsRef.current = deps;

  const switchProject = useCallback(async (project: ProjectWithExists): Promise<void> => {
    const current = depsRef.current;
    current.setError?.(null);
    try {
      const binding = await current.api.workspace.findBinding({ workspacePath: project.path });
      if (binding.windowId !== null) {
        if (binding.windowId === current.getWindowId()) {
          return;
        }
        // 已绑定其他窗口：只聚焦已有窗口且不修改本窗口，未保存守护无需触发。
        await current.api.workspace.switch({ workspacePath: project.path });
        return;
      }
      const result = await current.guard();
      if (result !== 'proceed') {
        return;
      }
      const switched = await current.api.workspace.switch({ workspacePath: project.path });
      if (switched.workspacePath === null || !samePath(switched.workspacePath, project.path)) {
        current.setContext?.(switched);
        return;
      }
      resetWindowDocuments(current.controller, current.documentStore);
      await syncWindowDocuments({
        api: { window: current.api.window },
        documentStore: current.documentStore,
      });
      const nextContext = await current.api.window.getContext();
      current.setContext?.(nextContext);
    } catch (caught) {
      current.setError?.(decodeTinyViewerError(caught).toPayload());
    }
  }, []);

  return { switchProject };
}
