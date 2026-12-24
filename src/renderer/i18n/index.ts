import i18next, { type i18n as I18nInstance, type InitOptions, type Resource } from 'i18next';
import {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  type SupportedLocale,
} from '../../shared/constants/app';
import type { LanguageSetting } from '../../shared/types';
import { localeResources } from './resources.generated';

export type { LanguageSetting };
export type LocaleResources = Record<string, Record<string, unknown>>;

export function resolveLocale(setting: LanguageSetting, systemLanguage: string): SupportedLocale {
  if (setting === 'zh-CN' || setting === 'en-US') {
    return setting;
  }
  if (setting === 'system') {
    const normalized = systemLanguage.trim().toLowerCase();
    if (!normalized) {
      return DEFAULT_LOCALE;
    }
    return normalized.startsWith('zh') ? 'zh-CN' : 'en-US';
  }
  return DEFAULT_LOCALE;
}

function detectSystemLanguage(): string {
  return typeof navigator !== 'undefined' ? navigator.language : '';
}

export function initRendererI18n(
  language: LanguageSetting,
  systemLanguage?: string,
  resources: LocaleResources = localeResources,
): I18nInstance {
  const resolved = resolveLocale(language, systemLanguage ?? detectSystemLanguage());
  const instance = i18next.createInstance();
  const options: InitOptions = {
    lng: resolved,
    fallbackLng: DEFAULT_LOCALE,
    supportedLngs: [...SUPPORTED_LOCALES],
    ns: ['common', 'errors'],
    defaultNS: 'common',
    fallbackNS: false,
    debug: false,
    initAsync: false,
    interpolation: { escapeValue: false },
    resources: resources as Resource,
  };
  void instance.init(options);
  return instance;
}

/** 渲染进程共享的 i18n 实例；初始按系统语言解析，随后由 App 按设置同步。 */
export const rendererI18n = initRendererI18n('system');
