import { PLUGIN_API_VERSION } from '../../shared/constants/plugin';
import { comparePluginVersions } from '../../shared/pluginVersion';

type CodeBlockRenderer = (source: string, element: HTMLElement) => Promise<void> | void;
const codeRenderers = new Map<string, CodeBlockRenderer>();

export interface PluginModuleDescriptor {
  id: string;
  version: string;
  apiVersion: number;
  minAppVersion: string;
  entryUrl: string;
}

export interface LoadOfficialPluginsOptions {
  appVersion?: string;
}

function incompatibleReason(
  descriptor: PluginModuleDescriptor,
  appVersion: string | undefined,
): string | null {
  if (descriptor.apiVersion !== PLUGIN_API_VERSION) {
    return `apiVersion ${String(descriptor.apiVersion)} is not ${String(PLUGIN_API_VERSION)}`;
  }
  if (appVersion !== undefined && comparePluginVersions(appVersion, descriptor.minAppVersion) < 0) {
    return `requires app ${descriptor.minAppVersion}`;
  }
  return null;
}

export async function loadOfficialPlugins(
  modules: readonly PluginModuleDescriptor[],
  options: LoadOfficialPluginsOptions = {},
): Promise<void> {
  codeRenderers.clear();
  for (const pluginModule of modules) {
    const reason = incompatibleReason(pluginModule, options.appVersion);
    if (reason !== null) {
      console.warn(`Skipping incompatible plugin ${pluginModule.id}: ${reason}`);
      continue;
    }
    try {
      const imported: unknown = await import(/* @vite-ignore */ pluginModule.entryUrl);
      const candidate = imported as {
        default?: { activate?: (ctx: unknown) => Promise<void> | void };
      };
      const activate = candidate.default?.activate;
      if (typeof activate !== 'function') {
        console.warn(`Skipping plugin ${pluginModule.id}: missing activate function`);
        continue;
      }
      await activate({
        apiVersion: PLUGIN_API_VERSION,
        registerCodeBlockRenderer(language: string, renderer: CodeBlockRenderer) {
          codeRenderers.set(language, renderer);
        },
        registerMarkdownItPlugin() {
          // reserved for plugin API v1 extensions
        },
      });
    } catch (error) {
      console.warn(`Failed to load plugin ${pluginModule.id}`, error);
    }
  }
}

export function renderPluginCodeBlocks(container: HTMLElement, fallbackText: string): void {
  for (const element of Array.from(container.querySelectorAll<HTMLElement>('.tv-mermaid'))) {
    if (element.dataset.rendered === 'true') continue;
    const source = element.getAttribute('data-mermaid-source') ?? '';
    const renderer = codeRenderers.get('mermaid');
    if (!renderer) {
      element.textContent = fallbackText;
      continue;
    }
    void Promise.resolve(renderer(source, element))
      .then(() => {
        element.dataset.rendered = 'true';
      })
      .catch(() => {
        element.textContent = fallbackText;
      });
  }
}
