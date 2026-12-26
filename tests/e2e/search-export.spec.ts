import { expect, test, type ElectronApplication } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  cleanup,
  clickMenuItem,
  createTempDir,
  createTempWorkspace,
  getEditorText,
  isTabDirty,
  killApp,
  launchApp,
  mockSaveDialog,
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

test('finds and replaces in all three modes, validates regex and keeps highlights in sync', async () => {
  const workspace = createTempWorkspace({ 'a.md': 'alpha beta alpha\n' });
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir, args: [workspace] });
  apps.push(app);

  await page
    .getByRole('complementary', { name: zhCommon.workspace.sidebarLabel })
    .getByRole('group', { name: zhCommon.workspace.fileTree })
    .getByRole('button', { name: 'a.md', exact: true })
    .click();
  await waitForEditor(page);

  await pressMenuShortcut(app, page, 'F', ['control']);
  const bar = page.getByRole('search', { name: zhCommon.search.barLabel });
  await expect(bar).toBeVisible();
  const findInput = bar.getByRole('textbox', { name: zhCommon.search.findLabel });
  await findInput.fill('alpha');
  await expect(bar.getByText('1 / 2')).toBeVisible();
  await findInput.press('Enter');
  await expect(bar.getByText('2 / 2')).toBeVisible();

  await bar.getByRole('button', { name: zhCommon.search.regex }).click();
  await findInput.fill('[');
  await expect(bar.getByRole('alert')).toHaveText(zhCommon.search.invalidRegex);
  await bar.getByRole('button', { name: zhCommon.search.regex }).click();

  const modeGroup = page.getByRole('radiogroup', { name: zhCommon.editor.modeLegend });
  await modeGroup.getByRole('radio', { name: zhCommon.editor.modeRead, exact: true }).click();
  await expect(page.getByRole('region', { name: zhCommon.reader.label })).toBeVisible();
  await expect(bar).toBeVisible();
  await findInput.fill('alpha');
  await expect(bar.getByText('1 / 2')).toBeVisible();
  await expect(page.locator('.tv-search-match')).toHaveCount(2);

  await modeGroup.getByRole('radio', { name: zhCommon.editor.modeSource, exact: true }).click();
  await expect(bar).toBeVisible();
  await expect(bar.getByText('1 / 2')).toBeVisible();

  await pressMenuShortcut(app, page, 'H', ['control']);
  const replaceInput = bar.getByRole('textbox', { name: zhCommon.search.replaceLabel });
  await replaceInput.fill('gamma');
  await bar.getByRole('button', { name: zhCommon.search.replaceAll }).click();
  await expect.poll(() => getEditorText(page)).toContain('gamma beta gamma');
  await expect.poll(() => isTabDirty(page, 'a.md')).toBe(true);
});

test('searches the workspace through Ctrl+Shift+F and double Shift and opens the matching line', async () => {
  const workspace = createTempWorkspace({
    'notes/a.md': '# A\n\nneedle here\n',
    'other.md': 'nothing\n',
    'needle-guide.md': 'plain content\n',
  });
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir, args: [workspace] });
  apps.push(app);

  await page
    .getByRole('complementary', { name: zhCommon.workspace.sidebarLabel })
    .getByRole('group', { name: zhCommon.workspace.fileTree })
    .getByRole('button', { name: 'other.md', exact: true })
    .click();
  await waitForEditor(page);

  await pressMenuShortcut(app, page, 'F', ['control', 'shift']);
  const palette = page.getByRole('dialog', { name: zhCommon.search.paletteLabel });
  await expect(palette).toBeVisible();
  const input = palette.getByRole('textbox', { name: zhCommon.search.paletteLabel });
  await input.fill('needle');
  const row = palette.getByRole('button', { name: /notes\/a\.md/ });
  await expect(row).toBeVisible();
  await expect(palette.getByRole('button', { name: /needle-guide\.md/ })).toBeVisible();
  await row.click();

  await expect(palette).toHaveCount(0);
  const bar = page.getByRole('search', { name: zhCommon.search.barLabel });
  await expect(bar).toBeVisible();
  await expect(bar.getByRole('textbox', { name: zhCommon.search.findLabel })).toHaveValue('needle');
  await expect.poll(() => getEditorText(page)).toContain('needle here');
  await expect(page.locator('.tv-search-match')).toHaveCount(1);

  await page.keyboard.press('Escape');
  await expect(bar).toHaveCount(0);
  await page.keyboard.press('Shift');
  await page.waitForTimeout(80);
  await page.keyboard.press('Shift');
  await expect(palette).toBeVisible();
});

test('previews and exports HTML and PDF with an independently selected theme', async () => {
  const workspace = createTempWorkspace({
    'doc.md': '# Export Title\n\n## Section\n\nBody **bold**\n',
  });
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir, args: [workspace] });
  apps.push(app);

  await page
    .getByRole('complementary', { name: zhCommon.workspace.sidebarLabel })
    .getByRole('group', { name: zhCommon.workspace.fileTree })
    .getByRole('button', { name: 'doc.md', exact: true })
    .click();
  await waitForEditor(page);

  const exportDir = createTempDir('tiny-viewer-export-');
  const htmlPath = path.join(exportDir, 'export.html');
  await clickMenuItem(app, zhCommon.menu.fileExportHtml, page);
  let dialog = page.getByRole('dialog', { name: zhCommon.export.dialogTitle });
  await expect(dialog).toBeVisible();
  const preview = dialog.getByLabel(zhCommon.export.previewAria);
  await expect(preview).toContainText('Export Title');
  await dialog.getByRole('radio', { name: zhCommon.settings.themeDark, exact: true }).click();
  await expect(preview).toHaveAttribute('data-preview-theme', 'dark');

  await mockSaveDialog(app, [htmlPath]);
  await dialog.getByRole('button', { name: zhCommon.export.exportHtml, exact: true }).click();
  await expect.poll(() => existsSync(htmlPath)).toBe(true);
  await expect(dialog).toHaveCount(0);
  const html = readFileSync(htmlPath, 'utf8');
  expect(html).toContain('<title>doc.md</title>');
  expect(html).toContain('--tv-color-bg: #171c19;');
  expect(html).toContain('Export Title');
  expect(html).not.toContain('<script');

  const pdfPath = path.join(exportDir, 'export.pdf');
  await clickMenuItem(app, zhCommon.menu.fileExportPdf, page);
  dialog = page.getByRole('dialog', { name: zhCommon.export.dialogTitle });
  await expect(dialog).toBeVisible();
  const pdfPreview = dialog.getByLabel(zhCommon.export.previewAria);
  await expect(pdfPreview).toHaveAttribute('data-preview-format', 'pdf');
  await expect(pdfPreview).toHaveAttribute('data-a4-page', 'true');
  await mockSaveDialog(app, [pdfPath]);
  await dialog.getByRole('button', { name: zhCommon.export.exportPdf, exact: true }).click();
  await expect.poll(() => existsSync(pdfPath), { timeout: 30_000 }).toBe(true);
  expect(readFileSync(pdfPath).subarray(0, 4).toString()).toBe('%PDF');
  await expect(dialog).toHaveCount(0);
});
