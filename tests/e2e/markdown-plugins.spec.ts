import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  cleanup,
  clickMenuItem,
  createTempDir,
  createTempWorkspace,
  isTabDirty,
  killApp,
  launchApp,
  pressMenuShortcut,
  waitForEditor,
  zhCommon,
} from './helpers';

const apps: ElectronApplication[] = [];

test.afterEach(async () => {
  for (const app of apps.splice(0)) {
    await killApp(app).catch(() => undefined);
  }
  cleanup();
});

async function openFile(page: Page, fileName: string): Promise<void> {
  await page
    .getByRole('complementary', { name: zhCommon.workspace.sidebarLabel })
    .getByRole('group', { name: zhCommon.workspace.fileTree })
    .getByRole('button', { name: fileName, exact: true })
    .click();
  await waitForEditor(page);
}

test('renders extended markdown, toggles inline HTML with risk confirmation and saves task checkboxes', async () => {
  const source = [
    '---',
    'title: Extensions',
    '---',
    '# Extended',
    '',
    '- [ ] first task',
    '- [x] second task',
    '',
    'Inline $a^2+b^2$ math',
    '',
    'Footnotes[^1]',
    '',
    '[^1]: footnote text',
    '',
    '<div class="safe-html">safe content</div><script>alert(1)</script>',
    '',
  ].join('\n');
  const workspace = createTempWorkspace({ 'ext.md': source });
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir, args: [workspace] });
  apps.push(app);
  await openFile(page, 'ext.md');

  const modeGroup = page.getByRole('radiogroup', { name: zhCommon.editor.modeLegend });
  await modeGroup.getByRole('radio', { name: zhCommon.editor.modeRead, exact: true }).click();
  const reader = page.getByRole('region', { name: zhCommon.reader.label });
  await expect(reader).toBeVisible();
  await expect(reader.locator('.tv-doc-meta')).toBeVisible();
  await expect(reader.locator('.tv-math-block .katex, .katex').first()).toBeVisible();
  await expect(reader.locator('.footnote-ref, .footnotes').first()).toBeVisible();
  await expect(reader.locator('.safe-html')).toHaveCount(0);

  await reader.locator('.tv-task-checkbox').first().click();
  await expect.poll(() => isTabDirty(page, 'ext.md')).toBe(true);
  await pressMenuShortcut(app, page, 'S', ['control']);
  await expect
    .poll(() => readFileSync(path.join(workspace, 'ext.md'), 'utf8'))
    .toContain('- [x] first task');

  await clickMenuItem(app, zhCommon.menu.appSettings, page);
  const settings = page.getByRole('dialog', { name: zhCommon.settings.title });
  await settings
    .getByRole('button', { name: zhCommon.settings.settingsNavPlugins, exact: true })
    .click();
  const htmlToggle = settings.getByRole('checkbox', {
    name: new RegExp(zhCommon.settings.settingsPluginsNameInlineHtml),
  });
  await htmlToggle.click();
  const riskDialog = page.getByRole('dialog', {
    name: zhCommon.settings.settingsPluginsInlineHtmlRiskTitle,
  });
  await expect(riskDialog).toBeVisible();
  await riskDialog.getByRole('button', { name: zhCommon.common.cancel, exact: true }).click();
  await expect(htmlToggle).not.toBeChecked();

  await htmlToggle.click();
  await riskDialog.getByRole('button', { name: zhCommon.common.confirm, exact: true }).click();
  await expect(htmlToggle).toBeChecked();
  await settings.getByRole('button', { name: zhCommon.common.close, exact: true }).click();
  await expect(settings).toHaveCount(0);
  await expect(reader.locator('.safe-html')).toHaveText('safe content');
  await expect(reader.locator('script')).toHaveCount(0);
});

test('loads installed official plugins through the restricted protocol and manages enable state and install dialog', async () => {
  const workspace = createTempWorkspace({
    'diagram.md': '# Diagram\n\n```mermaid\ngraph TD; A-->B\n```\n',
  });
  const userDataDir = createTempDir();
  const pluginDir = path.join(userDataDir, 'plugins', 'mermaid', '1.0.0');
  mkdirSync(pluginDir, { recursive: true });
  writeFileSync(
    path.join(pluginDir, 'manifest.json'),
    JSON.stringify({
      schemaVersion: 1,
      id: 'mermaid',
      name: { 'zh-CN': 'Mermaid 图表', 'en-US': 'Mermaid diagrams' },
      description: { 'zh-CN': 'Mermaid', 'en-US': 'Mermaid' },
      version: '1.0.0',
      apiVersion: 1,
      minAppVersion: '0.1.0',
      entry: 'index.js',
    }),
    'utf8',
  );
  writeFileSync(
    path.join(pluginDir, 'index.js'),
    'export default { activate(context) { context.registerCodeBlockRenderer("mermaid", (source, element) => { element.textContent = `rendered:${source}`; }); } };',
    'utf8',
  );
  writeFileSync(
    path.join(userDataDir, 'plugins-state.json'),
    JSON.stringify({
      schemaVersion: 1,
      builtins: {},
      installed: { mermaid: { version: '1.0.0', enabled: true } },
    }),
    'utf8',
  );

  const { app, page } = await launchApp({ userDataDir, args: [workspace] });
  apps.push(app);
  await openFile(page, 'diagram.md');
  const modeGroup = page.getByRole('radiogroup', { name: zhCommon.editor.modeLegend });
  await modeGroup.getByRole('radio', { name: zhCommon.editor.modeRead, exact: true }).click();
  const mermaid = page.locator('.tv-mermaid');
  await expect(mermaid).toHaveText('rendered:graph TD; A-->B', { timeout: 15_000 });

  await clickMenuItem(app, zhCommon.menu.appSettings, page);
  const settings = page.getByRole('dialog', { name: zhCommon.settings.title });
  await settings
    .getByRole('button', { name: zhCommon.settings.settingsNavPlugins, exact: true })
    .click();
  await expect(
    settings.getByText(zhCommon.settings.settingsPluginsVersion.replace('{{version}}', '1.0.0')),
  ).toBeVisible();
  const enableToggle = settings.getByRole('checkbox', {
    name: zhCommon.settings.settingsPluginsEnable.replace(
      '{{name}}',
      zhCommon.settings.settingsPluginsNameMermaid,
    ),
  });
  await expect(enableToggle).toBeChecked();
  await enableToggle.click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (
          globalThis as unknown as { tinyViewer: { plugin: { getState(): Promise<unknown> } } }
        ).tinyViewer.plugin.getState(),
      ),
    )
    .toMatchObject({ installed: { mermaid: { enabled: false } } });
  await settings.getByRole('button', { name: zhCommon.common.close, exact: true }).click();
  await expect(settings).toHaveCount(0);
  await expect(page.locator('.tv-mermaid')).toHaveCount(0);
  await expect(page.getByRole('region', { name: zhCommon.reader.label })).toContainText(
    'graph TD; A-->B',
  );

  await clickMenuItem(app, zhCommon.menu.appSettings, page);
  await settings
    .getByRole('button', { name: zhCommon.settings.settingsNavPlugins, exact: true })
    .click();
  await settings
    .getByRole('button', { name: zhCommon.settings.settingsPluginsUninstall, exact: true })
    .click();
  const installButton = settings.getByRole('button', {
    name: zhCommon.settings.settingsPluginsInstall,
    exact: true,
  });
  await expect(installButton).toBeVisible();
  await installButton.click();
  const installDialog = page.getByRole('dialog', {
    name: zhCommon.settings.settingsPluginsInstallTitle.replace(
      '{{name}}',
      zhCommon.settings.settingsPluginsNameMermaid,
    ),
  });
  await expect(installDialog).toBeVisible();
  await expect(
    installDialog.getByRole('radio', {
      name: new RegExp(zhCommon.settings.settingsPluginsInstallFromDirect),
    }),
  ).toBeVisible();
  await expect(
    installDialog.getByRole('button', {
      name: zhCommon.settings.settingsPluginsStartDownload,
      exact: true,
    }),
  ).toBeVisible();
  await installDialog.getByRole('button', { name: zhCommon.common.cancel, exact: true }).click();
  await expect(installDialog).toHaveCount(0);
});
