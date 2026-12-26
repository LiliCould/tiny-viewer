// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { TitleBar } from '../../src/renderer/features/menu/TitleBar';
import { buildAppMenuModel } from '../../src/renderer/features/menu/menuModel';
import { initRendererI18n } from '../../src/renderer/i18n';

function renderBar(onAction = vi.fn()) {
  const i18n = initRendererI18n('zh-CN', 'zh-CN');
  const model = buildAppMenuModel({
    settings: { theme: 'light', language: 'zh-CN', pageMode: 'multi-tab' },
    customThemes: [],
  });
  render(
    <I18nextProvider i18n={i18n}>
      <TitleBar
        t={(key) => i18n.t(key)}
        menuModel={model}
        windowTitle="设计说明.md — tiny-viewer"
        onAction={onAction}
      />
    </I18nextProvider>,
  );
  return { i18n, onAction };
}

describe('TitleBar / MenuBar', () => {
  it('renders menu groups, centered title and opens a menu popover on click', async () => {
    const user = userEvent.setup();
    const { i18n, onAction } = renderBar();
    expect(screen.getByText('设计说明.md — tiny-viewer')).toBeInTheDocument();
    expect(screen.getByRole('menubar')).toBeInTheDocument();

    await user.click(screen.getByRole('menuitem', { name: i18n.t('menu.file') }));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    const settingsItem = screen.getByRole('menuitem', {
      name: new RegExp(i18n.t('menu.appSettings')),
    });
    await user.click(settingsItem);
    expect(onAction).toHaveBeenCalledWith(expect.objectContaining({ command: 'app:settings' }));
  });

  it('dispatches theme radio items and closes on Escape', async () => {
    const user = userEvent.setup();
    const { i18n, onAction } = renderBar();
    await user.click(screen.getByRole('menuitem', { name: i18n.t('menu.theme') }));
    await user.click(screen.getByRole('menuitemradio', { name: i18n.t('menu.themeDark') }));
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'set-theme', value: 'dark' }),
    );
    await user.click(screen.getByRole('menuitem', { name: i18n.t('menu.file') }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});
