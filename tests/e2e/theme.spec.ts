import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  cleanup,
  clickMenuItem,
  createTempDir,
  createTempWorkspace,
  getDialogCalls,
  killApp,
  launchApp,
  mockSaveDialog,
  waitForEditor,
  zhCommon,
  zhErrors,
} from './helpers';

interface BrowserDomScope {
  document: {
    documentElement: unknown;
    body: unknown;
  };
  getComputedStyle(element: unknown): { colorScheme: string; backgroundColor: string };
}

const apps: ElectronApplication[] = [];

test.afterEach(async () => {
  for (const app of apps.splice(0)) {
    await killApp(app).catch(() => undefined);
  }
  cleanup();
});

async function readTheme(page: Page): Promise<string | null> {
  return page.locator('html').getAttribute('data-theme');
}

async function readColorScheme(page: Page): Promise<string> {
  return page.evaluate(() => {
    const scope = globalThis as unknown as BrowserDomScope;
    return scope.getComputedStyle(scope.document.documentElement).colorScheme;
  });
}

async function readBodyBackground(page: Page): Promise<string> {
  return page.evaluate(() => {
    const scope = globalThis as unknown as BrowserDomScope;
    return scope.getComputedStyle(scope.document.body).backgroundColor;
  });
}

async function openSettingsFromWelcome(page: Page) {
  await page.getByRole('button', { name: zhCommon.common.settings, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: zhCommon.settings.title });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('switches between light and dark themes and persists the choice across restart', async () => {
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir });
  apps.push(app);

  const dialog = await openSettingsFromWelcome(page);
  const themeGroup = dialog.getByRole('group', { name: zhCommon.settings.themeLegend });
  await themeGroup.getByRole('radio').nth(2).check();
  await expect.poll(() => readTheme(page)).toBe('dark');
  expect(await readColorScheme(page)).toContain('dark');
  await expect.poll(() => readBodyBackground(page)).toBe('rgb(23, 28, 25)');

  await themeGroup.getByRole('radio').nth(1).check();
  await expect.poll(() => readTheme(page)).toBe('light');
  expect(await readColorScheme(page)).toContain('light');
  await expect.poll(() => readBodyBackground(page)).toBe('rgb(251, 250, 247)');

  await themeGroup.getByRole('radio').nth(2).check();
  await expect.poll(() => readTheme(page)).toBe('dark');
  await expect.poll(() => readBodyBackground(page)).toBe('rgb(23, 28, 25)');

  await killApp(app);
  const relaunched = await launchApp({ userDataDir });
  apps.push(relaunched.app);
  await expect.poll(() => readTheme(relaunched.page)).toBe('dark');
  await expect.poll(() => readBodyBackground(relaunched.page)).toBe('rgb(23, 28, 25)');
  const settings = await relaunched.page.evaluate(() =>
    (
      globalThis as unknown as {
        tinyViewer: { config: { get(): Promise<{ theme: string }> } };
      }
    ).tinyViewer.config.get(),
  );
  expect(settings.theme).toBe('dark');
});

test('follows system theme changes only while the theme setting is system', async () => {
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir });
  apps.push(app);

  const dialog = await openSettingsFromWelcome(page);
  const themeGroup = dialog.getByRole('group', { name: zhCommon.settings.themeLegend });
  await themeGroup.getByRole('radio').nth(0).check();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(() => readTheme(page)).toBe('dark');

  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(() => readTheme(page)).toBe('light');

  await themeGroup.getByRole('radio').nth(1).check();
  await expect.poll(() => readTheme(page)).toBe('light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(200);
  expect(await readTheme(page)).toBe('light');

  await themeGroup.getByRole('radio').nth(2).check();
  await expect.poll(() => readTheme(page)).toBe('dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForTimeout(200);
  expect(await readTheme(page)).toBe('dark');
});

test('exports the resolved theme CSS, handles cancel and reports write failures', async () => {
  const workspace = createTempWorkspace(
    { 'secret.md': 'private-document-body\n' },
    { name: '主题导出' },
  );
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir, args: [workspace] });
  apps.push(app);

  const sidebar = page.getByRole('complementary', { name: zhCommon.workspace.sidebarLabel });
  await sidebar
    .getByRole('group', { name: zhCommon.workspace.fileTree })
    .getByRole('button', { name: 'secret.md', exact: true })
    .click();
  await waitForEditor(page);
  await clickMenuItem(app, zhCommon.menu.appSettings);
  const dialog = page.getByRole('dialog', { name: zhCommon.settings.title });
  await expect(dialog).toBeVisible();

  const themeGroup = dialog.getByRole('group', { name: zhCommon.settings.themeLegend });
  await themeGroup.getByRole('radio').nth(2).check();
  await expect.poll(() => readTheme(page)).toBe('dark');

  const exportDir = createTempDir('tiny-viewer-theme-export-');
  const cssPath = path.join(exportDir, 'tiny-viewer-theme.css');
  await mockSaveDialog(app, [cssPath]);
  await dialog.getByRole('button', { name: zhCommon.settings.exportThemeCss, exact: true }).click();
  await expect.poll(() => existsSync(cssPath)).toBe(true);
  const css = readFileSync(cssPath, 'utf8');
  expect(css).toContain('/* tiny-viewer theme: dark */');
  expect(css).toMatch(/--tv-color-bg:\s*#171c19;/i);
  expect(css).toMatch(/--tv-color-accent:\s*#6faf9b;/i);
  expect(css).not.toContain('private-document-body');
  expect(css).not.toContain(workspace);
  expect(css).not.toContain(userDataDir);
  await expect(dialog.getByRole('status')).toHaveText(zhCommon.settings.exportThemeSuccess);

  await mockSaveDialog(app, [null]);
  await dialog.getByRole('button', { name: zhCommon.settings.exportThemeCss, exact: true }).click();
  await expect.poll(async () => (await getDialogCalls(app)).save.length).toBe(2);
  await expect(dialog.getByRole('status')).toHaveCount(0);

  const badPath = path.join(exportDir, 'missing-dir', 'theme.css');
  await mockSaveDialog(app, [badPath]);
  await dialog.getByRole('button', { name: zhCommon.settings.exportThemeCss, exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveText(
    zhErrors.SAVE_FAILED?.replace('{{path}}', badPath) ?? '',
  );
  await expect(dialog.getByRole('status')).toHaveCount(0);
  expect(existsSync(badPath)).toBe(false);
  const calls = await getDialogCalls(app);
  expect(calls.save.length).toBeGreaterThanOrEqual(3);
});
