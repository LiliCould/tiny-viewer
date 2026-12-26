import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { AppError } from '../../shared/errors';
import {
  PLUGIN_API_VERSION,
  PLUGIN_ASSET_PROTOCOL,
  type PluginSourceId,
} from '../../shared/constants/plugin';
import { comparePluginVersions, isSafePluginEntry } from '../../shared/pluginVersion';
import {
  PluginManifestSchema,
  type PluginCatalog,
  type PluginState,
} from '../../shared/schemas/plugin';
import { loadCatalog, sha256Hex } from './catalog';
import { downloadBytes, type PluginFetch } from './downloader';
import type { PluginStateStore } from './stateStore';
import { extractPluginZip } from './zip';

export interface PluginModuleDescriptor {
  id: string;
  version: string;
  apiVersion: number;
  minAppVersion: string;
  entryUrl: string;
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
  listModules(): PluginModuleDescriptor[];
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
      if (comparePluginVersions(options.appVersion, target.minAppVersion) < 0) {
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
      const manifestBytes = files['manifest.json'];
      if (!manifestBytes) {
        throw new AppError('PLUGIN_INSTALL_FAILED', { reason: 'manifest' });
      }
      let manifest;
      try {
        const parsed = PluginManifestSchema.safeParse(
          JSON.parse(new TextDecoder().decode(manifestBytes)),
        );
        if (!parsed.success) {
          throw new AppError('PLUGIN_INSTALL_FAILED', { reason: 'manifest' });
        }
        manifest = parsed.data;
      } catch (error) {
        if (error instanceof AppError) {
          throw error;
        }
        throw new AppError('PLUGIN_INSTALL_FAILED', { reason: 'manifest' });
      }
      if (
        manifest.id !== request.id ||
        manifest.version !== version ||
        manifest.apiVersion !== PLUGIN_API_VERSION ||
        !isSafePluginEntry(manifest.entry) ||
        files[manifest.entry] === undefined
      ) {
        throw new AppError('PLUGIN_INSTALL_FAILED', { reason: 'manifest' });
      }
      if (comparePluginVersions(options.appVersion, manifest.minAppVersion) < 0) {
        throw new AppError('PLUGIN_INCOMPATIBLE');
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

    listModules() {
      const state: PluginState = options.stateStore.get();
      const modules: PluginModuleDescriptor[] = [];
      for (const [id, installed] of Object.entries(state.installed)) {
        if (!installed.enabled) {
          continue;
        }
        const pluginDir = path.join(options.pluginsRoot, id, installed.version);
        try {
          const parsed = PluginManifestSchema.safeParse(
            JSON.parse(readFileSync(path.join(pluginDir, 'manifest.json'), 'utf8')),
          );
          if (!parsed.success) {
            continue;
          }
          const manifest = parsed.data;
          if (
            manifest.id !== id ||
            manifest.version !== installed.version ||
            manifest.apiVersion !== PLUGIN_API_VERSION ||
            comparePluginVersions(options.appVersion, manifest.minAppVersion) < 0 ||
            !isSafePluginEntry(manifest.entry) ||
            !existsSync(path.join(pluginDir, ...manifest.entry.split('/')))
          ) {
            continue;
          }
          modules.push({
            id,
            version: installed.version,
            apiVersion: manifest.apiVersion,
            minAppVersion: manifest.minAppVersion,
            entryUrl: `${PLUGIN_ASSET_PROTOCOL}://plugin/${id}/${installed.version}/${manifest.entry}`,
          });
        } catch {
          // 缺失或损坏的插件清单元数据不暴露给渲染进程。
        }
      }
      return modules;
    },
  };
}
