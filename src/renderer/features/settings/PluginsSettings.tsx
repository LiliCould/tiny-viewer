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
  onInstallOfficialPlugin?(id: string): Promise<void>;
  onUninstallOfficialPlugin?(id: string): Promise<void>;
}

export function PluginsSettings({
  pluginState,
  onSetBuiltinPlugin,
  onInstallOfficialPlugin,
  onUninstallOfficialPlugin,
}: PluginsSettingsProps) {
  const { t } = useTranslation();
  return (
    <div className={styles.fields}>
      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>{t('settings.settingsPluginsOfficial')}</legend>
        <div className={styles['plugin-row']}>
          <span className={styles['plugin-icon']}>
            {t('settings.settingsPluginsNameMermaid').slice(0, 1)}
          </span>
          <span className={styles['plugin-copy']}>
            <span className={styles['option-label']}>
              {t('settings.settingsPluginsNameMermaid')}{' '}
              <span className={styles.badge}>{t('settings.settingsPluginsOfficialBadge')}</span>
            </span>
            <span className={styles['option-description']}>
              {t('settings.settingsPluginsMermaidDesc')}
            </span>
          </span>
          {pluginState?.installed.mermaid ? (
            <span className={styles['plugin-actions']}>
              <span className={styles.badge}>{t('settings.settingsPluginsInstalled')}</span>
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
                void onInstallOfficialPlugin?.('mermaid');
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
