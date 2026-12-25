import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  decodeTinyViewerError,
  ERROR_MESSAGE_KEYS,
  type ErrorPayload,
} from '../../../shared/errors';
import type { DocumentWidthSetting, Settings } from '../../../shared/types';
import styles from './SettingsDialog.module.css';

const DOC_WIDTH_OPTIONS: readonly { value: DocumentWidthSetting; labelKey: string }[] = [
  { value: 'comfortable', labelKey: 'settings.docWidthComfortable' },
  { value: 'wide', labelKey: 'settings.docWidthWide' },
  { value: 'full', labelKey: 'settings.docWidthFull' },
];

export interface SettingsDialogProps {
  open: boolean;
  settings: Settings;
  onOpenChange(open: boolean): void;
  onUpdate(patch: Partial<Settings>): Promise<void>;
  onExportTheme(): Promise<boolean>;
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

/**
 * 设置对话框：语言三选与默认页面模式。
 * 每次选择立即调用 onUpdate 保存；保存失败时以错误码映射的本地化文案提示。
 */
export function SettingsDialog({
  open,
  settings,
  onOpenChange,
  onUpdate,
  onExportTheme,
}: SettingsDialogProps) {
  const { t } = useTranslation();
  const groupPrefix = useId();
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

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content className={styles.dialog}>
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
            <div className={styles.fields}>
              <fieldset className={styles.fieldset}>
                <legend className={styles.legend}>{t('settings.appearanceLegend')}</legend>
                <div className={styles.options} role="group" aria-label={t('settings.themeLegend')}>
                  <RadioOption
                    name={themeGroupName}
                    checked={settings.theme === 'system'}
                    onChange={() => {
                      void handleUpdate({ theme: 'system' });
                    }}
                  >
                    <span className={styles['option-text']}>
                      <span className={styles['option-label']}>{t('settings.themeSystem')}</span>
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
                      <span className={styles['option-label']}>{t('settings.themeLight')}</span>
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
                      <span className={styles['option-label']}>{t('settings.themeDark')}</span>
                      <span className={styles['option-description']}>
                        {t('settings.themeDarkDescription')}
                      </span>
                    </span>
                  </RadioOption>
                </div>
                <span className={styles['field-label']}>{t('settings.docWidthLegend')}</span>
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
            </div>

            {errorMessage ? (
              <p role="alert" className={styles.error}>
                {errorMessage}
              </p>
            ) : null}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
