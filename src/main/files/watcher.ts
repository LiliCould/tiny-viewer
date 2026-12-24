import { readFile } from 'node:fs/promises';
import { watch as chokidarWatch, type FSWatcher } from 'chokidar';
import { WATCH_DEBOUNCE_MS, WATCH_READY_TIMEOUT_MS } from '../../shared/constants/limits';
import { normalizePath, pathKey } from '../platform/path';
import { hashContent } from './version';

/** 打开文件的外部变更事件；`changed` 表示内容哈希变化，`deleted` 表示文件消失。 */
export interface FileChangeEvent {
  filePath: string;
  kind: 'changed' | 'deleted';
}

export interface TrackFileEntry {
  filePath: string;
  version: string | null;
  /** 可选归属窗口；也可通过 track 的第二个参数统一指定。 */
  windowId?: string;
}

export interface FileChangeWatcherDeps {
  onEvent(event: FileChangeEvent): void;
  debounceMs?: number;
  watch?: typeof chokidarWatch;
}

export interface FileChangeWatcher {
  track(entries: TrackFileEntry[], windowId?: string): Promise<void>;
  markSaved(filePath: string, version: string): void;
  untrack(windowId: string): void;
  close(): Promise<void>;
}

interface TrackedFile {
  key: string;
  filePath: string;
  version: string | null;
  owners: Set<string>;
  watcher: FSWatcher | null;
  timer: ReturnType<typeof setTimeout> | undefined;
  deletedNotified: boolean;
  active: boolean;
}

function isMissingFileError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return false;
  }
  const code = (error as { code?: unknown }).code;
  return code === 'ENOENT' || code === 'ENOTDIR';
}

function waitForWatcherReady(watcher: FSWatcher): Promise<void> {
  if (typeof watcher.once !== 'function') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(finish, WATCH_READY_TIMEOUT_MS);
    timer.unref?.();
    watcher.once('ready', finish);
    watcher.once('error', finish);
  });
}

/**
 * 监听所有已打开文件的变化：
 * 文件事件防抖后重新计算当前内容哈希，与已知 version 相同（自身保存或内容未变）时忽略；
 * 文件消失时发出 `deleted`。首次 track 使用 `ignoreInitial`，不会误报已有文件。
 */
export function createFileChangeWatcher(deps: FileChangeWatcherDeps): FileChangeWatcher {
  const debounceMs = deps.debounceMs ?? WATCH_DEBOUNCE_MS;
  const watchImpl = deps.watch ?? chokidarWatch;
  const tracksReadiness = deps.watch === undefined;
  const tracked = new Map<string, TrackedFile>();
  let closed = false;

  const emit = (event: FileChangeEvent): void => {
    try {
      deps.onEvent(event);
    } catch {
      // 监听回调异常不得破坏 watcher 内部状态
    }
  };

  const readCurrentHash = async (filePath: string): Promise<string | null | undefined> => {
    try {
      const bytes = await readFile(filePath);
      return hashContent(bytes);
    } catch (error) {
      if (isMissingFileError(error)) {
        return null;
      }
      return undefined;
    }
  };

  const isCurrentTrack = (entry: TrackedFile): boolean =>
    !closed && entry.active && tracked.get(entry.key) === entry;

  const checkTracked = async (entry: TrackedFile): Promise<void> => {
    if (!isCurrentTrack(entry)) {
      return;
    }
    const hash = await readCurrentHash(entry.filePath);
    if (!isCurrentTrack(entry) || hash === undefined) {
      return;
    }
    if (hash === null) {
      if (!entry.deletedNotified) {
        entry.deletedNotified = true;
        emit({ filePath: entry.filePath, kind: 'deleted' });
      }
      return;
    }
    entry.deletedNotified = false;
    if (entry.version !== null && hash === entry.version) {
      return;
    }
    entry.version = hash;
    emit({ filePath: entry.filePath, kind: 'changed' });
  };

  const scheduleCheck = (entry: TrackedFile): void => {
    if (!isCurrentTrack(entry)) {
      return;
    }
    if (entry.timer !== undefined) {
      clearTimeout(entry.timer);
    }
    entry.timer = setTimeout(() => {
      entry.timer = undefined;
      void checkTracked(entry);
    }, debounceMs);
  };

  const closeWatcher = (watcher: FSWatcher | null): Promise<unknown> => {
    if (!watcher || typeof watcher.close !== 'function') {
      return Promise.resolve();
    }
    try {
      return Promise.resolve(watcher.close()).catch(() => undefined);
    } catch {
      return Promise.resolve();
    }
  };

  const disposeEntry = (entry: TrackedFile): void => {
    entry.active = false;
    if (entry.timer !== undefined) {
      clearTimeout(entry.timer);
      entry.timer = undefined;
    }
    const watcher = entry.watcher;
    entry.watcher = null;
    void closeWatcher(watcher);
  };

  const removeEntry = (key: string): void => {
    const entry = tracked.get(key);
    if (!entry) {
      return;
    }
    tracked.delete(key);
    disposeEntry(entry);
  };

  const startWatching = (entry: TrackedFile): Promise<void> => {
    const watcher = watchImpl(entry.filePath, {
      ignoreInitial: true,
      followSymlinks: false,
    });
    entry.watcher = watcher;
    const handleEvent = (): void => {
      scheduleCheck(entry);
    };
    watcher.on('add', handleEvent);
    watcher.on('change', handleEvent);
    watcher.on('unlink', handleEvent);
    // 防止底层监听错误成为未处理的 EventEmitter 'error' 异常。
    watcher.on('error', () => {});
    return tracksReadiness ? waitForWatcherReady(watcher) : Promise.resolve();
  };

  return {
    async track(entries, windowId) {
      if (closed) {
        return;
      }
      const readiness: Array<Promise<void>> = [];
      for (const rawEntry of entries) {
        const normalized = normalizePath(rawEntry.filePath);
        const key = pathKey(normalized);
        const owner = rawEntry.windowId ?? windowId;
        let entry = tracked.get(key);
        if (!entry) {
          entry = {
            key,
            filePath: normalized,
            version: rawEntry.version,
            owners: new Set<string>(),
            watcher: null,
            timer: undefined,
            deletedNotified: false,
            active: true,
          };
          tracked.set(key, entry);
          readiness.push(startWatching(entry));
        } else if (rawEntry.version !== null) {
          entry.version = rawEntry.version;
        }
        if (owner !== undefined && owner.trim().length > 0) {
          entry.owners.add(owner);
        }
      }
      await Promise.all(readiness);
    },

    markSaved(filePath, version) {
      const entry = tracked.get(pathKey(normalizePath(filePath)));
      if (!entry) {
        return;
      }
      entry.version = version;
      entry.deletedNotified = false;
    },

    untrack(identifier) {
      let matched = false;
      const looksLikePath =
        identifier.includes('/') || identifier.includes('\\') || /^[A-Za-z]:/.test(identifier);
      const key = looksLikePath ? pathKey(identifier) : null;
      for (const [entryKey, entry] of [...tracked]) {
        if (entry.owners.has(identifier) || (key !== null && entryKey === key)) {
          matched = true;
          removeEntry(entryKey);
        }
      }
      if (!matched) {
        // 兼容未提供 windowId 归属的调用：清理所有无归属跟踪项
        for (const [entryKey, entry] of [...tracked]) {
          if (entry.owners.size === 0) {
            removeEntry(entryKey);
          }
        }
      }
    },

    async close() {
      if (closed) {
        return;
      }
      closed = true;
      const entries = [...tracked.values()];
      tracked.clear();
      const closes: Array<Promise<unknown>> = [];
      for (const entry of entries) {
        entry.active = false;
        if (entry.timer !== undefined) {
          clearTimeout(entry.timer);
          entry.timer = undefined;
        }
        const watcher = entry.watcher;
        entry.watcher = null;
        closes.push(closeWatcher(watcher));
      }
      await Promise.all(closes);
    },
  };
}
