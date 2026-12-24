import { DEFAULT_LOCALE, type SupportedLocale } from '../constants/app';
import type { LanguageSetting } from '../types';

/**
 * 解析语言设置与系统语言到受支持的 locale。
 * 规则：显式设置保持不变；system 下 zh* → zh-CN、en* → en-US，其余回退 DEFAULT_LOCALE（zh-CN）。
 */
export function resolveLocaleSetting(
  setting: LanguageSetting,
  systemLanguage: string,
): SupportedLocale {
  if (setting === 'zh-CN' || setting === 'en-US') {
    return setting;
  }
  if (setting === 'system') {
    const normalized = systemLanguage.trim().toLowerCase();
    if (normalized.startsWith('zh')) {
      return 'zh-CN';
    }
    if (normalized.startsWith('en')) {
      return 'en-US';
    }
    return DEFAULT_LOCALE;
  }
  return DEFAULT_LOCALE;
}
