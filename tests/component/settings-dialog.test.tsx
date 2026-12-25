// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactElement } from 'react';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { createBridgeError } from '../../src/shared/ipc-error';
import { initRendererI18n } from '../../src/renderer/i18n';
import { SettingsDialog } from '../../src/renderer/features/settings/SettingsDialog';
import type { LanguageSetting, Settings } from '../../src/shared/types';

function renderDialog(
  options: {
    settings?: Settings;
    onUpdate?: (patch: Partial<Settings>) => Promise<void>;
    onExportTheme?: () => Promise<boolean>;
    onOpenChange?: (open: boolean) => void;
    locale?: LanguageSetting;
    open?: boolean;
  } = {},
) {
  const i18n = initRendererI18n(options.locale ?? 'zh-CN', 'zh-CN');
  const onUpdate = options.onUpdate ?? vi.fn(async () => {});
  const onExportTheme = options.onExportTheme ?? vi.fn(async () => true);
  const onOpenChange = options.onOpenChange ?? vi.fn();
  const settings = options.settings ?? {
    language: 'system',
    pageMode: 'multi-tab',
    theme: 'system',
  };
  const open = options.open ?? true;

  const createUi = (nextSettings: Settings): ReactElement => (
    <I18nextProvider i18n={i18n}>
      <SettingsDialog
        open={open}
        settings={nextSettings}
        onOpenChange={onOpenChange}
        onUpdate={onUpdate}
        onExportTheme={onExportTheme}
      />
    </I18nextProvider>
  );

  const result = render(createUi(settings));
  return { ...result, i18n, onUpdate, onExportTheme, onOpenChange, settings, createUi };
}

describe('SettingsDialog', () => {
  it('renders three language choices and two page modes with current selections', () => {
    const { i18n } = renderDialog({
      settings: { language: 'zh-CN', pageMode: 'single-page', theme: 'system' },
    });

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: i18n.t('settings.title') })).toBeInTheDocument();
    expect(screen.getByText(i18n.t('settings.description'))).toBeInTheDocument();

    const languageGroup = screen.getByRole('group', { name: i18n.t('settings.languageLegend') });
    const system = within(languageGroup).getByRole('radio', {
      name: i18n.t('settings.languageSystem'),
    });
    const zhCn = within(languageGroup).getByRole('radio', {
      name: i18n.t('settings.languageZhCn'),
    });
    const enUs = within(languageGroup).getByRole('radio', {
      name: i18n.t('settings.languageEnUs'),
    });
    expect(within(languageGroup).getAllByRole('radio')).toHaveLength(3);
    expect(system).not.toBeChecked();
    expect(zhCn).toBeChecked();
    expect(enUs).not.toBeChecked();

    const pageModeGroup = screen.getByRole('group', { name: i18n.t('settings.pageModeLegend') });
    const multiTab = within(pageModeGroup).getByRole('radio', {
      name: i18n.t('settings.pageModeMultiTab'),
    });
    const singlePage = within(pageModeGroup).getByRole('radio', {
      name: i18n.t('settings.pageModeSinglePage'),
    });
    expect(within(pageModeGroup).getAllByRole('radio')).toHaveLength(2);
    expect(multiTab).not.toBeChecked();
    expect(singlePage).toBeChecked();
    expect(screen.getByText('只影响之后启动、新窗口和新打开的目标')).toBeInTheDocument();
  });

  it('renders theme choices and updates the selected theme', async () => {
    const user = userEvent.setup();
    const { i18n, onUpdate } = renderDialog({
      settings: { language: 'system', pageMode: 'multi-tab', theme: 'light' },
    });

    expect(screen.getByText(i18n.t('settings.appearanceLegend'))).toBeInTheDocument();
    const themeGroup = screen.getByRole('group', { name: i18n.t('settings.themeLegend') });
    const system = within(themeGroup).getByRole('radio', {
      name: new RegExp(`^${i18n.t('settings.themeSystem')}`),
    });
    const light = within(themeGroup).getByRole('radio', {
      name: new RegExp(`^${i18n.t('settings.themeLight')}`),
    });
    const dark = within(themeGroup).getByRole('radio', {
      name: new RegExp(`^${i18n.t('settings.themeDark')}`),
    });
    expect(within(themeGroup).getAllByRole('radio')).toHaveLength(3);
    expect(light).toBeChecked();
    expect(system).not.toBeChecked();
    expect(dark).not.toBeChecked();

    await user.click(dark);
    expect(onUpdate).toHaveBeenCalledWith({ theme: 'dark' });
  });

  it('renders document width choices with wide as default and updates the selection', async () => {
    const user = userEvent.setup();
    const { i18n, onUpdate } = renderDialog();

    const widthGroup = screen.getByRole('group', { name: i18n.t('settings.docWidthLegend') });
    const comfortable = within(widthGroup).getByRole('radio', {
      name: i18n.t('settings.docWidthComfortable'),
    });
    const wide = within(widthGroup).getByRole('radio', {
      name: i18n.t('settings.docWidthWide'),
    });
    const full = within(widthGroup).getByRole('radio', {
      name: i18n.t('settings.docWidthFull'),
    });
    expect(wide).toBeChecked();
    expect(comfortable).not.toBeChecked();
    expect(full).not.toBeChecked();

    await user.click(full);
    expect(onUpdate).toHaveBeenCalledWith({ docWidth: 'full' });
  });

  it('exports the current theme CSS and reports success or localized failure', async () => {
    const user = userEvent.setup();
    const onExportTheme = vi.fn(async () => true);
    const { i18n, rerender, onUpdate, settings, createUi } = renderDialog({ onExportTheme });

    await user.click(screen.getByRole('button', { name: i18n.t('settings.exportThemeCss') }));
    expect(onExportTheme).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('status')).toHaveTextContent(
      i18n.t('settings.exportThemeSuccess'),
    );

    onExportTheme.mockRejectedValueOnce(
      createBridgeError({ code: 'SAVE_FAILED', params: { path: 'C:\\theme.css' } }),
    );
    await user.click(screen.getByRole('button', { name: i18n.t('settings.exportThemeCss') }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      i18n.t('errors:SAVE_FAILED', { path: 'C:\\theme.css' }),
    );

    rerender(createUi(settings));
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('ignores an export result that resolves after the dialog closes and reopens', async () => {
    const user = userEvent.setup();
    const i18n = initRendererI18n('zh-CN', 'zh-CN');
    let resolveExport: (exported: boolean) => void = () => {};
    const onExportTheme = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveExport = resolve;
        }),
    );
    const settings: Settings = { language: 'system', pageMode: 'multi-tab', theme: 'system' };
    const createUi = (open: boolean) => (
      <I18nextProvider i18n={i18n}>
        <SettingsDialog
          open={open}
          settings={settings}
          onOpenChange={vi.fn()}
          onUpdate={vi.fn(async () => {})}
          onExportTheme={onExportTheme}
        />
      </I18nextProvider>
    );
    const { rerender } = render(createUi(true));

    await user.click(screen.getByRole('button', { name: i18n.t('settings.exportThemeCss') }));
    rerender(createUi(false));
    await act(async () => {
      resolveExport(true);
    });
    rerender(createUi(true));

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('ignores an export failure that rejects after the dialog closes and reopens', async () => {
    const user = userEvent.setup();
    const i18n = initRendererI18n('zh-CN', 'zh-CN');
    let rejectExport: (error: unknown) => void = () => {};
    const onExportTheme = vi.fn(
      () =>
        new Promise<boolean>((_resolve, reject) => {
          rejectExport = reject;
        }),
    );
    const settings: Settings = { language: 'system', pageMode: 'multi-tab', theme: 'system' };
    const createUi = (open: boolean) => (
      <I18nextProvider i18n={i18n}>
        <SettingsDialog
          open={open}
          settings={settings}
          onOpenChange={vi.fn()}
          onUpdate={vi.fn(async () => {})}
          onExportTheme={onExportTheme}
        />
      </I18nextProvider>
    );
    const { rerender } = render(createUi(true));

    await user.click(screen.getByRole('button', { name: i18n.t('settings.exportThemeCss') }));
    rerender(createUi(false));
    rerender(createUi(true));
    await act(async () => {
      rejectExport(createBridgeError({ code: 'SAVE_FAILED', params: { path: 'C:\\theme.css' } }));
    });

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('calls onUpdate for each language and page mode change and reflects saved selections', async () => {
    const user = userEvent.setup();
    const i18n = initRendererI18n('zh-CN', 'zh-CN');
    const onUpdate = vi.fn(async (_patch: Partial<Settings>) => {});
    const onOpenChange = vi.fn();

    function Harness() {
      const [settings, setSettings] = useState<Settings>({
        language: 'system',
        pageMode: 'multi-tab',
        theme: 'system',
      });
      return (
        <I18nextProvider i18n={i18n}>
          <SettingsDialog
            open
            settings={settings}
            onOpenChange={onOpenChange}
            onUpdate={async (patch) => {
              await onUpdate(patch);
              setSettings((previous) => ({ ...previous, ...patch }));
            }}
            onExportTheme={async () => true}
          />
        </I18nextProvider>
      );
    }

    render(<Harness />);

    const languageGroup = screen.getByRole('group', { name: i18n.t('settings.languageLegend') });
    const enUs = within(languageGroup).getByRole('radio', {
      name: i18n.t('settings.languageEnUs'),
    });
    await user.click(enUs);

    await waitFor(() => expect(enUs).toBeChecked());
    expect(onUpdate).toHaveBeenCalledWith({ language: 'en-US' });

    const pageModeGroup = screen.getByRole('group', { name: i18n.t('settings.pageModeLegend') });
    const singlePage = within(pageModeGroup).getByRole('radio', {
      name: i18n.t('settings.pageModeSinglePage'),
    });
    await user.click(singlePage);

    await waitFor(() => expect(singlePage).toBeChecked());
    expect(onUpdate).toHaveBeenLastCalledWith({ pageMode: 'single-page' });

    const system = within(languageGroup).getByRole('radio', {
      name: i18n.t('settings.languageSystem'),
    });
    await user.click(system);
    await waitFor(() => expect(system).toBeChecked());
    expect(onUpdate).toHaveBeenLastCalledWith({ language: 'system' });

    const multiTab = within(pageModeGroup).getByRole('radio', {
      name: i18n.t('settings.pageModeMultiTab'),
    });
    await user.click(multiTab);
    await waitFor(() => expect(multiTab).toBeChecked());
    expect(onUpdate).toHaveBeenLastCalledWith({ pageMode: 'multi-tab' });
  });

  it('shows the mapped error message when saving settings fails', async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn(async () => {
      throw createBridgeError({ code: 'PERMISSION_DENIED', params: { path: 'C:\\config.json' } });
    });
    const { i18n } = renderDialog({ onUpdate });

    await user.click(screen.getByRole('radio', { name: i18n.t('settings.languageEnUs') }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      i18n.t('errors:PERMISSION_DENIED', { path: 'C:\\config.json' }),
    );
    expect(onUpdate).toHaveBeenCalledWith({ language: 'en-US' });
  });

  it('maps unknown update failures to the localized unknown-error message', async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn(async () => {
      throw new Error('bridge transport failed');
    });
    const { i18n } = renderDialog({ onUpdate });

    await user.click(screen.getByRole('radio', { name: i18n.t('settings.pageModeSinglePage') }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(i18n.t('errors:UNKNOWN_ERROR'));
    expect(alert).not.toHaveTextContent('bridge transport failed');
  });

  it('requests closing from the close button and Escape', async () => {
    const user = userEvent.setup();
    const { i18n, onOpenChange } = renderDialog();

    await user.click(screen.getByRole('button', { name: i18n.t('common.close') }));
    expect(onOpenChange).toHaveBeenCalledWith(false);

    await user.keyboard('{Escape}');
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it('renders all settings copy from en-US resources', () => {
    const { i18n } = renderDialog({ locale: 'en-US' });

    expect(i18n.language).toBe('en-US');
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Interface language' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Follow system' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '简体中文' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'English' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Default page mode' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Multi-tab' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Single-page' })).toBeInTheDocument();
    expect(
      screen.getByText('Only affects later launches, new windows, and newly opened targets'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
    expect(screen.queryByText('设置')).not.toBeInTheDocument();
    expect(screen.queryByText('跟随系统')).not.toBeInTheDocument();
  });
});
