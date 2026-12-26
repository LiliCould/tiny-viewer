import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { COMMANDS } from '../../src/shared/constants/commands';
import { PROJECT_URLS } from '../../src/shared/constants/app';
import { IPC, IPC_EVENTS } from '../../src/shared/constants/ipc';
import { RECOVERY_DEBOUNCE_MS, WATCH_DEBOUNCE_MS } from '../../src/shared/constants/limits';
import { RECOVERY_SCHEMA_VERSION, STORAGE_KEYS } from '../../src/shared/constants/storage';
import {
  AppError,
  ERROR_CODES,
  ERROR_MESSAGE_KEYS,
  ErrorPayloadSchema,
  decodeTinyViewerError,
} from '../../src/shared/errors';
import { encodeErrorPayload } from '../../src/shared/ipc-error';
import {
  IPC_EVENT_SCHEMAS,
  IPC_SCHEMAS,
  errorPayloadSchema,
  fileSaveRequestSchema,
  fileSaveResponseSchema,
  ipcResultSchema,
  appRestoreDraftRequestSchema,
  appRestoreDraftResponseSchema,
  appOpenExternalRequestSchema,
  appOpenExternalResponseSchema,
  recoveryWriteDraftRequestSchema,
  windowGetContextResponseSchema,
  windowOnContextChangedEventSchema,
  windowOnRestoreDraftEventSchema,
  themeExportCssRequestSchema,
  themeExportCssResponseSchema,
} from '../../src/shared/schemas/ipc';
import { ProjectSchema, WindowContextSchema } from '../../src/shared/schemas/documents';
import { SettingsPatchSchema, SettingsSchema } from '../../src/shared/schemas/config';
import zhCnErrors from '../../src/locales/zh-CN/errors.json';
import enUsErrors from '../../src/locales/en-US/errors.json';

const CHANNEL_PATTERN = /^[a-z][a-z0-9-]*:[a-z][a-z0-9-]*$/;

function duplicates(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      repeated.add(value);
    }
    seen.add(value);
  }
  return [...repeated];
}

describe('shared constants', () => {
  it('defines all required invoke channels with unique domain.action names', () => {
    expect(Object.keys(IPC).sort()).toEqual(
      [
        'appGetInfo',
        'appOpenTarget',
        'appRestoreDraft',
        'appNewWindow',
        'appConfirmCloseWindow',
        'appConfirmRemoveProject',
        'appOpenExternal',
        'windowGetContext',
        'windowSyncDocuments',
        'windowClose',
        'windowMinimize',
        'windowToggleMaximize',
        'windowEditCommand',
        'configGet',
        'configUpdate',
        'workspaceListProjects',
        'workspaceAddProject',
        'workspaceRemoveProject',
        'workspaceSwitch',
        'workspaceFindBinding',
        'workspaceGetTree',
        'workspaceSearch',
        'exportReadAsset',
        'exportSave',
        'fileRead',
        'fileSave',
        'fileSaveAs',
        'fileCheckVersion',
        'dialogOpenFolder',
        'dialogOpenFile',
        'dialogSaveFile',
        'dialogMessage',
        'themeExportCss',
        'themeList',
        'themeImport',
        'themeRemove',
        'pluginGetState',
        'pluginSetBuiltinEnabled',
        'pluginSetInstalledEnabled',
        'pluginSetSource',
        'pluginListCatalog',
        'pluginInstall',
        'pluginUninstall',
        'pluginGetModules',
        'recoveryList',
        'recoveryLoad',
        'recoveryDiscard',
        'recoveryWriteDraft',
        'recoveryClearDraft',
        'logWrite',
      ].sort(),
    );

    const values = Object.values(IPC);
    expect(duplicates(values)).toEqual([]);
    for (const value of values) {
      expect(value).toMatch(CHANNEL_PATTERN);
    }
  });

  it('defines all required events with unique domain.action names', () => {
    expect(Object.keys(IPC_EVENTS).sort()).toEqual(
      [
        'appOnOpenRequest',
        'appOnNewUntitled',
        'appOnMenuCommand',
        'configOnChanged',
        'workspaceOnChanged',
        'workspaceOnRemoveRequest',
        'fileOnExternalChange',
        'windowOnContextChanged',
        'windowOnCloseRequest',
        'windowOnFocusFile',
        'windowOnRestoreDraft',
      ].sort(),
    );

    const values = Object.values(IPC_EVENTS);
    expect(duplicates(values)).toEqual([]);
    for (const value of values) {
      expect(value).toMatch(CHANNEL_PATTERN);
    }

    const combined = [...Object.values(IPC), ...values];
    expect(duplicates(combined)).toEqual([]);
  });

  it('keeps command ids unique and in domain.action format', () => {
    const values = Object.values(COMMANDS);
    expect(values.length).toBeGreaterThan(0);
    expect(duplicates(values)).toEqual([]);
    for (const value of values) {
      expect(value).toMatch(CHANNEL_PATTERN);
    }
  });

  it('centralizes storage keys, recovery schema version and timing limits', () => {
    expect(STORAGE_KEYS).toEqual({
      settings: 'settings',
      projects: 'projects',
      windowState: 'windowState',
    });
    expect(RECOVERY_SCHEMA_VERSION).toBe(1);
    expect(RECOVERY_DEBOUNCE_MS).toBe(1500);
    expect(WATCH_DEBOUNCE_MS).toBe(150);
  });
});

describe('error contracts', () => {
  it('matches every ErrorCode with a static locale key present in both locales', () => {
    expect(Object.keys(ERROR_MESSAGE_KEYS).sort()).toEqual([...ERROR_CODES].sort());

    const zhErrors = zhCnErrors as Record<string, unknown>;
    const enErrors = enUsErrors as Record<string, unknown>;

    for (const code of ERROR_CODES) {
      const messageKey = ERROR_MESSAGE_KEYS[code];
      expect(messageKey).toBe(`errors:${code}`);
      const localeKey = messageKey.slice('errors:'.length);
      expect(typeof zhErrors[localeKey]).toBe('string');
      expect(typeof enErrors[localeKey]).toBe('string');
    }
  });

  it('accepts valid error payloads and rejects unknown codes or invalid params', () => {
    expect(ErrorPayloadSchema.safeParse({ code: 'FILE_NOT_FOUND' }).success).toBe(true);
    expect(
      ErrorPayloadSchema.safeParse({
        code: 'FILE_NOT_FOUND',
        params: { path: 'C:\\docs\\a.md', line: 3 },
      }).success,
    ).toBe(true);

    expect(ErrorPayloadSchema.safeParse({ code: 'NOT_A_REAL_CODE' }).success).toBe(false);
    expect(
      ErrorPayloadSchema.safeParse({ code: 'FILE_NOT_FOUND', params: { flag: true } }).success,
    ).toBe(false);
    expect(
      ErrorPayloadSchema.safeParse({ code: 'FILE_NOT_FOUND', params: { nested: {} } }).success,
    ).toBe(false);
  });

  it('constructs AppError with code, params and cause', () => {
    const cause = new Error('disk failure');
    const error = new AppError('SAVE_FAILED', { path: 'C:\\docs\\a.md' }, cause);

    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(AppError);
    expect(error.name).toBe('AppError');
    expect(error.code).toBe('SAVE_FAILED');
    expect(error.params).toEqual({ path: 'C:\\docs\\a.md' });
    expect(error.cause).toBe(cause);
    expect(error.toPayload()).toEqual({
      code: 'SAVE_FAILED',
      params: { path: 'C:\\docs\\a.md' },
    });
  });

  it('restores structured errors from bridge-safe plain Error copies', () => {
    const encoded = encodeErrorPayload({
      code: 'FILE_NOT_FOUND',
      params: { path: 'C:\\docs\\a.md' },
    });
    // contextBridge copies Error values with message/stack only; simulate both
    // a bare copy and Electron wrapping the message with a remote-method prefix.
    const bareCopy = new Error(encoded);
    const prefixedCopy = new Error(`Error invoking remote method: ${encoded}`);

    for (const copy of [bareCopy, prefixedCopy]) {
      const restored = decodeTinyViewerError(copy);
      expect(restored).toBeInstanceOf(AppError);
      expect(restored).toMatchObject({
        code: 'FILE_NOT_FOUND',
        params: { path: 'C:\\docs\\a.md' },
      });
    }

    expect(decodeTinyViewerError(new Error('plain transport failure'))).toMatchObject({
      code: 'UNKNOWN_ERROR',
    });
  });
});

describe('window context and domain schemas', () => {
  it('accepts workspace and single-file window contexts', () => {
    expect(
      WindowContextSchema.safeParse({
        windowId: 'window-1',
        kind: 'workspace',
        workspacePath: 'C:\\notes',
        filePath: null,
        allowedRoots: ['C:\\notes'],
      }).success,
    ).toBe(true);

    expect(
      WindowContextSchema.safeParse({
        windowId: 'window-2',
        kind: 'single-file',
        workspacePath: null,
        filePath: 'C:\\notes\\a.md',
        allowedRoots: ['C:\\notes'],
      }).success,
    ).toBe(true);
  });

  it('accepts welcome workspace windows while still rejecting malformed bindings', () => {
    const welcome = {
      windowId: 'window-1',
      kind: 'workspace',
      workspacePath: null,
      filePath: null,
      allowedRoots: [],
    };
    expect(WindowContextSchema.safeParse(welcome).success).toBe(true);
    expect(windowGetContextResponseSchema.safeParse(welcome).success).toBe(true);
    expect(windowOnContextChangedEventSchema.safeParse(welcome).success).toBe(true);
    expect(
      WindowContextSchema.safeParse({
        windowId: 'window-3',
        kind: 'workspace',
        workspacePath: null,
        filePath: 'C:\\notes\\a.md',
        allowedRoots: ['C:\\notes'],
      }).success,
    ).toBe(true);

    expect(
      WindowContextSchema.safeParse({
        windowId: 'window-1',
        kind: 'workspace',
        filePath: null,
        allowedRoots: [],
      }).success,
    ).toBe(false);
  });

  it('rejects a single-file window bound to a workspace', () => {
    expect(
      WindowContextSchema.safeParse({
        windowId: 'window-2',
        kind: 'single-file',
        workspacePath: 'C:\\notes',
        filePath: 'C:\\notes\\a.md',
        allowedRoots: ['C:\\notes'],
      }).success,
    ).toBe(false);
  });

  it('validates theme export payloads and responses', () => {
    expect(themeExportCssRequestSchema.safeParse({ css: ':root {}' }).success).toBe(true);
    expect(
      themeExportCssRequestSchema.safeParse({
        css: ':root {}',
        suggestedName: 'tiny-viewer-theme.css',
      }).success,
    ).toBe(true);
    expect(themeExportCssRequestSchema.safeParse({ css: '' }).success).toBe(false);
    expect(themeExportCssRequestSchema.safeParse({ css: 'x'.repeat(70_000) }).success).toBe(false);
    expect(themeExportCssResponseSchema.safeParse({ canceled: true }).success).toBe(true);
    expect(
      themeExportCssResponseSchema.safeParse({ canceled: false, path: 'C:\\theme.css' }).success,
    ).toBe(true);
    expect(themeExportCssResponseSchema.safeParse({ canceled: false }).success).toBe(false);
  });

  it('validates external URL payload shape before protocol checks', () => {
    expect(appOpenExternalRequestSchema.safeParse({ url: PROJECT_URLS.readme }).success).toBe(true);
    expect(appOpenExternalRequestSchema.safeParse({ url: PROJECT_URLS.repository }).success).toBe(
      true,
    );
    expect(appOpenExternalRequestSchema.safeParse({ url: 'https://example.com' }).success).toBe(
      true,
    );
    expect(appOpenExternalRequestSchema.safeParse({ url: '   ' }).success).toBe(false);
    expect(
      appOpenExternalRequestSchema.safeParse({ url: `https://example.com/${'a'.repeat(3000)}` })
        .success,
    ).toBe(false);
    expect(appOpenExternalResponseSchema.safeParse({ opened: true }).success).toBe(true);
    expect(appOpenExternalResponseSchema.safeParse({ opened: false }).success).toBe(false);
  });

  it('applies SettingsSchema defaults', () => {
    expect(SettingsSchema.parse({})).toEqual({
      language: 'system',
      pageMode: 'multi-tab',
      theme: 'system',
    });
    expect(
      SettingsSchema.parse({ language: 'en-US', pageMode: 'single-page', theme: 'dark' }),
    ).toEqual({
      language: 'en-US',
      pageMode: 'single-page',
      theme: 'dark',
    });
    expect(SettingsSchema.parse({ docWidth: 'full' }).docWidth).toBe('full');
    expect(SettingsSchema.safeParse({ language: 'fr-FR', pageMode: 'multi-tab' }).success).toBe(
      false,
    );
    expect(SettingsSchema.safeParse({ language: 'system', pageMode: 'columns' }).success).toBe(
      false,
    );
    expect(SettingsSchema.safeParse({ language: 'system', theme: 'blue' }).success).toBe(false);
    expect(SettingsSchema.safeParse({ docWidth: 'narrow' }).success).toBe(false);
    expect(SettingsPatchSchema.safeParse({ theme: 'light' }).success).toBe(true);
    expect(SettingsPatchSchema.safeParse({ theme: 'auto' }).success).toBe(false);
    expect(SettingsPatchSchema.safeParse({ docWidth: 'wide' }).success).toBe(true);
    expect(SettingsPatchSchema.safeParse({ docWidth: 'huge' }).success).toBe(false);
  });

  it('rejects projects with an empty path and accepts a valid project', () => {
    const project = {
      id: 'project-1',
      path: 'C:\\notes',
      name: 'notes',
      addedAt: 1_700_000_000_000,
    };
    expect(ProjectSchema.safeParse(project).success).toBe(true);
    expect(ProjectSchema.safeParse({ ...project, path: '' }).success).toBe(false);
    expect(ProjectSchema.safeParse({ ...project, path: '   ' }).success).toBe(false);
  });
});

describe('IPC schemas', () => {
  it('defines request and response schemas for every invoke channel and event', () => {
    expect(Object.keys(IPC_SCHEMAS).sort()).toEqual(Object.keys(IPC).sort());
    for (const entry of Object.values(IPC_SCHEMAS)) {
      expect(typeof entry.request.safeParse).toBe('function');
      expect(typeof entry.response.safeParse).toBe('function');
    }

    expect(Object.keys(IPC_EVENT_SCHEMAS).sort()).toEqual(Object.keys(IPC_EVENTS).sort());
    for (const schema of Object.values(IPC_EVENT_SCHEMAS)) {
      expect(typeof schema.safeParse).toBe('function');
    }
  });

  it('wraps success and error responses in a discriminated union', () => {
    const resultSchema = ipcResultSchema(z.object({ value: z.string() }));

    expect(resultSchema.safeParse({ ok: true, data: { value: 'x' } }).success).toBe(true);
    expect(resultSchema.safeParse({ ok: false, error: { code: 'UNKNOWN_ERROR' } }).success).toBe(
      true,
    );
    expect(resultSchema.safeParse({ ok: true, data: { value: 1 } }).success).toBe(false);

    expect(
      errorPayloadSchema.safeParse({ ok: false, error: { code: 'INVALID_PAYLOAD' } }).success,
    ).toBe(true);
    expect(errorPayloadSchema.safeParse({ ok: true, data: null }).success).toBe(false);
  });

  it('validates file save requests and outcomes', () => {
    const saveRequest = {
      filePath: 'C:\\notes\\a.md',
      text: '# Title',
      encoding: 'utf8',
      eol: 'lf',
      baseline: { exists: true, version: 'hash-1' },
    };

    expect(fileSaveRequestSchema.safeParse(saveRequest).success).toBe(true);
    expect(
      fileSaveRequestSchema.safeParse({ ...saveRequest, baseline: { exists: false } }).success,
    ).toBe(true);
    expect(fileSaveRequestSchema.safeParse({ ...saveRequest, encoding: 'latin1' }).success).toBe(
      false,
    );
    expect(
      fileSaveRequestSchema.safeParse({ ...saveRequest, baseline: { exists: true } }).success,
    ).toBe(false);

    expect(
      fileSaveResponseSchema.safeParse({ status: 'saved', version: 'hash-2', mtimeMs: 10 }).success,
    ).toBe(true);
    expect(
      fileSaveResponseSchema.safeParse({
        status: 'conflict',
        currentVersion: 'hash-3',
        currentMtimeMs: 11,
      }).success,
    ).toBe(true);
    expect(fileSaveResponseSchema.safeParse({ status: 'missing' }).success).toBe(true);
    expect(fileSaveResponseSchema.safeParse({ status: 'overwritten' }).success).toBe(false);
  });

  it('validates restore-draft IPC requests, responses and window events', () => {
    expect(appRestoreDraftRequestSchema.safeParse({ draftId: 'draft-1' }).success).toBe(true);
    expect(
      appRestoreDraftRequestSchema.safeParse({ draftId: 'draft-1', choice: 'current-window' })
        .success,
    ).toBe(true);
    expect(appRestoreDraftRequestSchema.safeParse({ draftId: '../x' }).success).toBe(false);
    expect(
      appRestoreDraftRequestSchema.safeParse({ draftId: 'draft-1', choice: 'bogus' }).success,
    ).toBe(false);

    for (const status of ['restored', 'focused-existing', 'prompted', 'cancelled']) {
      expect(appRestoreDraftResponseSchema.safeParse({ status }).success).toBe(true);
    }
    expect(appRestoreDraftResponseSchema.safeParse({ status: 'opened' }).success).toBe(false);

    expect(windowOnRestoreDraftEventSchema.safeParse({ draftId: 'draft-1' }).success).toBe(true);
    expect(windowOnRestoreDraftEventSchema.safeParse({ draftId: '' }).success).toBe(false);
  });

  it('validates recovery draft payloads', () => {
    const draft = {
      schemaVersion: RECOVERY_SCHEMA_VERSION,
      id: 'draft-1',
      filePath: null,
      title: 'Untitled',
      text: 'draft body',
      encoding: 'utf8',
      eol: 'lf',
      baselineVersion: null,
      updatedAt: 1_700_000_000_000,
    };

    expect(recoveryWriteDraftRequestSchema.safeParse(draft).success).toBe(true);
    expect(recoveryWriteDraftRequestSchema.safeParse({ ...draft, encoding: 'ascii' }).success).toBe(
      false,
    );
    expect(recoveryWriteDraftRequestSchema.safeParse({ ...draft, text: 42 }).success).toBe(false);
  });
});
