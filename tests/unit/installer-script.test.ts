import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const scriptPath = resolve(process.cwd(), 'build/installer.nsh');
const script = readFileSync(scriptPath, 'utf8');
const config = require(resolve(process.cwd(), 'electron-builder.config.cjs')) as {
  nsis: { fileAssociations?: unknown; deleteAppDataOnUninstall?: boolean };
};

describe('NSIS custom installer script', () => {
  it('defines localized strings for association, context menu and uninstall data choice', () => {
    expect(script).toMatch(/LangString TV_OPEN_WITH\s+2052\s+"[^"]*"/u);
    expect(script).toMatch(/LangString TV_OPEN_WITH\s+1033\s+"[^"]*"/u);
    expect(script).toMatch(/LangString TV_UNINSTALL_DELETE_DATA\s+2052\s+"[^"]*"/u);
    expect(script).toMatch(/LangString TV_UNINSTALL_DELETE_DATA\s+1033\s+"[^"]*"/u);
    expect(script).toContain('!macro customInstall');
    expect(script).toContain('!macro customUnInstall');
    expect(script).toContain('!macroend');
  });

  it('registers ProgID, file association and context-menu verb with quoted paths', () => {
    expect(script).toContain('Software\\Classes\\tiny-viewer.md');
    expect(script).toContain('Software\\Classes\\.md');
    expect(script).toContain('SystemFileAssociations\\.md\\shell\\tiny-viewer');
    expect(script).toContain('"$INSTDIR\\${APP_EXECUTABLE_FILENAME}" "%1"');
    expect(script).toContain('DefaultIcon');
    expect(script).toContain('Backup');
    expect(script).toContain('HasMdAssociation');
    expect(script).toContain('MdAssociation');
    expect(script).not.toMatch(/\bHKLM\b/u);
    expect(script).not.toMatch(/WriteRegStr HKCU "Software\\\\(Classes|tiny-viewer\\\\Backup)/u);
    expect(script).toContain('SHCTX');
    expect(config.nsis.fileAssociations).toBeUndefined();
  });

  it('restores the previous .md association and removes app-owned registry keys on uninstall', () => {
    expect(script).toContain(
      'DeleteRegKey SHCTX "Software\\Classes\\SystemFileAssociations\\.md\\shell\\tiny-viewer"',
    );
    expect(script).toContain('DeleteRegKey SHCTX "Software\\Classes\\tiny-viewer.md"');
    expect(script).toContain('DeleteRegValue SHCTX "Software\\Classes\\.md" ""');
    expect(script).toContain('WriteRegStr SHCTX "Software\\Classes\\.md" ""');
    expect(script).toContain('Software\\tiny-viewer\\Backup');
  });

  it('preserves the selected installer language across UAC elevation and cleans temporary state', () => {
    expect(script).toContain('!define MUI_LANGDLL_REGISTRY_ROOT "HKCU"');
    expect(script).toContain('!define MUI_LANGDLL_REGISTRY_KEY "Software\\tiny-viewer\\Installer"');
    expect(script).toContain('!define MUI_LANGDLL_REGISTRY_VALUENAME "Language"');
    expect(script).toContain('!macro preInit');
    expect(script).toContain('DeleteRegValue HKCU "Software\\tiny-viewer\\Installer" "Language"');
    expect(script).toContain('!macro customInstallMode');
    expect(script).toContain(
      'WriteRegStr HKCU "Software\\tiny-viewer\\Installer" "Language" "$LANGUAGE"',
    );
    expect(script).toContain('DeleteRegKey /ifempty HKCU "Software\\tiny-viewer\\Installer"');
  });

  it('offers a default-checked uninstaller checkbox before uninstall and deletes data only when checked', () => {
    expect(script).toContain('!macro customUnWelcomePage');
    expect(script).toMatch(/NSD_CreateCheckbox/u);
    expect(script).toMatch(/\$\{NSD_Check\}\s+\$TVDeleteDataCheckbox/u);
    expect(script).toContain('TVDeleteUserData');
    expect(script).toMatch(
      /!macro customUnInstall[\s\S]*\$\{If\}\s+\$TVDeleteUserData\s+!=\s+"0"[\s\S]*RMDir \/r "\$APPDATA\\\$\{APP_FILENAME\}"/u,
    );
    expect(config.nsis.deleteAppDataOnUninstall).toBe(false);
  });
});
