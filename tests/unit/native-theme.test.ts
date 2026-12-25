import { describe, expect, it } from 'vitest';
import { applyNativeTheme, type NativeThemeLike } from '../../src/main/theme/native';
import type { ThemeSetting } from '../../src/shared/types';

describe('applyNativeTheme', () => {
  it('maps every persisted theme setting to the Electron native theme source', () => {
    const nativeTheme: NativeThemeLike = { themeSource: 'system' };
    const settings: ThemeSetting[] = ['system', 'light', 'dark'];

    for (const setting of settings) {
      applyNativeTheme(nativeTheme, setting);
      expect(nativeTheme.themeSource).toBe(setting);
    }
  });
});
