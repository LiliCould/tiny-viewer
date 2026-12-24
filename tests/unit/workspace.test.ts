import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizePath } from '../../src/main/platform/path';
import { scanMarkdownTree } from '../../src/main/workspace/scanner';
import { createWorkspaceService } from '../../src/main/workspace/service';
import { watchWorkspace, type WorkspaceWatcher } from '../../src/main/workspace/watcher';
import { AppError } from '../../src/shared/errors';
import type { FileTreeNode } from '../../src/shared/types';

let tempDir: string;
const activeWatchers: WorkspaceWatcher[] = [];

beforeEach(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), 'tiny-viewer-workspace-'));
});

afterEach(async () => {
  while (activeWatchers.length > 0) {
    const watcher = activeWatchers.pop();
    await watcher?.close();
  }
  await rm(tempDir, { recursive: true, force: true });
});

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function waitFor(condition: () => boolean, timeoutMs = 5000): Promise<void> {
  const startedAt = Date.now();
  while (!condition()) {
    if (Date.now() - startedAt > timeoutMs) {
      throw new Error('Timed out waiting for condition');
    }
    await delay(20);
  }
}

describe('scanMarkdownTree', () => {
  it('collects only markdown files and non-empty directories, sorted and normalized', async () => {
    await writeFile(path.join(tempDir, 'a.md'), '# a');
    await writeFile(path.join(tempDir, 'B.MD'), '# b');
    await mkdir(path.join(tempDir, 'sub'));
    await writeFile(path.join(tempDir, 'sub', 'c.md'), '# c');
    await mkdir(path.join(tempDir, 'assets'));
    await writeFile(path.join(tempDir, 'assets', 'logo.png'), 'png');
    await mkdir(path.join(tempDir, 'empty'));
    await writeFile(path.join(tempDir, 'empty', 'x.txt'), 'txt');
    await mkdir(path.join(tempDir, '.hidden'));
    await writeFile(path.join(tempDir, '.hidden', 'h.md'), '# hidden');
    await mkdir(path.join(tempDir, 'node_modules'));
    await writeFile(path.join(tempDir, 'node_modules', 'n.md'), '# module');
    await mkdir(path.join(tempDir, 'empty-dir'));

    const root = normalizePath(tempDir);
    const tree = await scanMarkdownTree(`${root}${path.sep}`);

    expect(tree).toEqual([
      {
        type: 'directory',
        name: 'sub',
        path: path.join(root, 'sub'),
        children: [{ type: 'file', name: 'c.md', path: path.join(root, 'sub', 'c.md') }],
      },
      { type: 'file', name: 'a.md', path: path.join(root, 'a.md') },
      { type: 'file', name: 'B.MD', path: path.join(root, 'B.MD') },
    ]);
    const serialized = JSON.stringify(tree);
    expect(serialized).not.toContain('assets');
    expect(serialized).not.toContain('empty');
    expect(serialized).not.toContain('.hidden');
    expect(serialized).not.toContain('node_modules');
  });

  it('keeps nested markdown directories and sorts same-kind entries case-insensitively', async () => {
    const root = path.join(tempDir, '笔记 工作区');
    await mkdir(path.join(root, 'Zeta'), { recursive: true });
    await writeFile(path.join(root, 'Zeta', 'last.md'), '# z');
    await mkdir(path.join(root, 'alpha'), { recursive: true });
    await writeFile(path.join(root, 'alpha', 'first.md'), '# a');
    await mkdir(path.join(root, 'alpha', 'nested'), { recursive: true });
    await writeFile(path.join(root, 'alpha', 'nested', 'deep.Md'), '# deep');
    await writeFile(path.join(root, 'beta.md'), '# beta');
    await writeFile(path.join(root, 'Alpha.md'), '# alpha');

    const tree = await scanMarkdownTree(root);

    expect(tree.map((node) => `${node.type}:${node.name}`)).toEqual([
      'directory:alpha',
      'directory:Zeta',
      'file:Alpha.md',
      'file:beta.md',
    ]);
    const alpha = tree[0];
    expect(alpha.type).toBe('directory');
    if (alpha.type === 'directory') {
      expect(alpha.children).toEqual([
        {
          type: 'directory',
          name: 'nested',
          path: path.join(root, 'alpha', 'nested'),
          children: [
            {
              type: 'file',
              name: 'deep.Md',
              path: path.join(root, 'alpha', 'nested', 'deep.Md'),
            },
          ],
        },
        { type: 'file', name: 'first.md', path: path.join(root, 'alpha', 'first.md') },
      ]);
    }
  });
});

describe('watchWorkspace', () => {
  it('calls onChange after ready when a new markdown file appears', async () => {
    let calls = 0;
    const watcher = watchWorkspace(
      tempDir,
      () => {
        calls += 1;
      },
      { debounceMs: 30 },
    );
    activeWatchers.push(watcher);

    await watcher.ready;
    await writeFile(path.join(tempDir, 'new.md'), '# new');

    await waitFor(() => calls > 0);
    expect(calls).toBeGreaterThan(0);
  });

  it('ignores non-markdown files, hidden directories and node_modules', async () => {
    let calls = 0;
    const watcher = watchWorkspace(
      tempDir,
      () => {
        calls += 1;
      },
      { debounceMs: 30 },
    );
    activeWatchers.push(watcher);

    await watcher.ready;
    await writeFile(path.join(tempDir, 'note.txt'), 'txt');
    await mkdir(path.join(tempDir, '.hidden'));
    await writeFile(path.join(tempDir, '.hidden', 'h.md'), '# hidden');
    await mkdir(path.join(tempDir, 'node_modules'));
    await writeFile(path.join(tempDir, 'node_modules', 'n.md'), '# module');

    await delay(400);
    expect(calls).toBe(0);
  });

  it('stops emitting changes after close', async () => {
    let calls = 0;
    const watcher = watchWorkspace(
      tempDir,
      () => {
        calls += 1;
      },
      { debounceMs: 30 },
    );
    activeWatchers.push(watcher);

    await watcher.ready;
    await watcher.close();
    await writeFile(path.join(tempDir, 'after-close.md'), '# after');

    await delay(400);
    expect(calls).toBe(0);
  });
});

interface FakeWatcherInstance {
  root: string;
  onChange: () => void;
  close: ReturnType<typeof vi.fn<() => Promise<void>>>;
}

function createFakeWatch() {
  const instances: FakeWatcherInstance[] = [];
  const watch = vi.fn((root: string, onChange: () => void): WorkspaceWatcher => {
    const close = vi.fn(async () => {});
    instances.push({ root, onChange, close });
    return { ready: Promise.resolve(), close };
  });
  return { watch, instances };
}

describe('createWorkspaceService', () => {
  it('validates folders and returns normalized paths', async () => {
    const service = createWorkspaceService();
    const folder = path.join(tempDir, 'sub');
    await mkdir(folder);

    await expect(service.validateFolder(`${folder}${path.sep}`)).resolves.toBe(
      normalizePath(folder),
    );
    await expect(service.folderExists(folder)).resolves.toBe(true);
  });

  it('rejects missing folders and files with WORKSPACE_OPEN_FAILED', async () => {
    const service = createWorkspaceService();
    const missing = path.join(tempDir, 'missing');
    const file = path.join(tempDir, 'file.md');
    await writeFile(file, '# file');

    const missingError = await service.validateFolder(missing).catch((error: unknown) => error);
    expect(missingError).toBeInstanceOf(AppError);
    expect((missingError as AppError).code).toBe('WORKSPACE_OPEN_FAILED');

    const fileError = await service.validateFolder(file).catch((error: unknown) => error);
    expect(fileError).toBeInstanceOf(AppError);
    expect((fileError as AppError).code).toBe('WORKSPACE_OPEN_FAILED');

    await expect(service.folderExists(file)).resolves.toBe(false);
    await expect(service.folderExists(missing)).resolves.toBe(false);
  });

  it('delegates getTree to the injected scanner with a normalized root', async () => {
    const expected: FileTreeNode[] = [
      { type: 'file', name: 'a.md', path: path.join(normalizePath(tempDir), 'a.md') },
    ];
    const scan = vi.fn(async (_rootPath: string): Promise<FileTreeNode[]> => expected);
    const service = createWorkspaceService({ scan });

    const tree = await service.getTree(`${tempDir}${path.sep}`);

    expect(scan).toHaveBeenCalledWith(normalizePath(tempDir));
    expect(tree).toBe(expected);
  });

  it('shares one watcher among subscribers of the same workspace and closes it at zero', async () => {
    const fake = createFakeWatch();
    const service = createWorkspaceService({ watch: fake.watch });
    const root = normalizePath(tempDir);
    const seen: string[] = [];

    const unsubscribeFirst = service.subscribe(root, () => seen.push('first'));
    const unsubscribeSecond = service.subscribe(`${root}${path.sep}`, () => seen.push('second'));

    expect(fake.watch).toHaveBeenCalledTimes(1);
    expect(fake.instances).toHaveLength(1);
    expect(fake.instances[0]?.root).toBe(root);

    fake.instances[0]?.onChange();
    expect(seen).toEqual(['first', 'second']);

    unsubscribeFirst();
    expect(fake.instances[0]?.close).not.toHaveBeenCalled();
    fake.instances[0]?.onChange();
    expect(seen).toEqual(['first', 'second', 'second']);

    unsubscribeSecond();
    expect(fake.instances[0]?.close).toHaveBeenCalledTimes(1);
    // 重复取消订阅保持幂等。
    unsubscribeSecond();
    expect(fake.instances[0]?.close).toHaveBeenCalledTimes(1);

    fake.instances[0]?.onChange();
    expect(seen).toEqual(['first', 'second', 'second']);
  });

  it('counts every subscription independently even when the same listener is subscribed twice', () => {
    const fake = createFakeWatch();
    const service = createWorkspaceService({ watch: fake.watch });
    const root = normalizePath(tempDir);
    const listener = vi.fn();

    const unsubscribeFirst = service.subscribe(root, listener);
    const unsubscribeSecond = service.subscribe(root, listener);

    expect(fake.watch).toHaveBeenCalledTimes(1);
    fake.instances[0]?.onChange();
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribeFirst();
    expect(fake.instances[0]?.close).not.toHaveBeenCalled();
    fake.instances[0]?.onChange();
    expect(listener).toHaveBeenCalledTimes(3);

    unsubscribeSecond();
    expect(fake.instances[0]?.close).toHaveBeenCalledTimes(1);
    fake.instances[0]?.onChange();
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('uses separate watchers for different workspaces', () => {
    const fake = createFakeWatch();
    const service = createWorkspaceService({ watch: fake.watch });
    const firstRoot = path.join(tempDir, 'one');
    const secondRoot = path.join(tempDir, 'two');

    const unsubscribeFirst = service.subscribe(firstRoot, () => {});
    service.subscribe(secondRoot, () => {});

    expect(fake.watch).toHaveBeenCalledTimes(2);
    unsubscribeFirst();
    expect(fake.instances[0]?.close).toHaveBeenCalledTimes(1);
    expect(fake.instances[1]?.close).not.toHaveBeenCalled();
  });

  it('stopAll closes every active watcher and ignores later notifications', async () => {
    const fake = createFakeWatch();
    const service = createWorkspaceService({ watch: fake.watch });
    const seen: string[] = [];
    service.subscribe(path.join(tempDir, 'one'), () => seen.push('one'));
    service.subscribe(path.join(tempDir, 'two'), () => seen.push('two'));

    await service.stopAll();

    expect(fake.instances).toHaveLength(2);
    expect(fake.instances[0]?.close).toHaveBeenCalledTimes(1);
    expect(fake.instances[1]?.close).toHaveBeenCalledTimes(1);
    fake.instances[0]?.onChange();
    fake.instances[1]?.onChange();
    expect(seen).toEqual([]);
  });
});
