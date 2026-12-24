import i18next, { type i18n as I18nInstance, type InitOptions, type Resource } from 'i18next';
import enUsCommon from '../../locales/en-US/common.json';
import enUsErrors from '../../locales/en-US/errors.json';
import zhCnCommon from '../../locales/zh-CN/common.json';
import zhCnErrors from '../../locales/zh-CN/errors.json';
import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from '../../shared/constants/app';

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

export function getMainT(key: string, params?: Record<string, string | number>): string {
  return params ? mainI18n.t(key, params) : mainI18n.t(key);
}
