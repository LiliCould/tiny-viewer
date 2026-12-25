import { normalizePath } from '../platform/path';

export interface ExtractOpenPathOptions {
  appPath: string;
  mainEntryPaths?: readonly string[];
}

/** 从进程 argv 中提取第一个待打开的文件/文件夹参数（支持开发与打包启动）。 */
export function extractOpenPath(
  argv: readonly string[],
  options: ExtractOpenPathOptions,
): string | undefined {
  const appPath = normalizePath(options.appPath);
  const mainEntries = new Set((options.mainEntryPaths ?? []).map((entry) => normalizePath(entry)));
  let afterTerminator = false;
  for (const arg of argv.slice(1)) {
    if (!afterTerminator && arg === '--') {
      afterTerminator = true;
      continue;
    }
    if (!afterTerminator && arg.startsWith('-')) {
      continue;
    }
    if (arg.trim().length === 0 || arg === '.' || arg === '..') {
      continue;
    }
    const resolved = normalizePath(arg);
    if (resolved === appPath || mainEntries.has(resolved)) {
      continue;
    }
    return resolved;
  }
  return undefined;
}
