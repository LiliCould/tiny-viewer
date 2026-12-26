import { describe, expect, it, vi } from 'vitest';
import { getMainT, setMainLanguage } from '../../src/main/i18n/instance';
import { buildMenuTemplate, type MenuItemTemplate } from '../../src/main/menu/template';
import { COMMANDS, COMMAND_IDS } from '../../src/shared/constants/commands';
import enUsCommon from '../../src/locales/en-US/common.json';
import zhCnCommon from '../../src/locales/zh-CN/common.json';

function collectItems(items: MenuItemTemplate[]): MenuItemTemplate[] {
  const result: MenuItemTemplate[] = [];
  for (const item of items) {
    result.push(item);
    if (item.submenu) {
      result.push(...collectItems(item.submenu));
    }
  }
  return result;
}

function lookupKey(resource: Record<string, unknown>, key: string): unknown {
  let current: unknown = resource;
  for (const segment of key.split('.')) {
    if (typeof current !== 'object' || current === null || Array.isArray(current)) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function build(overrides: Partial<Parameters<typeof buildMenuTemplate>[0]> = {}) {
  const t = vi.fn((key: string) => `T[${key}]`);
  const onCommand = vi.fn();
  const onThemeChange = vi.fn();
  const template = buildMenuTemplate({
    t,
    pageMode: 'multi-tab',
    theme: 'system',
    onCommand,
    onThemeChange,
    ...overrides,
  });
  return { template, t, onCommand, onThemeChange };
}

describe('buildMenuTemplate', () => {
  it('builds File/View/Theme/Help menus where every label comes from menu i18n keys', () => {
    const { template, t } = build();

    expect(template.map((item) => item.label)).toEqual([
      'T[menu.file]',
      'T[menu.view]',
      'T[menu.theme]',
      'T[menu.help]',
    ]);

    const items = collectItems(template);
    const labelled = items.filter((item) => item.label !== undefined);
    expect(labelled.length).toBeGreaterThan(3);

    for (const item of labelled) {
      expect(typeof item.label).toBe('string');
      expect(item.label?.trim().length).toBeGreaterThan(0);
      const key = item.label?.slice(2, -1) ?? '';
      expect(key).toMatch(/^menu\.[A-Za-z0-9.]+$/);
    }

    const requestedKeys = t.mock.calls.map(([key]) => key);
    expect(requestedKeys.length).toBeGreaterThan(0);
    for (const key of requestedKeys) {
      expect(key).toMatch(/^menu\./);
    }

    for (const key of new Set(requestedKeys)) {
      const zh = lookupKey(zhCnCommon as Record<string, unknown>, key);
      const en = lookupKey(enUsCommon as Record<string, unknown>, key);
      expect(typeof zh, `zh-CN missing ${key}`).toBe('string');
      expect(typeof en, `en-US missing ${key}`).toBe('string');
      expect((zh as string).trim().length).toBeGreaterThan(0);
      expect((en as string).trim().length).toBeGreaterThan(0);
    }
  });

  it('adds three-state mode commands with Ctrl+1/2/3 accelerators in the View menu', () => {
    const { template, onCommand } = build();
    const viewMenu = template.find((item) => item.label === 'T[menu.view]');
    const modeItems = (viewMenu?.submenu ?? []).filter((item) =>
      item.label?.startsWith('T[menu.viewMode'),
    );
    expect(modeItems.map((item) => [item.label, item.accelerator])).toEqual([
      ['T[menu.viewModeRead]', 'CmdOrCtrl+1'],
      ['T[menu.viewModeEdit]', 'CmdOrCtrl+2'],
      ['T[menu.viewModeSource]', 'CmdOrCtrl+3'],
    ]);
    for (const item of modeItems) {
      item.click?.();
    }
    expect(onCommand.mock.calls.map(([commandId]) => commandId)).toEqual([
      COMMANDS.viewModeRead,
      COMMANDS.viewModeEdit,
      COMMANDS.viewModeSource,
    ]);
  });

  it('wires theme radio items to the theme callback and reflects the active theme', () => {
    const { template, onThemeChange } = build({ theme: 'light' });
    const themeMenu = template.find((item) => item.label === 'T[menu.theme]');
    expect(themeMenu?.submenu?.map((item) => [item.label, item.type, item.checked])).toEqual([
      ['T[menu.themeSystem]', 'radio', false],
      ['T[menu.themeLight]', 'radio', true],
      ['T[menu.themeDark]', 'radio', false],
    ]);
    for (const item of themeMenu?.submenu ?? []) {
      item.click?.();
    }
    expect(onThemeChange.mock.calls.map(([theme]) => theme)).toEqual(['system', 'light', 'dark']);
  });

  it('wires every clickable command item to a centralized command ID', () => {
    const { template, onCommand } = build();
    const clickable = collectItems(template).filter(
      (item) => typeof item.click === 'function' && item.type !== 'radio',
    );

    expect(clickable.length).toBeGreaterThan(0);
    for (const item of clickable) {
      item.click?.();
    }

    const legacyTemplateCommands = COMMAND_IDS.filter(
      (id) =>
        !id.startsWith('edit:') && !id.startsWith('file:export-') && id !== 'workspace:search',
    );
    const invoked = onCommand.mock.calls.map(([commandId]) => commandId as string);
    expect(new Set(invoked)).toEqual(new Set(legacyTemplateCommands));
    expect(invoked).toHaveLength(legacyTemplateCommands.length);
    for (const commandId of invoked) {
      expect((COMMAND_IDS as readonly string[]).includes(commandId)).toBe(true);
    }

    expect(invoked).toEqual(
      expect.arrayContaining([
        COMMANDS.fileNew,
        COMMANDS.fileOpen,
        COMMANDS.fileOpenFolder,
        COMMANDS.windowNew,
        COMMANDS.fileSave,
        COMMANDS.fileSaveAs,
        COMMANDS.fileClose,
        COMMANDS.windowClose,
        COMMANDS.appRecovery,
        COMMANDS.appSettings,
        COMMANDS.appAbout,
        COMMANDS.appOpenRepository,
      ]),
    );
  });

  it('disables the open-folder item in single-page mode and reflects pageMode changes', () => {
    const multi = build({ pageMode: 'multi-tab' });
    const multiOpenFolder = collectItems(multi.template).find(
      (item) => item.label === 'T[menu.fileOpenFolder]',
    );
    expect(multiOpenFolder).toBeDefined();
    expect(multiOpenFolder?.enabled).not.toBe(false);

    const single = build({ pageMode: 'single-page' });
    const singleOpenFolder = collectItems(single.template).find(
      (item) => item.label === 'T[menu.fileOpenFolder]',
    );
    expect(singleOpenFolder).toBeDefined();
    expect(singleOpenFolder?.enabled).toBe(false);

    const switchedBack = build({ pageMode: 'multi-tab' });
    const switchedOpenFolder = collectItems(switchedBack.template).find(
      (item) => item.label === 'T[menu.fileOpenFolder]',
    );
    expect(switchedOpenFolder?.enabled).not.toBe(false);
  });

  it('resolves real menu labels through the main translator for both locales', () => {
    try {
      setMainLanguage('zh-CN', '');
      const zh = buildMenuTemplate({
        t: (key) => getMainT(key),
        pageMode: 'multi-tab',
        theme: 'system',
        onCommand: () => {},
        onThemeChange: () => {},
      });
      expect(zh.map((item) => item.label)).toEqual(['文件', '视图', '主题', '帮助']);

      setMainLanguage('en-US', '');
      const en = buildMenuTemplate({
        t: (key) => getMainT(key),
        pageMode: 'multi-tab',
        theme: 'system',
        onCommand: () => {},
        onThemeChange: () => {},
      });
      expect(en.map((item) => item.label)).toEqual(['File', 'View', 'Theme', 'Help']);
    } finally {
      setMainLanguage('zh-CN', '');
    }
  });
});
