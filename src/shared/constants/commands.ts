/** Menu / keyboard command identifiers shared by main and renderer. */
export const COMMANDS = {
  fileNew: 'file:new',
  fileOpen: 'file:open',
  fileOpenFolder: 'file:open-folder',
  fileSave: 'file:save',
  fileSaveAs: 'file:save-as',
  fileClose: 'file:close',
  windowNew: 'window:new',
  windowClose: 'window:close',
  appRecovery: 'app:recovery',
  appSettings: 'app:settings',
  appAbout: 'app:about',
  appOpenRepository: 'app:open-repository',
} as const;

export type CommandId = (typeof COMMANDS)[keyof typeof COMMANDS];

export const COMMAND_IDS = Object.values(COMMANDS) as readonly CommandId[];
