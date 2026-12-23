import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import plugin from '../../eslint-rules/index.js';

const linter = new Linter();

const HARDCODED_TEXT = 'tiny-viewer/no-hardcoded-ui-text';
const RAW_STYLE = 'tiny-viewer/no-raw-style-values';
const INLINE_IPC = 'tiny-viewer/no-inline-ipc-channel';

function lint(code: string, ruleId: string): string[] {
  const messages = linter.verify(
    code,
    [
      {
        files: ['**/*.jsx'],
        languageOptions: {
          ecmaVersion: 'latest',
          sourceType: 'module',
          parserOptions: { ecmaFeatures: { jsx: true } },
        },
        plugins: { 'tiny-viewer': plugin },
        rules: { [ruleId]: 'error' },
      },
    ],
    { filename: 'fixture.jsx' },
  );
  return messages.map((message) => message.ruleId ?? '');
}

describe('eslint custom rules', () => {
  it('exports the three tiny-viewer rules', () => {
    expect(Object.keys(plugin.rules ?? {}).sort()).toEqual([
      'no-hardcoded-ui-text',
      'no-inline-ipc-channel',
      'no-raw-style-values',
    ]);
  });

  describe('no-hardcoded-ui-text', () => {
    it.each([
      ['JSX text literal', 'const el = <div>Hello</div>;'],
      ['JSX expression string literal', "const el = <span>{'Hello'}</span>;"],
      ['user-visible attribute literal', 'const el = <button aria-label="Close" />;'],
      ['placeholder attribute literal', 'const el = <input placeholder="Search" />;'],
      ['interpolated template in JSX child', 'const el = <div>{`Loading ${name}`}</div>;'],
      ['ternary string literals in JSX child', "const el = <div>{cond ? 'Yes' : 'No'}</div>;"],
      ['concatenated string in JSX child', "const el = <div>{'Hello ' + name}</div>;"],
      ['string literal in JSX fragment', "const el = <>{'Hello'}</>;"],
      ['JSX text in JSX fragment', 'const el = <><span>Hello</span></>;'],
      [
        'interpolated template in user-visible attribute',
        'const el = <button aria-label={`Close ${name}`} />;',
      ],
      ['ternary in user-visible attribute', "const el = <button title={cond ? 'Yes' : 'No'} />;"],
    ])('reports %s', (_label, code) => {
      expect(lint(code, HARDCODED_TEXT)).toContain(HARDCODED_TEXT);
    });

    it('reports every static string part in a conditional expression', () => {
      expect(
        lint("const el = <div>{cond ? 'Yes' : 'No'}</div>;", HARDCODED_TEXT).filter(
          (ruleId) => ruleId === HARDCODED_TEXT,
        ),
      ).toHaveLength(2);
    });

    it('allows t() calls and constant references', () => {
      expect(lint("const el = <div>{t('common.ok')}</div>;", HARDCODED_TEXT)).toEqual([]);
      expect(
        lint("const label = 'Hello'; const el = <div title={label}>{label}</div>;", HARDCODED_TEXT),
      ).toEqual([]);
      expect(lint("const el = <button aria-label={t('a11y.close')} />;", HARDCODED_TEXT)).toEqual(
        [],
      );
      expect(lint('const el = <div>{`${name}`}</div>;', HARDCODED_TEXT)).toEqual([]);
      expect(
        lint("const el = <div>{cond ? t('common.yes') : t('common.no')}</div>;", HARDCODED_TEXT),
      ).toEqual([]);
      expect(
        lint("const el = <div className={cond ? 'a' : 'b'}>{label}</div>;", HARDCODED_TEXT),
      ).toEqual([]);
    });
  });

  describe('no-raw-style-values', () => {
    it.each([
      ['hex color in style prop', "const el = <div style={{ color: '#fff' }} />;"],
      ['raw dimension in style prop', "const el = <div style={{ width: '12px' }} />;"],
      ['raw numeric value in style prop', 'const el = <div style={{ padding: 8 }} />;'],
      ['string style attribute', 'const el = <div style="color: #fff" />;'],
    ])('reports %s', (_label, code) => {
      expect(lint(code, RAW_STYLE)).toContain(RAW_STYLE);
    });

    it('allows design token references and constant references', () => {
      expect(
        lint("const el = <div style={{ color: 'var(--tv-color-text)' }} />;", RAW_STYLE),
      ).toEqual([]);
      expect(
        lint(
          "const COLOR = 'var(--tv-color-text)'; const el = <div style={{ color: COLOR }} />;",
          RAW_STYLE,
        ),
      ).toEqual([]);
    });
  });

  describe('no-inline-ipc-channel', () => {
    it.each([
      ['ipcRenderer.invoke', "ipcRenderer.invoke('file:read', x);"],
      ['ipcRenderer.send', "ipcRenderer.send('window:close');"],
      ['ipcMain.handle', "ipcMain.handle('config:get', handler);"],
      ['webContents.send', "webContents.send('app:changed', payload);"],
      ['template literal channel', 'ipcRenderer.invoke(`file:read`, x);'],
    ])('reports %s', (_label, code) => {
      expect(lint(code, INLINE_IPC)).toContain(INLINE_IPC);
    });

    it('allows channel constants and variables', () => {
      expect(lint('ipcRenderer.invoke(CHANNELS.FILE_READ, x);', INLINE_IPC)).toEqual([]);
      expect(lint('ipcMain.handle(CHANNELS.CONFIG_GET, handler);', INLINE_IPC)).toEqual([]);
      expect(lint('ipcRenderer.invoke(channel, x);', INLINE_IPC)).toEqual([]);
    });
  });
});
