// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAppTheme } from '../../src/renderer/hooks/useAppTheme';
import {
  applyCustomThemeTokens,
  applyTheme,
  clearCustomThemeTokens,
  readPrefersDark,
  subscribeSystemTheme,
} from '../../src/renderer/theme/runtime';
import type { ThemeSetting } from '../../src/shared/types';

function mockMatchMedia(initialMatches: boolean) {
  let matches = initialMatches;
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  const media = {
    get matches() {
      return matches;
    },
    media: '(prefers-color-scheme: dark)',
    onchange: null,
    addEventListener: vi.fn((_type: string, listener: (event: MediaQueryListEvent) => void) => {
      listeners.add(listener);
    }),
    removeEventListener: vi.fn((_type: string, listener: (event: MediaQueryListEvent) => void) => {
      listeners.delete(listener);
    }),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  } as unknown as MediaQueryList;
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn(() => media),
  });
  return {
    setMatches(next: boolean) {
      matches = next;
      const event = { matches: next, media: media.media } as MediaQueryListEvent;
      listeners.forEach((listener) => listener(event));
    },
    listenerCount: () => listeners.size,
  };
}

afterEach(() => {
  clearCustomThemeTokens(document.documentElement);
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.style.removeProperty('color-scheme');
});

describe('theme runtime', () => {
  it('applies explicit and system themes to the root element', () => {
    const root = document.createElement('div');
    expect(applyTheme('dark', root, false)).toBe('dark');
    expect(root.dataset.theme).toBe('dark');
    expect(root.style.colorScheme).toBe('dark');

    expect(applyTheme('light', root, true)).toBe('light');
    expect(root.dataset.theme).toBe('light');

    expect(applyTheme('system', root, true)).toBe('dark');
    expect(root.dataset.theme).toBe('dark');
    expect(applyTheme('system', root, false)).toBe('light');
  });

  it('applies and clears custom theme tokens on the root element', () => {
    const root = document.createElement('div');
    applyCustomThemeTokens(
      { '--tv-color-bg-canvas': '#101410', '--tv-color-accent': '#6faf9b' },
      root,
    );
    expect(root.style.getPropertyValue('--tv-color-bg-canvas')).toBe('#101410');
    expect(root.style.getPropertyValue('--tv-color-accent')).toBe('#6faf9b');
    clearCustomThemeTokens(root);
    expect(root.style.getPropertyValue('--tv-color-bg-canvas')).toBe('');
    expect(root.style.getPropertyValue('--tv-color-accent')).toBe('');
  });

  it('reads the system preference and falls back to false without matchMedia', () => {
    mockMatchMedia(true);
    expect(readPrefersDark()).toBe(true);
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: undefined });
    expect(readPrefersDark()).toBe(false);
  });

  it('subscribes to system color changes and unsubscribes cleanly', () => {
    const media = mockMatchMedia(false);
    const listener = vi.fn();
    const unsubscribe = subscribeSystemTheme(listener);
    expect(media.listenerCount()).toBe(1);

    media.setMatches(true);
    expect(listener).toHaveBeenCalledWith(true);

    unsubscribe();
    expect(media.listenerCount()).toBe(0);
    media.setMatches(false);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('keeps data-theme in sync through useAppTheme and stops following after explicit theme', () => {
    const media = mockMatchMedia(false);
    const { rerender, unmount } = renderHook(
      ({ theme }: { theme: ThemeSetting }) => useAppTheme(theme),
      { initialProps: { theme: 'system' as ThemeSetting } },
    );
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(media.listenerCount()).toBe(1);

    act(() => media.setMatches(true));
    expect(document.documentElement.dataset.theme).toBe('dark');

    rerender({ theme: 'light' });
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(media.listenerCount()).toBe(0);

    act(() => media.setMatches(false));
    act(() => media.setMatches(true));
    expect(document.documentElement.dataset.theme).toBe('light');

    unmount();
  });

  it('stops updating the document after unmounting in system mode', () => {
    const media = mockMatchMedia(false);
    const { unmount } = renderHook(() => useAppTheme('system'));
    expect(document.documentElement.dataset.theme).toBe('light');

    act(() => media.setMatches(true));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(media.listenerCount()).toBe(1);

    unmount();
    expect(media.listenerCount()).toBe(0);
    act(() => media.setMatches(false));
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});
