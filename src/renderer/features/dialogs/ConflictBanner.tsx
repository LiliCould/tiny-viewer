import * as AlertDialog from '@radix-ui/react-alert-dialog';
import { AlertTriangle } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './Dialogs.module.css';

export interface ConflictBannerProps {
  /** 发生冲突的文档标题。 */
  title: string;
  onLoadDisk(): void;
  onKeepMine(): void;
}

/**
 * 持久冲突横幅：文档在外部被修改且本地有未保存内容时显示。
 * 「加载磁盘版本」会先弹出确认（默认焦点在取消），避免误丢本地修改；
 * 「保留我的修改」在下一次保存前再确认是否覆盖磁盘版本。
 */
export function ConflictBanner({ title, onLoadDisk, onKeepMine }: ConflictBannerProps) {
  const { t } = useTranslation();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <div className={styles['conflict-banner']} role="alert">
      <div className={styles['conflict-content']}>
        <AlertTriangle className={styles['conflict-icon']} aria-hidden="true" />
        <div className={styles['conflict-text']}>
          <p className={styles['conflict-title']}>{t('conflict.bannerTitle')}</p>
          <p className={styles['conflict-description']}>
            {t('conflict.bannerDescription', { title })}
          </p>
        </div>
        <div className={styles['conflict-actions']}>
          <button type="button" className={styles.button} onClick={() => setConfirmOpen(true)}>
            {t('conflict.loadDisk')}
          </button>
          <button
            type="button"
            className={`${styles.button} ${styles['primary-button']}`}
            onClick={onKeepMine}
          >
            {t('conflict.keepMine')}
          </button>
        </div>
      </div>

      <AlertDialog.Root open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className={styles.overlay} />
          <AlertDialog.Content
            className={styles.dialog}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              cancelRef.current?.focus();
            }}
          >
            <AlertDialog.Title className={styles.title}>
              {t('conflict.loadDiskConfirmTitle')}
            </AlertDialog.Title>
            <AlertDialog.Description className={styles.description}>
              {t('conflict.loadDiskConfirmDescription', { title })}
            </AlertDialog.Description>
            <div className={styles.actions}>
              <AlertDialog.Cancel asChild>
                <button ref={cancelRef} type="button" className={styles.button}>
                  {t('conflict.cancel')}
                </button>
              </AlertDialog.Cancel>
              <AlertDialog.Action asChild>
                <button
                  type="button"
                  className={`${styles.button} ${styles['danger-button']}`}
                  onClick={onLoadDisk}
                >
                  {t('conflict.confirmLoadDisk')}
                </button>
              </AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </div>
  );
}
