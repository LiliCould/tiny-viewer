import { useTranslation } from 'react-i18next';
import { useStore } from 'zustand';
import type { OpenChoice } from '../../../shared/types';
import { useUiStore } from '../../stores/uiStore';
import { OpenChoiceDialog } from './OpenChoiceDialog';
import { UnsavedDialog } from './UnsavedDialog';
import styles from './Dialogs.module.css';

export interface DialogHostProps {
  onOpenChoice(choice: OpenChoice): void;
}

/**
 * 全局对话框宿主：从 uiStore 读取统一打开提示、未保存确认与轻量通知，
 * 所有弹窗只保存元数据，不持有文档正文。
 */
export function DialogHost({ onOpenChoice }: DialogHostProps) {
  const { t } = useTranslation();
  const openChoice = useStore(useUiStore, (state) => state.openChoice);
  const unsaved = useStore(useUiStore, (state) => state.unsaved);
  const notification = useStore(useUiStore, (state) => state.notification);

  const notificationMessage = notification
    ? notification.params === undefined
      ? t(notification.messageKey)
      : t(notification.messageKey, notification.params)
    : null;

  return (
    <>
      {openChoice ? (
        <OpenChoiceDialog
          open
          target={openChoice.target}
          untitled={openChoice.untitled ?? false}
          onChoice={onOpenChoice}
        />
      ) : null}
      {unsaved ? (
        <UnsavedDialog
          open
          title={unsaved.title}
          onChoice={(choice) => {
            const current = useUiStore.getState().unsaved;
            current?.resolve(choice);
          }}
        />
      ) : null}
      {notification && notificationMessage ? (
        <div className={styles.notification} role="status">
          <span className={styles['notification-message']}>{notificationMessage}</span>
          <button
            type="button"
            className={styles['notification-dismiss']}
            aria-label={t('common.dismiss')}
            onClick={() => {
              useUiStore.getState().clearNotification();
            }}
          >
            {t('common.dismiss')}
          </button>
        </div>
      ) : null}
    </>
  );
}
