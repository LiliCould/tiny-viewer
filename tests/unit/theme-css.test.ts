import { describe, expect, it } from 'vitest';
import { parseCustomThemeCss, themeSlugFromName } from '../../src/shared/theme/css';
import { AppError } from '../../src/shared/errors';

const VALID = `/* custom */\n:root {\n  --tv-color-bg: #fbfaf7;\n  --tv-color-bg-canvas: #101410;\n  --tv-color-text: #e8eeea;\n  --tv-color-accent: #6faf9b;\n}\n`;

describe('parseCustomThemeCss', () => {
  it('parses a valid token block and infers dark appearance', () => {
    const parsed = parseCustomThemeCss(VALID);
    expect(parsed.appearance).toBe('dark');
    expect(parsed.tokens['--tv-color-accent']).toBe('#6faf9b');
  });

  it('infers light appearance from a light canvas', () => {
    expect(parseCustomThemeCss(':root { --tv-color-bg-canvas: #fbfaf7; }').appearance).toBe(
      'light',
    );
  });

  it.each([
    '',
    'body { color: red; }',
    ':root { --unknown-token: red; }',
    ':root { --tv-color-bg: url(https://evil.test/a.png); }',
    ':root { --tv-color-bg: red !important; }',
    '@import "x.css"; :root { --tv-color-bg: #fff; }',
    ':root { --tv-color-bg: #fff; } body { color: red; }',
    ':root { --tv-color-bg: expression(alert(1)); }',
    ':root { --tv-color-bg: #fff; color: red; }',
  ])('rejects unsafe or invalid css: %s', (css) => {
    expect(() => parseCustomThemeCss(css)).toThrow(AppError);
    try {
      parseCustomThemeCss(css);
    } catch (error) {
      expect((error as AppError).code).toBe('INVALID_THEME_CSS');
    }
  });

  it('slugifies display names safely', () => {
    expect(themeSlugFromName('Forest.css', 'abcd')).toBe('forest');
    expect(themeSlugFromName('My Theme 2.css', 'abcd')).toBe('my-theme-2');
    expect(themeSlugFromName('森绿手记.css', 'abcd')).toBe('theme-abcd');
  });
});
