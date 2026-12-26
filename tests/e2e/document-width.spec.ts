import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import {
  cleanup,
  clickMenuItem,
  createTempDir,
  createTempWorkspace,
  killApp,
  launchApp,
  resizePageWindow,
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

interface ColumnMetrics {
  docWidth: string | undefined;
  mainWidth: number;
  columnWidth: number;
}

async function measureColumn(page: Page): Promise<ColumnMetrics> {
  return page.evaluate(() => {
    const main = document.querySelector('main');
    const column = document.querySelector('.tv-editor-root, .tv-document');
    if (!main || !column) {
      throw new Error('Missing main or document column');
    }
    return {
      docWidth: document.documentElement.dataset.docWidth,
      mainWidth: main.getBoundingClientRect().width,
      columnWidth: column.getBoundingClientRect().width,
    };
  });
}

test('keeps all three document width options visibly distinct in compact and wide windows', async () => {
  const longParagraph =
    '这是一段用于验证正文宽度设置的长段落，通过足够长的内容来观察不同宽度下的换行位置和阅读体验。'.repeat(
      3,
    );
  const workspace = createTempWorkspace({
    'width.md': `# 正文宽度验证\n\n${longParagraph}\n`,
  });
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir, args: [workspace] });
  apps.push(app);

  await resizePageWindow(app, page, 1120, 720);
  const sidebar = page.getByRole('complementary', { name: zhCommon.workspace.sidebarLabel });
  await sidebar
    .getByRole('group', { name: zhCommon.workspace.fileTree })
    .getByRole('button', { name: 'width.md', exact: true })
    .click();
  await waitForEditor(page);

  await clickMenuItem(app, zhCommon.menu.appSettings, page);
  const dialog = page.getByRole('dialog', { name: zhCommon.settings.title });
  await expect(dialog).toBeVisible();
  const widthGroup = dialog.getByRole('group', { name: zhCommon.settings.docWidthLegend });

  async function selectWidth(
    label: string,
    setting: 'comfortable' | 'wide' | 'full',
  ): Promise<void> {
    await widthGroup.getByRole('radio', { name: label, exact: true }).check();
    await expect(page.locator('html')).toHaveAttribute('data-doc-width', setting);
  }

  async function expectColumnWidth(expected: number): Promise<void> {
    await expect
      .poll(async () => Math.abs((await measureColumn(page)).columnWidth - expected))
      .toBeLessThan(1.5);
  }

  await expect.poll(async () => (await measureColumn(page)).mainWidth).toBeGreaterThan(800);
  const compactMainWidth = (await measureColumn(page)).mainWidth;
  expect(compactMainWidth).toBeLessThan(1040);

  const compactComfortable = Math.min(780, compactMainWidth * 0.7);
  const compactWide = Math.min(1040, compactMainWidth * 0.88);
  expect(compactWide - compactComfortable).toBeGreaterThan(80);
  expect(compactMainWidth - compactWide).toBeGreaterThan(50);

  await selectWidth(zhCommon.settings.docWidthComfortable, 'comfortable');
  await expectColumnWidth(compactComfortable);
  await selectWidth(zhCommon.settings.docWidthWide, 'wide');
  await expectColumnWidth(compactWide);
  await selectWidth(zhCommon.settings.docWidthFull, 'full');
  await expectColumnWidth(compactMainWidth);

  // 阅读态复用同一正文宽度令牌，在默认窄窗口下也应区分舒适与铺满。
  await dialog.getByRole('button', { name: zhCommon.common.close, exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const modeGroup = page.getByRole('radiogroup', { name: zhCommon.editor.modeLegend });
  await modeGroup.getByRole('radio', { name: zhCommon.editor.modeRead, exact: true }).click();
  await expect(page.getByRole('region', { name: zhCommon.reader.label })).toBeVisible();
  await clickMenuItem(app, zhCommon.menu.appSettings, page);
  await expect(dialog).toBeVisible();
  await selectWidth(zhCommon.settings.docWidthComfortable, 'comfortable');
  await expectColumnWidth(compactComfortable);
  await selectWidth(zhCommon.settings.docWidthFull, 'full');
  await expectColumnWidth(compactMainWidth);

  // 宽屏窗口下恢复设计规格：舒适 780px、宽 1040px、铺满 100%。
  await dialog.getByRole('button', { name: zhCommon.common.close, exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await modeGroup.getByRole('radio', { name: zhCommon.editor.modeEdit, exact: true }).click();
  await waitForEditor(page);
  await resizePageWindow(app, page, 1600, 920);
  await expect.poll(async () => (await measureColumn(page)).mainWidth).toBeGreaterThan(1100);
  const largeMainWidth = (await measureColumn(page)).mainWidth;

  await clickMenuItem(app, zhCommon.menu.appSettings, page);
  await expect(dialog).toBeVisible();
  await selectWidth(zhCommon.settings.docWidthComfortable, 'comfortable');
  await expectColumnWidth(780);
  await selectWidth(zhCommon.settings.docWidthWide, 'wide');
  await expectColumnWidth(1040);
  await selectWidth(zhCommon.settings.docWidthFull, 'full');
  await expectColumnWidth(largeMainWidth);
});
