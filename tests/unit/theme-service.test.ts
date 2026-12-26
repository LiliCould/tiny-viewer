import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createThemeService } from '../../src/main/theme/service';
import { AppError } from '../../src/shared/errors';

const dirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'tv-theme-'));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const CSS = ':root { --tv-color-bg-canvas: #fbfaf7; --tv-color-accent: #2f6b5b; }';

describe('ThemeService', () => {
  it('imports, lists, resolves and removes custom themes', () => {
    const root = tempDir();
    const sourceDir = tempDir();
    const source = path.join(sourceDir, 'Forest.css');
    writeFileSync(source, CSS, 'utf8');
    const service = createThemeService({ rootDir: path.join(root, 'themes') });

    const imported = service.importFromPath(source);
    expect(imported.id).toBe('custom:forest');
    expect(imported.name).toBe('Forest.css');
    expect(imported.appearance).toBe('light');
    expect(service.list()).toHaveLength(1);
    expect(service.resolveTokens('custom:forest')?.['--tv-color-accent']).toBe('#2f6b5b');

    service.remove('custom:forest');
    expect(service.list()).toHaveLength(0);
  });

  it('handles unicode filenames deterministically and rejects invalid ids/sources', () => {
    const root = tempDir();
    const sourceDir = tempDir();
    const source = path.join(sourceDir, '森绿手记.css');
    writeFileSync(source, CSS, 'utf8');
    const service = createThemeService({ rootDir: path.join(root, 'themes') });
    const imported = service.importFromPath(source);
    expect(imported.id).toMatch(/^custom:theme-[0-9a-f]{8}$/);
    expect(imported.name).toBe('森绿手记.css');
    expect(() => service.remove('custom:../evil')).toThrow(AppError);
    expect(() => service.importFromPath(path.join(sourceDir, 'missing.css'))).toThrow(AppError);
  });
});
