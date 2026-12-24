import path from 'node:path';

/**
 * The single place that branches on the host platform for path comparison.
 * Windows paths are compared case-insensitively; other platforms keep case.
 */
const CASE_INSENSITIVE_PATHS = process.platform === 'win32';

/** Resolve to an absolute, separator-normalized path without trailing separators. */
export function normalizePath(input: string): string {
  return path.resolve(input);
}

/** Stable comparison key for the same location (case-folded on Windows). */
export function pathKey(input: string): string {
  const normalized = normalizePath(input);
  return CASE_INSENSITIVE_PATHS ? normalized.toLowerCase() : normalized;
}

/**
 * True when `child` is `parent` itself or a descendant of `parent`.
 * Equality counts as inside so callers can treat an opened file whose own
 * path is an allowed root as being within the allowed roots.
 */
export function isPathInside(parent: string, child: string): boolean {
  const relative = path.relative(pathKey(parent), pathKey(child));
  if (relative === '') {
    return true;
  }
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}
