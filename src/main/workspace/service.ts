import { stat } from 'node:fs/promises';
import { AppError } from '../../shared/errors';
import type { FileTreeNode } from '../../shared/schemas/documents';
import { normalizePath, pathKey } from '../platform/path';
import { scanMarkdownTree } from './scanner';
import { watchWorkspace, type WorkspaceWatcher } from './watcher';

export interface WorkspaceServiceDeps {
  scan?: typeof scanMarkdownTree;
  watch?: typeof watchWorkspace;
}

export interface WorkspaceService {
  validateFolder(folderPath: string): Promise<string>;
  getTree(rootPath: string): Promise<FileTreeNode[]>;
  subscribe(rootPath: string, listener: () => void): () => void;
  stopAll(): Promise<void>;
  folderExists(rootPath: string): Promise<boolean>;
}

interface WatcherEntry {
  watcher: WorkspaceWatcher;
  /** 每次订阅以唯一 token 记录，同一函数多次订阅也各自独立计数。 */
  listeners: Map<symbol, () => void>;
  active: boolean;
  closePromise: Promise<void> | null;
}

/** 判断路径是否存在且为目录（不抛出底层异常）。 */
async function isExistingDirectory(targetPath: string): Promise<boolean> {
  try {
    const stats = await stat(targetPath);
    return stats.isDirectory();
  } catch {
    return false;
  }
}

export function createWorkspaceService(deps: WorkspaceServiceDeps = {}): WorkspaceService {
  const scan = deps.scan ?? scanMarkdownTree;
  const watch = deps.watch ?? watchWorkspace;

  /** 以 pathKey 为键共享 watcher：同一工作区不同写法（大小写、尾部分隔符）复用同一个实例。 */
  const entries = new Map<string, WatcherEntry>();
  const pendingCloses = new Set<WatcherEntry>();

  const startClose = (entry: WatcherEntry): Promise<void> => {
    entry.active = false;
    entry.listeners.clear();
    if (!entry.closePromise) {
      const closing = entry.watcher.close();
      entry.closePromise = closing;
      pendingCloses.add(entry);
      // 订阅方取消订阅时无法 await，附加处理避免未处理的 Promise 拒绝。
      void closing.then(
        () => {
          pendingCloses.delete(entry);
        },
        () => {
          pendingCloses.delete(entry);
        },
      );
    }
    return entry.closePromise;
  };

  return {
    async validateFolder(folderPath) {
      if (folderPath.trim().length === 0) {
        throw new AppError('WORKSPACE_OPEN_FAILED', { path: folderPath });
      }
      const normalized = normalizePath(folderPath);
      if (!(await isExistingDirectory(normalized))) {
        throw new AppError('WORKSPACE_OPEN_FAILED', { path: normalized });
      }
      return normalized;
    },

    async getTree(rootPath) {
      return scan(normalizePath(rootPath));
    },

    subscribe(rootPath, listener) {
      const normalized = normalizePath(rootPath);
      const key = pathKey(normalized);
      const token = Symbol('workspace-subscription');
      let entry = entries.get(key);
      if (!entry) {
        const listeners = new Map<symbol, () => void>();
        listeners.set(token, listener);
        const createdWatcher = watch(normalized, () => {
          for (const currentListener of [...listeners.values()]) {
            currentListener();
          }
        });
        entry = { watcher: createdWatcher, listeners, active: true, closePromise: null };
        entries.set(key, entry);
      } else {
        entry.listeners.set(token, listener);
      }
      const targetEntry = entry;

      return () => {
        if (!targetEntry.active) {
          return;
        }
        if (!targetEntry.listeners.delete(token)) {
          return;
        }
        if (targetEntry.listeners.size === 0) {
          entries.delete(key);
          void startClose(targetEntry);
        }
      };
    },

    async folderExists(rootPath) {
      if (rootPath.trim().length === 0) {
        return false;
      }
      return isExistingDirectory(normalizePath(rootPath));
    },

    async stopAll() {
      for (const [key, entry] of entries) {
        entries.delete(key);
        startClose(entry);
      }
      const closing: Promise<void>[] = [];
      for (const entry of pendingCloses) {
        if (entry.closePromise) {
          closing.push(entry.closePromise);
        }
      }
      await Promise.all(closing);
    },
  };
}
