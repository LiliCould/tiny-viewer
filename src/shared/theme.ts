import type { ThemeSetting } from './schemas/config';

export type ResolvedTheme = 'light' | 'dark';

/** Resolve a persisted theme setting against the current system color preference. */
export function resolveTheme(setting: ThemeSetting, systemPrefersDark: boolean): ResolvedTheme {
  if (setting === 'dark') {
    return 'dark';
  }
  if (setting === 'light') {
    return 'light';
  }
  if (setting === 'system') {
    return systemPrefersDark ? 'dark' : 'light';
  }
  return 'light';
}

export interface CustomThemeAppearanceEntry {
  appearance: ResolvedTheme;
}

/**
 * Resolve the effective light/dark appearance for built-in or custom themes.
 * Custom theme ids are looked up in the supplied registry; unknown custom ids
 * fall back to the light palette.
 */
export function resolveThemeAppearance(
  setting: ThemeSetting,
  systemPrefersDark: boolean,
  customThemes: Readonly<Record<string, CustomThemeAppearanceEntry>> = {},
): ResolvedTheme {
  if (setting.startsWith('custom:')) {
    return customThemes[setting]?.appearance ?? 'light';
  }
  return resolveTheme(setting, systemPrefersDark);
}

/**
 * Stable token order used when exporting the current theme as standalone CSS.
 * 与 `src/renderer/styles/tokens.css` 中的 `--tv-*` 令牌清单保持同步（由单元测试校验）。
 */
export const THEME_TOKEN_NAMES = [
  '--tv-font-body',
  '--tv-font-mono',
  '--tv-font-weight-regular',
  '--tv-font-weight-medium',
  '--tv-font-weight-semibold',
  '--tv-font-size-2xs',
  '--tv-font-size-xs',
  '--tv-font-size-sm',
  '--tv-font-size-md',
  '--tv-font-size-lg',
  '--tv-font-size-xl',
  '--tv-font-size-2xl',
  '--tv-line-height-tight',
  '--tv-line-height-ui',
  '--tv-line-height-code',
  '--tv-line-height-body',
  '--tv-letter-spacing-tight',
  '--tv-spacing-0',
  '--tv-spacing-1',
  '--tv-spacing-2',
  '--tv-spacing-3',
  '--tv-spacing-4',
  '--tv-spacing-5',
  '--tv-spacing-6',
  '--tv-spacing-8',
  '--tv-spacing-10',
  '--tv-spacing-12',
  '--tv-size-full',
  '--tv-size-icon-sm',
  '--tv-size-icon-md',
  '--tv-size-control-height',
  '--tv-size-control-small',
  '--tv-size-control-icon',
  '--tv-size-remove-min-height',
  '--tv-size-tabbar-height',
  '--tv-size-titlebar-height',
  '--tv-size-titlebar-controls-width',
  '--tv-size-titlebar-control-width',
  '--tv-size-settings-nav-width',
  '--tv-size-settings-dialog-height',
  '--tv-size-switch-width',
  '--tv-size-switch-height',
  '--tv-size-switch-thumb',
  '--tv-size-statusbar-height',
  '--tv-size-doc-max-width',
  '--tv-size-doc-wide-max-width',
  '--tv-size-doc-full-max-width',
  '--tv-size-doc-max-width-cap',
  '--tv-size-doc-wide-max-width-cap',
  '--tv-size-doc-padding-top',
  '--tv-size-doc-padding-inline',
  '--tv-size-doc-padding-bottom',
  '--tv-size-welcome-max-width',
  '--tv-size-dialog-width',
  '--tv-size-dialog-wide',
  '--tv-size-dialog-small',
  '--tv-size-dialog-max-width',
  '--tv-size-dialog-max-height',
  '--tv-size-sidebar-width',
  '--tv-size-export-a4-width',
  '--tv-size-export-a4-height',
  '--tv-size-tree-row-height',
  '--tv-size-tab-max-width',
  '--tv-size-visually-hidden',
  '--tv-size-dirty-indicator',
  '--tv-radius-sm',
  '--tv-radius-md',
  '--tv-radius-button',
  '--tv-radius-lg',
  '--tv-radius-pill',
  '--tv-border-width',
  '--tv-focus-ring-width',
  '--tv-focus-ring-offset',
  '--tv-color-bg',
  '--tv-color-bg-canvas',
  '--tv-color-surface',
  '--tv-color-bg-subtle',
  '--tv-color-border',
  '--tv-color-border-strong',
  '--tv-color-text',
  '--tv-color-text-secondary',
  '--tv-color-text-muted',
  '--tv-color-accent',
  '--tv-color-accent-hover',
  '--tv-color-accent-subtle',
  '--tv-color-accent-soft',
  '--tv-color-accent-contrast',
  '--tv-color-danger',
  '--tv-color-danger-hover',
  '--tv-color-danger-subtle',
  '--tv-color-danger-soft',
  '--tv-color-warning-subtle',
  '--tv-color-warning-soft',
  '--tv-color-warning-text',
  '--tv-color-warning-border',
  '--tv-color-hover',
  '--tv-color-active',
  '--tv-color-focus',
  '--tv-color-overlay',
  '--tv-color-code',
  '--tv-code-keyword',
  '--tv-code-string',
  '--tv-code-number',
  '--tv-code-comment',
  '--tv-code-type',
  '--tv-code-tag',
  '--tv-shadow-dialog',
  '--tv-shadow-banner',
  '--tv-duration-fast',
  '--tv-duration-standard',
  '--tv-duration-reduced',
  '--tv-ease-standard',
  '--tv-z-overlay',
  '--tv-z-dialog',
  '--tv-flex-fill',
  '--tv-flex-fixed',
  '--tv-dialog-anchor',
  '--tv-dialog-translate',
  '--tv-focus-outline',
  '--tv-table-border',
  '--tv-icon-size-sm',
  '--tv-icon-size-md',
  '--tv-sidebar-width',
  '--tv-tree-row-height',
  '--tv-tab-max-width',
  '--tv-tree-indent-step',
  '--tv-welcome-max-width',
  '--tv-doc-max-width',
  '--tv-dialog-width',
  '--tv-dialog-wide-width',
  '--tv-dialog-small-width',
  '--tv-dialog-max-width',
  '--tv-dialog-max-height',
  '--tv-error-max-width',
] as const;

/**
 * Build a single-file CSS document containing the resolved theme's token
 * values. Empty values are skipped so partially mocked environments still
 * produce valid CSS.
 */
export function buildThemeCss(theme: ResolvedTheme, readToken: (name: string) => string): string {
  const lines = [`/* tiny-viewer theme: ${theme} */`, ':root {'];
  for (const name of THEME_TOKEN_NAMES) {
    const value = readToken(name).trim();
    if (value.length === 0) {
      continue;
    }
    lines.push(`  ${name}: ${value};`);
  }
  lines.push('}', '');
  return lines.join('\n');
}
