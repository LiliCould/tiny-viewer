import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { WindowKind } from '../../shared/types';
import { getTinyViewerApi } from '../hooks/useTinyViewerApi';
import styles from './AppShell.module.css';

export interface AppShellProps {
  children: ReactNode;
  /** 窗口顶部自绘标题栏与菜单。 */
  chrome?: ReactNode;
  sidebar?: ReactNode;
  /** 多标签窗口的顶部标签栏等固定区域，渲染在主内容区域上方。 */
  topBar?: ReactNode;
  overlay?: ReactNode;
  statusBar?: ReactNode;
  windowKind?: WindowKind;
  onDropError?(error: unknown): void;
  /** 由应用层先同步本地文档状态再走统一打开协调；缺省时直接调用 openTarget。 */
  onOpenDroppedPath?(droppedPath: string): Promise<void> | void;
}

/** 应用外壳：固定可选的左侧栏、主区域与底部状态栏；正文始终是视觉主角。 */
export function AppShell({
  children,
  chrome,
  sidebar,
  topBar,
  overlay,
  statusBar,
  onDropError,
  onOpenDroppedPath,
}: AppShellProps) {
  const { t } = useTranslation();
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const dragDepthRef = useRef(0);

  function hasFileDrag(event: DragEvent<HTMLDivElement>): boolean {
    return Array.from(event.dataTransfer?.types ?? []).includes('Files');
  }

  async function handleDrop(event: DragEvent<HTMLDivElement>): Promise<void> {
    event.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingFiles(false);
    if (!hasFileDrag(event)) {
      return;
    }
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length === 0) {
      return;
    }

    let api;
    try {
      api = getTinyViewerApi();
    } catch (error) {
      onDropError?.(error);
      return;
    }

    for (const file of files) {
      try {
        const droppedPath = api.getDroppedPath(file);
        if (droppedPath.trim().length === 0) {
          continue;
        }
        // 路径类型由主进程按文件系统解析；单页模式仅对真实文件夹给出多标签提示。
        if (onOpenDroppedPath) {
          await onOpenDroppedPath(droppedPath);
        } else {
          await api.app.openTarget({
            target: { kind: 'folder', path: droppedPath },
            detectKind: true,
          });
        }
      } catch (error) {
        onDropError?.(error);
      }
    }
  }

  return (
    <div className={styles.frame}>
      {chrome}
      <div
        className={styles.shell}
        onDragEnter={(event) => {
          if (!hasFileDrag(event)) {
            return;
          }
          event.preventDefault();
          dragDepthRef.current += 1;
          setIsDraggingFiles(true);
        }}
        onDragOver={(event) => {
          if (hasFileDrag(event)) {
            event.preventDefault();
          }
        }}
        onDragLeave={(event) => {
          if (!hasFileDrag(event)) {
            return;
          }
          dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
          if (dragDepthRef.current === 0) {
            setIsDraggingFiles(false);
          }
        }}
        onDrop={(event) => {
          void handleDrop(event);
        }}
      >
        {sidebar ? <div className={styles.sidebar}>{sidebar}</div> : null}
        <div className={styles.content}>
          {topBar ? <div className={styles['top-bar']}>{topBar}</div> : null}
          <main className={styles.main}>{children}</main>
          {overlay ? <aside className={styles.overlay}>{overlay}</aside> : null}
          {statusBar ? <div className={styles['status-bar']}>{statusBar}</div> : null}
        </div>
        {isDraggingFiles ? (
          <div className={styles['drop-overlay']} role="status">
            <span className={styles['drop-overlay-label']}>{t('drop.overlayHint')}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
