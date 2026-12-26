import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { loadCatalog, sha256Hex } from '../../src/main/plugins/catalog';
import { verifyCatalogSignature } from '../../src/main/plugins/crypto';
import { downloadBytes, sourceOrder } from '../../src/main/plugins/downloader';
import { createPluginService } from '../../src/main/plugins/service';
import { createPluginStateStore } from '../../src/main/plugins/stateStore';
import { extractPluginZip } from '../../src/main/plugins/zip';
import { PLUGIN_CATALOG_URL, type PluginSourceId } from '../../src/shared/constants/plugin';
import { PLUGIN_CATALOG_PUBLIC_KEY } from '../../src/shared/constants/pluginPublicKey';

const dirs: string[] = [];
function tempDir() {
  const d = mkdtempSync(path.join(os.tmpdir(), 'tv-pdownload-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function responseBytes(bytes: Uint8Array, ok = true) {
  return {
    ok,
    status: ok ? 200 : 500,
    headers: { get: () => null },
    arrayBuffer: async () => {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      return copy.buffer;
    },
  };
}

describe('plugin download security and catalog', () => {
  it('orders sources with direct last and falls back across proxies', async () => {
    expect(sourceOrder('gh-proxy.com').at(-1)).toBe('direct');
    const calls: string[] = [];
    const result = await downloadBytes('https://github.com/a/b', {
      preferredSource: 'gh-proxy.com',
      fetchImpl: async (url) => {
        calls.push(url);
        if (calls.length === 1) throw new Error('boom');
        return responseBytes(new Uint8Array([1, 2, 3]));
      },
    });
    expect(result.sourceId).toBe('gh-proxy.org');
    expect(calls).toHaveLength(2);
  });

  it('verifies signed catalog and rejects tampered bytes', async () => {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const pub = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const index = JSON.stringify({ schemaVersion: 1, plugins: [] });
    const bytes = new TextEncoder().encode(index);
    const sig = new TextEncoder().encode(sign(null, bytes, privateKey).toString('base64'));
    expect(PLUGIN_CATALOG_URL).toContain('plugins/index.json');
    expect(verifyCatalogSignature(bytes, new TextDecoder().decode(sig), pub)).toBe(true);
    expect(
      verifyCatalogSignature(new TextEncoder().encode('{}'), new TextDecoder().decode(sig), pub),
    ).toBe(false);
    const loaded = await loadCatalog({
      publicKeyPem: pub,
      preferredSource: 'direct',
      fetchImpl: async (url) => (url.endsWith('.sig') ? responseBytes(sig) : responseBytes(bytes)),
    });
    expect(loaded.catalog.plugins).toEqual([]);
  });

  it('rejects zip traversal entries', () => {
    const zip = zipSync({ '../evil.txt': strToU8('x') });
    expect(() => extractPluginZip(zip)).toThrow();
    expect(extractPluginZip(zipSync({ 'manifest.json': strToU8('{}') }))).toHaveProperty(
      'manifest.json',
    );
  });

  it('installs verified plugin packages and checks integrity', async () => {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const pub = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const manifest = {
      schemaVersion: 1,
      id: 'mermaid',
      name: { 'zh-CN': 'Mermaid' },
      description: {},
      version: '1.0.0',
      apiVersion: 1,
      minAppVersion: '0.1.0',
      entry: 'index.js',
    };
    const zip = zipSync({
      'manifest.json': strToU8(JSON.stringify(manifest)),
      'index.js': strToU8('export default {}'),
    });
    const hash = sha256Hex(zip);
    const catalog = {
      schemaVersion: 1,
      plugins: [
        {
          id: 'mermaid',
          name: { 'zh-CN': 'Mermaid' },
          description: {},
          latest: '1.0.0',
          versions: [
            {
              version: '1.0.0',
              apiVersion: 1,
              minAppVersion: '0.1.0',
              downloadUrl: 'https://example.com/m.tvplugin',
              sha256: hash,
              size: zip.byteLength,
            },
          ],
        },
      ],
    };
    const indexBytes = new TextEncoder().encode(JSON.stringify(catalog));
    const sig = new TextEncoder().encode(sign(null, indexBytes, privateKey).toString('base64'));
    const fetchImpl = async (url: string) => {
      if (url.includes('index.json.sig')) return responseBytes(sig);
      if (url.includes('index.json')) return responseBytes(indexBytes);
      return responseBytes(zip);
    };
    const root = tempDir();
    const store = createPluginStateStore({ directory: root });
    const service = createPluginService({
      pluginsRoot: path.join(root, 'plugins'),
      appVersion: '0.2.0',
      stateStore: store,
      fetchImpl,
      publicKeyPem: pub,
    });
    const state = await service.install({
      id: 'mermaid',
      sourceId: 'gh-proxy.com' as PluginSourceId,
    });
    expect(state.installed.mermaid).toEqual({ version: '1.0.0', enabled: true });
    expect(createPluginStateStore({ directory: root }).get().installed.mermaid?.version).toBe(
      '1.0.0',
    );
    expect(PLUGIN_CATALOG_PUBLIC_KEY.length).toBeGreaterThan(0);
  });
});
