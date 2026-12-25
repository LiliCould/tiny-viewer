import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadAsset, resolveAssetPath } from '../../src/main/protocol/asset';
import { ASSET_PROTOCOL, ASSET_URL_HOST } from '../../src/shared/constants/markdown';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function createRoot(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'tiny-viewer-asset-'));
  tempDirs.push(dir);
  return dir;
}

function assetUrl(base: string, relativePath: string): string {
  return `${ASSET_PROTOCOL}://${ASSET_URL_HOST}/?base=${encodeURIComponent(base)}&path=${encodeURIComponent(relativePath)}`;
}

describe('resolveAssetPath', () => {
  it('resolves paths inside allowed roots', () => {
    const root = createRoot();
    const base = path.join(root, 'notes');
    const url = assetUrl(base, 'img/a b.png');
    expect(resolveAssetPath(url, [root])).toBe(path.resolve(base, 'img/a b.png'));
  });

  it('rejects invalid urls, wrong host, outside roots and traversal', () => {
    const root = createRoot();
    const base = path.join(root, 'notes');
    expect(resolveAssetPath('not a url', [root])).toBeNull();
    expect(
      resolveAssetPath(`${ASSET_PROTOCOL}://other/?base=${encodeURIComponent(base)}&path=x.png`, [
        root,
      ]),
    ).toBeNull();
    expect(resolveAssetPath(`${ASSET_PROTOCOL}://local/`, [root])).toBeNull();
    expect(resolveAssetPath(assetUrl(base, '../../outside.png'), [root])).toBeNull();
    expect(resolveAssetPath(assetUrl(path.join(root, '..'), 'secret.png'), [root])).toBeNull();
    expect(resolveAssetPath(assetUrl(base, '/abs.png'), [root])).toBeNull();
    expect(
      resolveAssetPath(
        `${ASSET_PROTOCOL}://${ASSET_URL_HOST}/?base=${encodeURIComponent(base)}&path=%2e%2e%2f%2e%2e%2foutside.png`,
        [root],
      ),
    ).toBeNull();
  });
});

describe('loadAsset', () => {
  it('reads files with case-insensitive mime types', async () => {
    const root = createRoot();
    writeFileSync(path.join(root, 'image.PNG'), new Uint8Array([1, 2, 3]));
    writeFileSync(path.join(root, 'icon.svg'), '<svg/>');
    writeFileSync(path.join(root, 'pic.webp'), new Uint8Array([4]));

    const png = await loadAsset(assetUrl(root, 'image.PNG'), [root]);
    expect(png?.mimeType).toBe('image/png');
    expect(Array.from(png?.body ?? [])).toEqual([1, 2, 3]);

    expect((await loadAsset(assetUrl(root, 'icon.svg'), [root]))?.mimeType).toBe('image/svg+xml');
    expect((await loadAsset(assetUrl(root, 'pic.webp'), [root]))?.mimeType).toBe('image/webp');
    expect(await loadAsset(assetUrl(root, 'missing.png'), [root])).toBeNull();
    expect(await loadAsset(assetUrl(root, '..'), [root])).toBeNull();
    expect(
      await loadAsset(`${ASSET_PROTOCOL}://local/?base=${encodeURIComponent(root)}&path=dir`, [
        root,
      ]),
    ).toBeNull();
  });

  it('rejects symlink escapes via realpath', async () => {
    const root = createRoot();
    const target = path.join(root, 'link.png');
    const outside = path.join(root, '..', 'secret.png');
    const result = await loadAsset(assetUrl(root, 'link.png'), [root], {
      realpath: async (input) => (input === target ? outside : input),
      readFile: async () => new Uint8Array([1]),
    });
    expect(result).toBeNull();
  });
});
