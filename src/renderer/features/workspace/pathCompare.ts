/** 大小写不敏感、忽略尾部分隔符的路径比较，用于匹配当前项目与当前活动文件。 */
export function normalizePathForCompare(value: string): string {
  return value.replace(/[\\/]+$/u, '').toLowerCase();
}
