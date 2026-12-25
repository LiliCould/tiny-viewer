import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_NAME } from '../../src/shared/constants/app';
import { resolveAppIconPath } from '../../src/main/window/icon';

const require = createRequire(import.meta.url);
const configPath = resolve(process.cwd(), 'electron-builder.config.cjs');

interface PackagingConfig {
  appId: string;
  productName: string;
  executableName: string;
  directories: { output: string; buildResources: string };
  files: string[];
  extraResources: Array<{ from: string; to: string }>;
  win: {
    icon: string;
    target: Array<{ target: string; arch: string[] }>;
    artifactName: string;
    forceCodeSigning: boolean;
  };
  nsis: {
    oneClick: boolean;
    perMachine: boolean;
    allowToChangeInstallationDirectory: boolean;
    createDesktopShortcut: boolean;
    createStartMenuShortcut: boolean;
    shortcutName: string;
    include: string;
    multiLanguageInstaller: boolean;
    installerLanguages: string[];
    deleteAppDataOnUninstall: boolean;
    fileAssociations?: unknown;
  };
}

describe('electron-builder packaging config', () => {
  it('centralizes identity, resources and Windows NSIS options', () => {
    const config = require(configPath) as PackagingConfig;
    expect(config.appId).toBe('cn.lilicould.tinyviewer');
    expect(config.productName).toBe(APP_NAME);
    expect(config.executableName).toBe(APP_NAME);
    expect(config.directories).toEqual({ output: 'dist', buildResources: 'build' });
    expect(config.files).toEqual(expect.arrayContaining(['out/**', 'package.json']));
    expect(config.win.icon).toBe('build/icon.ico');
    expect(config.win.target).toEqual([{ target: 'nsis', arch: ['x64'] }]);
    expect(config.win.artifactName).toContain('${version}');
    expect(config.win.forceCodeSigning).toBe(false);

    for (const asset of [
      'build/icon.ico',
      'build/icon.png',
      'build/icon-dark.png',
      'build/icon.svg',
    ]) {
      expect(existsSync(resolve(process.cwd(), asset))).toBe(true);
    }
    expect(config.extraResources).toEqual(
      expect.arrayContaining([
        { from: 'build/icon.png', to: 'icon.png' },
        { from: 'build/icon-dark.png', to: 'icon-dark.png' },
      ]),
    );
    expect(
      resolveAppIconPath({
        appPath: 'C:\\app',
        isPackaged: true,
        resourcesPath: 'C:\\app\\resources',
      }),
    ).toBe(undefined);

    expect(config.nsis).toMatchObject({
      oneClick: false,
      perMachine: false,
      allowToChangeInstallationDirectory: true,
      createDesktopShortcut: true,
      createStartMenuShortcut: true,
      shortcutName: APP_NAME,
      include: 'build/installer.nsh',
      multiLanguageInstaller: true,
      installerLanguages: ['zh_CN', 'en_US'],
      deleteAppDataOnUninstall: false,
    });
    expect(config.nsis.fileAssociations).toBeUndefined();
    expect(existsSync(resolve(process.cwd(), config.nsis.include))).toBe(true);
  });

  it('exposes pack and dist scripts using the centralized config', () => {
    const pkg = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts.pack).toContain(
      'electron-builder --config electron-builder.config.cjs --win --dir',
    );
    expect(pkg.scripts.dist).toContain(
      'electron-builder --config electron-builder.config.cjs --win nsis',
    );
    expect(pkg.scripts.dist).toContain('--publish never');
  });
});
