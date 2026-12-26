import { AppError } from '../../shared/errors';
import {
  PLUGIN_LIMITS,
  PLUGIN_SOURCE_IDS,
  PLUGIN_SOURCE_PREFIX,
  type PluginSourceId,
} from '../../shared/constants/plugin';

export interface FetchLikeResponse {
  ok: boolean;
  status: number;
  headers?: { get(name: string): string | null };
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type PluginFetch = (
  url: string,
  init: { signal: AbortSignal },
) => Promise<FetchLikeResponse>;

export function buildSourceUrl(url: string, sourceId: PluginSourceId): string {
  return `${PLUGIN_SOURCE_PREFIX[sourceId]}${url}`;
}

export function sourceOrder(preferred: PluginSourceId): PluginSourceId[] {
  const order: PluginSourceId[] = [preferred];
  for (const id of PLUGIN_SOURCE_IDS) {
    if (!order.includes(id)) order.push(id);
  }
  return [...order.filter((id) => id !== 'direct'), 'direct'];
}

export async function downloadBytes(
  url: string,
  options: {
    preferredSource?: PluginSourceId;
    maxBytes?: number;
    fetchImpl?: PluginFetch;
    timeoutMs?: number;
  } = {},
): Promise<{ bytes: Uint8Array; sourceId: PluginSourceId }> {
  const fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const maxBytes = options.maxBytes ?? PLUGIN_LIMITS.packageMaxBytes;
  const timeoutMs = options.timeoutMs ?? PLUGIN_LIMITS.downloadTimeoutMs;
  const order = sourceOrder(options.preferredSource ?? 'gh-proxy.com');
  const errors: string[] = [];
  for (const sourceId of order) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(buildSourceUrl(url, sourceId), {
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
      const lengthHeader = response.headers?.get('content-length');
      if (lengthHeader && Number(lengthHeader) > maxBytes) throw new Error('TOO_LARGE');
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength > maxBytes) throw new Error('TOO_LARGE');
      return { bytes: new Uint8Array(buffer), sourceId };
    } catch (error) {
      errors.push(`${sourceId}:${error instanceof Error ? error.message : String(error)}`);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new AppError('PLUGIN_DOWNLOAD_FAILED', { reason: errors.slice(0, 3).join('; ') });
}
