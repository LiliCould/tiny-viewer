import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { decodeTinyViewerError, type ErrorPayload } from '../../../shared/errors';
import type { RecoveryListItem, TinyViewerApi, WindowContext } from '../../../shared/types';
import type { DocumentStoreApi } from '../../stores/documentStore';
import { useUiStore } from '../../stores/uiStore';
import type { DocumentActionController } from '../documents/documentActions';
import { restoreDraftInWindow } from './recoveryFlow';

export interface RecoveryRestoreApi {
  app: Pick<TinyViewerApi['app'], 'restoreDraft'>;
  window: Pick<TinyViewerApi['window'], 'getContext' | 'syncDocuments' | 'onRestoreDraft'>;
  recovery: Pick<TinyViewerApi['recovery'], 'list' | 'load' | 'writeDraft' | 'discard'>;
}

export interface UseRecoveryRestoreDeps {
  api: RecoveryRestoreApi;
  controller: DocumentActionController;
  documentStore: DocumentStoreApi;
  setContext?(context: WindowContext): void;
  setTitle?(title: string): void;
  setError?(error: ErrorPayload | null): void;
}

export interface RecoveryRestore {
  open: boolean;
  items: RecoveryListItem[];
  busyId: string | null;
  /** 启动完成后扫描一次；有草稿时自动打开恢复对话框。 */
  scanStartup(): Promise<void>;
  /** 菜单「恢复草稿」：重新列出草稿并始终打开恢复对话框。 */
  openFromMenu(): Promise<void>;
  onRestore(id: string): Promise<void>;
  onDiscard(id: string): Promise<void>;
  onClose(): void;
}

function normalizeItems(value: unknown): RecoveryListItem[] {
  return Array.isArray(value) ? (value as RecoveryListItem[]) : [];
}

/**
 * 崩溃恢复交互与窗口事件接线：
 * - 启动/菜单列出草稿并驱动 RecoveryDialog；
 * - 恢复按钮调用主进程路由（多标签直接派发/单页必要时返回 prompted 后走统一打开提示）；
 * - 订阅 windowOnRestoreDraft 在目标窗口执行实际恢复；
 * - busyId 防止恢复/丢弃重复触发，失败以错误码载荷展示。
 */
export function useRecoveryRestore(deps: UseRecoveryRestoreDeps): RecoveryRestore {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<RecoveryListItem[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const busyRef = useRef<string | null>(null);
  const startupScannedRef = useRef(false);
  const restoreEventReceivedRef = useRef(false);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const depsRef = useRef(deps);
  depsRef.current = deps;

  const refreshItems = useCallback(async (): Promise<RecoveryListItem[]> => {
    const current = depsRef.current;
    try {
      const listed = await current.api.recovery.list();
      const next = normalizeItems(listed);
      setItems(next);
      return next;
    } catch (caught) {
      current.setError?.(decodeTinyViewerError(caught).toPayload());
      return [];
    }
  }, []);

  const scanStartup = useCallback(async (): Promise<void> => {
    if (startupScannedRef.current) {
      return;
    }
    startupScannedRef.current = true;
    // 目标窗口收到恢复事件时不得再用启动扫描把恢复对话框盖在刚恢复的文档上。
    if (restoreEventReceivedRef.current) {
      return;
    }
    const next = await refreshItems();
    if (next.length > 0 && !restoreEventReceivedRef.current) {
      setOpen(true);
    }
  }, [refreshItems]);

  const openFromMenu = useCallback(async (): Promise<void> => {
    const current = depsRef.current;
    current.setError?.(null);
    await refreshItems();
    setOpen(true);
  }, [refreshItems]);

  const onRestore = useCallback(async (id: string): Promise<void> => {
    if (busyRef.current !== null) {
      return;
    }
    busyRef.current = id;
    setBusyId(id);
    const current = depsRef.current;
    current.setError?.(null);
    try {
      const item = itemsRef.current.find((candidate) => candidate.id === id);
      const response = await current.api.app.restoreDraft({ draftId: id });
      if (response.status === 'prompted') {
        setOpen(false);
        const filePath = item?.filePath ?? null;
        useUiStore.getState().setOpenChoice({
          target: { kind: 'file', path: filePath ?? '' },
          mode: 'ask',
          restoreDraftId: id,
          ...(filePath === null ? { untitled: true } : {}),
        });
        return;
      }
      if (response.status === 'restored' || response.status === 'focused-existing') {
        setOpen(false);
      }
    } catch (caught) {
      current.setError?.(decodeTinyViewerError(caught).toPayload());
    } finally {
      busyRef.current = null;
      setBusyId(null);
    }
  }, []);

  const onDiscard = useCallback(async (id: string): Promise<void> => {
    if (busyRef.current !== null) {
      return;
    }
    busyRef.current = id;
    setBusyId(id);
    const current = depsRef.current;
    current.setError?.(null);
    try {
      await current.api.recovery.discard({ id });
      setItems((previous) => previous.filter((item) => item.id !== id));
    } catch (caught) {
      current.setError?.(decodeTinyViewerError(caught).toPayload());
    } finally {
      busyRef.current = null;
      setBusyId(null);
    }
  }, []);

  const onClose = useCallback((): void => {
    setOpen(false);
  }, []);

  useEffect(() => {
    const unsubscribe = deps.api.window.onRestoreDraft(({ draftId }) => {
      // 同步置位：无论启动扫描是否仍在等待列表，或本窗口已打开恢复对话框，
      // 收到恢复事件后都关闭对话框且不再自动弹出。
      restoreEventReceivedRef.current = true;
      setOpen(false);
      void (async () => {
        const current = depsRef.current;
        const result = await restoreDraftInWindow(draftId, {
          api: current.api,
          controller: current.controller,
          documentStore: current.documentStore,
          ...(current.setContext === undefined ? {} : { setContext: current.setContext }),
          ...(current.setTitle === undefined ? {} : { setTitle: current.setTitle }),
        });
        if (result.status === 'failed') {
          current.setError?.(result.error);
        }
      })();
    });
    return unsubscribe;
  }, [deps.api]);

  return useMemo(
    () => ({ open, items, busyId, scanStartup, openFromMenu, onRestore, onDiscard, onClose }),
    [open, items, busyId, scanStartup, openFromMenu, onRestore, onDiscard, onClose],
  );
}
