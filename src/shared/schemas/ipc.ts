import { z } from 'zod';
import { COMMAND_IDS, type CommandId } from '../constants/commands';
import { EXTERNAL_URL_MAX_LENGTH, THEME_CSS_MAX_LENGTH } from '../constants/limits';
import { SettingsPatchSchema, SettingsSchema } from './config';
import { ErrorPayloadSchema } from '../errors';
import {
  EolSchema,
  FileChangeEventSchema,
  FileTreeNodeSchema,
  OpenChoiceSchema,
  OpenTargetSchema,
  ProjectSchema,
  ProjectWithExistsSchema,
  TextEncodingSchema,
  WindowContextSchema,
} from './documents';
import {
  RecoveryDraftSchema,
  RecoveryIdSchema,
  RecoveryListItemSchema,
  RecoveryStateSchema,
} from './recovery';
import { ThemeDefinitionSchema } from './theme';
import {
  BuiltinPluginIdSchema,
  PluginCatalogSchema,
  PluginSourceIdSchema,
  PluginStateSchema,
} from './plugin';
import { WorkspaceSearchResponseSchema } from './workspaceSearch';
import {
  ExportReadAssetRequestSchema,
  ExportReadAssetResponseSchema,
  ExportSaveRequestSchema,
  ExportSaveResponseSchema,
} from './export';

const nonBlankString = z
  .string()
  .min(1)
  .refine((value) => value.trim().length > 0, { message: 'Must not be blank' });

const emptyRequestSchema = z.undefined();

/* -------------------------------------------------------------------------- */
/* Response envelope                                                          */
/* -------------------------------------------------------------------------- */

export const ipcSuccessSchema = <T extends z.ZodType>(dataSchema: T) =>
  z.object({ ok: z.literal(true), data: dataSchema });

export const errorPayloadSchema = z.object({
  ok: z.literal(false),
  error: ErrorPayloadSchema,
});
export type IpcErrorResponse = z.infer<typeof errorPayloadSchema>;

export const ipcResultSchema = <T extends z.ZodType>(dataSchema: T) =>
  z.union([ipcSuccessSchema(dataSchema), errorPayloadSchema]);

export type IpcResult<T> = { ok: true; data: T } | IpcErrorResponse;

/* -------------------------------------------------------------------------- */
/* Shared domain payloads used by IPC                                         */
/* -------------------------------------------------------------------------- */

export const appInfoSchema = z.object({
  name: nonBlankString,
  version: nonBlankString,
  isDev: z.boolean(),
});
export type AppInfo = z.infer<typeof appInfoSchema>;

export const commandIdSchema = z.custom<CommandId>(
  (value) => typeof value === 'string' && (COMMAND_IDS as readonly string[]).includes(value),
  { message: 'Unknown command id' },
);

export const versionCheckSchema = z.discriminatedUnion('exists', [
  z.object({
    exists: z.literal(true),
    version: nonBlankString,
    mtimeMs: z.number().finite(),
  }),
  z.object({ exists: z.literal(false) }),
]);
export type VersionCheck = z.infer<typeof versionCheckSchema>;

export const readFileResultSchema = z.object({
  filePath: nonBlankString,
  text: z.string(),
  encoding: TextEncodingSchema,
  eol: EolSchema,
  version: nonBlankString,
  mtimeMs: z.number().finite(),
});
export type ReadFileResult = z.infer<typeof readFileResultSchema>;

export const saveBaselineSchema = z.discriminatedUnion('exists', [
  z.object({ exists: z.literal(true), version: nonBlankString }),
  z.object({ exists: z.literal(false) }),
]);
export type SaveBaseline = z.infer<typeof saveBaselineSchema>;

export const saveOutcomeSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('saved'),
    version: nonBlankString,
    mtimeMs: z.number().finite(),
  }),
  z.object({
    status: z.literal('conflict'),
    currentVersion: nonBlankString,
    currentMtimeMs: z.number().finite(),
  }),
  z.object({ status: z.literal('missing') }),
]);
export type SaveOutcome = z.infer<typeof saveOutcomeSchema>;

export const dialogPickResultSchema = z.discriminatedUnion('canceled', [
  z.object({ canceled: z.literal(true) }),
  z.object({ canceled: z.literal(false), path: nonBlankString }),
]);
export type DialogPickResult = z.infer<typeof dialogPickResultSchema>;

export const fileChangeEventPayloadSchema = FileChangeEventSchema;
export type FileChangeEventPayload = z.infer<typeof fileChangeEventPayloadSchema>;

/* -------------------------------------------------------------------------- */
/* app                                                                        */
/* -------------------------------------------------------------------------- */

export const appGetInfoRequestSchema = emptyRequestSchema;
export type AppGetInfoRequest = z.infer<typeof appGetInfoRequestSchema>;
export const appGetInfoResponseSchema = appInfoSchema;
export type AppGetInfoResponse = z.infer<typeof appGetInfoResponseSchema>;

export const appOpenTargetRequestSchema = z.object({
  target: OpenTargetSchema,
  choice: OpenChoiceSchema.optional(),
  /** 来源（如系统拖放）无法预知路径类型时，由主进程按文件系统解析实际类型。 */
  detectKind: z.boolean().optional(),
});
export type AppOpenTargetRequest = z.infer<typeof appOpenTargetRequestSchema>;
export const appOpenTargetResponseSchema = z.object({
  status: z.enum(['opened-current', 'opened-new-window', 'cancelled', 'prompted', 'rejected']),
});
export type AppOpenTargetResponse = z.infer<typeof appOpenTargetResponseSchema>;

export const appRestoreDraftRequestSchema = z.object({
  draftId: RecoveryIdSchema,
  choice: OpenChoiceSchema.optional(),
});
export type AppRestoreDraftRequest = z.infer<typeof appRestoreDraftRequestSchema>;
export const appRestoreDraftResponseSchema = z.object({
  status: z.enum(['restored', 'focused-existing', 'prompted', 'cancelled']),
});
export type AppRestoreDraftResponse = z.infer<typeof appRestoreDraftResponseSchema>;

export const appNewWindowRequestSchema = z.object({ untitled: z.boolean().optional() }).optional();
export type AppNewWindowRequest = z.infer<typeof appNewWindowRequestSchema>;
export const appNewWindowResponseSchema = WindowContextSchema;
export type AppNewWindowResponse = z.infer<typeof appNewWindowResponseSchema>;

export const appConfirmCloseWindowRequestSchema = z.object({
  windowId: nonBlankString,
  confirmed: z.boolean(),
});
export type AppConfirmCloseWindowRequest = z.infer<typeof appConfirmCloseWindowRequestSchema>;
export const appConfirmCloseWindowResponseSchema = z.object({ closed: z.boolean() });
export type AppConfirmCloseWindowResponse = z.infer<typeof appConfirmCloseWindowResponseSchema>;

export const appConfirmRemoveProjectRequestSchema = z.object({
  projectId: nonBlankString,
  confirmed: z.boolean(),
});
export type AppConfirmRemoveProjectRequest = z.infer<typeof appConfirmRemoveProjectRequestSchema>;
export const appConfirmRemoveProjectResponseSchema = z.object({ removed: z.boolean() });
export type AppConfirmRemoveProjectResponse = z.infer<typeof appConfirmRemoveProjectResponseSchema>;

export const appOpenExternalRequestSchema = z.object({
  url: z
    .string()
    .min(1)
    .max(EXTERNAL_URL_MAX_LENGTH)
    .refine((value) => value.trim().length > 0, { message: 'Must not be blank' }),
});
export type AppOpenExternalRequest = z.infer<typeof appOpenExternalRequestSchema>;
export const appOpenExternalResponseSchema = z.object({ opened: z.literal(true) });
export type AppOpenExternalResponse = z.infer<typeof appOpenExternalResponseSchema>;

/* -------------------------------------------------------------------------- */
/* window                                                                     */
/* -------------------------------------------------------------------------- */

export const windowGetContextRequestSchema = emptyRequestSchema;
export type WindowGetContextRequest = z.infer<typeof windowGetContextRequestSchema>;
export const windowGetContextResponseSchema = WindowContextSchema;
export type WindowGetContextResponse = z.infer<typeof windowGetContextResponseSchema>;

export const windowSyncDocumentsRequestSchema = z.object({
  filePaths: z.array(nonBlankString),
  activeFilePath: nonBlankString.nullable(),
  hasLocalDocuments: z.boolean(),
  /** 渲染层完成初次打开/恢复处理后的最终状态报告；为空时也覆盖主进程预占。 */
  initialState: z.boolean().optional(),
});
export type WindowSyncDocumentsRequest = z.infer<typeof windowSyncDocumentsRequestSchema>;
export const windowSyncDocumentsResponseSchema = z.object({ synced: z.boolean() });
export type WindowSyncDocumentsResponse = z.infer<typeof windowSyncDocumentsResponseSchema>;

export const editCommandSchema = z.enum(['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll']);
export type EditCommand = z.infer<typeof editCommandSchema>;
export const windowEditCommandRequestSchema = z.object({ command: editCommandSchema });
export type WindowEditCommandRequest = z.infer<typeof windowEditCommandRequestSchema>;
export const windowEditCommandResponseSchema = z.object({ applied: z.boolean() });
export type WindowEditCommandResponse = z.infer<typeof windowEditCommandResponseSchema>;

export const windowMinimizeRequestSchema = emptyRequestSchema;
export type WindowMinimizeRequest = z.infer<typeof windowMinimizeRequestSchema>;
export const windowMinimizeResponseSchema = z.object({ applied: z.boolean() });
export type WindowMinimizeResponse = z.infer<typeof windowMinimizeResponseSchema>;
export const windowToggleMaximizeRequestSchema = emptyRequestSchema;
export type WindowToggleMaximizeRequest = z.infer<typeof windowToggleMaximizeRequestSchema>;
export const windowToggleMaximizeResponseSchema = z.object({
  applied: z.boolean(),
  maximized: z.boolean(),
});
export type WindowToggleMaximizeResponse = z.infer<typeof windowToggleMaximizeResponseSchema>;

export const windowCloseRequestSchema = emptyRequestSchema;
export type WindowCloseRequest = z.infer<typeof windowCloseRequestSchema>;
export const windowCloseResponseSchema = z.object({
  status: z.enum(['closing', 'intercepted']),
});
export type WindowCloseResponse = z.infer<typeof windowCloseResponseSchema>;

/* -------------------------------------------------------------------------- */
/* config                                                                     */
/* -------------------------------------------------------------------------- */

export const configGetRequestSchema = emptyRequestSchema;
export type ConfigGetRequest = z.infer<typeof configGetRequestSchema>;
export const configGetResponseSchema = SettingsSchema;
export type ConfigGetResponse = z.infer<typeof configGetResponseSchema>;

export const configUpdateRequestSchema = SettingsPatchSchema;
export type ConfigUpdateRequest = z.infer<typeof configUpdateRequestSchema>;
export const configUpdateResponseSchema = SettingsSchema;
export type ConfigUpdateResponse = z.infer<typeof configUpdateResponseSchema>;

/* -------------------------------------------------------------------------- */
/* workspace                                                                  */
/* -------------------------------------------------------------------------- */

export const workspaceListProjectsRequestSchema = emptyRequestSchema;
export type WorkspaceListProjectsRequest = z.infer<typeof workspaceListProjectsRequestSchema>;
export const workspaceListProjectsResponseSchema = z.array(ProjectWithExistsSchema);
export type WorkspaceListProjectsResponse = z.infer<typeof workspaceListProjectsResponseSchema>;

export const workspaceAddProjectRequestSchema = z.object({
  folderPath: nonBlankString,
});
export type WorkspaceAddProjectRequest = z.infer<typeof workspaceAddProjectRequestSchema>;
export const workspaceAddProjectResponseSchema = ProjectSchema;
export type WorkspaceAddProjectResponse = z.infer<typeof workspaceAddProjectResponseSchema>;

export const workspaceRemoveProjectRequestSchema = z.object({
  projectId: nonBlankString,
});
export type WorkspaceRemoveProjectRequest = z.infer<typeof workspaceRemoveProjectRequestSchema>;
export const workspaceRemoveProjectResponseSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('removed') }),
  z.object({ status: z.literal('needs-close'), windowId: nonBlankString }),
  z.object({ status: z.literal('not-found') }),
]);
export type WorkspaceRemoveProjectResponse = z.infer<typeof workspaceRemoveProjectResponseSchema>;

export const workspaceSwitchRequestSchema = z.object({
  workspacePath: nonBlankString,
});
export type WorkspaceSwitchRequest = z.infer<typeof workspaceSwitchRequestSchema>;
export const workspaceSwitchResponseSchema = WindowContextSchema;
export type WorkspaceSwitchResponse = z.infer<typeof workspaceSwitchResponseSchema>;

export const workspaceFindBindingRequestSchema = z.object({
  workspacePath: nonBlankString,
});
export type WorkspaceFindBindingRequest = z.infer<typeof workspaceFindBindingRequestSchema>;
export const workspaceFindBindingResponseSchema = z.object({
  windowId: nonBlankString.nullable(),
});
export type WorkspaceFindBindingResponse = z.infer<typeof workspaceFindBindingResponseSchema>;

export const workspaceGetTreeRequestSchema = z.object({
  workspacePath: nonBlankString,
});
export type WorkspaceGetTreeRequest = z.infer<typeof workspaceGetTreeRequestSchema>;
export const workspaceGetTreeResponseSchema = z.array(FileTreeNodeSchema);
export type WorkspaceGetTreeResponse = z.infer<typeof workspaceGetTreeResponseSchema>;

export const workspaceSearchRequestSchema = z.object({
  workspacePath: nonBlankString,
  query: z.string().min(1),
  caseSensitive: z.boolean().optional(),
  wholeWord: z.boolean().optional(),
  regex: z.boolean().optional(),
});
export type WorkspaceSearchRequest = z.infer<typeof workspaceSearchRequestSchema>;
export const workspaceSearchResponseSchema = WorkspaceSearchResponseSchema;
export type WorkspaceSearchResponse = z.infer<typeof workspaceSearchResponseSchema>;

export const exportSaveRequestSchema = ExportSaveRequestSchema;
export type ExportSaveRequest = z.infer<typeof exportSaveRequestSchema>;
export const exportSaveResponseSchema = ExportSaveResponseSchema;
export type ExportSaveResponse = z.infer<typeof exportSaveResponseSchema>;
export const exportReadAssetRequestSchema = ExportReadAssetRequestSchema;
export type ExportReadAssetRequest = z.infer<typeof exportReadAssetRequestSchema>;
export const exportReadAssetResponseSchema = ExportReadAssetResponseSchema;
export type ExportReadAssetResponse = z.infer<typeof exportReadAssetResponseSchema>;

/* -------------------------------------------------------------------------- */
/* file                                                                       */
/* -------------------------------------------------------------------------- */

export const fileReadRequestSchema = z.object({ filePath: nonBlankString });
export type FileReadRequest = z.infer<typeof fileReadRequestSchema>;
export const fileReadResponseSchema = readFileResultSchema;
export type FileReadResponse = z.infer<typeof fileReadResponseSchema>;

export const fileSaveRequestSchema = z.object({
  filePath: nonBlankString,
  text: z.string(),
  encoding: TextEncodingSchema,
  eol: EolSchema,
  baseline: saveBaselineSchema,
  overwrite: z.boolean().optional(),
  recreate: z.boolean().optional(),
});
export type FileSaveRequest = z.infer<typeof fileSaveRequestSchema>;
export const fileSaveResponseSchema = saveOutcomeSchema;
export type FileSaveResponse = z.infer<typeof fileSaveResponseSchema>;

export const fileSaveAsRequestSchema = z.object({
  filePath: nonBlankString,
  text: z.string(),
  encoding: TextEncodingSchema,
  eol: EolSchema,
  /** 显式指定被另存的来源文件；null 表示来自未保存（untitled）文档。 */
  sourceFilePath: nonBlankString.nullable().optional(),
});
export type FileSaveAsRequest = z.infer<typeof fileSaveAsRequestSchema>;
export const fileSaveAsResponseSchema = saveOutcomeSchema;
export type FileSaveAsResponse = z.infer<typeof fileSaveAsResponseSchema>;

export const fileCheckVersionRequestSchema = z.object({ filePath: nonBlankString });
export type FileCheckVersionRequest = z.infer<typeof fileCheckVersionRequestSchema>;
export const fileCheckVersionResponseSchema = versionCheckSchema;
export type FileCheckVersionResponse = z.infer<typeof fileCheckVersionResponseSchema>;

/* -------------------------------------------------------------------------- */
/* dialog                                                                     */
/* -------------------------------------------------------------------------- */

const dialogPathRequestSchema = z.object({ defaultPath: nonBlankString.optional() }).optional();

export const dialogOpenFolderRequestSchema = dialogPathRequestSchema;
export type DialogOpenFolderRequest = z.infer<typeof dialogOpenFolderRequestSchema>;
export const dialogOpenFolderResponseSchema = dialogPickResultSchema;
export type DialogOpenFolderResponse = z.infer<typeof dialogOpenFolderResponseSchema>;

export const dialogOpenFileRequestSchema = dialogPathRequestSchema;
export type DialogOpenFileRequest = z.infer<typeof dialogOpenFileRequestSchema>;
export const dialogOpenFileResponseSchema = dialogPickResultSchema;
export type DialogOpenFileResponse = z.infer<typeof dialogOpenFileResponseSchema>;

export const dialogSaveFileRequestSchema = z
  .object({
    defaultPath: nonBlankString.optional(),
    suggestedName: nonBlankString.optional(),
  })
  .optional();
export type DialogSaveFileRequest = z.infer<typeof dialogSaveFileRequestSchema>;
export const dialogSaveFileResponseSchema = dialogPickResultSchema;
export type DialogSaveFileResponse = z.infer<typeof dialogSaveFileResponseSchema>;

export const dialogMessageRequestSchema = z.object({
  type: z.enum(['info', 'warning', 'question', 'error']),
  messageKey: nonBlankString,
  params: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  confirm: z.boolean().optional(),
});
export type DialogMessageRequest = z.infer<typeof dialogMessageRequestSchema>;
export const dialogMessageResponseSchema = z.object({ confirmed: z.boolean() });
export type DialogMessageResponse = z.infer<typeof dialogMessageResponseSchema>;

/* -------------------------------------------------------------------------- */
/* theme                                                                      */
/* -------------------------------------------------------------------------- */

export const themeExportCssRequestSchema = z.object({
  css: z.string().min(1).max(THEME_CSS_MAX_LENGTH),
  defaultPath: nonBlankString.optional(),
  suggestedName: nonBlankString.optional(),
});
export type ThemeExportCssRequest = z.infer<typeof themeExportCssRequestSchema>;

export const themeExportCssResponseSchema = z.discriminatedUnion('canceled', [
  z.object({ canceled: z.literal(true) }),
  z.object({ canceled: z.literal(false), path: nonBlankString }),
]);
export type ThemeExportCssResponse = z.infer<typeof themeExportCssResponseSchema>;

export const themeListRequestSchema = emptyRequestSchema;
export type ThemeListRequest = z.infer<typeof themeListRequestSchema>;
export const themeListResponseSchema = z.array(ThemeDefinitionSchema);
export type ThemeListResponse = z.infer<typeof themeListResponseSchema>;

export const themeImportRequestSchema = emptyRequestSchema;
export type ThemeImportRequest = z.infer<typeof themeImportRequestSchema>;
export const themeImportResponseSchema = z.discriminatedUnion('canceled', [
  z.object({ canceled: z.literal(true) }),
  z.object({ canceled: z.literal(false), theme: ThemeDefinitionSchema }),
]);
export type ThemeImportResponse = z.infer<typeof themeImportResponseSchema>;

export const themeRemoveRequestSchema = z.object({
  id: z.string().regex(/^custom:[a-z0-9][a-z0-9-]*$/),
});
export type ThemeRemoveRequest = z.infer<typeof themeRemoveRequestSchema>;
export const themeRemoveResponseSchema = z.object({ removed: z.boolean() });
export type ThemeRemoveResponse = z.infer<typeof themeRemoveResponseSchema>;

export const pluginGetStateRequestSchema = emptyRequestSchema;
export type PluginGetStateRequest = z.infer<typeof pluginGetStateRequestSchema>;
export const pluginGetStateResponseSchema = PluginStateSchema;
export type PluginGetStateResponse = z.infer<typeof pluginGetStateResponseSchema>;

export const pluginSetBuiltinEnabledRequestSchema = z.object({
  id: BuiltinPluginIdSchema,
  enabled: z.boolean(),
});
export type PluginSetBuiltinEnabledRequest = z.infer<typeof pluginSetBuiltinEnabledRequestSchema>;
export const pluginSetBuiltinEnabledResponseSchema = PluginStateSchema;
export type PluginSetBuiltinEnabledResponse = z.infer<typeof pluginSetBuiltinEnabledResponseSchema>;

export const pluginSetInstalledEnabledRequestSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  enabled: z.boolean(),
});
export type PluginSetInstalledEnabledRequest = z.infer<
  typeof pluginSetInstalledEnabledRequestSchema
>;
export const pluginSetInstalledEnabledResponseSchema = PluginStateSchema;
export type PluginSetInstalledEnabledResponse = z.infer<
  typeof pluginSetInstalledEnabledResponseSchema
>;

export const pluginSetSourceRequestSchema = z.object({
  sourceId: PluginSourceIdSchema,
  remember: z.boolean().optional(),
});
export type PluginSetSourceRequest = z.infer<typeof pluginSetSourceRequestSchema>;
export const pluginSetSourceResponseSchema = z.object({ sourceId: PluginSourceIdSchema });
export type PluginSetSourceResponse = z.infer<typeof pluginSetSourceResponseSchema>;

export const pluginListCatalogRequestSchema = z.object({
  sourceId: PluginSourceIdSchema.optional(),
});
export type PluginListCatalogRequest = z.infer<typeof pluginListCatalogRequestSchema>;
export const pluginListCatalogResponseSchema = PluginCatalogSchema;
export type PluginListCatalogResponse = z.infer<typeof pluginListCatalogResponseSchema>;
export const pluginInstallRequestSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  version: z.string().optional(),
  sourceId: PluginSourceIdSchema,
});
export type PluginInstallRequest = z.infer<typeof pluginInstallRequestSchema>;
export const pluginInstallResponseSchema = PluginStateSchema;
export type PluginInstallResponse = z.infer<typeof pluginInstallResponseSchema>;
export const pluginUninstallRequestSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
});
export type PluginUninstallRequest = z.infer<typeof pluginUninstallRequestSchema>;
export const pluginUninstallResponseSchema = PluginStateSchema;
export type PluginUninstallResponse = z.infer<typeof pluginUninstallResponseSchema>;
export const pluginGetModulesRequestSchema = emptyRequestSchema;
export type PluginGetModulesRequest = z.infer<typeof pluginGetModulesRequestSchema>;
export const pluginModuleDescriptorSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  version: z.string().min(1),
  apiVersion: z.number().int().positive(),
  minAppVersion: z.string().min(1),
  entryUrl: z.string().min(1),
});
export const pluginGetModulesResponseSchema = z.array(pluginModuleDescriptorSchema);
export type PluginGetModulesResponse = z.infer<typeof pluginGetModulesResponseSchema>;

/* -------------------------------------------------------------------------- */
/* recovery                                                                   */
/* -------------------------------------------------------------------------- */

export const recoveryListRequestSchema = emptyRequestSchema;
export type RecoveryListRequest = z.infer<typeof recoveryListRequestSchema>;
export const recoveryListResponseSchema = z.array(RecoveryListItemSchema);
export type RecoveryListResponse = z.infer<typeof recoveryListResponseSchema>;

export const recoveryLoadRequestSchema = z.object({ id: nonBlankString });
export type RecoveryLoadRequest = z.infer<typeof recoveryLoadRequestSchema>;
export const recoveryLoadResponseSchema = z.object({
  draft: RecoveryDraftSchema,
  state: RecoveryStateSchema,
  currentVersion: nonBlankString.optional(),
});
export type RecoveryLoadResponse = z.infer<typeof recoveryLoadResponseSchema>;

export const recoveryDiscardRequestSchema = z.object({ id: nonBlankString });
export type RecoveryDiscardRequest = z.infer<typeof recoveryDiscardRequestSchema>;
export const recoveryDiscardResponseSchema = z.object({ discarded: z.boolean() });
export type RecoveryDiscardResponse = z.infer<typeof recoveryDiscardResponseSchema>;

export const recoveryWriteDraftRequestSchema = RecoveryDraftSchema;
export type RecoveryWriteDraftRequest = z.infer<typeof recoveryWriteDraftRequestSchema>;
export const recoveryWriteDraftResponseSchema = z.object({ written: z.boolean() });
export type RecoveryWriteDraftResponse = z.infer<typeof recoveryWriteDraftResponseSchema>;

export const recoveryClearDraftRequestSchema = z.object({ id: nonBlankString });
export type RecoveryClearDraftRequest = z.infer<typeof recoveryClearDraftRequestSchema>;
export const recoveryClearDraftResponseSchema = z.object({ cleared: z.boolean() });
export type RecoveryClearDraftResponse = z.infer<typeof recoveryClearDraftResponseSchema>;

/* -------------------------------------------------------------------------- */
/* log                                                                        */
/* -------------------------------------------------------------------------- */

export const logWriteRequestSchema = z.object({
  level: z.enum(['debug', 'info', 'warn', 'error']),
  message: nonBlankString,
  detail: z.string().optional(),
});
export type LogWriteRequest = z.infer<typeof logWriteRequestSchema>;
export const logWriteResponseSchema = z.object({ logged: z.boolean() });
export type LogWriteResponse = z.infer<typeof logWriteResponseSchema>;

/* -------------------------------------------------------------------------- */
/* Event payload schemas                                                      */
/* -------------------------------------------------------------------------- */

export const appOnOpenRequestEventSchema = z.object({
  target: OpenTargetSchema,
  mode: z.enum(['ask', 'direct']),
  restoreDraftId: nonBlankString.optional(),
});
export type AppOnOpenRequestEvent = z.infer<typeof appOnOpenRequestEventSchema>;

export const appOnNewUntitledEventSchema = z.object({});
export type AppOnNewUntitledEvent = z.infer<typeof appOnNewUntitledEventSchema>;

export const appOnMenuCommandEventSchema = z.object({ commandId: commandIdSchema });
export type AppOnMenuCommandEvent = z.infer<typeof appOnMenuCommandEventSchema>;

export const configOnChangedEventSchema = SettingsSchema;
export type ConfigOnChangedEvent = z.infer<typeof configOnChangedEventSchema>;

export const workspaceOnChangedEventSchema = z.object({
  projects: z.array(ProjectWithExistsSchema),
});
export type WorkspaceOnChangedEvent = z.infer<typeof workspaceOnChangedEventSchema>;

export const workspaceOnRemoveRequestEventSchema = z.object({
  projectId: nonBlankString,
  windowId: nonBlankString,
});
export type WorkspaceOnRemoveRequestEvent = z.infer<typeof workspaceOnRemoveRequestEventSchema>;

export const fileOnExternalChangeEventSchema = fileChangeEventPayloadSchema;
export type FileOnExternalChangeEvent = z.infer<typeof fileOnExternalChangeEventSchema>;

export const windowOnContextChangedEventSchema = WindowContextSchema;
export type WindowOnContextChangedEvent = z.infer<typeof windowOnContextChangedEventSchema>;

export const windowOnCloseRequestEventSchema = z.object({ windowId: nonBlankString });
export type WindowOnCloseRequestEvent = z.infer<typeof windowOnCloseRequestEventSchema>;

export const windowOnFocusFileEventSchema = z.object({ filePath: nonBlankString });
export type WindowOnFocusFileEvent = z.infer<typeof windowOnFocusFileEventSchema>;

export const windowOnRestoreDraftEventSchema = z.object({ draftId: RecoveryIdSchema });
export type WindowOnRestoreDraftEvent = z.infer<typeof windowOnRestoreDraftEventSchema>;

/* -------------------------------------------------------------------------- */
/* Registry maps                                                              */
/* -------------------------------------------------------------------------- */

export const IPC_SCHEMAS = {
  appGetInfo: { request: appGetInfoRequestSchema, response: appGetInfoResponseSchema },
  appOpenTarget: { request: appOpenTargetRequestSchema, response: appOpenTargetResponseSchema },
  appRestoreDraft: {
    request: appRestoreDraftRequestSchema,
    response: appRestoreDraftResponseSchema,
  },
  appNewWindow: { request: appNewWindowRequestSchema, response: appNewWindowResponseSchema },
  appConfirmCloseWindow: {
    request: appConfirmCloseWindowRequestSchema,
    response: appConfirmCloseWindowResponseSchema,
  },
  appConfirmRemoveProject: {
    request: appConfirmRemoveProjectRequestSchema,
    response: appConfirmRemoveProjectResponseSchema,
  },
  appOpenExternal: {
    request: appOpenExternalRequestSchema,
    response: appOpenExternalResponseSchema,
  },
  windowGetContext: {
    request: windowGetContextRequestSchema,
    response: windowGetContextResponseSchema,
  },
  windowSyncDocuments: {
    request: windowSyncDocumentsRequestSchema,
    response: windowSyncDocumentsResponseSchema,
  },
  windowClose: { request: windowCloseRequestSchema, response: windowCloseResponseSchema },
  windowMinimize: {
    request: windowMinimizeRequestSchema,
    response: windowMinimizeResponseSchema,
  },
  windowToggleMaximize: {
    request: windowToggleMaximizeRequestSchema,
    response: windowToggleMaximizeResponseSchema,
  },
  windowEditCommand: {
    request: windowEditCommandRequestSchema,
    response: windowEditCommandResponseSchema,
  },
  configGet: { request: configGetRequestSchema, response: configGetResponseSchema },
  configUpdate: { request: configUpdateRequestSchema, response: configUpdateResponseSchema },
  workspaceListProjects: {
    request: workspaceListProjectsRequestSchema,
    response: workspaceListProjectsResponseSchema,
  },
  workspaceAddProject: {
    request: workspaceAddProjectRequestSchema,
    response: workspaceAddProjectResponseSchema,
  },
  workspaceRemoveProject: {
    request: workspaceRemoveProjectRequestSchema,
    response: workspaceRemoveProjectResponseSchema,
  },
  workspaceSwitch: {
    request: workspaceSwitchRequestSchema,
    response: workspaceSwitchResponseSchema,
  },
  workspaceFindBinding: {
    request: workspaceFindBindingRequestSchema,
    response: workspaceFindBindingResponseSchema,
  },
  workspaceGetTree: {
    request: workspaceGetTreeRequestSchema,
    response: workspaceGetTreeResponseSchema,
  },
  workspaceSearch: {
    request: workspaceSearchRequestSchema,
    response: workspaceSearchResponseSchema,
  },
  exportSave: {
    request: exportSaveRequestSchema,
    response: exportSaveResponseSchema,
  },
  exportReadAsset: {
    request: exportReadAssetRequestSchema,
    response: exportReadAssetResponseSchema,
  },
  fileRead: { request: fileReadRequestSchema, response: fileReadResponseSchema },
  fileSave: { request: fileSaveRequestSchema, response: fileSaveResponseSchema },
  fileSaveAs: { request: fileSaveAsRequestSchema, response: fileSaveAsResponseSchema },
  fileCheckVersion: {
    request: fileCheckVersionRequestSchema,
    response: fileCheckVersionResponseSchema,
  },
  dialogOpenFolder: {
    request: dialogOpenFolderRequestSchema,
    response: dialogOpenFolderResponseSchema,
  },
  dialogOpenFile: {
    request: dialogOpenFileRequestSchema,
    response: dialogOpenFileResponseSchema,
  },
  dialogSaveFile: {
    request: dialogSaveFileRequestSchema,
    response: dialogSaveFileResponseSchema,
  },
  dialogMessage: {
    request: dialogMessageRequestSchema,
    response: dialogMessageResponseSchema,
  },
  themeExportCss: {
    request: themeExportCssRequestSchema,
    response: themeExportCssResponseSchema,
  },
  themeList: { request: themeListRequestSchema, response: themeListResponseSchema },
  themeImport: { request: themeImportRequestSchema, response: themeImportResponseSchema },
  themeRemove: { request: themeRemoveRequestSchema, response: themeRemoveResponseSchema },
  pluginGetState: { request: pluginGetStateRequestSchema, response: pluginGetStateResponseSchema },
  pluginSetBuiltinEnabled: {
    request: pluginSetBuiltinEnabledRequestSchema,
    response: pluginSetBuiltinEnabledResponseSchema,
  },
  pluginSetInstalledEnabled: {
    request: pluginSetInstalledEnabledRequestSchema,
    response: pluginSetInstalledEnabledResponseSchema,
  },
  pluginSetSource: {
    request: pluginSetSourceRequestSchema,
    response: pluginSetSourceResponseSchema,
  },
  pluginListCatalog: {
    request: pluginListCatalogRequestSchema,
    response: pluginListCatalogResponseSchema,
  },
  pluginInstall: {
    request: pluginInstallRequestSchema,
    response: pluginInstallResponseSchema,
  },
  pluginUninstall: {
    request: pluginUninstallRequestSchema,
    response: pluginUninstallResponseSchema,
  },
  pluginGetModules: {
    request: pluginGetModulesRequestSchema,
    response: pluginGetModulesResponseSchema,
  },
  recoveryList: { request: recoveryListRequestSchema, response: recoveryListResponseSchema },
  recoveryLoad: { request: recoveryLoadRequestSchema, response: recoveryLoadResponseSchema },
  recoveryDiscard: {
    request: recoveryDiscardRequestSchema,
    response: recoveryDiscardResponseSchema,
  },
  recoveryWriteDraft: {
    request: recoveryWriteDraftRequestSchema,
    response: recoveryWriteDraftResponseSchema,
  },
  recoveryClearDraft: {
    request: recoveryClearDraftRequestSchema,
    response: recoveryClearDraftResponseSchema,
  },
  logWrite: { request: logWriteRequestSchema, response: logWriteResponseSchema },
} as const;

export const IPC_EVENT_SCHEMAS = {
  appOnOpenRequest: appOnOpenRequestEventSchema,
  appOnNewUntitled: appOnNewUntitledEventSchema,
  appOnMenuCommand: appOnMenuCommandEventSchema,
  configOnChanged: configOnChangedEventSchema,
  workspaceOnChanged: workspaceOnChangedEventSchema,
  workspaceOnRemoveRequest: workspaceOnRemoveRequestEventSchema,
  fileOnExternalChange: fileOnExternalChangeEventSchema,
  windowOnContextChanged: windowOnContextChangedEventSchema,
  windowOnCloseRequest: windowOnCloseRequestEventSchema,
  windowOnFocusFile: windowOnFocusFileEventSchema,
  windowOnRestoreDraft: windowOnRestoreDraftEventSchema,
} as const;
