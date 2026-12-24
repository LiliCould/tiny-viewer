import { Component, type ErrorInfo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './AppShell.module.css';

export interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

function ErrorFallback({ onRetry }: { onRetry(): void }) {
  const { t } = useTranslation();

  return (
    <div className={styles['error-boundary']} role="alert">
      <h1 className={styles['error-boundary-title']}>{t('common.unexpectedErrorTitle')}</h1>
      <p className={styles['error-boundary-description']}>
        {t('common.unexpectedErrorDescription')}
      </p>
      <button type="button" className={styles['error-boundary-action']} onClick={onRetry}>
        {t('common.retry')}
      </button>
    </div>
  );
}

/** 渲染进程顶层错误边界：展示本地化提示而不是白屏。 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // 技术细节仅保留给本地控制台，不向用户暴露。
    console.error('Renderer error boundary caught an error', error, info.componentStack);
  }

  private readonly handleRetry = (): void => {
    this.setState({ hasError: false });
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return <ErrorFallback onRetry={this.handleRetry} />;
    }
    return this.props.children;
  }
}
