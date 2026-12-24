import { AlertTriangle, RotateCw, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ERROR_MESSAGE_KEYS, type ErrorPayload } from '../../../shared/errors';
import styles from './AppError.module.css';

function useLocalizedErrorMessage(error: ErrorPayload): string {
  const { t } = useTranslation();
  return error.params === undefined
    ? t(ERROR_MESSAGE_KEYS[error.code])
    : t(ERROR_MESSAGE_KEYS[error.code], error.params);
}

export interface ActionErrorBannerProps {
  error: ErrorPayload;
  onDismiss(): void;
}

/** 操作失败提示条：按静态错误码映射显示本地化文案，可手动关闭。 */
export function ActionErrorBanner({ error, onDismiss }: ActionErrorBannerProps) {
  const { t } = useTranslation();
  const message = useLocalizedErrorMessage(error);

  return (
    <div className={styles.banner} role="alert">
      <AlertTriangle className={styles.icon} aria-hidden="true" />
      <p className={styles.message}>{message}</p>
      <button
        type="button"
        className={styles['dismiss-button']}
        aria-label={t('common.dismiss')}
        onClick={onDismiss}
      >
        <X className={styles.icon} aria-hidden="true" />
      </button>
    </div>
  );
}

export interface FatalErrorViewProps {
  error: ErrorPayload | null;
  onRetry(): void;
}

/** 初始化失败时的可恢复错误视图：展示本地化错误码文案并提供重试入口。 */
export function FatalErrorView({ error, onRetry }: FatalErrorViewProps) {
  const { t } = useTranslation();
  const effectiveError: ErrorPayload = error ?? { code: 'UNKNOWN_ERROR' };
  const message = useLocalizedErrorMessage(effectiveError);

  return (
    <div className={styles.fatal} role="alert">
      <AlertTriangle className={styles['fatal-icon']} aria-hidden="true" />
      <h1 className={styles.title}>{t('common.initializationErrorTitle')}</h1>
      <p className={styles.description}>{message}</p>
      <button type="button" className={styles['retry-button']} onClick={onRetry}>
        <RotateCw className={styles.icon} aria-hidden="true" />
        {t('common.retry')}
      </button>
    </div>
  );
}
