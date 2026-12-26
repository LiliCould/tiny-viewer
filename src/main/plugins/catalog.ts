import { createHash } from 'node:crypto';
import { AppError } from '../../shared/errors';
import { PLUGIN_CATALOG_URL } from '../../shared/constants/plugin';
import { PLUGIN_CATALOG_PUBLIC_KEY } from '../../shared/constants/pluginPublicKey';
import { PluginCatalogSchema, type PluginCatalog } from '../../shared/schemas/plugin';
import { verifyCatalogSignature } from './crypto';
import { downloadBytes, type PluginFetch } from './downloader';

export interface CatalogLoadOptions {
  fetchImpl?: PluginFetch;
  preferredSource?: 'direct' | 'gh-proxy.com' | 'gh-proxy.org' | 'cdn.gh-proxy.org' | 'ghproxy.net';
  publicKeyPem?: string;
}

export async function loadCatalog(
  options: CatalogLoadOptions = {},
): Promise<{ catalog: PluginCatalog; indexBytes: Uint8Array }> {
  const publicKey = options.publicKeyPem ?? PLUGIN_CATALOG_PUBLIC_KEY;
  const { bytes } = await downloadBytes(PLUGIN_CATALOG_URL, {
    ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
    ...(options.preferredSource === undefined ? {} : { preferredSource: options.preferredSource }),
    maxBytes: 1024 * 1024,
  });
  const { bytes: signatureBytes } = await downloadBytes(`${PLUGIN_CATALOG_URL}.sig`, {
    ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
    ...(options.preferredSource === undefined ? {} : { preferredSource: options.preferredSource }),
    maxBytes: 4096,
  });
  const signature = new TextDecoder().decode(signatureBytes);
  if (!verifyCatalogSignature(bytes, signature, publicKey)) {
    throw new AppError('PLUGIN_CATALOG_INVALID');
  }
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new AppError('PLUGIN_CATALOG_INVALID');
  }
  const parsed = PluginCatalogSchema.safeParse(raw);
  if (!parsed.success) throw new AppError('PLUGIN_CATALOG_INVALID');
  return { catalog: parsed.data, indexBytes: bytes };
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}
