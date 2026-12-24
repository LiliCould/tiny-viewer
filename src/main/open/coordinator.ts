import path from 'node:path';
import type { OpenChoice, OpenTarget, PageMode, WindowKind } from '../../shared/types';
import { isPathInside, normalizePath, pathKey } from '../platform/path';

/** 打开协调器做确定性判定所需的最小窗口快照。 */
export interface WindowSnapshot {
  id: string;
  kind: WindowKind;
  workspacePath: string | null;
  /** 已打开标签文件列表，活动文件排在最前（`filePaths[0]`）。 */
  filePaths: string[];
  /** 渲染进程本地是否存在未保存（untitled）文档；有则窗口不能被视为空。 */
  hasLocalDocuments?: boolean;
}

export interface CoordinatorInput {
  windows: WindowSnapshot[];
  focusedWindowId: string | null;
  pageMode: PageMode;
  target: OpenTarget;
}

export type CoordinatorDecision =
  | { action: 'focus-existing'; windowId: string; filePath?: string }
  | { action: 'open-direct'; windowId: string }
  | { action: 'create-window' }
  | { action: 'prompt' }
  | { action: 'reject'; reason: 'folder-requires-multi-tab' };

export type PromptChoiceResolution = 'confirm-then-open-current' | 'open-new-window' | 'cancel';

/**
 * 使用集中平台路径工具计算文件路径所在的父文件夹。
 */
export function parentFolder(filePath: string): string {
  return path.dirname(normalizePath(filePath));
}

function isWorkspaceWindow(window: WindowSnapshot): window is WindowSnapshot & {
  workspacePath: string;
} {
  return window.kind === 'workspace' && window.workspacePath !== null;
}

function findWorkspaceWindowByPath(
  windows: readonly WindowSnapshot[],
  folderPath: string,
): WindowSnapshot | undefined {
  const key = pathKey(folderPath);
  return windows.find(
    (window) => isWorkspaceWindow(window) && pathKey(window.workspacePath) === key,
  );
}

/**
 * 查找绑定工作区包含目标文件的 workspace 窗口。
 * 使用目录包含关系（而非父文件夹精确相等）以支持工作区子目录文件；
 * 多个工作区嵌套绑定时选择最具体的那个（规范化路径键最长）。
 */
function findContainingWorkspaceWindow(
  windows: readonly WindowSnapshot[],
  filePath: string,
): WindowSnapshot | undefined {
  let matched: WindowSnapshot | undefined;
  let matchedKeyLength = -1;
  for (const window of windows) {
    if (!isWorkspaceWindow(window)) {
      continue;
    }
    if (!isPathInside(window.workspacePath, filePath)) {
      continue;
    }
    const keyLength = pathKey(window.workspacePath).length;
    if (keyLength > matchedKeyLength) {
      matched = window;
      matchedKeyLength = keyLength;
    }
  }
  return matched;
}

function findOpenFile(
  windows: readonly WindowSnapshot[],
  filePath: string,
): { window: WindowSnapshot; filePath: string } | undefined {
  const key = pathKey(filePath);
  for (const window of windows) {
    const matched = window.filePaths.find((candidate) => pathKey(candidate) === key);
    if (matched !== undefined) {
      return { window, filePath: matched };
    }
  }
  return undefined;
}

function isEmptyWelcomeWorkspace(window: WindowSnapshot): boolean {
  return (
    window.kind === 'workspace' &&
    window.workspacePath === null &&
    window.filePaths.length === 0 &&
    window.hasLocalDocuments !== true
  );
}

/**
 * 确定性的打开协调判定表，规则按顺序求值：
 * 1. 单页模式下的 folder 目标被拒绝；
 * 2. folder 目标已被某 workspace 窗口绑定时聚焦该窗口；
 * 3. file 目标已被任意窗口打开时聚焦该窗口并切换标签；
 * 4. 多标签模式下 file 目标位于某 workspace 窗口绑定目录内时直接在该窗口打开；
 * 5. 无聚焦窗口（为 null 或 id 不存在）时创建新窗口；
 * 6. 聚焦窗口类型匹配且为空时直接打开；
 * 7. 其余需要改变聚焦窗口内容或类型的情况弹出提示。
 */
export function decideOpen(input: CoordinatorInput): CoordinatorDecision {
  const { windows, focusedWindowId, pageMode, target } = input;

  if (target.kind === 'folder') {
    if (pageMode === 'single-page') {
      return { action: 'reject', reason: 'folder-requires-multi-tab' };
    }
    const bound = findWorkspaceWindowByPath(windows, target.path);
    if (bound) {
      return { action: 'focus-existing', windowId: bound.id };
    }
  } else {
    const opened = findOpenFile(windows, target.path);
    if (opened) {
      return {
        action: 'focus-existing',
        windowId: opened.window.id,
        filePath: opened.filePath,
      };
    }
    if (pageMode === 'multi-tab') {
      const bound = findContainingWorkspaceWindow(windows, target.path);
      if (bound) {
        return { action: 'open-direct', windowId: bound.id };
      }
    }
  }

  const focused =
    focusedWindowId === null ? undefined : windows.find((window) => window.id === focusedWindowId);
  if (!focused) {
    return { action: 'create-window' };
  }

  if (target.kind === 'folder') {
    if (isEmptyWelcomeWorkspace(focused)) {
      return { action: 'open-direct', windowId: focused.id };
    }
    return { action: 'prompt' };
  }

  if (pageMode === 'single-page') {
    if (
      focused.kind === 'single-file' &&
      focused.filePaths.length === 0 &&
      focused.hasLocalDocuments !== true
    ) {
      return { action: 'open-direct', windowId: focused.id };
    }
    return { action: 'prompt' };
  }

  if (isEmptyWelcomeWorkspace(focused)) {
    return { action: 'open-direct', windowId: focused.id };
  }
  return { action: 'prompt' };
}

const PROMPT_CHOICE_RESOLUTIONS: Record<OpenChoice, PromptChoiceResolution> = {
  'current-window': 'confirm-then-open-current',
  'new-window': 'open-new-window',
  cancel: 'cancel',
};

export function resolvePromptChoice(choice: OpenChoice): PromptChoiceResolution {
  return PROMPT_CHOICE_RESOLUTIONS[choice];
}

const INITIAL_WINDOW_KINDS: Record<PageMode, WindowKind> = {
  'multi-tab': 'workspace',
  'single-page': 'single-file',
};

export function pickInitialWindowKind(pageMode: PageMode): WindowKind {
  return INITIAL_WINDOW_KINDS[pageMode];
}
