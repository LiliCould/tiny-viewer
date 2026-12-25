import type { ThemeSetting } from '../../shared/types';

export interface NativeThemeLike {
  themeSource: ThemeSetting;
}

/**
 * 将应用主题设置同步到 Electron nativeTheme，让原生标题栏、菜单与系统对话框
 * 跟随当前浅色/深色/跟随系统设置。
 */
export function applyNativeTheme(nativeTheme: NativeThemeLike, setting: ThemeSetting): void {
  nativeTheme.themeSource = setting;
}
