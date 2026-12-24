import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const tokensPath = resolve(process.cwd(), 'src/renderer/styles/tokens.css');
const documentPath = resolve(process.cwd(), 'src/renderer/styles/document.css');

function themeBlock(css: string, pattern: RegExp): string {
  const match = css.match(pattern);
  expect(match, `missing theme block matching ${pattern}`).not.toBeNull();
  return match?.[1] ?? '';
}

describe('direction D theme tokens', () => {
  it('defines the core semantic tokens in both light and dark themes', () => {
    const css = readFileSync(tokensPath, 'utf8');
    const light = themeBlock(css, /:root\s*\{([\s\S]*?)\n\s*\}/);
    const dark = themeBlock(css, /:root\[data-theme=['"]dark['"]\]\s*\{([\s\S]*?)\n\s*\}/);

    const core = [
      '--tv-color-bg:',
      '--tv-color-surface:',
      '--tv-color-border:',
      '--tv-color-text:',
      '--tv-color-text-muted:',
      '--tv-color-accent:',
      '--tv-color-danger:',
      '--tv-color-warning-text:',
      '--tv-color-overlay:',
    ];
    for (const token of core) {
      expect(light).toContain(token);
      expect(dark).toContain(token);
    }
  });

  it('matches the approved light and dark palette values', () => {
    const css = readFileSync(tokensPath, 'utf8');
    const light = themeBlock(css, /:root\s*\{([\s\S]*?)\n\s*\}/);
    const dark = themeBlock(css, /:root\[data-theme=['"]dark['"]\]\s*\{([\s\S]*?)\n\s*\}/);

    expect(light.toLowerCase()).toContain('--tv-color-bg: #fbfaf7;');
    expect(light.toLowerCase()).toContain('--tv-color-surface: #fffefb;');
    expect(light.toLowerCase()).toContain('--tv-color-text: #1f2a24;');
    expect(light.toLowerCase()).toContain('--tv-color-accent: #2f6b5b;');
    expect(light.toLowerCase()).toContain('--tv-color-danger: #a5453b;');
    expect(light).toContain('--tv-color-overlay: rgb(31 42 36 / 32%);');

    expect(dark.toLowerCase()).toContain('--tv-color-bg: #171c19;');
    expect(dark.toLowerCase()).toContain('--tv-color-surface: #1e2521;');
    expect(dark.toLowerCase()).toContain('--tv-color-text: #e8eeea;');
    expect(dark.toLowerCase()).toContain('--tv-color-accent: #6faf9b;');
    expect(dark.toLowerCase()).toContain('--tv-color-danger: #e08a7f;');
    expect(dark).toContain('--tv-color-overlay: rgb(0 0 0 / 50%);');
  });

  it('defines direction D layout and typography tokens', () => {
    const css = readFileSync(tokensPath, 'utf8');
    for (const token of [
      '--tv-size-sidebar-width: 15.5rem;',
      '--tv-size-tabbar-height: 2.5rem;',
      '--tv-size-statusbar-height: 1.625rem;',
      '--tv-size-doc-max-width: 48.75rem;',
      '--tv-size-welcome-max-width: 40rem;',
      '--tv-size-control-height: 2rem;',
      '--tv-size-control-small: 1.75rem;',
      '--tv-radius-lg: 0.875rem;',
      '--tv-duration-standard: 160ms;',
    ]) {
      expect(css).toContain(token);
    }
    expect(css).toContain("'Segoe UI Variable Text'");
    expect(css).toContain("'Cascadia Code'");
  });

  it('provides a token-only document typography contract in @layer document', () => {
    const css = readFileSync(documentPath, 'utf8');
    expect(css).toContain('@layer document');
    expect(css).toContain('.tv-document');
    expect(css).toContain('--tv-size-doc-max-width');
    expect(css).not.toMatch(/#[0-9a-f]{3,8}/i);
  });
});
