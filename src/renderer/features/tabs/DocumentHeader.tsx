import type { EditorMode } from '../../../shared/constants/editor';
import { ModeSwitch } from '../../components/ModeSwitch';
import styles from './DocumentHeader.module.css';

export interface DocumentHeaderProps {
  title: string;
  mode: EditorMode;
  onModeChange?(mode: EditorMode): void;
  disabledModes?: readonly EditorMode[];
}

/** Compact top bar for single-file windows (no sidebar or tab bar). */
export function DocumentHeader({ title, mode, onModeChange, disabledModes }: DocumentHeaderProps) {
  return (
    <header className={styles.header}>
      <span className={styles.title} title={title}>
        {title}
      </span>
      <ModeSwitch value={mode} onChange={onModeChange} disabledModes={disabledModes} />
    </header>
  );
}
