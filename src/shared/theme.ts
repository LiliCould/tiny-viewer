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
