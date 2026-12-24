// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { OpenChoiceDialog } from '../../src/renderer/features/dialogs/OpenChoiceDialog';
import { initRendererI18n } from '../../src/renderer/i18n';
import type { LanguageSetting, OpenTarget } from '../../src/shared/types';

const FILE_TARGET: OpenTarget = { kind: 'file', path: 'C:\\Notes\\计划.md' };
const FOLDER_TARGET: OpenTarget = { kind: 'folder', path: 'C:\\Notes\\项目 资料' };

function renderDialog(
  options: {
    target?: OpenTarget;
    locale?: LanguageSetting;
    untitled?: boolean;
  } = {},
) {
  const i18n = initRendererI18n(options.locale ?? 'zh-CN', 'zh-CN');
  const onChoice = vi.fn();
  const target = options.target ?? FILE_TARGET;
  const ui: ReactElement = (
    <I18nextProvider i18n={i18n}>
      <OpenChoiceDialog
        open
        target={target}
        untitled={options.untitled ?? false}
        onChoice={onChoice}
      />
    </I18nextProvider>
  );
  return { ...render(ui), i18n, onChoice };
}

describe('OpenChoiceDialog', () => {
  it('shows the target name and path with three localized choices', async () => {
    const { i18n, onChoice } = renderDialog();

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: i18n.t('open.choiceTitle') })).toBeInTheDocument();
    expect(screen.getByText('计划.md')).toBeInTheDocument();
    expect(screen.getByText('C:\\Notes\\计划.md')).toBeInTheDocument();

    const currentWindow = screen.getByRole('button', { name: '当前窗口打开' });
    const newWindow = screen.getByRole('button', { name: '新建窗口打开' });
    const cancel = screen.getByRole('button', { name: '取消' });

    await userEvent.setup().click(currentWindow);
    expect(onChoice).toHaveBeenLastCalledWith('current-window');

    await userEvent.setup().click(newWindow);
    expect(onChoice).toHaveBeenLastCalledWith('new-window');

    await userEvent.setup().click(cancel);
    expect(onChoice).toHaveBeenLastCalledWith('cancel');
    expect(onChoice).toHaveBeenCalledTimes(3);
  });

  it('does not put default focus on the destructive current-window action', async () => {
    renderDialog();

    const currentWindow = screen.getByRole('button', { name: '当前窗口打开' });
    const cancel = screen.getByRole('button', { name: '取消' });

    await waitFor(() => {
      expect(cancel).toHaveFocus();
    });
    expect(currentWindow).not.toHaveFocus();
  });

  it('treats Escape as cancel', async () => {
    const { onChoice } = renderDialog();
    const user = userEvent.setup();

    await user.keyboard('{Escape}');

    expect(onChoice).toHaveBeenCalledWith('cancel');
  });

  it('shows folder target information', () => {
    renderDialog({ target: FOLDER_TARGET });

    expect(screen.getByText('项目 资料')).toBeInTheDocument();
    expect(screen.getByText('C:\\Notes\\项目 资料')).toBeInTheDocument();
  });

  it('shows the untitled label without a path when creating an untitled document', () => {
    const { i18n } = renderDialog({
      target: { kind: 'file', path: '' },
      untitled: true,
    });

    expect(screen.getByText(i18n.t('window.untitledName'))).toBeInTheDocument();
    expect(screen.queryByText('C:\\Notes\\计划.md')).not.toBeInTheDocument();
  });

  it('renders all dialog copy from en-US resources', () => {
    renderDialog({ locale: 'en-US' });

    expect(screen.getByRole('heading', { name: 'Open Target' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open in Current Window' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open in New Window' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.queryByText('当前窗口打开')).not.toBeInTheDocument();
  });
});
