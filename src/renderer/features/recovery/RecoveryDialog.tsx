import * as AlertDialog from '@radix-ui/react-alert-dialog';
import * as Dialog from '@radix-ui/react-dialog';
import { clsx } from 'clsx';
import { X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { RecoveryListItem, RecoveryState } from '../../../shared/types';
import { recoveryStateLabelKey } from './recoveryFlow';
import styles from './RecoveryDialog.module.css';

export interface RecoveryDialogProps {
  open: boolean;
  items: RecoveryListItem[];
  busyId: string | null;
  onRestore(id: string): void;
  onDiscard(id: string): void;
  onClose(): void;
}

function stateClassName(state: RecoveryState): string | undefined {
  if (state === 'conflict') {
    return styles['item-state-conflict'];
  }
  if (state === 'missing') {
    return styles['item-state-missing'];
  }
  return undefined;
}

/**
 * 崩溃恢复草稿对话框：列出本地草稿的标题、原路径/未保存标记、本地化时间与实时磁盘状态；
 * 每项可恢复或经二次确认后丢弃；空列表显示空态并可关闭。
 */
export function RecoveryDialog({
  open,
  items,
  busyId,
  onRestore,
  onDiscard,
  onClose,
}: RecoveryDialogProps) {
  const { t, i18n } = useTranslation();
  const [confirmDiscardId, setConfirmDiscardId] = useState<string | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const busy = busyId !== null;
  const formatter = useMemo(
    () => new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }),
    [i18n.language],
  );
  const confirmItem = items.find((item) => item.id === confirmDiscardId) ?? null;

  useEffect(() => {
    if (!open) {
      setConfirmDiscardId(null);
    }
  }, [open]);

  function handleOpenChange(nextOpen: boolean): void {
    if (!nextOpen) {
      onClose();
    }
  }

  return (
    <>
      <Dialog.Root open={open} onOpenChange={handleOpenChange}>
        <Dialog.Portal>
          <Dialog.Overlay className={styles.overlay} />
          <Dialog.Content className={styles.dialog}>
            <div className={styles.header}>
              <div className={styles.heading}>
                <Dialog.Title className={styles.title}>{t('recovery.dialogTitle')}</Dialog.Title>
                <Dialog.Description className={styles.description}>
                  {t('recovery.dialogDescription')}
                </Dialog.Description>
              </div>
              {items.length > 0 ? (
                <button
                  type="button"
                  className={styles['close-button']}
                  aria-label={t('common.close')}
                  onClick={onClose}
                >
                  <X className={styles.icon} aria-hidden="true" />
                </button>
              ) : null}
            </div>

            {items.length === 0 ? (
              <div className={styles.empty}>
                <p className={styles['empty-title']}>{t('recovery.emptyTitle')}</p>
                <p className={styles['empty-description']}>{t('recovery.emptyDescription')}</p>
                <div className={styles.actions}>
                  <button
                    type="button"
                    className={`${styles.button} ${styles['primary-button']}`}
                    onClick={onClose}
                  >
                    {t('common.close')}
                  </button>
                </div>
              </div>
            ) : (
              <ul className={styles.list} aria-label={t('recovery.listLabel')}>
                {items.map((item) => {
                  const title =
                    item.title.trim().length > 0 ? item.title : t('recovery.untitledTitle');
                  return (
                    <li key={item.id} className={styles.item} aria-busy={busyId === item.id}>
                      <div className={styles['item-content']}>
                        <span className={styles['item-title']}>{title}</span>
                        <span className={styles['item-path']}>
                          {item.filePath ?? t('recovery.untitledPath')}
                        </span>
                        <div className={styles['item-meta']}>
                          <span className={clsx(styles['item-state'], stateClassName(item.state))}>
                            {t(recoveryStateLabelKey(item.state))}
                          </span>
                          <time dateTime={new Date(item.updatedAt).toISOString()}>
                            {t('recovery.updatedAt', {
                              time: formatter.format(new Date(item.updatedAt)),
                            })}
                          </time>
                        </div>
                      </div>
                      <div className={styles['item-actions']}>
                        <button
                          type="button"
                          className={`${styles.button} ${styles['primary-button']}`}
                          disabled={busy}
                          onClick={() => onRestore(item.id)}
                        >
                          {t('recovery.restore')}
                        </button>
                        <button
                          type="button"
                          className={`${styles.button} ${styles['danger-button']}`}
                          disabled={busy}
                          onClick={() => setConfirmDiscardId(item.id)}
                        >
                          {t('recovery.discard')}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <AlertDialog.Root
        open={confirmItem !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setConfirmDiscardId(null);
          }
        }}
      >
        <AlertDialog.Portal>
          <AlertDialog.Overlay className={styles.overlay} />
          <AlertDialog.Content
            className={styles.dialog}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              cancelRef.current?.focus();
            }}
          >
            <div className={styles.heading}>
              <AlertDialog.Title className={styles.title}>
                {t('recovery.discardConfirmTitle')}
              </AlertDialog.Title>
              <AlertDialog.Description className={styles.description}>
                {t('recovery.discardConfirmDescription', {
                  title:
                    confirmItem === null
                      ? ''
                      : confirmItem.title.trim().length > 0
                        ? confirmItem.title
                        : t('recovery.untitledTitle'),
                })}
              </AlertDialog.Description>
            </div>
            <div className={styles.actions}>
              <AlertDialog.Cancel asChild>
                <button ref={cancelRef} type="button" className={styles.button}>
                  {t('common.cancel')}
                </button>
              </AlertDialog.Cancel>
              <AlertDialog.Action asChild>
                <button
                  type="button"
                  className={`${styles.button} ${styles['danger-button']}`}
                  disabled={busy}
                  onClick={() => {
                    if (confirmItem === null) {
                      return;
                    }
                    const targetId = confirmItem.id;
                    setConfirmDiscardId(null);
                    onDiscard(targetId);
                  }}
                >
                  {t('recovery.confirmDiscard')}
                </button>
              </AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </>
  );
}
