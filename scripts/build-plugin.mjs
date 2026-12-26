import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { zipSync } from 'fflate';

const root = process.cwd();
const pluginId = process.argv[2] ?? 'mermaid';
const pluginDir = path.join(root, 'plugins', pluginId);
const manifest = JSON.parse(readFileSync(path.join(pluginDir, 'manifest.json'), 'utf8'));
const outDir = path.join(root, 'dist', 'plugins');
mkdirSync(outDir, { recursive: true });
const stage = path.join(outDir, `.stage-${pluginId}`);
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
cpSync(path.join(pluginDir, 'manifest.json'), path.join(stage, 'manifest.json'));
cpSync(path.join(pluginDir, 'index.js'), path.join(stage, 'index.js'));
if (pluginId === 'mermaid') {
  const distDir = path.join(root, 'node_modules', 'mermaid', 'dist');
  cpSync(path.join(distDir, 'mermaid.esm.min.mjs'), path.join(stage, 'mermaid.esm.min.mjs'));
  cpSync(path.join(distDir, 'chunks'), path.join(stage, 'chunks'), { recursive: true });
}
const files = {};
// ZIP DOS 时间使用本地时区字段，必须用本地时间构造，保证跨时区 CI 产物哈希一致。
const FIXED_ZIP_MTIME = new Date(1980, 0, 1, 0, 0, 0);
const { readdirSync, statSync } = await import('node:fs');
function walk(dir, prefix = '') {
  for (const name of readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    if (statSync(full).isDirectory()) walk(full, rel);
    else files[rel] = new Uint8Array(readFileSync(full));
  }
}
walk(stage);
const zip = zipSync(files, { level: 6, mtime: FIXED_ZIP_MTIME });
const outFile = path.join(outDir, `tiny-viewer-plugin-${pluginId}-${manifest.version}.tvplugin`);
writeFileSync(outFile, zip);
rmSync(stage, { recursive: true, force: true });
console.log(JSON.stringify({ file: outFile, size: zip.byteLength, sha256: createHash('sha256').update(zip).digest('hex') }));
