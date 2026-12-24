import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveUserDataDir } from '../../src/main/user-data';
import { USER_DATA_DIR_ENV } from '../../src/shared/constants/dev';

let tempDir: string;

beforeEach(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), 'tiny-viewer-user-data-'));
});

afterEach(async () => {
  await rm(tempDir, { recursive: true, force: true });
});

describe('resolveUserDataDir', () => {
  it('keeps the default directory when the env override is absent or blank', () => {
    const defaultPath = path.join(tempDir, 'default');

    expect(resolveUserDataDir({ defaultPath, env: {}, isDev: true })).toBe(
      path.resolve(defaultPath),
    );
    expect(
      resolveUserDataDir({
        defaultPath,
        env: { [USER_DATA_DIR_ENV]: '   ' },
        isDev: true,
      }),
    ).toBe(path.resolve(defaultPath));
  });

  it('accepts the env override in development even when the directory does not exist yet', () => {
    const defaultPath = path.join(tempDir, 'default');
    const override = path.join(tempDir, 'e2e data');

    expect(
      resolveUserDataDir({
        defaultPath,
        env: { [USER_DATA_DIR_ENV]: override },
        isDev: true,
      }),
    ).toBe(path.resolve(override));
  });

  it('accepts only an existing directory override in production and ignores it otherwise', async () => {
    const defaultPath = path.join(tempDir, 'default');
    const existing = path.join(tempDir, 'existing-dir');
    const missing = path.join(tempDir, 'missing-dir');
    const filePath = path.join(tempDir, 'not-a-dir');
    await mkdir(existing);
    await writeFile(filePath, 'content', 'utf8');

    expect(
      resolveUserDataDir({
        defaultPath,
        env: { [USER_DATA_DIR_ENV]: existing },
        isDev: false,
      }),
    ).toBe(path.resolve(existing));
    expect(
      resolveUserDataDir({
        defaultPath,
        env: { [USER_DATA_DIR_ENV]: missing },
        isDev: false,
      }),
    ).toBe(path.resolve(defaultPath));
    expect(
      resolveUserDataDir({
        defaultPath,
        env: { [USER_DATA_DIR_ENV]: filePath },
        isDev: false,
      }),
    ).toBe(path.resolve(defaultPath));
  });

  it('does not log the redirected path', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const defaultPath = path.join(tempDir, 'default');

    resolveUserDataDir({
      defaultPath,
      env: { [USER_DATA_DIR_ENV]: path.join(tempDir, 'redirected') },
      isDev: true,
    });

    expect(log).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    log.mockRestore();
    warn.mockRestore();
    error.mockRestore();
  });
});
