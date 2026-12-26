import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const tokensPath = resolve(process.cwd(), 'src/renderer/styles/tokens.css');
const documentPath = resolve(process.cwd(), 'src/renderer/styles/document.css');
const settingsDialogCssPath = resolve(
  process.cwd(),
  'src/renderer/features/settings/SettingsDialog.module.css',
);

function themeBlock(css: string, pattern: RegExp): string {
  const match = css.match(pattern);
  expect(match, `missing theme block matching ${pattern}`).not.toBeNull();
  return match?.[1] ?? '';
}

function parseHexColor(value: string): [number, number, number] {
  const normalized = value.trim().replace('#', '');
  const hex =
    normalized.length === 3
      ? normalized
          .split('')
          .map((char) => `${char}${char}`)
          .join('')
      : normalized;
  if (!/^[0-9a-f]{6}$/i.test(hex)) {
    throw new Error(`Unsupported color value: ${value}`);
  }
  return [
    Number.parseInt(hex.slice(0, 2), 16) / 255,
    Number.parseInt(hex.slice(2, 4), 16) / 255,
    Number.parseInt(hex.slice(4, 6), 16) / 255,
  ];
}

function relativeLuminance(value: string): number {
  const [red, green, blue] = parseHexColor(value).map((channel) =>
    channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  ) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrastRatio(foreground: string, background: string): number {
  const lighter = Math.max(relativeLuminance(foreground), relativeLuminance(background));
  const darker = Math.min(relativeLuminance(foreground), relativeLuminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

function readToken(block: string, name: string): string {
  const match = block.match(new RegExp(`${name}\\s*:\\s*([^;]+);`));
  if (!match?.[1]) {
    throw new Error(`Missing token ${name}`);
  }
  return match[1].trim();
}

describe('light and dark theme tokens', () => {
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
    expect(light.toLowerCase()).toContain('--tv-color-text-muted: #5c6b63;');
    expect(light.toLowerCase()).toContain('--tv-color-accent: #2f6b5b;');
    expect(light.toLowerCase()).toContain('--tv-color-danger: #a5453b;');
    expect(light).toContain('--tv-color-overlay: rgb(31 42 36 / 32%);');

    expect(dark.toLowerCase()).toContain('--tv-color-bg: #171c19;');
    expect(dark.toLowerCase()).toContain('--tv-color-surface: #1e2521;');
    expect(dark.toLowerCase()).toContain('--tv-color-text: #e8eeea;');
    expect(dark.toLowerCase()).toContain('--tv-color-text-muted: #9aa9a1;');
    expect(dark.toLowerCase()).toContain('--tv-color-accent: #6faf9b;');
    expect(dark.toLowerCase()).toContain('--tv-color-danger: #e08a7f;');
    expect(dark).toContain('--tv-color-overlay: rgb(0 0 0 / 50%);');
  });

  it('defines code syntax highlight tokens in light and dark themes', () => {
    const css = readFileSync(tokensPath, 'utf8');
    const light = themeBlock(css, /:root\s*\{([\s\S]*?)\n\s*\}/);
    const dark = themeBlock(css, /:root\[data-theme=['"]dark['"]\]\s*\{([\s\S]*?)\n\s*\}/);
    for (const token of [
      '--tv-code-keyword:',
      '--tv-code-string:',
      '--tv-code-number:',
      '--tv-code-comment:',
      '--tv-code-type:',
      '--tv-code-tag:',
    ]) {
      expect(light).toContain(token);
      expect(dark).toContain(token);
    }
  });

  it('keeps secondary and muted text at WCAG AA contrast across common surfaces', () => {
    const css = readFileSync(tokensPath, 'utf8');
    const light = themeBlock(css, /:root\s*\{([\s\S]*?)\n\s*\}/);
    const dark = themeBlock(css, /:root\[data-theme=['"]dark['"]\]\s*\{([\s\S]*?)\n\s*\}/);
    const surfaceTokens = [
      '--tv-color-bg',
      '--tv-color-surface',
      '--tv-color-bg-subtle',
      '--tv-color-accent-soft',
      '--tv-color-hover',
      '--tv-color-active',
    ];
    const textTokens = ['--tv-color-text-secondary', '--tv-color-text-muted'];

    for (const [themeName, block] of [
      ['light', light],
      ['dark', dark],
    ] as const) {
      for (const textToken of textTokens) {
        const foreground = readToken(block, textToken);
        for (const surfaceToken of surfaceTokens) {
          const background = readToken(block, surfaceToken);
          const ratio = contrastRatio(foreground, background);
          expect(
            ratio,
            `${themeName} ${textToken} on ${surfaceToken} should meet WCAG AA`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it('defines layout, typography and reusable visual tokens', () => {
    const css = readFileSync(tokensPath, 'utf8');
    for (const token of [
      '--tv-size-sidebar-width: 15.5rem;',
      '--tv-size-tabbar-height: 2.5rem;',
      '--tv-size-statusbar-height: 1.625rem;',
      '--tv-size-doc-max-width: 48.75rem;',
      '--tv-size-doc-wide-max-width: 65rem;',
      '--tv-size-doc-full-max-width: 100%;',
      '--tv-size-doc-max-width-cap: 70%;',
      '--tv-size-doc-wide-max-width-cap: 88%;',
      '--tv-size-welcome-max-width: 40rem;',
      '--tv-size-control-height: 2rem;',
      '--tv-size-control-small: 1.75rem;',
      '--tv-size-dirty-indicator: 0.375rem;',
      '--tv-radius-button: 0.5rem;',
      '--tv-radius-lg: 0.875rem;',
      '--tv-duration-standard: 160ms;',
      '--tv-letter-spacing-tight: -0.01em;',
      '--tv-shadow-banner: 0 1px 2px rgb(31 42 36 / 4%);',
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
    expect(css).toContain('--tv-doc-max-width');
    expect(css).not.toMatch(/#[0-9a-f]{3,8}/i);
    expect(css).toContain('margin-inline: var(--tv-spacing-0)');
    expect(css).not.toMatch(
      /margin-inline:\s*auto\s*;\s*padding:\s*var\(--tv-size-doc-padding-top\)/u,
    );
    expect(css).toContain('var(--tv-size-doc-padding-top)');
    expect(css).toContain('var(--tv-size-doc-padding-inline)');
    expect(css).toContain('var(--tv-size-doc-padding-bottom)');
    expect(css).not.toContain('var(--tv-spacing-10) var(--tv-size-doc-padding-inline)');
    const tokens = readFileSync(tokensPath, 'utf8');
    expect(tokens).toContain('--tv-size-doc-padding-top: 1.25rem;');
    expect(tokens).toContain('--tv-size-doc-padding-inline: 1.875rem;');
    expect(tokens).toContain('--tv-size-doc-padding-bottom: 1.75rem;');
  });

  it('caps comfortable and wide document widths relative to the content area', () => {
    const css = readFileSync(tokensPath, 'utf8');
    expect(css).toContain(
      '--tv-doc-max-width: min(var(--tv-size-doc-max-width), var(--tv-size-doc-max-width-cap));',
    );
    expect(css).toMatch(
      /:root\[data-doc-width=['"]wide['"]\]\s*\{\s*--tv-doc-max-width: min\(\s*var\(--tv-size-doc-wide-max-width\),\s*var\(--tv-size-doc-wide-max-width-cap\)\s*\);\s*\}/u,
    );
    expect(css).toMatch(
      /:root\[data-doc-width=['"]full['"]\]\s*\{\s*--tv-doc-max-width: var\(--tv-size-doc-full-max-width\);\s*\}/u,
    );
  });

  it('keeps the settings dialog width tied to an existing design token', () => {
    const css = readFileSync(settingsDialogCssPath, 'utf8');
    expect(css).toContain('width: var(--tv-dialog-wide-width);');
    expect(css).toContain('height: var(--tv-size-settings-dialog-height);');
    expect(css).not.toMatch(/var\(--tv-dialog-wide\)/u);
  });
});
