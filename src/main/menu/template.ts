import type { CommandId } from '../../shared/constants/commands';
import { COMMANDS } from '../../shared/constants/commands';
import type { PageMode, ThemeSetting } from '../../shared/types';

/** 与 Electron MenuItemConstructorOptions 结构兼容的菜单模板节点。 */
export interface MenuItemTemplate {
  label?: string;
  type?: 'normal' | 'separator' | 'submenu' | 'radio';
  checked?: boolean;
  enabled?: boolean;
  accelerator?: string;
  submenu?: MenuItemTemplate[];
  click?: () => void;
}

export interface BuildMenuTemplateArgs {
  t(key: string): string;
  pageMode: PageMode;
  theme: ThemeSetting;
  onCommand(commandId: CommandId): void;
  onThemeChange(theme: ThemeSetting): void;
}

const ACCELERATORS = {
  fileNew: 'CmdOrCtrl+N',
  fileOpen: 'CmdOrCtrl+O',
  fileOpenFolder: 'CmdOrCtrl+Shift+O',
  windowNew: 'CmdOrCtrl+Shift+N',
  fileSave: 'CmdOrCtrl+S',
  fileSaveAs: 'CmdOrCtrl+Shift+S',
  fileClose: 'CmdOrCtrl+W',
  windowClose: 'CmdOrCtrl+Shift+W',
  viewModeRead: 'CmdOrCtrl+1',
  viewModeEdit: 'CmdOrCtrl+2',
  viewModeSource: 'CmdOrCtrl+3',
  appSettings: 'CmdOrCtrl+,',
} as const;

/**
 * 构建主进程原生菜单模板。
 * 所有标签来自 `t('menu.<id>')`，命令 ID 来自 COMMANDS 常量；
 * 打开文件夹在单页模式下禁用。
 */
export function buildMenuTemplate({
  t,
  pageMode,
  theme,
  onCommand,
  onThemeChange,
}: BuildMenuTemplateArgs): MenuItemTemplate[] {
  const item = (
    labelKey: string,
    commandId: CommandId,
    extra: Partial<MenuItemTemplate> = {},
  ): MenuItemTemplate => ({
    label: t(labelKey),
    click: () => onCommand(commandId),
    ...extra,
  });
  const themeItem = (labelKey: string, value: ThemeSetting): MenuItemTemplate => ({
    label: t(labelKey),
    type: 'radio',
    checked: theme === value,
    click: () => onThemeChange(value),
  });

  return [
    {
      label: t('menu.file'),
      submenu: [
        item('menu.fileNew', COMMANDS.fileNew, { accelerator: ACCELERATORS.fileNew }),
        item('menu.fileOpen', COMMANDS.fileOpen, { accelerator: ACCELERATORS.fileOpen }),
        item('menu.fileOpenFolder', COMMANDS.fileOpenFolder, {
          accelerator: ACCELERATORS.fileOpenFolder,
          enabled: pageMode === 'multi-tab',
        }),
        { type: 'separator' },
        item('menu.windowNew', COMMANDS.windowNew, { accelerator: ACCELERATORS.windowNew }),
        { type: 'separator' },
        item('menu.fileSave', COMMANDS.fileSave, { accelerator: ACCELERATORS.fileSave }),
        item('menu.fileSaveAs', COMMANDS.fileSaveAs, { accelerator: ACCELERATORS.fileSaveAs }),
        { type: 'separator' },
        item('menu.fileClose', COMMANDS.fileClose, { accelerator: ACCELERATORS.fileClose }),
        item('menu.windowClose', COMMANDS.windowClose, { accelerator: ACCELERATORS.windowClose }),
      ],
    },
    {
      label: t('menu.view'),
      submenu: [
        item('menu.viewModeRead', COMMANDS.viewModeRead, {
          accelerator: ACCELERATORS.viewModeRead,
        }),
        item('menu.viewModeEdit', COMMANDS.viewModeEdit, {
          accelerator: ACCELERATORS.viewModeEdit,
        }),
        item('menu.viewModeSource', COMMANDS.viewModeSource, {
          accelerator: ACCELERATORS.viewModeSource,
        }),
        { type: 'separator' },
        item('menu.appRecovery', COMMANDS.appRecovery),
        item('menu.appSettings', COMMANDS.appSettings, { accelerator: ACCELERATORS.appSettings }),
      ],
    },
    {
      label: t('menu.theme'),
      submenu: [
        themeItem('menu.themeSystem', 'system'),
        themeItem('menu.themeLight', 'light'),
        themeItem('menu.themeDark', 'dark'),
      ],
    },
    {
      label: t('menu.help'),
      submenu: [
        item('menu.appAbout', COMMANDS.appAbout),
        item('menu.appOpenRepository', COMMANDS.appOpenRepository),
      ],
    },
  ];
}
