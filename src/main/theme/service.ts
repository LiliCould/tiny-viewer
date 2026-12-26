import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { AppError } from '../../shared/errors';
import { parseCustomThemeCss, themeSlugFromName } from '../../shared/theme/css';
import type { ThemeDefinition } from '../../shared/schemas/theme';

interface ThemeMetadata {
  [id: string]: { name: string };
}

export interface ThemeService {
  rootDir: string;
  list(): ThemeDefinition[];
  importFromPath(sourcePath: string): ThemeDefinition;
  remove(id: string): void;
  resolveTokens(id: string): Record<string, string> | undefined;
}

export function createThemeService(options: {
  rootDir: string;
  onError?: (error: unknown) => void;
}): ThemeService {
  const { rootDir } = options;
  const metadataPath = path.join(rootDir, 'metadata.json');
  const report = (error: unknown): void => {
    try {
      options.onError?.(error);
    } catch {
      // 错误回调不得影响主流程
    }
  };

  const ensureDir = (): void => {
    mkdirSync(rootDir, { recursive: true });
  };

  const readMetadata = (): ThemeMetadata => {
    if (!existsSync(metadataPath)) {
      return {};
    }
    try {
      const parsed: unknown = JSON.parse(readFileSync(metadataPath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as ThemeMetadata;
      }
    } catch (error) {
      report(error);
    }
    return {};
  };

  const writeMetadata = (metadata: ThemeMetadata): void => {
    ensureDir();
    writeFileSync(metadataPath, `${JSON.stringify(metadata, null, 2)}\n`, 'utf8');
  };

  const idToFile = (id: string): { slug: string; filePath: string } => {
    if (!/^custom:[a-z0-9][a-z0-9-]*$/.test(id)) {
      throw new AppError('THEME_NOT_FOUND');
    }
    const slug = id.slice('custom:'.length);
    return { slug, filePath: path.join(rootDir, `${slug}.css`) };
  };

  const loadDefinition = (slug: string, metadata: ThemeMetadata): ThemeDefinition | undefined => {
    const filePath = path.join(rootDir, `${slug}.css`);
    if (!existsSync(filePath)) {
      return undefined;
    }
    try {
      const parsed = parseCustomThemeCss(readFileSync(filePath, 'utf8'));
      return {
        id: `custom:${slug}`,
        name: metadata[`custom:${slug}`]?.name ?? `${slug}.css`,
        kind: 'custom',
        appearance: parsed.appearance,
        tokens: parsed.tokens,
      };
    } catch (error) {
      report(error);
      return undefined;
    }
  };

  return {
    rootDir,
    list(): ThemeDefinition[] {
      if (!existsSync(rootDir)) {
        return [];
      }
      const metadata = readMetadata();
      const slugs = readdirSync(rootDir)
        .filter((name) => name.toLowerCase().endsWith('.css'))
        .map((name) => name.slice(0, -4))
        .sort();
      return slugs
        .map((slug) => loadDefinition(slug, metadata))
        .filter((definition): definition is ThemeDefinition => definition !== undefined);
    },

    importFromPath(sourcePath: string): ThemeDefinition {
      let cssText: string;
      try {
        cssText = readFileSync(sourcePath, 'utf8');
      } catch {
        throw new AppError('INVALID_THEME_CSS');
      }
      const parsed = parseCustomThemeCss(cssText);
      const originalName = path.basename(sourcePath);
      const displayName = originalName.toLowerCase().endsWith('.css')
        ? originalName
        : `${originalName}.css`;
      const hash = createHash('sha1').update(displayName).digest('hex').slice(0, 8);
      const slug = themeSlugFromName(displayName, hash);
      ensureDir();
      writeFileSync(path.join(rootDir, `${slug}.css`), cssText, 'utf8');
      const metadata = readMetadata();
      metadata[`custom:${slug}`] = { name: displayName };
      writeMetadata(metadata);
      return {
        id: `custom:${slug}`,
        name: displayName,
        kind: 'custom',
        appearance: parsed.appearance,
        tokens: parsed.tokens,
      };
    },

    remove(id: string): void {
      const { filePath } = idToFile(id);
      if (!existsSync(filePath)) {
        throw new AppError('THEME_NOT_FOUND');
      }
      unlinkSync(filePath);
      const metadata = readMetadata();
      delete metadata[id];
      writeMetadata(metadata);
    },

    resolveTokens(id: string): Record<string, string> | undefined {
      const { slug } = idToFile(id);
      return loadDefinition(slug, readMetadata())?.tokens;
    },
  };
}
