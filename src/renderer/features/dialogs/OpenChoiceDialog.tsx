import * as Dialog from '@radix-ui/react-dialog';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { OpenChoice, OpenTarget } from '../../../shared/types';
import { baseName } from '../documents/pathUtils';
import styles from './Dialogs.module.css';

export interface OpenChoiceDialogProps {
  open: boolean;
  target: OpenTarget;
  /** 本地“新建未保存文档”提示：名称取自 i18n，不展示路径。 */
  untitled?: boolean;
  onChoice(choice: OpenChoice): void;
}

/**
 * 统一打开提示对话框：展示目标名称/路径与「当前窗口打开 / 新建窗口打开 / 取消」。
 * 默认焦点放在取消上，避免回车误触替换当前窗口内容；Esc 与关闭均视为取消。
 */
export function OpenChoiceDialog({
  open,
  target,
  untitled = false,
  onChoice,
}: OpenChoiceDialogProps) {
  const { t } = useTranslation();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const targetName = untitled ? t('window.untitledName') : baseName(target.path);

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
            <Dialog.Title className={styles.title}>{t('open.choiceTitle')}</Dialog.Title>
            <Dialog.Description className={styles.description}>
              {t('open.choiceDescription')}
            </Dialog.Description>
          </div>

          <div className={styles.target}>
            <span className={styles['target-name']}>{targetName}</span>
            {untitled ? null : <span className={styles['target-path']}>{target.path}</span>}
          </div>

          <div className={styles.actions}>
            <button
              type="button"
              className={`${styles.button} ${styles['danger-button']}`}
              onClick={() => onChoice('current-window')}
            >
              {t('open.currentWindow')}
            </button>
            <button
              type="button"
              className={`${styles.button} ${styles['primary-button']}`}
              onClick={() => onChoice('new-window')}
            >
              {t('open.newWindow')}
            </button>
            <button
              ref={cancelRef}
              type="button"
              className={styles.button}
              onClick={() => onChoice('cancel')}
            >
              {t('open.cancel')}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
