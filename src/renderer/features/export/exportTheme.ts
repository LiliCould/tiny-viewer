import { THEME_TOKEN_NAMES, type ResolvedTheme } from '../../../shared/theme';
import type { ThemeDefinition } from '../../../shared/types';

export interface ExportThemeChoice {
  id: string;
  labelKey?: string;
  name?: string;
}

/** 导出主题列表：内置浅色/深色 + 用户导入的自定义主题。 */
export function listExportThemes(customThemes: readonly ThemeDefinition[]): ExportThemeChoice[] {
  return [
    { id: 'light', labelKey: 'settings.themeLight' },
    { id: 'dark', labelKey: 'settings.themeDark' },
    ...customThemes.map((theme) => ({ id: theme.id, name: theme.name })),
  ];
}

function readBuiltinTokens(theme: ResolvedTheme): Record<string, string> {
  if (typeof document === 'undefined') {
    return {};
  }
  const root = document.documentElement;
  const previousStyle = root.getAttribute('style');
  const previousTheme = root.dataset.theme;
  root.removeAttribute('style');
  root.dataset.theme = theme;
  const styles = getComputedStyle(root);
  const tokens: Record<string, string> = {};
  for (const name of THEME_TOKEN_NAMES) {
    const value = styles.getPropertyValue(name).trim();
    if (value.length > 0) {
      tokens[name] = value;
    }
  }
  if (previousStyle === null) {
    root.removeAttribute('style');
  } else {
    root.setAttribute('style', previousStyle);
  }
  if (previousTheme === undefined) {
    delete root.dataset.theme;
  } else {
    root.dataset.theme = previousTheme;
  }
  return tokens;
}

/** 解析导出主题的完整令牌集合（自定义主题覆盖对应内置外观的默认令牌）。 */
export function resolveExportThemeTokens(
  themeId: string,
  customThemes: readonly ThemeDefinition[] = [],
): Record<string, string> {
  if (themeId === 'light' || themeId === 'dark') {
    return readBuiltinTokens(themeId);
  }
  const custom = customThemes.find((theme) => theme.id === themeId);
  if (!custom) {
    return readBuiltinTokens('light');
  }
  return { ...readBuiltinTokens(custom.appearance), ...custom.tokens };
}
