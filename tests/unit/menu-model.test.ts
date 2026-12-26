import { describe, expect, it } from 'vitest';
import { buildAppMenuModel } from '../../src/renderer/features/menu/menuModel';
import { COMMANDS } from '../../src/shared/constants/commands';

const base = {
  settings: { theme: 'light', language: 'zh-CN', pageMode: 'multi-tab' },
  customThemes: [],
};

describe('buildAppMenuModel', () => {
  it('builds top-level menus in approved order with settings at the bottom of file menu', () => {
    const model = buildAppMenuModel(base as never);
    expect(model.map((group) => group.labelKey)).toEqual([
      'menu.file',
      'menu.edit',
      'menu.view',
      'menu.theme',
      'menu.language',
      'menu.help',
    ]);
    const file = model[0]!;
    const lastVisible = [...file.items].reverse().find((item) => item.kind !== 'separator');
    expect(lastVisible?.labelKey).toBe('menu.appSettings');
    expect(lastVisible?.command).toBe(COMMANDS.appSettings);
    expect(file.items.some((item) => item.command === COMMANDS.fileExportHtml)).toBe(true);
    expect(file.items.some((item) => item.command === COMMANDS.fileExportPdf)).toBe(true);
  });

  it('marks current theme/language as checked and includes custom themes', () => {
    const model = buildAppMenuModel({
      settings: { theme: 'custom:forest', language: 'en-US', pageMode: 'multi-tab' },
      customThemes: [
        {
          id: 'custom:forest',
          name: '森绿手记.css',
          kind: 'custom',
          appearance: 'light',
          tokens: {},
        },
      ],
    });
    const theme = model.find((group) => group.id === 'theme')!;
    expect(theme.items.filter((item) => item.kind === 'radio').map((item) => item.checked)).toEqual(
      [false, false, false, true],
    );
    expect(theme.items.at(-1)?.label).toBe('森绿手记.css');
    const language = model.find((group) => group.id === 'language')!;
    expect(language.items.find((item) => item.value === 'en-US')?.checked).toBe(true);
  });

  it('disables open folder in single-page mode', () => {
    const model = buildAppMenuModel({
      settings: { theme: 'system', language: 'system', pageMode: 'single-page' },
      customThemes: [],
    });
    const openFolder = model[0]!.items.find((item) => item.command === COMMANDS.fileOpenFolder);
    expect(openFolder?.disabled).toBe(true);
  });
});
