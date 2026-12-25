import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { ASSET_PROTOCOL, ASSET_URL_HOST } from '../../shared/constants/markdown';
import { isPathInside, normalizePath } from '../platform/path';

export const ASSET_MIME_TYPES: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
};

function isWithinAnyRoot(roots: readonly string[], target: string): boolean {
  return roots.some((root) => isPathInside(root, target));
}

/** 解析资源协议 URL，返回规范化后的本地文件路径；任何非法或越界请求返回 null。 */
export function resolveAssetPath(
  requestUrl: string,
  allowedRoots: readonly string[],
): string | null {
  let parsed: URL;
  try {
    parsed = new URL(requestUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== `${ASSET_PROTOCOL}:` || parsed.hostname !== ASSET_URL_HOST) {
    return null;
  }
  const baseParam = parsed.searchParams.get('base');
  const pathParam = parsed.searchParams.get('path');
  if (!baseParam || !pathParam || baseParam.includes('\0') || pathParam.includes('\0')) {
    return null;
  }
  if (!path.isAbsolute(baseParam) || path.isAbsolute(pathParam)) {
    return null;
  }

  const base = normalizePath(baseParam);
  if (!isWithinAnyRoot(allowedRoots, base)) {
    return null;
  }
  const target = normalizePath(path.resolve(base, pathParam));
  if (!isWithinAnyRoot(allowedRoots, target)) {
    return null;
  }
  return target;
}

export interface AssetRequestDeps {
  realpath?(target: string): Promise<string>;
  readFile?(target: string): Promise<Uint8Array>;
}

export async function loadAsset(
  requestUrl: string,
  allowedRoots: readonly string[],
  deps: AssetRequestDeps = {},
): Promise<{ path: string; mimeType: string; body: Uint8Array } | null> {
  const resolved = resolveAssetPath(requestUrl, allowedRoots);
  if (resolved === null) {
    return null;
  }
  const mimeType = ASSET_MIME_TYPES[path.extname(resolved).toLowerCase()];
  if (mimeType === undefined) {
    return null;
  }

  const resolveRealpath = deps.realpath ?? ((target: string) => realpath(target));
  const read = deps.readFile ?? ((target: string) => readFile(target));

  try {
    const realTarget = await resolveRealpath(resolved);
    const realRoots: string[] = [];
    for (const root of allowedRoots) {
      try {
        realRoots.push(await resolveRealpath(normalizePath(root)));
      } catch {
        // 不存在或不可访问的根忽略，不影响其他有效根
      }
    }
    if (!isWithinAnyRoot(realRoots, realTarget)) {
      return null;
    }
    const body = await read(realTarget);
    return { path: realTarget, mimeType, body };
  } catch {
    return null;
  }
}
