import {
  ASSET_PROTOCOL,
  ASSET_URL_HOST,
  REMOTE_IMAGE_PROTOCOLS,
} from '../../shared/constants/markdown';
import { parentFolder } from '../features/documents/pathUtils';

export type ImageResolution =
  { kind: 'asset'; url: string } | { kind: 'remote'; url: string } | { kind: 'blocked' };

const SCHEME_PATTERN = /^([A-Za-z][A-Za-z0-9+.-]*:)/u;
const WINDOWS_ABSOLUTE_PATTERN = /^[A-Za-z]:[\\/]/u;

export function buildAssetUrl(baseDir: string, relativePath: string): string {
  const base = encodeURIComponent(baseDir);
  const path = encodeURIComponent(relativePath);
  return `${ASSET_PROTOCOL}://${ASSET_URL_HOST}/?base=${base}&path=${path}`;
}

export function resolveImageSource(src: string, docFilePath: string | null): ImageResolution {
  const raw = src.trim();
  if (raw.length === 0) {
    return { kind: 'blocked' };
  }
  if (raw.startsWith('//') || raw.startsWith('/') || raw.startsWith('\\')) {
    return { kind: 'blocked' };
  }
  if (WINDOWS_ABSOLUTE_PATTERN.test(raw)) {
    return { kind: 'blocked' };
  }

  const schemeMatch = SCHEME_PATTERN.exec(raw);
  if (schemeMatch) {
    const scheme = (schemeMatch[1] ?? '').toLowerCase();
    if (!(REMOTE_IMAGE_PROTOCOLS as readonly string[]).includes(scheme)) {
      return { kind: 'blocked' };
    }
    try {
      void new URL(raw);
    } catch {
      return { kind: 'blocked' };
    }
    return { kind: 'remote', url: raw };
  }

  if (docFilePath === null) {
    return { kind: 'blocked' };
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return { kind: 'blocked' };
  }
  const normalized = decoded.replace(/\\/gu, '/');
  if (normalized.length === 0 || normalized.startsWith('/')) {
    return { kind: 'blocked' };
  }
  return {
    kind: 'asset',
    url: buildAssetUrl(parentFolder(docFilePath), normalized),
  };
}
