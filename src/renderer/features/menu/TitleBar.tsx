import type { MenuAction, MenuGroup } from './menuModel';
import { MenuBar } from './MenuBar';
import styles from './TitleBar.module.css';

export interface TitleBarProps {
  t(key: string): string;
  menuModel: readonly MenuGroup[];
  windowTitle: string;
  onAction(action: MenuAction): void;
}

export function TitleBar({ t, menuModel, windowTitle, onAction }: TitleBarProps) {
  return (
    <header className={styles.titlebar}>
      <svg className={styles.icon} viewBox="0 0 256 256" aria-hidden="true">
        <rect
          x="8"
          y="8"
          width="240"
          height="240"
          rx="54"
          fill="#FBFAF7"
          stroke="#DFE6DF"
          strokeWidth="2"
        />
        <circle cx="128" cy="128" r="78" fill="#E3EEE9" />
        <path d="M126 196 C108 158 82 108 68 52 C104 90 130 142 136 188 Z" fill="#1F2A24" />
        <path d="M130 196 C148 158 174 108 188 52 C152 90 126 142 120 188 Z" fill="#275A4D" />
        <path d="M128 202 C108 158 108 94 128 42 C148 94 148 158 128 202 Z" fill="#2F6B5B" />
      </svg>
      <MenuBar t={t} menus={menuModel} onAction={onAction} />
      <div className={styles.title} aria-hidden="true">
        {windowTitle}
      </div>
    </header>
  );
}
