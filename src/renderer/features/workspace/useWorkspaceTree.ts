import { useCallback, useEffect, useRef, useState } from 'react';
import { decodeTinyViewerError, type ErrorPayload } from '../../../shared/errors';
import type { FileTreeNode, TinyViewerApi } from '../../../shared/types';

export interface WorkspaceTreeState {
  tree: FileTreeNode[];
  loading: boolean;
  error: ErrorPayload | null;
  refresh(): Promise<void>;
}

/**
 * 加载当前工作区的 Markdown 文件树，并订阅工作区变更事件。
 * 工作区路径变化或组件卸载时取消旧订阅，并使用请求序号丢弃过期响应。
 */
export function useWorkspaceTree(
  workspacePath: string | null,
  api: TinyViewerApi,
): WorkspaceTreeState {
  const [tree, setTree] = useState<FileTreeNode[]>([]);
  const [loading, setLoading] = useState<boolean>(workspacePath !== null);
  const [error, setError] = useState<ErrorPayload | null>(null);
  const requestIdRef = useRef(0);

  const refresh = useCallback(async (): Promise<void> => {
    const requestId = ++requestIdRef.current;
    if (workspacePath === null) {
      setTree([]);
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const nextTree = await api.workspace.getTree({ workspacePath });
      if (requestIdRef.current !== requestId) {
        return;
      }
      setTree(nextTree);
    } catch (caught) {
      if (requestIdRef.current !== requestId) {
        return;
      }
      setError(decodeTinyViewerError(caught).toPayload());
    } finally {
      if (requestIdRef.current === requestId) {
        setLoading(false);
      }
    }
  }, [api, workspacePath]);

  useEffect(() => {
    if (workspacePath === null) {
      requestIdRef.current += 1;
      setTree([]);
      setError(null);
      setLoading(false);
      return undefined;
    }

    setTree([]);
    setLoading(true);
    void refresh();
    const unsubscribe = api.workspace.onChanged(() => {
      void refresh();
    });

    return () => {
      requestIdRef.current += 1;
      unsubscribe();
    };
  }, [api, workspacePath, refresh]);

  return { tree, loading, error, refresh };
}
