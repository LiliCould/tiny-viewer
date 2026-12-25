// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { ConflictBanner } from '../../src/renderer/features/dialogs/ConflictBanner';
import { MissingDialog } from '../../src/renderer/features/dialogs/MissingDialog';
import { initRendererI18n } from '../../src/renderer/i18n';

function renderWithI18n(ui: ReactElement) {
  const i18n = initRendererI18n('zh-CN', 'zh-CN');
  return { ...render(<I18nextProvider i18n={i18n}>{ui}</I18nextProvider>), i18n };
}

describe('ConflictBanner', () => {
  it('offers load-disk and keep-mine actions and confirms before loading disk', async () => {
    const onLoadDisk = vi.fn();
    const onKeepMine = vi.fn();
    renderWithI18n(<ConflictBanner title="a.md" onLoadDisk={onLoadDisk} onKeepMine={onKeepMine} />);
    const user = userEvent.setup();

    expect(screen.getByRole('alert')).toHaveTextContent('a.md');
    const loadDisk = screen.getByRole('button', { name: '加载磁盘版本' });
    const keepMine = screen.getByRole('button', { name: '保留我的修改' });
    expect(loadDisk).toBeInTheDocument();
    expect(keepMine).toBeInTheDocument();

    await user.click(keepMine);
    expect(onKeepMine).toHaveBeenCalledTimes(1);
    expect(onLoadDisk).not.toHaveBeenCalled();

    await user.click(loadDisk);
    const confirmDialog = await screen.findByRole('alertdialog');
    expect(onLoadDisk).not.toHaveBeenCalled();
    await user.click(within(confirmDialog).getByRole('button', { name: '取消' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(onLoadDisk).not.toHaveBeenCalled();

    await user.click(loadDisk);
    const secondDialog = await screen.findByRole('alertdialog');
    await user.click(within(secondDialog).getByRole('button', { name: '确认加载并放弃修改' }));
    expect(onLoadDisk).toHaveBeenCalledTimes(1);
    expect(keepMine).toBeInTheDocument();
  });
});

describe('MissingDialog', () => {
  it('offers recreate, save-as and cancel and does not focus recreate by default', async () => {
    const onRecreate = vi.fn();
    const onSaveAs = vi.fn();
    const onCancel = vi.fn();
    const { i18n } = renderWithI18n(
      <MissingDialog
        open
        title="a.md"
        onRecreate={onRecreate}
        onSaveAs={onSaveAs}
        onCancel={onCancel}
      />,
    );
    const user = userEvent.setup();

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('a.md');
    const recreate = screen.getByRole('button', { name: '重新创建文件' });
    const saveAs = screen.getByRole('button', { name: '另存为…' });
    const cancel = screen.getByRole('button', { name: '取消' });
    expect(
      within(dialog)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual([i18n.t('missing.cancel'), i18n.t('missing.recreate'), i18n.t('missing.saveAs')]);

    await waitFor(() => {
      expect(saveAs).toHaveFocus();
    });
    expect(recreate).not.toHaveFocus();

    await user.click(recreate);
    expect(onRecreate).toHaveBeenCalledTimes(1);
    await user.click(saveAs);
    expect(onSaveAs).toHaveBeenCalledTimes(1);
    await user.click(cancel);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('treats Escape as cancel', async () => {
    const onRecreate = vi.fn();
    const onSaveAs = vi.fn();
    const onCancel = vi.fn();
    renderWithI18n(
      <MissingDialog
        open
        title="a.md"
        onRecreate={onRecreate}
        onSaveAs={onSaveAs}
        onCancel={onCancel}
      />,
    );
    const user = userEvent.setup();

    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onRecreate).not.toHaveBeenCalled();
  });
});
