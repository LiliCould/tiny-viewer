import type { ResolvedTheme } from '../../shared/theme';
import type { ThemeSetting } from '../../shared/types';

export interface NativeThemeLike {
  themeSource: 'system' | 'light' | 'dark';
  shouldUseDarkColors?: boolean;
}

/** Resolve the nativeTheme source for built-in and custom theme settings. */
export function resolveNativeThemeSource(
  setting: ThemeSetting,
  customAppearance?: ResolvedTheme,
): 'system' | 'light' | 'dark' {
  if (setting.startsWith('custom:')) {
    return customAppearance ?? 'light';
  }
  if (setting === 'dark' || setting === 'light' || setting === 'system') {
    return setting;
  }
  return 'light';
}

/**
 * 将应用主题设置同步到 Electron nativeTheme，让原生标题栏、菜单与系统对话框
 * 跟随当前浅色/深色/跟随系统设置。
 */
export function applyNativeTheme(
  nativeTheme: NativeThemeLike,
  setting: ThemeSetting,
  customAppearance?: ResolvedTheme,
): void {
  nativeTheme.themeSource = resolveNativeThemeSource(setting, customAppearance);
}

export function resolveTitleBarOverlayColors(
  setting: ThemeSetting,
  options: {
    systemPrefersDark?: boolean;
    appearance?: ResolvedTheme;
    tokens?: Record<string, string>;
  } = {},
): { color: string; symbolColor: string } {
  if (setting.startsWith('custom:')) {
    const tokens = options.tokens ?? {};
    return {
      color: tokens['--tv-color-bg-canvas'] ?? tokens['--tv-color-bg'] ?? '#fbfaf7',
      symbolColor: tokens['--tv-color-text-secondary'] ?? tokens['--tv-color-text'] ?? '#55645c',
    };
  }
  const dark =
    setting === 'dark' ||
    (setting === 'system' && (options.systemPrefersDark ?? options.appearance === 'dark'));
  return dark
    ? { color: '#171c19', symbolColor: '#b3c0b9' }
    : { color: '#fbfaf7', symbolColor: '#55645c' };
}
