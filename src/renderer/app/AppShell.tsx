import type { DragEvent, ReactNode } from 'react';
import type { WindowKind } from '../../shared/types';
import { getTinyViewerApi } from '../hooks/useTinyViewerApi';
import styles from './AppShell.module.css';

export interface AppShellProps {
  children: ReactNode;
  sidebar?: ReactNode;
  /** 多标签窗口的顶部标签栏等固定区域，渲染在主内容区域上方。 */
  topBar?: ReactNode;
  /** 单文件窗口拖入文件夹时只提示需切换多标签模式，不添加项目。 */
  windowKind?: WindowKind;
  onDropError?(error: unknown): void;
}

/** 应用外壳：固定可选的左侧栏与可滚动主区域；正文始终是视觉主角。 */
export function AppShell({
  children,
  sidebar,
  topBar,
  windowKind = 'workspace',
  onDropError,
}: AppShellProps) {
  async function handleDrop(event: DragEvent<HTMLDivElement>): Promise<void> {
    event.preventDefault();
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

    if (windowKind === 'single-file') {
      try {
        await api.dialog.message({
          type: 'warning',
          messageKey: 'open.folderRequiresMultiTab',
        });
      } catch (error) {
        onDropError?.(error);
      }
      return;
    }

    for (const file of files) {
      try {
        const droppedPath = api.getDroppedPath(file);
        if (droppedPath.trim().length === 0) {
          continue;
        }
        await api.workspace.addProject({ folderPath: droppedPath });
        await api.app.openTarget({ target: { kind: 'folder', path: droppedPath } });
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
