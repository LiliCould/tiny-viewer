export const BUILTIN_PLUGIN_IDS = [
  'task-list',
  'footnote',
  'math',
  'front-matter',
  'inline-html',
] as const;
export type BuiltinPluginId = (typeof BUILTIN_PLUGIN_IDS)[number];

export const DEFAULT_BUILTIN_PLUGIN_STATE: Readonly<Record<BuiltinPluginId, boolean>> = {
  'task-list': true,
  footnote: true,
  math: true,
  'front-matter': true,
  'inline-html': false,
};

export const OFFICIAL_PLUGIN_IDS = ['mermaid'] as const;
export type OfficialPluginId = (typeof OFFICIAL_PLUGIN_IDS)[number];

export const PLUGIN_SOURCE_IDS = [
  'direct',
  'gh-proxy.com',
  'gh-proxy.org',
  'cdn.gh-proxy.org',
  'ghproxy.net',
] as const;
export type PluginSourceId = (typeof PLUGIN_SOURCE_IDS)[number];

export const PLUGIN_SOURCE_PREFIX: Readonly<Record<PluginSourceId, string>> = {
  direct: '',
  'gh-proxy.com': 'https://gh-proxy.com/',
  'gh-proxy.org': 'https://gh-proxy.org/',
  'cdn.gh-proxy.org': 'https://cdn.gh-proxy.org/',
  'ghproxy.net': 'https://ghproxy.net/',
};

export const PLUGIN_CATALOG_URL =
  'https://raw.githubusercontent.com/LiliCould/tiny-viewer/main/plugins/index.json';

export const PLUGIN_ASSET_PROTOCOL = 'tv-plugin';
export const PLUGIN_API_VERSION = 1;

export const PLUGIN_LIMITS = {
  catalogMaxBytes: 1024 * 1024,
  packageMaxBytes: 64 * 1024 * 1024,
  downloadTimeoutMs: 15000,
  maxExtractedFiles: 500,
  maxExtractedBytes: 128 * 1024 * 1024,
} as const;

export const PLUGIN_VIEWER_IDS = {
  minimize: 'window.minimize',
  maximize: 'window.maximize',
} as const;
