import { COMMANDS, type CommandId } from '../../../shared/constants/commands';
import type { LanguageSetting, PageMode, ThemeSetting } from '../../../shared/schemas/config';
import type { ThemeDefinition } from '../../../shared/schemas/theme';

export interface MenuAction {
  kind: 'item' | 'radio' | 'separator';
  id: string;
  labelKey?: string;
  label?: string;
  shortcut?: string;
  command?: CommandId;
  action?: 'set-theme' | 'set-language';
  value?: string;
  checked?: boolean;
  disabled?: boolean;
}

export interface MenuGroup {
  id: string;
  labelKey: string;
  items: MenuAction[];
}

export interface BuildAppMenuArgs {
  settings: { theme: ThemeSetting; language: LanguageSetting; pageMode: PageMode };
  customThemes: readonly ThemeDefinition[];
}

export function buildAppMenuModel({ settings, customThemes }: BuildAppMenuArgs): MenuGroup[] {
  const item = (
    id: string,
    labelKey: string,
    command: CommandId,
    shortcut?: string,
    disabled?: boolean,
  ): MenuAction => ({
    kind: 'item',
    id,
    labelKey,
    command,
    ...(shortcut === undefined ? {} : { shortcut }),
    ...(disabled === true ? { disabled } : {}),
  });
  return [
    {
      id: 'file',
      labelKey: 'menu.file',
      items: [
        item('file-new', 'menu.fileNew', COMMANDS.fileNew, 'Ctrl+N'),
        item('file-open', 'menu.fileOpen', COMMANDS.fileOpen, 'Ctrl+O'),
        item(
          'file-open-folder',
          'menu.fileOpenFolder',
          COMMANDS.fileOpenFolder,
          'Ctrl+Shift+O',
          settings.pageMode === 'single-page',
        ),
        { kind: 'separator', id: 'file-sep-1' },
        item('window-new', 'menu.windowNew', COMMANDS.windowNew, 'Ctrl+Shift+N'),
        { kind: 'separator', id: 'file-sep-2' },
        item('file-save', 'menu.fileSave', COMMANDS.fileSave, 'Ctrl+S'),
        item('file-save-as', 'menu.fileSaveAs', COMMANDS.fileSaveAs, 'Ctrl+Shift+S'),
        { kind: 'separator', id: 'file-sep-3' },
        item('file-close', 'menu.fileClose', COMMANDS.fileClose, 'Ctrl+W'),
        item('window-close', 'menu.windowClose', COMMANDS.windowClose, 'Ctrl+Shift+W'),
        { kind: 'separator', id: 'file-sep-4' },
        item('file-export-html', 'menu.fileExportHtml', COMMANDS.fileExportHtml),
        item('file-export-pdf', 'menu.fileExportPdf', COMMANDS.fileExportPdf),
        { kind: 'separator', id: 'file-sep-5' },
        item('app-settings', 'menu.appSettings', COMMANDS.appSettings, 'Ctrl+,'),
      ],
    },
    {
      id: 'edit',
      labelKey: 'menu.edit',
      items: [
        item('edit-undo', 'menu.editUndo', COMMANDS.editUndo, 'Ctrl+Z'),
        item('edit-redo', 'menu.editRedo', COMMANDS.editRedo, 'Ctrl+Y'),
        { kind: 'separator', id: 'edit-sep-1' },
        item('edit-cut', 'menu.editCut', COMMANDS.editCut, 'Ctrl+X'),
        item('edit-copy', 'menu.editCopy', COMMANDS.editCopy, 'Ctrl+C'),
        item('edit-paste', 'menu.editPaste', COMMANDS.editPaste, 'Ctrl+V'),
        item('edit-select-all', 'menu.editSelectAll', COMMANDS.editSelectAll, 'Ctrl+A'),
        { kind: 'separator', id: 'edit-sep-2' },
        item('edit-find', 'menu.editFind', COMMANDS.editFind, 'Ctrl+F'),
        item('edit-replace', 'menu.editReplace', COMMANDS.editReplace, 'Ctrl+H'),
        { kind: 'separator', id: 'edit-sep-3' },
        item('workspace-search', 'menu.workspaceSearch', COMMANDS.workspaceSearch, 'Ctrl+Shift+F'),
      ],
    },
    {
      id: 'view',
      labelKey: 'menu.view',
      items: [
        item('view-read', 'menu.viewModeRead', COMMANDS.viewModeRead, 'Ctrl+1'),
        item('view-edit', 'menu.viewModeEdit', COMMANDS.viewModeEdit, 'Ctrl+2'),
        item('view-source', 'menu.viewModeSource', COMMANDS.viewModeSource, 'Ctrl+3'),
        { kind: 'separator', id: 'view-sep-1' },
        item('app-recovery', 'menu.appRecovery', COMMANDS.appRecovery),
      ],
    },
    {
      id: 'theme',
      labelKey: 'menu.theme',
      items: [
        ...[
          ['system', 'menu.themeSystem'],
          ['light', 'menu.themeLight'],
          ['dark', 'menu.themeDark'],
        ].map(([value, labelKey]): MenuAction => ({
          kind: 'radio',
          id: `theme-${value}`,
          labelKey: labelKey!,
          action: 'set-theme',
          value: value!,
          checked: settings.theme === value,
        })),
        ...customThemes.map((theme): MenuAction => ({
          kind: 'radio',
          id: `theme-${theme.id}`,
          label: theme.name,
          action: 'set-theme',
          value: theme.id,
          checked: settings.theme === theme.id,
        })),
      ],
    },
    {
      id: 'language',
      labelKey: 'menu.language',
      items: [
        ['system', 'menu.languageSystem'],
        ['zh-CN', 'menu.languageZhCn'],
        ['en-US', 'menu.languageEnUs'],
      ].map(([value, labelKey]): MenuAction => ({
        kind: 'radio',
        id: `language-${value}`,
        labelKey: labelKey!,
        action: 'set-language',
        value: value!,
        checked: settings.language === value,
      })),
    },
    {
      id: 'help',
      labelKey: 'menu.help',
      items: [
        item('app-about', 'menu.appAbout', COMMANDS.appAbout),
        item('app-open-repository', 'menu.appOpenRepository', COMMANDS.appOpenRepository),
      ],
    },
  ];
}
