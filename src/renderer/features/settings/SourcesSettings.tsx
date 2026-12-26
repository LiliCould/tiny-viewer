import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import {
  PLUGIN_SOURCE_IDS,
  PLUGIN_SOURCE_PREFIX,
  type PluginSourceId,
} from '../../../shared/constants/plugin';
import styles from './SettingsDialog.module.css';

const DIRECT_SOURCE = PLUGIN_SOURCE_IDS[0];

export interface SourcesSettingsProps {
  downloadSource?: PluginSourceId;
  onSetDownloadSource?(sourceId: PluginSourceId): Promise<void>;
}

export function SourcesSettings({
  downloadSource = 'gh-proxy.com',
  onSetDownloadSource,
}: SourcesSettingsProps) {
  const { t } = useTranslation();
  const groupName = useId();
  return (
    <div className={styles.fields}>
      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>{t('settings.settingsSourcesLegend')}</legend>
        <p className={styles.note}>{t('settings.settingsSourcesHint')}</p>
        <div className={styles.options}>
          {PLUGIN_SOURCE_IDS.map((id) => (
            <label key={id} className={styles.option}>
              <input
                type="radio"
                className={styles['radio-input']}
                name={groupName}
                checked={downloadSource === id}
                onChange={() => {
                  void onSetDownloadSource?.(id);
                }}
              />
              <span className={styles['option-text']}>
                <span className={styles['option-label']}>
                  {id === DIRECT_SOURCE ? t('settings.settingsSourcesDirect') : id}{' '}
                  <span className={styles.badge}>
                    {id === DIRECT_SOURCE
                      ? t('settings.settingsSourcesOfficial')
                      : t('settings.settingsSourcesThirdParty')}
                  </span>
                </span>
                <span className={styles['option-description']}>
                  {id === DIRECT_SOURCE
                    ? t('settings.settingsSourcesDirectUrl')
                    : PLUGIN_SOURCE_PREFIX[id]}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <p className={styles.note}>{t('settings.settingsSourcesNote')}</p>
    </div>
  );
}
