// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { PROJECT_URLS } from '../../src/shared/constants/app';
import { AboutDialog } from '../../src/renderer/features/about/AboutDialog';
import { initRendererI18n } from '../../src/renderer/i18n';

describe('AboutDialog', () => {
  it('shows the version and opens README and repository links', async () => {
    const user = userEvent.setup();
    const i18n = initRendererI18n('zh-CN', 'zh-CN');
    const onOpenUrl = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <I18nextProvider i18n={i18n}>
        <AboutDialog open version="0.1.0" onOpenChange={onOpenChange} onOpenUrl={onOpenUrl} />
      </I18nextProvider>,
    );

    const dialog = screen.getByRole('dialog', { name: i18n.t('menu.appAbout') });
    expect(dialog).toHaveTextContent('0.1.0');
    expect(dialog).toHaveTextContent(PROJECT_URLS.repository);

    await user.click(within(dialog).getByRole('link', { name: /README/ }));
    expect(onOpenUrl).toHaveBeenLastCalledWith(PROJECT_URLS.readme);

    await user.click(within(dialog).getByRole('link', { name: /GitHub 仓库/ }));
    expect(onOpenUrl).toHaveBeenLastCalledWith(PROJECT_URLS.repository);

    await user.click(within(dialog).getByRole('button', { name: i18n.t('common.close') }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
