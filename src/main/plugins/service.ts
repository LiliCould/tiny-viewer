import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { AppError } from '../../shared/errors';
import type { PluginSourceId } from '../../shared/constants/plugin';
import type { PluginCatalog } from '../../shared/schemas/plugin';
import { loadCatalog, sha256Hex } from './catalog';
import { downloadBytes, type PluginFetch } from './downloader';
import type { PluginStateStore } from './stateStore';
import { extractPluginZip } from './zip';

function compareVersions(a: string, b: string): number {
  const parse = (v: string) =>
    v
      .split('-')[0]!
      .split('.')
      .map((n) => Number.parseInt(n, 10));
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export interface PluginServiceOptions {
  pluginsRoot: string;
  appVersion: string;
  stateStore: PluginStateStore;
  fetchImpl?: PluginFetch;
  publicKeyPem?: string;
}

export interface PluginService {
  listCatalog(preferredSource?: PluginSourceId): Promise<PluginCatalog>;
  install(request: {
    id: string;
    version?: string;
    sourceId: PluginSourceId;
  }): Promise<ReturnType<PluginStateStore['get']>>;
  uninstall(id: string): Promise<ReturnType<PluginStateStore['get']>>;
  setEnabled(id: string, enabled: boolean): ReturnType<PluginStateStore['get']>;
}

export function createPluginService(options: PluginServiceOptions): PluginService {
  const base = {
    ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
    ...(options.publicKeyPem === undefined ? {} : { publicKeyPem: options.publicKeyPem }),
  };

  return {
    async listCatalog(preferredSource?: PluginSourceId): Promise<PluginCatalog> {
      const { catalog } = await loadCatalog({
        ...base,
        ...(preferredSource === undefined ? {} : { preferredSource }),
      });
      return catalog;
    },

    async install(request) {
      const { catalog } = await loadCatalog({
        ...base,
        preferredSource: request.sourceId,
      });
      const plugin = catalog.plugins.find((entry) => entry.id === request.id);
      if (!plugin) throw new AppError('PLUGIN_INSTALL_FAILED', { reason: 'not-found' });
      const version = request.version ?? plugin.latest;
      const target = plugin.versions.find((entry) => entry.version === version);
      if (!target) throw new AppError('PLUGIN_INSTALL_FAILED', { reason: 'version' });
      if (compareVersions(options.appVersion, target.minAppVersion) < 0) {
        throw new AppError('PLUGIN_INCOMPATIBLE');
      }
      const { bytes } = await downloadBytes(target.downloadUrl, {
        ...base,
        preferredSource: request.sourceId,
      });
      if (bytes.byteLength !== target.size || sha256Hex(bytes) !== target.sha256) {
        throw new AppError('PLUGIN_INSTALL_FAILED', { reason: 'integrity' });
      }
      const files = extractPluginZip(bytes);
      if (!files['manifest.json'] || !files['index.js']) {
        throw new AppError('PLUGIN_INSTALL_FAILED', { reason: 'manifest' });
      }
      const targetDir = path.join(options.pluginsRoot, request.id, version);
      try {
        rmSync(targetDir, { recursive: true, force: true });
        mkdirSync(targetDir, { recursive: true });
        for (const [name, data] of Object.entries(files)) {
          const dest = path.join(targetDir, ...name.split('/'));
          mkdirSync(path.dirname(dest), { recursive: true });
          writeFileSync(dest, data);
        }
      } catch {
        rmSync(targetDir, { recursive: true, force: true });
        throw new AppError('PLUGIN_INSTALL_FAILED', { reason: 'write' });
      }
      return options.stateStore.setInstalled(request.id, version, true);
    },

    async uninstall(id: string) {
      rmSync(path.join(options.pluginsRoot, id), { recursive: true, force: true });
      return options.stateStore.removeInstalled(id);
    },

    setEnabled(id: string, enabled: boolean) {
      return options.stateStore.setInstalledEnabled(id, enabled);
    },
  };
}
