import { expect, test, type ElectronApplication } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  appendEditorText,
  cleanup,
  clickMenuItem,
  closeWindowByTitle,
  createTempDir,
  createTempWorkspace,
  dropPathsOnPage,
  focusPageWindow,
  getAppDir,
  getDialogCalls,
  getEditorText,
  getElectronExecutablePath,
  getWindowCount,
  isPageWindowFocused,
  isTabDirty,
  killApp,
  launchApp,
  openSidebarProjects,
  pressMenuShortcut,
  secondInstanceOpen,
  tabByTitle,
  waitForAppExit,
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

test('shows markdown-only tree, opens files as tabs without duplicates and saves edits preserving BOM/CRLF', async () => {
  const workspace = createTempWorkspace({
    'readme.md': '初始内容\n',
    'UPPER.MD': '# 大写扩展名\n',
    '中文 笔记.md': '# 中文文件\n',
    'sub/inner.md': '# 子目录文件\n',
    '.hidden/secret.md': '# 隐藏目录\n',
    'node_modules/pkg/readme.md': '# 依赖目录\n',
    'attachments/note.txt': 'not markdown',
    'image.png': { content: Buffer.from([0x89, 0x50, 0x4e, 0x47]) },
    'crlf-bom.md': {
      content: Buffer.concat([
        Buffer.from([0xef, 0xbb, 0xbf]),
        Buffer.from('第一行\r\n第二行\r\n', 'utf8'),
      ]),
    },
  });
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir, args: [workspace] });
  apps.push(app);

  const sidebar = page.getByRole('complementary', { name: zhCommon.workspace.sidebarLabel });
  await expect(sidebar).toBeVisible();
  await expect(
    sidebar.getByRole('button', { name: '工作区 项目', exact: true, expanded: false }),
  ).toBeVisible();
  const tree = sidebar.getByRole('group', { name: zhCommon.workspace.fileTree });
  await expect(tree).toBeVisible();

  // 仅显示 .md（扩展名大小写不敏感）与包含 md 的子目录。
  await expect(tree.getByRole('button', { name: 'readme.md', exact: true })).toBeVisible();
  await expect(tree.getByRole('button', { name: 'UPPER.MD', exact: true })).toBeVisible();
  await expect(tree.getByRole('button', { name: '中文 笔记.md', exact: true })).toBeVisible();
  await expect(tree.getByRole('button', { name: 'crlf-bom.md', exact: true })).toBeVisible();
  const subDirectory = tree.getByRole('button', { name: 'sub', exact: true });
  await expect(subDirectory).toHaveAttribute('aria-expanded', 'false');
  await expect(tree.getByRole('button', { name: 'inner.md', exact: true })).toHaveCount(0);

  await expect(tree.getByRole('button', { name: '.hidden', exact: true })).toHaveCount(0);
  await expect(tree.getByRole('button', { name: 'node_modules', exact: true })).toHaveCount(0);
  await expect(tree.getByRole('button', { name: 'attachments', exact: true })).toHaveCount(0);
  await expect(tree.getByRole('button', { name: 'secret.md', exact: true })).toHaveCount(0);
  await expect(tree.getByRole('button', { name: 'note.txt', exact: true })).toHaveCount(0);
  await expect(tree.getByRole('button', { name: 'image.png', exact: true })).toHaveCount(0);
  await expect(tree.getByRole('button')).toHaveCount(5);

  await subDirectory.click();
  await expect(subDirectory).toHaveAttribute('aria-expanded', 'true');
  await expect(tree.getByRole('button', { name: 'inner.md', exact: true })).toBeVisible();

  // 点击文件打开标签并显示源码编辑器；重复点击不会重复开标签。
  await tree.getByRole('button', { name: 'readme.md', exact: true }).click();
  await waitForEditor(page);
  await expect(tabByTitle(page, 'readme.md')).toBeVisible();
  await expect(
    page.getByRole('tablist', { name: zhCommon.tabs.list }).getByRole('tab'),
  ).toHaveCount(1);
  expect(await getEditorText(page)).toBe('初始内容\n');

  // 工作区文档布局：标签栏 40px、尾部三态控件（非源码态禁用）、底部状态栏。
  const tabList = page.getByRole('tablist', { name: zhCommon.tabs.list });
  const tabBarBox = await tabList.locator('..').boundingBox();
  expect(tabBarBox?.height).toBeCloseTo(40, 0);
  const modeGroup = page.getByRole('radiogroup', { name: zhCommon.editor.modeLegend });
  await expect(tabList.getByRole('radiogroup')).toHaveCount(0);
  await expect(
    modeGroup.getByRole('radio', { name: zhCommon.editor.modeEdit, exact: true }),
  ).toHaveAttribute('aria-checked', 'true');
  await expect(
    modeGroup.getByRole('radio', { name: zhCommon.editor.modeSource, exact: true }),
  ).toBeEnabled();
  await expect(
    modeGroup.getByRole('radio', { name: zhCommon.editor.modeRead, exact: true }),
  ).toBeEnabled();
  await expect(page.getByText(zhCommon.status.saved, { exact: true })).toBeVisible();
  await expect(page.getByText(zhCommon.status.markdown, { exact: true })).toBeVisible();
  const readmeRow = tree.getByRole('button', { name: 'readme.md', exact: true });
  await expect(readmeRow).toHaveAttribute('aria-current', 'page');

  await tree.getByRole('button', { name: 'readme.md', exact: true }).click();
  await page.waitForTimeout(300);
  await expect(
    page.getByRole('tablist', { name: zhCommon.tabs.list }).getByRole('tab'),
  ).toHaveCount(1);

  // 编辑后 Ctrl+S 写盘内容正确且清除脏标记。
  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText('追加内容');
  await expect.poll(() => isTabDirty(page, 'readme.md')).toBe(true);
  await pressMenuShortcut(app, page, 'S', ['control']);
  const readmePath = path.join(workspace, 'readme.md');
  await expect.poll(() => readFileSync(readmePath, 'utf8')).toBe('初始内容\n追加内容');
  await expect.poll(() => isTabDirty(page, 'readme.md')).toBe(false);

  // UTF-8 BOM 与 CRLF 文件：编辑保存后 BOM 与换行风格保持。
  const crlfRow = tree.getByRole('button', { name: 'crlf-bom.md', exact: true });
  await crlfRow.click();
  await expect(crlfRow).toHaveAttribute('aria-current', 'page');
  await expect(readmeRow).not.toHaveAttribute('aria-current', 'page');
  await expect(
    page.getByRole('tablist', { name: zhCommon.tabs.list }).getByRole('tab'),
  ).toHaveCount(2);
  await expect.poll(() => getEditorText(page)).toBe('第一行\n第二行\n');
  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText('补充');
  await expect.poll(() => isTabDirty(page, 'crlf-bom.md')).toBe(true);
  await pressMenuShortcut(app, page, 'S', ['control']);

  const bomPath = path.join(workspace, 'crlf-bom.md');
  await expect.poll(() => readFileSync(bomPath).toString('utf8').includes('补充')).toBe(true);
  const savedBytes = readFileSync(bomPath);
  expect(Array.from(savedBytes.subarray(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
  const savedText = savedBytes.subarray(3).toString('utf8');
  expect(savedText).toBe('第一行\r\n第二行\r\n补充');
  expect(savedText.replace(/\r\n/g, '')).not.toContain('\n');
  await expect.poll(() => isTabDirty(page, 'crlf-bom.md')).toBe(false);

  // Ctrl+Tab / Ctrl+Shift+Tab 在已打开标签间循环切换。
  await expect(tabByTitle(page, 'crlf-bom.md')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Control+Tab');
  await expect(tabByTitle(page, 'readme.md')).toHaveAttribute('aria-selected', 'true');
  await expect(readmeRow).toHaveAttribute('aria-current', 'page');
  await expect(crlfRow).not.toHaveAttribute('aria-current', 'page');
  await page.keyboard.press('Control+Shift+Tab');
  await expect(tabByTitle(page, 'crlf-bom.md')).toHaveAttribute('aria-selected', 'true');
  await expect(crlfRow).toHaveAttribute('aria-current', 'page');
});

test('removes an unopened project without touching disk and remembers remaining projects after restart', async () => {
  const workspaceA = createTempWorkspace({ 'a.md': '# A\n' }, { name: '工作区 A' });
  const workspaceB = createTempWorkspace({ 'b.md': '# B\n' }, { name: '工作区 B' });
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir, args: [workspaceA] });
  apps.push(app);

  const sidebar = page.getByRole('complementary', { name: zhCommon.workspace.sidebarLabel });
  await expect(sidebar.getByRole('button', { name: '工作区 A', exact: true })).toBeVisible();
  const projectList = await openSidebarProjects(sidebar);
  await expect(
    projectList.getByRole('button', { name: '移除项目 工作区 A', exact: true }),
  ).toBeVisible();

  // 打开工作区 B 的文件并选择新建窗口，使 B 成为独立绑定窗口，随后关闭该窗口留下未打开项目 B。
  await secondInstanceOpen(getElectronExecutablePath(), getAppDir(), path.join(workspaceB, 'b.md'));
  const openChoice = page.getByRole('dialog');
  await expect(
    openChoice.getByRole('button', { name: zhCommon.open.newWindow, exact: true }),
  ).toBeVisible();
  const windowPromise = app.waitForEvent('window');
  await openChoice.getByRole('button', { name: zhCommon.open.newWindow, exact: true }).click();
  const pageB = await windowPromise;
  await waitForEditor(pageB);
  await expect(pageB.getByRole('button', { name: '工作区 B', exact: true })).toBeVisible();
  expect(await pageB.title()).toBe('b.md');
  await waitForWindowCount(app, 2);

  await closeWindowByTitle(app, 'b.md');
  await waitForWindowCount(app, 1);

  // B 现在未绑定任何窗口：移除应直接成功，不修改磁盘文件，并从列表消失。
  const removeB = projectList.getByRole('button', { name: '移除项目 工作区 B', exact: true });
  await expect(removeB).toBeVisible();
  await removeB.click();
  await expect(removeB).toHaveCount(0);
  await expect(sidebar.getByText('工作区 B', { exact: true })).toHaveCount(0);
  const projects = await page.evaluate(() =>
    (
      globalThis as unknown as {
        tinyViewer: { workspace: { listProjects(): Promise<Array<{ name: string }>> } };
      }
    ).tinyViewer.workspace.listProjects(),
  );
  expect(projects.map((project) => project.name)).toEqual(['工作区 A']);
  expect(existsSync(path.join(workspaceB, 'b.md'))).toBe(true);
  expect(readFileSync(path.join(workspaceB, 'b.md'), 'utf8')).toBe('# B\n');

  // 正常关闭窗口退出后重启：项目记忆仍在，且欢迎页项目列表提供移除入口。
  await closeWindowByTitle(app, '工作区 A');
  await waitForAppExit(app);

  const relaunched = await launchApp({ userDataDir });
  apps.push(relaunched.app);
  const page2 = relaunched.page;
  await expect(page2.getByRole('heading', { name: zhCommon.welcome.title })).toBeVisible();
  await expect(page2.getByText('工作区 A', { exact: true })).toBeVisible();
  await expect(page2.getByText('工作区 B', { exact: true })).toHaveCount(0);
  await expect(
    page2.getByRole('button', { name: zhCommon.projects.remove, exact: true }),
  ).toBeVisible();
});

test('opens a dragged markdown file as a tab without invalid payload error', async () => {
  const workspace = createTempWorkspace({ 'drop.md': '# Drop\n' }, { name: '拖入 文件' });
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir });
  apps.push(app);

  await expect(page.getByRole('heading', { name: zhCommon.welcome.title })).toBeVisible();
  await dropPathsOnPage(page, [path.join(workspace, 'drop.md')]);

  await waitForEditor(page);
  await expect.poll(() => page.title()).toBe('drop.md');
  await expect.poll(() => getEditorText(page)).toBe('# Drop\n');
  await expect(tabByTitle(page, 'drop.md')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('alert')).toHaveCount(0);
  const sidebar = page.getByRole('complementary', { name: zhCommon.workspace.sidebarLabel });
  await expect(sidebar.getByRole('button', { name: '拖入 文件', exact: true })).toBeVisible();
  await expect(
    sidebar.getByRole('group', { name: zhCommon.workspace.fileTree }).getByRole('button', {
      name: 'drop.md',
      exact: true,
    }),
  ).toBeVisible();
});

test('single-page mode opens a dropped markdown file directly without folder warning', async () => {
  const workspace = createTempWorkspace({ 'single.md': '# Single Drop\n' }, { name: '单页 拖入' });
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir });
  apps.push(app);

  await page.evaluate(() =>
    (
      globalThis as unknown as {
        tinyViewer: { config: { update(patch: { pageMode: string }): Promise<unknown> } };
      }
    ).tinyViewer.config.update({ pageMode: 'single-page' }),
  );
  const windowPromise = app.waitForEvent('window');
  await clickMenuItem(app, zhCommon.menu.windowNew);
  const pageSingle = await windowPromise;
  await expect(pageSingle.getByRole('heading', { name: zhCommon.welcome.title })).toBeVisible();

  await dropPathsOnPage(pageSingle, [path.join(workspace, 'single.md')]);
  await waitForEditor(pageSingle);
  await expect.poll(() => pageSingle.title()).toBe('single.md');
  await expect.poll(() => getEditorText(pageSingle)).toBe('# Single Drop\n');
  await expect(pageSingle.getByRole('tablist', { name: zhCommon.tabs.list })).toHaveCount(0);
  const calls = await getDialogCalls(app);
  expect(calls.messageBox.map((call) => call.message)).not.toContain(
    zhCommon.open.folderRequiresMultiTab,
  );
});

test('switches to an unbound project from the sidebar and loads its workspace tree', async () => {
  const workspaceA = createTempWorkspace({ 'a.md': '# A\n' }, { name: '工作区 A' });
  const workspaceB = createTempWorkspace({ 'b.md': '# B\n' }, { name: '工作区 B' });
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir, args: [workspaceA] });
  apps.push(app);

  const sidebar = page.getByRole('complementary', { name: zhCommon.workspace.sidebarLabel });
  await sidebar
    .getByRole('group', { name: zhCommon.workspace.fileTree })
    .getByRole('button', { name: 'a.md', exact: true })
    .click();
  await waitForEditor(page);
  await appendEditorText(page, 'dirty-before-switch');
  await expect.poll(() => isTabDirty(page, 'a.md')).toBe(true);

  // 先让 B 成为独立绑定窗口并关闭，使 B 留在项目列表但未绑定任何窗口。
  await secondInstanceOpen(getElectronExecutablePath(), getAppDir(), path.join(workspaceB, 'b.md'));
  const choice = page.getByRole('dialog', { name: zhCommon.open.choiceTitle });
  await expect(choice).toBeVisible();
  const windowPromise = app.waitForEvent('window');
  await choice.getByRole('button', { name: zhCommon.open.newWindow, exact: true }).click();
  const pageB = await windowPromise;
  await waitForEditor(pageB);
  await waitForWindowCount(app, 2);
  await closeWindowByTitle(app, 'b.md');
  await waitForWindowCount(app, 1);

  // 目标项目未绑定：切换会替换当前内容，必须先弹未保存确认；取消保持原状。
  const projects = await openSidebarProjects(sidebar);
  await expect(projects.getByText(workspaceB, { exact: true })).toBeVisible();
  await projects.getByRole('button', { name: /^工作区 B/ }).click();
  const unsaved = page.getByRole('dialog', { name: zhCommon.unsaved.title });
  await expect(unsaved).toBeVisible();
  await unsaved.getByRole('button', { name: zhCommon.unsaved.cancel, exact: true }).click();
  await expect(page.getByRole('dialog', { name: zhCommon.unsaved.title })).toHaveCount(0);
  await expect(
    sidebar.getByRole('button', { name: '工作区 A', exact: true, expanded: true }),
  ).toBeVisible();
  await expect.poll(() => isTabDirty(page, 'a.md')).toBe(true);

  await projects.getByRole('button', { name: /^工作区 B/ }).click();
  await expect(page.getByRole('dialog', { name: zhCommon.unsaved.title })).toBeVisible();
  await page
    .getByRole('dialog', { name: zhCommon.unsaved.title })
    .getByRole('button', { name: zhCommon.unsaved.discard, exact: true })
    .click();
  await expect(
    sidebar.getByRole('button', { name: '工作区 B', exact: true, expanded: false }),
  ).toBeVisible();
  const switchedProjects = await openSidebarProjects(sidebar);
  await expect(switchedProjects.getByRole('button', { name: /^工作区 A/ })).toBeVisible();
  await expect(switchedProjects.getByText(workspaceA, { exact: true })).toBeVisible();
  await expect(
    page.getByRole('tablist', { name: zhCommon.tabs.list }).getByRole('tab'),
  ).toHaveCount(0);
  await expect(
    sidebar.getByRole('group', { name: zhCommon.workspace.fileTree }).getByRole('button', {
      name: 'b.md',
      exact: true,
    }),
  ).toBeVisible();
});

test('sidebar switch to a project bound to another window focuses it and keeps current tabs', async () => {
  const workspaceA = createTempWorkspace({ 'a.md': '# A\n' }, { name: '工作区 A' });
  const workspaceB = createTempWorkspace({ 'b.md': '# B\n' }, { name: '工作区 B' });
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir, args: [workspaceA] });
  apps.push(app);

  const sidebarA = page.getByRole('complementary', { name: zhCommon.workspace.sidebarLabel });
  const treeA = sidebarA.getByRole('group', { name: zhCommon.workspace.fileTree });
  await treeA.getByRole('button', { name: 'a.md', exact: true }).click();
  await waitForEditor(page);
  await appendEditorText(page, 'dirty-in-A');
  await expect.poll(() => isTabDirty(page, 'a.md')).toBe(true);
  await expect(tabByTitle(page, 'a.md')).toHaveAttribute('aria-selected', 'true');

  await secondInstanceOpen(getElectronExecutablePath(), getAppDir(), path.join(workspaceB, 'b.md'));
  const choice = page.getByRole('dialog', { name: zhCommon.open.choiceTitle });
  await expect(choice).toBeVisible();
  const windowPromise = app.waitForEvent('window');
  await choice.getByRole('button', { name: zhCommon.open.newWindow, exact: true }).click();
  const pageB = await windowPromise;
  await waitForEditor(pageB);
  await waitForWindowCount(app, 2);

  // B 已绑定窗口 B；在窗口 A 侧栏点击项目 B 只聚焦窗口 B，不弹未保存确认且不改变 A 的工作区/脏标签。
  await focusPageWindow(app, page);
  await expect.poll(() => isPageWindowFocused(app, page)).toBe(true);
  const projectsA = await openSidebarProjects(sidebarA);
  await projectsA.getByRole('button', { name: /^工作区 B/ }).click();

  await expect.poll(() => isPageWindowFocused(app, pageB)).toBe(true);
  await expect(page.getByRole('dialog', { name: zhCommon.unsaved.title })).toHaveCount(0);
  await expect(
    sidebarA.getByRole('button', { name: '工作区 A', exact: true, expanded: true }),
  ).toBeVisible();
  await expect(tabByTitle(page, 'a.md')).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => getEditorText(page)).toContain('A\ndirty-in-A');
  await expect.poll(() => isTabDirty(page, 'a.md')).toBe(true);
  const sidebarB = pageB.getByRole('complementary', { name: zhCommon.workspace.sidebarLabel });
  await expect(sidebarB.getByRole('button', { name: '工作区 B', exact: true })).toBeVisible();
  await expect.poll(() => getWindowCount(app)).toBe(2);
});

test('opens a dragged workspace folder and registers it as a project', async () => {
  const workspace = createTempWorkspace({ 'drop.md': '# Drop\n' }, { name: '拖入 工作区' });
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir });
  apps.push(app);

  await expect(page.getByRole('heading', { name: zhCommon.welcome.title })).toBeVisible();
  await dropPathsOnPage(page, [workspace]);

  const sidebar = page.getByRole('complementary', { name: zhCommon.workspace.sidebarLabel });
  await expect(sidebar).toBeVisible();
  await expect(sidebar.getByRole('button', { name: '拖入 工作区', exact: true })).toBeVisible();
  await expect(
    sidebar.getByRole('group', { name: zhCommon.workspace.fileTree }).getByRole('button', {
      name: 'drop.md',
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByText('拖入 工作区', { exact: true }).first()).toBeVisible();
});
