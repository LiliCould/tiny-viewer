/**
 * IPC invoke channels shared between main, preload and renderer.
 * Channel strings never appear outside this module (enforced by ESLint).
 */
export const IPC = {
  appGetInfo: 'app:get-info',
  appOpenTarget: 'app:open-target',
  appRestoreDraft: 'app:restore-draft',
  appNewWindow: 'app:new-window',
  appConfirmCloseWindow: 'app:confirm-close-window',
  appConfirmRemoveProject: 'app:confirm-remove-project',
  appOpenExternal: 'app:open-external',
  windowGetContext: 'window:get-context',
  windowSyncDocuments: 'window:sync-documents',
  windowClose: 'window:close',
  windowMinimize: 'window:minimize',
  windowToggleMaximize: 'window:toggle-maximize',
  windowEditCommand: 'window:edit-command',
  configGet: 'config:get',
  configUpdate: 'config:update',
  workspaceListProjects: 'workspace:list-projects',
  workspaceAddProject: 'workspace:add-project',
  workspaceRemoveProject: 'workspace:remove-project',
  workspaceSwitch: 'workspace:switch',
  workspaceFindBinding: 'workspace:find-binding',
  workspaceGetTree: 'workspace:get-tree',
  fileRead: 'file:read',
  fileSave: 'file:save',
  fileSaveAs: 'file:save-as',
  fileCheckVersion: 'file:check-version',
  dialogOpenFolder: 'dialog:open-folder',
  dialogOpenFile: 'dialog:open-file',
  dialogSaveFile: 'dialog:save-file',
  dialogMessage: 'dialog:message',
  themeExportCss: 'theme:export-css',
  themeList: 'theme:list',
  themeImport: 'theme:import',
  themeRemove: 'theme:remove',
  pluginGetState: 'plugin:get-state',
  pluginSetBuiltinEnabled: 'plugin:set-builtin-enabled',
  pluginSetInstalledEnabled: 'plugin:set-installed-enabled',
  pluginSetSource: 'plugin:set-source',
  recoveryList: 'recovery:list',
  recoveryLoad: 'recovery:load',
  recoveryDiscard: 'recovery:discard',
  recoveryWriteDraft: 'recovery:write-draft',
  recoveryClearDraft: 'recovery:clear-draft',
  logWrite: 'log:write',
} as const;

/** Main-to-renderer push events. */
export const IPC_EVENTS = {
  appOnOpenRequest: 'app:on-open-request',
  appOnNewUntitled: 'app:on-new-untitled',
  appOnMenuCommand: 'app:on-menu-command',
  configOnChanged: 'config:on-changed',
  workspaceOnChanged: 'workspace:on-changed',
  workspaceOnRemoveRequest: 'workspace:on-remove-request',
  fileOnExternalChange: 'file:on-external-change',
  windowOnContextChanged: 'window:on-context-changed',
  windowOnCloseRequest: 'window:on-close-request',
  windowOnFocusFile: 'window:on-focus-file',
  windowOnRestoreDraft: 'window:on-restore-draft',
} as const;

export type IpcChannel = (typeof IPC)[keyof typeof IPC];
export type IpcEventChannel = (typeof IPC_EVENTS)[keyof typeof IPC_EVENTS];
