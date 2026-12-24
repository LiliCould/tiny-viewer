import { resolveTheme, type ResolvedTheme } from '../../shared/theme';
import type { ThemeSetting } from '../../shared/types';

/** Read the current system color preference without requiring a browser environment. */
export function readPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/** Apply a resolved theme setting to the document root and return the concrete theme. */
export function applyTheme(
  setting: ThemeSetting,
  root: HTMLElement = document.documentElement,
  prefersDark: boolean = readPrefersDark(),
): ResolvedTheme {
  const resolved = resolveTheme(setting, prefersDark);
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
