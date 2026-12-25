import { expect, test, type ElectronApplication } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  cleanup,
  createTempDir,
  createTempWorkspace,
  killApp,
  launchApp,
  pressMenuShortcut,
  tabByTitle,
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

test('supports three-state switching, table editing, source formatting and relative links', async () => {
  const workspace = createTempWorkspace({
    'a.md': [
      '# 标题',
      '',
      '正文 **加粗**。',
      '',
      '| 名称 | 值 |',
      '| --- | --- |',
      '| 旧值 | 2 |',
      '',
      '[打开 b](b.md)',
      '',
    ].join('\n'),
    'b.md': '# 第二个文档\n',
  });
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({
    userDataDir,
    args: [path.join(workspace, 'a.md')],
  });
  apps.push(app);
  await waitForEditor(page);

  await page.locator('.cm-content').click();
  const editorOutline = await page.locator('.cm-editor').evaluate((element) => {
    return getComputedStyle(element).outlineStyle;
  });
  expect(editorOutline).toBe('none');

  const modeGroup = page.getByRole('radiogroup', { name: zhCommon.editor.modeLegend });
  await expect(
    modeGroup.getByRole('radio', { name: zhCommon.editor.modeRead, exact: true }),
  ).toBeEnabled();

  // 默认即时渲染：标题与表格 widget 可见。
  await expect(page.locator('.tv-table-widget')).toBeVisible();
  await expect(page.locator('.tv-heading')).toContainText('标题');

  // 阅读态渲染同一内存文档。
  await modeGroup.getByRole('radio', { name: zhCommon.editor.modeRead, exact: true }).click();
  await expect(page.getByRole('region', { name: zhCommon.reader.label })).toBeVisible();
  await expect(page.locator('h1#标题')).toBeVisible();

  // 大纲与文件树是两个页签，大纲导航在阅读态可用。
  await page.getByRole('tab', { name: zhCommon.outline.title, exact: true }).click();
  await page.getByRole('button', { name: '标题', exact: true }).click();

  // 相对链接在应用内打开另一个标签。
  await page.getByRole('link', { name: '打开 b' }).click();
  await expect(tabByTitle(page, 'b.md')).toBeVisible();
  await expect(page.locator('.tv-heading')).toContainText('第二个文档');

  // 回到 a.md，切到即时渲染编辑并直接修改表格。
  await tabByTitle(page, 'a.md').click();
  await modeGroup.getByRole('radio', { name: zhCommon.editor.modeEdit, exact: true }).click();
  await page.locator('.tv-table-widget td').first().click();
  await expect(page.getByRole('group', { name: zhCommon.table.toolbarLabel })).toBeVisible();
  const inputs = page
    .getByRole('group', { name: zhCommon.table.toolbarLabel })
    .getByRole('textbox');
  await inputs.nth(2).fill('新值');
  await pressMenuShortcut(app, page, 'S', ['control']);
  await expect
    .poll(() => readFileSync(path.join(workspace, 'a.md'), 'utf8'))
    .toContain('| 新值 | 2   |');

  // 编辑源码：表格已格式化并切到源码态。
  await page.getByRole('button', { name: zhCommon.table.editSource }).click();
  await expect(
    modeGroup.getByRole('radio', { name: zhCommon.editor.modeSource, exact: true }),
  ).toHaveAttribute('aria-checked', 'true');
  await waitForEditor(page);
  await expect(page.locator('.cm-lineNumbers')).toBeVisible();
});
