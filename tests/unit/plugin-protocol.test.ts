import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { handlePluginRequest } from '../../src/main/plugins/protocol';

const dirs: string[] = [];

function setupFixture() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'tv-plugin-protocol-'));
  dirs.push(root);
  const pluginDir = path.join(root, 'mermaid', '1.0.0');
  mkdirSync(pluginDir, { recursive: true });
  writeFileSync(path.join(pluginDir, 'index.js'), 'export default {};', 'utf8');
  writeFileSync(path.join(pluginDir, 'manifest.json'), '{}', 'utf8');
  writeFileSync(path.join(root, 'secret.txt'), 'secret', 'utf8');
  return root;
}

function request(url: string): Request {
  return { url } as Request;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('tv-plugin protocol', () => {
  it('serves whitelisted plugin files with the right MIME type', async () => {
    const root = setupFixture();
    const response = await handlePluginRequest(
      request('tv-plugin://plugin/mermaid/1.0.0/index.js'),
      root,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/javascript');
    expect(await response.text()).toBe('export default {};');
  });

  it('rejects path traversal, non-whitelisted extensions and wrong hosts', async () => {
    const root = setupFixture();
    for (const url of [
      'tv-plugin://plugin/mermaid/1.0.0/..%2F..%2Fsecret.txt',
      'tv-plugin://plugin/mermaid/1.0.0/../../../secret.txt',
      'tv-plugin://plugin/mermaid/1.0.0/..%5C..%5Csecret.txt',
      'tv-plugin://plugin/mermaid/1.0.0/index.exe',
      'tv-plugin://plugin/mermaid/1.0.0/missing.js',
      'tv-plugin://other/mermaid/1.0.0/index.js',
      'tv-plugin://plugin/../1.0.0/index.js',
    ]) {
      const response = await handlePluginRequest(request(url), root);
      expect(response.status, url).toBe(404);
    }
  });
});
