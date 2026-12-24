import path from 'node:path';
import type { OpenChoice, OpenTarget, PageMode, WindowKind } from '../../shared/types';
import { normalizePath, pathKey } from '../platform/path';

/** Minimal window view the open coordinator needs to make a deterministic decision. */
export interface WindowSnapshot {
  id: string;
  kind: WindowKind;
  workspacePath: string | null;
  /** Open tab files ordered with the active file first (`filePaths[0]`). */
  filePaths: string[];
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
 * Containing folder of a file path using the centralized platform path helper.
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
    window.kind === 'workspace' && window.workspacePath === null && window.filePaths.length === 0
  );
}

/**
 * Deterministic open-coordination table. Rules are evaluated in order:
 * 1. folder target in single-page mode is rejected;
 * 2. folder target already bound by a workspace window focuses that window;
 * 3. file target already opened by any window focuses that window and tab;
 * 4. file target in multi-tab mode whose parent folder is bound opens there directly;
 * 5. no focused window (missing or null) creates a window;
 * 6. focused empty window matching the target type opens directly;
 * 7. everything else that would change focused window content/type prompts.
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
      const bound = findWorkspaceWindowByPath(windows, parentFolder(target.path));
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
    if (focused.kind === 'single-file' && focused.filePaths.length === 0) {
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
