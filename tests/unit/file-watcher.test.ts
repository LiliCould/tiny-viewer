import { mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFileChangeWatcher, type FileChangeEvent } from '../../src/main/files/watcher';
import { hashContent } from '../../src/main/files/version';
import { normalizePath } from '../../src/main/platform/path';

let tempDir: string;

beforeEach(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), 'tiny-viewer-watcher-'));
});

afterEach(async () => {
  await rm(tempDir, { recursive: true, force: true });
});

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitUntil(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  const startedAt = Date.now();
  while (!predicate()) {
    if (Date.now() - startedAt > timeoutMs) {
      throw new Error('Timed out waiting for watcher event');
    }
    await delay(10);
  }
}

describe('createFileChangeWatcher', () => {
  it('emits changed when a tracked file is modified externally, ignoring initial tracking', async () => {
    const filePath = path.join(tempDir, '笔记 a.md');
    await writeFile(filePath, 'v1', 'utf8');
    const version = hashContent(await readFile(filePath));
    const events: FileChangeEvent[] = [];
    const watcher = createFileChangeWatcher({
      onEvent: (event) => events.push(event),
      debounceMs: 20,
    });
    try {
      await watcher.track([{ filePath, version, windowId: 'win-1' }]);
      await delay(100);
      expect(events).toEqual([]);

      await writeFile(filePath, 'v2 external', 'utf8');
      await waitUntil(() => events.length > 0);

      expect(events).toEqual([{ filePath: normalizePath(filePath), kind: 'changed' }]);
    } finally {
      await watcher.close();
    }
  });

  it('ignores own-save content changes after markSaved and reports later external edits', async () => {
    const filePath = path.join(tempDir, 'own-save.md');
    await writeFile(filePath, 'v1', 'utf8');
    const events: FileChangeEvent[] = [];
    const watcher = createFileChangeWatcher({
      onEvent: (event) => events.push(event),
      debounceMs: 20,
    });
    try {
      await watcher.track([{ filePath, version: hashContent(await readFile(filePath)) }], 'win-1');

      const savedBytes = Buffer.from('saved by app', 'utf8');
      await writeFile(filePath, savedBytes);
      watcher.markSaved(filePath, hashContent(savedBytes));
      await delay(120);
      expect(events).toEqual([]);

      // 同一内容再次触发底层 change 事件也应因哈希一致被忽略
      await writeFile(filePath, savedBytes);
      await delay(120);
      expect(events).toEqual([]);

      await writeFile(filePath, 'external edit', 'utf8');
      await waitUntil(() => events.length > 0);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ filePath: normalizePath(filePath), kind: 'changed' });
    } finally {
      await watcher.close();
    }
  });

  it('emits deleted when a tracked file is removed externally', async () => {
    const filePath = path.join(tempDir, 'deleted.md');
    await writeFile(filePath, 'v1', 'utf8');
    const events: FileChangeEvent[] = [];
    const watcher = createFileChangeWatcher({
      onEvent: (event) => events.push(event),
      debounceMs: 20,
    });
    try {
      await watcher.track([{ filePath, version: hashContent(await readFile(filePath)) }], 'win-1');
      await unlink(filePath);
      await waitUntil(() => events.length > 0);

      expect(events).toEqual([{ filePath: normalizePath(filePath), kind: 'deleted' }]);
    } finally {
      await watcher.close();
    }
  });

  it('stops reporting events after untrack for a window', async () => {
    const filePath = path.join(tempDir, 'untracked.md');
    await writeFile(filePath, 'v1', 'utf8');
    const events: FileChangeEvent[] = [];
    const watcher = createFileChangeWatcher({
      onEvent: (event) => events.push(event),
      debounceMs: 20,
    });
    try {
      await watcher.track([{ filePath, version: hashContent(await readFile(filePath)) }], 'win-1');
      watcher.untrack('win-1');
      await delay(60);

      await writeFile(filePath, 'after untrack', 'utf8');
      await delay(150);
      expect(events).toEqual([]);
    } finally {
      await watcher.close();
    }
  });
});
