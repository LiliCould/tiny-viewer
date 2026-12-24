import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  checkLocales,
  loadLocaleResources,
  runCli,
  type LocaleIssue,
  type LocaleResources,
} from './check-locales';

function createValidResources(): LocaleResources {
  return {
    'zh-CN': {
      common: {
        app: { name: 'tiny-viewer' },
        common: { cancel: '取消', save: '保存' },
      },
      errors: {
        file: { saveFailed: '保存文件失败：{{path}}' },
      },
    },
    'en-US': {
      common: {
        app: { name: 'tiny-viewer' },
        common: { cancel: 'Cancel', save: 'Save' },
      },
      errors: {
        file: { saveFailed: 'Failed to save {{path}}' },
      },
    },
  };
}

function errorsOf(issues: LocaleIssue[]): LocaleIssue[] {
  return issues.filter((issue) => issue.level === 'error');
}

const tempDirs: string[] = [];

function createTempLocalesRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'tiny-viewer-locales-'));
  tempDirs.push(root);
  return root;
}

function writeRawFile(root: string, locale: string, fileName: string, content: string): void {
  const localeDir = join(root, locale);
  mkdirSync(localeDir, { recursive: true });
  writeFileSync(join(localeDir, fileName), content, 'utf8');
}

function writeLocaleFiles(root: string, locale: string, files: Record<string, unknown>): void {
  for (const [file, content] of Object.entries(files)) {
    const text = typeof content === 'string' ? content : JSON.stringify(content, null, 2);
    writeRawFile(root, locale, `${file}.json`, text);
  }
}

function writeResources(root: string, resources: LocaleResources): void {
  for (const [locale, files] of Object.entries(resources)) {
    writeLocaleFiles(root, locale, files);
  }
}

function writeValidLocales(root: string): void {
  writeResources(root, createValidResources());
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('checkLocales', () => {
  it('passes when all locales match the base keys and placeholders', () => {
    expect(errorsOf(checkLocales(createValidResources()))).toEqual([]);
  });

  it('reports an error when en-US is missing a key from zh-CN', () => {
    const resources = createValidResources();
    delete (resources['en-US']?.['common'] as { common: Record<string, unknown> }).common.cancel;

    const issues = checkLocales(resources);
    expect(issues).toContainEqual(
      expect.objectContaining({
        level: 'error',
        locale: 'en-US',
        file: 'common',
        key: 'common.cancel',
      }),
    );
  });

  it('reports an error when en-US has an extra key not present in zh-CN', () => {
    const resources = createValidResources();
    (resources['en-US']?.['common'] as { common: Record<string, unknown> }).common.extra = 'Extra';

    const issues = checkLocales(resources);
    expect(issues).toContainEqual(
      expect.objectContaining({
        level: 'error',
        locale: 'en-US',
        file: 'common',
        key: 'common.extra',
      }),
    );
  });

  it('reports an error when a placeholder exists in zh-CN but is missing in en-US', () => {
    const resources = createValidResources();
    (resources['zh-CN']?.['errors'] as { file: Record<string, unknown> }).file.saveFailed =
      '保存文件失败：{{path}}（{{reason}}）';

    const issues = checkLocales(resources);
    expect(issues).toContainEqual(
      expect.objectContaining({
        level: 'error',
        locale: 'en-US',
        file: 'errors',
        key: 'file.saveFailed',
      }),
    );
    expect(issues.find((issue) => issue.key === 'file.saveFailed')?.message).toContain('reason');
  });

  it('reports an error for empty string values', () => {
    const resources = createValidResources();
    (resources['en-US']?.['common'] as { common: Record<string, unknown> }).common.cancel = '   ';

    const issues = checkLocales(resources);
    expect(issues).toContainEqual(
      expect.objectContaining({
        level: 'error',
        locale: 'en-US',
        file: 'common',
        key: 'common.cancel',
      }),
    );
  });

  it('reports an error for invalid JSON structure such as arrays or non-string values', () => {
    const resources = createValidResources();
    resources['en-US'] = {
      ...resources['en-US'],
      common: { app: { name: 'tiny-viewer' }, common: ['not', 'an', 'object'] },
      extra: { value: 42 },
    } as Record<string, unknown>;

    const issues = checkLocales(resources);
    expect(errorsOf(issues)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ level: 'error', locale: 'en-US', file: 'common' }),
      ]),
    );
    expect(issues).toContainEqual(
      expect.objectContaining({
        level: 'error',
        locale: 'en-US',
        file: 'extra',
        key: 'value',
      }),
    );
  });

  it('compares nested keys using dot-flattened paths', () => {
    const resources = createValidResources();
    (resources['zh-CN']?.['common'] as { common: Record<string, unknown> }).common = {
      cancel: '取消',
      save: '保存',
    };
    (resources['en-US']?.['common'] as { common: Record<string, unknown> }).common = {
      cancel: 'Cancel',
    };

    const issues = checkLocales(resources);
    expect(issues).toContainEqual(
      expect.objectContaining({
        level: 'error',
        locale: 'en-US',
        file: 'common',
        key: 'common.save',
      }),
    );
  });

  it('supports a custom base locale', () => {
    const resources = createValidResources();
    delete (resources['zh-CN']?.['common'] as { common: Record<string, unknown> }).common.cancel;

    const issues = checkLocales(resources, 'en-US');
    expect(issues).toContainEqual(
      expect.objectContaining({
        level: 'error',
        locale: 'zh-CN',
        file: 'common',
        key: 'common.cancel',
      }),
    );
  });
});

describe('loadLocaleResources', () => {
  it('returns no errors for the real src/locales directory', () => {
    const { resources, issues } = loadLocaleResources();

    expect(errorsOf(issues)).toEqual([]);
    expect(errorsOf(checkLocales(resources))).toEqual([]);
  });

  it('passes when valid locale files are written to disk', () => {
    const root = createTempLocalesRoot();
    writeValidLocales(root);

    const { resources, issues } = loadLocaleResources(root);

    expect(errorsOf(issues)).toEqual([]);
    expect(errorsOf(checkLocales(resources))).toEqual([]);
  });

  it('reports a missing locale directory', () => {
    const root = createTempLocalesRoot();
    const resources = createValidResources();
    writeLocaleFiles(root, 'zh-CN', resources['zh-CN']);

    const { issues } = loadLocaleResources(root);

    expect(issues).toContainEqual(
      expect.objectContaining({
        level: 'error',
        locale: 'en-US',
        message: expect.stringContaining('directory "en-US" is missing'),
      }),
    );
  });

  it('reports invalid JSON with the locale and file name', () => {
    const root = createTempLocalesRoot();
    writeValidLocales(root);
    writeRawFile(root, 'en-US', 'common.json', '{ invalid json');

    const { issues } = loadLocaleResources(root);

    expect(issues).toContainEqual(
      expect.objectContaining({
        level: 'error',
        locale: 'en-US',
        file: 'common',
        message: expect.stringContaining('Invalid JSON in "en-US/common.json"'),
      }),
    );
  });

  it('reports a locale file missing from a non-base locale', () => {
    const root = createTempLocalesRoot();
    const resources = createValidResources();
    writeLocaleFiles(root, 'zh-CN', resources['zh-CN']);
    writeLocaleFiles(root, 'en-US', { common: resources['en-US']?.['common'] });

    const { issues } = loadLocaleResources(root);

    expect(issues).toContainEqual(
      expect.objectContaining({
        level: 'error',
        locale: 'en-US',
        file: 'errors',
        message: 'Missing locale file "en-US/errors.json"',
      }),
    );
  });

  it('reports an unexpected extra locale file', () => {
    const root = createTempLocalesRoot();
    writeValidLocales(root);
    writeLocaleFiles(root, 'en-US', { extra: {} });

    const { issues } = loadLocaleResources(root);

    expect(issues).toContainEqual(
      expect.objectContaining({
        level: 'error',
        locale: 'en-US',
        file: 'extra',
        message: 'Unexpected locale file "en-US/extra.json"',
      }),
    );
  });
});

describe('runCli', () => {
  it('returns 0 and prints a success message for valid locales', () => {
    const root = createTempLocalesRoot();
    writeValidLocales(root);
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(runCli(root)).toBe(0);
    expect(errorSpy).not.toHaveBeenCalled();
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('Locale check passed'));
  });

  it('returns 1 and reports errors for loader failures', () => {
    const root = createTempLocalesRoot();
    writeValidLocales(root);
    writeRawFile(root, 'en-US', 'common.json', '{ invalid json');
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(runCli(root)).toBe(1);
    expect(logSpy).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('Invalid JSON'));
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('Locale check failed with'));
  });

  it('returns 1 and reports errors for resource mismatches', () => {
    const root = createTempLocalesRoot();
    const resources = createValidResources();
    (resources['en-US']?.['common'] as { common: Record<string, unknown> }).common.cancel = '';
    writeResources(root, resources);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(runCli(root)).toBe(1);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('must not be empty'));
  });
});

describe('CLI entry point', () => {
  const scriptPath = fileURLToPath(new URL('./check-locales.ts', import.meta.url));
  const repoRoot = fileURLToPath(new URL('..', import.meta.url));

  it('runs as the main module with an absolute path and exits 0', () => {
    const result = spawnSync(process.execPath, ['--experimental-strip-types', scriptPath], {
      encoding: 'utf8',
    });

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Locale check passed');
    expect(result.stderr).toBe('');
  });

  it('runs as the main module from a relative path argument', () => {
    const relativeScriptPath = join('scripts', 'check-locales.ts');
    const result = spawnSync(process.execPath, ['--experimental-strip-types', relativeScriptPath], {
      cwd: repoRoot,
      encoding: 'utf8',
    });

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Locale check passed');
    expect(result.stderr).toBe('');
  });
});
