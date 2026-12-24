import i18next, { type i18n as I18nInstance, type InitOptions, type Resource } from 'i18next';
import enUsCommon from '../../locales/en-US/common.json';
import enUsErrors from '../../locales/en-US/errors.json';
import zhCnCommon from '../../locales/zh-CN/common.json';
import zhCnErrors from '../../locales/zh-CN/errors.json';
import {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  type SupportedLocale,
} from '../../shared/constants/app';
import type { LanguageSetting } from '../../shared/schemas/config';

const mainResources = {
  'zh-CN': {
    common: zhCnCommon,
    errors: zhCnErrors,
  },
  'en-US': {
    common: enUsCommon,
    errors: enUsErrors,
  },
};

const mainI18n: I18nInstance = i18next.createInstance();
const mainOptions: InitOptions = {
  lng: DEFAULT_LOCALE,
  fallbackLng: DEFAULT_LOCALE,
  supportedLngs: [...SUPPORTED_LOCALES],
  ns: ['common', 'errors'],
  defaultNS: 'common',
  fallbackNS: false,
  debug: false,
  initAsync: false,
  interpolation: { escapeValue: false },
  resources: mainResources as Resource,
};

void mainI18n.init(mainOptions);

let currentLocale: SupportedLocale = DEFAULT_LOCALE;

/** 将语言设置（含 system）解析为主进程可用 locale，规则与渲染进程一致。 */
export function resolveMainLocale(setting: LanguageSetting, systemLocale: string): SupportedLocale {
  if (setting === 'zh-CN' || setting === 'en-US') {
    return setting;
  }
  if (setting === 'system') {
    const normalized = systemLocale.trim().toLowerCase();
    if (!normalized) {
      return DEFAULT_LOCALE;
    }
    return normalized.startsWith('zh') ? 'zh-CN' : 'en-US';
  }
  return DEFAULT_LOCALE;
}

/** 切换主进程翻译语言并保持 i18next 实例同步。 */
export function setMainLocale(locale: SupportedLocale): void {
  currentLocale = (SUPPORTED_LOCALES as readonly string[]).includes(locale)
    ? locale
    : DEFAULT_LOCALE;
  void mainI18n.changeLanguage(currentLocale);
}

/** 按主进程当前语言设置更新 locale，返回最终生效的 locale。 */
export function setMainLanguage(setting: LanguageSetting, systemLocale: string): SupportedLocale {
  const locale = resolveMainLocale(setting, systemLocale);
  setMainLocale(locale);
  return locale;
}

export function getMainT(key: string, params?: Record<string, string | number>): string {
  const translate = mainI18n.getFixedT(currentLocale);
  return params ? translate(key, params) : translate(key);
}
