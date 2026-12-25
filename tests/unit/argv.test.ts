import { describe, expect, it } from 'vitest';
import { extractOpenPath } from '../../src/main/open/argv';
import { normalizePath } from '../../src/main/platform/path';

const options = {
  appPath: 'C:\app',
  mainEntryPaths: ['C:\app\out\main\index.js', 'C:\app\out\main\index.cjs'],
};

describe('extractOpenPath', () => {
  it('extracts a packaged file path including Chinese and spaces', () => {
    expect(
      extractOpenPath(
        ['C:\Program Files\tiny-viewer\tiny-viewer.exe', 'C:\中文 路径\note.md'],
        options,
      ),
    ).toBe(normalizePath('C:\中文 路径\note.md'));
  });

  it('ignores electron/project entry arguments and flags in development', () => {
    expect(
      extractOpenPath(
        ['electron.exe', '.', 'C:\app\out\main\index.js', '--flag', 'C:\项目 路径\a.md'],
        options,
      ),
    ).toBe(normalizePath('C:\项目 路径\a.md'));
    expect(extractOpenPath(['electron.exe', '.', 'C:\app', '--inspect'], options)).toBeUndefined();
  });

  it('accepts dash-prefixed paths only after the -- terminator', () => {
    expect(extractOpenPath(['exe', '--', '-note.md'], options)).toBe(normalizePath('-note.md'));
    expect(extractOpenPath(['exe', '-flag.md', '--', 'a.md'], options)).toBe(normalizePath('a.md'));
  });

  it('skips empty, dot and parent path entries and returns undefined when nothing remains', () => {
    expect(
      extractOpenPath(['exe', '', '.', '..', 'C:\app\out\main\index.cjs'], options),
    ).toBeUndefined();
    expect(extractOpenPath(['exe', 'first.md', 'second.md'], options)).toBe(
      normalizePath('first.md'),
    );
  });
});
