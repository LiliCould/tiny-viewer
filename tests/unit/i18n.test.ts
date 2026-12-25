import { describe, expect, it } from 'vitest';
import { getMainT, resolveMainLocale } from '../../src/main/i18n/instance';
import { initRendererI18n, resolveLocale } from '../../src/renderer/i18n';
import { resolveTheme } from '../../src/shared/theme';

describe('resolveLocale', () => {
  it('keeps an explicit locale setting', () => {
    expect(resolveLocale('zh-CN', 'en-US')).toBe('zh-CN');
    expect(resolveLocale('en-US', 'zh-CN')).toBe('en-US');
  });

  it('maps system languages starting with zh to zh-CN', () => {
    expect(resolveLocale('system', 'zh')).toBe('zh-CN');
    expect(resolveLocale('system', 'zh-CN')).toBe('zh-CN');
    expect(resolveLocale('system', 'zh-Hans-CN')).toBe('zh-CN');
    expect(resolveLocale('system', 'ZH-TW')).toBe('zh-CN');
  });

  it('maps English system languages to en-US', () => {
    expect(resolveLocale('system', 'en')).toBe('en-US');
    expect(resolveLocale('system', 'en-US')).toBe('en-US');
    expect(resolveLocale('system', 'en-GB')).toBe('en-US');
  });

  it('falls back to zh-CN for unsupported system languages', () => {
    expect(resolveLocale('system', 'ja-JP')).toBe('zh-CN');
    expect(resolveLocale('system', 'fr-FR')).toBe('zh-CN');
    expect(resolveLocale('system', 'de-DE')).toBe('zh-CN');
  });

  it('falls back to zh-CN for unknown settings or missing system language', () => {
    expect(resolveLocale('fr-FR' as 'system', 'en-US')).toBe('zh-CN');
    expect(resolveLocale('system', '')).toBe('zh-CN');
    expect(resolveLocale('system', '   ')).toBe('zh-CN');
  });
});

describe('resolveTheme', () => {
  it('resolves explicit and system theme settings', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
  });
});

describe('initRendererI18n', () => {
  it('uses zh-CN resources when the effective language is zh-CN', () => {
    const instance = initRendererI18n('zh-CN');
    expect(instance.language).toBe('zh-CN');
    expect(instance.t('common.cancel')).toBe('取消');
  });

  it('uses en-US resources when the effective language is en-US', () => {
    const instance = initRendererI18n('en-US');
    expect(instance.language).toBe('en-US');
    expect(instance.t('common.cancel')).toBe('Cancel');
  });

  it('resolves the system language before initializing', () => {
    expect(initRendererI18n('system', 'zh-Hans-CN').language).toBe('zh-CN');
    expect(initRendererI18n('system', 'en-GB').language).toBe('en-US');
    expect(initRendererI18n('system', 'ja-JP').language).toBe('zh-CN');
  });

  it('falls back to zh-CN when a key is missing in en-US with fallbackNS disabled', () => {
    const partialResources = {
      'zh-CN': { common: { fallbackOnly: '仅中文回退' } },
      'en-US': { common: {} },
    };
    const instance = initRendererI18n('en-US', undefined, partialResources);

    expect(instance.options.fallbackNS).toBe(false);
    expect(instance.options.debug).toBe(false);
    expect(instance.options.supportedLngs).toEqual(expect.arrayContaining(['zh-CN', 'en-US']));
    expect(instance.t('fallbackOnly')).toBe('仅中文回退');
  });

  it('interpolates placeholders in error resources', () => {
    const instance = initRendererI18n('en-US');
    expect(instance.t('errors:FILE_NOT_FOUND', { path: 'C:\\docs\\a.md' })).toContain(
      'C:\\docs\\a.md',
    );
  });
});

describe('resolveMainLocale', () => {
  it('keeps explicit locales and resolves supported system languages', () => {
    expect(resolveMainLocale('zh-CN', 'en-US')).toBe('zh-CN');
    expect(resolveMainLocale('en-US', 'zh-CN')).toBe('en-US');
    expect(resolveMainLocale('system', 'zh-TW')).toBe('zh-CN');
    expect(resolveMainLocale('system', 'en-GB')).toBe('en-US');
  });

  it('falls back to zh-CN for unsupported system locales and empty input', () => {
    expect(resolveMainLocale('system', 'ja-JP')).toBe('zh-CN');
    expect(resolveMainLocale('system', 'fr-FR')).toBe('zh-CN');
    expect(resolveMainLocale('system', '')).toBe('zh-CN');
    expect(resolveMainLocale('fr-FR' as 'system', 'en-US')).toBe('zh-CN');
  });
});

describe('getMainT', () => {
  it('translates main-process keys with the default zh-CN locale', () => {
    expect(getMainT('common.cancel')).toBe('取消');
  });

  it('translates namespaced keys with interpolation params', () => {
    const translated = getMainT('errors:FILE_NOT_FOUND', { path: 'C:\\docs\\a.md' });
    expect(translated).toContain('C:\\docs\\a.md');
    expect(translated).not.toContain('{{path}}');
  });
});
