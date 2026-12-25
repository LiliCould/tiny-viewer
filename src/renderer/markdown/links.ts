import { MARKDOWN_EXTENSION } from '../../shared/constants/app';
import type { ErrorParams } from '../../shared/errors';
import { EXTERNAL_LINK_PROTOCOLS } from '../../shared/constants/markdown';
import { isPathWithin, parentFolder } from '../features/documents/pathUtils';

export type LinkResolution =
  | { kind: 'anchor'; anchor: string }
  | { kind: 'external'; url: string }
  | { kind: 'document'; path: string; fragment: string | null }
  | {
      kind: 'error';
      code: 'LINK_UNSUPPORTED' | 'PATH_OUTSIDE_ALLOWED_ROOTS';
      params: ErrorParams;
    };

const SCHEME_PATTERN = /^([A-Za-z][A-Za-z0-9+.-]*:)/u;
const WINDOWS_ABSOLUTE_PATTERN = /^[A-Za-z]:[\\/]/u;

function unsupported(href: string): LinkResolution {
  return { kind: 'error', code: 'LINK_UNSUPPORTED', params: { href } };
}

function decodeComponent(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function resolveRelativePath(baseDir: string, relativePath: string): string {
  const normalizedBase = baseDir.replace(/\\/gu, '/');
  const driveMatch = /^([A-Za-z]:)\/?/u.exec(normalizedBase);
  let rootPrefix = '';
  let baseRest = normalizedBase;
  if (driveMatch) {
    rootPrefix = driveMatch[1] ?? '';
    baseRest = normalizedBase.slice(driveMatch[0].length);
  } else if (normalizedBase.startsWith('/')) {
    rootPrefix = '/';
    baseRest = normalizedBase.slice(1);
  }

  const segments = baseRest.split('/').filter((segment) => segment.length > 0 && segment !== '.');
  const relativeSegments = relativePath.replace(/\\/gu, '/').split('/');
  for (const segment of relativeSegments) {
    if (segment.length === 0 || segment === '.') {
      continue;
    }
    if (segment === '..') {
      if (segments.length > 0) {
        segments.pop();
      }
      continue;
    }
    segments.push(segment);
  }

  const joined = segments.join('/');
  if (rootPrefix === '/') {
    return `/${joined}`;
  }
  if (rootPrefix.endsWith(':')) {
    return joined.length > 0 ? `${rootPrefix}/${joined}` : `${rootPrefix}/`;
  }
  return joined;
}

export function classifyMarkdownLink(
  href: string,
  docFilePath: string | null,
  allowedRoots: readonly string[],
): LinkResolution {
  const raw = href.trim();
  if (raw.length === 0) {
    return unsupported(raw);
  }

  if (raw.startsWith('#')) {
    const anchor = decodeComponent(raw.slice(1));
    return anchor === null ? unsupported(raw) : { kind: 'anchor', anchor };
  }

  if (WINDOWS_ABSOLUTE_PATTERN.test(raw) || raw.startsWith('\\\\') || raw.startsWith('//')) {
    return unsupported(raw);
  }

  const schemeMatch = SCHEME_PATTERN.exec(raw);
  if (schemeMatch) {
    const scheme = (schemeMatch[1] ?? '').toLowerCase();
    if (!(EXTERNAL_LINK_PROTOCOLS as readonly string[]).includes(scheme)) {
      return unsupported(raw);
    }
    try {
      void new URL(raw);
    } catch {
      return unsupported(raw);
    }
    return { kind: 'external', url: raw };
  }

  if (docFilePath === null) {
    return unsupported(raw);
  }

  const hashIndex = raw.indexOf('#');
  const beforeHash = hashIndex >= 0 ? raw.slice(0, hashIndex) : raw;
  const fragmentRaw = hashIndex >= 0 ? raw.slice(hashIndex + 1) : null;
  const queryIndex = beforeHash.indexOf('?');
  const pathPart = queryIndex >= 0 ? beforeHash.slice(0, queryIndex) : beforeHash;

  const decodedPath = decodeComponent(pathPart);
  if (decodedPath === null || decodedPath.length === 0) {
    return unsupported(raw);
  }
  const normalizedRelative = decodedPath.replace(/\\/gu, '/');
  if (normalizedRelative.startsWith('/')) {
    return unsupported(raw);
  }

  const resolved = resolveRelativePath(parentFolder(docFilePath), normalizedRelative);
  if (!resolved.toLowerCase().endsWith(MARKDOWN_EXTENSION)) {
    return unsupported(raw);
  }
  if (!allowedRoots.some((root) => isPathWithin(root, resolved))) {
    return {
      kind: 'error',
      code: 'PATH_OUTSIDE_ALLOWED_ROOTS',
      params: { path: resolved },
    };
  }

  let fragment: string | null = null;
  if (fragmentRaw !== null) {
    fragment = decodeComponent(fragmentRaw);
    if (fragment === null) {
      return unsupported(raw);
    }
  }

  return { kind: 'document', path: resolved, fragment };
}
