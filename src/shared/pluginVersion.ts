/** Compare two SemVer-like plugin versions (numeric major/minor/patch only). */
export function comparePluginVersions(a: string, b: string): number {
  const parse = (value: string): number[] =>
    (value.split('-')[0] ?? value).split('.').map((part) => Number.parseInt(part, 10) || 0);
  const left = parse(a);
  const right = parse(b);
  for (let index = 0; index < 3; index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff !== 0) {
      return diff;
    }
  }
  return 0;
}

/** A plugin entry path must stay relative and must not escape the plugin directory. */
export function isSafePluginEntry(entry: string): boolean {
  if (entry.length === 0 || entry.startsWith('/') || entry.includes('\\') || entry.includes('\0')) {
    return false;
  }
  return entry
    .split('/')
    .every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
}
