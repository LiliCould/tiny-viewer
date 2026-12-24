import type { Stats } from 'node:fs';
import path from 'node:path';
import { watch } from 'chokidar';
import { WATCH_DEBOUNCE_MS } from '../../shared/constants/limits';
import { normalizePath } from '../platform/path';
import { isIgnoredWorkspaceDirectory, isMarkdownFileName } from './scanner';

export interface WorkspaceWatcher {
  ready: Promise<void>;
  close(): Promise<void>;
}

export interface WatchWorkspaceOptions {
  debounceMs?: number;
}

/** 判断待监听路径是否应被忽略（隐藏目录、node_modules 以及非 Markdown 文件）。 */
function createIgnoredMatcher(rootPath: string): (candidate: string, stats?: Stats) => boolean {
  return (candidate, stats) => {
    const relative = path.relative(rootPath, candidate);
    if (relative === '') {
      return false;
    }
    const segments = relative.split(path.sep).filter((segment) => segment.length > 0);
    const isFile = stats?.isFile() === true;
    const directorySegments = isFile ? segments.slice(0, -1) : segments;

    for (const segment of directorySegments) {
      if (isIgnoredWorkspaceDirectory(segment)) {
        return true;
      }
    }
    if (isFile) {
      const fileName = segments.at(-1) ?? '';
      return !isMarkdownFileName(fileName);
    }
    // 无法确定是文件还是目录时，只按目录规则过滤；具体事件仍会再做一次扩展名检查。
    return false;
  };
}

/** 监听工作区中的 Markdown 文件变化，合并防抖后触发 `onChange`。 */
export function watchWorkspace(
  rootPath: string,
  onChange: () => void,
  options: WatchWorkspaceOptions = {},
): WorkspaceWatcher {
  const root = normalizePath(rootPath);
  const debounceMs = options.debounceMs ?? WATCH_DEBOUNCE_MS;
  let closed = false;
  let closePromise: Promise<void> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  let resolveReady: () => void = () => {};
  const ready = new Promise<void>((resolve) => {
    resolveReady = resolve;
  });

  const scheduleChange = (): void => {
    if (closed) {
      return;
    }
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      timer = undefined;
      if (!closed) {
        onChange();
      }
    }, debounceMs);
  };

  const handleFileEvent = (filePath: string): void => {
    if (closed) {
      return;
    }
    if (!isMarkdownFileName(path.basename(filePath))) {
      return;
    }
    scheduleChange();
  };

  // 不传 glob，由 ignored 过滤非 Markdown 文件与忽略目录（chokidar v6 不支持 glob）。
  const watcher = watch(root, {
    ignoreInitial: true,
    followSymlinks: false,
    ignored: createIgnoredMatcher(root),
  });

  watcher.once('ready', () => {
    resolveReady();
  });
  watcher.on('add', handleFileEvent);
  watcher.on('change', handleFileEvent);
  watcher.on('unlink', handleFileEvent);
  // 防止底层监听错误变成未处理的 EventEmitter 'error' 异常。
  watcher.on('error', () => {});

  return {
    ready,
    close(): Promise<void> {
      if (closePromise) {
        return closePromise;
      }
      closed = true;
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      // 关闭前若尚未 ready，也要让等待方结束，避免永久挂起。
      resolveReady();
      closePromise = watcher.close();
      return closePromise;
    },
  };
}
