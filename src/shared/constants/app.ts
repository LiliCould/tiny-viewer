export const APP_NAME = 'tiny-viewer' as const;
export const MARKDOWN_EXTENSION = '.md' as const;
/** 工作区扫描与监听需要忽略的目录名（按小写比较）。 */
export const WORKSPACE_IGNORED_DIRECTORIES = ['node_modules'] as const;
/** 工作区扫描与监听需要忽略的隐藏目录前缀。 */
export const HIDDEN_DIRECTORY_PREFIX = '.' as const;
export const DEFAULT_LOCALE = 'zh-CN' as const;
export const SUPPORTED_LOCALES = ['zh-CN', 'en-US'] as const;

export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];
