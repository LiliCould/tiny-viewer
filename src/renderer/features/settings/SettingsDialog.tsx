import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  decodeTinyViewerError,
  ERROR_MESSAGE_KEYS,
  type ErrorPayload,
} from '../../../shared/errors';
import type { Settings } from '../../../shared/types';
import styles from './SettingsDialog.module.css';

export interface SettingsDialogProps {
  open: boolean;
  settings: Settings;
  onOpenChange(open: boolean): void;
  onUpdate(patch: Partial<Settings>): Promise<void>;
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
export function SettingsDialog({ open, settings, onOpenChange, onUpdate }: SettingsDialogProps) {
  const { t } = useTranslation();
  const groupPrefix = useId();
  const [error, setError] = useState<ErrorPayload | null>(null);
  const languageGroupName = `${groupPrefix}-language`;
  const pageModeGroupName = `${groupPrefix}-page-mode`;

  useEffect(() => {
    if (!open) {
      setError(null);
    }
  }, [open]);

  async function handleUpdate(patch: Partial<Settings>): Promise<void> {
    setError(null);
    try {
      await onUpdate(patch);
    } catch (caught) {
      setError(decodeTinyViewerError(caught).toPayload());
    }
  }

  const errorMessage = error
    ? error.params === undefined
      ? t(ERROR_MESSAGE_KEYS[error.code])
      : t(ERROR_MESSAGE_KEYS[error.code], error.params)
    : null;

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
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
