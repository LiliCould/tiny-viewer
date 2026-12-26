import { PLUGIN_API_VERSION } from '../../shared/constants/plugin';

type CodeBlockRenderer = (source: string, element: HTMLElement) => Promise<void> | void;
const codeRenderers = new Map<string, CodeBlockRenderer>();

export interface PluginModuleDescriptor {
  id: string;
  version: string;
  entryUrl: string;
}

export async function loadOfficialPlugins(
  modules: readonly PluginModuleDescriptor[],
): Promise<void> {
  codeRenderers.clear();
  for (const pluginModule of modules) {
    try {
      const imported: unknown = await import(/* @vite-ignore */ pluginModule.entryUrl);
      const candidate = imported as {
        default?: { activate?: (ctx: unknown) => Promise<void> | void };
      };
      await candidate.default?.activate?.({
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
