import * as Dialog from '@radix-ui/react-dialog';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './Dialogs.module.css';

export interface MissingDialogProps {
  open: boolean;
  /** 被外部删除的文档标题。 */
  title: string;
  onRecreate(): void;
  onSaveAs(): void;
  onCancel(): void;
}

/**
 * 外部删除后的保存提示：提供「重新创建 / 另存为 / 取消」。
 * 默认焦点落在另存为上，避免回车默认重建原文件；Esc 与关闭均视为取消且保持原状。
 */
export function MissingDialog({ open, title, onRecreate, onSaveAs, onCancel }: MissingDialogProps) {
  const { t } = useTranslation();
  const saveAsRef = useRef<HTMLButtonElement>(null);

  function handleOpenChange(nextOpen: boolean): void {
    if (!nextOpen) {
      onCancel();
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content
          className={`${styles.dialog} ${styles['dialog-small']}`}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            saveAsRef.current?.focus();
          }}
        >
          <div className={styles.heading}>
            <Dialog.Title className={styles.title}>{t('missing.title')}</Dialog.Title>
            <Dialog.Description className={styles.description}>
              {t('missing.description', { title })}
            </Dialog.Description>
          </div>

          <div className={styles.actions}>
            <button
              type="button"
              className={`${styles.button} ${styles['ghost-button']}`}
              onClick={onCancel}
            >
              {t('missing.cancel')}
            </button>
            <button type="button" className={styles.button} onClick={onRecreate}>
              {t('missing.recreate')}
            </button>
            <button
              ref={saveAsRef}
              type="button"
              className={`${styles.button} ${styles['primary-button']}`}
              onClick={onSaveAs}
            >
              {t('missing.saveAs')}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
