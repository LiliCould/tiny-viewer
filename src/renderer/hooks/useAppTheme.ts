import { useEffect, useState } from 'react';
import type { ResolvedTheme } from '../../shared/theme';
import type { ThemeDefinition, ThemeSetting } from '../../shared/types';
import {
  applyCustomThemeTokens,
  applyTheme,
  clearCustomThemeTokens,
  readPrefersDark,
  subscribeSystemTheme,
} from '../theme/runtime';

/**
 * Apply the persisted theme setting to the document root, following system
 * color-scheme changes only while the setting is `system`.
 */
export function useAppTheme(
  setting: ThemeSetting | null | undefined,
  customThemes: readonly ThemeDefinition[] = [],
): ResolvedTheme {
  const effective = setting ?? 'system';
  const customTheme = effective.startsWith('custom:')
    ? customThemes.find((theme) => theme.id === effective)
    : undefined;
  const [resolved, setResolved] = useState<ResolvedTheme>(() => applyTheme(effective));

  useEffect(() => {
    const apply = (prefersDark: boolean): void => {
      if (effective.startsWith('custom:')) {
        if (customTheme === undefined) {
          clearCustomThemeTokens(document.documentElement);
          setResolved(applyTheme('light', document.documentElement, prefersDark));
          return;
        }
        applyCustomThemeTokens(customTheme.tokens, document.documentElement);
        setResolved(
          applyTheme(effective, document.documentElement, prefersDark, customTheme.appearance),
        );
        return;
      }
      clearCustomThemeTokens(document.documentElement);
      setResolved(applyTheme(effective, document.documentElement, prefersDark));
    };
    apply(readPrefersDark());
    if (effective !== 'system') {
      return undefined;
    }
    return subscribeSystemTheme((prefersDark) => {
      apply(prefersDark);
    });
  }, [effective, customTheme]);

  return resolved;
}
