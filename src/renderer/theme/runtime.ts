import { resolveTheme, type ResolvedTheme } from '../../shared/theme';
import type { ThemeSetting } from '../../shared/types';

/** Read the current system color preference without requiring a browser environment. */
export function readPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

const appliedCustomTokens = new WeakMap<HTMLElement, Set<string>>();

/** Remove any custom theme CSS variables previously applied to the root element. */
export function clearCustomThemeTokens(root: HTMLElement = document.documentElement): void {
  const applied = appliedCustomTokens.get(root);
  if (!applied) {
    return;
  }
  for (const name of applied) {
    root.style.removeProperty(name);
  }
  appliedCustomTokens.delete(root);
}

/** Apply custom theme tokens as inline CSS variables on the root element. */
export function applyCustomThemeTokens(
  tokens: Readonly<Record<string, string>>,
  root: HTMLElement = document.documentElement,
): void {
  clearCustomThemeTokens(root);
  const applied = new Set<string>();
  for (const [name, value] of Object.entries(tokens)) {
    if (!name.startsWith('--tv-')) {
      continue;
    }
    root.style.setProperty(name, value);
    applied.add(name);
  }
  appliedCustomTokens.set(root, applied);
}

/** Apply a resolved theme setting to the document root and return the concrete theme. */
export function applyTheme(
  setting: ThemeSetting,
  root: HTMLElement = document.documentElement,
  prefersDark: boolean = readPrefersDark(),
  customAppearance?: ResolvedTheme,
): ResolvedTheme {
  const resolved = setting.startsWith('custom:')
    ? (customAppearance ?? 'light')
    : resolveTheme(setting, prefersDark);
  root.dataset.theme = resolved;
  root.style.colorScheme = resolved;
  return resolved;
}

/** Subscribe to system color scheme changes; returns an unsubscribe function. */
export function subscribeSystemTheme(listener: (prefersDark: boolean) => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const query = window.matchMedia('(prefers-color-scheme: dark)');
  const handler = (event: MediaQueryListEvent): void => {
    listener(event.matches);
  };
  query.addEventListener('change', handler);
  return () => {
    query.removeEventListener('change', handler);
  };
}
