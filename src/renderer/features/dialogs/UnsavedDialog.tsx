import * as Dialog from '@radix-ui/react-dialog';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './Dialogs.module.css';

export interface UnsavedDialogProps {
  open: boolean;
  /** 待确认文档的标签标题。 */
  title: string;
  onChoice(choice: 'save' | 'discard' | 'cancel'): void;
}

/**
 * 未保存确认对话框：逐个文档询问保存 / 不保存 / 取消；
 * 默认焦点落在取消，Esc 与关闭都视为取消。
 */
export function UnsavedDialog({ open, title, onChoice }: UnsavedDialogProps) {
  const { t } = useTranslation();
  const cancelRef = useRef<HTMLButtonElement>(null);

  function handleOpenChange(nextOpen: boolean): void {
    if (!nextOpen) {
      onChoice('cancel');
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content
          className={styles.dialog}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            cancelRef.current?.focus();
          }}
        >
          <div className={styles.heading}>
            <Dialog.Title className={styles.title}>{t('unsaved.title')}</Dialog.Title>
            <Dialog.Description className={styles.description}>
              {t('unsaved.description', { title })}
            </Dialog.Description>
          </div>

          <div className={styles.actions}>
            <button
              type="button"
              className={`${styles.button} ${styles['primary-button']}`}
              onClick={() => onChoice('save')}
            >
              {t('unsaved.save')}
            </button>
            <button
              type="button"
              className={`${styles.button} ${styles['danger-button']}`}
              onClick={() => onChoice('discard')}
            >
              {t('unsaved.discard')}
            </button>
            <button
              ref={cancelRef}
              type="button"
              className={styles.button}
              onClick={() => onChoice('cancel')}
            >
              {t('unsaved.cancel')}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
