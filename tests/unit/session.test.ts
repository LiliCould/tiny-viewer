import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSessionStore } from '../../src/main/session/store';
import { createSessionRecorder, snapshotRegistry } from '../../src/main/session/recorder';
import { restoreSessionWindows } from '../../src/main/session/restore';
import { createWindowRegistry } from '../../src/main/window/registry';

const dirs: string[] = [];
function tempDir() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'tv-session-'));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('session persistence', () => {
  it('stores snapshots skipping empty welcome windows', () => {
    const dir = tempDir();
    const store = createSessionStore({ directory: dir });
    const registry = createWindowRegistry();
    registry.add({
      id: 'w1',
      kind: 'workspace',
      workspacePath: null,
      filePaths: [],
      allowedRoots: [],
    });
    registry.add({
      id: 'w2',
      kind: 'workspace',
      workspacePath: dir,
      filePaths: [path.join(dir, 'a.md'), path.join(dir, 'b.md')],
      activeFilePath: path.join(dir, 'b.md'),
      allowedRoots: [dir],
    });
    expect(snapshotRegistry(registry).windows).toHaveLength(1);
    const recorder = createSessionRecorder({ store, registry, debounceMs: 1 });
    recorder.flush();
    expect(store.load().windows[0]?.activeFilePath).toBe(path.join(dir, 'b.md'));
    recorder.dispose();
  });

  it('restores windows/files and skips missing paths', async () => {
    const dir = tempDir();
    const store = createSessionStore({ directory: dir });
    const existing = path.join(dir, 'a.md');
    const missing = path.join(dir, 'missing.md');
    writeFileSync(existing, '# hi', 'utf8');
    store.save({
      schemaVersion: 1,
      windows: [
        {
          kind: 'workspace',
          workspacePath: dir,
          filePaths: [existing, missing],
          activeFilePath: existing,
        },
      ],
    });
    const createWindow = vi.fn();
    const openFile = vi.fn();
    const result = await restoreSessionWindows({ store, createWindow, openFile });
    expect(result.restored).toBe(1);
    expect(result.skipped).toEqual([missing]);
    expect(createWindow).toHaveBeenCalledWith({
      kind: 'workspace',
      workspacePath: dir,
      filePath: existing,
    });
    expect(openFile).toHaveBeenCalledWith(existing);
  });

  it('does nothing when restore is disabled', async () => {
    const store = createSessionStore({ directory: tempDir() });
    const createWindow = vi.fn();
    expect(
      await restoreSessionWindows({
        store,
        createWindow,
        openFile: vi.fn(),
        restoreEnabled: false,
      }),
    ).toEqual({ restored: 0, skipped: [] });
    expect(createWindow).not.toHaveBeenCalled();
  });
});
