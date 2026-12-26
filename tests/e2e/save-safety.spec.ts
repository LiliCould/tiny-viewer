import { expect, test, type ElectronApplication } from '@playwright/test';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  appendEditorText,
  cleanup,
  createTempDir,
  createTempWorkspace,
  getDialogCalls,
  getEditorText,
  isTabDirty,
  killApp,
  launchApp,
  listDraftFiles,
  mockMessageBox,
  mockSaveDialog,
  pressMenuShortcut,
  resizePageWindow,
  tabByTitle,
  waitFor,
  waitForDraft,
  waitForEditor,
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

async function openFileFromTree(
  page: Parameters<typeof getEditorText>[0],
  name: string,
): Promise<void> {
  const tree = page
    .getByRole('complementary', { name: zhCommon.workspace.sidebarLabel })
    .getByRole('group', { name: zhCommon.workspace.fileTree });
  await tree.getByRole('button', { name, exact: true }).click();
  await expect(tabByTitle(page, name)).toHaveAttribute('aria-selected', 'true');
}

test('clean document reloads silently when changed externally without conflict banner', async () => {
  const workspace = createTempWorkspace({ 'clean.md': '原始内容\n' }, { name: '保存安全' });
  const cleanPath = path.join(workspace, 'clean.md');
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir, args: [workspace] });
  apps.push(app);

  await openFileFromTree(page, 'clean.md');
  await waitForEditor(page);
  await expect.poll(() => getEditorText(page)).toBe('原始内容\n');

  writeFileSync(cleanPath, '外部新内容\n', 'utf8');

  await expect.poll(() => getEditorText(page)).toBe('外部新内容\n');
  await expect.poll(() => isTabDirty(page, 'clean.md')).toBe(false);
  await expect(page.getByText(zhCommon.conflict.bannerTitle)).toHaveCount(0);
  const notification = zhCommon.file.reloaded.replace('{{title}}', 'clean.md');
  await expect(page.getByRole('status').filter({ hasText: notification })).toBeVisible();
  expect(readFileSync(cleanPath, 'utf8')).toBe('外部新内容\n');
});

test('dirty document enters conflict on external change and keep-mine save requires overwrite confirmation', async () => {
  const workspace = createTempWorkspace({ 'keep.md': '原始内容' }, { name: '保持修改' });
  const keepPath = path.join(workspace, 'keep.md');
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir, args: [workspace] });
  apps.push(app);

  await openFileFromTree(page, 'keep.md');
  await waitForEditor(page);
  await expect.poll(() => getEditorText(page)).toBe('原始内容');
  await appendEditorText(page, '本地修改');
  await expect.poll(() => getEditorText(page)).toBe('原始内容本地修改');
  await expect.poll(() => isTabDirty(page, 'keep.md')).toBe(true);

  writeFileSync(keepPath, '外部修改', 'utf8');
  await expect(page.getByText(zhCommon.conflict.bannerTitle)).toBeVisible();
  expect(await getEditorText(page)).toBe('原始内容本地修改');
  await expect.poll(() => isTabDirty(page, 'keep.md')).toBe(true);

  // 冲突内联提示在常规窗口下与正文列同宽（宽模式上限 1040px），距标签栏不少于 16px，按钮可操作。
  const banner = page.getByRole('alert').filter({ hasText: zhCommon.conflict.bannerTitle });
  const tabBar = page.getByRole('tablist', { name: zhCommon.tabs.list });
  await resizePageWindow(app, page, 1200, 800);
  await expect
    .poll(async () => (await banner.boundingBox())?.width ?? Number.POSITIVE_INFINITY)
    .toBeLessThanOrEqual(1040 + 1);
  const bannerBox = await banner.boundingBox();
  const tabBarBox = await tabBar.boundingBox();
  if (bannerBox === null || tabBarBox === null) {
    throw new Error('Expected conflict banner and tab bar to have layout boxes');
  }
  expect(bannerBox.y - (tabBarBox.y + tabBarBox.height)).toBeGreaterThanOrEqual(16);
  expect(bannerBox.width).toBeLessThanOrEqual(1040 + 1);
  expect(bannerBox.height).toBeLessThanOrEqual(64);
  await expect(
    banner.getByRole('button', { name: zhCommon.conflict.loadDisk, exact: true }),
  ).toBeVisible();
  const keepMineButton = banner.getByRole('button', {
    name: zhCommon.conflict.keepMine,
    exact: true,
  });
  await expect(keepMineButton).toBeVisible();
  expect((await keepMineButton.boundingBox())?.height).toBeCloseTo(28, 0);

  // 窄窗口下横幅仍不横向溢出，且与标签栏保持间距。
  await resizePageWindow(app, page, 900, 700);
  await expect
    .poll(() => page.evaluate(() => (globalThis as unknown as { innerWidth: number }).innerWidth))
    .toBeLessThanOrEqual(900);
  const narrowViewport = await page.evaluate(() => {
    const scope = globalThis as unknown as {
      innerWidth: number;
      document: { documentElement: { scrollWidth: number } };
    };
    return {
      innerWidth: scope.innerWidth,
      scrollWidth: scope.document.documentElement.scrollWidth,
    };
  });
  expect(narrowViewport.scrollWidth).toBeLessThanOrEqual(narrowViewport.innerWidth);
  const narrowBannerBox = await banner.boundingBox();
  const narrowTabBarBox = await tabBar.boundingBox();
  if (narrowBannerBox === null || narrowTabBarBox === null) {
    throw new Error('Expected conflict banner and tab bar to remain visible in narrow window');
  }
  expect(narrowBannerBox.x).toBeGreaterThanOrEqual(0);
  expect(narrowBannerBox.x + narrowBannerBox.width).toBeLessThanOrEqual(
    narrowViewport.innerWidth + 1,
  );
  expect(narrowBannerBox.y - (narrowTabBarBox.y + narrowTabBarBox.height)).toBeGreaterThanOrEqual(
    16,
  );
  expect(narrowBannerBox.height).toBeLessThanOrEqual(64);

  await keepMineButton.click();

  // 第一次保存：出现覆盖确认，取消后不写盘且保留冲突/脏状态。
  await mockMessageBox(app, [1]);
  await pressMenuShortcut(app, page, 'S', ['control']);
  const expectedOverwrite = zhCommon.conflict.overwriteConfirm.replace('{{path}}', keepPath);
  await expect
    .poll(async () => (await getDialogCalls(app)).messageBox[0]?.message)
    .toBe(expectedOverwrite);
  expect(await page.getByText(zhCommon.conflict.bannerTitle).count()).toBe(1);
  expect(readFileSync(keepPath, 'utf8')).toBe('外部修改');
  expect(await getEditorText(page)).toBe('原始内容本地修改');
  expect(await isTabDirty(page, 'keep.md')).toBe(true);

  // 第二次保存：确认覆盖后写盘成功并清除冲突横幅与脏标记。
  await mockMessageBox(app, [0]);
  await pressMenuShortcut(app, page, 'S', ['control']);
  await expect.poll(() => readFileSync(keepPath, 'utf8')).toBe('原始内容本地修改');
  await expect.poll(() => isTabDirty(page, 'keep.md')).toBe(false);
  await expect(page.getByText(zhCommon.conflict.bannerTitle)).toHaveCount(0);
  const calls = await getDialogCalls(app);
  expect(calls.messageBox.map((call) => call.message)).toEqual([
    expectedOverwrite,
    expectedOverwrite,
  ]);
});

test('conflict banner wraps a long title without horizontal overflow in a narrow window', async () => {
  const longName = '这是一个很长很长用于验证冲突提示在窄窗口下换行与按钮可用的文档标题.md';
  const workspace = createTempWorkspace({ [longName]: '原始内容' }, { name: '长标题冲突' });
  const targetPath = path.join(workspace, longName);
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir, args: [workspace] });
  apps.push(app);

  await openFileFromTree(page, longName);
  await waitForEditor(page);
  await appendEditorText(page, '本地修改');
  await expect.poll(() => isTabDirty(page, longName)).toBe(true);

  writeFileSync(targetPath, '外部修改', 'utf8');
  const banner = page.getByRole('alert').filter({ hasText: zhCommon.conflict.bannerTitle });
  await expect(banner).toBeVisible();
  await resizePageWindow(app, page, 900, 700);
  await expect
    .poll(() => page.evaluate(() => (globalThis as unknown as { innerWidth: number }).innerWidth))
    .toBeLessThanOrEqual(900);

  const viewport = await page.evaluate(() => {
    const scope = globalThis as unknown as {
      innerWidth: number;
      document: { documentElement: { scrollWidth: number } };
    };
    return {
      innerWidth: scope.innerWidth,
      scrollWidth: scope.document.documentElement.scrollWidth,
    };
  });
  expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.innerWidth);
  const bannerBox = await banner.boundingBox();
  const tabBarBox = await page.getByRole('tablist', { name: zhCommon.tabs.list }).boundingBox();
  if (bannerBox === null || tabBarBox === null) {
    throw new Error('Expected conflict banner and tab bar to remain visible in narrow window');
  }
  expect(bannerBox.x).toBeGreaterThanOrEqual(0);
  expect(bannerBox.x + bannerBox.width).toBeLessThanOrEqual(viewport.innerWidth + 1);
  expect(bannerBox.y - (tabBarBox.y + tabBarBox.height)).toBeGreaterThanOrEqual(16);

  const loadDisk = banner.getByRole('button', {
    name: zhCommon.conflict.loadDisk,
    exact: true,
  });
  await expect(loadDisk).toBeVisible();
  await loadDisk.click();
  const confirm = page.getByRole('alertdialog', {
    name: zhCommon.conflict.loadDiskConfirmTitle,
  });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: zhCommon.conflict.cancel, exact: true }).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(await getEditorText(page)).toContain('本地修改');
});

test('loading disk version replaces text, clears dirty state and clears recovery draft', async () => {
  const workspace = createTempWorkspace({ 'conflict.md': '原始内容' }, { name: '磁盘版本' });
  const conflictPath = path.join(workspace, 'conflict.md');
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir, args: [workspace] });
  apps.push(app);

  await openFileFromTree(page, 'conflict.md');
  await waitForEditor(page);
  await appendEditorText(page, '本地修改');
  await expect.poll(() => isTabDirty(page, 'conflict.md')).toBe(true);
  const draft = await waitForDraft(userDataDir);
  expect(draft.text).toBe('原始内容本地修改');
  expect(listDraftFiles(userDataDir)).toHaveLength(1);

  writeFileSync(conflictPath, '磁盘版本', 'utf8');
  await expect(page.getByText(zhCommon.conflict.bannerTitle)).toBeVisible();
  expect(await getEditorText(page)).toBe('原始内容本地修改');

  // 打开“加载磁盘版本”确认框后可取消，状态与草稿保持不变。
  await page.getByRole('button', { name: zhCommon.conflict.loadDisk, exact: true }).click();
  const confirm = page.getByRole('alertdialog', {
    name: zhCommon.conflict.loadDiskConfirmTitle,
  });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: zhCommon.conflict.cancel, exact: true }).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(await getEditorText(page)).toBe('原始内容本地修改');
  expect(await isTabDirty(page, 'conflict.md')).toBe(true);
  expect(listDraftFiles(userDataDir)).toHaveLength(1);

  await page.getByRole('button', { name: zhCommon.conflict.loadDisk, exact: true }).click();
  await expect(confirm).toBeVisible();
  await confirm
    .getByRole('button', { name: zhCommon.conflict.confirmLoadDisk, exact: true })
    .click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);

  await expect.poll(() => getEditorText(page)).toBe('磁盘版本');
  await expect.poll(() => isTabDirty(page, 'conflict.md')).toBe(false);
  await expect(page.getByText(zhCommon.conflict.bannerTitle)).toHaveCount(0);
  await waitFor(() => listDraftFiles(userDataDir).length === 0, {
    message: 'Expected recovery draft to be cleared after loading disk version',
  });
  expect(readFileSync(conflictPath, 'utf8')).toBe('磁盘版本');
});

test('missing file save prompts recreate/save-as/cancel; cancel keeps state and save-as switches path', async () => {
  const workspace = createTempWorkspace({ 'missing.md': '原始内容' }, { name: '缺失文件' });
  const originalPath = path.join(workspace, 'missing.md');
  const renamedPath = path.join(workspace, 'renamed.md');
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir, args: [workspace] });
  apps.push(app);

  await openFileFromTree(page, 'missing.md');
  await waitForEditor(page);
  await expect.poll(() => getEditorText(page)).toBe('原始内容');

  unlinkSync(originalPath);
  await page.waitForTimeout(300);
  await appendEditorText(page, '本地补充');
  await expect.poll(() => isTabDirty(page, 'missing.md')).toBe(true);

  await pressMenuShortcut(app, page, 'S', ['control']);
  const missingDialog = page.getByRole('dialog', { name: zhCommon.missing.title });
  await expect(missingDialog).toBeVisible();
  await expect(
    missingDialog.getByRole('button', { name: zhCommon.missing.recreate, exact: true }),
  ).toBeVisible();
  await expect(
    missingDialog.getByRole('button', { name: zhCommon.missing.saveAs, exact: true }),
  ).toBeVisible();
  await expect(
    missingDialog.getByRole('button', { name: zhCommon.missing.cancel, exact: true }),
  ).toBeVisible();
  expect(existsSync(originalPath)).toBe(false);

  await missingDialog.getByRole('button', { name: zhCommon.missing.cancel, exact: true }).click();
  await expect(missingDialog).toHaveCount(0);
  expect(existsSync(originalPath)).toBe(false);
  expect(await getEditorText(page)).toBe('原始内容本地补充');
  await expect.poll(() => isTabDirty(page, 'missing.md')).toBe(true);

  await pressMenuShortcut(app, page, 'S', ['control']);
  await expect(missingDialog).toBeVisible();
  await mockSaveDialog(app, [renamedPath]);
  await missingDialog.getByRole('button', { name: zhCommon.missing.saveAs, exact: true }).click();

  await expect(missingDialog).toHaveCount(0);
  await waitFor(() => existsSync(renamedPath), {
    message: 'Expected save-as to write the new file',
  });
  expect(readFileSync(renamedPath, 'utf8')).toBe('原始内容本地补充');
  expect(existsSync(originalPath)).toBe(false);
  await expect.poll(() => page.title()).toBe('renamed.md');
  await expect(tabByTitle(page, 'renamed.md')).toHaveAttribute('aria-selected', 'true');
  await expect(tabByTitle(page, 'missing.md')).toHaveCount(0);
  await expect.poll(() => isTabDirty(page, 'renamed.md')).toBe(false);
  expect(await getEditorText(page)).toBe('原始内容本地补充');
  const calls = await getDialogCalls(app);
  expect(calls.save[0]?.defaultPath).toBe(originalPath);
});

test('missing file can be explicitly recreated in place after confirmation', async () => {
  const workspace = createTempWorkspace({ 'recreate.md': '原始内容' }, { name: '重建文件' });
  const originalPath = path.join(workspace, 'recreate.md');
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir, args: [workspace] });
  apps.push(app);

  await openFileFromTree(page, 'recreate.md');
  await waitForEditor(page);
  unlinkSync(originalPath);
  await page.waitForTimeout(300);
  await appendEditorText(page, '重建内容');
  await expect.poll(() => isTabDirty(page, 'recreate.md')).toBe(true);

  await pressMenuShortcut(app, page, 'S', ['control']);
  const missingDialog = page.getByRole('dialog', { name: zhCommon.missing.title });
  await expect(missingDialog).toBeVisible();
  await missingDialog.getByRole('button', { name: zhCommon.missing.recreate, exact: true }).click();

  await expect(missingDialog).toHaveCount(0);
  await waitFor(() => existsSync(originalPath), {
    message: 'Expected recreate to write the original path',
  });
  expect(readFileSync(originalPath, 'utf8')).toBe('原始内容重建内容');
  await expect.poll(() => isTabDirty(page, 'recreate.md')).toBe(false);
});

test('save-as to a path already open in another tab shows localized FILE_ALREADY_OPEN and does not overwrite', async () => {
  const workspace = createTempWorkspace(
    { 'source.md': '源文件内容', 'target.md': '目标文件内容' },
    { name: '另存为冲突' },
  );
  const sourcePath = path.join(workspace, 'source.md');
  const targetPath = path.join(workspace, 'target.md');
  const userDataDir = createTempDir();
  const { app, page } = await launchApp({ userDataDir, args: [workspace] });
  apps.push(app);

  await openFileFromTree(page, 'source.md');
  await waitForEditor(page);
  await openFileFromTree(page, 'target.md');
  await expect.poll(() => getEditorText(page)).toBe('目标文件内容');
  await tabByTitle(page, 'source.md').click();
  await expect.poll(() => getEditorText(page)).toBe('源文件内容');

  await appendEditorText(page, '另存内容');
  await expect.poll(() => isTabDirty(page, 'source.md')).toBe(true);

  await mockSaveDialog(app, [targetPath]);
  await pressMenuShortcut(app, page, 'S', ['control', 'shift']);

  const expectedError = zhErrors.FILE_ALREADY_OPEN?.replace('{{path}}', targetPath) ?? '';
  expect(expectedError.length).toBeGreaterThan(0);
  await expect(page.getByRole('alert').filter({ hasText: expectedError })).toBeVisible();
  expect(readFileSync(targetPath, 'utf8')).toBe('目标文件内容');
  expect(readFileSync(sourcePath, 'utf8')).toBe('源文件内容');
  await expect(
    page.getByRole('tablist', { name: zhCommon.tabs.list }).getByRole('tab'),
  ).toHaveCount(2);
  await expect(tabByTitle(page, 'source.md')).toHaveAttribute('aria-selected', 'true');
  expect(await getEditorText(page)).toBe('源文件内容另存内容');
  await expect.poll(() => isTabDirty(page, 'source.md')).toBe(true);
  const calls = await getDialogCalls(app);
  expect(calls.save[0]?.defaultPath).toBe(sourcePath);
});
