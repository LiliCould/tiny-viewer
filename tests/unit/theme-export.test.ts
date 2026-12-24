import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildThemeCss, THEME_TOKEN_NAMES } from '../../src/shared/theme';

describe('buildThemeCss', () => {
  it('exports the current theme tokens as a single CSS file', () => {
    const values: Record<string, string> = {
      '--tv-color-bg': ' #FBFAF7 ',
      '--tv-color-accent': '#2F6B5B',
      '--tv-color-text': '#1F2A24',
    };
    const css = buildThemeCss('light', (name) => values[name] ?? '');

    expect(css.startsWith('/* tiny-viewer theme: light */\n:root {\n')).toBe(true);
    expect(css).toContain('  --tv-color-bg: #FBFAF7;');
    expect(css).toContain('  --tv-color-accent: #2F6B5B;');
    expect(css).toContain('  --tv-color-text: #1F2A24;');
    expect(css.trimEnd().endsWith('}')).toBe(true);
    expect(THEME_TOKEN_NAMES).toEqual(
      expect.arrayContaining([
        '--tv-color-bg',
        '--tv-color-surface',
        '--tv-color-text',
        '--tv-color-accent',
        '--tv-color-danger',
        '--tv-font-body',
        '--tv-size-doc-max-width',
      ]),
    );
  });

  it('skips empty token values and writes the dark theme header', () => {
    const css = buildThemeCss('dark', (name) => (name === '--tv-color-bg' ? '#171C19' : ''));
    expect(css).toContain('/* tiny-viewer theme: dark */');
    expect(css).toContain('  --tv-color-bg: #171C19;');
    expect(css).not.toContain('--tv-color-accent:');
  });

  it('exports every token declared by the theme stylesheet', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/renderer/styles/tokens.css'), 'utf8');
    const declared = new Set(
      [...css.matchAll(/(--tv-[a-z0-9-]+)\s*:/g)].map((match) => match[1] ?? ''),
    );
    expect(declared.size).toBeGreaterThan(0);
    expect(new Set(THEME_TOKEN_NAMES)).toEqual(declared);
    expect(THEME_TOKEN_NAMES.length).toBe(new Set(THEME_TOKEN_NAMES).size);
  });
});
