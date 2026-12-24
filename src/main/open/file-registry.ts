import { AppError } from '../../shared/errors';
import { pathKey } from '../platform/path';

export interface OpenFileEntry {
  filePath: string;
  windowId: string;
  tabId: string;
}

/**
 * Application-wide registry of open files. A file path may belong to at most
 * one (windowId, tabId) session; a tab may hold at most one claimed file.
 */
export interface OpenFileRegistry {
  /**
   * Claim a file for a tab. Throws FILE_ALREADY_OPEN when the file is held by
   * another tab/window. Re-claiming the same file from the same tab is a no-op.
   */
  claim(entry: OpenFileEntry): void;
  /** Release one tab, or every tab of the window when `tabId` is omitted. */
  release(windowId: string, tabId?: string): void;
  releaseWindow(windowId: string): void;
  findByFile(filePath: string): OpenFileEntry | undefined;
  isPathOpen(filePath: string): boolean;
  /**
   * Change the path held by an existing tab (rename/save-as). Throws
   * FILE_ALREADY_OPEN if `newPath` belongs to another tab/window.
   */
  rebind(windowId: string, tabId: string, newPath: string): void;
}

function isBlank(value: string): boolean {
  return value.trim().length === 0;
}

function copyEntry(entry: OpenFileEntry): OpenFileEntry {
  return { filePath: entry.filePath, windowId: entry.windowId, tabId: entry.tabId };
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
          return;
        }
        // A tab already holds another file; use rebind to change its path.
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
      existing.filePath = newPath;
    },
  };
}
