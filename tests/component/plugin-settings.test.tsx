// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ReactElement } from 'react';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { SettingsDialog } from '../../src/renderer/features/settings/SettingsDialog';
import { initRendererI18n } from '../../src/renderer/i18n';
import {
  DEFAULT_BUILTIN_PLUGIN_STATE,
  type BuiltinPluginId,
  type PluginSourceId,
} from '../../src/shared/constants/plugin';
import { createBridgeError } from '../../src/shared/ipc-error';
import type { PluginState } from '../../src/shared/schemas/plugin';
import type { Settings } from '../../src/shared/types';

const SETTINGS: Settings = {
  language: 'system',
  pageMode: 'multi-tab',
  theme: 'system',
  docWidth: 'wide',
  restoreSession: true,
};

function builtins(overrides: Partial<Record<BuiltinPluginId, boolean>> = {}) {
  return { ...DEFAULT_BUILTIN_PLUGIN_STATE, ...overrides };
}

function renderPluginSettings(
  options: {
    pluginState?: PluginState;
    onInstallOfficialPlugin?: (request: {
      id: string;
      sourceId: PluginSourceId;
      remember: boolean;
    }) => Promise<void>;
    onUninstallOfficialPlugin?: (id: string) => Promise<void>;
    onSetInstalledEnabled?: (id: string, enabled: boolean) => Promise<void>;
    onSetBuiltinPlugin?: (id: BuiltinPluginId, enabled: boolean) => Promise<void>;
    onSetDownloadSource?: (sourceId: PluginSourceId) => Promise<void>;
    downloadSource?: PluginSourceId;
  } = {},
) {
  const i18n = initRendererI18n('zh-CN', 'zh-CN');
  const pluginState = options.pluginState ?? {
    schemaVersion: 1,
    builtins: builtins(),
    installed: {},
  };
  const element: ReactElement = (
    <I18nextProvider i18n={i18n}>
      <SettingsDialog
        open
        settings={SETTINGS}
        onOpenChange={vi.fn()}
        onUpdate={vi.fn(async () => {})}
        onExportTheme={vi.fn(async () => true)}
        pluginState={pluginState}
        downloadSource={options.downloadSource ?? 'gh-proxy.com'}
        onInstallOfficialPlugin={options.onInstallOfficialPlugin}
        onUninstallOfficialPlugin={options.onUninstallOfficialPlugin}
        onSetInstalledEnabled={options.onSetInstalledEnabled}
        onSetBuiltinPlugin={options.onSetBuiltinPlugin}
        onSetDownloadSource={options.onSetDownloadSource}
      />
    </I18nextProvider>
  );
  const result = render(element);
  return { ...result, i18n, pluginState };
}

async function openPluginsPage(i18n: ReturnType<typeof initRendererI18n>) {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: i18n.t('settings.settingsNavPlugins') }));
  return user;
}

describe('plugin settings UI', () => {
  it('shows installed Mermaid controls and calls enable toggle and uninstall callbacks', async () => {
    const onSetInstalledEnabled = vi.fn(async () => {});
    const onUninstallOfficialPlugin = vi.fn(async () => {});
    const pluginState: PluginState = {
      schemaVersion: 1,
      builtins: builtins(),
      installed: { mermaid: { version: '1.0.0', enabled: true } },
    };
    const { i18n } = renderPluginSettings({
      pluginState,
      onSetInstalledEnabled,
      onUninstallOfficialPlugin,
    });
    const user = await openPluginsPage(i18n);

    expect(
      screen.getByText(i18n.t('settings.settingsPluginsVersion', { version: '1.0.0' })),
    ).toBeInTheDocument();
    const toggle = screen.getByRole('checkbox', {
      name: i18n.t('settings.settingsPluginsEnable', {
        name: i18n.t('settings.settingsPluginsNameMermaid'),
      }),
    });
    expect(toggle).toBeChecked();
    await user.click(toggle);
    expect(onSetInstalledEnabled).toHaveBeenCalledWith('mermaid', false);

    await user.click(
      screen.getByRole('button', { name: i18n.t('settings.settingsPluginsUninstall') }),
    );
    expect(onUninstallOfficialPlugin).toHaveBeenCalledWith('mermaid');
  });

  it('confirms install source, shows progress and remembers the selected source', async () => {
    let resolveInstall: () => void = () => {};
    const onInstallOfficialPlugin = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveInstall = resolve;
        }),
    );
    const { i18n } = renderPluginSettings({ onInstallOfficialPlugin });
    const user = await openPluginsPage(i18n);

    await user.click(
      screen.getByRole('button', { name: i18n.t('settings.settingsPluginsInstall') }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: i18n.t('settings.settingsPluginsInstallTitle', {
        name: i18n.t('settings.settingsPluginsNameMermaid'),
      }),
    });
    const directRadio = within(dialog).getByRole('radio', {
      name: new RegExp(i18n.t('settings.settingsPluginsInstallFromDirect')),
    });
    await user.click(directRadio);
    await user.click(
      within(dialog).getByRole('checkbox', {
        name: i18n.t('settings.settingsPluginsRememberSource'),
      }),
    );

    await user.click(
      within(dialog).getByRole('button', {
        name: i18n.t('settings.settingsPluginsStartDownload'),
      }),
    );
    expect(onInstallOfficialPlugin).toHaveBeenCalledWith({
      id: 'mermaid',
      sourceId: 'direct',
      remember: true,
    });
    expect(within(dialog).getByRole('progressbar')).toBeInTheDocument();
    expect(
      within(dialog).getByText(i18n.t('settings.settingsPluginsDownloading')),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', {
        name: i18n.t('settings.settingsPluginsDownloadingButton'),
      }),
    ).toBeDisabled();

    resolveInstall();
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', {
          name: i18n.t('settings.settingsPluginsInstallTitle', {
            name: i18n.t('settings.settingsPluginsNameMermaid'),
          }),
        }),
      ).not.toBeInTheDocument();
    });
  });

  it('allows choosing a proxy from the custom select', async () => {
    const onInstallOfficialPlugin = vi.fn(async () => {});
    const { i18n } = renderPluginSettings({ onInstallOfficialPlugin });
    const user = await openPluginsPage(i18n);
    await user.click(
      screen.getByRole('button', { name: i18n.t('settings.settingsPluginsInstall') }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: i18n.t('settings.settingsPluginsInstallTitle', {
        name: i18n.t('settings.settingsPluginsNameMermaid'),
      }),
    });

    const trigger = within(dialog).getByRole('button', {
      name: i18n.t('settings.settingsPluginsProxyLabel'),
    });
    expect(trigger).toHaveTextContent('gh-proxy.com');
    await user.click(trigger);
    await user.click(within(dialog).getByRole('option', { name: 'gh-proxy.org' }));
    expect(trigger).toHaveTextContent('gh-proxy.org');
    await user.click(
      within(dialog).getByRole('button', {
        name: i18n.t('settings.settingsPluginsStartDownload'),
      }),
    );
    expect(onInstallOfficialPlugin).toHaveBeenCalledWith({
      id: 'mermaid',
      sourceId: 'gh-proxy.org',
      remember: false,
    });
  });

  it('shows a localized error and keeps the install dialog open on failure', async () => {
    const onInstallOfficialPlugin = vi.fn(async () => {
      throw createBridgeError({ code: 'PLUGIN_DOWNLOAD_FAILED' });
    });
    const { i18n } = renderPluginSettings({ onInstallOfficialPlugin });
    const user = await openPluginsPage(i18n);
    await user.click(
      screen.getByRole('button', { name: i18n.t('settings.settingsPluginsInstall') }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: i18n.t('settings.settingsPluginsInstallTitle', {
        name: i18n.t('settings.settingsPluginsNameMermaid'),
      }),
    });
    await user.click(
      within(dialog).getByRole('button', {
        name: i18n.t('settings.settingsPluginsStartDownload'),
      }),
    );
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      i18n.t('errors:PLUGIN_DOWNLOAD_FAILED'),
    );
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('asks for confirmation before enabling inline HTML and respects cancel', async () => {
    const onSetBuiltinPlugin = vi.fn(async () => {});
    const { i18n } = renderPluginSettings({ onSetBuiltinPlugin });
    const user = await openPluginsPage(i18n);
    const htmlToggle = screen.getByRole('checkbox', {
      name: new RegExp(i18n.t('settings.settingsPluginsNameInlineHtml')),
    });
    await user.click(htmlToggle);
    const risk = await screen.findByRole('dialog', {
      name: i18n.t('settings.settingsPluginsInlineHtmlRiskTitle'),
    });
    await user.click(within(risk).getByRole('button', { name: i18n.t('common.cancel') }));
    expect(onSetBuiltinPlugin).not.toHaveBeenCalled();

    await user.click(htmlToggle);
    const riskAgain = await screen.findByRole('dialog', {
      name: i18n.t('settings.settingsPluginsInlineHtmlRiskTitle'),
    });
    await user.click(within(riskAgain).getByRole('button', { name: i18n.t('common.confirm') }));
    expect(onSetBuiltinPlugin).toHaveBeenCalledWith('inline-html', true);
  });
});
