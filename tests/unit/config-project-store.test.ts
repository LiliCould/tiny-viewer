import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createConfigStore, type KeyValueStore } from '../../src/main/config/store';
import { isPathInside, normalizePath, pathKey } from '../../src/main/platform/path';
import { createProjectStore } from '../../src/main/projects/store';
import { STORAGE_KEYS } from '../../src/shared/constants/storage';
import { AppError } from '../../src/shared/errors';

interface MemoryStore extends KeyValueStore {
  data: Map<string, unknown>;
}

function createMemoryStore(initial: Record<string, unknown> = {}): MemoryStore {
  const data = new Map<string, unknown>(Object.entries(initial));
  return {
    data,
    get(key) {
      return data.get(key);
    },
    set(key, value) {
      data.set(key, value);
    },
  };
}

interface ToggleWriteStore extends MemoryStore {
  setFailWrites(value: boolean): void;
}

function createToggleWriteStore(initial: Record<string, unknown> = {}): ToggleWriteStore {
  const data = new Map<string, unknown>(Object.entries(initial));
  let failWrites = true;
  return {
    data,
    setFailWrites(value: boolean) {
      failWrites = value;
    },
    get(key) {
      return data.get(key);
    },
    set(key, value) {
      if (failWrites) {
        throw new Error('write failed');
      }
      data.set(key, value);
    },
  };
}

const isWindows = process.platform === 'win32';
const rootDir = path.parse(process.cwd()).root;

describe('platform path helpers', () => {
  it('normalizes paths relative to the current directory and drops trailing separators', () => {
    const expected = path.resolve('foo', 'bar');
    expect(normalizePath(path.join('foo', '.', 'baz', '..', 'bar') + path.sep)).toBe(expected);
  });

  it.runIf(isWindows)(
    'normalizes Windows style separators, dot segments and trailing slash',
    () => {
      expect(normalizePath('C:/Users/测试/../测试/My Folder/')).toBe('C:\\Users\\测试\\My Folder');
    },
  );

  it('uses case-insensitive keys on Windows and preserves case elsewhere', () => {
    const mixed = path.join(rootDir, 'Users', 'TinyViewer', 'Docs');
    const upper = mixed.toUpperCase();
    if (isWindows) {
      expect(pathKey(mixed)).toBe(pathKey(upper));
      expect(pathKey(mixed + path.sep)).toBe(pathKey(mixed));
    } else {
      expect(pathKey(mixed)).not.toBe(pathKey(upper));
    }
  });

  it('detects paths inside a parent, including the parent itself', () => {
    const parent = path.join(rootDir, '工作 区', 'project');
    expect(isPathInside(parent, parent)).toBe(true);
    expect(isPathInside(parent, path.join(parent, 'docs', '说明.md'))).toBe(true);
    expect(isPathInside(parent, path.join(rootDir, '工作 区', 'project-other', 'a.md'))).toBe(
      false,
    );
    expect(isPathInside(parent, path.join(parent, '..', 'escape.md'))).toBe(false);
    expect(isPathInside(parent, path.join(rootDir, 'elsewhere'))).toBe(false);
  });

  it.runIf(isWindows)('compares parent/child paths case-insensitively on Windows', () => {
    expect(isPathInside('C:\\Work\\Docs', 'c:\\work\\docs\\sub\\a.md')).toBe(true);
    expect(isPathInside('C:\\Work\\Docs', 'c:\\work\\docs-other\\a.md')).toBe(false);
  });
});

describe('createConfigStore', () => {
  it('returns default settings when storage is empty without reporting an error', () => {
    const onError = vi.fn();
    const config = createConfigStore(createMemoryStore(), { onError });

    expect(config.get()).toEqual({ language: 'system', pageMode: 'multi-tab', theme: 'system' });
    expect(onError).not.toHaveBeenCalled();
  });

  it('merges a partial update while keeping other fields and persists the result', () => {
    const storage = createMemoryStore({
      [STORAGE_KEYS.settings]: { language: 'en-US', pageMode: 'multi-tab' },
    });
    const config = createConfigStore(storage);

    const updated = config.update({ language: 'zh-CN' });

    expect(updated).toEqual({ language: 'zh-CN', pageMode: 'multi-tab', theme: 'system' });
    expect(storage.data.get(STORAGE_KEYS.settings)).toEqual({
      language: 'zh-CN',
      pageMode: 'multi-tab',
      theme: 'system',
    });
    expect(createConfigStore(storage).get()).toEqual({
      language: 'zh-CN',
      pageMode: 'multi-tab',
      theme: 'system',
    });
  });

  it('persists a theme update while preserving language and page mode', () => {
    const storage = createMemoryStore();
    const config = createConfigStore(storage);

    expect(config.update({ theme: 'dark' })).toEqual({
      language: 'system',
      pageMode: 'multi-tab',
      theme: 'dark',
    });
    expect(createConfigStore(storage).get().theme).toBe('dark');
  });

  it('falls back to defaults and reports invalid stored settings without throwing', () => {
    const onError = vi.fn();
    const storage = createMemoryStore({
      [STORAGE_KEYS.settings]: { language: 'xx-YY', pageMode: 'not-a-mode' },
    });

    const config = createConfigStore(storage, { onError });

    expect(config.get()).toEqual({ language: 'system', pageMode: 'multi-tab', theme: 'system' });
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('falls back to defaults when the underlying store throws while reading', () => {
    const onError = vi.fn();
    const failingStore: KeyValueStore = {
      get() {
        throw new Error('corrupt file');
      },
      set() {},
    };

    const config = createConfigStore(failingStore, { onError });

    expect(config.get()).toEqual({ language: 'system', pageMode: 'multi-tab', theme: 'system' });
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('notifies listeners with the latest settings and stops after unsubscribe', () => {
    const config = createConfigStore(createMemoryStore());
    const first = vi.fn();
    const second = vi.fn();

    const unsubscribe = config.onChange(first);
    config.onChange(second);

    config.update({ pageMode: 'single-page' });
    expect(first).toHaveBeenCalledWith({
      language: 'system',
      pageMode: 'single-page',
      theme: 'system',
    });
    expect(second).toHaveBeenCalledWith({
      language: 'system',
      pageMode: 'single-page',
      theme: 'system',
    });

    unsubscribe();
    config.update({ language: 'en-US' });
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenLastCalledWith({
      language: 'en-US',
      pageMode: 'single-page',
      theme: 'system',
    });
  });

  it('rejects invalid updates without persisting or notifying listeners', () => {
    const storage = createMemoryStore();
    const config = createConfigStore(storage);
    const listener = vi.fn();
    config.onChange(listener);

    let caught: unknown;
    try {
      config.update({ pageMode: 'invalid-mode' as never });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AppError);
    expect((caught as AppError).code).toBe('INVALID_PAYLOAD');
    expect(config.get()).toEqual({ language: 'system', pageMode: 'multi-tab', theme: 'system' });
    expect(storage.data.has(STORAGE_KEYS.settings)).toBe(false);
    expect(listener).not.toHaveBeenCalled();
  });

  it('keeps in-memory settings unchanged and emits nothing when persistence fails', () => {
    const storage = createToggleWriteStore();
    const config = createConfigStore(storage);
    const listener = vi.fn();
    config.onChange(listener);

    expect(() => config.update({ pageMode: 'single-page' })).toThrow('write failed');
    expect(config.get()).toEqual({ language: 'system', pageMode: 'multi-tab', theme: 'system' });
    expect(storage.data.has(STORAGE_KEYS.settings)).toBe(false);
    expect(listener).not.toHaveBeenCalled();

    storage.setFailWrites(false);
    expect(config.update({ pageMode: 'single-page' })).toEqual({
      language: 'system',
      pageMode: 'single-page',
      theme: 'system',
    });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('createProjectStore', () => {
  it('adds a project with generated id, normalized path, basename and timestamp', () => {
    const storage = createMemoryStore();
    const projects = createProjectStore(storage);
    const folder = path.join(rootDir, '工作 区', '我的 项目') + path.sep;

    const added = projects.add(folder);

    expect(added.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    expect(added.path).toBe(normalizePath(folder));
    expect(added.name).toBe('我的 项目');
    expect(typeof added.addedAt).toBe('number');
    expect(projects.list()).toEqual([added]);
    expect(storage.data.get(STORAGE_KEYS.projects)).toEqual([added]);
  });

  it('uses the full normalized path as name when basename is empty', () => {
    const projects = createProjectStore(createMemoryStore());

    const added = projects.add(rootDir);

    expect(added.path).toBe(normalizePath(rootDir));
    expect(added.name).toBe(normalizePath(rootDir));
  });

  it('returns the existing record when adding the same folder with a trailing slash', () => {
    const projects = createProjectStore(createMemoryStore());
    const folder = path.join(rootDir, 'workspace', 'alpha');

    const first = projects.add(folder);
    const second = projects.add(folder + path.sep);

    expect(second).toEqual(first);
    expect(projects.list()).toHaveLength(1);
  });

  it.runIf(isWindows)('deduplicates folders that differ only by case on Windows', () => {
    const projects = createProjectStore(createMemoryStore());
    const folder = path.join(rootDir, 'Workspace', 'Alpha');

    const first = projects.add(folder);
    const second = projects.add(folder.toUpperCase());

    expect(second).toEqual(first);
    expect(projects.list()).toHaveLength(1);
    expect(projects.findByPath(folder.toUpperCase())).toEqual(first);
  });

  it('finds projects by normalized path and returns undefined for unknown folders', () => {
    const projects = createProjectStore(createMemoryStore());
    const folder = path.join(rootDir, 'workspace', 'beta');
    const added = projects.add(folder);

    expect(projects.findByPath(folder + path.sep)).toEqual(added);
    expect(projects.findByPath(path.join(rootDir, 'workspace', 'missing'))).toBeUndefined();
  });

  it('removes a project by id, persists the removal and reports missing ids', () => {
    const storage = createMemoryStore();
    const projects = createProjectStore(storage);
    const first = projects.add(path.join(rootDir, 'workspace', 'one'));
    const second = projects.add(path.join(rootDir, 'workspace', 'two'));

    expect(projects.remove(first.id)).toBe(true);
    expect(projects.list()).toEqual([second]);
    expect(storage.data.get(STORAGE_KEYS.projects)).toEqual([second]);
    expect(projects.remove(first.id)).toBe(false);
    expect(projects.remove('missing-id')).toBe(false);
  });

  it('falls back to an empty list and reports invalid stored project data', () => {
    const onError = vi.fn();
    const storage = createMemoryStore({
      [STORAGE_KEYS.projects]: [{ id: 'broken', path: 42 }],
    });

    const projects = createProjectStore(storage, { onError });

    expect(projects.list()).toEqual([]);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('rejects blank folder paths', () => {
    const projects = createProjectStore(createMemoryStore());

    expect(() => projects.add('   ')).toThrowError(AppError);
    expect(projects.list()).toEqual([]);
  });

  it('does not retain a project in memory or dedupe against it when persistence fails', () => {
    const storage = createToggleWriteStore();
    const projects = createProjectStore(storage);
    const folder = path.join(rootDir, 'workspace', 'gamma');

    expect(() => projects.add(folder)).toThrow('write failed');
    expect(projects.list()).toEqual([]);
    expect(projects.findByPath(folder)).toBeUndefined();
    expect(storage.data.has(STORAGE_KEYS.projects)).toBe(false);

    storage.setFailWrites(false);
    const added = projects.add(folder);
    expect(projects.list()).toEqual([added]);
  });

  it('keeps the project listed when removing fails to persist', () => {
    const storage = createToggleWriteStore();
    const projects = createProjectStore(storage);
    storage.setFailWrites(false);
    const added = projects.add(path.join(rootDir, 'workspace', 'delta'));
    storage.setFailWrites(true);

    expect(() => projects.remove(added.id)).toThrow('write failed');
    expect(projects.list()).toEqual([added]);
    expect(projects.findByPath(added.path)).toEqual(added);

    storage.setFailWrites(false);
    expect(projects.remove(added.id)).toBe(true);
    expect(projects.list()).toEqual([]);
  });
});
