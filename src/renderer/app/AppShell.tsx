import type { DragEvent, ReactNode } from 'react';
import type { WindowKind } from '../../shared/types';
import { getTinyViewerApi } from '../hooks/useTinyViewerApi';
import styles from './AppShell.module.css';

export interface AppShellProps {
  children: ReactNode;
  sidebar?: ReactNode;
  /** 多标签窗口的顶部标签栏等固定区域，渲染在主内容区域上方。 */
  topBar?: ReactNode;
  windowKind?: WindowKind;
  onDropError?(error: unknown): void;
  /** 由应用层先同步本地文档状态再走统一打开协调；缺省时直接调用 openTarget。 */
  onOpenDroppedPath?(droppedPath: string): Promise<void> | void;
}

/** 应用外壳：固定可选的左侧栏与可滚动主区域；正文始终是视觉主角。 */
export function AppShell({
  children,
  sidebar,
  topBar,
  onDropError,
  onOpenDroppedPath,
}: AppShellProps) {
  async function handleDrop(event: DragEvent<HTMLDivElement>): Promise<void> {
    event.preventDefault();
    const types = Array.from(event.dataTransfer?.types ?? []);
    if (!types.includes('Files')) {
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
    <div
      className={styles.shell}
      onDragOver={(event) => {
        event.preventDefault();
      }}
      onDrop={(event) => {
        void handleDrop(event);
      }}
    >
      {sidebar ? <div className={styles.sidebar}>{sidebar}</div> : null}
      <div className={styles.content}>
        {topBar ? <div className={styles['top-bar']}>{topBar}</div> : null}
        <main className={styles.main}>{children}</main>
      </div>
    </div>
  );
}
