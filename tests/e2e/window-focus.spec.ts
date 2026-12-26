import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  appendEditorText,
  cleanup,
  clickMenuItem,
  createTempDir,
  createTempWorkspace,
  focusPageWindow,
  getAppDir,
  getElectronExecutablePath,
  isPageWindowFocused,
  isTabDirty,
  killApp,
  launchApp,
  mockOpenDialog,
  pressMenuShortcut,
  secondInstanceOpen,
  tabByTitle,
  waitForEditor,
  waitForWindowCount,
  zhCommon,
} from './helpers';

const apps: ElectronApplication[] = [];

test.afterEach(async () => {
  for (const app of apps.splice(0)) {
    await killApp(app).catch(() => undefined);
  }
  cleanup();
});

function openChoiceDialog(page: Page) {
  return page.getByRole('dialog', { name: zhCommon.open.choiceTitle });
}

test('routes menu shortcuts and prompts to the naturally focused window after focus changes', async () => {
  const workspaceA = createTempWorkspace(
    { 'a.md': '# A\n', 'a2.md': '# A2\n' },
    { name: '焦点 工作区 A' },
  );
  const workspaceB = createTempWorkspace({ 'b.md': '# B\n' }, { name: '焦点 工作区 B' });
  const workspaceC = createTempWorkspace({ 'c.md': '# C\n' }, { name: '焦点 工作区 C' });
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir, args: [workspaceA] });
  apps.push(app);

  const sidebarA = page.getByRole('complementary', { name: zhCommon.workspace.sidebarLabel });
  const treeA = sidebarA.getByRole('group', { name: zhCommon.workspace.fileTree });
  await treeA.getByRole('button', { name: 'a.md', exact: true }).click();
  await waitForEditor(page);
  await appendEditorText(page, 'A-edit');
  await expect.poll(() => isTabDirty(page, 'a.md')).toBe(true);

  // 创建并绑定窗口 B，随后在 B 中制造脏文档。
  await secondInstanceOpen(getElectronExecutablePath(), getAppDir(), path.join(workspaceB, 'b.md'));
  await expect(openChoiceDialog(page)).toBeVisible();
  const windowPromise = app.waitForEvent('window');
  await openChoiceDialog(page)
    .getByRole('button', { name: zhCommon.open.newWindow, exact: true })
    .click();
  const pageB = await windowPromise;
  await waitForEditor(pageB);
  await waitForWindowCount(app, 2);
  await appendEditorText(pageB, 'B-edit');
  await expect.poll(() => isTabDirty(pageB, 'b.md')).toBe(true);

  // 用户自然切回窗口 A：Ctrl+S 只保存 A，不影响 B 的脏状态与磁盘内容。
  await focusPageWindow(app, page);
  await expect.poll(() => isPageWindowFocused(app, page)).toBe(true);
  await pressMenuShortcut(app, page, 'S', ['control']);
  const aPath = path.join(workspaceA, 'a.md');
  const bPath = path.join(workspaceB, 'b.md');
  await expect.poll(() => readFileSync(aPath, 'utf8')).toBe('# A\nA-edit');
  await expect.poll(() => isTabDirty(page, 'a.md')).toBe(false);
  expect(readFileSync(bPath, 'utf8')).toBe('# B\n');
  await expect.poll(() => isTabDirty(pageB, 'b.md')).toBe(true);

  // 在 A 打开第二个标签，再次聚焦 A 后 Ctrl+W 只关闭 A 的活动标签。
  await treeA.getByRole('button', { name: 'a2.md', exact: true }).click();
  await expect(
    page.getByRole('tablist', { name: zhCommon.tabs.list }).getByRole('tab'),
  ).toHaveCount(2);
  await expect(tabByTitle(page, 'a2.md')).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => page.title()).toBe('a2.md');
  await focusPageWindow(app, page);
  await expect.poll(() => isPageWindowFocused(app, page)).toBe(true);
  await pressMenuShortcut(app, page, 'W', ['control']);
  await expect(
    page.getByRole('tablist', { name: zhCommon.tabs.list }).getByRole('tab'),
  ).toHaveCount(1);
  await expect(tabByTitle(page, 'a2.md')).toHaveCount(0);
  await expect(
    pageB.getByRole('tablist', { name: zhCommon.tabs.list }).getByRole('tab'),
  ).toHaveCount(1);
  await expect(tabByTitle(pageB, 'b.md')).toHaveAttribute('aria-selected', 'true');

  // 菜单“打开文件”只在聚焦窗口 A 弹出三选提示，而不是后台的 B。
  await mockOpenDialog(app, [path.join(workspaceC, 'c.md')]);
  await focusPageWindow(app, page);
  await expect.poll(() => isPageWindowFocused(app, page)).toBe(true);
  await clickMenuItem(app, zhCommon.menu.fileOpen);
  await expect(openChoiceDialog(page)).toBeVisible();
  await expect(openChoiceDialog(page).getByText('c.md', { exact: true })).toBeVisible();
  await expect(openChoiceDialog(pageB)).toHaveCount(0);
  await openChoiceDialog(page)
    .getByRole('button', { name: zhCommon.open.cancel, exact: true })
    .click();
  await expect(openChoiceDialog(page)).toHaveCount(0);
});
