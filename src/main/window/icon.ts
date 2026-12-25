import { existsSync } from 'node:fs';
import path from 'node:path';
import { APP_ICON } from '../../shared/constants/app';

export interface ResolveAppIconPathOptions {
  appPath: string;
  isPackaged: boolean;
  resourcesPath: string;
}

/**
 * 解析运行时可用的窗口图标路径：未打包时使用仓库 build/icon.png，
 * 打包后使用 extraResources 复制到 resources 根目录的 icon.png；不存在时返回 undefined。
 */
export function resolveAppIconPath(options: ResolveAppIconPathOptions): string | undefined {
  const candidate = options.isPackaged
    ? path.join(options.resourcesPath, APP_ICON.fileName)
    : path.join(options.appPath, APP_ICON.buildDirectory, APP_ICON.fileName);
  return existsSync(candidate) ? candidate : undefined;
}
