/**
 * 渲染进程使用的纯字符串路径辅助函数。
 * 渲染层不能导入 Node 的 `path`；这里按 Windows 优先规则处理反斜杠/正斜杠、
 * 尾部分隔符与大小写不敏感比较，避免把平台判断散落到业务组件。
 */

function stripTrailingSeparators(value: string): string {
  const withoutSeparators = value.replace(/[\\/]+$/u, '');
  if (withoutSeparators.length === 0) {
    return value.slice(0, 1);
  }
  return withoutSeparators;
}

function normalizeForCompare(value: string): string {
  const withoutTrailing = stripTrailingSeparators(value);
  if (withoutTrailing === '/' || withoutTrailing === '\\') {
    return '/';
  }
  return withoutTrailing.replace(/\\/gu, '/');
}

/** 取路径最后一段名称；文件夹与文件路径均适用。 */
export function baseName(value: string): string {
  const stripped = stripTrailingSeparators(value);
  const separatorIndex = Math.max(stripped.lastIndexOf('\\'), stripped.lastIndexOf('/'));
  if (separatorIndex < 0) {
    return stripped;
  }
  return stripped.slice(separatorIndex + 1);
}

/** 取文件所在父目录，保留原路径风格与盘符根（如 `C:\a.md` → `C:\`）。 */
export function parentFolder(filePath: string): string {
  const stripped = stripTrailingSeparators(filePath);
  const separatorIndex = Math.max(stripped.lastIndexOf('\\'), stripped.lastIndexOf('/'));
  if (separatorIndex < 0) {
    return stripped;
  }
  if (separatorIndex === 0) {
    return stripped.slice(0, 1);
  }
  if (separatorIndex === 2 && /^[A-Za-z]:[\\/]/u.test(stripped)) {
    return stripped.slice(0, 3);
  }
  return stripped.slice(0, separatorIndex);
}

/** Windows 优先的路径相等比较：忽略分隔符风格、尾部分隔符与大小写。 */
export function samePath(left: string, right: string): boolean {
  return normalizeForCompare(left).toLowerCase() === normalizeForCompare(right).toLowerCase();
}

/** 判断 child 是否位于 parent 目录内（包含 parent 本身）。 */
export function isPathWithin(parent: string, child: string): boolean {
  const parentKey = normalizeForCompare(parent).toLowerCase();
  const childKey = normalizeForCompare(child).toLowerCase();
  if (parentKey.length === 0) {
    return false;
  }
  if (childKey === parentKey) {
    return true;
  }
  const prefix = parentKey.endsWith('/') ? parentKey : `${parentKey}/`;
  return childKey.startsWith(prefix);
}
