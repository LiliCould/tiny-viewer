import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const pluginId = process.argv[2] ?? 'mermaid';
const manifest = JSON.parse(
  readFileSync(path.join(root, 'plugins', pluginId, 'manifest.json'), 'utf8'),
);
const index = JSON.parse(readFileSync(path.join(root, 'plugins', 'index.json'), 'utf8'));
const entry = index.plugins
  ?.find((plugin) => plugin.id === pluginId)
  ?.versions?.find((version) => version.version === manifest.version);
if (!entry) {
  console.error(`Missing catalog entry for ${pluginId}@${manifest.version}`);
  process.exit(1);
}
const filePath = path.join(
  root,
  'dist',
  'plugins',
  `tiny-viewer-plugin-${pluginId}-${manifest.version}.tvplugin`,
);
const bytes = readFileSync(filePath);
const sha256 = createHash('sha256').update(bytes).digest('hex');
if (bytes.byteLength !== entry.size || sha256 !== entry.sha256) {
  console.error(
    `Built package does not match plugins/index.json (size ${bytes.byteLength} vs ${entry.size}, sha256 ${sha256} vs ${entry.sha256})`,
  );
  process.exit(1);
}
console.log(`Plugin package ${pluginId}@${manifest.version} matches plugins/index.json`);
