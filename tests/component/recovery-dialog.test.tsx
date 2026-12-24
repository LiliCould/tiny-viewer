// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { RecoveryDialog } from '../../src/renderer/features/recovery/RecoveryDialog';
import { initRendererI18n } from '../../src/renderer/i18n';
import type { RecoveryListItem } from '../../src/shared/types';

const UPDATED_AT = Date.UTC(2026, 0, 2, 3, 4, 0);

const ITEMS: RecoveryListItem[] = [
  {
    id: 'draft-file',
    title: '计划.md',
    filePath: 'C:\\Notes\\计划.md',
    updatedAt: UPDATED_AT,
    state: 'normal-dirty',
  },
  {
    id: 'draft-untitled',
    title: '未命名草稿',
    filePath: null,
    updatedAt: UPDATED_AT - 60_000,
    state: 'unsaved',
  },
  {
    id: 'draft-conflict',
    title: '冲突.md',
    filePath: 'C:\\Notes\\冲突.md',
    updatedAt: UPDATED_AT - 120_000,
    state: 'conflict',
  },
  {
    id: 'draft-missing',
    title: '已删除.md',
    filePath: 'C:\\Notes\\已删除.md',
    updatedAt: UPDATED_AT - 180_000,
    state: 'missing',
  },
];

function renderDialog(
  options: {
    open?: boolean;
    items?: RecoveryListItem[];
    busyId?: string | null;
    locale?: 'zh-CN' | 'en-US';
  } = {},
) {
  const i18n = initRendererI18n(options.locale ?? 'zh-CN', 'zh-CN');
  const onRestore = vi.fn();
  const onDiscard = vi.fn();
  const onClose = vi.fn();
  const ui: ReactElement = (
    <I18nextProvider i18n={i18n}>
      <RecoveryDialog
        open={options.open ?? true}
        items={options.items ?? ITEMS}
        busyId={options.busyId ?? null}
        onRestore={onRestore}
        onDiscard={onDiscard}
        onClose={onClose}
      />
    </I18nextProvider>
  );
  return { ...render(ui), i18n, onRestore, onDiscard, onClose };
}

describe('RecoveryDialog', () => {
  it('renders stored drafts with title, path or untitled label, localized time and state labels', async () => {
    const { i18n } = renderDialog();

    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByRole('heading', { name: i18n.t('recovery.dialogTitle') }),
    ).toBeInTheDocument();

    const list = within(dialog).getByRole('list', { name: i18n.t('recovery.listLabel') });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(4);

    const formatter = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
    expect(items[0]).toHaveTextContent('计划.md');
    expect(items[0]).toHaveTextContent('C:\\Notes\\计划.md');
    expect(items[0]).toHaveTextContent('原文件未变');
    expect(items[0]).toHaveTextContent(formatter.format(new Date(UPDATED_AT)));

    expect(items[1]).toHaveTextContent('未命名草稿');
    expect(items[1]).toHaveTextContent('未保存文档');
    expect(items[1]).toHaveTextContent('未保存');
    expect(items[1]).not.toHaveTextContent('C:\\Notes');

    expect(items[2]).toHaveTextContent('磁盘已变');
    expect(items[3]).toHaveTextContent('原文件已删除');
    expect(screen.queryByText(/disk-version/)).not.toBeInTheDocument();
  });

  it('calls onRestore with the selected draft id and does not allow duplicate clicks while busy', async () => {
    const { onRestore, unmount } = renderDialog();
    const user = userEvent.setup();
    const list = await screen.findByRole('list');

    const restoreButtons = within(list).getAllByRole('button', { name: '恢复' });
    await user.click(restoreButtons[0]);
    expect(onRestore).toHaveBeenCalledTimes(1);
    expect(onRestore).toHaveBeenCalledWith('draft-file');
    unmount();

    const busy = renderDialog({ busyId: 'draft-file' });
    const busyList = await screen.findByRole('list');
    for (const button of within(busyList).getAllByRole('button')) {
      expect(button).toBeDisabled();
    }
    await user.click(within(busyList).getAllByRole('button', { name: '恢复' })[0]);
    expect(busy.onRestore).not.toHaveBeenCalled();
    expect(busy.onDiscard).not.toHaveBeenCalled();
  });

  it('requires a second confirmation before discarding a draft', async () => {
    const { onDiscard, onRestore } = renderDialog();
    const user = userEvent.setup();
    const list = await screen.findByRole('list');
    const firstItem = within(list).getAllByRole('listitem')[0];

    await user.click(within(firstItem).getByRole('button', { name: '丢弃' }));
    expect(onDiscard).not.toHaveBeenCalled();

    const confirm = await screen.findByRole('alertdialog');
    expect(confirm).toHaveTextContent('计划.md');
    await user.click(within(confirm).getByRole('button', { name: '取消' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(onDiscard).not.toHaveBeenCalled();

    await user.click(within(firstItem).getByRole('button', { name: '丢弃' }));
    const secondConfirm = await screen.findByRole('alertdialog');
    await user.click(within(secondConfirm).getByRole('button', { name: '确认丢弃' }));
    expect(onDiscard).toHaveBeenCalledTimes(1);
    expect(onDiscard).toHaveBeenCalledWith('draft-file');
    expect(onRestore).not.toHaveBeenCalled();
  });

  it('shows an empty state with a close action when no drafts remain', async () => {
    const { i18n, onClose, onRestore } = renderDialog({ items: [] });
    const user = userEvent.setup();

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(i18n.t('recovery.emptyTitle'))).toBeInTheDocument();
    expect(within(dialog).getByText(i18n.t('recovery.emptyDescription'))).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: '恢复' })).not.toBeInTheDocument();
    expect(onRestore).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: i18n.t('common.close') }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes via Escape and the close button', async () => {
    const { onClose, onDiscard, onRestore } = renderDialog();
    const user = userEvent.setup();
    const dialog = await screen.findByRole('dialog');

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.click(within(dialog).getByRole('button', { name: '关闭' }));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onRestore).not.toHaveBeenCalled();
    expect(onDiscard).not.toHaveBeenCalled();
  });

  it('renders all status labels and copy from en-US resources', async () => {
    renderDialog({ locale: 'en-US' });

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Restore Drafts' })).toBeInTheDocument();
    expect(within(dialog).getByText('Disk Changed')).toBeInTheDocument();
    expect(within(dialog).getByText('Original File Deleted')).toBeInTheDocument();
    expect(within(dialog).getByText('Unsaved')).toBeInTheDocument();
    expect(within(dialog).getByText('Original File Unchanged')).toBeInTheDocument();
    expect(within(dialog).getByText('Unsaved Document')).toBeInTheDocument();
    expect(within(dialog).getAllByRole('button', { name: 'Restore' })).toHaveLength(4);
    expect(screen.queryByText('恢复')).not.toBeInTheDocument();
  });
});
