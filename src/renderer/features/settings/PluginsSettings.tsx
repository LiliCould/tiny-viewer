import { useTranslation } from 'react-i18next';
import { BUILTIN_PLUGIN_IDS, type BuiltinPluginId } from '../../../shared/constants/plugin';
import type { PluginState } from '../../../shared/schemas/plugin';
import styles from './SettingsDialog.module.css';

const INLINE_HTML_ID: BuiltinPluginId = 'inline-html';

const NAME_KEYS: Record<BuiltinPluginId, string> = {
  'task-list': 'settings.settingsPluginsNameTaskList',
  footnote: 'settings.settingsPluginsNameFootnote',
  math: 'settings.settingsPluginsNameMath',
  'front-matter': 'settings.settingsPluginsNameFrontMatter',
  'inline-html': 'settings.settingsPluginsNameInlineHtml',
};

const DESC_KEYS: Record<BuiltinPluginId, string> = {
  'task-list': 'settings.settingsPluginsTaskListDesc',
  footnote: 'settings.settingsPluginsFootnoteDesc',
  math: 'settings.settingsPluginsMathDesc',
  'front-matter': 'settings.settingsPluginsFrontMatterDesc',
  'inline-html': 'settings.settingsPluginsHtmlDesc',
};

export interface PluginsSettingsProps {
  pluginState?: PluginState;
  onSetBuiltinPlugin?(id: BuiltinPluginId, enabled: boolean): Promise<void>;
  onRequestInstallOfficialPlugin?(id: string): void;
  onUninstallOfficialPlugin?(id: string): Promise<void>;
  onSetInstalledEnabled?(id: string, enabled: boolean): Promise<void>;
}

export function PluginsSettings({
  pluginState,
  onSetBuiltinPlugin,
  onRequestInstallOfficialPlugin,
  onUninstallOfficialPlugin,
  onSetInstalledEnabled,
}: PluginsSettingsProps) {
  const { t } = useTranslation();
  const mermaidName = t('settings.settingsPluginsNameMermaid');
  const installedMermaid = pluginState?.installed.mermaid;
  return (
    <div className={styles.fields}>
      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>{t('settings.settingsPluginsOfficial')}</legend>
        <div className={styles['plugin-row']}>
          <span className={styles['plugin-icon']}>{mermaidName.slice(0, 1)}</span>
          <span className={styles['plugin-copy']}>
            <span className={styles['option-label']}>
              {mermaidName}{' '}
              <span className={styles.badge}>{t('settings.settingsPluginsOfficialBadge')}</span>
            </span>
            <span className={styles['option-description']}>
              {t('settings.settingsPluginsMermaidDesc')}
            </span>
            {installedMermaid ? (
              <span className={styles['option-description']}>
                {t('settings.settingsPluginsVersion', { version: installedMermaid.version })}
              </span>
            ) : null}
          </span>
          {installedMermaid ? (
            <span className={styles['plugin-actions']}>
              <span className={styles.badge}>{t('settings.settingsPluginsInstalled')}</span>
              {installedMermaid.enabled ? null : (
                <span className={`${styles.badge} ${styles['badge-muted']}`}>
                  {t('settings.settingsPluginsDisabled')}
                </span>
              )}
              <label
                className={styles['plugin-switch']}
                title={t('settings.settingsPluginsEnable', { name: mermaidName })}
              >
                <input
                  type="checkbox"
                  checked={installedMermaid.enabled}
                  aria-label={t('settings.settingsPluginsEnable', { name: mermaidName })}
                  onChange={(event) => {
                    void onSetInstalledEnabled?.('mermaid', event.target.checked);
                  }}
                />
                <span className={styles['switch-track']} aria-hidden="true" />
              </label>
              <button
                type="button"
                className={styles['secondary-button']}
                onClick={() => {
                  void onUninstallOfficialPlugin?.('mermaid');
                }}
              >
                {t('settings.settingsPluginsUninstall')}
              </button>
            </span>
          ) : (
            <button
              type="button"
              className={styles['secondary-button']}
              onClick={() => {
                onRequestInstallOfficialPlugin?.('mermaid');
              }}
            >
              {t('settings.settingsPluginsInstall')}
            </button>
          )}
        </div>
      </fieldset>
      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>{t('settings.settingsPluginsBuiltin')}</legend>
        <p className={styles.note}>{t('settings.settingsPluginsBuiltinHint')}</p>
        <div className={styles.options}>
          {BUILTIN_PLUGIN_IDS.map((id) => {
            const enabled = pluginState?.builtins[id] ?? id !== INLINE_HTML_ID;
            return (
              <label key={id} className={styles['plugin-toggle']}>
                <span className={styles['option-text']}>
                  <span className={styles['option-label']}>{t(NAME_KEYS[id])}</span>
                  <span className={styles['option-description']}>{t(DESC_KEYS[id])}</span>
                </span>
                <input
                  type="checkbox"
                  className={styles['session-checkbox']}
                  checked={enabled}
                  onChange={(event) => {
                    void onSetBuiltinPlugin?.(id, event.target.checked);
                  }}
                />
              </label>
            );
          })}
        </div>
      </fieldset>
    </div>
  );
}
