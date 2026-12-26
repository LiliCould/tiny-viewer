import { unzipSync } from 'fflate';
import { AppError } from '../../shared/errors';
import { PLUGIN_LIMITS } from '../../shared/constants/plugin';

export function extractPluginZip(
  bytes: Uint8Array,
  limits: { maxFiles?: number; maxBytes?: number } = {},
): Record<string, Uint8Array> {
  const maxFiles = limits.maxFiles ?? PLUGIN_LIMITS.maxExtractedFiles;
  const maxBytes = limits.maxBytes ?? PLUGIN_LIMITS.maxExtractedBytes;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (file) => {
        const name = file.name.replace(/\\/gu, '/');
        if (name.startsWith('/') || name.split('/').includes('..') || name.includes('\0')) {
          return false;
        }
        return true;
      },
    });
  } catch {
    throw new AppError('PLUGIN_INSTALL_FAILED', { reason: 'zip' });
  }
  const entries = Object.entries(files);
  if (entries.length === 0 || entries.length > maxFiles) {
    throw new AppError('PLUGIN_INSTALL_FAILED', { reason: 'files' });
  }
  let total = 0;
  for (const [name, data] of entries) {
    total += data.byteLength;
    if (total > maxBytes) throw new AppError('PLUGIN_INSTALL_FAILED', { reason: 'size' });
    if (name.startsWith('/') || name.split('/').includes('..') || name.includes('\0')) {
      throw new AppError('PLUGIN_INSTALL_FAILED', { reason: 'path' });
    }
  }
  return files;
}
