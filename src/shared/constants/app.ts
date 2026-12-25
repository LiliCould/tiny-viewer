export const APP_NAME = 'tiny-viewer' as const;
/** 应用图标资源位置：开发环境位于 build/，打包后位于 resources/ 根目录。 */
export const APP_ICON = {
  fileName: 'icon.png',
  buildDirectory: 'build',
} as const;
/** 项目公开链接；外部打开 IPC 仅允许这些地址。 */
export const PROJECT_URLS = {
  repository: 'https://github.com/LiliCould/tiny-viewer',
  readme: 'https://github.com/LiliCould/tiny-viewer/blob/main/README.md',
} as const;
export type ProjectUrl = (typeof PROJECT_URLS)[keyof typeof PROJECT_URLS];
export const MARKDOWN_EXTENSION = '.md' as const;
/** 工作区扫描与监听需要忽略的目录名（按小写比较）。 */
export const WORKSPACE_IGNORED_DIRECTORIES = ['node_modules'] as const;
/** 工作区扫描与监听需要忽略的隐藏目录前缀。 */
export const HIDDEN_DIRECTORY_PREFIX = '.' as const;
export const DEFAULT_LOCALE = 'zh-CN' as const;
export const SUPPORTED_LOCALES = ['zh-CN', 'en-US'] as const;

export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

/**
 * 测试/开发隔离用环境变量名（仅未打包运行时读取）。
 * 集中定义以避免主进程、测试与工具链之间出现字面量漂移。
 */
export const TEST_ENV = {
  userDataDir: 'TINY_VIEWER_USER_DATA_DIR',
} as const;
