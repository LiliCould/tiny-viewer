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
    expect(script).toMatch(/LangString TV_APP_DESCRIPTION\s+2052\s+"[^"]*"/u);
    expect(script).toMatch(/LangString TV_APP_DESCRIPTION\s+1033\s+"[^"]*"/u);
    expect(script).toMatch(/LangString TV_UNINSTALL_DELETE_DATA\s+2052\s+"[^"]*"/u);
    expect(script).toMatch(/LangString TV_UNINSTALL_DELETE_DATA\s+1033\s+"[^"]*"/u);
    expect(script).toContain('!macro customInstall');
    expect(script).toContain('!macro customUnInstall');
    expect(script).toContain('!macroend');
  });

  it('registers ProgID, OpenWithProgids, Default Apps capabilities and context-menu verb', () => {
    expect(script).toContain('!macro TVRegisterHandler REGCTX');
    expect(script).toContain('WriteRegStr ${REGCTX} "Software\\Classes\\tiny-viewer.md"');
    expect(script).toContain('DefaultIcon');
    expect(script).toContain('WriteRegNone ${REGCTX} "Software\\Classes\\.md\\OpenWithProgids"');
    expect(script).toContain('Software\\Classes\\Applications\\${APP_EXECUTABLE_FILENAME}');
    expect(script).toContain('Software\\tiny-viewer\\Capabilities');
    expect(script).toContain('Software\\tiny-viewer\\Capabilities\\FileAssociations');
    expect(script).toContain('Software\\RegisteredApplications');
    expect(script).toContain('SystemFileAssociations\\.md\\shell\\tiny-viewer');
    expect(script).toContain('"$INSTDIR\\${APP_EXECUTABLE_FILENAME}" "%1"');
    expect(script).toContain('!insertmacro TVRegisterHandler SHCTX');
    expect(script).not.toMatch(/\bHKLM\b/u);
    expect(config.nsis.fileAssociations).toBeUndefined();
  });

  it('also registers and overrides the current user classes for all-users installs', () => {
    expect(script).toContain('!macro TVWriteMdBackup REGCTX');
    expect(script).toContain('HasMdAssociation');
    expect(script).toContain('MdAssociation');
    expect(script).toMatch(
      /\$\{If\}\s+\$installMode\s+==\s+"all"[\s\S]*!insertmacro TVRegisterHandler HKCU[\s\S]*!insertmacro TVWriteMdBackup HKCU[\s\S]*WriteRegStr HKCU "Software\\Classes\\\.md" "" "tiny-viewer\.md"[\s\S]*\$\{EndIf\}/u,
    );
    expect(script).toContain('SHChangeNotify');
  });

  it('restores the previous .md association and removes app-owned registry keys on uninstall', () => {
    expect(script).toContain('!macro TVUnregister REGCTX');
    expect(script).toContain(
      'DeleteRegKey ${REGCTX} "Software\\Classes\\SystemFileAssociations\\.md\\shell\\tiny-viewer"',
    );
    expect(script).toContain(
      'DeleteRegValue ${REGCTX} "Software\\Classes\\.md\\OpenWithProgids" "tiny-viewer.md"',
    );
    expect(script).toContain('DeleteRegKey ${REGCTX} "Software\\Classes\\tiny-viewer.md"');
    expect(script).toContain(
      'DeleteRegKey ${REGCTX} "Software\\Classes\\Applications\\${APP_EXECUTABLE_FILENAME}"',
    );
    expect(script).toContain(
      'DeleteRegValue ${REGCTX} "Software\\RegisteredApplications" "tiny-viewer"',
    );
    expect(script).toContain('DeleteRegKey ${REGCTX} "Software\\tiny-viewer\\Capabilities"');
    expect(script).toContain('DeleteRegValue ${REGCTX} "Software\\Classes\\.md" ""');
    expect(script).toContain('WriteRegStr ${REGCTX} "Software\\Classes\\.md" ""');
    expect(script).toContain('Software\\tiny-viewer\\Backup');
    expect(script).toContain('!insertmacro TVUnregister SHCTX');
    expect(script).toMatch(
      /\$\{If\}\s+\$installMode\s+==\s+"all"[\s\S]*!insertmacro TVUnregister HKCU[\s\S]*\$\{EndIf\}/u,
    );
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
