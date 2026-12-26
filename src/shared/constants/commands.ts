/** Menu / keyboard command identifiers shared by main and renderer. */
export const COMMANDS = {
  fileNew: 'file:new',
  fileOpen: 'file:open',
  fileOpenFolder: 'file:open-folder',
  fileSave: 'file:save',
  fileSaveAs: 'file:save-as',
  fileClose: 'file:close',
  viewModeRead: 'view:mode-read',
  viewModeEdit: 'view:mode-edit',
  viewModeSource: 'view:mode-source',
  windowNew: 'window:new',
  windowClose: 'window:close',
  appRecovery: 'app:recovery',
  appSettings: 'app:settings',
  appAbout: 'app:about',
  appOpenRepository: 'app:open-repository',
  fileExportHtml: 'file:export-html',
  fileExportPdf: 'file:export-pdf',
  editUndo: 'edit:undo',
  editRedo: 'edit:redo',
  editCut: 'edit:cut',
  editCopy: 'edit:copy',
  editPaste: 'edit:paste',
  editSelectAll: 'edit:select-all',
  editFind: 'edit:find',
  editReplace: 'edit:replace',
  workspaceSearch: 'workspace:search',
} as const;

export type CommandId = (typeof COMMANDS)[keyof typeof COMMANDS];

export const COMMAND_IDS = Object.values(COMMANDS) as readonly CommandId[];

/** 标签栏键盘命令；独立于原生菜单命令，避免进入菜单命令校验集合。 */
export const TAB_COMMANDS = {
  next: 'tabs:next',
  previous: 'tabs:previous',
} as const;

export type TabCommandId = (typeof TAB_COMMANDS)[keyof typeof TAB_COMMANDS];

export interface TabKeybinding {
  readonly command: TabCommandId;
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
}

/** Ctrl+Tab / Ctrl+Shift+Tab 循环切换标签的集中键位定义。 */
export const TAB_KEYBINDINGS: readonly TabKeybinding[] = [
  {
    command: TAB_COMMANDS.previous,
    key: 'Tab',
    ctrlKey: true,
    shiftKey: true,
    altKey: false,
    metaKey: false,
  },
  {
    command: TAB_COMMANDS.next,
    key: 'Tab',
    ctrlKey: true,
    shiftKey: false,
    altKey: false,
    metaKey: false,
  },
];
