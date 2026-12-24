import type { ReactNode } from 'react';
import styles from './AppShell.module.css';

export interface AppShellProps {
  children: ReactNode;
  sidebar?: ReactNode;
}

/** 应用外壳：固定可选的左侧栏与可滚动主区域；正文始终是视觉主角。 */
export function AppShell({ children, sidebar }: AppShellProps) {
  return (
    <div className={styles.shell}>
      {sidebar ? <div className={styles.sidebar}>{sidebar}</div> : null}
      <main className={styles.main}>{children}</main>
    </div>
  );
}
