import { statSync } from 'node:fs';
import { USER_DATA_DIR_ENV } from '../shared/constants/dev';
import { normalizePath } from './platform/path';

export interface ResolveUserDataDirOptions {
  defaultPath: string;
  env?: NodeJS.ProcessEnv;
  /** 开发/测试模式：true 表示未打包运行（`!app.isPackaged`）。 */
  isDev: boolean;
  /** 测试可注入的目录探测实现；默认检查真实文件系统。 */
  isExistingDirectory?: (candidate: string) => boolean;
}

function defaultIsExistingDirectory(candidate: string): boolean {
  try {
    return statSync(candidate).isDirectory();
  } catch {
    return false;
  }
}

/**
 * 解析主进程 `userData` 目录：
 * - 开发/测试模式下，非空的 `TINY_VIEWER_USER_DATA_DIR` 可直接重定向；
 * - 生产模式下仅接受已存在的目录，否则忽略并回退默认目录；
 * - 全程不记录日志，避免泄露用户路径。
 */
export function resolveUserDataDir(options: ResolveUserDataDirOptions): string {
  const env = options.env ?? process.env;
  const candidate = env[USER_DATA_DIR_ENV];
  if (typeof candidate !== 'string' || candidate.trim().length === 0) {
    return normalizePath(options.defaultPath);
  }
  if (options.isDev) {
    return normalizePath(candidate);
  }
  const checkDirectory = options.isExistingDirectory ?? defaultIsExistingDirectory;
  return checkDirectory(candidate) ? normalizePath(candidate) : normalizePath(options.defaultPath);
}
