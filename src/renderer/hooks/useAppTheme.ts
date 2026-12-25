import { useEffect, useState } from 'react';
import type { ResolvedTheme } from '../../shared/theme';
import type { ThemeSetting } from '../../shared/types';
import { applyTheme, readPrefersDark, subscribeSystemTheme } from '../theme/runtime';

/**
 * Apply the persisted theme setting to the document root, following system
 * color-scheme changes only while the setting is `system`.
 */
export function useAppTheme(setting: ThemeSetting | null | undefined): ResolvedTheme {
  const effective = setting ?? 'system';
  const [resolved, setResolved] = useState<ResolvedTheme>(() => applyTheme(effective));

  useEffect(() => {
    const apply = (prefersDark: boolean): void => {
      setResolved(applyTheme(effective, document.documentElement, prefersDark));
    };
    apply(readPrefersDark());
    if (effective !== 'system') {
      return undefined;
    }
    return subscribeSystemTheme((prefersDark) => {
      apply(prefersDark);
    });
  }, [effective]);

  return resolved;
}
