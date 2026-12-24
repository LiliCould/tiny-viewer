import { TEST_ENV } from '../shared/constants/app';
import { normalizePath } from './platform/path';

export interface ResolveUserDataDirOptions {
  defaultPath: string;
  env?: NodeJS.ProcessEnv;
  /** 开发/测试模式：true 表示未打包运行（`!app.isPackaged`）。 */
  isDev: boolean;
}

/**
 * 解析主进程 `userData` 目录：
 * - 仅在开发/测试模式（`!app.isPackaged`）下读取 `TINY_VIEWER_USER_DATA_DIR`，非空即直接重定向；
 * - 打包运行一律忽略该环境变量，回退默认目录，避免被外部环境改写用户数据位置；
 * - 全程不记录日志，避免泄露用户路径。
 */
export function resolveUserDataDir(options: ResolveUserDataDirOptions): string {
  const env = options.env ?? process.env;
  const candidate = env[TEST_ENV.userDataDir];
  if (!options.isDev || typeof candidate !== 'string' || candidate.trim().length === 0) {
    return normalizePath(options.defaultPath);
  }
  return normalizePath(candidate);
}
