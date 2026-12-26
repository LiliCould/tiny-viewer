import { expect, test, type ElectronApplication } from '@playwright/test';
import { cleanup, createTempDir, getWindowStates, killApp, launchApp, zhCommon } from './helpers';

const apps: ElectronApplication[] = [];

test.afterEach(async () => {
  for (const app of apps.splice(0)) {
    await killApp(app).catch(() => undefined);
  }
  cleanup();
});

test('launches a visible window with isolated userData, preload bridge and localized default welcome', async () => {
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir });
  apps.push(app);

  const windows = await getWindowStates(app);
  expect(windows).toHaveLength(1);
  expect(windows[0]?.visible).toBe(true);

  await expect(page).toHaveTitle(zhCommon.app.name);
  expect(
    await page.evaluate(
      () => typeof (globalThis as unknown as { tinyViewer?: unknown }).tinyViewer,
    ),
  ).toBe('object');
  expect(
    await page.evaluate(() =>
      Object.keys(
        (globalThis as unknown as { tinyViewer: Record<string, unknown> }).tinyViewer,
      ).sort(),
    ),
  ).toEqual([
    'app',
    'config',
    'dialog',
    'export',
    'file',
    'getDroppedPath',
    'plugin',
    'recovery',
    'theme',
    'window',
    'workspace',
  ]);

  // 隔离 userData：设置、项目与恢复草稿均写入测试临时目录。
  expect(await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'))).toBe(
    userDataDir,
  );
  const settings = await page.evaluate(() =>
    (
      globalThis as unknown as {
        tinyViewer: {
          config: {
            get(): Promise<{
              language: string;
              pageMode: string;
              theme: string;
              restoreSession?: boolean;
            }>;
          };
        };
      }
    ).tinyViewer.config.get(),
  );
  expect(settings).toMatchObject({ language: 'system', pageMode: 'multi-tab', theme: 'system' });
  expect(settings.restoreSession).toBe(false);
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await expect(page.locator('html')).toHaveAttribute('data-theme', /^(light|dark)$/);

  // 默认多标签欢迎页：标题、副标题、打开文件夹/文件入口与项目区域。
  await expect(page.getByRole('heading', { name: zhCommon.welcome.title })).toBeVisible();
  await expect(page.getByText(zhCommon.welcome.subtitle)).toBeVisible();
  await expect(
    page.getByRole('button', { name: zhCommon.welcome.openFolder, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: zhCommon.welcome.openFile, exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: zhCommon.projects.title })).toBeVisible();
  await expect(page.getByText(zhCommon.projects.empty)).toBeVisible();
  await expect(page.getByRole('tablist', { name: zhCommon.tabs.list })).toHaveCount(0);
});
