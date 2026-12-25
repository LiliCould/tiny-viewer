import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveAppIconPath } from '../../src/main/window/icon';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'tiny-viewer-icon-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
});

describe('resolveAppIconPath', () => {
  it('resolves build/icon.png for unpackaged runs when the file exists', () => {
    const appPath = createTempDir();
    const buildDir = path.join(appPath, 'build');
    mkdirSync(buildDir, { recursive: true });
    writeFileSync(path.join(buildDir, 'icon.png'), 'png');

    expect(
      resolveAppIconPath({
        appPath,
        isPackaged: false,
        resourcesPath: path.join(appPath, 'resources'),
      }),
    ).toBe(path.join(buildDir, 'icon.png'));
  });

  it('resolves icon.png from resources when packaged and omits missing icons', () => {
    const appPath = createTempDir();
    expect(
      resolveAppIconPath({
        appPath,
        isPackaged: true,
        resourcesPath: appPath,
      }),
    ).toBeUndefined();

    const packagedIcon = path.join(appPath, 'icon.png');
    writeFileSync(packagedIcon, 'png');
    expect(
      resolveAppIconPath({
        appPath: path.join(appPath, 'app.asar'),
        isPackaged: true,
        resourcesPath: appPath,
      }),
    ).toBe(packagedIcon);
  });
});
