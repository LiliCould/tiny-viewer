import { describe, expect, it } from 'vitest';
import { matchMenuCommand } from '../../src/renderer/features/menu/keybindings';
import { COMMANDS } from '../../src/shared/constants/commands';

function key(
  keyName: string,
  mods: Partial<{ ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean }> = {},
) {
  return {
    key: keyName,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...mods,
  };
}

describe('matchMenuCommand', () => {
  it('maps primary shortcuts to shared command ids', () => {
    expect(matchMenuCommand(key('n', { ctrlKey: true }))).toBe(COMMANDS.fileNew);
    expect(matchMenuCommand(key('N', { ctrlKey: true, shiftKey: true }))).toBe(COMMANDS.windowNew);
    expect(matchMenuCommand(key('o', { ctrlKey: true }))).toBe(COMMANDS.fileOpen);
    expect(matchMenuCommand(key('o', { ctrlKey: true, shiftKey: true }))).toBe(
      COMMANDS.fileOpenFolder,
    );
    expect(matchMenuCommand(key('s', { ctrlKey: true }))).toBe(COMMANDS.fileSave);
    expect(matchMenuCommand(key('w', { ctrlKey: true }))).toBe(COMMANDS.fileClose);
    expect(matchMenuCommand(key('1', { ctrlKey: true }))).toBe(COMMANDS.viewModeRead);
    expect(matchMenuCommand(key('3', { ctrlKey: true }))).toBe(COMMANDS.viewModeSource);
    expect(matchMenuCommand(key(',', { ctrlKey: true }))).toBe(COMMANDS.appSettings);
    expect(matchMenuCommand(key('f', { ctrlKey: true }))).toBe(COMMANDS.editFind);
    expect(matchMenuCommand(key('f', { ctrlKey: true, shiftKey: true }))).toBe(
      COMMANDS.workspaceSearch,
    );
  });

  it('ignores plain keys, Alt combinations and unassigned shortcuts', () => {
    expect(matchMenuCommand(key('n'))).toBeUndefined();
    expect(matchMenuCommand(key('n', { ctrlKey: true, altKey: true }))).toBeUndefined();
    expect(matchMenuCommand(key('q', { ctrlKey: true }))).toBeUndefined();
    expect(matchMenuCommand(key('h'))).toBeUndefined();
  });
});
