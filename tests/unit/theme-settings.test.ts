import { describe, expect, it } from 'vitest';
import {
  SettingsPatchSchema,
  SettingsSchema,
  ThemeSettingSchema,
} from '../../src/shared/schemas/config';
import { resolveThemeAppearance } from '../../src/shared/theme';
import {
  WINDOW_TITLEBAR_CONTROLS_WIDTH,
  WINDOW_TITLEBAR_HEIGHT,
} from '../../src/shared/constants/window';

describe('iteration 2 settings contracts', () => {
  it('keeps old settings valid and accepts new optional settings', () => {
    const legacy = SettingsSchema.parse({
      language: 'system',
      pageMode: 'multi-tab',
      theme: 'system',
    });
    expect(legacy.restoreSession).toBeUndefined();
    expect(legacy.pluginDownloadSource).toBeUndefined();

    const next = SettingsSchema.parse({
      language: 'zh-CN',
      pageMode: 'single-page',
      theme: 'custom:forest',
      restoreSession: false,
      pluginDownloadSource: 'gh-proxy.com',
    });
    expect(next.theme).toBe('custom:forest');
    expect(next.restoreSession).toBe(false);
    expect(next.pluginDownloadSource).toBe('gh-proxy.com');
    expect(SettingsPatchSchema.parse({ restoreSession: true }).restoreSession).toBe(true);
    expect(
      SettingsPatchSchema.parse({ pluginDownloadSource: null }).pluginDownloadSource,
    ).toBeNull();
  });

  it('validates custom theme settings and rejects malformed ids', () => {
    expect(ThemeSettingSchema.safeParse('custom:forest').success).toBe(true);
    expect(ThemeSettingSchema.safeParse('custom:my-theme-2').success).toBe(true);
    expect(ThemeSettingSchema.safeParse('custom:').success).toBe(false);
    expect(ThemeSettingSchema.safeParse('custom:Bad Id').success).toBe(false);
    expect(ThemeSettingSchema.safeParse('custom:UPPER').success).toBe(false);
  });

  it('resolves custom theme appearance from the registry and falls back to light', () => {
    const registry = {
      'custom:forest': { appearance: 'dark' as const },
      'custom:sand': { appearance: 'light' as const },
    };
    expect(resolveThemeAppearance('custom:forest', false, registry)).toBe('dark');
    expect(resolveThemeAppearance('custom:sand', true, registry)).toBe('light');
    expect(resolveThemeAppearance('custom:missing', true, registry)).toBe('light');
    expect(resolveThemeAppearance('dark', false, registry)).toBe('dark');
    expect(resolveThemeAppearance('system', true, registry)).toBe('dark');
  });

  it('exposes centralized titlebar dimension constants', () => {
    expect(WINDOW_TITLEBAR_HEIGHT).toBe(40);
    expect(WINDOW_TITLEBAR_CONTROLS_WIDTH).toBe(138);
  });
});
