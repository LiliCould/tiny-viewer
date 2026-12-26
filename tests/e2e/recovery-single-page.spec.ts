import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import { existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  appendEditorText,
  cleanup,
  clickMenuItem,
  createTempDir,
  createTempWorkspace,
  getEditorText,
  getRecoveryDir,
  isTabDirty,
  killApp,
  launchApp,
  listDraftFiles,
  pressMenuShortcut,
  readDrafts,
  tabByTitle,
  waitFor,
  waitForDraft,
  waitForDraftCount,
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

async function openFileFromTree(page: Page, name: string): Promise<void> {
  const tree = page
    .getByRole('complementary', { name: zhCommon.workspace.sidebarLabel })
    .getByRole('group', { name: zhCommon.workspace.fileTree });
  await tree.getByRole('button', { name, exact: true }).click();
  await expect(tabByTitle(page, name)).toHaveAttribute('aria-selected', 'true');
  await waitForEditor(page);
}

function recoveryDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: zhCommon.recovery.dialogTitle });
}

function recoveryItem(dialog: Locator, title: string): Locator {
  return dialog.getByRole('listitem').filter({ hasText: title });
}

async function reopenRecoveryDialog(app: ElectronApplication, page: Page): Promise<Locator> {
  await clickMenuItem(app, zhCommon.menu.appRecovery);
  const dialog = recoveryDialog(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

test('multi-tab crash recovery covers four draft states, save clears draft and discard confirms list update', async () => {
  const workspace = createTempWorkspace(
    {
      'normal.md': 'NORMAL DISK',
      'changed.md': 'CHANGED OLD',
      'deleted.md': 'DELETED OLD',
    },
    { name: '恢复工作区' },
  );
  const normalPath = path.join(workspace, 'normal.md');
  const changedPath = path.join(workspace, 'changed.md');
  const deletedPath = path.join(workspace, 'deleted.md');
  const userDataDir = createTempDir();
  const first = await launchApp({ userDataDir, args: [workspace] });
  apps.push(first.app);
  const page = first.page;

  // 编辑三份文件草稿并通过菜单新建一份未保存文档草稿。
  await openFileFromTree(page, 'normal.md');
  await appendEditorText(page, ' 本地草稿N');
  await expect.poll(() => getEditorText(page)).toBe('NORMAL DISK 本地草稿N');
  await expect.poll(() => isTabDirty(page, 'normal.md')).toBe(true);

  await openFileFromTree(page, 'changed.md');
  await appendEditorText(page, ' 本地草稿C');
  await expect.poll(() => getEditorText(page)).toBe('CHANGED OLD 本地草稿C');

  await openFileFromTree(page, 'deleted.md');
  await appendEditorText(page, ' 本地草稿D');
  await expect.poll(() => getEditorText(page)).toBe('DELETED OLD 本地草稿D');

  await clickMenuItem(first.app, zhCommon.menu.fileNew);
  await expect(tabByTitle(page, '未命名文档')).toHaveAttribute('aria-selected', 'true');
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('未命名草稿U');
  await expect.poll(() => getEditorText(page)).toBe('未命名草稿U');
  await expect.poll(() => isTabDirty(page, '未命名文档')).toBe(true);

  // 等待超过防抖后确认 userData/recovery 出现 4 份草稿 JSON。
  const drafts = await waitForDraftCount(userDataDir, 4, 20_000);
  const recoveryDir = getRecoveryDir(userDataDir);
  expect(path.basename(recoveryDir)).toBe('recovery');
  expect(readdirSync(recoveryDir).filter((name) => name.endsWith('.json'))).toHaveLength(4);
  const normalDraft = drafts.find((draft) => draft.filePath === normalPath);
  const changedDraft = drafts.find((draft) => draft.filePath === changedPath);
  const deletedDraft = drafts.find((draft) => draft.filePath === deletedPath);
  const untitledDraft = drafts.find((draft) => draft.filePath === null);
  expect(normalDraft?.text).toBe('NORMAL DISK 本地草稿N');
  expect(changedDraft?.text).toBe('CHANGED OLD 本地草稿C');
  expect(deletedDraft?.text).toBe('DELETED OLD 本地草稿D');
  expect(untitledDraft?.text).toBe('未命名草稿U');
  expect(normalDraft?.baselineVersion).not.toBeNull();
  for (const draft of [normalDraft, changedDraft, deletedDraft, untitledDraft]) {
    expect(draft?.schemaVersion).toBe(1);
    expect(draft?.id.length).toBeGreaterThan(0);
    expect(existsSync(path.join(recoveryDir, `${draft?.id}.json`))).toBe(true);
  }
  if (!normalDraft || !changedDraft || !deletedDraft || !untitledDraft) {
    throw new Error('Expected all four recovery drafts');
  }

  // 强制终止应用进程模拟崩溃，然后制造磁盘基线变化、删除与未变三种基线。
  await killApp(first.app);
  writeFileSync(changedPath, 'CHANGED NEW DISK', 'utf8');
  unlinkSync(deletedPath);
  const draftFilesAfterCrash = listDraftFiles(userDataDir);
  expect(draftFilesAfterCrash).toHaveLength(4);

  // 使用同一 userData 重启：恢复对话框列出四份草稿及各自状态。
  const second = await launchApp({ userDataDir, args: [workspace] });
  apps.push(second.app);
  const page2 = second.page;
  const dialog = recoveryDialog(page2);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('listitem')).toHaveCount(4);
  const normalItem = recoveryItem(dialog, 'normal.md');
  const changedItem = recoveryItem(dialog, 'changed.md');
  const deletedItem = recoveryItem(dialog, 'deleted.md');
  const untitledItem = recoveryItem(dialog, '未命名文档');
  await expect(
    normalItem.getByText(zhCommon.recovery.state.normalDirty, { exact: true }),
  ).toBeVisible();
  await expect(
    changedItem.getByText(zhCommon.recovery.state.conflict, { exact: true }),
  ).toBeVisible();
  await expect(
    deletedItem.getByText(zhCommon.recovery.state.missing, { exact: true }),
  ).toBeVisible();
  await expect(
    untitledItem.getByText(zhCommon.recovery.state.unsaved, { exact: true }),
  ).toBeVisible();
  await expect(
    untitledItem.getByText(zhCommon.recovery.untitledPath, { exact: true }),
  ).toBeVisible();

  // 恢复 normal.md：磁盘基线未变 -> 脏标签且不自动保存，草稿仍保留并刷新 updatedAt。
  await normalItem.getByRole('button', { name: zhCommon.recovery.restore, exact: true }).click();
  await expect(recoveryDialog(page2)).toHaveCount(0);
  await expect(tabByTitle(page2, 'normal.md')).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => isTabDirty(page2, 'normal.md')).toBe(true);
  await expect.poll(() => getEditorText(page2)).toBe('NORMAL DISK 本地草稿N');
  expect(readFileSync(normalPath, 'utf8')).toBe('NORMAL DISK');
  const refreshedNormalDraft = await waitForDraft(userDataDir, normalDraft.id);
  expect(refreshedNormalDraft.updatedAt).toBeGreaterThan(normalDraft.updatedAt);
  expect(refreshedNormalDraft.text).toBe('NORMAL DISK 本地草稿N');

  // 恢复 changed.md：磁盘已变 -> 恢复为脏并直接进入冲突，保留本地草稿正文。
  const dialog2 = await reopenRecoveryDialog(second.app, page2);
  await expect(
    recoveryItem(dialog2, 'changed.md').getByText(zhCommon.recovery.state.conflict, {
      exact: true,
    }),
  ).toBeVisible();
  await recoveryItem(dialog2, 'changed.md')
    .getByRole('button', { name: zhCommon.recovery.restore, exact: true })
    .click();
  await expect(recoveryDialog(page2)).toHaveCount(0);
  await expect(tabByTitle(page2, 'changed.md')).toHaveAttribute('aria-selected', 'true');
  await expect(page2.getByText(zhCommon.conflict.bannerTitle)).toBeVisible();
  await expect.poll(() => isTabDirty(page2, 'changed.md')).toBe(true);
  await expect.poll(() => getEditorText(page2)).toBe('CHANGED OLD 本地草稿C');
  expect(readFileSync(changedPath, 'utf8')).toBe('CHANGED NEW DISK');

  // 恢复 deleted.md：文件已删 -> 恢复为脏并进入 missing，保存时出现缺失对话框。
  const dialog3 = await reopenRecoveryDialog(second.app, page2);
  await expect(
    recoveryItem(dialog3, 'deleted.md').getByText(zhCommon.recovery.state.missing, {
      exact: true,
    }),
  ).toBeVisible();
  await recoveryItem(dialog3, 'deleted.md')
    .getByRole('button', { name: zhCommon.recovery.restore, exact: true })
    .click();
  await expect(recoveryDialog(page2)).toHaveCount(0);
  await expect(tabByTitle(page2, 'deleted.md')).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => isTabDirty(page2, 'deleted.md')).toBe(true);
  await expect.poll(() => getEditorText(page2)).toBe('DELETED OLD 本地草稿D');
  expect(existsSync(deletedPath)).toBe(false);
  await pressMenuShortcut(second.app, page2, 'S', ['control']);
  const missingDialog = page2.getByRole('dialog', { name: zhCommon.missing.title });
  await expect(missingDialog).toBeVisible();
  await missingDialog.getByRole('button', { name: zhCommon.missing.cancel, exact: true }).click();
  await expect(missingDialog).toHaveCount(0);

  // 恢复 untitled 草稿：进入工作区窗口的脏标签。
  const dialog4 = await reopenRecoveryDialog(second.app, page2);
  await expect(
    recoveryItem(dialog4, '未命名文档').getByText(zhCommon.recovery.state.unsaved, {
      exact: true,
    }),
  ).toBeVisible();
  await recoveryItem(dialog4, '未命名文档')
    .getByRole('button', { name: zhCommon.recovery.restore, exact: true })
    .click();
  await expect(recoveryDialog(page2)).toHaveCount(0);
  await expect(tabByTitle(page2, '未命名文档')).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => isTabDirty(page2, '未命名文档')).toBe(true);
  await expect.poll(() => getEditorText(page2)).toBe('未命名草稿U');
  await expect(
    page2.getByRole('tablist', { name: zhCommon.tabs.list }).getByRole('tab'),
  ).toHaveCount(4);

  // 保存恢复后的 normal.md 成功：写入本地草稿内容并删除对应草稿文件。
  await tabByTitle(page2, 'normal.md').click();
  await expect.poll(() => getEditorText(page2)).toBe('NORMAL DISK 本地草稿N');
  await pressMenuShortcut(second.app, page2, 'S', ['control']);
  await expect.poll(() => readFileSync(normalPath, 'utf8')).toBe('NORMAL DISK 本地草稿N');
  await expect.poll(() => isTabDirty(page2, 'normal.md')).toBe(false);
  const normalDraftFile = path.join(recoveryDir, `${normalDraft.id}.json`);
  await waitFor(() => !existsSync(normalDraftFile), {
    message: 'Expected recovery draft to be deleted after successful save',
  });
  await waitFor(() => listDraftFiles(userDataDir).length === 3, {
    message: 'Expected 3 remaining drafts after saving normal.md',
  });

  // 丢弃草稿：二次确认取消保留，确认后文件删除且列表更新。
  const dialog5 = await reopenRecoveryDialog(second.app, page2);
  await expect(dialog5.getByRole('listitem')).toHaveCount(3);
  const untitledInDialog = recoveryItem(dialog5, '未命名文档');
  await untitledInDialog
    .getByRole('button', { name: zhCommon.recovery.discard, exact: true })
    .click();
  const confirmDiscard = page2.getByRole('alertdialog', {
    name: zhCommon.recovery.discardConfirmTitle,
  });
  await expect(confirmDiscard).toBeVisible();
  await confirmDiscard.getByRole('button', { name: zhCommon.common.cancel, exact: true }).click();
  await expect(page2.getByRole('alertdialog')).toHaveCount(0);
  expect(existsSync(path.join(recoveryDir, `${untitledDraft.id}.json`))).toBe(true);
  await expect(dialog5.getByRole('listitem')).toHaveCount(3);

  await untitledInDialog
    .getByRole('button', { name: zhCommon.recovery.discard, exact: true })
    .click();
  await expect(confirmDiscard).toBeVisible();
  await confirmDiscard
    .getByRole('button', { name: zhCommon.recovery.confirmDiscard, exact: true })
    .click();
  await expect(page2.getByRole('alertdialog')).toHaveCount(0);
  await waitFor(() => !existsSync(path.join(recoveryDir, `${untitledDraft.id}.json`)), {
    message: 'Expected discarded draft file to be deleted',
  });
  await expect(dialog5.getByRole('listitem')).toHaveCount(2);
  await expect(recoveryItem(dialog5, '未命名文档')).toHaveCount(0);
  await expect(recoveryItem(dialog5, 'changed.md')).toBeVisible();
  await expect(recoveryItem(dialog5, 'deleted.md')).toBeVisible();
  expect(readDrafts(userDataDir)).toHaveLength(2);
});

test('single-page recovery restores one draft per single-file window, reopens from menu and discards drafts', async () => {
  const workspace = createTempWorkspace(
    { 'one.md': 'ONE OLD', 'two.md': 'TWO OLD' },
    { name: '单页恢复' },
  );
  const onePath = path.join(workspace, 'one.md');
  const twoPath = path.join(workspace, 'two.md');
  const userDataDir = createTempDir();
  const first = await launchApp({ userDataDir, args: [workspace] });
  apps.push(first.app);
  const page = first.page;

  await openFileFromTree(page, 'one.md');
  await appendEditorText(page, ' 单页草稿1');
  await expect.poll(() => getEditorText(page)).toBe('ONE OLD 单页草稿1');
  await openFileFromTree(page, 'two.md');
  await appendEditorText(page, ' 单页草稿2');
  await expect.poll(() => getEditorText(page)).toBe('TWO OLD 单页草稿2');

  const drafts = await waitForDraftCount(userDataDir, 2, 20_000);
  const oneDraft = drafts.find((draft) => draft.filePath === onePath);
  const twoDraft = drafts.find((draft) => draft.filePath === twoPath);
  expect(oneDraft?.text).toBe('ONE OLD 单页草稿1');
  expect(twoDraft?.text).toBe('TWO OLD 单页草稿2');
  if (!oneDraft || !twoDraft) {
    throw new Error('Expected two recovery drafts');
  }
  const recoveryDir = getRecoveryDir(userDataDir);
  const oneDraftFile = path.join(recoveryDir, `${oneDraft.id}.json`);
  const twoDraftFile = path.join(recoveryDir, `${twoDraft.id}.json`);

  // 在设置中切换为单页模式，然后强制终止模拟崩溃。
  await clickMenuItem(first.app, zhCommon.menu.appSettings);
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
  await killApp(first.app);

  // 单页模式重启（无启动参数）：空单文件欢迎窗口 + 恢复对话框列出两份草稿。
  const second = await launchApp({ userDataDir });
  apps.push(second.app);
  const pageSingle = second.page;
  const dialog = recoveryDialog(pageSingle);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('listitem')).toHaveCount(2);
  expect(
    await second.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length),
  ).toBe(1);

  // 恢复第一份：直接在空单文件窗口打开，不产生标签栏/侧栏，另一份草稿仍在存储中。
  await recoveryItem(dialog, 'one.md')
    .getByRole('button', { name: zhCommon.recovery.restore, exact: true })
    .click();
  await expect(recoveryDialog(pageSingle)).toHaveCount(0);
  await waitForEditor(pageSingle);
  await expect.poll(() => pageSingle.title()).toBe('one.md');
  await expect.poll(() => getEditorText(pageSingle)).toBe('ONE OLD 单页草稿1');
  await expect(pageSingle.getByRole('tablist', { name: zhCommon.tabs.list })).toHaveCount(0);
  await expect(
    pageSingle.getByRole('complementary', { name: zhCommon.workspace.sidebarLabel }),
  ).toHaveCount(0);
  expect(listDraftFiles(userDataDir).sort()).toEqual(
    [`${oneDraft.id}.json`, `${twoDraft.id}.json`].sort(),
  );
  const draftsAfterFirstRestore = readDrafts(userDataDir);
  expect(draftsAfterFirstRestore.find((draft) => draft.title === 'two.md')?.text).toBe(
    'TWO OLD 单页草稿2',
  );
  expect(
    draftsAfterFirstRestore.find((draft) => draft.title === 'one.md')?.updatedAt,
  ).toBeGreaterThan(oneDraft.updatedAt);

  // 通过菜单「恢复草稿」再次打开：可继续恢复第二份；单页当前窗口非空 -> 弹同一三选。
  const dialog2 = await reopenRecoveryDialog(second.app, pageSingle);
  await expect(dialog2.getByRole('listitem')).toHaveCount(2);
  await recoveryItem(dialog2, 'two.md')
    .getByRole('button', { name: zhCommon.recovery.restore, exact: true })
    .click();
  await expect(recoveryDialog(pageSingle)).toHaveCount(0);
  const choice = pageSingle.getByRole('dialog', { name: zhCommon.open.choiceTitle });
  await expect(choice).toBeVisible();
  await expect(choice.getByText('two.md', { exact: true })).toBeVisible();
  const windowPromise = second.app.waitForEvent('window');
  await choice.getByRole('button', { name: zhCommon.open.newWindow, exact: true }).click();
  const pageTwo = await windowPromise;
  await waitForEditor(pageTwo);
  await waitForWindowCount(second.app, 2);
  await expect.poll(() => pageTwo.title()).toBe('two.md');
  await expect.poll(() => getEditorText(pageTwo)).toBe('TWO OLD 单页草稿2');
  await expect(pageTwo.getByRole('tablist', { name: zhCommon.tabs.list })).toHaveCount(0);
  await expect(
    pageTwo.getByRole('complementary', { name: zhCommon.workspace.sidebarLabel }),
  ).toHaveCount(0);
  // 新窗口收到恢复事件后不得再自动弹出恢复对话框。
  await expect(recoveryDialog(pageTwo)).toHaveCount(0);
  await expect.poll(() => pageSingle.title()).toBe('one.md');
  expect(readFileSync(onePath, 'utf8')).toBe('ONE OLD');
  expect(readFileSync(twoPath, 'utf8')).toBe('TWO OLD');

  // 丢弃草稿确认后文件删除、恢复列表更新。
  await clickMenuItem(second.app, zhCommon.menu.appRecovery, pageTwo);
  const dialog3 = recoveryDialog(pageTwo);
  await expect(dialog3).toBeVisible();
  await expect(dialog3.getByRole('listitem')).toHaveCount(2);
  await recoveryItem(dialog3, 'one.md')
    .getByRole('button', { name: zhCommon.recovery.discard, exact: true })
    .click();
  const confirmDiscard = pageTwo.getByRole('alertdialog', {
    name: zhCommon.recovery.discardConfirmTitle,
  });
  await expect(confirmDiscard).toBeVisible();
  await confirmDiscard
    .getByRole('button', { name: zhCommon.recovery.confirmDiscard, exact: true })
    .click();
  await expect(pageTwo.getByRole('alertdialog')).toHaveCount(0);
  await waitFor(() => !existsSync(oneDraftFile), {
    message: 'Expected discarded single-page draft file to be deleted',
  });
  expect(existsSync(twoDraftFile)).toBe(true);
  await expect(dialog3.getByRole('listitem')).toHaveCount(1);
  await expect(recoveryItem(dialog3, 'one.md')).toHaveCount(0);
  await expect(recoveryItem(dialog3, 'two.md')).toBeVisible();
  expect(listDraftFiles(userDataDir)).toEqual([`${twoDraft.id}.json`]);
});
