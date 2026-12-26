import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  decodeTinyViewerError,
  ERROR_MESSAGE_KEYS,
  type ErrorPayload,
} from '../../../shared/errors';
import type { DocumentWidthSetting, Settings, ThemeDefinition } from '../../../shared/types';
import type { BuiltinPluginId, PluginSourceId } from '../../../shared/constants/plugin';
import type { PluginState } from '../../../shared/schemas/plugin';
import { PluginInstallDialog, type PluginInstallRequest } from '../plugins/PluginInstallDialog';
import { PluginsSettings } from './PluginsSettings';
import { SourcesSettings } from './SourcesSettings';
import styles from './SettingsDialog.module.css';

const DOC_WIDTH_OPTIONS: readonly { value: DocumentWidthSetting; labelKey: string }[] = [
  { value: 'comfortable', labelKey: 'settings.docWidthComfortable' },
  { value: 'wide', labelKey: 'settings.docWidthWide' },
  { value: 'full', labelKey: 'settings.docWidthFull' },
];

type SettingsPage = 'appearance' | 'language' | 'page' | 'plugins' | 'sources';

const NAV_ITEMS: readonly { id: SettingsPage; labelKey: string }[] = [
  { id: 'appearance', labelKey: 'settings.settingsNavAppearance' },
  { id: 'language', labelKey: 'settings.settingsNavLanguage' },
  { id: 'page', labelKey: 'settings.settingsNavPage' },
  { id: 'plugins', labelKey: 'settings.settingsNavPlugins' },
  { id: 'sources', labelKey: 'settings.settingsNavSources' },
];

export interface SettingsDialogProps {
  open: boolean;
  settings: Settings;
  onOpenChange(open: boolean): void;
  onUpdate(patch: Partial<Settings>): Promise<void>;
  onExportTheme(): Promise<boolean>;
  customThemes?: readonly ThemeDefinition[];
  onImportTheme?(): Promise<void>;
  onRemoveTheme?(id: string): Promise<void>;
  pluginState?: PluginState;
  downloadSource?: PluginSourceId;
  onSetBuiltinPlugin?(id: BuiltinPluginId, enabled: boolean): Promise<void>;
  onSetDownloadSource?(sourceId: PluginSourceId): Promise<void>;
  onInstallOfficialPlugin?(request: PluginInstallRequest): Promise<void>;
  onUninstallOfficialPlugin?(id: string): Promise<void>;
  onSetInstalledEnabled?(id: string, enabled: boolean): Promise<void>;
}

interface RadioOptionProps {
  name: string;
  checked: boolean;
  onChange(): void;
  children: ReactNode;
}

function RadioOption({ name, checked, onChange, children }: RadioOptionProps) {
  return (
    <label className={styles.option}>
      <input
        type="radio"
        className={styles['radio-input']}
        name={name}
        checked={checked}
        onChange={onChange}
      />
      <span>{children}</span>
    </label>
  );
}

function ThemeRadioOption({ name, checked, onChange, children }: RadioOptionProps) {
  return (
    <label className={styles['theme-option']}>
      <input
        type="radio"
        className={styles['radio-input']}
        name={name}
        checked={checked}
        onChange={onChange}
      />
      <span>{children}</span>
    </label>
  );
}

/**
 * 统一设置对话框：左侧分类导航，右侧渲染全部设置页并仅显示当前分类。
 * 所有字段保留在 DOM 中，切换分类不丢失未提交的输入状态。
 */
export function SettingsDialog({
  open,
  settings,
  onOpenChange,
  onUpdate,
  onExportTheme,
  customThemes = [],
  onImportTheme,
  onRemoveTheme,
  pluginState,
  downloadSource = 'gh-proxy.com',
  onSetBuiltinPlugin,
  onSetDownloadSource,
  onInstallOfficialPlugin,
  onUninstallOfficialPlugin,
  onSetInstalledEnabled,
}: SettingsDialogProps) {
  const { t } = useTranslation();
  const groupPrefix = useId();
  const [activePage, setActivePage] = useState<SettingsPage>('appearance');
  const [htmlRiskOpen, setHtmlRiskOpen] = useState(false);
  const [installPluginId, setInstallPluginId] = useState<string | null>(null);
  const [error, setError] = useState<ErrorPayload | null>(null);
  const [exportStatus, setExportStatus] = useState<'idle' | 'exporting' | 'success'>('idle');
  const requestGenerationRef = useRef(0);
  const languageGroupName = `${groupPrefix}-language`;
  const pageModeGroupName = `${groupPrefix}-page-mode`;
  const themeGroupName = `${groupPrefix}-theme`;
  const docWidthGroupName = `${groupPrefix}-doc-width`;
  const activeDocWidth = settings.docWidth ?? 'wide';

  useEffect(() => {
    requestGenerationRef.current += 1;
    setError(null);
    setExportStatus('idle');
    setHtmlRiskOpen(false);
    setInstallPluginId(null);
  }, [open]);

  async function handleUpdate(patch: Partial<Settings>): Promise<void> {
    const generation = (requestGenerationRef.current += 1);
    setError(null);
    setExportStatus('idle');
    try {
      await onUpdate(patch);
    } catch (caught) {
      if (requestGenerationRef.current !== generation) {
        return;
      }
      setError(decodeTinyViewerError(caught).toPayload());
    }
  }

  async function handleExportTheme(): Promise<void> {
    const generation = (requestGenerationRef.current += 1);
    setError(null);
    setExportStatus('exporting');
    try {
      const exported = await onExportTheme();
      if (requestGenerationRef.current !== generation) {
        return;
      }
      setExportStatus(exported ? 'success' : 'idle');
    } catch (caught) {
      if (requestGenerationRef.current !== generation) {
        return;
      }
      setExportStatus('idle');
      setError(decodeTinyViewerError(caught).toPayload());
    }
  }

  const errorMessage = error
    ? error.params === undefined
      ? t(ERROR_MESSAGE_KEYS[error.code])
      : t(ERROR_MESSAGE_KEYS[error.code], error.params)
    : null;
  const showExportSuccess = exportStatus === 'success';
  const restoreSession = settings.restoreSession ?? true;

  async function handleSetBuiltinPlugin(id: BuiltinPluginId, enabled: boolean): Promise<void> {
    if (id === 'inline-html' && enabled) {
      setHtmlRiskOpen(true);
      return;
    }
    await onSetBuiltinPlugin?.(id, enabled);
  }

  return (
    <>
      <Dialog.Root open={open} onOpenChange={onOpenChange}>
        <Dialog.Portal>
          <Dialog.Overlay className={styles.overlay} />
          <Dialog.Content className={styles.dialog}>
            <div className={styles['settings-layout']}>
              <nav className={styles['settings-nav']} aria-label={t('settings.settingsNavAria')}>
                <div className={styles['settings-nav-title']}>{t('settings.title')}</div>
                {NAV_ITEMS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`${styles['nav-item']} ${activePage === item.id ? styles['nav-item-active'] : ''}`}
                    aria-current={activePage === item.id ? 'page' : undefined}
                    onClick={() => setActivePage(item.id)}
                  >
                    {t(item.labelKey)}
                  </button>
                ))}
              </nav>
              <div className={styles['settings-main']}>
                <div className={styles.header}>
                  <div className={styles.heading}>
                    <Dialog.Title className={styles.title}>{t('settings.title')}</Dialog.Title>
                    <Dialog.Description className={styles.description}>
                      {t('settings.description')}
                    </Dialog.Description>
                  </div>
                  <button
                    type="button"
                    className={styles['close-button']}
                    aria-label={t('common.close')}
                    onClick={() => onOpenChange(false)}
                  >
                    <X className={styles.icon} aria-hidden="true" />
                  </button>
                </div>
                <div className={styles['dialog-scroll']}>
                  <div
                    className={`${styles.page} ${activePage === 'appearance' ? styles['page-active'] : ''}`}
                  >
                    <div className={styles.fields}>
                      <fieldset className={styles.fieldset}>
                        <legend className={styles.legend}>{t('settings.appearanceLegend')}</legend>
                        <div
                          className={styles.options}
                          role="group"
                          aria-label={t('settings.themeLegend')}
                        >
                          <RadioOption
                            name={themeGroupName}
                            checked={settings.theme === 'system'}
                            onChange={() => {
                              void handleUpdate({ theme: 'system' });
                            }}
                          >
                            <span className={styles['option-text']}>
                              <span className={styles['option-label']}>
                                {t('settings.themeSystem')}
                              </span>
                              <span className={styles['option-description']}>
                                {t('settings.themeSystemDescription')}
                              </span>
                            </span>
                          </RadioOption>
                          <RadioOption
                            name={themeGroupName}
                            checked={settings.theme === 'light'}
                            onChange={() => {
                              void handleUpdate({ theme: 'light' });
                            }}
                          >
                            <span className={styles['option-text']}>
                              <span className={styles['option-label']}>
                                {t('settings.themeLight')}
                              </span>
                              <span className={styles['option-description']}>
                                {t('settings.themeLightDescription')}
                              </span>
                            </span>
                          </RadioOption>
                          <RadioOption
                            name={themeGroupName}
                            checked={settings.theme === 'dark'}
                            onChange={() => {
                              void handleUpdate({ theme: 'dark' });
                            }}
                          >
                            <span className={styles['option-text']}>
                              <span className={styles['option-label']}>
                                {t('settings.themeDark')}
                              </span>
                              <span className={styles['option-description']}>
                                {t('settings.themeDarkDescription')}
                              </span>
                            </span>
                          </RadioOption>
                          {customThemes.map((theme) => (
                            <div key={theme.id} className={styles['custom-theme-row']}>
                              <ThemeRadioOption
                                name={themeGroupName}
                                checked={settings.theme === theme.id}
                                onChange={() => {
                                  void handleUpdate({ theme: theme.id });
                                }}
                              >
                                <span className={styles['option-text']}>
                                  <span className={styles['option-label']}>{theme.name}</span>
                                  <span className={styles['option-description']}>
                                    {t('settings.customThemesHint')}
                                  </span>
                                </span>
                              </ThemeRadioOption>
                              {onRemoveTheme ? (
                                <button
                                  type="button"
                                  className={styles['secondary-button']}
                                  onClick={() => {
                                    void onRemoveTheme(theme.id);
                                  }}
                                >
                                  {t('settings.removeCustomTheme')}
                                </button>
                              ) : null}
                            </div>
                          ))}
                        </div>
                        <legend className={styles.legend}>
                          {t('settings.customThemesLegend')}
                        </legend>
                        {customThemes.length === 0 ? (
                          <p className={styles.note}>{t('settings.customThemesEmpty')}</p>
                        ) : null}
                        <div className={styles['export-row']}>
                          <button
                            type="button"
                            className={styles['secondary-button']}
                            onClick={() => {
                              void onImportTheme?.();
                            }}
                          >
                            {t('settings.importCustomTheme')}
                          </button>
                          <span className={styles.note}>{t('settings.customThemeImportHint')}</span>
                        </div>
                        <span className={styles['field-label']}>
                          {t('settings.docWidthLegend')}
                        </span>
                        <div
                          className={styles['width-options']}
                          role="group"
                          aria-label={t('settings.docWidthLegend')}
                        >
                          {DOC_WIDTH_OPTIONS.map(({ value, labelKey }) => (
                            <label key={value} className={styles['width-option']}>
                              <input
                                type="radio"
                                className={styles['radio-input']}
                                name={docWidthGroupName}
                                checked={activeDocWidth === value}
                                onChange={() => {
                                  void handleUpdate({ docWidth: value });
                                }}
                              />
                              <span>{t(labelKey)}</span>
                            </label>
                          ))}
                        </div>
                        <p className={styles.note}>{t('settings.docWidthNote')}</p>
                        <div className={styles['export-row']}>
                          <button
                            type="button"
                            className={styles['secondary-button']}
                            disabled={exportStatus === 'exporting'}
                            onClick={() => {
                              void handleExportTheme();
                            }}
                          >
                            {t('settings.exportThemeCss')}
                          </button>
                          <span className={styles.note}>{t('settings.exportThemeHint')}</span>
                        </div>
                        {showExportSuccess ? (
                          <p role="status" className={styles.success}>
                            {t('settings.exportThemeSuccess')}
                          </p>
                        ) : null}
                      </fieldset>
                    </div>
                  </div>

                  <div
                    className={`${styles.page} ${activePage === 'language' ? styles['page-active'] : ''}`}
                  >
                    <div className={styles.fields}>
                      <fieldset className={styles.fieldset}>
                        <legend className={styles.legend}>{t('settings.languageLegend')}</legend>
                        <div className={styles.options}>
                          <RadioOption
                            name={languageGroupName}
                            checked={settings.language === 'system'}
                            onChange={() => {
                              void handleUpdate({ language: 'system' });
                            }}
                          >
                            {t('settings.languageSystem')}
                          </RadioOption>
                          <RadioOption
                            name={languageGroupName}
                            checked={settings.language === 'zh-CN'}
                            onChange={() => {
                              void handleUpdate({ language: 'zh-CN' });
                            }}
                          >
                            {t('settings.languageZhCn')}
                          </RadioOption>
                          <RadioOption
                            name={languageGroupName}
                            checked={settings.language === 'en-US'}
                            onChange={() => {
                              void handleUpdate({ language: 'en-US' });
                            }}
                          >
                            {t('settings.languageEnUs')}
                          </RadioOption>
                        </div>
                      </fieldset>
                    </div>
                  </div>

                  <div
                    className={`${styles.page} ${activePage === 'page' ? styles['page-active'] : ''}`}
                  >
                    <div className={styles.fields}>
                      <fieldset className={styles.fieldset}>
                        <legend className={styles.legend}>{t('settings.pageModeLegend')}</legend>
                        <div className={styles.options}>
                          <RadioOption
                            name={pageModeGroupName}
                            checked={settings.pageMode === 'multi-tab'}
                            onChange={() => {
                              void handleUpdate({ pageMode: 'multi-tab' });
                            }}
                          >
                            {t('settings.pageModeMultiTab')}
                          </RadioOption>
                          <RadioOption
                            name={pageModeGroupName}
                            checked={settings.pageMode === 'single-page'}
                            onChange={() => {
                              void handleUpdate({ pageMode: 'single-page' });
                            }}
                          >
                            {t('settings.pageModeSinglePage')}
                          </RadioOption>
                        </div>
                        <p className={styles.note}>{t('settings.pageModeNote')}</p>
                      </fieldset>
                      <fieldset className={styles.fieldset}>
                        <legend className={styles.legend}>
                          {t('settings.restoreSessionLegend')}
                        </legend>
                        <label className={styles['toggle-row']}>
                          <span className={styles['option-text']}>
                            <span className={styles['option-label']}>
                              {t('settings.restoreSessionLabel')}
                            </span>
                            <span className={styles['option-description']}>
                              {t('settings.restoreSessionDescription')}
                            </span>
                          </span>
                          <input
                            type="checkbox"
                            className={styles['session-checkbox']}
                            checked={restoreSession}
                            onChange={(event) => {
                              void handleUpdate({ restoreSession: event.target.checked });
                            }}
                          />
                        </label>
                      </fieldset>
                    </div>
                  </div>

                  <div
                    className={`${styles.page} ${activePage === 'plugins' ? styles['page-active'] : ''}`}
                  >
                    <PluginsSettings
                      pluginState={pluginState}
                      onSetBuiltinPlugin={handleSetBuiltinPlugin}
                      onRequestInstallOfficialPlugin={setInstallPluginId}
                      onUninstallOfficialPlugin={onUninstallOfficialPlugin}
                      onSetInstalledEnabled={onSetInstalledEnabled}
                    />
                  </div>
                  <div
                    className={`${styles.page} ${activePage === 'sources' ? styles['page-active'] : ''}`}
                  >
                    <SourcesSettings
                      downloadSource={downloadSource}
                      onSetDownloadSource={onSetDownloadSource}
                    />
                  </div>

                  {errorMessage ? (
                    <p role="alert" className={styles.error}>
                      {errorMessage}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <Dialog.Root open={htmlRiskOpen} onOpenChange={setHtmlRiskOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className={styles.overlay} />
          <Dialog.Content className={styles['confirm-dialog']}>
            <div className={styles.header}>
              <div className={styles.heading}>
                <Dialog.Title className={styles.title}>
                  {t('settings.settingsPluginsInlineHtmlRiskTitle')}
                </Dialog.Title>
                <Dialog.Description className={styles.description}>
                  {t('settings.settingsPluginsInlineHtmlRiskConfirm')}
                </Dialog.Description>
              </div>
              <button
                type="button"
                className={styles['close-button']}
                aria-label={t('common.close')}
                onClick={() => setHtmlRiskOpen(false)}
              >
                <X className={styles.icon} aria-hidden="true" />
              </button>
            </div>
            <div className={styles['confirm-actions']}>
              <button
                type="button"
                className={styles['secondary-button']}
                onClick={() => setHtmlRiskOpen(false)}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className={styles['primary-button']}
                onClick={() => {
                  setHtmlRiskOpen(false);
                  void onSetBuiltinPlugin?.('inline-html', true);
                }}
              >
                {t('common.confirm')}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <PluginInstallDialog
        open={installPluginId !== null}
        pluginId={installPluginId}
        pluginName={t('settings.settingsPluginsNameMermaid')}
        pluginDescription={t('settings.settingsPluginsMermaidDesc')}
        downloadSource={downloadSource}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setInstallPluginId(null);
          }
        }}
        onInstall={async (request) => {
          await onInstallOfficialPlugin?.(request);
        }}
      />
    </>
  );
}
