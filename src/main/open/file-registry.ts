import { AppError } from '../../shared/errors';
import { pathKey } from '../platform/path';

export interface OpenFileEntry {
  filePath: string;
  windowId: string;
  tabId: string;
  /** 最近一次读取或保存后的磁盘内容版本；未读取/未保存时省略。 */
  version?: string | null;
}

/**
 * 全应用范围的已打开文件注册表。
 * 同一文件路径最多归属一个 (windowId, tabId) 会话；同一标签最多占用一个文件。
 */
export interface OpenFileRegistry {
  /**
   * 为标签占用一个文件。文件已被其他标签/窗口持有时抛 FILE_ALREADY_OPEN；
   * 同一标签重复占用同一文件为幂等操作。
   */
  claim(entry: OpenFileEntry): void;
  /** 释放单个标签；省略 `tabId` 时释放该窗口的全部标签。 */
  release(windowId: string, tabId?: string): void;
  releaseWindow(windowId: string): void;
  /** 列出某窗口当前占用的全部标签条目（副本）。 */
  listByWindow(windowId: string): OpenFileEntry[];
  findByFile(filePath: string): OpenFileEntry | undefined;
  isPathOpen(filePath: string): boolean;
  /** 记录某已打开文件最近一次读取/保存的版本哈希。 */
  markSaved(filePath: string, version: string): void;
  /**
   * 修改已有标签占用的路径（重命名 / 另存为）。
   * 新路径属于其他标签/窗口时抛 FILE_ALREADY_OPEN。
   */
  rebind(windowId: string, tabId: string, newPath: string): void;
}

function isBlank(value: string): boolean {
  return value.trim().length === 0;
}

function copyEntry(entry: OpenFileEntry): OpenFileEntry {
  return {
    filePath: entry.filePath,
    windowId: entry.windowId,
    tabId: entry.tabId,
    ...(entry.version === undefined ? {} : { version: entry.version }),
  };
}

export function createOpenFileRegistry(): OpenFileRegistry {
  const tabsByWindow = new Map<string, Map<string, OpenFileEntry>>();

  const getEntry = (windowId: string, tabId: string): OpenFileEntry | undefined =>
    tabsByWindow.get(windowId)?.get(tabId);

  const findByPathKey = (key: string): OpenFileEntry | undefined => {
    for (const tabs of tabsByWindow.values()) {
      for (const candidate of tabs.values()) {
        if (pathKey(candidate.filePath) === key) {
          return candidate;
        }
      }
    }
    return undefined;
  };

  return {
    claim(entry: OpenFileEntry): void {
      if (isBlank(entry.filePath) || isBlank(entry.windowId) || isBlank(entry.tabId)) {
        throw new AppError('INVALID_PAYLOAD');
      }
      const existingForTab = getEntry(entry.windowId, entry.tabId);
      if (existingForTab) {
        if (pathKey(existingForTab.filePath) === pathKey(entry.filePath)) {
          if (entry.version !== undefined) {
            existingForTab.version = entry.version;
          }
          return;
        }
        // 该标签已占用另一个文件，需显式调用 rebind 改变绑定路径。
        throw new AppError('INVALID_PAYLOAD');
      }
      if (findByPathKey(pathKey(entry.filePath))) {
        throw new AppError('FILE_ALREADY_OPEN');
      }
      let tabs = tabsByWindow.get(entry.windowId);
      if (!tabs) {
        tabs = new Map<string, OpenFileEntry>();
        tabsByWindow.set(entry.windowId, tabs);
      }
      tabs.set(entry.tabId, copyEntry(entry));
    },

    release(windowId: string, tabId?: string): void {
      if (tabId === undefined) {
        tabsByWindow.delete(windowId);
        return;
      }
      const tabs = tabsByWindow.get(windowId);
      if (!tabs) {
        return;
      }
      tabs.delete(tabId);
      if (tabs.size === 0) {
        tabsByWindow.delete(windowId);
      }
    },

    releaseWindow(windowId: string): void {
      tabsByWindow.delete(windowId);
    },

    listByWindow(windowId: string): OpenFileEntry[] {
      const tabs = tabsByWindow.get(windowId);
      if (!tabs) {
        return [];
      }
      return [...tabs.values()].map(copyEntry);
    },

    findByFile(filePath: string): OpenFileEntry | undefined {
      if (isBlank(filePath)) {
        return undefined;
      }
      const found = findByPathKey(pathKey(filePath));
      return found ? copyEntry(found) : undefined;
    },

    isPathOpen(filePath: string): boolean {
      if (isBlank(filePath)) {
        return false;
      }
      return findByPathKey(pathKey(filePath)) !== undefined;
    },

    markSaved(filePath: string, version: string): void {
      if (isBlank(filePath)) {
        return;
      }
      const existing = findByPathKey(pathKey(filePath));
      if (existing) {
        existing.version = version;
      }
    },

    rebind(windowId: string, tabId: string, newPath: string): void {
      if (isBlank(windowId) || isBlank(tabId) || isBlank(newPath)) {
        throw new AppError('INVALID_PAYLOAD');
      }
      const existing = getEntry(windowId, tabId);
      if (!existing) {
        throw new AppError('INVALID_PAYLOAD');
      }
      const owner = findByPathKey(pathKey(newPath));
      if (owner && (owner.windowId !== windowId || owner.tabId !== tabId)) {
        throw new AppError('FILE_ALREADY_OPEN');
      }
      if (pathKey(existing.filePath) !== pathKey(newPath)) {
        delete existing.version;
      }
      existing.filePath = newPath;
    },
  };
}
