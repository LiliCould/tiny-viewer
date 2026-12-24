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

/** Stable token order used when exporting the current theme as standalone CSS. */
export const THEME_TOKEN_NAMES = [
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
  '--tv-shadow-dialog',
  '--tv-font-body',
  '--tv-font-mono',
  '--tv-line-height-body',
  '--tv-size-sidebar-width',
  '--tv-size-doc-max-width',
  '--tv-radius-md',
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
