import { useCallback, useEffect, useMemo, useRef } from 'react';
import { RECOVERY_DEBOUNCE_MS } from '../../shared/constants/limits';
import { RECOVERY_SCHEMA_VERSION } from '../../shared/constants/storage';
import type { RecoveryDraft } from '../../shared/schemas/recovery';
import type { TinyViewerApi } from '../../shared/types';
import type { DocumentMeta } from '../stores/documentStore';

export interface RecoveryDraftApi {
  recovery: Pick<TinyViewerApi['recovery'], 'writeDraft' | 'clearDraft'>;
  app?: Pick<TinyViewerApi['app'], 'logWrite'>;
}

export interface RecoveryDraftController {
  getText(docId: string): string;
  flushDocument?(docId: string): void;
}

export interface UseRecoveryDraftOptions {
  api: RecoveryDraftApi;
  docs: Record<string, DocumentMeta>;
  controller: RecoveryDraftController;
}

/** 窗口关闭前控制恢复草稿刷写/丢弃的句柄。 */
export interface RecoveryDraftHandle {
  /** 立即为所有脏文档写入最新草稿（并取消待执行的防抖计时器）。 */
  flush(): Promise<void>;
  /** 用户已放弃脏文档（如关闭窗口选择不保存）时取消计时器并清理草稿。 */
  discardDirty(): void;
}

/**
 * 崩溃恢复草稿写入：
 * 脏文档正文变化后重置该文档的防抖计时器，到期写入 `userData/recovery`；
 * 文档变干净、移除或丢弃时清理草稿；窗口失焦/关闭前立即写入最新草稿。
 */
export function useRecoveryDraft({
  api,
  docs,
  controller,
}: UseRecoveryDraftOptions): RecoveryDraftHandle {
  const apiRef = useRef(api);
  apiRef.current = api;
  const docsRef = useRef(docs);
  docsRef.current = docs;
  const controllerRef = useRef(controller);
  controllerRef.current = controller;

  const timersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const scheduledTextRef = useRef(new Map<string, string>());
  const discardedTextRef = useRef(new Map<string, string>());
  const dirtyIdsRef = useRef(new Set<string>());

  const getDraftText = useCallback((docId: string): string => {
    const controller = controllerRef.current;
    controller.flushDocument?.(docId);
    return controller.getText(docId);
  }, []);

  const reportFailure = useCallback((message: string, detail?: string): void => {
    const logWrite = apiRef.current.app?.logWrite;
    if (!logWrite) {
      return;
    }
    try {
      void Promise.resolve(
        logWrite({
          level: 'warn',
          message,
          ...(detail === undefined ? {} : { detail }),
        }),
      ).catch(() => undefined);
    } catch {
      // 日志失败不影响草稿流程
    }
  }, []);

  const cancelTimer = useCallback((docId: string): void => {
    const timer = timersRef.current.get(docId);
    if (timer !== undefined) {
      clearTimeout(timer);
      timersRef.current.delete(docId);
    }
  }, []);

  const clearDraftQuietly = useCallback((docId: string): void => {
    const clearDraft = apiRef.current.recovery.clearDraft;
    try {
      void Promise.resolve(clearDraft(docId)).catch(() => undefined);
    } catch {
      // 草稿清理失败不阻断 UI 流程
    }
  }, []);

  const buildDraft = useCallback((doc: DocumentMeta, text: string): RecoveryDraft => {
    return {
      schemaVersion: RECOVERY_SCHEMA_VERSION,
      id: doc.id,
      filePath: doc.filePath,
      title: doc.title,
      text,
      encoding: doc.encoding,
      eol: doc.eol,
      baselineVersion: doc.baselineVersion,
      updatedAt: Date.now(),
    };
  }, []);

  const writeDraftFor = useCallback(
    (docId: string): Promise<void> => {
      const doc = docsRef.current[docId];
      if (!doc || !doc.dirty) {
        return Promise.resolve();
      }
      let text: string;
      try {
        text = getDraftText(docId);
      } catch {
        return Promise.resolve();
      }
      if (discardedTextRef.current.get(docId) === text) {
        return Promise.resolve();
      }
      scheduledTextRef.current.set(docId, text);
      const draft = buildDraft(doc, text);
      try {
        return Promise.resolve(apiRef.current.recovery.writeDraft(draft))
          .then(() => undefined)
          .catch((error: unknown) => {
            reportFailure(
              'Failed to write recovery draft',
              error instanceof Error ? error.message : String(error),
            );
          });
      } catch (error) {
        reportFailure(
          'Failed to write recovery draft',
          error instanceof Error ? error.message : String(error),
        );
        return Promise.resolve();
      }
    },
    [buildDraft, getDraftText, reportFailure],
  );

  const scheduleDraft = useCallback(
    (docId: string, text: string): void => {
      cancelTimer(docId);
      scheduledTextRef.current.set(docId, text);
      const timer = setTimeout(() => {
        timersRef.current.delete(docId);
        void writeDraftFor(docId);
      }, RECOVERY_DEBOUNCE_MS);
      timersRef.current.set(docId, timer);
    },
    [cancelTimer, writeDraftFor],
  );

  const processDocs = useCallback(
    (nextDocs: Record<string, DocumentMeta>): void => {
      const dirtyIds = dirtyIdsRef.current;
      const seenDirty = new Set<string>();

      for (const doc of Object.values(nextDocs)) {
        if (!doc.dirty) {
          discardedTextRef.current.delete(doc.id);
          if (dirtyIds.has(doc.id)) {
            dirtyIds.delete(doc.id);
            cancelTimer(doc.id);
            scheduledTextRef.current.delete(doc.id);
            clearDraftQuietly(doc.id);
          }
          continue;
        }
        seenDirty.add(doc.id);
        dirtyIds.add(doc.id);
        let text: string;
        try {
          text = getDraftText(doc.id);
        } catch {
          continue;
        }
        const discardedText = discardedTextRef.current.get(doc.id);
        if (discardedText !== undefined) {
          if (discardedText === text) {
            continue;
          }
          discardedTextRef.current.delete(doc.id);
        }
        if (scheduledTextRef.current.get(doc.id) === text) {
          continue;
        }
        scheduleDraft(doc.id, text);
      }

      for (const docId of [...dirtyIds]) {
        if (seenDirty.has(docId)) {
          continue;
        }
        dirtyIds.delete(docId);
        cancelTimer(docId);
        scheduledTextRef.current.delete(docId);
        discardedTextRef.current.delete(docId);
        clearDraftQuietly(docId);
      }
    },
    [cancelTimer, clearDraftQuietly, getDraftText, scheduleDraft],
  );

  const flush = useCallback(async (): Promise<void> => {
    const writes: Array<Promise<void>> = [];
    for (const doc of Object.values(docsRef.current)) {
      if (!doc.dirty) {
        continue;
      }
      let text: string;
      try {
        text = getDraftText(doc.id);
      } catch {
        continue;
      }
      if (discardedTextRef.current.get(doc.id) === text) {
        continue;
      }
      cancelTimer(doc.id);
      dirtyIdsRef.current.add(doc.id);
      scheduledTextRef.current.set(doc.id, text);
      writes.push(writeDraftFor(doc.id));
    }
    await Promise.all(writes);
  }, [cancelTimer, getDraftText, writeDraftFor]);

  const discardDirty = useCallback((): void => {
    for (const doc of Object.values(docsRef.current)) {
      if (!doc.dirty) {
        continue;
      }
      cancelTimer(doc.id);
      dirtyIdsRef.current.delete(doc.id);
      scheduledTextRef.current.delete(doc.id);
      let text: string;
      try {
        text = getDraftText(doc.id);
      } catch {
        text = '';
      }
      discardedTextRef.current.set(doc.id, text);
      clearDraftQuietly(doc.id);
    }
  }, [cancelTimer, clearDraftQuietly, getDraftText]);

  useEffect(() => {
    processDocs(docs);
  }, [docs, processDocs]);

  useEffect(() => {
    const timers = timersRef.current;
    const handleFlush = (): void => {
      void flush();
    };
    const eventTarget = globalThis as unknown as {
      addEventListener?: (type: string, listener: () => void) => void;
      removeEventListener?: (type: string, listener: () => void) => void;
    };
    eventTarget.addEventListener?.('blur', handleFlush);
    eventTarget.addEventListener?.('beforeunload', handleFlush);
    eventTarget.addEventListener?.('pagehide', handleFlush);
    return () => {
      eventTarget.removeEventListener?.('blur', handleFlush);
      eventTarget.removeEventListener?.('beforeunload', handleFlush);
      eventTarget.removeEventListener?.('pagehide', handleFlush);
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
      void flush();
    };
  }, [flush]);

  return useMemo(() => ({ flush, discardDirty }), [flush, discardDirty]);
}
