import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createPluginStateStore } from '../../src/main/plugins/stateStore';
import { DEFAULT_BUILTIN_PLUGIN_STATE } from '../../src/shared/constants/plugin';

const dirs: string[] = [];
function tempDir() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'tv-plugin-state-'));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('plugin state store', () => {
  it('provides defaults and persists builtin/official enable state', () => {
    const store = createPluginStateStore({ directory: tempDir() });
    expect(store.get().builtins).toMatchObject(DEFAULT_BUILTIN_PLUGIN_STATE);
    store.setBuiltinEnabled('inline-html', true);
    expect(store.get().builtins['inline-html']).toBe(true);
    store.setInstalled('mermaid', '1.0.0', true);
    expect(store.get().installed.mermaid).toEqual({ version: '1.0.0', enabled: true });
    store.setInstalledEnabled('mermaid', false);
    expect(store.get().installed.mermaid?.enabled).toBe(false);
    store.removeInstalled('mermaid');
    expect(store.get().installed.mermaid).toBeUndefined();
  });
});
