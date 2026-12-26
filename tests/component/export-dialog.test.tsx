// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { ExportDialog } from '../../src/renderer/features/export/ExportDialog';
import { initRendererI18n } from '../../src/renderer/i18n';
import { createBridgeError } from '../../src/shared/ipc-error';

const LIGHT_TOKENS = {
  '--tv-color-bg': '#fbfaf7',
  '--tv-color-text': '#1f2a24',
  '--tv-font-body': 'sans-serif',
};
const DARK_TOKENS = {
  '--tv-color-bg': '#171c19',
  '--tv-color-text': '#e8eeea',
  '--tv-font-body': 'sans-serif',
};

function renderDialog(
  options: {
    onExport?: (request: {
      format: 'html' | 'pdf';
      html: string;
      suggestedName: string;
    }) => Promise<boolean>;
    onClose?: () => void;
    initialFormat?: 'html' | 'pdf';
    text?: string;
  } = {},
) {
  const i18n = initRendererI18n('zh-CN', 'zh-CN');
  const onExport = options.onExport ?? vi.fn(async () => true);
  const onClose = options.onClose ?? vi.fn();
  const resolveThemeTokens = (themeId: string) => (themeId === 'dark' ? DARK_TOKENS : LIGHT_TOKENS);
  render(
    <I18nextProvider i18n={i18n}>
      <ExportDialog
        open
        initialFormat={options.initialFormat ?? 'html'}
        title="设计说明"
        text={options.text ?? '# 标题\n\n正文内容\n'}
        filePath={null}
        customThemes={[]}
        plugins={{ taskList: true, footnote: true, math: true, inlineHtml: false }}
        imageFallbackText="图片不可用"
        resolveThemeTokens={resolveThemeTokens}
        onExport={onExport}
        onClose={onClose}
      />
    </I18nextProvider>,
  );
  return { i18n, onExport, onClose };
}

describe('ExportDialog', () => {
  it('updates preview on format/theme changes and exports the selected document html', async () => {
    const user = userEvent.setup();
    const { i18n, onExport, onClose } = renderDialog();
    const dialog = screen.getByRole('dialog', { name: i18n.t('export.dialogTitle') });
    expect(await within(dialog).findByRole('heading', { name: '标题' })).toBeInTheDocument();

    const preview = within(dialog).getByLabelText(i18n.t('export.previewAria'));
    expect(preview).toHaveAttribute('data-preview-format', 'html');

    await user.click(
      within(dialog).getByRole('button', { name: i18n.t('export.formatPdf'), pressed: false }),
    );
    expect(preview).toHaveAttribute('data-preview-format', 'pdf');
    expect(preview).toHaveAttribute('data-a4-page', 'true');

    await user.click(within(dialog).getByRole('radio', { name: i18n.t('settings.themeDark') }));
    await waitFor(() => expect(preview).toHaveAttribute('data-preview-theme', 'dark'));

    await user.click(
      within(dialog).getByRole('button', { name: i18n.t('export.exportPdf'), pressed: undefined }),
    );
    await waitFor(() => expect(onExport).toHaveBeenCalledTimes(1));
    const request = vi.mocked(onExport).mock.calls[0]![0];
    expect(request.format).toBe('pdf');
    expect(request.suggestedName).toBe('设计说明.pdf');
    expect(request.html).toContain('--tv-color-bg: #171c19;');
    expect(request.html).not.toContain('<script');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps the dialog open on cancel and shows localized export errors', async () => {
    const user = userEvent.setup();
    const onExport = vi
      .fn()
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(createBridgeError({ code: 'EXPORT_FAILED' }));
    const { i18n, onClose } = renderDialog({ onExport });
    const dialog = screen.getByRole('dialog', { name: i18n.t('export.dialogTitle') });
    await within(dialog).findByRole('heading', { name: '标题' });
    const exportButton = within(dialog).getByRole('button', { name: i18n.t('export.exportHtml') });

    await user.click(exportButton);
    await waitFor(() => expect(onExport).toHaveBeenCalledTimes(1));
    expect(onClose).not.toHaveBeenCalled();
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();

    await user.click(exportButton);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      i18n.t('errors:EXPORT_FAILED'),
    );
    expect(onClose).not.toHaveBeenCalled();
  });
});
