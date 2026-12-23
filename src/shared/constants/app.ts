export const APP_NAME = 'tiny-viewer' as const;
export const MARKDOWN_EXTENSION = '.md' as const;
export const DEFAULT_LOCALE = 'zh-CN' as const;
export const SUPPORTED_LOCALES = ['zh-CN', 'en-US'] as const;

export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];
