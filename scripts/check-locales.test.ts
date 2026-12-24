import { describe, expect, it } from 'vitest';
import { checkLocales, type LocaleIssue, type LocaleResources } from './check-locales';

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
