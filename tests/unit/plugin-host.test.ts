// @vitest-environment jsdom
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPluginService } from '../../src/main/plugins/service';
import { createPluginStateStore } from '../../src/main/plugins/stateStore';
import { loadOfficialPlugins, renderPluginCodeBlocks } from '../../src/renderer/plugins/host';

const dirs: string[] = [];

function tempDir() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'tv-plugin-host-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
  vi.restoreAllMocks();
});

function manifest(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    id: 'mermaid',
    name: { 'zh-CN': 'Mermaid' },
    description: {},
    version: '1.0.0',
    apiVersion: 1,
    minAppVersion: '0.2.0',
    entry: 'index.js',
    ...overrides,
  };
}

function installFixture(pluginsRoot: string, manifestValue: Record<string, unknown> = manifest()) {
  const pluginDir = path.join(pluginsRoot, 'mermaid', '1.0.0');
  mkdirSync(pluginDir, { recursive: true });
  writeFileSync(path.join(pluginDir, 'manifest.json'), JSON.stringify(manifestValue), 'utf8');
  writeFileSync(path.join(pluginDir, 'index.js'), 'export default {};', 'utf8');
}

describe('PluginService.listModules', () => {
  it('lists enabled installed plugin manifests with safe entry URLs', () => {
    const root = tempDir();
    const pluginsRoot = path.join(root, 'plugins');
    installFixture(pluginsRoot);
    const store = createPluginStateStore({ directory: root });
    store.setInstalled('mermaid', '1.0.0', true);
    const service = createPluginService({
      pluginsRoot,
      appVersion: '0.2.0',
      stateStore: store,
    });
    expect(service.listModules()).toEqual([
      {
        id: 'mermaid',
        version: '1.0.0',
        apiVersion: 1,
        minAppVersion: '0.2.0',
        entryUrl: 'tv-plugin://plugin/mermaid/1.0.0/index.js',
      },
    ]);
  });

  it('skips disabled, incompatible or malformed plugin manifests', () => {
    const root = tempDir();
    const pluginsRoot = path.join(root, 'plugins');
    installFixture(pluginsRoot, manifest({ apiVersion: 2 }));
    const store = createPluginStateStore({ directory: root });
    store.setInstalled('mermaid', '1.0.0', true);
    const service = createPluginService({
      pluginsRoot,
      appVersion: '0.2.0',
      stateStore: store,
    });
    expect(service.listModules()).toEqual([]);

    installFixture(pluginsRoot, manifest({ minAppVersion: '9.0.0' }));
    expect(service.listModules()).toEqual([]);

    installFixture(pluginsRoot, manifest({ entry: '../escape.js' }));
    expect(service.listModules()).toEqual([]);

    installFixture(pluginsRoot);
    store.setInstalledEnabled('mermaid', false);
    expect(service.listModules()).toEqual([]);
  });
});

describe('official plugin host', () => {
  it('loads compatible modules and registers code block renderers', async () => {
    const entryUrl = `data:text/javascript,${encodeURIComponent(
      'export default { activate(context) { context.registerCodeBlockRenderer("mermaid", (source, el) => { el.textContent = `rendered:${source}`; }); } };',
    )}`;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await loadOfficialPlugins(
      [
        {
          id: 'mermaid',
          version: '1.0.0',
          apiVersion: 1,
          minAppVersion: '0.2.0',
          entryUrl,
        },
      ],
      { appVersion: '0.2.0' },
    );
    expect(warn).not.toHaveBeenCalled();

    const container = document.createElement('div');
    const target = document.createElement('div');
    target.className = 'tv-mermaid';
    target.setAttribute('data-mermaid-source', 'graph TD; A-->B');
    container.append(target);
    renderPluginCodeBlocks(container, 'fallback');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(target.textContent).toBe('rendered:graph TD; A-->B');
  });

  it('rejects incompatible plugin API or minimum app versions before import', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const marker = '__tvIncompatiblePluginLoaded';
    const scope = globalThis as unknown as Record<string, unknown>;
    delete scope[marker];
    const entryUrl = `data:text/javascript,${encodeURIComponent(
      `globalThis.${marker} = true; export default { activate() {} };`,
    )}`;
    await loadOfficialPlugins(
      [
        {
          id: 'mermaid',
          version: '1.0.0',
          apiVersion: 2,
          minAppVersion: '0.1.0',
          entryUrl,
        },
        {
          id: 'mermaid',
          version: '1.0.0',
          apiVersion: 1,
          minAppVersion: '9.0.0',
          entryUrl,
        },
      ],
      { appVersion: '0.2.0' },
    );
    expect(scope[marker]).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
