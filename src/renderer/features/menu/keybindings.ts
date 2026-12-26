import { useEffect } from 'react';
import { COMMANDS, type CommandId } from '../../../shared/constants/commands';

export interface ShortcutEventLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/** Match a keyboard event against the iteration-2 application menu shortcuts. */
export function matchMenuCommand(event: ShortcutEventLike): CommandId | undefined {
  if (event.altKey || (!(event.ctrlKey || event.metaKey) && !event.shiftKey)) {
    return undefined;
  }
  const key = event.key.toLowerCase();
  const primary = event.ctrlKey || event.metaKey;
  if (!primary) {
    return undefined;
  }
  if (key === 'n') return event.shiftKey ? COMMANDS.windowNew : COMMANDS.fileNew;
  if (key === 'o') return event.shiftKey ? COMMANDS.fileOpenFolder : COMMANDS.fileOpen;
  if (key === 's') return event.shiftKey ? COMMANDS.fileSaveAs : COMMANDS.fileSave;
  if (key === 'w') return event.shiftKey ? COMMANDS.windowClose : COMMANDS.fileClose;
  if (key === '1' && !event.shiftKey) return COMMANDS.viewModeRead;
  if (key === '2' && !event.shiftKey) return COMMANDS.viewModeEdit;
  if (key === '3' && !event.shiftKey) return COMMANDS.viewModeSource;
  if (key === ',') return COMMANDS.appSettings;
  if (key === 'f') return event.shiftKey ? COMMANDS.workspaceSearch : COMMANDS.editFind;
  if (key === 'h' && !event.shiftKey) return COMMANDS.editReplace;
  return undefined;
}

function isShortcutBlocked(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    target.closest('input, textarea, select, [contenteditable="true"]') !== null
  );
}

export function useMenuKeybindings(onCommand: (command: CommandId) => void, enabled = true): void {
  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing) {
        return;
      }
      if (document.querySelector('[role="dialog"][aria-modal="true"]') !== null) {
        return;
      }
      const command = matchMenuCommand(event);
      if (command === undefined) {
        return;
      }
      if (
        isShortcutBlocked(event.target) &&
        command !== COMMANDS.fileSave &&
        command !== COMMANDS.fileSaveAs &&
        command !== COMMANDS.workspaceSearch &&
        command !== COMMANDS.editFind &&
        command !== COMMANDS.editReplace
      ) {
        return;
      }
      event.preventDefault();
      onCommand(command);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled, onCommand]);
}
