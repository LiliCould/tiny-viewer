import { AppError } from '../errors';
import { THEME_TOKEN_NAMES } from '../theme';

const KNOWN_TOKENS = new Set<string>(THEME_TOKEN_NAMES);

export interface ParsedCustomTheme {
  tokens: Record<string, string>;
  appearance: 'light' | 'dark';
}

function parseHexLuminance(value: string): number | undefined {
  const normalized = value.trim().replace('#', '');
  const hex =
    normalized.length === 3
      ? normalized
          .split('')
          .map((char) => `${char}${char}`)
          .join('')
      : normalized;
  if (!/^[0-9a-f]{6}$/i.test(hex)) {
    return undefined;
  }
  const [r, g, b] = [0, 2, 4].map((offset) => {
    const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Parse a user-imported theme CSS file.
 * Only a single `:root { --tv-*: value; }` block with known tokens is accepted;
 * selectors, at-rules, scripts and external url()/expression() are rejected.
 */
export function parseCustomThemeCss(cssText: string): ParsedCustomTheme {
  const withoutComments = cssText.replace(/\/\*[\s\S]*?\*\//g, '').trim();
  if (withoutComments.length === 0) {
    throw new AppError('INVALID_THEME_CSS');
  }
  const blockMatch = withoutComments.match(/^:root\s*\{([\s\S]*)\}$/);
  if (!blockMatch) {
    throw new AppError('INVALID_THEME_CSS');
  }
  const body = blockMatch[1] ?? '';
  if (
    /[{}]/.test(body) ||
    /@/i.test(body) ||
    /url\s*\(/i.test(body) ||
    /expression\s*\(/i.test(body) ||
    /<\/?style/i.test(body) ||
    /!important/i.test(body) ||
    /javascript\s*:/i.test(body)
  ) {
    throw new AppError('INVALID_THEME_CSS');
  }

  const tokens: Record<string, string> = {};
  for (const rawDeclaration of body.split(';')) {
    const declaration = rawDeclaration.trim();
    if (declaration.length === 0) {
      continue;
    }
    const colonIndex = declaration.indexOf(':');
    if (colonIndex <= 0) {
      throw new AppError('INVALID_THEME_CSS');
    }
    const name = declaration.slice(0, colonIndex).trim();
    const value = declaration.slice(colonIndex + 1).trim();
    if (!name.startsWith('--tv-') || !KNOWN_TOKENS.has(name) || value.length === 0) {
      throw new AppError('INVALID_THEME_CSS');
    }
    if (/[;{}<>]/.test(value) || /url\s*\(/i.test(value)) {
      throw new AppError('INVALID_THEME_CSS');
    }
    tokens[name] = value;
  }
  if (Object.keys(tokens).length === 0) {
    throw new AppError('INVALID_THEME_CSS');
  }

  const backgroundValue = tokens['--tv-color-bg-canvas'] ?? tokens['--tv-color-bg'] ?? '';
  const luminance = parseHexLuminance(backgroundValue);
  const appearance: 'light' | 'dark' =
    luminance !== undefined && luminance < 0.35 ? 'dark' : 'light';
  return { tokens, appearance };
}

/** Convert a theme file basename into a settings-safe custom theme slug. */
export function themeSlugFromName(displayName: string, uniqueSuffix: string): string {
  const base = displayName
    .trim()
    .replace(/\.css$/i, '')
    .toLowerCase();
  const ascii = base
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return ascii.length > 0 ? ascii : `theme-${uniqueSuffix}`;
}
