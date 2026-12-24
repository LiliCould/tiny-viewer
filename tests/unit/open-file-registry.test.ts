import { describe, expect, it } from 'vitest';
import { createOpenFileRegistry, type OpenFileEntry } from '../../src/main/open/file-registry';
import { AppError } from '../../src/shared/errors';

function entry(overrides: Partial<OpenFileEntry> = {}): OpenFileEntry {
  return {
    filePath: 'C:\\Notes\\Project\\a.md',
    windowId: 'w1',
    tabId: 't1',
    ...overrides,
  };
}

function expectAppError(action: () => unknown, code: string): void {
  let thrown: unknown;
  try {
    action();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(AppError);
  expect((thrown as AppError).code).toBe(code);
}

describe('createOpenFileRegistry', () => {
  it('claims a file and finds it case-insensitively with slash differences', () => {
    const registry = createOpenFileRegistry();
    const claimed = entry();

    registry.claim(claimed);

    expect(registry.findByFile('C:\\Notes\\Project\\a.md')).toEqual(claimed);
    expect(registry.findByFile('c:/notes/project/A.MD')).toEqual(claimed);
    expect(registry.isPathOpen('C:\\NOTES\\PROJECT\\A.MD')).toBe(true);
    expect(registry.isPathOpen('C:\\Notes\\Project\\b.md')).toBe(false);
    expect(registry.findByFile('C:\\Notes\\Project\\b.md')).toBeUndefined();
    expect(registry.findByFile('   ')).toBeUndefined();
  });

  it('returns defensive copies from findByFile', () => {
    const registry = createOpenFileRegistry();
    registry.claim(entry());

    const found = registry.findByFile('C:\\Notes\\Project\\a.md');
    expect(found).not.toBeUndefined();
    if (found) {
      found.filePath = 'C:\\Tampered.md';
      found.windowId = 'other';
    }

    expect(registry.findByFile('C:\\Notes\\Project\\a.md')).toEqual(entry());
  });

  it('allows multiple tabs and windows to hold different files', () => {
    const registry = createOpenFileRegistry();
    registry.claim(entry({ tabId: 't1', filePath: 'C:\\Notes\\Project\\a.md' }));
    registry.claim(entry({ tabId: 't2', filePath: 'C:\\Notes\\Project\\b.md' }));
    registry.claim(entry({ windowId: 'w2', tabId: 't1', filePath: 'C:\\Notes\\Other\\c.md' }));

    expect(registry.findByFile('C:\\Notes\\Project\\a.md')?.tabId).toBe('t1');
    expect(registry.findByFile('C:\\Notes\\Project\\b.md')?.tabId).toBe('t2');
    expect(registry.findByFile('C:\\Notes\\Other\\c.md')?.windowId).toBe('w2');
  });

  it('rejects claiming a file already opened by another tab or window', () => {
    const registry = createOpenFileRegistry();
    registry.claim(entry());

    expectAppError(
      () =>
        registry.claim(entry({ windowId: 'w1', tabId: 't2', filePath: 'c:/notes/project/A.MD' })),
      'FILE_ALREADY_OPEN',
    );
    expectAppError(
      () =>
        registry.claim(
          entry({ windowId: 'w2', tabId: 't1', filePath: 'C:\\NOTES\\PROJECT\\A.MD' }),
        ),
      'FILE_ALREADY_OPEN',
    );
    expect(registry.findByFile('C:\\Notes\\Project\\a.md')).toEqual(entry());
  });

  it('treats claiming the same file again from the same window and tab as idempotent', () => {
    const registry = createOpenFileRegistry();
    const claimed = entry();
    registry.claim(claimed);

    expect(() => registry.claim({ ...claimed })).not.toThrow();
    expect(() => registry.claim({ ...claimed, filePath: 'c:/notes/project/A.MD' })).not.toThrow();

    expect(registry.findByFile('C:\\Notes\\Project\\a.md')).toEqual(claimed);
  });

  it('rejects rebinding the same tab to another path through claim', () => {
    const registry = createOpenFileRegistry();
    registry.claim(entry());

    expectAppError(
      () => registry.claim(entry({ filePath: 'C:\\Notes\\Project\\b.md' })),
      'INVALID_PAYLOAD',
    );
    expect(registry.findByFile('C:\\Notes\\Project\\b.md')).toBeUndefined();
    expect(registry.findByFile('C:\\Notes\\Project\\a.md')).toEqual(entry());
  });

  it('rejects blank identifiers and paths with INVALID_PAYLOAD', () => {
    const registry = createOpenFileRegistry();

    expectAppError(() => registry.claim(entry({ filePath: '   ' })), 'INVALID_PAYLOAD');
    expectAppError(() => registry.claim(entry({ windowId: '' })), 'INVALID_PAYLOAD');
    expectAppError(() => registry.claim(entry({ tabId: ' ' })), 'INVALID_PAYLOAD');
    expect(registry.findByFile('C:\\Notes\\Project\\a.md')).toBeUndefined();
  });

  it('releases a single tab and leaves other entries intact', () => {
    const registry = createOpenFileRegistry();
    registry.claim(entry({ tabId: 't1', filePath: 'C:\\Notes\\Project\\a.md' }));
    registry.claim(entry({ tabId: 't2', filePath: 'C:\\Notes\\Project\\b.md' }));
    registry.claim(entry({ windowId: 'w2', tabId: 't1', filePath: 'C:\\Notes\\Other\\c.md' }));

    registry.release('w1', 't1');

    expect(registry.findByFile('C:\\Notes\\Project\\a.md')).toBeUndefined();
    expect(registry.findByFile('C:\\Notes\\Project\\b.md')?.tabId).toBe('t2');
    expect(registry.findByFile('C:\\Notes\\Other\\c.md')?.windowId).toBe('w2');

    expect(() => registry.release('w1', 'missing')).not.toThrow();
    expect(() => registry.release('missing', 't1')).not.toThrow();
  });

  it('releases every tab of a window when tabId is omitted', () => {
    const registry = createOpenFileRegistry();
    registry.claim(entry({ tabId: 't1', filePath: 'C:\\Notes\\Project\\a.md' }));
    registry.claim(entry({ tabId: 't2', filePath: 'C:\\Notes\\Project\\b.md' }));
    registry.claim(entry({ windowId: 'w2', tabId: 't1', filePath: 'C:\\Notes\\Other\\c.md' }));

    registry.release('w1');

    expect(registry.findByFile('C:\\Notes\\Project\\a.md')).toBeUndefined();
    expect(registry.findByFile('C:\\Notes\\Project\\b.md')).toBeUndefined();
    expect(registry.findByFile('C:\\Notes\\Other\\c.md')?.windowId).toBe('w2');
  });

  it('releases all entries of a window with releaseWindow and is idempotent', () => {
    const registry = createOpenFileRegistry();
    registry.claim(entry({ tabId: 't1', filePath: 'C:\\Notes\\Project\\a.md' }));
    registry.claim(entry({ tabId: 't2', filePath: 'C:\\Notes\\Project\\b.md' }));
    registry.claim(entry({ windowId: 'w2', tabId: 't1', filePath: 'C:\\Notes\\Other\\c.md' }));

    registry.releaseWindow('w1');
    registry.releaseWindow('w1');
    registry.releaseWindow('missing');

    expect(registry.findByFile('C:\\Notes\\Project\\a.md')).toBeUndefined();
    expect(registry.findByFile('C:\\Notes\\Project\\b.md')).toBeUndefined();
    expect(registry.findByFile('C:\\Notes\\Other\\c.md')).toEqual(
      entry({ windowId: 'w2', tabId: 't1', filePath: 'C:\\Notes\\Other\\c.md' }),
    );
  });

  it('allows a released path to be claimed again', () => {
    const registry = createOpenFileRegistry();
    registry.claim(entry());
    registry.releaseWindow('w1');

    const reclaimed = entry({ windowId: 'w2', tabId: 't9' });
    expect(() => registry.claim(reclaimed)).not.toThrow();
    expect(registry.findByFile('C:\\Notes\\Project\\a.md')).toEqual(reclaimed);
  });

  it('rebinds a tab to a new path, freeing the old path', () => {
    const registry = createOpenFileRegistry();
    registry.claim(entry());

    registry.rebind('w1', 't1', 'C:\\Notes\\Project\\renamed.md');

    expect(registry.findByFile('C:\\Notes\\Project\\a.md')).toBeUndefined();
    expect(registry.isPathOpen('C:\\Notes\\Project\\a.md')).toBe(false);
    expect(registry.findByFile('c:/notes/project/RENAMED.md')).toEqual(
      entry({ filePath: 'C:\\Notes\\Project\\renamed.md' }),
    );

    expect(() =>
      registry.claim(entry({ windowId: 'w2', tabId: 't2', filePath: 'C:\\Notes\\Project\\a.md' })),
    ).not.toThrow();
  });

  it('rejects rebinding to a path already opened by another tab or window', () => {
    const registry = createOpenFileRegistry();
    registry.claim(entry({ tabId: 't1', filePath: 'C:\\Notes\\Project\\a.md' }));
    registry.claim(entry({ tabId: 't2', filePath: 'C:\\Notes\\Project\\b.md' }));
    registry.claim(entry({ windowId: 'w2', tabId: 't1', filePath: 'C:\\Notes\\Other\\c.md' }));

    expectAppError(() => registry.rebind('w1', 't1', 'c:/notes/project/B.MD'), 'FILE_ALREADY_OPEN');
    expectAppError(
      () => registry.rebind('w1', 't1', 'C:\\NOTES\\OTHER\\C.MD'),
      'FILE_ALREADY_OPEN',
    );

    expect(registry.findByFile('C:\\Notes\\Project\\a.md')?.tabId).toBe('t1');
    expect(registry.findByFile('C:\\Notes\\Project\\b.md')?.tabId).toBe('t2');
    expect(registry.findByFile('C:\\Notes\\Other\\c.md')?.windowId).toBe('w2');
  });

  it('allows rebinding a tab to its own path with different casing', () => {
    const registry = createOpenFileRegistry();
    registry.claim(entry());

    expect(() => registry.rebind('w1', 't1', 'c:/notes/project/A.MD')).not.toThrow();

    expect(registry.findByFile('C:\\Notes\\Project\\a.md')).toEqual(
      entry({ filePath: 'c:/notes/project/A.MD' }),
    );
  });

  it('rejects rebinding a tab that does not exist', () => {
    const registry = createOpenFileRegistry();

    expectAppError(
      () => registry.rebind('w1', 'missing', 'C:\\Notes\\Project\\a.md'),
      'INVALID_PAYLOAD',
    );
    expectAppError(() => registry.rebind('w1', 't1', '  '), 'INVALID_PAYLOAD');
  });
});
