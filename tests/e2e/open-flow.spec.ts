import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  appendEditorText,
  cleanup,
  clickMenuItem,
  closeWindowByTitle,
  createTempDir,
  createTempWorkspace,
  dropPathsOnPage,
  editorRegion,
  getAppDir,
  getDialogCalls,
  getEditorText,
  getElectronExecutablePath,
  getWindowCount,
  isPageWindowFocused,
  isTabDirty,
  killApp,
  launchApp,
  mockMessageBox,
  openSidebarProjects,
  secondInstanceOpen,
  tabByTitle,
  waitForAppExit,
  waitForDraft,
  waitForEditor,
  waitForWindowCount,
  zhCommon,
  zhErrors,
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

function unsavedDialog(page: Page) {
  return page.getByRole('dialog', { name: zhCommon.unsaved.title });
}

test('prompts on second-instance open, cancels without changes, opens new window and focuses already-open file', async () => {
  const workspaceA = createTempWorkspace(
    { 'a.md': '# A\n', 'a2.md': '# A2\n' },
    { name: '工作区 A' },
  );
  const workspaceB = createTempWorkspace(
    { 'b.md': '# B\n', 'c.md': '# C\n' },
    { name: '工作区 B' },
  );
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir, args: [workspaceA] });
  apps.push(app);

  const sidebarA = page.getByRole('complementary', { name: zhCommon.workspace.sidebarLabel });
  const treeA = sidebarA.getByRole('group', { name: zhCommon.workspace.fileTree });
  await treeA.getByRole('button', { name: 'a.md', exact: true }).click();
  await waitForEditor(page);
  await expect(tabByTitle(page, 'a.md')).toHaveAttribute('aria-selected', 'true');
  expect(await page.title()).toBe('a.md');

  // 第二次打开：弹三选；取消后窗口 A、标签与工作区保持不变。
  await secondInstanceOpen(getElectronExecutablePath(), getAppDir(), path.join(workspaceB, 'b.md'));
  const choice = openChoiceDialog(page);
  await expect(choice).toBeVisible();
  await expect(choice.getByText('b.md', { exact: true })).toBeVisible();
  await expect(choice.getByText(path.join(workspaceB, 'b.md'), { exact: true })).toBeVisible();
  await expect(
    choice.getByRole('button', { name: zhCommon.open.currentWindow, exact: true }),
  ).toBeVisible();
  await expect(
    choice.getByRole('button', { name: zhCommon.open.newWindow, exact: true }),
  ).toBeVisible();
  await expect(
    choice.getByRole('button', { name: zhCommon.open.cancel, exact: true }),
  ).toBeVisible();
  await choice.getByRole('button', { name: zhCommon.open.cancel, exact: true }).click();
  await expect(openChoiceDialog(page)).toHaveCount(0);

  await waitForWindowCount(app, 1);
  expect(await page.title()).toBe('a.md');
  await expect(
    page.getByRole('tablist', { name: zhCommon.tabs.list }).getByRole('tab'),
  ).toHaveCount(1);
  await expect(tabByTitle(page, 'a.md')).toHaveAttribute('aria-selected', 'true');
  await expect(
    sidebarA.getByRole('button', { name: '工作区 A', exact: true, expanded: false }),
  ).toBeVisible();
  await expect(sidebarA.getByText('工作区 B', { exact: true })).toHaveCount(0);
  await expect(editorRegion(page)).toBeVisible();

  // 再次打开选择新建窗口：出现第二个窗口并绑定工作区 B，A 仍在。
  await secondInstanceOpen(getElectronExecutablePath(), getAppDir(), path.join(workspaceB, 'b.md'));
  await expect(openChoiceDialog(page)).toBeVisible();
  const windowPromise = app.waitForEvent('window');
  await openChoiceDialog(page)
    .getByRole('button', { name: zhCommon.open.newWindow, exact: true })
    .click();
  const pageB = await windowPromise;
  await waitForEditor(pageB);
  await waitForWindowCount(app, 2);

  const sidebarB = pageB.getByRole('complementary', { name: zhCommon.workspace.sidebarLabel });
  await expect(sidebarB.getByRole('button', { name: '工作区 B', exact: true })).toBeVisible();
  await expect(tabByTitle(pageB, 'b.md')).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => getEditorText(pageB)).toBe('# B\n');
  expect(await pageB.title()).toBe('b.md');
  await expect(sidebarA.getByRole('button', { name: '工作区 A', exact: true })).toBeVisible();
  await expect(tabByTitle(page, 'a.md')).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => getWindowCount(app)).toBe(2);

  // 窗口 B 打开第二个标签并切到 c.md；再次打开已打开的 b.md 直接聚焦已有窗口/标签，不弹三选。
  await sidebarB
    .getByRole('group', { name: zhCommon.workspace.fileTree })
    .getByRole('button', { name: 'c.md', exact: true })
    .click();
  await expect(
    pageB.getByRole('tablist', { name: zhCommon.tabs.list }).getByRole('tab'),
  ).toHaveCount(2);
  await expect(tabByTitle(pageB, 'c.md')).toHaveAttribute('aria-selected', 'true');

  await secondInstanceOpen(getElectronExecutablePath(), getAppDir(), path.join(workspaceB, 'b.md'));
  await expect(tabByTitle(pageB, 'b.md')).toHaveAttribute('aria-selected', 'true');
  await expect(openChoiceDialog(page)).toHaveCount(0);
  await expect(openChoiceDialog(pageB)).toHaveCount(0);
  await expect.poll(() => getWindowCount(app)).toBe(2);
  await expect.poll(() => isPageWindowFocused(app, pageB)).toBe(true);
});

test('opening in current window guards dirty tabs: cancel aborts, discard replaces workspace and tabs', async () => {
  const workspaceA = createTempWorkspace(
    { 'a.md': '# A\n', 'a2.md': '# A2\n' },
    { name: '工作区 A' },
  );
  const workspaceB = createTempWorkspace({ 'b.md': '# B\n' }, { name: '工作区 B' });
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir, args: [workspaceA] });
  apps.push(app);

  const sidebar = page.getByRole('complementary', { name: zhCommon.workspace.sidebarLabel });
  const tree = sidebar.getByRole('group', { name: zhCommon.workspace.fileTree });
  await tree.getByRole('button', { name: 'a.md', exact: true }).click();
  await waitForEditor(page);
  await appendEditorText(page, '本地修改');
  await expect.poll(() => isTabDirty(page, 'a.md')).toBe(true);

  // 打开第二个干净的背景标签并保持其为活动标签，验证未保存守护检查所有标签。
  await tree.getByRole('button', { name: 'a2.md', exact: true }).click();
  await expect(
    page.getByRole('tablist', { name: zhCommon.tabs.list }).getByRole('tab'),
  ).toHaveCount(2);
  await expect(tabByTitle(page, 'a2.md')).toHaveAttribute('aria-selected', 'true');

  const targetB = path.join(workspaceB, 'b.md');
  await secondInstanceOpen(getElectronExecutablePath(), getAppDir(), targetB);
  await expect(openChoiceDialog(page)).toBeVisible();
  await openChoiceDialog(page)
    .getByRole('button', { name: zhCommon.open.currentWindow, exact: true })
    .click();

  const unsaved = unsavedDialog(page);
  await expect(unsaved).toBeVisible();
  await expect(unsaved.getByText('a.md', { exact: false })).toBeVisible();
  await unsaved.getByRole('button', { name: zhCommon.unsaved.cancel, exact: true }).click();
  await expect(unsavedDialog(page)).toHaveCount(0);
  await expect(openChoiceDialog(page)).toHaveCount(0);

  await waitForWindowCount(app, 1);
  await expect(
    page.getByRole('tablist', { name: zhCommon.tabs.list }).getByRole('tab'),
  ).toHaveCount(2);
  await expect(tabByTitle(page, 'a.md')).toHaveAttribute('aria-selected', 'false');
  await expect.poll(() => isTabDirty(page, 'a.md')).toBe(true);
  await expect(tabByTitle(page, 'a2.md')).toHaveAttribute('aria-selected', 'true');
  await expect(sidebar.getByRole('button', { name: '工作区 A', exact: true })).toBeVisible();
  expect(readFileSync(path.join(workspaceA, 'a.md'), 'utf8')).toBe('# A\n');

  // 选择不保存：窗口切到工作区 B，清空旧标签，标题与文件树更新。
  await secondInstanceOpen(getElectronExecutablePath(), getAppDir(), targetB);
  await expect(openChoiceDialog(page)).toBeVisible();
  await openChoiceDialog(page)
    .getByRole('button', { name: zhCommon.open.currentWindow, exact: true })
    .click();
  await expect(unsavedDialog(page)).toBeVisible();
  await unsavedDialog(page)
    .getByRole('button', { name: zhCommon.unsaved.discard, exact: true })
    .click();

  await expect(sidebar.getByRole('button', { name: '工作区 B', exact: true })).toBeVisible();
  await expect.poll(() => page.title()).toBe('b.md');
  await expect(
    page.getByRole('tablist', { name: zhCommon.tabs.list }).getByRole('tab'),
  ).toHaveCount(1);
  await expect(tabByTitle(page, 'b.md')).toHaveAttribute('aria-selected', 'true');
  await expect(tabByTitle(page, 'a.md')).toHaveCount(0);
  await expect.poll(() => getEditorText(page)).toBe('# B\n');
  await expect(
    sidebar.getByRole('group', { name: zhCommon.workspace.fileTree }).getByRole('button', {
      name: 'b.md',
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    sidebar.getByRole('group', { name: zhCommon.workspace.fileTree }).getByRole('button', {
      name: 'a.md',
      exact: true,
    }),
  ).toHaveCount(0);
  expect(readFileSync(path.join(workspaceA, 'a.md'), 'utf8')).toBe('# A\n');
  await waitForWindowCount(app, 1);
});

test('removing the current project with dirty tabs respects cancel and discard handling', async () => {
  const workspace = createTempWorkspace({ 'a.md': '# A\n' }, { name: '工作区 A' });
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir, args: [workspace] });
  apps.push(app);
  await mockMessageBox(app, [0, 0]);

  const sidebar = page.getByRole('complementary', { name: zhCommon.workspace.sidebarLabel });
  const tree = sidebar.getByRole('group', { name: zhCommon.workspace.fileTree });
  await tree.getByRole('button', { name: 'a.md', exact: true }).click();
  await waitForEditor(page);
  await appendEditorText(page, '未保存内容');
  await expect.poll(() => isTabDirty(page, 'a.md')).toBe(true);

  const projects = await openSidebarProjects(sidebar);
  const removeButton = projects.getByRole('button', {
    name: `移除项目 工作区 A`,
    exact: true,
  });
  await removeButton.click();

  const expectedConfirm = zhCommon.projects.removeConfirmMessage.replace('{{name}}', '工作区 A');
  const calls = await getDialogCalls(app);
  expect(calls.messageBox[0]?.message).toBe(expectedConfirm);

  const unsaved = unsavedDialog(page);
  await expect(unsaved).toBeVisible();
  await unsaved.getByRole('button', { name: zhCommon.unsaved.cancel, exact: true }).click();
  await expect(unsavedDialog(page)).toHaveCount(0);

  // 取消未保存：项目、标签与本地内容保持原状，磁盘不被改写。
  await expect(
    sidebar.getByRole('button', { name: '工作区 A', exact: true, expanded: true }),
  ).toBeVisible();
  await expect(
    projects.getByRole('button', { name: '移除项目 工作区 A', exact: true }),
  ).toBeVisible();
  await expect(tabByTitle(page, 'a.md')).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => isTabDirty(page, 'a.md')).toBe(true);
  expect(await getEditorText(page)).toContain('未保存内容');
  expect(readFileSync(path.join(workspace, 'a.md'), 'utf8')).toBe('# A\n');
  const projectsAfterCancel = await page.evaluate(() =>
    (
      globalThis as unknown as {
        tinyViewer: { workspace: { listProjects(): Promise<Array<{ name: string }>> } };
      }
    ).tinyViewer.workspace.listProjects(),
  );
  expect(projectsAfterCancel.map((project) => project.name)).toEqual(['工作区 A']);

  // 确认不保存：窗口回欢迎页，项目从列表与持久化中消失，磁盘文件保留。
  await projects.getByRole('button', { name: '移除项目 工作区 A', exact: true }).click();
  await expect(unsavedDialog(page)).toBeVisible();
  await unsavedDialog(page)
    .getByRole('button', { name: zhCommon.unsaved.discard, exact: true })
    .click();

  await expect(page.getByRole('heading', { name: zhCommon.welcome.title })).toBeVisible();
  await expect(
    page.getByRole('complementary', { name: zhCommon.workspace.sidebarLabel }),
  ).toHaveCount(0);
  await expect(page.getByRole('tablist', { name: zhCommon.tabs.list })).toHaveCount(0);
  await expect(page.getByText('工作区 A', { exact: true })).toHaveCount(0);
  await expect(page.getByText(zhCommon.projects.empty)).toBeVisible();
  const projectsAfterRemove = await page.evaluate(() =>
    (
      globalThis as unknown as {
        tinyViewer: { workspace: { listProjects(): Promise<Array<{ name: string }>> } };
      }
    ).tinyViewer.workspace.listProjects(),
  );
  expect(projectsAfterRemove).toEqual([]);
  const projectsFile = path.join(userDataDir, 'projects.json');
  if (existsSync(projectsFile)) {
    expect(readFileSync(projectsFile, 'utf8')).not.toContain(workspace);
  }
  expect(existsSync(path.join(workspace, 'a.md'))).toBe(true);
  expect(readFileSync(path.join(workspace, 'a.md'), 'utf8')).toBe('# A\n');
});

test('closing a window with dirty tabs cancels or discards before closing', async () => {
  const workspace = createTempWorkspace({ 'a.md': '# A\n' }, { name: '工作区 A' });
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir, args: [workspace] });
  apps.push(app);

  const sidebar = page.getByRole('complementary', { name: zhCommon.workspace.sidebarLabel });
  await sidebar
    .getByRole('group', { name: zhCommon.workspace.fileTree })
    .getByRole('button', { name: 'a.md', exact: true })
    .click();
  await waitForEditor(page);
  await appendEditorText(page, '关闭前未保存');
  await expect.poll(() => isTabDirty(page, 'a.md')).toBe(true);

  await closeWindowByTitle(app, 'a.md');
  await expect(unsavedDialog(page)).toBeVisible();
  await unsavedDialog(page)
    .getByRole('button', { name: zhCommon.unsaved.cancel, exact: true })
    .click();
  await expect(unsavedDialog(page)).toHaveCount(0);
  await expect(page.getByRole('tablist', { name: zhCommon.tabs.list })).toBeVisible();
  await expect(tabByTitle(page, 'a.md')).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => isTabDirty(page, 'a.md')).toBe(true);
  expect(await getEditorText(page)).toContain('关闭前未保存');
  expect(await getWindowCount(app)).toBe(1);

  // 确认不保存后窗口关闭，应用随之退出。
  const pageClosed = page.waitForEvent('close');
  await closeWindowByTitle(app, 'a.md');
  await expect(unsavedDialog(page)).toBeVisible();
  await unsavedDialog(page)
    .getByRole('button', { name: zhCommon.unsaved.discard, exact: true })
    .click();
  await pageClosed;
  await waitForAppExit(app);
  expect(readFileSync(path.join(workspace, 'a.md'), 'utf8')).toBe('# A\n');
});

test('failed initial open releases the provisioned claim so the same file can be reopened', async () => {
  const workspaceA = createTempWorkspace({ 'a.md': '# A\n' }, { name: '工作区 A' });
  const badWorkspace = createTempWorkspace(
    { 'bad.md': { content: Buffer.from([0xff]) } },
    { name: '坏文件 工作区' },
  );
  const badPath = path.join(badWorkspace, 'bad.md');
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir, args: [workspaceA] });
  apps.push(app);

  await secondInstanceOpen(getElectronExecutablePath(), getAppDir(), badPath);
  await expect(openChoiceDialog(page)).toBeVisible();
  const windowPromise = app.waitForEvent('window');
  await openChoiceDialog(page)
    .getByRole('button', { name: zhCommon.open.newWindow, exact: true })
    .click();
  const pageBad = await windowPromise;
  await waitForWindowCount(app, 2);

  const expectedError = zhErrors.UNSUPPORTED_ENCODING.replace('{{path}}', badPath);
  await expect(pageBad.getByRole('alert')).toContainText(expectedError);
  await expect(
    pageBad.getByRole('tablist', { name: zhCommon.tabs.list }).getByRole('tab'),
  ).toHaveCount(0);

  // 文件修复后再次打开同一路径：若首次失败的空状态已释放预占，应在该窗口直接重新读取并打开标签。
  writeFileSync(badPath, '# Recovered\n', 'utf8');
  await secondInstanceOpen(getElectronExecutablePath(), getAppDir(), badPath);
  await waitForEditor(pageBad);
  await expect.poll(() => pageBad.title()).toBe('bad.md');
  await expect.poll(() => getEditorText(pageBad)).toBe('# Recovered\n');
  await expect(tabByTitle(pageBad, 'bad.md')).toHaveAttribute('aria-selected', 'true');
  await expect(pageBad.getByRole('alert')).toHaveCount(0);
  await expect.poll(() => getWindowCount(app)).toBe(2);
});

test('single-page mode opens single-file windows, rejects folder open, guards replacement and supports new-window choice', async () => {
  const workspaceA = createTempWorkspace(
    { 'a.md': '# A\n', 'a2.md': '# A2\n' },
    { name: '工作区 A' },
  );
  const workspaceB = createTempWorkspace({ 'b.md': '# B\n' }, { name: '工作区 B' });
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir });
  apps.push(app);

  // 切换设置到单页模式。
  await page.getByRole('button', { name: zhCommon.common.settings, exact: true }).click();
  const settingsDialog = page.getByRole('dialog', { name: zhCommon.settings.title });
  await expect(settingsDialog).toBeVisible();
  await settingsDialog
    .getByRole('button', { name: zhCommon.settings.settingsNavPage, exact: true })
    .click();
  await settingsDialog
    .getByRole('radio', { name: zhCommon.settings.pageModeSinglePage, exact: true })
    .check();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (
          globalThis as unknown as {
            tinyViewer: { config: { get(): Promise<{ pageMode: string }> } };
          }
        ).tinyViewer.config.get(),
      ),
    )
    .toMatchObject({ pageMode: 'single-page' });
  await settingsDialog.getByRole('button', { name: zhCommon.common.close, exact: true }).click();
  await expect(settingsDialog).toHaveCount(0);

  // 新窗口为单文件窗口：无文件树/项目列表/标签栏，只提供打开文件入口。
  const newWindowPromise = app.waitForEvent('window');
  await clickMenuItem(app, zhCommon.menu.windowNew);
  const pageSingle = await newWindowPromise;
  await expect(pageSingle.getByRole('heading', { name: zhCommon.welcome.title })).toBeVisible();
  await expect(pageSingle.getByText(zhCommon.welcome.singlePageHint)).toBeVisible();
  await expect(
    pageSingle.getByRole('button', { name: zhCommon.welcome.openFile, exact: true }),
  ).toBeVisible();
  await expect(
    pageSingle.getByRole('button', { name: zhCommon.welcome.openFolder, exact: true }),
  ).toHaveCount(0);
  await expect(
    pageSingle.getByRole('complementary', { name: zhCommon.workspace.sidebarLabel }),
  ).toHaveCount(0);
  await expect(pageSingle.getByRole('heading', { name: zhCommon.projects.title })).toHaveCount(0);
  await expect(pageSingle.getByRole('tablist', { name: zhCommon.tabs.list })).toHaveCount(0);

  // 拖入文件夹入口在单页模式提示需切换到多标签，不添加项目/不改变窗口。
  await mockMessageBox(app, [0]);
  await dropPathsOnPage(pageSingle, [workspaceA]);
  await expect
    .poll(async () => (await getDialogCalls(app)).messageBox.at(-1)?.message)
    .toBe(zhCommon.open.folderRequiresMultiTab);
  await expect(pageSingle.getByRole('heading', { name: zhCommon.welcome.title })).toBeVisible();
  await expect(pageSingle.getByRole('tablist', { name: zhCommon.tabs.list })).toHaveCount(0);

  // 打开第一个文件直接进入单文件窗口。
  await secondInstanceOpen(getElectronExecutablePath(), getAppDir(), path.join(workspaceA, 'a.md'));
  await waitForEditor(pageSingle);
  await expect.poll(() => pageSingle.title()).toBe('a.md');
  await expect.poll(() => getEditorText(pageSingle)).toBe('# A\n');
  await expect(pageSingle.getByRole('tablist', { name: zhCommon.tabs.list })).toHaveCount(0);
  await expect(
    pageSingle.getByRole('complementary', { name: zhCommon.workspace.sidebarLabel }),
  ).toHaveCount(0);
  const singleHeader = pageSingle.getByRole('banner').filter({ hasText: /^a\.md$/ });
  await expect(singleHeader).toContainText('a.md');
  const singleModes = singleHeader.getByRole('radiogroup', {
    name: zhCommon.editor.modeLegend,
  });
  const singleSource = singleModes.getByRole('radio', {
    name: zhCommon.editor.modeSource,
    exact: true,
  });
  const singleEdit = singleModes.getByRole('radio', {
    name: zhCommon.editor.modeEdit,
    exact: true,
  });
  const singleRead = singleModes.getByRole('radio', {
    name: zhCommon.editor.modeRead,
    exact: true,
  });
  await expect(singleEdit).toHaveAttribute('aria-checked', 'true');
  await expect(singleSource).toBeEnabled();
  await expect(singleRead).toBeEnabled();
  await expect(pageSingle.getByText(zhCommon.status.markdown, { exact: true })).toBeVisible();
  expect(await getWindowCount(app)).toBe(2);

  // 编辑成脏文档后，打开另一个文件弹出同一三选；当前窗口替换先问未保存。
  await appendEditorText(pageSingle, '本地修改');
  const draft = await waitForDraft(userDataDir);
  expect(draft.filePath).toBe(path.join(workspaceA, 'a.md'));
  expect(draft.text).toContain('本地修改');

  await secondInstanceOpen(getElectronExecutablePath(), getAppDir(), path.join(workspaceB, 'b.md'));
  await expect(openChoiceDialog(pageSingle)).toBeVisible();
  await expect(openChoiceDialog(pageSingle).getByText('b.md', { exact: true })).toBeVisible();
  await openChoiceDialog(pageSingle)
    .getByRole('button', { name: zhCommon.open.currentWindow, exact: true })
    .click();
  await expect(unsavedDialog(pageSingle)).toBeVisible();
  await unsavedDialog(pageSingle)
    .getByRole('button', { name: zhCommon.unsaved.cancel, exact: true })
    .click();
  await expect(unsavedDialog(pageSingle)).toHaveCount(0);
  await expect(openChoiceDialog(pageSingle)).toHaveCount(0);
  await expect.poll(() => pageSingle.title()).toBe('a.md');
  expect(await getEditorText(pageSingle)).toContain('本地修改');
  expect(readFileSync(path.join(workspaceA, 'a.md'), 'utf8')).toBe('# A\n');
  expect(await getWindowCount(app)).toBe(2);

  // 选择不保存：当前单文件窗口被替换为 B/b.md，旧内容不写盘，仍无标签栏/侧栏。
  await secondInstanceOpen(getElectronExecutablePath(), getAppDir(), path.join(workspaceB, 'b.md'));
  await expect(openChoiceDialog(pageSingle)).toBeVisible();
  await openChoiceDialog(pageSingle)
    .getByRole('button', { name: zhCommon.open.currentWindow, exact: true })
    .click();
  await expect(unsavedDialog(pageSingle)).toBeVisible();
  await unsavedDialog(pageSingle)
    .getByRole('button', { name: zhCommon.unsaved.discard, exact: true })
    .click();
  await expect.poll(() => pageSingle.title()).toBe('b.md');
  await expect.poll(() => getEditorText(pageSingle)).toBe('# B\n');
  await expect(pageSingle.getByRole('tablist', { name: zhCommon.tabs.list })).toHaveCount(0);
  await expect(
    pageSingle.getByRole('complementary', { name: zhCommon.workspace.sidebarLabel }),
  ).toHaveCount(0);
  expect(await getWindowCount(app)).toBe(2);
  expect(readFileSync(path.join(workspaceA, 'a.md'), 'utf8')).toBe('# A\n');

  // 再次打开另一个文件选择新建窗口：新增单文件窗口，原窗口保持不变。
  await secondInstanceOpen(
    getElectronExecutablePath(),
    getAppDir(),
    path.join(workspaceA, 'a2.md'),
  );
  await expect(openChoiceDialog(pageSingle)).toBeVisible();
  const thirdWindowPromise = app.waitForEvent('window');
  await openChoiceDialog(pageSingle)
    .getByRole('button', { name: zhCommon.open.newWindow, exact: true })
    .click();
  const pageThird = await thirdWindowPromise;
  await waitForEditor(pageThird);
  await expect.poll(() => pageThird.title()).toBe('a2.md');
  await expect.poll(() => getEditorText(pageThird)).toBe('# A2\n');
  await expect(pageThird.getByRole('tablist', { name: zhCommon.tabs.list })).toHaveCount(0);
  await expect(
    pageThird.getByRole('complementary', { name: zhCommon.workspace.sidebarLabel }),
  ).toHaveCount(0);
  await expect.poll(() => pageSingle.title()).toBe('b.md');
  expect(await getWindowCount(app)).toBe(3);
  await waitForWindowCount(app, 3);
});
